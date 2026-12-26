using System;
using Basalt.Sdk;
using Basalt.Sdk.Abi;
using Basalt.Sip.Common;

namespace Basalt.Desktop.Sdk
{
    /// <summary>Privileged `UI.COMP` shell and window-manager control client requiring `ui.window` and `sys.shell` capabilities.</summary>
    public sealed class BasaltShellControlSession : IDisposable
    {
        /// <summary>Underlying `UI.COMP` service session.</summary>
        private ServiceSession _session;

        /// <summary>True when disposing also disposes <see cref="_session"/>.</summary>
        private readonly bool _ownsSession;

        /// <summary>Initializes a privileged shell control session wrapper.</summary>
        /// <param name="session">Connected `UI.COMP` service session.</param>
        /// <param name="ownsSession">True to dispose <paramref name="session"/> on teardown.</param>
        private BasaltShellControlSession(ServiceSession session, bool ownsSession)
        {
            _session = session;
            _ownsSession = ownsSession;
        }

        /// <summary>Gets the underlying `UI.COMP` <see cref="ServiceSession"/>.</summary>
        public ServiceSession Session => _session;

        /// <summary>Connects a standalone privileged shell control session to `UI.COMP` via <paramref name="directory"/>.</summary>
        /// <param name="directory">Connected `SUP.DIR` service session.</param>
        /// <param name="control">Receives the connected <see cref="BasaltShellControlSession"/> on success, or null.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public static int Connect(ServiceSession directory, out BasaltShellControlSession control)
        {
            control = null;
            int st = ServiceSession.Connect(directory, ServiceTags.UiComp, out ServiceSession session);
            if (st != SipServiceProtocol.RpcOk)
            {
                return st;
            }
            control = new BasaltShellControlSession(session, ownsSession: true);
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Attaches a non-owning privileged shell control view to an existing <see cref="BasaltDesktopSession"/>.</summary>
        /// <param name="desktop">Connected <see cref="BasaltDesktopSession"/> whose underlying `UI.COMP` session is reused.</param>
        /// <returns>Non-owning <see cref="BasaltShellControlSession"/>, or null when <paramref name="desktop"/> is disconnected.</returns>
        public static BasaltShellControlSession Attach(BasaltDesktopSession desktop)
        {
            if (desktop == null || desktop.Session == null || !desktop.Session.IsConnected)
            {
                return null;
            }
            return new BasaltShellControlSession(desktop.Session, ownsSession: false);
        }

        /// <summary>Queries active desktop window metadata via `CompOpListWindows` into <paramref name="destination"/> without managed heap allocations.</summary>
        /// <param name="destination">Caller-allocated array receiving decoded 128-byte <see cref="BasaltWindowInfo"/> records.</param>
        /// <param name="count">Receives the number of records written into <paramref name="destination"/>.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int ListWindows(BasaltWindowInfo[] destination, out int count)
        {
            count = 0;
            if (_session == null || !_session.IsConnected || destination == null || destination.Length == 0)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            ulong vmoBytes = BasaltDesktopWire.ComputeListWindowsVmoBytes(destination.Length);
            if (DesktopTempVmo.CreateAndMap(vmoBytes, out DesktopTempVmo listVmo) != BasaltStatus.Ok)
            {
                return SipServiceProtocol.RpcErrNoSpace;
            }
            int status;
            try
            {
                if (listVmo.GrantReadWrite(out ulong grant) != BasaltStatus.Ok)
                {
                    return SipServiceProtocol.RpcErrDenied;
                }
                if (!_session.SendHandle(grant))
                {
                    _ = BasaltAbi.CapRevoke(grant, 1UL);
                    return SipServiceProtocol.RpcErrPeerClosed;
                }
                RpcReply reply = _session.Call(VulkanCapsuleProtocol.CompOpListWindows, 0U, vmoBytes);
                status = reply.Status;
                if (reply.IsOk)
                {
                    BasaltAbi.MemoryFence();
                    ulong maxRecords = listVmo.ByteLength / BasaltWindowInfo.WireRecordBytes;
                    ulong total = reply.Res0 > maxRecords ? maxRecords : reply.Res0;
                    int limit = (int)total < destination.Length ? (int)total : destination.Length;
                    for (int i = 0; i < limit; i++)
                    {
                        destination[i] = BasaltWindowInfo.ReadFromMemory(listVmo.MappedAddress + ((ulong)i * BasaltWindowInfo.WireRecordBytes));
                    }
                    count = limit;
                }
            }
            finally
            {
                listVmo.Release();
            }
            return status;
        }

        /// <summary>Switches the active interactive desktop chrome theme preset on `UI.COMP`.</summary>
        /// <param name="themeId">Theme preset identifier (`VulkanCapsuleProtocol.CompTheme*`).</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int SetTheme(uint themeId)
        {
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            return _session.Call(VulkanCapsuleProtocol.CompOpSetTheme, 0U, themeId).Status;
        }

        /// <summary>Sets the compositor software display dimming brightness (`10..100`).</summary>
        /// <param name="percent">Target brightness percentage clamped to `10..100`.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int SetBrightness(uint percent)
        {
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            return _session.Call(VulkanCapsuleProtocol.CompOpSetBrightness, 0U, percent).Status;
        }

        /// <summary>Focuses and raises <paramref name="windowId"/> in `UI.COMP`.</summary>
        /// <param name="windowId">One-based window identifier.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int FocusWindow(uint windowId)
        {
            if (_session == null || !_session.IsConnected || windowId == 0U)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            return _session.Call(VulkanCapsuleProtocol.CompOpFocusWindow, 0U, windowId).Status;
        }

        /// <summary>Closes <paramref name="windowId"/> in `UI.COMP`.</summary>
        /// <param name="windowId">One-based window identifier.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int CloseWindow(uint windowId)
        {
            if (_session == null || !_session.IsConnected || windowId == 0U)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            return _session.Call(VulkanCapsuleProtocol.CompOpCloseWindow, 0U, windowId).Status;
        }

        /// <summary>Moves <paramref name="windowId"/> to desktop coordinates (<paramref name="x"/>, <paramref name="y"/>).</summary>
        /// <param name="windowId">One-based window identifier.</param>
        /// <param name="x">Target desktop X coordinate.</param>
        /// <param name="y">Target desktop Y coordinate.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int MoveWindow(uint windowId, uint x, uint y)
        {
            if (_session == null || !_session.IsConnected || windowId == 0U)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            ulong packedXy = VulkanCapsuleProtocol.PackU32Pair(x, y);
            return _session.Call(VulkanCapsuleProtocol.CompOpMoveWindow, 0U, windowId, packedXy).Status;
        }

        /// <summary>Resizes <paramref name="windowId"/> logical bounds to (<paramref name="width"/>, <paramref name="height"/>).</summary>
        /// <param name="windowId">One-based window identifier.</param>
        /// <param name="width">Target width in pixels.</param>
        /// <param name="height">Target height in pixels.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int ResizeWindow(uint windowId, uint width, uint height)
        {
            if (_session == null || !_session.IsConnected || windowId == 0U || width == 0U || height == 0U)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            ulong packedWh = VulkanCapsuleProtocol.PackU32Pair(width, height);
            return _session.Call(VulkanCapsuleProtocol.CompOpResizeWindow, 0U, windowId, packedWh).Status;
        }

        /// <summary>Delivers a pointer position and button state update to `UI.COMP` for hit-testing, focus, and client event routing.</summary>
        /// <param name="x">Cursor X coordinate.</param>
        /// <param name="y">Cursor Y coordinate.</param>
        /// <param name="buttonMask">Pointer button bitmask.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int SendPointerInput(uint x, uint y, uint buttonMask)
        {
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            ulong packedXy = VulkanCapsuleProtocol.PackU32Pair(x, y);
            return _session.Call(VulkanCapsuleProtocol.CompOpPointerInput, 0U, packedXy, buttonMask).Status;
        }

        /// <summary>Routes a pointer scroll wheel event to the window under (<paramref name="x"/>, <paramref name="y"/>) without altering focus or stacking.</summary>
        /// <param name="x">Desktop pointer X coordinate.</param>
        /// <param name="y">Desktop pointer Y coordinate.</param>
        /// <param name="deltaX">Signed horizontal scroll delta.</param>
        /// <param name="deltaY">Signed vertical scroll delta.</param>
        /// <param name="modifiers">Keyboard modifier bitmask (`InputNetworkProtocol.Mod*`).</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int SendPointerWheel(uint x, uint y, int deltaX, int deltaY, uint modifiers = 0U)
        {
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            ulong xy = VulkanCapsuleProtocol.PackU32Pair(x, y);
            ulong deltas = VulkanCapsuleProtocol.PackU32Pair((uint)deltaX, (uint)deltaY);
            return _session.Call(VulkanCapsuleProtocol.CompOpPointerWheel, 0U, xy, deltas, modifiers).Status;
        }

        /// <summary>Delivers a keyboard press or release event to `UI.COMP` for routing to the currently focused client window.</summary>
        /// <param name="keyCode">ASCII character or `InputNetworkProtocol.Key*` special key code.</param>
        /// <param name="modifiers">Modifier bitmask (`InputNetworkProtocol.Mod*`).</param>
        /// <param name="isRelease">True for key release, false for key press.</param>
        /// <param name="unicodeChar">Optional decoded Unicode code point.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int SendKeyInput(uint keyCode, uint modifiers, bool isRelease = false, uint unicodeChar = 0U)
        {
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            uint flags = isRelease ? VulkanCapsuleProtocol.CompKeyFlagRelease : 0U;
            ulong packedKey = ((ulong)(modifiers & 0xFFFFU) << 16) | (keyCode & 0xFFFFU);
            return _session.Call(VulkanCapsuleProtocol.CompOpKeyInput, flags, packedKey, unicodeChar).Status;
        }

        /// <summary>Applies a window state transition action to <paramref name="windowId"/>.</summary>
        /// <param name="windowId">One-based window identifier.</param>
        /// <param name="action">Action constant (`VulkanCapsuleProtocol.WindowAction*`).</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int SetWindowState(uint windowId, uint action)
        {
            if (_session == null || !_session.IsConnected || windowId == 0U)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            return _session.Call(VulkanCapsuleProtocol.CompOpSetWindowState, 0U, windowId, action).Status;
        }

        /// <summary>Assigns or clears a lifetime-bound numbered switcher pin (`1..9`, or `0` to clear) on <paramref name="windowId"/>.</summary>
        /// <param name="windowId">One-based window identifier.</param>
        /// <param name="pinNumber">Pin slot (`0` to clear or `1..9`).</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int SetWindowPin(uint windowId, uint pinNumber)
        {
            if (_session == null || !_session.IsConnected || windowId == 0U || pinNumber > 9U)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            return _session.Call(VulkanCapsuleProtocol.CompOpSetWindowPin, 0U, windowId, pinNumber).Status;
        }

        /// <summary>Moves <paramref name="windowId"/> to <paramref name="workspaceId"/> without switching the active workspace.</summary>
        /// <param name="windowId">One-based window identifier.</param>
        /// <param name="workspaceId">Zero-based destination workspace index.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int MoveWindowToWorkspace(uint windowId, uint workspaceId)
        {
            if (_session == null || !_session.IsConnected || windowId == 0U)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            return _session.Call(VulkanCapsuleProtocol.CompOpSetWindowWorkspace, 0U, windowId, workspaceId).Status;
        }

        /// <summary>Switches all linked displays to <paramref name="workspaceId"/>.</summary>
        /// <param name="workspaceId">Zero-based destination workspace index.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int SwitchWorkspace(uint workspaceId)
        {
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            return _session.Call(VulkanCapsuleProtocol.CompOpManageWorkspace, VulkanCapsuleProtocol.WorkspaceOpSwitchTo, workspaceId).Status;
        }

        /// <summary>Switches all linked displays relative to the current workspace by <paramref name="delta"/>.</summary>
        /// <param name="delta">Signed workspace index step.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int SwitchWorkspaceDelta(int delta)
        {
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            return _session.Call(VulkanCapsuleProtocol.CompOpManageWorkspace, VulkanCapsuleProtocol.WorkspaceOpSwitchDelta, (ulong)(uint)delta).Status;
        }

        /// <summary>Creates a new linked workspace named <paramref name="name"/>.</summary>
        /// <param name="name">Optional ASCII workspace name (up to 16 bytes).</param>
        /// <param name="workspaceId">Receives the zero-based created workspace index.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int CreateWorkspace(string name, out uint workspaceId)
        {
            workspaceId = 0U;
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            BasaltDesktopWire.PackTitleAscii(name, out ulong name0, out ulong name1);
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.CompOpManageWorkspace, VulkanCapsuleProtocol.WorkspaceOpCreate, 0UL, name0, name1);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            workspaceId = VulkanCapsuleProtocol.UnpackLowU32(reply.Res0);
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Renames an existing linked workspace.</summary>
        /// <param name="workspaceId">Zero-based target workspace index.</param>
        /// <param name="name">New ASCII workspace name (up to 16 bytes).</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int RenameWorkspace(uint workspaceId, string name)
        {
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            BasaltDesktopWire.PackTitleAscii(name, out ulong name0, out ulong name1);
            return _session.Call(VulkanCapsuleProtocol.CompOpManageWorkspace, VulkanCapsuleProtocol.WorkspaceOpRename, workspaceId, name0, name1).Status;
        }

        /// <summary>Renames an existing linked workspace using an ASCII byte slice without allocating.</summary>
        /// <param name="workspaceId">Zero-based target workspace index.</param>
        /// <param name="asciiName">Source ASCII byte array containing the new workspace name.</param>
        /// <param name="offset">Starting byte offset inside <paramref name="asciiName"/>.</param>
        /// <param name="length">Valid byte count (up to 16 bytes).</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int RenameWorkspace(uint workspaceId, byte[] asciiName, int offset, int length)
        {
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            BasaltDesktopWire.PackTitleAscii(asciiName, offset, length, out ulong name0, out ulong name1);
            return _session.Call(VulkanCapsuleProtocol.CompOpManageWorkspace, VulkanCapsuleProtocol.WorkspaceOpRename, workspaceId, name0, name1).Status;
        }

        /// <summary>Removes an empty linked workspace.</summary>
        /// <param name="workspaceId">Zero-based target workspace index.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int RemoveEmptyWorkspace(uint workspaceId)
        {
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            return _session.Call(VulkanCapsuleProtocol.CompOpManageWorkspace, VulkanCapsuleProtocol.WorkspaceOpRemoveEmpty, workspaceId).Status;
        }

        /// <summary>Queries the active linked workspace at zero-based ordinal <paramref name="rank"/> without assuming contiguous workspace IDs.</summary>
        /// <param name="rank">Zero-based active workspace ordinal (`0..workspaceCount-1`).</param>
        /// <param name="info">Receives the decoded workspace metadata record.</param>
        /// <param name="workspaceCount">Receives the total number of active workspaces.</param>
        /// <returns>Signed RPC status code (0 on success, or `RpcErrNotFound` when <paramref name="rank"/> is out of range).</returns>
        public int QueryWorkspaceAt(uint rank, out BasaltWorkspaceInfo info, out uint workspaceCount)
        {
            info = default;
            workspaceCount = 0U;
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.CompOpManageWorkspace, VulkanCapsuleProtocol.WorkspaceOpQueryAt, rank);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            info = BasaltWorkspaceInfo.FromRpcReply(reply, out workspaceCount);
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Adjusts or centers a Flush split divider in the active workspace.</summary>
        /// <param name="axis">Axis selector (`VulkanCapsuleProtocol.FlushAxis*`).</param>
        /// <param name="value">Signed pixel position or percent step when <paramref name="isPercentStep"/> is true.</param>
        /// <param name="isPercentStep">True to interpret <paramref name="value"/> as a relative percentage step.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int AdjustFlushDivider(uint axis, int value, bool isPercentStep = false)
        {
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            uint flags = isPercentStep ? 1U : 0U;
            return _session.Call(VulkanCapsuleProtocol.CompOpAdjustFlushDivider, flags, axis, (ulong)(uint)value).Status;
        }

        /// <summary>Configures Open Edge reserved display insets and optionally registers this session for shell actions.</summary>
        /// <param name="left">Reserved left inset in pixels.</param>
        /// <param name="top">Reserved top inset in pixels.</param>
        /// <param name="right">Reserved right inset in pixels.</param>
        /// <param name="bottom">Reserved bottom inset in pixels.</param>
        /// <param name="subscribeShellEvents">True to receive `CompEventShellAction` notifications on this session.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int RegisterShellInsets(uint left, uint top, uint right, uint bottom, bool subscribeShellEvents = true)
        {
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            uint flags = subscribeShellEvents ? 1U : 0U;
            ulong lt = VulkanCapsuleProtocol.PackU32Pair(left, top);
            ulong rb = VulkanCapsuleProtocol.PackU32Pair(right, bottom);
            return _session.Call(VulkanCapsuleProtocol.CompOpSetShellInsets, flags, lt, rb).Status;
        }

        /// <summary>Sends a privileged liveness ping event to <paramref name="windowId"/>.</summary>
        /// <param name="windowId">One-based target window identifier.</param>
        /// <param name="nonce">Correlation nonce (0 lets `UI.COMP` assign one).</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int SendPing(uint windowId, uint nonce)
        {
            if (_session == null || !_session.IsConnected || windowId == 0U)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            return _session.Call(VulkanCapsuleProtocol.CompOpPingClient, 0U, windowId, nonce).Status;
        }

        /// <summary>Queries whether <paramref name="windowId"/> has answered its latest compositor liveness ping.</summary>
        /// <param name="windowId">One-based target window identifier.</param>
        /// <param name="isResponsive">Receives true when no ping is unanswered.</param>
        /// <param name="pendingNonce">Receives the unanswered ping nonce, or 0.</param>
        /// <param name="elapsedCycles">Receives elapsed TSC cycles since the ping was sent.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int QueryWindowResponsive(uint windowId, out bool isResponsive, out uint pendingNonce, out ulong elapsedCycles)
        {
            isResponsive = true;
            pendingNonce = 0U;
            elapsedCycles = 0UL;
            if (_session == null || !_session.IsConnected || windowId == 0U)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.CompOpPingClient, 2U, windowId);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            isResponsive = reply.Res0 != 0UL;
            pendingNonce = (uint)reply.Res1;
            elapsedCycles = reply.Res2;
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Closes the owned `UI.COMP` session when created via <see cref="Connect"/>.</summary>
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
