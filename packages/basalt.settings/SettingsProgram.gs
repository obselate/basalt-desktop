package Basalt.App.Settings

import Basalt.Desktop.Sdk
import Basalt.Sdk
import Basalt.Sdk.Abi
import Basalt.Sip.Common
import System.Runtime.InteropServices

/// Instance-scoped least-privilege Settings UI controller (`ui.window` only) managing live theme, brightness, toast duration, Do Not Disturb, display/network status, and installed package capabilities via `UI.SHELL`.
public class SettingsApp {
    /// Upper cap on cached installed package records.
    private const MaxPackagesCap int32 = 256

    /// Dynamically growable installed package records fetched from `UI.SHELL`.
    private var _pkgs[]BasaltPackageSummary = [32]BasaltPackageSummary{}

    /// Valid package count.
    private var _pkgCount int32 = 0

    /// Top visible scroll offset for the installed package capabilities list.
    private var _pkgScroll int32 = 0

    /// Active desktop theme preset (`0..2`) synchronized with `UI.SHELL`.
    private var _activeTheme uint32 = 0U

    /// Active display dimming brightness (`20..100`) synchronized with `UI.SHELL`.
    private var _brightness uint32 = 100U

    /// Active notification toast duration in seconds (`2..15`) synchronized with `UI.SHELL`.
    private var _notifSec uint32 = 5U

    /// Active Do Not Disturb state synchronized with `UI.SHELL`.
    private var _doNotDisturb bool = false

    /// Active local IPv4 address reported by `UI.SHELL`.
    private var _netIpv4 uint32 = 0U

    /// Active NIC kind identifier reported by `UI.SHELL`.
    private var _netNicKind uint32 = 0U

    /// True when optional `SVC.WIFI` is active.
    private var _wifiInstalled bool = false

    /// Active Wi-Fi station state code reported by `UI.SHELL`.
    private var _wifiState uint32 = 0U

    /// Cached display width in pixels.
    private var _dispW uint32 = 1024U

    /// Cached display height in pixels.
    private var _dispH uint32 = 768U

    /// Cached display refresh rate in milli-Hz.
    private var _refreshMilliHz uint32 = 60000U

    /// Cached HiDPI scale factor.
    private var _dispScale uint32 = 1U

    /// Keyboard-focused control group (`0`=Theme, `1`=Brightness, `2`=Toast Duration, `3`=DND, `4`=Packages).
    private var _focusSection int32 = 0

    /// Reusable status line buffer.
    private var _status[]uint8 = [96]uint8{}

    /// Valid byte length in <see cref="_status"/>.
    private var _statusLen int32 = 0

    /// Reusable 128-byte ASCII row buffer (zero per-render heap allocation).
    private var _row[]uint8 = [128]uint8{}

    /// Reusable 64-byte ASCII package ID buffer.
    private var _tmpId[]uint8 = [64]uint8{}

    /// Active desktop semantic color palette synchronized with `UI.COMP`.
    private var _theme BasaltDesktopTheme = BasaltDesktopTheme.FromId(0U)

    /// Initializes a new Settings controller.
    public init() { }

    /// Runs the Settings window event loop until closed.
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

        RefreshState(dir, desktop, ref shell)
        var geom BasaltDesktopGeometry = default
        if desktop.QueryDesktopGeometry(out geom) == SipServiceProtocol.RpcOk {
            _activeTheme = geom.ActiveTheme
        }
        _theme = BasaltDesktopTheme.FromId(_activeTheme)
        var scale = if _dispScale >= 2U {
            2U
        } else {
            1U
        }
        let winW = if _dispW > 760U {
            540U * scale
        } else {
            460U
        }
        let winH = if _dispH > 540U {
            380U * scale
        } else {
            300U
        }
        var optWin BasaltWindow? = nil
        if desktop.CreateWindow(192U, 120U, winW, winH, 23U, out optWin, 0U, "Settings") != SipServiceProtocol.RpcOk ||
            optWin == nil {
            if shell != nil {
                shell.Dispose()
            }
            desktop.Dispose()
            return 4
        }
        let win BasaltWindow = optWin
        let _ = win.SetRelation(0U, BasaltDesktopWire.ComputeAppGroupTag("basalt.settings"), false)
        Render(win, scale)

        var running = true
        var ev BasaltWindowEvent = default
        while running {
            let st = desktop.WaitEvent(out ev, SipAbi.NoDeadline)
            if st == SipServiceProtocol.RpcErrPeerClosed || st < 0 {
                break
            }
            var dirty = false
            while true {
                if ev.Kind == VulkanCapsuleProtocol.CompEventCloseRequested {
                    running = false
                    break
                }
                if ev.Kind == VulkanCapsuleProtocol.CompEventThemeChanged {
                    _activeTheme = ev.ThemeId
                    _theme = BasaltDesktopTheme.FromId(ev.ThemeId)
                    dirty = true
                } else if ev.Kind == VulkanCapsuleProtocol.CompEventResized {
                    if ev.UiScale >= 2U {
                        scale = 2U
                    } else if ev.UiScale == 1U {
                        scale = 1U
                    }
                    if ev.Width >= 260U && ev.Height >= 220U {
                        let _ = win.Resize(ev.Width, ev.Height)
                        dirty = true
                    }
                } else if ev.Kind == VulkanCapsuleProtocol.CompEventPointerWheel {
                    let step = if ev.DeltaY > 0 {
                        -1
                    } else {
                        1
                    }
                    let next = _pkgScroll + step
                    if next >= 0 && next < _pkgCount {
                        _pkgScroll = next
                        dirty = true
                    }
                } else if ev.Kind == VulkanCapsuleProtocol.CompEventPointerDown {
                    if HandleClick(dir, ref shell, win, scale, ev.X, ev.Y) {
                        dirty = true
                    }
                } else if ev.Kind == VulkanCapsuleProtocol.CompEventKeyDown {
                    if HandleKey(dir, desktop, ref shell, ev.KeyCode) {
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

    /// Queries live display geometry, persisted shell preferences, network state, and installed packages.
    /// @param dir Connected `SUP.DIR` session.
    /// @param desktop Connected `UI.COMP` session.
    /// @param shell In/out connected `UI.SHELL` client.
    private func RefreshState(dir ServiceSession, desktop BasaltDesktopSession, ref shell BasaltShellClient?) void {
        var info BasaltDisplayInfo = default
        if desktop.QueryDisplayInfo(out info) == SipServiceProtocol.RpcOk {
            _dispW = info.Width
            _dispH = info.Height
            _dispScale = uint32(info.UiScale)
            _refreshMilliHz = info.RefreshMilliHz
        }
        if shell == nil {
            let _ = BasaltShellClient.Connect(dir, out shell)
        }
        let client BasaltShellClient? = shell
        if client == nil {
            SetStatus("UI.SHELL unavailable")
            return
        }
        var prefs BasaltShellPrefs = default
        let pSt = client.QueryPrefs(out prefs)
        if pSt == SipServiceProtocol.RpcErrPeerClosed {
            client.Dispose()
            shell = nil
            SetStatus("UI.SHELL disconnected")
            return
        }
        if pSt == SipServiceProtocol.RpcOk {
            _activeTheme = prefs.ActiveTheme
            _theme = BasaltDesktopTheme.FromId(prefs.ActiveTheme)
            _brightness = prefs.Brightness
            _notifSec = prefs.NotificationSeconds
            _doNotDisturb = prefs.DoNotDisturb
            _netIpv4 = prefs.NetIpv4
            _netNicKind = prefs.NetNicKind
            _wifiInstalled = prefs.WifiInstalled
            _wifiState = prefs.WifiState
        }
        var nicKind uint32 = 0U
        var ipv4 uint32 = 0U
        var wifiOn = false
        var wifiSt uint32 = 0U
        if client.QueryNetwork(out nicKind, out ipv4, out wifiOn, out wifiSt) == SipServiceProtocol.RpcOk {
            _netNicKind = nicKind
            _netIpv4 = ipv4
            _wifiInstalled = wifiOn
            _wifiState = wifiSt
        }
        let pkgSt = client.ListPackages(_pkgs, out _pkgCount)
        if pkgSt == SipServiceProtocol.RpcOk && _pkgCount >= _pkgs.Length && _pkgs.Length < MaxPackagesCap {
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
        if _pkgScroll >= _pkgCount {
            _pkgScroll = 0
        }
        SetStatus("Synchronized with UI.SHELL")
    }

    /// Handles aligned pointer clicks across theme buttons, brightness bar, toast duration, DND toggle, and refresh.
    /// @param dir Connected `SUP.DIR` session.
    /// @param shell In/out connected `UI.SHELL` client.
    /// @param win Active Settings window.
    /// @param s HiDPI scale factor.
    /// @param x Window-local pointer X coordinate.
    /// @param y Window-local pointer Y coordinate.
    /// @returns True when the surface needs repaint.
    private func HandleClick(
        dir ServiceSession,
        ref shell BasaltShellClient?,
        win BasaltWindow,
        s uint32,
        x uint32,
        y uint32
    ) bool {
        let pad = 14U * s
        let btnW = 124U * s
        let gap = 8U * s
        if y >= (36U * s) && y < (64U * s) {
            var picked uint32 = 99U
            let b0 = pad
            let b1 = pad + btnW + gap
            let b2 = b1 + btnW + gap
            if x >= b0 && x < (b0 + btnW) {
                picked = 0U
            } else if x >= b1 && x < (b1 + btnW) {
                picked = 1U
            } else if x >= b2 && x < (b2 + btnW) {
                picked = 2U
            }
            if picked <= VulkanCapsuleProtocol.CompThemeGraphiteLight {
                _focusSection = 0
                ApplyTheme(dir, ref shell, picked)
                return true
            }
        }
        if y >= (96U * s) && y < (122U * s) {
            _focusSection = 1
            let barW = if win.Width > (pad * 2U) {
                win.Width - (pad * 2U)
            } else {
                100U * s
            }
            let raw = if x > pad {
                ((x - pad) * 100U) / barW
            } else {
                20U
            }
            let clamped = if raw < 20U {
                20U
            } else if raw > 100U {
                100U
            } else {
                raw
            }
            ApplyPrefs(dir, ref shell, clamped, 0U, 0U)
            return true
        }
        if y >= (128U * s) && y < (152U * s) {
            _focusSection = 2
            let nextSec = if _notifSec >= 15U {
                2U
            } else {
                _notifSec + 1U
            }
            ApplyPrefs(dir, ref shell, 0U, nextSec, 0U)
            return true
        }
        if y >= (156U * s) && y < (180U * s) {
            _focusSection = 3
            let nextDnd = if _doNotDisturb {
                1U
            } else {
                2U
            }
            ApplyPrefs(dir, ref shell, 0U, 0U, nextDnd)
            return true
        }
        return false
    }

    /// Handles keyboard navigation (`Tab` cycle section, `Left`/`Right` adjust active control, `Up`/`Down` scroll packages, `R` refresh).
    /// @param dir Connected `SUP.DIR` session.
    /// @param desktop Connected `UI.COMP` session.
    /// @param shell In/out connected `UI.SHELL` client.
    /// @param keyCode Key code delivered to Settings.
    /// @returns True when the surface needs repaint.
    private func HandleKey(
        dir ServiceSession,
        desktop BasaltDesktopSession,
        ref shell BasaltShellClient?,
        keyCode uint32
    ) bool {
        if keyCode == 0x09U {
            _focusSection = (_focusSection + 1) % 5
            return true
        }
        if keyCode == 114U || keyCode == 82U {
            RefreshState(dir, desktop, ref shell)
            return true
        }
        if keyCode == InputNetworkProtocol.KeyUp {
            if _focusSection == 4 && _pkgScroll > 0 {
                _pkgScroll = _pkgScroll - 1
                return true
            }
            if _focusSection > 0 {
                _focusSection = _focusSection - 1
                return true
            }
            return false
        }
        if keyCode == InputNetworkProtocol.KeyDown {
            if _focusSection == 4 {
                if (_pkgScroll + 1) < _pkgCount {
                    _pkgScroll = _pkgScroll + 1
                    return true
                }
                return false
            }
            _focusSection = _focusSection + 1
            return true
        }
        let isLeft = keyCode == InputNetworkProtocol.KeyLeft
        let isRight = keyCode == InputNetworkProtocol.KeyRight || keyCode == 10U || keyCode == 13U || keyCode == 32U
        if !isLeft && !isRight {
            return false
        }
        if _focusSection == 0 {
            let nextTheme = if isLeft {
                if _activeTheme == 0U {
                    2U
                } else {
                    _activeTheme - 1U
                }
            } else {
                (_activeTheme + 1U) % 3U
            }
            ApplyTheme(dir, ref shell, nextTheme)
            return true
        }
        if _focusSection == 1 {
            let nextB = if isLeft {
                if _brightness > 30U {
                    _brightness - 10U
                } else {
                    20U
                }
            } else {
                if _brightness < 90U {
                    _brightness + 10U
                } else {
                    100U
                }
            }
            ApplyPrefs(dir, ref shell, nextB, 0U, 0U)
            return true
        }
        if _focusSection == 2 {
            let nextS = if isLeft {
                if _notifSec > 2U {
                    _notifSec - 1U
                } else {
                    15U
                }
            } else {
                if _notifSec < 15U {
                    _notifSec + 1U
                } else {
                    2U
                }
            }
            ApplyPrefs(dir, ref shell, 0U, nextS, 0U)
            return true
        }
        if _focusSection == 3 {
            let nextDnd = if _doNotDisturb {
                1U
            } else {
                2U
            }
            ApplyPrefs(dir, ref shell, 0U, 0U, nextDnd)
            return true
        }
        return false
    }

    /// Sends a theme change request to `UI.SHELL` and updates local state only after success.
    /// @param dir Connected `SUP.DIR` session.
    /// @param shell In/out connected `UI.SHELL` client.
    /// @param themeId Target theme preset (`0..2`).
    private func ApplyTheme(dir ServiceSession, ref shell BasaltShellClient?, themeId uint32) void {
        if shell == nil {
            let _ = BasaltShellClient.Connect(dir, out shell)
        }
        let client BasaltShellClient? = shell
        if client == nil {
            SetStatus("Theme update failed: UI.SHELL offline")
            return
        }
        let st = client.SetTheme(themeId)
        if st == SipServiceProtocol.RpcErrPeerClosed {
            client.Dispose()
            shell = nil
            SetStatus("Theme update failed: UI.SHELL disconnected")
            return
        }
        if st != SipServiceProtocol.RpcOk {
            SetStatus("Theme update rejected")
            return
        }
        _activeTheme = themeId
        _theme = BasaltDesktopTheme.FromId(themeId)
        SetStatus("Theme saved")
    }

    /// Sends preference updates to `UI.SHELL` and updates local state only after success.
    /// @param dir Connected `SUP.DIR` session.
    /// @param shell In/out connected `UI.SHELL` client.
    /// @param brightness Brightness (`0`=keep or `20..100`).
    /// @param notifSec Toast seconds (`0`=keep or `2..15`).
    /// @param dndMode `0`=keep, `1`=off, `2`=on.
    private func ApplyPrefs(
        dir ServiceSession,
        ref shell BasaltShellClient?,
        brightness uint32,
        notifSec uint32,
        dndMode uint32
    ) void {
        if shell == nil {
            let _ = BasaltShellClient.Connect(dir, out shell)
        }
        let client BasaltShellClient? = shell
        if client == nil {
            SetStatus("Save failed: UI.SHELL offline")
            return
        }
        let st = client.SetPrefs(brightness, notifSec, dndMode)
        if st == SipServiceProtocol.RpcErrPeerClosed {
            client.Dispose()
            shell = nil
            SetStatus("Save failed: UI.SHELL disconnected")
            return
        }
        if st != SipServiceProtocol.RpcOk {
            SetStatus("Preference update rejected")
            return
        }
        if brightness != 0U {
            _brightness = brightness
        }
        if notifSec != 0U {
            _notifSec = notifSec
        }
        if dndMode == 1U {
            _doNotDisturb = false
        } else if dndMode == 2U {
            _doNotDisturb = true
        }
        SetStatus("Preferences saved")
    }

    /// Writes a plain ASCII diagnostic message into <see cref="_status"/>.
    /// @param text Message literal.
    private func SetStatus(text string) void {
        _statusLen = 0
        BasaltDesktopFormat.AppendLiteral(_status, ref _statusLen, _status.Length, text)
    }

    /// Renders and presents the Settings window.
    /// @param win Active Settings window.
    /// @param s HiDPI scale factor.
    private func Render(win BasaltWindow, s uint32) void {
        let pad = 14U * s
        let w = win.Width
        let h = win.Height
        let footerH = 24U * s
        let bodyBot = if h > footerH {
            h - footerH
        } else {
            h
        }
        win.FillSolid(_theme.WindowBg)

        BasaltDesktopIcons.DrawGlyph(
            win,
            int32(pad),
            int32(9U * s),
            14U * s,
            BasaltGlyphKind.SettingsGear,
            if _focusSection == 0 {
                _theme.AccentCopper
            } else {
                _theme.TextMuted
            }
        )
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(pad + (20U * s)),
            int32(12U * s),
            "Appearance (Theme)",
            if _focusSection == 0 {
                _theme.AccentCopper
            } else {
                _theme.TextMuted
            },
            s
        )
        let btnW = 124U * s
        let gap = 8U * s
        RenderThemeButton(win, pad, 36U * s, btnW, 26U * s, s, "Slate Dark", _activeTheme == 0U)
        RenderThemeButton(win, pad + btnW + gap, 36U * s, btnW, 26U * s, s, "Midnight", _activeTheme == 1U)
        RenderThemeButton(win, pad + ((btnW + gap) * 2U), 36U * s, btnW, 26U * s, s, "Graphite", _activeTheme == 2U)

        var len int32 = 0
        BasaltDesktopFormat.AppendLiteral(_row, ref len, _row.Length, "Display: ")
        BasaltDesktopFormat.AppendU32(_row, ref len, _row.Length, _dispW)
        BasaltDesktopFormat.AppendChar(_row, ref len, _row.Length, 120U)
        BasaltDesktopFormat.AppendU32(_row, ref len, _row.Length, _dispH)
        BasaltDesktopFormat.AppendLiteral(_row, ref len, _row.Length, " @ ")
        BasaltDesktopFormat.AppendU32(_row, ref len, _row.Length, _refreshMilliHz / 1000U)
        BasaltDesktopFormat.AppendLiteral(_row, ref len, _row.Length, "Hz  Scale ")
        BasaltDesktopFormat.AppendU32(_row, ref len, _row.Length, _dispScale)
        BasaltDesktopFormat.AppendChar(_row, ref len, _row.Length, 120U)
        BasaltDesktopCanvas.DrawTextAa(win, int32(pad), int32(72U * s), _row, 0, len, _theme.TextPrimary, s)

        len = 0
        BasaltDesktopFormat.AppendLiteral(_row, ref len, _row.Length, "Brightness: ")
        BasaltDesktopFormat.AppendU32(_row, ref len, _row.Length, _brightness)
        BasaltDesktopFormat.AppendChar(_row, ref len, _row.Length, 37U)
        BasaltDesktopIcons.DrawGlyph(
            win,
            int32(pad),
            int32(91U * s),
            14U * s,
            BasaltGlyphKind.Brightness,
            if _focusSection == 1 {
                _theme.AccentCopper
            } else {
                _theme.TextMuted
            }
        )
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(pad + (20U * s)),
            int32(94U * s),
            _row,
            0,
            len,
            if _focusSection == 1 {
                _theme.AccentCopper
            } else {
                _theme.TextPrimary
            },
            s
        )
        let barW = if w > (pad * 2U) {
            w - (pad * 2U)
        } else {
            100U * s
        }
        win.FillRect(pad, 110U * s, barW, 8U * s, _theme.CardBg)
        win.FillRect(pad, 110U * s, (barW * _brightness) / 100U, 8U * s, _theme.AccentCopper)

        len = 0
        BasaltDesktopFormat.AppendLiteral(_row, ref len, _row.Length, "Toast Duration: ")
        BasaltDesktopFormat.AppendU32(_row, ref len, _row.Length, _notifSec)
        BasaltDesktopFormat.AppendLiteral(_row, ref len, _row.Length, "s  (click / Left-Right)")
        BasaltDesktopIcons.DrawGlyph(
            win,
            int32(pad),
            int32(129U * s),
            14U * s,
            BasaltGlyphKind.Bell,
            if _focusSection == 2 {
                _theme.AccentCopper
            } else {
                _theme.TextMuted
            }
        )
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(pad + (20U * s)),
            int32(132U * s),
            _row,
            0,
            len,
            if _focusSection == 2 {
                _theme.AccentCopper
            } else {
                _theme.TextPrimary
            },
            s
        )

        BasaltDesktopIcons.DrawGlyph(
            win,
            int32(pad),
            int32(155U * s),
            14U * s,
            BasaltGlyphKind.Moon,
            if _doNotDisturb || _focusSection == 3 {
                _theme.AccentCopper
            } else {
                _theme.TextMuted
            }
        )
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(pad + (20U * s)),
            int32(158U * s),
            if _doNotDisturb {
                "Do Not Disturb: ON  (click / Space)"
            } else {
                "Do Not Disturb: OFF (click / Space)"
            },
            if _focusSection == 3 {
                _theme.AccentCopper
            } else {
                _theme.TextPrimary
            },
            s
        )

        len = 0
        BasaltDesktopFormat.AppendLiteral(_row, ref len, _row.Length, "Network: ")
        var netGlyph = BasaltGlyphKind.Offline
        if _wifiInstalled && _wifiState == 6U {
            BasaltDesktopFormat.AppendLiteral(_row, ref len, _row.Length, "Wi-Fi Connected")
            netGlyph = BasaltGlyphKind.Wifi
        } else if _netNicKind != InputNetworkProtocol.NicKindNone && _netIpv4 != 0U {
            BasaltDesktopFormat.AppendLiteral(_row, ref len, _row.Length, "Ethernet ")
            BasaltDesktopFormat.AppendIpv4(_row, ref len, _row.Length, _netIpv4)
            netGlyph = BasaltGlyphKind.Wired
        } else {
            BasaltDesktopFormat.AppendLiteral(_row, ref len, _row.Length, "Offline")
        }
        BasaltDesktopIcons.DrawGlyph(win, int32(pad), int32(179U * s), 14U * s, netGlyph, _theme.TextMuted)
        BasaltDesktopCanvas.DrawTextAa(win, int32(pad + (20U * s)), int32(182U * s), _row, 0, len, _theme.TextMuted, s)

        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(pad),
            int32(208U * s),
            "Installed Package Capabilities",
            if _focusSection == 4 {
                _theme.AccentCopper
            } else {
                _theme.TextMuted
            },
            s
        )
        let rowH = 18U * s
        var drawn int32 = 0
        var r = _pkgScroll
        while r < _pkgCount {
            let ry = (230U * s) + (uint32(drawn) * rowH)
            if (ry + rowH) > bodyBot {
                break
            }
            len = 0
            let idLen = _pkgs[r].CopyIdAscii(_tmpId, 0, 24)
            BasaltDesktopFormat.AppendSlice(_row, ref len, _row.Length, _tmpId, 0, idLen)
            BasaltDesktopFormat.AppendLiteral(_row, ref len, _row.Length, ": ")
            BasaltDesktopFormat.AppendCapabilities(_row, ref len, _row.Length, _pkgs[r].Capabilities)
            BasaltDesktopCanvas.DrawTextAa(win, int32(pad), int32(ry), _row, 0, len, _theme.TextPrimary, s)
            r = r + 1
            drawn = drawn + 1
        }

        win.FillRect(0U, bodyBot, w, s, _theme.Border)
        win.FillRect(
            0U,
            bodyBot + s,
            w,
            if footerH > s {
                footerH - s
            } else {
                0U
            },
            _theme.HeaderBg
        )
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(pad),
            int32(bodyBot + (6U * s)),
            _status,
            0,
            _statusLen,
            _theme.TextMuted,
            s
        )

        let _ = win.Present(VulkanCapsuleProtocol.PresentFlagMirrorGop | VulkanCapsuleProtocol.PresentFlagSkipHash)
    }

    /// Draws one selectable theme button.
    /// @param win Target Settings window.
    /// @param x Button X coordinate.
    /// @param y Button Y coordinate.
    /// @param w Button width.
    /// @param h Button height.
    /// @param s HiDPI scale factor.
    /// @param label Button text literal.
    /// @param active True when currently selected.
    private func RenderThemeButton(
        win BasaltWindow,
        x uint32,
        y uint32,
        w uint32,
        h uint32,
        s uint32,
        label string,
        active bool
    ) void {
        BasaltDesktopCanvas.FillRoundedRect(
            win,
            int32(x),
            int32(y),
            w,
            h,
            4U * s,
            s,
            if active {
                _theme.HoverBg
            } else {
                _theme.CardBg
            },
            if active {
                _theme.AccentCopper
            } else {
                _theme.Border
            }
        )
        BasaltDesktopCanvas.DrawTextAa(win, int32(x + (12U * s)), int32(y + (7U * s)), label, _theme.TextPrimary, s)
    }
}

/// Standalone Ring-3 Settings application entry point (`basalt.settings`).
public shared class SettingsProgram {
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
        let ui = SettingsApp()
        let exitCode = ui.Run(app)
        app.Exit(exitCode)
        app.Dispose()
    }
}
