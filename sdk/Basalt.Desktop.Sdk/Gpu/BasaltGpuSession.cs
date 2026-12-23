using System;
using Basalt.Sdk;
using Basalt.Sdk.Abi;
using Basalt.Sip.Common;

namespace Basalt.Desktop.Sdk
{
    /// <summary>High-level `GPU.VK` Vulkan capsule session client for C#, F#, and G# applications and renderers.</summary>
    public sealed class BasaltGpuSession : IDisposable
    {
        /// <summary>Underlying `GPU.VK` service session.</summary>
        private ServiceSession _session;

        /// <summary>True when disposing also disposes <see cref="_session"/>.</summary>
        private readonly bool _ownsSession;

        /// <summary>Initializes a new `GPU.VK` client session wrapper.</summary>
        /// <param name="session">Connected `GPU.VK` service session.</param>
        /// <param name="ownsSession">True to dispose <paramref name="session"/> on teardown.</param>
        private BasaltGpuSession(ServiceSession session, bool ownsSession)
        {
            _session = session;
            _ownsSession = ownsSession;
        }

        /// <summary>Gets the underlying `GPU.VK` <see cref="ServiceSession"/>.</summary>
        public ServiceSession Session => _session;

        /// <summary>Connects to `GPU.VK` via <paramref name="directory"/>.</summary>
        /// <param name="directory">Connected `SUP.DIR` service session.</param>
        /// <param name="gpu">Receives the connected <see cref="BasaltGpuSession"/> on success, or null.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public static int Connect(ServiceSession directory, out BasaltGpuSession gpu)
        {
            gpu = null;
            int st = ServiceSession.Connect(directory, VulkanCapsuleProtocol.ServiceTagGpuVk, out ServiceSession session);
            if (st != SipServiceProtocol.RpcOk)
            {
                return st;
            }
            gpu = new BasaltGpuSession(session, ownsSession: true);
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Queries the active physical GPU adapter identity, backend mode, and scanout dimensions.</summary>
        /// <param name="info">Receives the decoded physical device descriptor.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int QueryPhysicalDevice(out BasaltGpuDeviceInfo info)
        {
            info = default;
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.VkOpQueryPhysicalDevice);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            info = BasaltGpuDeviceInfo.FromRpcReply(reply);
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Queries bare-metal vendor PCIe GPU identity, mapped BAR sizes, hardware blit count, and VRAM scanout digest via `VkOpQueryVendorGpu`.</summary>
        /// <param name="info">Receives the decoded vendor GPU descriptor.</param>
        /// <returns>Signed RPC status code (0 on success, `RpcErrNotFound` when no vendor PCIe backend is active, or `RpcErrDenied` if unauthorized).</returns>
        public int QueryVendorGpu(out BasaltVendorGpuInfo info)
        {
            info = default;
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.VkOpQueryVendorGpu);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            info = BasaltVendorGpuInfo.FromRpcReply(reply);
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Registers a BGRA8888 <see cref="VmoBuffer"/> with `GPU.VK` for zero-copy rendering or scanout.</summary>
        /// <param name="imageVmo">Caller-owned image VMO.</param>
        /// <param name="width">Image width in pixels (1..4096).</param>
        /// <param name="height">Image height in pixels (1..4096).</param>
        /// <param name="strideBytes">4-byte-aligned row stride in bytes (at least `width * 4`).</param>
        /// <param name="writable">True to grant read-write access for render targets, false for read-only source images.</param>
        /// <param name="imageId">Receives the assigned one-based `GPU.VK` image identifier.</param>
        /// <param name="boundIova">Receives the bound IOMMU IOVA, or 0 in GOP fallback mode.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int RegisterImage(
            VmoBuffer imageVmo,
            uint width,
            uint height,
            uint strideBytes,
            bool writable,
            out uint imageId,
            out ulong boundIova)
        {
            imageId = 0U;
            boundIova = 0UL;
            if (_session == null || !_session.IsConnected || imageVmo == null || width == 0U || height == 0U)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            if (width > 4096U || height > 4096U || (strideBytes & 3U) != 0U || strideBytes < (width * 4U))
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            if (((ulong)strideBytes * (ulong)height) > imageVmo.ByteLength)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }

            BasaltStatus grantSt = writable
                ? imageVmo.GrantReadWrite(out ulong grant)
                : imageVmo.GrantReadOnly(out grant);
            if (grantSt != BasaltStatus.Ok)
            {
                return SipServiceProtocol.RpcErrDenied;
            }
            if (!_session.SendHandle(grant))
            {
                _ = BasaltAbi.CapRevoke(grant, 1UL);
                return SipServiceProtocol.RpcErrPeerClosed;
            }

            ulong wh = VulkanCapsuleProtocol.PackU32Pair(width, height);
            ulong sf = VulkanCapsuleProtocol.PackU32Pair(strideBytes, VulkanCapsuleProtocol.VkFormatB8G8R8A8Unorm);
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.VkOpRegisterImageVmo, 0U, wh, sf, imageVmo.ByteLength);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            imageId = (uint)reply.Res0;
            boundIova = reply.Res1;
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Registers a read-only single-channel `R8_UNORM` alpha mask or glyph atlas <see cref="VmoBuffer"/> with `GPU.VK`.</summary>
        /// <param name="imageVmo">Caller-owned single-channel byte image VMO.</param>
        /// <param name="width">Image width in pixels (1..4096).</param>
        /// <param name="height">Image height in pixels (1..4096).</param>
        /// <param name="strideBytes">Row stride in bytes (at least <paramref name="width"/>).</param>
        /// <param name="imageId">Receives the assigned one-based `GPU.VK` image identifier.</param>
        /// <param name="boundIova">Receives the bound IOMMU IOVA, or 0 in GOP fallback mode.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int RegisterAlphaMaskImage(
            VmoBuffer imageVmo,
            uint width,
            uint height,
            uint strideBytes,
            out uint imageId,
            out ulong boundIova)
        {
            imageId = 0U;
            boundIova = 0UL;
            if (_session == null || !_session.IsConnected || imageVmo == null || width == 0U || height == 0U)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            if (width > 4096U || height > 4096U || strideBytes < width || ((ulong)strideBytes * (ulong)height) > imageVmo.ByteLength)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            if (imageVmo.GrantReadOnly(out ulong grant) != BasaltStatus.Ok)
            {
                return SipServiceProtocol.RpcErrDenied;
            }
            if (!_session.SendHandle(grant))
            {
                _ = BasaltAbi.CapRevoke(grant, 1UL);
                return SipServiceProtocol.RpcErrPeerClosed;
            }

            ulong wh = VulkanCapsuleProtocol.PackU32Pair(width, height);
            ulong sf = VulkanCapsuleProtocol.PackU32Pair(strideBytes, VulkanCapsuleProtocol.VkFormatR8Unorm);
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.VkOpRegisterImageVmo, 0U, wh, sf, imageVmo.ByteLength);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            imageId = (uint)reply.Res0;
            boundIova = reply.Res1;
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Unregisters a previously registered `GPU.VK` image slot.</summary>
        /// <param name="imageId">One-based image identifier.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int UnregisterImage(uint imageId)
        {
            if (_session == null || !_session.IsConnected || imageId == 0U)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            return _session.Call(VulkanCapsuleProtocol.VkOpUnregisterImageVmo, 0U, imageId).Status;
        }

        /// <summary>Allocates a server-owned BGRA8888 or R8_UNORM image VMO registered with `GPU.VK` and returns a mapped RW client <see cref="VmoBuffer"/>.</summary>
        /// <param name="width">Image width in pixels (1..4096).</param>
        /// <param name="height">Image height in pixels (1..4096).</param>
        /// <param name="pixelFormat">Pixel format constant (`VkFormatB8G8R8A8Unorm` or `VkFormatR8Unorm`).</param>
        /// <param name="imageVmo">Receives the mapped client <see cref="VmoBuffer"/> (disposing unmaps and closes the grant).</param>
        /// <param name="imageVa">Receives the allocated virtual address window to release with <see cref="BasaltVaAllocator.Release"/> after disposing <paramref name="imageVmo"/>.</param>
        /// <param name="imageId">Receives the assigned one-based `GPU.VK` image identifier.</param>
        /// <param name="boundIova">Receives the bound IOMMU IOVA, or 0 in GOP fallback or offscreen mode.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int CreateImage(
            uint width,
            uint height,
            uint pixelFormat,
            out VmoBuffer imageVmo,
            out ulong imageVa,
            out uint imageId,
            out ulong boundIova)
        {
            imageVmo = null;
            imageVa = 0UL;
            imageId = 0U;
            boundIova = 0UL;
            if (_session == null || !_session.IsConnected || width == 0U || height == 0U || width > 4096U || height > 4096U)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            bool isBgra = pixelFormat == VulkanCapsuleProtocol.VkFormatB8G8R8A8Unorm;
            bool isR8 = pixelFormat == VulkanCapsuleProtocol.VkFormatR8Unorm;
            if (!isBgra && !isR8)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            uint strideBytes = isBgra ? (width * 4U) : width;
            ulong vmoBytes = BasaltVaAllocator.AlignUp((ulong)strideBytes * (ulong)height, 4096UL);
            if (vmoBytes == 0UL || vmoBytes > BasaltDesktopWire.MaxSwapchainBytes)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            ulong va = BasaltVaAllocator.Allocate(vmoBytes, 65536UL);
            if (va == 0UL)
            {
                return SipServiceProtocol.RpcErrNoSpace;
            }

            ulong wh = VulkanCapsuleProtocol.PackU32Pair(width, height);
            ulong sf = VulkanCapsuleProtocol.PackU32Pair(strideBytes, pixelFormat);
            RpcReply reply = _session.Call(
                VulkanCapsuleProtocol.VkOpRegisterImageVmo,
                VulkanCapsuleProtocol.AttachFlagServerAlloc,
                wh,
                sf,
                vmoBytes);
            if (!reply.IsOk)
            {
                BasaltVaAllocator.Release(va, vmoBytes);
                return reply.Status;
            }
            uint assignedId = (uint)reply.Res0;
            if (!SipServiceProtocol.RecvHandleBlocking(_session.Endpoint, out ulong clientGrant))
            {
                _ = _session.Call(VulkanCapsuleProtocol.VkOpUnregisterImageVmo, 0U, assignedId);
                BasaltVaAllocator.Release(va, vmoBytes);
                return SipServiceProtocol.RpcErrPeerClosed;
            }
            VmoBuffer vmo = VmoBuffer.FromHandle(clientGrant, vmoBytes, ownsHandle: true);
            if (vmo.Map(va, MapProt.ReadWrite) != BasaltStatus.Ok)
            {
                vmo.Dispose();
                _ = _session.Call(VulkanCapsuleProtocol.VkOpUnregisterImageVmo, 0U, assignedId);
                BasaltVaAllocator.Release(va, vmoBytes);
                return SipServiceProtocol.RpcErrNoSpace;
            }
            imageVmo = vmo;
            imageVa = va;
            imageId = assignedId;
            boundIova = reply.Res1;
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Allocates and registers a server-owned per-session Vulkan command buffer VMO (4 KB to 64 KB).</summary>
        /// <param name="capacityBytes">Requested capacity rounded up to 4 KB pages (must be 4096..65536).</param>
        /// <param name="commandBuffer">Receives the created <see cref="BasaltGpuCommandBuffer"/> on success, or null.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int CreateCommandBuffer(ulong capacityBytes, out BasaltGpuCommandBuffer commandBuffer)
        {
            commandBuffer = null;
            if (_session == null || !_session.IsConnected || capacityBytes == 0UL)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            ulong aligned = BasaltVaAllocator.AlignUp(capacityBytes, 4096UL);
            if (aligned < 4096UL || aligned > 65536UL)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            ulong va = BasaltVaAllocator.Allocate(aligned);
            if (va == 0UL)
            {
                return SipServiceProtocol.RpcErrNoSpace;
            }
            RpcReply reply = _session.Call(
                VulkanCapsuleProtocol.VkOpRegisterCommandVmo,
                VulkanCapsuleProtocol.AttachFlagServerAlloc,
                aligned);
            if (!reply.IsOk)
            {
                BasaltVaAllocator.Release(va, aligned);
                return reply.Status;
            }
            uint cmdBufId = (uint)reply.Res0;
            if (!SipServiceProtocol.RecvHandleBlocking(_session.Endpoint, out ulong clientGrant))
            {
                _ = _session.Call(VulkanCapsuleProtocol.VkOpUnregisterCommandVmo, 0U, cmdBufId);
                BasaltVaAllocator.Release(va, aligned);
                return SipServiceProtocol.RpcErrPeerClosed;
            }
            if (BasaltAbi.VmoMap(0UL, clientGrant, va, 0UL, aligned, MapProt.ReadWrite, out ulong mappedVa) != BasaltStatus.Ok)
            {
                _ = BasaltAbi.CapRevoke(clientGrant, 1UL);
                _ = _session.Call(VulkanCapsuleProtocol.VkOpUnregisterCommandVmo, 0U, cmdBufId);
                BasaltVaAllocator.Release(va, aligned);
                return SipServiceProtocol.RpcErrNoSpace;
            }
            commandBuffer = new BasaltGpuCommandBuffer(_session, cmdBufId, clientGrant, mappedVa, aligned);
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Allocates and registers a server-owned 4 KB shared Vulkan timeline semaphore with `GPU.VK`.</summary>
        /// <param name="initialValue">Initial 64-bit monotonic timeline counter value.</param>
        /// <param name="timeline">Receives the created <see cref="BasaltGpuTimeline"/> on success, or null.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int CreateTimelineSemaphore(ulong initialValue, out BasaltGpuTimeline timeline)
        {
            timeline = null;
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            ulong va = BasaltVaAllocator.Allocate(4096UL);
            if (va == 0UL)
            {
                return SipServiceProtocol.RpcErrNoSpace;
            }
            RpcReply reply = _session.Call(
                VulkanCapsuleProtocol.VkOpCreateTimelineSemaphore,
                VulkanCapsuleProtocol.AttachFlagServerAlloc,
                initialValue);
            if (!reply.IsOk)
            {
                BasaltVaAllocator.Release(va, 4096UL);
                return reply.Status;
            }
            uint tlId = (uint)reply.Res0;
            if (!SipServiceProtocol.RecvHandleBlocking(_session.Endpoint, out ulong clientGrant))
            {
                _ = _session.Call(VulkanCapsuleProtocol.VkOpDestroyTimelineSemaphore, 0U, tlId);
                BasaltVaAllocator.Release(va, 4096UL);
                return SipServiceProtocol.RpcErrPeerClosed;
            }
            VmoBuffer vmo = VmoBuffer.FromHandle(clientGrant, 4096UL, ownsHandle: true);
            if (vmo.Map(va, MapProt.ReadWrite) != BasaltStatus.Ok)
            {
                vmo.Dispose();
                _ = _session.Call(VulkanCapsuleProtocol.VkOpDestroyTimelineSemaphore, 0U, tlId);
                BasaltVaAllocator.Release(va, 4096UL);
                return SipServiceProtocol.RpcErrNoSpace;
            }
            timeline = new BasaltGpuTimeline(_session, tlId, vmo, va, ownsVmo: true);
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Imports an existing 4 KB shared timeline semaphore <see cref="VmoBuffer"/> into this session without modifying its current counter value.</summary>
        /// <param name="sharedVmo">Caller-held 4 KB timeline VMO.</param>
        /// <param name="writable">True to grant read-write signal+wait access, false to grant read-only wait-only access.</param>
        /// <param name="timeline">Receives the imported <see cref="BasaltGpuTimeline"/> on success, or null.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int ImportTimelineSemaphore(VmoBuffer sharedVmo, bool writable, out BasaltGpuTimeline timeline)
        {
            timeline = null;
            if (_session == null || !_session.IsConnected || sharedVmo == null || sharedVmo.ByteLength < 4096UL)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            BasaltStatus grantSt = writable
                ? sharedVmo.GrantReadWrite(out ulong grant)
                : sharedVmo.GrantReadOnly(out grant);
            if (grantSt != BasaltStatus.Ok)
            {
                return SipServiceProtocol.RpcErrDenied;
            }
            if (!_session.SendHandle(grant))
            {
                _ = BasaltAbi.CapRevoke(grant, 1UL);
                return SipServiceProtocol.RpcErrPeerClosed;
            }
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.VkOpImportTimelineSemaphore);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            timeline = new BasaltGpuTimeline(_session, (uint)reply.Res0, sharedVmo, 0UL, ownsVmo: false);
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Submits the recorded command slice in <paramref name="commandBuffer"/> to `GPU.VK`.</summary>
        /// <param name="commandBuffer">Command buffer containing recorded packets.</param>
        /// <param name="executedCount">Receives the count of executed command packets.</param>
        /// <param name="targetHash">Receives the 64-bit FNV-1a digest of the last target image, or 0 when skipped.</param>
        /// <param name="submitFlags">Optional `VulkanCapsuleProtocol.SubmitFlag*` flags.</param>
        /// <param name="waitTimelineId">Optional timeline semaphore identifier to check before execution.</param>
        /// <param name="waitValue">Minimum counter value required on <paramref name="waitTimelineId"/>.</param>
        /// <param name="signalTimelineId">Optional timeline semaphore identifier to advance after execution.</param>
        /// <param name="signalValue">New monotonic value published on <paramref name="signalTimelineId"/>.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int Submit(
            BasaltGpuCommandBuffer commandBuffer,
            out ulong executedCount,
            out ulong targetHash,
            uint submitFlags = 0U,
            uint waitTimelineId = 0U,
            ulong waitValue = 0UL,
            uint signalTimelineId = 0U,
            ulong signalValue = 0UL)
        {
            executedCount = 0UL;
            targetHash = 0UL;
            if (_session == null || !_session.IsConnected || commandBuffer == null || commandBuffer.CommandBufferId == 0U || commandBuffer.ByteLength == 0UL)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            BasaltAbi.MemoryFence();
            ulong offsetAndLen = VulkanCapsuleProtocol.PackU32Pair(0U, (uint)commandBuffer.ByteLength);
            ulong waitSigIds = VulkanCapsuleProtocol.PackU32Pair(waitTimelineId, signalTimelineId);
            RpcReply reply = _session.Call(
                VulkanCapsuleProtocol.VkOpSubmitCommandBuffer,
                submitFlags,
                offsetAndLen,
                waitSigIds,
                waitValue,
                signalValue,
                commandBuffer.CommandBufferId);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            executedCount = reply.Res0;
            targetHash = reply.Res1;
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Presents a registered image rectangle directly to the active scanout display via `VkOpPresentScanout`.</summary>
        /// <param name="imageId">Registered one-based image identifier.</param>
        /// <param name="dirtyX">Dirty region left X coordinate.</param>
        /// <param name="dirtyY">Dirty region top Y coordinate.</param>
        /// <param name="dirtyWidth">Dirty region width in pixels (0 for full image width).</param>
        /// <param name="dirtyHeight">Dirty region height in pixels (0 for full image height).</param>
        /// <param name="frameSeq">Receives the cumulative presented frame count.</param>
        /// <param name="frameHash">Receives the 64-bit FNV-1a scanout digest, or 0 when skipped.</param>
        /// <param name="presentFlags">Optional `VulkanCapsuleProtocol.PresentFlag*` flags.</param>
        /// <param name="signalTimelineId">Optional timeline semaphore identifier to advance after present.</param>
        /// <param name="signalValue">New monotonic value published on <paramref name="signalTimelineId"/>.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int PresentScanout(
            uint imageId,
            uint dirtyX,
            uint dirtyY,
            uint dirtyWidth,
            uint dirtyHeight,
            out ulong frameSeq,
            out ulong frameHash,
            uint presentFlags = 0U,
            uint signalTimelineId = 0U,
            ulong signalValue = 0UL)
        {
            frameSeq = 0UL;
            frameHash = 0UL;
            if (_session == null || !_session.IsConnected || imageId == 0U)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            ulong imgAndFlags = VulkanCapsuleProtocol.PackU32Pair(imageId, presentFlags);
            ulong xyPacked = VulkanCapsuleProtocol.PackU32Pair(dirtyX, dirtyY);
            ulong whPacked = VulkanCapsuleProtocol.PackU32Pair(dirtyWidth, dirtyHeight);
            RpcReply reply = _session.Call(
                VulkanCapsuleProtocol.VkOpPresentScanout,
                0U,
                imgAndFlags,
                xyPacked,
                whPacked,
                signalValue,
                signalTimelineId);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            frameSeq = reply.Res0;
            frameHash = reply.Res1;
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Queries primary display dimensions, refresh rate, enabled display count, UI scale, and present timing.</summary>
        /// <param name="info">Receives the decoded <see cref="BasaltDisplayInfo"/> snapshot.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int QueryDisplayInfo(out BasaltDisplayInfo info)
        {
            info = default;
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.VkOpQueryDisplayInfo);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            info = BasaltDisplayInfo.FromRpcReply(reply);
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Queries current VSync timing or blocks ticklessly until at least <paramref name="minSequence"/> presents have completed.</summary>
        /// <param name="minSequence">Minimum target presentation sequence (0 returns immediately with current timing).</param>
        /// <param name="sequence">Receives the current presentation sequence.</param>
        /// <param name="nowTsc">Receives the current monotonic TSC timestamp.</param>
        /// <param name="nextVblankTsc">Receives the estimated next vblank TSC timestamp.</param>
        /// <param name="refreshMilliHz">Receives the active refresh rate in millihertz.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int WaitVSync(
            ulong minSequence,
            out ulong sequence,
            out ulong nowTsc,
            out ulong nextVblankTsc,
            out uint refreshMilliHz)
        {
            sequence = 0UL;
            nowTsc = 0UL;
            nextVblankTsc = 0UL;
            refreshMilliHz = 0U;
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.VkOpWaitVSync, 0U, minSequence);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            sequence = reply.Res0;
            nowTsc = reply.Res1;
            nextVblankTsc = reply.Res2;
            refreshMilliHz = (uint)(reply.Res3 & 0xFFFFFFFFUL);
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Closes the owned `GPU.VK` session.</summary>
        public void Dispose()
        {
            if (_ownsSession && _session != null)
            {
                _session.Dispose();
            }
            _session = null;
        }
    }
}
