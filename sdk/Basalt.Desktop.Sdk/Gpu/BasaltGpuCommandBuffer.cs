using System;
using Basalt.Sdk;
using Basalt.Sdk.Abi;

namespace Basalt.Desktop.Sdk
{
    /// <summary>Bounds-checked Vulkan command stream buffer (4 KB to 64 KB) backed by a shared VMO registered with `GPU.VK`.</summary>
    public sealed class BasaltGpuCommandBuffer : IDisposable
    {
        /// <summary>Owning `GPU.VK` service session used to unregister this command buffer on disposal.</summary>
        private readonly ServiceSession _gpuSession;

        /// <summary>One-based command buffer identifier assigned by `GPU.VK`.</summary>
        private uint _commandBufferId;

        /// <summary>Owned command buffer VMO handle mapped read-write locally and read-only on `GPU.VK`.</summary>
        private ulong _vmoHandle;

        /// <summary>Allocated virtual address window for the mapped command buffer VMO.</summary>
        private ulong _va;

        /// <summary>Page-aligned byte capacity of the mapped command buffer VMO.</summary>
        private ulong _byteLength;

        /// <summary>Current 8-byte-aligned write cursor inside the command VMO.</summary>
        private ulong _cursor;

        /// <summary>Initializes a registered command buffer wrapper.</summary>
        /// <param name="gpuSession">Connected `GPU.VK` service session.</param>
        /// <param name="commandBufferId">Assigned one-based `GPU.VK` command buffer identifier.</param>
        /// <param name="vmoHandle">Owned command buffer VMO capability handle.</param>
        /// <param name="va">Allocated and mapped virtual base address.</param>
        /// <param name="byteLength">Page-aligned byte capacity of the command buffer VMO.</param>
        internal BasaltGpuCommandBuffer(ServiceSession gpuSession, uint commandBufferId, ulong vmoHandle, ulong va, ulong byteLength)
        {
            _gpuSession = gpuSession;
            _commandBufferId = commandBufferId;
            _vmoHandle = vmoHandle;
            _va = va;
            _byteLength = byteLength;
            _cursor = 0UL;
        }

        /// <summary>Gets the one-based `GPU.VK` command buffer identifier, or 0 when disposed.</summary>
        public uint CommandBufferId => _commandBufferId;

        /// <summary>Gets the byte capacity of the underlying command buffer VMO.</summary>
        public ulong CapacityBytes => _byteLength;

        /// <summary>Gets the current recorded command stream byte length.</summary>
        public ulong ByteLength => _cursor;

        /// <summary>Resets the write cursor to byte 0 for recording a new command stream.</summary>
        public void Reset() => _cursor = 0UL;

        /// <summary>Appends a 24-byte `VkCmdBeginRendering` packet if space permits.</summary>
        /// <param name="targetImageId">Registered writable target image identifier.</param>
        /// <param name="clear">True to clear the target image with <paramref name="clearColorBgra"/>.</param>
        /// <param name="clearColorBgra">32-bit B8G8R8A8 clear color.</param>
        /// <returns>True when written within buffer capacity.</returns>
        public bool BeginRendering(uint targetImageId, bool clear, uint clearColorBgra)
        {
            if (!HasCapacity(24UL))
            {
                return false;
            }
            _cursor = VulkanCapsuleProtocol.WriteCmdBeginRendering(_va, _cursor, targetImageId, clear ? 1U : 0U, clearColorBgra);
            return true;
        }

        /// <summary>Appends a 32-byte `VkCmdClearColorRect` packet if space permits.</summary>
        /// <param name="x">Left X pixel coordinate.</param>
        /// <param name="y">Top Y pixel coordinate.</param>
        /// <param name="width">Rectangle width in pixels.</param>
        /// <param name="height">Rectangle height in pixels.</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 fill color.</param>
        /// <returns>True when written within buffer capacity.</returns>
        public bool ClearColorRect(uint x, uint y, uint width, uint height, uint colorBgra)
        {
            if (!HasCapacity(32UL))
            {
                return false;
            }
            _cursor = VulkanCapsuleProtocol.WriteCmdClearColorRect(_va, _cursor, x, y, width, height, colorBgra);
            return true;
        }

        /// <summary>Appends a 48-byte `VkCmdDrawGradientTriangle` packet if space permits.</summary>
        /// <param name="x0">First vertex X coordinate.</param>
        /// <param name="y0">First vertex Y coordinate.</param>
        /// <param name="color0Bgra">First vertex B8G8R8A8 color.</param>
        /// <param name="x1">Second vertex X coordinate.</param>
        /// <param name="y1">Second vertex Y coordinate.</param>
        /// <param name="color1Bgra">Second vertex B8G8R8A8 color.</param>
        /// <param name="x2">Third vertex X coordinate.</param>
        /// <param name="y2">Third vertex Y coordinate.</param>
        /// <param name="color2Bgra">Third vertex B8G8R8A8 color.</param>
        /// <returns>True when written within buffer capacity.</returns>
        public bool DrawGradientTriangle(
            int x0,
            int y0,
            uint color0Bgra,
            int x1,
            int y1,
            uint color1Bgra,
            int x2,
            int y2,
            uint color2Bgra)
        {
            if (!HasCapacity(48UL))
            {
                return false;
            }
            _cursor = VulkanCapsuleProtocol.WriteCmdDrawGradientTriangle(
                _va,
                _cursor,
                x0,
                y0,
                color0Bgra,
                x1,
                y1,
                color1Bgra,
                x2,
                y2,
                color2Bgra);
            return true;
        }

        /// <summary>Appends a 40-byte `VkCmdBlitImage` packet if space permits.</summary>
        /// <param name="srcImageId">Registered source image identifier.</param>
        /// <param name="alphaBlend">True for SrcOver alpha blending, false for opaque row copy.</param>
        /// <param name="srcX">Source region left X coordinate.</param>
        /// <param name="srcY">Source region top Y coordinate.</param>
        /// <param name="dstX">Destination region left X coordinate.</param>
        /// <param name="dstY">Destination region top Y coordinate.</param>
        /// <param name="width">Blit width in pixels.</param>
        /// <param name="height">Blit height in pixels.</param>
        /// <returns>True when written within buffer capacity.</returns>
        public bool BlitImage(
            uint srcImageId,
            bool alphaBlend,
            uint srcX,
            uint srcY,
            uint dstX,
            uint dstY,
            uint width,
            uint height)
        {
            if (!HasCapacity(40UL))
            {
                return false;
            }
            _cursor = VulkanCapsuleProtocol.WriteCmdBlitImage(
                _va,
                _cursor,
                srcImageId,
                alphaBlend ? VulkanCapsuleProtocol.VkBlendSrcOver : VulkanCapsuleProtocol.VkBlendOpaque,
                srcX,
                srcY,
                dstX,
                dstY,
                width,
                height);
            return true;
        }

        /// <summary>Appends a 40-byte `VkCmdBlitImage` packet using premultiplied alpha blending if space permits.</summary>
        /// <param name="srcImageId">Registered source image identifier.</param>
        /// <param name="srcX">Source region left X coordinate.</param>
        /// <param name="srcY">Source region top Y coordinate.</param>
        /// <param name="dstX">Destination region left X coordinate.</param>
        /// <param name="dstY">Destination region top Y coordinate.</param>
        /// <param name="width">Blit width in pixels.</param>
        /// <param name="height">Blit height in pixels.</param>
        /// <returns>True when written within buffer capacity.</returns>
        public bool BlitImagePremultiplied(
            uint srcImageId,
            uint srcX,
            uint srcY,
            uint dstX,
            uint dstY,
            uint width,
            uint height)
        {
            if (!HasCapacity(40UL))
            {
                return false;
            }
            _cursor = VulkanCapsuleProtocol.WriteCmdBlitImage(
                _va,
                _cursor,
                srcImageId,
                VulkanCapsuleProtocol.VkBlendPremultiplied,
                srcX,
                srcY,
                dstX,
                dstY,
                width,
                height);
            return true;
        }

        /// <summary>Appends a 24-byte `VkCmdSetScissor` packet if space permits.</summary>
        /// <param name="x">Scissor left X coordinate in pixels.</param>
        /// <param name="y">Scissor top Y coordinate in pixels.</param>
        /// <param name="width">Scissor width in pixels (0 resets to full target bounds).</param>
        /// <param name="height">Scissor height in pixels (0 resets to full target bounds).</param>
        /// <returns>True when written within buffer capacity.</returns>
        public bool SetScissor(uint x, uint y, uint width, uint height)
        {
            if (!HasCapacity(24UL))
            {
                return false;
            }
            _cursor = VulkanCapsuleProtocol.WriteCmdSetScissor(_va, _cursor, x, y, width, height);
            return true;
        }

        /// <summary>Appends a 24-byte `VkCmdPushScissor` packet intersecting the active scissor clip stack if space permits.</summary>
        /// <param name="x">Child scissor left X coordinate in pixels.</param>
        /// <param name="y">Child scissor top Y coordinate in pixels.</param>
        /// <param name="width">Child scissor width in pixels (0 creates an empty clip).</param>
        /// <param name="height">Child scissor height in pixels (0 creates an empty clip).</param>
        /// <returns>True when written within buffer capacity.</returns>
        public bool PushScissor(uint x, uint y, uint width, uint height)
        {
            if (!HasCapacity(24UL))
            {
                return false;
            }
            _cursor = VulkanCapsuleProtocol.WriteCmdPushScissor(_va, _cursor, x, y, width, height);
            return true;
        }

        /// <summary>Appends a 16-byte `VkCmdPopScissor` packet restoring the prior scissor clip rectangle if space permits.</summary>
        /// <returns>True when written within buffer capacity.</returns>
        public bool PopScissor()
        {
            if (!HasCapacity(16UL))
            {
                return false;
            }
            _cursor = VulkanCapsuleProtocol.WriteCmdPopScissor(_va, _cursor);
            return true;
        }

        /// <summary>Appends a 56-byte `VkCmdBlitImageScaled` packet for scaled and optionally tinted image blits if space permits.</summary>
        /// <param name="srcImageId">Registered BGRA8888 source image identifier.</param>
        /// <param name="blendMode">Blend mode (`VulkanCapsuleProtocol.VkBlend*`).</param>
        /// <param name="filterMode">Filter mode (`VulkanCapsuleProtocol.VkFilter*`).</param>
        /// <param name="srcX">Source rectangle left X coordinate.</param>
        /// <param name="srcY">Source rectangle top Y coordinate.</param>
        /// <param name="srcWidth">Source rectangle width in pixels.</param>
        /// <param name="srcHeight">Source rectangle height in pixels.</param>
        /// <param name="dstX">Signed destination rectangle left X coordinate.</param>
        /// <param name="dstY">Signed destination rectangle top Y coordinate.</param>
        /// <param name="dstWidth">Destination rectangle width in pixels.</param>
        /// <param name="dstHeight">Destination rectangle height in pixels.</param>
        /// <param name="tintBgra">Optional 32-bit B8G8R8A8 tint color (`0xFFFFFFFF` for untinted).</param>
        /// <returns>True when written within buffer capacity.</returns>
        public bool BlitImageScaled(
            uint srcImageId,
            uint blendMode,
            uint filterMode,
            uint srcX,
            uint srcY,
            uint srcWidth,
            uint srcHeight,
            int dstX,
            int dstY,
            uint dstWidth,
            uint dstHeight,
            uint tintBgra = 0xFFFFFFFFU)
        {
            if (!HasCapacity(56UL))
            {
                return false;
            }
            _cursor = VulkanCapsuleProtocol.WriteCmdBlitImageScaled(
                _va,
                _cursor,
                srcImageId,
                blendMode,
                filterMode,
                srcX,
                srcY,
                srcWidth,
                srcHeight,
                dstX,
                dstY,
                dstWidth,
                dstHeight,
                tintBgra);
            return true;
        }

        /// <summary>Appends a 40-byte `VkCmdDrawLine` packet for an anti-aliased round-cap line segment if space permits.</summary>
        /// <param name="x0">Start endpoint X coordinate.</param>
        /// <param name="y0">Start endpoint Y coordinate.</param>
        /// <param name="x1">End endpoint X coordinate.</param>
        /// <param name="y1">End endpoint Y coordinate.</param>
        /// <param name="thickness256">Stroke thickness in 1/256-pixel units (256 = 1 px).</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 stroke color including alpha.</param>
        /// <returns>True when written within buffer capacity.</returns>
        public bool DrawLine(int x0, int y0, int x1, int y1, uint thickness256, uint colorBgra)
        {
            if (!HasCapacity(40UL))
            {
                return false;
            }
            _cursor = VulkanCapsuleProtocol.WriteCmdDrawLine(_va, _cursor, x0, y0, x1, y1, thickness256, colorBgra);
            return true;
        }

        /// <summary>Appends a 48-byte `VkCmdDrawRoundedRect` packet if space permits.</summary>
        /// <param name="x">Rectangle left X coordinate in pixels.</param>
        /// <param name="y">Rectangle top Y coordinate in pixels.</param>
        /// <param name="width">Rectangle width in pixels.</param>
        /// <param name="height">Rectangle height in pixels.</param>
        /// <param name="radiusPx">Uniform corner radius in pixels.</param>
        /// <param name="borderPx">Inner border thickness in pixels (0 for fill only).</param>
        /// <param name="fillBgra">32-bit B8G8R8A8 interior fill color.</param>
        /// <param name="borderBgra">32-bit B8G8R8A8 border stroke color.</param>
        /// <param name="cornerFlags">Corner mask (0 = all corners, 1 = top only, 2 = bottom only).</param>
        /// <returns>True when written within buffer capacity.</returns>
        public bool DrawRoundedRect(
            int x,
            int y,
            uint width,
            uint height,
            uint radiusPx,
            uint borderPx,
            uint fillBgra,
            uint borderBgra,
            uint cornerFlags = 0U)
        {
            if (!HasCapacity(48UL))
            {
                return false;
            }
            _cursor = VulkanCapsuleProtocol.WriteCmdDrawRoundedRect(
                _va,
                _cursor,
                x,
                y,
                width,
                height,
                radiusPx,
                borderPx,
                fillBgra,
                borderBgra,
                cornerFlags);
            return true;
        }

        /// <summary>Appends a 48-byte `VkCmdDrawBoxShadow` packet if space permits.</summary>
        /// <param name="x">Casting box left X coordinate in pixels.</param>
        /// <param name="y">Casting box top Y coordinate in pixels.</param>
        /// <param name="width">Casting box width in pixels.</param>
        /// <param name="height">Casting box height in pixels.</param>
        /// <param name="radiusPx">Casting box corner radius in pixels.</param>
        /// <param name="blurPx">Soft exterior shadow blur radius in pixels.</param>
        /// <param name="spreadPx">Signed outward shadow spread in pixels.</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 shadow color including alpha.</param>
        /// <param name="offsetX">Horizontal shadow offset in pixels.</param>
        /// <param name="offsetY">Vertical shadow offset in pixels.</param>
        /// <returns>True when written within buffer capacity.</returns>
        public bool DrawBoxShadow(
            int x,
            int y,
            uint width,
            uint height,
            uint radiusPx,
            uint blurPx,
            int spreadPx,
            uint colorBgra,
            int offsetX = 0,
            int offsetY = 0)
        {
            if (!HasCapacity(48UL))
            {
                return false;
            }
            _cursor = VulkanCapsuleProtocol.WriteCmdDrawBoxShadow(
                _va,
                _cursor,
                x,
                y,
                width,
                height,
                radiusPx,
                blurPx,
                spreadPx,
                colorBgra,
                offsetX,
                offsetY);
            return true;
        }

        /// <summary>Appends a 48-byte `VkCmdDrawLinearGradientRect` packet if space permits.</summary>
        /// <param name="x">Rectangle left X coordinate in pixels.</param>
        /// <param name="y">Rectangle top Y coordinate in pixels.</param>
        /// <param name="width">Rectangle width in pixels.</param>
        /// <param name="height">Rectangle height in pixels.</param>
        /// <param name="startBgra">Start edge B8G8R8A8 color (top or left).</param>
        /// <param name="endBgra">End edge B8G8R8A8 color (bottom or right).</param>
        /// <param name="radiusPx">Optional corner radius in pixels (0 for sharp rectangle).</param>
        /// <param name="flags">Gradient orientation and blend flags (`VulkanCapsuleProtocol.VkGradFlag*`).</param>
        /// <returns>True when written within buffer capacity.</returns>
        public bool DrawLinearGradientRect(
            int x,
            int y,
            uint width,
            uint height,
            uint startBgra,
            uint endBgra,
            uint radiusPx = 0U,
            uint flags = 0U)
        {
            if (!HasCapacity(48UL))
            {
                return false;
            }
            _cursor = VulkanCapsuleProtocol.WriteCmdDrawLinearGradientRect(
                _va,
                _cursor,
                x,
                y,
                width,
                height,
                startBgra,
                endBgra,
                radiusPx,
                flags);
            return true;
        }

        /// <summary>Appends a 40-byte `VkCmdBlitAlphaMask` packet for an `R8_UNORM` glyph atlas or coverage mask if space permits.</summary>
        /// <param name="srcImageId">Registered `R8_UNORM` source image identifier.</param>
        /// <param name="tintBgra">32-bit B8G8R8A8 foreground tint color including alpha.</param>
        /// <param name="srcX">Source region left X coordinate.</param>
        /// <param name="srcY">Source region top Y coordinate.</param>
        /// <param name="dstX">Destination region left X coordinate.</param>
        /// <param name="dstY">Destination region top Y coordinate.</param>
        /// <param name="width">Blit width in pixels.</param>
        /// <param name="height">Blit height in pixels.</param>
        /// <returns>True when written within buffer capacity.</returns>
        public bool BlitAlphaMask(
            uint srcImageId,
            uint tintBgra,
            uint srcX,
            uint srcY,
            int dstX,
            int dstY,
            uint width,
            uint height)
        {
            if (!HasCapacity(40UL))
            {
                return false;
            }
            _cursor = VulkanCapsuleProtocol.WriteCmdBlitAlphaMask(
                _va,
                _cursor,
                srcImageId,
                tintBgra,
                srcX,
                srcY,
                dstX,
                dstY,
                width,
                height);
            return true;
        }

        /// <summary>Appends a 32-byte `VkCmdComputeXorPattern` packet if space permits.</summary>
        /// <param name="x">Region left X coordinate.</param>
        /// <param name="y">Region top Y coordinate.</param>
        /// <param name="width">Region width in pixels.</param>
        /// <param name="height">Region height in pixels.</param>
        /// <param name="seedMask">Deterministic 32-bit pattern bias.</param>
        /// <returns>True when written within buffer capacity.</returns>
        public bool ComputeXorPattern(uint x, uint y, uint width, uint height, uint seedMask)
        {
            if (!HasCapacity(32UL))
            {
                return false;
            }
            _cursor = VulkanCapsuleProtocol.WriteCmdComputeXorPattern(_va, _cursor, x, y, width, height, seedMask);
            return true;
        }

        /// <summary>Appends a 16-byte `VkCmdPipelineBarrier` packet if space permits.</summary>
        /// <param name="srcStageMask">Source pipeline stage bitmask.</param>
        /// <param name="dstStageMask">Destination pipeline stage bitmask.</param>
        /// <returns>True when written within buffer capacity.</returns>
        public bool PipelineBarrier(uint srcStageMask, uint dstStageMask)
        {
            if (!HasCapacity(16UL))
            {
                return false;
            }
            _cursor = VulkanCapsuleProtocol.WriteCmdPipelineBarrier(_va, _cursor, srcStageMask, dstStageMask);
            return true;
        }

        /// <summary>Appends a 16-byte `VkCmdEndRendering` packet if space permits.</summary>
        /// <param name="flags">Optional end-of-pass flags.</param>
        /// <returns>True when written within buffer capacity.</returns>
        public bool EndRendering(uint flags = 0U)
        {
            if (!HasCapacity(16UL))
            {
                return false;
            }
            _cursor = VulkanCapsuleProtocol.WriteCmdEndRendering(_va, _cursor, flags);
            return true;
        }

        /// <summary>Unregisters, unmaps, and revokes the command buffer VMO and releases its virtual address window.</summary>
        public void Dispose()
        {
            if (_commandBufferId != 0U && _gpuSession != null && _gpuSession.IsConnected)
            {
                _ = _gpuSession.Call(VulkanCapsuleProtocol.VkOpUnregisterCommandVmo, 0U, _commandBufferId);
            }
            _commandBufferId = 0U;
            _cursor = 0UL;
            if (_va != 0UL && _vmoHandle != 0UL)
            {
                _ = BasaltAbi.VmoUnmap(0UL, _vmoHandle, _va, 0UL, _byteLength);
                BasaltVaAllocator.Release(_va, _byteLength);
                _va = 0UL;
            }
            if (_vmoHandle != 0UL)
            {
                _ = BasaltAbi.CapRevoke(_vmoHandle, 1UL);
                _vmoHandle = 0UL;
            }
            _byteLength = 0UL;
        }

        /// <summary>Checks whether <paramref name="packetBytes"/> fits within the mapped command buffer VMO.</summary>
        /// <param name="packetBytes">Required packet byte length.</param>
        /// <returns>True when the buffer is live and has enough remaining space.</returns>
        private bool HasCapacity(ulong packetBytes)
            => _va != 0UL && _cursor <= _byteLength && packetBytes <= (_byteLength - _cursor);
    }
}
