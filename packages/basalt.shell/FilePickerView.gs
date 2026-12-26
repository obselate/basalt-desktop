package Basalt.Sip.Shell

import Basalt.Desktop.Sdk
import Basalt.Sdk
import Basalt.Sdk.Abi
import Basalt.Sip.Common

/// Renders the shell-mediated file and folder picker dialog over `UI.SHELL`'s scoped BasaltFS facade.
public class FilePickerView {
    /// Maximum stored bytes per directory entry name.
    private const NameStride int32 = 48

    /// Maximum cached entries per displayed folder.
    private const MaxEntries int32 = 128

    /// Maximum folder navigation stack depth.
    private const MaxDepth int32 = 16

    /// Active picker overlay window, or nil when closed.
    public var PickerWindow BasaltWindow? = nil

    /// One-based identifier of the currently open picker, or 0.
    public var ActivePickerId uint32 = 0U

    /// Client session slot that opened the active picker, or -1.
    public var RequesterSlot int32 = -1

    /// One-based identifier of the most recently completed picker result awaiting poll pickup.
    public var ResultPickerId uint32 = 0U

    /// Client session slot owning <see cref="ResultPickerId"/>, or -1.
    public var ResultSlot int32 = -1

    /// Final picker state (`VulkanCapsuleProtocol.PromptState*`) for <see cref="ResultPickerId"/>.
    public var ResultState uint32 = 0U

    /// Monotonic picker identifier generator.
    private var _nextPickerId uint32 = 1U

    /// Active picker mode (`FilePickerModeOpenFile` or `FilePickerModeSelectFolder`).
    private var _mode uint32 = VulkanCapsuleProtocol.FilePickerModeOpenFile

    /// Shared shell theme palette reference.
    private var _theme ShellTheme

    /// Scoped `UI.SHELL` filesystem facade used to browse directories.
    private var _fs BasaltFs? = nil

    /// Dialog header title buffer.
    private var _title[]uint8 = [64]uint8{}

    /// Valid byte length of <see cref="_title"/>.
    private var _titleLen int32 = 0

    /// Active directory display path buffer.
    private var _pathBuf[]uint8 = [192]uint8{}

    /// Valid byte length of <see cref="_pathBuf"/>.
    private var _pathLen int32 = 1

    /// Active directory inode (`0` is scoped root).
    private var _curInode uint32 = 0U

    /// Current parent navigation stack depth.
    private var _depth int32 = 0

    /// Parent directory inode stack.
    private var _dirStack[]uint32 = [16]uint32{}

    /// Parent path length stack matching <see cref="_dirStack"/>.
    private var _pathLenStack[]int32 = [16]int32{}

    /// Cached directory entry inode identifiers.
    private var _entryInodes[]uint32 = [128]uint32{}

    /// Cached directory entry kinds (`1`=dir, `2`=file).
    private var _entryKinds[]uint32 = [128]uint32{}

    /// Cached directory entry byte lengths.
    private var _entrySizes[]uint64 = [128]uint64{}

    /// Cached directory entry ASCII names (`MaxEntries * NameStride`).
    private var _entryNames[]uint8 = [6144]uint8{}

    /// Valid byte lengths for each cached entry name.
    private var _entryNameLens[]int32 = [128]int32{}

    /// Number of populated directory entries.
    private var _entryCount int32 = 0

    /// Currently highlighted entry index.
    private var _selected int32 = 0

    /// First visible row scroll offset.
    private var _scroll int32 = 0

    /// Final selected UTF-8 full path buffer returned on confirmation.
    private var _selectedPath[]uint8 = [256]uint8{}

    /// Valid byte length of <see cref="_selectedPath"/>.
    private var _selectedPathLen int32 = 0

    /// Reusable 4 KB directory listing buffer.
    private var _dirBuf[]uint8 = [4096]uint8{}

    /// Reusable row formatting scratch buffer.
    private var _fmt[]uint8 = [128]uint8{}

    /// Cached desktop width in pixels.
    private var _deskW uint32 = 1024U

    /// Cached desktop height in pixels.
    private var _deskH uint32 = 768U

    /// Cached integer HiDPI scale factor (`1` or `2`).
    private var _scale uint32 = 1U

    /// Initializes a new shell file picker view.
    /// @param theme Active <see cref="ShellTheme"/> instance.
    public init(theme ShellTheme) {
        _theme = theme
        _pathBuf[0] = 47U
        _pathLen = 1
    }

    /// Binds the scoped filesystem facade used by the picker to enumerate folders.
    /// @param fs Optional scoped filesystem facade.
    public func SetFilesystem(fs BasaltFs?) void {
        _fs = fs
    }

    /// Opens the centered shell-mediated file or folder picker dialog.
    /// @param desktop Connected `UI.COMP` desktop session.
    /// @param control Connected privileged `UI.COMP` shell control session.
    /// @param deskW Desktop width in pixels.
    /// @param deskH Desktop height in pixels.
    /// @param scale Integer HiDPI scale factor.
    /// @param requesterSlot Calling client session slot index.
    /// @param mode Picker mode (`FilePickerModeOpenFile` or `FilePickerModeSelectFolder`).
    /// @param ringAddr Client ring base virtual address holding staged title and initial path bytes.
    /// @param titleLen Title UTF-8 byte length.
    /// @param startPathLen Initial directory path UTF-8 byte length.
    /// @param outPickerId Receives the assigned one-based picker identifier.
    /// @returns RpcOk on success, or a negative RPC error code.
    public func Open(
        desktop BasaltDesktopSession,
        control BasaltShellControlSession,
        deskW uint32,
        deskH uint32,
        scale uint32,
        requesterSlot int32,
        mode uint32,
        ringAddr uint64,
        titleLen uint32,
        startPathLen uint32,
        out outPickerId uint32
    ) int32 {
        outPickerId = 0U
        if PickerWindow != nil {
            return SipServiceProtocol.RpcErrBusy
        }
        let totalLen = uint64(titleLen) + uint64(startPathLen)
        let validMode = mode == VulkanCapsuleProtocol.FilePickerModeOpenFile ||
            mode == VulkanCapsuleProtocol.FilePickerModeSelectFolder
        if !validMode || ringAddr == 0UL || totalLen > SipServiceProtocol.RingPathMaxBytes {
            return SipServiceProtocol.RpcErrInvalid
        }
        _mode = mode
        _deskW = deskW
        _deskH = deskH
        _scale = if scale >= 2U {
            2U
        } else {
            1U
        }

        let srcBase = ringAddr + SipServiceProtocol.RingPathOffset
        _titleLen = CopySanitized(srcBase, 0UL, int32(titleLen), _title, _title.Length)
        if _titleLen == 0 {
            BasaltDesktopFormat.AppendLiteral(
                _title,
                ref _titleLen,
                _title.Length,
                if mode == VulkanCapsuleProtocol.FilePickerModeSelectFolder {
                    "Choose a folder"
                } else {
                    "Choose a file"
                }
            )
        }

        InitStartPath(srcBase, uint64(titleLen), int32(startPathLen))
        RefreshDir()

        var win BasaltWindow? = nil
        if desktop.CreateWindow(
            0U,
            0U,
            deskW,
            deskH,
            100U,
            out win,
            VulkanCapsuleProtocol.WindowFlagChromeless |
            VulkanCapsuleProtocol.WindowFlagShellOverlay |
            VulkanCapsuleProtocol.WindowFlagTransparent,
            "FILE PICKER"
        ) != SipServiceProtocol.RpcOk ||
            win == nil {
            return SipServiceProtocol.RpcErrNoSpace
        }
        let id = _nextPickerId
        _nextPickerId = _nextPickerId + 1U
        if _nextPickerId == 0U {
            _nextPickerId = 1U
        }
        ActivePickerId = id
        RequesterSlot = requesterSlot
        PickerWindow = win
        let _ = control.FocusWindow(win.WindowId)
        Render()
        outPickerId = id
        return SipServiceProtocol.RpcOk
    }

    /// Queries or cancels a file picker owned by <paramref name="requesterSlot"/>.
    /// @param requesterSlot Calling client session slot index.
    /// @param pickerId One-based picker identifier.
    /// @param cancel True to cancel an active picker.
    /// @param outState Receives the current `PromptState*` constant.
    /// @returns RpcOk when found, or RpcErrNotFound / RpcErrDenied.
    public func PollResult(requesterSlot int32, pickerId uint32, cancel bool, out outState uint32) int32 {
        outState = 0U
        if pickerId == 0U {
            return SipServiceProtocol.RpcErrInvalid
        }
        if PickerWindow != nil && ActivePickerId == pickerId {
            if RequesterSlot != requesterSlot {
                return SipServiceProtocol.RpcErrDenied
            }
            if cancel {
                Finish(VulkanCapsuleProtocol.PromptStateCancelled)
                outState = VulkanCapsuleProtocol.PromptStateCancelled
            } else {
                outState = VulkanCapsuleProtocol.PromptStatePending
            }
            return SipServiceProtocol.RpcOk
        }
        if ResultPickerId == pickerId {
            if ResultSlot != requesterSlot {
                return SipServiceProtocol.RpcErrDenied
            }
            outState = ResultState
            if outState != VulkanCapsuleProtocol.PromptStateAllowed {
                ClearResult()
            }
            return SipServiceProtocol.RpcOk
        }
        return SipServiceProtocol.RpcErrNotFound
    }

    /// Copies the selected UTF-8 full path into <paramref name="destAddr"/> and clears retained result state.
    /// @param destAddr Writable mapped virtual base address of the output VMO.
    /// @param destCap Maximum bytes writable.
    /// @returns Exact byte length written to <paramref name="destAddr"/>.
    public func CopySelectedPathAndClear(destAddr uint64, destCap int32) int32 {
        let count = if _selectedPathLen < destCap {
            _selectedPathLen
        } else {
            destCap
        }
        var i int32 = 0
        while i < count {
            SipAbi.WriteU8(destAddr + uint64(i), _selectedPath[i])
            i = i + 1
        }
        ClearResult()
        return count
    }

    /// Returns the valid byte length of the retained selected path.
    /// @returns Selected path byte length.
    public func GetSelectedPathLength() int32 -> _selectedPathLen

    /// Handles a left click inside the picker dialog (close, up, row select/open, cancel, confirm).
    /// @param relX Screen X coordinate.
    /// @param relY Screen Y coordinate.
    /// @returns True when handled.
    public func HandleClick(relX uint32, relY uint32) bool {
        if PickerWindow == nil {
            return false
        }
        let s = _scale
        let cardW = if (468U * s) < _deskW {
            468U * s
        } else {
            _deskW
        }
        let cardH = if (336U * s) < _deskH {
            336U * s
        } else {
            _deskH
        }
        let cx = BasaltDesktopWire.CenterCoord(_deskW, cardW)
        let cy = BasaltDesktopWire.CenterCoord(_deskH, cardH)
        let headH = 34U * s
        let pathH = 28U * s
        let footH = 48U * s

        if relY >= cy && relY < (cy + headH) && relX >= (cx + cardW - (34U * s)) && relX < (cx + cardW) {
            Finish(VulkanCapsuleProtocol.PromptStateCancelled)
            return true
        }
        let inPathRow = relY >= (cy + headH) && relY < (cy + headH + pathH)
        let inUpBtn = relX >= (cx + cardW - (52U * s)) && relX < (cx + cardW)
        if _depth > 0 && inPathRow && inUpBtn {
            GoUp()
            Render()
            return true
        }

        let footY = if (cy + cardH) > footH {
            cy + cardH - footH
        } else {
            cy
        }
        let btnW = 78U * s
        let btnH = 28U * s
        let btnY = footY + (10U * s)
        let okX = if (cx + cardW) > (btnW + (14U * s)) {
            cx + cardW - btnW - (14U * s)
        } else {
            cx
        }
        let cancelX = if okX > (btnW + (8U * s)) {
            okX - btnW - (8U * s)
        } else {
            cx
        }
        if relY >= btnY && relY < (btnY + btnH) {
            if relX >= cancelX && relX < (cancelX + btnW) {
                Finish(VulkanCapsuleProtocol.PromptStateCancelled)
                return true
            }
            if relX >= okX && relX < (okX + btnW) {
                if ConfirmSelection() {
                    return true
                }
                return true
            }
        }

        let listTop = cy + headH + pathH + (4U * s)
        let rowH = 24U * s
        if relX >= (cx + (8U * s)) && relX < (cx + cardW - (8U * s)) && relY >= listTop && relY < footY {
            let row = _scroll + int32((relY - listTop) / rowH)
            if row >= 0 && row < _entryCount {
                if row == _selected {
                    if _entryKinds[row] == 1U {
                        EnterSelectedDir()
                    } else if _mode == VulkanCapsuleProtocol.FilePickerModeOpenFile {
                        let _ = ConfirmSelection()
                        return true
                    }
                } else {
                    _selected = row
                }
                Render()
                return true
            }
        }
        return false
    }

    /// Handles pointer wheel scrolling over the directory entry list.
    /// @param deltaY Signed vertical scroll wheel delta.
    /// @returns True when scroll offset changed.
    public func HandleWheel(deltaY int32) bool {
        if PickerWindow == nil || _entryCount <= 0 {
            return false
        }
        let step = if deltaY > 0 {
            -1
        } else {
            1
        }
        let next = _scroll + step
        if next >= 0 && next < _entryCount {
            _scroll = next
            Render()
            return true
        }
        return false
    }

    /// Handles keyboard navigation (`Up`/`Down`/`Backspace`/`Enter`/`Escape`).
    /// @param keyCode Key code delivered to the picker dialog.
    /// @returns True when handled.
    public func HandleKey(keyCode uint32) bool {
        if PickerWindow == nil {
            return false
        }
        if keyCode == 0x1BU {
            Finish(VulkanCapsuleProtocol.PromptStateCancelled)
            return true
        }
        if keyCode == InputNetworkProtocol.KeyUp && _selected > 0 {
            _selected = _selected - 1
            if _selected < _scroll {
                _scroll = _selected
            }
            Render()
            return true
        }
        if keyCode == InputNetworkProtocol.KeyDown && (_selected + 1) < _entryCount {
            _selected = _selected + 1
            Render()
            return true
        }
        if keyCode == 8U || keyCode == 127U {
            GoUp()
            Render()
            return true
        }
        if keyCode == 10U || keyCode == 13U {
            let isSelDir = _selected >= 0 && _selected < _entryCount && _entryKinds[_selected] == 1U
            if isSelDir && _mode == VulkanCapsuleProtocol.FilePickerModeOpenFile {
                EnterSelectedDir()
                Render()
                return true
            }
            let _ = ConfirmSelection()
            return true
        }
        return false
    }

    /// Dismisses any active picker or retained result belonging to disconnected <paramref name="clientSlot"/>.
    /// @param clientSlot Zero-based disconnected client session slot.
    public func OnClientDisconnected(clientSlot int32) void {
        if PickerWindow != nil && RequesterSlot == clientSlot {
            Close()
        }
        if ResultSlot == clientSlot {
            ClearResult()
        }
    }

    /// Destroys the active picker overlay window without recording a result.
    public func Close() void {
        let win BasaltWindow? = PickerWindow
        if win != nil {
            win.Dispose()
            PickerWindow = nil
        }
        ActivePickerId = 0U
        RequesterSlot = -1
    }

    /// Renders the centered file or folder chooser dialog with breadcrumbs, entries, scope badge, and actions.
    public func Render() void {
        let win BasaltWindow? = PickerWindow
        if win == nil {
            return
        }
        let s = _scale
        win.FillSolid(0x48181D1EU)
        let cardW = if (468U * s) < _deskW {
            468U * s
        } else {
            _deskW
        }
        let cardH = if (336U * s) < _deskH {
            336U * s
        } else {
            _deskH
        }
        let cx = BasaltDesktopWire.CenterCoord(_deskW, cardW)
        let cy = BasaltDesktopWire.CenterCoord(_deskH, cardH)
        let headH = 34U * s
        let pathH = 28U * s
        let footH = 48U * s
        let footY = if (cy + cardH) > footH {
            cy + cardH - footH
        } else {
            cy
        }

        BasaltDesktopCanvas.FillRoundedRect(
            win,
            int32(cx),
            int32(cy),
            cardW,
            cardH,
            6U * s,
            s,
            _theme.PanelBg(),
            _theme.Border()
        )
        BasaltDesktopIcons.DrawAppIcon(
            win,
            int32(cx + (12U * s)),
            int32(cy + (7U * s)),
            20U * s,
            BasaltAppIconKind.Files
        )
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(cx + (38U * s)),
            int32(cy + (11U * s)),
            _title,
            0,
            _titleLen,
            _theme.TextPrimary(),
            s
        )
        BasaltDesktopIcons.DrawGlyph(
            win,
            int32(cx + cardW - (24U * s)),
            int32(cy + (10U * s)),
            14U * s,
            BasaltGlyphKind.Close,
            _theme.TextMuted()
        )
        win.FillRect(cx, cy + headH - s, cardW, s, _theme.Border())

        win.FillRect(cx + s, cy + headH, cardW - (2U * s), pathH, _theme.CardBg())
        BasaltDesktopIcons.DrawGlyph(
            win,
            int32(cx + (12U * s)),
            int32(cy + headH + (7U * s)),
            13U * s,
            BasaltGlyphKind.Home,
            _theme.TextMuted()
        )
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(cx + (30U * s)),
            int32(cy + headH + (8U * s)),
            _pathBuf,
            0,
            _pathLen,
            _theme.AccentCopper(),
            s
        )
        if _depth > 0 {
            BasaltDesktopIcons.DrawGlyph(
                win,
                int32(cx + cardW - (44U * s)),
                int32(cy + headH + (8U * s)),
                12U * s,
                BasaltGlyphKind.Back,
                _theme.TextMuted()
            )
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(cx + cardW - (28U * s)),
                int32(cy + headH + (8U * s)),
                "Up",
                _theme.TextMuted(),
                s
            )
        }
        win.FillRect(cx, cy + headH + pathH - s, cardW, s, _theme.Border())

        let listTop = cy + headH + pathH + (4U * s)
        let rowH = 24U * s
        let maxRows = if footY > listTop {
            int32((footY - listTop) / rowH)
        } else {
            1
        }
        if _selected >= (_scroll + maxRows) {
            _scroll = (_selected - maxRows) + 1
        }
        var drawn int32 = 0
        var r = _scroll
        while r < _entryCount && drawn < maxRows {
            let ry = listTop + (uint32(drawn) * rowH)
            if (ry + rowH) > footY {
                break
            }
            let isSel = r == _selected
            if isSel {
                BasaltDesktopCanvas.FillRoundedRect(
                    win,
                    int32(cx + (8U * s)),
                    int32(ry + s),
                    cardW - (16U * s),
                    rowH - (2U * s),
                    4U * s,
                    s,
                    _theme.HoverBg(),
                    _theme.AccentCopper()
                )
            }
            let isDir = _entryKinds[r] == 1U
            BasaltDesktopIcons.DrawGlyph(
                win,
                int32(cx + (16U * s)),
                int32(ry + (5U * s)),
                14U * s,
                if isDir {
                    BasaltGlyphKind.Folder
                } else {
                    BasaltGlyphKind.File
                },
                if isDir {
                    _theme.AccentCopper()
                } else {
                    _theme.TextMuted()
                }
            )
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(cx + (38U * s)),
                int32(ry + (6U * s)),
                _entryNames,
                r * NameStride,
                _entryNameLens[r],
                if isDir {
                    _theme.AccentCopper()
                } else {
                    _theme.TextPrimary()
                },
                s
            )
            if isSel {
                BasaltDesktopIcons.DrawGlyph(
                    win,
                    int32(cx + cardW - (28U * s)),
                    int32(ry + (5U * s)),
                    13U * s,
                    BasaltGlyphKind.Check,
                    _theme.AccentCopper()
                )
            } else if !isDir {
                var sLen int32 = 0
                BasaltDesktopFormat.AppendU64(_fmt, ref sLen, _fmt.Length, _entrySizes[r])
                BasaltDesktopFormat.AppendLiteral(_fmt, ref sLen, _fmt.Length, " B")
                let sw = BasaltDesktopCanvas.MeasureTextWidth(_fmt, 0, sLen, s)
                if (cx + cardW) > (sw + (18U * s)) {
                    BasaltDesktopCanvas.DrawTextAa(
                        win,
                        int32(cx + cardW - sw - (18U * s)),
                        int32(ry + (6U * s)),
                        _fmt,
                        0,
                        sLen,
                        _theme.TextMuted(),
                        s
                    )
                }
            }
            r = r + 1
            drawn = drawn + 1
        }
        if _entryCount == 0 {
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(cx + (18U * s)),
                int32(listTop + (10U * s)),
                "(empty folder)",
                _theme.TextMuted(),
                s
            )
        }

        win.FillRect(cx, footY, cardW, s, _theme.Border())
        BasaltDesktopIcons.DrawGlyph(
            win,
            int32(cx + (14U * s)),
            int32(footY + (17U * s)),
            13U * s,
            BasaltGlyphKind.Shield,
            _theme.TextMuted()
        )
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(cx + (32U * s)),
            int32(footY + (18U * s)),
            if _mode == VulkanCapsuleProtocol.FilePickerModeSelectFolder {
                "Selected folder scope"
            } else {
                "Read selected file only"
            },
            _theme.TextMuted(),
            s
        )
        let btnW = 78U * s
        let btnH = 28U * s
        let btnY = footY + (10U * s)
        let okX = if (cx + cardW) > (btnW + (14U * s)) {
            cx + cardW - btnW - (14U * s)
        } else {
            cx
        }
        let cancelX = if okX > (btnW + (8U * s)) {
            okX - btnW - (8U * s)
        } else {
            cx
        }
        RenderButton(win, cancelX, btnY, btnW, btnH, s, "Cancel", false)
        RenderButton(
            win,
            okX,
            btnY,
            btnW,
            btnH,
            s,
            if _mode == VulkanCapsuleProtocol.FilePickerModeSelectFolder {
                "Select"
            } else {
                "Open"
            },
            true
        )

        let _ = win.Present(VulkanCapsuleProtocol.PresentFlagMirrorGop | VulkanCapsuleProtocol.PresentFlagSkipHash)
    }

    /// Initializes the starting directory inode and path from staged client bytes.
    /// @param srcBase Mapped ring path base virtual address.
    /// @param offset Start offset inside the ring path buffer.
    /// @param length Start path byte count.
    private func InitStartPath(srcBase uint64, offset uint64, length int32) void {
        _curInode = 0U
        _depth = 0
        _pathBuf[0] = 47U
        _pathLen = 1
        let fs BasaltFs? = _fs
        if fs == nil || length <= 0 {
            return
        }
        let tmpLen = CopySanitized(srcBase, offset, length, _fmt, _fmt.Length)
        if tmpLen <= 0 || _fmt[0] != 47U {
            return
        }
        var stat BasaltFsStat = default
        let lookupSt = BasaltDesktopFs.LookupSlice(fs, _fmt, 0, tmpLen, out stat, 0U)
        if lookupSt == SipServiceProtocol.RpcOk && stat.IsDirectory {
            _dirStack[0] = 0U
            _pathLenStack[0] = 1
            _depth = if tmpLen > 1 {
                1
            } else {
                0
            }
            _curInode = stat.Inode
            _pathLen = 0
            BasaltDesktopFormat.AppendSlice(_pathBuf, ref _pathLen, _pathBuf.Length, _fmt, 0, tmpLen)
        }
    }

    /// Reloads and sorts directory entries for <see cref="_curInode"/>.
    private func RefreshDir() void {
        _entryCount = 0
        _selected = 0
        _scroll = 0
        let fs BasaltFs? = _fs
        if fs == nil {
            return
        }
        var cursor uint64 = 0UL
        var pages int32 = 0
        while pages < 16 && _entryCount < MaxEntries {
            var count uint32 = 0U
            var nextCursor uint64 = 0UL
            if fs.ListDirRaw(_curInode, cursor, _dirBuf, out count, out nextCursor) != SipServiceProtocol.RpcOk {
                break
            }
            var off int32 = 0
            var decoded uint32 = 0U
            while decoded < count && _entryCount < MaxEntries {
                var entry BasaltDirEntry = default
                if !BasaltFs.TryDecodeDirEntry(_dirBuf, _dirBuf.Length, ref off, out entry) {
                    break
                }
                let slot = _entryCount
                _entryInodes[slot] = entry.Inode
                _entryKinds[slot] = entry.Kind
                _entrySizes[slot] = entry.ByteLength
                let copyLen = if entry.NameLength > NameStride {
                    NameStride
                } else {
                    entry.NameLength
                }
                var k int32 = 0
                while k < copyLen {
                    _entryNames[(slot * NameStride) + k] = _dirBuf[entry.NameOffset + k]
                    k = k + 1
                }
                _entryNameLens[slot] = copyLen
                _entryCount = slot + 1
                decoded = decoded + 1U
            }
            if nextCursor == 0UL || nextCursor == cursor {
                break
            }
            cursor = nextCursor
            pages = pages + 1
        }
        SortEntries()
    }

    /// Enters the currently selected subdirectory.
    private func EnterSelectedDir() void {
        if _selected < 0 || _selected >= _entryCount || _entryKinds[_selected] != 1U || _depth >= MaxDepth {
            return
        }
        _dirStack[_depth] = _curInode
        _pathLenStack[_depth] = _pathLen
        _depth = _depth + 1
        _curInode = _entryInodes[_selected]
        if _pathLen > 1 && _pathLen < _pathBuf.Length {
            _pathBuf[_pathLen] = 47U
            _pathLen = _pathLen + 1
        }
        BasaltDesktopFormat.AppendSlice(
            _pathBuf,
            ref _pathLen,
            _pathBuf.Length,
            _entryNames,
            _selected * NameStride,
            _entryNameLens[_selected]
        )
        RefreshDir()
    }

    /// Navigates up to the parent directory.
    private func GoUp() void {
        if _depth <= 0 {
            return
        }
        _depth = _depth - 1
        _curInode = _dirStack[_depth]
        _pathLen = _pathLenStack[_depth]
        RefreshDir()
    }

    /// Confirms the highlighted file or folder selection (or enters a directory in `OpenFile` mode).
    /// @returns True when the picker closed with a confirmed selection.
    private func ConfirmSelection() bool {
        if _mode == VulkanCapsuleProtocol.FilePickerModeSelectFolder {
            _selectedPathLen = 0
            BasaltDesktopFormat.AppendSlice(
                _selectedPath,
                ref _selectedPathLen,
                _selectedPath.Length,
                _pathBuf,
                0,
                _pathLen
            )
            if _selected >= 0 && _selected < _entryCount && _entryKinds[_selected] == 1U {
                if _selectedPathLen > 1 && _selectedPathLen < _selectedPath.Length {
                    _selectedPath[_selectedPathLen] = 47U
                    _selectedPathLen = _selectedPathLen + 1
                }
                BasaltDesktopFormat.AppendSlice(
                    _selectedPath,
                    ref _selectedPathLen,
                    _selectedPath.Length,
                    _entryNames,
                    _selected * NameStride,
                    _entryNameLens[_selected]
                )
            }
            Finish(VulkanCapsuleProtocol.PromptStateAllowed)
            return true
        }
        if _selected < 0 || _selected >= _entryCount {
            return false
        }
        if _entryKinds[_selected] == 1U {
            EnterSelectedDir()
            Render()
            return false
        }
        _selectedPathLen = 0
        BasaltDesktopFormat.AppendSlice(
            _selectedPath,
            ref _selectedPathLen,
            _selectedPath.Length,
            _pathBuf,
            0,
            _pathLen
        )
        if _selectedPathLen > 1 && _selectedPathLen < _selectedPath.Length {
            _selectedPath[_selectedPathLen] = 47U
            _selectedPathLen = _selectedPathLen + 1
        }
        BasaltDesktopFormat.AppendSlice(
            _selectedPath,
            ref _selectedPathLen,
            _selectedPath.Length,
            _entryNames,
            _selected * NameStride,
            _entryNameLens[_selected]
        )
        Finish(VulkanCapsuleProtocol.PromptStateAllowed)
        return true
    }

    /// Sorts entries directories-first, then ASCII case-insensitively.
    private func SortEntries() void {
        var a int32 = 0
        while a < _entryCount {
            var best = a
            var b = a + 1
            while b < _entryCount {
                let dirA = _entryKinds[b] == 1U
                let dirB = _entryKinds[best] == 1U
                var precedes = false
                if dirA && !dirB {
                    precedes = true
                } else if dirA == dirB {
                    let aLen = _entryNameLens[b]
                    let bLen = _entryNameLens[best]
                    let minLen = if aLen < bLen {
                        aLen
                    } else {
                        bLen
                    }
                    var eq = true
                    var i int32 = 0
                    while i < minLen {
                        let ca = BasaltDesktopFormat.ToLowerAscii(_entryNames[(b * NameStride) + i])
                        let cb = BasaltDesktopFormat.ToLowerAscii(_entryNames[(best * NameStride) + i])
                        if ca != cb {
                            precedes = ca < cb
                            eq = false
                            break
                        }
                        i = i + 1
                    }
                    if eq {
                        precedes = aLen < bLen
                    }
                }
                if precedes {
                    best = b
                }
                b = b + 1
            }
            if best != a {
                let ti = _entryInodes[a]
                _entryInodes[a] = _entryInodes[best]
                _entryInodes[best] = ti
                let tk = _entryKinds[a]
                _entryKinds[a] = _entryKinds[best]
                _entryKinds[best] = tk
                let ts = _entrySizes[a]
                _entrySizes[a] = _entrySizes[best]
                _entrySizes[best] = ts
                let tl = _entryNameLens[a]
                _entryNameLens[a] = _entryNameLens[best]
                _entryNameLens[best] = tl
                var c int32 = 0
                while c < NameStride {
                    let ch = _entryNames[(a * NameStride) + c]
                    _entryNames[(a * NameStride) + c] = _entryNames[(best * NameStride) + c]
                    _entryNames[(best * NameStride) + c] = ch
                    c = c + 1
                }
            }
            a = a + 1
        }
    }

    /// Commits a picker outcome and destroys the overlay window.
    /// @param finalState Outcome constant (`PromptStateAllowed` or `PromptStateCancelled`).
    private func Finish(finalState uint32) void {
        ResultPickerId = ActivePickerId
        ResultSlot = RequesterSlot
        ResultState = finalState
        if finalState != VulkanCapsuleProtocol.PromptStateAllowed {
            _selectedPathLen = 0
        }
        Close()
    }

    /// Clears retained picker result state.
    private func ClearResult() void {
        ResultPickerId = 0U
        ResultSlot = -1
        ResultState = 0U
        _selectedPathLen = 0
    }

    /// Renders a footer action button inside the picker card.
    /// @param win Target overlay window.
    /// @param x Button left X coordinate.
    /// @param y Button top Y coordinate.
    /// @param w Button width.
    /// @param h Button height.
    /// @param s HiDPI scale factor.
    /// @param label Short button caption.
    /// @param primary True for copper primary confirmation styling.
    private func RenderButton(
        win BasaltWindow,
        x uint32,
        y uint32,
        w uint32,
        h uint32,
        s uint32,
        label string,
        primary bool
    ) void {
        let bg = if primary {
            _theme.AccentCopper()
        } else {
            _theme.CardBg()
        }
        let border = if primary {
            _theme.AccentCopper()
        } else {
            _theme.Border()
        }
        let fg = if primary {
            0xFF191512U
        } else {
            _theme.TextPrimary()
        }
        BasaltDesktopCanvas.FillRoundedRect(win, int32(x), int32(y), w, h, 4U * s, s, bg, border)
        let tw = BasaltDesktopCanvas.MeasureTextWidth(label, s)
        let tx = x + BasaltDesktopWire.CenterCoord(w, tw)
        BasaltDesktopCanvas.DrawTextAa(win, int32(tx), int32(y + (8U * s)), label, fg, s)
    }

    /// Copies UTF-8 bytes from a client ring slice while replacing control characters with spaces.
    /// @param srcBase Mapped ring path base virtual address.
    /// @param offset Offset inside the ring path buffer.
    /// @param length Byte count to read.
    /// @param dst Destination byte array.
    /// @param dstCap Maximum bytes writable into <paramref name="dst"/>.
    /// @returns Exact byte count copied.
    private func CopySanitized(srcBase uint64, offset uint64, length int32, dst[]uint8, dstCap int32) int32 {
        let cap = if length < dstCap {
            length
        } else {
            dstCap
        }
        var written int32 = 0
        var i int32 = 0
        while i < cap {
            let b = SipAbi.ReadU8(srcBase + offset + uint64(i))
            if b == 0U {
                break
            }
            dst[written] = if b < 0x20U || b == 0x7FU {
                0x20U
            } else {
                b
            }
            written = written + 1
            i = i + 1
        }
        return written
    }
}
