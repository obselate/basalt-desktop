using System;

namespace Basalt.Desktop.Sdk
{
    /// <summary>Zero-allocation integer fixed-point renderer for the procedural columnar basalt ("Fissure") desktop wallpaper.</summary>
    public static unsafe class BasaltDesktopWallpaper
    {
        /// <summary>Normalized sky and atmospheric gradient palette for one wallpaper theme.</summary>
        private readonly struct WallpaperPalette
        {
            /// <summary>Top sky color (packed RGB).</summary>
            public readonly uint Sky0;

            /// <summary>Upper-mid sky color (packed RGB).</summary>
            public readonly uint Sky1;

            /// <summary>Lower-mid horizon sky color (packed RGB).</summary>
            public readonly uint Sky2;

            /// <summary>Horizon base sky color (packed RGB).</summary>
            public readonly uint Sky3;

            /// <summary>Sun halo glow RGB color.</summary>
            public readonly uint HaloRgb;

            /// <summary>Peak halo opacity in 0..255.</summary>
            public readonly uint HaloAlpha;

            /// <summary>Sun disc RGB color.</summary>
            public readonly uint SunRgb;

            /// <summary>Distant ridge 0 top RGB color.</summary>
            public readonly uint Ridge0Top;

            /// <summary>Distant ridge 0 bottom RGB color.</summary>
            public readonly uint Ridge0Bot;

            /// <summary>Distant ridge 1 top RGB color.</summary>
            public readonly uint Ridge1Top;

            /// <summary>Distant ridge 1 bottom RGB color.</summary>
            public readonly uint Ridge1Bot;

            /// <summary>Distant ridge 2 top RGB color.</summary>
            public readonly uint Ridge2Top;

            /// <summary>Distant ridge 2 bottom RGB color.</summary>
            public readonly uint Ridge2Bot;

            /// <summary>Back atmospheric mist band RGB color.</summary>
            public readonly uint Mist0Rgb;

            /// <summary>Front atmospheric mist band RGB color.</summary>
            public readonly uint Mist1Rgb;

            /// <summary>Columnar basalt rim highlight RGB color.</summary>
            public readonly uint RimRgb;

            /// <summary>Columnar basalt rim highlight opacity in 0..255.</summary>
            public readonly uint RimAlpha;

            /// <summary>Base red channel scale for cliff tiers (`0..255`).</summary>
            public readonly int CliffR;

            /// <summary>Base green channel scale for cliff tiers (`0..255`).</summary>
            public readonly int CliffG;

            /// <summary>Base blue channel scale for cliff tiers (`0..255`).</summary>
            public readonly int CliffB;

            /// <summary>Initializes a new wallpaper theme palette.</summary>
            /// <param name="sky0">Top sky RGB.</param>
            /// <param name="sky1">Upper-mid sky RGB.</param>
            /// <param name="sky2">Lower-mid sky RGB.</param>
            /// <param name="sky3">Horizon base sky RGB.</param>
            /// <param name="haloRgb">Sun halo RGB.</param>
            /// <param name="haloAlpha">Sun halo alpha.</param>
            /// <param name="sunRgb">Sun disc RGB.</param>
            /// <param name="ridge0Top">Ridge 0 top RGB.</param>
            /// <param name="ridge0Bot">Ridge 0 bottom RGB.</param>
            /// <param name="ridge1Top">Ridge 1 top RGB.</param>
            /// <param name="ridge1Bot">Ridge 1 bottom RGB.</param>
            /// <param name="ridge2Top">Ridge 2 top RGB.</param>
            /// <param name="ridge2Bot">Ridge 2 bottom RGB.</param>
            /// <param name="mist0Rgb">Back mist RGB.</param>
            /// <param name="mist1Rgb">Front mist RGB.</param>
            /// <param name="rimRgb">Cap rim highlight RGB.</param>
            /// <param name="rimAlpha">Cap rim alpha.</param>
            /// <param name="cliffR">Base cliff red tone.</param>
            /// <param name="cliffG">Base cliff green tone.</param>
            /// <param name="cliffB">Base cliff blue tone.</param>
            public WallpaperPalette(
                uint sky0,
                uint sky1,
                uint sky2,
                uint sky3,
                uint haloRgb,
                uint haloAlpha,
                uint sunRgb,
                uint ridge0Top,
                uint ridge0Bot,
                uint ridge1Top,
                uint ridge1Bot,
                uint ridge2Top,
                uint ridge2Bot,
                uint mist0Rgb,
                uint mist1Rgb,
                uint rimRgb,
                uint rimAlpha,
                int cliffR,
                int cliffG,
                int cliffB)
            {
                Sky0 = sky0;
                Sky1 = sky1;
                Sky2 = sky2;
                Sky3 = sky3;
                HaloRgb = haloRgb;
                HaloAlpha = haloAlpha;
                SunRgb = sunRgb;
                Ridge0Top = ridge0Top;
                Ridge0Bot = ridge0Bot;
                Ridge1Top = ridge1Top;
                Ridge1Bot = ridge1Bot;
                Ridge2Top = ridge2Top;
                Ridge2Bot = ridge2Bot;
                Mist0Rgb = mist0Rgb;
                Mist1Rgb = mist1Rgb;
                RimRgb = rimRgb;
                RimAlpha = rimAlpha;
                CliffR = cliffR;
                CliffG = cliffG;
                CliffB = cliffB;
            }
        }

        /// <summary>Renders the procedural Fissure columnar basalt wallpaper into a tightly packed BGRA8888 managed array.</summary>
        /// <param name="pixels">Destination pixel array of at least <c>width * height</c> entries.</param>
        /// <param name="width">Image width in pixels.</param>
        /// <param name="height">Image height in pixels.</param>
        /// <param name="themeId">Active theme preset identifier (`VulkanCapsuleProtocol.CompTheme*`).</param>
        public static void Render(uint[] pixels, uint width, uint height, uint themeId)
        {
            if (pixels == null || width == 0U || height == 0U)
            {
                return;
            }
            if ((ulong)pixels.Length < ((ulong)width * (ulong)height))
            {
                return;
            }
            fixed (uint* ptr = pixels)
            {
                RenderCore((byte*)ptr, width, height, width * 4U, themeId);
            }
        }

        /// <summary>Renders the procedural Fissure columnar basalt wallpaper directly into a mapped BGRA8888 VMO surface without allocating.</summary>
        /// <param name="pixelAddress">Mapped writable virtual base address of the BGRA8888 destination surface.</param>
        /// <param name="width">Image width in pixels.</param>
        /// <param name="height">Image height in pixels.</param>
        /// <param name="strideBytes">Row stride in bytes (must be at least <c>width * 4</c>).</param>
        /// <param name="themeId">Active theme preset identifier (`VulkanCapsuleProtocol.CompTheme*`).</param>
        public static void Render(ulong pixelAddress, uint width, uint height, uint strideBytes, uint themeId)
        {
            if (pixelAddress == 0UL || width == 0U || height == 0U || strideBytes < (width * 4U))
            {
                return;
            }
            RenderCore((byte*)pixelAddress, width, height, strideBytes, themeId);
        }

        /// <summary>Uniform aspect-preserving cover transform mapping the 1920x1080 reference canvas onto an arbitrary display.</summary>
        private readonly struct CoverTransform
        {
            /// <summary>Numerator of the uniform fixed-point scale ratio.</summary>
            public readonly long ScaleNum;

            /// <summary>Denominator of the uniform fixed-point scale ratio.</summary>
            public readonly long ScaleDen;

            /// <summary>Horizontal pixel offset centering the scaled reference canvas inside the display.</summary>
            public readonly int OffX;

            /// <summary>Vertical pixel offset centering the scaled reference canvas inside the display.</summary>
            public readonly int OffY;

            /// <summary>Computes a centered cover transform that fills <paramref name="w"/> by <paramref name="h"/> without stretching.</summary>
            /// <param name="w">Target surface width in pixels.</param>
            /// <param name="h">Target surface height in pixels.</param>
            public CoverTransform(int w, int h)
            {
                if ((long)w * 1080L < (long)h * 1920L)
                {
                    ScaleNum = h;
                    ScaleDen = 1080L;
                    long virtW = (1920L * ScaleNum) / ScaleDen;
                    OffX = (int)(((long)w - virtW) / 2L);
                    OffY = 0;
                }
                else
                {
                    ScaleNum = w;
                    ScaleDen = 1920L;
                    long virtH = (1080L * ScaleNum) / ScaleDen;
                    OffX = 0;
                    OffY = (int)(((long)h - virtH) / 2L);
                }
            }

            /// <summary>Projects a reference X coordinate into target pixel space.</summary>
            /// <param name="xRef">X coordinate in 1920-unit reference space.</param>
            /// <returns>Projected X pixel coordinate.</returns>
            public int MapX(int xRef) => OffX + (int)(((long)xRef * ScaleNum) / ScaleDen);

            /// <summary>Projects a reference Y coordinate into target pixel space.</summary>
            /// <param name="yRef">Y coordinate in 1080-unit reference space.</param>
            /// <returns>Projected Y pixel coordinate.</returns>
            public int MapY(int yRef) => OffY + (int)(((long)yRef * ScaleNum) / ScaleDen);

            /// <summary>Scales a reference length uniformly into target pixel units.</summary>
            /// <param name="dRef">Distance or radius in reference pixels.</param>
            /// <returns>Uniformly scaled pixel length.</returns>
            public int MapSize(int dRef) => (int)(((long)dRef * ScaleNum) / ScaleDen);

            /// <summary>Maps a target pixel X coordinate back into 1920-unit reference space.</summary>
            /// <param name="x">Target pixel X coordinate.</param>
            /// <returns>Corresponding reference X coordinate.</returns>
            public int UnmapX(int x) => (int)((((long)x - OffX) * ScaleDen) / ScaleNum);

            /// <summary>Maps a target pixel Y coordinate back into 1080-unit reference space.</summary>
            /// <param name="y">Target pixel Y coordinate.</param>
            /// <returns>Corresponding reference Y coordinate.</returns>
            public int UnmapY(int y) => (int)((((long)y - OffY) * ScaleDen) / ScaleNum);
        }

        /// <summary>Executes the layered integer fixed-point Fissure wallpaper pass sequence.</summary>
        /// <param name="dst">Destination BGRA8888 surface pointer.</param>
        /// <param name="width">Image width in pixels.</param>
        /// <param name="height">Image height in pixels.</param>
        /// <param name="strideBytes">Row stride in bytes.</param>
        /// <param name="themeId">Theme preset identifier.</param>
        private static void RenderCore(byte* dst, uint width, uint height, uint strideBytes, uint themeId)
        {
            WallpaperPalette pal = SelectPalette(themeId);
            int w = (int)width;
            int h = (int)height;
            CoverTransform xf = new CoverTransform(w, h);
            uint seed = 741U;

            DrawSkyAndSun(dst, w, h, strideBytes, xf, pal);

            DrawRidgeLayer(dst, w, h, strideBytes, xf, ref seed, 0, 29, 415, 665, pal.Ridge0Top, pal.Ridge0Bot);
            DrawRidgeLayer(dst, w, h, strideBytes, xf, ref seed, 1, 31, 454, 730, pal.Ridge1Top, pal.Ridge1Bot);
            DrawRidgeLayer(dst, w, h, strideBytes, xf, ref seed, 2, 18, 445, 770, pal.Ridge2Top, pal.Ridge2Bot);

            DrawCliffBand(dst, w, h, strideBytes, xf, ref seed, -10, 1920, 22, 0, 34, ScaleRgb(pal.CliffR, pal.CliffG, pal.CliffB, 94, 102, 118), 155, pal.RimRgb, pal.RimAlpha);
            BlendMistBand(dst, w, h, strideBytes, xf, 342, 819, pal.Mist0Rgb, 195);

            DrawCliffBand(dst, w, h, strideBytes, xf, ref seed, -17, 1920, 42, 1, 50, ScaleRgb(pal.CliffR, pal.CliffG, pal.CliffB, 61, 73, 91), 165, pal.RimRgb, pal.RimAlpha);
            BlendMistBand(dst, w, h, strideBytes, xf, 420, 910, pal.Mist1Rgb, 160);

            DrawCliffBand(dst, w, h, strideBytes, xf, ref seed, 647, 1924, 74, 2, 74, ScaleRgb(pal.CliffR, pal.CliffG, pal.CliffB, 40, 53, 72), 215, pal.RimRgb, pal.RimAlpha);
            DrawCliffBand(dst, w, h, strideBytes, xf, ref seed, 1235, 1950, 96, 3, 84, ScaleRgb(pal.CliffR, pal.CliffG, pal.CliffB, 29, 40, 57), 192, pal.RimRgb, pal.RimAlpha);
            DrawCliffBand(dst, w, h, strideBytes, xf, ref seed, -53, 1026, 78, 4, 75, ScaleRgb(pal.CliffR, pal.CliffG, pal.CliffB, 35, 46, 62), 155, pal.RimRgb, pal.RimAlpha);
            DrawCliffBand(dst, w, h, strideBytes, xf, ref seed, -70, 900, 108, 5, 63, ScaleRgb(pal.CliffR, pal.CliffG, pal.CliffB, 21, 29, 43), 168, pal.RimRgb, pal.RimAlpha);

            ApplyFilmGrain(dst, w, h, strideBytes, ref seed);
        }

        /// <summary>Selects the atmospheric color palette matching <paramref name="themeId"/>.</summary>
        /// <param name="themeId">Theme preset identifier.</param>
        /// <returns>Matching <see cref="WallpaperPalette"/>.</returns>
        private static WallpaperPalette SelectPalette(uint themeId)
        {
            if (themeId == VulkanCapsuleProtocol.CompThemeMidnightIndigo)
            {
                return new WallpaperPalette(
                    sky0: 0x0A0D20U,
                    sky1: 0x1A173EU,
                    sky2: 0x342B5EU,
                    sky3: 0x4C3B6EU,
                    haloRgb: 0xA88BFFU,
                    haloAlpha: 118U,
                    sunRgb: 0xE6DDFFU,
                    ridge0Top: 0x26204AU,
                    ridge0Bot: 0x463970U,
                    ridge1Top: 0x1E193DU,
                    ridge1Bot: 0x3A2F62U,
                    ridge2Top: 0x15132EU,
                    ridge2Bot: 0x2B2552U,
                    mist0Rgb: 0x362C63U,
                    mist1Rgb: 0x241F48U,
                    rimRgb: 0xC4B5FDU,
                    rimAlpha: 56U,
                    cliffR: 135,
                    cliffG: 140,
                    cliffB: 215);
            }
            if (themeId == VulkanCapsuleProtocol.CompThemeGraphiteLight)
            {
                return new WallpaperPalette(
                    sky0: 0x62778EU,
                    sky1: 0xB6B4B4U,
                    sky2: 0xF6D2B4U,
                    sky3: 0xF7E5CDU,
                    haloRgb: 0xFFE2BCU,
                    haloAlpha: 204U,
                    sunRgb: 0xFFF1D6U,
                    ridge0Top: 0xA29091U,
                    ridge0Bot: 0xF1C6A9U,
                    ridge1Top: 0x817F89U,
                    ridge1Bot: 0xE4BDA8U,
                    ridge2Top: 0x59667BU,
                    ridge2Bot: 0xF2D4B9U,
                    mist0Rgb: 0xEBC3ABU,
                    mist1Rgb: 0xDDBAA9U,
                    rimRgb: 0xFBE3C6U,
                    rimAlpha: 84U,
                    cliffR: 256,
                    cliffG: 256,
                    cliffB: 256);
            }
            return new WallpaperPalette(
                sky0: 0x141B26U,
                sky1: 0x263140U,
                sky2: 0x484245U,
                sky3: 0x684B3EU,
                haloRgb: 0xD97736U,
                haloAlpha: 112U,
                sunRgb: 0xF5CBA7U,
                ridge0Top: 0x3A3742U,
                ridge0Bot: 0x6C4E42U,
                ridge1Top: 0x2E303CU,
                ridge1Bot: 0x55403AU,
                ridge2Top: 0x222936U,
                ridge2Bot: 0x443939U,
                mist0Rgb: 0x5A433AU,
                mist1Rgb: 0x36343EU,
                rimRgb: 0xE8A87CU,
                rimAlpha: 64U,
                cliffR: 165,
                cliffG: 170,
                cliffB: 185);
        }

        /// <summary>Draws the four-stop vertical sky gradient, radial sun halo, and anti-aliased sun disc.</summary>
        /// <param name="dst">Destination surface pointer.</param>
        /// <param name="w">Width in pixels.</param>
        /// <param name="h">Height in pixels.</param>
        /// <param name="strideBytes">Row stride in bytes.</param>
        /// <param name="xf">Uniform aspect-preserving cover transform.</param>
        /// <param name="pal">Active theme palette.</param>
        private static void DrawSkyAndSun(byte* dst, int w, int h, uint strideBytes, CoverTransform xf, WallpaperPalette pal)
        {
            int sunX = xf.MapX(687);
            int sunY = xf.MapY(396);
            int sunR = xf.MapSize(86);
            if (sunR < 4)
            {
                sunR = 4;
            }
            int haloOuter = xf.MapSize(845);
            if (haloOuter < sunR + 4)
            {
                haloOuter = sunR + 4;
            }
            long sunR256 = (long)sunR * 256L;
            long haloMaxSq = (long)haloOuter * (long)haloOuter;
            uint hr = (pal.HaloRgb >> 16) & 0xFFU;
            uint hg = (pal.HaloRgb >> 8) & 0xFFU;
            uint hb = pal.HaloRgb & 0xFFU;
            uint sr = (pal.SunRgb >> 16) & 0xFFU;
            uint sg = (pal.SunRgb >> 8) & 0xFFU;
            uint sb = pal.SunRgb & 0xFFU;

            for (int y = 0; y < h; y++)
            {
                uint skyRgb = SampleSkyGradient(xf.UnmapY(y), 840, pal);
                uint baseR = (skyRgb >> 16) & 0xFFU;
                uint baseG = (skyRgb >> 8) & 0xFFU;
                uint baseB = skyRgb & 0xFFU;
                long dy = y - sunY;
                long dySq = dy * dy;
                uint* row = (uint*)(dst + ((ulong)y * strideBytes));

                for (int x = 0; x < w; x++)
                {
                    uint r = baseR;
                    uint g = baseG;
                    uint b = baseB;
                    long dx = x - sunX;
                    long distSq = (dx * dx) + dySq;
                    if (distSq < haloMaxSq)
                    {
                        long dist = IntSqrt(distSq);
                        uint t = (uint)(255L - ((dist * 255L) / haloOuter));
                        uint falloff = (t * t) / 255U;
                        uint ha = (pal.HaloAlpha * falloff) / 255U;
                        if (ha > 0U)
                        {
                            r = BlendChannel(r, hr, ha);
                            g = BlendChannel(g, hg, ha);
                            b = BlendChannel(b, hb, ha);
                        }
                        long dist256 = dist * 256L;
                        if (dist256 <= sunR256 + 512L)
                        {
                            long subDist = IntSqrt(distSq * 65536L);
                            long edge = (sunR256 + 128L) - subDist;
                            uint sa = edge >= 256L ? 255U : (edge <= 0L ? 0U : (uint)edge);
                            if (sa > 0U)
                            {
                                r = BlendChannel(r, sr, sa);
                                g = BlendChannel(g, sg, sa);
                                b = BlendChannel(b, sb, sa);
                            }
                        }
                    }
                    row[x] = 0xFF000000U | (r << 16) | (g << 8) | b;
                }
            }
        }

        /// <summary>Draws one distant mountain ridge layer using integer sine/cosine roughness and vertical gradient shading.</summary>
        /// <param name="dst">Destination surface pointer.</param>
        /// <param name="w">Width in pixels.</param>
        /// <param name="h">Height in pixels.</param>
        /// <param name="strideBytes">Row stride in bytes.</param>
        /// <param name="xf">Uniform aspect-preserving cover transform.</param>
        /// <param name="seed">Deterministic PRNG seed.</param>
        /// <param name="layerId">Ridge profile index (`0..2`).</param>
        /// <param name="rough1080">Vertical roughness amplitude in 1080p reference pixels.</param>
        /// <param name="gradTop1080">Gradient top Y in 1080p reference coordinates.</param>
        /// <param name="gradBot1080">Gradient bottom Y in 1080p reference coordinates.</param>
        /// <param name="topRgb">Top ridge RGB color.</param>
        /// <param name="botRgb">Bottom ridge RGB color.</param>
        private static void DrawRidgeLayer(
            byte* dst,
            int w,
            int h,
            uint strideBytes,
            CoverTransform xf,
            ref uint seed,
            int layerId,
            int rough1080,
            int gradTop1080,
            int gradBot1080,
            uint topRgb,
            uint botRgb)
        {
            int gTop = xf.MapY(gradTop1080);
            int gBot = xf.MapY(gradBot1080);
            int gSpan = gBot > gTop ? (gBot - gTop) : 1;

            for (int x = 0; x < w; x++)
            {
                int xr = xf.UnmapX(x);
                if (xr < 0)
                {
                    xr = 0;
                }
                else if (xr > 1920)
                {
                    xr = 1920;
                }
                int baseY1080 = SampleRidgeProfile(layerId, xr);
                int s1 = SinLookup((xr * 16) / 628);
                int s2 = CosLookup((xr * 45) / 628);
                int s3 = SinLookup((xr * 123) / 628);
                int jitter = (int)(NextRand256(ref seed) & 31U) - 16;
                int offset = (rough1080 * ((s1 * 24) + (s2 * 14) + (s3 * 7) + (jitter * 2))) / 25600;
                int topY = xf.MapY(baseY1080 + offset);
                if (topY < 0)
                {
                    topY = 0;
                }
                if (topY >= h)
                {
                    continue;
                }
                for (int y = topY; y < h; y++)
                {
                    uint rgb = LerpRgbClamped(topRgb, botRgb, y - gTop, gSpan);
                    uint* px = (uint*)(dst + ((ulong)y * strideBytes) + ((ulong)x * 4UL));
                    *px = 0xFF000000U | rgb;
                }
            }
        }

        /// <summary>Draws one depth band of angled-cap vertical columnar basalt cliffs with sunlit and shadowed faces.</summary>
        /// <param name="dst">Destination surface pointer.</param>
        /// <param name="w">Width in pixels.</param>
        /// <param name="h">Height in pixels.</param>
        /// <param name="strideBytes">Row stride in bytes.</param>
        /// <param name="xf">Uniform aspect-preserving cover transform.</param>
        /// <param name="seed">Deterministic PRNG seed.</param>
        /// <param name="x0Ref">Start X in 1920-unit reference space.</param>
        /// <param name="x1Ref">End X in 1920-unit reference space.</param>
        /// <param name="colWidthRef">Nominal column width in 1920-unit reference space.</param>
        /// <param name="bandId">Cliff height profile index (`0..5`).</param>
        /// <param name="spreadRef">Vertical top spread in 1080-unit reference space.</param>
        /// <param name="baseRgb">Base cliff RGB color.</param>
        /// <param name="capScalePct">Cap brightness multiplier in percent.</param>
        /// <param name="rimRgb">Sunlit cap edge highlight RGB color.</param>
        /// <param name="rimAlpha">Cap edge highlight opacity in 0..255.</param>
        private static void DrawCliffBand(
            byte* dst,
            int w,
            int h,
            uint strideBytes,
            CoverTransform xf,
            ref uint seed,
            int x0Ref,
            int x1Ref,
            int colWidthRef,
            int bandId,
            int spreadRef,
            uint baseRgb,
            int capScalePct,
            uint rimRgb,
            uint rimAlpha)
        {
            int cr = (int)((baseRgb >> 16) & 0xFFU);
            int cg = (int)((baseRgb >> 8) & 0xFFU);
            int cb = (int)(baseRgb & 0xFFU);
            uint rR = (rimRgb >> 16) & 0xFFU;
            uint rG = (rimRgb >> 8) & 0xFFU;
            uint rB = rimRgb & 0xFFU;
            int yBot = xf.MapY(1080);

            int xRef = x0Ref;
            while (xRef < x1Ref)
            {
                int bRef = (colWidthRef * (54 + (int)((NextRand256(ref seed) * 88U) / 256U))) / 100;
                if (bRef < 6)
                {
                    bRef = 6;
                }
                int yRef = SampleCliffProfile(bandId, xRef + (bRef / 2)) + (int)((NextRand256(ref seed) * (uint)spreadRef) / 256U);
                int rRef = (bRef * (29 + (int)((NextRand256(ref seed) * 33U) / 256U))) / 100;
                if (rRef < 2)
                {
                    rRef = 2;
                }
                int zRef = bRef / 8;
                int vPct = 70 + (int)((NextRand256(ref seed) * 60U) / 256U);
                int leftMul = (110 + (int)((NextRand256(ref seed) * 65U) / 256U)) * vPct / 100;
                int rightMul = (55 + (int)((NextRand256(ref seed) * 25U) / 256U)) * vPct / 100;
                int capMul = (capScalePct * vPct) / 100;

                int xLeft = xf.MapX(xRef);
                int xMid = xf.MapX(xRef + rRef);
                int xRight = xf.MapX(xRef + bRef + 1);
                int colStart = xLeft < 0 ? 0 : xLeft;
                int colEnd = xRight > w ? w : xRight;
                if (colStart >= colEnd)
                {
                    xRef += bRef;
                    continue;
                }

                int yA = xf.MapY(yRef);
                int yMid = xf.MapY(yRef + zRef);
                int yEnd = xf.MapY(yRef - (zRef / 5));
                int yPeak = xf.MapY(yRef - ((zRef * 15) / 10));

                uint leftTop = ScaleColorPct(cr, cg, cb, leftMul);
                uint leftMid = ScaleColorPct(cr, cg, cb, (leftMul * 72) / 100);
                uint leftBot = ScaleColorPct(cr, cg, cb, 42);
                uint rightTop = ScaleColorPct(cr, cg, cb, rightMul);
                uint rightMid = ScaleColorPct(cr, cg, cb, (rightMul * 72) / 100);
                uint rightBot = ScaleColorPct(cr, cg, cb, 38);
                uint capCol = ScaleColorPct(cr, cg, cb, capMul);

                for (int x = colStart; x < colEnd; x++)
                {
                    bool isLeft = x <= xMid;
                    int edgeY;
                    int capTopY;
                    int capSpan = xRight > xLeft ? (xRight - xLeft) : 1;
                    int cxRel = x - xLeft;
                    int halfSpan = capSpan / 2;
                    if (halfSpan < 1)
                    {
                        halfSpan = 1;
                    }
                    if (cxRel < halfSpan)
                    {
                        capTopY = yA + (((yPeak - yA) * cxRel) / halfSpan);
                    }
                    else
                    {
                        capTopY = yPeak + (((yEnd - yPeak) * (cxRel - halfSpan)) / halfSpan);
                    }
                    if (isLeft)
                    {
                        int segW = xMid > xLeft ? (xMid - xLeft) : 1;
                        edgeY = yA + (((yMid - yA) * (x - xLeft)) / segW);
                    }
                    else
                    {
                        int segW = xRight > xMid ? (xRight - xMid) : 1;
                        edgeY = yMid + (((yEnd - yMid) * (x - xMid)) / segW);
                    }

                    int cStart = capTopY < 0 ? 0 : capTopY;
                    int cEnd = edgeY > h ? h : edgeY;
                    for (int y = cStart; y < cEnd; y++)
                    {
                        uint* px = (uint*)(dst + ((ulong)y * strideBytes) + ((ulong)x * 4UL));
                        *px = 0xFF000000U | capCol;
                    }

                    int fStart = edgeY < 0 ? 0 : edgeY;
                    int fSpan = yBot > edgeY ? (yBot - edgeY) : 1;
                    int halfFace = fSpan / 2 > 0 ? fSpan / 2 : 1;
                    int botHalf = fSpan - halfFace > 0 ? fSpan - halfFace : 1;
                    int streak = (((x * 37) + (bandId * 17)) & 15) == 0 ? -8 : ((((x * 23) + (yRef * 7)) & 31) == 0 ? 6 : 0);
                    uint cTop = isLeft ? leftTop : rightTop;
                    uint cMid = isLeft ? leftMid : rightMid;
                    uint cBot = isLeft ? leftBot : rightBot;
                    for (int y = fStart; y < h; y++)
                    {
                        int rel = y - edgeY;
                        uint rgb = rel < halfFace
                            ? LerpRgbClamped(cTop, cMid, rel, halfFace)
                            : LerpRgbClamped(cMid, cBot, rel - halfFace, botHalf);
                        if (streak != 0 && y > edgeY + 2)
                        {
                            rgb = AdjustBrightness(rgb, streak);
                        }
                        if (isLeft && y == edgeY && rimAlpha > 0U)
                        {
                            uint rr = BlendChannel((rgb >> 16) & 0xFFU, rR, rimAlpha);
                            uint rg = BlendChannel((rgb >> 8) & 0xFFU, rG, rimAlpha);
                            uint rb = BlendChannel(rgb & 0xFFU, rB, rimAlpha);
                            rgb = (rr << 16) | (rg << 8) | rb;
                        }
                        uint* px = (uint*)(dst + ((ulong)y * strideBytes) + ((ulong)x * 4UL));
                        *px = 0xFF000000U | rgb;
                    }
                }
                xRef += bRef;
            }
        }

        /// <summary>Alpha-blends a vertical atmospheric mist gradient band between cliff layers.</summary>
        /// <param name="dst">Destination surface pointer.</param>
        /// <param name="w">Width in pixels.</param>
        /// <param name="h">Height in pixels.</param>
        /// <param name="strideBytes">Row stride in bytes.</param>
        /// <param name="xf">Uniform aspect-preserving cover transform.</param>
        /// <param name="y0Ref">Mist start Y in 1080-unit reference space.</param>
        /// <param name="y1Ref">Mist peak Y in 1080-unit reference space.</param>
        /// <param name="mistRgb">Mist RGB color.</param>
        /// <param name="maxAlpha">Peak mist opacity at the bottom of the band.</param>
        private static void BlendMistBand(byte* dst, int w, int h, uint strideBytes, CoverTransform xf, int y0Ref, int y1Ref, uint mistRgb, int maxAlpha)
        {
            int y0 = xf.MapY(y0Ref);
            int y1 = xf.MapY(y1Ref);
            if (y1 <= y0)
            {
                return;
            }
            int startY = y0 < 0 ? 0 : y0;
            if (startY >= h)
            {
                return;
            }
            uint mr = (mistRgb >> 16) & 0xFFU;
            uint mg = (mistRgb >> 8) & 0xFFU;
            uint mb = mistRgb & 0xFFU;
            int span = y1 - y0;
            for (int y = startY; y < h; y++)
            {
                int aInt = y >= y1 ? maxAlpha : ((maxAlpha * (y - y0)) / span);
                if (aInt <= 0)
                {
                    continue;
                }
                uint a = (uint)aInt;
                uint* row = (uint*)(dst + ((ulong)y * strideBytes));
                for (int x = 0; x < w; x++)
                {
                    uint p = row[x];
                    uint rr = BlendChannel((p >> 16) & 0xFFU, mr, a);
                    uint rg = BlendChannel((p >> 8) & 0xFFU, mg, a);
                    uint rb = BlendChannel(p & 0xFFU, mb, a);
                    row[x] = 0xFF000000U | (rr << 16) | (rg << 8) | rb;
                }
            }
        }

        /// <summary>Applies subtle deterministic film grain across the finished wallpaper.</summary>
        /// <param name="dst">Destination surface pointer.</param>
        /// <param name="w">Width in pixels.</param>
        /// <param name="h">Height in pixels.</param>
        /// <param name="strideBytes">Row stride in bytes.</param>
        /// <param name="seed">Deterministic PRNG seed.</param>
        private static void ApplyFilmGrain(byte* dst, int w, int h, uint strideBytes, ref uint seed)
        {
            for (int y = 0; y < h; y++)
            {
                uint* row = (uint*)(dst + ((ulong)y * strideBytes));
                for (int x = 0; x < w; x++)
                {
                    int n = (int)(NextRand256(ref seed) & 7U) + (int)(NextRand256(ref seed) & 7U) - 7;
                    int delta = n / 2;
                    row[x] = 0xFF000000U | AdjustBrightness(row[x], delta);
                }
            }
        }

        /// <summary>Samples the four-stop sky gradient at row <paramref name="y"/>.</summary>
        /// <param name="y">Row index.</param>
        /// <param name="skyEnd">Bottom Y index of the sky gradient.</param>
        /// <param name="pal">Active theme palette.</param>
        /// <returns>Interpolated RGB color.</returns>
        private static uint SampleSkyGradient(int y, int skyEnd, WallpaperPalette pal)
        {
            if (y >= skyEnd)
            {
                return pal.Sky3;
            }
            int seg = skyEnd / 3;
            if (seg < 1)
            {
                seg = 1;
            }
            if (y < seg)
            {
                return LerpRgbClamped(pal.Sky0, pal.Sky1, y, seg);
            }
            if (y < seg * 2)
            {
                return LerpRgbClamped(pal.Sky1, pal.Sky2, y - seg, seg);
            }
            return LerpRgbClamped(pal.Sky2, pal.Sky3, y - (seg * 2), skyEnd - (seg * 2) > 0 ? skyEnd - (seg * 2) : 1);
        }

        /// <summary>Samples the piecewise-linear height profile for distant ridge <paramref name="layerId"/>.</summary>
        /// <param name="layerId">Ridge index (`0..2`).</param>
        /// <param name="xRef">X position in 1920-unit reference space.</param>
        /// <returns>Ridge Y height in 1080-unit reference space.</returns>
        private static int SampleRidgeProfile(int layerId, int xRef)
        {
            if (layerId == 0)
            {
                if (xRef < 381) { return 373 + (((512 - 373) * xRef) / 381); }
                if (xRef < 695) { return 512 + (((550 - 512) * (xRef - 381)) / 314); }
                if (xRef < 1009) { return 550 + (((447 - 550) * (xRef - 695)) / 314); }
                if (xRef < 1322) { return 447 + (((382 - 447) * (xRef - 1009)) / 313); }
                return 382 + (((260 - 382) * (xRef - 1322)) / 598);
            }
            if (layerId == 1)
            {
                if (xRef < 325) { return 465 + (((500 - 465) * xRef) / 325); }
                if (xRef < 811) { return 500 + (((622 - 500) * (xRef - 325)) / 486); }
                if (xRef < 1140) { return 622 + (((517 - 622) * (xRef - 811)) / 329); }
                if (xRef < 1372) { return 517 + (((430 - 517) * (xRef - 1140)) / 232); }
                return 430 + (((190 - 430) * (xRef - 1372)) / 548);
            }
            if (xRef < 489) { return 425 + (((603 - 425) * xRef) / 489); }
            if (xRef < 854) { return 603 + (((665 - 603) * (xRef - 489)) / 365); }
            if (xRef < 1410) { return 665 + (((513 - 665) * (xRef - 854)) / 556); }
            return 513 + (((423 - 513) * (xRef - 1410)) / 510);
        }

        /// <summary>Samples the vertical canyon elevation profile for basalt cliff band <paramref name="bandId"/>.</summary>
        /// <param name="bandId">Cliff tier index (`0..5`).</param>
        /// <param name="xRef">X position in 1920-unit reference space.</param>
        /// <returns>Baseline Y height in 1080-unit reference space.</returns>
        private static int SampleCliffProfile(int bandId, int xRef)
        {
            switch (bandId)
            {
                case 0:
                    return (xRef < 920
                        ? 423 + ((xRef * 317) / 1000)
                        : 699 - (((xRef - 920) * 55) / 100)) + ((24 * SinLookup((xRef * 9) / 628)) / 256);
                case 1:
                    return (xRef < 835
                        ? 568 + ((xRef * 282) / 1000)
                        : 811 - (((xRef - 835) * 646) / 1000)) + ((30 * CosLookup((xRef * 9) / 628)) / 256);
                case 2:
                    return 995 - (((xRef - 640) * 62) / 100) + ((45 * CosLookup((xRef * 6) / 628)) / 256);
                case 3:
                    return 932 - (((xRef - 1230) * 71) / 100) + ((56 * SinLookup((xRef * 8) / 628)) / 256);
                case 4:
                    return 623 + ((xRef * 448) / 1000) + ((32 * SinLookup((xRef * 7) / 628)) / 256);
                default:
                    return 827 + ((xRef * 37) / 100) + ((26 * CosLookup((xRef * 10) / 628)) / 256);
            }
        }

        /// <summary>Scales a reference cliff RGB triplet by theme cliff tint multipliers (`0..256`).</summary>
        /// <param name="tr">Theme red multiplier.</param>
        /// <param name="tg">Theme green multiplier.</param>
        /// <param name="tb">Theme blue multiplier.</param>
        /// <param name="r">Reference red channel.</param>
        /// <param name="g">Reference green channel.</param>
        /// <param name="b">Reference blue channel.</param>
        /// <returns>Packed tinted RGB color.</returns>
        private static uint ScaleRgb(int tr, int tg, int tb, int r, int g, int b)
        {
            uint rr = (uint)ClampByte((r * tr) / 256);
            uint rg = (uint)ClampByte((g * tg) / 256);
            uint rb = (uint)ClampByte((b * tb) / 256);
            return (rr << 16) | (rg << 8) | rb;
        }

        /// <summary>Scales an RGB triplet by a percentage multiplier and clamps each channel to `0..255`.</summary>
        /// <param name="r">Base red channel.</param>
        /// <param name="g">Base green channel.</param>
        /// <param name="b">Base blue channel.</param>
        /// <param name="pct">Percentage multiplier (`100` leaves color unchanged).</param>
        /// <returns>Packed scaled RGB color.</returns>
        private static uint ScaleColorPct(int r, int g, int b, int pct)
        {
            uint rr = (uint)ClampByte((r * pct) / 100);
            uint rg = (uint)ClampByte((g * pct) / 100);
            uint rb = (uint)ClampByte((b * pct) / 100);
            return (rr << 16) | (rg << 8) | rb;
        }

        /// <summary>Linearly interpolates two packed RGB colors with clamped progress <paramref name="num"/>/<paramref name="den"/>.</summary>
        /// <param name="a">Start RGB color.</param>
        /// <param name="b">End RGB color.</param>
        /// <param name="num">Numerator.</param>
        /// <param name="den">Positive denominator.</param>
        /// <returns>Interpolated RGB color.</returns>
        private static uint LerpRgbClamped(uint a, uint b, int num, int den)
        {
            if (num <= 0 || den <= 0)
            {
                return a;
            }
            if (num >= den)
            {
                return b;
            }
            uint inv = (uint)(den - num);
            uint uNum = (uint)num;
            uint uDen = (uint)den;
            uint r = ((((a >> 16) & 0xFFU) * inv) + (((b >> 16) & 0xFFU) * uNum)) / uDen;
            uint g = ((((a >> 8) & 0xFFU) * inv) + (((b >> 8) & 0xFFU) * uNum)) / uDen;
            uint bl = (((a & 0xFFU) * inv) + ((b & 0xFFU) * uNum)) / uDen;
            return (r << 16) | (g << 8) | bl;
        }

        /// <summary>Adds a signed brightness delta to each RGB channel and clamps to `0..255`.</summary>
        /// <param name="rgb">Packed RGB color.</param>
        /// <param name="delta">Signed adjustment per channel.</param>
        /// <returns>Adjusted RGB color.</returns>
        private static uint AdjustBrightness(uint rgb, int delta)
        {
            uint r = (uint)ClampByte((int)((rgb >> 16) & 0xFFU) + delta);
            uint g = (uint)ClampByte((int)((rgb >> 8) & 0xFFU) + delta);
            uint b = (uint)ClampByte((int)(rgb & 0xFFU) + delta);
            return (r << 16) | (g << 8) | b;
        }

        /// <summary>Blends a single 8-bit channel toward <paramref name="src"/> by <paramref name="alpha"/> (`0..255`).</summary>
        /// <param name="dst">Destination channel value.</param>
        /// <param name="src">Source channel value.</param>
        /// <param name="alpha">Source alpha weight (`0..255`).</param>
        /// <returns>Blended channel value.</returns>
        private static uint BlendChannel(uint dst, uint src, uint alpha)
            => ((dst * (255U - alpha)) + (src * alpha) + 127U) / 255U;

        /// <summary>Clamps an integer channel value to `0..255`.</summary>
        /// <param name="v">Candidate integer value.</param>
        /// <returns>Clamped byte value.</returns>
        private static int ClampByte(int v) => v < 0 ? 0 : (v > 255 ? 255 : v);

        /// <summary>Advances the deterministic LCG PRNG and returns an 8-bit pseudo-random sample.</summary>
        /// <param name="seed">Mutable PRNG state.</param>
        /// <returns>Value in `0..255`.</returns>
        private static uint NextRand256(ref uint seed)
        {
            seed = unchecked((seed * 1664525U) + 1013904223U);
            return (seed >> 16) & 0xFFU;
        }

        /// <summary>Computes a 256-scaled sine value across 64 phase steps without static array initialization.</summary>
        /// <param name="idx">Phase step index.</param>
        /// <returns>Sine value in `-256..256`.</returns>
        private static int SinLookup(int idx)
        {
            int s = idx & 63;
            int neg = 1;
            if (s >= 32)
            {
                neg = -1;
                s -= 32;
            }
            if (s > 16)
            {
                s = 32 - s;
            }
            int v;
            switch (s)
            {
                case 0: v = 0; break;
                case 1: v = 25; break;
                case 2: v = 50; break;
                case 3: v = 74; break;
                case 4: v = 98; break;
                case 5: v = 121; break;
                case 6: v = 142; break;
                case 7: v = 162; break;
                case 8: v = 181; break;
                case 9: v = 198; break;
                case 10: v = 213; break;
                case 11: v = 226; break;
                case 12: v = 237; break;
                case 13: v = 245; break;
                case 14: v = 251; break;
                case 15: v = 255; break;
                default: v = 256; break;
            }
            return neg * v;
        }

        /// <summary>Computes a 256-scaled cosine value across 64 phase steps.</summary>
        /// <param name="idx">Phase step index.</param>
        /// <returns>Cosine value in `-256..256`.</returns>
        private static int CosLookup(int idx) => SinLookup(idx + 16);

        /// <summary>Computes the integer floor square root of a non-negative 64-bit integer.</summary>
        /// <param name="n">Input non-negative integer.</param>
        /// <returns>Floor of sqrt(<paramref name="n"/>).</returns>
        private static long IntSqrt(long n)
        {
            if (n <= 0L)
            {
                return 0L;
            }
            long bit = n <= 0xFFFFFFFFL ? (1L << 30) : (1L << 62);
            while (bit > n)
            {
                bit >>= 2;
            }
            long res = 0L;
            long rem = n;
            while (bit != 0L)
            {
                if (rem >= res + bit)
                {
                    rem -= res + bit;
                    res = (res >> 1) + bit;
                }
                else
                {
                    res >>= 1;
                }
                bit >>= 2;
            }
            return res;
        }
    }
}
