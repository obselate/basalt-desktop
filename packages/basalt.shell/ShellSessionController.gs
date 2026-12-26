package Basalt.Sip.Shell

import Basalt.Desktop.Sdk
import Basalt.Sdk
import Basalt.Sdk.Abi
import Basalt.Sip.Common

/// Coordinates `UI.SHELL` overlays, `UI.COMP` crash reconnection, tickless toast expiry, and safe server-allocated telemetry/preference RPCs.
public class ShellSessionController {
    /// Maximum bounded reconnect attempts after a `UI.COMP` restart before stopping retry polling.
    private const MaxCompReconnectAttempts uint32 = 64U

    /// Active desktop width in pixels reported by `UI.COMP`.
    public var DeskWidth uint32 = 1024U

    /// Active desktop height in pixels reported by `UI.COMP`.
    public var DeskHeight uint32 = 768U

    /// Active integer HiDPI scale factor (1 or 2).
    public var UiScale uint32 = 1U

    /// One-based identifier of the focused window last observed by `UI.SHELL`.
    public var FocusedWinId uint32 = 0U

    /// Most recent Open Edge presentation duration in microseconds.
    public var LastFrameUs uint64 = 0UL

    /// Cumulative compositor events processed by this shell session.
    public var EventCount uint64 = 0UL

    /// Diagnostic startup error code when <see cref="Initialize"/> returns false.
    public var LastInitError uint64 = 0UL

    /// Shared theme palette instance.
    public var Theme ShellTheme

    /// Shared catalog, preferences, network, and notification state instance.
    public var Catalog ShellCatalogState

    /// Shared placement and session restore store instance.
    public var Placements SessionPlacementStore

    /// Open Edge bar and popover view instance.
    private var _openEdge OpenEdgeView

    /// Start panel and toast view instance.
    private var _startPanel StartPanelView

    /// Alt+Tab switcher view instance.
    private var _switcher SwitcherView

    /// Super+Tab workspace overview view instance.
    private var _workspaces WorkspaceOverviewView

    /// Alt+Space window context menu view instance.
    private var _windowMenu WindowMenuView

    /// Super+Escape recovery overlay view instance.
    private var _recovery RecoveryOverlayView

    /// Opt-in session restore checklist view instance.
    private var _restore SessionRestoreView

    /// Topmost trusted permission request prompt view instance.
    private var _trustedPrompt TrustedPromptView

    /// Shell-mediated file and folder picker dialog view instance.
    private var _filePicker FilePickerView

    /// Shared UTF-8 desktop clipboard byte buffer (`ClipboardMaxBytes`).
    private var _clipBuf[]uint8 = [2048]uint8{}

    /// Valid byte length stored in <see cref="_clipBuf"/>.
    private var _clipLen int32 = 0

    /// Monotonic generation sequence incremented on every clipboard write or clear.
    private var _clipSeq uint32 = 0U

    /// Active `UI.COMP` desktop session, or nil while disconnected/reconnecting.
    private var _desktop BasaltDesktopSession? = nil

    /// Active privileged `UI.COMP` shell control view attached to <see cref="_desktop"/>.
    private var _control BasaltShellControlSession? = nil

    /// Active `SUP.DIR` session owned by `BasaltServiceHost`.
    private var _dir ServiceSession? = nil

    /// Scoped `UI.SHELL` filesystem facade used by the shell file picker.
    private var _appFs BasaltFs? = nil

    /// Calibrated platform monotonic TSC frequency in Hertz.
    private var _tscHz uint64 = 2000000000UL

    /// Registered `UI.COMP` event wake handle bound on `BasaltServiceHost`.
    private var _eventWakeHandle uint64 = 0UL

    /// Cached active linked workspace identifier.
    private var _activeWs uint32 = 0U

    /// Cached desktop cursor X coordinate for menu anchoring.
    private var _cursorX uint32 = 0U

    /// Cached desktop cursor Y coordinate for menu anchoring.
    private var _cursorY uint32 = 0U

    /// True while `UI.COMP` disconnected and bounded background reconnection is active.
    private var _compReconnectPending bool = false

    /// Next monotonic TSC deadline at which to attempt reconnecting to `UI.COMP`.
    private var _compNextRetryTsc uint64 = 0UL

    /// Number of consecutive failed `UI.COMP` reconnect attempts since disconnect.
    private var _compRetryCount uint32 = 0U

    /// Dynamically growable per-client-slot root VMO handles backing active server-allocated RO telemetry snapshots.
    private var _clientSnapVmo[]uint64 = [16]uint64{}

    /// Initializes a new shell session controller and its child state and view instances.
    public init() {
        let theme = ShellTheme()
        let catalog = ShellCatalogState(theme)
        let placements = SessionPlacementStore(catalog)
        let openEdge = OpenEdgeView(theme, catalog)
        Theme = theme
        Catalog = catalog
        Placements = placements
        _openEdge = openEdge
        _startPanel = StartPanelView(theme, catalog, placements)
        _switcher = SwitcherView(theme, catalog)
        _workspaces = WorkspaceOverviewView(theme, catalog)
        _windowMenu = WindowMenuView(theme, catalog)
        _recovery = RecoveryOverlayView(theme, catalog, openEdge)
        _restore = SessionRestoreView(theme, placements)
        _trustedPrompt = TrustedPromptView(theme)
        _filePicker = FilePickerView(theme)
    }

    /// Connects to `UI.COMP`, loads persisted state, initializes Open Edge, and configures tickless scheduling.
    /// @param host Active <see cref="BasaltServiceHost"/> instance.
    /// @returns True when initialized cleanly.
    public func Initialize(host BasaltServiceHost) bool {
        LastInitError = 0UL
        EventCount = 0UL
        _tscHz = if host.TscHz >= 1000000UL {
            host.TscHz
        } else {
            2000000000UL
        }
        let dir ServiceSession? = host.Directory
        if dir == nil {
            LastInitError = 0xDEAD9001UL
            return false
        }
        _dir = dir
        _appFs = host.AppFs
        _filePicker.SetFilesystem(host.AppFs)
        Catalog.Initialize(host.AppFs, dir, _tscHz)
        Placements.Initialize(host.AppFs)
        Placements.LoadPendingSession()

        if !AttachCompositor(host, true) {
            Shutdown(host)
            return false
        }
        UpdatePollInterval(host)
        return true
    }

    /// Returns the Shell overlay state bitmask (`bit0`=Open Edge, `bit1`=Start, `bit2`=Switcher, `bit3`=Workspaces, `bit4`=File Picker, `bit5`=Revealed over max, `bit6`=Recovery, `bit7`=Session Restore, `bit8`=Open Edge mode, `bit9`=Trusted Prompt).
    /// @returns Active Shell state bitmask.
    public func OpenWindowMask() uint32 {
        var mask uint32 = 256U
        if _openEdge.EdgeWindow != nil {
            mask = mask | 1U
        }
        if _startPanel.StartWindow != nil {
            mask = mask | 2U
        }
        if _switcher.SwitcherWindow != nil {
            mask = mask | 4U
        }
        if _workspaces.WorkspaceWindow != nil {
            mask = mask | 8U
        }
        if _filePicker.PickerWindow != nil {
            mask = mask | 16U
        }
        if _openEdge.IsRevealedOverMax {
            mask = mask | 32U
        }
        if _recovery.OverlayWindow != nil {
            mask = mask | 64U
        }
        if _restore.RestoreWindow != nil {
            mask = mask | 128U
        }
        if _trustedPrompt.PromptWindow != nil {
            mask = mask | 512U
        }
        return mask
    }

    /// Handles one decoded `UI.SHELL` client RPC request with capability gating and server-allocated snapshot VMOs.
    /// @param request Decoded client RPC request.
    /// @returns Structured four-word RPC reply.
    public func HandleRpc(request ServiceRequest) RpcReply {
        let op = request.OpCode
        let a0 = request.Arg0
        let a1 = request.Arg1
        let a2 = request.Arg2
        let isPrivOrShell = request.IsPrivilegedCaller ||
            ((request.CallerCapabilities & PackageCapability.SysShell) != PackageCapability.None)
        let hasWindowCap = isPrivOrShell ||
            ((request.CallerCapabilities & PackageCapability.UiWindow) != PackageCapability.None)
        var status int32 = SipServiceProtocol.RpcOk
        var r0 uint64 = 0UL
        var r1 uint64 = 0UL
        var r2 uint64 = 0UL
        var r3 uint64 = 0UL

        if op == VulkanCapsuleProtocol.ShellOpQueryStatus {
            if !hasWindowCap {
                status = SipServiceProtocol.RpcErrDenied
            } else {
                r0 = (uint64(DeskHeight) << 32) | uint64(DeskWidth)
                r1 = (uint64(Theme.ActiveTheme) << 32) | uint64(OpenWindowMask())
                r2 = (uint64(FocusedWinId) << 32) | uint64(UiScale)
                r3 = LastFrameUs
            }
        } else if op == VulkanCapsuleProtocol.ShellOpSetTheme {
            if !hasWindowCap {
                status = SipServiceProtocol.RpcErrDenied
            } else {
                status = SetTheme(uint32(a0 & 0xFFFFFFFFUL))
                r0 = uint64(Theme.ActiveTheme)
            }
        } else if op == VulkanCapsuleProtocol.ShellOpToggleWindow {
            if !isPrivOrShell {
                status = SipServiceProtocol.RpcErrDenied
            } else {
                status = ToggleSurface(uint32(a0 & 0xFFFFFFFFUL))
                r0 = uint64(OpenWindowMask())
            }
        } else if op == VulkanCapsuleProtocol.ShellOpQueryPrefs {
            if !hasWindowCap {
                status = SipServiceProtocol.RpcErrDenied
            } else {
                r0 = (uint64(Catalog.Brightness) << 32) | uint64(Theme.ActiveTheme)
                let dndVal = if Catalog.DoNotDisturb {
                    1UL
                } else {
                    0UL
                }
                r1 = (dndVal << 32) | uint64(Catalog.NotificationSeconds)
                r2 = (uint64(Catalog.NetNicKind) << 32) | uint64(Catalog.NetIpv4)
                let wifiVal = if Catalog.WifiInstalled {
                    1UL
                } else {
                    0UL
                }
                r3 = (wifiVal << 32) | uint64(Catalog.WifiState)
            }
        } else if op == VulkanCapsuleProtocol.ShellOpSetPrefs {
            if !hasWindowCap {
                status = SipServiceProtocol.RpcErrDenied
            } else {
                status = ApplyPrefs(
                    uint32(a0 & 0xFFFFFFFFUL),
                    uint32(a1 & 0xFFFFFFFFUL),
                    uint32(a2 & 0xFFFFFFFFUL),
                    isPrivOrShell
                )
                r0 = (uint64(Catalog.Brightness) << 32) | uint64(Theme.ActiveTheme)
                let dndVal = if Catalog.DoNotDisturb {
                    1UL
                } else {
                    0UL
                }
                r1 = (dndVal << 32) | uint64(Catalog.NotificationSeconds)
            }
        } else if op == VulkanCapsuleProtocol.ShellOpListServices {
            if !hasWindowCap {
                status = SipServiceProtocol.RpcErrDenied
            } else {
                status = ServeServicesSnapshot(request.ClientSlot, request.ClientEndpoint, out r0, out r1)
            }
        } else if op == VulkanCapsuleProtocol.ShellOpListPackages {
            if !hasWindowCap {
                status = SipServiceProtocol.RpcErrDenied
            } else {
                status = ServePackagesSnapshot(request.ClientSlot, request.ClientEndpoint, out r0, out r1)
            }
        } else if op == VulkanCapsuleProtocol.ShellOpListWindows {
            if !hasWindowCap {
                status = SipServiceProtocol.RpcErrDenied
            } else {
                status = ServeWindowsSnapshot(request.ClientSlot, request.ClientEndpoint, out r0, out r1)
            }
        } else if op == VulkanCapsuleProtocol.ShellOpQueryNetwork {
            if !hasWindowCap {
                status = SipServiceProtocol.RpcErrDenied
            } else {
                let dir ServiceSession? = _dir
                if dir == nil {
                    status = SipServiceProtocol.RpcErrPeerClosed
                } else {
                    let _ = Catalog.RefreshNetworkStatus(dir)
                    r0 = (uint64(Catalog.NetNicKind) << 32) | uint64(Catalog.NetIpv4)
                    let wifiVal = if Catalog.WifiInstalled {
                        1UL
                    } else {
                        0UL
                    }
                    r1 = (wifiVal << 32) | uint64(Catalog.WifiState)
                }
            }
        } else if op == VulkanCapsuleProtocol.ShellOpClipboardSet {
            if !hasWindowCap {
                status = SipServiceProtocol.RpcErrDenied
            } else {
                status = HandleClipboardSet(request.ClientRingAddress, request.Flags, uint32(a0 & 0xFFFFFFFFUL))
                r0 = uint64(_clipSeq)
                r1 = uint64(_clipLen)
            }
        } else if op == VulkanCapsuleProtocol.ShellOpClipboardGet {
            if !hasWindowCap {
                status = SipServiceProtocol.RpcErrDenied
            } else {
                status = HandleClipboardGet(
                    request.ClientSlot,
                    request.ClientEndpoint,
                    uint32(a0 & 0xFFFFFFFFUL),
                    out r0,
                    out r1,
                    out r2
                )
            }
        } else if op == VulkanCapsuleProtocol.ShellOpRequestPermission {
            if !hasWindowCap {
                status = SipServiceProtocol.RpcErrDenied
            } else {
                let desktop BasaltDesktopSession? = _desktop
                let control BasaltShellControlSession? = _control
                if desktop == nil || control == nil {
                    status = SipServiceProtocol.RpcErrPeerClosed
                } else {
                    var appNameLen uint32 = 0U
                    var pkgIdLen uint32 = 0U
                    var targetPathLen uint32 = 0U
                    BasaltDesktopWire.UnpackPermissionPayloadLengths(
                        a1,
                        out appNameLen,
                        out pkgIdLen,
                        out targetPathLen
                    )
                    let iconKind = BasaltAppIconKind(uint32(a0 >> 32))
                    var promptId uint32 = 0U
                    status = _trustedPrompt.Open(
                        desktop,
                        control,
                        DeskWidth,
                        DeskHeight,
                        UiScale,
                        request.ClientSlot,
                        request.Flags,
                        iconKind,
                        request.ClientRingAddress,
                        appNameLen,
                        pkgIdLen,
                        targetPathLen,
                        out promptId
                    )
                    r0 = uint64(promptId)
                    r1 = if status == SipServiceProtocol.RpcOk {
                        uint64(VulkanCapsuleProtocol.PromptStatePending)
                    } else {
                        0UL
                    }
                }
            }
        } else if op == VulkanCapsuleProtocol.ShellOpPollPermission {
            if !hasWindowCap {
                status = SipServiceProtocol.RpcErrDenied
            } else {
                let promptId = uint32(a0 & 0xFFFFFFFFUL)
                var pState uint32 = 0U
                status = _trustedPrompt.PollResult(
                    request.ClientSlot,
                    promptId,
                    (request.Flags & VulkanCapsuleProtocol.PromptOpCancel) != 0U,
                    out pState
                )
                r0 = uint64(promptId)
                r1 = uint64(pState)
            }
        } else if op == VulkanCapsuleProtocol.ShellOpOpenFilePicker {
            if !hasWindowCap {
                status = SipServiceProtocol.RpcErrDenied
            } else {
                let desktop BasaltDesktopSession? = _desktop
                let control BasaltShellControlSession? = _control
                if desktop == nil || control == nil {
                    status = SipServiceProtocol.RpcErrPeerClosed
                } else {
                    var titleLen uint32 = 0U
                    var startLen uint32 = 0U
                    BasaltDesktopWire.UnpackPickerPayloadLengths(a1, out titleLen, out startLen)
                    var pickerId uint32 = 0U
                    status = _filePicker.Open(
                        desktop,
                        control,
                        DeskWidth,
                        DeskHeight,
                        UiScale,
                        request.ClientSlot,
                        request.Flags,
                        request.ClientRingAddress,
                        titleLen,
                        startLen,
                        out pickerId
                    )
                    r0 = uint64(pickerId)
                    r1 = if status == SipServiceProtocol.RpcOk {
                        uint64(VulkanCapsuleProtocol.PromptStatePending)
                    } else {
                        0UL
                    }
                }
            }
        } else if op == VulkanCapsuleProtocol.ShellOpPollFilePicker {
            if !hasWindowCap {
                status = SipServiceProtocol.RpcErrDenied
            } else {
                let pickerId = uint32(a0 & 0xFFFFFFFFUL)
                var pkState uint32 = 0U
                status = _filePicker.PollResult(
                    request.ClientSlot,
                    pickerId,
                    (request.Flags & VulkanCapsuleProtocol.PromptOpCancel) != 0U,
                    out pkState
                )
                r0 = uint64(pickerId)
                r1 = uint64(pkState)
                if status == SipServiceProtocol.RpcOk && pkState == VulkanCapsuleProtocol.PromptStateAllowed {
                    status = DeliverFilePickerPath(request.ClientSlot, request.ClientEndpoint, out r2, out r3)
                }
            }
        } else {
            status = SipServiceProtocol.RpcErrInvalid
        }

        return RpcReply(status, r0, r1, r2, r3)
    }

    /// Updates the compositor chrome theme preset (`0..2`), persists preferences, and repaints open Shell overlays.
    /// @param themeId Target theme preset identifier (`0..2`).
    /// @returns RpcOk on success, or a negative RPC error code.
    public func SetTheme(themeId uint32) int32 {
        if themeId > VulkanCapsuleProtocol.CompThemeGraphiteLight {
            return SipServiceProtocol.RpcErrInvalid
        }
        let control BasaltShellControlSession? = _control
        if control == nil {
            return SipServiceProtocol.RpcErrPeerClosed
        }
        let st = control.SetTheme(themeId)
        if st != SipServiceProtocol.RpcOk {
            return st
        }
        let _ = Theme.SetTheme(themeId)
        Catalog.SavePrefs()
        RepaintAllOpenSurfaces()
        return SipServiceProtocol.RpcOk
    }

    /// Updates persisted display brightness, notification toast duration, and Do Not Disturb settings.
    /// @param brightness Brightness (`0`=keep, `20..100` unprivileged, `10..100` privileged).
    /// @param notifSeconds Toast duration (`0`=keep, `2..15`).
    /// @param dndMode `0`=keep, `1`=off, `2`=on.
    /// @param isPrivOrShell True for privileged `sys.shell` callers.
    /// @returns RpcOk on success, or a negative RPC error code.
    public func ApplyPrefs(brightness uint32, notifSeconds uint32, dndMode uint32, isPrivOrShell bool) int32 {
        if dndMode > 2U {
            return SipServiceProtocol.RpcErrInvalid
        }
        if brightness != 0U {
            let minBright = if isPrivOrShell {
                10U
            } else {
                20U
            }
            if brightness < minBright || brightness > 100U {
                return SipServiceProtocol.RpcErrInvalid
            }
            let control BasaltShellControlSession? = _control
            if control == nil {
                return SipServiceProtocol.RpcErrPeerClosed
            }
            let st = control.SetBrightness(brightness)
            if st != SipServiceProtocol.RpcOk {
                return st
            }
            Catalog.Brightness = brightness
        }
        if notifSeconds != 0U {
            if notifSeconds < 2U || notifSeconds > 15U {
                return SipServiceProtocol.RpcErrInvalid
            }
            Catalog.NotificationSeconds = notifSeconds
        }
        if dndMode == 1U {
            Catalog.DoNotDisturb = false
        } else if dndMode == 2U {
            Catalog.DoNotDisturb = true
            Catalog.ToastVisible = false
            Catalog.ToastExpireTsc = 0UL
            _startPanel.CloseToast()
        }
        Catalog.SavePrefs()
        if _startPanel.StartWindow != nil {
            _startPanel.Render()
        }
        return SipServiceProtocol.RpcOk
    }

    /// Toggles a Shell overlay surface (`1`=Start, `2`=Workspace Overview, `3`=Quick Settings).
    /// @param which Surface selector (`1..3`).
    /// @returns RpcOk on success, or a negative RPC error code.
    public func ToggleSurface(which uint32) int32 {
        let desktop BasaltDesktopSession? = _desktop
        let control BasaltShellControlSession? = _control
        if desktop == nil || control == nil {
            return SipServiceProtocol.RpcErrPeerClosed
        }
        if which == 1U {
            ToggleStart(desktop, control, StartPanelView.ModePinned)
            return SipServiceProtocol.RpcOk
        }
        if which == 2U {
            if _workspaces.WorkspaceWindow != nil {
                _workspaces.Close()
            } else {
                _startPanel.Close()
                _openEdge.IsStartOpen = false
                Catalog.RefreshWindows(control, _activeWs)
                let _ = _workspaces.Open(desktop, control, DeskWidth, DeskHeight, UiScale, FocusedWinId)
            }
            return SipServiceProtocol.RpcOk
        }
        if which == 3U {
            ToggleStart(desktop, control, StartPanelView.ModeQuickSettings)
            return SipServiceProtocol.RpcOk
        }
        return SipServiceProtocol.RpcErrInvalid
    }

    /// Handles bounded `UI.COMP` reconnection, drains queued SPSC events, updates toast expiry, and keeps polling tickless when idle.
    /// @param host Active service host instance.
    /// @returns True when at least one event, reconnect attempt, or toast transition occurred.
    public func OnPoll(host BasaltServiceHost) bool {
        if _compReconnectPending && _desktop == nil {
            let now = SipAbi.ReadTsc()
            if now >= _compNextRetryTsc {
                if AttachCompositor(host, false) {
                    _compReconnectPending = false
                    _compRetryCount = 0U
                    UpdatePollInterval(host)
                    return true
                }
                _compRetryCount = _compRetryCount + 1U
                if _compRetryCount >= MaxCompReconnectAttempts {
                    _compReconnectPending = false
                    UpdatePollInterval(host)
                } else {
                    _compNextRetryTsc = now + (_tscHz / 4UL)
                }
            }
            return false
        }

        let desktop BasaltDesktopSession? = _desktop
        let control BasaltShellControlSession? = _control
        let dir ServiceSession? = _dir
        if desktop == nil || control == nil || dir == nil {
            return false
        }
        var didWork = false
        var needEdgeRedraw = false
        var ev BasaltWindowEvent = default
        var drained int32 = 0
        while drained < 64 && desktop.PollEvent(out ev) {
            drained = drained + 1
            EventCount = EventCount + 1UL
            didWork = true
            HandleSingleEvent(desktop, control, dir, ev, ref needEdgeRedraw)
        }
        if Catalog.TickToast(SipAbi.ReadTsc()) {
            _startPanel.SyncToast(desktop, DeskWidth, DeskHeight, UiScale)
            UpdatePollInterval(host)
            didWork = true
        }
        if needEdgeRedraw {
            Catalog.RefreshWindows(control, _activeWs)
            Placements.OnWindowsRefreshed(control, DeskWidth, DeskHeight, UiScale)
            _openEdge.SyncMaximizedVisibility(desktop, Catalog.ActiveWorkspaceHasMaximized)
            let t0 = SipAbi.ReadTsc()
            _openEdge.Render()
            if _tscHz >= 1000000UL {
                LastFrameUs = (SipAbi.ReadTsc() - t0) / (_tscHz / 1000000UL)
            }
        }
        return didWork
    }

    /// Reclaims any active server-allocated snapshot VMO or prompt/picker state retained for disconnected <paramref name="clientSlot"/>.
    /// @param clientSlot Zero-based disconnected client session slot.
    public func OnClientDisconnected(clientSlot int32) void {
        _trustedPrompt.OnClientDisconnected(clientSlot)
        _filePicker.OnClientDisconnected(clientSlot)
        RevokeClientSnapshotVmo(clientSlot)
    }

    /// Handles closure of the `UI.COMP` wake endpoint by tearing down stale windows and scheduling bounded tickless reconnect instead of turning into a zombie.
    /// @param host Active service host instance.
    /// @param handle Closed extra wait handle.
    public func HandleExtraHandleClosed(host BasaltServiceHost, handle uint64) void {
        if handle != 0UL && handle == _eventWakeHandle {
            DisconnectCompositor(host)
            _compReconnectPending = true
            _compRetryCount = 0U
            _compNextRetryTsc = SipAbi.ReadTsc() + (_tscHz / 8UL)
            UpdatePollInterval(host)
        }
    }

    /// Tears down all shell overlays, persists clean session state, revokes all client snapshot VMOs, and disconnects from `UI.COMP`.
    /// @param host Active service host instance.
    public func Shutdown(host BasaltServiceHost) void {
        _compReconnectPending = false
        host.PollIntervalMs = 0UL
        let control BasaltShellControlSession? = _control
        if control != nil {
            Catalog.RefreshWindows(control, _activeWs)
        }
        Placements.SaveCleanSession()
        DisconnectCompositor(host)
        var i int32 = 0
        while i < _clientSnapVmo.Length {
            RevokeClientSnapshotVmo(i)
            i = i + 1
        }
    }

    /// Connects or reconnects to `UI.COMP`, subscribes to SPSC events, applies persisted theme and brightness, and builds Open Edge.
    /// @param host Active service host instance.
    /// @param isInitialBoot True during initial startup so pending session restore candidates are presented once.
    /// @returns True when attached cleanly.
    private func AttachCompositor(host BasaltServiceHost, isInitialBoot bool) bool {
        let dir ServiceSession? = _dir
        if dir == nil {
            LastInitError = 0xDEAD9001UL
            return false
        }
        var optDesktop BasaltDesktopSession? = nil
        if BasaltDesktopSession.Connect(dir, out optDesktop) != SipServiceProtocol.RpcOk || optDesktop == nil {
            LastInitError = 0xDEAD9002UL
            return false
        }
        let desktop BasaltDesktopSession = optDesktop
        let optControl BasaltShellControlSession? = BasaltShellControlSession.Attach(desktop)
        if optControl == nil {
            desktop.Dispose()
            LastInitError = 0xDEAD9002UL
            return false
        }
        let control BasaltShellControlSession = optControl
        if desktop.SubscribeEvents() != SipServiceProtocol.RpcOk {
            control.Dispose()
            desktop.Dispose()
            LastInitError = 0xDEAD9003UL
            return false
        }
        _desktop = desktop
        _control = control
        _eventWakeHandle = desktop.EventWaitHandle
        if _eventWakeHandle != 0UL {
            let _ = host.AddWaitHandle(_eventWakeHandle)
        }

        var geom BasaltDesktopGeometry = default
        if desktop.QueryDesktopGeometry(out geom) == SipServiceProtocol.RpcOk &&
            geom.Width >= 320U &&
            geom.Height >= 200U {
            DeskWidth = geom.Width
            DeskHeight = geom.Height
            UiScale = if geom.UiScale >= 2U {
                2U
            } else {
                1U
            }
            FocusedWinId = geom.FocusedWindowId
            _cursorX = geom.CursorX
            _cursorY = geom.CursorY
        } else {
            DeskWidth = 1024U
            DeskHeight = 768U
            UiScale = 1U
        }

        var wsCount uint32 = 1U
        var wsFocused uint32 = 0U
        var n0 uint64 = 0UL
        var n1 uint64 = 0UL
        let _ = desktop.QueryWorkspace(out _activeWs, out wsCount, out wsFocused, out n0, out n1)

        let _ = control.SetTheme(Theme.ActiveTheme)
        let _ = control.SetBrightness(Catalog.Brightness)
        Placements.ResetSeenWindows()
        Catalog.RefreshWindows(control, _activeWs)

        if !_openEdge.Initialize(desktop, control, DeskWidth, DeskHeight, UiScale) {
            LastInitError = 0xDEAD9004UL
            DisconnectCompositor(host)
            return false
        }
        if isInitialBoot && Placements.RestorePkgCount > 0 {
            let _ = _restore.Open(desktop, control, DeskWidth, DeskHeight, UiScale)
        }
        let t0 = SipAbi.ReadTsc()
        _openEdge.Render()
        _startPanel.SyncToast(desktop, DeskWidth, DeskHeight, UiScale)
        if _tscHz >= 1000000UL {
            LastFrameUs = (SipAbi.ReadTsc() - t0) / (_tscHz / 1000000UL)
        }
        return true
    }

    /// Tears down all overlay windows and releases the active `UI.COMP` session without stopping `UI.SHELL`.
    /// @param host Active service host instance.
    private func DisconnectCompositor(host BasaltServiceHost) void {
        if _eventWakeHandle != 0UL {
            host.RemoveWaitHandle(_eventWakeHandle)
            _eventWakeHandle = 0UL
        }
        _recovery.Close()
        _trustedPrompt.Close()
        _filePicker.Close()
        _restore.Close()
        _windowMenu.Close()
        _workspaces.Close()
        _switcher.Close()
        _startPanel.Close()
        _startPanel.CloseToast()
        _openEdge.Shutdown()
        let control BasaltShellControlSession? = _control
        if control != nil {
            control.Dispose()
            _control = nil
        }
        let desktop BasaltDesktopSession? = _desktop
        if desktop != nil {
            desktop.Dispose()
            _desktop = nil
        }
    }

    /// Updates `host.PollIntervalMs` so `UI.SHELL` stays pure tickless (`0`) whenever neither reconnect nor a live toast timer is active.
    /// @param host Active service host instance.
    private func UpdatePollInterval(host BasaltServiceHost) void {
        if _compReconnectPending {
            host.PollIntervalMs = 50UL
        } else if Catalog.ToastVisible {
            host.PollIntervalMs = 250UL
        } else {
            host.PollIntervalMs = 0UL
        }
    }

    /// Repaints all currently open shell surfaces after a theme change.
    private func RepaintAllOpenSurfaces() void {
        _openEdge.Render()
        if _startPanel.StartWindow != nil {
            _startPanel.Render()
        }
        if _switcher.SwitcherWindow != nil {
            _switcher.Render()
        }
        if _workspaces.WorkspaceWindow != nil {
            _workspaces.Render()
        }
        if _windowMenu.MenuWindow != nil {
            _windowMenu.Render()
        }
        if _recovery.OverlayWindow != nil {
            _recovery.Render()
        }
        if _trustedPrompt.PromptWindow != nil {
            _trustedPrompt.Render()
        }
        if _filePicker.PickerWindow != nil {
            _filePicker.Render()
        }
        if _restore.RestoreWindow != nil {
            _restore.Render()
        }
    }

    /// Routes one decoded compositor event to the matching overlay or action handler.
    /// @param desktop Connected `UI.COMP` desktop session.
    /// @param control Connected privileged `UI.COMP` shell control session.
    /// @param dir Connected `SUP.DIR` session.
    /// @param ev Decoded compositor event record.
    /// @param needEdgeRedraw Set true when Open Edge needs to repaint.
    private func HandleSingleEvent(
        desktop BasaltDesktopSession,
        control BasaltShellControlSession,
        dir ServiceSession,
        ev BasaltWindowEvent,
        ref needEdgeRedraw bool
    ) void {
        if ev.Kind == VulkanCapsuleProtocol.CompEventFocusChanged {
            if ev.IsFocused {
                FocusedWinId = ev.WindowId
            }
            needEdgeRedraw = true
            return
        }
        if ev.Kind == VulkanCapsuleProtocol.CompEventStateChanged {
            needEdgeRedraw = true
            return
        }
        if ev.Kind == VulkanCapsuleProtocol.CompEventWindowMenuRequested {
            Catalog.RefreshWindows(control, _activeWs)
            var geom BasaltDesktopGeometry = default
            if desktop.QueryDesktopGeometry(out geom) == SipServiceProtocol.RpcOk {
                _cursorX = geom.CursorX
                _cursorY = geom.CursorY
            }
            let _ = _windowMenu.Open(desktop, DeskWidth, DeskHeight, UiScale, ev.WindowId, _cursorX, _cursorY)
            return
        }
        if ev.Kind == VulkanCapsuleProtocol.CompEventShellAction {
            HandleShellAction(desktop, control, ev.Param0, ev.Param1, ev.Param2, ref needEdgeRedraw)
            return
        }
        if ev.Kind == VulkanCapsuleProtocol.CompEventPointerDown {
            let rec BasaltWindow? = _recovery.OverlayWindow
            if rec != nil && ev.WindowId == rec.WindowId {
                let _ = _recovery.HandleClick(desktop, control, ev.X, ev.Y)
                needEdgeRedraw = true
                return
            }
            let tp BasaltWindow? = _trustedPrompt.PromptWindow
            if tp != nil && ev.WindowId == tp.WindowId {
                let _ = _trustedPrompt.HandleClick(ev.X, ev.Y)
                needEdgeRedraw = true
                return
            }
            let fp BasaltWindow? = _filePicker.PickerWindow
            if fp != nil && ev.WindowId == fp.WindowId {
                let _ = _filePicker.HandleClick(ev.X, ev.Y)
                needEdgeRedraw = true
                return
            }
            let res BasaltWindow? = _restore.RestoreWindow
            if res != nil && ev.WindowId == res.WindowId {
                let _ = _restore.HandleClick(dir, ev.X, ev.Y)
                needEdgeRedraw = true
                return
            }
            let menu BasaltWindow? = _windowMenu.MenuWindow
            if menu != nil && ev.WindowId == menu.WindowId {
                let _ = _windowMenu.HandleClick(control, ev.Y)
                needEdgeRedraw = true
                return
            }
            let pop BasaltWindow? = _openEdge.PopoverWindow
            if pop != nil && ev.WindowId == pop.WindowId {
                let _ = _openEdge.HandlePopoverClick(control, ev.Y)
                needEdgeRedraw = true
                return
            }
            let edge BasaltWindow? = _openEdge.EdgeWindow
            if edge != nil && ev.WindowId == edge.WindowId {
                var toggleStart = false
                let _ = _openEdge.HandleClick(desktop, control, dir, ev.X, ev.Param2, out toggleStart)
                if toggleStart {
                    ToggleStart(desktop, control, StartPanelView.ModePinned)
                }
                needEdgeRedraw = true
                return
            }
            let start BasaltWindow? = _startPanel.StartWindow
            if start != nil && ev.WindowId == start.WindowId {
                var openWs = false
                var closeStart = false
                var themeChanged = false
                let _ = _startPanel.HandleClick(control, dir, ev.X, ev.Y, out openWs, out closeStart, out themeChanged)
                if themeChanged {
                    RepaintAllOpenSurfaces()
                }
                if closeStart {
                    _startPanel.Close()
                    _openEdge.IsStartOpen = false
                }
                if openWs {
                    Catalog.RefreshWindows(control, _activeWs)
                    let _ = _workspaces.Open(desktop, control, DeskWidth, DeskHeight, UiScale, FocusedWinId)
                }
                needEdgeRedraw = true
                return
            }
            let wsWin BasaltWindow? = _workspaces.WorkspaceWindow
            if wsWin != nil && ev.WindowId == wsWin.WindowId {
                let _ = _workspaces.HandleClick(control, ev.X, ev.Y)
                needEdgeRedraw = true
                return
            }
            return
        }
        if ev.Kind == VulkanCapsuleProtocol.CompEventPointerWheel {
            let fp BasaltWindow? = _filePicker.PickerWindow
            if fp != nil && ev.WindowId == fp.WindowId {
                let _ = _filePicker.HandleWheel(ev.DeltaY)
                return
            }
            let start BasaltWindow? = _startPanel.StartWindow
            if start != nil && ev.WindowId == start.WindowId {
                let _ = _startPanel.HandleWheel(ev.DeltaY)
                return
            }
            let wsWin BasaltWindow? = _workspaces.WorkspaceWindow
            if wsWin != nil && ev.WindowId == wsWin.WindowId {
                let _ = _workspaces.HandleWheel(ev.DeltaY)
            }
            return
        }
        if ev.Kind == VulkanCapsuleProtocol.CompEventKeyDown {
            let rec BasaltWindow? = _recovery.OverlayWindow
            if rec != nil {
                let _ = _recovery.HandleKey(desktop, control, ev.KeyCode)
                needEdgeRedraw = true
                return
            }
            let tp BasaltWindow? = _trustedPrompt.PromptWindow
            if tp != nil {
                let _ = _trustedPrompt.HandleKey(ev.KeyCode)
                needEdgeRedraw = true
                return
            }
            let fp BasaltWindow? = _filePicker.PickerWindow
            if fp != nil {
                let _ = _filePicker.HandleKey(ev.KeyCode)
                needEdgeRedraw = true
                return
            }
            let res BasaltWindow? = _restore.RestoreWindow
            if res != nil && _restore.HandleKey(ev.KeyCode) {
                needEdgeRedraw = true
                return
            }
            let wsWin BasaltWindow? = _workspaces.WorkspaceWindow
            if wsWin != nil && _workspaces.HandleKey(control, ev.KeyCode, ev.UnicodeChar) {
                needEdgeRedraw = true
                return
            }
            let start BasaltWindow? = _startPanel.StartWindow
            if start != nil {
                var closeStart = false
                if _startPanel.HandleKey(dir, ev.KeyCode, ev.UnicodeChar, out closeStart) {
                    if closeStart {
                        _startPanel.Close()
                        _openEdge.IsStartOpen = false
                    }
                    needEdgeRedraw = true
                }
                return
            }
            if ev.KeyCode == 0x1BU {
                _openEdge.ClosePopover()
                _windowMenu.Close()
                _workspaces.Close()
                _switcher.Close()
            }
        }
    }

    /// Dispatches privileged compositor `ShellAction*` notifications.
    /// @param desktop Connected `UI.COMP` desktop session.
    /// @param control Connected privileged `UI.COMP` shell control session.
    /// @param action Action code (`ShellAction*`).
    /// @param param1 Primary action parameter.
    /// @param param2 Secondary action flags.
    /// @param needEdgeRedraw Set true when Open Edge needs to repaint.
    private func HandleShellAction(
        desktop BasaltDesktopSession,
        control BasaltShellControlSession,
        action uint32,
        param1 uint32,
        param2 uint32,
        ref needEdgeRedraw bool
    ) void {
        if action == VulkanCapsuleProtocol.ShellActionToggleStart {
            if Catalog.ActiveWorkspaceHasMaximized {
                _openEdge.RevealOverMaximized(desktop)
            }
            ToggleStart(desktop, control, StartPanelView.ModePinned)
            needEdgeRedraw = true
        } else if action == VulkanCapsuleProtocol.ShellActionRevealOpenEdge {
            _openEdge.RevealOverMaximized(desktop)
            needEdgeRedraw = true
        } else if action == VulkanCapsuleProtocol.ShellActionSwitcherOpen {
            Catalog.RefreshWindows(control, _activeWs)
            let _ = _switcher.Open(desktop, DeskWidth, DeskHeight, UiScale)
        } else if action == VulkanCapsuleProtocol.ShellActionSwitcherStep {
            _switcher.Step(
                if param1 == 0xFFFFFFFFU {
                    -1
                } else {
                    1
                }
            )
        } else if action == VulkanCapsuleProtocol.ShellActionSwitcherCommit {
            _switcher.Commit(control)
            needEdgeRedraw = true
        } else if action == VulkanCapsuleProtocol.ShellActionSwitcherCancel {
            _switcher.Close()
        } else if action == VulkanCapsuleProtocol.ShellActionSwitcherPinJump {
            _switcher.Close()
            needEdgeRedraw = true
        } else if action == VulkanCapsuleProtocol.ShellActionWorkspaceOverview {
            if _workspaces.WorkspaceWindow != nil {
                _workspaces.Close()
            } else {
                _startPanel.Close()
                _openEdge.IsStartOpen = false
                Catalog.RefreshWindows(control, _activeWs)
                let _ = _workspaces.Open(desktop, control, DeskWidth, DeskHeight, UiScale, FocusedWinId)
            }
        } else if action == VulkanCapsuleProtocol.ShellActionWorkspaceChanged {
            _activeWs = param1
            needEdgeRedraw = true
        } else if action == VulkanCapsuleProtocol.ShellActionAttentionChanged ||
            action == VulkanCapsuleProtocol.ShellActionWindowListChanged {
            needEdgeRedraw = true
        } else if action == VulkanCapsuleProtocol.ShellActionFullscreenRecovery {
            Catalog.RefreshWindows(control, _activeWs)
            _openEdge.RevealOverMaximized(desktop)
            let _ = _recovery.Open(desktop, control, DeskWidth, DeskHeight, UiScale, param1, param2)
            needEdgeRedraw = true
        } else if action == VulkanCapsuleProtocol.ShellActionDisplayChanged {
            var geom BasaltDesktopGeometry = default
            if desktop.QueryDesktopGeometry(out geom) == SipServiceProtocol.RpcOk &&
                geom.Width >= 320U &&
                geom.Height >= 200U {
                DeskWidth = geom.Width
                DeskHeight = geom.Height
                UiScale = if geom.UiScale >= 2U {
                    2U
                } else {
                    1U
                }
            }
            _windowMenu.Close()
            _startPanel.Close()
            _switcher.Close()
            _workspaces.Close()
            _openEdge.ClosePopover()
            _openEdge.IsStartOpen = false
            let _ = _openEdge.Initialize(desktop, control, DeskWidth, DeskHeight, UiScale)
            RepaintAllOpenSurfaces()
            needEdgeRedraw = true
        }
    }

    /// Opens Start at <paramref name="mode"/> or closes it if already open in that mode.
    /// @param desktop Connected `UI.COMP` desktop session.
    /// @param control Connected privileged `UI.COMP` shell control session.
    /// @param mode Target Start panel mode.
    private func ToggleStart(desktop BasaltDesktopSession, control BasaltShellControlSession, mode uint32) void {
        if _startPanel.StartWindow != nil && _startPanel.ActiveMode == mode {
            _startPanel.Close()
            _openEdge.IsStartOpen = false
            return
        }
        _workspaces.Close()
        _windowMenu.Close()
        _openEdge.ClosePopover()
        let dir ServiceSession? = _dir
        if dir != nil {
            Catalog.RefreshInstalledApps(dir)
            if mode == StartPanelView.ModeQuickSettings {
                let _ = Catalog.RefreshNetworkStatus(dir)
            }
        }
        _openEdge.IsStartOpen = _startPanel.Open(
            desktop,
            control,
            DeskWidth,
            DeskHeight,
            UiScale,
            mode,
            _openEdge.BarHeight()
        )
    }

    /// Populates a server-allocated VMO from `SUP.DIR` `DirOpListServices` and transfers a ReadOnly grant to <paramref name="clientEp"/>.
    /// @param clientSlot Calling client slot index.
    /// @param clientEp Calling client channel endpoint.
    /// @param outCount Receives service entry count.
    /// @param outVmoBytes Receives page-aligned VMO byte size.
    /// @returns Signed RPC status code.
    private func ServeServicesSnapshot(
        clientSlot int32,
        clientEp uint64,
        out outCount uint64,
        out outVmoBytes uint64
    ) int32 {
        outCount = 0UL
        outVmoBytes = 0UL
        let dir ServiceSession? = _dir
        if dir == nil {
            return SipServiceProtocol.RpcErrPeerClosed
        }
        let vmoBytes uint64 = 4096UL
        var rootVmo uint64 = 0UL
        if SipAbi.VmoCreate(vmoBytes, out rootVmo) != 0L || rootVmo == 0UL {
            return SipServiceProtocol.RpcErrNoSpace
        }
        let rwRights = SipAbi.RightsRead | SipAbi.RightsWrite | SipAbi.RightsMap | SipAbi.RightsTransfer
        var rwGrant uint64 = 0UL
        if SipAbi.VmoGrant(rootVmo, rwRights, out rwGrant) != 0L || !dir.SendHandle(rwGrant) {
            if rwGrant != 0UL {
                let _ = SipAbi.CapRevoke(rwGrant, 1UL)
            }
            let _ = SipAbi.CapRevoke(rootVmo, 1UL)
            return SipServiceProtocol.RpcErrPeerClosed
        }
        let reply = dir.Call(SipServiceProtocol.DirOpListServices)
        if !reply.IsOk {
            let _ = SipAbi.CapRevoke(rootVmo, 1UL)
            return reply.Status
        }
        return DeliverReadOnlySnapshot(
            clientSlot,
            clientEp,
            rootVmo,
            reply.Res0,
            vmoBytes,
            out outCount,
            out outVmoBytes
        )
    }

    /// Populates a server-allocated VMO from `SUP.DIR` `DirOpPkgList` and transfers a ReadOnly grant to <paramref name="clientEp"/>.
    /// @param clientSlot Calling client slot index.
    /// @param clientEp Calling client channel endpoint.
    /// @param outCount Receives installed package record count.
    /// @param outVmoBytes Receives page-aligned VMO byte size.
    /// @returns Signed RPC status code.
    private func ServePackagesSnapshot(
        clientSlot int32,
        clientEp uint64,
        out outCount uint64,
        out outVmoBytes uint64
    ) int32 {
        outCount = 0UL
        outVmoBytes = 0UL
        let dir ServiceSession? = _dir
        if dir == nil {
            return SipServiceProtocol.RpcErrPeerClosed
        }
        let vmoBytes = BasaltSystemDirectory.MaxPkgListVmoBytes
        var rootVmo uint64 = 0UL
        if SipAbi.VmoCreate(vmoBytes, out rootVmo) != 0L || rootVmo == 0UL {
            return SipServiceProtocol.RpcErrNoSpace
        }
        let rwRights = SipAbi.RightsRead | SipAbi.RightsWrite | SipAbi.RightsMap | SipAbi.RightsTransfer
        var rwGrant uint64 = 0UL
        if SipAbi.VmoGrant(rootVmo, rwRights, out rwGrant) != 0L || !dir.SendHandle(rwGrant) {
            if rwGrant != 0UL {
                let _ = SipAbi.CapRevoke(rwGrant, 1UL)
            }
            let _ = SipAbi.CapRevoke(rootVmo, 1UL)
            return SipServiceProtocol.RpcErrPeerClosed
        }
        let reply = dir.Call(SipServiceProtocol.DirOpPkgList, 0U, vmoBytes)
        if !reply.IsOk {
            let _ = SipAbi.CapRevoke(rootVmo, 1UL)
            return reply.Status
        }
        return DeliverReadOnlySnapshot(
            clientSlot,
            clientEp,
            rootVmo,
            reply.Res0,
            vmoBytes,
            out outCount,
            out outVmoBytes
        )
    }

    /// Populates a server-allocated VMO from `UI.COMP` `CompOpListWindows` and transfers a ReadOnly grant to <paramref name="clientEp"/>.
    /// @param clientSlot Calling client slot index.
    /// @param clientEp Calling client channel endpoint.
    /// @param outCount Receives active window record count.
    /// @param outVmoBytes Receives page-aligned VMO byte size.
    /// @returns Signed RPC status code.
    private func ServeWindowsSnapshot(
        clientSlot int32,
        clientEp uint64,
        out outCount uint64,
        out outVmoBytes uint64
    ) int32 {
        outCount = 0UL
        outVmoBytes = 0UL
        let control BasaltShellControlSession? = _control
        if control == nil {
            return SipServiceProtocol.RpcErrPeerClosed
        }
        let compSvc ServiceSession? = control.Session
        if compSvc == nil || !compSvc.IsConnected {
            return SipServiceProtocol.RpcErrPeerClosed
        }
        let vmoBytes = BasaltDesktopWire.MaxListWindowsVmoBytes
        var rootVmo uint64 = 0UL
        if SipAbi.VmoCreate(vmoBytes, out rootVmo) != 0L || rootVmo == 0UL {
            return SipServiceProtocol.RpcErrNoSpace
        }
        let rwRights = SipAbi.RightsRead | SipAbi.RightsWrite | SipAbi.RightsMap | SipAbi.RightsTransfer
        var rwGrant uint64 = 0UL
        if SipAbi.VmoGrant(rootVmo, rwRights, out rwGrant) != 0L || !compSvc.SendHandle(rwGrant) {
            if rwGrant != 0UL {
                let _ = SipAbi.CapRevoke(rwGrant, 1UL)
            }
            let _ = SipAbi.CapRevoke(rootVmo, 1UL)
            return SipServiceProtocol.RpcErrPeerClosed
        }
        let reply = compSvc.Call(VulkanCapsuleProtocol.CompOpListWindows, 0U, vmoBytes)
        if !reply.IsOk {
            let _ = SipAbi.CapRevoke(rootVmo, 1UL)
            return reply.Status
        }
        return DeliverReadOnlySnapshot(
            clientSlot,
            clientEp,
            rootVmo,
            reply.Res0,
            vmoBytes,
            out outCount,
            out outVmoBytes
        )
    }

    /// Updates or clears the shared UTF-8 desktop clipboard buffer from client ring bytes.
    /// @param ringAddr Client session ring base virtual address.
    /// @param flags Zero to replace, `ClipboardFlagAppend` to append, or `ClipboardFlagClear` to clear.
    /// @param byteLen Number of UTF-8 bytes staged at `RingPathOffset`.
    /// @returns Signed RPC status code.
    private func HandleClipboardSet(ringAddr uint64, flags uint32, byteLen uint32) int32 {
        if (flags & VulkanCapsuleProtocol.ClipboardFlagClear) != 0U {
            _clipLen = 0
            _clipSeq = _clipSeq + 1U
            return SipServiceProtocol.RpcOk
        }
        if ringAddr == 0UL || uint64(byteLen) > SipServiceProtocol.RingPathMaxBytes {
            return SipServiceProtocol.RpcErrInvalid
        }
        let writePos int32 = if (flags & VulkanCapsuleProtocol.ClipboardFlagAppend) != 0U {
            _clipLen
        } else {
            0
        }
        let maxBytes = int32(VulkanCapsuleProtocol.ClipboardMaxBytes)
        let rem = maxBytes - writePos
        let toCopy = if int32(byteLen) < rem {
            int32(byteLen)
        } else {
            rem
        }
        let srcBase = ringAddr + SipServiceProtocol.RingPathOffset
        var i int32 = 0
        while i < toCopy {
            _clipBuf[writePos + i] = SipAbi.ReadU8(srcBase + uint64(i))
            i = i + 1
        }
        _clipLen = writePos + toCopy
        _clipSeq = _clipSeq + 1U
        return SipServiceProtocol.RpcOk
    }

    /// Transfers the shared UTF-8 clipboard buffer in a server-allocated 4 KB RO VMO when newer than <paramref name="knownSeq"/>.
    /// @param clientSlot Calling client slot index.
    /// @param clientEp Calling client channel endpoint.
    /// @param knownSeq Last sequence number observed by the caller (0 always fetches).
    /// @param outSeq Receives the active clipboard sequence number.
    /// @param outLen Receives the active clipboard byte length.
    /// @param outVmoBytes Receives 4096 when a RO VMO grant was sent, or 0 otherwise.
    /// @returns Signed RPC status code.
    private func HandleClipboardGet(
        clientSlot int32,
        clientEp uint64,
        knownSeq uint32,
        out outSeq uint64,
        out outLen uint64,
        out outVmoBytes uint64
    ) int32 {
        outSeq = uint64(_clipSeq)
        outLen = uint64(_clipLen)
        outVmoBytes = 0UL
        if _clipLen <= 0 || (knownSeq != 0U && knownSeq == _clipSeq) {
            return SipServiceProtocol.RpcOk
        }
        let vmoBytes uint64 = 4096UL
        var rootVmo uint64 = 0UL
        if SipAbi.VmoCreate(vmoBytes, out rootVmo) != 0L || rootVmo == 0UL {
            return SipServiceProtocol.RpcErrNoSpace
        }
        let scratchVa = BasaltVaAllocator.Allocate(vmoBytes)
        if scratchVa == 0UL {
            let _ = SipAbi.CapRevoke(rootVmo, 1UL)
            return SipServiceProtocol.RpcErrNoSpace
        }
        var mapped uint64 = 0UL
        if SipAbi.VmoMap(0UL, rootVmo, scratchVa, 0UL, vmoBytes, SipAbi.ProtReadWrite, out mapped) != 0L {
            BasaltVaAllocator.Release(scratchVa, vmoBytes)
            let _ = SipAbi.CapRevoke(rootVmo, 1UL)
            return SipServiceProtocol.RpcErrNoSpace
        }
        var i int32 = 0
        while i < _clipLen {
            SipAbi.WriteU8(mapped + uint64(i), _clipBuf[i])
            i = i + 1
        }
        SipAbi.MemoryFence()
        let _ = SipAbi.VmoUnmap(0UL, rootVmo, mapped, 0UL, vmoBytes)
        BasaltVaAllocator.Release(scratchVa, vmoBytes)
        var dummyCount uint64 = 0UL
        let st = DeliverReadOnlySnapshot(
            clientSlot,
            clientEp,
            rootVmo,
            uint64(_clipLen),
            vmoBytes,
            out dummyCount,
            out outVmoBytes
        )
        outLen = dummyCount
        return st
    }

    /// Transfers the selected file picker UTF-8 path in a server-allocated 4 KB RO VMO.
    /// @param clientSlot Calling client slot index.
    /// @param clientEp Calling client channel endpoint.
    /// @param outPathLen Receives the selected UTF-8 path byte length.
    /// @param outVmoBytes Receives 4096 when a RO VMO grant was sent.
    /// @returns Signed RPC status code.
    private func DeliverFilePickerPath(
        clientSlot int32,
        clientEp uint64,
        out outPathLen uint64,
        out outVmoBytes uint64
    ) int32 {
        outPathLen = 0UL
        outVmoBytes = 0UL
        let vmoBytes uint64 = 4096UL
        var rootVmo uint64 = 0UL
        if SipAbi.VmoCreate(vmoBytes, out rootVmo) != 0L || rootVmo == 0UL {
            return SipServiceProtocol.RpcErrNoSpace
        }
        let scratchVa = BasaltVaAllocator.Allocate(vmoBytes)
        if scratchVa == 0UL {
            let _ = SipAbi.CapRevoke(rootVmo, 1UL)
            return SipServiceProtocol.RpcErrNoSpace
        }
        var mapped uint64 = 0UL
        if SipAbi.VmoMap(0UL, rootVmo, scratchVa, 0UL, vmoBytes, SipAbi.ProtReadWrite, out mapped) != 0L {
            BasaltVaAllocator.Release(scratchVa, vmoBytes)
            let _ = SipAbi.CapRevoke(rootVmo, 1UL)
            return SipServiceProtocol.RpcErrNoSpace
        }
        let copied = _filePicker.CopySelectedPathAndClear(mapped, 256)
        SipAbi.MemoryFence()
        let _ = SipAbi.VmoUnmap(0UL, rootVmo, mapped, 0UL, vmoBytes)
        BasaltVaAllocator.Release(scratchVa, vmoBytes)
        return DeliverReadOnlySnapshot(
            clientSlot,
            clientEp,
            rootVmo,
            uint64(copied),
            vmoBytes,
            out outPathLen,
            out outVmoBytes
        )
    }

    /// Derives a ReadOnly grant from <paramref name="rootVmo"/>, retains the root under <paramref name="clientSlot"/>, and sends the grant to <paramref name="clientEp"/>.
    /// @param clientSlot Calling client slot index.
    /// @param clientEp Calling client channel endpoint.
    /// @param rootVmo Populated server-owned root VMO handle.
    /// @param count Record count stored in <paramref name="rootVmo"/>.
    /// @param vmoBytes Page-aligned byte length of <paramref name="rootVmo"/>.
    /// @param outCount Receives <paramref name="count"/>.
    /// @param outVmoBytes Receives <paramref name="vmoBytes"/>.
    /// @returns Signed RPC status code.
    private func DeliverReadOnlySnapshot(
        clientSlot int32,
        clientEp uint64,
        rootVmo uint64,
        count uint64,
        vmoBytes uint64,
        out outCount uint64,
        out outVmoBytes uint64
    ) int32 {
        outCount = 0UL
        outVmoBytes = 0UL
        if count == 0UL {
            let _ = SipAbi.CapRevoke(rootVmo, 1UL)
            return SipServiceProtocol.RpcOk
        }
        if !EnsureClientSnapCapacity(clientSlot + 1) {
            let _ = SipAbi.CapRevoke(rootVmo, 1UL)
            return SipServiceProtocol.RpcErrNoSpace
        }
        let roRights = SipAbi.RightsRead | SipAbi.RightsMap | SipAbi.RightsTransfer
        var roGrant uint64 = 0UL
        if SipAbi.VmoGrant(rootVmo, roRights, out roGrant) != 0L || roGrant == 0UL {
            let _ = SipAbi.CapRevoke(rootVmo, 1UL)
            return SipServiceProtocol.RpcErrDenied
        }
        RevokeClientSnapshotVmo(clientSlot)
        if !SipServiceProtocol.SendHandleBlocking(clientEp, roGrant) {
            let _ = SipAbi.CapRevoke(roGrant, 1UL)
            let _ = SipAbi.CapRevoke(rootVmo, 1UL)
            return SipServiceProtocol.RpcErrPeerClosed
        }
        _clientSnapVmo[clientSlot] = rootVmo
        outCount = count
        outVmoBytes = vmoBytes
        return SipServiceProtocol.RpcOk
    }

    /// Revokes any retained snapshot root VMO for <paramref name="clientSlot"/>.
    /// @param clientSlot Zero-based client slot index.
    private func RevokeClientSnapshotVmo(clientSlot int32) void {
        if clientSlot >= 0 && clientSlot < _clientSnapVmo.Length {
            let h = _clientSnapVmo[clientSlot]
            if h != 0UL {
                let _ = SipAbi.CapRevoke(h, 1UL)
                _clientSnapVmo[clientSlot] = 0UL
            }
        }
    }

    /// Grows <see cref="_clientSnapVmo"/> dynamically to hold <paramref name="minCap"/> slots.
    /// @param minCap Minimum required client slot capacity.
    /// @returns True when capacity is available.
    private func EnsureClientSnapCapacity(minCap int32) bool {
        if minCap <= 0 {
            return false
        }
        if minCap <= _clientSnapVmo.Length {
            return true
        }
        var nextCap = _clientSnapVmo.Length * 2
        while nextCap < minCap {
            nextCap = nextCap * 2
        }
        let next = [nextCap]uint64{}
        var i int32 = 0
        while i < _clientSnapVmo.Length {
            next[i] = _clientSnapVmo[i]
            i = i + 1
        }
        let old = _clientSnapVmo
        _clientSnapVmo = next
        SipHeap.Release(old)
        return true
    }
}
