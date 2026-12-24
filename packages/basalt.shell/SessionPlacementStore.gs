package Basalt.Sip.Shell

import Basalt.Desktop.Sdk
import Basalt.Sdk
import Basalt.Sip.Common

/// Instance-scoped store persisting per-app window placements (`/data/placements.cfg`) and opt-in restart session restore candidates (`/data/session.cfg`) across any installed package.
public class SessionPlacementStore {
    /// Stride in bytes of one fixed binary placement record (`hash64 + x + y + w + h + state + valid`).
    private const PlacementRecordBytes int32 = 32

    /// Upper anti-DoS cap on persisted per-app placement records (128 * 32 = 4 KB).
    private const MaxPlacementsCap int32 = 128

    /// Upper anti-DoS cap on dynamically tracked seen window IDs.
    private const MaxSeenWindowsCap int32 = 512

    /// Upper anti-DoS cap on session restore candidates.
    private const MaxRestoreCap int32 = 64

    /// Stride in bytes of each stored restore candidate package ID.
    public const RestoreIdStride int32 = 48

    /// Maximum bytes serialized to `/data/session.cfg`.
    private const SessionFileMaxBytes int32 = 2048

    /// Number of valid placement records currently loaded.
    public var PlacementCount int32 = 0

    /// Current allocated capacity of the growable placement arrays.
    private var _placeCap int32 = 16

    /// Per-record 64-bit FNV-1a package group tag.
    private var _placeHash[]uint64 = [16]uint64{}

    /// Per-record saved floating X coordinate.
    private var _placeX[]uint32 = [16]uint32{}

    /// Per-record saved floating Y coordinate.
    private var _placeY[]uint32 = [16]uint32{}

    /// Per-record saved floating width.
    private var _placeW[]uint32 = [16]uint32{}

    /// Per-record saved floating height.
    private var _placeH[]uint32 = [16]uint32{}

    /// Per-record saved window state (`WindowStateFloating` or `WindowStateMaximized`).
    private var _placeState[]uint32 = [16]uint32{}

    /// Number of eligible session restore candidates loaded from `/data/session.cfg`.
    public var RestorePkgCount int32 = 0

    /// Current allocated capacity of the growable restore candidate arrays.
    private var _restoreCap int32 = 16

    /// Flat ASCII package ID buffer for restore candidates (`_restoreCap * RestoreIdStride`).
    public var RestorePkgIds[]uint8 = [768]uint8{}

    /// Valid byte lengths of each entry in <see cref="RestorePkgIds"/>.
    public var RestorePkgLens[]int32 = [16]int32{}

    /// User selection toggles for each restore candidate (defaulting to false).
    public var RestoreSelected[]bool = [16]bool{}

    /// Tracks which compositor window IDs have already received initial placement application.
    private var _seenWinIds[]uint32 = [64]uint32{}

    /// Tracks the owning catalog app index for each seen window ID.
    private var _seenWinApp[]int32 = [64]int32{}

    /// Current allocated capacity of <see cref="_seenWinIds"/>.
    private var _seenCap int32 = 64

    /// Count of active tracked window IDs in <see cref="_seenWinIds"/>.
    private var _seenCount int32 = 0

    /// Shared shell catalog state reference.
    private var _catalog ShellCatalogState

    /// Scoped `/apps/basalt.shell` filesystem client, or nil when unavailable.
    private var _appFs BasaltFs? = nil

    /// Reusable 4 KB serialization buffer for `/data/placements.cfg`.
    private var _placeBuf[]uint8 = [4096]uint8{}

    /// Reusable 2 KB serialization buffer for `/data/session.cfg`.
    private var _sessionBuf[]uint8 = [2048]uint8{}

    /// Initializes a new placement and session restore store bound to <paramref name="catalog"/>.
    /// @param catalog Active <see cref="ShellCatalogState"/> instance.
    public init(catalog ShellCatalogState) {
        _catalog = catalog
    }

    /// Initializes the store with <paramref name="appFs"/> and loads any persisted placements.
    /// @param appFs Optional scoped filesystem client.
    public func Initialize(appFs BasaltFs?) void {
        _appFs = appFs
        PlacementCount = 0
        RestorePkgCount = 0
        _seenCount = 0
        LoadPlacements()
    }

    /// Clears tracked seen window IDs after a compositor restart while keeping persisted placements intact.
    public func ResetSeenWindows() void {
        _seenCount = 0
    }

    /// Loads per-app placement records from `/data/placements.cfg`.
    public func LoadPlacements() void {
        PlacementCount = 0
        let fs BasaltFs? = _appFs
        if fs == nil {
            return
        }
        var n int32 = 0
        if fs.ReadAllBytes("/data/placements.cfg", _placeBuf, out n) != SipServiceProtocol.RpcOk ||
            n < PlacementRecordBytes {
            return
        }
        var off int32 = 0
        while (off + PlacementRecordBytes) <= n && PlacementCount < MaxPlacementsCap {
            let valid = ReadU32Le(_placeBuf, off + 28)
            if valid != 0U && EnsurePlacementCapacity(PlacementCount + 1) {
                let idx = PlacementCount
                _placeHash[idx] = ReadU64Le(_placeBuf, off)
                _placeX[idx] = ReadU32Le(_placeBuf, off + 8)
                _placeY[idx] = ReadU32Le(_placeBuf, off + 12)
                _placeW[idx] = ReadU32Le(_placeBuf, off + 16)
                _placeH[idx] = ReadU32Le(_placeBuf, off + 20)
                _placeState[idx] = ReadU32Le(_placeBuf, off + 24)
                PlacementCount = idx + 1
            }
            off = off + PlacementRecordBytes
        }
    }

    /// Persists all loaded placement records into `/data/placements.cfg`.
    public func SavePlacements() void {
        let fs BasaltFs? = _appFs
        if fs == nil {
            return
        }
        let totalBytes = PlacementCount * PlacementRecordBytes
        var i int32 = 0
        while i < totalBytes {
            _placeBuf[i] = 0U
            i = i + 1
        }
        var r int32 = 0
        while r < PlacementCount && r < MaxPlacementsCap {
            let off = r * PlacementRecordBytes
            WriteU64Le(_placeBuf, off, _placeHash[r])
            WriteU32Le(_placeBuf, off + 8, _placeX[r])
            WriteU32Le(_placeBuf, off + 12, _placeY[r])
            WriteU32Le(_placeBuf, off + 16, _placeW[r])
            WriteU32Le(_placeBuf, off + 20, _placeH[r])
            WriteU32Le(_placeBuf, off + 24, _placeState[r])
            WriteU32Le(_placeBuf, off + 28, 1U)
            r = r + 1
        }
        let _ = fs.WriteAllBytes("/data", "placements.cfg", _placeBuf, totalBytes)
    }

    /// Updates or inserts a placement record keyed by <paramref name="appGroupTag"/> (never storing minimized state).
    /// @param appGroupTag 64-bit canonical package group tag.
    /// @param x Floating X coordinate.
    /// @param y Floating Y coordinate.
    /// @param w Floating width.
    /// @param h Floating height.
    /// @param state Window state (`WindowStateMaximized` preserved, otherwise `WindowStateFloating`).
    public func RecordPlacement(appGroupTag uint64, x uint32, y uint32, w uint32, h uint32, state uint32) void {
        if appGroupTag == 0UL || w < 100U || h < 80U {
            return
        }
        let effState = if state == VulkanCapsuleProtocol.WindowStateMaximized {
            VulkanCapsuleProtocol.WindowStateMaximized
        } else {
            VulkanCapsuleProtocol.WindowStateFloating
        }
        var idx = FindPlacementByHash(appGroupTag)
        if idx < 0 {
            if !EnsurePlacementCapacity(PlacementCount + 1) {
                return
            }
            idx = PlacementCount
            PlacementCount = PlacementCount + 1
        }
        _placeHash[idx] = appGroupTag
        _placeX[idx] = x
        _placeY[idx] = y
        _placeW[idx] = w
        _placeH[idx] = h
        _placeState[idx] = effState
    }

    /// Looks up a saved placement record by <paramref name="appGroupTag"/>.
    /// @param appGroupTag 64-bit canonical package group tag.
    /// @param outX Receives saved X coordinate.
    /// @param outY Receives saved Y coordinate.
    /// @param outW Receives saved width.
    /// @param outH Receives saved height.
    /// @param outState Receives saved state (`Floating` or `Maximized`).
    /// @returns True when a saved placement exists.
    public func TryGetPlacement(
        appGroupTag uint64,
        out outX uint32,
        out outY uint32,
        out outW uint32,
        out outH uint32,
        out outState uint32
    ) bool {
        outX = 0U
        outY = 0U
        outW = 0U
        outH = 0U
        outState = VulkanCapsuleProtocol.WindowStateFloating
        let idx = FindPlacementByHash(appGroupTag)
        if idx < 0 {
            return false
        }
        outX = _placeX[idx]
        outY = _placeY[idx]
        outW = _placeW[idx]
        outH = _placeH[idx]
        outState = _placeState[idx]
        return true
    }

    /// Applies saved or offset placement to newly opened cataloged app windows and saves updated floating bounds.
    /// @param control Connected privileged `UI.COMP` shell control session.
    /// @param deskW Desktop width in pixels.
    /// @param deskH Desktop height in pixels.
    /// @param scale HiDPI scale factor.
    public func OnWindowsRefreshed(control BasaltShellControlSession, deskW uint32, deskH uint32, scale uint32) void {
        var dirty = false
        var i int32 = 0
        while i < _catalog.WindowCount {
            let info = _catalog.Windows[i]
            let isOverlay = (
                info.Flags & (
                    VulkanCapsuleProtocol.WindowFlagShellOverlay | VulkanCapsuleProtocol.WindowFlagTrustedOverlay
                )
            ) != 0U
            if isOverlay || info.IsChromeless {
                i = i + 1
                continue
            }
            let appIdx = _catalog.MatchWindowToApp(info)
            if appIdx < 0 {
                i = i + 1
                continue
            }
            let tag = _catalog.AppGroupTags[appIdx]
            if tag == 0UL {
                i = i + 1
                continue
            }
            if !IsWindowSeen(info.WindowId) {
                MarkWindowSeen(info.WindowId, appIdx)
                let priorWinIdx = FindPriorWindowOfApp(info.WindowId, appIdx)
                if priorWinIdx >= 0 {
                    let prev = _catalog.Windows[priorWinIdx]
                    let step = 28U * scale
                    let nx = if (uint64(prev.X) + uint64(step) + uint64(info.Width)) < uint64(deskW) {
                        prev.X + step
                    } else {
                        24U * scale
                    }
                    let ny = if (uint64(prev.Y) + uint64(step) + uint64(info.Height)) < uint64(deskH) {
                        prev.Y + step
                    } else {
                        36U * scale
                    }
                    let _ = control.MoveWindow(info.WindowId, nx, ny)
                } else {
                    var sx uint32 = 0U
                    var sy uint32 = 0U
                    var sw uint32 = 0U
                    var sh uint32 = 0U
                    var sst uint32 = 0U
                    if TryGetPlacement(tag, out sx, out sy, out sw, out sh, out sst) {
                        let cw = if sw > deskW {
                            deskW
                        } else {
                            sw
                        }
                        let maxCh = if deskH > (48U * scale) {
                            deskH - (48U * scale)
                        } else {
                            deskH
                        }
                        let ch = if sh > maxCh {
                            maxCh
                        } else {
                            sh
                        }
                        let cx = if (uint64(sx) + uint64(cw)) > uint64(deskW) {
                            if deskW > cw {
                                deskW - cw
                            } else {
                                0U
                            }
                        } else {
                            sx
                        }
                        let cy = if (uint64(sy) + uint64(ch)) > uint64(deskH) {
                            if deskH > ch {
                                deskH - ch
                            } else {
                                24U * scale
                            }
                        } else {
                            sy
                        }
                        if cw >= 100U && ch >= 80U {
                            let _ = control.ResizeWindow(info.WindowId, cw, ch)
                            let _ = control.MoveWindow(info.WindowId, cx, cy)
                            if sst == VulkanCapsuleProtocol.WindowStateMaximized {
                                let _ = control.SetWindowState(
                                    info.WindowId,
                                    VulkanCapsuleProtocol.WindowActionMaximize
                                )
                            }
                        }
                    }
                }
            } else if info.WindowState == VulkanCapsuleProtocol.WindowStateFloating && !info.IsDisplaced {
                let idx = FindPlacementByHash(tag)
                if idx < 0 ||
                    _placeX[idx] != info.X ||
                    _placeY[idx] != info.Y ||
                    _placeW[idx] != info.Width ||
                    _placeH[idx] != info.Height ||
                    _placeState[idx] != VulkanCapsuleProtocol
                    .WindowStateFloating {
                    RecordPlacement(
                        tag,
                        info.X,
                        info.Y,
                        info.Width,
                        info.Height,
                        VulkanCapsuleProtocol.WindowStateFloating
                    )
                    dirty = true
                }
            } else if info.WindowState == VulkanCapsuleProtocol.WindowStateMaximized {
                let idx = FindPlacementByHash(tag)
                if idx >= 0 && _placeState[idx] != VulkanCapsuleProtocol.WindowStateMaximized {
                    _placeState[idx] = VulkanCapsuleProtocol.WindowStateMaximized
                    dirty = true
                }
            }
            i = i + 1
        }
        PruneClosedWindows()
        if dirty {
            SavePlacements()
        }
    }

    /// Saves currently open eligible cataloged apps (excluding `basalt.terminal`) into `/data/session.cfg` for opt-in restart restore.
    public func SaveCleanSession() void {
        let fs BasaltFs? = _appFs
        if fs == nil {
            return
        }
        var len int32 = 0
        var a int32 = 0
        while a < _catalog.AppCount {
            let idLen = _catalog.AppIdLens[a]
            let idOff = a * ShellCatalogState.AppIdStride
            if _catalog.AppWinCount[a] > 0 && idLen > 0 && !BasaltDesktopFormat.SliceEqualsLiteralIgnoreCase(
                _catalog.AppIds,
                idOff,
                idLen,
                "basalt.terminal"
            ) {
                if (len + idLen + 1) <= SessionFileMaxBytes {
                    var k int32 = 0
                    while k < idLen {
                        _sessionBuf[len] = _catalog.AppIds[idOff + k]
                        len = len + 1
                        k = k + 1
                    }
                    _sessionBuf[len] = 10U
                    len = len + 1
                }
            }
            a = a + 1
        }
        let _ = fs.WriteAllBytes("/data", "session.cfg", _sessionBuf, len)
        SavePlacements()
    }

    /// Loads pending restore candidates from `/data/session.cfg` with all selections defaulting to false, then clears the file.
    public func LoadPendingSession() void {
        RestorePkgCount = 0
        let fs BasaltFs? = _appFs
        if fs == nil {
            return
        }
        var n int32 = 0
        if fs.ReadAllBytes("/data/session.cfg", _sessionBuf, out n) != SipServiceProtocol.RpcOk || n <= 0 {
            return
        }
        ParseSessionCandidates(_sessionBuf, n)
        let _ = fs.WriteAllBytes("/data", "session.cfg", _sessionBuf, 0)
    }

    /// Parses newline-delimited package IDs from <paramref name="buf"/> into <see cref="RestorePkgIds"/> with selections unchecked.
    /// @param buf Source ASCII buffer.
    /// @param len Valid byte length.
    public func ParseSessionCandidates(buf[]uint8, len int32) void {
        RestorePkgCount = 0
        var pos int32 = 0
        while pos < len && RestorePkgCount < MaxRestoreCap {
            let start = pos
            while pos < len && buf[pos] != 10U && buf[pos] != 13U {
                pos = pos + 1
            }
            let itemLen = pos - start
            if itemLen >= 3 && itemLen <= RestoreIdStride && !BasaltDesktopFormat.SliceEqualsLiteralIgnoreCase(
                buf,
                start,
                itemLen,
                "basalt.terminal"
            ) &&
                EnsureRestoreCapacity(RestorePkgCount + 1) {
                let slot = RestorePkgCount
                var c int32 = 0
                while c < itemLen {
                    RestorePkgIds[(slot * RestoreIdStride) + c] = buf[start + c]
                    c = c + 1
                }
                RestorePkgLens[slot] = itemLen
                RestoreSelected[slot] = false
                RestorePkgCount = slot + 1
            }
            while pos < len && (buf[pos] == 10U || buf[pos] == 13U) {
                pos = pos + 1
            }
        }
    }

    /// Launches any restore candidate at <paramref name="idx"/> detached via `SUP.DIR` without hardcoded whitelists.
    /// @param dir Connected `SUP.DIR` session.
    /// @param idx Candidate slot index (`0..RestorePkgCount-1`).
    /// @returns Signed RPC status code (0 on success).
    public func LaunchRestoreCandidate(dir ServiceSession, idx int32) int32 {
        if idx < 0 || idx >= RestorePkgCount || RestorePkgLens[idx] <= 0 {
            return SipServiceProtocol.RpcErrInvalid
        }
        var launchTag uint64 = 0UL
        return BasaltDesktopWire.LaunchPackageDetached(
            dir,
            RestorePkgIds,
            idx * RestoreIdStride,
            RestorePkgLens[idx],
            out launchTag
        )
    }

    /// Searches <see cref="_placeHash"/> for <paramref name="hash"/>.
    /// @param hash 64-bit FNV-1a package group tag.
    /// @returns Slot index, or `-1`.
    private func FindPlacementByHash(hash uint64) int32 {
        var i int32 = 0
        while i < PlacementCount {
            if _placeHash[i] == hash {
                return i
            }
            i = i + 1
        }
        return -1
    }

    /// Returns true when <paramref name="winId"/> has already had initial placement applied.
    /// @param winId One-based compositor window identifier.
    /// @returns True when already tracked.
    private func IsWindowSeen(winId uint32) bool {
        var i int32 = 0
        while i < _seenCount {
            if _seenWinIds[i] == winId {
                return true
            }
            i = i + 1
        }
        return false
    }

    /// Records <paramref name="winId"/> as tracked for <paramref name="appIdx"/>, growing the seen array dynamically.
    /// @param winId One-based compositor window identifier.
    /// @param appIdx Owning catalog app slot index.
    private func MarkWindowSeen(winId uint32, appIdx int32) void {
        if !EnsureSeenCapacity(_seenCount + 1) {
            return
        }
        _seenWinIds[_seenCount] = winId
        _seenWinApp[_seenCount] = appIdx
        _seenCount = _seenCount + 1
    }

    /// Returns the index in <see cref="ShellCatalogState.Windows"/> of another open window owned by <paramref name="appIdx"/>.
    /// @param winId Newly opened window identifier to skip.
    /// @param appIdx Owning catalog app slot index.
    /// @returns Window array index, or `-1` when this is the first open window for the app.
    private func FindPriorWindowOfApp(winId uint32, appIdx int32) int32 {
        var i int32 = 0
        while i < _catalog.WindowCount {
            let info = _catalog.Windows[i]
            if info.WindowId != winId && _catalog.WindowBelongsToApp(info, appIdx) {
                return i
            }
            i = i + 1
        }
        return -1
    }

    /// Removes closed windows from <see cref="_seenWinIds"/>.
    private func PruneClosedWindows() void {
        var w int32 = 0
        while w < _seenCount {
            let id = _seenWinIds[w]
            var alive = false
            var i int32 = 0
            while i < _catalog.WindowCount {
                if _catalog.Windows[i].WindowId == id {
                    alive = true
                    break
                }
                i = i + 1
            }
            if !alive {
                _seenCount = _seenCount - 1
                _seenWinIds[w] = _seenWinIds[_seenCount]
                _seenWinApp[w] = _seenWinApp[_seenCount]
            } else {
                w = w + 1
            }
        }
    }

    /// Ensures the growable placement table holds at least <paramref name="minCap"/> entries.
    /// @param minCap Minimum required placement record capacity.
    /// @returns True when capacity is available.
    private func EnsurePlacementCapacity(minCap int32) bool {
        if minCap <= _placeCap {
            return true
        }
        if minCap > MaxPlacementsCap {
            return false
        }
        var nextCap = _placeCap * 2
        while nextCap < minCap {
            nextCap = nextCap * 2
        }
        if nextCap > MaxPlacementsCap {
            nextCap = MaxPlacementsCap
        }
        let nHash = [nextCap]uint64{}
        let nX = [nextCap]uint32{}
        let nY = [nextCap]uint32{}
        let nW = [nextCap]uint32{}
        let nH = [nextCap]uint32{}
        let nSt = [nextCap]uint32{}
        var i int32 = 0
        while i < PlacementCount {
            nHash[i] = _placeHash[i]
            nX[i] = _placeX[i]
            nY[i] = _placeY[i]
            nW[i] = _placeW[i]
            nH[i] = _placeH[i]
            nSt[i] = _placeState[i]
            i = i + 1
        }
        let oHash = _placeHash
        let oX = _placeX
        let oY = _placeY
        let oW = _placeW
        let oH = _placeH
        let oSt = _placeState
        _placeHash = nHash
        _placeX = nX
        _placeY = nY
        _placeW = nW
        _placeH = nH
        _placeState = nSt
        _placeCap = nextCap
        SipHeap.Release(oHash)
        SipHeap.Release(oX)
        SipHeap.Release(oY)
        SipHeap.Release(oW)
        SipHeap.Release(oH)
        SipHeap.Release(oSt)
        return true
    }

    /// Ensures the growable seen-window tracking arrays hold at least <paramref name="minCap"/> entries.
    /// @param minCap Minimum required seen-window capacity.
    /// @returns True when capacity is available.
    private func EnsureSeenCapacity(minCap int32) bool {
        if minCap <= _seenCap {
            return true
        }
        if minCap > MaxSeenWindowsCap {
            return false
        }
        var nextCap = _seenCap * 2
        while nextCap < minCap {
            nextCap = nextCap * 2
        }
        if nextCap > MaxSeenWindowsCap {
            nextCap = MaxSeenWindowsCap
        }
        let nIds = [nextCap]uint32{}
        let nApp = [nextCap]int32{}
        var i int32 = 0
        while i < _seenCount {
            nIds[i] = _seenWinIds[i]
            nApp[i] = _seenWinApp[i]
            i = i + 1
        }
        let oIds = _seenWinIds
        let oApp = _seenWinApp
        _seenWinIds = nIds
        _seenWinApp = nApp
        _seenCap = nextCap
        SipHeap.Release(oIds)
        SipHeap.Release(oApp)
        return true
    }

    /// Ensures the growable session restore candidate arrays hold at least <paramref name="minCap"/> entries.
    /// @param minCap Minimum required candidate capacity.
    /// @returns True when capacity is available.
    private func EnsureRestoreCapacity(minCap int32) bool {
        if minCap <= _restoreCap {
            return true
        }
        if minCap > MaxRestoreCap {
            return false
        }
        var nextCap = _restoreCap * 2
        while nextCap < minCap {
            nextCap = nextCap * 2
        }
        if nextCap > MaxRestoreCap {
            nextCap = MaxRestoreCap
        }
        let nIds = [nextCap * RestoreIdStride]uint8{}
        let nLens = [nextCap]int32{}
        let nSel = [nextCap]bool{}
        var i int32 = 0
        while i < RestorePkgCount {
            var c int32 = 0
            while c < RestoreIdStride {
                nIds[(i * RestoreIdStride) + c] = RestorePkgIds[(i * RestoreIdStride) + c]
                c = c + 1
            }
            nLens[i] = RestorePkgLens[i]
            nSel[i] = RestoreSelected[i]
            i = i + 1
        }
        let oIds = RestorePkgIds
        let oLens = RestorePkgLens
        let oSel = RestoreSelected
        RestorePkgIds = nIds
        RestorePkgLens = nLens
        RestoreSelected = nSel
        _restoreCap = nextCap
        SipHeap.Release(oIds)
        SipHeap.Release(oLens)
        SipHeap.Release(oSel)
        return true
    }

    /// Reads a little-endian 32-bit unsigned integer from <paramref name="buf"/>.
    /// @param buf Source buffer.
    /// @param off Byte offset.
    /// @returns Decoded uint32 value.
    private func ReadU32Le(buf[]uint8, off int32) uint32 -> uint32(buf[off]) |
    (uint32(buf[off + 1]) << 8) |
    (uint32(buf[off + 2]) << 16) |
    (uint32(buf[off + 3]) << 24)

    /// Writes a little-endian 32-bit unsigned integer into <paramref name="buf"/>.
    /// @param buf Destination buffer.
    /// @param off Byte offset.
    /// @param val Value to encode.
    private func WriteU32Le(buf[]uint8, off int32, val uint32) void {
        buf[off] = uint8(val & 0xFFU)
        buf[off + 1] = uint8((val >> 8) & 0xFFU)
        buf[off + 2] = uint8((val >> 16) & 0xFFU)
        buf[off + 3] = uint8((val >> 24) & 0xFFU)
    }

    /// Reads a little-endian 64-bit unsigned integer from <paramref name="buf"/>.
    /// @param buf Source buffer.
    /// @param off Byte offset.
    /// @returns Decoded uint64 value.
    private func ReadU64Le(buf[]uint8, off int32) uint64 -> uint64(ReadU32Le(buf, off)) |
    (uint64(ReadU32Le(buf, off + 4)) << 32)

    /// Writes a little-endian 64-bit unsigned integer into <paramref name="buf"/>.
    /// @param buf Destination buffer.
    /// @param off Byte offset.
    /// @param val Value to encode.
    private func WriteU64Le(buf[]uint8, off int32, val uint64) void {
        WriteU32Le(buf, off, uint32(val & 0xFFFFFFFFUL))
        WriteU32Le(buf, off + 4, uint32(val >> 32))
    }
}
