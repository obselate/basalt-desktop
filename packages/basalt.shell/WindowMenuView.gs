package Basalt.Sip.Shell

import Basalt.Desktop.Sdk
import Basalt.Sip.Common

/// Renders the `Alt + Space` / title-symbol window context menu anchored near the target window with full snap, state, dynamic pin/unpin, workspace move, and close actions.
public class WindowMenuView {
    /// Active window context menu popover, or nil when closed.
    public var MenuWindow BasaltWindow? = nil

    /// Target one-based compositor window identifier for the open menu.
    public var TargetWinId uint32 = 0U

    /// Shared shell theme palette reference.
    private var _theme ShellTheme

    /// Shared catalog state reference for pin and anchor lookup.
    private var _catalog ShellCatalogState

    /// Cached HiDPI scale factor.
    private var _scale uint32 = 1U

    /// Cached current pin number (`0` or `1..9`) of <see cref="TargetWinId"/>.
    private var _currentPin uint32 = 0U

    /// Cached next free pin slot (`1..9`), or `0` when all 9 pins are occupied.
    private var _nextFreePin uint32 = 1U

    /// Reusable ASCII scratch buffer for dynamic pin label formatting.
    private var _fmt[]uint8 = [48]uint8{}

    /// Initializes a new window menu view bound to <paramref name="theme"/> and <paramref name="catalog"/>.
    /// @param theme Active <see cref="ShellTheme"/> instance.
    /// @param catalog Active <see cref="ShellCatalogState"/> instance.
    public init(theme ShellTheme, catalog ShellCatalogState) {
        _theme = theme
        _catalog = catalog
    }

    /// Opens the window management menu anchored near <paramref name="targetWinId"/> (or cursor coordinates) clamped to desktop bounds.
    /// @param desktop Connected `UI.COMP` desktop session.
    /// @param deskW Desktop width in pixels.
    /// @param deskH Desktop height in pixels.
    /// @param scale Integer HiDPI scale factor.
    /// @param targetWinId Target one-based window identifier.
    /// @param cursorX Current desktop pointer X coordinate.
    /// @param cursorY Current desktop pointer Y coordinate.
    /// @returns True when opened.
    public func Open(
        desktop BasaltDesktopSession,
        deskW uint32,
        deskH uint32,
        scale uint32,
        targetWinId uint32,
        cursorX uint32,
        cursorY uint32
    ) bool {
        Close()
        if targetWinId == 0U {
            return false
        }
        _scale = if scale >= 2U {
            2U
        } else {
            1U
        }
        TargetWinId = targetWinId
        InspectPinState(targetWinId)
        let s = _scale
        let menuW = 220U * s
        let menuH = 224U * s
        var anchorX = cursorX
        var anchorY = cursorY
        var i int32 = 0
        while i < _catalog.WindowCount {
            if _catalog.Windows[i].WindowId == targetWinId {
                anchorX = _catalog.Windows[i].X + (8U * s)
                anchorY = _catalog.Windows[i].Y + (4U * s)
                break
            }
            i = i + 1
        }
        if (uint64(anchorX) + uint64(menuW)) > uint64(deskW) {
            anchorX = if deskW > (menuW + (4U * s)) {
                deskW - menuW - (4U * s)
            } else {
                0U
            }
        }
        if (uint64(anchorY) + uint64(menuH)) > uint64(deskH) {
            anchorY = if deskH > (menuH + (4U * s)) {
                deskH - menuH - (4U * s)
            } else {
                0U
            }
        }
        var win BasaltWindow? = nil
        if desktop.CreateWindow(
            anchorX,
            anchorY,
            menuW,
            menuH,
            97U,
            out win,
            VulkanCapsuleProtocol.WindowFlagChromeless | VulkanCapsuleProtocol.WindowFlagPopupMenu,
            "WIN.MENU"
        ) != SipServiceProtocol.RpcOk ||
            win == nil {
            return false
        }
        MenuWindow = win
        Render()
        return true
    }

    /// Handles a click on one of the window menu actions.
    /// @param control Connected privileged `UI.COMP` shell control session.
    /// @param relY Window-local Y coordinate.
    /// @returns True when handled.
    public func HandleClick(control BasaltShellControlSession, relY uint32) bool {
        if MenuWindow == nil {
            return false
        }
        let s = _scale
        let row = int32(relY / (28U * s))
        let target = TargetWinId
        let curPin = _currentPin
        let freePin = _nextFreePin
        Close()
        if target == 0U {
            return true
        }
        if row == 0 {
            let _ = control.SetWindowState(target, VulkanCapsuleProtocol.WindowActionSnapLeft)
        } else if row == 1 {
            let _ = control.SetWindowState(target, VulkanCapsuleProtocol.WindowActionSnapRight)
        } else if row == 2 {
            let _ = control.SetWindowState(target, VulkanCapsuleProtocol.WindowActionMaximize)
        } else if row == 3 {
            let _ = control.SetWindowState(target, VulkanCapsuleProtocol.WindowActionMinimize)
        } else if row == 4 {
            let _ = control.SetWindowState(target, VulkanCapsuleProtocol.WindowActionToggleAlwaysOnTop)
        } else if row == 5 {
            if curPin >= 1U && curPin <= 9U {
                let _ = control.SetWindowPin(target, 0U)
            } else if freePin >= 1U && freePin <= 9U {
                let _ = control.SetWindowPin(target, freePin)
            }
        } else if row == 6 {
            MoveToNextWorkspace(control, target)
        } else if row == 7 {
            let _ = control.CloseWindow(target)
        }
        return true
    }

    /// Closes the window management menu if open.
    public func Close() void {
        let win BasaltWindow? = MenuWindow
        if win != nil {
            win.Dispose()
            MenuWindow = nil
        }
        TargetWinId = 0U
    }

    /// Renders and presents the window context menu popover.
    public func Render() void {
        let win BasaltWindow? = MenuWindow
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
            4U * s,
            s,
            _theme.PanelBg(),
            _theme.Border()
        )
        let rowH = 28U * s
        BasaltDesktopCanvas.DrawTextAa(win, int32(14U * s), int32(8U * s), "Snap Left", _theme.TextPrimary(), s)
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(14U * s),
            int32(rowH + (8U * s)),
            "Snap Right",
            _theme.TextPrimary(),
            s
        )
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(14U * s),
            int32((rowH * 2U) + (8U * s)),
            "Maximize",
            _theme.TextPrimary(),
            s
        )
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(14U * s),
            int32((rowH * 3U) + (8U * s)),
            "Minimize",
            _theme.TextPrimary(),
            s
        )
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(14U * s),
            int32((rowH * 4U) + (8U * s)),
            "Always on Top",
            _theme.TextPrimary(),
            s
        )
        var pinLen int32 = 0
        if _currentPin >= 1U && _currentPin <= 9U {
            BasaltDesktopFormat.AppendLiteral(_fmt, ref pinLen, _fmt.Length, "Unpin [")
            BasaltDesktopFormat.AppendU32(_fmt, ref pinLen, _fmt.Length, _currentPin)
            BasaltDesktopFormat.AppendChar(_fmt, ref pinLen, _fmt.Length, 93U)
        } else if _nextFreePin >= 1U && _nextFreePin <= 9U {
            BasaltDesktopFormat.AppendLiteral(_fmt, ref pinLen, _fmt.Length, "Pin as [")
            BasaltDesktopFormat.AppendU32(_fmt, ref pinLen, _fmt.Length, _nextFreePin)
            BasaltDesktopFormat.AppendChar(_fmt, ref pinLen, _fmt.Length, 93U)
        } else {
            BasaltDesktopFormat.AppendLiteral(_fmt, ref pinLen, _fmt.Length, "Pins full (1-9)")
        }
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(14U * s),
            int32((rowH * 5U) + (8U * s)),
            _fmt,
            0,
            pinLen,
            _theme.TextPrimary(),
            s
        )
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(14U * s),
            int32((rowH * 6U) + (8U * s)),
            "Move Next Workspace",
            _theme.TextPrimary(),
            s
        )
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(14U * s),
            int32((rowH * 7U) + (8U * s)),
            "Close",
            ShellTheme.StatusAlert,
            s
        )
        let _ = win.Present(VulkanCapsuleProtocol.PresentFlagMirrorGop | VulkanCapsuleProtocol.PresentFlagSkipHash)
    }

    /// Inspects <paramref name="targetWinId"/>'s current pin and finds the lowest free pin slot in `1..9`.
    /// @param targetWinId One-based target window identifier.
    private func InspectPinState(targetWinId uint32) void {
        _currentPin = 0U
        var usedMask uint32 = 0U
        var i int32 = 0
        while i < _catalog.WindowCount {
            let info = _catalog.Windows[i]
            if info.PinNumber >= 1U && info.PinNumber <= 9U {
                usedMask = usedMask | (1U << int32(info.PinNumber))
            }
            if info.WindowId == targetWinId {
                _currentPin = info.PinNumber
            }
            i = i + 1
        }
        _nextFreePin = 0U
        var p uint32 = 1U
        while p <= 9U {
            if (usedMask & (1U << int32(p))) == 0U {
                _nextFreePin = p
                break
            }
            p = p + 1U
        }
    }

    /// Moves <paramref name="targetWinId"/> to the next active workspace (creating one if only a single workspace exists).
    /// @param control Connected privileged `UI.COMP` shell control session.
    /// @param targetWinId One-based target window identifier.
    private func MoveToNextWorkspace(control BasaltShellControlSession, targetWinId uint32) void {
        var curWs uint32 = 0U
        var i int32 = 0
        while i < _catalog.WindowCount {
            if _catalog.Windows[i].WindowId == targetWinId {
                curWs = _catalog.Windows[i].WorkspaceId
                break
            }
            i = i + 1
        }
        var total uint32 = 0U
        var info0 BasaltWorkspaceInfo = default
        if control.QueryWorkspaceAt(0U, out info0, out total) != SipServiceProtocol.RpcOk || total == 0U {
            return
        }
        if total == 1U {
            var newWs uint32 = 0U
            if control.CreateWorkspace("Workspace", out newWs) == SipServiceProtocol.RpcOk {
                let _ = control.MoveWindowToWorkspace(targetWinId, newWs)
            }
            return
        }
        var nextWs = info0.WorkspaceId
        var foundCur = false
        var rank uint32 = 0U
        while rank < total {
            var wsInfo BasaltWorkspaceInfo = default
            var tmpTotal uint32 = 0U
            if control.QueryWorkspaceAt(rank, out wsInfo, out tmpTotal) != SipServiceProtocol.RpcOk {
                break
            }
            if foundCur {
                nextWs = wsInfo.WorkspaceId
                break
            }
            if wsInfo.WorkspaceId == curWs {
                foundCur = true
            }
            rank = rank + 1U
        }
        let _ = control.MoveWindowToWorkspace(targetWinId, nextWs)
    }
}
