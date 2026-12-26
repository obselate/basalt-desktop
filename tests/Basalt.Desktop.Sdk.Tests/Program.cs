using System;
using System.Reflection;
using System.Text;
using Basalt.Desktop.Sdk;
using Basalt.Sdk;
using Basalt.Sdk.Abi;
using Basalt.Sip.Common;

namespace Basalt.Desktop.Sdk.Tests
{
    /// <summary>Host unit test runner verifying `Basalt.Desktop.Sdk` protocol codecs, wire models, API privilege split, timeout math, alpha-preserving canvas blending, and complete 5x7 ASCII font coverage.</summary>
    internal static class Program
    {
        /// <summary>Executes all host verification checks for `Basalt.Desktop.Sdk`.</summary>
        /// <returns>Zero when all checks pass, or 1 on failure.</returns>
        internal static int Main()
        {
            try
            {
                VerifyProtocolAndPacketWriters();
                VerifyEventRingAndFnv1a();
                VerifyDesktopWireAndModels();
                VerifyShellModelsAndFormatters();
                VerifyPrivilegeApiSplit();
                VerifyCanvasAlphaBlendingAndShapes();
                VerifyCompleteAsciiFontAndText();
                VerifyVectorPrimitivesAndIcons();
                VerifyThemeSyncModels();
                VerifyWallpaperRenderer();
                VerifyTrack4Contracts();
                VerifyDamageTracker();
                Console.WriteLine("[DESKTOP-SDK-TEST] All Basalt.Desktop.Sdk host checks passed");
                return 0;
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine($"[FAIL] {ex.Message}");
                return 1;
            }
        }

        /// <summary>Verifies protocol constants, absence of production test backdoors, and exact encoding of all 16 GPU command packets.</summary>
        private static unsafe void VerifyProtocolAndPacketWriters()
        {
            Type proto = typeof(VulkanCapsuleProtocol);
            Assert(proto.GetField("ShellOpVerifyDesktopV1") == null, "Production protocol must not expose ShellOpVerifyDesktopV1");
            Assert(proto.GetField("VkOpInjectCrashForTest") == null, "Production protocol must not expose VkOpInjectCrashForTest");
            Assert(proto.GetField("CompOpSimulateDisplayTopology") == null, "Production protocol must not expose CompOpSimulateDisplayTopology");

            Assert(VulkanCapsuleProtocol.ServiceTagGpuVk == ServiceTags.GpuVulkan, "ServiceTagGpuVk mismatch");
            Assert(VulkanCapsuleProtocol.ServiceTagUiComp == ServiceTags.UiComp, "ServiceTagUiComp mismatch");
            Assert(VulkanCapsuleProtocol.ServiceTagUiShell == ServiceTags.UiShell, "ServiceTagUiShell mismatch");
            Assert(VulkanCapsuleProtocol.VkFormatB8G8R8A8Unorm == 44U && VulkanCapsuleProtocol.VkFormatR8Unorm == 9U, "Vulkan format constants mismatch");
            Assert(VulkanCapsuleProtocol.CompOpQueryPacingStats == 7U && VulkanCapsuleProtocol.VkOpQueryVendorGpu == 9U, "Telemetry opcode mismatch");

            ulong pair = VulkanCapsuleProtocol.PackU32Pair(0x12345678U, 0x9ABCDEF0U);
            Assert(VulkanCapsuleProtocol.UnpackLowU32(pair) == 0x12345678U && VulkanCapsuleProtocol.UnpackHighU32(pair) == 0x9ABCDEF0U, "PackU32Pair round-trip failed");

            uint metaFlags = VulkanCapsuleProtocol.WindowMetaFlagAttention |
                             VulkanCapsuleProtocol.WindowMetaFlagAlwaysOnTop |
                             VulkanCapsuleProtocol.WindowMetaFlagMinimized |
                             VulkanCapsuleProtocol.WindowMetaFlagDisplaced |
                             VulkanCapsuleProtocol.WindowMetaFlagFocused;
            uint packedMeta = VulkanCapsuleProtocol.PackWindowStateMeta(VulkanCapsuleProtocol.WindowStateSnapBottomRight, 9U, metaFlags);
            Assert(VulkanCapsuleProtocol.UnpackWindowState(packedMeta) == VulkanCapsuleProtocol.WindowStateSnapBottomRight, "WindowState unpack mismatch");
            Assert(VulkanCapsuleProtocol.UnpackWindowPin(packedMeta) == 9U, "WindowPin unpack mismatch");
            Assert(VulkanCapsuleProtocol.UnpackWindowMetaFlags(packedMeta) == metaFlags, "WindowMetaFlags unpack mismatch");

            byte[] cmdBuf = new byte[1024];
            fixed (byte* p = cmdBuf)
            {
                ulong baseAddr = (ulong)p;
                ulong off = 0UL;
                off = VulkanCapsuleProtocol.WriteCmdBeginRendering(baseAddr, off, 3U, 1U, 0xFF112233U);
                Assert(off == 24UL && *(uint*)baseAddr == VulkanCapsuleProtocol.VkCmdBeginRendering && *(uint*)(baseAddr + 4UL) == 24U, "BeginRendering packet mismatch");
                off = VulkanCapsuleProtocol.WriteCmdClearColorRect(baseAddr, off, 1U, 2U, 30U, 40U, 0xFF445566U);
                off = VulkanCapsuleProtocol.WriteCmdDrawGradientTriangle(baseAddr, off, 0, 0, 0xFFFF0000U, 10, 0, 0xFF00FF00U, 0, 10, 0xFF0000FFU);
                off = VulkanCapsuleProtocol.WriteCmdBlitImage(baseAddr, off, 4U, VulkanCapsuleProtocol.VkBlendPremultiplied, 1U, 2U, 3U, 4U, 50U, 60U);
                off = VulkanCapsuleProtocol.WriteCmdComputeXorPattern(baseAddr, off, 0U, 0U, 16U, 16U, 0x55U);
                off = VulkanCapsuleProtocol.WriteCmdPipelineBarrier(baseAddr, off, 1U, 2U);
                off = VulkanCapsuleProtocol.WriteCmdSetScissor(baseAddr, off, 5U, 6U, 100U, 200U);
                off = VulkanCapsuleProtocol.WriteCmdPushScissor(baseAddr, off, 7U, 8U, 50U, 60U);
                off = VulkanCapsuleProtocol.WriteCmdDrawRoundedRect(baseAddr, off, -4, 12, 80U, 40U, 6U, 2U, 0xFF102030U, 0xFFFFFFFFU, 1U);
                off = VulkanCapsuleProtocol.WriteCmdDrawBoxShadow(baseAddr, off, 10, 20, 80U, 40U, 6U, 8U, -2, 0x80000000U, -3, 4);
                off = VulkanCapsuleProtocol.WriteCmdDrawLinearGradientRect(baseAddr, off, 0, 0, 64U, 32U, 0xFF000000U, 0xFFFFFFFFU, 4U, VulkanCapsuleProtocol.VkGradFlagHorizontal);
                off = VulkanCapsuleProtocol.WriteCmdBlitAlphaMask(baseAddr, off, 9U, 0xFFE0E0E0U, 0U, 0U, 12, 14, 16U, 16U);
                ulong scaledOff = off;
                off = VulkanCapsuleProtocol.WriteCmdBlitImageScaled(baseAddr, off, 7U, VulkanCapsuleProtocol.VkBlendSrcOver, VulkanCapsuleProtocol.VkFilterBilinear, 0U, 0U, 16U, 16U, -2, -4, 32U, 32U, 0x80FFFFFFU);
                Assert(*(uint*)(baseAddr + scaledOff) == VulkanCapsuleProtocol.VkCmdBlitImageScaled && *(uint*)(baseAddr + scaledOff + 0x0CUL) == ((VulkanCapsuleProtocol.VkFilterBilinear << 16) | VulkanCapsuleProtocol.VkBlendSrcOver), "BlitImageScaled packet mismatch");
                off = VulkanCapsuleProtocol.WriteCmdDrawLine(baseAddr, off, 1, 2, 30, 40, 512U, 0xFF00FF00U);
                off = VulkanCapsuleProtocol.WriteCmdPopScissor(baseAddr, off);
                off = VulkanCapsuleProtocol.WriteCmdEndRendering(baseAddr, off, 0U);
                ulong expectedTotal = 24UL + 32UL + 48UL + 40UL + 32UL + 16UL + 24UL + 24UL + 48UL + 48UL + 48UL + 40UL + 56UL + 40UL + 16UL + 16UL;
                Assert(off == expectedTotal, $"Combined 16-command stream size mismatch: got {off}, expected {expectedTotal}");
            }
        }

        /// <summary>Verifies SPSC event ring wraparound, full-ring drop counting, and aligned FNV-1a parity across odd and aligned lengths.</summary>
        private static unsafe void VerifyEventRingAndFnv1a()
        {
            byte[] ring = new byte[4096];
            Span<byte> ringSpan = ring;
            Assert(!VulkanCapsuleProtocol.TryPushEvent(ringSpan, 1U, VulkanCapsuleProtocol.CompEventKeyDown, 0U, 0U, 0U, 0U, 0UL), "Uninitialized ring must reject push");
            Assert(!VulkanCapsuleProtocol.TryPopEvent(ringSpan, out _, out _, out _, out _, out _, out _, out _), "Uninitialized ring must reject pop");

            VulkanCapsuleProtocol.InitEventRing(ringSpan);
            for (uint i = 0U; i < VulkanCapsuleProtocol.CompEventRingSlots; i++)
            {
                Assert(VulkanCapsuleProtocol.TryPushEvent(ringSpan, i + 1U, VulkanCapsuleProtocol.CompEventPointerMove, i, i * 2U, 1U, 0U, 1000UL + i), $"Push {i} failed");
            }
            Assert(!VulkanCapsuleProtocol.TryPushEvent(ringSpan, 999U, VulkanCapsuleProtocol.CompEventCloseRequested, 0U, 0U, 0U, 0U, 2000UL), "65th push on full ring must fail");
            Assert(BitConverter.ToUInt64(ring, 0x18) == 1UL, "Full ring drop counter must equal 1");

            for (uint i = 0U; i < 32U; i++)
            {
                Assert(VulkanCapsuleProtocol.TryPopEvent(ringSpan, out uint wid, out uint kind, out uint p0, out uint p1, out _, out _, out ulong ts), $"Pop {i} failed");
                Assert(wid == i + 1U && kind == VulkanCapsuleProtocol.CompEventPointerMove && p0 == i && p1 == i * 2U && ts == 1000UL + i, $"Pop {i} payload mismatch");
            }
            for (uint i = 0U; i < 32U; i++)
            {
                Assert(VulkanCapsuleProtocol.TryPushEvent(ringSpan, 200U + i, VulkanCapsuleProtocol.CompEventKeyUp, 65U + i, 0U, 0U, 0U, 5000UL + i), $"Wrapped push {i} failed");
            }
            for (uint i = 32U; i < 64U; i++)
            {
                Assert(VulkanCapsuleProtocol.TryPopEvent(ringSpan, out uint wid, out _, out uint p0, out _, out _, out _, out _), $"Pop second half {i} failed");
                Assert(wid == i + 1U && p0 == i, $"Pop second half {i} mismatch");
            }
            for (uint i = 0U; i < 32U; i++)
            {
                Assert(VulkanCapsuleProtocol.TryPopEvent(ringSpan, out uint wid, out uint kind, out uint p0, out _, out _, out _, out _), $"Pop wrapped {i} failed");
                Assert(wid == 200U + i && kind == VulkanCapsuleProtocol.CompEventKeyUp && p0 == 65U + i, $"Pop wrapped {i} mismatch");
            }
            Assert(!VulkanCapsuleProtocol.TryPopEvent(ringSpan, out _, out _, out _, out _, out _, out _, out _), "Drained ring must be empty");

            int[] lengths = [0, 1, 7, 8, 9, 15, 16, 31, 64];
            byte[] data = new byte[64];
            for (int i = 0; i < data.Length; i++)
            {
                data[i] = (byte)((i * 37 + 13) & 0xFF);
            }
            fixed (byte* p = data)
            {
                foreach (int len in lengths)
                {
                    ulong actual = VulkanCapsuleProtocol.ComputeFnv1a64Aligned8((ulong)p, (ulong)len);
                    ulong expected = 0xCBF29CE484222325UL;
                    for (int i = 0; i < len; i++)
                    {
                        expected = (expected ^ data[i]) * 0x00000100000001B3UL;
                    }
                    Assert(actual == expected, $"FNV-1a mismatch at len={len}");
                }
            }
        }

        /// <summary>Verifies swapchain sizing, dynamic `ListWindows` VMO sizing, deadline saturation math, UTF-8 titles, 128-byte `BasaltWindowInfo`, and telemetry reply decoders.</summary>
        private static unsafe void VerifyDesktopWireAndModels()
        {
            Assert((BasaltDesktopWire.SwapchainGrantRights & (CapRights.Read | CapRights.Map | CapRights.Grant | CapRights.Transfer)) == BasaltDesktopWire.SwapchainGrantRights, "Swapchain grant rights mismatch");
            Assert(BasaltDesktopWire.TryComputeSwapchainLayout(300U, 200U, out uint s1, out ulong b1) && s1 == 1200U && b1 == 241664UL, "300x200 swapchain layout mismatch");
            Assert(BasaltDesktopWire.TryComputeSwapchainLayout(4096U, 2160U, out uint s4k, out ulong b4k) && s4k == 16384U && b4k == 35389440UL, "4K swapchain layout mismatch");
            Assert(!BasaltDesktopWire.TryComputeSwapchainLayout(0U, 100U, out _, out _), "Zero width must fail");
            Assert(!BasaltDesktopWire.TryComputeSwapchainLayout(4097U, 100U, out _, out _), "Over-4K width must fail");
            Assert(!BasaltDesktopWire.TryComputeSwapchainLayout(100U, 2161U, out _, out _), "Over-2160 height must fail");

            Assert(BasaltDesktopWire.ComputeListWindowsVmoBytes(0) == 4096UL, "0 records must size to 4 KB");
            Assert(BasaltDesktopWire.ComputeListWindowsVmoBytes(32) == 4096UL, "32 records must size to 4 KB");
            Assert(BasaltDesktopWire.ComputeListWindowsVmoBytes(33) == 8192UL, "33 records must size to 8 KB");
            Assert(BasaltDesktopWire.ComputeListWindowsVmoBytes(512) == 65536UL, "512 records must size to 64 KB");
            Assert(BasaltDesktopWire.ComputeListWindowsVmoBytes(2000) == 65536UL, "Over-max records must clamp at 64 KB");

            ulong dl = BasaltDesktopWire.ComputeAbsoluteDeadline(1000UL, 500UL);
            Assert(dl == 1500UL, "Normal deadline mismatch");
            Assert(BasaltDesktopWire.ComputeRemainingWaitTicks(1100UL, dl) == 400UL, "Remaining wait ticks mismatch");
            Assert(BasaltDesktopWire.ComputeRemainingWaitTicks(1500UL, dl) == 0UL, "Expired deadline must yield 0");
            Assert(BasaltDesktopWire.ComputeRemainingWaitTicks(2000UL, dl) == 0UL, "Past deadline must yield 0");
            Assert(BasaltDesktopWire.ComputeAbsoluteDeadline(ulong.MaxValue - 10UL, 100UL) == ulong.MaxValue, "Deadline addition must saturate without wraparound");

            Assert(BasaltDesktopWire.TryClampRect(640U, 480U, 10U, 20U, uint.MaxValue, uint.MaxValue, out uint ex, out uint ey) && ex == 640U && ey == 480U, "Rect overflow clamp mismatch");
            Assert(!BasaltDesktopWire.TryClampRect(640U, 480U, 640U, 0U, 10U, 10U, out _, out _), "Out-of-bounds rect must return false");

            Span<byte> utf8Buf = stackalloc byte[BasaltWindowInfo.MaxTitleBytes];
            string longTitle = "Basalt Files - /home/user/projects/basalt/packages/very-long-window-title-name";
            int encLen = BasaltDesktopWire.EncodeTitleUtf8(longTitle, utf8Buf);
            Assert(encLen == 64 && Encoding.UTF8.GetString(utf8Buf.Slice(0, encLen)) == longTitle.Substring(0, 64), "64-byte ASCII title encoding mismatch");

            string utf8Boundary = new string('a', 63) + "\u00E9";
            int mbLen = BasaltDesktopWire.EncodeTitleUtf8(utf8Boundary, utf8Buf);
            Assert(mbLen == 63, $"Multi-byte UTF-8 character at 64-byte boundary must not be split (got {mbLen})");

            string ctrlTitle = "A\0B\nC";
            int ctrlLen = BasaltDesktopWire.EncodeTitleUtf8(ctrlTitle, utf8Buf);
            Assert(ctrlLen == 5 && Encoding.UTF8.GetString(utf8Buf.Slice(0, ctrlLen)) == "A B C", "Control characters must be sanitized to spaces");

            byte[] recBuf = new byte[128];
            string fullTitle = "System Monitor - CPU & Memory Telemetry (#1)";
            byte[] titleUtf8 = Encoding.UTF8.GetBytes(fullTitle);
            ulong[] words = new ulong[8];
            for (int i = 0; i < titleUtf8.Length; i++)
            {
                words[i >> 3] |= ((ulong)titleUtf8[i]) << ((i & 7) * 8);
            }
            uint stateMeta = VulkanCapsuleProtocol.PackWindowStateMeta(
                VulkanCapsuleProtocol.WindowStateMaximized,
                4U,
                VulkanCapsuleProtocol.WindowMetaFlagFocused | VulkanCapsuleProtocol.WindowMetaFlagAttention);
            var original = new BasaltWindowInfo(
                windowId: 1024U,
                parentWindowId: 100000U,
                x: 100U,
                y: 200U,
                width: 1280U,
                height: 720U,
                zOrder: 50U,
                flags: VulkanCapsuleProtocol.WindowFlagTransparent | VulkanCapsuleProtocol.WindowFlagSharedTitleBar,
                stateAndMeta: stateMeta,
                workspaceId: 42U,
                mruSeq: 9001U,
                titleByteLength: (uint)titleUtf8.Length,
                appGroupTag: 0x0123456789ABCDEFUL,
                title0: words[0],
                title1: words[1],
                title2: words[2],
                title3: words[3],
                title4: words[4],
                title5: words[5],
                title6: words[6],
                title7: words[7]);

            fixed (byte* p = recBuf)
            {
                original.WriteToMemory((ulong)p);
                BasaltWindowInfo decoded = BasaltWindowInfo.ReadFromMemory((ulong)p);
                Assert(decoded.WindowId == 1024U && decoded.ParentWindowId == 100000U && decoded.WorkspaceId == 42U, "Full 32-bit WindowId/ParentWindowId/WorkspaceId must not truncate");
                Assert(decoded.IsFocused && decoded.NeedsAttention && !decoded.IsMinimized && decoded.WindowState == VulkanCapsuleProtocol.WindowStateMaximized && decoded.PinNumber == 4U, "Decoded state/meta flags mismatch");
                Assert(decoded.MruSeq == 9001U && decoded.AppGroupTag == 0x0123456789ABCDEFUL && decoded.TitleByteLength == (uint)titleUtf8.Length, "Decoded mru/group/titleLen mismatch");

                Span<byte> outUtf8 = stackalloc byte[64];
                int n = decoded.CopyTitleUtf8(outUtf8);
                Assert(n == titleUtf8.Length && Encoding.UTF8.GetString(outUtf8.Slice(0, n)) == fullTitle, "64-byte UTF-8 title round-trip mismatch");

                byte[] asciiOut = new byte[64];
                int nAscii = decoded.CopyTitleAscii(asciiOut, 0, asciiOut.Length);
                Assert(nAscii == titleUtf8.Length && Encoding.ASCII.GetString(asciiOut, 0, nAscii) == fullTitle, "CopyTitleAscii full-length round-trip mismatch");
            }

            var pacing = BasaltDesktopPacingStats.FromRpcReply(new RpcReply(0, 500UL, 420UL, 180000UL, 950000UL));
            Assert(pacing.CompositedFrames == 500UL && pacing.PartialDamageFrames == 420UL && pacing.LastFrameCycles == 180000UL && pacing.MaxFrameCycles == 950000UL, "BasaltDesktopPacingStats decode mismatch");

            var vendorGpu = BasaltVendorGpuInfo.FromRpcReply(new RpcReply(0, (0x744CUL << 16) | 0x1002UL, (0x00100000UL << 32) | 0x10000000UL, 1234UL, 0xDEADBEEFCAFEBABEUL));
            Assert(vendorGpu.VendorId == 0x1002 && vendorGpu.DeviceId == 0x744C && vendorGpu.VramMappedBytes == 0x10000000U && vendorGpu.MmioMappedBytes == 0x00100000U && vendorGpu.HardwareBlitCount == 1234UL && vendorGpu.ScanoutHash == 0xDEADBEEFCAFEBABEUL, "BasaltVendorGpuInfo decode mismatch");

            var stats = BasaltDesktopStats.FromRpcReply(new RpcReply(0, 3UL, 42UL, 0xCAFEBABE12345678UL, (5UL << 32) | VulkanCapsuleProtocol.GpuBackendVirtioVtd));
            Assert(stats.ActiveWindows == 3U && stats.CompositedFrames == 42UL && stats.GpuReconnects == 5UL && stats.GpuBackendKind == VulkanCapsuleProtocol.GpuBackendVirtioVtd, "BasaltDesktopStats decode mismatch");

            var geom = BasaltDesktopGeometry.FromRpcReply(new RpcReply(0, VulkanCapsuleProtocol.PackU32Pair(2560U, 1440U), 2UL, VulkanCapsuleProtocol.PackU32Pair(512U, 300U), 7UL));
            Assert(geom.Width == 2560U && geom.Height == 1440U && geom.UiScale == 2U && geom.CursorX == 512U && geom.CursorY == 300U && geom.FocusedWindowId == 7U, "BasaltDesktopGeometry decode mismatch");

            var disp = BasaltDisplayInfo.FromRpcReply(new RpcReply(0, VulkanCapsuleProtocol.PackU32Pair(2560U, 1440U), VulkanCapsuleProtocol.PackU32Pair((2U << 16) | 2U, 120000U), 42UL, 987654UL));
            Assert(disp.Width == 2560U && disp.Height == 1440U && disp.DisplayCount == 2 && disp.UiScale == 2 && disp.RefreshMilliHz == 120000U && disp.VSyncSequence == 42UL && disp.LastPresentTsc == 987654UL, "BasaltDisplayInfo decode mismatch");

            var relEv = new BasaltWindowEvent(2U, VulkanCapsuleProtocol.CompEventPointerRelative, unchecked((uint)-5), 12U, 1U, 0U, 123UL);
            Assert(relEv.HasEvent && relEv.DeltaX == -5 && relEv.DeltaY == 12, "Relative pointer event accessors mismatch");
        }

        /// <summary>Verifies `ComputeAppGroupTag`, `CenterCoord`, `BasaltWorkspaceInfo`, `BasaltShellStatus`, `BasaltShellPrefs`, and zero-allocation `BasaltDesktopFormat` helpers.</summary>
        private static void VerifyShellModelsAndFormatters()
        {
            Assert(VulkanCapsuleProtocol.ShellOpQueryPrefs == 4U && VulkanCapsuleProtocol.ShellOpListWindows == 8U, "ShellOp telemetry constants mismatch");
            Assert(VulkanCapsuleProtocol.WorkspaceOpQueryAt == 6U, "WorkspaceOpQueryAt constant mismatch");

            Assert(BasaltDesktopWire.CenterCoord(1024U, 420U) == 302U, "CenterCoord normal mismatch");
            Assert(BasaltDesktopWire.CenterCoord(300U, 420U) == 0U, "CenterCoord underflow clamp mismatch");
            Assert(BasaltDesktopWire.TitleBarHeight(1U) == 26U && BasaltDesktopWire.TitleBarHeight(2U) == 52U, "TitleBarHeight mismatch");
            Assert(BasaltDesktopWire.SharedTitleBarLeftInset(1U) == 26U && BasaltDesktopWire.SharedTitleBarRightInset(1U) == 76U && BasaltDesktopWire.SharedTitleBarRightInset(2U, hasAlwaysOnTop: true) == 200U, "SharedTitleBar insets mismatch");

            ulong tagStr = BasaltDesktopWire.ComputeAppGroupTag("Basalt.Files");
            byte[] tagBytes = Encoding.ASCII.GetBytes("basalt.files");
            Assert(tagStr != 0UL, "ComputeAppGroupTag must be non-zero");
            Assert(tagStr == BasaltDesktopWire.ComputeAppGroupTag((ReadOnlySpan<byte>)tagBytes), "ComputeAppGroupTag span case-insensitivity mismatch");
            Assert(tagStr == BasaltDesktopWire.ComputeAppGroupTag(tagBytes, 0, tagBytes.Length), "ComputeAppGroupTag array overload mismatch");
            Assert(BasaltDesktopWire.ComputeAppGroupTag("") == 0UL, "Empty ComputeAppGroupTag must be 0");

            BasaltDesktopWire.PackTitleAscii("Code", out ulong w0, out ulong w1);
            byte[] wsSlice = Encoding.ASCII.GetBytes("xxCode!");
            BasaltDesktopWire.PackTitleAscii(wsSlice, 2, 4, out ulong sw0, out ulong sw1);
            Assert(sw0 == w0 && sw1 == w1, "PackTitleAscii byte[] overload mismatch");
            var ws = BasaltWorkspaceInfo.FromRpcReply(
                new RpcReply(0, VulkanCapsuleProtocol.PackU32Pair(5U, 3U), VulkanCapsuleProtocol.PackU32Pair(12U, 1U), w0, w1),
                out uint wsTotal);
            Assert(wsTotal == 3U && ws.WorkspaceId == 5U && ws.IsActive && ws.LastFocusedWindowId == 12U, "BasaltWorkspaceInfo decode mismatch");
            byte[] wsName = new byte[16];
            int wsNameLen = ws.CopyNameAscii(wsName, 0, wsName.Length);
            Assert(wsNameLen == 4 && Encoding.ASCII.GetString(wsName, 0, wsNameLen) == "Code", "BasaltWorkspaceInfo CopyNameAscii mismatch");

            var st = BasaltShellStatus.FromRpcReply(
                new RpcReply(0, VulkanCapsuleProtocol.PackU32Pair(1280U, 800U), VulkanCapsuleProtocol.PackU32Pair(0x101U, 2U), VulkanCapsuleProtocol.PackU32Pair(2U, 9U), 450UL));
            Assert(st.DesktopWidth == 1280U && st.DesktopHeight == 800U && st.OpenWindowMask == 0x101U && st.ActiveTheme == 2U && st.UiScale == 2U && st.FocusedWindowId == 9U && st.LastFrameUs == 450UL, "BasaltShellStatus decode mismatch");

            var prefs = BasaltShellPrefs.FromRpcReply(
                new RpcReply(0, VulkanCapsuleProtocol.PackU32Pair(1U, 85U), VulkanCapsuleProtocol.PackU32Pair(7U, 1U), VulkanCapsuleProtocol.PackU32Pair(0x0A00020FU, 2U), VulkanCapsuleProtocol.PackU32Pair(6U, 1U)));
            Assert(prefs.ActiveTheme == 1U && prefs.Brightness == 85U && prefs.NotificationSeconds == 7U && prefs.DoNotDisturb && prefs.NetIpv4 == 0x0A00020FU && prefs.NetNicKind == 2U && prefs.WifiInstalled && prefs.WifiState == 6U, "BasaltShellPrefs decode mismatch");

            byte[] buf = new byte[128];
            int len = 0;
            BasaltDesktopFormat.AppendLiteral(buf, ref len, buf.Length, "IP=");
            BasaltDesktopFormat.AppendIpv4(buf, ref len, buf.Length, 0x0A00020FU);
            BasaltDesktopFormat.AppendLiteral(buf, ref len, buf.Length, " TAG=");
            BasaltDesktopFormat.AppendTag(buf, ref len, buf.Length, VulkanCapsuleProtocol.ServiceTagUiShell);
            BasaltDesktopFormat.AppendLiteral(buf, ref len, buf.Length, " N=");
            BasaltDesktopFormat.AppendU32(buf, ref len, buf.Length, 42U);
            BasaltDesktopFormat.AppendLiteral(buf, ref len, buf.Length, " ST=");
            BasaltDesktopFormat.AppendWindowState(buf, ref len, buf.Length, VulkanCapsuleProtocol.WindowStateMaximized);
            Assert(Encoding.ASCII.GetString(buf, 0, len) == "IP=10.0.2.15 TAG=UI.SHELL N=42 ST=Max", $"BasaltDesktopFormat output mismatch: {Encoding.ASCII.GetString(buf, 0, len)}");

            len = 0;
            BasaltDesktopFormat.AppendUtcDateTime(1704067265UL, buf, ref len, buf.Length, includeSeconds: true);
            Assert(Encoding.ASCII.GetString(buf, 0, len) == "2024-01-01 00:01:05", $"AppendUtcDateTime mismatch: {Encoding.ASCII.GetString(buf, 0, len)}");

            len = 0;
            BasaltDesktopFormat.AppendCapabilities(buf, ref len, buf.Length, PackageCapability.UiWindow | PackageCapability.StorageApp);
            Assert(Encoding.ASCII.GetString(buf, 0, len) == "ui.window, storage.app", $"AppendCapabilities mismatch: {Encoding.ASCII.GetString(buf, 0, len)}");

            byte[] hay = Encoding.ASCII.GetBytes("Basalt Files");
            byte[] needle = Encoding.ASCII.GetBytes("files");
            Assert(BasaltDesktopFormat.SliceContainsIgnoreCase(hay, 0, hay.Length, needle, needle.Length), "SliceContainsIgnoreCase failed");
            Assert(BasaltDesktopFormat.SliceEqualsLiteralIgnoreCase(needle, 0, needle.Length, "FILES"), "SliceEqualsLiteralIgnoreCase failed");
        }

        /// <summary>Verifies that privileged shell/WM admin methods are isolated on <see cref="BasaltShellControlSession"/> and absent from <see cref="BasaltDesktopSession"/>.</summary>
        private static void VerifyPrivilegeApiSplit()
        {
            Type appSession = typeof(BasaltDesktopSession);
            Type shellControl = typeof(BasaltShellControlSession);

            string[] privilegedMethods =
            [
                "ListWindows",
                "CloseWindow",
                "SendPointerInput",
                "SendKeyInput",
                "SendPointerWheel",
                "CreateWorkspace",
                "RegisterShellInsets",
                "SetTheme",
                "SetBrightness",
                "SendPing",
                "AdjustFlushDivider"
            ];

            foreach (string name in privilegedMethods)
            {
                Assert(appSession.GetMethod(name) == null, $"Unprivileged BasaltDesktopSession must not expose {name}");
                Assert(shellControl.GetMethod(name) != null, $"Privileged BasaltShellControlSession must expose {name}");
            }
            Assert(appSession.GetMethod("QueryPacingStats") != null, "BasaltDesktopSession must expose QueryPacingStats");
            Assert(shellControl.GetMethod("QueryWorkspaceAt") != null, "BasaltShellControlSession must expose QueryWorkspaceAt");
            Assert(typeof(BasaltShellClient).GetMethod("ListPackages") != null, "BasaltShellClient must expose ListPackages");
            Assert(typeof(BasaltGpuSession).GetMethod("QueryVendorGpu") != null, "BasaltGpuSession must expose QueryVendorGpu");
        }

        /// <summary>Verifies alpha-preserving Porter-Duff SrcOver blending, `FillRect`, `FillRoundedRect`, and `FillLinearGradientRect` on opaque and transparent canvases.</summary>
        private static void VerifyCanvasAlphaBlendingAndShapes()
        {
            Assert(BasaltDesktopCanvas.BlendSrcOver(0x00000000U, 0x80204060U) == 0x80204060U, "SrcOver over transparent destination must preserve straight alpha");
            Assert(BasaltDesktopCanvas.BlendSrcOver(0x40123456U, 0x00ABCDEFU) == 0x40123456U, "Zero-alpha source must preserve translucent destination");

            uint midBlend = BasaltDesktopCanvas.BlendSrcOver(0x80000000U, 0x80FFFFFFU);
            uint midA = (midBlend >> 24) & 0xFFU;
            uint midR = (midBlend >> 16) & 0xFFU;
            Assert(midA == 192U && midR == 170U && (midBlend & 0xFFU) == 170U, $"Translucent SrcOver mismatch: 0x{midBlend:X8}");

            uint opqBlend = BasaltDesktopCanvas.BlendSrcOver(0xFF000000U, 0x80FFFFFFU);
            Assert(opqBlend == 0xFF808080U, $"Opaque destination SrcOver mismatch: 0x{opqBlend:X8}");

            uint[] transCanvas = new uint[32 * 32];
            BasaltDesktopCanvas.FillRoundedRect(transCanvas, 32U, 32U, 2, 2, 28U, 28U, 8U, 0U, 0x80204080U, 0U);
            Assert(transCanvas[0] == 0x00000000U, "Transparent canvas outer corner must remain alpha 0");
            uint centerPx = transCanvas[(16 * 32) + 16];
            Assert(centerPx == 0x80204080U, $"Transparent rounded rect interior must keep alpha 0x80 (got 0x{centerPx:X8})");

            uint[] rectCanvas = new uint[16 * 16];
            BasaltDesktopCanvas.FillRect(rectCanvas, 16U, 16U, 4, 4, 8U, 8U, 0x80102030U);
            Assert(rectCanvas[0] == 0x00000000U && rectCanvas[(6 * 16) + 6] == 0x80102030U, "FillRect transparent blend mismatch");

            uint[] opaqueCanvas = new uint[32 * 32];
            Array.Fill(opaqueCanvas, 0xFF000000U);
            BasaltDesktopCanvas.FillRoundedRect(opaqueCanvas, 32U, 32U, 0, 0, 32U, 32U, 8U, 2U, 0xFF204080U, 0xFFFFFFFFU);
            Assert(opaqueCanvas[0] == 0xFF000000U, "Opaque rounded rect corner must stay background");
            Assert(opaqueCanvas[(16 * 32) + 16] == 0xFF204080U, "Opaque rounded rect interior mismatch");
            Assert(opaqueCanvas[(16 * 32) + 0] == 0xFFFFFFFFU, "Opaque rounded rect border midpoint mismatch");

            uint[] grad = new uint[16 * 16];
            Array.Fill(grad, 0xFF000000U);
            BasaltDesktopCanvas.FillLinearGradientRect(grad, 16U, 16U, 0, 0, 16U, 16U, 0xFF000000U, 0xFFFFFFFFU, horizontal: false);
            Assert(grad[0] == 0xFF000000U && grad[(15 * 16) + 8] == 0xFFFFFFFFU, "Vertical gradient endpoints mismatch");
            BasaltDesktopCanvas.FillLinearGradientRect(grad, 16U, 16U, 0, 0, 16U, 16U, 0xFF102030U, 0xFF90A0B0U, horizontal: true);
            Assert(grad[0] == 0xFF102030U && grad[15] == 0xFF90A0B0U, "Horizontal gradient endpoints mismatch");
        }

        /// <summary>Verifies every printable ASCII glyph (`0x21..0x7E`), lowercase distinction, `MeasureTextWidth`, and string/byte[]/span text parity.</summary>
        private static void VerifyCompleteAsciiFontAndText()
        {
            Assert(BitmapFont5x7.GetGlyphBits(' ') == 0UL, "Space glyph must be empty");
            for (int code = 0x21; code <= 0x7E; code++)
            {
                ulong bits = BitmapFont5x7.GetGlyphBits((char)code);
                Assert(bits != 0UL, $"Missing 5x7 glyph bitmap for printable ASCII 0x{code:X2} ('{(char)code}')");
                Assert(BitmapFont5x7.GetGlyphBits((uint)code) == bits, $"uint overload mismatch for ASCII 0x{code:X2}");
            }
            Assert(BitmapFont5x7.GetGlyphBits(0x100U) == 0UL, "Out-of-range uint glyph must return 0");
            for (char lower = 'a'; lower <= 'z'; lower++)
            {
                char upper = (char)(lower - 32);
                Assert(BitmapFont5x7.GetGlyphBits(lower) != BitmapFont5x7.GetGlyphBits(upper), $"Lowercase '{lower}' should have a distinct glyph from '{upper}'");
            }

            Assert(BasaltDesktopCanvas.MeasureTextWidth((string)null) == 0U && BasaltDesktopCanvas.MeasureTextWidth(string.Empty) == 0U, "Empty text width must be 0");
            Assert(BasaltDesktopCanvas.MeasureTextWidth(1, scale: 1U) == 5U, "Legacy char-count width at 1x must be 5");
            Assert(BasaltDesktopCanvas.MeasureTextWidth(2, scale: 1U) == 11U, "Legacy char-count width at 1x must be 11");
            Assert(BasaltDesktopCanvas.MeasureTextWidth("i", scale: 1U) < BasaltDesktopCanvas.MeasureTextWidth("W", scale: 1U), "Proportional UI font must give 'i' narrower advance than 'W'");
            Assert(BasaltDesktopCanvas.MeasureTextWidth("0", scale: 1U) == BasaltDesktopCanvas.MeasureTextWidth("1", scale: 1U), "UI font digits must use tabular uniform advance");
            Assert(BasaltDesktopCanvas.MeasureTextWidth("AB", scale: 2U) >= (BasaltDesktopCanvas.MeasureTextWidth("AB", scale: 1U) * 2U) - 2U, "2x UI font advance must scale cleanly");

            for (uint g = 0U; g < BasaltUiFont.GlyphCount; g++)
            {
                if (g == 0U || g == 95U || g == 108U)
                {
                    continue;
                }
                BasaltUiFont.GlyphMetrics m1 = BasaltUiFont.GetMetrics((int)g, 1U);
                BasaltUiFont.GlyphMetrics m2 = BasaltUiFont.GetMetrics((int)g, 2U);
                Assert(m1.Width > 0U && m1.Height > 0U && m1.Advance > 0U, $"Missing 1x BasaltUiFont glyph {g}");
                Assert(m2.Width > 0U && m2.Height > 0U && m2.Advance > 0U, $"Missing 2x BasaltUiFont glyph {g}");
            }
            Assert(BasaltUiFont.MapCodePoint(0x2014U) == 192 && BasaltUiFont.MapCodePoint(0x2192U) == 199 && BasaltUiFont.MapCodePoint(0x2713U) == 201, "UI symbol code point mapping mismatch");

            string sample = "Café \u2014 Files \u2192 100%";
            uint[] fromString = new uint[220 * 24];
            uint[] fromArray = new uint[220 * 24];
            uint[] fromSpan = new uint[220 * 24];
            byte[] sampleBytes = Encoding.UTF8.GetBytes(sample);
            BasaltDesktopCanvas.DrawTextAa(fromString, 220U, 24U, 4, 6, sample, 0xFFFFFFFFU, scale: 1U);
            BasaltDesktopCanvas.DrawTextAa(fromArray, 220U, 24U, 4, 6, sampleBytes, 0, sampleBytes.Length, 0xFFFFFFFFU, scale: 1U);
            BasaltDesktopCanvas.DrawTextAa(fromSpan, 220U, 24U, 4, 6, (ReadOnlySpan<byte>)sampleBytes, 0xFFFFFFFFU, scale: 1U);

            int nonZero = 0;
            for (int i = 0; i < fromString.Length; i++)
            {
                Assert(fromString[i] == fromArray[i] && fromString[i] == fromSpan[i], $"DrawTextAa UTF-8 overload mismatch at pixel {i}");
                if (fromString[i] != 0U)
                {
                    nonZero++;
                }
            }
            Assert(nonZero > 120, $"Proportional UTF-8 DrawTextAa emitted too few pixels ({nonZero})");
            Assert(fromString[0] == 0U, "Untouched transparent background pixel must stay alpha 0");
        }

        /// <summary>Verifies integer vector primitives, Basalt three-column mark coverage, package icon resolution, all 8 app icons, and all 26 line glyphs.</summary>
        private static void VerifyVectorPrimitivesAndIcons()
        {
            uint[] canvas = new uint[40 * 40];
            BasaltDesktopCanvas.FillCircle(canvas, 40U, 40U, 20, 20, 10U, 2U, 0xFF204080U, 0xFFFFFFFFU);
            Assert(canvas[0] == 0U, "FillCircle corner must remain transparent");
            Assert(canvas[(20 * 40) + 20] == 0xFF204080U, "FillCircle center fill mismatch");
            Assert(canvas[(20 * 40) + 11] == 0xFFFFFFFFU, "FillCircle border ring mismatch");

            Array.Clear(canvas, 0, canvas.Length);
            BasaltDesktopCanvas.DrawLineAa(canvas, 40U, 40U, 4, 4, 35, 35, 512U, 0xFFD97736U);
            Assert(canvas[(20 * 40) + 20] != 0U && canvas[39] == 0U, "DrawLineAa diagonal pixels mismatch");

            Array.Clear(canvas, 0, canvas.Length);
            BasaltDesktopCanvas.DrawCircleStrokeAa(canvas, 40U, 40U, 20, 20, 10U * 256U, 512U, 0xFFFFFFFFU);
            Assert(canvas[(20 * 40) + 20] == 0U && canvas[(20 * 40) + 10] != 0U, "DrawCircleStrokeAa ring mismatch");

            Array.Clear(canvas, 0, canvas.Length);
            BasaltDesktopCanvas.FillConvexQuadAa(canvas, 40U, 40U, 8, 8, 32, 6, 32, 34, 8, 30, 0xFFF1F3F5U);
            Assert(canvas[(20 * 40) + 20] == 0xFFF1F3F5U && canvas[0] == 0U, "FillConvexQuadAa interior/corner mismatch");

            Assert(BasaltDesktopIcons.ResolveAppIcon("Basalt.Files") == BasaltAppIconKind.Files, "ResolveAppIcon Files mismatch");
            Assert(BasaltDesktopIcons.ResolveAppIcon("basalt.terminal") == BasaltAppIconKind.Terminal, "ResolveAppIcon Terminal mismatch");
            Assert(BasaltDesktopIcons.ResolveAppIcon("basalt.sysmon") == BasaltAppIconKind.Monitor, "ResolveAppIcon Monitor mismatch");
            Assert(BasaltDesktopIcons.ResolveAppIcon("basalt.settings") == BasaltAppIconKind.Settings, "ResolveAppIcon Settings mismatch");
            Assert(BasaltDesktopIcons.ResolveAppIcon("basalt.notes") == BasaltAppIconKind.Notes, "ResolveAppIcon Notes mismatch");
            Assert(BasaltDesktopIcons.ResolveAppIcon("basalt.photos") == BasaltAppIconKind.Photos, "ResolveAppIcon Photos mismatch");
            Assert(BasaltDesktopIcons.ResolveAppIcon("basalt.calculator") == BasaltAppIconKind.Calculator, "ResolveAppIcon Calculator mismatch");
            Assert(BasaltDesktopIcons.ResolveAppIcon("vendor.unknown") == BasaltAppIconKind.Generic, "ResolveAppIcon Generic fallback mismatch");
            byte[] idBytes = Encoding.ASCII.GetBytes("BASALT.SYSMON");
            Assert(BasaltDesktopIcons.ResolveAppIcon(idBytes, 0, idBytes.Length) == BasaltAppIconKind.Monitor, "ResolveAppIcon byte[] mismatch");

            uint[] mark = new uint[32 * 32];
            BasaltDesktopIcons.DrawBasaltMark(mark, 32U, 32U, 0, 0, 32U, 0xFFD97736U);
            int markNonZero = 0;
            for (int i = 0; i < mark.Length; i++)
            {
                if (mark[i] != 0U)
                {
                    markNonZero++;
                }
            }
            Assert(markNonZero > 200 && mark[0] == 0U, $"Basalt mark coverage unexpected ({markNonZero})");
            Assert(BasaltDesktopIcons.SampleBasaltMarkCoverage(15U, 15U, 32U) == 255U, "Center column of Basalt mark must be opaque");
            Assert(BasaltDesktopIcons.SampleBasaltMarkCoverage(10U, 15U, 32U) == 0U, "Gap between Basalt mark columns must be transparent");

            ulong[] appChecksums = new ulong[8];
            uint[] iconBuf = new uint[36 * 36];
            for (uint k = 0U; k < 8U; k++)
            {
                Array.Clear(iconBuf, 0, iconBuf.Length);
                BasaltDesktopIcons.DrawAppIcon(iconBuf, 36U, 36U, 0, 0, 36U, (BasaltAppIconKind)k);
                int lit = 0;
                ulong hash = 14695981039346656037UL;
                for (int i = 0; i < iconBuf.Length; i++)
                {
                    if (iconBuf[i] != 0U)
                    {
                        lit++;
                    }
                    hash = (hash ^ iconBuf[i]) * 1099511628211UL;
                }
                Assert(lit > 300, $"App icon {k} emitted too few pixels ({lit})");
                Assert(iconBuf[0] == 0U, $"App icon {k} top-left corner must stay transparent");
                for (uint prev = 0U; prev < k; prev++)
                {
                    Assert(appChecksums[prev] != hash, $"App icon {k} collided with icon {prev}");
                }
                appChecksums[k] = hash;
            }

            ulong[] glyphChecksums = new ulong[27];
            uint[] glyphBuf = new uint[24 * 24];
            for (uint g = 0U; g < 27U; g++)
            {
                Array.Clear(glyphBuf, 0, glyphBuf.Length);
                BasaltDesktopIcons.DrawGlyph(glyphBuf, 24U, 24U, 0, 0, 24U, (BasaltGlyphKind)g, 0xFFF1F3F5U);
                int lit = 0;
                ulong hash = 14695981039346656037UL;
                for (int i = 0; i < glyphBuf.Length; i++)
                {
                    if (glyphBuf[i] != 0U)
                    {
                        lit++;
                    }
                    hash = (hash ^ glyphBuf[i]) * 1099511628211UL;
                }
                Assert(lit > 20, $"Line glyph {g} emitted too few pixels ({lit})");
                glyphChecksums[g] = hash;
            }
            Assert(glyphChecksums[(int)BasaltGlyphKind.Bell] != glyphChecksums[(int)BasaltGlyphKind.Power], "Distinct glyphs must differ");
        }

        /// <summary>Verifies <see cref="BasaltDesktopTheme"/> presets, out-of-range fallback, light/dark contrast, geometry unpacking, and theme event accessors.</summary>
        private static void VerifyThemeSyncModels()
        {
            BasaltDesktopTheme slate = BasaltDesktopTheme.FromId(VulkanCapsuleProtocol.CompThemeSlateDark);
            BasaltDesktopTheme indigo = BasaltDesktopTheme.FromId(VulkanCapsuleProtocol.CompThemeMidnightIndigo);
            BasaltDesktopTheme light = BasaltDesktopTheme.FromId(VulkanCapsuleProtocol.CompThemeGraphiteLight);
            BasaltDesktopTheme fallback = BasaltDesktopTheme.FromId(99U);

            Assert(fallback.ThemeId == VulkanCapsuleProtocol.CompThemeSlateDark && fallback.WindowBg == slate.WindowBg, "Out-of-range theme must fall back to Slate Dark");
            Assert(!slate.IsLight && !indigo.IsLight && light.IsLight, "IsLight preset flags mismatch");
            Assert(slate.WindowBg != indigo.WindowBg && slate.WindowBg != light.WindowBg && indigo.WindowBg != light.WindowBg, "Theme window backgrounds must differ");
            Assert((slate.TextPrimary & 0x00FFFFFFU) > (slate.WindowBg & 0x00FFFFFFU), "Dark theme text must be brighter than background");
            Assert((light.TextPrimary & 0x00FFFFFFU) < (light.WindowBg & 0x00FFFFFFU), "Light theme text must be darker than background");
            Assert(light.TerminalText != light.TerminalBg && slate.TerminalText != slate.TerminalBg, "Terminal colors must contrast");

            ulong res1 = VulkanCapsuleProtocol.PackU32Pair(2U, VulkanCapsuleProtocol.CompThemeGraphiteLight);
            var geom = BasaltDesktopGeometry.FromRpcReply(new RpcReply(0, VulkanCapsuleProtocol.PackU32Pair(1920U, 1080U), res1, 0UL, 5UL));
            Assert(geom.UiScale == 2U && geom.ActiveTheme == VulkanCapsuleProtocol.CompThemeGraphiteLight, "Geometry UiScale/ActiveTheme unpack mismatch");

            var themeEv = new BasaltWindowEvent(5U, VulkanCapsuleProtocol.CompEventThemeChanged, VulkanCapsuleProtocol.CompThemeMidnightIndigo, 0U, 0U, 0U, 999UL);
            Assert(themeEv.HasEvent && themeEv.ThemeId == VulkanCapsuleProtocol.CompThemeMidnightIndigo, "ThemeChanged event accessor mismatch");
        }

        /// <summary>Verifies <see cref="BasaltDesktopWallpaper"/> renders deterministic, opaque, non-uniform output distinct across all three themes.</summary>
        private static void VerifyWallpaperRenderer()
        {
            const uint wpW = 160U;
            const uint wpH = 90U;
            uint[] bufA = new uint[wpW * wpH];
            uint[] bufB = new uint[wpW * wpH];
            ulong[] hashes = new ulong[3];

            for (uint t = 0U; t < 3U; t++)
            {
                BasaltDesktopWallpaper.Render(bufA, wpW, wpH, t);
                BasaltDesktopWallpaper.Render(bufB, wpW, wpH, t);
                ulong hash = 14695981039346656037UL;
                uint first = bufA[0];
                bool varied = false;
                for (int i = 0; i < bufA.Length; i++)
                {
                    Assert(bufA[i] == bufB[i], $"Wallpaper render not deterministic for theme {t}");
                    Assert((bufA[i] >> 24) == 0xFFU, $"Wallpaper pixel alpha must be 0xFF for theme {t}");
                    if (bufA[i] != first)
                    {
                        varied = true;
                    }
                    hash = (hash ^ bufA[i]) * 1099511628211UL;
                }
                Assert(varied, $"Wallpaper output must not be solid uniform for theme {t}");
                for (uint prev = 0U; prev < t; prev++)
                {
                    Assert(hashes[prev] != hash, $"Wallpaper theme {t} collided with theme {prev}");
                }
                hashes[t] = hash;
            }

            AssertWallpaperAspect(480U, 320U, "3:2");
            AssertWallpaperAspect(420U, 180U, "21:9");
        }

        /// <summary>Verifies <see cref="BasaltDesktopWallpaper"/> preserves cover-framed circular sun proportions on non-16:9 displays.</summary>
        /// <param name="wpW">Target wallpaper width in pixels.</param>
        /// <param name="wpH">Target wallpaper height in pixels.</param>
        /// <param name="label">Human-readable aspect ratio label for assertions.</param>
        private static void AssertWallpaperAspect(uint wpW, uint wpH, string label)
        {
            uint[] bufA = new uint[wpW * wpH];
            uint[] bufB = new uint[wpW * wpH];
            BasaltDesktopWallpaper.Render(bufA, wpW, wpH, VulkanCapsuleProtocol.CompThemeSlateDark);
            BasaltDesktopWallpaper.Render(bufB, wpW, wpH, VulkanCapsuleProtocol.CompThemeSlateDark);

            uint first = bufA[0];
            bool varied = false;
            for (int i = 0; i < bufA.Length; i++)
            {
                Assert(bufA[i] == bufB[i], $"Wallpaper {label} render must be deterministic");
                Assert((bufA[i] >> 24) == 0xFFU, $"Wallpaper {label} pixel alpha must be 0xFF");
                if (bufA[i] != first)
                {
                    varied = true;
                }
            }
            Assert(varied, $"Wallpaper {label} output must not be solid uniform");

            long scaleNum;
            long scaleDen;
            int offX;
            int offY;
            if ((long)wpW * 1080L < (long)wpH * 1920L)
            {
                scaleNum = wpH;
                scaleDen = 1080L;
                offX = (int)(((long)wpW - ((1920L * scaleNum) / scaleDen)) / 2L);
                offY = 0;
            }
            else
            {
                scaleNum = wpW;
                scaleDen = 1920L;
                offX = 0;
                offY = (int)(((long)wpH - ((1080L * scaleNum) / scaleDen)) / 2L);
            }
            int cx = offX + (int)((687L * scaleNum) / scaleDen);
            int cy = offY + (int)((396L * scaleNum) / scaleDen);
            int expectedR = (int)((86L * scaleNum) / scaleDen);

            static bool IsSunPixel(uint px)
            {
                uint r = (px >> 16) & 0xFFU;
                uint g = (px >> 8) & 0xFFU;
                uint b = px & 0xFFU;
                return r >= 200U && g >= 165U && b >= 130U;
            }

            Assert(IsSunPixel(bufA[(cy * (int)wpW) + cx]), $"Wallpaper {label} cover-projected sun center must be bright");
            int left = cx;
            while (left > 0 && IsSunPixel(bufA[(cy * (int)wpW) + (left - 1)])) { left--; }
            int right = cx;
            while (right + 1 < (int)wpW && IsSunPixel(bufA[(cy * (int)wpW) + (right + 1)])) { right++; }
            int top = cy;
            while (top > 0 && IsSunPixel(bufA[((top - 1) * (int)wpW) + cx])) { top--; }
            int bottom = cy;
            while (bottom + 1 < (int)wpH && IsSunPixel(bufA[((bottom + 1) * (int)wpW) + cx])) { bottom++; }

            int spanW = (right - left) + 1;
            int spanH = (bottom - top) + 1;
            int diff = spanW >= spanH ? (spanW - spanH) : (spanH - spanW);
            Assert(diff <= 2, $"Wallpaper {label} sun disc must stay circular (spanW={spanW}, spanH={spanH})");
            int expectedD = expectedR * 2;
            Assert(spanW >= expectedD - 3 && spanW <= expectedD + 3, $"Wallpaper {label} sun width mismatch (got={spanW}, expected~{expectedD})");
        }

        /// <summary>Verifies Track 4 clipboard, trusted permission prompt, and file picker protocol constants, length packing, models, shield glyph, and privilege isolation.</summary>
        private static void VerifyTrack4Contracts()
        {
            Assert(VulkanCapsuleProtocol.ShellOpClipboardSet == 10U && VulkanCapsuleProtocol.ShellOpClipboardGet == 11U, "Clipboard opcode mismatch");
            Assert(VulkanCapsuleProtocol.ShellOpRequestPermission == 12U && VulkanCapsuleProtocol.ShellOpPollPermission == 13U, "Permission opcode mismatch");
            Assert(VulkanCapsuleProtocol.ShellOpOpenFilePicker == 14U && VulkanCapsuleProtocol.ShellOpPollFilePicker == 15U, "File picker opcode mismatch");

            ulong permPacked = BasaltDesktopWire.PackPermissionPayloadLengths(12U, 24U, 64U);
            BasaltDesktopWire.UnpackPermissionPayloadLengths(permPacked, out uint appLen, out uint pkgLen, out uint tgtLen);
            Assert(appLen == 12U && pkgLen == 24U && tgtLen == 64U, "Permission length pack round-trip mismatch");

            ulong pickPacked = BasaltDesktopWire.PackPickerPayloadLengths(19U, 31U);
            BasaltDesktopWire.UnpackPickerPayloadLengths(pickPacked, out uint titleLen, out uint startLen);
            Assert(titleLen == 19U && startLen == 31U, "File picker length pack round-trip mismatch");

            var permPending = BasaltPermissionResult.FromRpcReply(new RpcReply(0, 7UL, VulkanCapsuleProtocol.PromptStatePending, 0UL, 0UL));
            var permAllow = BasaltPermissionResult.FromRpcReply(new RpcReply(0, 7UL, VulkanCapsuleProtocol.PromptStateAllowed, 0UL, 0UL));
            var permDeny = BasaltPermissionResult.FromRpcReply(new RpcReply(0, 7UL, VulkanCapsuleProtocol.PromptStateDenied, 0UL, 0UL));
            Assert(permPending.PromptId == 7U && permPending.IsPending && !permPending.IsAllowed, "Permission pending decode mismatch");
            Assert(permAllow.IsAllowed && !permAllow.IsDenied && permDeny.IsDenied && !permDeny.IsCancelled, "Permission allow/deny decode mismatch");

            var pickRes = new BasaltFilePickerResult(3U, VulkanCapsuleProtocol.PromptStateAllowed, 14);
            Assert(pickRes.PickerId == 3U && pickRes.IsSelected && !pickRes.IsPending && pickRes.SelectedPathLength == 14, "File picker result mismatch");

            Type shellType = typeof(BasaltShellClient);
            Type desktopType = typeof(BasaltDesktopSession);
            string[] shellMethods =
            [
                "SetClipboardText",
                "ClearClipboard",
                "GetClipboardText",
                "BeginPermissionRequest",
                "PollPermissionRequest",
                "BeginFilePicker",
                "PollFilePicker"
            ];
            MethodInfo[] shellMethodsList = shellType.GetMethods(BindingFlags.Public | BindingFlags.Instance);
            foreach (string name in shellMethods)
            {
                bool found = false;
                for (int i = 0; i < shellMethodsList.Length; i++)
                {
                    if (shellMethodsList[i].Name == name)
                    {
                        found = true;
                        break;
                    }
                }
                Assert(found, $"BasaltShellClient missing {name}");
                Assert(desktopType.GetMethod(name) == null, $"BasaltDesktopSession must not expose {name}");
            }

            uint[] shieldBuf = new uint[24 * 24];
            BasaltDesktopIcons.DrawGlyph(shieldBuf, 24U, 24U, 0, 0, 24U, BasaltGlyphKind.Shield, 0xFFD97736U);
            int shieldLit = 0;
            for (int i = 0; i < shieldBuf.Length; i++)
            {
                if (shieldBuf[i] != 0U)
                {
                    shieldLit++;
                }
            }
            Assert(shieldLit > 40 && shieldBuf[0] == 0U, $"Shield glyph pixel coverage unexpected ({shieldLit})");
        }

        /// <summary>Verifies <see cref="BasaltDamageTracker"/> disjoint retention, coalescing, containment suppression, overflow merging, full-screen promotion, and per-buffer independence.</summary>
        private static void VerifyDamageTracker()
        {
            var tracker = new BasaltDamageTracker();
            tracker.Reset(1000U, 1000U);

            tracker.MarkRect(10U, 10U, 50U, 50U);
            tracker.MarkRect(900U, 900U, 940U, 940U);
            Assert(tracker.GetRectCount(0) == 2 && !tracker.IsFullScreen(0), "Disjoint rects must remain separate");
            tracker.GetUnionBounds(0, out uint ux0, out uint uy0, out uint ux1, out uint uy1, out ulong sumArea);
            ulong unionArea = (ulong)(ux1 - ux0) * (ulong)(uy1 - uy0);
            Assert(sumArea == 3200UL && sumArea < unionArea, "Disjoint union/sum area mismatch");

            tracker.MarkRect(20U, 20U, 40U, 40U);
            Assert(tracker.GetRectCount(0) == 2, "Contained rect must be suppressed");

            tracker.MarkRect(60U, 15U, 100U, 55U);
            Assert(tracker.GetRectCount(0) == 2, "Adjacent rect within 16 px margin must coalesce");
            tracker.GetRect(0, 0, out uint ax0, out uint ay0, out uint ax1, out uint ay1);
            tracker.GetRect(0, 1, out uint bx0, out uint by0, out uint bx1, out uint by1);
            bool foundMerged = (ax0 == 10U && ay0 == 10U && ax1 == 100U && ay1 == 55U) ||
                               (bx0 == 10U && by0 == 10U && bx1 == 100U && by1 == 55U);
            Assert(foundMerged, "Coalesced adjacent rect bounds mismatch");

            tracker.ClearBuffer(0);
            Assert(tracker.GetRectCount(0) == 0 && tracker.GetRectCount(1) == 2, "ClearBuffer(0) must leave buffer 1 intact");

            tracker.Reset(1000U, 1000U);
            for (uint i = 0U; i < 10U; i++)
            {
                uint x = i * 100U;
                tracker.MarkRect(x, 0U, x + 40U, 40U);
            }
            Assert(tracker.GetRectCount(0) == BasaltDamageTracker.MaxRectsPerBuffer, "Overflow must stay bounded at MaxRectsPerBuffer");
            Assert(!tracker.IsFullScreen(0), "Small overflow strips must not force full-screen");

            tracker.Reset(1000U, 1000U);
            tracker.MarkRect(0U, 0U, 1000U, 800U);
            Assert(tracker.IsFullScreen(0) && tracker.GetRectCount(0) == 1, "80% area must promote to full-screen");
        }

        /// <summary>Asserts a Boolean invariant and throws on failure.</summary>
        /// <param name="condition">Invariant expression that must hold true.</param>
        /// <param name="message">Diagnostic failure description.</param>
        private static void Assert(bool condition, string message)
        {
            if (!condition)
            {
                throw new InvalidOperationException($"Basalt.Desktop.Sdk.Tests: {message}");
            }
        }
    }
}
