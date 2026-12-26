package Basalt.App.SystemMonitor

import Basalt.Desktop.Sdk
import Basalt.Sdk
import Basalt.Sdk.Abi
import Basalt.Sip.Common
import System.Runtime.InteropServices

/// Instance-scoped least-privilege System Monitor UI controller (`ui.window` only) querying live Services, Packages, Windows, and compositor pacing telemetry through `UI.SHELL` and `UI.COMP`.
public class SystemMonitorApp {
    /// Upper cap on cached service records.
    private const MaxServicesCap int32 = 128

    /// Upper cap on cached package records.
    private const MaxPackagesCap int32 = 256

    /// Upper cap on cached window records.
    private const MaxWindowsCap int32 = 512

    /// Dynamically growable service records fetched from `UI.SHELL`.
    private var _svcs[]BasaltServiceEntry = [64]BasaltServiceEntry{}

    /// Number of valid service records.
    private var _svcCount int32 = 0

    /// Dynamically growable installed package records fetched from `UI.SHELL`.
    private var _pkgs[]BasaltPackageSummary = [32]BasaltPackageSummary{}

    /// Number of valid package records.
    private var _pkgCount int32 = 0

    /// Dynamically growable compositor window records fetched from `UI.SHELL`.
    private var _wins[]BasaltWindowInfo = [64]BasaltWindowInfo{}

    /// Number of valid window records.
    private var _winCount int32 = 0

    /// Latest compositor stats snapshot from `UI.COMP`.
    private var _stats BasaltDesktopStats = default

    /// Latest compositor pacing telemetry from `UI.COMP`.
    private var _pacing BasaltDesktopPacingStats = default

    /// Active tab index (`0`=Services, `1`=Packages, `2`=Windows).
    private var _tab int32 = 0

    /// Current vertical row scroll offset.
    private var _scroll int32 = 0

    /// True when the latest `UI.SHELL` snapshot refresh succeeded.
    private var _shellOnline bool = false

    /// Reusable 128-byte ASCII row buffer (zero per-render heap allocation).
    private var _row[]uint8 = [128]uint8{}

    /// Reusable 64-byte ASCII title/ID staging buffer.
    private var _tmp[]uint8 = [64]uint8{}

    /// Active desktop semantic color palette synchronized with `UI.COMP`.
    private var _theme BasaltDesktopTheme = BasaltDesktopTheme.FromId(0U)

    /// Initializes a new System Monitor controller.
    public init() { }

    /// Runs the System Monitor window event loop with tickless 2-second auto-refresh until closed.
    /// @param app Attached `KindApp` runtime context.
    /// @returns Zero on clean exit, or a non-zero diagnostic code.
    public func Run(app BasaltApp) int32 {
        let dir ServiceSession? = app.Directory
        if dir == nil {
            return 2
        }
        var optDesktop BasaltDesktopSession? = nil
        if BasaltDesktopSession.Connect(dir, out optDesktop) != SipServiceProtocol.RpcOk || optDesktop == nil {
            return 2
        }
        let desktop BasaltDesktopSession = optDesktop
        if desktop.SubscribeEvents() != SipServiceProtocol.RpcOk {
            desktop.Dispose()
            return 3
        }
        var shell BasaltShellClient? = nil
        let _ = BasaltShellClient.Connect(dir, out shell)

        var geom BasaltDesktopGeometry = default
        let _ = desktop.QueryDesktopGeometry(out geom)
        _theme = BasaltDesktopTheme.FromId(geom.ActiveTheme)
        var scale = if geom.UiScale >= 2U {
            2U
        } else {
            1U
        }
        let winW = if geom.Width > 760U {
            580U * scale
        } else {
            460U
        }
        let winH = if geom.Height > 500U {
            340U * scale
        } else {
            280U
        }
        var optWin BasaltWindow? = nil
        if desktop.CreateWindow(
            144U,
            96U,
            winW,
            winH,
            22U,
            out optWin,
            0U,
            "System Monitor"
        ) != SipServiceProtocol.RpcOk ||
            optWin == nil {
            if shell != nil {
                shell.Dispose()
            }
            desktop.Dispose()
            return 4
        }
        let win BasaltWindow = optWin
        let _ = win.SetRelation(0U, BasaltDesktopWire.ComputeAppGroupTag("basalt.sysmon"), false)
        let tscHz = if app.TscHz >= 1000000UL {
            app.TscHz
        } else {
            2000000000UL
        }
        let refreshTicks = tscHz * 2UL

        RefreshAll(dir, desktop, ref shell)
        Render(win, scale)

        var running = true
        var ev BasaltWindowEvent = default
        while running {
            let st = desktop.WaitEvent(out ev, refreshTicks)
            if st == SipServiceProtocol.RpcErrPeerClosed {
                break
            }
            if st == int32(BasaltStatus.TimedOut) {
                RefreshAll(dir, desktop, ref shell)
                Render(win, scale)
                continue
            }
            if st < 0 {
                break
            }
            var dirty = false
            while true {
                if ev.Kind == VulkanCapsuleProtocol.CompEventCloseRequested {
                    running = false
                    break
                }
                if ev.Kind == VulkanCapsuleProtocol.CompEventThemeChanged {
                    _theme = BasaltDesktopTheme.FromId(ev.ThemeId)
                    dirty = true
                } else if ev.Kind == VulkanCapsuleProtocol.CompEventResized {
                    if ev.UiScale >= 2U {
                        scale = 2U
                    } else if ev.UiScale == 1U {
                        scale = 1U
                    }
                    if ev.Width >= 220U && ev.Height >= 160U {
                        let _ = win.Resize(ev.Width, ev.Height)
                        dirty = true
                    }
                } else if ev.Kind == VulkanCapsuleProtocol.CompEventPointerWheel {
                    let step = if ev.DeltaY > 0 {
                        -1
                    } else {
                        1
                    }
                    let next = _scroll + step
                    let limit = ActiveTabCount()
                    if next >= 0 && next < limit {
                        _scroll = next
                        dirty = true
                    }
                } else if ev.Kind == VulkanCapsuleProtocol.CompEventPointerDown {
                    let s = scale
                    if ev.Y < (28U * s) {
                        if ev.X < (96U * s) {
                            _tab = 0
                            _scroll = 0
                        } else if ev.X < (186U * s) {
                            _tab = 1
                            _scroll = 0
                        } else if ev.X < (276U * s) {
                            _tab = 2
                            _scroll = 0
                        }
                        RefreshAll(dir, desktop, ref shell)
                        dirty = true
                    }
                } else if ev.Kind == VulkanCapsuleProtocol.CompEventKeyDown {
                    if ev.KeyCode == 0x09U {
                        _tab = (_tab + 1) % 3
                        _scroll = 0
                        RefreshAll(dir, desktop, ref shell)
                        dirty = true
                    } else if ev.KeyCode == 49U {
                        _tab = 0
                        _scroll = 0
                        RefreshAll(dir, desktop, ref shell)
                        dirty = true
                    } else if ev.KeyCode == 50U {
                        _tab = 1
                        _scroll = 0
                        RefreshAll(dir, desktop, ref shell)
                        dirty = true
                    } else if ev.KeyCode == 51U {
                        _tab = 2
                        _scroll = 0
                        RefreshAll(dir, desktop, ref shell)
                        dirty = true
                    } else if ev.KeyCode == InputNetworkProtocol.KeyUp && _scroll > 0 {
                        _scroll = _scroll - 1
                        dirty = true
                    } else if ev.KeyCode == InputNetworkProtocol.KeyDown && (_scroll + 1) < ActiveTabCount() {
                        _scroll = _scroll + 1
                        dirty = true
                    } else if ev.KeyCode == 114U || ev.KeyCode == 82U {
                        RefreshAll(dir, desktop, ref shell)
                        dirty = true
                    }
                }
                if !desktop.PollEvent(out ev) {
                    break
                }
            }
            if running && dirty {
                Render(win, scale)
            }
        }

        win.Dispose()
        if shell != nil {
            shell.Dispose()
        }
        desktop.Dispose()
        return 0
    }

    /// Returns the total item count for the active tab.
    /// @returns Item count.
    private func ActiveTabCount() int32 {
        if _tab == 0 {
            return _svcCount
        }
        if _tab == 1 {
            return _pkgCount
        }
        return _winCount
    }

    /// Refreshes compositor telemetry and read-only Services/Packages/Windows snapshots from `UI.SHELL`, reconnecting cleanly if `UI.SHELL` restarted.
    /// @param dir Connected `SUP.DIR` session.
    /// @param desktop Connected `UI.COMP` session.
    /// @param shell In/out connected `UI.SHELL` client.
    private func RefreshAll(dir ServiceSession, desktop BasaltDesktopSession, ref shell BasaltShellClient?) void {
        let _ = desktop.QueryStats(out _stats)
        let _ = desktop.QueryPacingStats(out _pacing)

        if shell == nil {
            let _ = BasaltShellClient.Connect(dir, out shell)
        }
        let client BasaltShellClient? = shell
        if client == nil {
            _shellOnline = false
            return
        }

        let stSvc = client.ListServices(_svcs, out _svcCount)
        if stSvc == SipServiceProtocol.RpcErrPeerClosed {
            client.Dispose()
            shell = nil
            _shellOnline = false
            return
        }
        if stSvc == SipServiceProtocol.RpcOk && _svcCount >= _svcs.Length && _svcs.Length < MaxServicesCap {
            let nextCap = if (_svcs.Length * 2) > MaxServicesCap {
                MaxServicesCap
            } else {
                _svcs.Length * 2
            }
            let next = [nextCap]BasaltServiceEntry{}
            let old = _svcs
            _svcs = next
            SipHeap.Release(old)
            let _ = client.ListServices(_svcs, out _svcCount)
        }

        let stPkg = client.ListPackages(_pkgs, out _pkgCount)
        if stPkg == SipServiceProtocol.RpcOk && _pkgCount >= _pkgs.Length && _pkgs.Length < MaxPackagesCap {
            let nextCap = if (_pkgs.Length * 2) > MaxPackagesCap {
                MaxPackagesCap
            } else {
                _pkgs.Length * 2
            }
            let next = [nextCap]BasaltPackageSummary{}
            let old = _pkgs
            _pkgs = next
            SipHeap.Release(old)
            let _ = client.ListPackages(_pkgs, out _pkgCount)
        }

        let stWin = client.ListWindows(_wins, out _winCount)
        if stWin == SipServiceProtocol.RpcOk && _winCount >= _wins.Length && _wins.Length < MaxWindowsCap {
            let nextCap = if (_wins.Length * 2) > MaxWindowsCap {
                MaxWindowsCap
            } else {
                _wins.Length * 2
            }
            let next = [nextCap]BasaltWindowInfo{}
            let old = _wins
            _wins = next
            SipHeap.Release(old)
            let _ = client.ListWindows(_wins, out _winCount)
        }
        _shellOnline = stSvc == SipServiceProtocol.RpcOk || stPkg == SipServiceProtocol.RpcOk
        if _scroll >= ActiveTabCount() {
            _scroll = 0
        }
    }

    /// Renders and presents the System Monitor telemetry strip and active tab table.
    /// @param win Active System Monitor window.
    /// @param s HiDPI scale factor.
    private func Render(win BasaltWindow, s uint32) void {
        let w = win.Width
        let pad = 12U * s
        win.FillSolid(_theme.WindowBg)

        let tabH = 28U * s
        win.FillRect(0U, 0U, w, tabH, _theme.HeaderBg)
        win.FillRect(0U, tabH - s, w, s, _theme.Border)
        let svcCol = if _tab == 0 {
            _theme.AccentCopper
        } else {
            _theme.TextMuted
        }
        let pkgCol = if _tab == 1 {
            _theme.AccentCopper
        } else {
            _theme.TextMuted
        }
        let winCol = if _tab == 2 {
            _theme.AccentCopper
        } else {
            _theme.TextMuted
        }
        BasaltDesktopIcons.DrawGlyph(win, int32(pad), int32(7U * s), 14U * s, BasaltGlyphKind.Sliders, svcCol)
        BasaltDesktopCanvas.DrawTextAa(win, int32(pad + (18U * s)), int32(10U * s), "Services", svcCol, s)
        BasaltDesktopIcons.DrawGlyph(win, int32(100U * s), int32(7U * s), 14U * s, BasaltGlyphKind.Grid, pkgCol)
        BasaltDesktopCanvas.DrawTextAa(win, int32(118U * s), int32(10U * s), "Packages", pkgCol, s)
        BasaltDesktopIcons.DrawGlyph(win, int32(190U * s), int32(7U * s), 14U * s, BasaltGlyphKind.Workspaces, winCol)
        BasaltDesktopCanvas.DrawTextAa(win, int32(208U * s), int32(10U * s), "Windows", winCol, s)
        if w > (310U * s) {
            BasaltDesktopIcons.DrawGlyph(
                win,
                int32(w - (26U * s)),
                int32(7U * s),
                14U * s,
                BasaltGlyphKind.Refresh,
                _theme.TextMuted
            )
        }

        let stripY = tabH + (4U * s)
        var sLen int32 = 0
        BasaltDesktopFormat.AppendLiteral(_row, ref sLen, _row.Length, "GPU:")
        BasaltDesktopFormat.AppendLiteral(
            _row,
            ref sLen,
            _row.Length,
            if _stats.GpuBackendKind == VulkanCapsuleProtocol.GpuBackendVirtioVtd {
                "VirtIO-VTd"
            } else if _stats.GpuBackendKind == VulkanCapsuleProtocol.GpuBackendVendorPcie {
                "PCIe"
            } else if _stats.GpuBackendKind == VulkanCapsuleProtocol.GpuBackendGopFallback {
                "UEFI-GOP"
            } else {
                "Unknown"
            }
        )
        BasaltDesktopFormat.AppendLiteral(_row, ref sLen, _row.Length, "  Frames:")
        BasaltDesktopFormat.AppendU64(_row, ref sLen, _row.Length, _stats.CompositedFrames)
        BasaltDesktopFormat.AppendLiteral(_row, ref sLen, _row.Length, "  Partial:")
        BasaltDesktopFormat.AppendU64(_row, ref sLen, _row.Length, _pacing.PartialDamageFrames)
        BasaltDesktopFormat.AppendLiteral(_row, ref sLen, _row.Length, "  Win:")
        BasaltDesktopFormat.AppendU32(_row, ref sLen, _row.Length, _stats.ActiveWindows)
        BasaltDesktopCanvas.DrawTextAa(win, int32(pad), int32(stripY), _row, 0, sLen, _theme.TextMuted, s)
        win.FillRect(0U, stripY + (16U * s), w, s, _theme.Divider)

        let rowH = 19U * s
        let startY = stripY + (22U * s)
        if !_shellOnline {
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(pad),
                int32(startY),
                "Waiting for UI.SHELL telemetry...",
                _theme.TextMuted,
                s
            )
            let _ = win.Present(VulkanCapsuleProtocol.PresentFlagMirrorGop | VulkanCapsuleProtocol.PresentFlagSkipHash)
            return
        }

        if _tab == 0 {
            var r = _scroll
            var drawn int32 = 0
            while r < _svcCount {
                let ry = startY + (uint32(drawn) * rowH)
                if (ry + rowH) > win.Height {
                    break
                }
                var len int32 = 0
                BasaltDesktopFormat.AppendTag(_row, ref len, _row.Length, _svcs[r].ServiceTag)
                while len < 10 {
                    BasaltDesktopFormat.AppendChar(_row, ref len, _row.Length, 32U)
                }
                BasaltDesktopFormat.AppendLiteral(
                    _row,
                    ref len,
                    _row.Length,
                    if _svcs[r].IsHealthy {
                        "online  "
                    } else {
                        "offline "
                    }
                )
                BasaltDesktopFormat.AppendLiteral(_row, ref len, _row.Length, "rst=")
                BasaltDesktopFormat.AppendU32(_row, ref len, _row.Length, _svcs[r].RestartCount)
                BasaltDesktopFormat.AppendLiteral(_row, ref len, _row.Length, " sess=")
                BasaltDesktopFormat.AppendU32(_row, ref len, _row.Length, _svcs[r].ActiveSessions)
                BasaltDesktopCanvas.DrawTextAa(
                    win,
                    int32(pad),
                    int32(ry),
                    _row,
                    0,
                    len,
                    if _svcs[r].IsHealthy {
                        _theme.TextPrimary
                    } else {
                        _theme.StatusAlert
                    },
                    s
                )
                r = r + 1
                drawn = drawn + 1
            }
        } else if _tab == 1 {
            var r = _scroll
            var drawn int32 = 0
            while r < _pkgCount {
                let ry = startY + (uint32(drawn) * rowH)
                if (ry + rowH) > win.Height {
                    break
                }
                var len int32 = 0
                let idLen = _pkgs[r].CopyIdAscii(_tmp, 0, 28)
                BasaltDesktopFormat.AppendSlice(_row, ref len, _row.Length, _tmp, 0, idLen)
                BasaltDesktopFormat.AppendLiteral(_row, ref len, _row.Length, " [T")
                BasaltDesktopFormat.AppendU32(_row, ref len, _row.Length, _pkgs[r].Tier)
                BasaltDesktopFormat.AppendLiteral(_row, ref len, _row.Length, " ")
                BasaltDesktopFormat.AppendLiteral(
                    _row,
                    ref len,
                    _row.Length,
                    if _pkgs[r].Kind == 1U {
                        "svc"
                    } else if _pkgs[r].Kind == 2U {
                        "app"
                    } else if _pkgs[r].Kind == 3U {
                        "fs"
                    } else {
                        "bnd"
                    }
                )
                if _pkgs[r].ServiceOnline {
                    BasaltDesktopFormat.AppendLiteral(_row, ref len, _row.Length, " on")
                }
                BasaltDesktopFormat.AppendLiteral(_row, ref len, _row.Length, "] ")
                BasaltDesktopFormat.AppendCapabilities(_row, ref len, _row.Length, _pkgs[r].Capabilities)
                BasaltDesktopCanvas.DrawTextAa(win, int32(pad), int32(ry), _row, 0, len, _theme.TextPrimary, s)
                r = r + 1
                drawn = drawn + 1
            }
        } else {
            var r = _scroll
            var drawn int32 = 0
            while r < _winCount {
                let ry = startY + (uint32(drawn) * rowH)
                if (ry + rowH) > win.Height {
                    break
                }
                let info = _wins[r]
                var len int32 = 0
                BasaltDesktopFormat.AppendChar(_row, ref len, _row.Length, 35U)
                BasaltDesktopFormat.AppendU32(_row, ref len, _row.Length, info.WindowId)
                BasaltDesktopFormat.AppendChar(_row, ref len, _row.Length, 32U)
                if info.PinNumber >= 1U && info.PinNumber <= 9U {
                    BasaltDesktopFormat.AppendChar(_row, ref len, _row.Length, 91U)
                    BasaltDesktopFormat.AppendU32(_row, ref len, _row.Length, info.PinNumber)
                    BasaltDesktopFormat.AppendLiteral(_row, ref len, _row.Length, "] ")
                }
                BasaltDesktopFormat.AppendWindowState(_row, ref len, _row.Length, info.WindowState)
                BasaltDesktopFormat.AppendLiteral(_row, ref len, _row.Length, " W")
                BasaltDesktopFormat.AppendU32(_row, ref len, _row.Length, info.WorkspaceId + 1U)
                BasaltDesktopFormat.AppendChar(_row, ref len, _row.Length, 32U)
                BasaltDesktopFormat.AppendU32(_row, ref len, _row.Length, info.Width)
                BasaltDesktopFormat.AppendChar(_row, ref len, _row.Length, 120U)
                BasaltDesktopFormat.AppendU32(_row, ref len, _row.Length, info.Height)
                if info.IsFocused {
                    BasaltDesktopFormat.AppendLiteral(_row, ref len, _row.Length, " *")
                }
                if info.NeedsAttention {
                    BasaltDesktopFormat.AppendLiteral(_row, ref len, _row.Length, " !")
                }
                BasaltDesktopFormat.AppendChar(_row, ref len, _row.Length, 32U)
                let tLen = info.CopyTitleAscii(_tmp, 0, 32)
                BasaltDesktopFormat.AppendSlice(_row, ref len, _row.Length, _tmp, 0, tLen)
                BasaltDesktopCanvas.DrawTextAa(
                    win,
                    int32(pad),
                    int32(ry),
                    _row,
                    0,
                    len,
                    if info.IsFocused {
                        _theme.AccentCopper
                    } else {
                        _theme.TextPrimary
                    },
                    s
                )
                r = r + 1
                drawn = drawn + 1
            }
        }
        let _ = win.Present(VulkanCapsuleProtocol.PresentFlagMirrorGop | VulkanCapsuleProtocol.PresentFlagSkipHash)
    }
}

/// Standalone Ring-3 System Monitor entry point (`basalt.sysmon`).
public shared class SystemMonitorProgram {
    /// Primary SIP entry point invoked by SipStart.
    /// @param ctrlEp Supervisor bootstrap channel endpoint handle.
    /// @param reserved Unused secondary entry argument.
    @UnmanagedCallersOnly(EntryPoint: "SipMain")
    public func Main(ctrlEp uint64, reserved uint64) void {
        let _ = reserved
        var optApp BasaltApp? = nil
        if !BasaltApp.TryAttach(ctrlEp, out optApp) || optApp == nil {
            return
        }
        let app BasaltApp = optApp
        let ui = SystemMonitorApp()
        let exitCode = ui.Run(app)
        app.Exit(exitCode)
        app.Dispose()
    }
}
