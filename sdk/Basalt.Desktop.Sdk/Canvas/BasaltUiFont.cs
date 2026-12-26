using System;

namespace Basalt.Desktop.Sdk
{
    /// <summary>Zero-allocation proportional anti-aliased UTF-8 UI font covering ASCII, Latin-1 Supplement, and essential UI symbols at native 1x and 2x scales.</summary>
    public static class BasaltUiFont
    {
        /// <summary>Total number of baked glyphs (`95` ASCII + `96` Latin-1 + `16` UI symbols).</summary>
        public const uint GlyphCount = 207U;

        /// <summary>Glyph cell width in pixels at 1x scale.</summary>
        public const uint CellWidth1x = 14U;

        /// <summary>Glyph cell height in pixels at 1x scale.</summary>
        public const uint CellHeight1x = 16U;

        /// <summary>Glyph cell width in pixels at 2x scale.</summary>
        public const uint CellWidth2x = 26U;

        /// <summary>Glyph cell height in pixels at 2x scale.</summary>
        public const uint CellHeight2x = 30U;

        /// <summary>Nominal cap-top row inside a glyph cell at 1x scale.</summary>
        public const int CapOffset1x = 4;

        /// <summary>Nominal cap-top row inside a glyph cell at 2x scale.</summary>
        public const int CapOffset2x = 8;

        /// <summary>Fixed ASCII record length per glyph inside metric spans.</summary>
        private const int MetricRecordLength = 9;

        /// <summary>Decoded per-glyph bounding box, advance width, and pixel stream offset.</summary>
        public readonly struct GlyphMetrics
        {
            /// <summary>Starting byte offset inside the scale-matching hex-nibble pixel stream.</summary>
            public readonly int Offset;

            /// <summary>Horizontal cursor advance in pixels.</summary>
            public readonly uint Advance;

            /// <summary>Cropped glyph bitmap width in pixels.</summary>
            public readonly uint Width;

            /// <summary>Cropped glyph bitmap height in pixels.</summary>
            public readonly uint Height;

            /// <summary>Signed horizontal bearing from cursor X to bitmap left edge.</summary>
            public readonly int BearingX;

            /// <summary>Non-negative vertical bearing from cell top to bitmap top edge.</summary>
            public readonly int BearingY;

            /// <summary>Initializes a decoded glyph metric record.</summary>
            /// <param name="offset">Pixel stream offset.</param>
            /// <param name="advance">Horizontal advance in pixels.</param>
            /// <param name="width">Cropped bitmap width in pixels.</param>
            /// <param name="height">Cropped bitmap height in pixels.</param>
            /// <param name="bearingX">Horizontal bearing in pixels.</param>
            /// <param name="bearingY">Vertical bearing from cell top in pixels.</param>
            public GlyphMetrics(int offset, uint advance, uint width, uint height, int bearingX, int bearingY)
            {
                Offset = offset;
                Advance = advance;
                Width = width;
                Height = height;
                BearingX = bearingX;
                BearingY = bearingY;
            }
        }

        /// <summary>Maps a Unicode scalar code point to its baked glyph index (`0..206`), falling back to <c>'?'</c> when unsupported.</summary>
        /// <param name="codePoint">Unicode code point.</param>
        /// <returns>Zero-based glyph index in `0..206`.</returns>
        public static int MapCodePoint(uint codePoint)
        {
            if (codePoint >= 0x20U && codePoint <= 0x7EU)
            {
                return (int)(codePoint - 0x20U);
            }
            if (codePoint >= 0xA0U && codePoint <= 0xFFU)
            {
                return 95 + (int)(codePoint - 0xA0U);
            }
            switch (codePoint)
            {
                case 0x2013U: return 191;
                case 0x2014U: return 192;
                case 0x2022U: return 193;
                case 0x2026U: return 194;
                case 0x20ACU: return 195;
                case 0x2212U: return 196;
                case 0x2190U: return 197;
                case 0x2191U: return 198;
                case 0x2192U: return 199;
                case 0x2193U: return 200;
                case 0x2713U: return 201;
                case 0x2715U: return 202;
                case 0x25B8U: return 203;
                case 0x25BEU: return 204;
                case 0x258FU: return 205;
                case 0x25A1U: return 206;
                default: return 0x3F - 0x20;
            }
        }

        /// <summary>Decodes one UTF-8 scalar value from <paramref name="utf8"/> starting at <paramref name="index"/>, substituting <c>'?'</c> for malformed bytes.</summary>
        /// <param name="utf8">Source UTF-8 byte span.</param>
        /// <param name="index">Cursor updated past the consumed sequence.</param>
        /// <returns>Decoded Unicode code point.</returns>
        public static uint DecodeUtf8(ReadOnlySpan<byte> utf8, ref int index)
        {
            if (index < 0 || index >= utf8.Length)
            {
                return 0U;
            }
            byte b0 = utf8[index++];
            if (b0 < 0x80U)
            {
                return b0;
            }
            if ((b0 & 0xE0U) == 0xC0U && index < utf8.Length)
            {
                byte b1 = utf8[index];
                if ((b1 & 0xC0U) == 0x80U)
                {
                    index++;
                    uint cp = (((uint)b0 & 0x1FU) << 6) | ((uint)b1 & 0x3FU);
                    return cp >= 0x80U ? cp : 0x3FU;
                }
                return 0x3FU;
            }
            if ((b0 & 0xF0U) == 0xE0U && (index + 1) < utf8.Length)
            {
                byte b1 = utf8[index];
                byte b2 = utf8[index + 1];
                if ((b1 & 0xC0U) == 0x80U && (b2 & 0xC0U) == 0x80U)
                {
                    index += 2;
                    uint cp = (((uint)b0 & 0x0FU) << 12) | (((uint)b1 & 0x3FU) << 6) | ((uint)b2 & 0x3FU);
                    return cp >= 0x800U ? cp : 0x3FU;
                }
                return 0x3FU;
            }
            if ((b0 & 0xF8U) == 0xF0U && (index + 2) < utf8.Length)
            {
                byte b1 = utf8[index];
                byte b2 = utf8[index + 1];
                byte b3 = utf8[index + 2];
                if ((b1 & 0xC0U) == 0x80U && (b2 & 0xC0U) == 0x80U && (b3 & 0xC0U) == 0x80U)
                {
                    index += 3;
                    uint cp = (((uint)b0 & 0x07U) << 18) | (((uint)b1 & 0x3FU) << 12) | (((uint)b2 & 0x3FU) << 6) | ((uint)b3 & 0x3FU);
                    return cp >= 0x10000U ? cp : 0x3FU;
                }
                return 0x3FU;
            }
            return 0x3FU;
        }

        /// <summary>Decodes one UTF-8 scalar value from a byte array slice without allocating.</summary>
        /// <param name="utf8">Source UTF-8 byte array.</param>
        /// <param name="endOffset">Exclusive ending byte offset inside <paramref name="utf8"/>.</param>
        /// <param name="index">Cursor updated past the consumed sequence.</param>
        /// <returns>Decoded Unicode code point, or 0 at end of slice.</returns>
        public static uint DecodeUtf8(byte[] utf8, int endOffset, ref int index)
        {
            if (utf8 == null || index < 0 || index >= endOffset || index >= utf8.Length)
            {
                return 0U;
            }
            int limit = endOffset < utf8.Length ? endOffset : utf8.Length;
            byte b0 = utf8[index++];
            if (b0 < 0x80U)
            {
                return b0;
            }
            if ((b0 & 0xE0U) == 0xC0U && index < limit)
            {
                byte b1 = utf8[index];
                if ((b1 & 0xC0U) == 0x80U)
                {
                    index++;
                    uint cp = (((uint)b0 & 0x1FU) << 6) | ((uint)b1 & 0x3FU);
                    return cp >= 0x80U ? cp : 0x3FU;
                }
                return 0x3FU;
            }
            if ((b0 & 0xF0U) == 0xE0U && (index + 1) < limit)
            {
                byte b1 = utf8[index];
                byte b2 = utf8[index + 1];
                if ((b1 & 0xC0U) == 0x80U && (b2 & 0xC0U) == 0x80U)
                {
                    index += 2;
                    uint cp = (((uint)b0 & 0x0FU) << 12) | (((uint)b1 & 0x3FU) << 6) | ((uint)b2 & 0x3FU);
                    return cp >= 0x800U ? cp : 0x3FU;
                }
                return 0x3FU;
            }
            if ((b0 & 0xF8U) == 0xF0U && (index + 2) < limit)
            {
                byte b1 = utf8[index];
                byte b2 = utf8[index + 1];
                byte b3 = utf8[index + 2];
                if ((b1 & 0xC0U) == 0x80U && (b2 & 0xC0U) == 0x80U && (b3 & 0xC0U) == 0x80U)
                {
                    index += 3;
                    uint cp = (((uint)b0 & 0x07U) << 18) | (((uint)b1 & 0x3FU) << 12) | (((uint)b2 & 0x3FU) << 6) | ((uint)b3 & 0x3FU);
                    return cp >= 0x10000U ? cp : 0x3FU;
                }
                return 0x3FU;
            }
            return 0x3FU;
        }

        /// <summary>Returns decoded glyph metrics for <paramref name="glyphIndex"/> at <paramref name="scale"/> (`1` or `2`).</summary>
        /// <param name="glyphIndex">Zero-based glyph index (`0..206`).</param>
        /// <param name="scale">Integer UI scale factor (`1` or `2`).</param>
        /// <returns>Decoded <see cref="GlyphMetrics"/> record.</returns>
        public static GlyphMetrics GetMetrics(int glyphIndex, uint scale)
        {
            if (glyphIndex < 0 || glyphIndex >= (int)GlyphCount)
            {
                glyphIndex = 0x3F - 0x20;
            }
            ReadOnlySpan<byte> met = scale >= 2U ? BasaltUiFontData.Metrics2x : BasaltUiFontData.Metrics1x;
            int off = glyphIndex * MetricRecordLength;
            int pixOff = (DecodeHex(met[off]) << 12)
                | (DecodeHex(met[off + 1]) << 8)
                | (DecodeHex(met[off + 2]) << 4)
                | DecodeHex(met[off + 3]);
            uint adv = (uint)DecodeBase36(met[off + 4]);
            uint bw = (uint)DecodeBase36(met[off + 5]);
            uint bh = (uint)DecodeBase36(met[off + 6]);
            int bx = DecodeBase36(met[off + 7]) - 4;
            int by = DecodeBase36(met[off + 8]);
            return new GlyphMetrics(pixOff, adv, bw, bh, bx, by);
        }

        /// <summary>Returns the proportional horizontal cursor advance in pixels for <paramref name="glyphIndex"/>.</summary>
        /// <param name="glyphIndex">Zero-based glyph index (`0..206`).</param>
        /// <param name="scale">Integer UI scale factor (`1` or `2`).</param>
        /// <returns>Advance width in pixels.</returns>
        public static uint GetAdvance(int glyphIndex, uint scale)
        {
            if (glyphIndex < 0 || glyphIndex >= (int)GlyphCount)
            {
                glyphIndex = 0x3F - 0x20;
            }
            ReadOnlySpan<byte> met = scale >= 2U ? BasaltUiFontData.Metrics2x : BasaltUiFontData.Metrics1x;
            return (uint)DecodeBase36(met[(glyphIndex * MetricRecordLength) + 4]);
        }

        /// <summary>Samples 8-bit anti-aliased coverage (`0..255`) inside a padded atlas cell for <paramref name="glyphIndex"/>.</summary>
        /// <param name="glyphIndex">Zero-based glyph index (`0..206`).</param>
        /// <param name="scale">Integer UI scale factor (`1` or `2`).</param>
        /// <param name="cellX">Cell-local X coordinate (`0..CellWidth-1`).</param>
        /// <param name="cellY">Cell-local Y coordinate (`0..CellHeight-1`).</param>
        /// <returns>Coverage byte in `0..255`.</returns>
        public static uint SampleCoverage(int glyphIndex, uint scale, uint cellX, uint cellY)
        {
            GlyphMetrics m = GetMetrics(glyphIndex, scale);
            if (m.Width == 0U || m.Height == 0U)
            {
                return 0U;
            }
            int localX = (int)cellX - m.BearingX;
            int localY = (int)cellY - m.BearingY;
            if (localX < 0 || localY < 0 || localX >= (int)m.Width || localY >= (int)m.Height)
            {
                return 0U;
            }
            ReadOnlySpan<byte> pix = GetPixelStream(scale);
            int idx = m.Offset + (localY * (int)m.Width) + localX;
            if (idx < 0 || idx >= pix.Length)
            {
                return 0U;
            }
            return (uint)DecodeHex(pix[idx]) * 17U;
        }

        /// <summary>Measures the proportional pixel width of <paramref name="text"/> at <paramref name="scale"/>.</summary>
        /// <param name="text">Text string to measure.</param>
        /// <param name="scale">Integer UI scale factor (`1` or `2`).</param>
        /// <returns>Total horizontal advance width in pixels.</returns>
        public static uint MeasureWidth(string text, uint scale = 1U)
        {
            if (text == null || text.Length == 0)
            {
                return 0U;
            }
            uint effScale = scale >= 2U ? 2U : 1U;
            uint total = 0U;
            for (int i = 0; i < text.Length; i++)
            {
                char ch = text[i];
                if (ch == '\0')
                {
                    break;
                }
                total += GetAdvance(MapCodePoint(ch), effScale);
            }
            return total;
        }

        /// <summary>Measures the proportional pixel width of a UTF-8 byte span at <paramref name="scale"/> without allocating.</summary>
        /// <param name="utf8">Source UTF-8 byte span.</param>
        /// <param name="scale">Integer UI scale factor (`1` or `2`).</param>
        /// <returns>Total horizontal advance width in pixels.</returns>
        public static uint MeasureWidth(ReadOnlySpan<byte> utf8, uint scale = 1U)
        {
            if (utf8.Length == 0)
            {
                return 0U;
            }
            uint effScale = scale >= 2U ? 2U : 1U;
            uint total = 0U;
            int idx = 0;
            while (idx < utf8.Length)
            {
                uint cp = DecodeUtf8(utf8, ref idx);
                if (cp == 0U)
                {
                    break;
                }
                total += GetAdvance(MapCodePoint(cp), effScale);
            }
            return total;
        }

        /// <summary>Measures the proportional pixel width of a UTF-8 byte array slice at <paramref name="scale"/> without allocating.</summary>
        /// <param name="utf8">Source UTF-8 byte array.</param>
        /// <param name="offset">Starting byte offset inside <paramref name="utf8"/>.</param>
        /// <param name="length">Valid byte count.</param>
        /// <param name="scale">Integer UI scale factor (`1` or `2`).</param>
        /// <returns>Total horizontal advance width in pixels.</returns>
        public static unsafe uint MeasureWidth(byte[] utf8, int offset, int length, uint scale = 1U)
        {
            if (utf8 == null || offset < 0 || length <= 0 || offset >= utf8.Length)
            {
                return 0U;
            }
            int avail = utf8.Length - offset;
            int count = length < avail ? length : avail;
            fixed (byte* ptr = &utf8[offset])
            {
                return MeasureWidth(new ReadOnlySpan<byte>(ptr, count), scale);
            }
        }

        /// <summary>Returns the packed hex-nibble pixel coverage stream for <paramref name="scale"/>.</summary>
        /// <param name="scale">Integer UI scale factor (`1` or `2`).</param>
        /// <returns>Read-only ASCII hex pixel stream.</returns>
        internal static ReadOnlySpan<byte> GetPixelStream(uint scale)
            => scale >= 2U ? BasaltUiFontData.Pixels2x : BasaltUiFontData.Pixels1x;

        /// <summary>Decodes one uppercase hexadecimal ASCII character (`0..15`).</summary>
        /// <param name="b">ASCII hex byte.</param>
        /// <returns>Numeric value in `0..15`.</returns>
        internal static int DecodeHex(byte b)
        {
            if (b >= (byte)'0' && b <= (byte)'9') { return b - (byte)'0'; }
            if (b >= (byte)'A' && b <= (byte)'F') { return 10 + (b - (byte)'A'); }
            if (b >= (byte)'a' && b <= (byte)'f') { return 10 + (b - (byte)'a'); }
            return 0;
        }

        /// <summary>Decodes one base-36 ASCII character (`0..35`).</summary>
        /// <param name="b">ASCII base-36 byte.</param>
        /// <returns>Numeric value in `0..35`.</returns>
        private static int DecodeBase36(byte b)
        {
            if (b >= (byte)'0' && b <= (byte)'9') { return b - (byte)'0'; }
            if (b >= (byte)'A' && b <= (byte)'Z') { return 10 + (b - (byte)'A'); }
            if (b >= (byte)'a' && b <= (byte)'z') { return 10 + (b - (byte)'a'); }
            return 0;
        }
    }
}
