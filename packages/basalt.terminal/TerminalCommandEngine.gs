package Basalt.App.Terminal

import Basalt.Desktop.Sdk
import Basalt.Sdk
import Basalt.Sip.Common

/// Evaluates real scoped BasaltFS, clock, display, and `UI.SHELL` inspection commands for a <see cref="TerminalTab"/> without managed string allocations.
public class TerminalCommandEngine {
    /// Reusable 4 KB scratch buffer for `ListDirRaw` decoding.
    private var _dirBuf[]uint8 = [4096]uint8{}

    /// Reusable 2 KB scratch buffer for `cat` file reads.
    private var _readBuf[]uint8 = [2048]uint8{}

    /// Reusable 128-byte output line formatting buffer.
    private var _out[]uint8 = [128]uint8{}

    /// Reusable 64-byte ASCII token buffer.
    private var _tmp[]uint8 = [64]uint8{}

    /// Reusable service snapshot buffer for `services`.
    private var _svcs[]BasaltServiceEntry = [64]BasaltServiceEntry{}

    /// Reusable package snapshot buffer for `pkgs`.
    private var _pkgs[]BasaltPackageSummary = [64]BasaltPackageSummary{}

    /// Reusable window snapshot buffer for `windows`.
    private var _wins[]BasaltWindowInfo = [64]BasaltWindowInfo{}

    /// Reusable clipboard and picker path scratch buffer.
    private var _clipBuf[]uint8 = [256]uint8{}

    /// Initializes a new terminal command engine.
    public init() { }

    /// Executes the buffered command inside <paramref name="tab"/> against scoped `AppFs`, `UI.COMP`, and optional `UI.SHELL`.
    /// @param tab Active <see cref="TerminalTab"/> instance.
    /// @param app Attached `KindApp` runtime context.
    /// @param desktop Connected `UI.COMP` desktop session.
    /// @param shell Optional connected `UI.SHELL` client.
    /// @param winId Active terminal window identifier.
    /// @param pendingPermId Receives a pending trusted prompt identifier when `perm` runs.
    /// @param pendingPickerId Receives a pending file picker identifier when `pick` runs.
    /// @param running Set false when the user executes `exit`.
    public func Execute(
        tab TerminalTab,
        app BasaltApp,
        desktop BasaltDesktopSession,
        shell BasaltShellClient?,
        winId uint32,
        ref pendingPermId uint32,
        ref pendingPickerId uint32,
        ref running bool
    ) void {
        let len = tab.InputLen
        var start int32 = 0
        while start < len && tab.Input[start] == 32U {
            start = start + 1
        }
        var end = len
        while end > start && tab.Input[end - 1] == 32U {
            end = end - 1
        }
        if start >= end {
            tab.PushLiteral("> ")
            tab.InputLen = 0
            tab.Cursor = 0
            tab.ScrollBack = 0
            return
        }

        tab.PushHistory(tab.Input, len)
        var echoLen int32 = 0
        BasaltDesktopFormat.AppendSlice(_out, ref echoLen, TerminalTab.LineStride, tab.CwdPath, 0, tab.CwdPathLen)
        BasaltDesktopFormat.AppendLiteral(_out, ref echoLen, TerminalTab.LineStride, "> ")
        BasaltDesktopFormat.AppendSlice(_out, ref echoLen, TerminalTab.LineStride, tab.Input, start, end - start)
        tab.PushSlice(_out, 0, echoLen)

        var cmdEnd = start
        while cmdEnd < end && tab.Input[cmdEnd] != 32U {
            cmdEnd = cmdEnd + 1
        }
        let cmdLen = cmdEnd - start
        var argStart = cmdEnd
        while argStart < end && tab.Input[argStart] == 32U {
            argStart = argStart + 1
        }
        var verbEnd = argStart
        while verbEnd < end && tab.Input[verbEnd] != 32U {
            verbEnd = verbEnd + 1
        }
        let verbLen = verbEnd - argStart
        var subStart = verbEnd
        while subStart < end && tab.Input[subStart] == 32U {
            subStart = subStart + 1
        }
        let subLen = end - subStart
        let argLen = end - argStart

        if MatchCmd(tab.Input, start, cmdLen, "clear") {
            tab.ResetScrollback()
        } else if MatchCmd(tab.Input, start, cmdLen, "help") {
            tab.PushLiteral("Nouns: file (list cd read write mkdir remove stat)  volume (sync)")
            tab.PushLiteral("       service (list)  pkg (list)  window (list)  system (info clock display)")
            tab.PushLiteral("       shell (clip pick perm)  |  help  clear  echo  history  exit")
        } else if MatchCmd(tab.Input, start, cmdLen, "exit") {
            running = false
        } else if MatchCmd(tab.Input, start, cmdLen, "echo") {
            if argLen > 0 {
                tab.PushSlice(tab.Input, argStart, argLen)
            } else {
                tab.PushLiteral("")
            }
        } else if MatchCmd(tab.Input, start, cmdLen, "history") {
            RunHistory(tab)
        } else if MatchCmd(tab.Input, start, cmdLen, "file") {
            if verbLen == 0 || MatchCmd(tab.Input, argStart, verbLen, "list") {
                RunFileList(tab, app.AppFs)
            } else if MatchCmd(tab.Input, argStart, verbLen, "cd") {
                RunCd(tab, app.AppFs, subStart, subLen)
            } else if MatchCmd(tab.Input, argStart, verbLen, "read") {
                RunCat(tab, app.AppFs, subStart, subLen)
            } else if MatchCmd(tab.Input, argStart, verbLen, "write") {
                RunWrite(tab, app.AppFs, subStart, subLen)
            } else if MatchCmd(tab.Input, argStart, verbLen, "mkdir") {
                RunMkdir(tab, app.AppFs, subStart, subLen)
            } else if MatchCmd(tab.Input, argStart, verbLen, "remove") {
                RunFileRemove(tab, app.AppFs, subStart, subLen)
            } else if MatchCmd(tab.Input, argStart, verbLen, "stat") {
                RunStat(tab, app.AppFs, subStart, subLen)
            } else {
                tab.PushLiteral("Usage: file <list|cd|read|write|mkdir|remove|stat>")
            }
        } else if MatchCmd(tab.Input, start, cmdLen, "volume") {
            if verbLen == 0 || MatchCmd(tab.Input, argStart, verbLen, "sync") {
                RunSync(tab, app.AppFs)
            } else {
                tab.PushLiteral("Usage: volume sync")
            }
        } else if MatchCmd(tab.Input, start, cmdLen, "service") {
            if verbLen == 0 || MatchCmd(tab.Input, argStart, verbLen, "list") {
                RunServices(tab, shell)
            } else {
                tab.PushLiteral("Usage: service list")
            }
        } else if MatchCmd(tab.Input, start, cmdLen, "pkg") {
            if verbLen == 0 || MatchCmd(tab.Input, argStart, verbLen, "list") {
                RunPackages(tab, shell)
            } else {
                tab.PushLiteral("Usage: pkg list")
            }
        } else if MatchCmd(tab.Input, start, cmdLen, "window") {
            if verbLen == 0 || MatchCmd(tab.Input, argStart, verbLen, "list") {
                RunWindows(tab, shell)
            } else {
                tab.PushLiteral("Usage: window list")
            }
        } else if MatchCmd(tab.Input, start, cmdLen, "system") {
            if verbLen == 0 || MatchCmd(tab.Input, argStart, verbLen, "info") {
                tab.PushLiteral("Basalt OS Ring-3 Terminal (ZeroCore NativeAOT, sandbox /apps/basalt.terminal)")
            } else if MatchCmd(tab.Input, argStart, verbLen, "clock") {
                RunClock(tab)
            } else if MatchCmd(tab.Input, argStart, verbLen, "display") {
                RunDisplay(tab, desktop)
            } else {
                tab.PushLiteral("Usage: system <info|clock|display>")
            }
        } else if MatchCmd(tab.Input, start, cmdLen, "shell") {
            if MatchCmd(tab.Input, argStart, verbLen, "clip") {
                RunClip(tab, shell, subStart, subLen)
            } else if MatchCmd(tab.Input, argStart, verbLen, "pick") {
                RunPick(tab, shell, winId, ref pendingPickerId)
            } else if MatchCmd(tab.Input, argStart, verbLen, "perm") {
                RunPerm(tab, shell, winId, ref pendingPermId)
            } else {
                tab.PushLiteral("Usage: shell <clip|pick|perm>")
            }
        } else {
            tab.PushLiteral("Unknown command. Type 'help' for Basalt nouns.")
        }

        tab.InputLen = 0
        tab.Cursor = 0
        tab.ScrollBack = 0
    }

    /// Formats UTC date/time and Unix epoch seconds.
    /// @param tab Active terminal tab.
    private func RunClock(tab TerminalTab) void {
        let sec = BasaltClock.NowUtcSeconds()
        var len int32 = 0
        BasaltDesktopFormat.AppendUtcDateTime(sec, _out, ref len, TerminalTab.LineStride, true)
        BasaltDesktopFormat.AppendLiteral(_out, ref len, TerminalTab.LineStride, " UTC (epoch ")
        BasaltDesktopFormat.AppendU64(_out, ref len, TerminalTab.LineStride, sec)
        BasaltDesktopFormat.AppendChar(_out, ref len, TerminalTab.LineStride, 41U)
        tab.PushSlice(_out, 0, len)
    }

    /// Queries live display, backend, and compositor pacing stats from `UI.COMP`.
    /// @param tab Active terminal tab.
    /// @param desktop Connected `UI.COMP` desktop session.
    private func RunDisplay(tab TerminalTab, desktop BasaltDesktopSession) void {
        var info BasaltDisplayInfo = default
        var stats BasaltDesktopStats = default
        var pacing BasaltDesktopPacingStats = default
        if desktop.QueryDisplayInfo(out info) != SipServiceProtocol.RpcOk {
            tab.PushLiteral("ERR: QueryDisplayInfo failed")
            return
        }
        let _ = desktop.QueryStats(out stats)
        let _ = desktop.QueryPacingStats(out pacing)
        var len int32 = 0
        BasaltDesktopFormat.AppendU32(_out, ref len, TerminalTab.LineStride, info.Width)
        BasaltDesktopFormat.AppendChar(_out, ref len, TerminalTab.LineStride, 120U)
        BasaltDesktopFormat.AppendU32(_out, ref len, TerminalTab.LineStride, info.Height)
        BasaltDesktopFormat.AppendLiteral(_out, ref len, TerminalTab.LineStride, " @ ")
        BasaltDesktopFormat.AppendU32(_out, ref len, TerminalTab.LineStride, info.RefreshMilliHz / 1000U)
        BasaltDesktopFormat.AppendLiteral(_out, ref len, TerminalTab.LineStride, "Hz scale=")
        BasaltDesktopFormat.AppendU32(_out, ref len, TerminalTab.LineStride, uint32(info.UiScale))
        BasaltDesktopFormat.AppendLiteral(_out, ref len, TerminalTab.LineStride, "x frames=")
        BasaltDesktopFormat.AppendU64(_out, ref len, TerminalTab.LineStride, stats.CompositedFrames)
        BasaltDesktopFormat.AppendLiteral(_out, ref len, TerminalTab.LineStride, " partial=")
        BasaltDesktopFormat.AppendU64(_out, ref len, TerminalTab.LineStride, pacing.PartialDamageFrames)
        tab.PushSlice(_out, 0, len)
    }

    /// Lists entries in <paramref name="tab"/>'s active working directory via `BasaltFs.TryDecodeDirEntry`.
    /// @param tab Active terminal tab.
    /// @param fs Optional scoped filesystem facade.
    private func RunFileList(tab TerminalTab, fs BasaltFs?) void {
        if fs == nil {
            tab.PushLiteral("ERR: storage.app not granted")
            return
        }
        var cursor uint64 = 0UL
        var total int32 = 0
        var pages int32 = 0
        while pages < 16 {
            var count uint32 = 0U
            var nextCursor uint64 = 0UL
            let st = fs.ListDirRaw(tab.CwdInode, cursor, _dirBuf, out count, out nextCursor)
            if st != SipServiceProtocol.RpcOk {
                PushRpcError(tab, "ls failed", st)
                return
            }
            var off int32 = 0
            var i uint32 = 0U
            while i < count {
                var entry BasaltDirEntry = default
                if !BasaltFs.TryDecodeDirEntry(_dirBuf, _dirBuf.Length, ref off, out entry) {
                    break
                }
                var len int32 = 0
                if entry.IsDirectory {
                    BasaltDesktopFormat.AppendLiteral(_out, ref len, TerminalTab.LineStride, "[DIR]  ")
                } else {
                    BasaltDesktopFormat.AppendLiteral(_out, ref len, TerminalTab.LineStride, "[FILE] ")
                }
                BasaltDesktopFormat.AppendSlice(
                    _out,
                    ref len,
                    TerminalTab.LineStride,
                    _dirBuf,
                    entry.NameOffset,
                    entry.NameLength
                )
                if entry.IsFile {
                    BasaltDesktopFormat.AppendLiteral(_out, ref len, TerminalTab.LineStride, "  (")
                    BasaltDesktopFormat.AppendU64(_out, ref len, TerminalTab.LineStride, entry.ByteLength)
                    BasaltDesktopFormat.AppendLiteral(_out, ref len, TerminalTab.LineStride, " B)")
                }
                tab.PushSlice(_out, 0, len)
                total = total + 1
                i = i + 1U
            }
            if nextCursor == 0UL || nextCursor == cursor {
                break
            }
            cursor = nextCursor
            pages = pages + 1
        }
        if total == 0 {
            tab.PushLiteral("(empty directory in /apps/basalt.terminal)")
        }
    }

    /// Changes <paramref name="tab"/>'s working directory within scoped `AppFs`.
    /// @param tab Active terminal tab.
    /// @param fs Optional scoped filesystem facade.
    /// @param argStart Start offset of argument in <see cref="TerminalTab.Input"/>.
    /// @param argLen Byte length of argument.
    private func RunCd(tab TerminalTab, fs BasaltFs?, argStart int32, argLen int32) void {
        if fs == nil {
            tab.PushLiteral("ERR: storage.app not granted")
            return
        }
        if argLen == 0 || (argLen == 1 && tab.Input[argStart] == 47U) {
            tab.CwdInode = 0U
            tab.CwdDepth = 0
            tab.CwdPath[0] = 47U
            tab.CwdPathLen = 1
            return
        }
        if argLen == 2 && tab.Input[argStart] == 46U && tab.Input[argStart + 1] == 46U {
            if tab.CwdDepth > 0 {
                tab.CwdDepth = tab.CwdDepth - 1
                tab.CwdInode = tab.CwdStack[tab.CwdDepth]
                tab.CwdPathLen = tab.CwdPathLens[tab.CwdDepth]
            }
            return
        }
        var stat BasaltFsStat = default
        let baseInode = if tab.Input[argStart] == 47U {
            0U
        } else {
            tab.CwdInode
        }
        let st = BasaltDesktopFs.LookupSlice(fs, tab.Input, argStart, argLen, out stat, baseInode)
        if st != SipServiceProtocol.RpcOk {
            PushRpcError(tab, "file cd failed", st)
            return
        }
        if !stat.IsDirectory {
            tab.PushLiteral("ERR: not a directory")
            return
        }
        if tab.Input[argStart] == 47U {
            tab.CwdDepth = 0
            tab.CwdStack[0] = 0U
            tab.CwdPathLens[0] = 1
            tab.CwdDepth = 1
            tab.CwdInode = stat.Inode
            tab.CwdPathLen = 0
            BasaltDesktopFormat.AppendSlice(
                tab.CwdPath,
                ref tab.CwdPathLen,
                tab.CwdPath.Length,
                tab.Input,
                argStart,
                argLen
            )
            return
        }
        if tab.CwdDepth >= TerminalTab.MaxCwdDepth {
            tab.PushLiteral("ERR: max directory depth")
            return
        }
        tab.CwdStack[tab.CwdDepth] = tab.CwdInode
        tab.CwdPathLens[tab.CwdDepth] = tab.CwdPathLen
        tab.CwdDepth = tab.CwdDepth + 1
        tab.CwdInode = stat.Inode
        if tab.CwdPathLen > 1 && tab.CwdPathLen < tab.CwdPath.Length {
            tab.CwdPath[tab.CwdPathLen] = 47U
            tab.CwdPathLen = tab.CwdPathLen + 1
        }
        BasaltDesktopFormat.AppendSlice(
            tab.CwdPath,
            ref tab.CwdPathLen,
            tab.CwdPath.Length,
            tab.Input,
            argStart,
            argLen
        )
    }

    /// Reads and prints up to 2 KB of a file relative to <paramref name="tab"/>'s working directory.
    /// @param tab Active terminal tab.
    /// @param fs Optional scoped filesystem facade.
    /// @param argStart Start offset of path argument.
    /// @param argLen Length of path argument.
    private func RunCat(tab TerminalTab, fs BasaltFs?, argStart int32, argLen int32) void {
        if fs == nil {
            tab.PushLiteral("ERR: storage.app not granted")
            return
        }
        if argLen <= 0 {
            tab.PushLiteral("Usage: file read <file>")
            return
        }
        var stat BasaltFsStat = default
        let baseInode = if tab.Input[argStart] == 47U {
            0U
        } else {
            tab.CwdInode
        }
        let st = BasaltDesktopFs.LookupSlice(fs, tab.Input, argStart, argLen, out stat, baseInode)
        if st != SipServiceProtocol.RpcOk {
            PushRpcError(tab, "file read lookup failed", st)
            return
        }
        if !stat.IsFile {
            tab.PushLiteral("ERR: target is a directory")
            return
        }
        if stat.Length == 0UL {
            tab.PushLiteral("(empty file)")
            return
        }
        var got int32 = 0
        let rSt = BasaltDesktopFs.ReadRangeByInode(fs, stat.Inode, 0UL, _readBuf, _readBuf.Length, out got)
        if rSt != SipServiceProtocol.RpcOk {
            PushRpcError(tab, "file read failed", rSt)
            return
        }
        var pos int32 = 0
        var lines int32 = 0
        while pos < got && lines < 32 {
            var lineLen int32 = 0
            while pos < got && lineLen < TerminalTab.LineStride {
                let ch = _readBuf[pos]
                pos = pos + 1
                if ch == 10U {
                    break
                }
                if ch == 13U {
                    continue
                }
                _out[lineLen] = if ch >= 32U && ch <= 126U {
                    ch
                } else {
                    46U
                }
                lineLen = lineLen + 1
            }
            tab.PushSlice(_out, 0, lineLen)
            lines = lines + 1
        }
    }

    /// Writes text into a named file inside <paramref name="tab"/>'s working directory (`write <file> <text>`).
    /// @param tab Active terminal tab.
    /// @param fs Optional scoped filesystem facade.
    /// @param argStart Start offset of arguments.
    /// @param argLen Combined arguments length.
    private func RunWrite(tab TerminalTab, fs BasaltFs?, argStart int32, argLen int32) void {
        if fs == nil {
            tab.PushLiteral("ERR: storage.app not granted")
            return
        }
        var nameEnd = argStart
        let end = argStart + argLen
        while nameEnd < end && tab.Input[nameEnd] != 32U {
            nameEnd = nameEnd + 1
        }
        let nameLen = nameEnd - argStart
        if nameLen <= 0 {
            tab.PushLiteral("Usage: file write <file> <text>")
            return
        }
        var bodyStart = nameEnd
        while bodyStart < end && tab.Input[bodyStart] == 32U {
            bodyStart = bodyStart + 1
        }
        let bodyLen = end - bodyStart
        var dataLen int32 = 0
        if bodyLen > 0 {
            BasaltDesktopFormat.AppendSlice(_out, ref dataLen, _out.Length - 1, tab.Input, bodyStart, bodyLen)
        }
        BasaltDesktopFormat.AppendChar(_out, ref dataLen, _out.Length, 10U)
        let st = BasaltDesktopFs.WriteFileSlice(fs, tab.CwdInode, tab.Input, argStart, nameLen, _out, 0, dataLen)
        if st != SipServiceProtocol.RpcOk {
            PushRpcError(tab, "write failed", st)
            return
        }
        tab.PushLiteral("OK")
    }

    /// Creates a subdirectory inside <paramref name="tab"/>'s working directory.
    /// @param tab Active terminal tab.
    /// @param fs Optional scoped filesystem facade.
    /// @param argStart Start offset of directory name.
    /// @param argLen Directory name byte length.
    private func RunMkdir(tab TerminalTab, fs BasaltFs?, argStart int32, argLen int32) void {
        if fs == nil {
            tab.PushLiteral("ERR: storage.app not granted")
            return
        }
        if argLen <= 0 {
            tab.PushLiteral("Usage: file mkdir <dir>")
            return
        }
        var created uint32 = 0U
        let st = BasaltDesktopFs.MkdirSlice(fs, tab.CwdInode, tab.Input, argStart, argLen, out created)
        if st != SipServiceProtocol.RpcOk {
            PushRpcError(tab, "mkdir failed", st)
            return
        }
        tab.PushLiteral("OK")
    }

    /// Removes a regular file or empty subdirectory inside <paramref name="tab"/>'s working directory (`file remove <path>`).
    /// @param tab Active terminal tab.
    /// @param fs Optional scoped filesystem facade.
    /// @param argStart Start offset of name argument.
    /// @param argLen Name byte length.
    private func RunFileRemove(tab TerminalTab, fs BasaltFs?, argStart int32, argLen int32) void {
        if fs == nil {
            tab.PushLiteral("ERR: storage.app not granted")
            return
        }
        if argLen <= 0 {
            tab.PushLiteral("Usage: file remove <path>")
            return
        }
        var stat BasaltFsStat = default
        let stLookup = BasaltDesktopFs.LookupSlice(fs, tab.Input, argStart, argLen, out stat, tab.CwdInode)
        if stLookup != SipServiceProtocol.RpcOk {
            PushRpcError(tab, "file remove failed", stLookup)
            return
        }
        let st = if stat.IsDirectory {
            BasaltDesktopFs.RemoveDirectorySlice(fs, tab.CwdInode, tab.Input, argStart, argLen)
        } else {
            BasaltDesktopFs.RemoveFileSlice(fs, tab.CwdInode, tab.Input, argStart, argLen)
        }
        if st != SipServiceProtocol.RpcOk {
            PushRpcError(tab, "file remove failed", st)
            return
        }
        tab.PushLiteral("OK")
    }

    /// Prints inode metadata for a scoped path.
    /// @param tab Active terminal tab.
    /// @param fs Optional scoped filesystem facade.
    /// @param argStart Start offset of path argument.
    /// @param argLen Path byte length.
    private func RunStat(tab TerminalTab, fs BasaltFs?, argStart int32, argLen int32) void {
        if fs == nil {
            tab.PushLiteral("ERR: storage.app not granted")
            return
        }
        if argLen <= 0 {
            tab.PushLiteral("Usage: file stat <path>")
            return
        }
        var stat BasaltFsStat = default
        let baseInode = if tab.Input[argStart] == 47U {
            0U
        } else {
            tab.CwdInode
        }
        let st = BasaltDesktopFs.LookupSlice(fs, tab.Input, argStart, argLen, out stat, baseInode)
        if st != SipServiceProtocol.RpcOk {
            PushRpcError(tab, "stat failed", st)
            return
        }
        var len int32 = 0
        BasaltDesktopFormat.AppendLiteral(_out, ref len, TerminalTab.LineStride, "inode=")
        BasaltDesktopFormat.AppendU32(_out, ref len, TerminalTab.LineStride, stat.Inode)
        BasaltDesktopFormat.AppendLiteral(
            _out,
            ref len,
            TerminalTab.LineStride,
            if stat.IsDirectory {
                " kind=dir size="
            } else {
                " kind=file size="
            }
        )
        BasaltDesktopFormat.AppendU64(_out, ref len, TerminalTab.LineStride, stat.Length)
        tab.PushSlice(_out, 0, len)
    }

    /// Flushes scoped filesystem metadata to storage via `BasaltFs.Sync`.
    /// @param tab Active terminal tab.
    /// @param fs Optional scoped filesystem facade.
    private func RunSync(tab TerminalTab, fs BasaltFs?) void {
        if fs == nil {
            tab.PushLiteral("ERR: storage.app not granted")
            return
        }
        let st = fs.Sync()
        if st != SipServiceProtocol.RpcOk {
            PushRpcError(tab, "sync failed", st)
            return
        }
        tab.PushLiteral("Synced")
    }

    /// Prints registered Supervisor services fetched read-only via `UI.SHELL`.
    /// @param tab Active terminal tab.
    /// @param shell Optional connected `UI.SHELL` client.
    private func RunServices(tab TerminalTab, shell BasaltShellClient?) void {
        if shell == nil {
            tab.PushLiteral("ERR: UI.SHELL not connected")
            return
        }
        var cnt int32 = 0
        let st = shell.ListServices(_svcs, out cnt)
        if st != SipServiceProtocol.RpcOk {
            PushRpcError(tab, "services failed", st)
            return
        }
        var i int32 = 0
        while i < cnt {
            var len int32 = 0
            BasaltDesktopFormat.AppendTag(_out, ref len, TerminalTab.LineStride, _svcs[i].ServiceTag)
            while len < 10 {
                BasaltDesktopFormat.AppendChar(_out, ref len, TerminalTab.LineStride, 32U)
            }
            BasaltDesktopFormat.AppendLiteral(
                _out,
                ref len,
                TerminalTab.LineStride,
                if _svcs[i].IsHealthy {
                    "online  rst="
                } else {
                    "offline rst="
                }
            )
            BasaltDesktopFormat.AppendU32(_out, ref len, TerminalTab.LineStride, _svcs[i].RestartCount)
            tab.PushSlice(_out, 0, len)
            i = i + 1
        }
    }

    /// Prints installed packages fetched read-only via `UI.SHELL`.
    /// @param tab Active terminal tab.
    /// @param shell Optional connected `UI.SHELL` client.
    private func RunPackages(tab TerminalTab, shell BasaltShellClient?) void {
        if shell == nil {
            tab.PushLiteral("ERR: UI.SHELL not connected")
            return
        }
        var cnt int32 = 0
        let st = shell.ListPackages(_pkgs, out cnt)
        if st != SipServiceProtocol.RpcOk {
            PushRpcError(tab, "pkgs failed", st)
            return
        }
        var i int32 = 0
        while i < cnt {
            var len int32 = 0
            let idLen = _pkgs[i].CopyIdAscii(_tmp, 0, 32)
            BasaltDesktopFormat.AppendSlice(_out, ref len, TerminalTab.LineStride, _tmp, 0, idLen)
            BasaltDesktopFormat.AppendLiteral(_out, ref len, TerminalTab.LineStride, "  ")
            BasaltDesktopFormat.AppendCapabilities(_out, ref len, TerminalTab.LineStride, _pkgs[i].Capabilities)
            tab.PushSlice(_out, 0, len)
            i = i + 1
        }
    }

    /// Prints active compositor windows fetched read-only via `UI.SHELL`.
    /// @param tab Active terminal tab.
    /// @param shell Optional connected `UI.SHELL` client.
    private func RunWindows(tab TerminalTab, shell BasaltShellClient?) void {
        if shell == nil {
            tab.PushLiteral("ERR: UI.SHELL not connected")
            return
        }
        var cnt int32 = 0
        let st = shell.ListWindows(_wins, out cnt)
        if st != SipServiceProtocol.RpcOk {
            PushRpcError(tab, "windows failed", st)
            return
        }
        var i int32 = 0
        while i < cnt {
            var len int32 = 0
            BasaltDesktopFormat.AppendChar(_out, ref len, TerminalTab.LineStride, 35U)
            BasaltDesktopFormat.AppendU32(_out, ref len, TerminalTab.LineStride, _wins[i].WindowId)
            BasaltDesktopFormat.AppendChar(_out, ref len, TerminalTab.LineStride, 32U)
            BasaltDesktopFormat.AppendWindowState(_out, ref len, TerminalTab.LineStride, _wins[i].WindowState)
            BasaltDesktopFormat.AppendChar(_out, ref len, TerminalTab.LineStride, 32U)
            let tLen = _wins[i].CopyTitleAscii(_tmp, 0, 48)
            BasaltDesktopFormat.AppendSlice(_out, ref len, TerminalTab.LineStride, _tmp, 0, tLen)
            tab.PushSlice(_out, 0, len)
            i = i + 1
        }
    }

    /// Reads or writes the shared `UI.SHELL` desktop clipboard (`clip [text]`).
    /// @param tab Active terminal tab.
    /// @param shell Optional connected `UI.SHELL` client.
    /// @param argStart Start offset of optional text argument.
    /// @param argLen Length of optional text argument.
    private func RunClip(tab TerminalTab, shell BasaltShellClient?, argStart int32, argLen int32) void {
        if shell == nil {
            tab.PushLiteral("ERR: UI.SHELL not connected")
            return
        }
        if argLen > 0 {
            var seq uint32 = 0U
            let st = shell.SetClipboardText(tab.Input, argStart, argLen, out seq)
            if st != SipServiceProtocol.RpcOk {
                PushRpcError(tab, "clip set failed", st)
                return
            }
            tab.PushLiteral("Copied to clipboard")
            return
        }
        var got int32 = 0
        var seq uint32 = 0U
        let st = shell.GetClipboardText(_clipBuf, 0, _clipBuf.Length, out got, out seq, 0U)
        if st != SipServiceProtocol.RpcOk {
            PushRpcError(tab, "clip get failed", st)
            return
        }
        if got <= 0 {
            tab.PushLiteral("(clipboard empty)")
            return
        }
        tab.PushSlice(_clipBuf, 0, got)
    }

    /// Opens the shell-mediated file picker (`pick`) and stores the pending picker ID for async polling.
    /// @param tab Active terminal tab.
    /// @param shell Optional connected `UI.SHELL` client.
    /// @param winId Active terminal window identifier.
    /// @param pendingPickerId Updated with the assigned picker identifier on success.
    private func RunPick(tab TerminalTab, shell BasaltShellClient?, winId uint32, ref pendingPickerId uint32) void {
        if shell == nil {
            tab.PushLiteral("ERR: UI.SHELL not connected")
            return
        }
        var id uint32 = 0U
        let st = shell.BeginFilePicker(
            VulkanCapsuleProtocol.FilePickerModeOpenFile,
            winId,
            "Open file in Terminal",
            "/data",
            out id
        )
        if st != SipServiceProtocol.RpcOk {
            PushRpcError(tab, "pick failed", st)
            return
        }
        pendingPickerId = id
        tab.PushLiteral("File picker opened...")
    }

    /// Opens the topmost trusted permission prompt (`perm`) and stores the pending prompt ID for async polling.
    /// @param tab Active terminal tab.
    /// @param shell Optional connected `UI.SHELL` client.
    /// @param winId Active terminal window identifier.
    /// @param pendingPermId Updated with the assigned prompt identifier on success.
    private func RunPerm(tab TerminalTab, shell BasaltShellClient?, winId uint32, ref pendingPermId uint32) void {
        if shell == nil {
            tab.PushLiteral("ERR: UI.SHELL not connected")
            return
        }
        var id uint32 = 0U
        let st = shell.BeginPermissionRequest(
            VulkanCapsuleProtocol.PermissionKindReadFolder,
            winId,
            BasaltAppIconKind.Terminal,
            "Terminal",
            "basalt.terminal",
            "/data",
            out id
        )
        if st != SipServiceProtocol.RpcOk {
            PushRpcError(tab, "perm failed", st)
            return
        }
        pendingPermId = id
        tab.PushLiteral("Access request opened...")
    }

    /// Prints the per-tab command history list.
    /// @param tab Active terminal tab.
    private func RunHistory(tab TerminalTab) void {
        let avail = if tab.HistoryTotal < TerminalTab.MaxHistory {
            tab.HistoryTotal
        } else {
            TerminalTab.MaxHistory
        }
        let oldest = tab.HistoryTotal - avail
        var i int32 = 0
        while i < avail {
            let num = oldest + i
            let slot = num % TerminalTab.MaxHistory
            var len int32 = 0
            BasaltDesktopFormat.AppendU32(_out, ref len, TerminalTab.LineStride, uint32(num + 1))
            BasaltDesktopFormat.AppendLiteral(_out, ref len, TerminalTab.LineStride, "  ")
            BasaltDesktopFormat.AppendSlice(
                _out,
                ref len,
                TerminalTab.LineStride,
                tab.History,
                slot * TerminalTab.MaxInput,
                tab.HistoryLens[slot]
            )
            tab.PushSlice(_out, 0, len)
            i = i + 1
        }
    }

    /// Compares a command slice against an ASCII literal ignoring case.
    /// @param buf Input buffer.
    /// @param off Start index.
    /// @param len Token length.
    /// @param literal Target command literal.
    /// @returns True when matched.
    private func MatchCmd(
        buf[]uint8,
        off int32,
        len int32,
        literal string
    ) bool -> BasaltDesktopFormat.SliceEqualsLiteralIgnoreCase(buf, off, len, literal)

    /// Formats a signed RPC error code into <paramref name="tab"/>'s scrollback.
    /// @param tab Active terminal tab.
    /// @param prefix Error prefix literal.
    /// @param code Signed RPC status code.
    private func PushRpcError(tab TerminalTab, prefix string, code int32) void {
        var len int32 = 0
        BasaltDesktopFormat.AppendLiteral(_out, ref len, TerminalTab.LineStride, "ERR: ")
        BasaltDesktopFormat.AppendLiteral(_out, ref len, TerminalTab.LineStride, prefix)
        BasaltDesktopFormat.AppendLiteral(_out, ref len, TerminalTab.LineStride, " (")
        if code < 0 {
            BasaltDesktopFormat.AppendChar(_out, ref len, TerminalTab.LineStride, 45U)
            BasaltDesktopFormat.AppendU32(_out, ref len, TerminalTab.LineStride, uint32(0 - code))
        } else {
            BasaltDesktopFormat.AppendU32(_out, ref len, TerminalTab.LineStride, uint32(code))
        }
        BasaltDesktopFormat.AppendChar(_out, ref len, TerminalTab.LineStride, 41U)
        tab.PushSlice(_out, 0, len)
    }
}
