package Basalt.Sip.Shell

import Basalt.Desktop.Sdk
import Basalt.Sdk
import Basalt.Sip.Common

/// Renders the lower-left Open Edge shell surface and its multi-window popover list, implementing quick-return and maximized auto-hide.
public class OpenEdgeView {
    /// Maximum app icons concurrently displayed on Open Edge before display width clamps.
    private const MaxEdgeIcons int32 = 16

    /// Upper anti-DoS cap on multi-window popover rows.
    private const MaxPopoverCap int32 = 32

    /// Stride in bytes per cached popover title.
    private const PopTitleStride int32 = 32

    /// Transparent bottom-left Open Edge overlay window.
    public var EdgeWindow BasaltWindow? = nil

    /// Popover window list for multi-window apps (`WindowFlagPopupMenu`).
    public var PopoverWindow BasaltWindow? = nil

    /// True while Open Edge is hidden because a maximized or fullscreen window occupies the workspace.
    public var IsAutoHidden bool = false

    /// True while Open Edge was temporarily revealed over a maximized window via lower-left dwell or `Super`.
    public var IsRevealedOverMax bool = false

    /// True while the Start overlay is open so the Basalt symbol highlights copper.
    public var IsStartOpen bool = false

    /// App slot index whose window list popover is currently open, or `-1`.
    public var PopoverAppIdx int32 = -1

    /// Shared shell theme palette reference.
    private var _theme ShellTheme

    /// Shared catalog state reference.
    private var _catalog ShellCatalogState

    /// Cached desktop width in pixels.
    private var _deskW uint32 = 1024U

    /// Cached desktop height in pixels.
    private var _deskH uint32 = 768U

    /// Integer HiDPI scale factor (1 or 2).
    private var _scale uint32 = 1U

    /// Ordered catalog app indices rendered after the Basalt symbol.
    private var _iconApps[]int32 = [16]int32{}

    /// Valid count in <see cref="_iconApps"/>.
    private var _iconCount int32 = 0

    /// Cached ordered window IDs inside the open popover list.
    private var _popWinIds[]uint32 = [32]uint32{}

    /// Cached window pin numbers inside the open popover list.
    private var _popWinPins[]uint32 = [32]uint32{}

    /// Cached window MRU sequence values for sorting unpinned popover rows.
    private var _popWinMru[]uint32 = [32]uint32{}

    /// Cached popover title ASCII scratch (`MaxPopoverCap * PopTitleStride`).
    private var _popTitles[]uint8 = [1024]uint8{}

    /// Cached popover title lengths.
    private var _popTitleLens[]int32 = [32]int32{}

    /// Number of valid rows in the open popover list.
    private var _popCount int32 = 0

    /// Reusable scratch buffer for formatting icon and row text.
    private var _tmpBuf[]uint8 = [64]uint8{}

    /// Initializes a new Open Edge view bound to <paramref name="theme"/> and <paramref name="catalog"/>.
    /// @param theme Active <see cref="ShellTheme"/> instance.
    /// @param catalog Active <see cref="ShellCatalogState"/> instance.
    public init(theme ShellTheme, catalog ShellCatalogState) {
        _theme = theme
        _catalog = catalog
    }

    /// Height in pixels of the Open Edge bar.
    /// @returns Bar height in pixels.
    public func BarHeight() uint32 -> 48U * _scale

    /// Width in pixels of one icon cell.
    /// @returns Icon cell width in pixels.
    private func CellWidth() uint32 -> 44U * _scale

    /// Horizontal width of the divider gap between the Basalt Start mark and pinned application icons.
    /// @returns Divider spacer width in pixels.
    private func DividerGap() uint32 -> 10U * _scale

    /// Creates the bottom-left Open Edge overlay window and registers shell insets with `UI.COMP`.
    /// @param desktop Connected `UI.COMP` desktop session.
    /// @param control Connected privileged `UI.COMP` shell control session.
    /// @param deskW Desktop width in pixels.
    /// @param deskH Desktop height in pixels.
    /// @param scale Integer HiDPI scale factor.
    /// @returns True when created cleanly.
    public func Initialize(
        desktop BasaltDesktopSession,
        control BasaltShellControlSession,
        deskW uint32,
        deskH uint32,
        scale uint32
    ) bool {
        _deskW = deskW
        _deskH = deskH
        _scale = if scale >= 2U {
            2U
        } else {
            1U
        }
        IsAutoHidden = false
        IsRevealedOverMax = false
        PopoverAppIdx = -1
        RebuildIconList()
        let _ = control.RegisterShellInsets(0U, 0U, 0U, BarHeight() + (6U * _scale), true)
        return EnsureEdgeWindow(desktop)
    }

    /// Synchronizes auto-hide state when the active workspace maximizes or unmaximizes a window.
    /// @param desktop Connected `UI.COMP` desktop session.
    /// @param hasMaximized True when a maximized or fullscreen window is visible on the active workspace.
    public func SyncMaximizedVisibility(desktop BasaltDesktopSession, hasMaximized bool) void {
        if hasMaximized {
            if !IsRevealedOverMax && !IsAutoHidden {
                IsAutoHidden = true
                ClosePopover()
                DestroyEdgeWindow()
            }
        } else {
            if IsAutoHidden || IsRevealedOverMax {
                IsAutoHidden = false
                IsRevealedOverMax = false
                let _ = EnsureEdgeWindow(desktop)
            }
        }
    }

    /// Temporarily reveals Open Edge over a maximized window.
    /// @param desktop Connected `UI.COMP` desktop session.
    public func RevealOverMaximized(desktop BasaltDesktopSession) void {
        IsAutoHidden = false
        IsRevealedOverMax = true
        let _ = EnsureEdgeWindow(desktop)
        Render()
    }

    /// Rebuilds the ordered icon list (pinned apps stay when closed, unpinned apps appear while running).
    public func RebuildIconList() void {
        _iconCount = 0
        var i int32 = 0
        while i < _catalog.AppCount && _iconCount < MaxEdgeIcons {
            if _catalog.AppPinned[i] != 0U || _catalog.AppWinCount[i] > 0 {
                _iconApps[_iconCount] = i
                _iconCount = _iconCount + 1
            }
            i = i + 1
        }
    }

    /// Renders and presents the Open Edge surface directly over the wallpaper.
    public func Render() void {
        RebuildIconList()
        let win BasaltWindow? = EdgeWindow
        if win == nil {
            return
        }
        let s = _scale
        let w = win.Width
        let h = win.Height
        let cellW = CellWidth()
        let divGap = DividerGap()
        let isLight = _theme.ActiveTheme == VulkanCapsuleProtocol.CompThemeGraphiteLight
        win.FillSolid(0x00000000U)

        let shadeEnd = if isLight {
            0x66E4E0D8U
        } else {
            0x88070E19U
        }
        BasaltDesktopCanvas.FillLinearGradientRect(win, 0, 0, w, h, 0x00000000U, shadeEnd, false)

        if IsStartOpen {
            BasaltDesktopCanvas.FillRoundedRect(
                win,
                int32(4U * s),
                int32(4U * s),
                cellW - (4U * s),
                h - (8U * s),
                9U * s,
                0U,
                if isLight {
                    0x441B1917U
                } else {
                    0x30FFFFFFU
                },
                0U
            )
        }
        let markSz = 24U * s
        let markX = 2U * s + ((cellW - markSz) / 2U)
        let markY = (h - markSz) / 2U
        let markCol = if IsStartOpen {
            _theme.AccentCopper()
        } else if isLight {
            0xFF1B1917U
        } else {
            0xFFF1F3F5U
        }
        _theme.DrawBasaltSymbol(win, int32(markX), int32(markY), markSz, markCol)

        let divX = (4U * s) + cellW + (divGap / 2U)
        let divCol = if isLight {
            0x551B1917U
        } else {
            0x55FFFFFFU
        }
        BasaltDesktopCanvas.FillRect(win, int32(divX), int32((h - (20U * s)) / 2U), s, 20U * s, divCol)

        let iconsStartX = (4U * s) + cellW + divGap
        let iconSz = 28U * s
        var idx int32 = 0
        while idx < _iconCount {
            let appIdx = _iconApps[idx]
            let x = iconsStartX + (uint32(idx) * cellW)
            if x + cellW > w {
                break
            }
            let running = _catalog.AppWinCount[appIdx] > 0
            let isFocusedApp = IsAppFocused(appIdx)
            if isFocusedApp {
                BasaltDesktopCanvas.FillRoundedRect(
                    win,
                    int32(x + (2U * s)),
                    int32(4U * s),
                    cellW - (4U * s),
                    h - (8U * s),
                    9U * s,
                    s,
                    if isLight {
                        0x44FFFFFFU
                    } else {
                        0x30FFFFFFU
                    },
                    _theme.AccentCopper()
                )
            } else if running {
                BasaltDesktopCanvas.FillRoundedRect(
                    win,
                    int32(x + (2U * s)),
                    int32(4U * s),
                    cellW - (4U * s),
                    h - (8U * s),
                    9U * s,
                    0U,
                    if isLight {
                        0x221B1917U
                    } else {
                        0x1CFFFFFFU
                    },
                    0U
                )
            }
            let iconKind = BasaltDesktopIcons.ResolveAppIcon(
                _catalog.AppIds,
                appIdx * ShellCatalogState.AppIdStride,
                _catalog.AppIdLens[appIdx]
            )
            let iconX = x + ((cellW - iconSz) / 2U)
            let iconY = (h - iconSz) / 2U
            BasaltDesktopIcons.DrawAppIcon(win, int32(iconX), int32(iconY), iconSz, iconKind)
            if running {
                let dotW = if _catalog.AppWinCount[appIdx] > 1 {
                    14U * s
                } else {
                    6U * s
                }
                BasaltDesktopCanvas.FillRoundedRect(
                    win,
                    int32(x + ((cellW - dotW) / 2U)),
                    int32(h - (5U * s)),
                    dotW,
                    3U * s,
                    s,
                    0U,
                    if isFocusedApp {
                        _theme.AccentCopper()
                    } else {
                        if isLight {
                            0xFF1B1917U
                        } else {
                            0xFFF9FCFFU
                        }
                    },
                    0U
                )
            }
            if _catalog.AppAttention[appIdx] != 0U {
                BasaltDesktopCanvas.FillCircle(
                    win,
                    int32(x + cellW - (8U * s)),
                    int32(8U * s),
                    3U * s,
                    0U,
                    ShellTheme.StatusAlert,
                    0U
                )
            }
            idx = idx + 1
        }
        let _ = win.Present(VulkanCapsuleProtocol.PresentFlagMirrorGop | VulkanCapsuleProtocol.PresentFlagSkipHash)
    }

    /// Handles a left or right pointer click inside the Open Edge window.
    /// @param desktop Connected `UI.COMP` desktop session.
    /// @param control Connected privileged `UI.COMP` shell control session.
    /// @param dir Connected `SUP.DIR` session for launching closed apps.
    /// @param relX Window-local pointer X coordinate.
    /// @param buttonMask Pointer button mask (`1`=left, `2`=right).
    /// @param toggleStart Receives true when the Basalt symbol was clicked to toggle Start.
    /// @returns True when any shell state or window changed.
    public func HandleClick(
        desktop BasaltDesktopSession,
        control BasaltShellControlSession,
        dir ServiceSession,
        relX uint32,
        buttonMask uint32,
        out toggleStart bool
    ) bool {
        toggleStart = false
        let cellW = CellWidth()
        let startEnd = (4U * _scale) + cellW
        if relX < startEnd {
            ClosePopover()
            toggleStart = true
            return true
        }
        let iconsStartX = startEnd + DividerGap()
        if relX < iconsStartX {
            return false
        }
        let iconIdx = int32((relX - iconsStartX) / cellW)
        if iconIdx < 0 || iconIdx >= _iconCount {
            return false
        }
        let appIdx = _iconApps[iconIdx]
        let winCount = _catalog.AppWinCount[appIdx]
        let isRight = (buttonMask & 2U) != 0U

        if winCount == 0 {
            ClosePopover()
            let _ = _catalog.LaunchApp(dir, appIdx)
            return true
        }

        if winCount == 1 {
            ClosePopover()
            let winId = _catalog.AppLastWinId[appIdx]
            if IsWindowFocused(winId) {
                let _ = control.SetWindowState(winId, VulkanCapsuleProtocol.WindowActionMinimize)
            } else {
                let _ = control.FocusWindow(winId)
            }
            return true
        }

        if isRight || IsAppFocused(appIdx) {
            OpenPopover(desktop, appIdx, iconsStartX + (uint32(iconIdx) * cellW))
            return true
        }

        ClosePopover()
        let lastId = _catalog.AppLastWinId[appIdx]
        if lastId != 0U {
            let _ = control.FocusWindow(lastId)
        }
        return true
    }

    /// Handles a click inside an open app window-list popover.
    /// @param control Connected privileged `UI.COMP` shell control session.
    /// @param relY Window-local Y coordinate inside the popover.
    /// @returns True when handled.
    public func HandlePopoverClick(control BasaltShellControlSession, relY uint32) bool {
        if PopoverWindow == nil {
            return false
        }
        let rowH = 26U * _scale
        let idx = int32(relY / rowH)
        if idx >= 0 && idx < _popCount {
            let targetWin = _popWinIds[idx]
            ClosePopover()
            let _ = control.FocusWindow(targetWin)
            return true
        }
        ClosePopover()
        return true
    }

    /// Opens the ordered multi-window popover list above <paramref name="anchorX"/> (pins 1..9 ascending, then unpinned by descending MRU).
    /// @param desktop Connected `UI.COMP` desktop session.
    /// @param appIdx Catalog app slot index.
    /// @param anchorX Desktop X anchor position for the popover.
    public func OpenPopover(desktop BasaltDesktopSession, appIdx int32, anchorX uint32) void {
        ClosePopover()
        _popCount = 0
        var i int32 = 0
        while i < _catalog.WindowCount && _popCount < MaxPopoverCap {
            let info = _catalog.Windows[i]
            if _catalog.WindowBelongsToApp(info, appIdx) {
                _popWinIds[_popCount] = info.WindowId
                _popWinPins[_popCount] = info.PinNumber
                _popWinMru[_popCount] = info.MruSeq
                let tLen = info.CopyTitleAscii(_tmpBuf, 0, PopTitleStride)
                var c int32 = 0
                while c < tLen {
                    _popTitles[(_popCount * PopTitleStride) + c] = _tmpBuf[c]
                    c = c + 1
                }
                _popTitleLens[_popCount] = tLen
                _popCount = _popCount + 1
            }
            i = i + 1
        }
        if _popCount == 0 {
            return
        }
        SortPopoverRows()
        let maxVisible = 10
        let rows = if _popCount < maxVisible {
            _popCount
        } else {
            maxVisible
        }
        let popW = 240U * _scale
        let popH = uint32(rows) * (26U * _scale)
        let popY = if _deskH > (BarHeight() + popH + (12U * _scale)) {
            _deskH - BarHeight() - popH - (12U * _scale)
        } else {
            8U * _scale
        }
        let popX = if (uint64(anchorX) + uint64(popW)) > uint64(_deskW) {
            if _deskW > (popW + (4U * _scale)) {
                _deskW - popW - (4U * _scale)
            } else {
                0U
            }
        } else {
            anchorX
        }
        var win BasaltWindow? = nil
        if desktop.CreateWindow(
            popX,
            popY,
            popW,
            popH,
            95U,
            out win,
            VulkanCapsuleProtocol.WindowFlagChromeless | VulkanCapsuleProtocol.WindowFlagPopupMenu,
            "APP.POPOVER"
        ) != SipServiceProtocol.RpcOk ||
            win == nil {
            return
        }
        PopoverWindow = win
        PopoverAppIdx = appIdx
        RenderPopover()
    }

    /// Closes the multi-window popover list if open.
    public func ClosePopover() void {
        let pop BasaltWindow? = PopoverWindow
        if pop != nil {
            pop.Dispose()
            PopoverWindow = nil
        }
        PopoverAppIdx = -1
        _popCount = 0
    }

    /// Tears down all Open Edge windows cleanly.
    public func Shutdown() void {
        ClosePopover()
        DestroyEdgeWindow()
    }

    /// Sorts popover rows with pins 1..9 ascending first, followed by unpinned windows in descending MRU order.
    private func SortPopoverRows() void {
        var a int32 = 0
        while a < _popCount {
            var best = a
            var b = a + 1
            while b < _popCount {
                if ShouldOrderBefore(b, best) {
                    best = b
                }
                b = b + 1
            }
            if best != a {
                SwapPopoverRows(a, best)
            }
            a = a + 1
        }
    }

    /// Returns true when popover row <paramref name="cand"/> should precede <paramref name="cur"/>.
    /// @param cand Candidate row index.
    /// @param cur Current best row index.
    /// @returns True when <paramref name="cand"/> has higher display priority.
    private func ShouldOrderBefore(cand int32, cur int32) bool {
        let pA = _popWinPins[cand]
        let pB = _popWinPins[cur]
        let pinnedA = pA >= 1U && pA <= 9U
        let pinnedB = pB >= 1U && pB <= 9U
        if pinnedA && !pinnedB {
            return true
        }
        if !pinnedA && pinnedB {
            return false
        }
        if pinnedA && pinnedB {
            return pA < pB
        }
        return _popWinMru[cand] > _popWinMru[cur]
    }

    /// Swaps two popover row entries in place.
    /// @param a First row index.
    /// @param b Second row index.
    private func SwapPopoverRows(a int32, b int32) void {
        let tid = _popWinIds[a]
        _popWinIds[a] = _popWinIds[b]
        _popWinIds[b] = tid

        let tpin = _popWinPins[a]
        _popWinPins[a] = _popWinPins[b]
        _popWinPins[b] = tpin

        let tmru = _popWinMru[a]
        _popWinMru[a] = _popWinMru[b]
        _popWinMru[b] = tmru

        let tlen = _popTitleLens[a]
        _popTitleLens[a] = _popTitleLens[b]
        _popTitleLens[b] = tlen

        var c int32 = 0
        while c < PopTitleStride {
            let ch = _popTitles[(a * PopTitleStride) + c]
            _popTitles[(a * PopTitleStride) + c] = _popTitles[(b * PopTitleStride) + c]
            _popTitles[(b * PopTitleStride) + c] = ch
            c = c + 1
        }
    }

    /// Returns true when the currently focused window belongs to <paramref name="appIdx"/>.
    /// @param appIdx Zero-based app slot index.
    /// @returns True when focused.
    private func IsAppFocused(appIdx int32) bool {
        var i int32 = 0
        while i < _catalog.WindowCount {
            let info = _catalog.Windows[i]
            if info.IsFocused && _catalog.WindowBelongsToApp(info, appIdx) {
                return true
            }
            i = i + 1
        }
        return false
    }

    /// Returns true when window <paramref name="winId"/> currently holds keyboard focus.
    /// @param winId One-based window identifier.
    /// @returns True when focused.
    private func IsWindowFocused(winId uint32) bool {
        var i int32 = 0
        while i < _catalog.WindowCount {
            if _catalog.Windows[i].WindowId == winId {
                return _catalog.Windows[i].IsFocused
            }
            i = i + 1
        }
        return false
    }

    /// Ensures the Open Edge bottom-left overlay window exists with safe display clamping.
    /// @param desktop Connected `UI.COMP` desktop session.
    /// @returns True when active.
    private func EnsureEdgeWindow(desktop BasaltDesktopSession) bool {
        if EdgeWindow != nil {
            return true
        }
        let maxW = if _deskW > (16U * _scale) {
            _deskW - (16U * _scale)
        } else {
            _deskW
        }
        let desiredW = (8U * _scale) + DividerGap() + (uint32(MaxEdgeIcons + 1) * CellWidth())
        let edgeW = if desiredW < maxW {
            desiredW
        } else {
            maxW
        }
        let edgeH = BarHeight()
        let edgeY = if _deskH > (edgeH + (6U * _scale)) {
            _deskH - edgeH - (6U * _scale)
        } else {
            0U
        }
        var win BasaltWindow? = nil
        if desktop.CreateWindow(
            6U * _scale,
            edgeY,
            edgeW,
            edgeH,
            90U,
            out win,
            VulkanCapsuleProtocol.WindowFlagChromeless |
            VulkanCapsuleProtocol.WindowFlagShellOverlay |
            VulkanCapsuleProtocol.WindowFlagTransparent,
            "OPEN.EDGE"
        ) != SipServiceProtocol.RpcOk ||
            win == nil {
            return false
        }
        EdgeWindow = win
        return true
    }

    /// Disposes the Open Edge window when auto-hidden or shutting down.
    private func DestroyEdgeWindow() void {
        let win BasaltWindow? = EdgeWindow
        if win != nil {
            win.Dispose()
            EdgeWindow = nil
        }
    }

    /// Renders and presents the open multi-window popover list.
    private func RenderPopover() void {
        let pop BasaltWindow? = PopoverWindow
        if pop == nil {
            return
        }
        let s = _scale
        let rowH = 26U * s
        pop.FillSolid(_theme.PanelBg())
        BasaltDesktopCanvas.FillRoundedRect(
            pop,
            0,
            0,
            pop.Width,
            pop.Height,
            4U * s,
            s,
            _theme.PanelBg(),
            _theme.Border()
        )
        let iconKind = if PopoverAppIdx >= 0 && PopoverAppIdx < _catalog.AppCount {
            BasaltDesktopIcons.ResolveAppIcon(
                _catalog.AppIds,
                PopoverAppIdx * ShellCatalogState.AppIdStride,
                _catalog.AppIdLens[PopoverAppIdx]
            )
        } else {
            BasaltAppIconKind.Generic
        }
        let iconSz = 16U * s
        var r int32 = 0
        while r < _popCount {
            let ry = uint32(r) * rowH
            if (ry + rowH) > pop.Height {
                break
            }
            BasaltDesktopIcons.DrawAppIcon(pop, int32(8U * s), int32(ry + ((rowH - iconSz) / 2U)), iconSz, iconKind)
            var len int32 = 0
            if _popWinPins[r] >= 1U && _popWinPins[r] <= 9U {
                BasaltDesktopFormat.AppendChar(_tmpBuf, ref len, 64, 91U)
                BasaltDesktopFormat.AppendU32(_tmpBuf, ref len, 64, _popWinPins[r])
                BasaltDesktopFormat.AppendLiteral(_tmpBuf, ref len, 64, "] ")
            }
            BasaltDesktopFormat.AppendSlice(_tmpBuf, ref len, 64, _popTitles, r * PopTitleStride, _popTitleLens[r])
            BasaltDesktopCanvas.DrawTextAa(
                pop,
                int32(30U * s),
                int32(ry + (8U * s)),
                _tmpBuf,
                0,
                len,
                _theme.TextPrimary(),
                s
            )
            r = r + 1
        }
        let _ = pop.Present(VulkanCapsuleProtocol.PresentFlagMirrorGop | VulkanCapsuleProtocol.PresentFlagSkipHash)
    }
}
