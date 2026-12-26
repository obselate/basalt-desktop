package Basalt.Sip.Compositor

import Basalt.Desktop.Sdk
import Basalt.Sdk
import Basalt.Sip.Common

/// Pre-bakes a standalone anti-aliased R8_UNORM printable ASCII glyph atlas VMO for UI.COMP title-bar typography using <see cref="BitmapFont5x7"/> and <see cref="BasaltVaAllocator"/>.
public shared class CompositorFontAtlas {
    /// Number of glyph columns packed horizontally in the R8_UNORM atlas (16 cells per row).
    public const AtlasCols uint32 = 16U

    /// Number of glyph rows packed vertically in the R8_UNORM atlas (6 rows covering ASCII 0x20..0x7E).
    public const AtlasRows uint32 = 6U

    /// Base glyph cell width in pixels at 1x UI scale.
    public const BaseCellW uint32 = 8U

    /// Base glyph cell height in pixels at 1x UI scale.
    public const BaseCellH uint32 = 12U

    /// Base square pixel size of the baked Basalt three-column mark at 1x UI scale.
    public const BaseMarkSize uint32 = 16U

    /// Active scaled glyph cell width in pixels.
    public var CellWidth uint32 = 8U

    /// Active scaled glyph cell height in pixels.
    public var CellHeight uint32 = 12U

    /// Active scaled square size of the baked Basalt three-column mark.
    public var MarkSize uint32 = 16U

    /// Atlas Y offset in pixels where the baked Basalt three-column mark begins.
    public var MarkOffsetY uint32 = 72U

    /// Total R8_UNORM atlas width in pixels.
    public var AtlasWidth uint32 = 128U

    /// Total R8_UNORM atlas height in pixels.
    public var AtlasHeight uint32 = 88U

    /// Page-aligned byte length of the allocated atlas VMO.
    public var AtlasByteLength uint64 = 12288UL

    /// Allocates and bakes an anti-aliased R8_UNORM full printable ASCII glyph atlas VMO scaled by <paramref name="uiScale"/>.
    /// @param uiScale Integer HiDPI UI scale factor (1 or 2).
    /// @param outAtlasVmo Receives the created root VMO handle on success, or 0 on failure.
    /// @returns True when the R8_UNORM glyph atlas was allocated and baked cleanly.
    public func CreateAtlasVmo(uiScale uint32, out outAtlasVmo uint64) bool {
        outAtlasVmo = 0UL
        let scale = if uiScale >= 2U {
            2U
        } else {
            1U
        }
        CellWidth = BaseCellW * scale
        CellHeight = BaseCellH * scale
        MarkSize = BaseMarkSize * scale
        MarkOffsetY = AtlasRows * CellHeight
        AtlasWidth = AtlasCols * CellWidth
        AtlasHeight = MarkOffsetY + MarkSize
        let rawBytes = uint64(AtlasWidth) * uint64(AtlasHeight)
        AtlasByteLength = (rawBytes + 4095UL) & 0xFFFFFFFFFFFFF000UL

        let scratchVa = BasaltVaAllocator.Allocate(AtlasByteLength)
        if scratchVa == 0UL {
            return false
        }
        var vmo uint64 = 0UL
        var mapped uint64 = 0UL
        if SipAbi.VmoCreate(AtlasByteLength, out vmo) != 0L {
            BasaltVaAllocator.Release(scratchVa, AtlasByteLength)
            return false
        }
        if SipAbi.VmoMap(0UL, vmo, scratchVa, 0UL, AtlasByteLength, SipAbi.ProtReadWrite, out mapped) != 0L {
            let _ = SipAbi.CapRevoke(vmo, 1UL)
            BasaltVaAllocator.Release(scratchVa, AtlasByteLength)
            return false
        }

        SipAbi.MemZero(mapped, AtlasByteLength)

        var code uint32 = 0x20U
        while code < 0x7FU {
            let idx = code - 0x20U
            let cellX = (idx & 15U) * CellWidth
            let cellY = (idx >> 4) * CellHeight
            BakeGlyphAa(mapped, AtlasWidth, cellX, cellY, scale, code)
            code = code + 1U
        }
        BakeBasaltMark(mapped, AtlasWidth, MarkOffsetY, MarkSize)

        SipAbi.MemoryFence()
        let _ = SipAbi.VmoUnmap(0UL, vmo, mapped, 0UL, AtlasByteLength)
        BasaltVaAllocator.Release(scratchVa, AtlasByteLength)
        outAtlasVmo = vmo
        return true
    }

    /// Emits VkCmdBlitAlphaMask packets rendering up to 64 UTF-8 title bytes from <paramref name="titleBuf"/> into <paramref name="cmdBuf"/>.
    /// @param cmdBuf Writable command buffer virtual base address.
    /// @param cursor Current command buffer byte cursor updated in place.
    /// @param cmdLimit Exclusive upper byte bound reserving room for VkCmdEndRendering.
    /// @param atlasImgId Registered GPU.VK R8_UNORM glyph atlas image identifier.
    /// @param startX Left pixel X coordinate for the first glyph.
    /// @param startY Top pixel Y coordinate for the glyph baseline box.
    /// @param maxWidth Maximum pixel width available before truncating.
    /// @param titleBuf Flat UTF-8 title byte storage array.
    /// @param titleOff Starting byte offset inside <paramref name="titleBuf"/>.
    /// @param titleLen Stored title byte length (0..64).
    /// @param colorBgra 32-bit B8G8R8A8 foreground text color.
    public func EmitTitleBytes(
        cmdBuf uint64,
        ref cursor uint64,
        cmdLimit uint64,
        atlasImgId uint32,
        startX int32,
        startY int32,
        maxWidth uint32,
        titleBuf[]uint8,
        titleOff int32,
        titleLen uint32,
        colorBgra uint32
    ) void {
        if atlasImgId == 0U || maxWidth < CellWidth {
            return
        }
        if titleLen == 0U {
            EmitFallbackWindowLabel(cmdBuf, ref cursor, cmdLimit, atlasImgId, startX, startY, maxWidth, colorBgra)
            return
        }

        let cappedLen = if titleLen > uint32(BasaltWindowInfo.MaxTitleBytes) {
            uint32(BasaltWindowInfo.MaxTitleBytes)
        } else {
            titleLen
        }
        var drawnW uint32 = 0U
        var i uint32 = 0U
        while i < cappedLen {
            if (drawnW + CellWidth) > maxWidth || (cursor + 40UL) > cmdLimit {
                break
            }
            let raw = uint32(titleBuf[titleOff + int32(i)])
            i = i + 1U
            if raw == 0U {
                break
            }
            if raw >= 0x80U && raw <= 0xBFU {
                continue
            }
            let glyphCode = if raw >= 0x20U && raw < 0x7FU {
                raw
            } else {
                0x3FU
            }
            if glyphCode > 0x20U {
                let idx = glyphCode - 0x20U
                let srcX = (idx & 15U) * CellWidth
                let srcY = (idx >> 4) * CellHeight
                cursor = VulkanCapsuleProtocol.WriteCmdBlitAlphaMask(
                    cmdBuf,
                    cursor,
                    atlasImgId,
                    colorBgra,
                    srcX,
                    srcY,
                    startX + int32(drawnW),
                    startY,
                    CellWidth,
                    CellHeight
                )
            }
            drawnW = drawnW + CellWidth
        }
    }

    /// Emits the default `"Window"` label when a window has no explicit title bytes.
    /// @param cmdBuf Writable command buffer virtual base address.
    /// @param cursor Command buffer write cursor updated in place.
    /// @param cmdLimit Exclusive upper byte bound.
    /// @param atlasImgId Registered glyph atlas image identifier.
    /// @param startX Left X coordinate.
    /// @param startY Top Y coordinate.
    /// @param maxWidth Available pixel width.
    /// @param colorBgra Foreground text color.
    private func EmitFallbackWindowLabel(
        cmdBuf uint64,
        ref cursor uint64,
        cmdLimit uint64,
        atlasImgId uint32,
        startX int32,
        startY int32,
        maxWidth uint32,
        colorBgra uint32
    ) void {
        let fallbackWord uint64 = 0x0000776F646E6957UL
        var drawnW uint32 = 0U
        var i uint32 = 0U
        while i < 6U {
            if (drawnW + CellWidth) > maxWidth || (cursor + 40UL) > cmdLimit {
                break
            }
            let raw = uint32((fallbackWord >> int32(i * 8U)) & 0xFFUL)
            let idx = raw - 0x20U
            let srcX = (idx & 15U) * CellWidth
            let srcY = (idx >> 4) * CellHeight
            cursor = VulkanCapsuleProtocol.WriteCmdBlitAlphaMask(
                cmdBuf,
                cursor,
                atlasImgId,
                colorBgra,
                srcX,
                srcY,
                startX + int32(drawnW),
                startY,
                CellWidth,
                CellHeight
            )
            drawnW = drawnW + CellWidth
            i = i + 1U
        }
    }

    /// Emits a VkCmdBlitAlphaMask packet drawing the baked three-column angled Basalt mark.
    /// @param cmdBuf Writable command buffer virtual base address.
    /// @param cursor Current command buffer byte cursor updated in place.
    /// @param cmdLimit Exclusive upper byte bound reserving room for VkCmdEndRendering.
    /// @param atlasImgId Registered GPU.VK R8_UNORM glyph atlas image identifier.
    /// @param dstX Destination left pixel X coordinate.
    /// @param dstY Destination top pixel Y coordinate.
    /// @param colorBgra 32-bit B8G8R8A8 mark tint color.
    public func EmitBasaltMark(
        cmdBuf uint64,
        ref cursor uint64,
        cmdLimit uint64,
        atlasImgId uint32,
        dstX int32,
        dstY int32,
        colorBgra uint32
    ) void {
        if atlasImgId == 0U || MarkSize == 0U || (cursor + 40UL) > cmdLimit {
            return
        }
        cursor = VulkanCapsuleProtocol.WriteCmdBlitAlphaMask(
            cmdBuf,
            cursor,
            atlasImgId,
            colorBgra,
            0U,
            MarkOffsetY,
            dstX,
            dstY,
            MarkSize,
            MarkSize
        )
    }

    /// Bakes the 4x4 supersampled three-column Basalt mark into the R8_UNORM atlas VMO.
    /// @param atlasBase Writable atlas VMO base address.
    /// @param atlasStride Atlas row stride in bytes.
    /// @param startY Top Y pixel offset for the mark tile.
    /// @param size Square mark dimension in pixels.
    private func BakeBasaltMark(atlasBase uint64, atlasStride uint32, startY uint32, size uint32) void {
        let stride64 = uint64(atlasStride)
        var py uint32 = 0U
        while py < size {
            var px uint32 = 0U
            while px < size {
                let cov = BasaltDesktopIcons.SampleBasaltMarkCoverage(px, py, size)
                if cov > 0U {
                    SipAbi.WriteU8(atlasBase + (uint64(startY + py) * stride64) + uint64(px), uint8(cov))
                }
                px = px + 1U
            }
            py = py + 1U
        }
    }

    /// Bakes one 5x7 vector-smoothed glyph into the R8_UNORM atlas using <see cref="BitmapFont5x7"/> with anti-aliased edge coverage.
    /// @param atlasBase Writable atlas VMO base address.
    /// @param atlasStride Atlas row stride in bytes.
    /// @param cellX Target cell left X coordinate.
    /// @param cellY Target cell top Y coordinate.
    /// @param scale Integer HiDPI UI scale factor (1 or 2).
    /// @param code ASCII character code (0x20..0x7E).
    private func BakeGlyphAa(
        atlasBase uint64,
        atlasStride uint32,
        cellX uint32,
        cellY uint32,
        scale uint32,
        code uint32
    ) void {
        let bits = BitmapFont5x7.GetGlyphBits(code)
        if bits == 0UL {
            return
        }
        let offX = 1U * scale
        let offY = 2U * scale
        let stride64 = uint64(atlasStride)

        var row uint32 = 0U
        while row < 7U {
            var col uint32 = 0U
            while col < 5U {
                let on = BitmapFont5x7.SampleBit(bits, col, row)
                let up = row > 0U && BitmapFont5x7.SampleBit(bits, col, row - 1U)
                let dn = row < 6U && BitmapFont5x7.SampleBit(bits, col, row + 1U)
                let lt = col > 0U && BitmapFont5x7.SampleBit(bits, col - 1U, row)
                let rt = col < 4U && BitmapFont5x7.SampleBit(bits, col + 1U, row)

                if scale == 1U {
                    var cov uint32 = 0U
                    if on {
                        cov = 248U
                    } else if (up && lt) || (up && rt) || (dn && lt) || (dn && rt) {
                        cov = 96U
                    }
                    if cov > 0U {
                        let px = cellX + offX + col
                        let py = cellY + offY + row
                        SipAbi.WriteU8(atlasBase + (uint64(py) * stride64) + uint64(px), uint8(cov))
                    }
                } else {
                    var sy uint32 = 0U
                    while sy < 2U {
                        var sx uint32 = 0U
                        while sx < 2U {
                            var cov uint32 = 0U
                            if on {
                                cov = 255U
                            } else {
                                let nearV = if sy == 0U {
                                    up
                                } else {
                                    dn
                                }
                                let nearH = if sx == 0U {
                                    lt
                                } else {
                                    rt
                                }
                                if nearV && nearH {
                                    cov = 152U
                                } else if nearV || nearH {
                                    cov = 42U
                                }
                            }
                            if cov > 0U {
                                let px = cellX + offX + (col * 2U) + sx
                                let py = cellY + offY + (row * 2U) + sy
                                SipAbi.WriteU8(atlasBase + (uint64(py) * stride64) + uint64(px), uint8(cov))
                            }
                            sx = sx + 1U
                        }
                        sy = sy + 1U
                    }
                }
                col = col + 1U
            }
            row = row + 1U
        }
    }
}
