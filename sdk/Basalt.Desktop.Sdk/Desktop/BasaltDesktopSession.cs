using System;
using Basalt.Sdk;
using Basalt.Sdk.Abi;
using Basalt.Sip.Common;

namespace Basalt.Desktop.Sdk
{
    /// <summary>Unprivileged `UI.COMP` desktop session client for graphical C#, F#, and G# applications.</summary>
    public sealed class BasaltDesktopSession : IDisposable
    {
        /// <summary>Underlying `UI.COMP` service session.</summary>
        private ServiceSession _session;

        /// <summary>True when disposing also disposes <see cref="_session"/>.</summary>
        private readonly bool _ownsSession;

        /// <summary>Client handle for the 4 KB SPSC event ring VMO subscribed with `UI.COMP`, or 0.</summary>
        private ulong _eventRingHandle;

        /// <summary>Allocated virtual address for the subscribed event ring VMO, or 0.</summary>
        private ulong _eventRingVa;

        /// <summary>Optional client-side channel endpoint signaled by `UI.COMP` when events arrive.</summary>
        private ulong _eventWakeEp;

        /// <summary>Initializes a new desktop session wrapper.</summary>
        /// <param name="session">Connected `UI.COMP` session.</param>
        /// <param name="ownsSession">True to dispose <paramref name="session"/> on teardown.</param>
        private BasaltDesktopSession(ServiceSession session, bool ownsSession)
        {
            _session = session;
            _ownsSession = ownsSession;
        }

        /// <summary>Gets the underlying `UI.COMP` <see cref="ServiceSession"/>.</summary>
        public ServiceSession Session => _session;

        /// <summary>Gets the waitable event-ring notification endpoint handle after <see cref="SubscribeEvents"/> succeeds, or 0.</summary>
        public ulong EventWaitHandle => _eventWakeEp;

        /// <summary>Connects to `UI.COMP` via <paramref name="directory"/> (requires `ui.window` capability).</summary>
        /// <param name="directory">Connected `SUP.DIR` service session.</param>
        /// <param name="desktop">Receives the connected <see cref="BasaltDesktopSession"/> on success, or null.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public static int Connect(ServiceSession directory, out BasaltDesktopSession desktop)
        {
            desktop = null;
            int st = ServiceSession.Connect(directory, ServiceTags.UiComp, out ServiceSession session);
            if (st != SipServiceProtocol.RpcOk)
            {
                return st;
            }
            desktop = new BasaltDesktopSession(session, ownsSession: true);
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Creates a positioned BGRA8888 client window and attaches a zero-copy server-allocated swapchain VMO.</summary>
        /// <param name="x">Initial desktop X coordinate.</param>
        /// <param name="y">Initial desktop Y coordinate.</param>
        /// <param name="width">Window width in pixels.</param>
        /// <param name="height">Window height in pixels.</param>
        /// <param name="zOrder">Initial Z-order layer.</param>
        /// <param name="window">Receives the created <see cref="BasaltWindow"/> on success, or null.</param>
        /// <param name="flags">Optional window flags (`VulkanCapsuleProtocol.WindowFlag*`).</param>
        /// <param name="title">Optional UTF-8 window title (up to 64 bytes).</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int CreateWindow(
            uint x,
            uint y,
            uint width,
            uint height,
            uint zOrder,
            out BasaltWindow window,
            uint flags = 0U,
            string title = null)
        {
            window = null;
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            if (!BasaltDesktopWire.TryComputeSwapchainLayout(width, height, out uint strideBytes, out ulong vmoBytes))
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            ulong va = BasaltVaAllocator.Allocate(vmoBytes, 65536UL);
            if (va == 0UL)
            {
                return SipServiceProtocol.RpcErrNoSpace;
            }

            uint titleUtf8Len = BasaltDesktopWire.StageTitleInRing(_session.RingAddress, title, out ulong title0, out ulong title1);
            RpcReply createReply = _session.Call(
                VulkanCapsuleProtocol.CompOpCreateWindow,
                flags,
                VulkanCapsuleProtocol.PackU32Pair(x, y),
                VulkanCapsuleProtocol.PackU32Pair(width, height),
                zOrder,
                titleUtf8Len,
                title0,
                title1);
            if (!createReply.IsOk)
            {
                BasaltVaAllocator.Release(va, vmoBytes);
                return createReply.Status;
            }
            uint winId = (uint)createReply.Res0;

            RpcReply attachReply = _session.Call(
                VulkanCapsuleProtocol.CompOpAttachSwapchainVmo,
                VulkanCapsuleProtocol.AttachFlagServerAlloc,
                winId,
                strideBytes,
                vmoBytes,
                VulkanCapsuleProtocol.PackU32Pair(width, height));
            if (!attachReply.IsOk)
            {
                _ = _session.Call(VulkanCapsuleProtocol.CompOpDestroyWindow, 0U, winId);
                BasaltVaAllocator.Release(va, vmoBytes);
                return attachReply.Status;
            }
            if (!SipServiceProtocol.RecvHandleBlocking(_session.Endpoint, out ulong clientGrant))
            {
                _ = _session.Call(VulkanCapsuleProtocol.CompOpDestroyWindow, 0U, winId);
                BasaltVaAllocator.Release(va, vmoBytes);
                return SipServiceProtocol.RpcErrPeerClosed;
            }
            if (BasaltAbi.VmoMap(0UL, clientGrant, va, 0UL, vmoBytes, MapProt.ReadWrite, out ulong mappedVa) != BasaltStatus.Ok)
            {
                _ = _session.Call(VulkanCapsuleProtocol.CompOpDestroyWindow, 0U, winId);
                _ = BasaltAbi.CapRevoke(clientGrant, 1UL);
                BasaltVaAllocator.Release(va, vmoBytes);
                return SipServiceProtocol.RpcErrNoSpace;
            }

            window = new BasaltWindow(_session, winId, width, height, strideBytes, clientGrant, mappedVa, vmoBytes);
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Creates a positioned window backed by an externally managed <see cref="VmoBuffer"/> (for example, a `GPU.VK` render target).</summary>
        /// <param name="x">Initial desktop X coordinate.</param>
        /// <param name="y">Initial desktop Y coordinate.</param>
        /// <param name="width">Window width in pixels.</param>
        /// <param name="height">Window height in pixels.</param>
        /// <param name="strideBytes">Row stride in bytes.</param>
        /// <param name="zOrder">Initial Z-order layer.</param>
        /// <param name="surfaceVmo">Caller-owned BGRA8888 swapchain VMO.</param>
        /// <param name="window">Receives the created <see cref="BasaltWindow"/> on success, or null.</param>
        /// <param name="flags">Optional window flags.</param>
        /// <param name="title">Optional UTF-8 window title (up to 64 bytes).</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int CreateExternalWindow(
            uint x,
            uint y,
            uint width,
            uint height,
            uint strideBytes,
            uint zOrder,
            VmoBuffer surfaceVmo,
            out BasaltWindow window,
            uint flags = 0U,
            string title = null)
        {
            window = null;
            if (_session == null || !_session.IsConnected || surfaceVmo == null)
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

            uint titleUtf8Len = BasaltDesktopWire.StageTitleInRing(_session.RingAddress, title, out ulong title0, out ulong title1);
            RpcReply createReply = _session.Call(
                VulkanCapsuleProtocol.CompOpCreateWindow,
                flags,
                VulkanCapsuleProtocol.PackU32Pair(x, y),
                VulkanCapsuleProtocol.PackU32Pair(width, height),
                zOrder,
                titleUtf8Len,
                title0,
                title1);
            if (!createReply.IsOk)
            {
                return createReply.Status;
            }
            uint winId = (uint)createReply.Res0;

            var created = new BasaltWindow(_session, winId, width, height, strideBytes, surfaceHandle: 0UL, surfaceVa: 0UL, surfaceBytes: 0UL);
            int attachSt = created.AttachExternalSwapchain(surfaceVmo, width, height, strideBytes);
            if (attachSt != SipServiceProtocol.RpcOk)
            {
                created.Dispose();
                return attachSt;
            }
            window = created;
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Subscribes a server-allocated 4 KB SPSC client event ring and wake channel with `UI.COMP` for tickless <see cref="WaitEvent"/> delivery.</summary>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int SubscribeEvents()
        {
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            if (_eventRingVa != 0UL && _eventWakeEp != 0UL)
            {
                return SipServiceProtocol.RpcOk;
            }

            ulong va = BasaltVaAllocator.Allocate(4096UL);
            if (va == 0UL)
            {
                return SipServiceProtocol.RpcErrNoSpace;
            }

            RpcReply reply = _session.Call(
                VulkanCapsuleProtocol.CompOpSubscribeEvents,
                VulkanCapsuleProtocol.AttachFlagServerAlloc);
            if (!reply.IsOk)
            {
                BasaltVaAllocator.Release(va, 4096UL);
                return reply.Status;
            }

            if (!SipServiceProtocol.RecvHandleBlocking(_session.Endpoint, out ulong clientRingGrant))
            {
                BasaltVaAllocator.Release(va, 4096UL);
                return SipServiceProtocol.RpcErrPeerClosed;
            }
            if (!SipServiceProtocol.RecvHandleBlocking(_session.Endpoint, out ulong cliEp))
            {
                _ = BasaltAbi.CapRevoke(clientRingGrant, 1UL);
                BasaltVaAllocator.Release(va, 4096UL);
                return SipServiceProtocol.RpcErrPeerClosed;
            }
            if (BasaltAbi.VmoMap(0UL, clientRingGrant, va, 0UL, 4096UL, MapProt.ReadWrite, out ulong mappedVa) != BasaltStatus.Ok)
            {
                _ = BasaltAbi.CapRevoke(cliEp, 0UL);
                _ = BasaltAbi.CapRevoke(clientRingGrant, 1UL);
                BasaltVaAllocator.Release(va, 4096UL);
                return SipServiceProtocol.RpcErrNoSpace;
            }

            _eventRingHandle = clientRingGrant;
            _eventRingVa = mappedVa;
            _eventWakeEp = cliEp;
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Pops the next pending window or input event without blocking.</summary>
        /// <param name="ev">Receives the next event, or a default empty event when none is queued.</param>
        /// <returns>True when an event was dequeued.</returns>
        public bool PollEvent(out BasaltWindowEvent ev)
        {
            ev = default;
            if (_eventRingVa != 0UL)
            {
                if (VulkanCapsuleProtocol.TryPopEvent(
                    _eventRingVa,
                    out uint winId,
                    out uint kind,
                    out uint p0,
                    out uint p1,
                    out uint p2,
                    out uint p3,
                    out ulong ts))
                {
                    ev = new BasaltWindowEvent(winId, kind, p0, p1, p2, p3, ts);
                    if (ev.Kind == VulkanCapsuleProtocol.CompEventPing)
                    {
                        _ = SendPong(ev.WindowId, ev.PingNonce);
                    }
                    return true;
                }
                return false;
            }
            if (_session == null || !_session.IsConnected)
            {
                return false;
            }
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.CompOpPollEvent);
            if (!reply.IsOk)
            {
                return false;
            }
            ev = BasaltWindowEvent.FromRpcReply(reply);
            if (ev.HasEvent && ev.Kind == VulkanCapsuleProtocol.CompEventPing)
            {
                _ = SendPong(ev.WindowId, ev.PingNonce);
            }
            return ev.HasEvent;
        }

        /// <summary>Blocks ticklessly via `WaitSetWait` until a compositor event arrives or <paramref name="deadlineTicks"/> expires without resetting finite deadlines on spurious wakeups.</summary>
        /// <param name="ev">Receives the next event on success.</param>
        /// <param name="deadlineTicks">Relative TSC timeout in cycles (`0` polls once without blocking), or <see cref="BasaltAbi.NoDeadline"/> to wait indefinitely.</param>
        /// <returns>Signed status code (`RpcOk` with event, `BasaltStatus.TimedOut` on timeout, or negative error code).</returns>
        public int WaitEvent(out BasaltWindowEvent ev, ulong deadlineTicks = BasaltAbi.NoDeadline)
        {
            ev = default;
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrPeerClosed;
            }
            if (_eventWakeEp == 0UL)
            {
                int subSt = SubscribeEvents();
                if (subSt != SipServiceProtocol.RpcOk)
                {
                    return subSt;
                }
            }

            bool isInfinite = deadlineTicks == BasaltAbi.NoDeadline;
            bool isPollOnly = deadlineTicks == 0UL;
            ulong absDeadline = isInfinite || isPollOnly
                ? 0UL
                : BasaltDesktopWire.ComputeAbsoluteDeadline(BasaltAbi.ReadTsc(), deadlineTicks);

            while (true)
            {
                if (PollEvent(out ev))
                {
                    return SipServiceProtocol.RpcOk;
                }
                ulong waitSlice;
                if (isInfinite)
                {
                    waitSlice = BasaltAbi.NoDeadline;
                }
                else if (isPollOnly)
                {
                    waitSlice = 0UL;
                }
                else
                {
                    waitSlice = BasaltDesktopWire.ComputeRemainingWaitTicks(BasaltAbi.ReadTsc(), absDeadline);
                    if (waitSlice == 0UL)
                    {
                        return (int)BasaltStatus.TimedOut;
                    }
                }

                BasaltStatus wSt = BasaltAbi.WaitSetWait(0UL, _eventWakeEp, 1UL, WaitMode.Any, waitSlice, out _);
                if (PollEvent(out ev))
                {
                    return SipServiceProtocol.RpcOk;
                }
                if (isPollOnly || wSt == BasaltStatus.TimedOut)
                {
                    return (int)BasaltStatus.TimedOut;
                }
                if (wSt == BasaltStatus.PeerClosed)
                {
                    return SipServiceProtocol.RpcErrPeerClosed;
                }
                if (wSt != BasaltStatus.Ok)
                {
                    return (int)wSt;
                }
            }
        }

        /// <summary>Queries active desktop width, height, HiDPI scale factor, cursor coordinates, and focused window identifier.</summary>
        /// <param name="geometry">Receives the decoded desktop geometry snapshot.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int QueryDesktopGeometry(out BasaltDesktopGeometry geometry)
        {
            geometry = default;
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.CompOpQueryDesktopGeometry);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            geometry = BasaltDesktopGeometry.FromRpcReply(reply);
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Queries active display dimensions, refresh rate, enabled display count, UI scale, and present timing from `UI.COMP`.</summary>
        /// <param name="info">Receives the decoded display descriptor.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int QueryDisplayInfo(out BasaltDisplayInfo info)
        {
            info = default;
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.CompOpQueryDisplayInfo);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            info = BasaltDisplayInfo.FromRpcReply(reply);
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Queries compositor window count, composited frame count, last frame digest, GPU reconnects, and backend kind.</summary>
        /// <param name="stats">Receives the compositor telemetry snapshot.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int QueryStats(out BasaltDesktopStats stats)
        {
            stats = default;
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.CompOpQueryStats);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            stats = BasaltDesktopStats.FromRpcReply(reply);
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Queries compositor frame pacing and partial-damage telemetry via `CompOpQueryPacingStats`.</summary>
        /// <param name="pacing">Receives the decoded pacing telemetry snapshot.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int QueryPacingStats(out BasaltDesktopPacingStats pacing)
        {
            pacing = default;
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.CompOpQueryPacingStats);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            pacing = BasaltDesktopPacingStats.FromRpcReply(reply);
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Queries the active linked workspace identifier, count, focused window, and inline ASCII name.</summary>
        /// <param name="activeWorkspace">Receives the zero-based active workspace index.</param>
        /// <param name="workspaceCount">Receives the total count of active workspaces.</param>
        /// <param name="focusedWinId">Receives the focused window identifier on the active workspace.</param>
        /// <param name="name0">Receives bytes 0..7 of the active workspace ASCII name.</param>
        /// <param name="name1">Receives bytes 8..15 of the active workspace ASCII name.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int QueryWorkspace(out uint activeWorkspace, out uint workspaceCount, out uint focusedWinId, out ulong name0, out ulong name1)
        {
            activeWorkspace = 0U;
            workspaceCount = 0U;
            focusedWinId = 0U;
            name0 = 0UL;
            name1 = 0UL;
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.CompOpManageWorkspace, VulkanCapsuleProtocol.WorkspaceOpQuery);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            activeWorkspace = VulkanCapsuleProtocol.UnpackLowU32(reply.Res0);
            workspaceCount = VulkanCapsuleProtocol.UnpackHighU32(reply.Res0);
            focusedWinId = (uint)reply.Res1;
            name0 = reply.Res2;
            name1 = reply.Res3;
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Queries the active compositor software display dimming brightness (`10..100`).</summary>
        /// <param name="percent">Receives the active brightness percentage.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int QueryBrightness(out uint percent)
        {
            percent = 100U;
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.CompOpSetBrightness, 1U);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            percent = (uint)reply.Res0;
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Presents any pending desktop or chrome damage accumulated in `UI.COMP`.</summary>
        /// <param name="presentFlags">Optional `VulkanCapsuleProtocol.PresentFlag*` flags.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int PresentDesktop(uint presentFlags = 0U)
        {
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            return _session.Call(VulkanCapsuleProtocol.CompOpPresentDesktop, presentFlags).Status;
        }

        /// <summary>Echoes a liveness pong reply for an owned window <paramref name="windowId"/>.</summary>
        /// <param name="windowId">One-based target window identifier.</param>
        /// <param name="nonce">Ping nonce being echoed.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int SendPong(uint windowId, uint nonce)
        {
            if (_session == null || !_session.IsConnected || windowId == 0U)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            return _session.Call(VulkanCapsuleProtocol.CompOpPingClient, 1U, windowId, nonce).Status;
        }

        /// <summary>Closes the subscribed event ring, wake endpoint, and owned `UI.COMP` session.</summary>
        public void Dispose()
        {
            if (_eventWakeEp != 0UL)
            {
                _ = BasaltAbi.CapRevoke(_eventWakeEp, 0UL);
                _eventWakeEp = 0UL;
            }
            if (_eventRingVa != 0UL && _eventRingHandle != 0UL)
            {
                _ = BasaltAbi.VmoUnmap(0UL, _eventRingHandle, _eventRingVa, 0UL, 4096UL);
                BasaltVaAllocator.Release(_eventRingVa, 4096UL);
                _eventRingVa = 0UL;
            }
            if (_eventRingHandle != 0UL)
            {
                _ = BasaltAbi.CapRevoke(_eventRingHandle, 1UL);
                _eventRingHandle = 0UL;
            }
            if (_ownsSession && _session != null)
            {
                _session.Dispose();
            }
            _session = null;
        }
    }
}
