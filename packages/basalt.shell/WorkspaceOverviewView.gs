package Basalt.Sip.Shell

import Basalt.Desktop.Sdk
import Basalt.Sdk
import Basalt.Sip.Common

/// Renders the `Super + Tab` linked Workspace Overview enumerating all sparse dynamic workspaces via `WorkspaceOpQueryAt` with create, switch, and remove-empty actions.
public class WorkspaceOverviewView {
    /// Upper cap on enumerated workspace rows matching `UI.COMP` dynamic workspace limit.
    private const MaxWorkspacesCap int32 = 256

    /// Active Workspace Overview overlay window, or nil when closed.
    public var WorkspaceWindow BasaltWindow? = nil

    /// Shared shell theme palette reference.
    private var _theme ShellTheme

    /// Shared catalog state reference used to count windows per workspace.
    private var _catalog ShellCatalogState

    /// Dynamically growable snapshot of active workspace descriptors.
    private var _items[]BasaltWorkspaceInfo = [16]BasaltWorkspaceInfo{}

    /// Number of valid workspaces in <see cref="_items"/>.
    private var _count int32 = 0

    /// Selected ordinal row index for keyboard navigation.
    private var _selected int32 = 0

    /// Top visible scroll ordinal index.
    private var _scroll int32 = 0

    /// Cached HiDPI scale factor.
    private var _scale uint32 = 1U

    /// Reusable ASCII formatting scratch buffer.
    private var _fmt[]uint8 = [96]uint8{}

    /// Reusable 16-byte workspace name buffer.
    private var _nameBuf[]uint8 = [16]uint8{}

    /// Previously focused window identifier eligible for Move-to-Workspace action, or 0.
    private var _moveTargetWinId uint32 = 0U

    /// True while inline workspace rename editing is active on the selected row.
    private var _renaming bool = false

    /// Workspace identifier currently being renamed.
    private var _renameWsId uint32 = 0U

    /// Inline rename ASCII edit buffer.
    private var _renameBuf[]uint8 = [16]uint8{}

    /// Valid byte length inside <see cref="_renameBuf"/>.
    private var _renameLen int32 = 0

    /// Initializes a new Workspace Overview view bound to <paramref name="theme"/> and <paramref name="catalog"/>.
    /// @param theme Active <see cref="ShellTheme"/> instance.
    /// @param catalog Active <see cref="ShellCatalogState"/> instance.
    public init(theme ShellTheme, catalog ShellCatalogState) {
        _theme = theme
        _catalog = catalog
    }

    /// Opens the linked Workspace Overview overlay and acquires compositor keyboard focus.
    /// @param desktop Connected `UI.COMP` desktop session.
    /// @param control Connected privileged `UI.COMP` shell control session.
    /// @param deskW Desktop width in pixels.
    /// @param deskH Desktop height in pixels.
    /// @param scale Integer HiDPI scale factor.
    /// @param focusedWinId Previously focused window identifier eligible for moving to another workspace, or 0.
    /// @returns True when displayed.
    public func Open(
        desktop BasaltDesktopSession,
        control BasaltShellControlSession,
        deskW uint32,
        deskH uint32,
        scale uint32,
        focusedWinId uint32
    ) bool {
        Close()
        _moveTargetWinId = focusedWinId
        _renaming = false
        _renameLen = 0
        _scale = if scale >= 2U {
            2U
        } else {
            1U
        }
        RefreshWorkspaces(control)
        let s = _scale
        let desiredW = 480U * s
        let winW = if desiredW < deskW {
            desiredW
        } else {
            deskW
        }
        let rowsH = uint32(
            if _count < 8 {
                if _count < 3 {
                    3
                } else {
                    _count
                }
            } else {
                8
            }
        ) * (32U * s)
        let desiredH = (96U * s) + rowsH
        let maxH = if deskH > (48U * s) {
            deskH - (48U * s)
        } else {
            deskH
        }
        let winH = if desiredH < maxH {
            desiredH
        } else {
            maxH
        }
        var win BasaltWindow? = nil
        if desktop.CreateWindow(
            BasaltDesktopWire.CenterCoord(deskW, winW),
            BasaltDesktopWire.CenterCoord(deskH, winH),
            winW,
            winH,
            95U,
            out win,
            VulkanCapsuleProtocol.WindowFlagChromeless | VulkanCapsuleProtocol.WindowFlagShellOverlay,
            "WORKSPACES"
        ) != SipServiceProtocol.RpcOk ||
            win == nil {
            return false
        }
        WorkspaceWindow = win
        let _ = control.FocusWindow(win.WindowId)
        Render()
        return true
    }

    /// Enumerates all active linked workspaces across sparse IDs using `WorkspaceOpQueryAt`.
    /// @param control Connected privileged `UI.COMP` shell control session.
    public func RefreshWorkspaces(control BasaltShellControlSession) void {
        _count = 0
        var total uint32 = 1U
        var rank uint32 = 0U
        while rank < total && _count < MaxWorkspacesCap {
            var info BasaltWorkspaceInfo = default
            var queriedTotal uint32 = 0U
            if control.QueryWorkspaceAt(rank, out info, out queriedTotal) != SipServiceProtocol.RpcOk {
                break
            }
            total = queriedTotal
            if !EnsureCapacity(_count + 1) {
                break
            }
            _items[_count] = info
            if info.IsActive {
                _selected = _count
            }
            _count = _count + 1
            rank = rank + 1U
        }
        if _selected >= _count {
            _selected = if _count > 0 {
                _count - 1
            } else {
                0
            }
        }
        if _scroll > _selected {
            _scroll = _selected
        }
    }

    /// Handles clicks inside Workspace Overview (switch, remove empty, create, rename, or move focused window).
    /// @param control Connected privileged `UI.COMP` shell control session.
    /// @param relX Window-local X coordinate.
    /// @param relY Window-local Y coordinate.
    /// @returns True when handled.
    public func HandleClick(control BasaltShellControlSession, relX uint32, relY uint32) bool {
        let win BasaltWindow? = WorkspaceWindow
        if win == nil {
            return false
        }
        let s = _scale
        if win.Height > (44U * s) && relY >= (win.Height - (44U * s)) {
            if relX >= (14U * s) && relX < (150U * s) {
                var newId uint32 = 0U
                if control.CreateWorkspace("Workspace", out newId) == SipServiceProtocol.RpcOk {
                    RefreshWorkspaces(control)
                    Render()
                }
                return true
            }
            if relX >= (158U * s) && relX < (254U * s) {
                BeginRenameSelected()
                Render()
                return true
            }
            if _moveTargetWinId != 0U && relX >= (262U * s) && relX < (366U * s) {
                MoveFocusedToSelected(control)
                Render()
                return true
            }
            return true
        }
        if relY >= (42U * s) {
            let row = _scroll + int32((relY - (42U * s)) / (32U * s))
            if row >= 0 && row < _count {
                let wsId = _items[row].WorkspaceId
                if _count > 1 && win.Width > (52U * s) && relX >= (win.Width - (48U * s)) {
                    if control.RemoveEmptyWorkspace(wsId) == SipServiceProtocol.RpcOk {
                        _renaming = false
                        RefreshWorkspaces(control)
                        Render()
                    }
                    return true
                }
                if _renaming && wsId == _renameWsId {
                    return true
                }
                _renaming = false
                let _ = control.SwitchWorkspace(wsId)
                Close()
                return true
            }
        }
        return false
    }

    /// Handles keyboard navigation (`Up`/`Down`, `Enter` switch/commit, `N` create, `R` rename, `M` move window, `Delete` remove empty, `Escape` cancel/close).
    /// @param control Connected privileged `UI.COMP` shell control session.
    /// @param keyCode Key code delivered to Workspace Overview.
    /// @param unicodeChar Printable ASCII character or 0.
    /// @returns True when handled.
    public func HandleKey(control BasaltShellControlSession, keyCode uint32, unicodeChar uint32) bool {
        if WorkspaceWindow == nil {
            return false
        }
        if _renaming {
            if keyCode == 0x1BU {
                _renaming = false
                Render()
                return true
            }
            if keyCode == 8U || keyCode == 127U {
                if _renameLen > 0 {
                    _renameLen = _renameLen - 1
                    Render()
                }
                return true
            }
            if keyCode == 10U || keyCode == 13U {
                if _renameLen > 0 {
                    let _ = control.RenameWorkspace(_renameWsId, _renameBuf, 0, _renameLen)
                    RefreshWorkspaces(control)
                }
                _renaming = false
                Render()
                return true
            }
            if unicodeChar >= 32U && unicodeChar <= 126U && _renameLen < _renameBuf.Length {
                _renameBuf[_renameLen] = uint8(unicodeChar)
                _renameLen = _renameLen + 1
                Render()
                return true
            }
            return true
        }
        if keyCode == 0x1BU {
            Close()
            return true
        }
        if keyCode == InputNetworkProtocol.KeyUp {
            if _selected > 0 {
                _selected = _selected - 1
                if _selected < _scroll {
                    _scroll = _selected
                }
                Render()
            }
            return true
        }
        if keyCode == InputNetworkProtocol.KeyDown {
            if (_selected + 1) < _count {
                _selected = _selected + 1
                Render()
            }
            return true
        }
        if (keyCode == 10U || keyCode == 13U) && _selected >= 0 && _selected < _count {
            let wsId = _items[_selected].WorkspaceId
            let _ = control.SwitchWorkspace(wsId)
            Close()
            return true
        }
        if keyCode == 110U || keyCode == 78U {
            var newId uint32 = 0U
            if control.CreateWorkspace("Workspace", out newId) == SipServiceProtocol.RpcOk {
                RefreshWorkspaces(control)
                Render()
            }
            return true
        }
        if keyCode == 114U || keyCode == 82U {
            BeginRenameSelected()
            Render()
            return true
        }
        if (keyCode == 109U || keyCode == 77U) && _moveTargetWinId != 0U {
            MoveFocusedToSelected(control)
            Render()
            return true
        }
        if (keyCode == InputNetworkProtocol.KeyDelete || keyCode == 8U || keyCode == 127U) &&
            _count > 1 &&
            _selected >= 0 &&
            _selected < _count {
            if control.RemoveEmptyWorkspace(_items[_selected].WorkspaceId) == SipServiceProtocol.RpcOk {
                RefreshWorkspaces(control)
                Render()
            }
            return true
        }
        return false
    }

    /// Starts inline renaming for the currently selected workspace row pre-populated with its existing name.
    private func BeginRenameSelected() void {
        if _selected < 0 || _selected >= _count {
            return
        }
        let item = _items[_selected]
        _renameWsId = item.WorkspaceId
        _renameLen = item.CopyNameAscii(_renameBuf, 0, _renameBuf.Length)
        _renaming = true
    }

    /// Moves <see cref="_moveTargetWinId"/> onto the currently selected workspace and refreshes counts.
    /// @param control Connected privileged `UI.COMP` shell control session.
    private func MoveFocusedToSelected(control BasaltShellControlSession) void {
        if _moveTargetWinId == 0U || _selected < 0 || _selected >= _count {
            return
        }
        let targetWs = _items[_selected].WorkspaceId
        if control.MoveWindowToWorkspace(_moveTargetWinId, targetWs) == SipServiceProtocol.RpcOk {
            var activeWs uint32 = 0U
            var k int32 = 0
            while k < _count {
                if _items[k].IsActive {
                    activeWs = _items[k].WorkspaceId
                    break
                }
                k = k + 1
            }
            _catalog.RefreshWindows(control, activeWs)
            RefreshWorkspaces(control)
        }
    }

    /// Handles pointer wheel scrolling across large workspace lists.
    /// @param deltaY Signed vertical wheel delta.
    /// @returns True when scroll offset changed.
    public func HandleWheel(deltaY int32) bool {
        if WorkspaceWindow == nil {
            return false
        }
        let step = if deltaY > 0 {
            -1
        } else {
            1
        }
        let next = _scroll + step
        if next >= 0 && next < _count {
            _scroll = next
            Render()
            return true
        }
        return false
    }

    /// Closes the Workspace Overview overlay.
    public func Close() void {
        _renaming = false
        _renameLen = 0
        let win BasaltWindow? = WorkspaceWindow
        if win != nil {
            win.Dispose()
            WorkspaceWindow = nil
        }
    }

    /// Renders and presents the linked Workspace Overview overlay.
    public func Render() void {
        let win BasaltWindow? = WorkspaceWindow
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
            _theme.Border()
        )
        var hdrLen int32 = 0
        BasaltDesktopFormat.AppendLiteral(_fmt, ref hdrLen, _fmt.Length, "Linked Workspaces (")
        BasaltDesktopFormat.AppendU32(_fmt, ref hdrLen, _fmt.Length, uint32(_count))
        BasaltDesktopFormat.AppendChar(_fmt, ref hdrLen, _fmt.Length, 41U)
        BasaltDesktopIcons.DrawGlyph(
            win,
            int32(14U * s),
            int32(11U * s),
            14U * s,
            BasaltGlyphKind.Workspaces,
            _theme.AccentCopper()
        )
        BasaltDesktopCanvas.DrawTextAa(win, int32(34U * s), int32(14U * s), _fmt, 0, hdrLen, _theme.AccentCopper(), s)
        let rowH = 32U * s
        let bodyBottom = if win.Height > (46U * s) {
            win.Height - (46U * s)
        } else {
            42U * s
        }
        let maxVisible = if bodyBottom > (42U * s) {
            int32((bodyBottom - (42U * s)) / rowH)
        } else {
            1
        }
        if _selected >= (_scroll + maxVisible) {
            _scroll = (_selected - maxVisible) + 1
        }
        var drawn int32 = 0
        var i = _scroll
        while i < _count && drawn < maxVisible {
            let item = _items[i]
            let ry = (42U * s) + (uint32(drawn) * rowH)
            let isSel = i == _selected
            BasaltDesktopCanvas.FillRoundedRect(
                win,
                int32(14U * s),
                int32(ry),
                win.Width - (28U * s),
                28U * s,
                4U * s,
                s,
                if item.IsActive || isSel {
                    _theme.HoverBg()
                } else {
                    _theme.CardBg()
                },
                if isSel || item.IsActive {
                    _theme.AccentCopper()
                } else {
                    _theme.Border()
                }
            )
            var len int32 = 0
            BasaltDesktopFormat.AppendChar(_fmt, ref len, _fmt.Length, 35U)
            BasaltDesktopFormat.AppendU32(_fmt, ref len, _fmt.Length, item.WorkspaceId + 1U)
            BasaltDesktopFormat.AppendChar(_fmt, ref len, _fmt.Length, 32U)
            let isRenamingRow = _renaming && item.WorkspaceId == _renameWsId
            if isRenamingRow {
                BasaltDesktopFormat.AppendSlice(_fmt, ref len, _fmt.Length, _renameBuf, 0, _renameLen)
                BasaltDesktopFormat.AppendChar(_fmt, ref len, _fmt.Length, 95U)
                BasaltDesktopCanvas.DrawTextAa(
                    win,
                    int32(24U * s),
                    int32(ry + (8U * s)),
                    _fmt,
                    0,
                    len,
                    _theme.AccentCopper(),
                    s
                )
            } else {
                let nameLen = item.CopyNameAscii(_nameBuf, 0, 16)
                if nameLen > 0 {
                    BasaltDesktopFormat.AppendSlice(_fmt, ref len, _fmt.Length, _nameBuf, 0, nameLen)
                } else {
                    BasaltDesktopFormat.AppendLiteral(_fmt, ref len, _fmt.Length, "Workspace")
                }
                let winCount = CountWindowsOnWorkspace(item.WorkspaceId)
                BasaltDesktopFormat.AppendLiteral(_fmt, ref len, _fmt.Length, "  (")
                BasaltDesktopFormat.AppendU32(_fmt, ref len, _fmt.Length, winCount)
                BasaltDesktopFormat.AppendLiteral(_fmt, ref len, _fmt.Length, " win)")
                if item.IsActive {
                    BasaltDesktopFormat.AppendLiteral(_fmt, ref len, _fmt.Length, " *")
                }
                BasaltDesktopCanvas.DrawTextAa(
                    win,
                    int32(24U * s),
                    int32(ry + (8U * s)),
                    _fmt,
                    0,
                    len,
                    _theme.TextPrimary(),
                    s
                )
                if _count > 1 && winCount == 0U && win.Width > (48U * s) {
                    BasaltDesktopIcons.DrawGlyph(
                        win,
                        int32(win.Width - (36U * s)),
                        int32(ry + (8U * s)),
                        12U * s,
                        BasaltGlyphKind.Close,
                        ShellTheme.StatusAlert
                    )
                }
            }
            i = i + 1
            drawn = drawn + 1
        }
        let btnY = if win.Height > (38U * s) {
            win.Height - (38U * s)
        } else {
            0U
        }
        BasaltDesktopCanvas.FillRoundedRect(
            win,
            int32(14U * s),
            int32(btnY),
            136U * s,
            26U * s,
            4U * s,
            s,
            _theme.CardBg(),
            _theme.AccentCopper()
        )
        BasaltDesktopIcons.DrawGlyph(
            win,
            int32(22U * s),
            int32(btnY + (6U * s)),
            14U * s,
            BasaltGlyphKind.Plus,
            _theme.AccentCopper()
        )
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(40U * s),
            int32(btnY + (8U * s)),
            "New Space",
            _theme.TextPrimary(),
            s
        )
        BasaltDesktopCanvas.FillRoundedRect(
            win,
            int32(158U * s),
            int32(btnY),
            96U * s,
            26U * s,
            4U * s,
            s,
            _theme.CardBg(),
            if _renaming {
                _theme.AccentCopper()
            } else {
                _theme.Border()
            }
        )
        BasaltDesktopCanvas.DrawTextAa(win, int32(174U * s), int32(btnY + (8U * s)), "Rename", _theme.TextPrimary(), s)
        if _moveTargetWinId != 0U {
            BasaltDesktopCanvas.FillRoundedRect(
                win,
                int32(262U * s),
                int32(btnY),
                104U * s,
                26U * s,
                4U * s,
                s,
                _theme.CardBg(),
                _theme.Border()
            )
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(276U * s),
                int32(btnY + (8U * s)),
                "Move Win",
                _theme.TextPrimary(),
                s
            )
        }
        let _ = win.Present(VulkanCapsuleProtocol.PresentFlagMirrorGop | VulkanCapsuleProtocol.PresentFlagSkipHash)
    }

    /// Counts non-overlay windows assigned to <paramref name="wsId"/>.
    /// @param wsId Zero-based workspace identifier.
    /// @returns Number of active windows on <paramref name="wsId"/>.
    private func CountWindowsOnWorkspace(wsId uint32) uint32 {
        var count uint32 = 0U
        var i int32 = 0
        while i < _catalog.WindowCount {
            let info = _catalog.Windows[i]
            let isOverlay = (
                info.Flags & (
                    VulkanCapsuleProtocol.WindowFlagShellOverlay | VulkanCapsuleProtocol.WindowFlagTrustedOverlay
                )
            ) != 0U
            if !isOverlay && !info.IsChromeless && info.WorkspaceId == wsId {
                count = count + 1U
            }
            i = i + 1
        }
        return count
    }

    /// Grows <see cref="_items"/> dynamically up to <see cref="MaxWorkspacesCap"/>.
    /// @param minCap Minimum required capacity.
    /// @returns True when capacity is available.
    private func EnsureCapacity(minCap int32) bool {
        if minCap <= _items.Length {
            return true
        }
        if minCap > MaxWorkspacesCap {
            return false
        }
        var nextCap = _items.Length * 2
        while nextCap < minCap {
            nextCap = nextCap * 2
        }
        if nextCap > MaxWorkspacesCap {
            nextCap = MaxWorkspacesCap
        }
        let next = [nextCap]BasaltWorkspaceInfo{}
        var i int32 = 0
        while i < _count {
            next[i] = _items[i]
            i = i + 1
        }
        let old = _items
        _items = next
        SipHeap.Release(old)
        return true
    }
}
