package Basalt.App.Files

import Basalt.Desktop.Sdk
import Basalt.Sdk
import Basalt.Sdk.Abi
import Basalt.Sip.Common
import System.Runtime.InteropServices

/// Instance-scoped UI controller for the standalone Ring-3 Basalt Files application (`basalt.files`).
public class FilesApp {
    /// Input mode constant when no inline filename prompt is active.
    private const PromptNone uint32 = 0U

    /// Input mode constant when prompting for a new filename.
    private const PromptNewFile uint32 = 1U

    /// Input mode constant when prompting for a new directory name.
    private const PromptNewDir uint32 = 2U

    /// Directory and preview state model.
    private var _model FilesModel

    /// Active inline prompt mode (`PromptNone`, `PromptNewFile`, or `PromptNewDir`).
    private var _promptMode uint32 = PromptNone

    /// Inline filename input buffer.
    private var _promptBuf[]uint8 = [40]uint8{}

    /// Valid length of <see cref="_promptBuf"/>.
    private var _promptLen int32 = 0

    /// Reusable ASCII scratch buffer for row and header formatting.
    private var _fmt[]uint8 = [128]uint8{}

    /// Active desktop semantic color palette synchronized with `UI.COMP`.
    private var _theme BasaltDesktopTheme = BasaltDesktopTheme.FromId(0U)

    /// Initializes a new Basalt Files application controller.
    public init() {
        _model = FilesModel()
    }

    /// Runs the Files window event loop until closed or disconnected.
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
            96U,
            72U,
            winW,
            winH,
            21U,
            out optWin,
            VulkanCapsuleProtocol.WindowFlagSharedTitleBar,
            "Files"
        ) != SipServiceProtocol.RpcOk ||
            optWin == nil {
            desktop.Dispose()
            if shell != nil {
                shell.Dispose()
            }
            return 4
        }
        let win BasaltWindow = optWin
        let _ = win.SetRelation(0U, BasaltDesktopWire.ComputeAppGroupTag("basalt.files"), false)
        SyncSharedTitleBarRegion(win, scale)
        _model.Initialize(app.AppFs)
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
                    _theme = BasaltDesktopTheme.FromId(ev.ThemeId)
                    dirty = true
                } else if ev.Kind == VulkanCapsuleProtocol.CompEventResized {
                    if ev.UiScale >= 2U {
                        scale = 2U
                    } else if ev.UiScale == 1U {
                        scale = 1U
                    }
                    if ev.Width >= 200U && ev.Height >= 160U {
                        let _ = win.Resize(ev.Width, ev.Height)
                        SyncSharedTitleBarRegion(win, scale)
                        dirty = true
                    }
                } else if ev.Kind == VulkanCapsuleProtocol.CompEventPointerWheel {
                    let step = if ev.DeltaY > 0 {
                        -1
                    } else {
                        1
                    }
                    let next = _model.Scroll + step
                    if next >= 0 && next < _model.EntryCount {
                        _model.Scroll = next
                        dirty = true
                    }
                } else if ev.Kind == VulkanCapsuleProtocol.CompEventKeyDown {
                    if HandleKey(app.AppFs, shell, ev.KeyCode, ev.KeyModifiers, ev.UnicodeChar) {
                        dirty = true
                    }
                } else if ev.Kind == VulkanCapsuleProtocol.CompEventPointerDown {
                    if HandlePointerDown(app.AppFs, win, scale, ev.X, ev.Y) {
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

    /// Processes a keyboard press for navigation, file operations, clipboard copy, or inline filename entry.
    /// @param fs Optional scoped filesystem facade.
    /// @param shell Optional connected `UI.SHELL` client.
    /// @param keyCode Key code or ASCII value.
    /// @param mods Keyboard modifier bitmask.
    /// @param unicodeChar Printable ASCII character or 0.
    /// @returns True when the surface needs repaint.
    private func HandleKey(
        fs BasaltFs?,
        shell BasaltShellClient?,
        keyCode uint32,
        mods uint32,
        unicodeChar uint32
    ) bool {
        let isCtrl = (mods & InputNetworkProtocol.ModCtrl) != 0U
        if isCtrl && (keyCode == 99U || keyCode == 67U) && _promptMode == PromptNone {
            if shell != nil && _model.Selected >= 0 && _model.Selected < _model.EntryCount {
                var pLen int32 = 0
                BasaltDesktopFormat.AppendSlice(_fmt, ref pLen, _fmt.Length, _model.PathBuf, 0, _model.PathLen)
                if pLen > 1 && pLen < _fmt.Length {
                    _fmt[pLen] = 47U
                    pLen = pLen + 1
                }
                BasaltDesktopFormat.AppendSlice(
                    _fmt,
                    ref pLen,
                    _fmt.Length,
                    _model.EntryNames,
                    _model.Selected * FilesModel.NameStride,
                    _model.EntryNameLens[_model.Selected]
                )
                var seq uint32 = 0U
                if shell.SetClipboardText(_fmt, 0, pLen, out seq) == SipServiceProtocol.RpcOk {
                    _model.SetStatus("Copied path")
                    return true
                }
            }
            return false
        }
        if _promptMode != PromptNone {
            if keyCode == 0x1BU {
                _promptMode = PromptNone
                _promptLen = 0
                _model.SetStatus("Cancelled")
                return true
            }
            if keyCode == 8U || keyCode == 127U {
                if _promptLen > 0 {
                    _promptLen = _promptLen - 1
                    return true
                }
                return false
            }
            if keyCode == 10U || keyCode == 13U {
                let mode = _promptMode
                _promptMode = PromptNone
                if mode == PromptNewFile {
                    _model.CreateFile(fs, _promptBuf, _promptLen)
                } else if mode == PromptNewDir {
                    _model.CreateDirectory(fs, _promptBuf, _promptLen)
                }
                _promptLen = 0
                return true
            }
            if unicodeChar >= 33U && unicodeChar <= 126U && unicodeChar != 47U && _promptLen < _promptBuf.Length {
                _promptBuf[_promptLen] = uint8(unicodeChar)
                _promptLen = _promptLen + 1
                return true
            }
            return false
        }

        if keyCode == InputNetworkProtocol.KeyUp && _model.Selected > 0 {
            _model.Selected = _model.Selected - 1
            if _model.Selected < _model.Scroll {
                _model.Scroll = _model.Selected
            }
            _model.LoadSelectedPreview(fs)
            return true
        }
        if keyCode == InputNetworkProtocol.KeyDown && (_model.Selected + 1) < _model.EntryCount {
            _model.Selected = _model.Selected + 1
            _model.LoadSelectedPreview(fs)
            return true
        }
        if keyCode == 10U || keyCode == 13U {
            _model.OpenSelected(fs)
            return true
        }
        if keyCode == 8U || keyCode == 127U {
            _model.GoUp(fs)
            return true
        }
        if keyCode == 110U || keyCode == 78U {
            _promptMode = PromptNewFile
            _promptLen = 0
            return true
        }
        if keyCode == 109U || keyCode == 77U {
            _promptMode = PromptNewDir
            _promptLen = 0
            return true
        }
        if keyCode == 100U || keyCode == 68U || keyCode == InputNetworkProtocol.KeyDelete {
            _model.DeleteSelected(fs)
            return true
        }
        if keyCode == 114U || keyCode == 82U {
            _model.Refresh(fs)
            return true
        }
        return false
    }

    /// Registers the compact right-aligned toolbar buttons inside the shared title-bar strip.
    /// @param win Active Files window.
    /// @param s HiDPI scale factor.
    private func SyncSharedTitleBarRegion(win BasaltWindow, s uint32) void {
        let headerH = BasaltDesktopWire.TitleBarHeight(s)
        let rightInset = BasaltDesktopWire.SharedTitleBarRightInset(s, false)
        let toolbarW = 212U * s
        if win.Width <= (rightInset + toolbarW + (120U * s)) {
            let _ = win.SetSharedTitleBarRegion(0U, 0U, 0U, 0U)
            return
        }
        let tbX = win.Width - rightInset - toolbarW
        let _ = win.SetSharedTitleBarRegion(uint16(tbX), 0U, uint16(toolbarW), uint16(headerH))
    }

    /// Processes a pointer click in the toolbar or file list without unsigned underflow.
    /// @param fs Optional scoped filesystem facade.
    /// @param win Active Files window.
    /// @param s HiDPI scale factor.
    /// @param x Window-local pointer X coordinate.
    /// @param y Window-local pointer Y coordinate.
    /// @returns True when the surface needs repaint.
    private func HandlePointerDown(fs BasaltFs?, win BasaltWindow, s uint32, x uint32, y uint32) bool {
        let headerH = BasaltDesktopWire.TitleBarHeight(s)
        if y < headerH {
            let w = win.Width
            let rightInset = BasaltDesktopWire.SharedTitleBarRightInset(s, false)
            let toolbarW = 212U * s
            if w > (rightInset + toolbarW + (120U * s)) {
                let tbX = w - rightInset - toolbarW
                if x >= tbX && x < (tbX + (44U * s)) {
                    _model.GoUp(fs)
                    return true
                }
                if x >= (tbX + (48U * s)) && x < (tbX + (116U * s)) {
                    _promptMode = PromptNewFile
                    _promptLen = 0
                    return true
                }
                if x >= (tbX + (120U * s)) && x < (tbX + (182U * s)) {
                    _promptMode = PromptNewDir
                    _promptLen = 0
                    return true
                }
                if x >= (tbX + (186U * s)) && x < (tbX + toolbarW) {
                    _model.Refresh(fs)
                    return true
                }
            }
            return false
        }
        let listTop = headerH + (8U * s)
        let splitX = (win.Width * 52U) / 100U
        if y >= listTop && x < splitX {
            let row = _model.Scroll + int32((y - listTop) / (22U * s))
            if row >= 0 && row < _model.EntryCount {
                if row == _model.Selected && _model.EntryKinds[row] == 1U {
                    _model.OpenSelected(fs)
                } else {
                    _model.Selected = row
                    _model.LoadSelectedPreview(fs)
                }
                return true
            }
        }
        return false
    }

    /// Renders and presents the two-pane Files browser window.
    /// @param win Active Files window.
    /// @param s HiDPI scale factor.
    private func Render(win BasaltWindow, s uint32) void {
        let w = win.Width
        let h = win.Height
        let pad = 10U * s
        let headerH = BasaltDesktopWire.TitleBarHeight(s)
        let titleLeft = BasaltDesktopWire.SharedTitleBarLeftInset(s) + (2U * s)
        let rightInset = BasaltDesktopWire.SharedTitleBarRightInset(s, false)
        let toolbarW = 212U * s
        let footerH = 24U * s
        let bodyBot = if h > footerH {
            h - footerH
        } else {
            headerH
        }

        win.FillSolid(_theme.WindowBg)
        win.FillRect(0U, 0U, w, headerH, _theme.HeaderBg)
        win.FillRect(0U, headerH - s, w, s, _theme.Border)
        BasaltDesktopIcons.DrawGlyph(
            win,
            int32(titleLeft),
            int32(6U * s),
            14U * s,
            BasaltGlyphKind.Storage,
            _theme.AccentCopper
        )
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(titleLeft + (18U * s)),
            int32(8U * s),
            _model.PathBuf,
            0,
            _model.PathLen,
            _theme.AccentCopper,
            s
        )
        if w > (rightInset + toolbarW + (120U * s)) {
            let tbX = w - rightInset - toolbarW
            BasaltDesktopIcons.DrawGlyph(
                win,
                int32(tbX),
                int32(6U * s),
                13U * s,
                BasaltGlyphKind.Back,
                _theme.TextMuted
            )
            BasaltDesktopCanvas.DrawTextAa(win, int32(tbX + (16U * s)), int32(8U * s), "Up", _theme.TextMuted, s)
            BasaltDesktopIcons.DrawGlyph(
                win,
                int32(tbX + (48U * s)),
                int32(6U * s),
                13U * s,
                BasaltGlyphKind.Plus,
                _theme.TextMuted
            )
            BasaltDesktopCanvas.DrawTextAa(win, int32(tbX + (64U * s)), int32(8U * s), "File", _theme.TextMuted, s)
            BasaltDesktopIcons.DrawGlyph(
                win,
                int32(tbX + (120U * s)),
                int32(6U * s),
                13U * s,
                BasaltGlyphKind.Folder,
                _theme.AccentCopper
            )
            BasaltDesktopCanvas.DrawTextAa(win, int32(tbX + (136U * s)), int32(8U * s), "Dir", _theme.TextMuted, s)
            BasaltDesktopIcons.DrawGlyph(
                win,
                int32(tbX + (192U * s)),
                int32(6U * s),
                13U * s,
                BasaltGlyphKind.Refresh,
                _theme.TextMuted
            )
        }

        let splitX = (w * 52U) / 100U
        win.FillRect(
            splitX,
            headerH,
            s,
            if bodyBot > headerH {
                bodyBot - headerH
            } else {
                0U
            },
            _theme.Border
        )

        let listTop = headerH + (8U * s)
        let rowH = 22U * s
        let maxRows = if bodyBot > listTop {
            int32((bodyBot - listTop) / rowH)
        } else {
            1
        }
        if _model.Selected >= (_model.Scroll + maxRows) {
            _model.Scroll = (_model.Selected - maxRows) + 1
        }

        var drawn int32 = 0
        var r = _model.Scroll
        while r < _model.EntryCount && drawn < maxRows {
            let ry = listTop + (uint32(drawn) * rowH)
            if (ry + rowH) > bodyBot {
                break
            }
            if r == _model.Selected {
                let selW = if splitX > (pad + (6U * s)) {
                    splitX - pad - (6U * s)
                } else {
                    10U * s
                }
                win.FillRect(pad - (4U * s), ry, selW, 20U * s, _theme.SelectedBg)
            }
            let isDir = _model.EntryKinds[r] == 1U
            BasaltDesktopIcons.DrawGlyph(
                win,
                int32(pad),
                int32(ry + (3U * s)),
                14U * s,
                if isDir {
                    BasaltGlyphKind.Folder
                } else {
                    BasaltGlyphKind.File
                },
                if isDir {
                    _theme.AccentCopper
                } else {
                    _theme.TextMuted
                }
            )
            var len int32 = 0
            BasaltDesktopFormat.AppendSlice(
                _fmt,
                ref len,
                _fmt.Length,
                _model.EntryNames,
                r * FilesModel.NameStride,
                _model.EntryNameLens[r]
            )
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(pad + (20U * s)),
                int32(ry + (6U * s)),
                _fmt,
                0,
                len,
                if isDir {
                    _theme.AccentCopper
                } else {
                    _theme.TextPrimary
                },
                s
            )
            r = r + 1
            drawn = drawn + 1
        }
        if _model.EntryCount == 0 {
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(pad),
                int32(listTop + (4U * s)),
                "Empty folder (scoped /apps/basalt.files)",
                _theme.TextMuted,
                s
            )
        }

        RenderPreviewPane(win, splitX + (10U * s), listTop, bodyBot, s)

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
        if _promptMode != PromptNone {
            var pLen int32 = 0
            BasaltDesktopFormat.AppendLiteral(
                _fmt,
                ref pLen,
                _fmt.Length,
                if _promptMode == PromptNewFile {
                    "New file: "
                } else {
                    "New folder: "
                }
            )
            BasaltDesktopFormat.AppendSlice(_fmt, ref pLen, _fmt.Length, _promptBuf, 0, _promptLen)
            BasaltDesktopFormat.AppendChar(_fmt, ref pLen, _fmt.Length, 95U)
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(pad),
                int32(bodyBot + (6U * s)),
                _fmt,
                0,
                pLen,
                _theme.AccentCopper,
                s
            )
        } else {
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(pad),
                int32(bodyBot + (6U * s)),
                _model.StatusBuf,
                0,
                _model.StatusLen,
                _theme.TextMuted,
                s
            )
        }

        let _ = win.Present(VulkanCapsuleProtocol.PresentFlagMirrorGop | VulkanCapsuleProtocol.PresentFlagSkipHash)
    }

    /// Renders the right-hand file preview and metadata pane.
    /// @param win Active Files window.
    /// @param leftX Pane left X coordinate.
    /// @param topY Pane top Y coordinate.
    /// @param botY Pane bottom Y coordinate.
    /// @param s HiDPI scale factor.
    private func RenderPreviewPane(win BasaltWindow, leftX uint32, topY uint32, botY uint32, s uint32) void {
        if leftX >= win.Width || _model.Selected < 0 || _model.Selected >= _model.EntryCount {
            return
        }
        let sel = _model.Selected
        var hdrLen int32 = 0
        BasaltDesktopFormat.AppendSlice(
            _fmt,
            ref hdrLen,
            _fmt.Length,
            _model.EntryNames,
            sel * FilesModel.NameStride,
            _model.EntryNameLens[sel]
        )
        BasaltDesktopCanvas.DrawTextAa(win, int32(leftX), int32(topY), _fmt, 0, hdrLen, _theme.AccentCopper, s)

        var metaLen int32 = 0
        if _model.EntryKinds[sel] == 1U {
            BasaltDesktopFormat.AppendLiteral(_fmt, ref metaLen, _fmt.Length, "Directory (Enter to open)")
        } else {
            BasaltDesktopFormat.AppendU64(_fmt, ref metaLen, _fmt.Length, _model.EntrySizes[sel])
            BasaltDesktopFormat.AppendLiteral(_fmt, ref metaLen, _fmt.Length, " bytes  [D] Delete")
        }
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(leftX),
            int32(topY + (18U * s)),
            _fmt,
            0,
            metaLen,
            _theme.TextMuted,
            s
        )
        if _model.EntryKinds[sel] != 2U {
            return
        }
        if _model.PreviewLen == 0 {
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(leftX),
                int32(topY + (40U * s)),
                "(empty file)",
                _theme.TextMuted,
                s
            )
            return
        }
        if _model.PreviewIsBinary {
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(leftX),
                int32(topY + (40U * s)),
                "(binary file)",
                _theme.TextMuted,
                s
            )
            return
        }
        let availPx = if win.Width > (leftX + (8U * s)) {
            win.Width - leftX - (8U * s)
        } else {
            6U * s
        }
        let maxChars = int32(availPx / (6U * s))
        let effChars = if maxChars < 1 {
            1
        } else if maxChars > 64 {
            64
        } else {
            maxChars
        }
        let lineH = 14U * s
        var py = topY + (40U * s)
        var pos int32 = 0
        while pos < _model.PreviewLen && (py + lineH) <= botY {
            var lineLen int32 = 0
            while pos < _model.PreviewLen && lineLen < effChars {
                let ch = _model.PreviewBuf[pos]
                pos = pos + 1
                if ch == 10U {
                    break
                }
                if ch == 13U {
                    continue
                }
                _fmt[lineLen] = if ch >= 32U && ch <= 126U {
                    ch
                } else {
                    32U
                }
                lineLen = lineLen + 1
            }
            if lineLen > 0 {
                BasaltDesktopCanvas.DrawTextAa(win, int32(leftX), int32(py), _fmt, 0, lineLen, _theme.TextPrimary, s)
            }
            py = py + lineH
        }
    }
}

/// Standalone Ring-3 graphical file browser entry point (`basalt.files`).
public shared class FilesProgram {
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
        let ui = FilesApp()
        let exitCode = ui.Run(app)
        app.Exit(exitCode)
        app.Dispose()
    }
}
