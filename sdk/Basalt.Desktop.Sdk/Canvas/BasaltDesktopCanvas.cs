using System;
using Basalt.Sdk.Abi;

namespace Basalt.Desktop.Sdk
{
    /// <summary>Deterministic integer fixed-point 2D UI canvas helpers with alpha-preserving Porter-Duff SrcOver blending for BGRA8888 surfaces.</summary>
    public static unsafe class BasaltDesktopCanvas
    {
        /// <summary>Lightweight stack-allocated view of a 32-bit BGRA8888 pixel buffer backing managed arrays and mapped window VMOs.</summary>
        internal readonly struct PixelSurface
        {
            /// <summary>Pointer to pixel (0, 0).</summary>
            internal readonly uint* BasePtr;

            /// <summary>Surface width in pixels.</summary>
            internal readonly uint Width;

            /// <summary>Surface height in pixels.</summary>
            internal readonly uint Height;

            /// <summary>Row stride in 32-bit pixels.</summary>
            internal readonly ulong StridePixels;

            /// <summary>Initializes a new pixel surface view.</summary>
            /// <param name="basePtr">Base pixel pointer.</param>
            /// <param name="width">Surface width in pixels.</param>
            /// <param name="height">Surface height in pixels.</param>
            /// <param name="stridePixels">Row stride in pixels.</param>
            internal PixelSurface(uint* basePtr, uint width, uint height, ulong stridePixels)
            {
                BasePtr = basePtr;
                Width = width;
                Height = height;
                StridePixels = stridePixels;
            }
        }

        /// <summary>Computes the pixel width of <paramref name="charCount"/> glyphs drawn with <see cref="DrawTextAa(uint[], uint, uint, int, int, string, uint, uint)"/>.</summary>
        /// <param name="charCount">Number of characters to measure.</param>
        /// <param name="scale">Integer scale factor (1 or 2).</param>
        /// <returns>Pixel advance width, or 0 when <paramref name="charCount"/> is non-positive.</returns>
        public static uint MeasureTextWidth(int charCount, uint scale = 1U)
        {
            if (charCount <= 0)
            {
                return 0U;
            }
            uint effScale = scale >= 2U ? 2U : 1U;
            return ((uint)charCount * BitmapFont5x7.CellAdvance * effScale) - effScale;
        }

        /// <summary>Computes the pixel width of <paramref name="text"/> drawn with <see cref="DrawTextAa(uint[], uint, uint, int, int, string, uint, uint)"/>.</summary>
        /// <param name="text">UTF-8 / Unicode text to measure.</param>
        /// <param name="scale">Integer scale factor (1 or 2).</param>
        /// <returns>Proportional pixel advance width, or 0 for null or empty text.</returns>
        public static uint MeasureTextWidth(string text, uint scale = 1U)
            => BasaltUiFont.MeasureWidth(text, scale);

        /// <summary>Computes the proportional pixel width of a UTF-8 byte array slice drawn with <see cref="DrawTextAa(uint[], uint, uint, int, int, byte[], int, int, uint, uint)"/>.</summary>
        /// <param name="utf8">Source UTF-8 byte buffer.</param>
        /// <param name="offset">Starting byte index inside <paramref name="utf8"/>.</param>
        /// <param name="length">Valid byte count.</param>
        /// <param name="scale">Integer scale factor (1 or 2).</param>
        /// <returns>Proportional pixel advance width.</returns>
        public static uint MeasureTextWidth(byte[] utf8, int offset, int length, uint scale = 1U)
            => BasaltUiFont.MeasureWidth(utf8, offset, length, scale);

        /// <summary>Computes the proportional pixel width of a UTF-8 byte span drawn with <see cref="DrawTextAa(uint[], uint, uint, int, int, ReadOnlySpan{byte}, uint, uint)"/>.</summary>
        /// <param name="utf8">Source UTF-8 byte span.</param>
        /// <param name="scale">Integer scale factor (1 or 2).</param>
        /// <returns>Proportional pixel advance width.</returns>
        public static uint MeasureTextWidth(ReadOnlySpan<byte> utf8, uint scale = 1U)
            => BasaltUiFont.MeasureWidth(utf8, scale);

        /// <summary>Blends straight-alpha <paramref name="srcBgra"/> over <paramref name="dstBgra"/> using alpha-preserving integer Porter-Duff SrcOver math.</summary>
        /// <param name="dstBgra">Existing destination B8G8R8A8 pixel.</param>
        /// <param name="srcBgra">Source B8G8R8A8 pixel.</param>
        /// <returns>Composited straight-alpha B8G8R8A8 pixel preserving translucent destination alpha.</returns>
        public static uint BlendSrcOver(uint dstBgra, uint srcBgra)
        {
            uint alpha = (srcBgra >> 24) & 0xFFU;
            if (alpha == 0U)
            {
                return dstBgra;
            }
            if (alpha == 255U)
            {
                return 0xFF000000U | (srcBgra & 0x00FFFFFFU);
            }
            return BlendCoverage(dstBgra, srcBgra, alpha);
        }

        /// <summary>Blends <paramref name="srcBgra"/> over <paramref name="dstBgra"/> weighted by effective alpha coverage <paramref name="cov255"/> (0..255) while preserving destination alpha.</summary>
        /// <param name="dstBgra">Existing destination B8G8R8A8 pixel.</param>
        /// <param name="srcBgra">Source B8G8R8A8 color.</param>
        /// <param name="cov255">Effective source coverage or alpha weight (0..255).</param>
        /// <returns>Composited straight-alpha B8G8R8A8 pixel.</returns>
        public static uint BlendCoverage(uint dstBgra, uint srcBgra, uint cov255)
        {
            if (cov255 == 0U)
            {
                return dstBgra;
            }
            if (cov255 >= 255U)
            {
                return 0xFF000000U | (srcBgra & 0x00FFFFFFU);
            }
            uint da = (dstBgra >> 24) & 0xFFU;
            if (da == 0U)
            {
                return (cov255 << 24) | (srcBgra & 0x00FFFFFFU);
            }
            uint inv = 255U - cov255;
            uint sb = srcBgra & 0xFFU;
            uint sg = (srcBgra >> 8) & 0xFFU;
            uint sr = (srcBgra >> 16) & 0xFFU;
            uint db = dstBgra & 0xFFU;
            uint dg = (dstBgra >> 8) & 0xFFU;
            uint dr = (dstBgra >> 16) & 0xFFU;
            if (da == 255U)
            {
                uint ob = ((sb * cov255) + (db * inv) + 127U) / 255U;
                uint og = ((sg * cov255) + (dg * inv) + 127U) / 255U;
                uint orR = ((sr * cov255) + (dr * inv) + 127U) / 255U;
                return 0xFF000000U | (orR << 16) | (og << 8) | ob;
            }
            uint sW = cov255 * 255U;
            uint dW = da * inv;
            uint outA255 = sW + dW;
            uint half = outA255 >> 1;
            uint outB = ((sb * sW) + (db * dW) + half) / outA255;
            uint outG = ((sg * sW) + (dg * dW) + half) / outA255;
            uint outR = ((sr * sW) + (dr * dW) + half) / outA255;
            uint outA = (outA255 + 127U) / 255U;
            return (outA << 24) | (outR << 16) | (outG << 8) | outB;
        }

        /// <summary>Fills a clipped rectangle in a managed BGRA8888 pixel array with alpha-preserving SrcOver blending.</summary>
        /// <param name="pixels">Destination tightly packed BGRA8888 pixel array.</param>
        /// <param name="surfaceWidth">Surface width in pixels.</param>
        /// <param name="surfaceHeight">Surface height in pixels.</param>
        /// <param name="x">Rectangle left X coordinate.</param>
        /// <param name="y">Rectangle top Y coordinate.</param>
        /// <param name="w">Rectangle width in pixels.</param>
        /// <param name="h">Rectangle height in pixels.</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 fill color.</param>
        public static void FillRect(uint[] pixels, uint surfaceWidth, uint surfaceHeight, int x, int y, uint w, uint h, uint colorBgra)
        {
            if (!IsValidArraySurface(pixels, surfaceWidth, surfaceHeight))
            {
                return;
            }
            fixed (uint* ptr = pixels)
            {
                FillRectCore(new PixelSurface(ptr, surfaceWidth, surfaceHeight, surfaceWidth), x, y, w, h, colorBgra);
            }
        }

        /// <summary>Fills a clipped rectangle in an owned <see cref="BasaltWindow"/> surface with alpha-preserving SrcOver blending.</summary>
        /// <param name="window">Target window with an owned writable pixel buffer.</param>
        /// <param name="x">Rectangle left X coordinate.</param>
        /// <param name="y">Rectangle top Y coordinate.</param>
        /// <param name="w">Rectangle width in pixels.</param>
        /// <param name="h">Rectangle height in pixels.</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 fill color.</param>
        public static void FillRect(BasaltWindow window, int x, int y, uint w, uint h, uint colorBgra)
        {
            if (!TryGetWindowSurface(window, out PixelSurface surface))
            {
                return;
            }
            FillRectCore(surface, x, y, w, h, colorBgra);
            BasaltAbi.MemoryFence();
        }

        /// <summary>Draws an anti-aliased SDF rounded rectangle with optional inner border into a managed BGRA8888 pixel array.</summary>
        /// <param name="pixels">Destination tightly packed BGRA8888 pixel array.</param>
        /// <param name="surfaceWidth">Surface width in pixels.</param>
        /// <param name="surfaceHeight">Surface height in pixels.</param>
        /// <param name="x">Rectangle left X coordinate.</param>
        /// <param name="y">Rectangle top Y coordinate.</param>
        /// <param name="w">Rectangle width in pixels.</param>
        /// <param name="h">Rectangle height in pixels.</param>
        /// <param name="radiusPx">Uniform corner radius in pixels.</param>
        /// <param name="borderPx">Inner border thickness in pixels (0 for fill only).</param>
        /// <param name="fillBgra">32-bit B8G8R8A8 interior fill color.</param>
        /// <param name="borderBgra">32-bit B8G8R8A8 border stroke color.</param>
        public static void FillRoundedRect(
            uint[] pixels,
            uint surfaceWidth,
            uint surfaceHeight,
            int x,
            int y,
            uint w,
            uint h,
            uint radiusPx,
            uint borderPx,
            uint fillBgra,
            uint borderBgra)
        {
            if (!IsValidArraySurface(pixels, surfaceWidth, surfaceHeight))
            {
                return;
            }
            fixed (uint* ptr = pixels)
            {
                FillRoundedRectCore(new PixelSurface(ptr, surfaceWidth, surfaceHeight, surfaceWidth), x, y, w, h, radiusPx, borderPx, fillBgra, borderBgra);
            }
        }

        /// <summary>Draws an anti-aliased SDF rounded rectangle with optional inner border into an owned <see cref="BasaltWindow"/> surface.</summary>
        /// <param name="window">Target window with an owned writable pixel buffer.</param>
        /// <param name="x">Rectangle left X coordinate.</param>
        /// <param name="y">Rectangle top Y coordinate.</param>
        /// <param name="w">Rectangle width in pixels.</param>
        /// <param name="h">Rectangle height in pixels.</param>
        /// <param name="radiusPx">Uniform corner radius in pixels.</param>
        /// <param name="borderPx">Inner border thickness in pixels (0 for fill only).</param>
        /// <param name="fillBgra">32-bit B8G8R8A8 interior fill color.</param>
        /// <param name="borderBgra">32-bit B8G8R8A8 border stroke color.</param>
        public static void FillRoundedRect(
            BasaltWindow window,
            int x,
            int y,
            uint w,
            uint h,
            uint radiusPx,
            uint borderPx,
            uint fillBgra,
            uint borderBgra)
        {
            if (!TryGetWindowSurface(window, out PixelSurface surface))
            {
                return;
            }
            FillRoundedRectCore(surface, x, y, w, h, radiusPx, borderPx, fillBgra, borderBgra);
            BasaltAbi.MemoryFence();
        }

        /// <summary>Draws a vertical or horizontal linear gradient rectangle into a managed BGRA8888 pixel array.</summary>
        /// <param name="pixels">Destination tightly packed BGRA8888 pixel array.</param>
        /// <param name="surfaceWidth">Surface width in pixels.</param>
        /// <param name="surfaceHeight">Surface height in pixels.</param>
        /// <param name="x">Rectangle left X coordinate.</param>
        /// <param name="y">Rectangle top Y coordinate.</param>
        /// <param name="w">Rectangle width in pixels.</param>
        /// <param name="h">Rectangle height in pixels.</param>
        /// <param name="startBgra">Start edge B8G8R8A8 color (top or left).</param>
        /// <param name="endBgra">End edge B8G8R8A8 color (bottom or right).</param>
        /// <param name="horizontal">True for left-to-right gradient, false for top-to-bottom.</param>
        public static void FillLinearGradientRect(
            uint[] pixels,
            uint surfaceWidth,
            uint surfaceHeight,
            int x,
            int y,
            uint w,
            uint h,
            uint startBgra,
            uint endBgra,
            bool horizontal = false)
        {
            if (!IsValidArraySurface(pixels, surfaceWidth, surfaceHeight))
            {
                return;
            }
            fixed (uint* ptr = pixels)
            {
                FillLinearGradientRectCore(new PixelSurface(ptr, surfaceWidth, surfaceHeight, surfaceWidth), x, y, w, h, startBgra, endBgra, horizontal);
            }
        }

        /// <summary>Draws a vertical or horizontal linear gradient rectangle into an owned <see cref="BasaltWindow"/> surface.</summary>
        /// <param name="window">Target window with an owned writable pixel buffer.</param>
        /// <param name="x">Rectangle left X coordinate.</param>
        /// <param name="y">Rectangle top Y coordinate.</param>
        /// <param name="w">Rectangle width in pixels.</param>
        /// <param name="h">Rectangle height in pixels.</param>
        /// <param name="startBgra">Start edge B8G8R8A8 color (top or left).</param>
        /// <param name="endBgra">End edge B8G8R8A8 color (bottom or right).</param>
        /// <param name="horizontal">True for left-to-right gradient, false for top-to-bottom.</param>
        public static void FillLinearGradientRect(
            BasaltWindow window,
            int x,
            int y,
            uint w,
            uint h,
            uint startBgra,
            uint endBgra,
            bool horizontal = false)
        {
            if (!TryGetWindowSurface(window, out PixelSurface surface))
            {
                return;
            }
            FillLinearGradientRectCore(surface, x, y, w, h, startBgra, endBgra, horizontal);
            BasaltAbi.MemoryFence();
        }

        /// <summary>Draws anti-aliased ASCII text using the complete 5x7 glyph set into a managed BGRA8888 pixel array.</summary>
        /// <param name="pixels">Destination tightly packed BGRA8888 pixel array.</param>
        /// <param name="surfaceWidth">Surface width in pixels.</param>
        /// <param name="surfaceHeight">Surface height in pixels.</param>
        /// <param name="x">Left pixel X coordinate for the first glyph.</param>
        /// <param name="y">Top pixel Y coordinate for the glyph cell box.</param>
        /// <param name="text">ASCII text to render.</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 foreground text color.</param>
        /// <param name="scale">Integer scale factor (1 or 2).</param>
        public static void DrawTextAa(
            uint[] pixels,
            uint surfaceWidth,
            uint surfaceHeight,
            int x,
            int y,
            string text,
            uint colorBgra,
            uint scale = 1U)
        {
            if (!IsValidArraySurface(pixels, surfaceWidth, surfaceHeight) || text == null || text.Length == 0)
            {
                return;
            }
            fixed (uint* ptr = pixels)
            {
                DrawTextStringCore(new PixelSurface(ptr, surfaceWidth, surfaceHeight, surfaceWidth), x, y, text, colorBgra, scale);
            }
        }

        /// <summary>Draws anti-aliased ASCII text from a byte buffer slice into a managed BGRA8888 pixel array without allocating strings.</summary>
        /// <param name="pixels">Destination tightly packed BGRA8888 pixel array.</param>
        /// <param name="surfaceWidth">Surface width in pixels.</param>
        /// <param name="surfaceHeight">Surface height in pixels.</param>
        /// <param name="x">Left pixel X coordinate for the first glyph.</param>
        /// <param name="y">Top pixel Y coordinate for the glyph cell box.</param>
        /// <param name="ascii">Source ASCII byte buffer.</param>
        /// <param name="offset">Starting byte index inside <paramref name="ascii"/>.</param>
        /// <param name="length">Number of ASCII bytes to render.</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 foreground text color.</param>
        /// <param name="scale">Integer scale factor (1 or 2).</param>
        public static void DrawTextAa(
            uint[] pixels,
            uint surfaceWidth,
            uint surfaceHeight,
            int x,
            int y,
            byte[] ascii,
            int offset,
            int length,
            uint colorBgra,
            uint scale = 1U)
        {
            if (!IsValidArraySurface(pixels, surfaceWidth, surfaceHeight) || ascii == null || offset < 0 || length <= 0 || offset >= ascii.Length)
            {
                return;
            }
            int avail = ascii.Length - offset;
            int count = length < avail ? length : avail;
            fixed (uint* ptr = pixels)
            fixed (byte* bPtr = &ascii[offset])
            {
                DrawTextSpanCore(new PixelSurface(ptr, surfaceWidth, surfaceHeight, surfaceWidth), x, y, new ReadOnlySpan<byte>(bPtr, count), colorBgra, scale);
            }
        }

        /// <summary>Draws anti-aliased ASCII text from a read-only byte span into a managed BGRA8888 pixel array without allocating strings.</summary>
        /// <param name="pixels">Destination tightly packed BGRA8888 pixel array.</param>
        /// <param name="surfaceWidth">Surface width in pixels.</param>
        /// <param name="surfaceHeight">Surface height in pixels.</param>
        /// <param name="x">Left pixel X coordinate for the first glyph.</param>
        /// <param name="y">Top pixel Y coordinate for the glyph cell box.</param>
        /// <param name="ascii">Source ASCII byte span.</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 foreground text color.</param>
        /// <param name="scale">Integer scale factor (1 or 2).</param>
        public static void DrawTextAa(
            uint[] pixels,
            uint surfaceWidth,
            uint surfaceHeight,
            int x,
            int y,
            ReadOnlySpan<byte> ascii,
            uint colorBgra,
            uint scale = 1U)
        {
            if (!IsValidArraySurface(pixels, surfaceWidth, surfaceHeight) || ascii.Length == 0)
            {
                return;
            }
            fixed (uint* ptr = pixels)
            {
                DrawTextSpanCore(new PixelSurface(ptr, surfaceWidth, surfaceHeight, surfaceWidth), x, y, ascii, colorBgra, scale);
            }
        }

        /// <summary>Draws anti-aliased ASCII text using the complete 5x7 glyph set into an owned <see cref="BasaltWindow"/> surface.</summary>
        /// <param name="window">Target window with an owned writable pixel buffer.</param>
        /// <param name="x">Left pixel X coordinate for the first glyph.</param>
        /// <param name="y">Top pixel Y coordinate for the glyph cell box.</param>
        /// <param name="text">ASCII text to render.</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 foreground text color.</param>
        /// <param name="scale">Integer scale factor (1 or 2).</param>
        public static void DrawTextAa(
            BasaltWindow window,
            int x,
            int y,
            string text,
            uint colorBgra,
            uint scale = 1U)
        {
            if (!TryGetWindowSurface(window, out PixelSurface surface) || text == null || text.Length == 0)
            {
                return;
            }
            DrawTextStringCore(surface, x, y, text, colorBgra, scale);
            BasaltAbi.MemoryFence();
        }

        /// <summary>Draws anti-aliased ASCII text from a byte buffer slice into an owned <see cref="BasaltWindow"/> surface without allocating strings.</summary>
        /// <param name="window">Target window with an owned writable pixel buffer.</param>
        /// <param name="x">Left pixel X coordinate for the first glyph.</param>
        /// <param name="y">Top pixel Y coordinate for the glyph cell box.</param>
        /// <param name="ascii">Source ASCII byte buffer.</param>
        /// <param name="offset">Starting byte index inside <paramref name="ascii"/>.</param>
        /// <param name="length">Number of ASCII bytes to render.</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 foreground text color.</param>
        /// <param name="scale">Integer scale factor (1 or 2).</param>
        public static void DrawTextAa(
            BasaltWindow window,
            int x,
            int y,
            byte[] ascii,
            int offset,
            int length,
            uint colorBgra,
            uint scale = 1U)
        {
            if (!TryGetWindowSurface(window, out PixelSurface surface) || ascii == null || offset < 0 || length <= 0 || offset >= ascii.Length)
            {
                return;
            }
            int avail = ascii.Length - offset;
            int count = length < avail ? length : avail;
            fixed (byte* bPtr = &ascii[offset])
            {
                DrawTextSpanCore(surface, x, y, new ReadOnlySpan<byte>(bPtr, count), colorBgra, scale);
            }
            BasaltAbi.MemoryFence();
        }

        /// <summary>Draws anti-aliased ASCII text from a read-only byte span into an owned <see cref="BasaltWindow"/> surface without allocating strings.</summary>
        /// <param name="window">Target window with an owned writable pixel buffer.</param>
        /// <param name="x">Left pixel X coordinate for the first glyph.</param>
        /// <param name="y">Top pixel Y coordinate for the glyph cell box.</param>
        /// <param name="ascii">Source ASCII byte span.</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 foreground text color.</param>
        /// <param name="scale">Integer scale factor (1 or 2).</param>
        public static void DrawTextAa(
            BasaltWindow window,
            int x,
            int y,
            ReadOnlySpan<byte> ascii,
            uint colorBgra,
            uint scale = 1U)
        {
            if (!TryGetWindowSurface(window, out PixelSurface surface) || ascii.Length == 0)
            {
                return;
            }
            DrawTextSpanCore(surface, x, y, ascii, colorBgra, scale);
            BasaltAbi.MemoryFence();
        }

        /// <summary>Draws anti-aliased fixed-width 5x7 ASCII text into a managed BGRA8888 pixel array.</summary>
        /// <param name="pixels">Destination tightly packed BGRA8888 pixel array.</param>
        /// <param name="surfaceWidth">Surface width in pixels.</param>
        /// <param name="surfaceHeight">Surface height in pixels.</param>
        /// <param name="x">Left pixel X coordinate for the first glyph.</param>
        /// <param name="y">Top pixel Y coordinate for the glyph cell box.</param>
        /// <param name="text">ASCII text to render.</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 foreground text color.</param>
        /// <param name="scale">Integer scale factor (1 or 2).</param>
        public static void DrawTextMonoAa(
            uint[] pixels,
            uint surfaceWidth,
            uint surfaceHeight,
            int x,
            int y,
            string text,
            uint colorBgra,
            uint scale = 1U)
        {
            if (!IsValidArraySurface(pixels, surfaceWidth, surfaceHeight) || text == null || text.Length == 0)
            {
                return;
            }
            fixed (uint* ptr = pixels)
            {
                DrawMonoTextStringCore(new PixelSurface(ptr, surfaceWidth, surfaceHeight, surfaceWidth), x, y, text, colorBgra, scale);
            }
        }

        /// <summary>Draws anti-aliased fixed-width 5x7 ASCII text from a byte slice into an owned <see cref="BasaltWindow"/> surface.</summary>
        /// <param name="window">Target window with an owned writable pixel buffer.</param>
        /// <param name="x">Left pixel X coordinate for the first glyph.</param>
        /// <param name="y">Top pixel Y coordinate for the glyph cell box.</param>
        /// <param name="ascii">Source ASCII byte buffer.</param>
        /// <param name="offset">Starting byte index inside <paramref name="ascii"/>.</param>
        /// <param name="length">Valid byte count.</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 foreground text color.</param>
        /// <param name="scale">Integer scale factor (1 or 2).</param>
        public static void DrawTextMonoAa(
            BasaltWindow window,
            int x,
            int y,
            byte[] ascii,
            int offset,
            int length,
            uint colorBgra,
            uint scale = 1U)
        {
            if (!TryGetWindowSurface(window, out PixelSurface surface) || ascii == null || offset < 0 || length <= 0 || offset >= ascii.Length)
            {
                return;
            }
            int avail = ascii.Length - offset;
            int count = length < avail ? length : avail;
            fixed (byte* bPtr = &ascii[offset])
            {
                DrawMonoTextSpanCore(surface, x, y, new ReadOnlySpan<byte>(bPtr, count), colorBgra, scale);
            }
            BasaltAbi.MemoryFence();
        }

        /// <summary>Draws an anti-aliased SDF circle with optional inner border into a managed BGRA8888 pixel array.</summary>
        /// <param name="pixels">Destination tightly packed BGRA8888 pixel array.</param>
        /// <param name="surfaceWidth">Surface width in pixels.</param>
        /// <param name="surfaceHeight">Surface height in pixels.</param>
        /// <param name="cx">Center X coordinate in pixels.</param>
        /// <param name="cy">Center Y coordinate in pixels.</param>
        /// <param name="radiusPx">Circle radius in pixels.</param>
        /// <param name="borderPx">Inner border thickness in pixels (0 for fill only).</param>
        /// <param name="fillBgra">32-bit B8G8R8A8 fill color.</param>
        /// <param name="borderBgra">32-bit B8G8R8A8 border stroke color.</param>
        public static void FillCircle(
            uint[] pixels,
            uint surfaceWidth,
            uint surfaceHeight,
            int cx,
            int cy,
            uint radiusPx,
            uint borderPx,
            uint fillBgra,
            uint borderBgra)
        {
            if (!IsValidArraySurface(pixels, surfaceWidth, surfaceHeight) || radiusPx == 0U)
            {
                return;
            }
            fixed (uint* ptr = pixels)
            {
                FillCircleCore(
                    new PixelSurface(ptr, surfaceWidth, surfaceHeight, surfaceWidth),
                    (cx * 256) + 128,
                    (cy * 256) + 128,
                    (int)(radiusPx * 256U),
                    (int)(borderPx * 256U),
                    fillBgra,
                    borderBgra);
            }
        }

        /// <summary>Draws an anti-aliased SDF circle with optional inner border into an owned <see cref="BasaltWindow"/> surface.</summary>
        /// <param name="window">Target window with an owned writable pixel buffer.</param>
        /// <param name="cx">Center X coordinate in pixels.</param>
        /// <param name="cy">Center Y coordinate in pixels.</param>
        /// <param name="radiusPx">Circle radius in pixels.</param>
        /// <param name="borderPx">Inner border thickness in pixels (0 for fill only).</param>
        /// <param name="fillBgra">32-bit B8G8R8A8 fill color.</param>
        /// <param name="borderBgra">32-bit B8G8R8A8 border stroke color.</param>
        public static void FillCircle(
            BasaltWindow window,
            int cx,
            int cy,
            uint radiusPx,
            uint borderPx,
            uint fillBgra,
            uint borderBgra)
        {
            if (!TryGetWindowSurface(window, out PixelSurface surface) || radiusPx == 0U)
            {
                return;
            }
            FillCircleCore(surface, (cx * 256) + 128, (cy * 256) + 128, (int)(radiusPx * 256U), (int)(borderPx * 256U), fillBgra, borderBgra);
            BasaltAbi.MemoryFence();
        }

        /// <summary>Draws an anti-aliased round-capped line segment into a managed BGRA8888 pixel array using 8.8 fixed-point stroke width.</summary>
        /// <param name="pixels">Destination tightly packed BGRA8888 pixel array.</param>
        /// <param name="surfaceWidth">Surface width in pixels.</param>
        /// <param name="surfaceHeight">Surface height in pixels.</param>
        /// <param name="x0">Start X coordinate in pixels.</param>
        /// <param name="y0">Start Y coordinate in pixels.</param>
        /// <param name="x1">End X coordinate in pixels.</param>
        /// <param name="y1">End Y coordinate in pixels.</param>
        /// <param name="strokeWidth256">Line thickness in 8.8 fixed-point pixels (256 = 1 px).</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 stroke color.</param>
        public static void DrawLineAa(
            uint[] pixels,
            uint surfaceWidth,
            uint surfaceHeight,
            int x0,
            int y0,
            int x1,
            int y1,
            uint strokeWidth256,
            uint colorBgra)
        {
            if (!IsValidArraySurface(pixels, surfaceWidth, surfaceHeight) || strokeWidth256 == 0U)
            {
                return;
            }
            fixed (uint* ptr = pixels)
            {
                DrawLineAaCore(
                    new PixelSurface(ptr, surfaceWidth, surfaceHeight, surfaceWidth),
                    (x0 * 256) + 128,
                    (y0 * 256) + 128,
                    (x1 * 256) + 128,
                    (y1 * 256) + 128,
                    (int)strokeWidth256,
                    colorBgra);
            }
        }

        /// <summary>Draws an anti-aliased round-capped line segment into an owned <see cref="BasaltWindow"/> surface using 8.8 fixed-point stroke width.</summary>
        /// <param name="window">Target window with an owned writable pixel buffer.</param>
        /// <param name="x0">Start X coordinate in pixels.</param>
        /// <param name="y0">Start Y coordinate in pixels.</param>
        /// <param name="x1">End X coordinate in pixels.</param>
        /// <param name="y1">End Y coordinate in pixels.</param>
        /// <param name="strokeWidth256">Line thickness in 8.8 fixed-point pixels (256 = 1 px).</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 stroke color.</param>
        public static void DrawLineAa(
            BasaltWindow window,
            int x0,
            int y0,
            int x1,
            int y1,
            uint strokeWidth256,
            uint colorBgra)
        {
            if (!TryGetWindowSurface(window, out PixelSurface surface) || strokeWidth256 == 0U)
            {
                return;
            }
            DrawLineAaCore(surface, (x0 * 256) + 128, (y0 * 256) + 128, (x1 * 256) + 128, (y1 * 256) + 128, (int)strokeWidth256, colorBgra);
            BasaltAbi.MemoryFence();
        }

        /// <summary>Draws an anti-aliased circle outline into a managed BGRA8888 pixel array using 8.8 fixed-point radius and stroke width.</summary>
        /// <param name="pixels">Destination tightly packed BGRA8888 pixel array.</param>
        /// <param name="surfaceWidth">Surface width in pixels.</param>
        /// <param name="surfaceHeight">Surface height in pixels.</param>
        /// <param name="cx">Center X coordinate in pixels.</param>
        /// <param name="cy">Center Y coordinate in pixels.</param>
        /// <param name="radius256">Circle radius in 8.8 fixed-point pixels.</param>
        /// <param name="strokeWidth256">Stroke thickness in 8.8 fixed-point pixels.</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 stroke color.</param>
        public static void DrawCircleStrokeAa(
            uint[] pixels,
            uint surfaceWidth,
            uint surfaceHeight,
            int cx,
            int cy,
            uint radius256,
            uint strokeWidth256,
            uint colorBgra)
        {
            if (!IsValidArraySurface(pixels, surfaceWidth, surfaceHeight) || radius256 == 0U || strokeWidth256 == 0U)
            {
                return;
            }
            fixed (uint* ptr = pixels)
            {
                DrawCircleStrokeAaCore(
                    new PixelSurface(ptr, surfaceWidth, surfaceHeight, surfaceWidth),
                    (cx * 256) + 128,
                    (cy * 256) + 128,
                    (int)radius256,
                    (int)strokeWidth256,
                    colorBgra);
            }
        }

        /// <summary>Draws an anti-aliased circle outline into an owned <see cref="BasaltWindow"/> surface using 8.8 fixed-point radius and stroke width.</summary>
        /// <param name="window">Target window with an owned writable pixel buffer.</param>
        /// <param name="cx">Center X coordinate in pixels.</param>
        /// <param name="cy">Center Y coordinate in pixels.</param>
        /// <param name="radius256">Circle radius in 8.8 fixed-point pixels.</param>
        /// <param name="strokeWidth256">Stroke thickness in 8.8 fixed-point pixels.</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 stroke color.</param>
        public static void DrawCircleStrokeAa(
            BasaltWindow window,
            int cx,
            int cy,
            uint radius256,
            uint strokeWidth256,
            uint colorBgra)
        {
            if (!TryGetWindowSurface(window, out PixelSurface surface) || radius256 == 0U || strokeWidth256 == 0U)
            {
                return;
            }
            DrawCircleStrokeAaCore(surface, (cx * 256) + 128, (cy * 256) + 128, (int)radius256, (int)strokeWidth256, colorBgra);
            BasaltAbi.MemoryFence();
        }

        /// <summary>Draws a 4x4 supersampled convex quadrilateral into a managed BGRA8888 pixel array.</summary>
        /// <param name="pixels">Destination tightly packed BGRA8888 pixel array.</param>
        /// <param name="surfaceWidth">Surface width in pixels.</param>
        /// <param name="surfaceHeight">Surface height in pixels.</param>
        /// <param name="x0">Vertex 0 X coordinate in pixels.</param>
        /// <param name="y0">Vertex 0 Y coordinate in pixels.</param>
        /// <param name="x1">Vertex 1 X coordinate in pixels.</param>
        /// <param name="y1">Vertex 1 Y coordinate in pixels.</param>
        /// <param name="x2">Vertex 2 X coordinate in pixels.</param>
        /// <param name="y2">Vertex 2 Y coordinate in pixels.</param>
        /// <param name="x3">Vertex 3 X coordinate in pixels.</param>
        /// <param name="y3">Vertex 3 Y coordinate in pixels.</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 fill color.</param>
        public static void FillConvexQuadAa(
            uint[] pixels,
            uint surfaceWidth,
            uint surfaceHeight,
            int x0,
            int y0,
            int x1,
            int y1,
            int x2,
            int y2,
            int x3,
            int y3,
            uint colorBgra)
        {
            if (!IsValidArraySurface(pixels, surfaceWidth, surfaceHeight))
            {
                return;
            }
            fixed (uint* ptr = pixels)
            {
                FillConvexQuadAaCore(
                    new PixelSurface(ptr, surfaceWidth, surfaceHeight, surfaceWidth),
                    x0 * 256,
                    y0 * 256,
                    x1 * 256,
                    y1 * 256,
                    x2 * 256,
                    y2 * 256,
                    x3 * 256,
                    y3 * 256,
                    colorBgra);
            }
        }

        /// <summary>Draws a 4x4 supersampled convex quadrilateral into an owned <see cref="BasaltWindow"/> surface.</summary>
        /// <param name="window">Target window with an owned writable pixel buffer.</param>
        /// <param name="x0">Vertex 0 X coordinate in pixels.</param>
        /// <param name="y0">Vertex 0 Y coordinate in pixels.</param>
        /// <param name="x1">Vertex 1 X coordinate in pixels.</param>
        /// <param name="y1">Vertex 1 Y coordinate in pixels.</param>
        /// <param name="x2">Vertex 2 X coordinate in pixels.</param>
        /// <param name="y2">Vertex 2 Y coordinate in pixels.</param>
        /// <param name="x3">Vertex 3 X coordinate in pixels.</param>
        /// <param name="y3">Vertex 3 Y coordinate in pixels.</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 fill color.</param>
        public static void FillConvexQuadAa(
            BasaltWindow window,
            int x0,
            int y0,
            int x1,
            int y1,
            int x2,
            int y2,
            int x3,
            int y3,
            uint colorBgra)
        {
            if (!TryGetWindowSurface(window, out PixelSurface surface))
            {
                return;
            }
            FillConvexQuadAaCore(
                surface,
                x0 * 256,
                y0 * 256,
                x1 * 256,
                y1 * 256,
                x2 * 256,
                y2 * 256,
                x3 * 256,
                y3 * 256,
                colorBgra);
            BasaltAbi.MemoryFence();
        }

        /// <summary>Draws a 4x4 supersampled triangle into a managed BGRA8888 pixel array.</summary>
        /// <param name="pixels">Destination tightly packed BGRA8888 pixel array.</param>
        /// <param name="surfaceWidth">Surface width in pixels.</param>
        /// <param name="surfaceHeight">Surface height in pixels.</param>
        /// <param name="x0">Vertex 0 X coordinate in pixels.</param>
        /// <param name="y0">Vertex 0 Y coordinate in pixels.</param>
        /// <param name="x1">Vertex 1 X coordinate in pixels.</param>
        /// <param name="y1">Vertex 1 Y coordinate in pixels.</param>
        /// <param name="x2">Vertex 2 X coordinate in pixels.</param>
        /// <param name="y2">Vertex 2 Y coordinate in pixels.</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 fill color.</param>
        public static void FillTriangleAa(
            uint[] pixels,
            uint surfaceWidth,
            uint surfaceHeight,
            int x0,
            int y0,
            int x1,
            int y1,
            int x2,
            int y2,
            uint colorBgra)
        {
            if (!IsValidArraySurface(pixels, surfaceWidth, surfaceHeight))
            {
                return;
            }
            fixed (uint* ptr = pixels)
            {
                FillTriangleAaCore(
                    new PixelSurface(ptr, surfaceWidth, surfaceHeight, surfaceWidth),
                    x0 * 256,
                    y0 * 256,
                    x1 * 256,
                    y1 * 256,
                    x2 * 256,
                    y2 * 256,
                    colorBgra);
            }
        }

        /// <summary>Draws a 4x4 supersampled triangle into an owned <see cref="BasaltWindow"/> surface.</summary>
        /// <param name="window">Target window with an owned writable pixel buffer.</param>
        /// <param name="x0">Vertex 0 X coordinate in pixels.</param>
        /// <param name="y0">Vertex 0 Y coordinate in pixels.</param>
        /// <param name="x1">Vertex 1 X coordinate in pixels.</param>
        /// <param name="y1">Vertex 1 Y coordinate in pixels.</param>
        /// <param name="x2">Vertex 2 X coordinate in pixels.</param>
        /// <param name="y2">Vertex 2 Y coordinate in pixels.</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 fill color.</param>
        public static void FillTriangleAa(
            BasaltWindow window,
            int x0,
            int y0,
            int x1,
            int y1,
            int x2,
            int y2,
            uint colorBgra)
        {
            if (!TryGetWindowSurface(window, out PixelSurface surface))
            {
                return;
            }
            FillTriangleAaCore(surface, x0 * 256, y0 * 256, x1 * 256, y1 * 256, x2 * 256, y2 * 256, colorBgra);
            BasaltAbi.MemoryFence();
        }

        /// <summary>Validates that a managed pixel array matches the requested surface dimensions.</summary>
        /// <param name="pixels">Pixel buffer array.</param>
        /// <param name="surfaceWidth">Surface width in pixels.</param>
        /// <param name="surfaceHeight">Surface height in pixels.</param>
        /// <returns>True when the buffer can safely back the surface.</returns>
        internal static bool IsValidArraySurface(uint[] pixels, uint surfaceWidth, uint surfaceHeight)
            => pixels != null && surfaceWidth != 0U && surfaceHeight != 0U && (ulong)pixels.Length >= ((ulong)surfaceWidth * (ulong)surfaceHeight);

        /// <summary>Builds a <see cref="PixelSurface"/> view over an owned writable <see cref="BasaltWindow"/> swapchain.</summary>
        /// <param name="window">Target window.</param>
        /// <param name="surface">Receives the surface view on success.</param>
        /// <returns>True when the window holds a valid mapped pixel surface.</returns>
        internal static bool TryGetWindowSurface(BasaltWindow window, out PixelSurface surface)
        {
            surface = default;
            if (window == null || window.PixelBufferAddress == 0UL || window.Width == 0U || window.Height == 0U || (window.StrideBytes & 3U) != 0U)
            {
                return false;
            }
            surface = new PixelSurface((uint*)window.PixelBufferAddress, window.Width, window.Height, (ulong)(window.StrideBytes >> 2));
            return true;
        }

        /// <summary>Fills a clipped rectangle in <paramref name="surface"/> using alpha-preserving SrcOver blending.</summary>
        /// <param name="surface">Target pixel surface.</param>
        /// <param name="x">Left X coordinate.</param>
        /// <param name="y">Top Y coordinate.</param>
        /// <param name="w">Width in pixels.</param>
        /// <param name="h">Height in pixels.</param>
        /// <param name="colorBgra">Fill color.</param>
        private static void FillRectCore(PixelSurface surface, int x, int y, uint w, uint h, uint colorBgra)
        {
            uint alpha = (colorBgra >> 24) & 0xFFU;
            if (alpha == 0U || w == 0U || h == 0U)
            {
                return;
            }
            if (!ComputeClipBounds(surface.Width, surface.Height, x, y, w, h, out uint x0, out uint y0, out uint x1, out uint y1))
            {
                return;
            }
            if (alpha == 255U)
            {
                uint opaqueColor = 0xFF000000U | (colorBgra & 0x00FFFFFFU);
                for (uint py = y0; py < y1; py++)
                {
                    uint* row = surface.BasePtr + ((ulong)py * surface.StridePixels);
                    for (uint px = x0; px < x1; px++)
                    {
                        row[px] = opaqueColor;
                    }
                }
                return;
            }
            for (uint py = y0; py < y1; py++)
            {
                uint* row = surface.BasePtr + ((ulong)py * surface.StridePixels);
                for (uint px = x0; px < x1; px++)
                {
                    row[px] = BlendCoverage(row[px], colorBgra, alpha);
                }
            }
        }

        /// <summary>Rasterizes an anti-aliased SDF rounded rectangle into <paramref name="surface"/>.</summary>
        /// <param name="surface">Target pixel surface.</param>
        /// <param name="x">Left X coordinate.</param>
        /// <param name="y">Top Y coordinate.</param>
        /// <param name="w">Width in pixels.</param>
        /// <param name="h">Height in pixels.</param>
        /// <param name="radiusPx">Uniform corner radius in pixels.</param>
        /// <param name="borderPx">Inner border thickness in pixels.</param>
        /// <param name="fillBgra">Fill color.</param>
        /// <param name="borderBgra">Border color.</param>
        private static void FillRoundedRectCore(
            PixelSurface surface,
            int x,
            int y,
            uint w,
            uint h,
            uint radiusPx,
            uint borderPx,
            uint fillBgra,
            uint borderBgra)
        {
            if (w == 0U || h == 0U)
            {
                return;
            }
            if (!ComputeClipBounds(surface.Width, surface.Height, x, y, w, h, out uint x0, out uint y0, out uint x1, out uint y1))
            {
                return;
            }
            uint maxR = w < h ? (w / 2U) : (h / 2U);
            uint r = radiusPx > maxR ? maxR : radiusPx;
            uint bPx = borderPx > maxR ? maxR : borderPx;
            uint fillA = (fillBgra >> 24) & 0xFFU;
            uint borderA = (borderBgra >> 24) & 0xFFU;
            if (fillA == 0U && (bPx == 0U || borderA == 0U))
            {
                return;
            }

            long rFixed = (long)r * 256L;
            long innerRFixed = r > bPx ? (long)(r - bPx) * 256L : 0L;
            long bFixed = (long)bPx * 256L;

            for (uint py = y0; py < y1; py++)
            {
                uint* row = surface.BasePtr + ((ulong)py * surface.StridePixels);
                long ly = (((long)py - (long)y) * 256L) + 128L;
                long dyFromBot = ((long)h * 256L) - ly;
                long edgeY = ly < dyFromBot ? ly : dyFromBot;
                for (uint px = x0; px < x1; px++)
                {
                    long lx = (((long)px - (long)x) * 256L) + 128L;
                    long dxFromRight = ((long)w * 256L) - lx;
                    long edgeX = lx < dxFromRight ? lx : dxFromRight;

                    long outerDist = EvalRoundedRectSdf(edgeX, edgeY, rFixed);
                    uint outerCov = SdfCoverage255(outerDist);
                    if (outerCov == 0U)
                    {
                        continue;
                    }
                    row[px] = EvalRoundedRectPixel(row[px], edgeX, edgeY, outerCov, bPx, bFixed, innerRFixed, fillBgra, fillA, borderBgra, borderA);
                }
            }
        }

        /// <summary>Rasterizes a vertical or horizontal linear gradient rectangle into <paramref name="surface"/>.</summary>
        /// <param name="surface">Target pixel surface.</param>
        /// <param name="x">Left X coordinate.</param>
        /// <param name="y">Top Y coordinate.</param>
        /// <param name="w">Width in pixels.</param>
        /// <param name="h">Height in pixels.</param>
        /// <param name="startBgra">Start edge color.</param>
        /// <param name="endBgra">End edge color.</param>
        /// <param name="horizontal">True for horizontal interpolation, false for vertical.</param>
        private static void FillLinearGradientRectCore(
            PixelSurface surface,
            int x,
            int y,
            uint w,
            uint h,
            uint startBgra,
            uint endBgra,
            bool horizontal)
        {
            if (w == 0U || h == 0U)
            {
                return;
            }
            if (!ComputeClipBounds(surface.Width, surface.Height, x, y, w, h, out uint x0, out uint y0, out uint x1, out uint y1))
            {
                return;
            }
            uint denom = horizontal ? (w > 1U ? w - 1U : 1U) : (h > 1U ? h - 1U : 1U);
            bool opaque = ((startBgra >> 24) == 0xFFU) && ((endBgra >> 24) == 0xFFU);

            for (uint py = y0; py < y1; py++)
            {
                uint* row = surface.BasePtr + ((ulong)py * surface.StridePixels);
                if (!horizontal && opaque)
                {
                    uint rowColor = LerpBgra(startBgra, endBgra, (uint)((long)py - (long)y), denom);
                    for (uint px = x0; px < x1; px++)
                    {
                        row[px] = rowColor;
                    }
                    continue;
                }
                uint vColor = horizontal ? 0U : LerpBgra(startBgra, endBgra, (uint)((long)py - (long)y), denom);
                for (uint px = x0; px < x1; px++)
                {
                    uint col = horizontal ? LerpBgra(startBgra, endBgra, (uint)((long)px - (long)x), denom) : vColor;
                    row[px] = opaque ? col : BlendSrcOver(row[px], col);
                }
            }
        }

        /// <summary>Draws proportional anti-aliased UTF-16 text from a string into <paramref name="surface"/> via <see cref="BasaltUiFont"/>.</summary>
        /// <param name="surface">Target pixel surface.</param>
        /// <param name="x">Starting X coordinate.</param>
        /// <param name="y">Cap-top Y coordinate.</param>
        /// <param name="text">Source string.</param>
        /// <param name="colorBgra">Foreground color.</param>
        /// <param name="scale">Integer scale factor (1 or 2).</param>
        private static void DrawTextStringCore(PixelSurface surface, int x, int y, string text, uint colorBgra, uint scale)
        {
            uint colorA = (colorBgra >> 24) & 0xFFU;
            if (colorA == 0U)
            {
                return;
            }
            uint effScale = scale >= 2U ? 2U : 1U;
            int capOff = effScale >= 2U ? BasaltUiFont.CapOffset2x : BasaltUiFont.CapOffset1x;
            ReadOnlySpan<byte> pix = BasaltUiFont.GetPixelStream(effScale);
            int cursorX = x;
            for (int i = 0; i < text.Length; i++)
            {
                char ch = text[i];
                if (ch == '\0')
                {
                    break;
                }
                BasaltUiFont.GlyphMetrics m = BasaltUiFont.GetMetrics(BasaltUiFont.MapCodePoint(ch), effScale);
                RasterizeUiGlyph(surface, pix, cursorX, y - capOff, m, colorBgra, colorA);
                cursorX += (int)m.Advance;
            }
        }

        /// <summary>Draws proportional anti-aliased UTF-8 text from a byte span into <paramref name="surface"/> via <see cref="BasaltUiFont"/>.</summary>
        /// <param name="surface">Target pixel surface.</param>
        /// <param name="x">Starting X coordinate.</param>
        /// <param name="y">Cap-top Y coordinate.</param>
        /// <param name="utf8">Source UTF-8 bytes.</param>
        /// <param name="colorBgra">Foreground color.</param>
        /// <param name="scale">Integer scale factor (1 or 2).</param>
        private static void DrawTextSpanCore(PixelSurface surface, int x, int y, ReadOnlySpan<byte> utf8, uint colorBgra, uint scale)
        {
            uint colorA = (colorBgra >> 24) & 0xFFU;
            if (colorA == 0U)
            {
                return;
            }
            uint effScale = scale >= 2U ? 2U : 1U;
            int capOff = effScale >= 2U ? BasaltUiFont.CapOffset2x : BasaltUiFont.CapOffset1x;
            ReadOnlySpan<byte> pix = BasaltUiFont.GetPixelStream(effScale);
            int cursorX = x;
            int idx = 0;
            while (idx < utf8.Length)
            {
                uint cp = BasaltUiFont.DecodeUtf8(utf8, ref idx);
                if (cp == 0U)
                {
                    break;
                }
                BasaltUiFont.GlyphMetrics m = BasaltUiFont.GetMetrics(BasaltUiFont.MapCodePoint(cp), effScale);
                RasterizeUiGlyph(surface, pix, cursorX, y - capOff, m, colorBgra, colorA);
                cursorX += (int)m.Advance;
            }
        }

        /// <summary>Rasterizes one cropped proportional 4-bit anti-aliased glyph from <paramref name="pix"/> into <paramref name="surface"/>.</summary>
        /// <param name="surface">Target pixel surface.</param>
        /// <param name="pix">Scale-matched uppercase hex-nibble pixel stream.</param>
        /// <param name="cursorX">Cursor left X coordinate.</param>
        /// <param name="cellTopY">Cell top Y coordinate.</param>
        /// <param name="m">Decoded glyph metrics.</param>
        /// <param name="colorBgra">Foreground text color.</param>
        /// <param name="colorA">Foreground alpha channel (`0..255`).</param>
        private static void RasterizeUiGlyph(
            PixelSurface surface,
            ReadOnlySpan<byte> pix,
            int cursorX,
            int cellTopY,
            BasaltUiFont.GlyphMetrics m,
            uint colorBgra,
            uint colorA)
        {
            if (m.Width == 0U || m.Height == 0U)
            {
                return;
            }
            int gx = cursorX + m.BearingX;
            int gy = cellTopY + m.BearingY;
            int w = (int)m.Width;
            int h = (int)m.Height;
            int off = m.Offset;
            for (int row = 0; row < h; row++)
            {
                int rowOff = off + (row * w);
                for (int col = 0; col < w; col++)
                {
                    int idx = rowOff + col;
                    if (idx < 0 || idx >= pix.Length)
                    {
                        return;
                    }
                    uint cov = (uint)BasaltUiFont.DecodeHex(pix[idx]) * 17U;
                    if (cov > 0U)
                    {
                        BlendSurfacePixel(surface, gx + col, gy + row, colorBgra, ((cov * colorA) + 127U) / 255U);
                    }
                }
            }
        }

        /// <summary>Draws anti-aliased fixed-width 5x7 ASCII text from a string into <paramref name="surface"/>.</summary>
        /// <param name="surface">Target pixel surface.</param>
        /// <param name="x">Starting X coordinate.</param>
        /// <param name="y">Top Y coordinate.</param>
        /// <param name="text">Source string.</param>
        /// <param name="colorBgra">Foreground color.</param>
        /// <param name="scale">Integer scale factor (1 or 2).</param>
        private static void DrawMonoTextStringCore(PixelSurface surface, int x, int y, string text, uint colorBgra, uint scale)
        {
            uint colorA = (colorBgra >> 24) & 0xFFU;
            if (colorA == 0U)
            {
                return;
            }
            uint effScale = scale >= 2U ? 2U : 1U;
            int advance = (int)(BitmapFont5x7.CellAdvance * effScale);
            int cursorX = x;
            for (int i = 0; i < text.Length; i++)
            {
                ulong bits = BitmapFont5x7.GetGlyphBits(text[i]);
                if (bits != 0UL)
                {
                    RasterizeGlyph(surface, cursorX, y, bits, colorBgra, colorA, effScale);
                }
                cursorX += advance;
            }
        }

        /// <summary>Draws anti-aliased fixed-width 5x7 ASCII text from a byte span into <paramref name="surface"/>.</summary>
        /// <param name="surface">Target pixel surface.</param>
        /// <param name="x">Starting X coordinate.</param>
        /// <param name="y">Top Y coordinate.</param>
        /// <param name="ascii">Source ASCII bytes.</param>
        /// <param name="colorBgra">Foreground color.</param>
        /// <param name="scale">Integer scale factor (1 or 2).</param>
        private static void DrawMonoTextSpanCore(PixelSurface surface, int x, int y, ReadOnlySpan<byte> ascii, uint colorBgra, uint scale)
        {
            uint colorA = (colorBgra >> 24) & 0xFFU;
            if (colorA == 0U)
            {
                return;
            }
            uint effScale = scale >= 2U ? 2U : 1U;
            int advance = (int)(BitmapFont5x7.CellAdvance * effScale);
            int cursorX = x;
            for (int i = 0; i < ascii.Length; i++)
            {
                ulong bits = BitmapFont5x7.GetGlyphBits((char)ascii[i]);
                if (bits != 0UL)
                {
                    RasterizeGlyph(surface, cursorX, y, bits, colorBgra, colorA, effScale);
                }
                cursorX += advance;
            }
        }

        /// <summary>Rasterizes one smoothed 5x7 glyph into <paramref name="surface"/>.</summary>
        /// <param name="surface">Target pixel surface.</param>
        /// <param name="gx">Glyph left X coordinate.</param>
        /// <param name="gy">Glyph top Y coordinate.</param>
        /// <param name="bits">35-bit 5x7 glyph bitmap.</param>
        /// <param name="colorBgra">Foreground text color.</param>
        /// <param name="colorA">Foreground alpha channel (0..255).</param>
        /// <param name="scale">Integer scale factor (1 or 2).</param>
        private static void RasterizeGlyph(PixelSurface surface, int gx, int gy, ulong bits, uint colorBgra, uint colorA, uint scale)
        {
            for (uint row = 0U; row < BitmapFont5x7.GlyphHeight; row++)
            {
                for (uint col = 0U; col < BitmapFont5x7.GlyphWidth; col++)
                {
                    EvalGlyphSubpixels(bits, col, row, scale, out uint c00, out uint c10, out uint c01, out uint c11);
                    if (scale == 1U)
                    {
                        if (c00 > 0U)
                        {
                            BlendSurfacePixel(surface, gx + (int)col, gy + (int)row, colorBgra, ((c00 * colorA) + 127U) / 255U);
                        }
                    }
                    else
                    {
                        int bx = gx + (int)(col * 2U);
                        int by = gy + (int)(row * 2U);
                        if (c00 > 0U)
                        {
                            BlendSurfacePixel(surface, bx, by, colorBgra, ((c00 * colorA) + 127U) / 255U);
                        }
                        if (c10 > 0U)
                        {
                            BlendSurfacePixel(surface, bx + 1, by, colorBgra, ((c10 * colorA) + 127U) / 255U);
                        }
                        if (c01 > 0U)
                        {
                            BlendSurfacePixel(surface, bx, by + 1, colorBgra, ((c01 * colorA) + 127U) / 255U);
                        }
                        if (c11 > 0U)
                        {
                            BlendSurfacePixel(surface, bx + 1, by + 1, colorBgra, ((c11 * colorA) + 127U) / 255U);
                        }
                    }
                }
            }
        }

        /// <summary>Computes diagonal-smoothed anti-aliased subpixel coverage values for one 5x7 glyph cell.</summary>
        /// <param name="bits">35-bit 5x7 glyph bitmap.</param>
        /// <param name="col">Cell column (0..4).</param>
        /// <param name="row">Cell row (0..6).</param>
        /// <param name="scale">Integer scale factor (1 or 2).</param>
        /// <param name="c00">Top-left (or 1x cell) coverage (0..255).</param>
        /// <param name="c10">Top-right 2x subpixel coverage (0..255).</param>
        /// <param name="c01">Bottom-left 2x subpixel coverage (0..255).</param>
        /// <param name="c11">Bottom-right 2x subpixel coverage (0..255).</param>
        private static void EvalGlyphSubpixels(
            ulong bits,
            uint col,
            uint row,
            uint scale,
            out uint c00,
            out uint c10,
            out uint c01,
            out uint c11)
        {
            bool on = BitmapFont5x7.SampleBit(bits, col, row);
            bool up = row > 0U && BitmapFont5x7.SampleBit(bits, col, row - 1U);
            bool dn = row < 6U && BitmapFont5x7.SampleBit(bits, col, row + 1U);
            bool lt = col > 0U && BitmapFont5x7.SampleBit(bits, col - 1U, row);
            bool rt = col < 4U && BitmapFont5x7.SampleBit(bits, col + 1U, row);

            if (scale == 1U)
            {
                c00 = on ? 248U : ((up && lt) || (up && rt) || (dn && lt) || (dn && rt) ? 96U : 0U);
                c10 = 0U;
                c01 = 0U;
                c11 = 0U;
                return;
            }
            c00 = on ? (up || lt ? 255U : 228U) : (up && lt ? 148U : 0U);
            c10 = on ? (up || rt ? 255U : 228U) : (up && rt ? 148U : 0U);
            c01 = on ? (dn || lt ? 255U : 228U) : (dn && lt ? 148U : 0U);
            c11 = on ? (dn || rt ? 255U : 228U) : (dn && rt ? 148U : 0U);
        }

        /// <summary>Blends a single pixel into <paramref name="surface"/> when coordinates lie inside bounds.</summary>
        /// <param name="surface">Target pixel surface.</param>
        /// <param name="px">Target X coordinate.</param>
        /// <param name="py">Target Y coordinate.</param>
        /// <param name="colorBgra">Foreground color.</param>
        /// <param name="cov255">Effective coverage (0..255).</param>
        internal static void BlendSurfacePixel(PixelSurface surface, int px, int py, uint colorBgra, uint cov255)
        {
            if (px < 0 || py < 0 || (uint)px >= surface.Width || (uint)py >= surface.Height)
            {
                return;
            }
            uint* cell = surface.BasePtr + ((ulong)(uint)py * surface.StridePixels) + (uint)px;
            *cell = BlendCoverage(*cell, colorBgra, cov255);
        }

        /// <summary>Rasterizes an anti-aliased SDF rounded rectangle specified in 8.8 fixed-point pixels.</summary>
        /// <param name="surface">Target pixel surface.</param>
        /// <param name="x256">Left X in 8.8 fixed-point pixels.</param>
        /// <param name="y256">Top Y in 8.8 fixed-point pixels.</param>
        /// <param name="w256">Width in 8.8 fixed-point pixels.</param>
        /// <param name="h256">Height in 8.8 fixed-point pixels.</param>
        /// <param name="r256">Corner radius in 8.8 fixed-point pixels.</param>
        /// <param name="border256">Inner border width in 8.8 fixed-point pixels (0 for fill only).</param>
        /// <param name="fillBgra">Fill color.</param>
        /// <param name="borderBgra">Border stroke color.</param>
        internal static void FillRoundedRectFixedCore(
            PixelSurface surface,
            int x256,
            int y256,
            int w256,
            int h256,
            int r256,
            int border256,
            uint fillBgra,
            uint borderBgra)
        {
            if (w256 <= 0 || h256 <= 0)
            {
                return;
            }
            uint fillA = (fillBgra >> 24) & 0xFFU;
            uint borderA = (borderBgra >> 24) & 0xFFU;
            if (fillA == 0U && (border256 <= 0 || borderA == 0U))
            {
                return;
            }
            if (!ComputeFixedClipBounds(surface, x256 - 256, y256 - 256, x256 + w256 + 256, y256 + h256 + 256, out uint x0, out uint y0, out uint x1, out uint y1))
            {
                return;
            }
            int halfMin = (w256 < h256 ? w256 : h256) / 2;
            long rFixed = r256 > halfMin ? halfMin : (r256 < 0 ? 0 : r256);
            long bFixed = border256 > halfMin ? halfMin : (border256 < 0 ? 0 : border256);
            long innerRFixed = rFixed > bFixed ? rFixed - bFixed : 0L;
            uint bFlag = bFixed > 0L ? 1U : 0U;

            for (uint py = y0; py < y1; py++)
            {
                uint* row = surface.BasePtr + ((ulong)py * surface.StridePixels);
                long sy = ((long)py * 256L) + 128L;
                long dy0 = sy - y256;
                long dy1 = ((long)y256 + (long)h256) - sy;
                long edgeY = dy0 < dy1 ? dy0 : dy1;
                for (uint px = x0; px < x1; px++)
                {
                    long sx = ((long)px * 256L) + 128L;
                    long dx0 = sx - x256;
                    long dx1 = ((long)x256 + (long)w256) - sx;
                    long edgeX = dx0 < dx1 ? dx0 : dx1;
                    long outerDist = EvalRoundedRectSdf(edgeX, edgeY, rFixed);
                    uint outerCov = SdfCoverage255(outerDist);
                    if (outerCov == 0U)
                    {
                        continue;
                    }
                    row[px] = EvalRoundedRectPixel(row[px], edgeX, edgeY, outerCov, bFlag, bFixed, innerRFixed, fillBgra, fillA, borderBgra, borderA);
                }
            }
        }

        /// <summary>Rasterizes an anti-aliased SDF rounded rectangle clipped to an outer rounded rectangle in 8.8 fixed-point pixels.</summary>
        /// <param name="surface">Target pixel surface.</param>
        /// <param name="x256">Rect left X in 8.8 fixed-point pixels.</param>
        /// <param name="y256">Rect top Y in 8.8 fixed-point pixels.</param>
        /// <param name="w256">Rect width in 8.8 fixed-point pixels.</param>
        /// <param name="h256">Rect height in 8.8 fixed-point pixels.</param>
        /// <param name="r256">Rect corner radius in 8.8 fixed-point pixels.</param>
        /// <param name="clipX256">Clip left X in 8.8 fixed-point pixels.</param>
        /// <param name="clipY256">Clip top Y in 8.8 fixed-point pixels.</param>
        /// <param name="clipW256">Clip width in 8.8 fixed-point pixels.</param>
        /// <param name="clipH256">Clip height in 8.8 fixed-point pixels.</param>
        /// <param name="clipR256">Clip corner radius in 8.8 fixed-point pixels.</param>
        /// <param name="fillBgra">Fill color.</param>
        internal static void FillRoundedRectClippedFixedCore(
            PixelSurface surface,
            int x256,
            int y256,
            int w256,
            int h256,
            int r256,
            int clipX256,
            int clipY256,
            int clipW256,
            int clipH256,
            int clipR256,
            uint fillBgra)
        {
            uint fillA = (fillBgra >> 24) & 0xFFU;
            if (fillA == 0U || w256 <= 0 || h256 <= 0 || clipW256 <= 0 || clipH256 <= 0)
            {
                return;
            }
            int bx0 = x256 > clipX256 ? x256 : clipX256;
            int by0 = y256 > clipY256 ? y256 : clipY256;
            int bx1 = (x256 + w256) < (clipX256 + clipW256) ? (x256 + w256) : (clipX256 + clipW256);
            int by1 = (y256 + h256) < (clipY256 + clipH256) ? (y256 + h256) : (clipY256 + clipH256);
            if (!ComputeFixedClipBounds(surface, bx0 - 256, by0 - 256, bx1 + 256, by1 + 256, out uint x0, out uint y0, out uint x1, out uint y1))
            {
                return;
            }
            int halfMin = (w256 < h256 ? w256 : h256) / 2;
            long rFixed = r256 > halfMin ? halfMin : (r256 < 0 ? 0 : r256);
            int clipHalf = (clipW256 < clipH256 ? clipW256 : clipH256) / 2;
            long crFixed = clipR256 > clipHalf ? clipHalf : (clipR256 < 0 ? 0 : clipR256);

            for (uint py = y0; py < y1; py++)
            {
                uint* row = surface.BasePtr + ((ulong)py * surface.StridePixels);
                long sy = ((long)py * 256L) + 128L;
                long dy0 = sy - y256;
                long dy1 = ((long)y256 + (long)h256) - sy;
                long edgeY = dy0 < dy1 ? dy0 : dy1;
                long cdy0 = sy - clipY256;
                long cdy1 = ((long)clipY256 + (long)clipH256) - sy;
                long cEdgeY = cdy0 < cdy1 ? cdy0 : cdy1;
                for (uint px = x0; px < x1; px++)
                {
                    long sx = ((long)px * 256L) + 128L;
                    long dx0 = sx - x256;
                    long dx1 = ((long)x256 + (long)w256) - sx;
                    long edgeX = dx0 < dx1 ? dx0 : dx1;
                    uint cov = SdfCoverage255(EvalRoundedRectSdf(edgeX, edgeY, rFixed));
                    if (cov == 0U)
                    {
                        continue;
                    }
                    long cdx0 = sx - clipX256;
                    long cdx1 = ((long)clipX256 + (long)clipW256) - sx;
                    long cEdgeX = cdx0 < cdx1 ? cdx0 : cdx1;
                    uint clipCov = SdfCoverage255(EvalRoundedRectSdf(cEdgeX, cEdgeY, crFixed));
                    if (clipCov == 0U)
                    {
                        continue;
                    }
                    uint effCov = (((cov * clipCov) + 127U) / 255U);
                    effCov = ((effCov * fillA) + 127U) / 255U;
                    if (effCov > 0U)
                    {
                        row[px] = BlendCoverage(row[px], fillBgra, effCov);
                    }
                }
            }
        }

        /// <summary>Rasterizes an anti-aliased SDF circle specified in 8.8 fixed-point pixels.</summary>
        /// <param name="surface">Target pixel surface.</param>
        /// <param name="cx256">Center X in 8.8 fixed-point pixels.</param>
        /// <param name="cy256">Center Y in 8.8 fixed-point pixels.</param>
        /// <param name="r256">Radius in 8.8 fixed-point pixels.</param>
        /// <param name="border256">Inner border width in 8.8 fixed-point pixels (0 for fill only).</param>
        /// <param name="fillBgra">Fill color.</param>
        /// <param name="borderBgra">Border stroke color.</param>
        internal static void FillCircleCore(
            PixelSurface surface,
            int cx256,
            int cy256,
            int r256,
            int border256,
            uint fillBgra,
            uint borderBgra)
        {
            if (r256 <= 0)
            {
                return;
            }
            uint fillA = (fillBgra >> 24) & 0xFFU;
            uint borderA = (borderBgra >> 24) & 0xFFU;
            if (fillA == 0U && (border256 <= 0 || borderA == 0U))
            {
                return;
            }
            if (!ComputeFixedClipBounds(surface, cx256 - r256 - 256, cy256 - r256 - 256, cx256 + r256 + 256, cy256 + r256 + 256, out uint x0, out uint y0, out uint x1, out uint y1))
            {
                return;
            }
            long bFixed = border256 > r256 ? r256 : (border256 < 0 ? 0 : border256);
            long innerR = (long)r256 - bFixed;

            for (uint py = y0; py < y1; py++)
            {
                uint* row = surface.BasePtr + ((ulong)py * surface.StridePixels);
                long dy = (((long)py * 256L) + 128L) - cy256;
                ulong dy2 = (ulong)(dy * dy);
                for (uint px = x0; px < x1; px++)
                {
                    long dx = (((long)px * 256L) + 128L) - cx256;
                    long dist = (long)ISqrt64((ulong)(dx * dx) + dy2);
                    uint outerCov = SdfCoverage255(dist - r256);
                    if (outerCov == 0U)
                    {
                        continue;
                    }
                    if (bFixed == 0L || borderA == 0U)
                    {
                        uint cov = ((outerCov * fillA) + 127U) / 255U;
                        row[px] = BlendCoverage(row[px], fillBgra, cov);
                    }
                    else
                    {
                        uint innerCov = SdfCoverage255(dist - innerR);
                        uint result = row[px];
                        if (innerCov > 0U && fillA > 0U)
                        {
                            result = BlendCoverage(result, fillBgra, ((innerCov * fillA) + 127U) / 255U);
                        }
                        uint bWeight = outerCov > innerCov ? (outerCov - innerCov) : 0U;
                        if (bWeight > 0U)
                        {
                            result = BlendCoverage(result, borderBgra, ((bWeight * borderA) + 127U) / 255U);
                        }
                        row[px] = result;
                    }
                }
            }
        }

        /// <summary>Rasterizes an anti-aliased round-capped line segment specified in 8.8 fixed-point pixels.</summary>
        /// <param name="surface">Target pixel surface.</param>
        /// <param name="x0_256">Start X in 8.8 fixed-point pixels.</param>
        /// <param name="y0_256">Start Y in 8.8 fixed-point pixels.</param>
        /// <param name="x1_256">End X in 8.8 fixed-point pixels.</param>
        /// <param name="y1_256">End Y in 8.8 fixed-point pixels.</param>
        /// <param name="stroke256">Stroke width in 8.8 fixed-point pixels.</param>
        /// <param name="colorBgra">Stroke color.</param>
        internal static void DrawLineAaCore(
            PixelSurface surface,
            int x0_256,
            int y0_256,
            int x1_256,
            int y1_256,
            int stroke256,
            uint colorBgra)
        {
            uint colorA = (colorBgra >> 24) & 0xFFU;
            if (colorA == 0U || stroke256 <= 0)
            {
                return;
            }
            long halfStroke = stroke256 >> 1;
            int pad = (int)halfStroke + 256;
            int minX = (x0_256 < x1_256 ? x0_256 : x1_256) - pad;
            int maxX = (x0_256 > x1_256 ? x0_256 : x1_256) + pad;
            int minY = (y0_256 < y1_256 ? y0_256 : y1_256) - pad;
            int maxY = (y0_256 > y1_256 ? y0_256 : y1_256) + pad;
            if (!ComputeFixedClipBounds(surface, minX, minY, maxX, maxY, out uint x0, out uint y0, out uint x1, out uint y1))
            {
                return;
            }
            long vx = (long)x1_256 - x0_256;
            long vy = (long)y1_256 - y0_256;
            long lenSq = (vx * vx) + (vy * vy);

            for (uint py = y0; py < y1; py++)
            {
                uint* row = surface.BasePtr + ((ulong)py * surface.StridePixels);
                long sy = ((long)py * 256L) + 128L;
                for (uint px = x0; px < x1; px++)
                {
                    long sx = ((long)px * 256L) + 128L;
                    long wx = sx - x0_256;
                    long wy = sy - y0_256;
                    long projX = x0_256;
                    long projY = y0_256;
                    if (lenSq > 0L)
                    {
                        long dot = (wx * vx) + (wy * vy);
                        if (dot >= lenSq)
                        {
                            projX = x1_256;
                            projY = y1_256;
                        }
                        else if (dot > 0L)
                        {
                            long t256 = (dot * 256L) / lenSq;
                            projX = x0_256 + ((vx * t256) / 256L);
                            projY = y0_256 + ((vy * t256) / 256L);
                        }
                    }
                    long dx = sx - projX;
                    long dy = sy - projY;
                    long dist = (long)ISqrt64((ulong)((dx * dx) + (dy * dy)));
                    uint cov = SdfCoverage255(dist - halfStroke);
                    if (cov > 0U)
                    {
                        row[px] = BlendCoverage(row[px], colorBgra, ((cov * colorA) + 127U) / 255U);
                    }
                }
            }
        }

        /// <summary>Rasterizes an anti-aliased circle stroke specified in 8.8 fixed-point pixels.</summary>
        /// <param name="surface">Target pixel surface.</param>
        /// <param name="cx256">Center X in 8.8 fixed-point pixels.</param>
        /// <param name="cy256">Center Y in 8.8 fixed-point pixels.</param>
        /// <param name="r256">Circle radius in 8.8 fixed-point pixels.</param>
        /// <param name="stroke256">Stroke thickness in 8.8 fixed-point pixels.</param>
        /// <param name="colorBgra">Stroke color.</param>
        internal static void DrawCircleStrokeAaCore(
            PixelSurface surface,
            int cx256,
            int cy256,
            int r256,
            int stroke256,
            uint colorBgra)
        {
            uint colorA = (colorBgra >> 24) & 0xFFU;
            if (colorA == 0U || r256 <= 0 || stroke256 <= 0)
            {
                return;
            }
            long halfStroke = stroke256 >> 1;
            int pad = r256 + (int)halfStroke + 256;
            if (!ComputeFixedClipBounds(surface, cx256 - pad, cy256 - pad, cx256 + pad, cy256 + pad, out uint x0, out uint y0, out uint x1, out uint y1))
            {
                return;
            }
            for (uint py = y0; py < y1; py++)
            {
                uint* row = surface.BasePtr + ((ulong)py * surface.StridePixels);
                long dy = (((long)py * 256L) + 128L) - cy256;
                ulong dy2 = (ulong)(dy * dy);
                for (uint px = x0; px < x1; px++)
                {
                    long dx = (((long)px * 256L) + 128L) - cx256;
                    long dist = (long)ISqrt64((ulong)(dx * dx) + dy2);
                    long ringDist = dist >= r256 ? (dist - r256) : (r256 - dist);
                    uint cov = SdfCoverage255(ringDist - halfStroke);
                    if (cov > 0U)
                    {
                        row[px] = BlendCoverage(row[px], colorBgra, ((cov * colorA) + 127U) / 255U);
                    }
                }
            }
        }

        /// <summary>Rasterizes a 4x4 supersampled triangle specified in 8.8 fixed-point pixels.</summary>
        /// <param name="surface">Target pixel surface.</param>
        /// <param name="x0">Vertex 0 X in 8.8 fixed-point pixels.</param>
        /// <param name="y0">Vertex 0 Y in 8.8 fixed-point pixels.</param>
        /// <param name="x1">Vertex 1 X in 8.8 fixed-point pixels.</param>
        /// <param name="y1">Vertex 1 Y in 8.8 fixed-point pixels.</param>
        /// <param name="x2">Vertex 2 X in 8.8 fixed-point pixels.</param>
        /// <param name="y2">Vertex 2 Y in 8.8 fixed-point pixels.</param>
        /// <param name="colorBgra">Fill color.</param>
        internal static void FillTriangleAaCore(
            PixelSurface surface,
            int x0,
            int y0,
            int x1,
            int y1,
            int x2,
            int y2,
            uint colorBgra)
        {
            FillTriangleClippedAaCore(surface, x0, y0, x1, y1, x2, y2, 0, 0, 0, 0, 0, false, colorBgra);
        }

        /// <summary>Rasterizes a 4x4 supersampled triangle with optional rounded-rectangle clipping in 8.8 fixed-point pixels.</summary>
        /// <param name="surface">Target pixel surface.</param>
        /// <param name="x0">Vertex 0 X in 8.8 fixed-point pixels.</param>
        /// <param name="y0">Vertex 0 Y in 8.8 fixed-point pixels.</param>
        /// <param name="x1">Vertex 1 X in 8.8 fixed-point pixels.</param>
        /// <param name="y1">Vertex 1 Y in 8.8 fixed-point pixels.</param>
        /// <param name="x2">Vertex 2 X in 8.8 fixed-point pixels.</param>
        /// <param name="y2">Vertex 2 Y in 8.8 fixed-point pixels.</param>
        /// <param name="clipX256">Clip left X in 8.8 fixed-point pixels.</param>
        /// <param name="clipY256">Clip top Y in 8.8 fixed-point pixels.</param>
        /// <param name="clipW256">Clip width in 8.8 fixed-point pixels.</param>
        /// <param name="clipH256">Clip height in 8.8 fixed-point pixels.</param>
        /// <param name="clipR256">Clip corner radius in 8.8 fixed-point pixels.</param>
        /// <param name="hasClip">True to intersect with the rounded clip box.</param>
        /// <param name="colorBgra">Fill color.</param>
        internal static void FillTriangleClippedAaCore(
            PixelSurface surface,
            int x0,
            int y0,
            int x1,
            int y1,
            int x2,
            int y2,
            int clipX256,
            int clipY256,
            int clipW256,
            int clipH256,
            int clipR256,
            bool hasClip,
            uint colorBgra)
        {
            uint colorA = (colorBgra >> 24) & 0xFFU;
            if (colorA == 0U)
            {
                return;
            }
            int minX = x0 < x1 ? x0 : x1;
            if (x2 < minX) { minX = x2; }
            int maxX = x0 > x1 ? x0 : x1;
            if (x2 > maxX) { maxX = x2; }
            int minY = y0 < y1 ? y0 : y1;
            if (y2 < minY) { minY = y2; }
            int maxY = y0 > y1 ? y0 : y1;
            if (y2 > maxY) { maxY = y2; }
            if (hasClip)
            {
                if (clipX256 > minX) { minX = clipX256; }
                if (clipY256 > minY) { minY = clipY256; }
                if (clipX256 + clipW256 < maxX) { maxX = clipX256 + clipW256; }
                if (clipY256 + clipH256 < maxY) { maxY = clipY256 + clipH256; }
            }
            if (!ComputeFixedClipBounds(surface, minX - 256, minY - 256, maxX + 256, maxY + 256, out uint px0, out uint py0, out uint px1, out uint py1))
            {
                return;
            }
            int clipHalf = hasClip ? ((clipW256 < clipH256 ? clipW256 : clipH256) / 2) : 0;
            long crFixed = clipR256 > clipHalf ? clipHalf : (clipR256 < 0 ? 0 : clipR256);

            for (uint py = py0; py < py1; py++)
            {
                uint* row = surface.BasePtr + ((ulong)py * surface.StridePixels);
                long basePy = (long)py * 256L;
                long cdy0 = (basePy + 128L) - clipY256;
                long cdy1 = ((long)clipY256 + (long)clipH256) - (basePy + 128L);
                long cEdgeY = cdy0 < cdy1 ? cdy0 : cdy1;
                for (uint px = px0; px < px1; px++)
                {
                    long basePx = (long)px * 256L;
                    uint hits = 0U;
                    for (int sy = 0; sy < 4; sy++)
                    {
                        long my = basePy + 32L + (sy * 64L);
                        for (int sx = 0; sx < 4; sx++)
                        {
                            long mx = basePx + 32L + (sx * 64L);
                            if (PointInTriangle(mx, my, x0, y0, x1, y1, x2, y2))
                            {
                                hits++;
                            }
                        }
                    }
                    if (hits == 0U)
                    {
                        continue;
                    }
                    uint cov = ((hits * 255U) + 8U) / 16U;
                    if (hasClip)
                    {
                        long cdx0 = (basePx + 128L) - clipX256;
                        long cdx1 = ((long)clipX256 + (long)clipW256) - (basePx + 128L);
                        long cEdgeX = cdx0 < cdx1 ? cdx0 : cdx1;
                        uint clipCov = SdfCoverage255(EvalRoundedRectSdf(cEdgeX, cEdgeY, crFixed));
                        cov = ((cov * clipCov) + 127U) / 255U;
                        if (cov == 0U)
                        {
                            continue;
                        }
                    }
                    row[px] = BlendCoverage(row[px], colorBgra, ((cov * colorA) + 127U) / 255U);
                }
            }
        }

        /// <summary>Rasterizes a 4x4 supersampled convex quadrilateral specified in 8.8 fixed-point pixels.</summary>
        /// <param name="surface">Target pixel surface.</param>
        /// <param name="x0">Vertex 0 X in 8.8 fixed-point pixels.</param>
        /// <param name="y0">Vertex 0 Y in 8.8 fixed-point pixels.</param>
        /// <param name="x1">Vertex 1 X in 8.8 fixed-point pixels.</param>
        /// <param name="y1">Vertex 1 Y in 8.8 fixed-point pixels.</param>
        /// <param name="x2">Vertex 2 X in 8.8 fixed-point pixels.</param>
        /// <param name="y2">Vertex 2 Y in 8.8 fixed-point pixels.</param>
        /// <param name="x3">Vertex 3 X in 8.8 fixed-point pixels.</param>
        /// <param name="y3">Vertex 3 Y in 8.8 fixed-point pixels.</param>
        /// <param name="colorBgra">Fill color.</param>
        internal static void FillConvexQuadAaCore(
            PixelSurface surface,
            int x0,
            int y0,
            int x1,
            int y1,
            int x2,
            int y2,
            int x3,
            int y3,
            uint colorBgra)
        {
            FillConvexQuadClippedAaCore(surface, x0, y0, x1, y1, x2, y2, x3, y3, 0, 0, 0, 0, 0, false, colorBgra);
        }

        /// <summary>Rasterizes a 4x4 supersampled convex quadrilateral with optional rounded-rectangle clipping in 8.8 fixed-point pixels.</summary>
        /// <param name="surface">Target pixel surface.</param>
        /// <param name="x0">Vertex 0 X in 8.8 fixed-point pixels.</param>
        /// <param name="y0">Vertex 0 Y in 8.8 fixed-point pixels.</param>
        /// <param name="x1">Vertex 1 X in 8.8 fixed-point pixels.</param>
        /// <param name="y1">Vertex 1 Y in 8.8 fixed-point pixels.</param>
        /// <param name="x2">Vertex 2 X in 8.8 fixed-point pixels.</param>
        /// <param name="y2">Vertex 2 Y in 8.8 fixed-point pixels.</param>
        /// <param name="x3">Vertex 3 X in 8.8 fixed-point pixels.</param>
        /// <param name="y3">Vertex 3 Y in 8.8 fixed-point pixels.</param>
        /// <param name="clipX256">Clip left X in 8.8 fixed-point pixels.</param>
        /// <param name="clipY256">Clip top Y in 8.8 fixed-point pixels.</param>
        /// <param name="clipW256">Clip width in 8.8 fixed-point pixels.</param>
        /// <param name="clipH256">Clip height in 8.8 fixed-point pixels.</param>
        /// <param name="clipR256">Clip corner radius in 8.8 fixed-point pixels.</param>
        /// <param name="hasClip">True to intersect with the rounded clip box.</param>
        /// <param name="colorBgra">Fill color.</param>
        internal static void FillConvexQuadClippedAaCore(
            PixelSurface surface,
            int x0,
            int y0,
            int x1,
            int y1,
            int x2,
            int y2,
            int x3,
            int y3,
            int clipX256,
            int clipY256,
            int clipW256,
            int clipH256,
            int clipR256,
            bool hasClip,
            uint colorBgra)
        {
            uint colorA = (colorBgra >> 24) & 0xFFU;
            if (colorA == 0U)
            {
                return;
            }
            int minX = x0 < x1 ? x0 : x1;
            if (x2 < minX) { minX = x2; }
            if (x3 < minX) { minX = x3; }
            int maxX = x0 > x1 ? x0 : x1;
            if (x2 > maxX) { maxX = x2; }
            if (x3 > maxX) { maxX = x3; }
            int minY = y0 < y1 ? y0 : y1;
            if (y2 < minY) { minY = y2; }
            if (y3 < minY) { minY = y3; }
            int maxY = y0 > y1 ? y0 : y1;
            if (y2 > maxY) { maxY = y2; }
            if (y3 > maxY) { maxY = y3; }
            if (hasClip)
            {
                if (clipX256 > minX) { minX = clipX256; }
                if (clipY256 > minY) { minY = clipY256; }
                if (clipX256 + clipW256 < maxX) { maxX = clipX256 + clipW256; }
                if (clipY256 + clipH256 < maxY) { maxY = clipY256 + clipH256; }
            }
            if (!ComputeFixedClipBounds(surface, minX - 256, minY - 256, maxX + 256, maxY + 256, out uint px0, out uint py0, out uint px1, out uint py1))
            {
                return;
            }
            int clipHalf = hasClip ? ((clipW256 < clipH256 ? clipW256 : clipH256) / 2) : 0;
            long crFixed = clipR256 > clipHalf ? clipHalf : (clipR256 < 0 ? 0 : clipR256);

            for (uint py = py0; py < py1; py++)
            {
                uint* row = surface.BasePtr + ((ulong)py * surface.StridePixels);
                long basePy = (long)py * 256L;
                long cdy0 = (basePy + 128L) - clipY256;
                long cdy1 = ((long)clipY256 + (long)clipH256) - (basePy + 128L);
                long cEdgeY = cdy0 < cdy1 ? cdy0 : cdy1;
                for (uint px = px0; px < px1; px++)
                {
                    long basePx = (long)px * 256L;
                    uint hits = 0U;
                    for (int sy = 0; sy < 4; sy++)
                    {
                        long my = basePy + 32L + (sy * 64L);
                        for (int sx = 0; sx < 4; sx++)
                        {
                            long mx = basePx + 32L + (sx * 64L);
                            if (PointInConvexQuad(mx, my, x0, y0, x1, y1, x2, y2, x3, y3))
                            {
                                hits++;
                            }
                        }
                    }
                    if (hits == 0U)
                    {
                        continue;
                    }
                    uint cov = ((hits * 255U) + 8U) / 16U;
                    if (hasClip)
                    {
                        long cdx0 = (basePx + 128L) - clipX256;
                        long cdx1 = ((long)clipX256 + (long)clipW256) - (basePx + 128L);
                        long cEdgeX = cdx0 < cdx1 ? cdx0 : cdx1;
                        uint clipCov = SdfCoverage255(EvalRoundedRectSdf(cEdgeX, cEdgeY, crFixed));
                        cov = ((cov * clipCov) + 127U) / 255U;
                        if (cov == 0U)
                        {
                            continue;
                        }
                    }
                    row[px] = BlendCoverage(row[px], colorBgra, ((cov * colorA) + 127U) / 255U);
                }
            }
        }

        /// <summary>Evaluates whether point (<paramref name="px"/>, <paramref name="py"/>) lies inside or on a triangle in 8.8 fixed-point coordinates.</summary>
        /// <param name="px">Test point X coordinate.</param>
        /// <param name="py">Test point Y coordinate.</param>
        /// <param name="x0">Vertex 0 X coordinate.</param>
        /// <param name="y0">Vertex 0 Y coordinate.</param>
        /// <param name="x1">Vertex 1 X coordinate.</param>
        /// <param name="y1">Vertex 1 Y coordinate.</param>
        /// <param name="x2">Vertex 2 X coordinate.</param>
        /// <param name="y2">Vertex 2 Y coordinate.</param>
        /// <returns>True when inside or on the boundary regardless of winding order.</returns>
        internal static bool PointInTriangle(long px, long py, long x0, long y0, long x1, long y1, long x2, long y2)
        {
            long c0 = EdgeCross(x0, y0, x1, y1, px, py);
            long c1 = EdgeCross(x1, y1, x2, y2, px, py);
            long c2 = EdgeCross(x2, y2, x0, y0, px, py);
            bool hasNeg = (c0 < 0L) || (c1 < 0L) || (c2 < 0L);
            bool hasPos = (c0 > 0L) || (c1 > 0L) || (c2 > 0L);
            return !(hasNeg && hasPos);
        }

        /// <summary>Evaluates whether point (<paramref name="px"/>, <paramref name="py"/>) lies inside or on a convex quadrilateral in 8.8 fixed-point coordinates.</summary>
        /// <param name="px">Test point X coordinate.</param>
        /// <param name="py">Test point Y coordinate.</param>
        /// <param name="x0">Vertex 0 X coordinate.</param>
        /// <param name="y0">Vertex 0 Y coordinate.</param>
        /// <param name="x1">Vertex 1 X coordinate.</param>
        /// <param name="y1">Vertex 1 Y coordinate.</param>
        /// <param name="x2">Vertex 2 X coordinate.</param>
        /// <param name="y2">Vertex 2 Y coordinate.</param>
        /// <param name="x3">Vertex 3 X coordinate.</param>
        /// <param name="y3">Vertex 3 Y coordinate.</param>
        /// <returns>True when inside or on the boundary regardless of winding order.</returns>
        internal static bool PointInConvexQuad(
            long px,
            long py,
            long x0,
            long y0,
            long x1,
            long y1,
            long x2,
            long y2,
            long x3,
            long y3)
        {
            long c0 = EdgeCross(x0, y0, x1, y1, px, py);
            long c1 = EdgeCross(x1, y1, x2, y2, px, py);
            long c2 = EdgeCross(x2, y2, x3, y3, px, py);
            long c3 = EdgeCross(x3, y3, x0, y0, px, py);
            bool hasNeg = (c0 < 0L) || (c1 < 0L) || (c2 < 0L) || (c3 < 0L);
            bool hasPos = (c0 > 0L) || (c1 > 0L) || (c2 > 0L) || (c3 > 0L);
            return !(hasNeg && hasPos);
        }

        /// <summary>Computes the 2D signed cross product for directed edge (<paramref name="ax"/>,<paramref name="ay"/>)-&gt;(<paramref name="bx"/>,<paramref name="by"/>) and point (<paramref name="px"/>,<paramref name="py"/>).</summary>
        /// <param name="ax">Edge start X.</param>
        /// <param name="ay">Edge start Y.</param>
        /// <param name="bx">Edge end X.</param>
        /// <param name="by">Edge end Y.</param>
        /// <param name="px">Test point X.</param>
        /// <param name="py">Test point Y.</param>
        /// <returns>Signed edge cross product.</returns>
        private static long EdgeCross(long ax, long ay, long bx, long by, long px, long py)
            => ((bx - ax) * (py - ay)) - ((by - ay) * (px - ax));

        /// <summary>Converts signed 8.8 fixed-point bounding coordinates into clipped integer pixel bounds.</summary>
        /// <param name="surface">Target pixel surface.</param>
        /// <param name="minX256">Inclusive left bound in 8.8 fixed-point pixels.</param>
        /// <param name="minY256">Inclusive top bound in 8.8 fixed-point pixels.</param>
        /// <param name="maxX256">Exclusive right bound in 8.8 fixed-point pixels.</param>
        /// <param name="maxY256">Exclusive bottom bound in 8.8 fixed-point pixels.</param>
        /// <param name="x0">Receives inclusive clipped left pixel X.</param>
        /// <param name="y0">Receives inclusive clipped top pixel Y.</param>
        /// <param name="x1">Receives exclusive clipped right pixel X.</param>
        /// <param name="y1">Receives exclusive clipped bottom pixel Y.</param>
        /// <returns>True when the clipped region is non-empty.</returns>
        private static bool ComputeFixedClipBounds(
            PixelSurface surface,
            int minX256,
            int minY256,
            int maxX256,
            int maxY256,
            out uint x0,
            out uint y0,
            out uint x1,
            out uint y1)
        {
            long lx0 = minX256 > 0 ? (long)(minX256 >> 8) : 0L;
            long ly0 = minY256 > 0 ? (long)(minY256 >> 8) : 0L;
            long lx1 = ((long)maxX256 + 255L) >> 8;
            long ly1 = ((long)maxY256 + 255L) >> 8;
            if (lx1 > (long)surface.Width)
            {
                lx1 = (long)surface.Width;
            }
            if (ly1 > (long)surface.Height)
            {
                ly1 = (long)surface.Height;
            }
            if (lx0 >= lx1 || ly0 >= ly1)
            {
                x0 = 0U;
                y0 = 0U;
                x1 = 0U;
                y1 = 0U;
                return false;
            }
            x0 = (uint)lx0;
            y0 = (uint)ly0;
            x1 = (uint)lx1;
            y1 = (uint)ly1;
            return true;
        }

        /// <summary>Clips signed rectangle (<paramref name="x"/>, <paramref name="y"/>, <paramref name="w"/>, <paramref name="h"/>) to surface bounds.</summary>
        /// <param name="surfaceWidth">Surface width in pixels.</param>
        /// <param name="surfaceHeight">Surface height in pixels.</param>
        /// <param name="x">Signed left X coordinate.</param>
        /// <param name="y">Signed top Y coordinate.</param>
        /// <param name="w">Width in pixels.</param>
        /// <param name="h">Height in pixels.</param>
        /// <param name="x0">Receives inclusive clipped left X.</param>
        /// <param name="y0">Receives inclusive clipped top Y.</param>
        /// <param name="x1">Receives exclusive clipped right X.</param>
        /// <param name="y1">Receives exclusive clipped bottom Y.</param>
        /// <returns>True when the clipped intersection is non-empty.</returns>
        private static bool ComputeClipBounds(
            uint surfaceWidth,
            uint surfaceHeight,
            int x,
            int y,
            uint w,
            uint h,
            out uint x0,
            out uint y0,
            out uint x1,
            out uint y1)
        {
            long lx0 = x > 0 ? (long)x : 0L;
            long ly0 = y > 0 ? (long)y : 0L;
            long lx1 = (long)x + (long)w;
            long ly1 = (long)y + (long)h;
            if (lx1 > (long)surfaceWidth)
            {
                lx1 = (long)surfaceWidth;
            }
            if (ly1 > (long)surfaceHeight)
            {
                ly1 = (long)surfaceHeight;
            }
            if (lx0 >= lx1 || ly0 >= ly1)
            {
                x0 = 0U;
                y0 = 0U;
                x1 = 0U;
                y1 = 0U;
                return false;
            }
            x0 = (uint)lx0;
            y0 = (uint)ly0;
            x1 = (uint)lx1;
            y1 = (uint)ly1;
            return true;
        }

        /// <summary>Evaluates the 8.8 fixed-point signed distance for a pixel relative to a rounded rectangle corner.</summary>
        /// <param name="edgeX">Distance from nearest vertical edge in 8.8 fixed-point pixels.</param>
        /// <param name="edgeY">Distance from nearest horizontal edge in 8.8 fixed-point pixels.</param>
        /// <param name="rFixed">Corner radius in 8.8 fixed-point pixels.</param>
        /// <returns>Signed distance in 8.8 fixed-point pixels (negative inside, positive outside).</returns>
        private static long EvalRoundedRectSdf(long edgeX, long edgeY, long rFixed)
        {
            if (rFixed > 0L && edgeX < rFixed && edgeY < rFixed)
            {
                long dx = rFixed - edgeX;
                long dy = rFixed - edgeY;
                long dist = (long)ISqrt64((ulong)((dx * dx) + (dy * dy)));
                return dist - rFixed;
            }
            return edgeX < edgeY ? -edgeX : -edgeY;
        }

        /// <summary>Maps an 8.8 fixed-point signed distance to an anti-aliased coverage value in 0..255.</summary>
        /// <param name="sdfFixed">Signed distance in 8.8 fixed-point pixels.</param>
        /// <returns>Coverage weight in 0..255.</returns>
        private static uint SdfCoverage255(long sdfFixed)
        {
            if (sdfFixed <= -128L)
            {
                return 255U;
            }
            if (sdfFixed >= 128L)
            {
                return 0U;
            }
            long c = ((128L - sdfFixed) * 255L) / 256L;
            if (c < 0L)
            {
                return 0U;
            }
            return c > 255L ? 255U : (uint)c;
        }

        /// <summary>Evaluates the final composited pixel for an anti-aliased rounded rectangle with optional border.</summary>
        /// <param name="dst">Existing destination pixel.</param>
        /// <param name="edgeX">Distance from nearest vertical edge in 8.8 fixed-point.</param>
        /// <param name="edgeY">Distance from nearest horizontal edge in 8.8 fixed-point.</param>
        /// <param name="outerCov">Outer shape AA coverage (0..255).</param>
        /// <param name="bPx">Border width in pixels.</param>
        /// <param name="bFixed">Border width in 8.8 fixed-point.</param>
        /// <param name="innerRFixed">Inner corner radius in 8.8 fixed-point.</param>
        /// <param name="fillBgra">Fill color.</param>
        /// <param name="fillA">Fill alpha (0..255).</param>
        /// <param name="borderBgra">Border color.</param>
        /// <param name="borderA">Border alpha (0..255).</param>
        /// <returns>Blended destination pixel.</returns>
        private static uint EvalRoundedRectPixel(
            uint dst,
            long edgeX,
            long edgeY,
            uint outerCov,
            uint bPx,
            long bFixed,
            long innerRFixed,
            uint fillBgra,
            uint fillA,
            uint borderBgra,
            uint borderA)
        {
            if (bPx == 0U || borderA == 0U)
            {
                uint cov = ((outerCov * fillA) + 127U) / 255U;
                return BlendCoverage(dst, fillBgra, cov);
            }
            long innerDist = EvalRoundedRectSdf(edgeX - bFixed, edgeY - bFixed, innerRFixed);
            uint innerCov = SdfCoverage255(innerDist);
            uint result = dst;
            if (innerCov > 0U && fillA > 0U)
            {
                uint fCov = ((innerCov * fillA) + 127U) / 255U;
                result = BlendCoverage(result, fillBgra, fCov);
            }
            uint borderWeight = outerCov > innerCov ? (outerCov - innerCov) : 0U;
            if (borderWeight > 0U)
            {
                uint bCov = ((borderWeight * borderA) + 127U) / 255U;
                result = BlendCoverage(result, borderBgra, bCov);
            }
            return result;
        }

        /// <summary>Linearly interpolates two BGRA8888 colors at integer fraction <paramref name="num"/>/<paramref name="denom"/>.</summary>
        /// <param name="c0">Start color.</param>
        /// <param name="c1">End color.</param>
        /// <param name="num">Numerator in 0..<paramref name="denom"/>.</param>
        /// <param name="denom">Positive denominator.</param>
        /// <returns>Interpolated B8G8R8A8 color.</returns>
        private static uint LerpBgra(uint c0, uint c1, uint num, uint denom)
        {
            uint t = num > denom ? denom : num;
            uint inv = denom - t;
            uint b = (((c0 & 0xFFU) * inv) + ((c1 & 0xFFU) * t) + (denom / 2U)) / denom;
            uint g = ((((c0 >> 8) & 0xFFU) * inv) + (((c1 >> 8) & 0xFFU) * t) + (denom / 2U)) / denom;
            uint r = ((((c0 >> 16) & 0xFFU) * inv) + (((c1 >> 16) & 0xFFU) * t) + (denom / 2U)) / denom;
            uint a = ((((c0 >> 24) & 0xFFU) * inv) + (((c1 >> 24) & 0xFFU) * t) + (denom / 2U)) / denom;
            return (a << 24) | (r << 16) | (g << 8) | b;
        }

        /// <summary>Computes the floor integer square root of a 64-bit unsigned integer.</summary>
        /// <param name="n">Non-negative 64-bit integer.</param>
        /// <returns>Floor square root of <paramref name="n"/>.</returns>
        private static ulong ISqrt64(ulong n)
        {
            if (n < 2UL)
            {
                return n;
            }
            ulong x = n;
            ulong y = (x + 1UL) >> 1;
            while (y < x)
            {
                x = y;
                y = (x + (n / x)) >> 1;
            }
            return x;
        }
    }
}
