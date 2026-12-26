using System;
using Basalt.Sdk.Abi;

namespace Basalt.Desktop.Sdk
{
    /// <summary>Identifies first-party color application icon artwork matching the Basalt Desktop mockups.</summary>
    public enum BasaltAppIconKind : uint
    {
        /// <summary>Fallback tile featuring the geometric Basalt three-column mark.</summary>
        Generic = 0U,

        /// <summary>Blue layered folder icon for <c>basalt.files</c>.</summary>
        Files = 1U,

        /// <summary>Dark console window icon with prompt glyphs for <c>basalt.terminal</c>.</summary>
        Terminal = 2U,

        /// <summary>Teal pulse waveform monitor icon for <c>basalt.sysmon</c>.</summary>
        Monitor = 3U,

        /// <summary>Metallic eight-tooth gear icon for <c>basalt.settings</c>.</summary>
        Settings = 4U,

        /// <summary>Warm paper notepad icon for <c>basalt.notes</c>.</summary>
        Notes = 5U,

        /// <summary>Lavender landscape frame icon for <c>basalt.photos</c>.</summary>
        Photos = 6U,

        /// <summary>Slate keypad icon for <c>basalt.calculator</c>.</summary>
        Calculator = 7U
    }

    /// <summary>Identifies single-color 24x24 line glyphs matching the Basalt Desktop shell and app chrome mockups.</summary>
    public enum BasaltGlyphKind : uint
    {
        /// <summary>Notification bell glyph.</summary>
        Bell = 0U,

        /// <summary>Connected Wi-Fi signal arcs glyph.</summary>
        Wifi = 1U,

        /// <summary>Wired Ethernet monitor glyph.</summary>
        Wired = 2U,

        /// <summary>Disconnected network glyph with diagonal slash.</summary>
        Offline = 3U,

        /// <summary>Display brightness sun glyph.</summary>
        Brightness = 4U,

        /// <summary>Do Not Disturb crescent moon glyph.</summary>
        Moon = 5U,

        /// <summary>Settings gear outline glyph.</summary>
        SettingsGear = 6U,

        /// <summary>Quick Settings horizontal sliders glyph.</summary>
        Sliders = 7U,

        /// <summary>Power shut-down ring and stem glyph.</summary>
        Power = 8U,

        /// <summary>Restart circular arrow glyph.</summary>
        Restart = 9U,

        /// <summary>Linked workspaces two-by-two layout glyph.</summary>
        Workspaces = 10U,

        /// <summary>Directory folder outline glyph.</summary>
        Folder = 11U,

        /// <summary>Document file outline glyph.</summary>
        File = 12U,

        /// <summary>Home house outline glyph.</summary>
        Home = 13U,

        /// <summary>Storage drive (`BasaltFS`) outline glyph.</summary>
        Storage = 14U,

        /// <summary>Back arrow glyph.</summary>
        Back = 15U,

        /// <summary>Forward arrow glyph.</summary>
        Forward = 16U,

        /// <summary>Plus / add item glyph.</summary>
        Plus = 17U,

        /// <summary>Refresh circular arrow glyph.</summary>
        Refresh = 18U,

        /// <summary>Search magnifying glass glyph.</summary>
        Search = 19U,

        /// <summary>Checkmark confirmation glyph.</summary>
        Check = 20U,

        /// <summary>Close X cross glyph.</summary>
        Close = 21U,

        /// <summary>Left chevron navigation glyph.</summary>
        ChevronLeft = 22U,

        /// <summary>Right chevron navigation glyph.</summary>
        ChevronRight = 23U,

        /// <summary>Grid view four-square glyph.</summary>
        Grid = 24U,

        /// <summary>List view lines and bullets glyph.</summary>
        List = 25U,

        /// <summary>Security shield with checkmark glyph for trusted prompts and scope indicators.</summary>
        Shield = 26U
    }

    /// <summary>Zero-allocation integer fixed-point renderer for the Basalt three-column mark, color app icons, and 24x24 line glyphs.</summary>
    public static unsafe class BasaltDesktopIcons
    {
        /// <summary>Resolves a package identifier string to its matching <see cref="BasaltAppIconKind"/>.</summary>
        /// <param name="packageId">ASCII package identifier such as <c>basalt.files</c>.</param>
        /// <returns>Matching icon kind, or <see cref="BasaltAppIconKind.Generic"/> when unrecognized.</returns>
        public static BasaltAppIconKind ResolveAppIcon(string packageId)
        {
            if (packageId == null || packageId.Length == 0)
            {
                return BasaltAppIconKind.Generic;
            }
            if (EqualsIgnoreCase(packageId, "basalt.files")) { return BasaltAppIconKind.Files; }
            if (EqualsIgnoreCase(packageId, "basalt.terminal")) { return BasaltAppIconKind.Terminal; }
            if (EqualsIgnoreCase(packageId, "basalt.sysmon")) { return BasaltAppIconKind.Monitor; }
            if (EqualsIgnoreCase(packageId, "basalt.settings")) { return BasaltAppIconKind.Settings; }
            if (EqualsIgnoreCase(packageId, "basalt.notes")) { return BasaltAppIconKind.Notes; }
            if (EqualsIgnoreCase(packageId, "basalt.photos")) { return BasaltAppIconKind.Photos; }
            if (EqualsIgnoreCase(packageId, "basalt.calculator")) { return BasaltAppIconKind.Calculator; }
            return BasaltAppIconKind.Generic;
        }

        /// <summary>Resolves an ASCII package identifier slice to its matching <see cref="BasaltAppIconKind"/> without allocating.</summary>
        /// <param name="ascii">Source ASCII byte array.</param>
        /// <param name="offset">Starting byte offset inside <paramref name="ascii"/>.</param>
        /// <param name="length">Valid byte length.</param>
        /// <returns>Matching icon kind, or <see cref="BasaltAppIconKind.Generic"/> when unrecognized.</returns>
        public static BasaltAppIconKind ResolveAppIcon(byte[] ascii, int offset, int length)
        {
            if (ascii == null || offset < 0 || length <= 0 || offset >= ascii.Length)
            {
                return BasaltAppIconKind.Generic;
            }
            int avail = ascii.Length - offset;
            int count = length < avail ? length : avail;
            fixed (byte* p = &ascii[offset])
            {
                return ResolveAppIcon(new ReadOnlySpan<byte>(p, count));
            }
        }

        /// <summary>Resolves an ASCII package identifier span to its matching <see cref="BasaltAppIconKind"/> without allocating.</summary>
        /// <param name="ascii">ASCII package identifier bytes.</param>
        /// <returns>Matching icon kind, or <see cref="BasaltAppIconKind.Generic"/> when unrecognized.</returns>
        public static BasaltAppIconKind ResolveAppIcon(ReadOnlySpan<byte> ascii)
        {
            if (ascii.Length == 0)
            {
                return BasaltAppIconKind.Generic;
            }
            if (EqualsIgnoreCase(ascii, "basalt.files")) { return BasaltAppIconKind.Files; }
            if (EqualsIgnoreCase(ascii, "basalt.terminal")) { return BasaltAppIconKind.Terminal; }
            if (EqualsIgnoreCase(ascii, "basalt.sysmon")) { return BasaltAppIconKind.Monitor; }
            if (EqualsIgnoreCase(ascii, "basalt.settings")) { return BasaltAppIconKind.Settings; }
            if (EqualsIgnoreCase(ascii, "basalt.notes")) { return BasaltAppIconKind.Notes; }
            if (EqualsIgnoreCase(ascii, "basalt.photos")) { return BasaltAppIconKind.Photos; }
            if (EqualsIgnoreCase(ascii, "basalt.calculator")) { return BasaltAppIconKind.Calculator; }
            return BasaltAppIconKind.Generic;
        }

        /// <summary>Samples 4x4 supersampled anti-aliased coverage (0..255) for one pixel of the three-column angled Basalt mark (<c>viewBox="0 0 32 32"</c>).</summary>
        /// <param name="px">Local pixel X coordinate inside the square mark box.</param>
        /// <param name="py">Local pixel Y coordinate inside the square mark box.</param>
        /// <param name="size">Square mark dimension in pixels.</param>
        /// <returns>Coverage value in 0..255.</returns>
        public static uint SampleBasaltMarkCoverage(uint px, uint py, uint size)
        {
            if (size == 0U || px >= size || py >= size)
            {
                return 0U;
            }
            long s = (long)size * 32L;
            long baseX = (long)px * 256L;
            long baseY = (long)py * 256L;
            uint hits = 0U;
            for (int sy = 0; sy < 4; sy++)
            {
                long my = baseY + 32L + (sy * 64L);
                long vy = (my * 32L) / 256L;
                for (int sx = 0; sx < 4; sx++)
                {
                    long mx = baseX + 32L + (sx * 64L);
                    long vx = (mx * 32L) / 256L;
                    if (InMarkColumn(vx, vy, 2L * size, 11L * size, 9L * size, 7L * size, 9L * size, 28L * size, 2L * size, 24L * size) ||
                        InMarkColumn(vx, vy, 12L * size, 5L * size, 19L * size, 1L * size, 19L * size, 27L * size, 12L * size, 31L * size) ||
                        InMarkColumn(vx, vy, 22L * size, 10L * size, 29L * size, 14L * size, 29L * size, 24L * size, 22L * size, 28L * size))
                    {
                        hits++;
                    }
                }
            }
            if (s == 0L)
            {
                return 0U;
            }
            return ((hits * 255U) + 8U) / 16U;
        }

        /// <summary>Draws the three-column angled Basalt mark into a managed BGRA8888 pixel array.</summary>
        /// <param name="pixels">Destination tightly packed BGRA8888 pixel array.</param>
        /// <param name="surfaceWidth">Surface width in pixels.</param>
        /// <param name="surfaceHeight">Surface height in pixels.</param>
        /// <param name="x">Left pixel X coordinate.</param>
        /// <param name="y">Top pixel Y coordinate.</param>
        /// <param name="size">Square mark dimension in pixels.</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 mark fill color.</param>
        public static void DrawBasaltMark(uint[] pixels, uint surfaceWidth, uint surfaceHeight, int x, int y, uint size, uint colorBgra)
        {
            if (!BasaltDesktopCanvas.IsValidArraySurface(pixels, surfaceWidth, surfaceHeight) || size == 0U)
            {
                return;
            }
            fixed (uint* ptr = pixels)
            {
                DrawBasaltMarkCore(new BasaltDesktopCanvas.PixelSurface(ptr, surfaceWidth, surfaceHeight, surfaceWidth), x, y, size, colorBgra);
            }
        }

        /// <summary>Draws the three-column angled Basalt mark into an owned <see cref="BasaltWindow"/> surface.</summary>
        /// <param name="window">Target window with an owned writable pixel buffer.</param>
        /// <param name="x">Left pixel X coordinate.</param>
        /// <param name="y">Top pixel Y coordinate.</param>
        /// <param name="size">Square mark dimension in pixels.</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 mark fill color.</param>
        public static void DrawBasaltMark(BasaltWindow window, int x, int y, uint size, uint colorBgra)
        {
            if (!BasaltDesktopCanvas.TryGetWindowSurface(window, out BasaltDesktopCanvas.PixelSurface surface) || size == 0U)
            {
                return;
            }
            DrawBasaltMarkCore(surface, x, y, size, colorBgra);
            BasaltAbi.MemoryFence();
        }

        /// <summary>Draws one color application icon (<c>viewBox="0 0 36 36"</c>) into a managed BGRA8888 pixel array.</summary>
        /// <param name="pixels">Destination tightly packed BGRA8888 pixel array.</param>
        /// <param name="surfaceWidth">Surface width in pixels.</param>
        /// <param name="surfaceHeight">Surface height in pixels.</param>
        /// <param name="x">Left pixel X coordinate.</param>
        /// <param name="y">Top pixel Y coordinate.</param>
        /// <param name="size">Square icon dimension in pixels.</param>
        /// <param name="kind">Application icon artwork identifier.</param>
        public static void DrawAppIcon(uint[] pixels, uint surfaceWidth, uint surfaceHeight, int x, int y, uint size, BasaltAppIconKind kind)
        {
            if (!BasaltDesktopCanvas.IsValidArraySurface(pixels, surfaceWidth, surfaceHeight) || size == 0U)
            {
                return;
            }
            fixed (uint* ptr = pixels)
            {
                DrawAppIconCore(new BasaltDesktopCanvas.PixelSurface(ptr, surfaceWidth, surfaceHeight, surfaceWidth), x, y, size, kind);
            }
        }

        /// <summary>Draws one color application icon (<c>viewBox="0 0 36 36"</c>) into an owned <see cref="BasaltWindow"/> surface.</summary>
        /// <param name="window">Target window with an owned writable pixel buffer.</param>
        /// <param name="x">Left pixel X coordinate.</param>
        /// <param name="y">Top pixel Y coordinate.</param>
        /// <param name="size">Square icon dimension in pixels.</param>
        /// <param name="kind">Application icon artwork identifier.</param>
        public static void DrawAppIcon(BasaltWindow window, int x, int y, uint size, BasaltAppIconKind kind)
        {
            if (!BasaltDesktopCanvas.TryGetWindowSurface(window, out BasaltDesktopCanvas.PixelSurface surface) || size == 0U)
            {
                return;
            }
            DrawAppIconCore(surface, x, y, size, kind);
            BasaltAbi.MemoryFence();
        }

        /// <summary>Draws one single-color 24x24 line glyph into a managed BGRA8888 pixel array.</summary>
        /// <param name="pixels">Destination tightly packed BGRA8888 pixel array.</param>
        /// <param name="surfaceWidth">Surface width in pixels.</param>
        /// <param name="surfaceHeight">Surface height in pixels.</param>
        /// <param name="x">Left pixel X coordinate.</param>
        /// <param name="y">Top pixel Y coordinate.</param>
        /// <param name="size">Square glyph dimension in pixels.</param>
        /// <param name="kind">Line glyph identifier.</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 stroke color.</param>
        public static void DrawGlyph(uint[] pixels, uint surfaceWidth, uint surfaceHeight, int x, int y, uint size, BasaltGlyphKind kind, uint colorBgra)
        {
            if (!BasaltDesktopCanvas.IsValidArraySurface(pixels, surfaceWidth, surfaceHeight) || size == 0U)
            {
                return;
            }
            fixed (uint* ptr = pixels)
            {
                DrawGlyphCore(new BasaltDesktopCanvas.PixelSurface(ptr, surfaceWidth, surfaceHeight, surfaceWidth), x, y, size, kind, colorBgra);
            }
        }

        /// <summary>Draws one single-color 24x24 line glyph into an owned <see cref="BasaltWindow"/> surface.</summary>
        /// <param name="window">Target window with an owned writable pixel buffer.</param>
        /// <param name="x">Left pixel X coordinate.</param>
        /// <param name="y">Top pixel Y coordinate.</param>
        /// <param name="size">Square glyph dimension in pixels.</param>
        /// <param name="kind">Line glyph identifier.</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 stroke color.</param>
        public static void DrawGlyph(BasaltWindow window, int x, int y, uint size, BasaltGlyphKind kind, uint colorBgra)
        {
            if (!BasaltDesktopCanvas.TryGetWindowSurface(window, out BasaltDesktopCanvas.PixelSurface surface) || size == 0U)
            {
                return;
            }
            DrawGlyphCore(surface, x, y, size, kind, colorBgra);
            BasaltAbi.MemoryFence();
        }

        /// <summary>Rasterizes the three-column Basalt mark onto <paramref name="surface"/>.</summary>
        /// <param name="surface">Target pixel surface.</param>
        /// <param name="x">Left pixel X coordinate.</param>
        /// <param name="y">Top pixel Y coordinate.</param>
        /// <param name="size">Square mark dimension in pixels.</param>
        /// <param name="colorBgra">Fill color.</param>
        private static void DrawBasaltMarkCore(BasaltDesktopCanvas.PixelSurface surface, int x, int y, uint size, uint colorBgra)
        {
            uint colorA = (colorBgra >> 24) & 0xFFU;
            if (colorA == 0U)
            {
                return;
            }
            for (uint py = 0U; py < size; py++)
            {
                for (uint px = 0U; px < size; px++)
                {
                    uint cov = SampleBasaltMarkCoverage(px, py, size);
                    if (cov > 0U)
                    {
                        uint eff = ((cov * colorA) + 127U) / 255U;
                        BasaltDesktopCanvas.BlendSurfacePixel(surface, x + (int)px, y + (int)py, colorBgra, eff);
                    }
                }
            }
        }

        /// <summary>Dispatches color application icon rendering in 36x36 viewBox coordinates.</summary>
        /// <param name="s">Target pixel surface.</param>
        /// <param name="ox">Origin left X coordinate in pixels.</param>
        /// <param name="oy">Origin top Y coordinate in pixels.</param>
        /// <param name="size">Square icon size in pixels.</param>
        /// <param name="kind">Icon artwork kind.</param>
        private static void DrawAppIconCore(BasaltDesktopCanvas.PixelSurface s, int ox, int oy, uint size, BasaltAppIconKind kind)
        {
            int x0 = ox * 256;
            int y0 = oy * 256;
            switch (kind)
            {
                case BasaltAppIconKind.Files:
                    DrawFilesIcon(s, x0, y0, size);
                    break;
                case BasaltAppIconKind.Terminal:
                    DrawTerminalIcon(s, x0, y0, size);
                    break;
                case BasaltAppIconKind.Monitor:
                    DrawMonitorIcon(s, x0, y0, size);
                    break;
                case BasaltAppIconKind.Settings:
                    DrawSettingsIcon(s, x0, y0, size);
                    break;
                case BasaltAppIconKind.Notes:
                    DrawNotesIcon(s, x0, y0, size);
                    break;
                case BasaltAppIconKind.Photos:
                    DrawPhotosIcon(s, x0, y0, size);
                    break;
                case BasaltAppIconKind.Calculator:
                    DrawCalculatorIcon(s, x0, y0, size);
                    break;
                default:
                    DrawGenericIcon(s, ox, oy, x0, y0, size);
                    break;
            }
        }

        /// <summary>Draws the blue layered Files folder icon.</summary>
        /// <param name="s">Target pixel surface.</param>
        /// <param name="ox">Origin X in 8.8 fixed-point pixels.</param>
        /// <param name="oy">Origin Y in 8.8 fixed-point pixels.</param>
        /// <param name="sz">Icon pixel size.</param>
        private static void DrawFilesIcon(BasaltDesktopCanvas.PixelSurface s, int ox, int oy, uint sz)
        {
            BasaltDesktopCanvas.FillRoundedRectFixedCore(s, ox + V36(2, sz), oy + V36(5, sz), V36(14, sz), V36(12, sz), V36(3, sz), 0, 0xFF438CEAU, 0U);
            BasaltDesktopCanvas.FillConvexQuadAaCore(s,
                ox + V36(10, sz), oy + V36(5, sz),
                ox + V36(14, sz), oy + V36(5, sz),
                ox + V36(18, sz), oy + V36(9, sz),
                ox + V36(10, sz), oy + V36(9, sz),
                0xFF438CEAU);
            BasaltDesktopCanvas.FillRoundedRectFixedCore(s, ox + V36(2, sz), oy + V36(9, sz), V36(32, sz), V36(22, sz), V36(4, sz), 0, 0xFF438CEAU, 0U);
            BasaltDesktopCanvas.FillRoundedRectFixedCore(s, ox + V36(5, sz), oy + V36(11, sz), V36(26, sz), V36(14, sz), V36(2, sz), 0, 0xFFD6ECFFU, 0U);
            BasaltDesktopCanvas.FillRoundedRectFixedCore(s, ox + V36(2, sz), oy + V36(13, sz), V36(32, sz), V36(18, sz), V36(4, sz), 0, 0xFF79C7FFU, 0U);
            BasaltDesktopCanvas.DrawLineAaCore(s, ox + V36(5, sz), oy + V36(14, sz), ox + V36(31, sz), oy + V36(14, sz), V36Stroke(10, sz), 0xFFBCE9FFU);
        }

        /// <summary>Draws the dark Terminal window icon with mint prompt glyphs.</summary>
        /// <param name="s">Target pixel surface.</param>
        /// <param name="ox">Origin X in 8.8 fixed-point pixels.</param>
        /// <param name="oy">Origin Y in 8.8 fixed-point pixels.</param>
        /// <param name="sz">Icon pixel size.</param>
        private static void DrawTerminalIcon(BasaltDesktopCanvas.PixelSurface s, int ox, int oy, uint sz)
        {
            BasaltDesktopCanvas.FillRoundedRectFixedCore(s, ox + V36(2, sz), oy + V36(4, sz), V36(32, sz), V36(28, sz), V36(6, sz), V36Stroke(15, sz), 0xFF151E2BU, 0xFF8C9BABU);
            int st = V36Stroke(26, sz);
            BasaltDesktopCanvas.DrawLineAaCore(s, ox + V36(9, sz), oy + V36(12, sz), ox + V36(15, sz), oy + V36(18, sz), st, 0xFFBBF6D8U);
            BasaltDesktopCanvas.DrawLineAaCore(s, ox + V36(15, sz), oy + V36(18, sz), ox + V36(9, sz), oy + V36(24, sz), st, 0xFFBBF6D8U);
            BasaltDesktopCanvas.DrawLineAaCore(s, ox + V36(18, sz), oy + V36(24, sz), ox + V36(26, sz), oy + V36(24, sz), st, 0xFFBBF6D8U);
        }

        /// <summary>Draws the teal System Monitor waveform icon.</summary>
        /// <param name="s">Target pixel surface.</param>
        /// <param name="ox">Origin X in 8.8 fixed-point pixels.</param>
        /// <param name="oy">Origin Y in 8.8 fixed-point pixels.</param>
        /// <param name="sz">Icon pixel size.</param>
        private static void DrawMonitorIcon(BasaltDesktopCanvas.PixelSurface s, int ox, int oy, uint sz)
        {
            BasaltDesktopCanvas.FillRoundedRectFixedCore(s, ox + V36(2, sz), oy + V36(4, sz), V36(32, sz), V36(28, sz), V36(6, sz), 0, 0xFF165255U, 0U);
            int st = V36Stroke(21, sz);
            BasaltDesktopCanvas.DrawLineAaCore(s, ox + V36(5, sz), oy + V36(18, sz), ox + V36(11, sz), oy + V36(18, sz), st, 0xFF8BF5D0U);
            BasaltDesktopCanvas.DrawLineAaCore(s, ox + V36(11, sz), oy + V36(18, sz), ox + V36(14, sz), oy + V36(11, sz), st, 0xFF8BF5D0U);
            BasaltDesktopCanvas.DrawLineAaCore(s, ox + V36(14, sz), oy + V36(11, sz), ox + V36(19, sz), oy + V36(25, sz), st, 0xFF8BF5D0U);
            BasaltDesktopCanvas.DrawLineAaCore(s, ox + V36(19, sz), oy + V36(25, sz), ox + V36(23, sz), oy + V36(15, sz), st, 0xFF8BF5D0U);
            BasaltDesktopCanvas.DrawLineAaCore(s, ox + V36(23, sz), oy + V36(15, sz), ox + V36(26, sz), oy + V36(18, sz), st, 0xFF8BF5D0U);
            BasaltDesktopCanvas.DrawLineAaCore(s, ox + V36(26, sz), oy + V36(18, sz), ox + V36(31, sz), oy + V36(18, sz), st, 0xFF8BF5D0U);
        }

        /// <summary>Draws the eight-tooth metallic Settings gear icon using exact integer 45-degree rotations.</summary>
        /// <param name="s">Target pixel surface.</param>
        /// <param name="ox">Origin X in 8.8 fixed-point pixels.</param>
        /// <param name="oy">Origin Y in 8.8 fixed-point pixels.</param>
        /// <param name="sz">Icon pixel size.</param>
        private static void DrawSettingsIcon(BasaltDesktopCanvas.PixelSurface s, int ox, int oy, uint sz)
        {
            int cx = ox + V36(18, sz);
            int cy = oy + V36(18, sz);
            for (int i = 0; i < 8; i++)
            {
                int cos = 0;
                int sin = 0;
                OctantTrig256(i, out cos, out sin);
                int hx = V36(3, sz);
                int yIn = V36(-16, sz);
                int yOut = V36(-9, sz);
                RotPt(cx, cy, -hx, yIn, cos, sin, out int x0, out int y0);
                RotPt(cx, cy, hx, yIn, cos, sin, out int x1, out int y1);
                RotPt(cx, cy, hx, yOut, cos, sin, out int x2, out int y2);
                RotPt(cx, cy, -hx, yOut, cos, sin, out int x3, out int y3);
                BasaltDesktopCanvas.FillConvexQuadAaCore(s, x0, y0, x1, y1, x2, y2, x3, y3, 0xFFC7D2E2U);
            }
            BasaltDesktopCanvas.FillCircleCore(s, cx, cy, V36(13, sz), 0, 0xFFC7D2E2U, 0U);
            BasaltDesktopCanvas.FillCircleCore(s, cx, cy, V36T(97, sz), 0, 0xFF74879DU, 0U);
            BasaltDesktopCanvas.FillCircleCore(s, cx, cy, V36T(68, sz), 0, 0xFFDCE7F7U, 0U);
            BasaltDesktopCanvas.FillCircleCore(s, cx, cy, V36T(46, sz), 0, 0xFF47566EU, 0U);
        }

        /// <summary>Draws the warm notepad Notes icon.</summary>
        /// <param name="s">Target pixel surface.</param>
        /// <param name="ox">Origin X in 8.8 fixed-point pixels.</param>
        /// <param name="oy">Origin Y in 8.8 fixed-point pixels.</param>
        /// <param name="sz">Icon pixel size.</param>
        private static void DrawNotesIcon(BasaltDesktopCanvas.PixelSurface s, int ox, int oy, uint sz)
        {
            int bx = ox + V36(5, sz);
            int by = oy + V36(3, sz);
            int bw = V36(26, sz);
            int bh = V36(30, sz);
            int br = V36(5, sz);
            BasaltDesktopCanvas.FillRoundedRectFixedCore(s, bx, by, bw, bh, br, 0, 0xFFFFF5D6U, 0U);
            BasaltDesktopCanvas.FillRoundedRectClippedFixedCore(s, bx, by, bw, V36(8, sz), 0, bx, by, bw, bh, br, 0xFFFFB54CU);
            int st = V36Stroke(17, sz);
            BasaltDesktopCanvas.DrawLineAaCore(s, ox + V36(11, sz), oy + V36(16, sz), ox + V36(25, sz), oy + V36(16, sz), st, 0xFFB89363U);
            BasaltDesktopCanvas.DrawLineAaCore(s, ox + V36(11, sz), oy + V36(21, sz), ox + V36(25, sz), oy + V36(21, sz), st, 0xFFB89363U);
            BasaltDesktopCanvas.DrawLineAaCore(s, ox + V36(11, sz), oy + V36(26, sz), ox + V36(19, sz), oy + V36(26, sz), st, 0xFFB89363U);
        }

        /// <summary>Draws the lavender landscape Photos icon with rounded-card clipping.</summary>
        /// <param name="s">Target pixel surface.</param>
        /// <param name="ox">Origin X in 8.8 fixed-point pixels.</param>
        /// <param name="oy">Origin Y in 8.8 fixed-point pixels.</param>
        /// <param name="sz">Icon pixel size.</param>
        private static void DrawPhotosIcon(BasaltDesktopCanvas.PixelSurface s, int ox, int oy, uint sz)
        {
            int cx = ox + V36(2, sz);
            int cy = oy + V36(4, sz);
            int cw = V36(32, sz);
            int ch = V36(28, sz);
            int cr = V36(6, sz);
            BasaltDesktopCanvas.FillRoundedRectFixedCore(s, cx, cy, cw, ch, cr, 0, 0xFF8A92E4U, 0U);
            BasaltDesktopCanvas.FillCircleCore(s, ox + V36(24, sz), oy + V36(12, sz), V36(4, sz), 0, 0xFFFFF4C9U, 0U);
            BasaltDesktopCanvas.FillTriangleClippedAaCore(s,
                ox + V36(2, sz), oy + V36(32, sz),
                ox + V36(13, sz), oy + V36(13, sz),
                ox + V36(26, sz), oy + V36(32, sz),
                cx, cy, cw, ch, cr, true, 0xFFD0DCFFU);
            BasaltDesktopCanvas.FillTriangleClippedAaCore(s,
                ox + V36(16, sz), oy + V36(32, sz),
                ox + V36(27, sz), oy + V36(18, sz),
                ox + V36(35, sz), oy + V36(32, sz),
                cx, cy, cw, ch, cr, true, 0xFFD0DCFFU);
            BasaltDesktopCanvas.FillTriangleClippedAaCore(s,
                ox + V36(10, sz), oy + V36(32, sz),
                ox + V36(22, sz), oy + V36(21, sz),
                ox + V36(34, sz), oy + V36(32, sz),
                cx, cy, cw, ch, cr, true, 0xFFB0BCF8U);
        }

        /// <summary>Draws the slate keypad Calculator icon.</summary>
        /// <param name="s">Target pixel surface.</param>
        /// <param name="ox">Origin X in 8.8 fixed-point pixels.</param>
        /// <param name="oy">Origin Y in 8.8 fixed-point pixels.</param>
        /// <param name="sz">Icon pixel size.</param>
        private static void DrawCalculatorIcon(BasaltDesktopCanvas.PixelSurface s, int ox, int oy, uint sz)
        {
            BasaltDesktopCanvas.FillRoundedRectFixedCore(s, ox + V36(5, sz), oy + V36(2, sz), V36(26, sz), V36(32, sz), V36(6, sz), 0, 0xFF7573A8U, 0U);
            BasaltDesktopCanvas.FillRoundedRectFixedCore(s, ox + V36(9, sz), oy + V36(6, sz), V36(18, sz), V36(7, sz), V36(2, sz), 0, 0xFFE8E7FFU, 0U);
            for (int r = 0; r < 2; r++)
            {
                int ry = 18 + (r * 7);
                for (int c = 0; c < 3; c++)
                {
                    int rx = 10 + (c * 6);
                    BasaltDesktopCanvas.FillRoundedRectFixedCore(s, ox + V36(rx, sz), oy + V36(ry, sz), V36(4, sz), V36(4, sz), V36(1, sz), 0, 0xFFFFFFFFU, 0U);
                }
            }
        }

        /// <summary>Draws the generic fallback app tile with the centered Basalt mark.</summary>
        /// <param name="s">Target pixel surface.</param>
        /// <param name="px">Origin X in integer pixels.</param>
        /// <param name="py">Origin Y in integer pixels.</param>
        /// <param name="ox">Origin X in 8.8 fixed-point pixels.</param>
        /// <param name="oy">Origin Y in 8.8 fixed-point pixels.</param>
        /// <param name="sz">Icon pixel size.</param>
        private static void DrawGenericIcon(BasaltDesktopCanvas.PixelSurface s, int px, int py, int ox, int oy, uint sz)
        {
            BasaltDesktopCanvas.FillRoundedRectFixedCore(s, ox + V36(2, sz), oy + V36(2, sz), V36(32, sz), V36(32, sz), V36(6, sz), V36Stroke(14, sz), 0xFF2A3445U, 0xFF64748BU);
            uint markSz = (sz * 6U) / 10U;
            if (markSz < 6U)
            {
                markSz = sz;
            }
            int off = (int)((sz - markSz) / 2U);
            DrawBasaltMarkCore(s, px + off, py + off, markSz, 0xFFDCE7F7U);
        }

        /// <summary>Dispatches 24x24 line glyph rendering onto <paramref name="s"/>.</summary>
        /// <param name="s">Target pixel surface.</param>
        /// <param name="px">Origin X in integer pixels.</param>
        /// <param name="py">Origin Y in integer pixels.</param>
        /// <param name="sz">Glyph pixel size.</param>
        /// <param name="kind">Glyph identifier.</param>
        /// <param name="col">32-bit B8G8R8A8 stroke color.</param>
        private static void DrawGlyphCore(BasaltDesktopCanvas.PixelSurface s, int px, int py, uint sz, BasaltGlyphKind kind, uint col)
        {
            if (((col >> 24) & 0xFFU) == 0U)
            {
                return;
            }
            int ox = px * 256;
            int oy = py * 256;
            int st = V24Stroke(18, sz);
            switch (kind)
            {
                case BasaltGlyphKind.Bell:
                    Ln(s, ox, oy, sz, 12, 2, 12, 4, st, col);
                    Ln(s, ox, oy, sz, 7, 10, 9, 5, st, col);
                    Ln(s, ox, oy, sz, 9, 5, 15, 5, st, col);
                    Ln(s, ox, oy, sz, 15, 5, 17, 10, st, col);
                    Ln(s, ox, oy, sz, 7, 10, 6, 15, st, col);
                    Ln(s, ox, oy, sz, 17, 10, 18, 15, st, col);
                    Ln(s, ox, oy, sz, 4, 17, 6, 15, st, col);
                    Ln(s, ox, oy, sz, 20, 17, 18, 15, st, col);
                    Ln(s, ox, oy, sz, 4, 17, 20, 17, st, col);
                    Ln(s, ox, oy, sz, 10, 20, 12, 22, st, col);
                    Ln(s, ox, oy, sz, 12, 22, 14, 20, st, col);
                    break;
                case BasaltGlyphKind.Wifi:
                    Ln(s, ox, oy, sz, 2, 9, 7, 5, st, col);
                    Ln(s, ox, oy, sz, 7, 5, 17, 5, st, col);
                    Ln(s, ox, oy, sz, 17, 5, 22, 9, st, col);
                    Ln(s, ox, oy, sz, 5, 13, 9, 10, st, col);
                    Ln(s, ox, oy, sz, 9, 10, 15, 10, st, col);
                    Ln(s, ox, oy, sz, 15, 10, 19, 13, st, col);
                    Ln(s, ox, oy, sz, 9, 16, 12, 14, st, col);
                    Ln(s, ox, oy, sz, 12, 14, 15, 16, st, col);
                    BasaltDesktopCanvas.FillCircleCore(s, ox + V24(12, sz), oy + V24(20, sz), V24T(14, sz), 0, col, 0U);
                    break;
                case BasaltGlyphKind.Wired:
                    RectStroke(s, ox, oy, sz, 2, 4, 22, 17, st, col);
                    Ln(s, ox, oy, sz, 8, 21, 16, 21, st, col);
                    Ln(s, ox, oy, sz, 12, 17, 12, 21, st, col);
                    Ln(s, ox, oy, sz, 6, 13, 10, 13, st, col);
                    break;
                case BasaltGlyphKind.Offline:
                    Ln(s, ox, oy, sz, 2, 9, 6, 6, st, col);
                    Ln(s, ox, oy, sz, 11, 5, 17, 5, st, col);
                    Ln(s, ox, oy, sz, 17, 5, 22, 9, st, col);
                    Ln(s, ox, oy, sz, 5, 13, 10, 10, st, col);
                    Ln(s, ox, oy, sz, 16, 11, 19, 13, st, col);
                    Ln(s, ox, oy, sz, 9, 16, 12, 14, st, col);
                    Ln(s, ox, oy, sz, 12, 14, 15, 16, st, col);
                    BasaltDesktopCanvas.FillCircleCore(s, ox + V24(12, sz), oy + V24(20, sz), V24T(13, sz), 0, col, 0U);
                    Ln(s, ox, oy, sz, 3, 3, 21, 21, st, col);
                    break;
                case BasaltGlyphKind.Brightness:
                    BasaltDesktopCanvas.DrawCircleStrokeAaCore(s, ox + V24(12, sz), oy + V24(12, sz), V24T(42, sz), st, col);
                    Ln(s, ox, oy, sz, 12, 2, 12, 5, st, col);
                    Ln(s, ox, oy, sz, 12, 19, 12, 22, st, col);
                    Ln(s, ox, oy, sz, 2, 12, 5, 12, st, col);
                    Ln(s, ox, oy, sz, 19, 12, 22, 12, st, col);
                    Ln(s, ox, oy, sz, 5, 5, 7, 7, st, col);
                    Ln(s, ox, oy, sz, 17, 17, 19, 19, st, col);
                    Ln(s, ox, oy, sz, 5, 19, 7, 17, st, col);
                    Ln(s, ox, oy, sz, 17, 7, 19, 5, st, col);
                    break;
                case BasaltGlyphKind.Moon:
                    DrawMoonGlyph(s, ox, oy, sz, st, col);
                    break;
                case BasaltGlyphKind.SettingsGear:
                    BasaltDesktopCanvas.DrawCircleStrokeAaCore(s, ox + V24(12, sz), oy + V24(12, sz), V24T(36, sz), st, col);
                    BasaltDesktopCanvas.DrawCircleStrokeAaCore(s, ox + V24(12, sz), oy + V24(12, sz), V24T(75, sz), st, col);
                    for (int i = 0; i < 8; i++)
                    {
                        OctantTrig256(i, out int c, out int sn);
                        int gcx = ox + V24(12, sz);
                        int gcy = oy + V24(12, sz);
                        RotPt(gcx, gcy, 0, V24T(-75, sz), c, sn, out int ax, out int ay);
                        RotPt(gcx, gcy, 0, V24T(-102, sz), c, sn, out int bx, out int by);
                        BasaltDesktopCanvas.DrawLineAaCore(s, ax, ay, bx, by, st, col);
                    }
                    break;
                case BasaltGlyphKind.Sliders:
                    Ln(s, ox, oy, sz, 4, 7, 10, 7, st, col);
                    Ln(s, ox, oy, sz, 15, 7, 20, 7, st, col);
                    RectStroke(s, ox, oy, sz, 10, 5, 15, 9, st, col);
                    Ln(s, ox, oy, sz, 4, 17, 7, 17, st, col);
                    Ln(s, ox, oy, sz, 12, 17, 20, 17, st, col);
                    RectStroke(s, ox, oy, sz, 7, 15, 12, 19, st, col);
                    break;
                case BasaltGlyphKind.Power:
                    Ln(s, ox, oy, sz, 12, 2, 12, 12, st, col);
                    DrawArcPoly(s, ox + V24(12, sz), oy + V24(13, sz), V24T(80, sz), 3, 13, st, col);
                    break;
                case BasaltGlyphKind.Restart:
                    DrawArcPoly(s, ox + V24(12, sz), oy + V24(12, sz), V24T(78, sz), 13, 27, st, col);
                    BasaltDesktopCanvas.DrawLineAaCore(s, ox + V24T(48, sz), oy + V24T(40, sz), ox + V24T(48, sz), oy + V24T(90, sz), st, col);
                    BasaltDesktopCanvas.DrawLineAaCore(s, ox + V24T(48, sz), oy + V24T(90, sz), ox + V24T(98, sz), oy + V24T(90, sz), st, col);
                    break;
                case BasaltGlyphKind.Workspaces:
                    RectStroke(s, ox, oy, sz, 3, 4, 11, 10, st, col);
                    RectStroke(s, ox, oy, sz, 14, 4, 21, 10, st, col);
                    RectStroke(s, ox, oy, sz, 3, 14, 11, 20, st, col);
                    RectStroke(s, ox, oy, sz, 14, 14, 21, 20, st, col);
                    break;
                case BasaltGlyphKind.Folder:
                    Ln(s, ox, oy, sz, 2, 6, 9, 6, st, col);
                    Ln(s, ox, oy, sz, 9, 6, 12, 9, st, col);
                    Ln(s, ox, oy, sz, 12, 9, 22, 9, st, col);
                    Ln(s, ox, oy, sz, 22, 9, 22, 20, st, col);
                    Ln(s, ox, oy, sz, 22, 20, 2, 20, st, col);
                    Ln(s, ox, oy, sz, 2, 20, 2, 6, st, col);
                    Ln(s, ox, oy, sz, 2, 11, 22, 11, st, col);
                    break;
                case BasaltGlyphKind.File:
                    Ln(s, ox, oy, sz, 5, 2, 14, 2, st, col);
                    Ln(s, ox, oy, sz, 14, 2, 19, 7, st, col);
                    Ln(s, ox, oy, sz, 19, 7, 19, 22, st, col);
                    Ln(s, ox, oy, sz, 19, 22, 5, 22, st, col);
                    Ln(s, ox, oy, sz, 5, 22, 5, 2, st, col);
                    Ln(s, ox, oy, sz, 14, 2, 14, 8, st, col);
                    Ln(s, ox, oy, sz, 14, 8, 19, 8, st, col);
                    Ln(s, ox, oy, sz, 9, 13, 15, 13, st, col);
                    Ln(s, ox, oy, sz, 9, 17, 13, 17, st, col);
                    break;
                case BasaltGlyphKind.Home:
                    Ln(s, ox, oy, sz, 3, 10, 12, 3, st, col);
                    Ln(s, ox, oy, sz, 12, 3, 21, 10, st, col);
                    Ln(s, ox, oy, sz, 3, 10, 3, 21, st, col);
                    Ln(s, ox, oy, sz, 21, 10, 21, 21, st, col);
                    Ln(s, ox, oy, sz, 3, 21, 9, 21, st, col);
                    Ln(s, ox, oy, sz, 15, 21, 21, 21, st, col);
                    Ln(s, ox, oy, sz, 9, 21, 9, 13, st, col);
                    Ln(s, ox, oy, sz, 9, 13, 15, 13, st, col);
                    Ln(s, ox, oy, sz, 15, 13, 15, 21, st, col);
                    break;
                case BasaltGlyphKind.Storage:
                    Ln(s, ox, oy, sz, 6, 4, 18, 4, st, col);
                    Ln(s, ox, oy, sz, 18, 4, 22, 14, st, col);
                    Ln(s, ox, oy, sz, 22, 14, 22, 20, st, col);
                    Ln(s, ox, oy, sz, 22, 20, 2, 20, st, col);
                    Ln(s, ox, oy, sz, 2, 20, 2, 14, st, col);
                    Ln(s, ox, oy, sz, 2, 14, 6, 4, st, col);
                    Ln(s, ox, oy, sz, 2, 14, 22, 14, st, col);
                    Ln(s, ox, oy, sz, 6, 17, 8, 17, st, col);
                    Ln(s, ox, oy, sz, 11, 17, 13, 17, st, col);
                    break;
                case BasaltGlyphKind.Back:
                    Ln(s, ox, oy, sz, 15, 5, 8, 12, st, col);
                    Ln(s, ox, oy, sz, 8, 12, 15, 19, st, col);
                    Ln(s, ox, oy, sz, 8, 12, 20, 12, st, col);
                    break;
                case BasaltGlyphKind.Forward:
                    Ln(s, ox, oy, sz, 9, 5, 16, 12, st, col);
                    Ln(s, ox, oy, sz, 16, 12, 9, 19, st, col);
                    Ln(s, ox, oy, sz, 4, 12, 16, 12, st, col);
                    break;
                case BasaltGlyphKind.Plus:
                    Ln(s, ox, oy, sz, 12, 5, 12, 19, st, col);
                    Ln(s, ox, oy, sz, 5, 12, 19, 12, st, col);
                    break;
                case BasaltGlyphKind.Refresh:
                    DrawArcPoly(s, ox + V24(12, sz), oy + V24(12, sz), V24T(78, sz), 5, 19, st, col);
                    BasaltDesktopCanvas.DrawLineAaCore(s, ox + V24T(192, sz), oy + V24T(40, sz), ox + V24T(192, sz), oy + V24T(90, sz), st, col);
                    BasaltDesktopCanvas.DrawLineAaCore(s, ox + V24T(192, sz), oy + V24T(90, sz), ox + V24T(142, sz), oy + V24T(90, sz), st, col);
                    break;
                case BasaltGlyphKind.Search:
                    BasaltDesktopCanvas.DrawCircleStrokeAaCore(s, ox + V24T(105, sz), oy + V24T(105, sz), V24T(68, sz), st, col);
                    Ln(s, ox, oy, sz, 16, 16, 21, 21, st, col);
                    break;
                case BasaltGlyphKind.Check:
                    Ln(s, ox, oy, sz, 4, 13, 9, 18, st, col);
                    Ln(s, ox, oy, sz, 9, 18, 20, 6, st, col);
                    break;
                case BasaltGlyphKind.Close:
                    Ln(s, ox, oy, sz, 6, 6, 18, 18, st, col);
                    Ln(s, ox, oy, sz, 18, 6, 6, 18, st, col);
                    break;
                case BasaltGlyphKind.ChevronLeft:
                    Ln(s, ox, oy, sz, 15, 5, 8, 12, st, col);
                    Ln(s, ox, oy, sz, 8, 12, 15, 19, st, col);
                    break;
                case BasaltGlyphKind.ChevronRight:
                    Ln(s, ox, oy, sz, 9, 5, 16, 12, st, col);
                    Ln(s, ox, oy, sz, 16, 12, 9, 19, st, col);
                    break;
                case BasaltGlyphKind.Grid:
                    RectStroke(s, ox, oy, sz, 4, 4, 10, 10, st, col);
                    RectStroke(s, ox, oy, sz, 14, 4, 20, 10, st, col);
                    RectStroke(s, ox, oy, sz, 4, 14, 10, 20, st, col);
                    RectStroke(s, ox, oy, sz, 14, 14, 20, 20, st, col);
                    break;
                case BasaltGlyphKind.List:
                    Ln(s, ox, oy, sz, 9, 6, 21, 6, st, col);
                    Ln(s, ox, oy, sz, 9, 12, 21, 12, st, col);
                    Ln(s, ox, oy, sz, 9, 18, 21, 18, st, col);
                    BasaltDesktopCanvas.FillCircleCore(s, ox + V24(4, sz), oy + V24(6, sz), V24T(12, sz), 0, col, 0U);
                    BasaltDesktopCanvas.FillCircleCore(s, ox + V24(4, sz), oy + V24(12, sz), V24T(12, sz), 0, col, 0U);
                    BasaltDesktopCanvas.FillCircleCore(s, ox + V24(4, sz), oy + V24(18, sz), V24T(12, sz), 0, col, 0U);
                    break;
                case BasaltGlyphKind.Shield:
                    Ln(s, ox, oy, sz, 12, 2, 3, 6, st, col);
                    Ln(s, ox, oy, sz, 3, 6, 3, 12, st, col);
                    Ln(s, ox, oy, sz, 3, 12, 6, 17, st, col);
                    Ln(s, ox, oy, sz, 6, 17, 12, 22, st, col);
                    Ln(s, ox, oy, sz, 12, 22, 18, 17, st, col);
                    Ln(s, ox, oy, sz, 18, 17, 21, 12, st, col);
                    Ln(s, ox, oy, sz, 21, 12, 21, 6, st, col);
                    Ln(s, ox, oy, sz, 21, 6, 12, 2, st, col);
                    Ln(s, ox, oy, sz, 8, 12, 11, 15, st, col);
                    Ln(s, ox, oy, sz, 11, 15, 16, 9, st, col);
                    break;
            }
        }

        /// <summary>Draws the crescent moon Do Not Disturb glyph using two offset circles in integer math.</summary>
        /// <param name="s">Target pixel surface.</param>
        /// <param name="ox">Origin X in 8.8 fixed-point pixels.</param>
        /// <param name="oy">Origin Y in 8.8 fixed-point pixels.</param>
        /// <param name="sz">Glyph pixel size.</param>
        /// <param name="st">Stroke width in 8.8 fixed-point pixels.</param>
        /// <param name="col">Stroke color.</param>
        private static void DrawMoonGlyph(BasaltDesktopCanvas.PixelSurface s, int ox, int oy, uint sz, int st, uint col)
        {
            int cx = ox + V24(12, sz);
            int cy = oy + V24(12, sz);
            int r = V24T(82, sz);
            DrawArcPoly(s, cx, cy, r, 4, 14, st, col);
            int cutX = ox + V24(16, sz);
            int cutY = oy + V24(8, sz);
            int cr = V24T(62, sz);
            DrawArcPoly(s, cutX, cutY, cr, 7, 13, st, col);
        }

        /// <summary>Approximates a circular arc as connected AA segments using a 16-step integer unit circle table.</summary>
        /// <param name="s">Target pixel surface.</param>
        /// <param name="cx">Center X in 8.8 fixed-point pixels.</param>
        /// <param name="cy">Center Y in 8.8 fixed-point pixels.</param>
        /// <param name="r">Radius in 8.8 fixed-point pixels.</param>
        /// <param name="startStep">Inclusive start octant-half step (0 is top, clockwise).</param>
        /// <param name="endStep">Inclusive end step.</param>
        /// <param name="st">Stroke width in 8.8 fixed-point pixels.</param>
        /// <param name="col">Stroke color.</param>
        private static void DrawArcPoly(BasaltDesktopCanvas.PixelSurface s, int cx, int cy, int r, int startStep, int endStep, int st, uint col)
        {
            StepTrig256(startStep, out int pc, out int ps);
            int px = cx + ((r * ps) / 256);
            int py = cy - ((r * pc) / 256);
            for (int step = startStep + 1; step <= endStep; step++)
            {
                StepTrig256(step, out int nc, out int ns);
                int nx = cx + ((r * ns) / 256);
                int ny = cy - ((r * nc) / 256);
                BasaltDesktopCanvas.DrawLineAaCore(s, px, py, nx, ny, st, col);
                px = nx;
                py = ny;
            }
        }

        /// <summary>Draws a single line segment specified in 24x24 glyph viewBox coordinates.</summary>
        /// <param name="s">Target pixel surface.</param>
        /// <param name="ox">Origin X in 8.8 fixed-point pixels.</param>
        /// <param name="oy">Origin Y in 8.8 fixed-point pixels.</param>
        /// <param name="sz">Glyph pixel size.</param>
        /// <param name="x0">Start X in 24-unit viewBox.</param>
        /// <param name="y0">Start Y in 24-unit viewBox.</param>
        /// <param name="x1">End X in 24-unit viewBox.</param>
        /// <param name="y1">End Y in 24-unit viewBox.</param>
        /// <param name="st">Stroke width in 8.8 fixed-point pixels.</param>
        /// <param name="col">Stroke color.</param>
        private static void Ln(BasaltDesktopCanvas.PixelSurface s, int ox, int oy, uint sz, int x0, int y0, int x1, int y1, int st, uint col)
            => BasaltDesktopCanvas.DrawLineAaCore(s, ox + V24(x0, sz), oy + V24(y0, sz), ox + V24(x1, sz), oy + V24(y1, sz), st, col);

        /// <summary>Draws a stroked axis-aligned rectangle specified in 24x24 glyph viewBox coordinates.</summary>
        /// <param name="s">Target pixel surface.</param>
        /// <param name="ox">Origin X in 8.8 fixed-point pixels.</param>
        /// <param name="oy">Origin Y in 8.8 fixed-point pixels.</param>
        /// <param name="sz">Glyph pixel size.</param>
        /// <param name="x0">Left X in 24-unit viewBox.</param>
        /// <param name="y0">Top Y in 24-unit viewBox.</param>
        /// <param name="x1">Right X in 24-unit viewBox.</param>
        /// <param name="y1">Bottom Y in 24-unit viewBox.</param>
        /// <param name="st">Stroke width in 8.8 fixed-point pixels.</param>
        /// <param name="col">Stroke color.</param>
        private static void RectStroke(BasaltDesktopCanvas.PixelSurface s, int ox, int oy, uint sz, int x0, int y0, int x1, int y1, int st, uint col)
        {
            Ln(s, ox, oy, sz, x0, y0, x1, y0, st, col);
            Ln(s, ox, oy, sz, x1, y0, x1, y1, st, col);
            Ln(s, ox, oy, sz, x1, y1, x0, y1, st, col);
            Ln(s, ox, oy, sz, x0, y1, x0, y0, st, col);
        }

        /// <summary>Scales an integer coordinate from the 36-unit app icon viewBox into 8.8 fixed-point pixels.</summary>
        /// <param name="v">ViewBox coordinate.</param>
        /// <param name="sz">Icon pixel size.</param>
        /// <returns>Scaled coordinate in 8.8 fixed-point pixels.</returns>
        private static int V36(int v, uint sz) => (int)(((long)v * (long)sz * 256L) / 36L);

        /// <summary>Scales a tenth-unit coordinate from the 36-unit app icon viewBox into 8.8 fixed-point pixels.</summary>
        /// <param name="vTenths">ViewBox coordinate multiplied by 10.</param>
        /// <param name="sz">Icon pixel size.</param>
        /// <returns>Scaled coordinate in 8.8 fixed-point pixels.</returns>
        private static int V36T(int vTenths, uint sz) => (int)(((long)vTenths * (long)sz * 256L) / 360L);

        /// <summary>Scales a tenth-unit stroke width from the 36-unit viewBox with a minimum readable 1 px floor.</summary>
        /// <param name="vTenths">Stroke width multiplied by 10.</param>
        /// <param name="sz">Icon pixel size.</param>
        /// <returns>Clamped stroke width in 8.8 fixed-point pixels.</returns>
        private static int V36Stroke(int vTenths, uint sz)
        {
            int w = V36T(vTenths, sz);
            return w < 220 ? 220 : w;
        }

        /// <summary>Scales an integer coordinate from the 24-unit glyph viewBox into 8.8 fixed-point pixels.</summary>
        /// <param name="v">ViewBox coordinate.</param>
        /// <param name="sz">Glyph pixel size.</param>
        /// <returns>Scaled coordinate in 8.8 fixed-point pixels.</returns>
        private static int V24(int v, uint sz) => (int)(((long)v * (long)sz * 256L) / 24L);

        /// <summary>Scales a tenth-unit coordinate from the 24-unit glyph viewBox into 8.8 fixed-point pixels.</summary>
        /// <param name="vTenths">ViewBox coordinate multiplied by 10.</param>
        /// <param name="sz">Glyph pixel size.</param>
        /// <returns>Scaled coordinate in 8.8 fixed-point pixels.</returns>
        private static int V24T(int vTenths, uint sz) => (int)(((long)vTenths * (long)sz * 256L) / 240L);

        /// <summary>Scales a tenth-unit stroke width from the 24-unit glyph viewBox with a minimum readable floor.</summary>
        /// <param name="vTenths">Stroke width multiplied by 10.</param>
        /// <param name="sz">Glyph pixel size.</param>
        /// <returns>Clamped stroke width in 8.8 fixed-point pixels.</returns>
        private static int V24Stroke(int vTenths, uint sz)
        {
            int w = V24T(vTenths, sz);
            return w < 260 ? 260 : w;
        }

        /// <summary>Tests whether a scaled point lies inside a Basalt mark column quad.</summary>
        /// <param name="px">Test X scaled by 32.</param>
        /// <param name="py">Test Y scaled by 32.</param>
        /// <param name="x0">Vertex 0 X.</param>
        /// <param name="y0">Vertex 0 Y.</param>
        /// <param name="x1">Vertex 1 X.</param>
        /// <param name="y1">Vertex 1 Y.</param>
        /// <param name="x2">Vertex 2 X.</param>
        /// <param name="y2">Vertex 2 Y.</param>
        /// <param name="x3">Vertex 3 X.</param>
        /// <param name="y3">Vertex 3 Y.</param>
        /// <returns>True when inside or on the column boundary.</returns>
        private static bool InMarkColumn(long px, long py, long x0, long y0, long x1, long y1, long x2, long y2, long x3, long y3)
            => BasaltDesktopCanvas.PointInConvexQuad(px, py, x0, y0, x1, y1, x2, y2, x3, y3);

        /// <summary>Rotates local point (<paramref name="lx"/>, <paramref name="ly"/>) around (<paramref name="cx"/>, <paramref name="cy"/>) using 8-bit fixed-point cosine and sine.</summary>
        /// <param name="cx">Center X.</param>
        /// <param name="cy">Center Y.</param>
        /// <param name="lx">Local X offset.</param>
        /// <param name="ly">Local Y offset.</param>
        /// <param name="cos256">Cosine scaled by 256.</param>
        /// <param name="sin256">Sine scaled by 256.</param>
        /// <param name="ox">Receives rotated X.</param>
        /// <param name="oy">Receives rotated Y.</param>
        private static void RotPt(int cx, int cy, int lx, int ly, int cos256, int sin256, out int ox, out int oy)
        {
            ox = cx + (int)((((long)lx * cos256) - ((long)ly * sin256)) / 256L);
            oy = cy + (int)((((long)lx * sin256) + ((long)ly * cos256)) / 256L);
        }

        /// <summary>Returns integer 256-scaled cosine and sine for 45-degree octant index <paramref name="octant"/>.</summary>
        /// <param name="octant">Angle step modulo 8.</param>
        /// <param name="cos256">Receives cosine scaled by 256.</param>
        /// <param name="sin256">Receives sine scaled by 256.</param>
        private static void OctantTrig256(int octant, out int cos256, out int sin256)
        {
            switch (octant & 7)
            {
                case 0: cos256 = 256; sin256 = 0; break;
                case 1: cos256 = 181; sin256 = 181; break;
                case 2: cos256 = 0; sin256 = 256; break;
                case 3: cos256 = -181; sin256 = 181; break;
                case 4: cos256 = -256; sin256 = 0; break;
                case 5: cos256 = -181; sin256 = -181; break;
                case 6: cos256 = 0; sin256 = -256; break;
                default: cos256 = 181; sin256 = -181; break;
            }
        }

        /// <summary>Returns integer 256-scaled cosine and sine for 16-step circle index <paramref name="step"/> (22.5 degrees per step).</summary>
        /// <param name="step">Angle step modulo 16.</param>
        /// <param name="cos256">Receives cosine scaled by 256.</param>
        /// <param name="sin256">Receives sine scaled by 256.</param>
        private static void StepTrig256(int step, out int cos256, out int sin256)
        {
            switch (step & 15)
            {
                case 0: cos256 = 256; sin256 = 0; break;
                case 1: cos256 = 237; sin256 = 98; break;
                case 2: cos256 = 181; sin256 = 181; break;
                case 3: cos256 = 98; sin256 = 237; break;
                case 4: cos256 = 0; sin256 = 256; break;
                case 5: cos256 = -98; sin256 = 237; break;
                case 6: cos256 = -181; sin256 = 181; break;
                case 7: cos256 = -237; sin256 = 98; break;
                case 8: cos256 = -256; sin256 = 0; break;
                case 9: cos256 = -237; sin256 = -98; break;
                case 10: cos256 = -181; sin256 = -181; break;
                case 11: cos256 = -98; sin256 = -237; break;
                case 12: cos256 = 0; sin256 = -256; break;
                case 13: cos256 = 98; sin256 = -237; break;
                case 14: cos256 = 181; sin256 = -181; break;
                default: cos256 = 237; sin256 = -98; break;
            }
        }

        /// <summary>Performs case-insensitive ASCII equality comparison between a string and a literal.</summary>
        /// <param name="a">Candidate string.</param>
        /// <param name="literalLower">Lowercase ASCII literal.</param>
        /// <returns>True when equal ignoring ASCII case.</returns>
        private static bool EqualsIgnoreCase(string a, string literalLower)
        {
            if (a.Length != literalLower.Length)
            {
                return false;
            }
            for (int i = 0; i < a.Length; i++)
            {
                char ch = a[i];
                if (ch >= 'A' && ch <= 'Z')
                {
                    ch = (char)(ch + 32);
                }
                if (ch != literalLower[i])
                {
                    return false;
                }
            }
            return true;
        }

        /// <summary>Performs case-insensitive ASCII equality comparison between a byte span and a lowercase literal.</summary>
        /// <param name="a">Candidate ASCII bytes.</param>
        /// <param name="literalLower">Lowercase ASCII literal.</param>
        /// <returns>True when equal ignoring ASCII case.</returns>
        private static bool EqualsIgnoreCase(ReadOnlySpan<byte> a, string literalLower)
        {
            if (a.Length != literalLower.Length)
            {
                return false;
            }
            for (int i = 0; i < a.Length; i++)
            {
                byte ch = a[i];
                if (ch >= (byte)'A' && ch <= (byte)'Z')
                {
                    ch = (byte)(ch + 32);
                }
                if (ch != (byte)literalLower[i])
                {
                    return false;
                }
            }
            return true;
        }
    }
}
