package Basalt.App.Files

import Basalt.Desktop.Sdk
import Basalt.Sdk
import Basalt.Sip.Common

/// Instance-scoped filesystem browser model decoding `FsOpListDirUtf8` entries via `BasaltFs.TryDecodeDirEntry` with pagination, directory traversal, file preview, and named create/mkdir/delete.
public class FilesModel {
    /// Maximum ASCII bytes stored per directory entry name.
    public const NameStride int32 = 48

    /// Upper anti-DoS cap on paginated entries loaded for one directory.
    private const MaxEntriesCap int32 = 512

    /// Maximum directory navigation stack depth.
    private const MaxNavDepth int32 = 32

    /// Maximum file preview bytes loaded into memory.
    public const MaxPreviewBytes int32 = 2048

    /// Active directory inode (`0` is scoped app root).
    public var CurInode uint32 = 0U

    /// Current navigation stack depth (`0` = root).
    public var Depth int32 = 0

    /// Cached entry inode identifiers.
    public var EntryInodes[]uint32 = [32]uint32{}

    /// Cached entry kinds (`1`=directory, `2`=regular file).
    public var EntryKinds[]uint32 = [32]uint32{}

    /// Cached entry byte lengths.
    public var EntrySizes[]uint64 = [32]uint64{}

    /// Cached entry ASCII names (`_entryCap * NameStride`).
    public var EntryNames[]uint8 = [1536]uint8{}

    /// Valid byte lengths per cached entry name.
    public var EntryNameLens[]int32 = [32]int32{}

    /// Number of valid entries in the active directory.
    public var EntryCount int32 = 0

    /// Currently selected entry index.
    public var Selected int32 = 0

    /// Top visible scroll entry index.
    public var Scroll int32 = 0

    /// Current path display ASCII buffer.
    public var PathBuf[]uint8 = [128]uint8{}

    /// Valid byte length of <see cref="PathBuf"/>.
    public var PathLen int32 = 1

    /// Live preview payload buffer for the selected regular file.
    public var PreviewBuf[]uint8 = [2048]uint8{}

    /// Valid byte length in <see cref="PreviewBuf"/>.
    public var PreviewLen int32 = 0

    /// Total byte length of the currently previewed file.
    public var PreviewTotalBytes uint64 = 0UL

    /// True when the currently previewed file contains non-printable binary bytes.
    public var PreviewIsBinary bool = false

    /// Status or diagnostic message buffer rendered in the footer.
    public var StatusBuf[]uint8 = [96]uint8{}

    /// Valid byte length of <see cref="StatusBuf"/>.
    public var StatusLen int32 = 0

    /// Current allocated capacity of the growable directory entry arrays.
    private var _entryCap int32 = 32

    /// Parent directory inode stack for upward navigation.
    private var _dirStack[]uint32 = [32]uint32{}

    /// Path length checkpoints matching <see cref="_dirStack"/>.
    private var _pathLenStack[]int32 = [32]int32{}

    /// Reusable 4 KB scratch buffer for `ListDirRaw` pages.
    private var _dirBuf[]uint8 = [4096]uint8{}

    /// Reusable default text content written into newly created files.
    private var _defaultNote[]uint8 = [32]uint8{}

    /// Valid length of <see cref="_defaultNote"/>.
    private var _defaultNoteLen int32 = 0

    /// Initializes a new file browser model rooted at scoped inode `0`.
    public init() {
        PathBuf[0] = 47U
        PathLen = 1
        var nLen int32 = 0
        BasaltDesktopFormat.AppendLiteral(_defaultNote, ref nLen, _defaultNote.Length, "Basalt Files note\n")
        _defaultNoteLen = nLen
    }

    /// Initializes the browser at `/data` if present in <paramref name="fs"/>, or falls back cleanly to scoped root inode `0`.
    /// @param fs Optional scoped filesystem facade.
    public func Initialize(fs BasaltFs?) void {
        CurInode = 0U
        Depth = 0
        PathBuf[0] = 47U
        PathLen = 1
        if fs == nil {
            SetStatus("No scoped storage capability")
            return
        }
        var stat BasaltFsStat = default
        if fs.Lookup("/data", out stat, 0U) == SipServiceProtocol.RpcOk && stat.IsDirectory {
            _dirStack[0] = 0U
            _pathLenStack[0] = 1
            Depth = 1
            CurInode = stat.Inode
            PathLen = 0
            BasaltDesktopFormat.AppendLiteral(PathBuf, ref PathLen, PathBuf.Length, "/data")
        }
        Refresh(fs)
        if EntryCount == 0 {
            SeedStarterEntries(fs)
            Refresh(fs)
        }
    }

    /// Seeds a starter `Notes` folder and `Welcome.txt` when the scoped app directory is empty on first launch.
    /// @param fs Scoped filesystem facade.
    private func SeedStarterEntries(fs BasaltFs) void {
        let dirName = [16]uint8{}
        var dirNameLen int32 = 0
        BasaltDesktopFormat.AppendLiteral(dirName, ref dirNameLen, dirName.Length, "Notes")
        var created uint32 = 0U
        let _ = BasaltDesktopFs.MkdirSlice(fs, CurInode, dirName, 0, dirNameLen, out created)

        let fileName = [16]uint8{}
        var fileNameLen int32 = 0
        BasaltDesktopFormat.AppendLiteral(fileName, ref fileNameLen, fileName.Length, "Welcome.txt")
        let body = [224]uint8{}
        var bodyLen int32 = 0
        BasaltDesktopFormat.AppendLiteral(
            body,
            ref bodyLen,
            body.Length,
            "Welcome to Basalt Files.\nThis app runs inside its storage.app sandbox (/apps/basalt.files/data).\nUse File or Dir to create items persisted on BasaltFS.\n"
        )
        let _ = BasaltDesktopFs.WriteFileSlice(fs, CurInode, fileName, 0, fileNameLen, body, 0, bodyLen)
        let _ = fs.Sync()
    }

    /// Reads all paginated entries of <see cref="CurInode"/> via `ListDirRaw` and `BasaltFs.TryDecodeDirEntry`.
    /// @param fs Optional scoped filesystem facade.
    public func Refresh(fs BasaltFs?) void {
        EntryCount = 0
        PreviewLen = 0
        PreviewTotalBytes = 0UL
        PreviewIsBinary = false
        if fs == nil {
            SetStatus("Storage unavailable")
            return
        }
        var cursor uint64 = 0UL
        var pages int32 = 0
        while pages < 32 && EntryCount < MaxEntriesCap {
            var count uint32 = 0U
            var nextCursor uint64 = 0UL
            let st = fs.ListDirRaw(CurInode, cursor, _dirBuf, out count, out nextCursor)
            if st != SipServiceProtocol.RpcOk {
                SetStatusWithCode("List failed: err ", st)
                break
            }
            var off int32 = 0
            var decoded uint32 = 0U
            while decoded < count && EntryCount < MaxEntriesCap {
                var entry BasaltDirEntry = default
                if !BasaltFs.TryDecodeDirEntry(_dirBuf, _dirBuf.Length, ref off, out entry) {
                    break
                }
                if EnsureEntryCapacity(EntryCount + 1) {
                    let slot = EntryCount
                    EntryInodes[slot] = entry.Inode
                    EntryKinds[slot] = entry.Kind
                    EntrySizes[slot] = entry.ByteLength
                    let copyLen = if entry.NameLength > NameStride {
                        NameStride
                    } else {
                        entry.NameLength
                    }
                    var k int32 = 0
                    while k < copyLen {
                        EntryNames[(slot * NameStride) + k] = _dirBuf[entry.NameOffset + k]
                        k = k + 1
                    }
                    EntryNameLens[slot] = copyLen
                    EntryCount = slot + 1
                }
                decoded = decoded + 1U
            }
            if nextCursor == 0UL || nextCursor == cursor {
                break
            }
            cursor = nextCursor
            pages = pages + 1
        }
        SortEntriesDirectoriesFirst()
        if Selected >= EntryCount {
            Selected = if EntryCount > 0 {
                EntryCount - 1
            } else {
                0
            }
        }
        if Scroll > Selected {
            Scroll = Selected
        }
        LoadSelectedPreview(fs)
        StatusLen = 0
        BasaltDesktopFormat.AppendU32(StatusBuf, ref StatusLen, StatusBuf.Length, uint32(EntryCount))
        BasaltDesktopFormat.AppendLiteral(StatusBuf, ref StatusLen, StatusBuf.Length, " item(s)")
    }

    /// Enters the selected subdirectory or reloads the preview of the selected regular file.
    /// @param fs Optional scoped filesystem facade.
    public func OpenSelected(fs BasaltFs?) void {
        if fs == nil || Selected < 0 || Selected >= EntryCount {
            return
        }
        if EntryKinds[Selected] == 1U {
            if Depth >= MaxNavDepth {
                SetStatus("Max folder depth reached")
                return
            }
            _dirStack[Depth] = CurInode
            _pathLenStack[Depth] = PathLen
            Depth = Depth + 1
            CurInode = EntryInodes[Selected]
            if PathLen > 1 && PathLen < PathBuf.Length {
                PathBuf[PathLen] = 47U
                PathLen = PathLen + 1
            }
            BasaltDesktopFormat.AppendSlice(
                PathBuf,
                ref PathLen,
                PathBuf.Length,
                EntryNames,
                Selected * NameStride,
                EntryNameLens[Selected]
            )
            Selected = 0
            Scroll = 0
            Refresh(fs)
            return
        }
        LoadSelectedPreview(fs)
    }

    /// Navigates up to the parent directory when below the scoped session root.
    /// @param fs Optional scoped filesystem facade.
    public func GoUp(fs BasaltFs?) void {
        if fs == nil || Depth <= 0 {
            return
        }
        Depth = Depth - 1
        CurInode = _dirStack[Depth]
        PathLen = _pathLenStack[Depth]
        Selected = 0
        Scroll = 0
        Refresh(fs)
    }

    /// Loads up to <see cref="MaxPreviewBytes"/> of the currently selected regular file for display.
    /// @param fs Optional scoped filesystem facade.
    public func LoadSelectedPreview(fs BasaltFs?) void {
        PreviewLen = 0
        PreviewTotalBytes = 0UL
        PreviewIsBinary = false
        if fs == nil || Selected < 0 || Selected >= EntryCount {
            return
        }
        if EntryKinds[Selected] != 2U {
            return
        }
        PreviewTotalBytes = EntrySizes[Selected]
        if PreviewTotalBytes == 0UL {
            return
        }
        var readBytes int32 = 0
        let st = BasaltDesktopFs.ReadRangeByInode(
            fs,
            EntryInodes[Selected],
            0UL,
            PreviewBuf,
            MaxPreviewBytes,
            out readBytes
        )
        if st != SipServiceProtocol.RpcOk {
            SetStatusWithCode("Read failed: err ", st)
            return
        }
        PreviewLen = readBytes
        var i int32 = 0
        while i < readBytes {
            let b = PreviewBuf[i]
            if b != 9U && b != 10U && b != 13U && (b < 32U || b > 126U) {
                PreviewIsBinary = true
                break
            }
            i = i + 1
        }
    }

    /// Creates a new regular file named by <paramref name="nameBuf"/> inside <see cref="CurInode"/>.
    /// @param fs Optional scoped filesystem facade.
    /// @param nameBuf ASCII leaf filename buffer.
    /// @param nameLen Valid filename length.
    public func CreateFile(fs BasaltFs?, nameBuf[]uint8, nameLen int32) void {
        if fs == nil || nameLen <= 0 {
            SetStatus("Invalid filename")
            return
        }
        let st = BasaltDesktopFs.WriteFileSlice(fs, CurInode, nameBuf, 0, nameLen, _defaultNote, 0, _defaultNoteLen)
        if st != SipServiceProtocol.RpcOk {
            SetStatusWithCode("Create file failed: err ", st)
            return
        }
        Refresh(fs)
        SetStatus("File created")
    }

    /// Creates a new subdirectory named by <paramref name="nameBuf"/> inside <see cref="CurInode"/>.
    /// @param fs Optional scoped filesystem facade.
    /// @param nameBuf ASCII directory name buffer.
    /// @param nameLen Valid directory name length.
    public func CreateDirectory(fs BasaltFs?, nameBuf[]uint8, nameLen int32) void {
        if fs == nil || nameLen <= 0 {
            SetStatus("Invalid folder name")
            return
        }
        var createdInode uint32 = 0U
        let st = BasaltDesktopFs.MkdirSlice(fs, CurInode, nameBuf, 0, nameLen, out createdInode)
        if st != SipServiceProtocol.RpcOk {
            SetStatusWithCode("Create folder failed: err ", st)
            return
        }
        Refresh(fs)
        SetStatus("Folder created")
    }

    /// Deletes the currently selected regular file or empty subdirectory.
    /// @param fs Optional scoped filesystem facade.
    public func DeleteSelected(fs BasaltFs?) void {
        if fs == nil || Selected < 0 || Selected >= EntryCount {
            return
        }
        let off = Selected * NameStride
        let len = EntryNameLens[Selected]
        let st = if EntryKinds[Selected] == 1U {
            BasaltDesktopFs.RemoveDirectorySlice(fs, CurInode, EntryNames, off, len)
        } else {
            BasaltDesktopFs.RemoveFileSlice(fs, CurInode, EntryNames, off, len)
        }
        if st != SipServiceProtocol.RpcOk {
            SetStatusWithCode("Delete failed: err ", st)
            return
        }
        Refresh(fs)
        SetStatus("Deleted entry")
    }

    /// Sets a plain ASCII status message in <see cref="StatusBuf"/>.
    /// @param msg Message literal.
    public func SetStatus(msg string) void {
        StatusLen = 0
        BasaltDesktopFormat.AppendLiteral(StatusBuf, ref StatusLen, StatusBuf.Length, msg)
    }

    /// Sets a status message carrying a signed RPC error code.
    /// @param prefix Message prefix literal.
    /// @param errCode Signed RPC error code.
    private func SetStatusWithCode(prefix string, errCode int32) void {
        StatusLen = 0
        BasaltDesktopFormat.AppendLiteral(StatusBuf, ref StatusLen, StatusBuf.Length, prefix)
        if errCode < 0 {
            BasaltDesktopFormat.AppendChar(StatusBuf, ref StatusLen, StatusBuf.Length, 45U)
            BasaltDesktopFormat.AppendU32(StatusBuf, ref StatusLen, StatusBuf.Length, uint32(0 - errCode))
        } else {
            BasaltDesktopFormat.AppendU32(StatusBuf, ref StatusLen, StatusBuf.Length, uint32(errCode))
        }
    }

    /// Sorts cached directory entries with directories (`kind == 1`) before regular files, alphabetically ignoring ASCII case.
    private func SortEntriesDirectoriesFirst() void {
        var a int32 = 0
        while a < EntryCount {
            var best = a
            var b = a + 1
            while b < EntryCount {
                if EntryShouldPrecede(b, best) {
                    best = b
                }
                b = b + 1
            }
            if best != a {
                SwapEntries(a, best)
            }
            a = a + 1
        }
    }

    /// Returns true when entry <paramref name="cand"/> should sort before <paramref name="cur"/>.
    /// @param cand Candidate entry index.
    /// @param cur Current best entry index.
    /// @returns True when <paramref name="cand"/> sorts earlier.
    private func EntryShouldPrecede(cand int32, cur int32) bool {
        let dirA = EntryKinds[cand] == 1U
        let dirB = EntryKinds[cur] == 1U
        if dirA && !dirB {
            return true
        }
        if !dirA && dirB {
            return false
        }
        let aOff = cand * NameStride
        let bOff = cur * NameStride
        let aLen = EntryNameLens[cand]
        let bLen = EntryNameLens[cur]
        let minLen = if aLen < bLen {
            aLen
        } else {
            bLen
        }
        var i int32 = 0
        while i < minLen {
            let ca = BasaltDesktopFormat.ToLowerAscii(EntryNames[aOff + i])
            let cb = BasaltDesktopFormat.ToLowerAscii(EntryNames[bOff + i])
            if ca != cb {
                return ca < cb
            }
            i = i + 1
        }
        return aLen < bLen
    }

    /// Swaps two directory entry slots in place.
    /// @param a First entry index.
    /// @param b Second entry index.
    private func SwapEntries(a int32, b int32) void {
        let ti = EntryInodes[a]
        EntryInodes[a] = EntryInodes[b]
        EntryInodes[b] = ti

        let tk = EntryKinds[a]
        EntryKinds[a] = EntryKinds[b]
        EntryKinds[b] = tk

        let ts = EntrySizes[a]
        EntrySizes[a] = EntrySizes[b]
        EntrySizes[b] = ts

        let tl = EntryNameLens[a]
        EntryNameLens[a] = EntryNameLens[b]
        EntryNameLens[b] = tl

        var c int32 = 0
        while c < NameStride {
            let ch = EntryNames[(a * NameStride) + c]
            EntryNames[(a * NameStride) + c] = EntryNames[(b * NameStride) + c]
            EntryNames[(b * NameStride) + c] = ch
            c = c + 1
        }
    }

    /// Ensures growable entry arrays hold at least <paramref name="minCap"/> items, releasing superseded arrays via `SipHeap`.
    /// @param minCap Minimum required capacity.
    /// @returns True when capacity is available.
    private func EnsureEntryCapacity(minCap int32) bool {
        if minCap <= _entryCap {
            return true
        }
        if minCap > MaxEntriesCap {
            return false
        }
        var nextCap = _entryCap * 2
        while nextCap < minCap {
            nextCap = nextCap * 2
        }
        if nextCap > MaxEntriesCap {
            nextCap = MaxEntriesCap
        }
        let nInodes = [nextCap]uint32{}
        let nKinds = [nextCap]uint32{}
        let nSizes = [nextCap]uint64{}
        let nNames = [nextCap * NameStride]uint8{}
        let nLens = [nextCap]int32{}
        var i int32 = 0
        while i < EntryCount {
            nInodes[i] = EntryInodes[i]
            nKinds[i] = EntryKinds[i]
            nSizes[i] = EntrySizes[i]
            nLens[i] = EntryNameLens[i]
            var c int32 = 0
            while c < NameStride {
                nNames[(i * NameStride) + c] = EntryNames[(i * NameStride) + c]
                c = c + 1
            }
            i = i + 1
        }
        let oInodes = EntryInodes
        let oKinds = EntryKinds
        let oSizes = EntrySizes
        let oNames = EntryNames
        let oLens = EntryNameLens
        EntryInodes = nInodes
        EntryKinds = nKinds
        EntrySizes = nSizes
        EntryNames = nNames
        EntryNameLens = nLens
        _entryCap = nextCap
        SipHeap.Release(oInodes)
        SipHeap.Release(oKinds)
        SipHeap.Release(oSizes)
        SipHeap.Release(oNames)
        SipHeap.Release(oLens)
        return true
    }
}
