using System;
using Basalt.Sdk;
using Basalt.Sdk.Abi;
using Basalt.Sip.Common;

namespace Basalt.Desktop.Sdk
{
    /// <summary>Least-privilege client facade for `UI.SHELL` status, preferences, and read-only telemetry snapshots (requires only `ui.window`).</summary>
    public sealed class BasaltShellClient : IDisposable
    {
        /// <summary>Underlying `UI.SHELL` service session.</summary>
        private ServiceSession _session;

        /// <summary>True when disposing also disposes <see cref="_session"/>.</summary>
        private readonly bool _ownsSession;

        /// <summary>Initializes a new `UI.SHELL` client wrapper.</summary>
        /// <param name="session">Connected `UI.SHELL` session.</param>
        /// <param name="ownsSession">True to dispose <paramref name="session"/> on teardown.</param>
        private BasaltShellClient(ServiceSession session, bool ownsSession)
        {
            _session = session;
            _ownsSession = ownsSession;
        }

        /// <summary>Gets the underlying `UI.SHELL` <see cref="ServiceSession"/>.</summary>
        public ServiceSession Session => _session;

        /// <summary>Connects to `UI.SHELL` via <paramref name="directory"/> (requires `ui.window`).</summary>
        /// <param name="directory">Connected `SUP.DIR` session.</param>
        /// <param name="client">Receives the connected <see cref="BasaltShellClient"/> on success, or null.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public static int Connect(ServiceSession directory, out BasaltShellClient client)
        {
            client = null;
            int st = ServiceSession.Connect(directory, VulkanCapsuleProtocol.ServiceTagUiShell, out ServiceSession session);
            if (st != SipServiceProtocol.RpcOk)
            {
                return st;
            }
            client = new BasaltShellClient(session, ownsSession: true);
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Queries desktop geometry, active theme, scale, focused window, and open overlay mask from `UI.SHELL`.</summary>
        /// <param name="status">Receives the decoded status snapshot.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int QueryStatus(out BasaltShellStatus status)
        {
            status = default;
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.ShellOpQueryStatus);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            status = BasaltShellStatus.FromRpcReply(reply);
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Queries persisted desktop preferences and cached network status from `UI.SHELL`.</summary>
        /// <param name="prefs">Receives the decoded preferences snapshot.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int QueryPrefs(out BasaltShellPrefs prefs)
        {
            prefs = default;
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.ShellOpQueryPrefs);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            prefs = BasaltShellPrefs.FromRpcReply(reply);
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Refreshes and queries live `NET.IP` and optional `SVC.WIFI` network state through `UI.SHELL`.</summary>
        /// <param name="nicKind">Receives active `InputNetworkProtocol.NicKind*` value.</param>
        /// <param name="ipv4">Receives active local IPv4 address in host byte order.</param>
        /// <param name="wifiInstalled">Receives true when `SVC.WIFI` responded.</param>
        /// <param name="wifiState">Receives Wi-Fi station state code.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int QueryNetwork(out uint nicKind, out uint ipv4, out bool wifiInstalled, out uint wifiState)
        {
            nicKind = 0U;
            ipv4 = 0U;
            wifiInstalled = false;
            wifiState = 0U;
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.ShellOpQueryNetwork);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            ipv4 = VulkanCapsuleProtocol.UnpackLowU32(reply.Res0);
            nicKind = VulkanCapsuleProtocol.UnpackHighU32(reply.Res0);
            wifiState = VulkanCapsuleProtocol.UnpackLowU32(reply.Res1);
            wifiInstalled = VulkanCapsuleProtocol.UnpackHighU32(reply.Res1) != 0U;
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Switches and persists the active desktop theme preset (`0..2`).</summary>
        /// <param name="themeId">Theme preset identifier (`VulkanCapsuleProtocol.CompTheme*`).</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int SetTheme(uint themeId)
        {
            if (_session == null || !_session.IsConnected || themeId > VulkanCapsuleProtocol.CompThemeGraphiteLight)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            return _session.Call(VulkanCapsuleProtocol.ShellOpSetTheme, 0U, themeId).Status;
        }

        /// <summary>Updates and persists desktop brightness, toast notification duration, and Do Not Disturb preferences.</summary>
        /// <param name="brightness">Display dimming percentage (`20..100`), or `0` to keep unchanged.</param>
        /// <param name="notificationSeconds">Toast duration in seconds (`2..15`), or `0` to keep unchanged.</param>
        /// <param name="dndMode">`0` to keep unchanged, `1` for off, or `2` for on.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int SetPrefs(uint brightness, uint notificationSeconds, uint dndMode)
        {
            if (_session == null || !_session.IsConnected || dndMode > 2U)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            return _session.Call(VulkanCapsuleProtocol.ShellOpSetPrefs, 0U, brightness, notificationSeconds, dndMode).Status;
        }

        /// <summary>Toggles a built-in shell overlay surface (`1`=Start, `2`=Workspaces, `3`=Quick Settings; requires `sys.shell`).</summary>
        /// <param name="surfaceId">Surface selector (`1..3`).</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int ToggleSurface(uint surfaceId)
        {
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            return _session.Call(VulkanCapsuleProtocol.ShellOpToggleWindow, 0U, surfaceId).Status;
        }

        /// <summary>Fetches a read-only snapshot of registered Supervisor services from `UI.SHELL` via a server-allocated VMO grant.</summary>
        /// <param name="destination">Caller array receiving decoded <see cref="BasaltServiceEntry"/> records.</param>
        /// <param name="count">Receives the number of entries copied into <paramref name="destination"/>.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int ListServices(BasaltServiceEntry[] destination, out int count)
        {
            count = 0;
            if (_session == null || !_session.IsConnected || destination == null || destination.Length == 0)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.ShellOpListServices);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            ulong total = reply.Res0;
            ulong vmoBytes = reply.Res1;
            if (total == 0UL || vmoBytes < 4096UL)
            {
                return SipServiceProtocol.RpcOk;
            }
            if (!TryReceiveAndMapRoVmo(vmoBytes, out ulong vmoHandle, out ulong mappedVa))
            {
                return SipServiceProtocol.RpcErrPeerClosed;
            }
            try
            {
                BasaltAbi.MemoryFence();
                ulong maxRecords = vmoBytes / BasaltServiceEntry.WireRecordBytes;
                ulong bounded = total < maxRecords ? total : maxRecords;
                int limit = (int)bounded < destination.Length ? (int)bounded : destination.Length;
                for (int i = 0; i < limit; i++)
                {
                    destination[i] = BasaltServiceEntry.ReadFromMemory(mappedVa + ((ulong)i * BasaltServiceEntry.WireRecordBytes));
                }
                count = limit;
                return SipServiceProtocol.RpcOk;
            }
            finally
            {
                ReleaseMappedRoVmo(vmoHandle, mappedVa, vmoBytes);
            }
        }

        /// <summary>Fetches a read-only snapshot of installed `.bpkg` packages from `UI.SHELL` via a server-allocated VMO grant.</summary>
        /// <param name="destination">Caller array receiving decoded <see cref="BasaltPackageSummary"/> records.</param>
        /// <param name="count">Receives the number of entries copied into <paramref name="destination"/>.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int ListPackages(BasaltPackageSummary[] destination, out int count)
        {
            count = 0;
            if (_session == null || !_session.IsConnected || destination == null || destination.Length == 0)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.ShellOpListPackages);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            ulong total = reply.Res0;
            ulong vmoBytes = reply.Res1;
            if (total == 0UL || vmoBytes < 4096UL)
            {
                return SipServiceProtocol.RpcOk;
            }
            if (!TryReceiveAndMapRoVmo(vmoBytes, out ulong vmoHandle, out ulong mappedVa))
            {
                return SipServiceProtocol.RpcErrPeerClosed;
            }
            try
            {
                BasaltAbi.MemoryFence();
                ulong maxRecords = vmoBytes / BasaltPackageSummary.WireRecordBytes;
                ulong bounded = total < maxRecords ? total : maxRecords;
                int limit = (int)bounded < destination.Length ? (int)bounded : destination.Length;
                for (int i = 0; i < limit; i++)
                {
                    destination[i] = BasaltPackageSummary.ReadFromMemory(mappedVa + ((ulong)i * BasaltPackageSummary.WireRecordBytes));
                }
                count = limit;
                return SipServiceProtocol.RpcOk;
            }
            finally
            {
                ReleaseMappedRoVmo(vmoHandle, mappedVa, vmoBytes);
            }
        }

        /// <summary>Fetches a read-only snapshot of active `UI.COMP` windows from `UI.SHELL` via a server-allocated VMO grant.</summary>
        /// <param name="destination">Caller array receiving decoded 128-byte <see cref="BasaltWindowInfo"/> records.</param>
        /// <param name="count">Receives the number of entries copied into <paramref name="destination"/>.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int ListWindows(BasaltWindowInfo[] destination, out int count)
        {
            count = 0;
            if (_session == null || !_session.IsConnected || destination == null || destination.Length == 0)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.ShellOpListWindows);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            ulong total = reply.Res0;
            ulong vmoBytes = reply.Res1;
            if (total == 0UL || vmoBytes < 4096UL)
            {
                return SipServiceProtocol.RpcOk;
            }
            if (!TryReceiveAndMapRoVmo(vmoBytes, out ulong vmoHandle, out ulong mappedVa))
            {
                return SipServiceProtocol.RpcErrPeerClosed;
            }
            try
            {
                BasaltAbi.MemoryFence();
                ulong maxRecords = vmoBytes / BasaltWindowInfo.WireRecordBytes;
                ulong bounded = total < maxRecords ? total : maxRecords;
                int limit = (int)bounded < destination.Length ? (int)bounded : destination.Length;
                for (int i = 0; i < limit; i++)
                {
                    destination[i] = BasaltWindowInfo.ReadFromMemory(mappedVa + ((ulong)i * BasaltWindowInfo.WireRecordBytes));
                }
                count = limit;
                return SipServiceProtocol.RpcOk;
            }
            finally
            {
                ReleaseMappedRoVmo(vmoHandle, mappedVa, vmoBytes);
            }
        }

        /// <summary>Closes the owned `UI.SHELL` session.</summary>
        public void Dispose()
        {
            if (_ownsSession && _session != null)
            {
                _session.Dispose();
            }
            _session = null;
        }

        /// <summary>Receives a read-only snapshot VMO grant from `UI.SHELL` and maps it read-only.</summary>
        /// <param name="vmoBytes">Page-aligned VMO byte size reported by the server.</param>
        /// <param name="vmoHandle">Receives the received VMO capability handle.</param>
        /// <param name="mappedVa">Receives the mapped Ring-3 virtual base address.</param>
        /// <returns>True when received and mapped cleanly.</returns>
        private bool TryReceiveAndMapRoVmo(ulong vmoBytes, out ulong vmoHandle, out ulong mappedVa)
        {
            vmoHandle = 0UL;
            mappedVa = 0UL;
            if (vmoBytes == 0UL || (vmoBytes & 4095UL) != 0UL || vmoBytes > BasaltDesktopWire.MaxListWindowsVmoBytes)
            {
                return false;
            }
            if (!SipServiceProtocol.RecvHandleBlocking(_session.Endpoint, out ulong grant) || grant == 0UL)
            {
                return false;
            }
            ulong va = BasaltVaAllocator.Allocate(vmoBytes);
            if (va == 0UL)
            {
                _ = BasaltAbi.CapRevoke(grant, 1UL);
                return false;
            }
            if (BasaltAbi.VmoMap(0UL, grant, va, 0UL, vmoBytes, MapProt.Read, out ulong actualVa) != BasaltStatus.Ok)
            {
                _ = BasaltAbi.CapRevoke(grant, 1UL);
                BasaltVaAllocator.Release(va, vmoBytes);
                return false;
            }
            vmoHandle = grant;
            mappedVa = actualVa;
            return true;
        }

        /// <summary>Unmaps, releases VA space for, and revokes a received read-only snapshot VMO grant.</summary>
        /// <param name="vmoHandle">Received VMO capability handle.</param>
        /// <param name="mappedVa">Mapped virtual base address.</param>
        /// <param name="vmoBytes">Page-aligned byte size.</param>
        private static void ReleaseMappedRoVmo(ulong vmoHandle, ulong mappedVa, ulong vmoBytes)
        {
            if (mappedVa != 0UL && vmoHandle != 0UL)
            {
                _ = BasaltAbi.VmoUnmap(0UL, vmoHandle, mappedVa, 0UL, vmoBytes);
                BasaltVaAllocator.Release(mappedVa, vmoBytes);
            }
            if (vmoHandle != 0UL)
            {
                _ = BasaltAbi.CapRevoke(vmoHandle, 1UL);
            }
        }
    }
}
