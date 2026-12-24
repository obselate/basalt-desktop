package Basalt.Sip.Shell

import Basalt.Desktop.Sdk
import Basalt.Sdk
import Basalt.Sip.Common

/// Renders the optional opt-in restart session restore checklist listing previously open eligible packages unchecked by default.
public class SessionRestoreView {
    /// Active session restore overlay window, or nil when closed.
    public var RestoreWindow BasaltWindow? = nil

    /// Shared shell theme palette reference.
    private var _theme ShellTheme

    /// Shared placement and restore candidate store reference.
    private var _placements SessionPlacementStore

    /// Cached integer HiDPI scale factor.
    private var _scale uint32 = 1U

    /// Initializes a new session restore view bound to <paramref name="theme"/> and <paramref name="placements"/>.
    /// @param theme Active <see cref="ShellTheme"/> instance.
    /// @param placements Active <see cref="SessionPlacementStore"/> instance.
    public init(theme ShellTheme, placements SessionPlacementStore) {
        _theme = theme
        _placements = placements
    }

    /// Opens the session restore checklist when at least one eligible candidate exists and acquires keyboard focus.
    /// @param desktop Connected `UI.COMP` desktop session.
    /// @param control Connected privileged `UI.COMP` shell control session.
    /// @param deskW Desktop width in pixels.
    /// @param deskH Desktop height in pixels.
    /// @param scale Integer HiDPI scale factor.
    /// @returns True when displayed.
    public func Open(
        desktop BasaltDesktopSession,
        control BasaltShellControlSession,
        deskW uint32,
        deskH uint32,
        scale uint32
    ) bool {
        Close()
        if _placements.RestorePkgCount <= 0 {
            return false
        }
        _scale = if scale >= 2U {
            2U
        } else {
            1U
        }
        let s = _scale
        let desiredW = 360U * s
        let winW = if desiredW < deskW {
            desiredW
        } else {
            deskW
        }
        let winH = (96U * s) + (uint32(_placements.RestorePkgCount) * (28U * s))
        let maxH = if deskH > (60U * s) {
            deskH - (60U * s)
        } else {
            deskH
        }
        let effH = if winH < maxH {
            winH
        } else {
            maxH
        }
        var win BasaltWindow? = nil
        if desktop.CreateWindow(
            BasaltDesktopWire.CenterCoord(deskW, winW),
            BasaltDesktopWire.CenterCoord(deskH, effH),
            winW,
            effH,
            96U,
            out win,
            VulkanCapsuleProtocol.WindowFlagChromeless | VulkanCapsuleProtocol.WindowFlagShellOverlay,
            "SESSION.RESTORE"
        ) != SipServiceProtocol.RpcOk ||
            win == nil {
            return false
        }
        RestoreWindow = win
        let _ = control.FocusWindow(win.WindowId)
        Render()
        return true
    }

    /// Handles a left click inside the restore checklist (toggle checkboxes, Restore Selected, or Start Fresh).
    /// @param dir Connected `SUP.DIR` session used to launch selected packages dynamically.
    /// @param relX Window-local pointer X coordinate.
    /// @param relY Window-local pointer Y coordinate.
    /// @returns True when handled.
    public func HandleClick(dir ServiceSession, relX uint32, relY uint32) bool {
        let win BasaltWindow? = RestoreWindow
        if win == nil {
            return false
        }
        let s = _scale
        let footerY = if win.Height > (42U * s) {
            win.Height - (42U * s)
        } else {
            0U
        }
        if relY >= footerY {
            if relX >= (win.Width / 2U) {
                var i int32 = 0
                while i < _placements.RestorePkgCount {
                    if _placements.RestoreSelected[i] {
                        let _ = _placements.LaunchRestoreCandidate(dir, i)
                    }
                    i = i + 1
                }
            }
            _placements.RestorePkgCount = 0
            Close()
            return true
        }
        if relY >= (42U * s) {
            let row = int32((relY - (42U * s)) / (28U * s))
            if row >= 0 && row < _placements.RestorePkgCount {
                _placements.RestoreSelected[row] = !_placements.RestoreSelected[row]
                Render()
                return true
            }
        }
        return false
    }

    /// Handles `Escape` dismissal without launching any candidates.
    /// @param keyCode Key code delivered to the restore prompt.
    /// @returns True when dismissed.
    public func HandleKey(keyCode uint32) bool {
        if RestoreWindow != nil && keyCode == 0x1BU {
            _placements.RestorePkgCount = 0
            Close()
            return true
        }
        return false
    }

    /// Closes the session restore checklist overlay.
    public func Close() void {
        let win BasaltWindow? = RestoreWindow
        if win != nil {
            win.Dispose()
            RestoreWindow = nil
        }
    }

    /// Renders and presents the session restore checklist.
    public func Render() void {
        let win BasaltWindow? = RestoreWindow
        if win == nil {
            return
        }
        let s = _scale
        win.FillSolid(_theme.PanelBg())
        BasaltDesktopCanvas.FillRoundedRect(
            win,
            0,
            0,
            win.Width,
            win.Height,
            6U * s,
            s,
            _theme.PanelBg(),
            _theme.AccentCopper()
        )
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(14U * s),
            int32(14U * s),
            "Restore Previous Windows",
            _theme.AccentCopper(),
            s
        )
        let listBottom = if win.Height > (42U * s) {
            win.Height - (42U * s)
        } else {
            42U * s
        }
        var r int32 = 0
        while r < _placements.RestorePkgCount {
            let ry = (42U * s) + (uint32(r) * (28U * s))
            if (ry + (26U * s)) > listBottom {
                break
            }
            let checked = _placements.RestoreSelected[r]
            BasaltDesktopCanvas.FillRoundedRect(
                win,
                int32(14U * s),
                int32(ry + (4U * s)),
                16U * s,
                16U * s,
                2U * s,
                s,
                if checked {
                    _theme.AccentCopper()
                } else {
                    _theme.CardBg()
                },
                _theme.Border()
            )
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(38U * s),
                int32(ry + (6U * s)),
                _placements.RestorePkgIds,
                r * SessionPlacementStore.RestoreIdStride,
                _placements.RestorePkgLens[r],
                _theme.TextPrimary(),
                s
            )
            r = r + 1
        }
        let by = if win.Height > (38U * s) {
            win.Height - (38U * s)
        } else {
            0U
        }
        BasaltDesktopCanvas.FillRoundedRect(
            win,
            int32(14U * s),
            int32(by),
            140U * s,
            26U * s,
            4U * s,
            s,
            _theme.CardBg(),
            _theme.Border()
        )
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(36U * s),
            int32(by + (7U * s)),
            "Start Fresh",
            _theme.TextPrimary(),
            s
        )
        let rightX = if win.Width > (154U * s) {
            win.Width - (154U * s)
        } else {
            160U * s
        }
        BasaltDesktopCanvas.FillRoundedRect(
            win,
            int32(rightX),
            int32(by),
            140U * s,
            26U * s,
            4U * s,
            s,
            _theme.HoverBg(),
            _theme.AccentCopper()
        )
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(rightX + (14U * s)),
            int32(by + (7U * s)),
            "Restore Selected",
            _theme.TextPrimary(),
            s
        )
        let _ = win.Present(VulkanCapsuleProtocol.PresentFlagMirrorGop | VulkanCapsuleProtocol.PresentFlagSkipHash)
    }
}
