using Basalt.Sdk;
using Basalt.Sip.Common;

namespace Basalt.Desktop.Sdk
{
    /// <summary>Physical GPU adapter identity, backend mode, display geometry, and hardware counters returned by `VkOpQueryPhysicalDevice`.</summary>
    public readonly struct BasaltGpuDeviceInfo
    {
        /// <summary>PCI vendor identifier of the active graphics adapter.</summary>
        public readonly ushort VendorId;

        /// <summary>PCI device identifier of the active graphics adapter.</summary>
        public readonly ushort DeviceId;

        /// <summary>Active GPU backend kind (`VulkanCapsuleProtocol.GpuBackend*`).</summary>
        public readonly uint BackendKind;

        /// <summary>Negotiated VirtIO or backend feature bits from the high 32 bits of Res1.</summary>
        public readonly uint NegotiatedFeatures;

        /// <summary>Active scanout display width in pixels.</summary>
        public readonly uint DisplayWidth;

        /// <summary>Active scanout display height in pixels.</summary>
        public readonly uint DisplayHeight;

        /// <summary>Cumulative DMA or hardware blit count reported by `GPU.VK`.</summary>
        public readonly ulong DmaCommandCount;

        /// <summary>Cumulative MSI-X interrupt count reported by `GPU.VK`.</summary>
        public readonly uint MsixInterruptCount;

        /// <summary>Initializes a new GPU physical device descriptor.</summary>
        /// <param name="vendorId">PCI vendor identifier.</param>
        /// <param name="deviceId">PCI device identifier.</param>
        /// <param name="backendKind">Backend kind constant.</param>
        /// <param name="negotiatedFeatures">Backend feature bitmask.</param>
        /// <param name="displayWidth">Display width in pixels.</param>
        /// <param name="displayHeight">Display height in pixels.</param>
        /// <param name="dmaCommandCount">Cumulative DMA or hardware blit count.</param>
        /// <param name="msixInterruptCount">Cumulative MSI-X interrupt count.</param>
        public BasaltGpuDeviceInfo(
            ushort vendorId,
            ushort deviceId,
            uint backendKind,
            uint negotiatedFeatures,
            uint displayWidth,
            uint displayHeight,
            ulong dmaCommandCount,
            uint msixInterruptCount)
        {
            VendorId = vendorId;
            DeviceId = deviceId;
            BackendKind = backendKind;
            NegotiatedFeatures = negotiatedFeatures;
            DisplayWidth = displayWidth;
            DisplayHeight = displayHeight;
            DmaCommandCount = dmaCommandCount;
            MsixInterruptCount = msixInterruptCount;
        }

        /// <summary>Unpacks a <see cref="BasaltGpuDeviceInfo"/> value from a `VkOpQueryPhysicalDevice` <see cref="RpcReply"/>.</summary>
        /// <param name="reply">Reply returned by `VkOpQueryPhysicalDevice`.</param>
        /// <returns>Decoded GPU device descriptor.</returns>
        public static BasaltGpuDeviceInfo FromRpcReply(RpcReply reply)
        {
            uint backendKind = VulkanCapsuleProtocol.UnpackLowU32(reply.Res1);
            bool isVendorPcie = backendKind == VulkanCapsuleProtocol.GpuBackendVendorPcie;
            ulong dmaCount = isVendorPcie ? reply.Res3 : (reply.Res3 & 0xFFFFFFFFUL);
            uint msixCount = isVendorPcie ? 0U : VulkanCapsuleProtocol.UnpackHighU32(reply.Res3);
            return new BasaltGpuDeviceInfo(
                (ushort)(reply.Res0 & 0xFFFFUL),
                (ushort)((reply.Res0 >> 16) & 0xFFFFUL),
                backendKind,
                VulkanCapsuleProtocol.UnpackHighU32(reply.Res1),
                VulkanCapsuleProtocol.UnpackLowU32(reply.Res2),
                VulkanCapsuleProtocol.UnpackHighU32(reply.Res2),
                dmaCount,
                msixCount);
        }
    }

    /// <summary>Bare-metal vendor PCIe GPU identity, mapped BAR sizes, hardware blit counter, and VRAM scanout digest returned by `VkOpQueryVendorGpu`.</summary>
    public readonly struct BasaltVendorGpuInfo
    {
        /// <summary>PCI vendor identifier of the bare-metal GPU adapter.</summary>
        public readonly ushort VendorId;

        /// <summary>PCI device identifier of the bare-metal GPU adapter.</summary>
        public readonly ushort DeviceId;

        /// <summary>Mapped VRAM aperture byte length reported by `GPU.VK`, saturated at `uint.MaxValue` for apertures of 4 GB or larger.</summary>
        public readonly uint VramMappedBytes;

        /// <summary>Mapped MMIO register BAR byte length reported by `GPU.VK`, saturated at `uint.MaxValue`.</summary>
        public readonly uint MmioMappedBytes;

        /// <summary>Cumulative hardware blit count executed on the vendor adapter.</summary>
        public readonly ulong HardwareBlitCount;

        /// <summary>64-bit FNV-1a digest of the active VRAM scanout surface.</summary>
        public readonly ulong ScanoutHash;

        /// <summary>Initializes a new bare-metal vendor GPU telemetry descriptor.</summary>
        /// <param name="vendorId">PCI vendor identifier.</param>
        /// <param name="deviceId">PCI device identifier.</param>
        /// <param name="vramMappedBytes">Mapped VRAM byte length.</param>
        /// <param name="mmioMappedBytes">Mapped MMIO BAR byte length.</param>
        /// <param name="hardwareBlitCount">Cumulative hardware blit count.</param>
        /// <param name="scanoutHash">64-bit FNV-1a VRAM scanout digest.</param>
        public BasaltVendorGpuInfo(
            ushort vendorId,
            ushort deviceId,
            uint vramMappedBytes,
            uint mmioMappedBytes,
            ulong hardwareBlitCount,
            ulong scanoutHash)
        {
            VendorId = vendorId;
            DeviceId = deviceId;
            VramMappedBytes = vramMappedBytes;
            MmioMappedBytes = mmioMappedBytes;
            HardwareBlitCount = hardwareBlitCount;
            ScanoutHash = scanoutHash;
        }

        /// <summary>Unpacks a <see cref="BasaltVendorGpuInfo"/> value from a `VkOpQueryVendorGpu` <see cref="RpcReply"/>.</summary>
        /// <param name="reply">Reply returned by `VkOpQueryVendorGpu`.</param>
        /// <returns>Decoded vendor GPU descriptor.</returns>
        public static BasaltVendorGpuInfo FromRpcReply(RpcReply reply)
            => new BasaltVendorGpuInfo(
                (ushort)(reply.Res0 & 0xFFFFUL),
                (ushort)((reply.Res0 >> 16) & 0xFFFFUL),
                VulkanCapsuleProtocol.UnpackLowU32(reply.Res1),
                VulkanCapsuleProtocol.UnpackHighU32(reply.Res1),
                reply.Res2,
                reply.Res3);
    }

    /// <summary>Display geometry, refresh rate, scanout count, scale factor, and presentation timing returned by `VkOpQueryDisplayInfo` or `CompOpQueryDisplayInfo`.</summary>
    public readonly struct BasaltDisplayInfo
    {
        /// <summary>Active primary scanout width in pixels.</summary>
        public readonly uint Width;

        /// <summary>Active primary scanout height in pixels.</summary>
        public readonly uint Height;

        /// <summary>Active refresh rate in millihertz (for example 60000 for 60 Hz).</summary>
        public readonly uint RefreshMilliHz;

        /// <summary>Number of enabled scanout displays (minimum 1).</summary>
        public readonly ushort DisplayCount;

        /// <summary>Recommended integer HiDPI UI scale factor (1 or 2).</summary>
        public readonly ushort UiScale;

        /// <summary>Cumulative presentation sequence counter.</summary>
        public readonly ulong VSyncSequence;

        /// <summary>Monotonic TSC timestamp of the most recent completed present.</summary>
        public readonly ulong LastPresentTsc;

        /// <summary>Initializes a new display descriptor.</summary>
        /// <param name="width">Active display width in pixels.</param>
        /// <param name="height">Active display height in pixels.</param>
        /// <param name="refreshMilliHz">Refresh rate in millihertz.</param>
        /// <param name="displayCount">Number of enabled displays.</param>
        /// <param name="uiScale">Integer UI scale factor.</param>
        /// <param name="vSyncSequence">Presentation sequence counter.</param>
        /// <param name="lastPresentTsc">Most recent present TSC timestamp.</param>
        public BasaltDisplayInfo(
            uint width,
            uint height,
            uint refreshMilliHz,
            ushort displayCount,
            ushort uiScale,
            ulong vSyncSequence,
            ulong lastPresentTsc)
        {
            Width = width;
            Height = height;
            RefreshMilliHz = refreshMilliHz;
            DisplayCount = displayCount;
            UiScale = uiScale;
            VSyncSequence = vSyncSequence;
            LastPresentTsc = lastPresentTsc;
        }

        /// <summary>Unpacks a <see cref="BasaltDisplayInfo"/> value from a `VkOpQueryDisplayInfo` or `CompOpQueryDisplayInfo` <see cref="RpcReply"/>.</summary>
        /// <param name="reply">Reply returned by `GPU.VK` or `UI.COMP`.</param>
        /// <returns>Decoded display descriptor.</returns>
        public static BasaltDisplayInfo FromRpcReply(RpcReply reply)
            => new BasaltDisplayInfo(
                VulkanCapsuleProtocol.UnpackLowU32(reply.Res0),
                VulkanCapsuleProtocol.UnpackHighU32(reply.Res0),
                VulkanCapsuleProtocol.UnpackHighU32(reply.Res1),
                (ushort)((reply.Res1 >> 16) & 0xFFFFUL),
                (ushort)(reply.Res1 & 0xFFFFUL),
                reply.Res2,
                reply.Res3);
    }
}
