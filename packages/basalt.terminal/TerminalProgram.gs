package Basalt.App.Terminal

import Basalt.Desktop.Sdk
import Basalt.Sdk
import Basalt.Sdk.Abi
import Basalt.Sip.Common
import System.Runtime.InteropServices

/// Instance-scoped multi-tab Ring-3 graphical terminal controller (`basalt.terminal`) with real per-tab scrollback, cursor editing, command history persistence, and scoped BasaltFS execution.
public class TerminalApp {
    /// Maximum concurrent open terminal tabs.
    private const MaxTabs int32 = 8

    /// Maximum bytes serialized to `/data/history.txt`.
    private const HistoryFileBytes int32 = 2048

    /// Active independent tab instances.
    private var _tabs[]TerminalTab? = [8]TerminalTab? {}

    /// Number of open tabs (`1..MaxTabs`).
    private var _tabCount int32 = 0

    /// Active tab index (`0.._tabCount-1`).
    private var _activeTab int32 = 0

    /// Shared command evaluator instance.
    private var _engine TerminalCommandEngine

    /// Reusable history persistence buffer.
    private var _histBuf[]uint8 = [2048]uint8{}

    /// Reusable 96-byte ASCII scratch buffer for tab labels and prompt display.
    private var _fmt[]uint8 = [96]uint8{}

    /// Reusable clipboard and file picker UTF-8 transfer buffer.
    private var _clipBuf[]uint8 = [256]uint8{}

    /// Active pending trusted permission prompt identifier, or 0 when idle.
    private var _pendingPermId uint32 = 0U

    /// Active pending shell file picker identifier, or 0 when idle.
    private var _pendingPickerId uint32 = 0U

    /// Active desktop semantic color palette synchronized with `UI.COMP`.
    private var _theme BasaltDesktopTheme = BasaltDesktopTheme.FromId(0U)

    /// Initializes a new multi-tab terminal application controller.
    public init() {
        _engine = TerminalCommandEngine()
    }

    /// Runs the terminal window event loop until closed or `exit` closes the last tab.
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
            48U,
            48U,
            winW,
            winH,
            20U,
            out optWin,
            VulkanCapsuleProtocol.WindowFlagSharedTitleBar,
            "Terminal"
        ) != SipServiceProtocol.RpcOk ||
            optWin == nil {
            if shell != nil {
                shell.Dispose()
            }
            desktop.Dispose()
            return 4
        }
        let win BasaltWindow = optWin
        let _ = win.SetRelation(0U, BasaltDesktopWire.ComputeAppGroupTag("basalt.terminal"), false)

        _tabCount = 0
        _activeTab = 0
        AddTab(app.AppFs)
        SyncSharedTitleBarRegion(win, scale)
        Render(win, scale)

        let pollSlice = if app.TscHz >= 1000UL {
            app.TscHz / 10UL
        } else {
            100000000UL
        }
        var running = true
        var ev BasaltWindowEvent = default
        while running {
            let waitLimit = if _pendingPermId != 0U || _pendingPickerId != 0U {
                pollSlice
            } else {
                SipAbi.NoDeadline
            }
            let st = desktop.WaitEvent(out ev, waitLimit)
            if st == SipServiceProtocol.RpcErrPeerClosed {
                break
            }
            var dirty = false
            if st == SipServiceProtocol.RpcOk {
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
                        if ev.Width >= 240U && ev.Height >= 160U {
                            let _ = win.Resize(ev.Width, ev.Height)
                            SyncSharedTitleBarRegion(win, scale)
                            dirty = true
                        }
                    } else if ev.Kind == VulkanCapsuleProtocol.CompEventPointerWheel {
                        let tab TerminalTab? = ActiveTab()
                        if tab != nil {
                            let step = if ev.DeltaY > 0 {
                                2
                            } else {
                                -2
                            }
                            if tab.ScrollBy(step, ComputeMaxRows(win.Height, scale)) {
                                dirty = true
                            }
                        }
                    } else if ev.Kind == VulkanCapsuleProtocol.CompEventPointerDown {
                        if HandlePointerDown(app.AppFs, win, scale, ev.X, ev.Y) {
                            dirty = true
                        }
                    } else if ev.Kind == VulkanCapsuleProtocol.CompEventKeyDown {
                        if HandleKey(
                            app,
                            desktop,
                            shell,
                            win,
                            scale,
                            ev.KeyCode,
                            ev.KeyModifiers,
                            ev.UnicodeChar,
                            ref running
                        ) {
                            dirty = true
                        }
                    }
                    if !desktop.PollEvent(out ev) {
                        break
                    }
                }
            } else if st < 0 && st != int32(BasaltStatus.TimedOut) {
                break
            }
            if running && (_pendingPermId != 0U || _pendingPickerId != 0U) {
                if PollPendingShellRequests(shell) {
                    dirty = true
                }
            }
            if running && dirty {
                SyncSharedTitleBarRegion(win, scale)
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

    /// Returns the currently active <see cref="TerminalTab"/> instance, or nil.
    /// @returns Active tab instance.
    private func ActiveTab() TerminalTab? {
        if _activeTab < 0 || _activeTab >= _tabCount {
            return nil
        }
        return _tabs[_activeTab]
    }

    /// Adds a new independent tab initialized with persisted history when slots remain.
    /// @param fs Optional scoped filesystem facade.
    private func AddTab(fs BasaltFs?) void {
        if _tabCount >= MaxTabs {
            return
        }
        let tab = TerminalTab()
        if fs != nil {
            var stat BasaltFsStat = default
            if fs.Lookup("/data", out stat, 0U) == SipServiceProtocol.RpcOk && stat.IsDirectory {
                tab.CwdStack[0] = 0U
                tab.CwdPathLens[0] = 1
                tab.CwdDepth = 1
                tab.CwdInode = stat.Inode
                tab.CwdPathLen = 0
                BasaltDesktopFormat.AppendLiteral(tab.CwdPath, ref tab.CwdPathLen, tab.CwdPath.Length, "/data")
            }
        }
        LoadHistory(fs, tab)
        if fs != nil && _tabCount == 0 {
            SeedStarterReadme(fs, tab.CwdInode)
        }
        _tabs[_tabCount] = tab
        _activeTab = _tabCount
        _tabCount = _tabCount + 1
    }

    /// Seeds a concise `readme.txt` inside the scoped terminal directory when completely empty.
    /// @param fs Scoped filesystem facade.
    /// @param dirInode Active directory inode.
    private func SeedStarterReadme(fs BasaltFs, dirInode uint32) void {
        let dirBuf = [4096]uint8{}
        var count uint32 = 0U
        var nextCursor uint64 = 0UL
        if fs.ListDirRaw(dirInode, 0UL, dirBuf, out count, out nextCursor) != SipServiceProtocol.RpcOk || count != 0U {
            return
        }
        let body = [160]uint8{}
        var bodyLen int32 = 0
        BasaltDesktopFormat.AppendLiteral(
            body,
            ref bodyLen,
            body.Length,
            "Basalt Terminal sandbox (/apps/basalt.terminal).\nTry: help, file list, system display, service list.\n"
        )
        let name = [16]uint8{}
        var nameLen int32 = 0
        BasaltDesktopFormat.AppendLiteral(name, ref nameLen, name.Length, "readme.txt")
        if BasaltDesktopFs.WriteFileSlice(
            fs,
            dirInode,
            name,
            0,
            nameLen,
            body,
            0,
            bodyLen
        ) == SipServiceProtocol.RpcOk {
            let _ = fs.Sync()
        }
    }

    /// Closes the currently active tab; sets <paramref name="running"/> false when closing the last tab.
    /// @param running Running loop flag updated when no tabs remain.
    private func CloseActiveTab(ref running bool) void {
        if _tabCount <= 1 {
            running = false
            return
        }
        var i = _activeTab
        while (i + 1) < _tabCount {
            _tabs[i] = _tabs[i + 1]
            i = i + 1
        }
        _tabs[_tabCount - 1] = nil
        _tabCount = _tabCount - 1
        if _activeTab >= _tabCount {
            _activeTab = _tabCount - 1
        }
    }

    /// Registers the active tab buttons and `+` button as the interactive shared title-bar region.
    /// @param win Active terminal window.
    /// @param s HiDPI scale factor.
    private func SyncSharedTitleBarRegion(win BasaltWindow, s uint32) void {
        let tabH = BasaltDesktopWire.TitleBarHeight(s)
        let leftInset = BasaltDesktopWire.SharedTitleBarLeftInset(s)
        let rightInset = BasaltDesktopWire.SharedTitleBarRightInset(s, false)
        if win.Width <= (leftInset + rightInset) {
            let _ = win.SetSharedTitleBarRegion(0U, 0U, 0U, 0U)
            return
        }
        let availW = win.Width - leftInset - rightInset
        let slotW = 58U * s
        var wantedW = uint32(_tabCount) * slotW
        if _tabCount < MaxTabs {
            wantedW = wantedW + (20U * s)
        }
        let regW = if wantedW < availW {
            wantedW
        } else {
            availW
        }
        let _ = win.SetSharedTitleBarRegion(uint16(leftInset), 0U, uint16(regW), uint16(tabH))
    }

    /// Handles tab bar clicks (`Tab 1..N`, `[+]` new tab).
    /// @param fs Optional scoped filesystem facade.
    /// @param win Active terminal window.
    /// @param s HiDPI scale factor.
    /// @param x Window-local pointer X coordinate.
    /// @param y Window-local pointer Y coordinate.
    /// @returns True when state changed.
    private func HandlePointerDown(fs BasaltFs?, win BasaltWindow, s uint32, x uint32, y uint32) bool {
        let tabH = BasaltDesktopWire.TitleBarHeight(s)
        if y >= tabH {
            return false
        }
        let tabsStartX = BasaltDesktopWire.SharedTitleBarLeftInset(s)
        let rightInset = BasaltDesktopWire.SharedTitleBarRightInset(s, false)
        let maxTabsRight = if win.Width > rightInset {
            win.Width - rightInset
        } else {
            0U
        }
        let slotW = 58U * s
        if x < tabsStartX || x >= maxTabsRight {
            return false
        }
        let idx = int32((x - tabsStartX) / slotW)
        if idx >= 0 && idx < _tabCount {
            _activeTab = idx
            return true
        }
        if idx == _tabCount && _tabCount < MaxTabs {
            AddTab(fs)
            return true
        }
        return false
    }

    /// Processes keyboard input for line editing, history browsing, tab management, scrolling, and command execution.
    /// @param app Attached `KindApp` runtime context.
    /// @param desktop Connected `UI.COMP` desktop session.
    /// @param shell Optional connected `UI.SHELL` client.
    /// @param win Active terminal window.
    /// @param s HiDPI scale factor.
    /// @param keyCode Key code or ASCII byte.
    /// @param mods Keyboard modifier bitmask.
    /// @param unicodeChar Printable ASCII character or 0.
    /// @param running Set false when closing the last tab.
    /// @returns True when repaint is required.
    private func HandleKey(
        app BasaltApp,
        desktop BasaltDesktopSession,
        shell BasaltShellClient?,
        win BasaltWindow,
        s uint32,
        keyCode uint32,
        mods uint32,
        unicodeChar uint32,
        ref running bool
    ) bool {
        let isCtrl = (mods & InputNetworkProtocol.ModCtrl) != 0U
        if isCtrl && (keyCode == 116U || keyCode == 84U) {
            AddTab(app.AppFs)
            return true
        }
        if isCtrl && (keyCode == 119U || keyCode == 87U) {
            CloseActiveTab(ref running)
            return true
        }
        if isCtrl && (keyCode == 99U || keyCode == 67U) {
            let tabCopy TerminalTab? = ActiveTab()
            if tabCopy != nil && shell != nil {
                var seq uint32 = 0U
                if tabCopy.InputLen > 0 {
                    let _ = shell.SetClipboardText(tabCopy.Input, 0, tabCopy.InputLen, out seq)
                    tabCopy.PushLiteral("Copied input line")
                } else if tabCopy.LineTotal > 0 {
                    let lastSlot = (tabCopy.LineTotal - 1) % TerminalTab.MaxLines
                    let _ = shell.SetClipboardText(
                        tabCopy.Lines,
                        lastSlot * TerminalTab.LineStride,
                        tabCopy.LineLens[lastSlot],
                        out seq
                    )
                    tabCopy.PushLiteral("Copied last line")
                }
                return true
            }
            return false
        }
        if isCtrl && (keyCode == 118U || keyCode == 86U) {
            let tabPaste TerminalTab? = ActiveTab()
            if tabPaste != nil && shell != nil {
                var got int32 = 0
                var seq uint32 = 0U
                let clipSt = shell.GetClipboardText(_clipBuf, 0, _clipBuf.Length, out got, out seq, 0U)
                if clipSt == SipServiceProtocol.RpcOk && got > 0 {
                    var i int32 = 0
                    while i < got {
                        let ch = _clipBuf[i]
                        if ch >= 32U && ch <= 126U {
                            let _ = tabPaste.InsertChar(ch)
                        }
                        i = i + 1
                    }
                    return true
                }
            }
            return false
        }
        if keyCode == 0x09U {
            if _tabCount > 1 {
                _activeTab = (_activeTab + 1) % _tabCount
                return true
            }
            return false
        }

        let tab TerminalTab? = ActiveTab()
        if tab == nil {
            return false
        }
        if keyCode == 10U || keyCode == 13U {
            var keepRunning = true
            _engine.Execute(
                tab,
                app,
                desktop,
                shell,
                win.WindowId,
                ref _pendingPermId,
                ref _pendingPickerId,
                ref keepRunning
            )
            SaveHistory(app.AppFs, tab)
            if !keepRunning {
                CloseActiveTab(ref running)
            }
            return true
        }
        if keyCode == 8U || keyCode == 127U {
            return tab.Backspace()
        }
        if keyCode == InputNetworkProtocol.KeyDelete {
            return tab.DeleteAtCursor()
        }
        if keyCode == InputNetworkProtocol.KeyLeft {
            if tab.Cursor > 0 {
                tab.Cursor = tab.Cursor - 1
                return true
            }
            return false
        }
        if keyCode == InputNetworkProtocol.KeyRight {
            if tab.Cursor < tab.InputLen {
                tab.Cursor = tab.Cursor + 1
                return true
            }
            return false
        }
        if keyCode == InputNetworkProtocol.KeyHome {
            if tab.Cursor != 0 {
                tab.Cursor = 0
                return true
            }
            return false
        }
        if keyCode == InputNetworkProtocol.KeyEnd {
            if tab.Cursor != tab.InputLen {
                tab.Cursor = tab.InputLen
                return true
            }
            return false
        }
        if keyCode == InputNetworkProtocol.KeyUp {
            return tab.BrowseHistory(true)
        }
        if keyCode == InputNetworkProtocol.KeyDown {
            return tab.BrowseHistory(false)
        }
        if keyCode == InputNetworkProtocol.KeyPageUp {
            return tab.ScrollBy(6, ComputeMaxRows(win.Height, s))
        }
        if keyCode == InputNetworkProtocol.KeyPageDown {
            return tab.ScrollBy(-6, ComputeMaxRows(win.Height, s))
        }
        if !isCtrl && unicodeChar >= 32U && unicodeChar <= 126U {
            return tab.InsertChar(uint8(unicodeChar))
        }
        return false
    }

    /// Polls any pending `UI.SHELL` permission prompt or file picker request without busy-spinning when idle.
    /// @param shell Optional connected `UI.SHELL` client.
    /// @returns True when a pending request completed and output was added.
    private func PollPendingShellRequests(shell BasaltShellClient?) bool {
        let tab TerminalTab? = ActiveTab()
        if shell == nil || tab == nil {
            _pendingPermId = 0U
            _pendingPickerId = 0U
            return false
        }
        var changed = false
        if _pendingPermId != 0U {
            var pRes BasaltPermissionResult = default
            let st = shell.PollPermissionRequest(_pendingPermId, out pRes, false)
            if st != SipServiceProtocol.RpcOk {
                _pendingPermId = 0U
                tab.PushLiteral("Access request unavailable")
                changed = true
            } else if !pRes.IsPending {
                _pendingPermId = 0U
                tab.PushLiteral(
                    if pRes.IsAllowed {
                        "Access allowed"
                    } else if pRes.IsDenied {
                        "Access denied"
                    } else {
                        "Access request cancelled"
                    }
                )
                changed = true
            }
        }
        if _pendingPickerId != 0U {
            var pkRes BasaltFilePickerResult = default
            let st = shell.PollFilePicker(_pendingPickerId, _clipBuf, 0, _clipBuf.Length, out pkRes, false)
            if st != SipServiceProtocol.RpcOk {
                _pendingPickerId = 0U
                tab.PushLiteral("File picker unavailable")
                changed = true
            } else if !pkRes.IsPending {
                _pendingPickerId = 0U
                if pkRes.IsSelected && pkRes.SelectedPathLength > 0 {
                    var msgLen int32 = 0
                    BasaltDesktopFormat.AppendLiteral(_fmt, ref msgLen, _fmt.Length, "Selected: ")
                    BasaltDesktopFormat.AppendSlice(
                        _fmt,
                        ref msgLen,
                        _fmt.Length,
                        _clipBuf,
                        0,
                        pkRes.SelectedPathLength
                    )
                    tab.PushSlice(_fmt, 0, msgLen)
                } else {
                    tab.PushLiteral("File picker cancelled")
                }
                changed = true
            }
        }
        return changed
    }

    /// Computes how many scrollback rows fit inside <paramref name="winH"/> at <paramref name="s"/>.
    /// @param winH Window pixel height.
    /// @param s HiDPI scale factor.
    /// @returns Visible row count (at least 1).
    private func ComputeMaxRows(winH uint32, s uint32) int32 {
        let pad = 10U * s
        let tabH = 26U * s
        let lineH = 15U * s
        let promptH = 28U * s
        let bodyTop = tabH + (8U * s)
        let promptY = if winH > (promptH + pad) {
            winH - promptH - pad
        } else {
            bodyTop
        }
        let rows = if promptY > bodyTop {
            int32((promptY - bodyTop) / lineH)
        } else {
            1
        }
        return if rows < 1 {
            1
        } else {
            rows
        }
    }

    /// Renders and presents the active terminal tab, tab bar, scrollback viewport, and editable prompt with cursor.
    /// @param win Active terminal window.
    /// @param s HiDPI scale factor.
    private func Render(win BasaltWindow, s uint32) void {
        let w = win.Width
        let h = win.Height
        let pad = 10U * s
        win.FillSolid(_theme.TerminalBg)

        let tabH = BasaltDesktopWire.TitleBarHeight(s)
        win.FillRect(0U, 0U, w, tabH, _theme.HeaderBg)
        win.FillRect(0U, tabH - s, w, s, _theme.Border)
        let tabsStartX = BasaltDesktopWire.SharedTitleBarLeftInset(s)
        let rightInset = BasaltDesktopWire.SharedTitleBarRightInset(s, false)
        let maxTabsRight = if w > rightInset {
            w - rightInset
        } else {
            0U
        }
        let slotW = 58U * s
        var t int32 = 0
        while t < _tabCount {
            let tx = tabsStartX + (uint32(t) * slotW)
            if (tx + slotW) > maxTabsRight {
                break
            }
            var tLen int32 = 0
            BasaltDesktopFormat.AppendLiteral(_fmt, ref tLen, _fmt.Length, "Tab ")
            BasaltDesktopFormat.AppendU32(_fmt, ref tLen, _fmt.Length, uint32(t + 1))
            if t == _activeTab {
                win.FillRect(tx - (2U * s), tabH - (3U * s), slotW - (6U * s), 2U * s, _theme.AccentCopper)
            }
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(tx),
                int32(8U * s),
                _fmt,
                0,
                tLen,
                if t == _activeTab {
                    _theme.AccentCopper
                } else {
                    _theme.TerminalMuted
                },
                s
            )
            t = t + 1
        }
        if _tabCount < MaxTabs {
            let plusX = tabsStartX + (uint32(_tabCount) * slotW)
            if (plusX + (18U * s)) <= maxTabsRight {
                BasaltDesktopIcons.DrawGlyph(
                    win,
                    int32(plusX),
                    int32(7U * s),
                    12U * s,
                    BasaltGlyphKind.Plus,
                    _theme.TextMuted
                )
            }
        }

        let tab TerminalTab? = ActiveTab()
        if tab == nil {
            let _ = win.Present(VulkanCapsuleProtocol.PresentFlagMirrorGop | VulkanCapsuleProtocol.PresentFlagSkipHash)
            return
        }

        let lineH = 15U * s
        let promptH = 28U * s
        let bodyTop = tabH + (8U * s)
        let promptY = if h > (promptH + pad) {
            h - promptH - pad
        } else {
            bodyTop
        }
        let maxRows = ComputeMaxRows(h, s)
        var firstIdx int32 = 0
        var endIdx int32 = 0
        tab.ComputeVisibleRange(maxRows, out firstIdx, out endIdx)

        var row int32 = 0
        var idx = firstIdx
        while idx < endIdx && row < maxRows {
            let slot = idx % TerminalTab.MaxLines
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(pad),
                int32(bodyTop + (uint32(row) * lineH)),
                tab.Lines,
                slot * TerminalTab.LineStride,
                tab.LineLens[slot],
                _theme.TerminalText,
                s
            )
            idx = idx + 1
            row = row + 1
        }

        let promptW = if w > (pad * 2U) {
            w - (pad * 2U)
        } else {
            40U * s
        }
        BasaltDesktopCanvas.FillRoundedRect(
            win,
            int32(pad),
            int32(promptY),
            promptW,
            promptH,
            4U * s,
            s,
            _theme.CardBg,
            _theme.AccentCopper
        )

        var pLen int32 = 0
        BasaltDesktopFormat.AppendSlice(_fmt, ref pLen, 24, tab.CwdPath, 0, tab.CwdPathLen)
        BasaltDesktopFormat.AppendLiteral(_fmt, ref pLen, 28, "> ")
        let promptTextX = pad + (8U * s)
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(promptTextX),
            int32(promptY + (8U * s)),
            _fmt,
            0,
            pLen,
            _theme.AccentCopper,
            s
        )
        let inputX = promptTextX + BasaltDesktopCanvas.MeasureTextWidth(_fmt, 0, pLen, s)
        if tab.InputLen > 0 {
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(inputX),
                int32(promptY + (8U * s)),
                tab.Input,
                0,
                tab.InputLen,
                _theme.TerminalText,
                s
            )
        }
        let cursorX = inputX + BasaltDesktopCanvas.MeasureTextWidth(tab.Input, 0, tab.Cursor, s)
        if (cursorX + (2U * s)) < (pad + promptW) {
            win.FillRect(cursorX, promptY + (6U * s), 2U * s, 14U * s, _theme.AccentCopper)
        }

        let _ = win.Present(VulkanCapsuleProtocol.PresentFlagMirrorGop | VulkanCapsuleProtocol.PresentFlagSkipHash)
    }

    /// Loads newline-delimited command history from `/data/history.txt` into <paramref name="tab"/>.
    /// @param fs Optional scoped filesystem facade.
    /// @param tab Target tab receiving loaded history entries.
    private func LoadHistory(fs BasaltFs?, tab TerminalTab) void {
        if fs == nil {
            return
        }
        var n int32 = 0
        if fs.ReadAllBytes("/data/history.txt", _histBuf, out n) != SipServiceProtocol.RpcOk || n <= 0 {
            return
        }
        var pos int32 = 0
        while pos < n {
            let start = pos
            while pos < n && _histBuf[pos] != 10U && _histBuf[pos] != 13U {
                pos = pos + 1
            }
            let itemLen = pos - start
            if itemLen > 0 {
                let cnt = if itemLen > TerminalTab.MaxInput {
                    TerminalTab.MaxInput
                } else {
                    itemLen
                }
                var c int32 = 0
                while c < cnt {
                    _fmt[c] = _histBuf[start + c]
                    c = c + 1
                }
                tab.PushHistory(_fmt, cnt)
            }
            while pos < n && (_histBuf[pos] == 10U || _histBuf[pos] == 13U) {
                pos = pos + 1
            }
        }
    }

    /// Persists <paramref name="tab"/>'s command history ring into `/data/history.txt`, reporting storage errors to scrollback.
    /// @param fs Optional scoped filesystem facade.
    /// @param tab Source terminal tab.
    private func SaveHistory(fs BasaltFs?, tab TerminalTab) void {
        if fs == nil || tab.HistoryTotal <= 0 {
            return
        }
        let avail = if tab.HistoryTotal < TerminalTab.MaxHistory {
            tab.HistoryTotal
        } else {
            TerminalTab.MaxHistory
        }
        let oldest = tab.HistoryTotal - avail
        var outLen int32 = 0
        var i int32 = 0
        while i < avail {
            let slot = (oldest + i) % TerminalTab.MaxHistory
            let hLen = tab.HistoryLens[slot]
            if (outLen + hLen + 1) <= HistoryFileBytes {
                var c int32 = 0
                while c < hLen {
                    _histBuf[outLen] = tab.History[(slot * TerminalTab.MaxInput) + c]
                    outLen = outLen + 1
                    c = c + 1
                }
                _histBuf[outLen] = 10U
                outLen = outLen + 1
            }
            i = i + 1
        }
        let st = fs.WriteAllBytes("/data", "history.txt", _histBuf, outLen)
        if st != SipServiceProtocol.RpcOk {
            tab.PushLiteral("WARN: failed to persist /data/history.txt")
        }
    }
}

/// Standalone Ring-3 graphical terminal entry point (`basalt.terminal`).
public shared class TerminalProgram {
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
        let ui = TerminalApp()
        let exitCode = ui.Run(app)
        app.Exit(exitCode)
        app.Dispose()
    }
}
