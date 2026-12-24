package Basalt.Sip.Shell

import Basalt.Desktop.Sdk
import Basalt.Sdk
import Basalt.Sip.Common

/// Renders the topmost transparent-scrim `WindowFlagTrustedOverlay` recovery card triggered by `Super + Escape`.
public class RecoveryOverlayView {
    /// Recovery action code returning control to the desktop without closing the window.
    public const ActionReturnToDesktop uint32 = 0U

    /// Recovery action code resuming the responsive target window.
    public const ActionResumeApp uint32 = 1U

    /// Recovery action code force-closing the target window directly via `UI.COMP`.
    public const ActionForceClose uint32 = 2U

    /// Active topmost recovery overlay window, or nil when closed.
    public var OverlayWindow BasaltWindow? = nil

    /// Target window identifier captured when `Super + Escape` fired, or 0.
    public var TargetWinId uint32 = 0U

    /// True when pointer capture was released on entry.
    public var WasCaptured bool = false

    /// True when borderless fullscreen was exited on entry.
    public var WasFullscreen bool = false

    /// True when the target window had an unanswered liveness ping.
    public var IsStalled bool = false

    /// Currently highlighted button index (`0`=Desktop, `1`=Resume App, `2`=Force Close).
    public var SelectedAction uint32 = ActionReturnToDesktop

    /// Shared shell theme palette reference.
    private var _theme ShellTheme

    /// Shared catalog state reference.
    private var _catalog ShellCatalogState

    /// Shared Open Edge view reference for revealing controls on return.
    private var _openEdge OpenEdgeView

    /// Target window title bytes copied from <see cref="_catalog"/>.
    private var _targetTitle[]uint8 = [48]uint8{}

    /// Valid byte length of <see cref="_targetTitle"/>.
    private var _targetTitleLen int32 = 0

    /// Cached desktop width for hit-testing and layout.
    private var _deskW uint32 = 1024U

    /// Cached desktop height for hit-testing and layout.
    private var _deskH uint32 = 768U

    /// Cached integer HiDPI scale factor.
    private var _scale uint32 = 1U

    /// Initializes a new recovery overlay view.
    /// @param theme Active <see cref="ShellTheme"/> instance.
    /// @param catalog Active <see cref="ShellCatalogState"/> instance.
    /// @param openEdge Active <see cref="OpenEdgeView"/> instance.
    public init(theme ShellTheme, catalog ShellCatalogState, openEdge OpenEdgeView) {
        _theme = theme
        _catalog = catalog
        _openEdge = openEdge
    }

    /// Opens the topmost translucent-scrim recovery overlay and acquires keyboard focus.
    /// @param desktop Connected `UI.COMP` desktop session.
    /// @param control Connected privileged `UI.COMP` shell control session.
    /// @param deskW Desktop width in pixels.
    /// @param deskH Desktop height in pixels.
    /// @param scale Integer HiDPI scale factor.
    /// @param targetWinId Target window identifier, or 0 when unfocused.
    /// @param flags Recovery flags bitmask (`bit0`=wasFullscreen, `bit1`=wasCaptured, `bit2`=isStalled).
    /// @returns True when displayed cleanly.
    public func Open(
        desktop BasaltDesktopSession,
        control BasaltShellControlSession,
        deskW uint32,
        deskH uint32,
        scale uint32,
        targetWinId uint32,
        flags uint32
    ) bool {
        Close()
        _deskW = deskW
        _deskH = deskH
        _scale = if scale >= 2U {
            2U
        } else {
            1U
        }
        TargetWinId = targetWinId
        WasFullscreen = (flags & 1U) != 0U
        WasCaptured = (flags & 2U) != 0U
        IsStalled = (flags & 4U) != 0U
        SelectedAction = ActionReturnToDesktop
        _targetTitleLen = 0
        if targetWinId != 0U {
            var i int32 = 0
            while i < _catalog.WindowCount {
                if _catalog.Windows[i].WindowId == targetWinId {
                    _targetTitleLen = _catalog.Windows[i].CopyTitleAscii(_targetTitle, 0, _targetTitle.Length)
                    break
                }
                i = i + 1
            }
            var responsive = true
            var pendingNonce uint32 = 0U
            var elapsedCycles uint64 = 0UL
            if control.QueryWindowResponsive(
                targetWinId,
                out responsive,
                out pendingNonce,
                out elapsedCycles
            ) == SipServiceProtocol.RpcOk &&
                !responsive {
                IsStalled = true
            }
        }
        var win BasaltWindow? = nil
        if desktop.CreateWindow(
            0U,
            0U,
            deskW,
            deskH,
            101U,
            out win,
            VulkanCapsuleProtocol.WindowFlagChromeless |
            VulkanCapsuleProtocol.WindowFlagTrustedOverlay |
            VulkanCapsuleProtocol.WindowFlagTransparent,
            "RECOVERY"
        ) != SipServiceProtocol.RpcOk ||
            win == nil {
            return false
        }
        OverlayWindow = win
        let _ = control.FocusWindow(win.WindowId)
        Render()
        return true
    }

    /// Handles a left click inside the recovery card.
    /// @param desktop Connected `UI.COMP` desktop session.
    /// @param control Connected privileged `UI.COMP` shell control session.
    /// @param relX Screen X coordinate.
    /// @param relY Screen Y coordinate.
    /// @returns True when an action executed and dismissed the overlay.
    public func HandleClick(
        desktop BasaltDesktopSession,
        control BasaltShellControlSession,
        relX uint32,
        relY uint32
    ) bool {
        if OverlayWindow == nil {
            return false
        }
        let s = _scale
        let cardW = if (420U * s) < _deskW {
            420U * s
        } else {
            _deskW
        }
        let cardH = if (200U * s) < _deskH {
            200U * s
        } else {
            _deskH
        }
        let cx = BasaltDesktopWire.CenterCoord(_deskW, cardW)
        let cy = BasaltDesktopWire.CenterCoord(_deskH, cardH)
        let btnW = 120U * s
        let btnH = 30U * s
        let btnY = if (cy + cardH) > (btnH + (18U * s)) {
            cy + cardH - btnH - (18U * s)
        } else {
            cy
        }
        let b0X = cx + (16U * s)
        let b1X = cx + (150U * s)
        let b2X = cx + (284U * s)
        if relY >= btnY && relY < (btnY + btnH) {
            if relX >= b0X && relX < (b0X + btnW) {
                ExecuteAction(desktop, control, ActionReturnToDesktop)
                return true
            }
            if relX >= b1X && relX < (b1X + btnW) {
                ExecuteAction(desktop, control, ActionResumeApp)
                return true
            }
            if relX >= b2X && relX < (b2X + btnW) {
                ExecuteAction(desktop, control, ActionForceClose)
                return true
            }
        }
        return false
    }

    /// Handles keyboard navigation and confirmation (`Escape` returns to desktop, `Tab`/arrows cycle, `Enter` executes).
    /// @param desktop Connected `UI.COMP` desktop session.
    /// @param control Connected privileged `UI.COMP` shell control session.
    /// @param keyCode Key code delivered to the recovery overlay.
    /// @returns True when handled.
    public func HandleKey(desktop BasaltDesktopSession, control BasaltShellControlSession, keyCode uint32) bool {
        if OverlayWindow == nil {
            return false
        }
        if keyCode == 0x1BU {
            ExecuteAction(desktop, control, ActionReturnToDesktop)
            return true
        }
        if keyCode == InputNetworkProtocol.KeyLeft {
            SelectedAction = if SelectedAction == 0U {
                2U
            } else {
                SelectedAction - 1U
            }
            Render()
            return true
        }
        if keyCode == 0x09U || keyCode == InputNetworkProtocol.KeyRight {
            SelectedAction = (SelectedAction + 1U) % 3U
            Render()
            return true
        }
        if keyCode == 10U || keyCode == 13U {
            ExecuteAction(desktop, control, SelectedAction)
            return true
        }
        return false
    }

    /// Force-closes the target window directly through `UI.COMP`, then dismisses recovery.
    /// @param desktop Connected `UI.COMP` desktop session.
    /// @param control Connected privileged `UI.COMP` shell control session.
    public func ForceCloseTarget(desktop BasaltDesktopSession, control BasaltShellControlSession) void {
        let target = TargetWinId
        Close()
        if target != 0U {
            let _ = control.CloseWindow(target)
        }
        _openEdge.RevealOverMaximized(desktop)
    }

    /// Dismisses the recovery overlay without closing the target window.
    public func Close() void {
        let win BasaltWindow? = OverlayWindow
        if win != nil {
            win.Dispose()
            OverlayWindow = nil
        }
    }

    /// Renders the translucent scrim backdrop and centered recovery action card.
    public func Render() void {
        let win BasaltWindow? = OverlayWindow
        if win == nil {
            return
        }
        let s = _scale
        win.FillSolid(_theme.Scrim())
        let cardW = if (420U * s) < _deskW {
            420U * s
        } else {
            _deskW
        }
        let cardH = if (200U * s) < _deskH {
            200U * s
        } else {
            _deskH
        }
        let cx = BasaltDesktopWire.CenterCoord(_deskW, cardW)
        let cy = BasaltDesktopWire.CenterCoord(_deskH, cardH)
        BasaltDesktopCanvas.FillRoundedRect(
            win,
            int32(cx),
            int32(cy),
            cardW,
            cardH,
            6U * s,
            s,
            _theme.PanelBg(),
            _theme.AccentCopper()
        )
        _theme.DrawBasaltSymbol(win, int32(cx + (18U * s)), int32(cy + (16U * s)), 18U * s, _theme.AccentCopper())
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(cx + (44U * s)),
            int32(cy + (19U * s)),
            "DESKTOP RECOVERY",
            _theme.AccentCopper(),
            s
        )
        if _targetTitleLen > 0 {
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(cx + (18U * s)),
                int32(cy + (54U * s)),
                _targetTitle,
                0,
                _targetTitleLen,
                _theme.TextPrimary(),
                s
            )
        } else {
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(cx + (18U * s)),
                int32(cy + (54U * s)),
                "Active Desktop Session",
                _theme.TextPrimary(),
                s
            )
        }
        let captureText = if WasCaptured {
            "Input capture released"
        } else if WasFullscreen {
            "Exited borderless fullscreen"
        } else {
            "Super + Escape recovery active"
        }
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(cx + (18U * s)),
            int32(cy + (80U * s)),
            captureText,
            _theme.TextMuted(),
            s
        )
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(cx + (18U * s)),
            int32(cy + (104U * s)),
            if IsStalled {
                "Status: App not responding"
            } else {
                "Status: Responsive"
            },
            if IsStalled {
                ShellTheme.StatusAlert
            } else {
                ShellTheme.StatusOk
            },
            s
        )

        let btnW = 120U * s
        let btnH = 30U * s
        let btnY = if (cy + cardH) > (btnH + (18U * s)) {
            cy + cardH - btnH - (18U * s)
        } else {
            cy
        }
        RenderButton(
            win,
            cx + (16U * s),
            btnY,
            btnW,
            btnH,
            s,
            "Desktop",
            SelectedAction == ActionReturnToDesktop,
            false
        )
        RenderButton(win, cx + (150U * s), btnY, btnW, btnH, s, "Resume App", SelectedAction == ActionResumeApp, false)
        RenderButton(win, cx + (284U * s), btnY, btnW, btnH, s, "Force Close", SelectedAction == ActionForceClose, true)
        let _ = win.Present(VulkanCapsuleProtocol.PresentFlagMirrorGop | VulkanCapsuleProtocol.PresentFlagSkipHash)
    }

    /// Executes the selected recovery action and dismisses the overlay.
    /// @param desktop Connected `UI.COMP` desktop session.
    /// @param control Connected privileged `UI.COMP` shell control session.
    /// @param action Recovery action constant (`Action*`).
    private func ExecuteAction(desktop BasaltDesktopSession, control BasaltShellControlSession, action uint32) void {
        let target = TargetWinId
        if action == ActionForceClose {
            ForceCloseTarget(desktop, control)
            return
        }
        Close()
        if action == ActionResumeApp && target != 0U {
            let _ = control.FocusWindow(target)
            return
        }
        _openEdge.RevealOverMaximized(desktop)
    }

    /// Draws one recovery action button.
    /// @param win Target overlay window.
    /// @param x Button left X coordinate.
    /// @param y Button top Y coordinate.
    /// @param w Button width.
    /// @param h Button height.
    /// @param s HiDPI scale factor.
    /// @param label Short ASCII button label.
    /// @param selected True when keyboard-focused.
    /// @param danger True for destructive Force Close styling.
    private func RenderButton(
        win BasaltWindow,
        x uint32,
        y uint32,
        w uint32,
        h uint32,
        s uint32,
        label string,
        selected bool,
        danger bool
    ) void {
        let border = if selected {
            if danger {
                ShellTheme.StatusAlert
            } else {
                _theme.AccentCopper()
            }
        } else {
            _theme.Border()
        }
        BasaltDesktopCanvas.FillRoundedRect(
            win,
            int32(x),
            int32(y),
            w,
            h,
            4U * s,
            s,
            if selected {
                _theme.HoverBg()
            } else {
                _theme.CardBg()
            },
            border
        )
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(x + (14U * s)),
            int32(y + (9U * s)),
            label,
            if danger {
                ShellTheme.StatusAlert
            } else {
                _theme.TextPrimary()
            },
            s
        )
    }
}
