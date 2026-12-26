package Basalt.Sip.Compositor

import Basalt.Desktop.Sdk
import Basalt.Sdk
import Basalt.Sip.Common

/// Manages compositor desktop swapchains, dynamically scaled client window tables, double-buffered scissor damage tracking, Vulkan command recording, and resilient GPU.VK reconnects.
public shared class CompositorScene {
    /// Initial dynamically growable compositor window slot table capacity.
    private const InitialWindowCapacity int32 = 32

    /// Maximum concurrently open windows allowed for an unprivileged client session.
    public const MaxWindowsPerClient int32 = 16

    /// Maximum concurrently open windows allowed for a privileged Base OS or shell client session.
    private const MaxWindowsPerPrivilegedClient int32 = 256

    /// Maximum supported swapchain VMO byte length per window surface (64 MB).
    private const MaxSwapchainBytes uint64 = 67108864UL

    /// Maximum page-aligned output VMO byte length accepted by `CompOpListWindows` (64 KB = 512 records).
    private const MaxListWindowsVmoBytes uint64 = 65536UL

    /// Byte length of the compositor Vulkan command buffer VMO (64 KB).
    private const CmdBufBytes uint64 = 65536UL

    /// Maximum command-buffer write offset leaving room for the mandatory 16-byte VkCmdEndRendering packet.
    private const CmdBufWriteLimit uint64 = 65520UL

    /// Maximum UTF-8 window title byte length stored per window slot.
    private const MaxTitleBytes int32 = 64

    /// Current allocated capacity of the dynamically growable window tables.
    public var WindowCapacity int32 = 32

    /// Active desktop scanout width in pixels (640 in non-interactive mode or native display width in interactive mode).
    public var ActiveWidth uint32 = VulkanCapsuleProtocol.DesktopWidth

    /// Active desktop scanout height in pixels (480 in non-interactive mode or native display height in interactive mode).
    public var ActiveHeight uint32 = VulkanCapsuleProtocol.DesktopHeight

    /// Active desktop scanout stride in bytes.
    public var ActiveStrideBytes uint32 = VulkanCapsuleProtocol.DesktopStrideBytes

    /// Active page-aligned desktop scanout swapchain VMO byte length.
    public var ActiveByteLength uint64 = VulkanCapsuleProtocol.DesktopByteLength

    /// Active integer HiDPI UI scaling factor (2 when ActiveWidth >= 1920, otherwise 1).
    public var UiScale uint32 = 1U

    /// True when running in full-resolution interactive desktop mode.
    public var InteractiveMode bool = false

    /// Cumulative composited desktop frame counter.
    public var CompositedFrames uint64 = 0UL

    /// Cumulative count of composited frames that used partial scissor damage tracking instead of full-screen repaint.
    public var PartialDamageFrames uint64 = 0UL

    /// Elapsed TSC cycles spent composing and presenting the most recent desktop frame.
    public var LastFrameCycles uint64 = 0UL

    /// Peak TSC cycles observed across all composited desktop frames since initialization.
    public var MaxFrameCycles uint64 = 0UL

    /// FNV-1a 64-bit digest of the most recently presented desktop scanout frame.
    public var LastFrameHash uint64 = 0UL

    /// Active hardware backend kind reported by GPU.VK.
    public var GpuBackendKind uint32 = 0U

    /// Number of active scanout displays reported by GPU.VK (minimum 1).
    public var DisplayCount uint32 = 1U

    /// Active scanout refresh rate in millihertz reported by GPU.VK.
    public var RefreshMilliHz uint32 = 60000U

    /// Monotonic TSC timestamp of the most recently completed compositor present.
    public var LastPresentTsc uint64 = 0UL

    /// Number of transparent GPU.VK reconnects completed after driver respawns.
    public var GpuReconnectCount uint32 = 0U

    /// Current desktop cursor X coordinate updated by CompOpPointerInput or HID.IN.
    public var CursorX uint32 = 0U

    /// Current desktop cursor Y coordinate updated by CompOpPointerInput or HID.IN.
    public var CursorY uint32 = 0U

    /// One-based identifier of the currently focused compositor window, or 0 if none.
    public var FocusedWindowId uint32 = 0U

    /// One-based identifier of the window currently holding relative pointer capture, or 0 when released.
    public var CapturedWinId uint32 = 0U

    /// Software display dimming brightness percentage clamped to `10..100`.
    public var DisplayBrightness uint32 = 100U

    /// Diagnostic failure code recorded if <see cref="Initialize"/> fails.
    public var LastInitError uint64 = 0UL

    /// Connected Supervisor SUP.DIR directory session.
    private var _dirSession ServiceSession? = nil

    /// Active GPU.VK client service session.
    private var _gpuSession ServiceSession? = nil

    /// Root desktop scanout swapchain buffer 0 VMO handle.
    private var _scanoutVmo0 uint64 = 0UL

    /// Root desktop scanout swapchain buffer 1 VMO handle.
    private var _scanoutVmo1 uint64 = 0UL

    /// Registered GPU.VK image identifier for scanout buffer 0.
    private var _scanoutImg0 uint32 = 0U

    /// Registered GPU.VK image identifier for scanout buffer 1.
    private var _scanoutImg1 uint32 = 0U

    /// Root 4 KB 32x32 B8G8R8A8 alpha-blended cursor sprite VMO handle used in interactive desktop mode.
    private var _cursorVmo uint64 = 0UL

    /// Registered GPU.VK image identifier for the 32x32 cursor sprite.
    private var _cursorGpuImg uint32 = 0U

    /// Root R8_UNORM anti-aliased glyph atlas VMO handle used in interactive desktop mode.
    private var _fontAtlasVmo uint64 = 0UL

    /// Registered GPU.VK image identifier for the R8_UNORM glyph atlas.
    private var _fontAtlasGpuImg uint32 = 0U

    /// Root B8G8R8A8 procedural Fissure wallpaper VMO handle used in interactive desktop mode.
    private var _wallpaperVmo uint64 = 0UL

    /// Registered GPU.VK image identifier for the procedural Fissure wallpaper.
    private var _wallpaperGpuImg uint32 = 0U

    /// Procedural wallpaper pixel width.
    private var _wallpaperW uint32 = 0U

    /// Procedural wallpaper pixel height.
    private var _wallpaperH uint32 = 0U

    /// Page-aligned byte length of <see cref="_wallpaperVmo"/>.
    private var _wallpaperByteLen uint64 = 0UL

    /// Previous pointer button bitmask used for click and title-bar drag edge detection.
    private var _prevPointerButtons uint32 = 0U

    /// One-based identifier of the window currently hovered by the pointer, or 0.
    private var _hoverWinId uint32 = 0U

    /// Zero-based window slot currently being dragged by its title bar, or -1 when idle.
    private var _dragSlot int32 = -1

    /// Root 64 KB compositor Vulkan command buffer VMO handle.
    private var _cmdVmo uint64 = 0UL

    /// Dynamically allocated virtual base address for <see cref="_cmdVmo"/>.
    private var _cmdBufAddr uint64 = 0UL

    /// Root 4 KB compositor Vulkan timeline semaphore VMO handle.
    private var _timelineVmo uint64 = 0UL

    /// Dynamically allocated virtual base address for <see cref="_timelineVmo"/>.
    private var _timelineAddr uint64 = 0UL

    /// Registered GPU.VK timeline semaphore identifier.
    private var _gpuTimelineId uint32 = 0U

    /// Monotonic compositor timeline semaphore counter.
    private var _timelineSeq uint64 = 0UL

    /// Per-window active flags.
    private var _winActive[]uint32 = [32]uint32{}

    /// Per-window monotonically assigned non-reused identifiers (0 when slot is inactive).
    private var _winId[]uint32 = [32]uint32{}

    /// Per-window privilege flags (1 when created by a privileged Base OS or `sys.shell` caller).
    private var _winPrivileged[]uint8 = [32]uint8{}

    /// Monotonic generator for non-zero compositor window identifiers.
    private var _nextWindowId uint32 = 1U

    /// Per-window owning client session indices.
    private var _winOwner[]int32 = [32]int32{}

    /// Per-window screen X coordinates.
    private var _winX[]uint32 = [32]uint32{}

    /// Per-window screen Y coordinates.
    private var _winY[]uint32 = [32]uint32{}

    /// Per-window widths in pixels.
    private var _winW[]uint32 = [32]uint32{}

    /// Per-window heights in pixels.
    private var _winH[]uint32 = [32]uint32{}

    /// Per-window Z-order priorities (higher values composite on top).
    private var _winZ[]uint32 = [32]uint32{}

    /// Per-window creation flags (such as WindowFlagChromeless).
    private var _winFlags[]uint32 = [32]uint32{}

    /// Flat per-window 64-byte UTF-8 title storage (`WindowCapacity * 64`).
    private var _winTitleBytes[]uint8 = [2048]uint8{}

    /// Per-window UTF-8 title byte lengths (`0..64`).
    private var _winTitleLen[]uint8 = [32]uint8{}

    /// Per-window retained swapchain VMO handles.
    private var _winSurfaceVmo[]uint64 = [32]uint64{}

    /// Per-window swapchain VMO page-aligned byte lengths.
    private var _winByteLen[]uint64 = [32]uint64{}

    /// Per-window swapchain row strides in bytes.
    private var _winStride[]uint32 = [32]uint32{}

    /// Per-window attached swapchain pixel widths.
    private var _winSurfW[]uint32 = [32]uint32{}

    /// Per-window attached swapchain pixel heights.
    private var _winSurfH[]uint32 = [32]uint32{}

    /// Per-window GPU.VK registered image identifiers.
    private var _winGpuImg[]uint32 = [32]uint32{}

    /// Per-window most recently sent liveness ping nonce (0 when idle).
    private var _winPingNonce[]uint32 = [32]uint32{}

    /// Per-window TSC timestamp when the current pending ping was emitted.
    private var _winPingSentTsc[]uint64 = [32]uint64{}

    /// Per-window most recently echoed liveness pong nonce.
    private var _winLastPongNonce[]uint32 = [32]uint32{}

    /// Monotonic fallback nonce generator for compositor-initiated recovery pings.
    private var _nextPingNonce uint32 = 1U

    /// Pre-sorted active window slot indices ordered ascending by layer and Z-order for zero-allocation frame recording.
    private var _zSortedSlots[]int32 = [32]int32{}

    /// Count of active windows currently stored in <see cref="_zSortedSlots"/>.
    private var _activeWinCount int32 = 0

    /// Zero-GC multi-rectangle damage tracker for both double-buffered scanout images.
    private var _damage BasaltDamageTracker = BasaltDamageTracker()

    /// Doubles the compositor window tables and synchronizes workspace and layout modules while recycling superseded arrays via <see cref="SipHeap"/>.
    private func GrowWindowTable() void {
        let oldCap = WindowCapacity
        let nextCap = oldCap * 2
        let nextActive = [nextCap]uint32{}
        let nextId = [nextCap]uint32{}
        let nextPriv = [nextCap]uint8{}
        let nextOwner = [nextCap]int32{}
        let nextX = [nextCap]uint32{}
        let nextY = [nextCap]uint32{}
        let nextW = [nextCap]uint32{}
        let nextH = [nextCap]uint32{}
        let nextZ = [nextCap]uint32{}
        let nextFlags = [nextCap]uint32{}
        let nextTitleBytes = [nextCap * MaxTitleBytes]uint8{}
        let nextTitleLen = [nextCap]uint8{}
        let nextSurfVmo = [nextCap]uint64{}
        let nextByteLen = [nextCap]uint64{}
        let nextStride = [nextCap]uint32{}
        let nextSurfW = [nextCap]uint32{}
        let nextSurfH = [nextCap]uint32{}
        let nextGpuImg = [nextCap]uint32{}
        let nextPing = [nextCap]uint32{}
        let nextPingTsc = [nextCap]uint64{}
        let nextPong = [nextCap]uint32{}
        let nextZSorted = [nextCap]int32{}

        var i int32 = 0
        while i < oldCap {
            nextActive[i] = _winActive[i]
            nextId[i] = _winId[i]
            nextPriv[i] = _winPrivileged[i]
            nextOwner[i] = _winOwner[i]
            nextX[i] = _winX[i]
            nextY[i] = _winY[i]
            nextW[i] = _winW[i]
            nextH[i] = _winH[i]
            nextZ[i] = _winZ[i]
            nextFlags[i] = _winFlags[i]
            nextTitleLen[i] = _winTitleLen[i]
            nextSurfVmo[i] = _winSurfaceVmo[i]
            nextByteLen[i] = _winByteLen[i]
            nextStride[i] = _winStride[i]
            nextSurfW[i] = _winSurfW[i]
            nextSurfH[i] = _winSurfH[i]
            nextGpuImg[i] = _winGpuImg[i]
            nextPing[i] = _winPingNonce[i]
            nextPingTsc[i] = _winPingSentTsc[i]
            nextPong[i] = _winLastPongNonce[i]
            nextZSorted[i] = _zSortedSlots[i]
            i = i + 1
        }
        while i < nextCap {
            nextOwner[i] = -1
            i = i + 1
        }
        let oldTitleTotal = oldCap * MaxTitleBytes
        var t int32 = 0
        while t < oldTitleTotal {
            nextTitleBytes[t] = _winTitleBytes[t]
            t = t + 1
        }

        let oldActive = _winActive
        let oldId = _winId
        let oldPriv = _winPrivileged
        let oldOwner = _winOwner
        let oldX = _winX
        let oldY = _winY
        let oldW = _winW
        let oldH = _winH
        let oldZ = _winZ
        let oldFlags = _winFlags
        let oldTitleBytes = _winTitleBytes
        let oldTitleLen = _winTitleLen
        let oldSurfVmo = _winSurfaceVmo
        let oldByteLen = _winByteLen
        let oldStride = _winStride
        let oldSurfW = _winSurfW
        let oldSurfH = _winSurfH
        let oldGpuImg = _winGpuImg
        let oldPing = _winPingNonce
        let oldPingTsc = _winPingSentTsc
        let oldPong = _winLastPongNonce
        let oldZSorted = _zSortedSlots

        _winActive = nextActive
        _winId = nextId
        _winPrivileged = nextPriv
        _winOwner = nextOwner
        _winX = nextX
        _winY = nextY
        _winW = nextW
        _winH = nextH
        _winZ = nextZ
        _winFlags = nextFlags
        _winTitleBytes = nextTitleBytes
        _winTitleLen = nextTitleLen
        _winSurfaceVmo = nextSurfVmo
        _winByteLen = nextByteLen
        _winStride = nextStride
        _winSurfW = nextSurfW
        _winSurfH = nextSurfH
        _winGpuImg = nextGpuImg
        _winPingNonce = nextPing
        _winPingSentTsc = nextPingTsc
        _winLastPongNonce = nextPong
        _zSortedSlots = nextZSorted
        WindowCapacity = nextCap

        CompositorWorkspaceManager.EnsureWindowCapacity(nextCap)
        CompositorLayoutEngine.EnsureWindowCapacity(nextCap)

        SipHeap.Release(oldActive)
        SipHeap.Release(oldId)
        SipHeap.Release(oldPriv)
        SipHeap.Release(oldOwner)
        SipHeap.Release(oldX)
        SipHeap.Release(oldY)
        SipHeap.Release(oldW)
        SipHeap.Release(oldH)
        SipHeap.Release(oldZ)
        SipHeap.Release(oldFlags)
        SipHeap.Release(oldTitleBytes)
        SipHeap.Release(oldTitleLen)
        SipHeap.Release(oldSurfVmo)
        SipHeap.Release(oldByteLen)
        SipHeap.Release(oldStride)
        SipHeap.Release(oldSurfW)
        SipHeap.Release(oldSurfH)
        SipHeap.Release(oldGpuImg)
        SipHeap.Release(oldPing)
        SipHeap.Release(oldPingTsc)
        SipHeap.Release(oldPong)
        SipHeap.Release(oldZSorted)
    }

    /// Stores a window UTF-8 title (up to 64 bytes) from the client ring path slice when <paramref name="titleUtf8Len"/> is non-zero, or from legacy 16-byte inline words <paramref name="title0"/> and <paramref name="title1"/>.
    /// @param slot Zero-based window slot index.
    /// @param clientRingAddr Mapped client session ring base address, or 0.
    /// @param titleUtf8Len Byte length staged at `SipServiceProtocol.RingPathOffset`, or 0 for inline words.
    /// @param title0 Legacy inline ASCII bytes 0..7.
    /// @param title1 Legacy inline ASCII bytes 8..15.
    private func StoreWindowTitle(
        slot int32,
        clientRingAddr uint64,
        titleUtf8Len uint32,
        title0 uint64,
        title1 uint64
    ) void {
        let baseOff = slot * MaxTitleBytes
        var k int32 = 0
        while k < MaxTitleBytes {
            _winTitleBytes[baseOff + k] = 0U
            k = k + 1
        }
        var written int32 = 0
        if titleUtf8Len > 0U && clientRingAddr != 0UL {
            let cap = if titleUtf8Len > uint32(MaxTitleBytes) {
                MaxTitleBytes
            } else {
                int32(titleUtf8Len)
            }
            let srcBase = clientRingAddr + SipServiceProtocol.RingPathOffset
            var i int32 = 0
            while i < cap {
                let b = SipAbi.ReadU8(srcBase + uint64(i))
                if b == 0U {
                    break
                }
                _winTitleBytes[baseOff + written] = if b < 0x20U || b == 0x7FU {
                    0x20U
                } else {
                    b
                }
                written = written + 1
                i = i + 1
            }
        } else {
            var i int32 = 0
            while i < 16 {
                let b = if i < 8 {
                    uint8((title0 >> (i * 8)) & 0xFFUL)
                } else {
                    uint8((title1 >> ((i - 8) * 8)) & 0xFFUL)
                }
                if b == 0U {
                    break
                }
                _winTitleBytes[baseOff + written] = if b < 0x20U || b == 0x7FU {
                    0x20U
                } else {
                    b
                }
                written = written + 1
                i = i + 1
            }
        }
        _winTitleLen[slot] = uint8(written)
    }

    /// Connects to GPU.VK through <paramref name="dirSession"/>, discovers display geometry, and initializes compositor swapchains and dynamic VA mappings.
    /// @param dirSession Connected Supervisor SUP.DIR service session.
    /// @param interactive True to enable full-resolution HiDPI desktop chrome, AA font atlas, and cursor overlay.
    /// @returns True when GPU.VK connected and scanout swapchains registered cleanly.
    public func Initialize(dirSession ServiceSession?, interactive bool) bool {
        LastInitError = 0UL
        _dirSession = dirSession
        if dirSession == nil {
            LastInitError = 0xDEAD3C11UL
            return false
        }
        CompositedFrames = 0UL
        PartialDamageFrames = 0UL
        LastFrameCycles = 0UL
        MaxFrameCycles = 0UL
        LastFrameHash = 0UL
        GpuBackendKind = 0U
        GpuReconnectCount = 0U
        _timelineSeq = 0UL
        _activeWinCount = 0
        _prevPointerButtons = 0U
        _hoverWinId = 0U
        _dragSlot = -1
        InteractiveMode = interactive
        CompositorWorkspaceManager.Reset()
        CompositorLayoutEngine.Reset()
        CompositorInputRouter.Reset()

        if !ConnectGpuSessionAndQueryDisplay(out var reqWidth, out var reqHeight) {
            Shutdown()
            return false
        }

        ComputeTargetDisplayGeometry(reqWidth, reqHeight, out var targetW, out var targetH, out var targetScale)
        ActiveWidth = targetW
        ActiveHeight = targetH
        ActiveStrideBytes = ActiveWidth * 4U
        ActiveByteLength = ((uint64(ActiveStrideBytes) * uint64(ActiveHeight)) + 4095UL) & 0xFFFFFFFFFFFFF000UL
        UiScale = targetScale
        CursorX = if interactive {
            ActiveWidth / 2U
        } else {
            0U
        }
        CursorY = if interactive {
            ActiveHeight / 2U
        } else {
            0U
        }
        _damage.Reset(ActiveWidth, ActiveHeight)
        MarkFullScreenDirty()

        var mapped uint64 = 0UL
        var ok bool = SipAbi.VmoCreate(ActiveByteLength, out _scanoutVmo0) == 0L
        if ok {
            ok = SipAbi.VmoCreate(ActiveByteLength, out _scanoutVmo1) == 0L
        }
        if ok {
            _cmdBufAddr = BasaltVaAllocator.Allocate(CmdBufBytes)
            ok = _cmdBufAddr != 0UL && SipAbi.VmoCreate(CmdBufBytes, out _cmdVmo) == 0L
        }
        if ok {
            ok = SipAbi.VmoMap(0UL, _cmdVmo, _cmdBufAddr, 0UL, CmdBufBytes, SipAbi.ProtReadWrite, out mapped) == 0L
            if ok {
                _cmdBufAddr = mapped
            }
        }
        if ok {
            _timelineAddr = BasaltVaAllocator.Allocate(4096UL)
            ok = _timelineAddr != 0UL && SipAbi.VmoCreate(4096UL, out _timelineVmo) == 0L
        }
        if ok {
            ok = SipAbi.VmoMap(0UL, _timelineVmo, _timelineAddr, 0UL, 4096UL, SipAbi.ProtReadWrite, out mapped) == 0L
            if ok {
                _timelineAddr = mapped
            }
        }
        if ok && interactive {
            ok = CreateCursorSpriteVmo()
        }
        if ok && interactive {
            ok = CompositorFontAtlas.CreateAtlasVmo(UiScale, out _fontAtlasVmo)
        }
        if ok && interactive {
            ok = CreateWallpaperVmo()
        }
        if !ok {
            LastInitError = 0xDEAD3C14UL
            Shutdown()
            return false
        }

        SipAbi.WriteU64(_timelineAddr + 0x00UL, 0UL)
        SipAbi.MemoryFence()

        if !RegisterAllResourcesOnActiveGpuSession(false) {
            Shutdown()
            return false
        }
        return true
    }

    /// Creates a positioned Z-ordered compositor client window and returns its monotonic WindowId.
    /// @param sessionIdx Owning client session index.
    /// @param isPrivileged True when created by a privileged Base OS or `sys.shell` caller.
    /// @param x Screen left X coordinate.
    /// @param y Screen top Y coordinate.
    /// @param w Window width in pixels.
    /// @param h Window height in pixels.
    /// @param zOrder Window Z-order priority.
    /// @param winFlags Window creation flags (such as WindowFlagChromeless).
    /// @param clientRingAddr Mapped client session ring virtual base address for reading staged UTF-8 titles.
    /// @param titleUtf8Len Byte length of staged UTF-8 title (0..64), or 0 for inline words.
    /// @param title0 First 8-byte ASCII title chunk.
    /// @param title1 Second 8-byte ASCII title chunk.
    /// @param outWinId Receives the allocated monotonic non-zero WindowId.
    /// @returns RpcOk on success, or a negative RPC error code.
    public func CreateWindow(
        sessionIdx int32,
        isPrivileged bool,
        x uint32,
        y uint32,
        w uint32,
        h uint32,
        zOrder uint32,
        winFlags uint32,
        clientRingAddr uint64,
        titleUtf8Len uint32,
        title0 uint64,
        title1 uint64,
        out outWinId uint32
    ) int32 {
        outWinId = 0U
        if w == 0U || h == 0U || w > ActiveWidth || h > ActiveHeight || x >= ActiveWidth || y >= ActiveHeight {
            return SipServiceProtocol.RpcErrInvalid
        }
        let quota = if isPrivileged {
            MaxWindowsPerPrivilegedClient
        } else {
            MaxWindowsPerClient
        }
        var slot int32 = -1
        var ownedCount int32 = 0
        var i int32 = 0
        while i < WindowCapacity {
            if _winActive[i] == 0U {
                if slot < 0 {
                    slot = i
                }
            } else if _winOwner[i] == sessionIdx {
                ownedCount = ownedCount + 1
            }
            i = i + 1
        }
        if ownedCount >= quota {
            return SipServiceProtocol.RpcErrNoSpace
        }
        if slot < 0 {
            slot = WindowCapacity
            GrowWindowTable()
        }

        var assignedId = _nextWindowId
        _nextWindowId = _nextWindowId + 1U
        if _nextWindowId == 0U {
            _nextWindowId = 1U
        }
        if assignedId == 0U {
            assignedId = _nextWindowId
            _nextWindowId = _nextWindowId + 1U
        }

        _winActive[slot] = 1U
        _winId[slot] = assignedId
        _winPrivileged[slot] = if isPrivileged {
            1U
        } else {
            0U
        }
        _winOwner[slot] = sessionIdx
        _winX[slot] = x
        _winY[slot] = y
        _winW[slot] = w
        _winH[slot] = h
        _winZ[slot] = zOrder
        _winFlags[slot] = winFlags
        StoreWindowTitle(slot, clientRingAddr, titleUtf8Len, title0, title1)
        _winSurfaceVmo[slot] = 0UL
        _winByteLen[slot] = 0UL
        _winStride[slot] = 0U
        _winSurfW[slot] = 0U
        _winSurfH[slot] = 0U
        _winGpuImg[slot] = 0U
        _winPingNonce[slot] = 0U
        _winPingSentTsc[slot] = 0UL
        _winLastPongNonce[slot] = 0U
        if (winFlags & VulkanCapsuleProtocol.WindowFlagTrustedOverlay) != 0U {
            let _ = ReleasePointerCapture()
        }
        CompositorWorkspaceManager.InitWindow(slot)
        CompositorLayoutEngine.InitWindow(slot, x, y, w, h)
        if InteractiveMode && (winFlags & VulkanCapsuleProtocol.WindowFlagChromeless) == 0U {
            var maxNormalZ uint32 = 0U
            var k int32 = 0
            while k < WindowCapacity {
                if k != slot &&
                    _winActive[k] != 0U &&
                    (_winFlags[k] & VulkanCapsuleProtocol.WindowFlagChromeless) == 0U {
                    if _winZ[k] > maxNormalZ {
                        maxNormalZ = _winZ[k]
                    }
                }
                k = k + 1
            }
            if maxNormalZ >= 0xFFFFFFF0U {
                NormalizeZOrders()
                maxNormalZ = 0U
                k = 0
                while k < WindowCapacity {
                    if k != slot &&
                        _winActive[k] != 0U &&
                        (_winFlags[k] & VulkanCapsuleProtocol.WindowFlagChromeless) == 0U {
                        if _winZ[k] > maxNormalZ {
                            maxNormalZ = _winZ[k]
                        }
                    }
                    k = k + 1
                }
            }
            _winZ[slot] = maxNormalZ + 1U
            if CompositorWorkspaceManager.GetActiveTrustedOverlaySlot() < 0 {
                let prevFocused = FocusedWindowId
                FocusedWindowId = assignedId
                if prevFocused != 0U && prevFocused != assignedId {
                    if CapturedWinId == prevFocused {
                        let _ = ReleasePointerCapture()
                    }
                    let prevSlot = FindWindowSlot(prevFocused)
                    if prevSlot >= 0 {
                        MarkWindowChromeDirty(prevSlot)
                        CompositorEventHub.Enqueue(
                            _winOwner[prevSlot],
                            prevFocused,
                            VulkanCapsuleProtocol.CompEventFocusChanged,
                            0U,
                            0U,
                            0U,
                            0U
                        )
                    }
                }
                CompositorEventHub.Enqueue(
                    sessionIdx,
                    assignedId,
                    VulkanCapsuleProtocol.CompEventFocusChanged,
                    1U,
                    0U,
                    0U,
                    0U
                )
                CompositorWorkspaceManager.TouchFocus(slot)
            }
        }
        RebuildZOrder()
        MarkWindowChromeDirty(slot)
        outWinId = assignedId
        return SipServiceProtocol.RpcOk
    }

    /// Allocates a compositor-owned root swapchain VMO, derives a non-revocable RW client grant, and attaches it to <paramref name="winId"/>.
    /// @param sessionIdx Owning client session index.
    /// @param winId Monotonic window identifier.
    /// @param strideBytes Surface row stride in bytes (4-byte aligned).
    /// @param byteLen Page-aligned surface VMO byte length.
    /// @param newW Optional replacement window width in pixels, or 0 to keep current width.
    /// @param newH Optional replacement window height in pixels, or 0 to keep current height.
    /// @param outClientGrant Receives the attenuated RW+Map+Transfer client VMO grant (without RightsManage).
    /// @returns RpcOk on success, or a negative RPC error code.
    public func AttachServerAllocatedSwapchain(
        sessionIdx int32,
        winId uint32,
        strideBytes uint32,
        byteLen uint64,
        newW uint32,
        newH uint32,
        out outClientGrant uint64
    ) int32 {
        outClientGrant = 0UL
        if winId == 0U {
            return SipServiceProtocol.RpcErrInvalid
        }
        let slot = FindWindowSlot(winId)
        if slot < 0 {
            return SipServiceProtocol.RpcErrNotFound
        }
        if _winOwner[slot] != sessionIdx {
            return SipServiceProtocol.RpcErrDenied
        }
        let hasNewDims = newW != 0U || newH != 0U
        let targetW = if hasNewDims {
            newW
        } else {
            _winW[slot]
        }
        let targetH = if hasNewDims {
            newH
        } else {
            _winH[slot]
        }
        if targetW == 0U || targetH == 0U || targetW > ActiveWidth || targetH > ActiveHeight {
            return SipServiceProtocol.RpcErrInvalid
        }
        if (strideBytes & 3U) != 0U ||
            uint64(strideBytes) < (uint64(targetW) * 4UL) ||
            (byteLen & 4095UL) != 0UL ||
            byteLen == 0UL ||
            byteLen > MaxSwapchainBytes {
            return SipServiceProtocol.RpcErrInvalid
        }
        if (uint64(strideBytes) * uint64(targetH)) > byteLen {
            return SipServiceProtocol.RpcErrInvalid
        }

        var rootVmo uint64 = 0UL
        if SipAbi.VmoCreate(byteLen, out rootVmo) != 0L || rootVmo == 0UL {
            return SipServiceProtocol.RpcErrNoSpace
        }
        let clientRights = SipAbi.RightsRead | SipAbi.RightsWrite | SipAbi.RightsMap | SipAbi.RightsTransfer
        var clientGrant uint64 = 0UL
        if SipAbi.VmoGrant(rootVmo, clientRights, out clientGrant) != 0L || clientGrant == 0UL {
            let _ = SipAbi.CapRevoke(rootVmo, 1UL)
            return SipServiceProtocol.RpcErrDenied
        }
        let st = AttachSwapchainVmo(sessionIdx, winId, rootVmo, strideBytes, byteLen, newW, newH)
        if st != SipServiceProtocol.RpcOk {
            let _ = SipAbi.CapRevoke(clientGrant, 1UL)
            let _ = SipAbi.CapRevoke(rootVmo, 1UL)
            return st
        }
        outClientGrant = clientGrant
        return SipServiceProtocol.RpcOk
    }

    /// Attaches a surface VMO handle to <paramref name="winId"/> with strict 64 MB size validation and registers it zero-copy with GPU.VK atomically.
    /// @param sessionIdx Owning client session index.
    /// @param winId Monotonic window identifier.
    /// @param surfaceVmo Surface VMO handle carrying RightsGrant.
    /// @param strideBytes Surface row stride in bytes (4-byte aligned).
    /// @param byteLen Page-aligned surface VMO byte length (1 page .. 64 MB).
    /// @param newW Optional replacement window width in pixels, or 0 to keep current width.
    /// @param newH Optional replacement window height in pixels, or 0 to keep current height.
    /// @returns RpcOk on success, or a negative RPC error code.
    public func AttachSwapchainVmo(
        sessionIdx int32,
        winId uint32,
        surfaceVmo uint64,
        strideBytes uint32,
        byteLen uint64,
        newW uint32,
        newH uint32
    ) int32 {
        if winId == 0U || surfaceVmo == 0UL {
            return SipServiceProtocol.RpcErrInvalid
        }
        let slot = FindWindowSlot(winId)
        if slot < 0 {
            return SipServiceProtocol.RpcErrNotFound
        }
        if _winOwner[slot] != sessionIdx {
            return SipServiceProtocol.RpcErrDenied
        }
        let hasNewDims = newW != 0U || newH != 0U
        let targetW = if hasNewDims {
            newW
        } else {
            _winW[slot]
        }
        let targetH = if hasNewDims {
            newH
        } else {
            _winH[slot]
        }
        if targetW == 0U || targetH == 0U || targetW > ActiveWidth || targetH > ActiveHeight {
            return SipServiceProtocol.RpcErrInvalid
        }
        if (strideBytes & 3U) != 0U ||
            uint64(strideBytes) < (uint64(targetW) * 4UL) ||
            (byteLen & 4095UL) != 0UL ||
            byteLen == 0UL ||
            byteLen > MaxSwapchainBytes {
            return SipServiceProtocol.RpcErrInvalid
        }
        if (uint64(strideBytes) * uint64(targetH)) > byteLen {
            return SipServiceProtocol.RpcErrInvalid
        }

        let oldVmo = _winSurfaceVmo[slot]
        let oldStride = _winStride[slot]
        let oldByteLen = _winByteLen[slot]
        let oldSurfW = _winSurfW[slot]
        let oldSurfH = _winSurfH[slot]
        let oldGpuImg = _winGpuImg[slot]

        _winSurfaceVmo[slot] = surfaceVmo
        _winStride[slot] = strideBytes
        _winByteLen[slot] = byteLen
        _winSurfW[slot] = targetW
        _winSurfH[slot] = targetH

        var imgId uint32 = 0U
        var st = RegisterWindowSurfaceOnGpu(slot, out imgId)
        if st == SipServiceProtocol.RpcErrPeerClosed {
            if ConnectAndRegisterGpuResources(true) {
                if _winGpuImg[slot] != 0U {
                    imgId = _winGpuImg[slot]
                    st = SipServiceProtocol.RpcOk
                } else {
                    st = RegisterWindowSurfaceOnGpu(slot, out imgId)
                }
            }
        }
        if st != SipServiceProtocol.RpcOk {
            _winSurfaceVmo[slot] = oldVmo
            _winStride[slot] = oldStride
            _winByteLen[slot] = oldByteLen
            _winSurfW[slot] = oldSurfW
            _winSurfH[slot] = oldSurfH
            _winGpuImg[slot] = oldGpuImg
            return st
        }

        _winGpuImg[slot] = imgId
        if oldGpuImg != 0U && oldGpuImg != imgId {
            UnregisterGpuImageBestEffort(oldGpuImg)
        }
        if oldVmo != 0UL {
            let _ = SipAbi.CapRevoke(oldVmo, 1UL)
        }
        if hasNewDims && (targetW != _winW[slot] || targetH != _winH[slot]) {
            MarkWindowChromeDirty(slot)
            _winW[slot] = targetW
            _winH[slot] = targetH
        }
        MarkWindowChromeDirty(slot)
        return SipServiceProtocol.RpcOk
    }

    /// Composites damaged regions of all active windows in Z-order onto the next double-buffered scanout image and presents it via GPU.VK.
    /// @param sessionIdx Calling client session index.
    /// @param winId Target window identifier triggering presentation.
    /// @param presentFlags Present flags forwarded to VkOpPresentScanout.
    /// @param dirtyXYPacked Optional window-local dirty origin (low 32 bits X, high 32 bits Y).
    /// @param dirtyWHPacked Optional window-local dirty extent (low 32 bits W, high 32 bits H, or 0 for full window chrome damage).
    /// @param outFrameSeq Receives the updated composited desktop frame sequence number.
    /// @param outFrameHash Receives the 64-bit FNV-1a digest of the composited desktop frame, or 0 when skipped.
    /// @param outDmaCmds Receives cumulative hardware VirtIO GPU DMA command count.
    /// @param outTimelineVal Receives the updated compositor timeline semaphore value.
    /// @returns RpcOk on success, or a negative RPC error code.
    public func PresentDesktop(
        sessionIdx int32,
        winId uint32,
        presentFlags uint32,
        dirtyXYPacked uint64,
        dirtyWHPacked uint64,
        out outFrameSeq uint64,
        out outFrameHash uint64,
        out outDmaCmds uint64,
        out outTimelineVal uint64
    ) int32 {
        outFrameSeq = 0UL
        outFrameHash = 0UL
        outDmaCmds = 0UL
        outTimelineVal = 0UL

        if winId == 0U {
            return SipServiceProtocol.RpcErrInvalid
        }
        let slot = FindWindowSlot(winId)
        if slot < 0 {
            return SipServiceProtocol.RpcErrNotFound
        }
        if _winOwner[slot] != sessionIdx {
            return SipServiceProtocol.RpcErrDenied
        }

        if dirtyWHPacked != 0UL {
            let subX = uint32(dirtyXYPacked & 0xFFFFFFFFUL)
            let subY = uint32(dirtyXYPacked >> 32)
            let subW = uint32(dirtyWHPacked & 0xFFFFFFFFUL)
            let subH = uint32(dirtyWHPacked >> 32)
            if subW > 0U && subH > 0U && subX < _winW[slot] && subY < _winH[slot] {
                var endX = subX + subW
                if endX > _winW[slot] || endX < subX {
                    endX = _winW[slot]
                }
                var endY = subY + subH
                if endY > _winH[slot] || endY < subY {
                    endY = _winH[slot]
                }
                MarkRectDirty(_winX[slot] + subX, _winY[slot] + subY, _winX[slot] + endX, _winY[slot] + endY)
            } else {
                MarkWindowChromeDirty(slot)
            }
        } else {
            MarkWindowChromeDirty(slot)
        }

        var st = ComposeAndPresentOnce(
            presentFlags,
            out outFrameSeq,
            out outFrameHash,
            out outDmaCmds,
            out outTimelineVal
        )
        if st == SipServiceProtocol.RpcErrDenied && PruneRevokedWindowSurfaces() {
            MarkFullScreenDirty()
            st = ComposeAndPresentOnce(
                presentFlags,
                out outFrameSeq,
                out outFrameHash,
                out outDmaCmds,
                out outTimelineVal
            )
        }
        if st == SipServiceProtocol.RpcErrPeerClosed {
            if ConnectAndRegisterGpuResources(true) {
                st = ComposeAndPresentOnce(
                    presentFlags,
                    out outFrameSeq,
                    out outFrameHash,
                    out outDmaCmds,
                    out outTimelineVal
                )
            }
        }
        return st
    }

    /// Emits `CompEventCloseRequested` to the window's owner so detached apps can exit cleanly, then destroys the window.
    /// @param sessionIdx Calling client session index, or -1 for privileged callers.
    /// @param winId One-based window identifier.
    /// @returns RpcOk on success, or a negative RPC error code.
    public func CloseWindow(sessionIdx int32, winId uint32) int32 {
        if winId == 0U {
            return SipServiceProtocol.RpcErrInvalid
        }
        let slot = FindWindowSlot(winId)
        if slot < 0 {
            return SipServiceProtocol.RpcErrNotFound
        }
        if sessionIdx >= 0 && _winOwner[slot] != sessionIdx {
            return SipServiceProtocol.RpcErrDenied
        }
        RequestCloseWindow(slot)
        return DestroyWindow(sessionIdx, winId)
    }

    /// Destroys a client window and releases its GPU.VK image registration and retained swapchain VMO grant.
    /// @param sessionIdx Calling client session index, or -1 for forced teardown.
    /// @param winId One-based window identifier.
    /// @returns RpcOk on success, or a negative RPC error code.
    public func DestroyWindow(sessionIdx int32, winId uint32) int32 {
        if winId == 0U {
            return SipServiceProtocol.RpcErrInvalid
        }
        let slot = FindWindowSlot(winId)
        if slot < 0 {
            return SipServiceProtocol.RpcErrNotFound
        }
        if sessionIdx >= 0 && _winOwner[slot] != sessionIdx {
            return SipServiceProtocol.RpcErrDenied
        }
        if _winGpuImg[slot] != 0U {
            UnregisterGpuImageBestEffort(_winGpuImg[slot])
            _winGpuImg[slot] = 0U
        }
        if _winSurfaceVmo[slot] != 0UL {
            let _ = SipAbi.CapRevoke(_winSurfaceVmo[slot], 1UL)
            _winSurfaceVmo[slot] = 0UL
        }
        MarkWindowChromeDirty(slot)
        CompositorWorkspaceManager.ResetWindow(slot)
        CompositorLayoutEngine.ResetWindow(slot)
        _winActive[slot] = 0U
        _winId[slot] = 0U
        _winPrivileged[slot] = 0U
        _winOwner[slot] = -1
        _winX[slot] = 0U
        _winY[slot] = 0U
        _winW[slot] = 0U
        _winH[slot] = 0U
        _winZ[slot] = 0U
        _winFlags[slot] = 0U
        _winTitleLen[slot] = 0U
        let titleBase = slot * MaxTitleBytes
        var tb int32 = 0
        while tb < MaxTitleBytes {
            _winTitleBytes[titleBase + tb] = 0U
            tb = tb + 1
        }
        _winByteLen[slot] = 0UL
        _winStride[slot] = 0U
        _winSurfW[slot] = 0U
        _winSurfH[slot] = 0U
        _winPingNonce[slot] = 0U
        _winPingSentTsc[slot] = 0UL
        _winLastPongNonce[slot] = 0U
        if CapturedWinId == winId {
            let _ = ReleasePointerCapture()
        }
        if _dragSlot == slot {
            _dragSlot = -1
        }
        if _hoverWinId == winId {
            _hoverWinId = 0U
        }
        let wasFocused = FocusedWindowId == winId
        if wasFocused {
            FocusedWindowId = 0U
        }
        RebuildZOrder()
        if wasFocused && InteractiveMode {
            RestoreFallbackFocusAfterHide(slot)
        }
        return SipServiceProtocol.RpcOk
    }

    /// Releases every window owned by <paramref name="sessionIdx"/>, or all windows when negative.
    /// @param sessionIdx Target client session index, or -1 for full shutdown.
    public func DestroyAllWindowsForSession(sessionIdx int32) void {
        var i int32 = 0
        while i < WindowCapacity {
            if _winActive[i] != 0U {
                if sessionIdx < 0 || _winOwner[i] == sessionIdx {
                    let _ = DestroyWindow(-1, _winId[i])
                }
            }
            i = i + 1
        }
    }

    /// Counts currently active client windows across all sessions.
    /// @returns Active window count.
    public func CountActiveWindows() uint64 {
        var count uint64 = 0UL
        var i int32 = 0
        while i < WindowCapacity {
            if _winActive[i] != 0U {
                count = count + 1UL
            }
            i = i + 1
        }
        return count
    }

    /// Unregisters all GPU.VK resources, disconnects from GPU.VK, and destroys all compositor root VMOs and VA allocations cleanly.
    public func Shutdown() void {
        DestroyAllWindowsForSession(-1)
        if let gpu = _gpuSession {
            if _scanoutImg0 != 0U {
                UnregisterGpuImageBestEffort(_scanoutImg0)
                _scanoutImg0 = 0U
            }
            if _scanoutImg1 != 0U {
                UnregisterGpuImageBestEffort(_scanoutImg1)
                _scanoutImg1 = 0U
            }
            if _cursorGpuImg != 0U {
                UnregisterGpuImageBestEffort(_cursorGpuImg)
                _cursorGpuImg = 0U
            }
            if _fontAtlasGpuImg != 0U {
                UnregisterGpuImageBestEffort(_fontAtlasGpuImg)
                _fontAtlasGpuImg = 0U
            }
            if _wallpaperGpuImg != 0U {
                UnregisterGpuImageBestEffort(_wallpaperGpuImg)
                _wallpaperGpuImg = 0U
            }
            if _gpuTimelineId != 0U {
                let _ = gpu.Call(VulkanCapsuleProtocol.VkOpDestroyTimelineSemaphore, 0U, uint64(_gpuTimelineId))
                _gpuTimelineId = 0U
            }
        }
        CloseGpuSession()

        if _timelineVmo != 0UL {
            if _timelineAddr != 0UL {
                let _ = SipAbi.VmoUnmap(0UL, _timelineVmo, _timelineAddr, 0UL, 4096UL)
                BasaltVaAllocator.Release(_timelineAddr, 4096UL)
                _timelineAddr = 0UL
            }
            let _ = SipAbi.CapRevoke(_timelineVmo, 1UL)
            _timelineVmo = 0UL
        } else if _timelineAddr != 0UL {
            BasaltVaAllocator.Release(_timelineAddr, 4096UL)
            _timelineAddr = 0UL
        }
        if _cmdVmo != 0UL {
            if _cmdBufAddr != 0UL {
                let _ = SipAbi.VmoUnmap(0UL, _cmdVmo, _cmdBufAddr, 0UL, CmdBufBytes)
                BasaltVaAllocator.Release(_cmdBufAddr, CmdBufBytes)
                _cmdBufAddr = 0UL
            }
            let _ = SipAbi.CapRevoke(_cmdVmo, 1UL)
            _cmdVmo = 0UL
        } else if _cmdBufAddr != 0UL {
            BasaltVaAllocator.Release(_cmdBufAddr, CmdBufBytes)
            _cmdBufAddr = 0UL
        }
        if _scanoutVmo0 != 0UL {
            let _ = SipAbi.CapRevoke(_scanoutVmo0, 1UL)
            _scanoutVmo0 = 0UL
        }
        if _scanoutVmo1 != 0UL {
            let _ = SipAbi.CapRevoke(_scanoutVmo1, 1UL)
            _scanoutVmo1 = 0UL
        }
        if _cursorVmo != 0UL {
            let _ = SipAbi.CapRevoke(_cursorVmo, 1UL)
            _cursorVmo = 0UL
        }
        if _fontAtlasVmo != 0UL {
            let _ = SipAbi.CapRevoke(_fontAtlasVmo, 1UL)
            _fontAtlasVmo = 0UL
        }
        if _wallpaperVmo != 0UL {
            let _ = SipAbi.CapRevoke(_wallpaperVmo, 1UL)
            _wallpaperVmo = 0UL
            _wallpaperW = 0U
            _wallpaperH = 0U
            _wallpaperByteLen = 0UL
        }
    }

    /// Composites and presents any currently accumulated desktop, cursor, or window damage rectangles.
    /// @param presentFlags Present flags forwarded to VkOpPresentScanout.
    /// @param outFrameSeq Receives the updated desktop frame sequence number.
    /// @param outFrameHash Receives the frame digest, or 0 when PresentFlagSkipHash is set.
    /// @param outDmaCmds Receives cumulative GPU present count.
    /// @param outLastCycles Receives elapsed TSC cycles for this composited frame.
    /// @returns RpcOk on success, or a negative RPC error code.
    public func PresentCurrentDesktop(
        presentFlags uint32,
        out outFrameSeq uint64,
        out outFrameHash uint64,
        out outDmaCmds uint64,
        out outLastCycles uint64
    ) int32 {
        outFrameSeq = CompositedFrames
        outFrameHash = 0UL
        outDmaCmds = 0UL
        outLastCycles = LastFrameCycles
        let backIdx = int32(CompositedFrames & 1UL)
        if _damage.GetRectCount(backIdx) == 0 {
            return SipServiceProtocol.RpcOk
        }
        var tlVal uint64 = 0UL
        var st = ComposeAndPresentOnce(presentFlags, out outFrameSeq, out outFrameHash, out outDmaCmds, out tlVal)
        if st == SipServiceProtocol.RpcErrDenied && PruneRevokedWindowSurfaces() {
            MarkFullScreenDirty()
            st = ComposeAndPresentOnce(presentFlags, out outFrameSeq, out outFrameHash, out outDmaCmds, out tlVal)
        }
        if st == SipServiceProtocol.RpcErrPeerClosed {
            if ConnectAndRegisterGpuResources(true) {
                st = ComposeAndPresentOnce(presentFlags, out outFrameSeq, out outFrameHash, out outDmaCmds, out tlVal)
            }
        }
        outLastCycles = LastFrameCycles
        return st
    }

    /// Writes 128-byte <see cref="BasaltWindowInfo"/> active window descriptor records into a caller-transferred writable VMO grant (4 KB..64 KB) mapped via <see cref="BasaltVaAllocator"/>.
    /// @param outVmoGrant Caller-transferred writable output VMO grant.
    /// @param requestedVmoBytes Caller-provided VMO byte length (0 defaults to 4096, valid range 4096..65536 page-aligned).
    /// @param outCount Receives the number of 128-byte active window records written.
    /// @returns RpcOk on success, or a negative RPC error code.
    public func ListWindows(outVmoGrant uint64, requestedVmoBytes uint64, out outCount uint64) int32 {
        outCount = 0UL
        let vmoBytes = if requestedVmoBytes == 0UL {
            4096UL
        } else {
            requestedVmoBytes
        }
        if vmoBytes < 4096UL || vmoBytes > MaxListWindowsVmoBytes || (vmoBytes & 4095UL) != 0UL {
            let _ = SipAbi.CapRevoke(outVmoGrant, 1UL)
            return SipServiceProtocol.RpcErrInvalid
        }
        let mapVa = BasaltVaAllocator.Allocate(vmoBytes)
        if mapVa == 0UL {
            let _ = SipAbi.CapRevoke(outVmoGrant, 1UL)
            return SipServiceProtocol.RpcErrNoSpace
        }
        var mapped uint64 = 0UL
        if SipAbi.VmoMap(0UL, outVmoGrant, mapVa, 0UL, vmoBytes, SipAbi.ProtReadWrite, out mapped) != 0L {
            BasaltVaAllocator.Release(mapVa, vmoBytes)
            let _ = SipAbi.CapRevoke(outVmoGrant, 1UL)
            return SipServiceProtocol.RpcErrDenied
        }
        SipAbi.MemZero(mapped, vmoBytes)
        let maxRecords = vmoBytes / BasaltWindowInfo.WireRecordBytes
        var count uint64 = 0UL
        var i int32 = 0
        while i < WindowCapacity && count < maxRecords {
            if _winActive[i] != 0U {
                let dst = mapped + (count * BasaltWindowInfo.WireRecordBytes)
                let winId = _winId[i]
                let st = CompositorLayoutEngine.GetWindowState(i)
                let ws = CompositorWorkspaceManager.GetWindowWorkspace(i)
                let pin = CompositorWorkspaceManager.GetWindowPin(i)
                let parent = CompositorWorkspaceManager.GetWindowParent(i)
                var metaFlags uint32 = 0U
                if CompositorWorkspaceManager.GetWindowAttention(i) {
                    metaFlags = metaFlags | VulkanCapsuleProtocol.WindowMetaFlagAttention
                }
                if (_winFlags[i] & VulkanCapsuleProtocol.WindowFlagAlwaysOnTop) != 0U {
                    metaFlags = metaFlags | VulkanCapsuleProtocol.WindowMetaFlagAlwaysOnTop
                }
                if st == VulkanCapsuleProtocol.WindowStateMinimized {
                    metaFlags = metaFlags | VulkanCapsuleProtocol.WindowMetaFlagMinimized
                }
                if FocusedWindowId == winId {
                    metaFlags = metaFlags | VulkanCapsuleProtocol.WindowMetaFlagFocused
                }
                let stateAndMeta = VulkanCapsuleProtocol.PackWindowStateMeta(st, pin, metaFlags)
                let titleLen = uint32(_winTitleLen[i])

                SipAbi.WriteU32(dst + 0x00UL, winId)
                SipAbi.WriteU32(dst + 0x04UL, parent)
                SipAbi.WriteU32(dst + 0x08UL, _winX[i])
                SipAbi.WriteU32(dst + 0x0CUL, _winY[i])
                SipAbi.WriteU32(dst + 0x10UL, _winW[i])
                SipAbi.WriteU32(dst + 0x14UL, _winH[i])
                SipAbi.WriteU32(dst + 0x18UL, _winZ[i])
                SipAbi.WriteU32(dst + 0x1CUL, _winFlags[i])
                SipAbi.WriteU32(dst + 0x20UL, stateAndMeta)
                SipAbi.WriteU32(dst + 0x24UL, ws)
                SipAbi.WriteU32(dst + 0x28UL, CompositorWorkspaceManager.GetWindowMruSeq(i))
                SipAbi.WriteU32(dst + 0x2CUL, titleLen)
                SipAbi.WriteU64(dst + 0x30UL, CompositorWorkspaceManager.GetWindowAppGroup(i))
                SipAbi.WriteU64(dst + 0x38UL, 0UL)

                let titleBase = i * MaxTitleBytes
                var b uint32 = 0U
                while b < titleLen && b < uint32(MaxTitleBytes) {
                    SipAbi.WriteU8(dst + 0x40UL + uint64(b), _winTitleBytes[titleBase + int32(b)])
                    b = b + 1U
                }
                count = count + 1UL
            }
            i = i + 1
        }
        SipAbi.MemoryFence()
        let _ = SipAbi.VmoUnmap(0UL, outVmoGrant, mapped, 0UL, vmoBytes)
        BasaltVaAllocator.Release(mapVa, vmoBytes)
        let _ = SipAbi.CapRevoke(outVmoGrant, 1UL)
        outCount = count
        return SipServiceProtocol.RpcOk
    }

    /// Focuses and raises <paramref name="winId"/> above all other non-chromeless windows.
    /// @param sessionIdx Calling client session index, or -1 for privileged callers.
    /// @param winId One-based window identifier.
    /// @param outNewZ Receives the updated Z-order value.
    /// @returns RpcOk on success, or a negative RPC error code.
    public func FocusWindow(sessionIdx int32, winId uint32, out outNewZ uint64) int32 {
        outNewZ = 0UL
        if winId == 0U {
            return SipServiceProtocol.RpcErrInvalid
        }
        let slot = FindWindowSlot(winId)
        if slot < 0 {
            return SipServiceProtocol.RpcErrNotFound
        }
        if sessionIdx >= 0 && _winOwner[slot] != sessionIdx {
            return SipServiceProtocol.RpcErrDenied
        }
        if InteractiveMode && sessionIdx >= 0 && FocusedWindowId != 0U {
            let curFocusSlot = FindWindowSlot(FocusedWindowId)
            if curFocusSlot >= 0 && _winOwner[curFocusSlot] != sessionIdx {
                CompositorWorkspaceManager.SetAttention(slot, true)
                outNewZ = uint64(_winZ[slot])
                return SipServiceProtocol.RpcOk
            }
        }
        var maxNormalZ uint32 = 0U
        var maxCount int32 = 0
        var i int32 = 0
        while i < WindowCapacity {
            if _winActive[i] != 0U && (_winFlags[i] & VulkanCapsuleProtocol.WindowFlagChromeless) == 0U {
                if _winZ[i] > maxNormalZ {
                    maxNormalZ = _winZ[i]
                    maxCount = 1
                } else if _winZ[i] == maxNormalZ {
                    maxCount = maxCount + 1
                }
            }
            i = i + 1
        }
        let prevFocused = FocusedWindowId
        FocusedWindowId = winId
        if (_winFlags[slot] & VulkanCapsuleProtocol.WindowFlagChromeless) == 0U {
            let alreadyTop = _winZ[slot] == maxNormalZ && maxCount == 1
            if !alreadyTop {
                if maxNormalZ >= 0xFFFFFFF0U {
                    NormalizeZOrders()
                    maxNormalZ = uint32(_activeWinCount)
                }
                _winZ[slot] = maxNormalZ + 1U
                RebuildZOrder()
            }
        }
        if prevFocused != winId {
            if CapturedWinId == prevFocused {
                let _ = ReleasePointerCapture()
            }
            let prevSlot = FindWindowSlot(prevFocused)
            if prevSlot >= 0 {
                MarkWindowChromeDirty(prevSlot)
                CompositorEventHub.Enqueue(
                    _winOwner[prevSlot],
                    prevFocused,
                    VulkanCapsuleProtocol.CompEventFocusChanged,
                    0U,
                    0U,
                    0U,
                    0U
                )
            }
            CompositorEventHub.Enqueue(
                _winOwner[slot],
                winId,
                VulkanCapsuleProtocol.CompEventFocusChanged,
                1U,
                0U,
                0U,
                0U
            )
        }
        if InteractiveMode {
            CompositorWorkspaceManager.TouchFocus(slot)
        }
        MarkWindowChromeDirty(slot)
        outNewZ = uint64(_winZ[slot])
        return SipServiceProtocol.RpcOk
    }

    /// Moves <paramref name="winId"/> to screen coordinates (<paramref name="newX"/>, <paramref name="newY"/>) clamped to the active desktop.
    /// @param sessionIdx Calling client session index, or -1 for privileged callers.
    /// @param winId One-based window identifier.
    /// @param newX Target left X coordinate.
    /// @param newY Target top Y coordinate.
    /// @returns RpcOk on success, or a negative RPC error code.
    public func MoveWindow(sessionIdx int32, winId uint32, newX uint32, newY uint32) int32 {
        if winId == 0U {
            return SipServiceProtocol.RpcErrInvalid
        }
        let slot = FindWindowSlot(winId)
        if slot < 0 {
            return SipServiceProtocol.RpcErrNotFound
        }
        if sessionIdx >= 0 && _winOwner[slot] != sessionIdx {
            return SipServiceProtocol.RpcErrDenied
        }
        var clampedX = newX
        var clampedY = newY
        if InteractiveMode {
            CompositorLayoutEngine.ClampWindowPosition(newX, newY, _winW[slot], out clampedX, out clampedY)
        } else {
            if (uint64(clampedX) + 64UL) > uint64(ActiveWidth) {
                clampedX = if ActiveWidth > 64U {
                    ActiveWidth - 64U
                } else {
                    0U
                }
            }
            if (uint64(clampedY) + 32UL) > uint64(ActiveHeight) {
                clampedY = if ActiveHeight > 32U {
                    ActiveHeight - 32U
                } else {
                    0U
                }
            }
        }
        let moved = clampedX != _winX[slot] || clampedY != _winY[slot]
        MarkWindowChromeDirty(slot)
        _winX[slot] = clampedX
        _winY[slot] = clampedY
        if moved && InteractiveMode {
            CompositorLayoutEngine.UpdateFloatingBounds(slot, clampedX, clampedY, _winW[slot], _winH[slot])
        }
        MarkWindowChromeDirty(slot)
        let suppressDuringDrag = InteractiveMode &&
            CompositorLayoutEngine.DragMode == CompositorLayoutEngine.DragMove &&
            CompositorLayoutEngine.DragSlot == slot
        if moved && !suppressDuringDrag {
            CompositorEventHub.Enqueue(
                _winOwner[slot],
                winId,
                VulkanCapsuleProtocol.CompEventMoved,
                clampedX,
                clampedY,
                0U,
                0U
            )
        }
        return SipServiceProtocol.RpcOk
    }

    /// Updates the visible width and height of <paramref name="winId"/> clamped to the active desktop bounds.
    /// @param sessionIdx Calling client session index, or -1 for privileged callers.
    /// @param winId One-based window identifier.
    /// @param newW Requested visible width in pixels.
    /// @param newH Requested visible height in pixels.
    /// @returns RpcOk on success, or a negative RPC error code.
    public func ResizeWindow(sessionIdx int32, winId uint32, newW uint32, newH uint32) int32 {
        if winId == 0U || newW < 64U || newH < 48U {
            return SipServiceProtocol.RpcErrInvalid
        }
        let slot = FindWindowSlot(winId)
        if slot < 0 {
            return SipServiceProtocol.RpcErrNotFound
        }
        if sessionIdx >= 0 && _winOwner[slot] != sessionIdx {
            return SipServiceProtocol.RpcErrDenied
        }
        if newW > ActiveWidth || newH > ActiveHeight {
            return SipServiceProtocol.RpcErrInvalid
        }
        let changed = newW != _winW[slot] || newH != _winH[slot]
        MarkWindowChromeDirty(slot)
        _winW[slot] = newW
        _winH[slot] = newH
        if changed && InteractiveMode {
            CompositorLayoutEngine.UpdateFloatingBounds(slot, _winX[slot], _winY[slot], newW, newH)
        }
        MarkWindowChromeDirty(slot)
        if changed {
            CompositorEventHub.Enqueue(
                _winOwner[slot],
                winId,
                VulkanCapsuleProtocol.CompEventResized,
                newW,
                newH,
                UiScale,
                0U
            )
        }
        return SipServiceProtocol.RpcOk
    }

    /// Updates the UTF-8 title (up to 64 bytes) of <paramref name="winId"/> and marks its chrome dirty.
    /// @param sessionIdx Calling client session index, or -1 for privileged callers.
    /// @param winId One-based window identifier.
    /// @param clientRingAddr Mapped client session ring base address for reading staged UTF-8 titles.
    /// @param titleUtf8Len Byte length staged at `RingPathOffset`, or 0 for inline words.
    /// @param title0 First 8-byte little-endian ASCII title word.
    /// @param title1 Second 8-byte little-endian ASCII title word.
    /// @returns RpcOk on success, or a negative RPC error code.
    public func SetWindowTitle(
        sessionIdx int32,
        winId uint32,
        clientRingAddr uint64,
        titleUtf8Len uint32,
        title0 uint64,
        title1 uint64
    ) int32 {
        if winId == 0U {
            return SipServiceProtocol.RpcErrInvalid
        }
        let slot = FindWindowSlot(winId)
        if slot < 0 {
            return SipServiceProtocol.RpcErrNotFound
        }
        if sessionIdx >= 0 && _winOwner[slot] != sessionIdx {
            return SipServiceProtocol.RpcErrDenied
        }
        StoreWindowTitle(slot, clientRingAddr, titleUtf8Len, title0, title1)
        MarkWindowChromeDirty(slot)
        return SipServiceProtocol.RpcOk
    }

    /// Switches the active interactive desktop chrome theme preset and schedules a full repaint.
    /// @param themeId Built-in theme identifier (CompThemeSlateDark, CompThemeMidnightIndigo, or CompThemeGraphiteLight).
    /// @returns RpcOk on success, or RpcErrInvalid when <paramref name="themeId"/> is unknown.
    public func SetTheme(themeId uint32) int32 {
        if !CompositorTheme.SetTheme(themeId) {
            return SipServiceProtocol.RpcErrInvalid
        }
        UpdateWallpaperForActiveTheme()
        var w int32 = 0
        while w < WindowCapacity {
            if _winActive[w] != 0U {
                CompositorEventHub.Enqueue(
                    _winOwner[w],
                    _winId[w],
                    VulkanCapsuleProtocol.CompEventThemeChanged,
                    themeId,
                    0U,
                    0U,
                    0U
                )
            }
            w = w + 1
        }
        MarkFullScreenDirty()
        return SipServiceProtocol.RpcOk
    }

    /// Records the clipped multi-rect deterministic desktop scene command stream for all active damage rects, submits it to GPU.VK, and presents scanout updates.
    /// @param presentFlags Present flags passed to VkOpPresentScanout.
    /// @param outFrameSeq Receives the updated frame sequence number.
    /// @param outFrameHash Receives the 64-bit FNV-1a desktop frame digest, or 0 when PresentFlagSkipHash is set.
    /// @param outDmaCmds Receives hardware VirtIO GPU DMA command count.
    /// @param outTimelineVal Receives updated timeline semaphore value.
    /// @returns RpcOk on success, or RpcErrPeerClosed / another negative error code.
    private func ComposeAndPresentOnce(
        presentFlags uint32,
        out outFrameSeq uint64,
        out outFrameHash uint64,
        out outDmaCmds uint64,
        out outTimelineVal uint64
    ) int32 {
        outFrameSeq = 0UL
        outFrameHash = 0UL
        outDmaCmds = 0UL
        outTimelineVal = 0UL
        let gpu = _gpuSession
        if gpu == nil || _scanoutImg0 == 0U || _scanoutImg1 == 0U || _gpuTimelineId == 0U || _cmdBufAddr == 0UL {
            return SipServiceProtocol.RpcErrPeerClosed
        }

        let tStart = SipAbi.ReadTsc()
        let backIdx = int32(CompositedFrames & 1UL)
        let targetImgId = if backIdx == 0 {
            _scanoutImg0
        } else {
            _scanoutImg1
        }

        var rectCount = _damage.GetRectCount(backIdx)
        var ux0 uint32 = 0U
        var uy0 uint32 = 0U
        var ux1 uint32 = ActiveWidth
        var uy1 uint32 = ActiveHeight
        var summedArea uint64 = uint64(ActiveWidth) * uint64(ActiveHeight)
        var isFull = true
        if rectCount > 0 {
            isFull = _damage.IsFullScreen(backIdx)
            _damage.GetUnionBounds(backIdx, out ux0, out uy0, out ux1, out uy1, out summedArea)
        } else {
            rectCount = 1
        }
        let unionW = ux1 - ux0
        let unionH = uy1 - uy0
        let unionArea = uint64(unionW) * uint64(unionH)

        var cursor uint64 = 0UL
        var useMultiScissor = InteractiveMode && rectCount > 1
        let beginLoadOp = if !InteractiveMode && isFull {
            1U
        } else {
            0U
        }
        let beginClearColor = if InteractiveMode {
            CompositorTheme.WallpaperTop()
        } else {
            0xFF141A24U
        }
        cursor = VulkanCapsuleProtocol.WriteCmdBeginRendering(
            _cmdBufAddr,
            cursor,
            targetImgId,
            beginLoadOp,
            beginClearColor
        )

        if useMultiScissor {
            var r int32 = 0
            while r < rectCount {
                if (cursor + 512UL) > CmdBufWriteLimit {
                    useMultiScissor = false
                    cursor = VulkanCapsuleProtocol.WriteCmdBeginRendering(
                        _cmdBufAddr,
                        0UL,
                        targetImgId,
                        beginLoadOp,
                        beginClearColor
                    )
                    break
                }
                var rx0 uint32 = 0U
                var ry0 uint32 = 0U
                var rx1 uint32 = 0U
                var ry1 uint32 = 0U
                _damage.GetRect(backIdx, r, out rx0, out ry0, out rx1, out ry1)
                RecordSceneForScissorRect(ref cursor, isFull, rx0, ry0, rx1, ry1)
                r = r + 1
            }
        }
        if !useMultiScissor {
            RecordSceneForScissorRect(ref cursor, isFull, ux0, uy0, ux1, uy1)
        }
        cursor = VulkanCapsuleProtocol.WriteCmdEndRendering(_cmdBufAddr, cursor, 0U)

        let waitVal = _timelineSeq
        let renderSigVal = _timelineSeq + 1UL
        let presentSigVal = _timelineSeq + 2UL
        let waitSigPacked = (uint64(_gpuTimelineId) << 32) | uint64(_gpuTimelineId)

        let subReply = gpu.Call(
            VulkanCapsuleProtocol.VkOpSubmitCommandBuffer,
            VulkanCapsuleProtocol.SubmitFlagSkipHash,
            cursor << 32,
            waitSigPacked,
            waitVal,
            renderSigVal
        )
        if subReply.Status != SipServiceProtocol.RpcOk {
            return subReply.Status
        }
        _timelineSeq = renderSigVal

        let imgFlags = (uint64(presentFlags) << 32) | uint64(targetImgId)
        let skipHash = (presentFlags & VulkanCapsuleProtocol.PresentFlagSkipHash) != 0U
        let perRectPresent = useMultiScissor && skipHash && (summedArea * 100UL) < (unionArea * 60UL)
        var r1 uint64 = 0UL
        var r2 uint64 = 0UL
        if perRectPresent {
            var pr int32 = 0
            while pr < rectCount {
                var px0 uint32 = 0U
                var py0 uint32 = 0U
                var px1 uint32 = 0U
                var py1 uint32 = 0U
                _damage.GetRect(backIdx, pr, out px0, out py0, out px1, out py1)
                let isLast = (pr + 1) == rectCount
                let sigVal = if isLast {
                    presentSigVal
                } else {
                    0UL
                }
                let sigTl = if isLast {
                    uint64(_gpuTimelineId)
                } else {
                    0UL
                }
                let pReply = gpu.Call(
                    VulkanCapsuleProtocol.VkOpPresentScanout,
                    0U,
                    imgFlags,
                    (uint64(py0) << 32) | uint64(px0),
                    (uint64(py1 - py0) << 32) | uint64(px1 - px0),
                    sigVal,
                    sigTl
                )
                if pReply.Status != SipServiceProtocol.RpcOk {
                    return pReply.Status
                }
                r1 = pReply.Res1
                r2 = pReply.Res2
                pr = pr + 1
            }
        } else {
            let xyPacked = (uint64(uy0) << 32) | uint64(ux0)
            let whPacked = (uint64(unionH) << 32) | uint64(unionW)
            let presReply = gpu.Call(
                VulkanCapsuleProtocol.VkOpPresentScanout,
                0U,
                imgFlags,
                xyPacked,
                whPacked,
                presentSigVal,
                uint64(_gpuTimelineId)
            )
            if presReply.Status != SipServiceProtocol.RpcOk {
                return presReply.Status
            }
            r1 = presReply.Res1
            r2 = presReply.Res2
        }

        _damage.ClearBuffer(backIdx)
        if !isFull {
            PartialDamageFrames = PartialDamageFrames + 1UL
        }
        _timelineSeq = presentSigVal
        CompositedFrames = CompositedFrames + 1UL
        if r1 != 0UL {
            LastFrameHash = r1
        }
        LastPresentTsc = SipAbi.ReadTsc()
        let elapsed = LastPresentTsc - tStart
        LastFrameCycles = elapsed
        if elapsed > MaxFrameCycles {
            MaxFrameCycles = elapsed
        }
        outFrameSeq = CompositedFrames
        outFrameHash = r1
        outDmaCmds = r2
        outTimelineVal = SipAbi.ReadU64(_timelineAddr + 0x00UL)
        return SipServiceProtocol.RpcOk
    }

    /// Emits all clipped background, window chrome, surface, overlay, cursor, and brightness commands for one scissor rectangle.
    /// @param cursor Current command buffer write cursor.
    /// @param isFull True when the entire frame is being repainted.
    /// @param scX0 Inclusive scissor left X coordinate.
    /// @param scY0 Inclusive scissor top Y coordinate.
    /// @param scX1 Exclusive scissor right X coordinate.
    /// @param scY1 Exclusive scissor bottom Y coordinate.
    private func RecordSceneForScissorRect(
        ref cursor uint64,
        isFull bool,
        scX0 uint32,
        scY0 uint32,
        scX1 uint32,
        scY1 uint32
    ) void {
        let dirtyW = scX1 - scX0
        let dirtyH = scY1 - scY0
        let activeWs = CompositorWorkspaceManager.ActiveWorkspace
        let trustedSlot = if InteractiveMode {
            CompositorWorkspaceManager.GetActiveTrustedOverlaySlot()
        } else {
            -1
        }
        let hideOpenEdge = InteractiveMode && CompositorLayoutEngine.ShouldHideOpenEdge(activeWs)
        var startIdx int32 = 0
        var occluded = false
        if InteractiveMode {
            var scan = _activeWinCount - 1
            while scan >= 0 {
                let s = _zSortedSlots[scan]
                let wf = _winFlags[s]
                let isOverlay = (
                    wf & (VulkanCapsuleProtocol.WindowFlagTrustedOverlay | VulkanCapsuleProtocol.WindowFlagShellOverlay)
                ) != 0U
                let visible = (isOverlay || CompositorWorkspaceManager.GetWindowWorkspace(s) == activeWs) &&
                    CompositorLayoutEngine.GetWindowState(s) != VulkanCapsuleProtocol.WindowStateMinimized &&
                    !((wf & VulkanCapsuleProtocol.WindowFlagShellOverlay) != 0U && hideOpenEdge)
                if visible &&
                    _winGpuImg[s] != 0U &&
                    (wf & VulkanCapsuleProtocol.WindowFlagTransparent) == 0U &&
                    s != trustedSlot &&
                    CompositorWorkspaceManager.GetBlockingModalSlot(s) < 0 {
                    let bw = if _winSurfW[s] > 0U && _winSurfW[s] < _winW[s] {
                        _winSurfW[s]
                    } else {
                        _winW[s]
                    }
                    let bh = if _winSurfH[s] > 0U && _winSurfH[s] < _winH[s] {
                        _winSurfH[s]
                    } else {
                        _winH[s]
                    }
                    if _winX[s] <= scX0 && _winY[s] <= scY0 && (_winX[s] + bw) >= scX1 && (_winY[s] + bh) >= scY1 {
                        startIdx = scan
                        occluded = true
                        break
                    }
                }
                scan = scan - 1
            }
        }
        if InteractiveMode {
            if (cursor + 24UL) <= CmdBufWriteLimit {
                cursor = VulkanCapsuleProtocol.WriteCmdSetScissor(_cmdBufAddr, cursor, scX0, scY0, dirtyW, dirtyH)
            }
            if !occluded {
                if _wallpaperGpuImg != 0U &&
                    _wallpaperW == ActiveWidth &&
                    _wallpaperH == ActiveHeight &&
                    (cursor + 40UL) <= CmdBufWriteLimit {
                    cursor = VulkanCapsuleProtocol.WriteCmdBlitImage(
                        _cmdBufAddr,
                        cursor,
                        _wallpaperGpuImg,
                        VulkanCapsuleProtocol.VkBlendOpaque,
                        scX0,
                        scY0,
                        scX0,
                        scY0,
                        dirtyW,
                        dirtyH
                    )
                } else if _wallpaperGpuImg != 0U && (cursor + 56UL) <= CmdBufWriteLimit {
                    cursor = VulkanCapsuleProtocol.WriteCmdBlitImageScaled(
                        _cmdBufAddr,
                        cursor,
                        _wallpaperGpuImg,
                        VulkanCapsuleProtocol.VkBlendOpaque,
                        VulkanCapsuleProtocol.VkFilterBilinear,
                        0U,
                        0U,
                        _wallpaperW,
                        _wallpaperH,
                        0,
                        0,
                        ActiveWidth,
                        ActiveHeight,
                        0xFFFFFFFFU
                    )
                } else if (cursor + 48UL) <= CmdBufWriteLimit {
                    cursor = VulkanCapsuleProtocol.WriteCmdDrawLinearGradientRect(
                        _cmdBufAddr,
                        cursor,
                        0,
                        0,
                        ActiveWidth,
                        ActiveHeight,
                        CompositorTheme.WallpaperTop(),
                        CompositorTheme.WallpaperBottom(),
                        0U,
                        0U
                    )
                }
            }
        } else {
            let bgColor = 0xFF141A24U
            if !isFull && (cursor + 32UL) <= CmdBufWriteLimit {
                cursor = VulkanCapsuleProtocol.WriteCmdClearColorRect(
                    _cmdBufAddr,
                    cursor,
                    scX0,
                    scY0,
                    dirtyW,
                    dirtyH,
                    bgColor
                )
            }
            EmitClippedClearRect(ref cursor, 0U, 0U, ActiveWidth, 24U, scX0, scY0, scX1, scY1, 0xFF1E293BU)
            EmitClippedClearRect(ref cursor, 0U, 23U, ActiveWidth, 1U, scX0, scY0, scX1, scY1, 0xFF38BDF8U)
        }

        let borderPx = if InteractiveMode {
            CompositorInlineChrome.BorderPx(UiScale)
        } else {
            2U
        }
        let titleBarH = if InteractiveMode {
            CompositorInlineChrome.TitleBarH(UiScale)
        } else {
            18U
        }
        let chromeTop = titleBarH + borderPx

        var idx = startIdx
        while idx < _activeWinCount {
            let slot = _zSortedSlots[idx]
            idx = idx + 1

            let wx = _winX[slot]
            let wy = _winY[slot]
            let ww = _winW[slot]
            let wh = _winH[slot]
            let winFlags = _winFlags[slot]
            let isChromeless = (winFlags & VulkanCapsuleProtocol.WindowFlagChromeless) != 0U

            if InteractiveMode {
                let isOverlay = (
                    winFlags & (
                        VulkanCapsuleProtocol.WindowFlagTrustedOverlay | VulkanCapsuleProtocol.WindowFlagShellOverlay
                    )
                ) != 0U
                if !isOverlay && CompositorWorkspaceManager.GetWindowWorkspace(slot) != activeWs {
                    continue
                }
                if CompositorLayoutEngine.GetWindowState(slot) == VulkanCapsuleProtocol.WindowStateMinimized {
                    continue
                }
                if (winFlags & VulkanCapsuleProtocol.WindowFlagShellOverlay) != 0U && hideOpenEdge {
                    continue
                }
                if slot == trustedSlot {
                    CompositorInlineChrome.EmitDimScrim(
                        _cmdBufAddr,
                        ref cursor,
                        CmdBufWriteLimit,
                        0U,
                        0U,
                        ActiveWidth,
                        ActiveHeight,
                        true
                    )
                }
                let isFocused = FocusedWindowId == _winId[slot]
                let winState = CompositorLayoutEngine.GetWindowState(slot)
                CompositorInlineChrome.EmitInlineWindowChrome(
                    _cmdBufAddr,
                    ref cursor,
                    CmdBufWriteLimit,
                    _fontAtlasGpuImg,
                    wx,
                    wy,
                    ww,
                    wh,
                    winFlags,
                    winState,
                    isFocused,
                    _winTitleBytes,
                    slot * MaxTitleBytes,
                    uint32(_winTitleLen[slot]),
                    scX0,
                    scY0,
                    scX1,
                    scY1,
                    UiScale
                )
            } else if !isChromeless {
                let bx = if wx >= borderPx {
                    wx - borderPx
                } else {
                    0U
                }
                let by = if wy >= chromeTop {
                    wy - chromeTop
                } else {
                    0U
                }
                let bxEnd = wx + ww + borderPx
                let byEnd = wy + wh + borderPx
                if bxEnd <= scX0 || bx >= scX1 || byEnd <= scY0 || by >= scY1 {
                    continue
                }
                let ty = if wy >= titleBarH {
                    wy - titleBarH
                } else {
                    0U
                }
                let th = wy - ty
                EmitClippedClearRect(ref cursor, bx, by, bxEnd - bx, byEnd - by, scX0, scY0, scX1, scY1, 0xFF334155U)
                if th > 0U {
                    EmitClippedClearRect(ref cursor, wx, ty, ww, th, scX0, scY0, scX1, scY1, 0xFF0F172AU)
                }
                if wy >= 13U {
                    EmitClippedClearRect(ref cursor, wx + 4U, wy - 13U, 24U, 8U, scX0, scY0, scX1, scY1, 0xFF38BDF8U)
                }
            } else {
                if (wx + ww) <= scX0 || wx >= scX1 || (wy + wh) <= scY0 || wy >= scY1 {
                    continue
                }
            }
            if _winGpuImg[slot] != 0U {
                let blitW = if _winSurfW[slot] > 0U && _winSurfW[slot] < ww {
                    _winSurfW[slot]
                } else {
                    ww
                }
                let blitH = if _winSurfH[slot] > 0U && _winSurfH[slot] < wh {
                    _winSurfH[slot]
                } else {
                    wh
                }
                let cx0 = if wx > scX0 {
                    wx
                } else {
                    scX0
                }
                let cy0 = if wy > scY0 {
                    wy
                } else {
                    scY0
                }
                let wxEnd = wx + blitW
                let wyEnd = wy + blitH
                let cx1 = if wxEnd < scX1 {
                    wxEnd
                } else {
                    scX1
                }
                let cy1 = if wyEnd < scY1 {
                    wyEnd
                } else {
                    scY1
                }
                if cx0 < cx1 && cy0 < cy1 && (cursor + 40UL) <= CmdBufWriteLimit {
                    let blendMode = if InteractiveMode &&
                        (winFlags & VulkanCapsuleProtocol.WindowFlagTransparent) != 0U {
                        1U
                    } else {
                        0U
                    }
                    cursor = VulkanCapsuleProtocol.WriteCmdBlitImage(
                        _cmdBufAddr,
                        cursor,
                        _winGpuImg[slot],
                        blendMode,
                        cx0 - wx,
                        cy0 - wy,
                        cx0,
                        cy0,
                        cx1 - cx0,
                        cy1 - cy0
                    )
                }
            }
            if InteractiveMode && CompositorInlineChrome.IsSharedTitleBar(winFlags) {
                CompositorInlineChrome.EmitSharedTitleBarOverlay(
                    _cmdBufAddr,
                    ref cursor,
                    CmdBufWriteLimit,
                    _fontAtlasGpuImg,
                    wx,
                    wy,
                    ww,
                    wh,
                    winFlags,
                    FocusedWindowId == _winId[slot],
                    scX0,
                    scY0,
                    scX1,
                    scY1,
                    UiScale
                )
            }
            if InteractiveMode && CompositorWorkspaceManager.GetBlockingModalSlot(slot) >= 0 {
                let serverTop = !CompositorInlineChrome.IsServerFrameless(winFlags) &&
                    !CompositorInlineChrome.IsSharedTitleBar(winFlags)
                let dimY = if serverTop && wy >= titleBarH {
                    wy - titleBarH
                } else {
                    wy
                }
                CompositorInlineChrome.EmitDimScrim(
                    _cmdBufAddr,
                    ref cursor,
                    CmdBufWriteLimit,
                    wx,
                    dimY,
                    ww,
                    wh + (wy - dimY),
                    false
                )
            }
        }
        if InteractiveMode && CompositorLayoutEngine.PreviewValid {
            CompositorInlineChrome.EmitSnapPreviewOverlay(
                _cmdBufAddr,
                ref cursor,
                CmdBufWriteLimit,
                CompositorLayoutEngine.PreviewX,
                CompositorLayoutEngine.PreviewY,
                CompositorLayoutEngine.PreviewW,
                CompositorLayoutEngine.PreviewH,
                UiScale
            )
        }
        if InteractiveMode && CompositorLayoutEngine.HighlightDivider != CompositorLayoutEngine.DividerHitNone {
            CompositorLayoutEngine.EmitActiveDividerHighlight(
                _cmdBufAddr,
                ref cursor,
                CmdBufWriteLimit,
                scX0,
                scY0,
                scX1,
                scY1
            )
        }
        if InteractiveMode && _cursorGpuImg != 0U && CapturedWinId == 0U {
            let curW = 32U
            let curH = 32U
            let cx0 = if CursorX > scX0 {
                CursorX
            } else {
                scX0
            }
            let cy0 = if CursorY > scY0 {
                CursorY
            } else {
                scY0
            }
            let curEndX = CursorX + curW
            let curEndY = CursorY + curH
            let cx1 = if curEndX < scX1 {
                curEndX
            } else {
                scX1
            }
            let cy1 = if curEndY < scY1 {
                curEndY
            } else {
                scY1
            }
            if cx0 < cx1 && cy0 < cy1 && (cursor + 40UL) <= CmdBufWriteLimit {
                cursor = VulkanCapsuleProtocol.WriteCmdBlitImage(
                    _cmdBufAddr,
                    cursor,
                    _cursorGpuImg,
                    1U,
                    cx0 - CursorX,
                    cy0 - CursorY,
                    cx0,
                    cy0,
                    cx1 - cx0,
                    cy1 - cy0
                )
            }
        }
        if InteractiveMode && DisplayBrightness < 100U && (cursor + 48UL) <= CmdBufWriteLimit {
            let dimAlpha = ((100U - DisplayBrightness) * 200U) / 90U
            let dimColor = dimAlpha << 24
            cursor = VulkanCapsuleProtocol.WriteCmdDrawLinearGradientRect(
                _cmdBufAddr,
                cursor,
                int32(scX0),
                int32(scY0),
                dirtyW,
                dirtyH,
                dimColor,
                dimColor,
                0U,
                VulkanCapsuleProtocol.VkGradFlagAlphaBlend
            )
        }
    }

    /// Normalizes all active non-chromeless window Z-order values to 1..N while preserving relative stacking order.
    private func NormalizeZOrders() void {
        var nextZ uint32 = 1U
        var i int32 = 0
        while i < _activeWinCount {
            let s = _zSortedSlots[i]
            if (_winFlags[s] & VulkanCapsuleProtocol.WindowFlagChromeless) == 0U {
                _winZ[s] = nextZ
                nextZ = nextZ + 1U
            }
            i = i + 1
        }
    }

    /// Rebuilds the pre-sorted active window slot list ordered by layer and Z-order in interactive mode, or Z-order in non-interactive mode.
    private func RebuildZOrder() void {
        var count int32 = 0
        var s int32 = 0
        while s < WindowCapacity {
            if _winActive[s] != 0U {
                let z = _winZ[s]
                let layer = if InteractiveMode {
                    CompositorWorkspaceManager.ComputeWindowLayer(_winFlags[s], _winPrivileged[s] != 0U)
                } else {
                    0U
                }
                var pos = count
                while pos > 0 {
                    let prevSlot = _zSortedSlots[pos - 1]
                    let prevLayer = if InteractiveMode {
                        CompositorWorkspaceManager.ComputeWindowLayer(
                            _winFlags[prevSlot],
                            _winPrivileged[prevSlot] != 0U
                        )
                    } else {
                        0U
                    }
                    if prevLayer > layer || (prevLayer == layer && _winZ[prevSlot] > z) {
                        _zSortedSlots[pos] = prevSlot
                        pos = pos - 1
                    } else {
                        break
                    }
                }
                _zSortedSlots[pos] = s
                count = count + 1
            }
            s = s + 1
        }
        _activeWinCount = count
    }

    /// Marks the full active desktop dirty on both double-buffered scanout images.
    public func MarkFullScreenDirty() void {
        _damage.MarkFullScreen()
    }

    /// Clamps and records a screen-space dirty rectangle into both double-buffered scanout damage lists.
    /// @param inX0 Left X coordinate.
    /// @param inY0 Top Y coordinate.
    /// @param inX1 Exclusive right X coordinate.
    /// @param inY1 Exclusive bottom Y coordinate.
    private func MarkRectDirty(inX0 uint32, inY0 uint32, inX1 uint32, inY1 uint32) void {
        _damage.MarkRect(inX0, inY0, inX1, inY1)
    }

    /// Computes clamped scanout resolution and integer HiDPI scale factor from a reported physical display size.
    /// @param reqWidth Reported physical display width in pixels.
    /// @param reqHeight Reported physical display height in pixels.
    /// @param outWidth Receives clamped active scanout width.
    /// @param outHeight Receives clamped active scanout height.
    /// @param outScale Receives integer HiDPI UI scale factor (`1` or `2`).
    private func ComputeTargetDisplayGeometry(
        reqWidth uint32,
        reqHeight uint32,
        out outWidth uint32,
        out outHeight uint32,
        out outScale uint32
    ) void {
        outWidth = VulkanCapsuleProtocol.DesktopWidth
        outHeight = VulkanCapsuleProtocol.DesktopHeight
        if InteractiveMode && reqWidth >= 640U && reqHeight >= 480U {
            let clampedW = if reqWidth > 4096U {
                4096U
            } else {
                reqWidth
            }
            let clampedH = if reqHeight > 2160U {
                2160U
            } else {
                reqHeight
            }
            let candidateBytes = ((uint64(clampedW) * 4UL * uint64(clampedH)) + 4095UL) & 0xFFFFFFFFFFFFF000UL
            if candidateBytes <= MaxSwapchainBytes {
                outWidth = clampedW
                outHeight = clampedH
            }
        }
        outScale = if InteractiveMode && outWidth >= 1920U {
            2U
        } else {
            1U
        }
    }

    /// Queries `GPU.VK` for live display geometry changes and rebuilds scanout assets when resolution or scale changed.
    /// @returns True when active display dimensions or scale factor changed.
    public func SyncDisplayFromGpu() bool {
        let gpu = _gpuSession
        if !InteractiveMode || gpu == nil {
            return false
        }
        let dReply = gpu.Call(VulkanCapsuleProtocol.VkOpQueryDisplayInfo)
        if dReply.Status != SipServiceProtocol.RpcOk {
            return false
        }
        let dW = uint32(dReply.Res0 & 0xFFFFFFFFUL)
        let dH = uint32(dReply.Res0 >> 32)
        let rate = uint32(dReply.Res1 >> 32)
        let count = uint32((dReply.Res1 >> 16) & 0xFFFFUL)
        if rate > 0U {
            RefreshMilliHz = rate
        }
        DisplayCount = if count > 0U {
            count
        } else {
            1U
        }
        if dW == 0U || dH == 0U {
            return false
        }
        ComputeTargetDisplayGeometry(dW, dH, out var targetW, out var targetH, out var targetScale)
        if targetW == ActiveWidth && targetH == ActiveHeight && targetScale == UiScale {
            return false
        }
        return ApplyDisplayGeometryChange(targetW, targetH, targetScale, true)
    }

    /// Reallocates scanout, cursor, font atlas, and wallpaper VMOs for new dimensions and notifies windows and `UI.SHELL`.
    /// @param newW New active desktop width in pixels.
    /// @param newH New active desktop height in pixels.
    /// @param newScale New integer HiDPI scale factor.
    /// @param registerOnGpu True to register the rebuilt assets on the active `GPU.VK` session immediately.
    /// @returns True when resources rebuilt cleanly.
    private func ApplyDisplayGeometryChange(newW uint32, newH uint32, newScale uint32, registerOnGpu bool) bool {
        let newStride = newW * 4U
        let newBytes = ((uint64(newStride) * uint64(newH)) + 4095UL) & 0xFFFFFFFFFFFFF000UL
        var nextScan0 uint64 = 0UL
        var nextScan1 uint64 = 0UL
        if SipAbi.VmoCreate(newBytes, out nextScan0) != 0L || SipAbi.VmoCreate(newBytes, out nextScan1) != 0L {
            if nextScan0 != 0UL {
                let _ = SipAbi.CapRevoke(nextScan0, 1UL)
            }
            if nextScan1 != 0UL {
                let _ = SipAbi.CapRevoke(nextScan1, 1UL)
            }
            return false
        }

        if _scanoutImg0 != 0U {
            UnregisterGpuImageBestEffort(_scanoutImg0)
            _scanoutImg0 = 0U
        }
        if _scanoutImg1 != 0U {
            UnregisterGpuImageBestEffort(_scanoutImg1)
            _scanoutImg1 = 0U
        }
        if _cursorGpuImg != 0U {
            UnregisterGpuImageBestEffort(_cursorGpuImg)
            _cursorGpuImg = 0U
        }
        if _fontAtlasGpuImg != 0U {
            UnregisterGpuImageBestEffort(_fontAtlasGpuImg)
            _fontAtlasGpuImg = 0U
        }
        if _wallpaperGpuImg != 0U {
            UnregisterGpuImageBestEffort(_wallpaperGpuImg)
            _wallpaperGpuImg = 0U
        }
        if _scanoutVmo0 != 0UL {
            let _ = SipAbi.CapRevoke(_scanoutVmo0, 1UL)
        }
        if _scanoutVmo1 != 0UL {
            let _ = SipAbi.CapRevoke(_scanoutVmo1, 1UL)
        }
        if _cursorVmo != 0UL {
            let _ = SipAbi.CapRevoke(_cursorVmo, 1UL)
            _cursorVmo = 0UL
        }
        if _fontAtlasVmo != 0UL {
            let _ = SipAbi.CapRevoke(_fontAtlasVmo, 1UL)
            _fontAtlasVmo = 0UL
        }
        if _wallpaperVmo != 0UL {
            let _ = SipAbi.CapRevoke(_wallpaperVmo, 1UL)
            _wallpaperVmo = 0UL
        }

        _scanoutVmo0 = nextScan0
        _scanoutVmo1 = nextScan1
        ActiveWidth = newW
        ActiveHeight = newH
        ActiveStrideBytes = newStride
        ActiveByteLength = newBytes
        UiScale = newScale
        _damage.Reset(ActiveWidth, ActiveHeight)

        if CursorX >= ActiveWidth {
            CursorX = ActiveWidth - 1U
        }
        if CursorY >= ActiveHeight {
            CursorY = ActiveHeight - 1U
        }

        if InteractiveMode {
            let _ = CreateCursorSpriteVmo()
            let _ = CompositorFontAtlas.CreateAtlasVmo(UiScale, out _fontAtlasVmo)
            let _ = CreateWallpaperVmo()
        }

        if registerOnGpu && _gpuSession != nil {
            let _ = RegisterScanoutVmo(_scanoutVmo0, out _scanoutImg0)
            let _ = RegisterScanoutVmo(_scanoutVmo1, out _scanoutImg1)
            if _cursorVmo != 0UL {
                let _ = RegisterCursorVmo(out _cursorGpuImg)
            }
            if _fontAtlasVmo != 0UL {
                let _ = RegisterFontAtlasVmo(out _fontAtlasGpuImg)
            }
            if _wallpaperVmo != 0UL {
                let _ = RegisterWallpaperVmo(out _wallpaperGpuImg)
            }
        }

        var w int32 = 0
        while w < WindowCapacity {
            if _winActive[w] != 0U {
                let st = CompositorLayoutEngine.GetWindowState(w)
                if st == VulkanCapsuleProtocol.WindowStateMaximized {
                    CompositorLayoutEngine.ComputeMaximizedRect(
                        _winFlags[w],
                        out var mx,
                        out var my,
                        out var mw,
                        out var mh
                    )
                    _winX[w] = mx
                    _winY[w] = my
                    _winW[w] = mw
                    _winH[w] = mh
                } else if st == VulkanCapsuleProtocol.WindowStateFullscreen {
                    _winX[w] = 0U
                    _winY[w] = 0U
                    _winW[w] = ActiveWidth
                    _winH[w] = ActiveHeight
                } else {
                    if _winW[w] > ActiveWidth {
                        _winW[w] = ActiveWidth
                    }
                    if _winH[w] > ActiveHeight {
                        _winH[w] = ActiveHeight
                    }
                    if _winX[w] >= ActiveWidth {
                        _winX[w] = if ActiveWidth > 64U {
                            ActiveWidth - 64U
                        } else {
                            0U
                        }
                    }
                    if _winY[w] >= ActiveHeight {
                        _winY[w] = if ActiveHeight > 32U {
                            ActiveHeight - 32U
                        } else {
                            0U
                        }
                    }
                }
                CompositorEventHub.Enqueue(
                    _winOwner[w],
                    _winId[w],
                    VulkanCapsuleProtocol.CompEventResized,
                    _winW[w],
                    _winH[w],
                    UiScale,
                    0U
                )
            }
            w = w + 1
        }
        CompositorWorkspaceManager.EmitShellAction(
            VulkanCapsuleProtocol.ShellActionDisplayChanged,
            (ActiveHeight << 16) | (ActiveWidth & 0xFFFFU),
            UiScale
        )
        MarkFullScreenDirty()
        return true
    }

    /// Marks the full outer chrome and client surface rectangle of window <paramref name="slot"/> dirty on both scanout buffers.
    /// @param slot Zero-based compositor window slot index.
    private func MarkWindowChromeDirty(slot int32) void {
        let wx = _winX[slot]
        let wy = _winY[slot]
        if (_winFlags[slot] & VulkanCapsuleProtocol.WindowFlagChromeless) != 0U {
            MarkRectDirty(wx, wy, wx + _winW[slot], wy + _winH[slot])
            return
        }
        let borderPx = if InteractiveMode {
            CompositorInlineChrome.BorderPx(UiScale)
        } else {
            2U
        }
        let chromeTop = if InteractiveMode {
            CompositorInlineChrome.ChromeTopPx(_winFlags[slot], UiScale)
        } else {
            20U
        }
        let shadowBlur = if InteractiveMode {
            10U * UiScale
        } else {
            0U
        }
        let shadowOffY = if InteractiveMode {
            3U * UiScale
        } else {
            0U
        }
        let padL = borderPx + shadowBlur
        let padT = chromeTop + shadowBlur
        let bx0 = if wx >= padL {
            wx - padL
        } else {
            0U
        }
        let by0 = if wy >= padT {
            wy - padT
        } else {
            0U
        }
        MarkRectDirty(
            bx0,
            by0,
            wx + _winW[slot] + borderPx + shadowBlur,
            wy + _winH[slot] + borderPx + shadowBlur + shadowOffY
        )
    }

    /// Intersects a solid fill rectangle against the active scissor rectangle and emits a VkCmdClearColorRect packet when non-empty.
    /// @param cursor Current command buffer write cursor updated when a packet is emitted.
    /// @param rx Rectangle left X coordinate.
    /// @param ry Rectangle top Y coordinate.
    /// @param rw Rectangle width in pixels.
    /// @param rh Rectangle height in pixels.
    /// @param scX0 Scissor left X coordinate.
    /// @param scY0 Scissor top Y coordinate.
    /// @param scX1 Scissor exclusive right X coordinate.
    /// @param scY1 Scissor exclusive bottom Y coordinate.
    /// @param colorBgra 32-bit B8G8R8A8 fill color.
    private func EmitClippedClearRect(
        ref cursor uint64,
        rx uint32,
        ry uint32,
        rw uint32,
        rh uint32,
        scX0 uint32,
        scY0 uint32,
        scX1 uint32,
        scY1 uint32,
        colorBgra uint32
    ) void {
        let x0 = if rx > scX0 {
            rx
        } else {
            scX0
        }
        let y0 = if ry > scY0 {
            ry
        } else {
            scY0
        }
        let rxEnd = rx + rw
        let ryEnd = ry + rh
        let x1 = if rxEnd < scX1 {
            rxEnd
        } else {
            scX1
        }
        let y1 = if ryEnd < scY1 {
            ryEnd
        } else {
            scY1
        }
        if x0 < x1 && y0 < y1 && (cursor + 32UL) <= CmdBufWriteLimit {
            cursor = VulkanCapsuleProtocol.WriteCmdClearColorRect(
                _cmdBufAddr,
                cursor,
                x0,
                y0,
                x1 - x0,
                y1 - y0,
                colorBgra
            )
        }
    }

    /// Connects (or reconnects after a crash) to GPU.VK via SUP.DIR and re-registers all compositor and window VMOs.
    /// @param isReconnect True when recovering from RpcErrPeerClosed after a GPUDRV.EXE crash and respawn.
    /// @returns True when GPU.VK is connected and all scanout and surviving window resources are registered.
    private func ConnectAndRegisterGpuResources(isReconnect bool) bool {
        var dW uint32 = 0U
        var dH uint32 = 0U
        if !ConnectGpuSessionAndQueryDisplay(out dW, out dH) {
            return false
        }
        if isReconnect && InteractiveMode && dW > 0U && dH > 0U {
            ComputeTargetDisplayGeometry(dW, dH, out var targetW, out var targetH, out var targetScale)
            if targetW != ActiveWidth || targetH != ActiveHeight || targetScale != UiScale {
                let _ = ApplyDisplayGeometryChange(targetW, targetH, targetScale, false)
            }
        }
        return RegisterAllResourcesOnActiveGpuSession(isReconnect)
    }

    /// Connects a fresh GPU.VK <see cref="ServiceSession"/> via SUP.DIR and queries physical display geometry.
    /// @param outDisplayW Receives the physical display width reported by GPU.VK.
    /// @param outDisplayH Receives the physical display height reported by GPU.VK.
    /// @returns True when GPU.VK connected and answered VkOpQueryPhysicalDevice.
    private func ConnectGpuSessionAndQueryDisplay(out outDisplayW uint32, out outDisplayH uint32) bool {
        outDisplayW = 0U
        outDisplayH = 0U
        CloseGpuSession()
        _scanoutImg0 = 0U
        _scanoutImg1 = 0U
        _cursorGpuImg = 0U
        _fontAtlasGpuImg = 0U
        _wallpaperGpuImg = 0U
        _gpuTimelineId = 0U
        var w int32 = 0
        while w < WindowCapacity {
            _winGpuImg[w] = 0U
            w = w + 1
        }

        let dir = _dirSession
        if dir == nil {
            return false
        }

        var connected = false
        var lastConnSt int32 = 0
        var attempt int32 = 0
        while attempt < 128 {
            var sess ServiceSession? = nil
            lastConnSt = ServiceSession.Connect(dir, VulkanCapsuleProtocol.ServiceTagGpuVk, out sess)
            if lastConnSt == SipServiceProtocol.RpcOk && sess != nil {
                _gpuSession = sess
                connected = true
                break
            }
            let _ = SipAbi.ThreadYield()
            attempt = attempt + 1
        }
        if !connected {
            LastInitError = 0xDEAD3C1200000000UL | uint64(uint32(lastConnSt))
            return false
        }

        let gpu = _gpuSession
        if gpu == nil {
            LastInitError = 0xDEAD3C12UL
            return false
        }
        let qReply = gpu.Call(VulkanCapsuleProtocol.VkOpQueryPhysicalDevice)
        if qReply.Status != SipServiceProtocol.RpcOk {
            LastInitError = 0xDEAD3C13UL
            CloseGpuSession()
            return false
        }
        GpuBackendKind = uint32(qReply.Res1 & 0xFFFFFFFFUL)
        outDisplayW = uint32(qReply.Res2 & 0xFFFFFFFFUL)
        outDisplayH = uint32(qReply.Res2 >> 32)
        let dReply = gpu.Call(VulkanCapsuleProtocol.VkOpQueryDisplayInfo)
        if dReply.Status == SipServiceProtocol.RpcOk {
            let dW = uint32(dReply.Res0 & 0xFFFFFFFFUL)
            let dH = uint32(dReply.Res0 >> 32)
            let rate = uint32(dReply.Res1 >> 32)
            let count = uint32((dReply.Res1 >> 16) & 0xFFFFUL)
            if dW > 0U && dH > 0U {
                outDisplayW = dW
                outDisplayH = dH
            }
            if rate > 0U {
                RefreshMilliHz = rate
            }
            DisplayCount = if count > 0U {
                count
            } else {
                1U
            }
            LastPresentTsc = dReply.Res3
        }
        return true
    }

    /// Registers command buffer, timeline semaphore, scanout, cursor, font atlas, and active window VMOs on <see cref="_gpuSession"/>, pruning individually revoked client surfaces instead of aborting recovery.
    /// @param isReconnect True when recovering from RpcErrPeerClosed after a GPUDRV.EXE crash and respawn.
    /// @returns True when core compositor resources registered cleanly.
    private func RegisterAllResourcesOnActiveGpuSession(isReconnect bool) bool {
        let gpu = _gpuSession
        if gpu == nil {
            return false
        }

        var cmdGrant uint64 = 0UL
        if SipAbi.VmoGrant(_cmdVmo, SipAbi.RightsRead | SipAbi.RightsMap | SipAbi.RightsTransfer, out cmdGrant) != 0L {
            LastInitError = 0xDEAD3C15UL
            CloseGpuSession()
            return false
        }
        if !gpu.SendHandle(cmdGrant) {
            LastInitError = 0xDEAD3C15UL
            let _ = SipAbi.CapRevoke(cmdGrant, 1UL)
            CloseGpuSession()
            return false
        }
        if gpu.Call(VulkanCapsuleProtocol.VkOpRegisterCommandVmo, 0U, CmdBufBytes).Status != SipServiceProtocol.RpcOk {
            LastInitError = 0xDEAD3C16UL
            CloseGpuSession()
            return false
        }

        var tlGrant uint64 = 0UL
        let rwRights = SipAbi.RightsRead | SipAbi.RightsWrite | SipAbi.RightsMap | SipAbi.RightsTransfer
        if SipAbi.VmoGrant(_timelineVmo, rwRights, out tlGrant) != 0L {
            LastInitError = 0xDEAD3C17UL
            CloseGpuSession()
            return false
        }
        if !gpu.SendHandle(tlGrant) {
            LastInitError = 0xDEAD3C17UL
            let _ = SipAbi.CapRevoke(tlGrant, 1UL)
            CloseGpuSession()
            return false
        }
        let tlReply = gpu.Call(VulkanCapsuleProtocol.VkOpCreateTimelineSemaphore, 0U, _timelineSeq)
        if tlReply.Status != SipServiceProtocol.RpcOk {
            LastInitError = 0xDEAD3C18UL
            CloseGpuSession()
            return false
        }
        _gpuTimelineId = uint32(tlReply.Res0 & 0xFFFFFFFFUL)

        if RegisterScanoutVmo(_scanoutVmo0, out _scanoutImg0) != SipServiceProtocol.RpcOk {
            LastInitError = 0xDEAD3C19UL
            CloseGpuSession()
            return false
        }
        if RegisterScanoutVmo(_scanoutVmo1, out _scanoutImg1) != SipServiceProtocol.RpcOk {
            LastInitError = 0xDEAD3C1AUL
            CloseGpuSession()
            return false
        }
        if _cursorVmo != 0UL {
            if RegisterCursorVmo(out _cursorGpuImg) != SipServiceProtocol.RpcOk {
                CloseGpuSession()
                return false
            }
        }
        if _fontAtlasVmo != 0UL {
            if RegisterFontAtlasVmo(out _fontAtlasGpuImg) != SipServiceProtocol.RpcOk {
                CloseGpuSession()
                return false
            }
        }
        if _wallpaperVmo != 0UL {
            if RegisterWallpaperVmo(out _wallpaperGpuImg) != SipServiceProtocol.RpcOk {
                CloseGpuSession()
                return false
            }
        }

        var w int32 = 0
        while w < WindowCapacity {
            if _winActive[w] != 0U && _winSurfaceVmo[w] != 0UL {
                var winImg uint32 = 0U
                let regSt = RegisterWindowSurfaceOnGpu(w, out winImg)
                if regSt == SipServiceProtocol.RpcOk {
                    _winGpuImg[w] = winImg
                } else if regSt == SipServiceProtocol.RpcErrPeerClosed {
                    CloseGpuSession()
                    return false
                } else {
                    DetachWindowSurfaceOnly(w)
                }
            }
            w = w + 1
        }

        if isReconnect {
            GpuReconnectCount = GpuReconnectCount + 1U
        }
        MarkFullScreenDirty()
        return true
    }

    /// Detaches a dead or revoked client swapchain VMO from window slot <paramref name="slot"/> without tearing down the rest of the desktop.
    /// @param slot Zero-based window slot index.
    private func DetachWindowSurfaceOnly(slot int32) void {
        if _winGpuImg[slot] != 0U {
            UnregisterGpuImageBestEffort(_winGpuImg[slot])
            _winGpuImg[slot] = 0U
        }
        if _winSurfaceVmo[slot] != 0UL {
            let _ = SipAbi.CapRevoke(_winSurfaceVmo[slot], 1UL)
            _winSurfaceVmo[slot] = 0UL
        }
        _winByteLen[slot] = 0UL
        _winStride[slot] = 0U
        _winSurfW[slot] = 0U
        _winSurfH[slot] = 0U
    }

    /// Registers one compositor scanout root VMO with GPU.VK via an attenuated RW grant.
    /// @param rootVmo Root scanout VMO handle owned by COMP.EXE.
    /// @param outImageId Receives the allocated GPU.VK image identifier.
    /// @returns RpcOk on success, or a negative RPC error code.
    private func RegisterScanoutVmo(rootVmo uint64, out outImageId uint32) int32 {
        outImageId = 0U
        let gpu = _gpuSession
        if gpu == nil {
            return SipServiceProtocol.RpcErrPeerClosed
        }
        let rwRights = SipAbi.RightsRead | SipAbi.RightsWrite | SipAbi.RightsMap | SipAbi.RightsTransfer
        var grant uint64 = 0UL
        if SipAbi.VmoGrant(rootVmo, rwRights, out grant) != 0L {
            return SipServiceProtocol.RpcErrDenied
        }
        if !gpu.SendHandle(grant) {
            let _ = SipAbi.CapRevoke(grant, 1UL)
            return SipServiceProtocol.RpcErrPeerClosed
        }

        let wh = (uint64(ActiveHeight) << 32) | uint64(ActiveWidth)
        let sf = (uint64(VulkanCapsuleProtocol.VkFormatB8G8R8A8Unorm) << 32) | uint64(ActiveStrideBytes)
        let reply = gpu.Call(VulkanCapsuleProtocol.VkOpRegisterImageVmo, 0U, wh, sf, ActiveByteLength)
        if reply.Status == SipServiceProtocol.RpcOk {
            outImageId = uint32(reply.Res0 & 0xFFFFFFFFUL)
        }
        return reply.Status
    }

    /// Allocates and renders a crisp 32x32 alpha-blended arrow cursor sprite into <see cref="_cursorVmo"/> using <see cref="BasaltVaAllocator"/>.
    /// @returns True when the 4 KB cursor sprite VMO was created and populated cleanly.
    private func CreateCursorSpriteVmo() bool {
        let scratchVa = BasaltVaAllocator.Allocate(4096UL)
        if scratchVa == 0UL {
            return false
        }
        var mapped uint64 = 0UL
        if SipAbi.VmoCreate(4096UL, out _cursorVmo) != 0L || SipAbi.VmoMap(
            0UL,
            _cursorVmo,
            scratchVa,
            0UL,
            4096UL,
            SipAbi.ProtReadWrite,
            out mapped
        ) != 0L {
            if _cursorVmo != 0UL {
                let _ = SipAbi.CapRevoke(_cursorVmo, 1UL)
                _cursorVmo = 0UL
            }
            BasaltVaAllocator.Release(scratchVa, 4096UL)
            return false
        }

        SipAbi.MemZero(mapped, 4096UL)
        let scale = UiScale
        var row uint32 = 0U
        while row < 16U {
            let maxCol = if row < 11U {
                row + 1U
            } else if row == 11U {
                8U
            } else {
                16U - row
            }
            var col uint32 = 0U
            while col < maxCol {
                let isBorder = col == 0U || col == (maxCol - 1U) || row == 0U || (row == 11U && col >= 5U) || row == 15U
                let pxColor = if isBorder {
                    0xFF0F172AU
                } else {
                    0xFFF8FAFCU
                }
                var sy uint32 = 0U
                while sy < scale {
                    let py = (row * scale) + sy
                    var sx uint32 = 0U
                    while sx < scale {
                        let px = (col * scale) + sx
                        if px < 32U && py < 32U {
                            SipAbi.WriteU32(mapped + (uint64(py) * 128UL) + (uint64(px) * 4UL), pxColor)
                        }
                        sx = sx + 1U
                    }
                    sy = sy + 1U
                }
                col = col + 1U
            }
            row = row + 1U
        }
        SipAbi.MemoryFence()
        let _ = SipAbi.VmoUnmap(0UL, _cursorVmo, mapped, 0UL, 4096UL)
        BasaltVaAllocator.Release(scratchVa, 4096UL)
        return true
    }

    /// Registers the 32x32 read-only cursor sprite VMO with GPU.VK.
    /// @param outImageId Receives the allocated GPU.VK image identifier.
    /// @returns RpcOk on success, or a negative RPC error code.
    private func RegisterCursorVmo(out outImageId uint32) int32 {
        outImageId = 0U
        let gpu = _gpuSession
        if gpu == nil {
            return SipServiceProtocol.RpcErrPeerClosed
        }
        let roRights = SipAbi.RightsRead | SipAbi.RightsMap | SipAbi.RightsTransfer
        var grant uint64 = 0UL
        if SipAbi.VmoGrant(_cursorVmo, roRights, out grant) != 0L {
            return SipServiceProtocol.RpcErrDenied
        }
        if !gpu.SendHandle(grant) {
            let _ = SipAbi.CapRevoke(grant, 1UL)
            return SipServiceProtocol.RpcErrPeerClosed
        }
        let wh = (32UL << 32) | 32UL
        let sf = (uint64(VulkanCapsuleProtocol.VkFormatB8G8R8A8Unorm) << 32) | 128UL
        let reply = gpu.Call(VulkanCapsuleProtocol.VkOpRegisterImageVmo, 0U, wh, sf, 4096UL)
        if reply.Status == SipServiceProtocol.RpcOk {
            outImageId = uint32(reply.Res0 & 0xFFFFFFFFUL)
        }
        return reply.Status
    }

    /// Registers the pre-baked R8_UNORM anti-aliased glyph atlas VMO with GPU.VK.
    /// @param outImageId Receives the allocated GPU.VK image identifier.
    /// @returns RpcOk on success, or a negative RPC error code.
    private func RegisterFontAtlasVmo(out outImageId uint32) int32 {
        outImageId = 0U
        let gpu = _gpuSession
        if gpu == nil {
            return SipServiceProtocol.RpcErrPeerClosed
        }
        let roRights = SipAbi.RightsRead | SipAbi.RightsMap | SipAbi.RightsTransfer
        var grant uint64 = 0UL
        if SipAbi.VmoGrant(_fontAtlasVmo, roRights, out grant) != 0L {
            return SipServiceProtocol.RpcErrDenied
        }
        if !gpu.SendHandle(grant) {
            let _ = SipAbi.CapRevoke(grant, 1UL)
            return SipServiceProtocol.RpcErrPeerClosed
        }
        let wh = (uint64(CompositorFontAtlas.AtlasHeight) << 32) | uint64(CompositorFontAtlas.AtlasWidth)
        let sf = (uint64(VulkanCapsuleProtocol.VkFormatR8Unorm) << 32) | uint64(CompositorFontAtlas.AtlasWidth)
        let reply = gpu.Call(
            VulkanCapsuleProtocol.VkOpRegisterImageVmo,
            0U,
            wh,
            sf,
            CompositorFontAtlas.AtlasByteLength
        )
        if reply.Status == SipServiceProtocol.RpcOk {
            outImageId = uint32(reply.Res0 & 0xFFFFFFFFUL)
        }
        return reply.Status
    }

    /// Allocates and renders the procedural Fissure columnar basalt wallpaper VMO at native scanout size, with an aspect-preserving fallback capped at 480 px on the longer edge.
    /// @returns True when created and rendered cleanly.
    private func CreateWallpaperVmo() bool {
        if TryCreateWallpaperAtSize(ActiveWidth, ActiveHeight) {
            return true
        }
        var fbW uint32 = ActiveWidth
        var fbH uint32 = ActiveHeight
        if ActiveWidth >= ActiveHeight {
            fbW = if ActiveWidth < 480U {
                ActiveWidth
            } else {
                480U
            }
            fbH = if ActiveWidth > 0U {
                uint32((uint64(fbW) * uint64(ActiveHeight)) / uint64(ActiveWidth))
            } else {
                1U
            }
            if fbH == 0U {
                fbH = 1U
            }
        } else {
            fbH = if ActiveHeight < 480U {
                ActiveHeight
            } else {
                480U
            }
            fbW = if ActiveHeight > 0U {
                uint32((uint64(fbH) * uint64(ActiveWidth)) / uint64(ActiveHeight))
            } else {
                1U
            }
            if fbW == 0U {
                fbW = 1U
            }
        }
        return TryCreateWallpaperAtSize(fbW, fbH)
    }

    /// Allocates and renders the procedural Fissure wallpaper VMO at the requested dimensions.
    /// @param wpW Target wallpaper width in pixels.
    /// @param wpH Target wallpaper height in pixels.
    /// @returns True when allocation and rendering succeeded.
    private func TryCreateWallpaperAtSize(wpW uint32, wpH uint32) bool {
        if wpW == 0U || wpH == 0U {
            return false
        }
        let bytes = ((uint64(wpW) * 4UL * uint64(wpH)) + 4095UL) & 0xFFFFFFFFFFFFF000UL
        let scratchVa = BasaltVaAllocator.Allocate(bytes)
        if scratchVa == 0UL {
            return false
        }
        var mapped uint64 = 0UL
        if SipAbi.VmoCreate(bytes, out _wallpaperVmo) != 0L || SipAbi.VmoMap(
            0UL,
            _wallpaperVmo,
            scratchVa,
            0UL,
            bytes,
            SipAbi.ProtReadWrite,
            out mapped
        ) != 0L {
            if _wallpaperVmo != 0UL {
                let _ = SipAbi.CapRevoke(_wallpaperVmo, 1UL)
                _wallpaperVmo = 0UL
            }
            BasaltVaAllocator.Release(scratchVa, bytes)
            return false
        }
        _wallpaperW = wpW
        _wallpaperH = wpH
        _wallpaperByteLen = bytes
        BasaltDesktopWallpaper.Render(mapped, wpW, wpH, wpW * 4U, CompositorTheme.ActiveTheme)
        SipAbi.MemoryFence()
        let _ = SipAbi.VmoUnmap(0UL, _wallpaperVmo, mapped, 0UL, bytes)
        BasaltVaAllocator.Release(scratchVa, bytes)
        return true
    }

    /// Re-renders the procedural Fissure wallpaper VMO when the active desktop theme preset changes.
    private func UpdateWallpaperForActiveTheme() void {
        if _wallpaperVmo == 0UL || _wallpaperW == 0U || _wallpaperH == 0U || _wallpaperByteLen == 0UL {
            return
        }
        let scratchVa = BasaltVaAllocator.Allocate(_wallpaperByteLen)
        if scratchVa == 0UL {
            return
        }
        var mapped uint64 = 0UL
        if SipAbi.VmoMap(
            0UL,
            _wallpaperVmo,
            scratchVa,
            0UL,
            _wallpaperByteLen,
            SipAbi.ProtReadWrite,
            out mapped
        ) == 0L {
            BasaltDesktopWallpaper.Render(
                mapped,
                _wallpaperW,
                _wallpaperH,
                _wallpaperW * 4U,
                CompositorTheme.ActiveTheme
            )
            SipAbi.MemoryFence()
            let _ = SipAbi.VmoUnmap(0UL, _wallpaperVmo, mapped, 0UL, _wallpaperByteLen)
        }
        BasaltVaAllocator.Release(scratchVa, _wallpaperByteLen)
    }

    /// Registers the procedural Fissure wallpaper VMO read-only with GPU.VK.
    /// @param outImageId Receives the allocated GPU.VK image identifier.
    /// @returns RpcOk on success, or a negative RPC error code.
    private func RegisterWallpaperVmo(out outImageId uint32) int32 {
        outImageId = 0U
        let gpu = _gpuSession
        if gpu == nil {
            return SipServiceProtocol.RpcErrPeerClosed
        }
        let roRights = SipAbi.RightsRead | SipAbi.RightsMap | SipAbi.RightsTransfer
        var grant uint64 = 0UL
        if SipAbi.VmoGrant(_wallpaperVmo, roRights, out grant) != 0L {
            return SipServiceProtocol.RpcErrDenied
        }
        if !gpu.SendHandle(grant) {
            let _ = SipAbi.CapRevoke(grant, 1UL)
            return SipServiceProtocol.RpcErrPeerClosed
        }
        let wh = (uint64(_wallpaperH) << 32) | uint64(_wallpaperW)
        let sf = (uint64(VulkanCapsuleProtocol.VkFormatB8G8R8A8Unorm) << 32) | uint64(_wallpaperW * 4U)
        let reply = gpu.Call(VulkanCapsuleProtocol.VkOpRegisterImageVmo, 0U, wh, sf, _wallpaperByteLen)
        if reply.Status == SipServiceProtocol.RpcOk {
            outImageId = uint32(reply.Res0 & 0xFFFFFFFFUL)
        }
        return reply.Status
    }

    /// Derives a read-only sub-grant from window <paramref name="slot"/> and registers it zero-copy with GPU.VK.
    /// @param slot Zero-based compositor window slot index.
    /// @param outImageId Receives the allocated GPU.VK image identifier.
    /// @returns RpcOk on success, or a negative RPC error code.
    private func RegisterWindowSurfaceOnGpu(slot int32, out outImageId uint32) int32 {
        outImageId = 0U
        let gpu = _gpuSession
        if gpu == nil {
            return SipServiceProtocol.RpcErrPeerClosed
        }
        let roRights = SipAbi.RightsRead | SipAbi.RightsMap | SipAbi.RightsTransfer
        var subGrant uint64 = 0UL
        if SipAbi.VmoGrant(_winSurfaceVmo[slot], roRights, out subGrant) != 0L {
            return SipServiceProtocol.RpcErrDenied
        }
        if !gpu.SendHandle(subGrant) {
            let _ = SipAbi.CapRevoke(subGrant, 1UL)
            return SipServiceProtocol.RpcErrPeerClosed
        }

        let regW = if _winSurfW[slot] > 0U {
            _winSurfW[slot]
        } else {
            _winW[slot]
        }
        let regH = if _winSurfH[slot] > 0U {
            _winSurfH[slot]
        } else {
            _winH[slot]
        }
        let wh = (uint64(regH) << 32) | uint64(regW)
        let sf = (uint64(VulkanCapsuleProtocol.VkFormatB8G8R8A8Unorm) << 32) | uint64(_winStride[slot])
        let reply = gpu.Call(VulkanCapsuleProtocol.VkOpRegisterImageVmo, 0U, wh, sf, _winByteLen[slot])
        if reply.Status == SipServiceProtocol.RpcOk {
            outImageId = uint32(reply.Res0 & 0xFFFFFFFFUL)
        }
        return reply.Status
    }

    /// Scans active windows for client-revocable surface VMOs that were revoked and detaches them cleanly.
    /// @returns True when at least one revoked window surface was detached.
    private func PruneRevokedWindowSurfaces() bool {
        var pruned = false
        var w int32 = 0
        while w < WindowCapacity {
            if _winActive[w] != 0U && _winSurfaceVmo[w] != 0UL {
                var probe uint64 = 0UL
                let roRights = SipAbi.RightsRead | SipAbi.RightsMap | SipAbi.RightsTransfer
                if SipAbi.VmoGrant(_winSurfaceVmo[w], roRights, out probe) != 0L {
                    DetachWindowSurfaceOnly(w)
                    pruned = true
                } else {
                    let _ = SipAbi.CapRevoke(probe, 1UL)
                }
            }
            w = w + 1
        }
        return pruned
    }

    /// Sends VkOpUnregisterImageVmo to GPU.VK when the GPU session is alive.
    /// @param gpuImgId One-based GPU.VK image identifier.
    private func UnregisterGpuImageBestEffort(gpuImgId uint32) void {
        if let gpu = _gpuSession {
            if gpuImgId != 0U {
                let _ = gpu.Call(VulkanCapsuleProtocol.VkOpUnregisterImageVmo, 0U, uint64(gpuImgId))
            }
        }
    }

    /// Closes the active GPU.VK <see cref="ServiceSession"/> and releases its client session ring.
    private func CloseGpuSession() void {
        if let gpu = _gpuSession {
            gpu.Dispose()
            _gpuSession = nil
        }
    }

    /// Updates pointer coordinates, hit-tests active visible windows from highest Z-order down, supports interactive overlays, shared title-bar regions, drag, and close buttons, and focuses plus raises clicked windows.
    /// @param x Pointer X coordinate in pixels.
    /// @param y Pointer Y coordinate in pixels.
    /// @param buttons Button bitmask (bit 0 = primary left button).
    /// @param outFocusedWinId Receives the one-based focused window identifier, or 0 when no window was hit.
    /// @param outTopZ Receives the updated Z-order of the focused window, or 0.
    /// @param outHitWinId Receives the one-based window identifier currently under the pointer, or 0.
    /// @param outClosedWinId Receives the one-based window identifier whose close box was clicked, or 0.
    /// @returns RpcOk after applying pointer hit-testing, drag, close, and focus updates.
    public func HandlePointerInput(
        x uint32,
        y uint32,
        buttons uint32,
        out outFocusedWinId uint32,
        out outTopZ uint32,
        out outHitWinId uint32,
        out outClosedWinId uint32
    ) int32 {
        outHitWinId = 0U
        outClosedWinId = 0U
        outTopZ = 0U
        let prevX = CursorX
        let prevY = CursorY
        CursorX = if x >= ActiveWidth {
            ActiveWidth - 1U
        } else {
            x
        }
        CursorY = if y >= ActiveHeight {
            ActiveHeight - 1U
        } else {
            y
        }

        if InteractiveMode && (CursorX != prevX || CursorY != prevY) {
            MarkRectDirty(prevX, prevY, prevX + 32U, prevY + 32U)
            MarkRectDirty(CursorX, CursorY, CursorX + 32U, CursorY + 32U)
        }

        let prevButtons = _prevPointerButtons
        let leftNow = (buttons & 1U) != 0U
        let leftPrev = (prevButtons & 1U) != 0U
        _prevPointerButtons = buttons

        if InteractiveMode && CapturedWinId != 0U {
            let capSlot = FindWindowSlot(CapturedWinId)
            if capSlot >= 0 {
                let capOwner = _winOwner[capSlot]
                let dx = int32(CursorX) - int32(prevX)
                let dy = int32(CursorY) - int32(prevY)
                if dx != 0 || dy != 0 {
                    CompositorEventHub.Enqueue(
                        capOwner,
                        CapturedWinId,
                        VulkanCapsuleProtocol.CompEventPointerRelative,
                        uint32(dx),
                        uint32(dy),
                        buttons,
                        0U
                    )
                }
                let changedCapBtns = buttons ^ prevButtons
                if changedCapBtns != 0U {
                    var cBit uint32 = 0U
                    while cBit < 3U {
                        let mask = 1U << int32(cBit)
                        if (changedCapBtns & mask) != 0U {
                            let evKind = if (buttons & mask) != 0U {
                                VulkanCapsuleProtocol.CompEventPointerDown
                            } else {
                                VulkanCapsuleProtocol.CompEventPointerUp
                            }
                            CompositorEventHub.Enqueue(capOwner, CapturedWinId, evKind, 0U, 0U, cBit, buttons)
                        }
                        cBit = cBit + 1U
                    }
                }
                outFocusedWinId = FocusedWindowId
                outTopZ = _winZ[capSlot]
                outHitWinId = CapturedWinId
                return SipServiceProtocol.RpcOk
            }
            CapturedWinId = 0U
        }

        if InteractiveMode && !leftNow && CompositorLayoutEngine.DragMode != CompositorLayoutEngine.DragNone {
            let wasDivider = CompositorLayoutEngine.DragMode == CompositorLayoutEngine.DragDivider
            let wasMove = CompositorLayoutEngine.DragMode == CompositorLayoutEngine.DragMove
            let releasedSlot = CompositorLayoutEngine.DragSlot
            let hadPreview = CompositorLayoutEngine.PreviewValid
            let prevPX = CompositorLayoutEngine.PreviewX
            let prevPY = CompositorLayoutEngine.PreviewY
            let prevPW = CompositorLayoutEngine.PreviewW
            let prevPH = CompositorLayoutEngine.PreviewH
            CompositorLayoutEngine.FinishActiveDrag()
            _dragSlot = -1
            if wasMove && !hadPreview && releasedSlot >= 0 && IsWindowActive(releasedSlot) {
                CompositorEventHub.Enqueue(
                    _winOwner[releasedSlot],
                    _winId[releasedSlot],
                    VulkanCapsuleProtocol.CompEventMoved,
                    _winX[releasedSlot],
                    _winY[releasedSlot],
                    0U,
                    0U
                )
            }
            if wasDivider {
                MarkFullScreenDirty()
            } else {
                if hadPreview && prevPW > 0U && prevPH > 0U {
                    MarkRectDirty(prevPX, prevPY, prevPX + prevPW, prevPY + prevPH)
                }
                if releasedSlot >= 0 && IsWindowActive(releasedSlot) {
                    MarkWindowChromeDirty(releasedSlot)
                }
            }
        } else if InteractiveMode && !leftNow {
            _dragSlot = -1
        }
        if InteractiveMode && leftNow && CompositorLayoutEngine.DragMode != CompositorLayoutEngine.DragNone {
            let activeDragMode = CompositorLayoutEngine.DragMode
            let wasPreview = CompositorLayoutEngine.PreviewValid
            let prevPX = CompositorLayoutEngine.PreviewX
            let prevPY = CompositorLayoutEngine.PreviewY
            let prevPW = CompositorLayoutEngine.PreviewW
            let prevPH = CompositorLayoutEngine.PreviewH
            CompositorLayoutEngine.UpdateActiveDrag(CursorX, CursorY)
            if activeDragMode == CompositorLayoutEngine.DragDivider {
                MarkFullScreenDirty()
            } else {
                let nowPreview = CompositorLayoutEngine.PreviewValid
                let curPX = CompositorLayoutEngine.PreviewX
                let curPY = CompositorLayoutEngine.PreviewY
                let curPW = CompositorLayoutEngine.PreviewW
                let curPH = CompositorLayoutEngine.PreviewH
                if wasPreview != nowPreview ||
                    prevPX != curPX ||
                    prevPY != curPY ||
                    prevPW != curPW ||
                    prevPH != curPH {
                    if wasPreview && prevPW > 0U && prevPH > 0U {
                        MarkRectDirty(prevPX, prevPY, prevPX + prevPW, prevPY + prevPH)
                    }
                    if nowPreview && curPW > 0U && curPH > 0U {
                        MarkRectDirty(curPX, curPY, curPX + curPW, curPY + curPH)
                    }
                }
            }
            outFocusedWinId = FocusedWindowId
            outTopZ = 0U
            outHitWinId = if CompositorLayoutEngine.DragSlot >= 0 {
                _winId[CompositorLayoutEngine.DragSlot]
            } else {
                0U
            }
            return SipServiceProtocol.RpcOk
        }

        let activeWsHit = CompositorWorkspaceManager.ActiveWorkspace
        let hideOpenEdge = InteractiveMode && CompositorLayoutEngine.ShouldHideOpenEdge(activeWsHit)

        if InteractiveMode {
            let revealEdge = CompositorLayoutEngine.HasMaximizedOrFullscreenOnWorkspace(activeWsHit) &&
                !CompositorLayoutEngine.HasFullscreenOnWorkspace(activeWsHit) &&
                !CompositorLayoutEngine.OpenEdgeRevealed
            if CursorX <= 8U &&
                CursorY >= (
                if ActiveHeight > 8U {
                    ActiveHeight - 8U
                } else {
                    0U
                }
            ) &&
                revealEdge {
                CompositorLayoutEngine.OpenEdgeRevealed = true
                CompositorWorkspaceManager.EmitShellAction(VulkanCapsuleProtocol.ShellActionRevealOpenEdge, 1U, 0U)
                MarkFullScreenDirty()
            }
            let divHover = CompositorLayoutEngine.HitTestFlushDivider(activeWsHit, CursorX, CursorY)
            if divHover != CompositorLayoutEngine.HighlightDivider {
                CompositorLayoutEngine.HighlightDivider = divHover
                MarkFullScreenDirty()
            }
            if leftNow && !leftPrev && divHover != CompositorLayoutEngine.DividerHitNone {
                let isDbl = CompositorInputRouter.CheckDoubleClick(CursorX, CursorY, 0x100U + divHover, 0U)
                if isDbl {
                    let axis = if divHover == CompositorLayoutEngine.DividerHitIntersection {
                        VulkanCapsuleProtocol.FlushAxisCenterAll
                    } else if divHover == CompositorLayoutEngine.DividerHitVertical {
                        VulkanCapsuleProtocol.FlushAxisCenterVertical
                    } else {
                        VulkanCapsuleProtocol.FlushAxisCenterHorizontal
                    }
                    let _ = CompositorLayoutEngine.AdjustDivider(activeWsHit, axis, 0, false)
                } else {
                    CompositorLayoutEngine.BeginDividerDrag(activeWsHit, divHover, CursorX, CursorY)
                }
                MarkFullScreenDirty()
                outFocusedWinId = FocusedWindowId
                return SipServiceProtocol.RpcOk
            }
        }

        let borderPx = if InteractiveMode {
            CompositorInlineChrome.BorderPx(UiScale)
        } else {
            2U
        }
        let titleBarH = if InteractiveMode {
            CompositorInlineChrome.TitleBarH(UiScale)
        } else {
            18U
        }
        let chromeTop = titleBarH + borderPx

        var hitIdx int32 = -1
        var hitKind uint32 = CompositorInlineChrome.HitNone
        var hitZ uint32 = 0U
        var maxZ uint32 = 0U
        let trustedSlotHit = if InteractiveMode {
            CompositorWorkspaceManager.GetActiveTrustedOverlaySlot()
        } else {
            -1
        }
        if InteractiveMode {
            var zIdx = _activeWinCount - 1
            while zIdx >= 0 {
                let i = _zSortedSlots[zIdx]
                zIdx = zIdx - 1
                let wf = _winFlags[i]
                let isOverlay = (
                    wf & (VulkanCapsuleProtocol.WindowFlagTrustedOverlay | VulkanCapsuleProtocol.WindowFlagShellOverlay)
                ) != 0U
                if !isOverlay && CompositorWorkspaceManager.GetWindowWorkspace(i) != activeWsHit {
                    continue
                }
                if CompositorLayoutEngine.GetWindowState(i) == VulkanCapsuleProtocol.WindowStateMinimized {
                    continue
                }
                if (wf & VulkanCapsuleProtocol.WindowFlagShellOverlay) != 0U && hideOpenEdge {
                    continue
                }
                if (wf & VulkanCapsuleProtocol.WindowFlagChromeless) == 0U && _winZ[i] > maxZ {
                    maxZ = _winZ[i]
                }
                CompositorWorkspaceManager.GetSharedTitleRect(i, out var sx, out var sy, out var sw, out var sh)
                let hk = CompositorInlineChrome.HitTestWindow(
                    CursorX,
                    CursorY,
                    _winX[i],
                    _winY[i],
                    _winW[i],
                    _winH[i],
                    wf,
                    CompositorLayoutEngine.GetWindowState(i),
                    sx,
                    sy,
                    sw,
                    sh,
                    UiScale
                )
                if hk != CompositorInlineChrome.HitNone {
                    hitIdx = i
                    hitKind = hk
                    hitZ = _winZ[i]
                    break
                }
            }
            if trustedSlotHit >= 0 && hitIdx != trustedSlotHit {
                outFocusedWinId = FocusedWindowId
                return SipServiceProtocol.RpcOk
            }
            if hitIdx >= 0 {
                let modalSlot = CompositorWorkspaceManager.GetBlockingModalSlot(hitIdx)
                if modalSlot >= 0 {
                    let modalId = _winId[modalSlot]
                    if leftNow && !leftPrev {
                        let _ = FocusWindow(-1, modalId, out var mz)
                        outTopZ = uint32(mz)
                        outHitWinId = modalId
                    }
                    outFocusedWinId = FocusedWindowId
                    return SipServiceProtocol.RpcOk
                }
            }
        } else {
            var i int32 = 0
            while i < WindowCapacity {
                if _winActive[i] != 0U {
                    let isChromeless = (_winFlags[i] & VulkanCapsuleProtocol.WindowFlagChromeless) != 0U
                    if !isChromeless && _winZ[i] > maxZ {
                        maxZ = _winZ[i]
                    }
                    let x0 = if isChromeless {
                        _winX[i]
                    } else if _winX[i] >= borderPx {
                        _winX[i] - borderPx
                    } else {
                        0U
                    }
                    let y0 = if isChromeless {
                        _winY[i]
                    } else if _winY[i] >= chromeTop {
                        _winY[i] - chromeTop
                    } else {
                        0U
                    }
                    let x1 = _winX[i] +
                        _winW[i] +
                        (
                        if isChromeless {
                            0U
                        } else {
                            borderPx
                        }
                    )
                    let y1 = _winY[i] +
                        _winH[i] +
                        (
                        if isChromeless {
                            0U
                        } else {
                            borderPx
                        }
                    )
                    if CursorX >= x0 && CursorX < x1 && CursorY >= y0 && CursorY < y1 {
                        if hitIdx < 0 || _winZ[i] >= hitZ {
                            hitIdx = i
                            hitZ = _winZ[i]
                            hitKind = CompositorInlineChrome.HitClient
                        }
                    }
                }
                i = i + 1
            }
        }

        if hitIdx >= 0 {
            outHitWinId = _winId[hitIdx]
        }

        if _hoverWinId != outHitWinId {
            let prevHoverSlot = FindWindowSlot(_hoverWinId)
            if prevHoverSlot >= 0 {
                CompositorEventHub.Enqueue(
                    _winOwner[prevHoverSlot],
                    _hoverWinId,
                    VulkanCapsuleProtocol.CompEventPointerLeave,
                    buttons,
                    0U,
                    0U,
                    0U
                )
            }
            _hoverWinId = outHitWinId
        }

        if hitIdx >= 0 && leftNow && !leftPrev {
            let wf = _winFlags[hitIdx]
            let isChromeless = (wf & VulkanCapsuleProtocol.WindowFlagChromeless) != 0U
            let isInteractiveOverlay = (
                wf & (VulkanCapsuleProtocol.WindowFlagShellOverlay | VulkanCapsuleProtocol.WindowFlagTrustedOverlay)
            ) != 0U
            let canFocus = !isChromeless || isInteractiveOverlay
            if canFocus {
                let winId = _winId[hitIdx]
                let prevFocused = FocusedWindowId
                FocusedWindowId = winId
                if !isChromeless && _winZ[hitIdx] < maxZ {
                    if maxZ >= 0xFFFFFFF0U {
                        NormalizeZOrders()
                        maxZ = uint32(_activeWinCount)
                    }
                    _winZ[hitIdx] = maxZ + 1U
                    RebuildZOrder()
                    MarkWindowChromeDirty(hitIdx)
                }
                if prevFocused != winId {
                    if CapturedWinId == prevFocused {
                        let _ = ReleasePointerCapture()
                    }
                    let prevSlot = FindWindowSlot(prevFocused)
                    if prevSlot >= 0 {
                        MarkWindowChromeDirty(prevSlot)
                        CompositorEventHub.Enqueue(
                            _winOwner[prevSlot],
                            prevFocused,
                            VulkanCapsuleProtocol.CompEventFocusChanged,
                            0U,
                            0U,
                            0U,
                            0U
                        )
                    }
                    MarkWindowChromeDirty(hitIdx)
                    CompositorEventHub.Enqueue(
                        _winOwner[hitIdx],
                        winId,
                        VulkanCapsuleProtocol.CompEventFocusChanged,
                        1U,
                        0U,
                        0U,
                        0U
                    )
                }
                if InteractiveMode && !isInteractiveOverlay {
                    CompositorWorkspaceManager.TouchFocus(hitIdx)
                }

                let isClientAreaHit = hitKind == CompositorInlineChrome.HitClient ||
                    hitKind == CompositorInlineChrome.HitSharedTitleBar
                if InteractiveMode && !isClientAreaHit {
                    var handledChrome = true
                    if hitKind == CompositorInlineChrome.HitClose {
                        outClosedWinId = winId
                        RequestCloseWindow(hitIdx)
                    } else if hitKind == CompositorInlineChrome.HitMax {
                        let stNow = CompositorLayoutEngine.GetWindowState(hitIdx)
                        let act = if stNow == VulkanCapsuleProtocol.WindowStateMaximized {
                            VulkanCapsuleProtocol.WindowActionRestoreStep
                        } else {
                            VulkanCapsuleProtocol.WindowActionMaximize
                        }
                        let _ = CompositorLayoutEngine.ApplyWindowAction(hitIdx, act)
                    } else if hitKind == CompositorInlineChrome.HitMin {
                        let _ = CompositorLayoutEngine.ApplyWindowAction(
                            hitIdx,
                            VulkanCapsuleProtocol.WindowActionMinimize
                        )
                        RestoreFallbackFocusAfterHide(hitIdx)
                    } else if hitKind == CompositorInlineChrome.HitAlwaysOnTop {
                        let _ = CompositorLayoutEngine.ApplyWindowAction(
                            hitIdx,
                            VulkanCapsuleProtocol.WindowActionToggleAlwaysOnTop
                        )
                    } else if hitKind == CompositorInlineChrome.HitSymbol {
                        RequestWindowMenu(hitIdx)
                    } else if hitKind == CompositorInlineChrome.HitDragTitle {
                        if CompositorInputRouter.CheckDoubleClick(CursorX, CursorY, hitKind, winId) {
                            let stNow = CompositorLayoutEngine.GetWindowState(hitIdx)
                            let act = if stNow == VulkanCapsuleProtocol.WindowStateMaximized {
                                VulkanCapsuleProtocol.WindowActionRestoreStep
                            } else {
                                VulkanCapsuleProtocol.WindowActionMaximize
                            }
                            let _ = CompositorLayoutEngine.ApplyWindowAction(hitIdx, act)
                        } else {
                            CompositorLayoutEngine.BeginMoveDrag(hitIdx, CursorX, CursorY)
                            _dragSlot = hitIdx
                        }
                    } else if hitKind >= CompositorInlineChrome.HitResizeL &&
                        hitKind <= CompositorInlineChrome
                        .HitResizeBR {
                        CompositorLayoutEngine.BeginResizeDrag(hitIdx, hitKind, CursorX, CursorY)
                        _dragSlot = hitIdx
                    } else {
                        handledChrome = false
                    }
                    if handledChrome {
                        outFocusedWinId = FocusedWindowId
                        outTopZ = _winZ[hitIdx]
                        return SipServiceProtocol.RpcOk
                    }
                }
            }
        }

        if hitIdx >= 0 && outClosedWinId == 0U && _dragSlot < 0 {
            let wx = _winX[hitIdx]
            let wy = _winY[hitIdx]
            let ww = _winW[hitIdx]
            let wh = _winH[hitIdx]
            let inClient = CursorX >= wx && CursorX < (wx + ww) && CursorY >= wy && CursorY < (wy + wh)
            let inSharedBar = hitKind == CompositorInlineChrome.HitSharedTitleBar &&
                CursorX >= wx &&
                CursorX < (wx + ww) &&
                wy >= titleBarH &&
                CursorY >= (wy - titleBarH) &&
                CursorY < wy
            if inClient || inSharedBar {
                let localX = CursorX - wx
                let localY = if inClient {
                    CursorY - wy
                } else {
                    uint32(int32(CursorY) - int32(wy))
                }
                let hitOwner = _winOwner[hitIdx]
                let hitWin = _winId[hitIdx]
                if CursorX != prevX || CursorY != prevY {
                    CompositorEventHub.Enqueue(
                        hitOwner,
                        hitWin,
                        VulkanCapsuleProtocol.CompEventPointerMove,
                        localX,
                        localY,
                        buttons,
                        0U
                    )
                }
                let changedButtons = buttons ^ prevButtons
                if changedButtons != 0U {
                    var bit uint32 = 0U
                    while bit < 3U {
                        let mask = 1U << int32(bit)
                        if (changedButtons & mask) != 0U {
                            let evKind = if (buttons & mask) != 0U {
                                VulkanCapsuleProtocol.CompEventPointerDown
                            } else {
                                VulkanCapsuleProtocol.CompEventPointerUp
                            }
                            CompositorEventHub.Enqueue(hitOwner, hitWin, evKind, localX, localY, bit, buttons)
                        }
                        bit = bit + 1U
                    }
                }
            }
        }

        outFocusedWinId = FocusedWindowId
        outTopZ = if hitIdx >= 0 {
            _winZ[hitIdx]
        } else {
            0U
        }
        return SipServiceProtocol.RpcOk
    }

    /// Routes a keyboard press or release event through global shortcuts first, enforcing active trusted overlays and blocking modals before delivering to the focused window.
    /// @param packedKey Packed key event (low 16 bits key code, high 16 bits modifiers).
    /// @param unicodeChar Optional decoded Unicode code point.
    /// @param isRelease True for key release, false for key press.
    /// @returns RpcOk when routed or dropped cleanly when no window is focused.
    public func HandleKeyInput(packedKey uint32, unicodeChar uint32, isRelease bool) int32 {
        let keyCode = packedKey & 0xFFFFU
        let mods = packedKey >> 16
        if InteractiveMode && CompositorInputRouter.HandleInteractiveKey(keyCode, mods, unicodeChar, isRelease) {
            return SipServiceProtocol.RpcOk
        }
        var targetSlot = FindWindowSlot(FocusedWindowId)
        if InteractiveMode {
            let trustedSlot = CompositorWorkspaceManager.GetActiveTrustedOverlaySlot()
            if trustedSlot >= 0 {
                targetSlot = trustedSlot
            } else if targetSlot >= 0 {
                let modalSlot = CompositorWorkspaceManager.GetBlockingModalSlot(targetSlot)
                if modalSlot >= 0 {
                    targetSlot = modalSlot
                }
            }
        }
        if targetSlot < 0 {
            return SipServiceProtocol.RpcOk
        }
        let targetWinId = _winId[targetSlot]
        let evKind = if isRelease {
            VulkanCapsuleProtocol.CompEventKeyUp
        } else {
            VulkanCapsuleProtocol.CompEventKeyDown
        }
        CompositorEventHub.Enqueue(_winOwner[targetSlot], targetWinId, evKind, keyCode, mods, unicodeChar, 0U)
        return SipServiceProtocol.RpcOk
    }

    /// Routes pointer scroll wheel deltas to the visible window under (<paramref name="x"/>, <paramref name="y"/>) without altering focus or stacking.
    /// @param x Desktop pointer X coordinate.
    /// @param y Desktop pointer Y coordinate.
    /// @param deltaX Signed horizontal wheel delta.
    /// @param deltaY Signed vertical wheel delta.
    /// @param mods Keyboard modifier bitmask.
    /// @returns RpcOk after routing or safely ignoring when no window lies underneath.
    public func HandlePointerWheel(x uint32, y uint32, deltaX uint32, deltaY uint32, mods uint32) int32 {
        let activeWs = CompositorWorkspaceManager.ActiveWorkspace
        let hideOpenEdge = InteractiveMode && CompositorLayoutEngine.ShouldHideOpenEdge(activeWs)
        let trustedSlot = if InteractiveMode {
            CompositorWorkspaceManager.GetActiveTrustedOverlaySlot()
        } else {
            -1
        }
        var zIdx = _activeWinCount - 1
        while zIdx >= 0 {
            let s = _zSortedSlots[zIdx]
            zIdx = zIdx - 1
            let wf = _winFlags[s]
            let isOverlay = (
                wf & (VulkanCapsuleProtocol.WindowFlagTrustedOverlay | VulkanCapsuleProtocol.WindowFlagShellOverlay)
            ) != 0U
            if InteractiveMode && !isOverlay && CompositorWorkspaceManager.GetWindowWorkspace(s) != activeWs {
                continue
            }
            if InteractiveMode && CompositorLayoutEngine.GetWindowState(
                s
            ) == VulkanCapsuleProtocol.WindowStateMinimized {
                continue
            }
            if (wf & VulkanCapsuleProtocol.WindowFlagShellOverlay) != 0U && hideOpenEdge {
                continue
            }
            if x >= _winX[s] && x < (_winX[s] + _winW[s]) && y >= _winY[s] && y < (_winY[s] + _winH[s]) {
                if trustedSlot >= 0 && s != trustedSlot {
                    return SipServiceProtocol.RpcOk
                }
                if InteractiveMode && CompositorWorkspaceManager.GetBlockingModalSlot(s) >= 0 {
                    return SipServiceProtocol.RpcOk
                }
                CompositorEventHub.Enqueue(
                    _winOwner[s],
                    _winId[s],
                    VulkanCapsuleProtocol.CompEventPointerWheel,
                    deltaX,
                    deltaY,
                    mods,
                    0U
                )
                return SipServiceProtocol.RpcOk
            }
        }
        return SipServiceProtocol.RpcOk
    }

    /// Returns true when window <paramref name="slot"/> is active.
    /// @param slot Zero-based window slot index.
    /// @returns True when active.
    public func IsWindowActive(slot int32) bool -> slot >= 0 && slot < WindowCapacity && _winActive[slot] != 0U

    /// Returns the monotonic non-zero window identifier bound to <paramref name="slot"/>, or 0 when inactive.
    /// @param slot Zero-based window slot index.
    /// @returns Window identifier or 0.
    public func GetWindowId(slot int32) uint32 -> if slot >= 0 && slot < WindowCapacity && _winActive[slot] != 0U {
        _winId[slot]
    } else {
        0U
    }

    /// Resolves a monotonic window identifier to its active zero-based slot index, or -1 if not found.
    /// @param winId Monotonic window identifier.
    /// @returns Zero-based slot index, or -1.
    public func FindWindowSlot(winId uint32) int32 {
        if winId == 0U {
            return -1
        }
        var s int32 = 0
        while s < WindowCapacity {
            if _winActive[s] != 0U && _winId[s] == winId {
                return s
            }
            s = s + 1
        }
        return -1
    }

    /// Returns true when window <paramref name="slot"/> was created by a privileged Base OS or `sys.shell` caller.
    /// @param slot Zero-based window slot index.
    /// @returns True when privileged.
    public func IsWindowPrivileged(slot int32) bool -> slot >= 0 && slot < WindowCapacity && _winPrivileged[slot] != 0U

    /// Returns the client left X coordinate of window <paramref name="slot"/>.
    /// @param slot Zero-based window slot index.
    /// @returns Client X coordinate.
    public func GetWindowX(slot int32) uint32 -> _winX[slot]

    /// Returns the client top Y coordinate of window <paramref name="slot"/>.
    /// @param slot Zero-based window slot index.
    /// @returns Client Y coordinate.
    public func GetWindowY(slot int32) uint32 -> _winY[slot]

    /// Returns the client width of window <paramref name="slot"/>.
    /// @param slot Zero-based window slot index.
    /// @returns Client width.
    public func GetWindowW(slot int32) uint32 -> _winW[slot]

    /// Returns the client height of window <paramref name="slot"/>.
    /// @param slot Zero-based window slot index.
    /// @returns Client height.
    public func GetWindowH(slot int32) uint32 -> _winH[slot]

    /// Returns the Z-order priority of window <paramref name="slot"/>.
    /// @param slot Zero-based window slot index.
    /// @returns Z-order value.
    public func GetWindowZ(slot int32) uint32 -> _winZ[slot]

    /// Returns the flag bitmask of window <paramref name="slot"/>.
    /// @param slot Zero-based window slot index.
    /// @returns Window flags.
    public func GetWindowFlags(slot int32) uint32 -> _winFlags[slot]

    /// Returns the owning client session slot index for window <paramref name="slot"/>.
    /// @param slot Zero-based window slot index.
    /// @returns Owning session slot index.
    public func GetWindowOwner(slot int32) int32 -> _winOwner[slot]

    /// Exposes Z-order sorting to sibling layout and workspace modules.
    public func RebuildZOrderPublic() void {
        RebuildZOrder()
    }

    /// Exposes chrome damage marking to sibling layout and workspace modules.
    /// @param slot Zero-based window slot index.
    public func MarkWindowDirtyPublic(slot int32) void {
        MarkWindowChromeDirty(slot)
    }

    /// Updates window geometry directly from the layout engine.
    /// @param slot Zero-based window slot index.
    /// @param x Target client X coordinate.
    /// @param y Target client Y coordinate.
    /// @param w Target client width.
    /// @param h Target client height.
    /// @param emitEvents True to notify the owning client of move and resize events.
    public func SetWindowGeometryInternal(slot int32, x uint32, y uint32, w uint32, h uint32, emitEvents bool) void {
        let winId = _winId[slot]
        let moved = x != _winX[slot] || y != _winY[slot]
        let resized = w != _winW[slot] || h != _winH[slot]
        MarkWindowChromeDirty(slot)
        _winX[slot] = x
        _winY[slot] = y
        _winW[slot] = w
        _winH[slot] = h
        MarkWindowChromeDirty(slot)
        if emitEvents && moved {
            CompositorEventHub.Enqueue(_winOwner[slot], winId, VulkanCapsuleProtocol.CompEventMoved, x, y, 0U, 0U)
        }
        if emitEvents && resized {
            CompositorEventHub.Enqueue(
                _winOwner[slot],
                winId,
                VulkanCapsuleProtocol.CompEventResized,
                w,
                h,
                UiScale,
                0U
            )
        }
    }

    /// Sets or clears a window flag bit from sibling layout and workspace modules.
    /// @param slot Zero-based window slot index.
    /// @param mask Flag bitmask to update.
    /// @param enabled True to set bits, false to clear bits.
    public func SetWindowFlagBitInternal(slot int32, mask uint32, enabled bool) void {
        if enabled {
            _winFlags[slot] = _winFlags[slot] | mask
        } else {
            _winFlags[slot] = _winFlags[slot] & (~mask)
        }
    }

    /// Emits `CompEventStateChanged` to the owning client session.
    /// @param slot Zero-based window slot index.
    /// @param newState Updated `WindowState*` constant.
    public func NotifyStateChanged(slot int32, newState uint32) void {
        let winId = _winId[slot]
        CompositorEventHub.Enqueue(
            _winOwner[slot],
            winId,
            VulkanCapsuleProtocol.CompEventStateChanged,
            newState,
            _winFlags[slot],
            0U,
            0U
        )
        CompositorWorkspaceManager.EmitShellAction(VulkanCapsuleProtocol.ShellActionWindowListChanged, winId, newState)
    }

    /// Sends `CompEventCloseRequested` to the owner of window <paramref name="slot"/>.
    /// @param slot Zero-based window slot index.
    public func RequestCloseWindow(slot int32) void {
        CompositorEventHub.Enqueue(
            _winOwner[slot],
            _winId[slot],
            VulkanCapsuleProtocol.CompEventCloseRequested,
            0U,
            0U,
            0U,
            0U
        )
    }

    /// Sends `CompEventWindowMenuRequested` to both the window owner and any subscribed shell.
    /// @param slot Zero-based window slot index.
    public func RequestWindowMenu(slot int32) void {
        let winId = _winId[slot]
        CompositorEventHub.Enqueue(
            _winOwner[slot],
            winId,
            VulkanCapsuleProtocol.CompEventWindowMenuRequested,
            _winX[slot],
            _winY[slot],
            0U,
            0U
        )
        if CompositorWorkspaceManager.ShellSubscriberSlot >= 0 &&
            CompositorWorkspaceManager.ShellSubscriberSlot != _winOwner[slot] {
            CompositorEventHub.Enqueue(
                CompositorWorkspaceManager.ShellSubscriberSlot,
                winId,
                VulkanCapsuleProtocol.CompEventWindowMenuRequested,
                _winX[slot],
                _winY[slot],
                0U,
                0U
            )
        }
    }

    /// Jumps to <paramref name="winId"/> across workspaces, unminimizes if needed, and focuses it.
    /// @param winId One-based target window identifier.
    public func FocusAndJumpToWindow(winId uint32) void {
        let slot = FindWindowSlot(winId)
        if slot < 0 {
            return
        }
        let targetWs = CompositorWorkspaceManager.GetWindowWorkspace(slot)
        if targetWs != CompositorWorkspaceManager.ActiveWorkspace {
            let _ = CompositorWorkspaceManager.SwitchWorkspace(targetWs, out var prevWin)
            let _ = prevWin
            MarkFullScreenDirty()
        }
        if CompositorLayoutEngine.GetWindowState(slot) == VulkanCapsuleProtocol.WindowStateMinimized {
            let _ = CompositorLayoutEngine.ApplyWindowAction(slot, VulkanCapsuleProtocol.WindowActionRestoreStep)
        }
        let _ = FocusWindow(-1, winId, out var newZ)
        let _ = newZ
        MarkFullScreenDirty()
    }

    /// Switches linked workspaces by a signed delta and restores the destination workspace's last focused window.
    /// @param delta Signed workspace step.
    public func SwitchWorkspaceDeltaInternal(delta int32) void {
        let _ = CompositorWorkspaceManager.SwitchWorkspaceDelta(delta, out var restoreId)
        FocusedWindowId = restoreId
        if restoreId != 0U {
            let _ = FocusWindow(-1, restoreId, out var newZ)
            let _ = newZ
        }
        MarkFullScreenDirty()
    }

    /// Restores keyboard focus to the highest-MRU visible window in the active workspace after closing or minimizing.
    /// @param hiddenSlot Zero-based slot that was closed or minimized.
    public func RestoreFallbackFocusAfterHide(hiddenSlot int32) void {
        if CapturedWinId != 0U && CapturedWinId == _winId[hiddenSlot] {
            let _ = ReleasePointerCapture()
        }
        let fb = CompositorWorkspaceManager.FindFallbackFocusSlot(
            CompositorWorkspaceManager.ActiveWorkspace,
            hiddenSlot
        )
        if fb >= 0 {
            let _ = FocusWindow(-1, _winId[fb], out var newZ)
            let _ = newZ
        } else {
            let _ = ReleasePointerCapture()
            FocusedWindowId = 0U
        }
    }

    /// Enables or releases relative pointer capture on <paramref name="winId"/>.
    /// @param ownerScope Calling client session index, or -1 for privileged callers.
    /// @param winId One-based target window identifier.
    /// @param enable True to enable capture, false to release it.
    /// @returns RpcOk on success, or an explicit negative RPC error code.
    public func SetPointerCapture(ownerScope int32, winId uint32, enable bool) int32 {
        if !enable {
            if CapturedWinId == winId || ownerScope < 0 {
                let _ = ReleasePointerCapture()
            }
            return SipServiceProtocol.RpcOk
        }
        if winId == 0U {
            return SipServiceProtocol.RpcErrInvalid
        }
        let slot = FindWindowSlot(winId)
        if slot < 0 {
            return SipServiceProtocol.RpcErrNotFound
        }
        if ownerScope >= 0 && _winOwner[slot] != ownerScope {
            return SipServiceProtocol.RpcErrDenied
        }
        if FocusedWindowId != winId || CompositorWorkspaceManager.GetActiveTrustedOverlaySlot() >= 0 {
            return SipServiceProtocol.RpcErrDenied
        }
        if CapturedWinId != 0U && CapturedWinId != winId {
            let _ = ReleasePointerCapture()
        }
        CapturedWinId = winId
        CompositorEventHub.Enqueue(
            _winOwner[slot],
            winId,
            VulkanCapsuleProtocol.CompEventCaptureChanged,
            1U,
            0U,
            0U,
            0U
        )
        MarkRectDirty(CursorX, CursorY, CursorX + 32U, CursorY + 32U)
        return SipServiceProtocol.RpcOk
    }

    /// Unconditionally releases active relative pointer capture and notifies the owning window.
    /// @returns True when capture had been active prior to this call.
    public func ReleasePointerCapture() bool {
        let prev = CapturedWinId
        if prev == 0U {
            return false
        }
        CapturedWinId = 0U
        let slot = FindWindowSlot(prev)
        if slot >= 0 {
            CompositorEventHub.Enqueue(
                _winOwner[slot],
                prev,
                VulkanCapsuleProtocol.CompEventCaptureChanged,
                0U,
                0U,
                0U,
                0U
            )
        }
        MarkRectDirty(CursorX, CursorY, CursorX + 32U, CursorY + 32U)
        return true
    }

    /// Sends a liveness ping event to window <paramref name="winId"/>.
    /// @param winId One-based target window identifier.
    /// @param nonce Non-zero correlation nonce (auto-assigned when 0).
    /// @returns RpcOk when queued, or a negative RPC error code.
    public func PingWindow(winId uint32, nonce uint32) int32 {
        if winId == 0U {
            return SipServiceProtocol.RpcErrInvalid
        }
        let slot = FindWindowSlot(winId)
        if slot < 0 {
            return SipServiceProtocol.RpcErrNotFound
        }
        var effNonce = nonce
        if effNonce == 0U {
            effNonce = _nextPingNonce
            _nextPingNonce = _nextPingNonce + 1U
            if _nextPingNonce == 0U {
                _nextPingNonce = 1U
            }
        }
        _winPingNonce[slot] = effNonce
        _winPingSentTsc[slot] = SipAbi.ReadTsc()
        CompositorEventHub.Enqueue(_winOwner[slot], winId, VulkanCapsuleProtocol.CompEventPing, effNonce, 0U, 0U, 0U)
        return SipServiceProtocol.RpcOk
    }

    /// Records a liveness pong echo from the owner of <paramref name="winId"/>.
    /// @param ownerScope Calling client session index, or -1 for privileged callers.
    /// @param winId One-based target window identifier.
    /// @param nonce Echoed ping nonce.
    /// @returns RpcOk on success, or a negative RPC error code.
    public func PongWindow(ownerScope int32, winId uint32, nonce uint32) int32 {
        if winId == 0U {
            return SipServiceProtocol.RpcErrInvalid
        }
        let slot = FindWindowSlot(winId)
        if slot < 0 {
            return SipServiceProtocol.RpcErrNotFound
        }
        if ownerScope >= 0 && _winOwner[slot] != ownerScope {
            return SipServiceProtocol.RpcErrDenied
        }
        _winLastPongNonce[slot] = nonce
        return SipServiceProtocol.RpcOk
    }

    /// Queries whether window <paramref name="winId"/> has answered its latest liveness ping.
    /// @param winId One-based target window identifier.
    /// @param outIsResponsive Receives true when no ping is unanswered.
    /// @param outPendingNonce Receives the latest pending ping nonce (0 when responsive).
    /// @param outElapsedCycles Receives TSC cycles elapsed since the pending ping was sent.
    /// @returns RpcOk on success, or a negative RPC error code.
    public func QueryWindowResponsive(
        winId uint32,
        out outIsResponsive bool,
        out outPendingNonce uint32,
        out outElapsedCycles uint64
    ) int32 {
        outIsResponsive = true
        outPendingNonce = 0U
        outElapsedCycles = 0UL
        if winId == 0U {
            return SipServiceProtocol.RpcErrInvalid
        }
        let slot = FindWindowSlot(winId)
        if slot < 0 {
            return SipServiceProtocol.RpcErrNotFound
        }
        let pending = _winPingNonce[slot]
        if pending != 0U && _winLastPongNonce[slot] != pending {
            outIsResponsive = false
            outPendingNonce = pending
            let now = SipAbi.ReadTsc()
            outElapsedCycles = if now >= _winPingSentTsc[slot] {
                now - _winPingSentTsc[slot]
            } else {
                0UL
            }
        }
        return SipServiceProtocol.RpcOk
    }

    /// Returns true when window slot <paramref name="slot"/> has an unanswered pending liveness ping.
    /// @param slot Zero-based window slot index.
    /// @returns True when a pending ping has not yet been echoed.
    public func IsWindowStalled(slot int32) bool {
        if slot < 0 || slot >= WindowCapacity || _winActive[slot] == 0U {
            return false
        }
        let pending = _winPingNonce[slot]
        return pending != 0U && _winLastPongNonce[slot] != pending
    }

    /// Returns the pending unanswered ping nonce for window slot <paramref name="slot"/>, or 0 when idle.
    /// @param slot Zero-based window slot index.
    /// @returns Pending nonce or 0 when idle.
    public func GetPendingPingNonce(slot int32) uint32 -> if slot >= 0 && slot < WindowCapacity {
        _winPingNonce[slot]
    } else {
        0U
    }

    /// Updates software display dimming brightness percentage clamped to `10..100`.
    /// @param percent Target brightness percentage (`10..100`).
    /// @returns RpcOk on success.
    public func SetBrightness(percent uint32) int32 {
        DisplayBrightness = if percent < 10U {
            10U
        } else if percent > 100U {
            100U
        } else {
            percent
        }
        MarkFullScreenDirty()
        return SipServiceProtocol.RpcOk
    }
}
