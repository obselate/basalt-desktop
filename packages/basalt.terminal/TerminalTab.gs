package Basalt.App.Terminal

import Basalt.Desktop.Sdk

/// Instance-scoped independent terminal tab owning its own 256-line scrollback ring, editable input buffer with cursor, 32-entry history ring, and working directory stack.
public class TerminalTab {
    /// Circular scrollback capacity in lines.
    public const MaxLines int32 = 256

    /// Maximum ASCII bytes per scrollback line.
    public const LineStride int32 = 96

    /// Maximum editable command input length.
    public const MaxInput int32 = 80

    /// Maximum entries stored in per-tab command history.
    public const MaxHistory int32 = 32

    /// Maximum directory traversal stack depth.
    public const MaxCwdDepth int32 = 24

    /// Circular scrollback ASCII storage (`MaxLines * LineStride`).
    public var Lines[]uint8 = [24576]uint8{}

    /// Valid lengths per scrollback slot.
    public var LineLens[]int32 = [256]int32{}

    /// Monotonic total lines ever appended to this tab.
    public var LineTotal int32 = 0

    /// Vertical scrollback offset in lines from the bottom (`0` = live bottom).
    public var ScrollBack int32 = 0

    /// Active command line input buffer.
    public var Input[]uint8 = [80]uint8{}

    /// Valid length of <see cref="Input"/>.
    public var InputLen int32 = 0

    /// Cursor insertion offset (`0..InputLen`) inside <see cref="Input"/>.
    public var Cursor int32 = 0

    /// Circular command history storage (`MaxHistory * MaxInput`).
    public var History[]uint8 = [2560]uint8{}

    /// Valid lengths per history slot.
    public var HistoryLens[]int32 = [32]int32{}

    /// Monotonic total history entries pushed.
    public var HistoryTotal int32 = 0

    /// Active history browsing offset (`-1` when typing fresh input, `0..avail-1` from newest).
    public var HistoryBrowse int32 = -1

    /// Current working directory inode (`0` = scoped app root).
    public var CwdInode uint32 = 0U

    /// Directory inode stack for `cd ..`.
    public var CwdStack[]uint32 = [24]uint32{}

    /// Path length checkpoints matching <see cref="CwdStack"/>.
    public var CwdPathLens[]int32 = [24]int32{}

    /// Current working directory stack depth.
    public var CwdDepth int32 = 0

    /// Current working directory ASCII path string.
    public var CwdPath[]uint8 = [128]uint8{}

    /// Valid byte length in <see cref="CwdPath"/>.
    public var CwdPathLen int32 = 1

    /// Reusable 96-byte formatting scratch buffer.
    private var _fmt[]uint8 = [96]uint8{}

    /// Initializes a new independent terminal tab rooted at `/`.
    public init() {
        CwdPath[0] = 47U
        CwdPathLen = 1
        ResetScrollback()
    }

    /// Resets the scrollback buffer with the ready banner.
    public func ResetScrollback() void {
        LineTotal = 0
        ScrollBack = 0
        PushLiteral("Basalt Terminal ready (scoped /apps/basalt.terminal). Type 'help' or 'file list'.")
    }

    /// Appends a literal ASCII line to the circular scrollback ring.
    /// @param text Short ASCII line literal.
    public func PushLiteral(text string) void {
        var len int32 = 0
        BasaltDesktopFormat.AppendLiteral(_fmt, ref len, LineStride, text)
        PushSlice(_fmt, 0, len)
    }

    /// Appends an ASCII byte slice to the circular scrollback ring.
    /// @param src Source ASCII byte buffer.
    /// @param off Start index in <paramref name="src"/>.
    /// @param len Valid byte length.
    public func PushSlice(src[]uint8, off int32, len int32) void {
        let slot = LineTotal % MaxLines
        let baseOff = slot * LineStride
        let cnt = if len > LineStride {
            LineStride
        } else if len < 0 {
            0
        } else {
            len
        }
        var i int32 = 0
        while i < cnt {
            Lines[baseOff + i] = src[off + i]
            i = i + 1
        }
        LineLens[slot] = cnt
        LineTotal = LineTotal + 1
    }

    /// Computes exact clamped `[firstLineIdx, endLineIdx)` bounds for <paramref name="maxRows"/> visible rows without modulo overwrite or snap-back.
    /// @param maxRows Number of visible rows fitting in the terminal viewport.
    /// @param outFirst Receives the inclusive first monotonic line index to draw.
    /// @param outEnd Receives the exclusive end monotonic line index to draw.
    public func ComputeVisibleRange(maxRows int32, out outFirst int32, out outEnd int32) void {
        let effRows = if maxRows < 1 {
            1
        } else {
            maxRows
        }
        let oldest = if LineTotal > MaxLines {
            LineTotal - MaxLines
        } else {
            0
        }
        let avail = LineTotal - oldest
        let maxScroll = if avail > effRows {
            avail - effRows
        } else {
            0
        }
        if ScrollBack < 0 {
            ScrollBack = 0
        } else if ScrollBack > maxScroll {
            ScrollBack = maxScroll
        }
        outEnd = LineTotal - ScrollBack
        let rawFirst = outEnd - effRows
        outFirst = if rawFirst < oldest {
            oldest
        } else {
            rawFirst
        }
    }

    /// Adjusts <see cref="ScrollBack"/> by <paramref name="deltaLines"/> clamped safely within retained scrollback.
    /// @param deltaLines Positive to scroll up into history, negative to scroll toward bottom.
    /// @param maxRows Visible row count in the viewport.
    /// @returns True when scroll position changed.
    public func ScrollBy(deltaLines int32, maxRows int32) bool {
        let oldest = if LineTotal > MaxLines {
            LineTotal - MaxLines
        } else {
            0
        }
        let avail = LineTotal - oldest
        let effRows = if maxRows < 1 {
            1
        } else {
            maxRows
        }
        let maxScroll = if avail > effRows {
            avail - effRows
        } else {
            0
        }
        var next = ScrollBack + deltaLines
        if next < 0 {
            next = 0
        } else if next > maxScroll {
            next = maxScroll
        }
        if next == ScrollBack {
            return false
        }
        ScrollBack = next
        return true
    }

    /// Records the current command line into the per-tab history ring.
    /// @param cmd Source command byte buffer.
    /// @param len Valid command byte length.
    public func PushHistory(cmd[]uint8, len int32) void {
        if len <= 0 {
            return
        }
        let cnt = if len > MaxInput {
            MaxInput
        } else {
            len
        }
        let slot = HistoryTotal % MaxHistory
        var i int32 = 0
        while i < cnt {
            History[(slot * MaxInput) + i] = cmd[i]
            i = i + 1
        }
        HistoryLens[slot] = cnt
        HistoryTotal = HistoryTotal + 1
        HistoryBrowse = -1
    }

    /// Inserts one printable ASCII byte at <see cref="Cursor"/>.
    /// @param ch Printable ASCII byte (`32..126`).
    /// @returns True when inserted.
    public func InsertChar(ch uint8) bool {
        if InputLen >= MaxInput {
            return false
        }
        var i = InputLen
        while i > Cursor {
            Input[i] = Input[i - 1]
            i = i - 1
        }
        Input[Cursor] = ch
        InputLen = InputLen + 1
        Cursor = Cursor + 1
        HistoryBrowse = -1
        return true
    }

    /// Deletes the character immediately before <see cref="Cursor"/>.
    /// @returns True when modified.
    public func Backspace() bool {
        if Cursor <= 0 || InputLen <= 0 {
            return false
        }
        var i = Cursor - 1
        while (i + 1) < InputLen {
            Input[i] = Input[i + 1]
            i = i + 1
        }
        InputLen = InputLen - 1
        Cursor = Cursor - 1
        HistoryBrowse = -1
        return true
    }

    /// Deletes the character at <see cref="Cursor"/>.
    /// @returns True when modified.
    public func DeleteAtCursor() bool {
        if Cursor >= InputLen || InputLen <= 0 {
            return false
        }
        var i = Cursor
        while (i + 1) < InputLen {
            Input[i] = Input[i + 1]
            i = i + 1
        }
        InputLen = InputLen - 1
        HistoryBrowse = -1
        return true
    }

    /// Steps backward (`older=true`) or forward (`older=false`) through command history.
    /// @param older True for Up arrow, false for Down arrow.
    /// @returns True when input buffer changed.
    public func BrowseHistory(older bool) bool {
        let avail = if HistoryTotal < MaxHistory {
            HistoryTotal
        } else {
            MaxHistory
        }
        if avail == 0 {
            return false
        }
        if older {
            if HistoryBrowse + 1 >= avail {
                return false
            }
            HistoryBrowse = HistoryBrowse + 1
        } else {
            if HistoryBrowse < 0 {
                return false
            }
            HistoryBrowse = HistoryBrowse - 1
            if HistoryBrowse < 0 {
                InputLen = 0
                Cursor = 0
                return true
            }
        }
        let slot = (HistoryTotal - 1 - HistoryBrowse) % MaxHistory
        let hLen = HistoryLens[slot]
        var i int32 = 0
        while i < hLen && i < MaxInput {
            Input[i] = History[(slot * MaxInput) + i]
            i = i + 1
        }
        InputLen = hLen
        Cursor = hLen
        return true
    }
}
