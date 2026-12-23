using System;
using Basalt.Sdk;
using Basalt.Sdk.Abi;
using Basalt.Sip.Common;

namespace Basalt.Desktop.Sdk
{
    /// <summary>Compositor telemetry snapshot returned by <see cref="BasaltDesktopSession.QueryStats"/>.</summary>
    public readonly struct BasaltDesktopStats
    {
        /// <summary>Number of currently active compositor windows.</summary>
        public readonly uint ActiveWindows;

        /// <summary>Cumulative composited desktop frames.</summary>
        public readonly ulong CompositedFrames;

        /// <summary>Last composited desktop framebuffer 64-bit FNV-1a digest.</summary>
        public readonly ulong LastFrameHash;

        /// <summary>Cumulative GPU driver reconnect events observed by `UI.COMP`.</summary>
        public readonly ulong GpuReconnects;

        /// <summary>Active GPU backend kind identifier reported by `UI.COMP` (`GpuBackend*`).</summary>
        public readonly uint GpuBackendKind;

        /// <summary>Initializes a new desktop compositor telemetry snapshot.</summary>
        /// <param name="activeWindows">Active window count.</param>
        /// <param name="compositedFrames">Composited frame count.</param>
        /// <param name="lastFrameHash">Last frame digest.</param>
        /// <param name="gpuReconnects">GPU reconnect count.</param>
        /// <param name="gpuBackendKind">Active `VulkanCapsuleProtocol.GpuBackend*` identifier.</param>
        public BasaltDesktopStats(
            uint activeWindows,
            ulong compositedFrames,
            ulong lastFrameHash,
            ulong gpuReconnects,
            uint gpuBackendKind = 0U)
        {
            ActiveWindows = activeWindows;
            CompositedFrames = compositedFrames;
            LastFrameHash = lastFrameHash;
            GpuReconnects = gpuReconnects;
            GpuBackendKind = gpuBackendKind;
        }

        /// <summary>Unpacks a <see cref="BasaltDesktopStats"/> value from a `CompOpQueryStats` <see cref="RpcReply"/>.</summary>
        /// <param name="reply">Reply returned by `CompOpQueryStats`.</param>
        /// <returns>Decoded telemetry snapshot.</returns>
        public static BasaltDesktopStats FromRpcReply(RpcReply reply)
            => new BasaltDesktopStats(
                (uint)reply.Res0,
                reply.Res1,
                reply.Res2,
                reply.Res3 >> 32,
                VulkanCapsuleProtocol.UnpackLowU32(reply.Res3));
    }

    /// <summary>Compositor frame pacing and partial-damage telemetry returned by <see cref="BasaltDesktopSession.QueryPacingStats"/>.</summary>
    public readonly struct BasaltDesktopPacingStats
    {
        /// <summary>Cumulative composited desktop frames.</summary>
        public readonly ulong CompositedFrames;

        /// <summary>Cumulative frames composited via partial scissor damage tracking.</summary>
        public readonly ulong PartialDamageFrames;

        /// <summary>Monotonic TSC cycles elapsed while compositing the most recent frame.</summary>
        public readonly ulong LastFrameCycles;

        /// <summary>Peak monotonic TSC cycles observed for a single composited frame.</summary>
        public readonly ulong MaxFrameCycles;

        /// <summary>Initializes a new compositor pacing telemetry snapshot.</summary>
        /// <param name="compositedFrames">Cumulative composited frame count.</param>
        /// <param name="partialDamageFrames">Cumulative partial-damage frame count.</param>
        /// <param name="lastFrameCycles">Most recent frame cycle duration.</param>
        /// <param name="maxFrameCycles">Peak frame cycle duration.</param>
        public BasaltDesktopPacingStats(
            ulong compositedFrames,
            ulong partialDamageFrames,
            ulong lastFrameCycles,
            ulong maxFrameCycles)
        {
            CompositedFrames = compositedFrames;
            PartialDamageFrames = partialDamageFrames;
            LastFrameCycles = lastFrameCycles;
            MaxFrameCycles = maxFrameCycles;
        }

        /// <summary>Unpacks a <see cref="BasaltDesktopPacingStats"/> value from a `CompOpQueryPacingStats` <see cref="RpcReply"/>.</summary>
        /// <param name="reply">Reply returned by `CompOpQueryPacingStats`.</param>
        /// <returns>Decoded pacing telemetry snapshot.</returns>
        public static BasaltDesktopPacingStats FromRpcReply(RpcReply reply)
            => new BasaltDesktopPacingStats(reply.Res0, reply.Res1, reply.Res2, reply.Res3);
    }

    /// <summary>Active desktop display geometry, DPI scaling factor, cursor position, and focus state returned by `CompOpQueryDesktopGeometry`.</summary>
    public readonly struct BasaltDesktopGeometry
    {
        /// <summary>Active desktop scanout width in pixels.</summary>
        public readonly uint Width;

        /// <summary>Active desktop scanout height in pixels.</summary>
        public readonly uint Height;

        /// <summary>Active integer HiDPI UI scale factor (1 or 2).</summary>
        public readonly uint UiScale;

        /// <summary>Current desktop cursor X coordinate in pixels.</summary>
        public readonly uint CursorX;

        /// <summary>Current desktop cursor Y coordinate in pixels.</summary>
        public readonly uint CursorY;

        /// <summary>One-based identifier of the currently focused window, or 0 when unfocused.</summary>
        public readonly uint FocusedWindowId;

        /// <summary>Initializes a new desktop geometry snapshot.</summary>
        /// <param name="width">Desktop width in pixels.</param>
        /// <param name="height">Desktop height in pixels.</param>
        /// <param name="uiScale">Integer HiDPI scale factor.</param>
        /// <param name="cursorX">Cursor X coordinate.</param>
        /// <param name="cursorY">Cursor Y coordinate.</param>
        /// <param name="focusedWindowId">Focused window identifier, or 0.</param>
        public BasaltDesktopGeometry(
            uint width,
            uint height,
            uint uiScale,
            uint cursorX,
            uint cursorY,
            uint focusedWindowId)
        {
            Width = width;
            Height = height;
            UiScale = uiScale;
            CursorX = cursorX;
            CursorY = cursorY;
            FocusedWindowId = focusedWindowId;
        }

        /// <summary>Unpacks a <see cref="BasaltDesktopGeometry"/> value from a `CompOpQueryDesktopGeometry` <see cref="RpcReply"/>.</summary>
        /// <param name="reply">Reply returned by `CompOpQueryDesktopGeometry`.</param>
        /// <returns>Decoded desktop geometry snapshot.</returns>
        public static BasaltDesktopGeometry FromRpcReply(RpcReply reply)
            => new BasaltDesktopGeometry(
                VulkanCapsuleProtocol.UnpackLowU32(reply.Res0),
                VulkanCapsuleProtocol.UnpackHighU32(reply.Res0),
                reply.Res1 >= 1UL ? (uint)reply.Res1 : 1U,
                VulkanCapsuleProtocol.UnpackLowU32(reply.Res2),
                VulkanCapsuleProtocol.UnpackHighU32(reply.Res2),
                (uint)reply.Res3);
    }

    /// <summary>Input or window lifecycle event delivered by `UI.COMP` via the SPSC event ring or `CompOpPollEvent`.</summary>
    public readonly struct BasaltWindowEvent
    {
        /// <summary>One-based target window identifier, or 0 for desktop-level events.</summary>
        public readonly uint WindowId;

        /// <summary>Event kind constant (`VulkanCapsuleProtocol.CompEvent*`).</summary>
        public readonly uint Kind;

        /// <summary>First 32-bit event payload word.</summary>
        public readonly uint Param0;

        /// <summary>Second 32-bit event payload word.</summary>
        public readonly uint Param1;

        /// <summary>Third 32-bit event payload word.</summary>
        public readonly uint Param2;

        /// <summary>Fourth 32-bit event payload word.</summary>
        public readonly uint Param3;

        /// <summary>Monotonic TSC timestamp recorded by `UI.COMP` when the event was generated.</summary>
        public readonly ulong TimestampTsc;

        /// <summary>Initializes a new compositor window event.</summary>
        /// <param name="windowId">Target one-based window identifier.</param>
        /// <param name="kind">Event kind constant.</param>
        /// <param name="param0">First payload word.</param>
        /// <param name="param1">Second payload word.</param>
        /// <param name="param2">Third payload word.</param>
        /// <param name="param3">Fourth payload word.</param>
        /// <param name="timestampTsc">Monotonic TSC timestamp.</param>
        public BasaltWindowEvent(
            uint windowId,
            uint kind,
            uint param0,
            uint param1,
            uint param2,
            uint param3,
            ulong timestampTsc)
        {
            WindowId = windowId;
            Kind = kind;
            Param0 = param0;
            Param1 = param1;
            Param2 = param2;
            Param3 = param3;
            TimestampTsc = timestampTsc;
        }

        /// <summary>Gets a value indicating whether this event holds a non-empty event kind.</summary>
        public bool HasEvent => Kind != VulkanCapsuleProtocol.CompEventNone;

        /// <summary>Gets the window-local pointer X coordinate or moved X coordinate (<see cref="Param0"/>).</summary>
        public uint X => Param0;

        /// <summary>Gets the window-local pointer Y coordinate or moved Y coordinate (<see cref="Param1"/>).</summary>
        public uint Y => Param1;

        /// <summary>Gets the resized window width (<see cref="Param0"/>).</summary>
        public uint Width => Param0;

        /// <summary>Gets the resized window height (<see cref="Param1"/>).</summary>
        public uint Height => Param1;

        /// <summary>Gets the HiDPI UI scale factor on resize events (<see cref="Param2"/>).</summary>
        public uint UiScale => Param2;

        /// <summary>Gets the keyboard key code on key events (<see cref="Param0"/>).</summary>
        public uint KeyCode => Param0;

        /// <summary>Gets the keyboard modifier bitmask on key events (<see cref="Param1"/>).</summary>
        public uint KeyModifiers => Param1;

        /// <summary>Gets the Unicode code point on key events (<see cref="Param2"/>).</summary>
        public uint UnicodeChar => Param2;

        /// <summary>Gets a value indicating whether the window gained focus on `CompEventFocusChanged`.</summary>
        public bool IsFocused => Param0 != 0U;

        /// <summary>Gets the signed horizontal relative pointer delta on `CompEventPointerRelative` or wheel delta on `CompEventPointerWheel`.</summary>
        public int DeltaX => (int)Param0;

        /// <summary>Gets the signed vertical relative pointer delta on `CompEventPointerRelative` or wheel delta on `CompEventPointerWheel`.</summary>
        public int DeltaY => (int)Param1;

        /// <summary>Gets a value indicating whether pointer capture is active on `CompEventCaptureChanged`.</summary>
        public bool IsCaptured => Param0 != 0U;

        /// <summary>Gets the liveness ping correlation nonce on `CompEventPing`.</summary>
        public uint PingNonce => Param0;

        /// <summary>Unpacks a <see cref="BasaltWindowEvent"/> from a `CompOpPollEvent` <see cref="RpcReply"/>.</summary>
        /// <param name="reply">Reply returned by `CompOpPollEvent`.</param>
        /// <returns>Decoded event value.</returns>
        public static BasaltWindowEvent FromRpcReply(RpcReply reply)
            => new BasaltWindowEvent(
                VulkanCapsuleProtocol.UnpackHighU32(reply.Res0),
                VulkanCapsuleProtocol.UnpackLowU32(reply.Res0),
                VulkanCapsuleProtocol.UnpackLowU32(reply.Res1),
                VulkanCapsuleProtocol.UnpackHighU32(reply.Res1),
                VulkanCapsuleProtocol.UnpackLowU32(reply.Res2),
                VulkanCapsuleProtocol.UnpackHighU32(reply.Res2),
                reply.Res3);
    }

    /// <summary>Read-only 128-byte wire metadata record describing one active `UI.COMP` window returned by <see cref="BasaltShellControlSession.ListWindows"/>.</summary>
    public readonly struct BasaltWindowInfo
    {
        /// <summary>Byte stride of each serialized window descriptor record written by `CompOpListWindows`.</summary>
        public const ulong WireRecordBytes = 128UL;

        /// <summary>Maximum UTF-8 title byte length carried inline in each 128-byte window record.</summary>
        public const int MaxTitleBytes = 64;

        /// <summary>One-based compositor window identifier.</summary>
        public readonly uint WindowId;

        /// <summary>Full 32-bit owning parent window identifier, or 0 when unowned.</summary>
        public readonly uint ParentWindowId;

        /// <summary>Current desktop X coordinate in pixels.</summary>
        public readonly uint X;

        /// <summary>Current desktop Y coordinate in pixels.</summary>
        public readonly uint Y;

        /// <summary>Current client width in pixels.</summary>
        public readonly uint Width;

        /// <summary>Current client height in pixels.</summary>
        public readonly uint Height;

        /// <summary>Current Z-order layer priority.</summary>
        public readonly uint ZOrder;

        /// <summary>Window creation flags (`VulkanCapsuleProtocol.WindowFlag*`).</summary>
        public readonly uint Flags;

        /// <summary>Packed placement state, pin number, and `WindowMetaFlag*` bitmask.</summary>
        public readonly uint StateAndMeta;

        /// <summary>Full 32-bit zero-based linked workspace identifier owning this window.</summary>
        public readonly uint WorkspaceId;

        /// <summary>Monotonic MRU focus sequence number.</summary>
        public readonly uint MruSeq;

        /// <summary>Byte length of the inline UTF-8 window title (`0..64`).</summary>
        public readonly uint TitleByteLength;

        /// <summary>Application grouping tag.</summary>
        public readonly ulong AppGroupTag;

        /// <summary>Title UTF-8 bytes 0..7 packed little-endian.</summary>
        private readonly ulong _title0;

        /// <summary>Title UTF-8 bytes 8..15 packed little-endian.</summary>
        private readonly ulong _title1;

        /// <summary>Title UTF-8 bytes 16..23 packed little-endian.</summary>
        private readonly ulong _title2;

        /// <summary>Title UTF-8 bytes 24..31 packed little-endian.</summary>
        private readonly ulong _title3;

        /// <summary>Title UTF-8 bytes 32..39 packed little-endian.</summary>
        private readonly ulong _title4;

        /// <summary>Title UTF-8 bytes 40..47 packed little-endian.</summary>
        private readonly ulong _title5;

        /// <summary>Title UTF-8 bytes 48..55 packed little-endian.</summary>
        private readonly ulong _title6;

        /// <summary>Title UTF-8 bytes 56..63 packed little-endian.</summary>
        private readonly ulong _title7;

        /// <summary>Initializes a new decoded 128-byte compositor window metadata record.</summary>
        /// <param name="windowId">One-based window identifier.</param>
        /// <param name="parentWindowId">Full 32-bit owning parent window identifier, or 0.</param>
        /// <param name="x">Desktop X coordinate.</param>
        /// <param name="y">Desktop Y coordinate.</param>
        /// <param name="width">Window width in pixels.</param>
        /// <param name="height">Window height in pixels.</param>
        /// <param name="zOrder">Z-order priority.</param>
        /// <param name="flags">Window flags.</param>
        /// <param name="stateAndMeta">Packed state, pin, and `WindowMetaFlag*` bits.</param>
        /// <param name="workspaceId">Full 32-bit zero-based workspace identifier.</param>
        /// <param name="mruSeq">Monotonic MRU focus sequence number.</param>
        /// <param name="titleByteLength">Byte length of the UTF-8 title (`0..64`).</param>
        /// <param name="appGroupTag">Application grouping tag.</param>
        /// <param name="title0">UTF-8 title word 0.</param>
        /// <param name="title1">UTF-8 title word 1.</param>
        /// <param name="title2">UTF-8 title word 2.</param>
        /// <param name="title3">UTF-8 title word 3.</param>
        /// <param name="title4">UTF-8 title word 4.</param>
        /// <param name="title5">UTF-8 title word 5.</param>
        /// <param name="title6">UTF-8 title word 6.</param>
        /// <param name="title7">UTF-8 title word 7.</param>
        public BasaltWindowInfo(
            uint windowId,
            uint parentWindowId,
            uint x,
            uint y,
            uint width,
            uint height,
            uint zOrder,
            uint flags,
            uint stateAndMeta,
            uint workspaceId,
            uint mruSeq,
            uint titleByteLength,
            ulong appGroupTag,
            ulong title0 = 0UL,
            ulong title1 = 0UL,
            ulong title2 = 0UL,
            ulong title3 = 0UL,
            ulong title4 = 0UL,
            ulong title5 = 0UL,
            ulong title6 = 0UL,
            ulong title7 = 0UL)
        {
            WindowId = windowId;
            ParentWindowId = parentWindowId;
            X = x;
            Y = y;
            Width = width;
            Height = height;
            ZOrder = zOrder;
            Flags = flags;
            StateAndMeta = stateAndMeta;
            WorkspaceId = workspaceId;
            MruSeq = mruSeq;
            TitleByteLength = titleByteLength > MaxTitleBytes ? (uint)MaxTitleBytes : titleByteLength;
            AppGroupTag = appGroupTag;
            _title0 = title0;
            _title1 = title1;
            _title2 = title2;
            _title3 = title3;
            _title4 = title4;
            _title5 = title5;
            _title6 = title6;
            _title7 = title7;
        }

        /// <summary>Gets a value indicating whether this window currently holds compositor keyboard focus.</summary>
        public bool IsFocused => (VulkanCapsuleProtocol.UnpackWindowMetaFlags(StateAndMeta) & VulkanCapsuleProtocol.WindowMetaFlagFocused) != 0U;

        /// <summary>Gets a value indicating whether this window was created with `WindowFlagChromeless`.</summary>
        public bool IsChromeless => (Flags & VulkanCapsuleProtocol.WindowFlagChromeless) != 0U;

        /// <summary>Gets the decoded `VulkanCapsuleProtocol.WindowState*` placement state.</summary>
        public uint WindowState => VulkanCapsuleProtocol.UnpackWindowState(StateAndMeta);

        /// <summary>Gets the numbered switcher pin (`1..9`), or 0 when unpinned.</summary>
        public uint PinNumber => VulkanCapsuleProtocol.UnpackWindowPin(StateAndMeta);

        /// <summary>Gets a value indicating whether the window has an active background attention request.</summary>
        public bool NeedsAttention => (VulkanCapsuleProtocol.UnpackWindowMetaFlags(StateAndMeta) & VulkanCapsuleProtocol.WindowMetaFlagAttention) != 0U;

        /// <summary>Gets a value indicating whether the window sits in the Always on top layer.</summary>
        public bool IsAlwaysOnTop => (VulkanCapsuleProtocol.UnpackWindowMetaFlags(StateAndMeta) & VulkanCapsuleProtocol.WindowMetaFlagAlwaysOnTop) != 0U;

        /// <summary>Gets a value indicating whether the window is currently minimized.</summary>
        public bool IsMinimized => (VulkanCapsuleProtocol.UnpackWindowMetaFlags(StateAndMeta) & VulkanCapsuleProtocol.WindowMetaFlagMinimized) != 0U;

        /// <summary>Gets a value indicating whether the window is temporarily displaced by a disconnected display.</summary>
        public bool IsDisplaced => (VulkanCapsuleProtocol.UnpackWindowMetaFlags(StateAndMeta) & VulkanCapsuleProtocol.WindowMetaFlagDisplaced) != 0U;

        /// <summary>Decodes one 128-byte `CompOpListWindows` record from Ring-3 virtual memory at <paramref name="recordAddr"/>.</summary>
        /// <param name="recordAddr">Readable Ring-3 virtual address of the 128-byte descriptor record.</param>
        /// <returns>Decoded <see cref="BasaltWindowInfo"/> value.</returns>
        public static unsafe BasaltWindowInfo ReadFromMemory(ulong recordAddr)
            => new BasaltWindowInfo(
                *(uint*)(recordAddr + 0x00UL),
                *(uint*)(recordAddr + 0x04UL),
                *(uint*)(recordAddr + 0x08UL),
                *(uint*)(recordAddr + 0x0CUL),
                *(uint*)(recordAddr + 0x10UL),
                *(uint*)(recordAddr + 0x14UL),
                *(uint*)(recordAddr + 0x18UL),
                *(uint*)(recordAddr + 0x1CUL),
                *(uint*)(recordAddr + 0x20UL),
                *(uint*)(recordAddr + 0x24UL),
                *(uint*)(recordAddr + 0x28UL),
                *(uint*)(recordAddr + 0x2CUL),
                *(ulong*)(recordAddr + 0x30UL),
                *(ulong*)(recordAddr + 0x40UL),
                *(ulong*)(recordAddr + 0x48UL),
                *(ulong*)(recordAddr + 0x50UL),
                *(ulong*)(recordAddr + 0x58UL),
                *(ulong*)(recordAddr + 0x60UL),
                *(ulong*)(recordAddr + 0x68UL),
                *(ulong*)(recordAddr + 0x70UL),
                *(ulong*)(recordAddr + 0x78UL));

        /// <summary>Serializes this 128-byte window metadata record into Ring-3 virtual memory at <paramref name="recordAddr"/>.</summary>
        /// <param name="recordAddr">Writable Ring-3 virtual address with at least 128 bytes available.</param>
        public unsafe void WriteToMemory(ulong recordAddr)
        {
            *(uint*)(recordAddr + 0x00UL) = WindowId;
            *(uint*)(recordAddr + 0x04UL) = ParentWindowId;
            *(uint*)(recordAddr + 0x08UL) = X;
            *(uint*)(recordAddr + 0x0CUL) = Y;
            *(uint*)(recordAddr + 0x10UL) = Width;
            *(uint*)(recordAddr + 0x14UL) = Height;
            *(uint*)(recordAddr + 0x18UL) = ZOrder;
            *(uint*)(recordAddr + 0x1CUL) = Flags;
            *(uint*)(recordAddr + 0x20UL) = StateAndMeta;
            *(uint*)(recordAddr + 0x24UL) = WorkspaceId;
            *(uint*)(recordAddr + 0x28UL) = MruSeq;
            *(uint*)(recordAddr + 0x2CUL) = TitleByteLength;
            *(ulong*)(recordAddr + 0x30UL) = AppGroupTag;
            *(ulong*)(recordAddr + 0x38UL) = 0UL;
            *(ulong*)(recordAddr + 0x40UL) = _title0;
            *(ulong*)(recordAddr + 0x48UL) = _title1;
            *(ulong*)(recordAddr + 0x50UL) = _title2;
            *(ulong*)(recordAddr + 0x58UL) = _title3;
            *(ulong*)(recordAddr + 0x60UL) = _title4;
            *(ulong*)(recordAddr + 0x68UL) = _title5;
            *(ulong*)(recordAddr + 0x70UL) = _title6;
            *(ulong*)(recordAddr + 0x78UL) = _title7;
        }

        /// <summary>Copies the raw inline UTF-8 window title bytes (up to 64 bytes) into <paramref name="destination"/>.</summary>
        /// <param name="destination">Target span receiving UTF-8 bytes.</param>
        /// <returns>Exact number of title bytes copied.</returns>
        public int CopyTitleUtf8(Span<byte> destination)
        {
            int limit = (int)TitleByteLength;
            if (limit > MaxTitleBytes)
            {
                limit = MaxTitleBytes;
            }
            if (limit > destination.Length)
            {
                limit = destination.Length;
            }
            int written = 0;
            for (int i = 0; i < limit; i++)
            {
                byte ch = ReadTitleByte(i);
                if (ch == 0)
                {
                    break;
                }
                destination[written++] = ch;
            }
            return written;
        }

        /// <summary>Copies printable ASCII bytes of the inline title (up to 64 bytes) into <paramref name="destination"/>.</summary>
        /// <param name="destination">Target byte buffer.</param>
        /// <param name="offset">Starting write index in <paramref name="destination"/>.</param>
        /// <param name="maxLength">Maximum bytes to write.</param>
        /// <returns>Exact number of ASCII title bytes written.</returns>
        public int CopyTitleAscii(byte[] destination, int offset, int maxLength)
        {
            if (destination == null || offset < 0 || maxLength <= 0 || offset >= destination.Length)
            {
                return 0;
            }
            int avail = destination.Length - offset;
            int cap = maxLength < avail ? maxLength : avail;
            int titleCap = TitleByteLength > 0U ? (int)TitleByteLength : MaxTitleBytes;
            if (cap > titleCap)
            {
                cap = titleCap;
            }
            if (cap > MaxTitleBytes)
            {
                cap = MaxTitleBytes;
            }
            int written = 0;
            for (int i = 0; i < cap; i++)
            {
                byte ch = ReadTitleByte(i);
                if (ch == 0)
                {
                    break;
                }
                destination[offset + written] = (ch >= 32 && ch <= 126) ? ch : (byte)'?';
                written++;
            }
            return written;
        }

        /// <summary>Reads one byte at index <paramref name="index"/> (0..63) from the inline title words.</summary>
        /// <param name="index">Zero-based byte offset in `0..63`.</param>
        /// <returns>Stored byte value.</returns>
        private byte ReadTitleByte(int index)
        {
            ulong word = (index >> 3) switch
            {
                0 => _title0,
                1 => _title1,
                2 => _title2,
                3 => _title3,
                4 => _title4,
                5 => _title5,
                6 => _title6,
                _ => _title7
            };
            return (byte)((word >> ((index & 7) * 8)) & 0xFFUL);
        }
    }

    /// <summary>Pure wire-encoding, timeout math, and geometry clamping helpers shared by desktop sessions, windows, and host tests.</summary>
    public static class BasaltDesktopWire
    {
        /// <summary>Maximum supported window width in pixels matching `COMP.EXE` 4K scanout bounds.</summary>
        public const uint MaxWindowWidth = 4096U;

        /// <summary>Maximum supported window height in pixels matching `COMP.EXE` 4K scanout bounds.</summary>
        public const uint MaxWindowHeight = 2160U;

        /// <summary>Maximum supported swapchain VMO byte size (64 MB).</summary>
        public const ulong MaxSwapchainBytes = 67108864UL;

        /// <summary>Maximum VMO byte length allocated by <see cref="BasaltShellControlSession.ListWindows"/> (64 KB = 512 records).</summary>
        public const ulong MaxListWindowsVmoBytes = 65536UL;

        /// <summary>Required VMO grant rights for attaching a client swapchain surface to `UI.COMP` (`Read | Map | Grant | Transfer`).</summary>
        public const CapRights SwapchainGrantRights = CapRights.Read | CapRights.Map | CapRights.Grant | CapRights.Transfer;

        /// <summary>Computes the tight BGRA8888 stride and 4 KB page-aligned VMO byte length for a window extent.</summary>
        /// <param name="width">Window width in pixels.</param>
        /// <param name="height">Window height in pixels.</param>
        /// <param name="strideBytes">Receives the tight row stride in bytes (`width * 4`).</param>
        /// <param name="vmoBytes">Receives the 4 KB page-aligned VMO byte size.</param>
        /// <returns>True when the dimensions are valid and fit within <see cref="MaxSwapchainBytes"/>.</returns>
        public static bool TryComputeSwapchainLayout(uint width, uint height, out uint strideBytes, out ulong vmoBytes)
        {
            strideBytes = 0U;
            vmoBytes = 0UL;
            if (width == 0U || height == 0U || width > MaxWindowWidth || height > MaxWindowHeight)
            {
                return false;
            }
            ulong stride64 = (ulong)width * 4UL;
            ulong rawBytes = stride64 * (ulong)height;
            ulong aligned = BasaltVaAllocator.AlignUp(rawBytes, 4096UL);
            if (aligned == 0UL || aligned > MaxSwapchainBytes)
            {
                return false;
            }
            strideBytes = (uint)stride64;
            vmoBytes = aligned;
            return true;
        }

        /// <summary>Computes the page-aligned output VMO byte length (`4 KB..64 KB`) for <see cref="BasaltShellControlSession.ListWindows"/>.</summary>
        /// <param name="destinationLength">Caller array length in window records.</param>
        /// <returns>Page-aligned byte length clamped between 4 KB and <see cref="MaxListWindowsVmoBytes"/>.</returns>
        public static ulong ComputeListWindowsVmoBytes(int destinationLength)
        {
            if (destinationLength <= 0)
            {
                return 4096UL;
            }
            ulong raw = (ulong)destinationLength * BasaltWindowInfo.WireRecordBytes;
            if (raw >= MaxListWindowsVmoBytes)
            {
                return MaxListWindowsVmoBytes;
            }
            ulong aligned = BasaltVaAllocator.AlignUp(raw, 4096UL);
            return aligned < 4096UL ? 4096UL : aligned;
        }

        /// <summary>Computes a saturating absolute monotonic TSC deadline from <paramref name="startTsc"/> and relative <paramref name="timeoutTicks"/>.</summary>
        /// <param name="startTsc">Current monotonic TSC reading.</param>
        /// <param name="timeoutTicks">Relative timeout in TSC ticks.</param>
        /// <returns>Saturating absolute TSC deadline.</returns>
        public static ulong ComputeAbsoluteDeadline(ulong startTsc, ulong timeoutTicks)
            => (ulong.MaxValue - startTsc) < timeoutTicks ? ulong.MaxValue : (startTsc + timeoutTicks);

        /// <summary>Computes remaining relative wait ticks until <paramref name="absDeadline"/>, returning 0 once expired.</summary>
        /// <param name="nowTsc">Current monotonic TSC reading.</param>
        /// <param name="absDeadline">Absolute TSC deadline computed by <see cref="ComputeAbsoluteDeadline"/>.</param>
        /// <returns>Remaining relative ticks, or 0 when expired.</returns>
        public static ulong ComputeRemainingWaitTicks(ulong nowTsc, ulong absDeadline)
            => nowTsc >= absDeadline ? 0UL : (absDeadline - nowTsc);

        /// <summary>Packs up to 16 printable ASCII bytes into two little-endian 64-bit inline wire words.</summary>
        /// <param name="title">Optional title string.</param>
        /// <param name="title0">Receives bytes 0..7 packed little-endian.</param>
        /// <param name="title1">Receives bytes 8..15 packed little-endian.</param>
        public static void PackTitleAscii(string title, out ulong title0, out ulong title1)
        {
            title0 = 0UL;
            title1 = 0UL;
            if (title == null || title.Length == 0)
            {
                return;
            }
            int limit = title.Length < 16 ? title.Length : 16;
            for (int i = 0; i < limit; i++)
            {
                char ch = title[i];
                ulong b = (ch >= ' ' && ch <= '~') ? (ulong)(byte)ch : (ulong)(byte)'?';
                if (i < 8)
                {
                    title0 |= b << (i * 8);
                }
                else
                {
                    title1 |= b << ((i - 8) * 8);
                }
            }
        }

        /// <summary>Encodes <paramref name="title"/> into valid UTF-8 bytes inside <paramref name="destination"/> (up to <see cref="BasaltWindowInfo.MaxTitleBytes"/>), stripping NUL and control characters without splitting multi-byte sequences.</summary>
        /// <param name="title">Optional UTF-8 title string.</param>
        /// <param name="destination">Target byte span.</param>
        /// <returns>Exact number of UTF-8 bytes written.</returns>
        public static int EncodeTitleUtf8(string title, Span<byte> destination)
        {
            if (title == null || title.Length == 0 || destination.Length == 0)
            {
                return 0;
            }
            int maxBytes = destination.Length < BasaltWindowInfo.MaxTitleBytes ? destination.Length : BasaltWindowInfo.MaxTitleBytes;
            int pos = 0;
            for (int i = 0; i < title.Length; i++)
            {
                uint cp = title[i];
                if (cp >= 0xD800U && cp <= 0xDBFFU && (i + 1) < title.Length)
                {
                    uint low = title[i + 1];
                    if (low >= 0xDC00U && low <= 0xDFFFU)
                    {
                        cp = 0x10000U + (((cp - 0xD800U) << 10) | (low - 0xDC00U));
                        i++;
                    }
                    else
                    {
                        cp = '?';
                    }
                }
                else if (cp >= 0xD800U && cp <= 0xDFFFU)
                {
                    cp = '?';
                }
                else if (cp < 0x20U || cp == 0x7FU)
                {
                    cp = ' ';
                }

                if (cp <= 0x7FU)
                {
                    if ((pos + 1) > maxBytes)
                    {
                        break;
                    }
                    destination[pos++] = (byte)cp;
                }
                else if (cp <= 0x7FFU)
                {
                    if ((pos + 2) > maxBytes)
                    {
                        break;
                    }
                    destination[pos++] = (byte)(0xC0U | (cp >> 6));
                    destination[pos++] = (byte)(0x80U | (cp & 0x3FU));
                }
                else if (cp <= 0xFFFFU)
                {
                    if ((pos + 3) > maxBytes)
                    {
                        break;
                    }
                    destination[pos++] = (byte)(0xE0U | (cp >> 12));
                    destination[pos++] = (byte)(0x80U | ((cp >> 6) & 0x3FU));
                    destination[pos++] = (byte)(0x80U | (cp & 0x3FU));
                }
                else
                {
                    if ((pos + 4) > maxBytes)
                    {
                        break;
                    }
                    destination[pos++] = (byte)(0xF0U | (cp >> 18));
                    destination[pos++] = (byte)(0x80U | ((cp >> 12) & 0x3FU));
                    destination[pos++] = (byte)(0x80U | ((cp >> 6) & 0x3FU));
                    destination[pos++] = (byte)(0x80U | (cp & 0x3FU));
                }
            }
            return pos;
        }

        /// <summary>Stages a UTF-8 title (up to 64 bytes) into the session ring path area and returns its byte length and inline prefix words.</summary>
        /// <param name="ringAddress">Mapped 4 KB session ring base address.</param>
        /// <param name="title">Optional UTF-8 title string.</param>
        /// <param name="title0">Receives inline ASCII prefix bytes 0..7.</param>
        /// <param name="title1">Receives inline ASCII prefix bytes 8..15.</param>
        /// <returns>Exact UTF-8 byte length written at `SipServiceProtocol.RingPathOffset`.</returns>
        internal static uint StageTitleInRing(ulong ringAddress, string title, out ulong title0, out ulong title1)
        {
            PackTitleAscii(title, out title0, out title1);
            if (ringAddress == 0UL || title == null || title.Length == 0)
            {
                return 0U;
            }
            Span<byte> buf = stackalloc byte[BasaltWindowInfo.MaxTitleBytes];
            int len = EncodeTitleUtf8(title, buf);
            ulong dst = ringAddress + SipServiceProtocol.RingPathOffset;
            for (int i = 0; i < len; i++)
            {
                BasaltAbi.WriteU8(dst + (ulong)i, buf[i]);
            }
            BasaltAbi.MemoryFence();
            return (uint)len;
        }

        /// <summary>Clamps a rectangle (<paramref name="x"/>, <paramref name="y"/>, <paramref name="w"/>, <paramref name="h"/>) against surface bounds without 32-bit unsigned overflow.</summary>
        /// <param name="surfaceWidth">Surface width in pixels.</param>
        /// <param name="surfaceHeight">Surface height in pixels.</param>
        /// <param name="x">Rectangle left X coordinate.</param>
        /// <param name="y">Rectangle top Y coordinate.</param>
        /// <param name="w">Rectangle width in pixels.</param>
        /// <param name="h">Rectangle height in pixels.</param>
        /// <param name="endX">Receives the clamped exclusive right X coordinate.</param>
        /// <param name="endY">Receives the clamped exclusive bottom Y coordinate.</param>
        /// <returns>True when the clamped rectangle is non-empty.</returns>
        public static bool TryClampRect(
            uint surfaceWidth,
            uint surfaceHeight,
            uint x,
            uint y,
            uint w,
            uint h,
            out uint endX,
            out uint endY)
        {
            endX = 0U;
            endY = 0U;
            if (w == 0U || h == 0U || x >= surfaceWidth || y >= surfaceHeight)
            {
                return false;
            }
            ulong ex = (ulong)x + (ulong)w;
            ulong ey = (ulong)y + (ulong)h;
            endX = ex > (ulong)surfaceWidth ? surfaceWidth : (uint)ex;
            endY = ey > (ulong)surfaceHeight ? surfaceHeight : (uint)ey;
            return endX > x && endY > y;
        }
    }
}
