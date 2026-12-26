package Basalt.Sip.Shell

import Basalt.Desktop.Sdk
import Basalt.Sdk
import Basalt.Sip.Common

/// Renders the Start overlay (Pinned grid, alphabetical All Apps with full A-Z rail and live search, real Quick Settings, Notifications) and the single translucent toast surface.
public class StartPanelView {
    /// View mode showing pinned apps.
    public const ModePinned uint32 = 0U

    /// View mode showing the alphabetical All Apps list, full A-Z rail, and search input.
    public const ModeAllApps uint32 = 1U

    /// View mode showing live Quick Settings controls (display brightness, network, DND, toast duration, theme, Settings).
    public const ModeQuickSettings uint32 = 2U

    /// View mode showing notification history.
    public const ModeNotifications uint32 = 3U

    /// Active Start overlay window, or nil when closed.
    public var StartWindow BasaltWindow? = nil

    /// Single temporary toast notification window, or nil when hidden.
    public var ToastWindow BasaltWindow? = nil

    /// Current Start panel mode (`ModePinned`..`ModeNotifications`).
    public var ActiveMode uint32 = ModePinned

    /// True while the inline Power confirmation strip is expanded in the footer.
    private var _powerConfirmOpen bool = false

    /// Active opened Start app folder identifier (`1..MaxFolders`), or `0` when showing top-level Pinned.
    private var _openFolderId uint32 = 0U

    /// True while inline folder name editing is active inside an open Start folder.
    private var _renamingFolder bool = false

    /// Inline folder rename ASCII edit buffer.
    private var _folderNameBuf[]uint8 = [16]uint8{}

    /// Valid byte length inside <see cref="_folderNameBuf"/>.
    private var _folderNameLen int32 = 0

    /// Shared shell theme palette reference.
    private var _theme ShellTheme

    /// Shared catalog state reference.
    private var _catalog ShellCatalogState

    /// Shared session placement store reference.
    private var _placements SessionPlacementStore

    /// Current ASCII search query active inside `ModeAllApps`.
    private var _searchBuf[]uint8 = [48]uint8{}

    /// Valid byte length of <see cref="_searchBuf"/>.
    private var _searchLen int32 = 0

    /// Dynamically growable filtered and sorted catalog app indices displayed in `ModeAllApps`.
    private var _sortedApps[]int32 = [32]int32{}

    /// Valid count in <see cref="_sortedApps"/>.
    private var _sortedCount int32 = 0

    /// Scroll row offset inside `ModeAllApps`.
    private var _allScroll int32 = 0

    /// Selected row index inside `ModeAllApps` for keyboard launch.
    private var _allSelected int32 = 0

    /// Cached desktop width in pixels.
    private var _deskW uint32 = 1024U

    /// Cached desktop height in pixels.
    private var _deskH uint32 = 768U

    /// Cached integer HiDPI scale factor.
    private var _scale uint32 = 1U

    /// Reusable ASCII scratch buffer for headers, dates, and labels.
    private var _fmt[]uint8 = [128]uint8{}

    /// Initializes a new Start panel view bound to shell theme, catalog, and placement state.
    /// @param theme Active <see cref="ShellTheme"/> instance.
    /// @param catalog Active <see cref="ShellCatalogState"/> instance.
    /// @param placements Active <see cref="SessionPlacementStore"/> instance.
    public init(theme ShellTheme, catalog ShellCatalogState, placements SessionPlacementStore) {
        _theme = theme
        _catalog = catalog
        _placements = placements
    }

    /// Opens the Start overlay at <paramref name="mode"/> and acquires compositor keyboard focus for live typing.
    /// @param desktop Connected `UI.COMP` desktop session.
    /// @param control Connected privileged `UI.COMP` shell control session.
    /// @param deskW Desktop width in pixels.
    /// @param deskH Desktop height in pixels.
    /// @param scale Integer HiDPI scale factor.
    /// @param mode Initial Start view mode.
    /// @param edgeBarH Pixel height of the Open Edge bar below Start.
    /// @returns True when open.
    public func Open(
        desktop BasaltDesktopSession,
        control BasaltShellControlSession,
        deskW uint32,
        deskH uint32,
        scale uint32,
        mode uint32,
        edgeBarH uint32
    ) bool {
        _deskW = deskW
        _deskH = deskH
        _scale = if scale >= 2U {
            2U
        } else {
            1U
        }
        ActiveMode = mode
        _powerConfirmOpen = false
        _openFolderId = 0U
        _renamingFolder = false
        _folderNameLen = 0
        _searchLen = 0
        _allScroll = 0
        _allSelected = 0
        if mode == ModeNotifications {
            _catalog.NotifUnread = 0
        }
        RebuildAllAppsList()
        if StartWindow == nil {
            let maxW = if deskW > (16U * _scale) {
                deskW - (16U * _scale)
            } else {
                deskW
            }
            let maxH = if deskH > (edgeBarH + (20U * _scale)) {
                deskH - edgeBarH - (20U * _scale)
            } else {
                deskH
            }
            let winW = if (440U * _scale) < maxW {
                440U * _scale
            } else {
                maxW
            }
            let winH = if (430U * _scale) < maxH {
                430U * _scale
            } else {
                maxH
            }
            let winY = if deskH > (edgeBarH + winH + (12U * _scale)) {
                deskH - edgeBarH - winH - (12U * _scale)
            } else {
                4U * _scale
            }
            var win BasaltWindow? = nil
            if desktop.CreateWindow(
                6U * _scale,
                winY,
                winW,
                winH,
                94U,
                out win,
                VulkanCapsuleProtocol.WindowFlagChromeless | VulkanCapsuleProtocol.WindowFlagShellOverlay,
                "START.MENU"
            ) != SipServiceProtocol.RpcOk ||
                win == nil {
                return false
            }
            StartWindow = win
        }
        let activeWin BasaltWindow? = StartWindow
        if activeWin != nil {
            let _ = control.FocusWindow(activeWin.WindowId)
        }
        Render()
        return true
    }

    /// Closes the Start overlay window.
    public func Close() void {
        _powerConfirmOpen = false
        _openFolderId = 0U
        _renamingFolder = false
        _folderNameLen = 0
        let win BasaltWindow? = StartWindow
        if win != nil {
            win.Dispose()
            StartWindow = nil
        }
    }

    /// Closes the temporary toast window if open.
    public func CloseToast() void {
        let old BasaltWindow? = ToastWindow
        if old != nil {
            old.Dispose()
            ToastWindow = nil
        }
    }

    /// Updates or dismisses the single temporary toast notification window.
    /// @param desktop Connected `UI.COMP` desktop session.
    /// @param deskW Desktop width in pixels.
    /// @param deskH Desktop height in pixels.
    /// @param scale Integer HiDPI scale factor.
    public func SyncToast(desktop BasaltDesktopSession, deskW uint32, deskH uint32, scale uint32) void {
        _deskW = deskW
        _deskH = deskH
        _scale = if scale >= 2U {
            2U
        } else {
            1U
        }
        if !_catalog.ToastVisible {
            CloseToast()
            return
        }
        let s = _scale
        if ToastWindow == nil {
            let halfW = if deskW >= 2U {
                deskW / 2U
            } else {
                deskW
            }
            let tw = if (300U * s) < halfW {
                300U * s
            } else {
                halfW
            }
            let th = 42U * s
            let tx = if deskW > (tw + (12U * s)) {
                deskW - tw - (12U * s)
            } else {
                0U
            }
            let ty = 12U * s
            var win BasaltWindow? = nil
            if desktop.CreateWindow(
                tx,
                ty,
                tw,
                th,
                98U,
                out win,
                VulkanCapsuleProtocol.WindowFlagChromeless |
                VulkanCapsuleProtocol.WindowFlagShellOverlay |
                VulkanCapsuleProtocol.WindowFlagTransparent,
                "TOAST"
            ) != SipServiceProtocol.RpcOk ||
                win == nil {
                return
            }
            ToastWindow = win
        }
        let toast BasaltWindow? = ToastWindow
        if toast != nil {
            let slot = _catalog.ToastSlot
            toast.FillSolid(0x00000000U)
            BasaltDesktopCanvas.FillRoundedRect(
                toast,
                0,
                0,
                toast.Width,
                toast.Height,
                6U * s,
                s,
                _theme.PanelBg(),
                _theme.AccentCopper()
            )
            BasaltDesktopCanvas.DrawTextAa(
                toast,
                int32(12U * s),
                int32(14U * s),
                _catalog.NotifTexts,
                slot * ShellCatalogState.NotifTextStride,
                _catalog.NotifLens[slot],
                _theme.TextPrimary(),
                s
            )
            let _ = toast.Present(
                VulkanCapsuleProtocol.PresentFlagMirrorGop | VulkanCapsuleProtocol.PresentFlagSkipHash
            )
        }
    }

    /// Handles a left click inside the Start overlay.
    /// @param control Connected privileged `UI.COMP` shell control session.
    /// @param dir Connected `SUP.DIR` session.
    /// @param relX Window-local pointer X coordinate.
    /// @param relY Window-local pointer Y coordinate.
    /// @param openWorkspaces Receives true when Workspaces was clicked in the footer.
    /// @param closeStart Receives true when Start should dismiss after an action.
    /// @param themeChanged Receives true when Quick Settings changed the theme.
    /// @returns True when state changed.
    public func HandleClick(
        control BasaltShellControlSession,
        dir ServiceSession,
        relX uint32,
        relY uint32,
        out openWorkspaces bool,
        out closeStart bool,
        out themeChanged bool
    ) bool {
        openWorkspaces = false
        closeStart = false
        themeChanged = false
        let win BasaltWindow? = StartWindow
        if win == nil {
            return false
        }
        let s = _scale
        let w = win.Width
        let h = win.Height
        let headerH = 40U * s
        let footerH = 38U * s

        if relY < headerH {
            _powerConfirmOpen = false
            _renamingFolder = false
            if w > (96U * s) && relX >= (w - (96U * s)) {
                ActiveMode = if ActiveMode == ModeNotifications {
                    ModePinned
                } else {
                    ModeNotifications
                }
                _openFolderId = 0U
                if ActiveMode == ModeNotifications {
                    _catalog.NotifUnread = 0
                }
                Render()
                return true
            }
            return false
        }

        if h > footerH && relY >= (h - footerH) {
            if _powerConfirmOpen {
                let segW = w / 3U
                if relX < segW {
                    _placements.SaveCleanSession()
                    let _ = BasaltSystemDirectory.RequestPower(dir, false)
                    _powerConfirmOpen = false
                    closeStart = true
                    return true
                }
                if relX < (segW * 2U) {
                    _placements.SaveCleanSession()
                    let _ = BasaltSystemDirectory.RequestPower(dir, true)
                    _powerConfirmOpen = false
                    closeStart = true
                    return true
                }
                _powerConfirmOpen = false
                Render()
                return true
            }
            if relX < (124U * s) {
                _renamingFolder = false
                ActiveMode = if ActiveMode == ModeQuickSettings {
                    ModePinned
                } else {
                    ModeQuickSettings
                }
                _openFolderId = 0U
                if ActiveMode == ModeQuickSettings {
                    let _ = _catalog.RefreshNetworkStatus(dir)
                }
                Render()
                return true
            }
            if w > (86U * s) && relX >= (w - (86U * s)) {
                _powerConfirmOpen = true
                Render()
                return true
            }
            if w > (192U * s) && relX >= (w - (192U * s)) {
                openWorkspaces = true
                closeStart = true
                return true
            }
            return false
        }

        if _powerConfirmOpen {
            _powerConfirmOpen = false
            Render()
            return true
        }

        let bodyY = relY - headerH
        if ActiveMode == ModePinned {
            return HandlePinnedClick(dir, relX, bodyY, w, out closeStart)
        }
        if ActiveMode == ModeAllApps {
            return HandleAllAppsClick(dir, relX, bodyY, w, out closeStart)
        }
        if ActiveMode == ModeQuickSettings {
            return HandleQuickSettingsClick(control, dir, relX, bodyY, w, out closeStart, out themeChanged)
        }
        if ActiveMode == ModeNotifications {
            return HandleNotificationClick(control, relX, bodyY, w, out closeStart)
        }
        return false
    }

    /// Handles pointer wheel scrolling inside `ModeAllApps`.
    /// @param deltaY Signed vertical scroll delta.
    /// @returns True when scroll offset changed.
    public func HandleWheel(deltaY int32) bool {
        if StartWindow == nil || ActiveMode != ModeAllApps {
            return false
        }
        let step = if deltaY > 0 {
            -1
        } else {
            1
        }
        let next = _allScroll + step
        if next >= 0 && next < _sortedCount {
            _allScroll = next
            Render()
            return true
        }
        return false
    }

    /// Handles keyboard input inside Start (`Escape` closes Start, typing in Pinned jumps to All Apps search, Enter launches).
    /// @param dir Connected `SUP.DIR` session.
    /// @param keyCode ASCII key code or `InputNetworkProtocol.Key*`.
    /// @param unicodeChar Printable ASCII character or 0.
    /// @param closeStart Receives true when Start should close.
    /// @returns True when handled.
    public func HandleKey(dir ServiceSession, keyCode uint32, unicodeChar uint32, out closeStart bool) bool {
        closeStart = false
        if StartWindow == nil {
            return false
        }
        if keyCode == 0x1BU {
            if _powerConfirmOpen {
                _powerConfirmOpen = false
                Render()
                return true
            }
            if _renamingFolder {
                _renamingFolder = false
                Render()
                return true
            }
            if ActiveMode == ModePinned && _openFolderId != 0U {
                _openFolderId = 0U
                Render()
                return true
            }
            closeStart = true
            return true
        }
        if ActiveMode == ModePinned && _openFolderId != 0U {
            if _renamingFolder {
                if keyCode == 8U || keyCode == 127U {
                    if _folderNameLen > 0 {
                        _folderNameLen = _folderNameLen - 1
                        Render()
                    }
                    return true
                }
                if keyCode == 10U || keyCode == 13U {
                    if _folderNameLen > 0 {
                        _catalog.RenameFolder(_openFolderId, _folderNameBuf, _folderNameLen)
                    }
                    _renamingFolder = false
                    Render()
                    return true
                }
                if unicodeChar >= 32U && unicodeChar <= 126U && unicodeChar != 58U {
                    if _folderNameLen < _folderNameBuf.Length {
                        _folderNameBuf[_folderNameLen] = uint8(unicodeChar)
                        _folderNameLen = _folderNameLen + 1
                        Render()
                    }
                    return true
                }
                return true
            }
            if keyCode == 114U || keyCode == 82U {
                BeginRenameOpenFolder()
                Render()
                return true
            }
            return true
        }
        if ActiveMode == ModePinned && unicodeChar >= 33U && unicodeChar <= 126U {
            ActiveMode = ModeAllApps
            _searchBuf[0] = uint8(unicodeChar)
            _searchLen = 1
            _allScroll = 0
            _allSelected = 0
            RebuildAllAppsList()
            Render()
            return true
        }
        if ActiveMode == ModeAllApps {
            if keyCode == 8U || keyCode == 127U {
                if _searchLen > 0 {
                    _searchLen = _searchLen - 1
                    _allScroll = 0
                    _allSelected = 0
                    RebuildAllAppsList()
                    Render()
                }
                return true
            }
            if keyCode == InputNetworkProtocol.KeyUp {
                if _allSelected > 0 {
                    _allSelected = _allSelected - 1
                    if _allSelected < _allScroll {
                        _allScroll = _allSelected
                    }
                    Render()
                }
                return true
            }
            if keyCode == InputNetworkProtocol.KeyDown {
                if (_allSelected + 1) < _sortedCount {
                    _allSelected = _allSelected + 1
                    Render()
                }
                return true
            }
            if (keyCode == 10U || keyCode == 13U) && _allSelected >= 0 && _allSelected < _sortedCount {
                let _ = _catalog.LaunchApp(dir, _sortedApps[_allSelected])
                closeStart = true
                return true
            }
            if unicodeChar >= 32U && unicodeChar <= 126U && _searchLen < _searchBuf.Length {
                _searchBuf[_searchLen] = uint8(unicodeChar)
                _searchLen = _searchLen + 1
                _allScroll = 0
                _allSelected = 0
                RebuildAllAppsList()
                Render()
                return true
            }
        }
        return false
    }

    /// Rebuilds the alphabetically sorted and search-filtered catalog app list, growing <see cref="_sortedApps"/> dynamically.
    public func RebuildAllAppsList() void {
        if _catalog.AppCount > _sortedApps.Length {
            let next = [_catalog.AppCount]int32{}
            let old = _sortedApps
            _sortedApps = next
            SipHeap.Release(old)
        }
        _sortedCount = 0
        var pass int32 = 0
        while pass < 2 {
            var i int32 = 0
            while i < _catalog.AppCount && _sortedCount < _sortedApps.Length {
                let lblOff = i * ShellCatalogState.AppLabelStride
                let lblLen = _catalog.AppLabelLens[i]
                var include = false
                if _searchLen == 0 {
                    include = pass == 0
                } else {
                    let isPrefix = BasaltDesktopFormat.SliceStartsWithIgnoreCase(
                        _catalog.AppLabels,
                        lblOff,
                        lblLen,
                        _searchBuf,
                        0,
                        _searchLen
                    )
                    let labelContains = BasaltDesktopFormat.SliceContainsIgnoreCase(
                        _catalog.AppLabels,
                        lblOff,
                        lblLen,
                        _searchBuf,
                        _searchLen
                    )
                    let idContains = BasaltDesktopFormat.SliceContainsIgnoreCase(
                        _catalog.AppIds,
                        i * ShellCatalogState.AppIdStride,
                        _catalog.AppIdLens[i],
                        _searchBuf,
                        _searchLen
                    )
                    let isContains = labelContains || idContains
                    include = if pass == 0 {
                        isPrefix
                    } else {
                        !isPrefix && isContains
                    }
                }
                if include {
                    _sortedApps[_sortedCount] = i
                    _sortedCount = _sortedCount + 1
                }
                i = i + 1
            }
            pass = pass + 1
        }
        if _searchLen == 0 {
            var a int32 = 0
            while a < _sortedCount {
                var b = a + 1
                while b < _sortedCount {
                    if CompareAppLabels(_sortedApps[b], _sortedApps[a]) < 0 {
                        let tmp = _sortedApps[a]
                        _sortedApps[a] = _sortedApps[b]
                        _sortedApps[b] = tmp
                    }
                    b = b + 1
                }
                a = a + 1
            }
        }
        if _allScroll >= _sortedCount {
            _allScroll = 0
        }
        if _allSelected >= _sortedCount {
            _allSelected = 0
        }
    }

    /// Renders and presents the Start overlay surface.
    public func Render() void {
        let win BasaltWindow? = StartWindow
        if win == nil {
            return
        }
        let s = _scale
        let w = win.Width
        let h = win.Height
        let headerH = 40U * s
        let footerH = 38U * s

        win.FillSolid(_theme.PanelBg())
        BasaltDesktopCanvas.FillRoundedRect(win, 0, 0, w, h, 6U * s, s, _theme.PanelBg(), _theme.Border())

        var clockLen int32 = 0
        let nowUtc = BasaltClock.NowUtcSeconds()
        if nowUtc > 0UL {
            BasaltDesktopFormat.AppendUtcDateTime(nowUtc, _fmt, ref clockLen, _fmt.Length, false)
        } else {
            BasaltDesktopFormat.AppendLiteral(_fmt, ref clockLen, _fmt.Length, "UTC --:--")
        }
        BasaltDesktopCanvas.DrawTextAa(win, int32(14U * s), int32(14U * s), _fmt, 0, clockLen, _theme.TextPrimary(), s)

        var nLen int32 = 0
        BasaltDesktopFormat.AppendU32(_fmt, ref nLen, _fmt.Length, uint32(_catalog.NotifUnread))
        if w > (96U * s) {
            BasaltDesktopCanvas.FillRoundedRect(
                win,
                int32(w - (76U * s)),
                int32(8U * s),
                62U * s,
                24U * s,
                4U * s,
                s,
                if ActiveMode == ModeNotifications {
                    _theme.HoverBg()
                } else {
                    _theme.CardBg()
                },
                _theme.Border()
            )
            BasaltDesktopIcons.DrawGlyph(
                win,
                int32(w - (66U * s)),
                int32(13U * s),
                14U * s,
                BasaltGlyphKind.Bell,
                if _catalog.NotifUnread > 0 {
                    _theme.AccentCopper()
                } else {
                    _theme.TextPrimary()
                }
            )
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(w - (46U * s)),
                int32(14U * s),
                _fmt,
                0,
                nLen,
                _theme.TextPrimary(),
                s
            )
        }
        win.FillRect(0U, headerH - s, w, s, _theme.Border())

        let bodyBot = if h > footerH {
            h - footerH
        } else {
            headerH
        }
        if ActiveMode == ModePinned {
            RenderPinnedBody(win, headerH, bodyBot, s)
        } else if ActiveMode == ModeAllApps {
            RenderAllAppsBody(win, headerH, bodyBot, s)
        } else if ActiveMode == ModeQuickSettings {
            RenderQuickSettingsBody(win, headerH, bodyBot, s)
        } else {
            RenderNotificationsBody(win, headerH, bodyBot, s)
        }

        let fy = bodyBot
        win.FillRect(0U, fy, w, s, _theme.Border())
        if _powerConfirmOpen {
            let segW = w / 3U
            BasaltDesktopIcons.DrawGlyph(
                win,
                int32(14U * s),
                int32(fy + (11U * s)),
                14U * s,
                BasaltGlyphKind.Power,
                ShellTheme.StatusAlert
            )
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(34U * s),
                int32(fy + (13U * s)),
                "Shut down",
                ShellTheme.StatusAlert,
                s
            )
            BasaltDesktopIcons.DrawGlyph(
                win,
                int32(segW + (14U * s)),
                int32(fy + (11U * s)),
                14U * s,
                BasaltGlyphKind.Restart,
                _theme.AccentCopper()
            )
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(segW + (34U * s)),
                int32(fy + (13U * s)),
                "Reboot",
                _theme.TextPrimary(),
                s
            )
            BasaltDesktopIcons.DrawGlyph(
                win,
                int32((segW * 2U) + (14U * s)),
                int32(fy + (11U * s)),
                14U * s,
                BasaltGlyphKind.Close,
                _theme.TextMuted()
            )
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32((segW * 2U) + (34U * s)),
                int32(fy + (13U * s)),
                "Cancel",
                _theme.TextMuted(),
                s
            )
        } else {
            let quickCol = if ActiveMode == ModeQuickSettings {
                _theme.AccentCopper()
            } else {
                _theme.TextPrimary()
            }
            BasaltDesktopIcons.DrawGlyph(
                win,
                int32(14U * s),
                int32(fy + (11U * s)),
                14U * s,
                BasaltGlyphKind.Sliders,
                quickCol
            )
            BasaltDesktopCanvas.DrawTextAa(win, int32(34U * s), int32(fy + (13U * s)), "Quick", quickCol, s)
            if w > (192U * s) {
                BasaltDesktopIcons.DrawGlyph(
                    win,
                    int32(w - (184U * s)),
                    int32(fy + (11U * s)),
                    14U * s,
                    BasaltGlyphKind.Workspaces,
                    _theme.TextPrimary()
                )
                BasaltDesktopCanvas.DrawTextAa(
                    win,
                    int32(w - (164U * s)),
                    int32(fy + (13U * s)),
                    "Workspaces",
                    _theme.TextPrimary(),
                    s
                )
            }
            if w > (86U * s) {
                BasaltDesktopIcons.DrawGlyph(
                    win,
                    int32(w - (76U * s)),
                    int32(fy + (11U * s)),
                    14U * s,
                    BasaltGlyphKind.Power,
                    ShellTheme.StatusAlert
                )
                BasaltDesktopCanvas.DrawTextAa(
                    win,
                    int32(w - (56U * s)),
                    int32(fy + (13U * s)),
                    "Power",
                    ShellTheme.StatusAlert,
                    s
                )
            }
        }
        let _ = win.Present(VulkanCapsuleProtocol.PresentFlagMirrorGop | VulkanCapsuleProtocol.PresentFlagSkipHash)
    }

    /// Renders the Pinned grid body.
    /// @param win Start overlay window.
    /// @param topY Body top Y coordinate.
    /// @param botY Body bottom Y coordinate.
    /// Renders the Pinned grid (app folders with 2x2 mini-icon previews plus ungrouped pinned apps) or an opened folder dialog.
    /// @param win Start overlay window.
    /// @param topY Body top Y coordinate.
    /// @param botY Body bottom Y coordinate.
    /// @param s HiDPI scale factor.
    private func RenderPinnedBody(win BasaltWindow, topY uint32, botY uint32, s uint32) void {
        if _openFolderId != 0U {
            RenderOpenFolderBody(win, topY, botY, s)
            return
        }
        let w = win.Width
        BasaltDesktopCanvas.DrawTextAa(win, int32(14U * s), int32(topY + (10U * s)), "Pinned", _theme.TextPrimary(), s)
        if _catalog.CountActiveFolders() < ShellCatalogState.MaxFolders && w > (184U * s) {
            let btnX = w - (170U * s)
            BasaltDesktopCanvas.FillRoundedRect(
                win,
                int32(btnX),
                int32(topY + (5U * s)),
                78U * s,
                22U * s,
                4U * s,
                s,
                _theme.CardBg(),
                _theme.Border()
            )
            BasaltDesktopIcons.DrawGlyph(
                win,
                int32(btnX + (7U * s)),
                int32(topY + (10U * s)),
                12U * s,
                BasaltGlyphKind.Plus,
                _theme.AccentCopper()
            )
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(btnX + (23U * s)),
                int32(topY + (12U * s)),
                "Folder",
                _theme.TextPrimary(),
                s
            )
        }
        if w > (84U * s) {
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(w - (78U * s)),
                int32(topY + (10U * s)),
                "All apps >",
                _theme.AccentCopper(),
                s
            )
        }
        let cols = 4
        let innerW = if w > (28U * s) {
            w - (28U * s)
        } else {
            w
        }
        let cellW = innerW / uint32(cols)
        let cellH = 68U * s
        let iconSz = 32U * s
        var placed int32 = 0
        var f int32 = 0
        while f < ShellCatalogState.MaxFolders && placed < 16 {
            if _catalog.FolderActive[f] != 0U {
                let fid = uint32(f + 1)
                let col = placed % cols
                let row = placed / cols
                let cx = (14U * s) + (uint32(col) * cellW)
                let cy = topY + (34U * s) + (uint32(row) * cellH)
                if (cy + cellH) > botY {
                    break
                }
                BasaltDesktopCanvas.FillRoundedRect(
                    win,
                    int32(cx + (4U * s)),
                    int32(cy + (4U * s)),
                    cellW - (8U * s),
                    cellH - (8U * s),
                    6U * s,
                    s,
                    _theme.CardBg(),
                    _theme.Border()
                )
                let frameSz = 34U * s
                let frameX = cx + ((cellW - frameSz) / 2U)
                let frameY = cy + (9U * s)
                BasaltDesktopCanvas.FillRoundedRect(
                    win,
                    int32(frameX),
                    int32(frameY),
                    frameSz,
                    frameSz,
                    6U * s,
                    s,
                    _theme.HoverBg(),
                    _theme.Border()
                )
                let memberCount = _catalog.CountAppsInFolder(fid)
                if memberCount == 0 {
                    BasaltDesktopIcons.DrawGlyph(
                        win,
                        int32(frameX + (7U * s)),
                        int32(frameY + (7U * s)),
                        20U * s,
                        BasaltGlyphKind.Folder,
                        _theme.AccentCopper()
                    )
                } else {
                    var mini int32 = 0
                    var ai int32 = 0
                    while ai < _catalog.AppCount && mini < 4 {
                        if _catalog.AppPinned[ai] != 0U && _catalog.AppFolder[ai] == fid {
                            let mc = uint32(mini % 2)
                            let mr = uint32(mini / 2)
                            let iconKind = BasaltDesktopIcons.ResolveAppIcon(
                                _catalog.AppIds,
                                ai * ShellCatalogState.AppIdStride,
                                _catalog.AppIdLens[ai]
                            )
                            BasaltDesktopIcons.DrawAppIcon(
                                win,
                                int32(frameX + (3U * s) + (mc * (15U * s))),
                                int32(frameY + (3U * s) + (mr * (15U * s))),
                                13U * s,
                                iconKind
                            )
                            mini = mini + 1
                        }
                        ai = ai + 1
                    }
                }
                let fLen = _catalog.FolderNameLens[f]
                let fLblW = BasaltDesktopCanvas.MeasureTextWidth(
                    _catalog.FolderNames,
                    f * ShellCatalogState.FolderNameStride,
                    fLen,
                    s
                )
                let fLblX = if cellW > fLblW {
                    cx + ((cellW - fLblW) / 2U)
                } else {
                    cx + (6U * s)
                }
                BasaltDesktopCanvas.DrawTextAa(
                    win,
                    int32(fLblX),
                    int32(cy + (47U * s)),
                    _catalog.FolderNames,
                    f * ShellCatalogState.FolderNameStride,
                    fLen,
                    _theme.TextPrimary(),
                    s
                )
                placed = placed + 1
            }
            f = f + 1
        }
        var i int32 = 0
        while i < _catalog.AppCount && placed < 16 {
            if _catalog.AppPinned[i] != 0U && _catalog.AppFolder[i] == 0U {
                let col = placed % cols
                let row = placed / cols
                let cx = (14U * s) + (uint32(col) * cellW)
                let cy = topY + (34U * s) + (uint32(row) * cellH)
                if (cy + cellH) > botY {
                    break
                }
                BasaltDesktopCanvas.FillRoundedRect(
                    win,
                    int32(cx + (4U * s)),
                    int32(cy + (4U * s)),
                    cellW - (8U * s),
                    cellH - (8U * s),
                    6U * s,
                    s,
                    _theme.CardBg(),
                    _theme.Border()
                )
                let iconKind = BasaltDesktopIcons.ResolveAppIcon(
                    _catalog.AppIds,
                    i * ShellCatalogState.AppIdStride,
                    _catalog.AppIdLens[i]
                )
                BasaltDesktopIcons.DrawAppIcon(
                    win,
                    int32(cx + ((cellW - iconSz) / 2U)),
                    int32(cy + (10U * s)),
                    iconSz,
                    iconKind
                )
                let lblLen = _catalog.AppLabelLens[i]
                let lblW = BasaltDesktopCanvas.MeasureTextWidth(
                    _catalog.AppLabels,
                    i * ShellCatalogState.AppLabelStride,
                    lblLen,
                    s
                )
                let lblX = if cellW > lblW {
                    cx + ((cellW - lblW) / 2U)
                } else {
                    cx + (6U * s)
                }
                BasaltDesktopCanvas.DrawTextAa(
                    win,
                    int32(lblX),
                    int32(cy + (47U * s)),
                    _catalog.AppLabels,
                    i * ShellCatalogState.AppLabelStride,
                    lblLen,
                    _theme.TextPrimary(),
                    s
                )
                placed = placed + 1
            }
            i = i + 1
        }
    }

    /// Renders an opened Start panel app folder with inline rename, member apps, remove badges, and an add-apps strip.
    /// @param win Start overlay window.
    /// @param topY Body top Y coordinate.
    /// @param botY Body bottom Y coordinate.
    /// @param s HiDPI scale factor.
    private func RenderOpenFolderBody(win BasaltWindow, topY uint32, botY uint32, s uint32) void {
        let w = win.Width
        let fSlot = int32(_openFolderId - 1U)
        if fSlot < 0 || fSlot >= ShellCatalogState.MaxFolders || _catalog.FolderActive[fSlot] == 0U {
            _openFolderId = 0U
            RenderPinnedBody(win, topY, botY, s)
            return
        }
        BasaltDesktopIcons.DrawGlyph(
            win,
            int32(12U * s),
            int32(topY + (8U * s)),
            14U * s,
            BasaltGlyphKind.ChevronLeft,
            _theme.AccentCopper()
        )
        BasaltDesktopCanvas.DrawTextAa(win, int32(28U * s), int32(topY + (11U * s)), "Pinned", _theme.AccentCopper(), s)
        if _renamingFolder {
            var fnLen int32 = 0
            BasaltDesktopFormat.AppendSlice(_fmt, ref fnLen, _fmt.Length, _folderNameBuf, 0, _folderNameLen)
            BasaltDesktopFormat.AppendChar(_fmt, ref fnLen, _fmt.Length, 95U)
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(94U * s),
                int32(topY + (11U * s)),
                _fmt,
                0,
                fnLen,
                _theme.AccentCopper(),
                s
            )
        } else {
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(94U * s),
                int32(topY + (11U * s)),
                _catalog.FolderNames,
                fSlot * ShellCatalogState.FolderNameStride,
                _catalog.FolderNameLens[fSlot],
                _theme.TextPrimary(),
                s
            )
        }
        if w > (38U * s) {
            BasaltDesktopIcons.DrawGlyph(
                win,
                int32(w - (30U * s)),
                int32(topY + (9U * s)),
                14U * s,
                BasaltGlyphKind.Close,
                ShellTheme.StatusAlert
            )
        }

        let cols = 3
        let innerW = if w > (28U * s) {
            w - (28U * s)
        } else {
            w
        }
        let cellW = innerW / uint32(cols)
        let cellH = 68U * s
        let iconSz = 30U * s
        let membersTop = topY + (36U * s)
        let membersBot = topY + (182U * s)
        var mPlaced int32 = 0
        var i int32 = 0
        while i < _catalog.AppCount && mPlaced < 6 {
            if _catalog.AppPinned[i] != 0U && _catalog.AppFolder[i] == _openFolderId {
                let col = mPlaced % cols
                let row = mPlaced / cols
                let cx = (14U * s) + (uint32(col) * cellW)
                let cy = membersTop + (uint32(row) * cellH)
                if (cy + cellH) > membersBot {
                    break
                }
                BasaltDesktopCanvas.FillRoundedRect(
                    win,
                    int32(cx + (4U * s)),
                    int32(cy + (4U * s)),
                    cellW - (8U * s),
                    cellH - (8U * s),
                    6U * s,
                    s,
                    _theme.CardBg(),
                    _theme.Border()
                )
                let iconKind = BasaltDesktopIcons.ResolveAppIcon(
                    _catalog.AppIds,
                    i * ShellCatalogState.AppIdStride,
                    _catalog.AppIdLens[i]
                )
                BasaltDesktopIcons.DrawAppIcon(
                    win,
                    int32(cx + ((cellW - iconSz) / 2U)),
                    int32(cy + (11U * s)),
                    iconSz,
                    iconKind
                )
                BasaltDesktopIcons.DrawGlyph(
                    win,
                    int32((cx + cellW) - (20U * s)),
                    int32(cy + (8U * s)),
                    10U * s,
                    BasaltGlyphKind.Close,
                    _theme.TextMuted()
                )
                let lblLen = _catalog.AppLabelLens[i]
                let lblW = BasaltDesktopCanvas.MeasureTextWidth(
                    _catalog.AppLabels,
                    i * ShellCatalogState.AppLabelStride,
                    lblLen,
                    s
                )
                let lblX = if cellW > lblW {
                    cx + ((cellW - lblW) / 2U)
                } else {
                    cx + (6U * s)
                }
                BasaltDesktopCanvas.DrawTextAa(
                    win,
                    int32(lblX),
                    int32(cy + (46U * s)),
                    _catalog.AppLabels,
                    i * ShellCatalogState.AppLabelStride,
                    lblLen,
                    _theme.TextPrimary(),
                    s
                )
                mPlaced = mPlaced + 1
            }
            i = i + 1
        }
        if mPlaced == 0 {
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(18U * s),
                int32(membersTop + (18U * s)),
                "Folder is empty. Add apps below.",
                _theme.TextMuted(),
                s
            )
        }

        let addHdrY = membersBot + (8U * s)
        win.FillRect(14U * s, addHdrY - (4U * s), innerW, s, _theme.Border())
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(14U * s),
            int32(addHdrY + (4U * s)),
            "Add apps",
            _theme.TextMuted(),
            s
        )
        let rowH = 26U * s
        var aRow int32 = 0
        var j int32 = 0
        while j < _catalog.AppCount {
            if _catalog.AppPinned[j] != 0U && _catalog.AppFolder[j] == 0U {
                let ry = addHdrY + (22U * s) + (uint32(aRow) * rowH)
                if (ry + rowH) > botY {
                    break
                }
                BasaltDesktopIcons.DrawGlyph(
                    win,
                    int32(16U * s),
                    int32(ry + (6U * s)),
                    12U * s,
                    BasaltGlyphKind.Plus,
                    _theme.AccentCopper()
                )
                let iconKind = BasaltDesktopIcons.ResolveAppIcon(
                    _catalog.AppIds,
                    j * ShellCatalogState.AppIdStride,
                    _catalog.AppIdLens[j]
                )
                BasaltDesktopIcons.DrawAppIcon(win, int32(34U * s), int32(ry + (4U * s)), 16U * s, iconKind)
                BasaltDesktopCanvas.DrawTextAa(
                    win,
                    int32(56U * s),
                    int32(ry + (7U * s)),
                    _catalog.AppLabels,
                    j * ShellCatalogState.AppLabelStride,
                    _catalog.AppLabelLens[j],
                    _theme.TextPrimary(),
                    s
                )
                aRow = aRow + 1
            }
            j = j + 1
        }
    }

    /// Starts inline editing of the currently open Start folder name.
    private func BeginRenameOpenFolder() void {
        let fSlot = int32(_openFolderId - 1U)
        if fSlot < 0 || fSlot >= ShellCatalogState.MaxFolders || _catalog.FolderActive[fSlot] == 0U {
            return
        }
        let len = _catalog.FolderNameLens[fSlot]
        var k int32 = 0
        while k < len && k < _folderNameBuf.Length {
            _folderNameBuf[k] = _catalog.FolderNames[(fSlot * ShellCatalogState.FolderNameStride) + k]
            k = k + 1
        }
        _folderNameLen = k
        _renamingFolder = true
    }

    /// Renders the alphabetical All Apps list, complete 26-letter A-Z rail, and search box.
    /// @param win Start overlay window.
    /// @param topY Body top Y coordinate.
    /// @param botY Body bottom Y coordinate.
    /// @param s HiDPI scale factor.
    private func RenderAllAppsBody(win BasaltWindow, topY uint32, botY uint32, s uint32) void {
        let w = win.Width
        BasaltDesktopIcons.DrawGlyph(
            win,
            int32(12U * s),
            int32(topY + (8U * s)),
            14U * s,
            BasaltGlyphKind.ChevronLeft,
            _theme.AccentCopper()
        )
        BasaltDesktopCanvas.DrawTextAa(win, int32(28U * s), int32(topY + (11U * s)), "Pinned", _theme.AccentCopper(), s)
        let searchW = if w > (112U * s) {
            w - (112U * s)
        } else {
            40U * s
        }
        BasaltDesktopCanvas.FillRoundedRect(
            win,
            int32(84U * s),
            int32(topY + (6U * s)),
            searchW,
            24U * s,
            4U * s,
            s,
            _theme.CardBg(),
            _theme.Border()
        )
        BasaltDesktopIcons.DrawGlyph(
            win,
            int32(90U * s),
            int32(topY + (11U * s)),
            13U * s,
            BasaltGlyphKind.Search,
            _theme.TextMuted()
        )
        if _searchLen > 0 {
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(108U * s),
                int32(topY + (13U * s)),
                _searchBuf,
                0,
                _searchLen,
                _theme.TextPrimary(),
                s
            )
        } else {
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(108U * s),
                int32(topY + (13U * s)),
                "Search apps...",
                _theme.TextMuted(),
                s
            )
        }
        let rowH = 26U * s
        let rowW = if w > (54U * s) {
            w - (54U * s)
        } else {
            w
        }
        var row int32 = 0
        var idx = _allScroll
        while idx < _sortedCount {
            let ry = topY + (38U * s) + (uint32(row) * rowH)
            if (ry + rowH) > botY {
                break
            }
            let appIdx = _sortedApps[idx]
            if idx == _allSelected {
                BasaltDesktopCanvas.FillRoundedRect(
                    win,
                    int32(12U * s),
                    int32(ry),
                    rowW,
                    rowH - (2U * s),
                    4U * s,
                    0U,
                    _theme.HoverBg(),
                    0U
                )
            }
            let iconKind = BasaltDesktopIcons.ResolveAppIcon(
                _catalog.AppIds,
                appIdx * ShellCatalogState.AppIdStride,
                _catalog.AppIdLens[appIdx]
            )
            BasaltDesktopIcons.DrawAppIcon(win, int32(18U * s), int32(ry + (3U * s)), 18U * s, iconKind)
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(42U * s),
                int32(ry + (7U * s)),
                _catalog.AppLabels,
                appIdx * ShellCatalogState.AppLabelStride,
                _catalog.AppLabelLens[appIdx],
                _theme.TextPrimary(),
                s
            )
            idx = idx + 1
            row = row + 1
        }
        let railTop = topY + (36U * s)
        let railAvail = if botY > railTop {
            botY - railTop
        } else {
            1U
        }
        let railStep = if railAvail >= (26U * (10U * s)) {
            10U * s
        } else {
            let d = railAvail / 26U
            if d >= 1U {
                d
            } else {
                1U
            }
        }
        var letter uint32 = 0U
        while letter < 26U {
            let ly = railTop + (letter * railStep)
            if (ly + (7U * s)) > botY {
                break
            }
            _fmt[0] = uint8(65U + letter)
            BasaltDesktopCanvas.DrawTextAa(win, int32(w - (18U * s)), int32(ly), _fmt, 0, 1, _theme.TextMuted(), s)
            letter = letter + 1U
        }
    }

    /// Renders Quick Settings controls backed strictly by live system services (no placeholder audio/battery rows).
    /// @param win Start overlay window.
    /// @param topY Body top Y coordinate.
    /// @param botY Body bottom Y coordinate.
    /// @param s HiDPI scale factor.
    private func RenderQuickSettingsBody(win BasaltWindow, topY uint32, botY uint32, s uint32) void {
        let _ = botY
        let w = win.Width
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(14U * s),
            int32(topY + (12U * s)),
            "Quick Settings",
            _theme.AccentCopper(),
            s
        )
        var bLen int32 = 0
        BasaltDesktopFormat.AppendLiteral(_fmt, ref bLen, _fmt.Length, "Display Brightness: ")
        BasaltDesktopFormat.AppendU32(_fmt, ref bLen, _fmt.Length, _catalog.Brightness)
        BasaltDesktopFormat.AppendChar(_fmt, ref bLen, _fmt.Length, 37U)
        BasaltDesktopIcons.DrawGlyph(
            win,
            int32(16U * s),
            int32(topY + (37U * s)),
            14U * s,
            BasaltGlyphKind.Brightness,
            _theme.AccentCopper()
        )
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(36U * s),
            int32(topY + (40U * s)),
            _fmt,
            0,
            bLen,
            _theme.TextPrimary(),
            s
        )
        let barW = if w > (36U * s) {
            w - (36U * s)
        } else {
            40U * s
        }
        let fillW = (barW * _catalog.Brightness) / 100U
        win.FillRect(16U * s, topY + (58U * s), barW, 8U * s, _theme.CardBg())
        win.FillRect(16U * s, topY + (58U * s), fillW, 8U * s, _theme.AccentCopper())

        var netLen int32 = 0
        var netGlyph = BasaltGlyphKind.Offline
        if _catalog.WifiInstalled && _catalog.WifiState == 6U {
            BasaltDesktopFormat.AppendLiteral(_fmt, ref netLen, _fmt.Length, "Network: Wi-Fi Connected")
            netGlyph = BasaltGlyphKind.Wifi
        } else if _catalog.WifiInstalled && _catalog.WifiState == 1U {
            BasaltDesktopFormat.AppendLiteral(_fmt, ref netLen, _fmt.Length, "Network: Wi-Fi Scanning")
            netGlyph = BasaltGlyphKind.Wifi
        } else if _catalog.NetNicKind != InputNetworkProtocol.NicKindNone && _catalog.NetIpv4 != 0U {
            BasaltDesktopFormat.AppendLiteral(_fmt, ref netLen, _fmt.Length, "Network: Ethernet ")
            BasaltDesktopFormat.AppendIpv4(_fmt, ref netLen, _fmt.Length, _catalog.NetIpv4)
            netGlyph = BasaltGlyphKind.Wired
        } else {
            BasaltDesktopFormat.AppendLiteral(_fmt, ref netLen, _fmt.Length, "Network: Offline (Click DHCP)")
        }
        BasaltDesktopIcons.DrawGlyph(
            win,
            int32(16U * s),
            int32(topY + (81U * s)),
            14U * s,
            netGlyph,
            _theme.TextPrimary()
        )
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(36U * s),
            int32(topY + (84U * s)),
            _fmt,
            0,
            netLen,
            _theme.TextPrimary(),
            s
        )

        BasaltDesktopIcons.DrawGlyph(
            win,
            int32(16U * s),
            int32(topY + (113U * s)),
            14U * s,
            BasaltGlyphKind.Moon,
            if _catalog.DoNotDisturb {
                _theme.AccentCopper()
            } else {
                _theme.TextMuted()
            }
        )
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(36U * s),
            int32(topY + (116U * s)),
            if _catalog.DoNotDisturb {
                "Do Not Disturb: ON  (click to toggle)"
            } else {
                "Do Not Disturb: OFF (click to toggle)"
            },
            _theme.TextPrimary(),
            s
        )

        var tLen int32 = 0
        BasaltDesktopFormat.AppendLiteral(_fmt, ref tLen, _fmt.Length, "Toast Duration: ")
        BasaltDesktopFormat.AppendU32(_fmt, ref tLen, _fmt.Length, _catalog.NotificationSeconds)
        BasaltDesktopFormat.AppendLiteral(_fmt, ref tLen, _fmt.Length, "s (click to cycle)")
        BasaltDesktopIcons.DrawGlyph(
            win,
            int32(16U * s),
            int32(topY + (145U * s)),
            14U * s,
            BasaltGlyphKind.Bell,
            _theme.TextMuted()
        )
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(36U * s),
            int32(topY + (148U * s)),
            _fmt,
            0,
            tLen,
            _theme.TextPrimary(),
            s
        )

        BasaltDesktopCanvas.DrawTextAa(win, int32(16U * s), int32(topY + (182U * s)), "Theme:", _theme.TextMuted(), s)
        RenderThemeChip(win, 16U * s, topY + (202U * s), 120U * s, 26U * s, s, "Slate Dark", _theme.ActiveTheme == 0U)
        RenderThemeChip(win, 144U * s, topY + (202U * s), 120U * s, 26U * s, s, "Midnight", _theme.ActiveTheme == 1U)
        RenderThemeChip(win, 272U * s, topY + (202U * s), 120U * s, 26U * s, s, "Graphite", _theme.ActiveTheme == 2U)

        BasaltDesktopCanvas.FillRoundedRect(
            win,
            int32(16U * s),
            int32(topY + (244U * s)),
            148U * s,
            28U * s,
            4U * s,
            s,
            _theme.CardBg(),
            _theme.AccentCopper()
        )
        BasaltDesktopIcons.DrawGlyph(
            win,
            int32(26U * s),
            int32(topY + (251U * s)),
            14U * s,
            BasaltGlyphKind.SettingsGear,
            _theme.AccentCopper()
        )
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(46U * s),
            int32(topY + (253U * s)),
            "Open Settings",
            _theme.TextPrimary(),
            s
        )
    }

    /// Draws one selectable Quick Settings theme preset chip.
    /// @param win Target Start window.
    /// @param x Chip left X coordinate.
    /// @param y Chip top Y coordinate.
    /// @param w Chip width.
    /// @param h Chip height.
    /// @param s HiDPI scale factor.
    /// @param label Chip text literal.
    /// @param active True when currently active.
    private func RenderThemeChip(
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
                _theme.HoverBg()
            } else {
                _theme.CardBg()
            },
            if active {
                _theme.AccentCopper()
            } else {
                _theme.Border()
            }
        )
        BasaltDesktopCanvas.DrawTextAa(win, int32(x + (12U * s)), int32(y + (7U * s)), label, _theme.TextPrimary(), s)
    }

    /// Renders the notification history list inside Start with a Clear All button.
    /// @param win Start overlay window.
    /// @param topY Body top Y coordinate.
    /// @param botY Body bottom Y coordinate.
    /// @param s HiDPI scale factor.
    private func RenderNotificationsBody(win BasaltWindow, topY uint32, botY uint32, s uint32) void {
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(14U * s),
            int32(topY + (12U * s)),
            "Notifications",
            _theme.AccentCopper(),
            s
        )
        if win.Width > (88U * s) {
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(win.Width - (82U * s)),
                int32(topY + (12U * s)),
                "Clear all",
                _theme.TextMuted(),
                s
            )
        }
        let count = if _catalog.NotifTotal < ShellCatalogState.MaxNotifications {
            _catalog.NotifTotal
        } else {
            ShellCatalogState.MaxNotifications
        }
        if count == 0 {
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(18U * s),
                int32(topY + (44U * s)),
                "No notifications",
                _theme.TextMuted(),
                s
            )
            return
        }
        var row int32 = 0
        while row < count {
            let slot = (_catalog.NotifTotal - 1 - row) % ShellCatalogState.MaxNotifications
            let ry = topY + (40U * s) + (uint32(row) * (28U * s))
            if (ry + (26U * s)) > botY {
                break
            }
            BasaltDesktopCanvas.FillRoundedRect(
                win,
                int32(14U * s),
                int32(ry),
                win.Width - (28U * s),
                24U * s,
                4U * s,
                0U,
                _theme.CardBg(),
                0U
            )
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(22U * s),
                int32(ry + (6U * s)),
                _catalog.NotifTexts,
                slot * ShellCatalogState.NotifTextStride,
                _catalog.NotifLens[slot],
                _theme.TextPrimary(),
                s
            )
            row = row + 1
        }
    }

    /// Handles a click in the Pinned body or open folder view with safe unsigned bounds checks.
    /// @param dir Connected `SUP.DIR` session.
    /// @param relX Body-local X coordinate.
    /// @param bodyY Body-local Y coordinate.
    /// @param w Window width.
    /// @param closeStart Receives true when Start should close.
    /// @returns True when handled.
    private func HandlePinnedClick(dir ServiceSession, relX uint32, bodyY uint32, w uint32, out closeStart bool) bool {
        closeStart = false
        if _openFolderId != 0U {
            return HandleOpenFolderClick(dir, relX, bodyY, w, out closeStart)
        }
        let s = _scale
        if bodyY < (30U * s) {
            if w > (90U * s) && relX >= (w - (90U * s)) {
                ActiveMode = ModeAllApps
                RebuildAllAppsList()
                Render()
                return true
            }
            if _catalog.CountActiveFolders() < ShellCatalogState.MaxFolders &&
                w > (184U * s) &&
                relX >= (w - (170U * s)) &&
                relX < (w - (92U * s)) {
                let newId = _catalog.CreateFolder("Folder")
                if newId != 0U {
                    _openFolderId = newId
                    _renamingFolder = false
                    Render()
                }
                return true
            }
        }
        let leftPad = 14U * s
        if bodyY >= (34U * s) && relX >= leftPad && w > (28U * s) {
            let cols = 4
            let cellW = (w - (28U * s)) / uint32(cols)
            if cellW == 0U {
                return false
            }
            let cellH = 68U * s
            let col = int32((relX - leftPad) / cellW)
            let row = int32((bodyY - (34U * s)) / cellH)
            if col >= 0 && col < cols && row >= 0 {
                let target = (row * cols) + col
                var placed int32 = 0
                var f int32 = 0
                while f < ShellCatalogState.MaxFolders {
                    if _catalog.FolderActive[f] != 0U {
                        if placed == target {
                            _openFolderId = uint32(f + 1)
                            _renamingFolder = false
                            Render()
                            return true
                        }
                        placed = placed + 1
                    }
                    f = f + 1
                }
                var i int32 = 0
                while i < _catalog.AppCount {
                    if _catalog.AppPinned[i] != 0U && _catalog.AppFolder[i] == 0U {
                        if placed == target {
                            let _ = _catalog.LaunchApp(dir, i)
                            closeStart = true
                            return true
                        }
                        placed = placed + 1
                    }
                    i = i + 1
                }
            }
        }
        return false
    }

    /// Handles clicks inside an open Start panel app folder (back, rename, delete, launch/remove member, add ungrouped app).
    /// @param dir Connected `SUP.DIR` session.
    /// @param relX Body-local X coordinate.
    /// @param bodyY Body-local Y coordinate.
    /// @param w Window width.
    /// @param closeStart Receives true when Start should close.
    /// @returns True when handled.
    private func HandleOpenFolderClick(
        dir ServiceSession,
        relX uint32,
        bodyY uint32,
        w uint32,
        out closeStart bool
    ) bool {
        closeStart = false
        let s = _scale
        if bodyY < (30U * s) {
            if relX < (80U * s) {
                _openFolderId = 0U
                _renamingFolder = false
                Render()
                return true
            }
            if w > (38U * s) && relX >= (w - (38U * s)) {
                _catalog.DeleteFolder(_openFolderId)
                _openFolderId = 0U
                _renamingFolder = false
                Render()
                return true
            }
            if relX >= (88U * s) {
                BeginRenameOpenFolder()
                Render()
                return true
            }
        }
        let membersTop = 36U * s
        let membersBot = 182U * s
        if bodyY >= membersTop && bodyY < membersBot && w > (28U * s) && relX >= (14U * s) {
            let cols = 3
            let cellW = (w - (28U * s)) / uint32(cols)
            if cellW == 0U {
                return false
            }
            let cellH = 68U * s
            let col = int32((relX - (14U * s)) / cellW)
            let row = int32((bodyY - membersTop) / cellH)
            if col >= 0 && col < cols && row >= 0 {
                let target = (row * cols) + col
                var mPlaced int32 = 0
                var i int32 = 0
                while i < _catalog.AppCount {
                    if _catalog.AppPinned[i] != 0U && _catalog.AppFolder[i] == _openFolderId {
                        if mPlaced == target {
                            let cellRight = (14U * s) + (uint32(col + 1) * cellW)
                            let cellTop = membersTop + (uint32(row) * cellH)
                            if relX >= (cellRight - (24U * s)) && bodyY < (cellTop + (24U * s)) {
                                _catalog.SetAppFolder(i, 0U)
                                Render()
                                return true
                            }
                            let _ = _catalog.LaunchApp(dir, i)
                            closeStart = true
                            return true
                        }
                        mPlaced = mPlaced + 1
                    }
                    i = i + 1
                }
            }
            return false
        }
        let addStartY = 212U * s
        if bodyY >= addStartY {
            let rowH = 26U * s
            let targetRow = int32((bodyY - addStartY) / rowH)
            var aRow int32 = 0
            var j int32 = 0
            while j < _catalog.AppCount {
                if _catalog.AppPinned[j] != 0U && _catalog.AppFolder[j] == 0U {
                    if aRow == targetRow {
                        _catalog.SetAppFolder(j, _openFolderId)
                        Render()
                        return true
                    }
                    aRow = aRow + 1
                }
                j = j + 1
            }
        }
        return false
    }

    /// Handles a click in the All Apps body including the full 26-letter A-Z rail.
    /// @param dir Connected `SUP.DIR` session.
    /// @param relX Body-local X coordinate.
    /// @param bodyY Body-local Y coordinate.
    /// @param w Window width.
    /// @param closeStart Receives true when Start should close.
    /// @returns True when handled.
    private func HandleAllAppsClick(dir ServiceSession, relX uint32, bodyY uint32, w uint32, out closeStart bool) bool {
        closeStart = false
        let s = _scale
        if bodyY < (30U * s) && relX < (80U * s) {
            ActiveMode = ModePinned
            _searchLen = 0
            Render()
            return true
        }
        let win BasaltWindow? = StartWindow
        if win == nil {
            return false
        }
        let footerH = 38U * s
        let headerH = 40U * s
        let bodyH = if win.Height > (headerH + footerH) {
            win.Height - headerH - footerH
        } else {
            1U
        }
        if w > (30U * s) && relX >= (w - (30U * s)) && bodyY >= (36U * s) {
            let railAvail = if bodyH > (36U * s) {
                bodyH - (36U * s)
            } else {
                1U
            }
            let railStep = if railAvail >= (26U * (10U * s)) {
                10U * s
            } else {
                let d = railAvail / 26U
                if d >= 1U {
                    d
                } else {
                    1U
                }
            }
            let letterIdx = int32((bodyY - (36U * s)) / railStep)
            if letterIdx >= 0 && letterIdx < 26 {
                let targetCh = uint8(65 + letterIdx)
                var i int32 = 0
                while i < _sortedCount {
                    let appIdx = _sortedApps[i]
                    if _catalog.AppLabelLens[appIdx] > 0 &&
                        _catalog.AppLabels[appIdx * ShellCatalogState.AppLabelStride] >= targetCh {
                        _allScroll = i
                        _allSelected = i
                        break
                    }
                    i = i + 1
                }
                Render()
                return true
            }
        }
        if bodyY >= (38U * s) {
            let row = _allScroll + int32((bodyY - (38U * s)) / (26U * s))
            if row >= 0 && row < _sortedCount {
                let _ = _catalog.LaunchApp(dir, _sortedApps[row])
                closeStart = true
                return true
            }
        }
        return false
    }

    /// Handles a click in Quick Settings.
    /// @param control Connected privileged `UI.COMP` shell control session.
    /// @param dir Connected `SUP.DIR` session.
    /// @param relX Body-local X coordinate.
    /// @param bodyY Body-local Y coordinate.
    /// @param w Window width.
    /// @param closeStart Receives true when Start should close.
    /// @param themeChanged Receives true when a theme preset chip was clicked.
    /// @returns True when handled.
    private func HandleQuickSettingsClick(
        control BasaltShellControlSession,
        dir ServiceSession,
        relX uint32,
        bodyY uint32,
        w uint32,
        out closeStart bool,
        out themeChanged bool
    ) bool {
        closeStart = false
        themeChanged = false
        let s = _scale
        let barW = if w > (36U * s) {
            w - (36U * s)
        } else {
            40U * s
        }
        if bodyY >= (40U * s) && bodyY < (74U * s) {
            let raw = if relX > (16U * s) {
                ((relX - (16U * s)) * 100U) / barW
            } else {
                10U
            }
            _catalog.Brightness = if raw < 10U {
                10U
            } else if raw > 100U {
                100U
            } else {
                raw
            }
            let _ = control.SetBrightness(_catalog.Brightness)
            _catalog.SavePrefs()
            Render()
            return true
        }
        if bodyY >= (78U * s) && bodyY < (108U * s) {
            let _ = _catalog.RenewDhcp(dir)
            Render()
            return true
        }
        if bodyY >= (110U * s) && bodyY < (140U * s) {
            _catalog.DoNotDisturb = !_catalog.DoNotDisturb
            _catalog.SavePrefs()
            Render()
            return true
        }
        if bodyY >= (142U * s) && bodyY < (174U * s) {
            _catalog.NotificationSeconds = if _catalog.NotificationSeconds >= 15U {
                2U
            } else {
                _catalog.NotificationSeconds + 1U
            }
            _catalog.SavePrefs()
            Render()
            return true
        }
        if bodyY >= (202U * s) && bodyY < (228U * s) {
            var picked uint32 = 99U
            if relX >= (16U * s) && relX < (136U * s) {
                picked = 0U
            } else if relX >= (144U * s) && relX < (264U * s) {
                picked = 1U
            } else if relX >= (272U * s) && relX < (392U * s) {
                picked = 2U
            }
            if picked <= VulkanCapsuleProtocol.CompThemeGraphiteLight {
                if control.SetTheme(picked) == SipServiceProtocol.RpcOk {
                    let _ = _theme.SetTheme(picked)
                    _catalog.SavePrefs()
                    themeChanged = true
                    Render()
                }
                return true
            }
        }
        if bodyY >= (244U * s) && bodyY < (272U * s) && relX >= (16U * s) && relX < (164U * s) {
            let _ = _catalog.LaunchLiteral(dir, "basalt.settings")
            closeStart = true
            return true
        }
        return false
    }

    /// Handles a click in the notification history list.
    /// @param control Connected privileged `UI.COMP` shell control session.
    /// @param relX Body-local X coordinate.
    /// @param bodyY Body-local Y coordinate.
    /// @param w Window width.
    /// @param closeStart Receives true when Start should close.
    /// @returns True when handled.
    private func HandleNotificationClick(
        control BasaltShellControlSession,
        relX uint32,
        bodyY uint32,
        w uint32,
        out closeStart bool
    ) bool {
        closeStart = false
        let s = _scale
        if bodyY < (34U * s) && w > (88U * s) && relX >= (w - (88U * s)) {
            _catalog.ClearNotifications()
            CloseToast()
            Render()
            return true
        }
        if bodyY < (40U * s) {
            return false
        }
        let row = int32((bodyY - (40U * s)) / (28U * s))
        let count = if _catalog.NotifTotal < ShellCatalogState.MaxNotifications {
            _catalog.NotifTotal
        } else {
            ShellCatalogState.MaxNotifications
        }
        if row >= 0 && row < count {
            let slot = (_catalog.NotifTotal - 1 - row) % ShellCatalogState.MaxNotifications
            let kind = _catalog.NotifKinds[slot]
            if kind == 1U {
                ActiveMode = ModeQuickSettings
                Render()
                return true
            }
            if kind == 2U && _catalog.NotifWinIds[slot] != 0U {
                let _ = control.FocusWindow(_catalog.NotifWinIds[slot])
                closeStart = true
                return true
            }
        }
        return false
    }

    /// Compares two app display labels alphabetically ignoring ASCII case.
    /// @param a First catalog app index.
    /// @param b Second catalog app index.
    /// @returns Negative when `a < b`, positive when `a > b`, or 0.
    private func CompareAppLabels(a int32, b int32) int32 {
        let aOff = a * ShellCatalogState.AppLabelStride
        let bOff = b * ShellCatalogState.AppLabelStride
        let aLen = _catalog.AppLabelLens[a]
        let bLen = _catalog.AppLabelLens[b]
        let minLen = if aLen < bLen {
            aLen
        } else {
            bLen
        }
        var i int32 = 0
        while i < minLen {
            let ca = BasaltDesktopFormat.ToLowerAscii(_catalog.AppLabels[aOff + i])
            let cb = BasaltDesktopFormat.ToLowerAscii(_catalog.AppLabels[bOff + i])
            if ca != cb {
                return int32(ca) - int32(cb)
            }
            i = i + 1
        }
        return aLen - bLen
    }
}
