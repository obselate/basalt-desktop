using System;

namespace Basalt.Desktop.Sdk
{
    /// <summary>Zero-GC multi-rectangle damage tracker maintaining bounded disjoint dirty lists for two double-buffered scanout targets.</summary>
    public sealed class BasaltDamageTracker
    {
        /// <summary>Maximum number of disjoint damage rectangles retained per scanout buffer before minimum-bloat coalescing.</summary>
        public const int MaxRectsPerBuffer = 8;

        /// <summary>Coalescing proximity margin in pixels for merging nearby or adjacent dirty rectangles.</summary>
        private const uint MergeMarginPx = 16U;

        /// <summary>Number of tracked scanout buffers.</summary>
        private const int BufferCount = 2;

        /// <summary>Total slots stored across both buffers (`BufferCount * MaxRectsPerBuffer`).</summary>
        private const int TotalSlots = BufferCount * MaxRectsPerBuffer;

        /// <summary>Per-buffer active damage rectangle count (`0..MaxRectsPerBuffer`).</summary>
        private readonly int[] _count = new int[BufferCount];

        /// <summary>Per-buffer full-screen dirty promotion flag.</summary>
        private readonly bool[] _fullScreen = new bool[BufferCount];

        /// <summary>Flat per-slot inclusive left X coordinates.</summary>
        private readonly uint[] _x0 = new uint[TotalSlots];

        /// <summary>Flat per-slot inclusive top Y coordinates.</summary>
        private readonly uint[] _y0 = new uint[TotalSlots];

        /// <summary>Flat per-slot exclusive right X coordinates.</summary>
        private readonly uint[] _x1 = new uint[TotalSlots];

        /// <summary>Flat per-slot exclusive bottom Y coordinates.</summary>
        private readonly uint[] _y1 = new uint[TotalSlots];

        /// <summary>Active surface width bound in pixels.</summary>
        private uint _width;

        /// <summary>Active surface height bound in pixels.</summary>
        private uint _height;

        /// <summary>Total pixel area (`width * height`) used for 75 percent full-screen promotion checks.</summary>
        private ulong _totalArea;

        /// <summary>Initializes an empty damage tracker.</summary>
        public BasaltDamageTracker()
        {
        }

        /// <summary>Clears all damage on both buffers and updates the clipping bounds.</summary>
        /// <param name="width">Surface width in pixels.</param>
        /// <param name="height">Surface height in pixels.</param>
        public void Reset(uint width, uint height)
        {
            _width = width;
            _height = height;
            _totalArea = (ulong)width * (ulong)height;
            ClearBuffer(0);
            ClearBuffer(1);
        }

        /// <summary>Marks the full surface dirty on both double-buffered scanout targets.</summary>
        public void MarkFullScreen()
        {
            if (_width == 0U || _height == 0U)
            {
                return;
            }
            for (int b = 0; b < BufferCount; b++)
            {
                PromoteToFullScreen(b);
            }
        }

        /// <summary>Clamps and records a dirty rectangle on both double-buffered scanout targets.</summary>
        /// <param name="inX0">Inclusive left X coordinate.</param>
        /// <param name="inY0">Inclusive top Y coordinate.</param>
        /// <param name="inX1">Exclusive right X coordinate.</param>
        /// <param name="inY1">Exclusive bottom Y coordinate.</param>
        public void MarkRect(uint inX0, uint inY0, uint inX1, uint inY1)
        {
            if (_width == 0U || _height == 0U)
            {
                return;
            }
            uint x0 = inX0;
            uint y0 = inY0;
            uint x1 = inX1 > _width ? _width : inX1;
            uint y1 = inY1 > _height ? _height : inY1;
            if (x0 >= x1 || y0 >= y1)
            {
                return;
            }
            for (int b = 0; b < BufferCount; b++)
            {
                AddRectToBuffer(b, x0, y0, x1, y1);
            }
        }

        /// <summary>Returns the count of active damage rectangles queued for <paramref name="bufferIdx"/>.</summary>
        /// <param name="bufferIdx">Zero-based scanout buffer index (`0` or `1`).</param>
        /// <returns>Active rectangle count (`0..MaxRectsPerBuffer`).</returns>
        public int GetRectCount(int bufferIdx)
        {
            if (bufferIdx < 0 || bufferIdx >= BufferCount)
            {
                return 0;
            }
            return _count[bufferIdx];
        }

        /// <summary>Returns true when <paramref name="bufferIdx"/> is promoted to a full-screen repaint.</summary>
        /// <param name="bufferIdx">Zero-based scanout buffer index (`0` or `1`).</param>
        /// <returns>True when the full surface is dirty.</returns>
        public bool IsFullScreen(int bufferIdx)
        {
            if (bufferIdx < 0 || bufferIdx >= BufferCount)
            {
                return false;
            }
            return _fullScreen[bufferIdx];
        }

        /// <summary>Retrieves one queued damage rectangle for <paramref name="bufferIdx"/>.</summary>
        /// <param name="bufferIdx">Zero-based scanout buffer index (`0` or `1`).</param>
        /// <param name="rectIdx">Zero-based rectangle index.</param>
        /// <param name="x0">Receives inclusive left X coordinate.</param>
        /// <param name="y0">Receives inclusive top Y coordinate.</param>
        /// <param name="x1">Receives exclusive right X coordinate.</param>
        /// <param name="y1">Receives exclusive bottom Y coordinate.</param>
        public void GetRect(int bufferIdx, int rectIdx, out uint x0, out uint y0, out uint x1, out uint y1)
        {
            x0 = 0U;
            y0 = 0U;
            x1 = 0U;
            y1 = 0U;
            if (bufferIdx < 0 || bufferIdx >= BufferCount || rectIdx < 0 || rectIdx >= _count[bufferIdx])
            {
                return;
            }
            int slot = (bufferIdx * MaxRectsPerBuffer) + rectIdx;
            x0 = _x0[slot];
            y0 = _y0[slot];
            x1 = _x1[slot];
            y1 = _y1[slot];
        }

        /// <summary>Computes the union bounding box and summed pixel area of all active rectangles on <paramref name="bufferIdx"/>.</summary>
        /// <param name="bufferIdx">Zero-based scanout buffer index (`0` or `1`).</param>
        /// <param name="x0">Receives union inclusive left X coordinate.</param>
        /// <param name="y0">Receives union inclusive top Y coordinate.</param>
        /// <param name="x1">Receives union exclusive right X coordinate.</param>
        /// <param name="y1">Receives union exclusive bottom Y coordinate.</param>
        /// <param name="summedArea">Receives the summed pixel area across active rectangles.</param>
        public void GetUnionBounds(int bufferIdx, out uint x0, out uint y0, out uint x1, out uint y1, out ulong summedArea)
        {
            x0 = 0U;
            y0 = 0U;
            x1 = 0U;
            y1 = 0U;
            summedArea = 0UL;
            if (bufferIdx < 0 || bufferIdx >= BufferCount)
            {
                return;
            }
            int count = _count[bufferIdx];
            if (count == 0)
            {
                return;
            }
            int baseOff = bufferIdx * MaxRectsPerBuffer;
            x0 = _x0[baseOff];
            y0 = _y0[baseOff];
            x1 = _x1[baseOff];
            y1 = _y1[baseOff];
            for (int i = 0; i < count; i++)
            {
                int slot = baseOff + i;
                uint rx0 = _x0[slot];
                uint ry0 = _y0[slot];
                uint rx1 = _x1[slot];
                uint ry1 = _y1[slot];
                if (rx0 < x0)
                {
                    x0 = rx0;
                }
                if (ry0 < y0)
                {
                    y0 = ry0;
                }
                if (rx1 > x1)
                {
                    x1 = rx1;
                }
                if (ry1 > y1)
                {
                    y1 = ry1;
                }
                summedArea += RectArea(rx0, ry0, rx1, ry1);
            }
        }

        /// <summary>Clears all recorded damage on <paramref name="bufferIdx"/> without affecting the other buffer.</summary>
        /// <param name="bufferIdx">Zero-based scanout buffer index (`0` or `1`).</param>
        public void ClearBuffer(int bufferIdx)
        {
            if (bufferIdx < 0 || bufferIdx >= BufferCount)
            {
                return;
            }
            _count[bufferIdx] = 0;
            _fullScreen[bufferIdx] = false;
        }

        /// <summary>Replaces <paramref name="bufferIdx"/>'s damage list with a single full-screen rectangle.</summary>
        /// <param name="bufferIdx">Zero-based scanout buffer index.</param>
        private void PromoteToFullScreen(int bufferIdx)
        {
            int baseOff = bufferIdx * MaxRectsPerBuffer;
            _x0[baseOff] = 0U;
            _y0[baseOff] = 0U;
            _x1[baseOff] = _width;
            _y1[baseOff] = _height;
            _count[bufferIdx] = 1;
            _fullScreen[bufferIdx] = true;
        }

        /// <summary>Inserts one clamped rectangle into <paramref name="bufferIdx"/> with containment skip, proximity coalescing, overflow merging, and full-screen promotion.</summary>
        /// <param name="bufferIdx">Zero-based scanout buffer index.</param>
        /// <param name="x0">Inclusive left X coordinate.</param>
        /// <param name="y0">Inclusive top Y coordinate.</param>
        /// <param name="x1">Exclusive right X coordinate.</param>
        /// <param name="y1">Exclusive bottom Y coordinate.</param>
        private void AddRectToBuffer(int bufferIdx, uint x0, uint y0, uint x1, uint y1)
        {
            if (_fullScreen[bufferIdx])
            {
                return;
            }
            int baseOff = bufferIdx * MaxRectsPerBuffer;
            int count = _count[bufferIdx];

            for (int i = 0; i < count; i++)
            {
                int slot = baseOff + i;
                if (x0 >= _x0[slot] && y0 >= _y0[slot] && x1 <= _x1[slot] && y1 <= _y1[slot])
                {
                    return;
                }
            }

            uint mx0 = x0;
            uint my0 = y0;
            uint mx1 = x1;
            uint my1 = y1;
            bool mergedAny = true;
            while (mergedAny)
            {
                mergedAny = false;
                for (int i = 0; i < count; i++)
                {
                    int slot = baseOff + i;
                    if (CanMerge(_x0[slot], _y0[slot], _x1[slot], _y1[slot], mx0, my0, mx1, my1))
                    {
                        if (_x0[slot] < mx0)
                        {
                            mx0 = _x0[slot];
                        }
                        if (_y0[slot] < my0)
                        {
                            my0 = _y0[slot];
                        }
                        if (_x1[slot] > mx1)
                        {
                            mx1 = _x1[slot];
                        }
                        if (_y1[slot] > my1)
                        {
                            my1 = _y1[slot];
                        }
                        int lastSlot = baseOff + count - 1;
                        if (slot != lastSlot)
                        {
                            _x0[slot] = _x0[lastSlot];
                            _y0[slot] = _y0[lastSlot];
                            _x1[slot] = _x1[lastSlot];
                            _y1[slot] = _y1[lastSlot];
                        }
                        count--;
                        mergedAny = true;
                        break;
                    }
                }
            }

            if (count < MaxRectsPerBuffer)
            {
                int dst = baseOff + count;
                _x0[dst] = mx0;
                _y0[dst] = my0;
                _x1[dst] = mx1;
                _y1[dst] = my1;
                count++;
            }
            else
            {
                int bestIdx = 0;
                ulong bestBloat = ulong.MaxValue;
                ulong newArea = RectArea(mx0, my0, mx1, my1);
                for (int i = 0; i < count; i++)
                {
                    int slot = baseOff + i;
                    uint ux0 = _x0[slot] < mx0 ? _x0[slot] : mx0;
                    uint uy0 = _y0[slot] < my0 ? _y0[slot] : my0;
                    uint ux1 = _x1[slot] > mx1 ? _x1[slot] : mx1;
                    uint uy1 = _y1[slot] > my1 ? _y1[slot] : my1;
                    ulong unionArea = RectArea(ux0, uy0, ux1, uy1);
                    ulong curArea = RectArea(_x0[slot], _y0[slot], _x1[slot], _y1[slot]);
                    ulong combined = curArea + newArea;
                    ulong bloat = unionArea > combined ? (unionArea - combined) : 0UL;
                    if (bloat < bestBloat)
                    {
                        bestBloat = bloat;
                        bestIdx = i;
                    }
                }
                int bSlot = baseOff + bestIdx;
                if (mx0 < _x0[bSlot])
                {
                    _x0[bSlot] = mx0;
                }
                if (my0 < _y0[bSlot])
                {
                    _y0[bSlot] = my0;
                }
                if (mx1 > _x1[bSlot])
                {
                    _x1[bSlot] = mx1;
                }
                if (my1 > _y1[bSlot])
                {
                    _y1[bSlot] = my1;
                }
            }

            _count[bufferIdx] = count;
            ulong sumArea = 0UL;
            for (int i = 0; i < count; i++)
            {
                int slot = baseOff + i;
                sumArea += RectArea(_x0[slot], _y0[slot], _x1[slot], _y1[slot]);
            }
            if (_totalArea > 0UL && (sumArea * 100UL) >= (_totalArea * 75UL))
            {
                PromoteToFullScreen(bufferIdx);
            }
        }

        /// <summary>Returns true when two rectangles overlap or lie within <see cref="MergeMarginPx"/> pixels of each other.</summary>
        /// <param name="ax0">First rect left X.</param>
        /// <param name="ay0">First rect top Y.</param>
        /// <param name="ax1">First rect exclusive right X.</param>
        /// <param name="ay1">First rect exclusive bottom Y.</param>
        /// <param name="bx0">Second rect left X.</param>
        /// <param name="by0">Second rect top Y.</param>
        /// <param name="bx1">Second rect exclusive right X.</param>
        /// <param name="by1">Second rect exclusive bottom Y.</param>
        /// <returns>True when the rectangles should coalesce.</returns>
        private static bool CanMerge(uint ax0, uint ay0, uint ax1, uint ay1, uint bx0, uint by0, uint bx1, uint by1)
        {
            ulong ax1M = (ulong)ax1 + MergeMarginPx;
            ulong ay1M = (ulong)ay1 + MergeMarginPx;
            ulong bx1M = (ulong)bx1 + MergeMarginPx;
            ulong by1M = (ulong)by1 + MergeMarginPx;
            bool overlapX = (ulong)ax0 <= bx1M && (ulong)bx0 <= ax1M;
            bool overlapY = (ulong)ay0 <= by1M && (ulong)by0 <= ay1M;
            return overlapX && overlapY;
        }

        /// <summary>Computes the pixel area of a valid rectangle without 32-bit overflow.</summary>
        /// <param name="x0">Inclusive left X.</param>
        /// <param name="y0">Inclusive top Y.</param>
        /// <param name="x1">Exclusive right X.</param>
        /// <param name="y1">Exclusive bottom Y.</param>
        /// <returns>Pixel area.</returns>
        private static ulong RectArea(uint x0, uint y0, uint x1, uint y1)
            => (ulong)(x1 - x0) * (ulong)(y1 - y0);
    }
}
