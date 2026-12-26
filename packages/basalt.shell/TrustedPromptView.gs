package Basalt.Sip.Shell

import Basalt.Desktop.Sdk
import Basalt.Sdk
import Basalt.Sdk.Abi
import Basalt.Sip.Common

/// Renders the topmost `WindowFlagTrustedOverlay` permission request card matching the Basalt dialogs mockup.
public class TrustedPromptView {
    /// Active topmost permission prompt window, or nil when closed.
    public var PromptWindow BasaltWindow? = nil

    /// One-based identifier of the currently displayed prompt, or 0 when closed.
    public var ActivePromptId uint32 = 0U

    /// Client slot index that opened the currently displayed prompt, or -1 when closed.
    public var RequesterSlot int32 = -1

    /// One-based identifier of the most recently completed prompt result awaiting poll pickup.
    public var ResultPromptId uint32 = 0U

    /// Client slot index owning <see cref="ResultPromptId"/>, or -1.
    public var ResultSlot int32 = -1

    /// Final state (`VulkanCapsuleProtocol.PromptState*`) for <see cref="ResultPromptId"/>.
    public var ResultState uint32 = 0U

    /// Currently highlighted action button (`0`=Don't allow, `1`=Allow access).
    public var SelectedButton uint32 = 0U

    /// Active permission request kind (`VulkanCapsuleProtocol.PermissionKind*`).
    private var _permKind uint32 = 0U

    /// Active application icon artwork shown in the identity row.
    private var _appIcon BasaltAppIconKind = BasaltAppIconKind.Generic

    /// Monotonic prompt identifier generator.
    private var _nextPromptId uint32 = 1U

    /// Shared shell theme palette reference.
    private var _theme ShellTheme

    /// Requesting app display name UTF-8 buffer.
    private var _appName[]uint8 = [48]uint8{}

    /// Valid byte length of <see cref="_appName"/>.
    private var _appNameLen int32 = 0

    /// Requesting package ID UTF-8 buffer.
    private var _pkgId[]uint8 = [48]uint8{}

    /// Valid byte length of <see cref="_pkgId"/>.
    private var _pkgIdLen int32 = 0

    /// Target resource path UTF-8 buffer.
    private var _targetPath[]uint8 = [128]uint8{}

    /// Valid byte length of <see cref="_targetPath"/>.
    private var _targetPathLen int32 = 0

    /// Scratch buffer used to format dynamic question text.
    private var _question[]uint8 = [128]uint8{}

    /// Cached desktop width in pixels.
    private var _deskW uint32 = 1024U

    /// Cached desktop height in pixels.
    private var _deskH uint32 = 768U

    /// Cached integer HiDPI scale factor (`1` or `2`).
    private var _scale uint32 = 1U

    /// Initializes a new trusted permission prompt view.
    /// @param theme Active <see cref="ShellTheme"/> instance.
    public init(theme ShellTheme) {
        _theme = theme
    }

    /// Opens the topmost trusted permission prompt card and captures keyboard focus.
    /// @param desktop Connected `UI.COMP` desktop session.
    /// @param control Connected privileged `UI.COMP` shell control session.
    /// @param deskW Desktop width in pixels.
    /// @param deskH Desktop height in pixels.
    /// @param scale Integer HiDPI scale factor.
    /// @param requesterSlot Calling client session slot index.
    /// @param permKind Permission request kind (`VulkanCapsuleProtocol.PermissionKind*`).
    /// @param appIcon App icon kind displayed next to the app name.
    /// @param ringAddr Client ring base virtual address containing staged UTF-8 fields at `RingPathOffset`.
    /// @param appNameLen Byte length of app display name.
    /// @param pkgIdLen Byte length of package identifier.
    /// @param targetPathLen Byte length of target resource path.
    /// @param outPromptId Receives the assigned one-based prompt identifier on success.
    /// @returns RpcOk when displayed, or a negative RPC error code.
    public func Open(
        desktop BasaltDesktopSession,
        control BasaltShellControlSession,
        deskW uint32,
        deskH uint32,
        scale uint32,
        requesterSlot int32,
        permKind uint32,
        appIcon BasaltAppIconKind,
        ringAddr uint64,
        appNameLen uint32,
        pkgIdLen uint32,
        targetPathLen uint32,
        out outPromptId uint32
    ) int32 {
        outPromptId = 0U
        if PromptWindow != nil {
            return SipServiceProtocol.RpcErrBusy
        }
        let totalLen = uint64(appNameLen) + uint64(pkgIdLen) + uint64(targetPathLen)
        if permKind == 0U || ringAddr == 0UL || totalLen > SipServiceProtocol.RingPathMaxBytes {
            return SipServiceProtocol.RpcErrInvalid
        }
        let srcBase = ringAddr + SipServiceProtocol.RingPathOffset
        _appNameLen = CopySanitizedUtf8(srcBase, 0UL, int32(appNameLen), _appName, _appName.Length)
        _pkgIdLen = CopySanitizedUtf8(srcBase, uint64(appNameLen), int32(pkgIdLen), _pkgId, _pkgId.Length)
        _targetPathLen = CopySanitizedUtf8(
            srcBase,
            uint64(appNameLen) + uint64(pkgIdLen),
            int32(targetPathLen),
            _targetPath,
            _targetPath.Length
        )
        _permKind = permKind
        _appIcon = appIcon
        _deskW = deskW
        _deskH = deskH
        _scale = if scale >= 2U {
            2U
        } else {
            1U
        }
        SelectedButton = 0U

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
            "ACCESS REQUEST"
        ) != SipServiceProtocol.RpcOk ||
            win == nil {
            return SipServiceProtocol.RpcErrNoSpace
        }
        let id = _nextPromptId
        _nextPromptId = _nextPromptId + 1U
        if _nextPromptId == 0U {
            _nextPromptId = 1U
        }
        ActivePromptId = id
        RequesterSlot = requesterSlot
        PromptWindow = win
        let _ = control.FocusWindow(win.WindowId)
        Render()
        outPromptId = id
        return SipServiceProtocol.RpcOk
    }

    /// Queries or cancels a permission prompt belonging to <paramref name="requesterSlot"/>.
    /// @param requesterSlot Calling client session slot index.
    /// @param promptId One-based prompt identifier to query.
    /// @param cancel True to cancel an active prompt.
    /// @param outState Receives the current `PromptState*` constant.
    /// @returns RpcOk when found, or RpcErrNotFound / RpcErrDenied.
    public func PollResult(requesterSlot int32, promptId uint32, cancel bool, out outState uint32) int32 {
        outState = 0U
        if promptId == 0U {
            return SipServiceProtocol.RpcErrInvalid
        }
        if PromptWindow != nil && ActivePromptId == promptId {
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
        if ResultPromptId == promptId {
            if ResultSlot != requesterSlot {
                return SipServiceProtocol.RpcErrDenied
            }
            outState = ResultState
            ResultPromptId = 0U
            ResultSlot = -1
            ResultState = 0U
            return SipServiceProtocol.RpcOk
        }
        return SipServiceProtocol.RpcErrNotFound
    }

    /// Handles a left click inside the trusted permission card (`Don't allow` or `Allow access` only).
    /// @param relX Screen X coordinate.
    /// @param relY Screen Y coordinate.
    /// @returns True when a button committed and closed the prompt.
    public func HandleClick(relX uint32, relY uint32) bool {
        if PromptWindow == nil {
            return false
        }
        let s = _scale
        let cardW = if (384U * s) < _deskW {
            384U * s
        } else {
            _deskW
        }
        let cardH = if (248U * s) < _deskH {
            248U * s
        } else {
            _deskH
        }
        let cx = BasaltDesktopWire.CenterCoord(_deskW, cardW)
        let cy = BasaltDesktopWire.CenterCoord(_deskH, cardH)
        let btnW = 118U * s
        let btnH = 30U * s
        let btnY = if (cy + cardH) > (btnH + (14U * s)) {
            cy + cardH - btnH - (14U * s)
        } else {
            cy
        }
        let allowX = if (cx + cardW) > (btnW + (16U * s)) {
            cx + cardW - btnW - (16U * s)
        } else {
            cx
        }
        let denyX = if allowX > (btnW + (8U * s)) {
            allowX - btnW - (8U * s)
        } else {
            cx
        }
        if relY >= btnY && relY < (btnY + btnH) {
            if relX >= denyX && relX < (denyX + btnW) {
                Finish(VulkanCapsuleProtocol.PromptStateDenied)
                return true
            }
            if relX >= allowX && relX < (allowX + btnW) {
                Finish(VulkanCapsuleProtocol.PromptStateAllowed)
                return true
            }
        }
        return false
    }

    /// Handles keyboard input (`Escape` denies, `Tab`/arrows switch focus, `Enter` commits).
    /// @param keyCode Key code delivered to the trusted overlay.
    /// @returns True when handled.
    public func HandleKey(keyCode uint32) bool {
        if PromptWindow == nil {
            return false
        }
        if keyCode == 0x1BU {
            Finish(VulkanCapsuleProtocol.PromptStateDenied)
            return true
        }
        if keyCode == 0x09U || keyCode == InputNetworkProtocol.KeyLeft || keyCode == InputNetworkProtocol.KeyRight {
            SelectedButton = if SelectedButton == 0U {
                1U
            } else {
                0U
            }
            Render()
            return true
        }
        if keyCode == 10U || keyCode == 13U {
            Finish(
                if SelectedButton == 1U {
                    VulkanCapsuleProtocol.PromptStateAllowed
                } else {
                    VulkanCapsuleProtocol.PromptStateDenied
                }
            )
            return true
        }
        return false
    }

    /// Dismisses any active prompt or retained result owned by disconnected <paramref name="clientSlot"/>.
    /// @param clientSlot Zero-based disconnected client session slot.
    public func OnClientDisconnected(clientSlot int32) void {
        if PromptWindow != nil && RequesterSlot == clientSlot {
            Close()
        }
        if ResultSlot == clientSlot {
            ResultPromptId = 0U
            ResultSlot = -1
            ResultState = 0U
        }
    }

    /// Destroys the active overlay window without recording a new result.
    public func Close() void {
        let win BasaltWindow? = PromptWindow
        if win != nil {
            win.Dispose()
            PromptWindow = nil
        }
        ActivePromptId = 0U
        RequesterSlot = -1
    }

    /// Renders the dimmed scrim, trusted header, app identity row, target scope, buttons, and Basalt corner badge.
    public func Render() void {
        let win BasaltWindow? = PromptWindow
        if win == nil {
            return
        }
        let s = _scale
        win.FillSolid(_theme.Scrim())
        let cardW = if (384U * s) < _deskW {
            384U * s
        } else {
            _deskW
        }
        let cardH = if (248U * s) < _deskH {
            248U * s
        } else {
            _deskH
        }
        let cx = BasaltDesktopWire.CenterCoord(_deskW, cardW)
        let cy = BasaltDesktopWire.CenterCoord(_deskH, cardH)
        let headH = 36U * s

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
        win.FillRect(cx, cy, cardW, headH, 0xFF19212AU)
        win.FillRect(cx, cy, cardW, 2U * s, _theme.AccentCopper())
        BasaltDesktopIcons.DrawGlyph(
            win,
            int32(cx + (14U * s)),
            int32(cy + (10U * s)),
            16U * s,
            BasaltGlyphKind.Shield,
            _theme.AccentCopper()
        )
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(cx + (38U * s)),
            int32(cy + (11U * s)),
            "Basalt  /  Access request",
            0xFFF9F7F1U,
            s
        )

        let idY = cy + headH + (14U * s)
        BasaltDesktopIcons.DrawAppIcon(win, int32(cx + (18U * s)), int32(idY), 24U * s, _appIcon)
        if _appNameLen > 0 {
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(cx + (50U * s)),
                int32(idY + (5U * s)),
                _appName,
                0,
                _appNameLen,
                _theme.TextPrimary(),
                s
            )
        }
        if _pkgIdLen > 0 {
            let pkgW = BasaltDesktopCanvas.MeasureTextWidth(_pkgId, 0, _pkgIdLen, s)
            let pkgX = if (cx + cardW) > (pkgW + (18U * s)) {
                cx + cardW - pkgW - (18U * s)
            } else {
                cx + (18U * s)
            }
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(pkgX),
                int32(idY + (6U * s)),
                _pkgId,
                0,
                _pkgIdLen,
                _theme.TextMuted(),
                s
            )
        }

        let qY = idY + (36U * s)
        let qLen = FormatQuestion()
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(cx + (18U * s)),
            int32(qY),
            _question,
            0,
            qLen,
            _theme.TextPrimary(),
            s
        )

        let tgtY = qY + (26U * s)
        let targetGlyph = if _permKind == VulkanCapsuleProtocol.PermissionKindReadFile {
            BasaltGlyphKind.File
        } else if _permKind == VulkanCapsuleProtocol.PermissionKindDeviceAccess {
            BasaltGlyphKind.Storage
        } else if _permKind == VulkanCapsuleProtocol.PermissionKindNetworkAccess {
            BasaltGlyphKind.Wifi
        } else {
            BasaltGlyphKind.Folder
        }
        win.FillRect(
            cx + (18U * s),
            tgtY - (4U * s),
            if cardW > (36U * s) {
                cardW - (36U * s)
            } else {
                cardW
            },
            26U * s,
            _theme.CardBg()
        )
        BasaltDesktopIcons.DrawGlyph(
            win,
            int32(cx + (26U * s)),
            int32(tgtY + (2U * s)),
            14U * s,
            targetGlyph,
            _theme.AccentCopper()
        )
        if _targetPathLen > 0 {
            BasaltDesktopCanvas.DrawTextAa(
                win,
                int32(cx + (48U * s)),
                int32(tgtY + (3U * s)),
                _targetPath,
                0,
                _targetPathLen,
                _theme.TextPrimary(),
                s
            )
        }

        let descText = if _permKind == VulkanCapsuleProtocol.PermissionKindReadFolder {
            "Can read files in this folder. Cannot modify or delete."
        } else if _permKind == VulkanCapsuleProtocol.PermissionKindWriteFolder {
            "Can read and write files inside this folder only."
        } else if _permKind == VulkanCapsuleProtocol.PermissionKindReadFile {
            "Can read this selected file only. Cannot edit others."
        } else if _permKind == VulkanCapsuleProtocol.PermissionKindDeviceAccess {
            "Can access this device capability until app exits."
        } else {
            "Can open outbound network connections while running."
        }
        BasaltDesktopCanvas.DrawTextAa(
            win,
            int32(cx + (18U * s)),
            int32(tgtY + (34U * s)),
            descText,
            _theme.TextMuted(),
            s
        )

        let footY = if (cy + cardH) > (58U * s) {
            cy + cardH - (58U * s)
        } else {
            cy
        }
        win.FillRect(cx, footY, cardW, s, _theme.Border())
        let btnW = 118U * s
        let btnH = 30U * s
        let btnY = if (cy + cardH) > (btnH + (14U * s)) {
            cy + cardH - btnH - (14U * s)
        } else {
            cy
        }
        let allowX = if (cx + cardW) > (btnW + (16U * s)) {
            cx + cardW - btnW - (16U * s)
        } else {
            cx
        }
        let denyX = if allowX > (btnW + (8U * s)) {
            allowX - btnW - (8U * s)
        } else {
            cx
        }

        RenderButton(win, denyX, btnY, btnW, btnH, s, "Don't allow", SelectedButton == 0U, false)
        RenderButton(win, allowX, btnY, btnW, btnH, s, "Allow access", SelectedButton == 1U, true)

        let badgeSz = 40U * s
        let badgeX = 14U * s
        let badgeY = if _deskH > (badgeSz + (14U * s)) {
            _deskH - badgeSz - (14U * s)
        } else {
            0U
        }
        win.FillRect(badgeX, badgeY, badgeSz, badgeSz, 0xFF19212AU)
        win.FillRect(badgeX, badgeY + badgeSz - (2U * s), badgeSz, 2U * s, _theme.AccentCopper())
        _theme.DrawBasaltSymbol(win, int32(badgeX + (9U * s)), int32(badgeY + (9U * s)), 22U * s, 0xFFFFBB91U)

        let _ = win.Present(VulkanCapsuleProtocol.PresentFlagMirrorGop | VulkanCapsuleProtocol.PresentFlagSkipHash)
    }

    /// Commits a prompt outcome and destroys the overlay window.
    /// @param finalState Outcome constant (`PromptStateAllowed`, `PromptStateDenied`, or `PromptStateCancelled`).
    private func Finish(finalState uint32) void {
        ResultPromptId = ActivePromptId
        ResultSlot = RequesterSlot
        ResultState = finalState
        Close()
    }

    /// Builds the permission request question string inside <see cref="_question"/>.
    /// @returns Exact byte length written to <see cref="_question"/>.
    private func FormatQuestion() int32 {
        var len int32 = 0
        BasaltDesktopFormat.AppendLiteral(_question, ref len, _question.Length, "Let ")
        if _appNameLen > 0 {
            BasaltDesktopFormat.AppendSlice(_question, ref len, _question.Length, _appName, 0, _appNameLen)
        } else {
            BasaltDesktopFormat.AppendLiteral(_question, ref len, _question.Length, "this app")
        }
        let tail = if _permKind == VulkanCapsuleProtocol.PermissionKindReadFolder {
            " read this folder?"
        } else if _permKind == VulkanCapsuleProtocol.PermissionKindWriteFolder {
            " write to this folder?"
        } else if _permKind == VulkanCapsuleProtocol.PermissionKindReadFile {
            " read this file?"
        } else if _permKind == VulkanCapsuleProtocol.PermissionKindDeviceAccess {
            " access this device?"
        } else {
            " use the network?"
        }
        BasaltDesktopFormat.AppendLiteral(_question, ref len, _question.Length, tail)
        return len
    }

    /// Draws one footer action button inside the trusted permission prompt card.
    /// @param win Target overlay window.
    /// @param x Button left X coordinate.
    /// @param y Button top Y coordinate.
    /// @param w Button width.
    /// @param h Button height.
    /// @param s HiDPI scale factor.
    /// @param label Short button caption.
    /// @param selected True when keyboard-focused.
    /// @param isConsent True for the Allow button with copper outline styling.
    private func RenderButton(
        win BasaltWindow,
        x uint32,
        y uint32,
        w uint32,
        h uint32,
        s uint32,
        label string,
        selected bool,
        isConsent bool
    ) void {
        let border = if isConsent || selected {
            _theme.AccentCopper()
        } else {
            _theme.Border()
        }
        let bg = if selected {
            _theme.HoverBg()
        } else {
            _theme.CardBg()
        }
        let fg = if isConsent {
            _theme.AccentCopper()
        } else {
            _theme.TextPrimary()
        }
        BasaltDesktopCanvas.FillRoundedRect(win, int32(x), int32(y), w, h, 4U * s, s, bg, border)
        let tw = BasaltDesktopCanvas.MeasureTextWidth(label, s)
        let tx = x + BasaltDesktopWire.CenterCoord(w, tw)
        BasaltDesktopCanvas.DrawTextAa(win, int32(tx), int32(y + (9U * s)), label, fg, s)
    }

    /// Copies UTF-8 bytes from a client ring slice while replacing control characters with spaces.
    /// @param srcBase Mapped ring path base virtual address.
    /// @param offset Offset inside the ring path buffer.
    /// @param length Byte count to read.
    /// @param dst Destination byte array.
    /// @param dstCap Maximum bytes writable into <paramref name="dst"/>.
    /// @returns Exact byte count copied.
    private func CopySanitizedUtf8(srcBase uint64, offset uint64, length int32, dst[]uint8, dstCap int32) int32 {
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
