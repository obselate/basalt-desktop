package Basalt.Sip.Shell

import Basalt.Desktop.Sdk
import Basalt.Sip.Common

/// Renders the `Alt + Tab` Pinned Switcher overlay ordered by pins `1..9` ascending followed by unpinned windows in descending MRU focus order.
public class SwitcherView {
    /// Stride in bytes of each cached window title.
    private const TitleStride int32 = 36

    /// Active Alt+Tab switcher overlay window, or nil when closed.
    public var SwitcherWindow BasaltWindow? = nil

    /// Shared shell theme palette reference.
    private var _theme ShellTheme

    /// Shared catalog state reference.
    private var _catalog ShellCatalogState

    /// Current allocated capacity of the switcher snapshot arrays.
    private var _cap int32 = 32

    /// Ordered snapshot of window IDs captured when the switcher opened.
    private var _winIds[]uint32 = [32]uint32{}

    /// Ordered snapshot of pin numbers (`0` or `1..9`).
    private var _pins[]uint32 = [32]uint32{}

    /// Ordered snapshot of MRU focus sequence stamps.
    private var _mru[]uint32 = [32]uint32{}

    /// Ordered snapshot of window titles (`_cap * TitleStride`).
    private var _titles[]uint8 = [1152]uint8{}

    /// Ordered snapshot of resolved app icon kinds matching each row.
    private var _iconKinds[]uint32 = [32]uint32{}

    /// Valid byte lengths of titles in <see cref="_titles"/>.
    private var _titleLens[]int32 = [32]int32{}

    /// Number of valid entries in the open switcher snapshot.
    private var _count int32 = 0

    /// Currently highlighted row index inside the open switcher.
    private var _selected int32 = 0

    /// Cached HiDPI scale factor.
    private var _scale uint32 = 1U

    /// Reusable ASCII formatting scratch buffer.
    private var _fmt[]uint8 = [64]uint8{}

    /// Initializes a new Alt+Tab switcher view bound to <paramref name="theme"/> and <paramref name="catalog"/>.
    /// @param theme Active <see cref="ShellTheme"/> instance.
    /// @param catalog Active <see cref="ShellCatalogState"/> instance.
    public init(theme ShellTheme, catalog ShellCatalogState) {
        _theme = theme
        _catalog = catalog
    }

    /// Opens the Alt+Tab Pinned Switcher capturing pins `1..9` ascending followed by unpinned windows sorted by descending `MruSeq`.
    /// @param desktop Connected `UI.COMP` desktop session.
    /// @param deskW Desktop width in pixels.
    /// @param deskH Desktop height in pixels.
    /// @param scale Integer HiDPI scale factor.
    /// @returns True when displayed.
    public func Open(desktop BasaltDesktopSession, deskW uint32, deskH uint32, scale uint32) bool {
        Close()
        _scale = if scale >= 2U {
            2U
        } else {
            1U
        }
        _count = 0
        var i int32 = 0
        while i < _catalog.WindowCount {
            let info = _catalog.Windows[i]
            let isOverlay = (
                info.Flags & (
                    VulkanCapsuleProtocol.WindowFlagShellOverlay | VulkanCapsuleProtocol.WindowFlagTrustedOverlay
                )
            ) != 0U
            if !isOverlay && !info.IsChromeless && EnsureCapacity(_count + 1) {
                _winIds[_count] = info.WindowId
                _pins[_count] = info.PinNumber
                _mru[_count] = info.MruSeq
                let appIdx = _catalog.MatchWindowToApp(info)
                _iconKinds[_count] = if appIdx >= 0 && appIdx < _catalog.AppCount {
                    uint32(
                        BasaltDesktopIcons.ResolveAppIcon(
                            _catalog.AppIds,
                            appIdx * ShellCatalogState.AppIdStride,
                            _catalog.AppIdLens[appIdx]
                        )
                    )
                } else {
                    uint32(BasaltAppIconKind.Generic)
                }
                let tLen = info.CopyTitleAscii(_fmt, 0, TitleStride)
                var c int32 = 0
                while c < tLen {
                    _titles[(_count * TitleStride) + c] = _fmt[c]
                    c = c + 1
                }
                _titleLens[_count] = tLen
                _count = _count + 1
            }
            i = i + 1
        }
        if _count == 0 {
            return false
        }
        SortEntries()
        _selected = if _count > 1 {
            1
        } else {
            0
        }
        let s = _scale
        let desiredW = 380U * s
        let winW = if desiredW < deskW {
            desiredW
        } else {
            deskW
        }
        let winH = (44U * s) + (uint32(_count) * (28U * s))
        let maxH = if deskH > (40U * s) {
            deskH - (40U * s)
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
            "ALT.TAB"
        ) != SipServiceProtocol.RpcOk ||
            win == nil {
            return false
        }
        SwitcherWindow = win
        Render()
        return true
    }

    /// Steps the switcher highlight forward or backward without altering focus order.
    /// @param delta Signed step (`+1` or `-1`).
    public func Step(delta int32) void {
        if SwitcherWindow == nil || _count <= 0 {
            return
        }
        var next = (_selected + delta) % _count
        if next < 0 {
            next = next + _count
        }
        _selected = next
        Render()
    }

    /// Commits the highlighted window via <paramref name="control"/> and closes the switcher overlay.
    /// @param control Connected privileged `UI.COMP` shell control session.
    public func Commit(control BasaltShellControlSession) void {
        if SwitcherWindow == nil {
            return
        }
        let targetWin = if _selected >= 0 && _selected < _count {
            _winIds[_selected]
        } else {
            0U
        }
        Close()
        if targetWin != 0U {
            let _ = control.FocusWindow(targetWin)
        }
    }

    /// Closes the switcher overlay without changing focus.
    public func Close() void {
        let win BasaltWindow? = SwitcherWindow
        if win != nil {
            win.Dispose()
            SwitcherWindow = nil
        }
        _count = 0
    }

    /// Renders and presents the switcher overlay surface.
    public func Render() void {
        let win BasaltWindow? = SwitcherWindow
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
            int32(12U * s),
            "Windows (1-9 Pins, MRU Order, Esc Cancel)",
            _theme.AccentCopper(),
            s
        )
        let rowH = 28U * s
        let maxVisible = if win.Height > (42U * s) {
            int32((win.Height - (42U * s)) / rowH)
        } else {
            1
        }
        let startRow = if _selected >= maxVisible {
            (_selected - maxVisible) + 1
        } else {
            0
        }
        var drawn int32 = 0
        var r = startRow
        while r < _count && drawn < maxVisible {
            let ry = (38U * s) + (uint32(drawn) * rowH)
            if (ry + (26U * s)) > win.Height {
                break
            }
            if r == _selected {
                BasaltDesktopCanvas.FillRoundedRect(
                    win,
                    int32(10U * s),
                    int32(ry),
                    win.Width - (20U * s),
                    24U * s,
                    4U * s,
                    0U,
                    _theme.HoverBg(),
                    0U
                )
            }
            var len int32 = 0
            if _pins[r] >= 1U && _pins[r] <= 9U {
                BasaltDesktopFormat.AppendChar(_fmt, ref len, 64, 91U)
                BasaltDesktopFormat.AppendU32(_fmt, ref len, 64, _pins[r])
                BasaltDesktopFormat.AppendLiteral(_fmt, ref len, 64, "] ")
            }
            BasaltDesktopFormat.AppendSlice(_fmt, ref len, 64, _titles, r * TitleStride, _titleLens[r])
            BasaltDesktopIcons.DrawAppIcon(
                win,
                int32(14U * s),
                int32(ry + (2U * s)),
                20U * s,
                BasaltAppIconKind(_iconKinds[r])
            )
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(40U * s),
                int32(ry + (7U * s)),
                _fmt,
                0,
                len,
                _theme.TextPrimary(),
                s
            )
            r = r + 1
            drawn = drawn + 1
        }
        let _ = win.Present(VulkanCapsuleProtocol.PresentFlagMirrorGop | VulkanCapsuleProtocol.PresentFlagSkipHash)
    }

    /// Sorts switcher entries with pins `1..9` ascending first, then unpinned windows in descending `MruSeq` order.
    private func SortEntries() void {
        var a int32 = 0
        while a < _count {
            var best = a
            var b = a + 1
            while b < _count {
                if ShouldOrderBefore(b, best) {
                    best = b
                }
                b = b + 1
            }
            if best != a {
                SwapEntries(a, best)
            }
            a = a + 1
        }
    }

    /// Returns true when candidate row <paramref name="cand"/> should precede <paramref name="cur"/>.
    /// @param cand Candidate row index.
    /// @param cur Current best row index.
    /// @returns True when <paramref name="cand"/> has higher display priority.
    private func ShouldOrderBefore(cand int32, cur int32) bool {
        let pA = _pins[cand]
        let pB = _pins[cur]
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
        return _mru[cand] > _mru[cur]
    }

    /// Swaps two switcher rows in place.
    /// @param a First row index.
    /// @param b Second row index.
    private func SwapEntries(a int32, b int32) void {
        let tid = _winIds[a]
        _winIds[a] = _winIds[b]
        _winIds[b] = tid

        let tpin = _pins[a]
        _pins[a] = _pins[b]
        _pins[b] = tpin

        let tmru = _mru[a]
        _mru[a] = _mru[b]
        _mru[b] = tmru

        let tlen = _titleLens[a]
        _titleLens[a] = _titleLens[b]
        _titleLens[b] = tlen

        let ticon = _iconKinds[a]
        _iconKinds[a] = _iconKinds[b]
        _iconKinds[b] = ticon

        var c int32 = 0
        while c < TitleStride {
            let ch = _titles[(a * TitleStride) + c]
            _titles[(a * TitleStride) + c] = _titles[(b * TitleStride) + c]
            _titles[(b * TitleStride) + c] = ch
            c = c + 1
        }
    }

    /// Grows switcher snapshot arrays up to `ShellCatalogState.MaxWindowsCap` when needed.
    /// @param minCap Minimum required capacity.
    /// @returns True when capacity is available.
    private func EnsureCapacity(minCap int32) bool {
        if minCap <= _cap {
            return true
        }
        if minCap > ShellCatalogState.MaxWindowsCap {
            return false
        }
        var nextCap = _cap * 2
        while nextCap < minCap {
            nextCap = nextCap * 2
        }
        if nextCap > ShellCatalogState.MaxWindowsCap {
            nextCap = ShellCatalogState.MaxWindowsCap
        }
        let nIds = [nextCap]uint32{}
        let nPins = [nextCap]uint32{}
        let nMru = [nextCap]uint32{}
        let nTitles = [nextCap * TitleStride]uint8{}
        let nIcons = [nextCap]uint32{}
        let nLens = [nextCap]int32{}
        var i int32 = 0
        while i < _count {
            nIds[i] = _winIds[i]
            nPins[i] = _pins[i]
            nMru[i] = _mru[i]
            nIcons[i] = _iconKinds[i]
            nLens[i] = _titleLens[i]
            var c int32 = 0
            while c < TitleStride {
                nTitles[(i * TitleStride) + c] = _titles[(i * TitleStride) + c]
                c = c + 1
            }
            i = i + 1
        }
        let oIds = _winIds
        let oPins = _pins
        let oMru = _mru
        let oTitles = _titles
        let oIcons = _iconKinds
        let oLens = _titleLens
        _winIds = nIds
        _pins = nPins
        _mru = nMru
        _titles = nTitles
        _iconKinds = nIcons
        _titleLens = nLens
        _cap = nextCap
        SipHeap.Release(oIds)
        SipHeap.Release(oPins)
        SipHeap.Release(oMru)
        SipHeap.Release(oTitles)
        SipHeap.Release(oIcons)
        SipHeap.Release(oLens)
        return true
    }
}
