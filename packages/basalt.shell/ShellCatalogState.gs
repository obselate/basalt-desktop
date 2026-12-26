package Basalt.Sip.Shell

import Basalt.Desktop.Sdk
import Basalt.Sdk
import Basalt.Sdk.Abi
import Basalt.Sip.Common

/// Instance-scoped dynamic state store for installed applications, preferences, live network telemetry, window snapshots, and notification history.
public class ShellCatalogState {
    /// Maximum stored bytes per ASCII package identifier.
    public const AppIdStride int32 = 48

    /// Maximum stored bytes per short display label.
    public const AppLabelStride int32 = 24

    /// Upper anti-DoS ceiling on dynamically discovered catalog applications.
    public const MaxAppsCap int32 = 256

    /// Upper anti-DoS ceiling on dynamically fetched compositor windows.
    public const MaxWindowsCap int32 = 512

    /// Upper anti-DoS ceiling on dynamically fetched Supervisor service entries.
    public const MaxServicesCap int32 = 128

    /// Upper anti-DoS ceiling on dynamically fetched installed package records.
    public const MaxPackagesCap int32 = 256

    /// Maximum number of user-created Start panel app folders.
    public const MaxFolders int32 = 8

    /// Maximum stored ASCII bytes per Start panel folder name.
    public const FolderNameStride int32 = 16

    /// Number of ring slots in notification history.
    public const MaxNotifications int32 = 32

    /// Maximum ASCII bytes per notification message.
    public const NotifTextStride int32 = 64

    /// Current allocated capacity of the growable app catalog arrays.
    public var AppCapacity int32 = 16

    /// Number of registered applications in the catalog.
    public var AppCount int32 = 0

    /// Per-app ASCII package ID byte buffer (`AppCapacity * AppIdStride`).
    public var AppIds[]uint8 = [768]uint8{}

    /// Per-app package ID byte lengths.
    public var AppIdLens[]int32 = [16]int32{}

    /// Per-app canonical 64-bit FNV-1a lowercase group tag (`BasaltDesktopWire.ComputeAppGroupTag`).
    public var AppGroupTags[]uint64 = [16]uint64{}

    /// Per-app display label byte buffer (`AppCapacity * AppLabelStride`).
    public var AppLabels[]uint8 = [384]uint8{}

    /// Per-app display label byte lengths.
    public var AppLabelLens[]int32 = [16]int32{}

    /// Per-app pinned flag (1 when pinned to Start and Open Edge).
    public var AppPinned[]uint32 = [16]uint32{}

    /// Per-app Start folder assignment (`0`=ungrouped, `1..MaxFolders`=1-based folder identifier).
    public var AppFolder[]uint32 = [16]uint32{}

    /// Active flag per Start panel folder slot (`1` when populated).
    public var FolderActive[]uint32 = [8]uint32{}

    /// Flat ASCII folder name storage (`MaxFolders * FolderNameStride`).
    public var FolderNames[]uint8 = [128]uint8{}

    /// Valid ASCII byte lengths per folder slot.
    public var FolderNameLens[]int32 = [8]int32{}

    /// Per-app active window count from the latest `ListWindows` refresh.
    public var AppWinCount[]int32 = [16]int32{}

    /// Per-app most-recently-focused window ID across refreshes.
    public var AppLastWinId[]uint32 = [16]uint32{}

    /// Per-app attention indicator flag (1 when any owned window requests attention).
    public var AppAttention[]uint32 = [16]uint32{}

    /// Cached compositor window metadata records populated by <see cref="RefreshWindows"/>.
    public var Windows[]BasaltWindowInfo = [64]BasaltWindowInfo{}

    /// Number of valid entries in <see cref="Windows"/>.
    public var WindowCount int32 = 0

    /// Cached Supervisor service entries populated by <see cref="RefreshServices"/>.
    public var Services[]BasaltServiceEntry = [64]BasaltServiceEntry{}

    /// Number of valid entries in <see cref="Services"/>.
    public var ServiceCount int32 = 0

    /// Cached installed package records populated by <see cref="RefreshInstalledApps"/>.
    public var Packages[]BasaltPackageSummary = [32]BasaltPackageSummary{}

    /// Number of valid entries in <see cref="Packages"/>.
    public var PackageCount int32 = 0

    /// True when any visible non-overlay window on the active workspace is maximized or fullscreen.
    public var ActiveWorkspaceHasMaximized bool = false

    /// Persisted display dimming brightness percentage (`10..100`).
    public var Brightness uint32 = 100U

    /// Active NIC kind reported by `NET.IP` (`InputNetworkProtocol.NicKind*`).
    public var NetNicKind uint32 = 0U

    /// Active local IPv4 address reported by `NET.IP`.
    public var NetIpv4 uint32 = 0U

    /// True when optional `SVC.WIFI` answered `WifiOpQueryStatus`.
    public var WifiInstalled bool = false

    /// Active Wi-Fi station state code reported by `SVC.WIFI` (`6`=Connected, `1`=Scanning).
    public var WifiState uint32 = 0U

    /// Do Not Disturb toggle suppressing live toast overlays.
    public var DoNotDisturb bool = false

    /// Configurable live toast display duration in seconds (`2..15`).
    public var NotificationSeconds uint32 = 5U

    /// Cumulative notifications appended to the history ring.
    public var NotifTotal int32 = 0

    /// Unread notification count shown in Start header.
    public var NotifUnread int32 = 0

    /// Circular notification ASCII text buffer (`MaxNotifications * NotifTextStride`).
    public var NotifTexts[]uint8 = [2048]uint8{}

    /// Byte lengths per notification slot.
    public var NotifLens[]int32 = [32]int32{}

    /// Optional associated window ID per notification slot.
    public var NotifWinIds[]uint32 = [32]uint32{}

    /// Notification action category (`0`=info, `1`=network, `2`=focus window).
    public var NotifKinds[]uint32 = [32]uint32{}

    /// True while a single temporary toast notification is actively visible.
    public var ToastVisible bool = false

    /// History slot index of the active toast notification.
    public var ToastSlot int32 = 0

    /// Calibrated TSC expiration timestamp for the active toast.
    public var ToastExpireTsc uint64 = 0UL

    /// Shared shell theme palette reference.
    private var _theme ShellTheme

    /// Scoped `/apps/basalt.shell` filesystem client, or nil when unavailable.
    private var _appFs BasaltFs? = nil

    /// Reusable per-app MRU scratch array matching <see cref="AppCapacity"/>.
    private var _bestMru[]uint32 = [16]uint32{}

    /// Reusable 16-byte preference persistence buffer.
    private var _cfgBuf[]uint8 = [16]uint8{}

    /// Reusable 1024-byte persistence buffer for `/data/folders.cfg`.
    private var _folderCfgBuf[]uint8 = [1024]uint8{}

    /// Reusable 48-byte ASCII staging buffer for package ID comparisons.
    private var _tmpId[]uint8 = [48]uint8{}

    /// Reusable 64-byte ASCII staging buffer for window title fallback matching.
    private var _tmpTitle[]uint8 = [64]uint8{}

    /// Initializes a new shell catalog state instance bound to <paramref name="theme"/>.
    /// @param theme Active <see cref="ShellTheme"/> instance.
    public init(theme ShellTheme) {
        _theme = theme
    }

    /// Initializes default pinned entries, loads persisted preferences, discovers installed apps, and posts the boot ready toast.
    /// @param appFs Optional scoped filesystem facade.
    /// @param dir Connected `SUP.DIR` session.
    /// @param tscHz Calibrated monotonic TSC frequency in Hertz.
    public func Initialize(appFs BasaltFs?, dir ServiceSession, tscHz uint64) void {
        _appFs = appFs
        AppCount = 0
        NotifTotal = 0
        NotifUnread = 0
        ToastVisible = false
        ToastExpireTsc = 0UL
        WindowCount = 0
        ServiceCount = 0
        PackageCount = 0
        ActiveWorkspaceHasMaximized = false

        AddDefaultApp("basalt.terminal", "Terminal", 1U)
        AddDefaultApp("basalt.files", "Files", 1U)
        AddDefaultApp("basalt.sysmon", "System", 1U)
        AddDefaultApp("basalt.settings", "Settings", 1U)

        ResetFolders()
        LoadPrefs()
        RefreshInstalledApps(dir)
        LoadFolders()
        RefreshServices(dir)
        PushNotification("Basalt Desktop ready", 0U, 0U, SipAbi.ReadTsc(), tscHz)
    }

    /// Loads persisted theme, Do Not Disturb, toast duration, and display brightness from `/data/theme.cfg`.
    private func LoadPrefs() void {
        let fs BasaltFs? = _appFs
        if fs == nil {
            return
        }
        var bytesRead int32 = 0
        if fs.ReadAllBytes("/data/theme.cfg", _cfgBuf, out bytesRead) == SipServiceProtocol.RpcOk && bytesRead >= 1 {
            let b = _cfgBuf[0]
            if b >= 48U && b <= 50U {
                let _ = _theme.SetTheme(uint32(b - 48U))
            }
            if bytesRead >= 3 && (_cfgBuf[2] == 48U || _cfgBuf[2] == 49U) {
                DoNotDisturb = _cfgBuf[2] == 49U
            }
            if bytesRead >= 4 {
                let dByte = _cfgBuf[3]
                if dByte >= 50U && dByte <= 57U {
                    NotificationSeconds = uint32(dByte - 48U)
                } else if dByte >= 65U && dByte <= 70U {
                    NotificationSeconds = uint32(10U + (dByte - 65U))
                }
            }
            if bytesRead >= 5 && _cfgBuf[4] >= 10U && _cfgBuf[4] <= 100U {
                Brightness = uint32(_cfgBuf[4])
            }
        }
    }

    /// Persists active theme, Do Not Disturb, notification toast duration, and brightness to `/data/theme.cfg`.
    public func SavePrefs() void {
        let fs BasaltFs? = _appFs
        if fs == nil {
            return
        }
        _cfgBuf[0] = uint8(48U + (_theme.ActiveTheme % 3U))
        _cfgBuf[1] = 10U
        _cfgBuf[2] = if DoNotDisturb {
            49U
        } else {
            48U
        }
        let dur = if NotificationSeconds < 2U {
            2U
        } else if NotificationSeconds > 15U {
            15U
        } else {
            NotificationSeconds
        }
        _cfgBuf[3] = if dur <= 9U {
            uint8(48U + dur)
        } else {
            uint8(65U + (dur - 10U))
        }
        let effBright = if Brightness < 10U {
            10U
        } else if Brightness > 100U {
            100U
        } else {
            Brightness
        }
        _cfgBuf[4] = uint8(effBright)
        let _ = fs.WriteAllBytes("/data", "theme.cfg", _cfgBuf, 5)
    }

    /// Queries live `NET.IP` and optional `SVC.WIFI` status over `SUP.DIR`.
    /// @param dir Connected `SUP.DIR` session holding `net.client`.
    /// @returns True when `NET.IP` answered `NetOpQueryNic`.
    public func RefreshNetworkStatus(dir ServiceSession) bool {
        NetNicKind = InputNetworkProtocol.NicKindNone
        NetIpv4 = 0U
        var ok = false
        var netSvc ServiceSession? = nil
        if ServiceSession.Connect(dir, InputNetworkProtocol.ServiceTagNetIp, out netSvc) == SipServiceProtocol.RpcOk &&
            netSvc != nil {
            let r0 = netSvc.Call(InputNetworkProtocol.NetOpQueryNic, 0U, 0UL)
            let r1 = netSvc.Call(InputNetworkProtocol.NetOpQueryNic, 0U, 1UL)
            if r0.IsOk {
                NetIpv4 = uint32(r0.Res2 & 0xFFFFFFFFUL)
                ok = true
            }
            if r1.IsOk {
                NetNicKind = uint32(r1.Res0 & 0xFFFFFFFFUL)
            }
            netSvc.Dispose()
        }
        WifiInstalled = false
        WifiState = 0U
        var wifiSvc ServiceSession? = nil
        if ServiceSession.Connect(
            dir,
            InputNetworkProtocol.ServiceTagSvcWifi,
            out wifiSvc
        ) == SipServiceProtocol.RpcOk &&
            wifiSvc != nil {
            let wReply = wifiSvc.Call(1U)
            if wReply.IsOk {
                WifiInstalled = true
                WifiState = uint32((wReply.Res0 >> 8) & 0xFFUL)
            }
            wifiSvc.Dispose()
        }
        return ok
    }

    /// Triggers a DHCPv4 renewal on `NET.IP` and refreshes cached network status.
    /// @param dir Connected `SUP.DIR` session holding `net.client`.
    /// @returns True when DHCP succeeded.
    public func RenewDhcp(dir ServiceSession) bool {
        var ok = false
        var netSvc ServiceSession? = nil
        if ServiceSession.Connect(dir, InputNetworkProtocol.ServiceTagNetIp, out netSvc) == SipServiceProtocol.RpcOk &&
            netSvc != nil {
            ok = netSvc.Call(InputNetworkProtocol.NetOpDhcpConfigure).IsOk
            netSvc.Dispose()
        }
        let _ = RefreshNetworkStatus(dir)
        return ok
    }

    /// Refreshes registered Supervisor service descriptors into the dynamically growable <see cref="Services"/> array.
    /// @param dir Connected `SUP.DIR` session.
    public func RefreshServices(dir ServiceSession) void {
        var count int32 = 0
        if BasaltSystemDirectory.ListServices(dir, Services, out count) != SipServiceProtocol.RpcOk {
            return
        }
        if count >= Services.Length && Services.Length < MaxServicesCap {
            let nextCap = if (Services.Length * 2) > MaxServicesCap {
                MaxServicesCap
            } else {
                Services.Length * 2
            }
            let next = [nextCap]BasaltServiceEntry{}
            let old = Services
            Services = next
            SipHeap.Release(old)
            let _ = BasaltSystemDirectory.ListServices(dir, Services, out count)
        }
        ServiceCount = count
    }

    /// Queries all installed `.bpkg` packages dynamically from `SUP.DIR` and registers every `KindApp` package into the launcher catalog.
    /// @param dir Connected `SUP.DIR` session.
    public func RefreshInstalledApps(dir ServiceSession) void {
        var pkgCount int32 = 0
        if BasaltSystemDirectory.ListPackages(dir, Packages, out pkgCount) != SipServiceProtocol.RpcOk {
            return
        }
        if pkgCount >= Packages.Length && Packages.Length < MaxPackagesCap {
            let nextCap = if (Packages.Length * 2) > MaxPackagesCap {
                MaxPackagesCap
            } else {
                Packages.Length * 2
            }
            let next = [nextCap]BasaltPackageSummary{}
            let old = Packages
            Packages = next
            SipHeap.Release(old)
            let _ = BasaltSystemDirectory.ListPackages(dir, Packages, out pkgCount)
        }
        PackageCount = pkgCount
        var i int32 = 0
        while i < pkgCount {
            if Packages[i].Kind == 2U {
                let idLen = Packages[i].CopyIdAscii(_tmpId, 0, AppIdStride)
                if idLen > 0 && FindAppIndexBySlice(_tmpId, 0, idLen) < 0 && EnsureAppCapacity(AppCount + 1) {
                    let slot = AppCount
                    var k int32 = 0
                    while k < idLen {
                        AppIds[(slot * AppIdStride) + k] = _tmpId[k]
                        k = k + 1
                    }
                    AppIdLens[slot] = idLen
                    AppGroupTags[slot] = BasaltDesktopWire.ComputeAppGroupTag(_tmpId, 0, idLen)
                    DeriveLabelFromId(slot)
                    AppPinned[slot] = 0U
                    AppWinCount[slot] = 0
                    AppLastWinId[slot] = 0U
                    AppAttention[slot] = 0U
                    AppCount = AppCount + 1
                }
            }
            i = i + 1
        }
    }

    /// Refreshes active window metadata from `UI.COMP` using dynamic scaling, updates per-app window counts and MRU IDs, and tracks maximized state.
    /// @param control Connected privileged `UI.COMP` shell control session.
    /// @param activeWs Active workspace identifier.
    public func RefreshWindows(control BasaltShellControlSession, activeWs uint32) void {
        var count int32 = 0
        if control.ListWindows(Windows, out count) != SipServiceProtocol.RpcOk {
            return
        }
        if count >= Windows.Length && Windows.Length < MaxWindowsCap {
            let nextCap = if (Windows.Length * 2) > MaxWindowsCap {
                MaxWindowsCap
            } else {
                Windows.Length * 2
            }
            let next = [nextCap]BasaltWindowInfo{}
            let old = Windows
            Windows = next
            SipHeap.Release(old)
            let _ = control.ListWindows(Windows, out count)
        }
        WindowCount = count
        ActiveWorkspaceHasMaximized = false

        var a int32 = 0
        while a < AppCount {
            AppWinCount[a] = 0
            AppAttention[a] = 0U
            _bestMru[a] = 0U
            a = a + 1
        }

        var i int32 = 0
        while i < count {
            let info = Windows[i]
            let isOverlay = (
                info.Flags & (
                    VulkanCapsuleProtocol.WindowFlagShellOverlay | VulkanCapsuleProtocol.WindowFlagTrustedOverlay
                )
            ) != 0U
            if !isOverlay && !info.IsChromeless {
                if info.WorkspaceId == activeWs &&
                    !info.IsMinimized &&
                    (
                    info.WindowState == VulkanCapsuleProtocol.WindowStateMaximized ||
                        info.WindowState == VulkanCapsuleProtocol.WindowStateFullscreen
                ) {
                    ActiveWorkspaceHasMaximized = true
                }
                let appIdx = MatchWindowToApp(info)
                if appIdx >= 0 {
                    AppWinCount[appIdx] = AppWinCount[appIdx] + 1
                    if info.NeedsAttention {
                        AppAttention[appIdx] = 1U
                    }
                    if info.MruSeq >= _bestMru[appIdx] {
                        _bestMru[appIdx] = info.MruSeq
                        AppLastWinId[appIdx] = info.WindowId
                    }
                }
            }
            i = i + 1
        }
    }

    /// Launches any cataloged package at <paramref name="appIdx"/> detached via `SUP.DIR` without hardcoded package whitelists.
    /// @param dir Connected `SUP.DIR` session.
    /// @param appIdx Zero-based catalog app slot index.
    /// @returns Signed RPC status code (0 on success).
    public func LaunchApp(dir ServiceSession, appIdx int32) int32 {
        if appIdx < 0 || appIdx >= AppCount || AppIdLens[appIdx] <= 0 {
            return SipServiceProtocol.RpcErrInvalid
        }
        var launchTag uint64 = 0UL
        return BasaltDesktopWire.LaunchPackageDetached(
            dir,
            AppIds,
            appIdx * AppIdStride,
            AppIdLens[appIdx],
            out launchTag
        )
    }

    /// Launches a package identified by ASCII literal <paramref name="packageId"/> detached via `SUP.DIR`.
    /// @param dir Connected `SUP.DIR` session.
    /// @param packageId Lowercase ASCII package identifier literal.
    /// @returns Signed RPC status code (0 on success).
    public func LaunchLiteral(dir ServiceSession, packageId string) int32 {
        var launchTag uint64 = 0UL
        return BasaltSystemDirectory.LaunchApp(dir, packageId, out launchTag)
    }

    /// Returns true when <paramref name="info"/> belongs to catalog app slot <paramref name="appIdx"/>.
    /// @param info Compositor window metadata record.
    /// @param appIdx Zero-based catalog app slot index.
    /// @returns True when matched.
    public func WindowBelongsToApp(info BasaltWindowInfo, appIdx int32) bool -> MatchWindowToApp(info) == appIdx

    /// Matches a compositor window record to its owning catalog app slot using canonical `AppGroupTag` first and title prefix fallback only when ungrouped.
    /// @param info Compositor window metadata record.
    /// @returns Zero-based app slot index, or `-1` when unmatched.
    public func MatchWindowToApp(info BasaltWindowInfo) int32 {
        if info.AppGroupTag != 0UL {
            var a int32 = 0
            while a < AppCount {
                if AppGroupTags[a] == info.AppGroupTag {
                    return a
                }
                a = a + 1
            }
        }
        let tLen = info.CopyTitleAscii(_tmpTitle, 0, 64)
        if tLen <= 0 {
            return -1
        }
        var b int32 = 0
        while b < AppCount {
            if AppLabelLens[b] > 0 && BasaltDesktopFormat.SliceStartsWithIgnoreCase(
                _tmpTitle,
                0,
                tLen,
                AppLabels,
                b * AppLabelStride,
                AppLabelLens[b]
            ) {
                return b
            }
            b = b + 1
        }
        return -1
    }

    /// Finds an app slot index matching the ASCII package ID slice in <paramref name="buf"/>.
    /// @param buf Package ID byte array.
    /// @param off Start index in <paramref name="buf"/>.
    /// @param len Valid byte length.
    /// @returns Zero-based app slot index, or `-1`.
    public func FindAppIndexBySlice(buf[]uint8, off int32, len int32) int32 {
        var i int32 = 0
        while i < AppCount {
            if BasaltDesktopFormat.SliceEqualsIgnoreCase(AppIds, i * AppIdStride, AppIdLens[i], buf, off, len) {
                return i
            }
            i = i + 1
        }
        return -1
    }

    /// Appends a notification into history and arms the single live toast when Do Not Disturb is off.
    /// @param text Short ASCII notification text.
    /// @param kind Action category (`0`=info, `1`=network, `2`=focus window).
    /// @param winId Associated window ID or 0.
    /// @param nowTsc Calibrated current monotonic TSC timestamp.
    /// @param tscHz Calibrated TSC frequency in Hertz.
    public func PushNotification(text string, kind uint32, winId uint32, nowTsc uint64, tscHz uint64) void {
        let slot = NotifTotal % MaxNotifications
        var len int32 = 0
        let dstOff = slot * NotifTextStride
        var i int32 = 0
        while i < text.Length && len < NotifTextStride {
            NotifTexts[dstOff + len] = uint8(text[i])
            len = len + 1
            i = i + 1
        }
        NotifLens[slot] = len
        NotifKinds[slot] = kind
        NotifWinIds[slot] = winId
        NotifTotal = NotifTotal + 1
        NotifUnread = NotifUnread + 1
        if !DoNotDisturb && tscHz >= 1000000UL {
            ToastVisible = true
            ToastSlot = slot
            let durTicks = uint64(NotificationSeconds) * tscHz
            ToastExpireTsc = BasaltDesktopWire.ComputeAbsoluteDeadline(nowTsc, durTicks)
        }
    }

    /// Clears all stored notification history entries and dismisses any active toast.
    public func ClearNotifications() void {
        NotifTotal = 0
        NotifUnread = 0
        ToastVisible = false
        ToastExpireTsc = 0UL
    }

    /// Checks whether the active toast expired and clears it if elapsed.
    /// @param nowTsc Current monotonic TSC timestamp.
    /// @returns True when the toast transitioned from visible to hidden.
    public func TickToast(nowTsc uint64) bool {
        if ToastVisible && ToastExpireTsc != 0UL && nowTsc >= ToastExpireTsc {
            ToastVisible = false
            ToastExpireTsc = 0UL
            return true
        }
        return false
    }

    /// Ensures the growable app catalog arrays hold at least <paramref name="minCap"/> entries, recycling old arrays via <see cref="SipHeap"/>.
    /// @param minCap Minimum required catalog slot capacity.
    /// @returns True when capacity is available, or false if <see cref="MaxAppsCap"/> would be exceeded.
    private func EnsureAppCapacity(minCap int32) bool {
        if minCap <= AppCapacity {
            return true
        }
        if minCap > MaxAppsCap {
            return false
        }
        var nextCap = AppCapacity * 2
        while nextCap < minCap {
            nextCap = nextCap * 2
        }
        if nextCap > MaxAppsCap {
            nextCap = MaxAppsCap
        }
        let nextIds = [nextCap * AppIdStride]uint8{}
        let nextIdLens = [nextCap]int32{}
        let nextTags = [nextCap]uint64{}
        let nextLabels = [nextCap * AppLabelStride]uint8{}
        let nextLabelLens = [nextCap]int32{}
        let nextPinned = [nextCap]uint32{}
        let nextFolder = [nextCap]uint32{}
        let nextWinCount = [nextCap]int32{}
        let nextLastWin = [nextCap]uint32{}
        let nextAttn = [nextCap]uint32{}
        let nextMru = [nextCap]uint32{}

        var i int32 = 0
        while i < AppCount {
            var b int32 = 0
            while b < AppIdStride {
                nextIds[(i * AppIdStride) + b] = AppIds[(i * AppIdStride) + b]
                b = b + 1
            }
            var l int32 = 0
            while l < AppLabelStride {
                nextLabels[(i * AppLabelStride) + l] = AppLabels[(i * AppLabelStride) + l]
                l = l + 1
            }
            nextIdLens[i] = AppIdLens[i]
            nextTags[i] = AppGroupTags[i]
            nextLabelLens[i] = AppLabelLens[i]
            nextPinned[i] = AppPinned[i]
            nextFolder[i] = AppFolder[i]
            nextWinCount[i] = AppWinCount[i]
            nextLastWin[i] = AppLastWinId[i]
            nextAttn[i] = AppAttention[i]
            nextMru[i] = _bestMru[i]
            i = i + 1
        }

        let oldIds = AppIds
        let oldIdLens = AppIdLens
        let oldTags = AppGroupTags
        let oldLabels = AppLabels
        let oldLabelLens = AppLabelLens
        let oldPinned = AppPinned
        let oldFolder = AppFolder
        let oldWinCount = AppWinCount
        let oldLastWin = AppLastWinId
        let oldAttn = AppAttention
        let oldMru = _bestMru

        AppIds = nextIds
        AppIdLens = nextIdLens
        AppGroupTags = nextTags
        AppLabels = nextLabels
        AppLabelLens = nextLabelLens
        AppPinned = nextPinned
        AppFolder = nextFolder
        AppWinCount = nextWinCount
        AppLastWinId = nextLastWin
        AppAttention = nextAttn
        _bestMru = nextMru
        AppCapacity = nextCap

        SipHeap.Release(oldIds)
        SipHeap.Release(oldIdLens)
        SipHeap.Release(oldTags)
        SipHeap.Release(oldLabels)
        SipHeap.Release(oldLabelLens)
        SipHeap.Release(oldPinned)
        SipHeap.Release(oldFolder)
        SipHeap.Release(oldWinCount)
        SipHeap.Release(oldLastWin)
        SipHeap.Release(oldAttn)
        SipHeap.Release(oldMru)
        return true
    }

    /// Adds a default pinned catalog entry with an explicit display label.
    /// @param id Package identifier literal.
    /// @param label Display label literal.
    /// @param pinned Initial pinned state (`1` or `0`).
    private func AddDefaultApp(id string, label string, pinned uint32) void {
        if !EnsureAppCapacity(AppCount + 1) {
            return
        }
        let slot = AppCount
        var i int32 = 0
        while i < id.Length && i < AppIdStride {
            AppIds[(slot * AppIdStride) + i] = uint8(id[i])
            i = i + 1
        }
        AppIdLens[slot] = i
        AppGroupTags[slot] = BasaltDesktopWire.ComputeAppGroupTag(AppIds, slot * AppIdStride, i)
        var l int32 = 0
        while l < label.Length && l < AppLabelStride {
            AppLabels[(slot * AppLabelStride) + l] = uint8(label[l])
            l = l + 1
        }
        AppLabelLens[slot] = l
        AppPinned[slot] = pinned
        AppFolder[slot] = 0U
        AppWinCount[slot] = 0
        AppLastWinId[slot] = 0U
        AppAttention[slot] = 0U
        AppCount = AppCount + 1
    }

    /// Derives a capitalized short display label from the suffix after the last dot in a package ID.
    /// @param slot App slot index.
    private func DeriveLabelFromId(slot int32) void {
        let baseOff = slot * AppIdStride
        let idLen = AppIdLens[slot]
        var start int32 = 0
        var i int32 = 0
        while i < idLen {
            if AppIds[baseOff + i] == 46U {
                start = i + 1
            }
            i = i + 1
        }
        var outLen int32 = 0
        var k = start
        while k < idLen && outLen < AppLabelStride {
            var ch = AppIds[baseOff + k]
            if outLen == 0 && ch >= 97U && ch <= 122U {
                ch = ch - 32U
            }
            AppLabels[(slot * AppLabelStride) + outLen] = ch
            outLen = outLen + 1
            k = k + 1
        }
        AppLabelLens[slot] = outLen
    }

    /// Clears all in-memory Start panel folder metadata and app folder assignments.
    private func ResetFolders() void {
        var f int32 = 0
        while f < MaxFolders {
            FolderActive[f] = 0U
            FolderNameLens[f] = 0
            f = f + 1
        }
        var i int32 = 0
        while i < AppFolder.Length {
            AppFolder[i] = 0U
            i = i + 1
        }
    }

    /// Returns the count of active Start panel app folders.
    /// @returns Active folder count (`0..MaxFolders`).
    public func CountActiveFolders() int32 {
        var count int32 = 0
        var f int32 = 0
        while f < MaxFolders {
            if FolderActive[f] != 0U {
                count = count + 1
            }
            f = f + 1
        }
        return count
    }

    /// Counts pinned applications currently assigned to <paramref name="folderId"/>.
    /// @param folderId One-based folder identifier (`1..MaxFolders`).
    /// @returns Assigned application count.
    public func CountAppsInFolder(folderId uint32) int32 {
        if folderId == 0U || folderId > uint32(MaxFolders) {
            return 0
        }
        var count int32 = 0
        var i int32 = 0
        while i < AppCount {
            if AppPinned[i] != 0U && AppFolder[i] == folderId {
                count = count + 1
            }
            i = i + 1
        }
        return count
    }

    /// Creates a new Start panel app folder using the first free slot and persists `/data/folders.cfg`.
    /// @param name Initial ASCII folder name literal.
    /// @returns One-based folder identifier (`1..MaxFolders`), or `0` when all slots are full.
    public func CreateFolder(name string) uint32 {
        var slot int32 = -1
        var f int32 = 0
        while f < MaxFolders {
            if FolderActive[f] == 0U {
                slot = f
                break
            }
            f = f + 1
        }
        if slot < 0 {
            return 0U
        }
        var nLen int32 = 0
        let baseOff = slot * FolderNameStride
        while nLen < name.Length && nLen < FolderNameStride {
            let ch = uint8(name[nLen])
            FolderNames[baseOff + nLen] = if ch >= 32U && ch <= 126U && ch != 58U {
                ch
            } else {
                32U
            }
            nLen = nLen + 1
        }
        FolderNameLens[slot] = nLen
        FolderActive[slot] = 1U
        SaveFolders()
        return uint32(slot + 1)
    }

    /// Renames an existing Start panel app folder and persists `/data/folders.cfg`.
    /// @param folderId One-based folder identifier (`1..MaxFolders`).
    /// @param buf Source ASCII byte array.
    /// @param length Valid byte count.
    public func RenameFolder(folderId uint32, buf[]uint8, length int32) void {
        if folderId == 0U || folderId > uint32(MaxFolders) || length <= 0 {
            return
        }
        let slot = int32(folderId - 1U)
        if FolderActive[slot] == 0U {
            return
        }
        var nLen int32 = 0
        let baseOff = slot * FolderNameStride
        while nLen < length && nLen < FolderNameStride && nLen < buf.Length {
            let ch = buf[nLen]
            FolderNames[baseOff + nLen] = if ch >= 32U && ch <= 126U && ch != 58U {
                ch
            } else {
                32U
            }
            nLen = nLen + 1
        }
        FolderNameLens[slot] = nLen
        SaveFolders()
    }

    /// Deletes a Start panel app folder, returning all member apps back to Pinned, and persists `/data/folders.cfg`.
    /// @param folderId One-based folder identifier (`1..MaxFolders`).
    public func DeleteFolder(folderId uint32) void {
        if folderId == 0U || folderId > uint32(MaxFolders) {
            return
        }
        let slot = int32(folderId - 1U)
        FolderActive[slot] = 0U
        FolderNameLens[slot] = 0
        var i int32 = 0
        while i < AppCount {
            if AppFolder[i] == folderId {
                AppFolder[i] = 0U
            }
            i = i + 1
        }
        SaveFolders()
    }

    /// Assigns or unassigns catalog app <paramref name="appIdx"/> to Start folder <paramref name="folderId"/>.
    /// @param appIdx Zero-based catalog app index.
    /// @param folderId One-based folder identifier, or `0` to ungroup back to Pinned.
    public func SetAppFolder(appIdx int32, folderId uint32) void {
        if appIdx < 0 || appIdx >= AppCount {
            return
        }
        if folderId > uint32(MaxFolders) {
            return
        }
        if folderId != 0U && FolderActive[int32(folderId - 1U)] == 0U {
            return
        }
        AppFolder[appIdx] = folderId
        SaveFolders()
    }

    /// Serializes Start panel folders and app assignments to `/data/folders.cfg`.
    public func SaveFolders() void {
        let fs BasaltFs? = _appFs
        if fs == nil {
            return
        }
        var len int32 = 0
        var f int32 = 0
        while f < MaxFolders {
            if FolderActive[f] != 0U {
                let fLen = FolderNameLens[f]
                if (len + fLen + 6) < _folderCfgBuf.Length {
                    BasaltDesktopFormat.AppendLiteral(_folderCfgBuf, ref len, _folderCfgBuf.Length, "F:")
                    BasaltDesktopFormat.AppendU32(_folderCfgBuf, ref len, _folderCfgBuf.Length, uint32(f + 1))
                    BasaltDesktopFormat.AppendChar(_folderCfgBuf, ref len, _folderCfgBuf.Length, 58U)
                    BasaltDesktopFormat.AppendSlice(
                        _folderCfgBuf,
                        ref len,
                        _folderCfgBuf.Length,
                        FolderNames,
                        f * FolderNameStride,
                        fLen
                    )
                    BasaltDesktopFormat.AppendChar(_folderCfgBuf, ref len, _folderCfgBuf.Length, 10U)
                }
            }
            f = f + 1
        }
        var i int32 = 0
        while i < AppCount {
            let fid = AppFolder[i]
            if fid >= 1U && fid <= uint32(MaxFolders) {
                let idLen = AppIdLens[i]
                if (len + idLen + 6) < _folderCfgBuf.Length {
                    BasaltDesktopFormat.AppendLiteral(_folderCfgBuf, ref len, _folderCfgBuf.Length, "A:")
                    BasaltDesktopFormat.AppendSlice(
                        _folderCfgBuf,
                        ref len,
                        _folderCfgBuf.Length,
                        AppIds,
                        i * AppIdStride,
                        idLen
                    )
                    BasaltDesktopFormat.AppendChar(_folderCfgBuf, ref len, _folderCfgBuf.Length, 58U)
                    BasaltDesktopFormat.AppendU32(_folderCfgBuf, ref len, _folderCfgBuf.Length, fid)
                    BasaltDesktopFormat.AppendChar(_folderCfgBuf, ref len, _folderCfgBuf.Length, 10U)
                }
            }
            i = i + 1
        }
        let _ = fs.WriteAllBytes("/data", "folders.cfg", _folderCfgBuf, len)
    }

    /// Loads Start panel folders and app assignments from `/data/folders.cfg`.
    private func LoadFolders() void {
        let fs BasaltFs? = _appFs
        if fs == nil {
            return
        }
        var n int32 = 0
        if fs.ReadAllBytes("/data/folders.cfg", _folderCfgBuf, out n) != SipServiceProtocol.RpcOk || n <= 0 {
            return
        }
        var pos int32 = 0
        while pos < n {
            let lineStart = pos
            while pos < n && _folderCfgBuf[pos] != 10U && _folderCfgBuf[pos] != 13U {
                pos = pos + 1
            }
            let lineEnd = pos
            while pos < n && (_folderCfgBuf[pos] == 10U || _folderCfgBuf[pos] == 13U) {
                pos = pos + 1
            }
            if (lineEnd - lineStart) < 4 || _folderCfgBuf[lineStart + 1] != 58U {
                continue
            }
            let kind = _folderCfgBuf[lineStart]
            if kind == 70U {
                let d = _folderCfgBuf[lineStart + 2]
                if d >= 49U && d <= 56U && (lineStart + 3) < lineEnd && _folderCfgBuf[lineStart + 3] == 58U {
                    let slot = int32(d - 49U)
                    var nLen int32 = 0
                    var k = lineStart + 4
                    let baseOff = slot * FolderNameStride
                    while k < lineEnd && nLen < FolderNameStride {
                        FolderNames[baseOff + nLen] = _folderCfgBuf[k]
                        nLen = nLen + 1
                        k = k + 1
                    }
                    FolderNameLens[slot] = nLen
                    FolderActive[slot] = 1U
                }
            } else if kind == 65U {
                var sep = lineStart + 2
                while sep < lineEnd && _folderCfgBuf[sep] != 58U {
                    sep = sep + 1
                }
                if (sep + 1) < lineEnd {
                    let d = _folderCfgBuf[sep + 1]
                    if d >= 49U && d <= 56U {
                        let fid = uint32(d - 48U)
                        let idLen = sep - (lineStart + 2)
                        var a int32 = 0
                        while a < AppCount {
                            if AppIdLens[a] == idLen {
                                var match = true
                                var c int32 = 0
                                while c < idLen {
                                    if AppIds[(a * AppIdStride) + c] != _folderCfgBuf[lineStart + 2 + c] {
                                        match = false
                                        break
                                    }
                                    c = c + 1
                                }
                                if match && FolderActive[int32(fid - 1U)] != 0U {
                                    AppFolder[a] = fid
                                    break
                                }
                            }
                            a = a + 1
                        }
                    }
                }
            }
        }
    }
}
