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

        /// <summary>Writes UTF-8 bytes (clamped to `ClipboardMaxBytes`) to the shared `UI.SHELL` desktop clipboard, chunking over the session ring path area.</summary>
        /// <param name="utf8">Source UTF-8 byte array.</param>
        /// <param name="offset">Starting byte index inside <paramref name="utf8"/>.</param>
        /// <param name="length">Number of bytes to store (0 clears the clipboard).</param>
        /// <param name="sequence">Receives the updated clipboard generation sequence number.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int SetClipboardText(byte[] utf8, int offset, int length, out uint sequence)
        {
            sequence = 0U;
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            if (length <= 0)
            {
                return ClearClipboard(out sequence);
            }
            if (utf8 == null || offset < 0 || offset >= utf8.Length || length > (utf8.Length - offset))
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            int remaining = length > (int)VulkanCapsuleProtocol.ClipboardMaxBytes
                ? (int)VulkanCapsuleProtocol.ClipboardMaxBytes
                : length;
            int chunkMax = (int)SipServiceProtocol.RingPathMaxBytes;
            int pos = offset;
            uint flags = 0U;
            while (remaining > 0)
            {
                int chunkLen = remaining > chunkMax ? chunkMax : remaining;
                ulong dst = _session.RingAddress + SipServiceProtocol.RingPathOffset;
                for (int i = 0; i < chunkLen; i++)
                {
                    BasaltAbi.WriteU8(dst + (ulong)i, utf8[pos + i]);
                }
                BasaltAbi.MemoryFence();
                RpcReply reply = _session.Call(VulkanCapsuleProtocol.ShellOpClipboardSet, flags, (ulong)chunkLen);
                if (!reply.IsOk)
                {
                    return reply.Status;
                }
                sequence = (uint)reply.Res0;
                pos += chunkLen;
                remaining -= chunkLen;
                flags = VulkanCapsuleProtocol.ClipboardFlagAppend;
            }
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>UTF-8 encodes <paramref name="text"/> into the shared `UI.SHELL` desktop clipboard without allocating managed heap memory.</summary>
        /// <param name="text">Text string to copy, or empty to clear the clipboard.</param>
        /// <param name="sequence">Receives the updated clipboard generation sequence number.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int SetClipboardText(string text, out uint sequence)
        {
            sequence = 0U;
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            if (text == null || text.Length == 0)
            {
                return ClearClipboard(out sequence);
            }
            Span<byte> chunk = stackalloc byte[512];
            int chunkMax = (int)SipServiceProtocol.RingPathMaxBytes < chunk.Length
                ? (int)SipServiceProtocol.RingPathMaxBytes
                : chunk.Length;
            int totalCap = (int)VulkanCapsuleProtocol.ClipboardMaxBytes;
            int totalWritten = 0;
            int chunkPos = 0;
            uint flags = 0U;

            for (int i = 0; i < text.Length && totalWritten < totalCap; i++)
            {
                uint cp = text[i];
                if (cp >= 0xD800U && cp <= 0xDBFFU && (i + 1) < text.Length)
                {
                    uint low = text[i + 1];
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

                int needed = cp <= 0x7FU ? 1 : cp <= 0x7FFU ? 2 : cp <= 0xFFFFU ? 3 : 4;
                if ((totalWritten + needed) > totalCap)
                {
                    break;
                }
                if ((chunkPos + needed) > chunkMax)
                {
                    int flushSt = FlushClipboardChunk(chunk, chunkPos, flags, out sequence);
                    if (flushSt != SipServiceProtocol.RpcOk)
                    {
                        return flushSt;
                    }
                    chunkPos = 0;
                    flags = VulkanCapsuleProtocol.ClipboardFlagAppend;
                }
                WriteUtf8CodePoint(chunk, ref chunkPos, cp);
                totalWritten += needed;
            }
            if (chunkPos > 0)
            {
                return FlushClipboardChunk(chunk, chunkPos, flags, out sequence);
            }
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Clears the shared `UI.SHELL` desktop clipboard and advances its generation sequence number.</summary>
        /// <param name="sequence">Receives the updated clipboard generation sequence number.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int ClearClipboard(out uint sequence)
        {
            sequence = 0U;
            if (_session == null || !_session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.ShellOpClipboardSet, VulkanCapsuleProtocol.ClipboardFlagClear, 0UL);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            sequence = (uint)reply.Res0;
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Reads the shared `UI.SHELL` UTF-8 clipboard buffer when newer than <paramref name="knownSequence"/>.</summary>
        /// <param name="destination">Target byte array receiving clipboard UTF-8 bytes.</param>
        /// <param name="offset">Starting write offset in <paramref name="destination"/>.</param>
        /// <param name="maxLength">Maximum bytes to copy.</param>
        /// <param name="byteLength">Receives the exact clipboard byte length copied (0 when empty or unchanged).</param>
        /// <param name="sequence">Receives the current clipboard generation sequence number.</param>
        /// <param name="knownSequence">Optional last observed sequence number to skip redundant VMO transfers.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int GetClipboardText(
            byte[] destination,
            int offset,
            int maxLength,
            out int byteLength,
            out uint sequence,
            uint knownSequence = 0U)
        {
            byteLength = 0;
            sequence = 0U;
            if (_session == null || !_session.IsConnected || destination == null || offset < 0 || maxLength <= 0 || offset >= destination.Length)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.ShellOpClipboardGet, 0U, knownSequence);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            sequence = (uint)reply.Res0;
            ulong storedLen = reply.Res1;
            ulong vmoBytes = reply.Res2;
            if (storedLen == 0UL || vmoBytes < 4096UL)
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
                int avail = destination.Length - offset;
                int cap = maxLength < avail ? maxLength : avail;
                if ((ulong)cap > storedLen)
                {
                    cap = (int)storedLen;
                }
                if ((ulong)cap > vmoBytes)
                {
                    cap = (int)vmoBytes;
                }
                for (int i = 0; i < cap; i++)
                {
                    destination[offset + i] = BasaltAbi.ReadU8(mappedVa + (ulong)i);
                }
                byteLength = cap;
                return SipServiceProtocol.RpcOk;
            }
            finally
            {
                ReleaseMappedRoVmo(vmoHandle, mappedVa, vmoBytes);
            }
        }

        /// <summary>Opens the topmost trusted `UI.SHELL` permission request card for user confirmation.</summary>
        /// <param name="permissionKind">Permission request kind (`VulkanCapsuleProtocol.PermissionKind*`).</param>
        /// <param name="requesterWindowId">Optional requesting window identifier, or 0.</param>
        /// <param name="appIcon">Application icon artwork displayed in the prompt header.</param>
        /// <param name="appName">Short application display name.</param>
        /// <param name="packageId">Requesting package identifier.</param>
        /// <param name="targetPath">Target path, device name, or network destination shown to the user.</param>
        /// <param name="promptId">Receives the shell-assigned one-based prompt identifier.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int BeginPermissionRequest(
            uint permissionKind,
            uint requesterWindowId,
            BasaltAppIconKind appIcon,
            string appName,
            string packageId,
            string targetPath,
            out uint promptId)
        {
            promptId = 0U;
            if (_session == null || !_session.IsConnected || permissionKind == 0U)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            int ringCap = (int)SipServiceProtocol.RingPathMaxBytes;
            Span<byte> buf = stackalloc byte[256];
            int maxBuf = ringCap < buf.Length ? ringCap : buf.Length;
            int pos = 0;
            int appLen = AppendUtf8Clamped(appName, buf, ref pos, 48 < maxBuf ? 48 : maxBuf);
            int rem1 = maxBuf - pos;
            int pkgLen = AppendUtf8Clamped(packageId, buf, ref pos, 48 < rem1 ? 48 : rem1);
            int rem2 = maxBuf - pos;
            int targetLen = AppendUtf8Clamped(targetPath, buf, ref pos, 128 < rem2 ? 128 : rem2);
            ulong dst = _session.RingAddress + SipServiceProtocol.RingPathOffset;
            for (int i = 0; i < pos; i++)
            {
                BasaltAbi.WriteU8(dst + (ulong)i, buf[i]);
            }
            BasaltAbi.MemoryFence();
            ulong arg0 = VulkanCapsuleProtocol.PackU32Pair(requesterWindowId, (uint)appIcon);
            ulong arg1 = BasaltDesktopWire.PackPermissionPayloadLengths((uint)appLen, (uint)pkgLen, (uint)targetLen);
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.ShellOpRequestPermission, permissionKind, arg0, arg1);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            promptId = (uint)reply.Res0;
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Polls or cancels an active trusted permission prompt created by this client.</summary>
        /// <param name="promptId">One-based prompt identifier returned by <see cref="BeginPermissionRequest"/>.</param>
        /// <param name="result">Receives the decoded prompt state.</param>
        /// <param name="cancel">True to dismiss the prompt as cancelled.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int PollPermissionRequest(uint promptId, out BasaltPermissionResult result, bool cancel = false)
        {
            result = default;
            if (_session == null || !_session.IsConnected || promptId == 0U)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            uint flags = cancel ? VulkanCapsuleProtocol.PromptOpCancel : 0U;
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.ShellOpPollPermission, flags, promptId);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            result = BasaltPermissionResult.FromRpcReply(reply);
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Opens the shell-mediated file or folder picker dialog for scoped user selection.</summary>
        /// <param name="pickerMode">Picker mode (`VulkanCapsuleProtocol.FilePickerMode*`).</param>
        /// <param name="requesterWindowId">Optional requesting window identifier, or 0.</param>
        /// <param name="title">Short dialog title.</param>
        /// <param name="startPath">Initial directory path (for example <c>/data</c>).</param>
        /// <param name="pickerId">Receives the shell-assigned one-based picker identifier.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int BeginFilePicker(uint pickerMode, uint requesterWindowId, string title, string startPath, out uint pickerId)
        {
            pickerId = 0U;
            if (_session == null || !_session.IsConnected || pickerMode == 0U)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            int ringCap = (int)SipServiceProtocol.RingPathMaxBytes;
            Span<byte> buf = stackalloc byte[256];
            int maxBuf = ringCap < buf.Length ? ringCap : buf.Length;
            int pos = 0;
            int titleLen = AppendUtf8Clamped(title, buf, ref pos, 64 < maxBuf ? 64 : maxBuf);
            int rem = maxBuf - pos;
            int startLen = AppendUtf8Clamped(startPath, buf, ref pos, 128 < rem ? 128 : rem);
            ulong dst = _session.RingAddress + SipServiceProtocol.RingPathOffset;
            for (int i = 0; i < pos; i++)
            {
                BasaltAbi.WriteU8(dst + (ulong)i, buf[i]);
            }
            BasaltAbi.MemoryFence();
            ulong arg1 = BasaltDesktopWire.PackPickerPayloadLengths((uint)titleLen, (uint)startLen);
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.ShellOpOpenFilePicker, pickerMode, requesterWindowId, arg1);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            pickerId = (uint)reply.Res0;
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Polls or cancels an active shell file picker and copies the selected UTF-8 path when confirmed.</summary>
        /// <param name="pickerId">One-based picker identifier returned by <see cref="BeginFilePicker"/>.</param>
        /// <param name="selectedPathDest">Caller buffer receiving the selected UTF-8 path.</param>
        /// <param name="offset">Starting write index in <paramref name="selectedPathDest"/>.</param>
        /// <param name="maxLength">Maximum bytes to copy.</param>
        /// <param name="result">Receives the picker state and copied path length.</param>
        /// <param name="cancel">True to dismiss the picker as cancelled.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int PollFilePicker(
            uint pickerId,
            byte[] selectedPathDest,
            int offset,
            int maxLength,
            out BasaltFilePickerResult result,
            bool cancel = false)
        {
            result = default;
            if (_session == null || !_session.IsConnected || pickerId == 0U)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            uint flags = cancel ? VulkanCapsuleProtocol.PromptOpCancel : 0U;
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.ShellOpPollFilePicker, flags, pickerId);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            uint state = (uint)reply.Res1;
            int copied = 0;
            if (state == VulkanCapsuleProtocol.PromptStateAllowed && reply.Res2 > 0UL && reply.Res3 >= 4096UL)
            {
                ulong pathLen = reply.Res2;
                ulong vmoBytes = reply.Res3;
                if (!TryReceiveAndMapRoVmo(vmoBytes, out ulong vmoHandle, out ulong mappedVa))
                {
                    return SipServiceProtocol.RpcErrPeerClosed;
                }
                try
                {
                    BasaltAbi.MemoryFence();
                    if (selectedPathDest != null && offset >= 0 && maxLength > 0 && offset < selectedPathDest.Length)
                    {
                        int avail = selectedPathDest.Length - offset;
                        int cap = maxLength < avail ? maxLength : avail;
                        if ((ulong)cap > pathLen)
                        {
                            cap = (int)pathLen;
                        }
                        if ((ulong)cap > vmoBytes)
                        {
                            cap = (int)vmoBytes;
                        }
                        for (int i = 0; i < cap; i++)
                        {
                            selectedPathDest[offset + i] = BasaltAbi.ReadU8(mappedVa + (ulong)i);
                        }
                        copied = cap;
                    }
                }
                finally
                {
                    ReleaseMappedRoVmo(vmoHandle, mappedVa, vmoBytes);
                }
            }
            result = new BasaltFilePickerResult((uint)reply.Res0, state, copied);
            return SipServiceProtocol.RpcOk;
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

        /// <summary>Stages one UTF-8 clipboard chunk into the session ring and submits `ShellOpClipboardSet`.</summary>
        /// <param name="chunk">Source UTF-8 chunk span.</param>
        /// <param name="length">Valid byte length in <paramref name="chunk"/>.</param>
        /// <param name="flags">Zero to replace or <see cref="VulkanCapsuleProtocol.ClipboardFlagAppend"/> to append.</param>
        /// <param name="sequence">Receives the updated clipboard sequence number.</param>
        /// <returns>Signed RPC status code.</returns>
        private int FlushClipboardChunk(ReadOnlySpan<byte> chunk, int length, uint flags, out uint sequence)
        {
            sequence = 0U;
            ulong dst = _session.RingAddress + SipServiceProtocol.RingPathOffset;
            for (int i = 0; i < length; i++)
            {
                BasaltAbi.WriteU8(dst + (ulong)i, chunk[i]);
            }
            BasaltAbi.MemoryFence();
            RpcReply reply = _session.Call(VulkanCapsuleProtocol.ShellOpClipboardSet, flags, (ulong)length);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            sequence = (uint)reply.Res0;
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Encodes one Unicode scalar value as UTF-8 bytes into <paramref name="dst"/> starting at <paramref name="pos"/>.</summary>
        /// <param name="dst">Target byte span.</param>
        /// <param name="pos">Write cursor incremented by the encoded byte count.</param>
        /// <param name="cp">Unicode scalar value.</param>
        private static void WriteUtf8CodePoint(Span<byte> dst, ref int pos, uint cp)
        {
            if (cp <= 0x7FU)
            {
                dst[pos++] = (byte)cp;
            }
            else if (cp <= 0x7FFU)
            {
                dst[pos++] = (byte)(0xC0U | (cp >> 6));
                dst[pos++] = (byte)(0x80U | (cp & 0x3FU));
            }
            else if (cp <= 0xFFFFU)
            {
                dst[pos++] = (byte)(0xE0U | (cp >> 12));
                dst[pos++] = (byte)(0x80U | ((cp >> 6) & 0x3FU));
                dst[pos++] = (byte)(0x80U | (cp & 0x3FU));
            }
            else
            {
                dst[pos++] = (byte)(0xF0U | (cp >> 18));
                dst[pos++] = (byte)(0x80U | ((cp >> 12) & 0x3FU));
                dst[pos++] = (byte)(0x80U | ((cp >> 6) & 0x3FU));
                dst[pos++] = (byte)(0x80U | (cp & 0x3FU));
            }
        }

        /// <summary>Appends UTF-8 bytes of <paramref name="value"/> into <paramref name="dst"/> up to <paramref name="maxFieldBytes"/> without splitting multi-byte sequences.</summary>
        /// <param name="value">Optional source string.</param>
        /// <param name="dst">Target byte span.</param>
        /// <param name="pos">Shared write cursor updated by appended byte count.</param>
        /// <param name="maxFieldBytes">Maximum bytes allowed for this field.</param>
        /// <returns>Exact byte length written for this field.</returns>
        private static int AppendUtf8Clamped(string value, Span<byte> dst, ref int pos, int maxFieldBytes)
        {
            if (value == null || value.Length == 0 || maxFieldBytes <= 0 || pos >= dst.Length)
            {
                return 0;
            }
            int limit = (dst.Length - pos) < maxFieldBytes ? (dst.Length - pos) : maxFieldBytes;
            int written = 0;
            for (int i = 0; i < value.Length; i++)
            {
                uint cp = value[i];
                if (cp >= 0xD800U && cp <= 0xDBFFU && (i + 1) < value.Length)
                {
                    uint low = value[i + 1];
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
                int needed = cp <= 0x7FU ? 1 : cp <= 0x7FFU ? 2 : cp <= 0xFFFFU ? 3 : 4;
                if ((written + needed) > limit)
                {
                    break;
                }
                WriteUtf8CodePoint(dst, ref pos, cp);
                written += needed;
            }
            return written;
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
