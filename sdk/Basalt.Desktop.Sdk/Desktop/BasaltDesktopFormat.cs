using System;
using Basalt.Sdk;
using Basalt.Sdk.Abi;
using Basalt.Sip.Common;

namespace Basalt.Desktop.Sdk
{
    /// <summary>Allocation-free ASCII formatting, capability rendering, and case-insensitive slice matching helpers for `zero-gc` desktop services and applications.</summary>
    public static class BasaltDesktopFormat
    {
        /// <summary>Appends a single ASCII byte into <paramref name="dst"/> when capacity allows.</summary>
        /// <param name="dst">Target byte buffer.</param>
        /// <param name="len">Current valid byte count updated in place.</param>
        /// <param name="cap">Maximum write limit in <paramref name="dst"/>.</param>
        /// <param name="b">ASCII byte value.</param>
        public static void AppendChar(byte[] dst, ref int len, int cap, byte b)
        {
            if (dst == null || len < 0)
            {
                return;
            }
            int limit = cap < dst.Length ? cap : dst.Length;
            if (len < limit)
            {
                dst[len] = b;
                len++;
            }
        }

        /// <summary>Appends an ASCII string literal into <paramref name="dst"/> without allocating.</summary>
        /// <param name="dst">Target byte buffer.</param>
        /// <param name="len">Current valid byte count updated in place.</param>
        /// <param name="cap">Maximum write limit in <paramref name="dst"/>.</param>
        /// <param name="text">ASCII string literal.</param>
        public static void AppendLiteral(byte[] dst, ref int len, int cap, string text)
        {
            if (dst == null || text == null || len < 0)
            {
                return;
            }
            int limit = cap < dst.Length ? cap : dst.Length;
            for (int i = 0; i < text.Length && len < limit; i++)
            {
                dst[len] = (byte)text[i];
                len++;
            }
        }

        /// <summary>Appends an ASCII byte slice into <paramref name="dst"/> without allocating.</summary>
        /// <param name="dst">Target byte buffer.</param>
        /// <param name="len">Current valid byte count updated in place.</param>
        /// <param name="cap">Maximum write limit in <paramref name="dst"/>.</param>
        /// <param name="src">Source byte buffer.</param>
        /// <param name="srcOffset">Starting index in <paramref name="src"/>.</param>
        /// <param name="srcLength">Number of bytes to copy from <paramref name="src"/>.</param>
        public static void AppendSlice(byte[] dst, ref int len, int cap, byte[] src, int srcOffset, int srcLength)
        {
            if (dst == null || src == null || len < 0 || srcOffset < 0 || srcLength <= 0 || srcOffset >= src.Length)
            {
                return;
            }
            int limit = cap < dst.Length ? cap : dst.Length;
            int avail = src.Length - srcOffset;
            int count = srcLength < avail ? srcLength : avail;
            for (int i = 0; i < count && len < limit; i++)
            {
                dst[len] = src[srcOffset + i];
                len++;
            }
        }

        /// <summary>Appends an unsigned 32-bit decimal integer into <paramref name="dst"/> using stack storage (zero heap allocations).</summary>
        /// <param name="dst">Target byte buffer.</param>
        /// <param name="len">Current valid byte count updated in place.</param>
        /// <param name="cap">Maximum write limit in <paramref name="dst"/>.</param>
        /// <param name="value">Unsigned 32-bit integer to format.</param>
        public static void AppendU32(byte[] dst, ref int len, int cap, uint value)
            => AppendU64(dst, ref len, cap, value);

        /// <summary>Appends an unsigned 64-bit decimal integer into <paramref name="dst"/> using stack storage (zero heap allocations).</summary>
        /// <param name="dst">Target byte buffer.</param>
        /// <param name="len">Current valid byte count updated in place.</param>
        /// <param name="cap">Maximum write limit in <paramref name="dst"/>.</param>
        /// <param name="value">Unsigned 64-bit integer to format.</param>
        public static void AppendU64(byte[] dst, ref int len, int cap, ulong value)
        {
            if (dst == null || len < 0)
            {
                return;
            }
            if (value == 0UL)
            {
                AppendChar(dst, ref len, cap, (byte)'0');
                return;
            }
            Span<byte> digits = stackalloc byte[24];
            int count = 0;
            ulong cur = value;
            while (cur > 0UL && count < 24)
            {
                digits[count++] = (byte)('0' + (cur % 10UL));
                cur /= 10UL;
            }
            int limit = cap < dst.Length ? cap : dst.Length;
            for (int k = count - 1; k >= 0 && len < limit; k--)
            {
                dst[len++] = digits[k];
            }
        }

        /// <summary>Appends a two-digit zero-padded decimal value (`00..99`) into <paramref name="dst"/>.</summary>
        /// <param name="dst">Target byte buffer.</param>
        /// <param name="len">Current valid byte count updated in place.</param>
        /// <param name="cap">Maximum write limit in <paramref name="dst"/>.</param>
        /// <param name="value">Value formatted modulo 100.</param>
        public static void AppendTwoDigits(byte[] dst, ref int len, int cap, ulong value)
        {
            ulong v = value % 100UL;
            AppendChar(dst, ref len, cap, (byte)('0' + (v / 10UL)));
            AppendChar(dst, ref len, cap, (byte)('0' + (v % 10UL)));
        }

        /// <summary>Appends a Unix UTC timestamp formatted as `YYYY-MM-DD HH:MM` (or with seconds when <paramref name="includeSeconds"/> is true).</summary>
        /// <param name="unixSeconds">Unix epoch timestamp in seconds.</param>
        /// <param name="dst">Target byte buffer.</param>
        /// <param name="len">Current valid byte count updated in place.</param>
        /// <param name="cap">Maximum write limit in <paramref name="dst"/>.</param>
        /// <param name="includeSeconds">True to append `:SS`.</param>
        public static void AppendUtcDateTime(ulong unixSeconds, byte[] dst, ref int len, int cap, bool includeSeconds = false)
        {
            ulong days = unixSeconds / 86400UL;
            ulong sod = unixSeconds % 86400UL;
            ulong hour = sod / 3600UL;
            ulong min = (sod % 3600UL) / 60UL;
            ulong sec = sod % 60UL;
            ulong z = days + 719468UL;
            ulong era = z / 146097UL;
            ulong doe = z - (era * 146097UL);
            ulong yoe = (doe - (doe / 1460UL) + (doe / 36524UL) - (doe / 146096UL)) / 365UL;
            ulong y = yoe + (era * 400UL);
            ulong doy = doe - ((365UL * yoe) + (yoe / 4UL) - (yoe / 100UL));
            ulong mp = ((5UL * doy) + 2UL) / 153UL;
            ulong d = doy - (((153UL * mp) + 2UL) / 5UL) + 1UL;
            ulong m = mp < 10UL ? (mp + 3UL) : (mp - 9UL);
            if (m <= 2UL)
            {
                y++;
            }
            AppendU64(dst, ref len, cap, y);
            AppendChar(dst, ref len, cap, (byte)'-');
            AppendTwoDigits(dst, ref len, cap, m);
            AppendChar(dst, ref len, cap, (byte)'-');
            AppendTwoDigits(dst, ref len, cap, d);
            AppendChar(dst, ref len, cap, (byte)' ');
            AppendTwoDigits(dst, ref len, cap, hour);
            AppendChar(dst, ref len, cap, (byte)':');
            AppendTwoDigits(dst, ref len, cap, min);
            if (includeSeconds)
            {
                AppendChar(dst, ref len, cap, (byte)':');
                AppendTwoDigits(dst, ref len, cap, sec);
            }
        }

        /// <summary>Appends a packed 8-byte little-endian ASCII service tag into <paramref name="dst"/>.</summary>
        /// <param name="dst">Target byte buffer.</param>
        /// <param name="len">Current valid byte count updated in place.</param>
        /// <param name="cap">Maximum write limit in <paramref name="dst"/>.</param>
        /// <param name="tag">8-byte little-endian ASCII service tag.</param>
        public static void AppendTag(byte[] dst, ref int len, int cap, ulong tag)
        {
            for (int i = 0; i < 8; i++)
            {
                byte b = (byte)((tag >> (i * 8)) & 0xFFUL);
                if (b == 0)
                {
                    break;
                }
                AppendChar(dst, ref len, cap, b);
            }
        }

        /// <summary>Appends a dotted-quad IPv4 address stored in host byte order (`a.b.c.d`) into <paramref name="dst"/>.</summary>
        /// <param name="dst">Target byte buffer.</param>
        /// <param name="len">Current valid byte count updated in place.</param>
        /// <param name="cap">Maximum write limit in <paramref name="dst"/>.</param>
        /// <param name="ipv4">32-bit IPv4 address in host byte order.</param>
        public static void AppendIpv4(byte[] dst, ref int len, int cap, uint ipv4)
        {
            AppendU32(dst, ref len, cap, (ipv4 >> 24) & 0xFFU);
            AppendChar(dst, ref len, cap, (byte)'.');
            AppendU32(dst, ref len, cap, (ipv4 >> 16) & 0xFFU);
            AppendChar(dst, ref len, cap, (byte)'.');
            AppendU32(dst, ref len, cap, (ipv4 >> 8) & 0xFFU);
            AppendChar(dst, ref len, cap, (byte)'.');
            AppendU32(dst, ref len, cap, ipv4 & 0xFFU);
        }

        /// <summary>Appends a comma-separated list of human-readable capability names for <paramref name="caps"/> into <paramref name="dst"/>.</summary>
        /// <param name="dst">Target byte buffer.</param>
        /// <param name="len">Current valid byte count updated in place.</param>
        /// <param name="cap">Maximum write limit in <paramref name="dst"/>.</param>
        /// <param name="caps">Package capability bitmask.</param>
        public static void AppendCapabilities(byte[] dst, ref int len, int cap, PackageCapability caps)
        {
            if (caps == PackageCapability.None)
            {
                AppendLiteral(dst, ref len, cap, "none");
                return;
            }
            bool any = false;
            AppendCapBit(dst, ref len, cap, caps, PackageCapability.UiWindow, "ui.window", ref any);
            AppendCapBit(dst, ref len, cap, caps, PackageCapability.StorageApp, "storage.app", ref any);
            AppendCapBit(dst, ref len, cap, caps, PackageCapability.NetClient, "net.client", ref any);
            AppendCapBit(dst, ref len, cap, caps, PackageCapability.UsbHid, "usb.hid", ref any);
            AppendCapBit(dst, ref len, cap, caps, PackageCapability.UsbBlock, "usb.block", ref any);
            AppendCapBit(dst, ref len, cap, caps, PackageCapability.FsDriver, "fs.driver", ref any);
            AppendCapBit(dst, ref len, cap, caps, PackageCapability.CodegenWx, "codegen.wx", ref any);
            AppendCapBit(dst, ref len, cap, caps, PackageCapability.PciDisplay, "pci.display", ref any);
            AppendCapBit(dst, ref len, cap, caps, PackageCapability.PciNetwork, "pci.network", ref any);
            AppendCapBit(dst, ref len, cap, caps, PackageCapability.PciComms, "pci.comms", ref any);
            AppendCapBit(dst, ref len, cap, caps, PackageCapability.SysShell, "sys.shell", ref any);
            if (!any)
            {
                AppendLiteral(dst, ref len, cap, "other");
            }
        }

        /// <summary>Appends a short human-readable label for a compositor `WindowState*` constant.</summary>
        /// <param name="dst">Target byte buffer.</param>
        /// <param name="len">Current valid byte count updated in place.</param>
        /// <param name="cap">Maximum write limit in <paramref name="dst"/>.</param>
        /// <param name="windowState">`VulkanCapsuleProtocol.WindowState*` value.</param>
        public static void AppendWindowState(byte[] dst, ref int len, int cap, uint windowState)
        {
            string label = windowState switch
            {
                VulkanCapsuleProtocol.WindowStateMaximized => "Max",
                VulkanCapsuleProtocol.WindowStateMinimized => "Min",
                VulkanCapsuleProtocol.WindowStateFullscreen => "Full",
                VulkanCapsuleProtocol.WindowStateSnapLeft => "Left",
                VulkanCapsuleProtocol.WindowStateSnapRight => "Right",
                VulkanCapsuleProtocol.WindowStateSnapTopLeft => "TL",
                VulkanCapsuleProtocol.WindowStateSnapTopRight => "TR",
                VulkanCapsuleProtocol.WindowStateSnapBottomLeft => "BL",
                VulkanCapsuleProtocol.WindowStateSnapBottomRight => "BR",
                _ => "Float"
            };
            AppendLiteral(dst, ref len, cap, label);
        }

        /// <summary>Converts an ASCII uppercase byte (`A..Z`) to lowercase (`a..z`).</summary>
        /// <param name="ch">Input ASCII byte.</param>
        /// <returns>Lowercased ASCII byte.</returns>
        public static byte ToLowerAscii(byte ch)
            => (ch >= (byte)'A' && ch <= (byte)'Z') ? (byte)(ch + 32) : ch;

        /// <summary>Returns true when two ASCII byte slices are equal ignoring ASCII letter case.</summary>
        /// <param name="a">First byte array.</param>
        /// <param name="aOff">Start offset in <paramref name="a"/>.</param>
        /// <param name="aLen">Length in <paramref name="a"/>.</param>
        /// <param name="b">Second byte array.</param>
        /// <param name="bOff">Start offset in <paramref name="b"/>.</param>
        /// <param name="bLen">Length in <paramref name="b"/>.</param>
        /// <returns>True when equal ignoring ASCII case.</returns>
        public static bool SliceEqualsIgnoreCase(byte[] a, int aOff, int aLen, byte[] b, int bOff, int bLen)
        {
            if (a == null || b == null || aLen != bLen || aLen < 0 || aOff < 0 || bOff < 0 ||
                aOff > a.Length || aLen > (a.Length - aOff) || bOff > b.Length || bLen > (b.Length - bOff))
            {
                return false;
            }
            for (int i = 0; i < aLen; i++)
            {
                if (ToLowerAscii(a[aOff + i]) != ToLowerAscii(b[bOff + i]))
                {
                    return false;
                }
            }
            return true;
        }

        /// <summary>Returns true when ASCII slice <paramref name="buf"/> matches string <paramref name="literal"/> ignoring ASCII case.</summary>
        /// <param name="buf">Source byte array.</param>
        /// <param name="off">Start offset.</param>
        /// <param name="len">Slice byte length.</param>
        /// <param name="literal">Target ASCII literal.</param>
        /// <returns>True when equal ignoring ASCII case.</returns>
        public static bool SliceEqualsLiteralIgnoreCase(byte[] buf, int off, int len, string literal)
        {
            if (buf == null || literal == null || len != literal.Length || off < 0 || off > buf.Length || len > (buf.Length - off))
            {
                return false;
            }
            for (int i = 0; i < len; i++)
            {
                if (ToLowerAscii(buf[off + i]) != ToLowerAscii((byte)literal[i]))
                {
                    return false;
                }
            }
            return true;
        }

        /// <summary>Returns true when ASCII slice <paramref name="hay"/> begins with <paramref name="needle"/> ignoring ASCII case.</summary>
        /// <param name="hay">Candidate byte array.</param>
        /// <param name="hayOff">Start offset in <paramref name="hay"/>.</param>
        /// <param name="hayLen">Length in <paramref name="hay"/>.</param>
        /// <param name="needle">Prefix byte array.</param>
        /// <param name="needleOff">Start offset in <paramref name="needle"/>.</param>
        /// <param name="needleLen">Prefix byte length.</param>
        /// <returns>True when prefixed.</returns>
        public static bool SliceStartsWithIgnoreCase(byte[] hay, int hayOff, int hayLen, byte[] needle, int needleOff, int needleLen)
        {
            if (hay == null || needle == null || needleLen < 0 || needleLen > hayLen ||
                hayOff < 0 || needleOff < 0 ||
                hayOff > hay.Length || hayLen > (hay.Length - hayOff) ||
                needleOff > needle.Length || needleLen > (needle.Length - needleOff))
            {
                return false;
            }
            for (int i = 0; i < needleLen; i++)
            {
                if (ToLowerAscii(hay[hayOff + i]) != ToLowerAscii(needle[needleOff + i]))
                {
                    return false;
                }
            }
            return true;
        }

        /// <summary>Returns true when ASCII slice <paramref name="hay"/> contains <paramref name="needle"/> ignoring ASCII case.</summary>
        /// <param name="hay">Candidate byte array.</param>
        /// <param name="hayOff">Start offset in <paramref name="hay"/>.</param>
        /// <param name="hayLen">Length in <paramref name="hay"/>.</param>
        /// <param name="needle">Substring byte array.</param>
        /// <param name="needleLen">Substring byte length starting at index 0.</param>
        /// <returns>True when found.</returns>
        public static bool SliceContainsIgnoreCase(byte[] hay, int hayOff, int hayLen, byte[] needle, int needleLen)
        {
            if (needleLen == 0)
            {
                return true;
            }
            if (hay == null || needle == null || needleLen < 0 || needleLen > hayLen || needleLen > needle.Length ||
                hayOff < 0 || hayOff > hay.Length || hayLen > (hay.Length - hayOff))
            {
                return false;
            }
            int maxStart = hayLen - needleLen;
            for (int start = 0; start <= maxStart; start++)
            {
                if (SliceStartsWithIgnoreCase(hay, hayOff + start, hayLen - start, needle, 0, needleLen))
                {
                    return true;
                }
            }
            return false;
        }

        /// <summary>Appends one capability name token separated by <c>", "</c> when <paramref name="bit"/> is set in <paramref name="caps"/>.</summary>
        /// <param name="dst">Target buffer.</param>
        /// <param name="len">Current length updated in place.</param>
        /// <param name="cap">Maximum write limit.</param>
        /// <param name="caps">Full capability bitmask.</param>
        /// <param name="bit">Capability bit to test.</param>
        /// <param name="name">Human-readable capability name.</param>
        /// <param name="any">Tracks whether at least one token has been appended.</param>
        private static void AppendCapBit(
            byte[] dst,
            ref int len,
            int cap,
            PackageCapability caps,
            PackageCapability bit,
            string name,
            ref bool any)
        {
            if ((caps & bit) == PackageCapability.None)
            {
                return;
            }
            if (any)
            {
                AppendLiteral(dst, ref len, cap, ", ");
            }
            AppendLiteral(dst, ref len, cap, name);
            any = true;
        }
    }

    /// <summary>Allocation-free byte-slice and inode-addressed `BasaltFs` helpers enabling `zero-gc` desktop apps to manipulate arbitrary user-typed filenames without managed string allocations.</summary>
    public static class BasaltDesktopFs
    {
        /// <summary>Resolves an ASCII/UTF-8 path slice relative to <paramref name="baseInode"/> (or session root when 0).</summary>
        /// <param name="fs">Connected scoped or root <see cref="BasaltFs"/> facade.</param>
        /// <param name="path">Path byte buffer.</param>
        /// <param name="offset">Start offset in <paramref name="path"/>.</param>
        /// <param name="length">Path byte length.</param>
        /// <param name="stat">Receives entry metadata on success.</param>
        /// <param name="baseInode">Optional base directory inode (0 = session root).</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public static int LookupSlice(
            BasaltFs fs,
            byte[] path,
            int offset,
            int length,
            out BasaltFsStat stat,
            uint baseInode = 0U)
        {
            stat = default;
            if (fs == null || fs.Session == null || !fs.Session.IsConnected ||
                !StageRingPath(fs.Session, path, offset, length))
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            RpcReply reply = fs.Session.Call(
                SipServiceProtocol.FsOpLookupPath,
                SipServiceProtocol.FsFlagRingPath,
                baseInode,
                0UL,
                0UL,
                0UL,
                SipServiceProtocol.RingPathOffset,
                (ulong)length);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            uint resolvedInode = (uint)(reply.Res0 & 0xFFFFFFFFUL);
            if (resolvedInode == 0U)
            {
                return SipServiceProtocol.RpcErrNotFound;
            }
            stat = new BasaltFsStat(
                resolvedInode,
                (uint)(reply.Res2 & 0xFFFFUL),
                reply.Res3,
                0UL,
                (uint)(reply.Res1 & 0xFFFFFFFFUL));
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Reads up to <paramref name="maxBytes"/> starting at <paramref name="fileOffset"/> from regular file <paramref name="inode"/> into <paramref name="destination"/>.</summary>
        /// <param name="fs">Connected <see cref="BasaltFs"/> facade.</param>
        /// <param name="inode">Regular file inode identifier.</param>
        /// <param name="fileOffset">Zero-based byte offset inside the file.</param>
        /// <param name="destination">Target managed byte array.</param>
        /// <param name="maxBytes">Maximum bytes to read.</param>
        /// <param name="bytesRead">Receives exact number of bytes copied.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public static int ReadRangeByInode(
            BasaltFs fs,
            uint inode,
            ulong fileOffset,
            byte[] destination,
            int maxBytes,
            out int bytesRead)
        {
            bytesRead = 0;
            if (fs == null || fs.Session == null || !fs.Session.IsConnected ||
                inode == 0U || destination == null || maxBytes <= 0)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            int req = maxBytes < destination.Length ? maxBytes : destination.Length;
            if (req > 65536)
            {
                req = 65536;
            }
            if (DesktopTempVmo.CreateAndMap((ulong)req, out DesktopTempVmo vmo) != BasaltStatus.Ok)
            {
                return SipServiceProtocol.RpcErrNoSpace;
            }
            try
            {
                if (vmo.GrantReadWrite(out ulong grant) != BasaltStatus.Ok || !fs.Session.SendHandle(grant))
                {
                    if (grant != 0UL)
                    {
                        _ = BasaltAbi.CapRevoke(grant, 1UL);
                    }
                    return SipServiceProtocol.RpcErrIo;
                }
                RpcReply reply = fs.Session.Call(SipServiceProtocol.FsOpReadRange, 0U, inode, fileOffset, (ulong)req);
                if (!reply.IsOk)
                {
                    return reply.Status;
                }
                BasaltAbi.MemoryFence();
                int got = (int)reply.Res0;
                if (got > req)
                {
                    got = req;
                }
                for (int i = 0; i < got; i++)
                {
                    destination[i] = BasaltAbi.ReadU8(vmo.MappedAddress + (ulong)i);
                }
                bytesRead = got;
                return SipServiceProtocol.RpcOk;
            }
            finally
            {
                vmo.Release();
            }
        }

        /// <summary>Resolves <paramref name="parentInode"/> when `0` to the session root directory inode via `Lookup("/")` so write, mkdir, and remove work consistently at `/`.</summary>
        /// <param name="fs">Connected <see cref="BasaltFs"/> facade.</param>
        /// <param name="parentInode">Caller parent inode (0 = session root).</param>
        /// <param name="resolved">Receives a non-zero directory inode on success.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        private static int ResolveParentInode(BasaltFs fs, uint parentInode, out uint resolved)
        {
            if (parentInode != 0U)
            {
                resolved = parentInode;
                return SipServiceProtocol.RpcOk;
            }
            int st = fs.Lookup("/", out BasaltFsStat rootStat, 0U);
            if (st != SipServiceProtocol.RpcOk || rootStat.Inode == 0U)
            {
                resolved = 0U;
                return st != SipServiceProtocol.RpcOk ? st : SipServiceProtocol.RpcErrNotFound;
            }
            resolved = rootStat.Inode;
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Writes a regular file named by <paramref name="name"/> inside directory <paramref name="parentInode"/> using a zero-copy VMO transfer.</summary>
        /// <param name="fs">Connected <see cref="BasaltFs"/> facade.</param>
        /// <param name="parentInode">Parent directory inode identifier (0 = session root).</param>
        /// <param name="name">Leaf filename byte array.</param>
        /// <param name="nameOffset">Start offset in <paramref name="name"/>.</param>
        /// <param name="nameLength">Filename byte length.</param>
        /// <param name="data">Payload byte array (may be empty when <paramref name="dataLength"/> is 0).</param>
        /// <param name="dataOffset">Start offset in <paramref name="data"/>.</param>
        /// <param name="dataLength">Number of payload bytes to write (`0..65536`).</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public static int WriteFileSlice(
            BasaltFs fs,
            uint parentInode,
            byte[] name,
            int nameOffset,
            int nameLength,
            byte[] data,
            int dataOffset,
            int dataLength)
        {
            if (fs == null || fs.Session == null || !fs.Session.IsConnected ||
                dataLength < 0 || dataLength > 65536 ||
                (dataLength > 0 && (data == null || dataOffset < 0 || dataOffset > data.Length || dataLength > (data.Length - dataOffset))))
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            int pSt = ResolveParentInode(fs, parentInode, out uint targetParent);
            if (pSt != SipServiceProtocol.RpcOk)
            {
                return pSt;
            }
            if (!StageRingPath(fs.Session, name, nameOffset, nameLength))
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            ulong vmoLen = dataLength > 0 ? (ulong)dataLength : 4096UL;
            if (DesktopTempVmo.CreateAndMap(vmoLen, out DesktopTempVmo vmo) != BasaltStatus.Ok)
            {
                return SipServiceProtocol.RpcErrNoSpace;
            }
            try
            {
                for (int i = 0; i < dataLength; i++)
                {
                    BasaltAbi.WriteU8(vmo.MappedAddress + (ulong)i, data[dataOffset + i]);
                }
                BasaltAbi.MemoryFence();
                if (vmo.GrantReadOnly(out ulong grant) != BasaltStatus.Ok || !fs.Session.SendHandle(grant))
                {
                    if (grant != 0UL)
                    {
                        _ = BasaltAbi.CapRevoke(grant, 1UL);
                    }
                    return SipServiceProtocol.RpcErrIo;
                }
                return fs.Session.Call(
                    SipServiceProtocol.FsOpWriteFile,
                    SipServiceProtocol.FsFlagRingPath,
                    targetParent,
                    (ulong)dataLength,
                    0UL,
                    0UL,
                    SipServiceProtocol.RingPathOffset,
                    (ulong)nameLength).Status;
            }
            finally
            {
                vmo.Release();
            }
        }

        /// <summary>Creates a subdirectory named by <paramref name="name"/> inside <paramref name="parentInode"/>.</summary>
        /// <param name="fs">Connected <see cref="BasaltFs"/> facade.</param>
        /// <param name="parentInode">Parent directory inode identifier (0 = session root).</param>
        /// <param name="name">Directory name byte array.</param>
        /// <param name="nameOffset">Start offset in <paramref name="name"/>.</param>
        /// <param name="nameLength">Directory name byte length.</param>
        /// <param name="createdInode">Receives the created directory inode on success.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public static int MkdirSlice(
            BasaltFs fs,
            uint parentInode,
            byte[] name,
            int nameOffset,
            int nameLength,
            out uint createdInode)
        {
            createdInode = 0U;
            if (fs == null || fs.Session == null || !fs.Session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            int pSt = ResolveParentInode(fs, parentInode, out uint targetParent);
            if (pSt != SipServiceProtocol.RpcOk)
            {
                return pSt;
            }
            if (!StageRingPath(fs.Session, name, nameOffset, nameLength))
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            RpcReply reply = fs.Session.Call(
                SipServiceProtocol.FsOpMkdir,
                SipServiceProtocol.FsFlagRingPath,
                targetParent,
                0UL,
                0UL,
                0UL,
                SipServiceProtocol.RingPathOffset,
                (ulong)nameLength);
            if (reply.IsOk)
            {
                createdInode = (uint)reply.Res0;
            }
            return reply.Status;
        }

        /// <summary>Unlinks a regular file named by <paramref name="name"/> inside <paramref name="parentInode"/>.</summary>
        /// <param name="fs">Connected <see cref="BasaltFs"/> facade.</param>
        /// <param name="parentInode">Parent directory inode identifier (0 = session root).</param>
        /// <param name="name">Leaf filename byte array.</param>
        /// <param name="nameOffset">Start offset in <paramref name="name"/>.</param>
        /// <param name="nameLength">Filename byte length.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public static int RemoveFileSlice(
            BasaltFs fs,
            uint parentInode,
            byte[] name,
            int nameOffset,
            int nameLength)
        {
            if (fs == null || fs.Session == null || !fs.Session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            int pSt = ResolveParentInode(fs, parentInode, out uint targetParent);
            if (pSt != SipServiceProtocol.RpcOk)
            {
                return pSt;
            }
            if (!StageRingPath(fs.Session, name, nameOffset, nameLength))
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            return fs.Session.Call(
                SipServiceProtocol.FsOpUnlink,
                SipServiceProtocol.FsFlagRingPath,
                targetParent,
                0UL,
                0UL,
                0UL,
                SipServiceProtocol.RingPathOffset,
                (ulong)nameLength).Status;
        }

        /// <summary>Removes an empty subdirectory named by <paramref name="name"/> inside <paramref name="parentInode"/>.</summary>
        /// <param name="fs">Connected <see cref="BasaltFs"/> facade.</param>
        /// <param name="parentInode">Parent directory inode identifier (0 = session root).</param>
        /// <param name="name">Leaf directory name byte array.</param>
        /// <param name="nameOffset">Start offset in <paramref name="name"/>.</param>
        /// <param name="nameLength">Directory name byte length.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public static int RemoveDirectorySlice(
            BasaltFs fs,
            uint parentInode,
            byte[] name,
            int nameOffset,
            int nameLength)
        {
            if (fs == null || fs.Session == null || !fs.Session.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            int pSt = ResolveParentInode(fs, parentInode, out uint targetParent);
            if (pSt != SipServiceProtocol.RpcOk)
            {
                return pSt;
            }
            if (!StageRingPath(fs.Session, name, nameOffset, nameLength))
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            return fs.Session.Call(
                SipServiceProtocol.FsOpRmdir,
                SipServiceProtocol.FsFlagRingPath,
                targetParent,
                0UL,
                0UL,
                0UL,
                SipServiceProtocol.RingPathOffset,
                (ulong)nameLength).Status;
        }

        /// <summary>Stages a non-empty UTF-8 path slice into <paramref name="session"/>'s ring path buffer.</summary>
        /// <param name="session">Connected `FS.ROOT` session.</param>
        /// <param name="path">Source path byte array.</param>
        /// <param name="offset">Start offset in <paramref name="path"/>.</param>
        /// <param name="length">Path byte length (`1..RingPathMaxBytes`).</param>
        /// <returns>True when staged cleanly.</returns>
        private static bool StageRingPath(ServiceSession session, byte[] path, int offset, int length)
        {
            if (path == null || offset < 0 || length <= 0 ||
                length > (int)SipServiceProtocol.RingPathMaxBytes ||
                offset > path.Length || length > (path.Length - offset))
            {
                return false;
            }
            ulong dst = session.RingAddress + SipServiceProtocol.RingPathOffset;
            for (int i = 0; i < length; i++)
            {
                BasaltAbi.WriteU8(dst + (ulong)i, path[offset + i]);
            }
            BasaltAbi.MemoryFence();
            return true;
        }
    }
}
