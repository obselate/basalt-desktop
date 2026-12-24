using Basalt.Sdk;
using Basalt.Sdk.Abi;

namespace Basalt.Desktop.Sdk
{
    /// <summary>Stack-allocated Ring-3 scratch VMO wrapper avoiding managed heap allocations in `zero-gc` desktop RPC calls.</summary>
    internal struct DesktopTempVmo
    {
        /// <summary>Owned VMO capability handle, or 0 when uninitialized or released.</summary>
        internal ulong Handle;

        /// <summary>Mapped Ring-3 virtual base address allocated via <see cref="BasaltVaAllocator"/>, or 0 when unmapped.</summary>
        internal ulong MappedAddress;

        /// <summary>Page-aligned byte length of the VMO and reserved VA window.</summary>
        internal ulong ByteLength;

        /// <summary>Allocates a page-aligned VA window, creates a zero-filled VMO, and maps it read-write without heap allocation.</summary>
        /// <param name="byteLength">Requested byte length rounded up to 4 KB pages.</param>
        /// <param name="temp">Receives the mapped <see cref="DesktopTempVmo"/> on success, or default on failure.</param>
        /// <returns>Signed <see cref="BasaltStatus"/> code.</returns>
        internal static BasaltStatus CreateAndMap(ulong byteLength, out DesktopTempVmo temp)
        {
            temp = default;
            ulong aligned = BasaltVaAllocator.AlignUp(byteLength == 0UL ? 4096UL : byteLength, 4096UL);
            if (aligned == 0UL)
            {
                return BasaltStatus.InvalidArgument;
            }
            ulong va = BasaltVaAllocator.Allocate(aligned);
            if (va == 0UL)
            {
                return BasaltStatus.OutOfMemory;
            }
            BasaltStatus createSt = BasaltAbi.VmoCreate(aligned, out ulong handle);
            if (createSt != BasaltStatus.Ok)
            {
                BasaltVaAllocator.Release(va, aligned);
                return createSt;
            }
            BasaltStatus mapSt = BasaltAbi.VmoMap(0UL, handle, va, 0UL, aligned, MapProt.ReadWrite, out ulong mapped);
            if (mapSt != BasaltStatus.Ok)
            {
                _ = BasaltAbi.CapRevoke(handle, 1UL);
                BasaltVaAllocator.Release(va, aligned);
                return mapSt;
            }
            temp.Handle = handle;
            temp.MappedAddress = mapped;
            temp.ByteLength = aligned;
            return BasaltStatus.Ok;
        }

        /// <summary>Derives a transferable read-write mappable grant handle for zero-copy IPC output.</summary>
        /// <param name="derivedHandle">Receives the attenuated read-write VMO handle.</param>
        /// <returns>Signed <see cref="BasaltStatus"/> returned by Call 2.</returns>
        internal BasaltStatus GrantReadWrite(out ulong derivedHandle)
        {
            return BasaltAbi.CapGrant(
                Handle,
                CapRights.Read | CapRights.Write | CapRights.Map | CapRights.Transfer,
                out derivedHandle);
        }

        /// <summary>Derives a transferable read-only mappable grant handle for zero-copy IPC input.</summary>
        /// <param name="derivedHandle">Receives the attenuated read-only VMO handle.</param>
        /// <returns>Signed <see cref="BasaltStatus"/> returned by Call 2.</returns>
        internal BasaltStatus GrantReadOnly(out ulong derivedHandle)
        {
            return BasaltAbi.CapGrant(
                Handle,
                CapRights.Read | CapRights.Map | CapRights.Transfer,
                out derivedHandle);
        }

        /// <summary>Unmaps the virtual view, returns the VA window to <see cref="BasaltVaAllocator"/>, and revokes the VMO handle.</summary>
        internal void Release()
        {
            if (MappedAddress != 0UL && Handle != 0UL)
            {
                _ = BasaltAbi.VmoUnmap(0UL, Handle, MappedAddress, 0UL, ByteLength);
                BasaltVaAllocator.Release(MappedAddress, ByteLength);
                MappedAddress = 0UL;
            }
            if (Handle != 0UL)
            {
                _ = BasaltAbi.CapRevoke(Handle, 1UL);
                Handle = 0UL;
            }
            ByteLength = 0UL;
        }
    }
}
