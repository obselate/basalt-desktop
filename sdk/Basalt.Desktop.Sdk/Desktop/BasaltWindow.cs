using System;
using Basalt.Sdk;
using Basalt.Sdk.Abi;
using Basalt.Sip.Common;

namespace Basalt.Desktop.Sdk
{
    /// <summary>Represents one BGRA8888 client window backed by a zero-copy swapchain VMO attached to `UI.COMP`.</summary>
    public sealed class BasaltWindow : IDisposable
    {
        /// <summary>Underlying `UI.COMP` service session.</summary>
        private readonly ServiceSession _compSession;

        /// <summary>Compositor-assigned window handle identifier.</summary>
        private uint _windowId;

        /// <summary>Owned swapchain VMO handle mapped read-write in the client task, or 0 when external or released.</summary>
        private ulong _surfaceHandle;

        /// <summary>Mapped virtual address allocated from <see cref="BasaltVaAllocator"/> when owned, or 0.</summary>
        private ulong _surfaceVa;

        /// <summary>Page-aligned byte length of the owned swapchain VMO, or 0.</summary>
        private ulong _surfaceBytes;

        /// <summary>Active window client width in pixels.</summary>
        private uint _width;

        /// <summary>Active window client height in pixels.</summary>
        private uint _height;

        /// <summary>Active swapchain row stride in bytes.</summary>
        private uint _strideBytes;

        /// <summary>Initializes a created compositor window.</summary>
        /// <param name="compSession">Connected `UI.COMP` session.</param>
        /// <param name="windowId">Assigned window identifier.</param>
        /// <param name="width">Window client width in pixels.</param>
        /// <param name="height">Window client height in pixels.</param>
        /// <param name="strideBytes">Row stride in bytes.</param>
        /// <param name="surfaceHandle">Owned swapchain VMO handle, or 0 for an externally managed swapchain.</param>
        /// <param name="surfaceVa">Allocated virtual base address when owned, or 0.</param>
        /// <param name="surfaceBytes">Page-aligned byte length of the owned swapchain VMO, or 0.</param>
        internal BasaltWindow(
            ServiceSession compSession,
            uint windowId,
            uint width,
            uint height,
            uint strideBytes,
            ulong surfaceHandle,
            ulong surfaceVa,
            ulong surfaceBytes)
        {
            _compSession = compSession;
            _windowId = windowId;
            _width = width;
            _height = height;
            _strideBytes = strideBytes;
            _surfaceHandle = surfaceHandle;
            _surfaceVa = surfaceVa;
            _surfaceBytes = surfaceBytes;
        }

        /// <summary>Gets the compositor-assigned window identifier, or 0 when destroyed.</summary>
        public uint WindowId => _windowId;

        /// <summary>Gets the window pixel width.</summary>
        public uint Width => _width;

        /// <summary>Gets the window pixel height.</summary>
        public uint Height => _height;

        /// <summary>Gets the swapchain row stride in bytes.</summary>
        public uint StrideBytes => _strideBytes;

        /// <summary>Gets the mapped Ring-3 virtual base address of the owned BGRA8888 pixel buffer, or 0 if external or destroyed.</summary>
        public ulong PixelBufferAddress => _surfaceVa;

        /// <summary>Fills the entire owned BGRA8888 surface with solid <paramref name="bgraColor"/>.</summary>
        /// <param name="bgraColor">Packed `0xAARRGGBB` pixel color.</param>
        public void FillSolid(uint bgraColor)
        {
            ulong addr = _surfaceVa;
            if (addr == 0UL || _width == 0U || _height == 0U)
            {
                return;
            }
            if (_strideBytes == (_width * 4U))
            {
                BasaltAbi.FillU32(addr, bgraColor, (ulong)_width * (ulong)_height);
            }
            else
            {
                for (uint row = 0U; row < _height; row++)
                {
                    BasaltAbi.FillU32(addr + ((ulong)row * (ulong)_strideBytes), bgraColor, (ulong)_width);
                }
            }
            BasaltAbi.MemoryFence();
        }

        /// <summary>Fills a clamped rectangle inside the owned BGRA8888 surface with <paramref name="bgraColor"/>.</summary>
        /// <param name="x">Left pixel X coordinate.</param>
        /// <param name="y">Top pixel Y coordinate.</param>
        /// <param name="w">Rectangle width in pixels.</param>
        /// <param name="h">Rectangle height in pixels.</param>
        /// <param name="bgraColor">Packed `0xAARRGGBB` pixel color.</param>
        public void FillRect(uint x, uint y, uint w, uint h, uint bgraColor)
        {
            ulong addr = _surfaceVa;
            if (addr == 0UL || !BasaltDesktopWire.TryClampRect(_width, _height, x, y, w, h, out uint endX, out uint endY))
            {
                return;
            }
            ulong fillPixels = (ulong)(endX - x);
            ulong xOff = (ulong)x * 4UL;
            for (uint row = y; row < endY; row++)
            {
                ulong rowBase = addr + ((ulong)row * (ulong)_strideBytes) + xOff;
                BasaltAbi.FillU32(rowBase, bgraColor, fillPixels);
            }
            BasaltAbi.MemoryFence();
        }

        /// <summary>Presents the full swapchain surface to `UI.COMP` for compositing and scanout.</summary>
        /// <param name="presentFlags">Optional `VulkanCapsuleProtocol.PresentFlag*` flags (defaults to `PresentFlagSkipHash`).</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int Present(uint presentFlags = VulkanCapsuleProtocol.PresentFlagSkipHash)
        {
            if (_windowId == 0U || _compSession == null || !_compSession.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            BasaltAbi.MemoryFence();
            return _compSession.Call(VulkanCapsuleProtocol.CompOpPresentWindow, presentFlags, _windowId, 0UL, 0UL).Status;
        }

        /// <summary>Presents a partial dirty rectangle of the swapchain surface to `UI.COMP` for damage-tracked compositing.</summary>
        /// <param name="x">Window-local dirty left X coordinate.</param>
        /// <param name="y">Window-local dirty top Y coordinate.</param>
        /// <param name="w">Dirty width in pixels.</param>
        /// <param name="h">Dirty height in pixels.</param>
        /// <param name="presentFlags">Optional `VulkanCapsuleProtocol.PresentFlag*` flags (defaults to `PresentFlagSkipHash`).</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int Present(uint x, uint y, uint w, uint h, uint presentFlags = VulkanCapsuleProtocol.PresentFlagSkipHash)
        {
            if (_windowId == 0U || _compSession == null || !_compSession.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            if (!BasaltDesktopWire.TryClampRect(_width, _height, x, y, w, h, out uint endX, out uint endY))
            {
                return SipServiceProtocol.RpcOk;
            }
            BasaltAbi.MemoryFence();
            ulong dirtyXy = VulkanCapsuleProtocol.PackU32Pair(x, y);
            ulong dirtyWh = VulkanCapsuleProtocol.PackU32Pair(endX - x, endY - y);
            return _compSession.Call(VulkanCapsuleProtocol.CompOpPresentWindow, presentFlags, _windowId, dirtyXy, dirtyWh).Status;
        }

        /// <summary>Moves the window to desktop coordinates (<paramref name="x"/>, <paramref name="y"/>).</summary>
        /// <param name="x">Non-negative target desktop X coordinate.</param>
        /// <param name="y">Non-negative target desktop Y coordinate.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int Move(int x, int y)
        {
            if (_windowId == 0U || _compSession == null || !_compSession.IsConnected || x < 0 || y < 0)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            ulong packedXy = VulkanCapsuleProtocol.PackU32Pair((uint)x, (uint)y);
            return _compSession.Call(VulkanCapsuleProtocol.CompOpMoveWindow, 0U, _windowId, packedXy).Status;
        }

        /// <summary>Reallocates the owned swapchain surface for (<paramref name="width"/>, <paramref name="height"/>) without heap allocations and clears stale mappings if post-attach handoff fails.</summary>
        /// <param name="width">New window client width in pixels.</param>
        /// <param name="height">New window client height in pixels.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int Resize(uint width, uint height)
        {
            if (_windowId == 0U || _compSession == null || !_compSession.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            if (!BasaltDesktopWire.TryComputeSwapchainLayout(width, height, out uint strideBytes, out ulong vmoBytes))
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            ulong newVa = BasaltVaAllocator.Allocate(vmoBytes, 65536UL);
            if (newVa == 0UL)
            {
                return SipServiceProtocol.RpcErrNoSpace;
            }

            RpcReply attachReply = _compSession.Call(
                VulkanCapsuleProtocol.CompOpAttachSwapchainVmo,
                VulkanCapsuleProtocol.AttachFlagServerAlloc,
                _windowId,
                strideBytes,
                vmoBytes,
                VulkanCapsuleProtocol.PackU32Pair(width, height));
            if (!attachReply.IsOk)
            {
                BasaltVaAllocator.Release(newVa, vmoBytes);
                return attachReply.Status;
            }

            ReleaseOwnedSurface();
            _width = 0U;
            _height = 0U;
            _strideBytes = 0U;

            if (!SipServiceProtocol.RecvHandleBlocking(_compSession.Endpoint, out ulong clientGrant))
            {
                BasaltVaAllocator.Release(newVa, vmoBytes);
                return SipServiceProtocol.RpcErrPeerClosed;
            }
            if (BasaltAbi.VmoMap(0UL, clientGrant, newVa, 0UL, vmoBytes, MapProt.ReadWrite, out ulong mappedVa) != BasaltStatus.Ok)
            {
                _ = BasaltAbi.CapRevoke(clientGrant, 1UL);
                BasaltVaAllocator.Release(newVa, vmoBytes);
                return SipServiceProtocol.RpcErrNoSpace;
            }

            _surfaceHandle = clientGrant;
            _surfaceVa = mappedVa;
            _surfaceBytes = vmoBytes;
            _width = width;
            _height = height;
            _strideBytes = strideBytes;
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Attaches an externally managed swapchain <see cref="VmoBuffer"/> (such as a `GPU.VK` render target) zero-copy to this window.</summary>
        /// <param name="surfaceVmo">Caller-owned VMO containing BGRA8888 pixels.</param>
        /// <param name="width">Surface width in pixels.</param>
        /// <param name="height">Surface height in pixels.</param>
        /// <param name="strideBytes">Row stride in bytes (4-byte aligned, at least `width * 4`).</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int AttachExternalSwapchain(VmoBuffer surfaceVmo, uint width, uint height, uint strideBytes)
        {
            if (_windowId == 0U || _compSession == null || !_compSession.IsConnected || surfaceVmo == null)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            if (width == 0U || height == 0U || width > BasaltDesktopWire.MaxWindowWidth || height > BasaltDesktopWire.MaxWindowHeight)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            if ((strideBytes & 3U) != 0U || strideBytes < (width * 4U) || ((ulong)strideBytes * (ulong)height) > surfaceVmo.ByteLength)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            int st = AttachSurfaceInternal(surfaceVmo, width, height, strideBytes);
            if (st == SipServiceProtocol.RpcOk)
            {
                ReleaseOwnedSurface();
                _width = width;
                _height = height;
                _strideBytes = strideBytes;
            }
            return st;
        }

        /// <summary>Requests compositor keyboard and Z-order focus for this window.</summary>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int Focus()
        {
            if (_windowId == 0U || _compSession == null || !_compSession.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            return _compSession.Call(VulkanCapsuleProtocol.CompOpFocusWindow, 0U, _windowId).Status;
        }

        /// <summary>Updates the UTF-8 title (up to 64 bytes) displayed in this window's compositor title bar.</summary>
        /// <param name="title">UTF-8 title string.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int SetTitle(string title)
        {
            if (_windowId == 0U || _compSession == null || !_compSession.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            uint utf8Len = BasaltDesktopWire.StageTitleInRing(_compSession.RingAddress, title, out ulong title0, out ulong title1);
            return _compSession.Call(
                VulkanCapsuleProtocol.CompOpSetWindowTitle,
                utf8Len,
                _windowId,
                title0,
                title1).Status;
        }

        /// <summary>Applies a Desktop GUI v1 window state transition action to this window.</summary>
        /// <param name="action">Action constant (`VulkanCapsuleProtocol.WindowAction*`).</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int SetWindowState(uint action)
        {
            if (_windowId == 0U || _compSession == null || !_compSession.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            return _compSession.Call(VulkanCapsuleProtocol.CompOpSetWindowState, 0U, _windowId, action).Status;
        }

        /// <summary>Maximizes this window to fill its active display.</summary>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int Maximize() => SetWindowState(VulkanCapsuleProtocol.WindowActionMaximize);

        /// <summary>Minimizes this window while preserving its Always on top flag and switcher pin.</summary>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int Minimize() => SetWindowState(VulkanCapsuleProtocol.WindowActionMinimize);

        /// <summary>Restores this window one placement step backward.</summary>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int RestoreStep() => SetWindowState(VulkanCapsuleProtocol.WindowActionRestoreStep);

        /// <summary>Snaps this window to a Flush split half or quadrant without moving other windows.</summary>
        /// <param name="snapAction">Snap action constant (`VulkanCapsuleProtocol.WindowActionSnap*`).</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int Snap(uint snapAction) => SetWindowState(snapAction);

        /// <summary>Toggles the Always on top layer flag for this window.</summary>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int ToggleAlwaysOnTop() => SetWindowState(VulkanCapsuleProtocol.WindowActionToggleAlwaysOnTop);

        /// <summary>Enters or exits borderless fullscreen presentation for this window.</summary>
        /// <param name="enabled">True to enter fullscreen, false to exit back to the previous state.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int SetFullscreen(bool enabled)
            => SetWindowState(enabled ? VulkanCapsuleProtocol.WindowActionFullscreen : VulkanCapsuleProtocol.WindowActionExitFullscreen);

        /// <summary>Enables or releases relative pointer capture on this window while focused.</summary>
        /// <param name="enabled">True to capture relative pointer motion, false to release.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int SetPointerCapture(bool enabled)
        {
            if (_windowId == 0U || _compSession == null || !_compSession.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            return _compSession.Call(VulkanCapsuleProtocol.CompOpSetPointerCapture, 0U, _windowId, enabled ? 1UL : 0UL).Status;
        }

        /// <summary>Associates this window with an optional parent window, application grouping tag, and modal blocking behavior.</summary>
        /// <param name="parentWindowId">Owning parent window identifier, or 0 to clear.</param>
        /// <param name="appGroupTag">Application grouping tag.</param>
        /// <param name="isModal">True when this window blocks and dims its owning parent window.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int SetRelation(uint parentWindowId, ulong appGroupTag, bool isModal = false)
        {
            if (_windowId == 0U || _compSession == null || !_compSession.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            ulong packedParent = (ulong)parentWindowId | (isModal ? (1UL << 32) : 0UL);
            return _compSession.Call(
                VulkanCapsuleProtocol.CompOpSetWindowRelation,
                VulkanCapsuleProtocol.WindowRelationOpSet,
                _windowId,
                packedParent,
                appGroupTag).Status;
        }

        /// <summary>Declares the interactive application control rectangle inside a shared title bar.</summary>
        /// <param name="x">Window-relative left X offset inside the title bar.</param>
        /// <param name="y">Window-relative top Y offset inside the title bar.</param>
        /// <param name="width">Interactive control width in pixels.</param>
        /// <param name="height">Interactive control height in pixels.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int SetSharedTitleBarRegion(ushort x, ushort y, ushort width, ushort height)
        {
            if (_windowId == 0U || _compSession == null || !_compSession.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            ulong packedRect = (ulong)x | ((ulong)y << 16) | ((ulong)width << 32) | ((ulong)height << 48);
            return _compSession.Call(
                VulkanCapsuleProtocol.CompOpSetWindowRelation,
                VulkanCapsuleProtocol.WindowRelationOpSharedRect,
                _windowId,
                packedRect).Status;
        }

        /// <summary>Signals or clears a background attention request without stealing keyboard focus.</summary>
        /// <param name="active">True to mark attention active, false to clear.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int RequestAttention(bool active = true)
        {
            if (_windowId == 0U || _compSession == null || !_compSession.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            return _compSession.Call(
                VulkanCapsuleProtocol.CompOpSetWindowRelation,
                VulkanCapsuleProtocol.WindowRelationOpAttention,
                _windowId,
                active ? 1UL : 0UL).Status;
        }

        /// <summary>Destroys the window on `UI.COMP`, unmaps any owned swapchain VMO, and releases virtual address space.</summary>
        public void Dispose()
        {
            if (_windowId != 0U && _compSession != null && _compSession.IsConnected)
            {
                _ = _compSession.Call(VulkanCapsuleProtocol.CompOpDestroyWindow, 0U, _windowId);
            }
            _windowId = 0U;
            _width = 0U;
            _height = 0U;
            _strideBytes = 0U;
            ReleaseOwnedSurface();
        }

        /// <summary>Grants a read-only re-grantable handle from <paramref name="surfaceVmo"/> and attaches it to `UI.COMP`.</summary>
        /// <param name="surfaceVmo">Swapchain VMO buffer to grant.</param>
        /// <param name="width">Window width in pixels.</param>
        /// <param name="height">Window height in pixels.</param>
        /// <param name="strideBytes">Row stride in bytes.</param>
        /// <returns>Signed RPC status code.</returns>
        private int AttachSurfaceInternal(VmoBuffer surfaceVmo, uint width, uint height, uint strideBytes)
        {
            if (surfaceVmo.Grant(BasaltDesktopWire.SwapchainGrantRights, out ulong grant) != BasaltStatus.Ok)
            {
                return SipServiceProtocol.RpcErrDenied;
            }
            if (!_compSession.SendHandle(grant))
            {
                _ = BasaltAbi.CapRevoke(grant, 1UL);
                return SipServiceProtocol.RpcErrPeerClosed;
            }
            return _compSession.Call(
                VulkanCapsuleProtocol.CompOpAttachSwapchainVmo,
                0U,
                _windowId,
                strideBytes,
                surfaceVmo.ByteLength,
                VulkanCapsuleProtocol.PackU32Pair(width, height)).Status;
        }

        /// <summary>Unmaps and revokes any locally owned swapchain VMO and returns its virtual address window to <see cref="BasaltVaAllocator"/>.</summary>
        private void ReleaseOwnedSurface()
        {
            if (_surfaceVa != 0UL && _surfaceHandle != 0UL)
            {
                _ = BasaltAbi.VmoUnmap(0UL, _surfaceHandle, _surfaceVa, 0UL, _surfaceBytes);
                BasaltVaAllocator.Release(_surfaceVa, _surfaceBytes);
                _surfaceVa = 0UL;
            }
            if (_surfaceHandle != 0UL)
            {
                _ = BasaltAbi.CapRevoke(_surfaceHandle, 1UL);
                _surfaceHandle = 0UL;
            }
            _surfaceBytes = 0UL;
        }
    }
}
