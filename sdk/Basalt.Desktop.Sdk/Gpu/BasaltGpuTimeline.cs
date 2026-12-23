using System;
using Basalt.Sdk;
using Basalt.Sdk.Abi;
using Basalt.Sip.Common;

namespace Basalt.Desktop.Sdk
{
    /// <summary>Shared 4 KB Vulkan timeline semaphore registered with `GPU.VK` for monotonic CPU/GPU synchronization.</summary>
    public sealed class BasaltGpuTimeline : IDisposable
    {
        /// <summary>Owning `GPU.VK` service session.</summary>
        private readonly ServiceSession _gpuSession;

        /// <summary>One-based timeline semaphore identifier assigned by `GPU.VK`.</summary>
        private uint _timelineId;

        /// <summary>Shared 4 KB read-write timeline counter VMO.</summary>
        private VmoBuffer _vmo;

        /// <summary>Allocated virtual address window for <see cref="_vmo"/>.</summary>
        private ulong _va;

        /// <summary>True when disposing also disposes <see cref="_vmo"/> and releases <see cref="_va"/>.</summary>
        private readonly bool _ownsVmo;

        /// <summary>Initializes a registered timeline semaphore wrapper.</summary>
        /// <param name="gpuSession">Connected `GPU.VK` session.</param>
        /// <param name="timelineId">Assigned one-based timeline semaphore identifier.</param>
        /// <param name="vmo">Backing 4 KB timeline VMO.</param>
        /// <param name="va">Allocated virtual base address when owned, or 0.</param>
        /// <param name="ownsVmo">True when disposing tears down <paramref name="vmo"/> and <paramref name="va"/>.</param>
        internal BasaltGpuTimeline(ServiceSession gpuSession, uint timelineId, VmoBuffer vmo, ulong va, bool ownsVmo = true)
        {
            _gpuSession = gpuSession;
            _timelineId = timelineId;
            _vmo = vmo;
            _va = va;
            _ownsVmo = ownsVmo;
        }

        /// <summary>Gets the one-based `GPU.VK` timeline semaphore identifier, or 0 when destroyed.</summary>
        public uint TimelineId => _timelineId;

        /// <summary>Gets the underlying 4 KB shared timeline <see cref="VmoBuffer"/>.</summary>
        public VmoBuffer Vmo => _vmo;

        /// <summary>Reads the current monotonic 64-bit counter value published at offset 0 of the timeline VMO.</summary>
        /// <returns>Current 64-bit timeline counter value, or 0 if disposed.</returns>
        public ulong ReadValue()
        {
            if (_vmo == null || !_vmo.IsMapped)
            {
                return 0UL;
            }
            BasaltAbi.MemoryFence();
            return _vmo.ReadUInt64(0UL);
        }

        /// <summary>Monotonically advances this writable timeline semaphore via `VkOpSignalTimeline` and wakes parked GPU waiters.</summary>
        /// <param name="value">Target 64-bit monotonic value.</param>
        /// <param name="currentValue">Receives the resulting 64-bit counter value on success.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int Signal(ulong value, out ulong currentValue)
        {
            currentValue = 0UL;
            if (_timelineId == 0U || _gpuSession == null || !_gpuSession.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            RpcReply reply = _gpuSession.Call(VulkanCapsuleProtocol.VkOpSignalTimeline, 0U, _timelineId, value);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            currentValue = reply.Res0;
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Blocks ticklessly via `VkOpWaitTimeline` until the timeline reaches at least <paramref name="targetValue"/>.</summary>
        /// <param name="targetValue">Minimum 64-bit counter value required.</param>
        /// <param name="observedValue">Receives the observed counter value upon completion.</param>
        /// <returns>Signed RPC status code (0 on success).</returns>
        public int Wait(ulong targetValue, out ulong observedValue)
        {
            observedValue = 0UL;
            if (_timelineId == 0U || _gpuSession == null || !_gpuSession.IsConnected)
            {
                return SipServiceProtocol.RpcErrInvalid;
            }
            RpcReply reply = _gpuSession.Call(VulkanCapsuleProtocol.VkOpWaitTimeline, 0U, _timelineId, targetValue);
            if (!reply.IsOk)
            {
                return reply.Status;
            }
            observedValue = reply.Res0;
            return SipServiceProtocol.RpcOk;
        }

        /// <summary>Derives a read-only wait-only VMO capability handle suitable for cross-process timeline import.</summary>
        /// <param name="grantHandle">Receives the derived VMO capability handle.</param>
        /// <returns>Signed kernel status code.</returns>
        public BasaltStatus GrantReadOnly(out ulong grantHandle)
        {
            grantHandle = 0UL;
            return _vmo != null ? _vmo.GrantReadOnly(out grantHandle) : BasaltStatus.InvalidArgument;
        }

        /// <summary>Derives a read-write signal-and-wait VMO capability handle suitable for cross-process timeline sharing.</summary>
        /// <param name="grantHandle">Receives the derived VMO capability handle.</param>
        /// <returns>Signed kernel status code.</returns>
        public BasaltStatus GrantReadWrite(out ulong grantHandle)
        {
            grantHandle = 0UL;
            return _vmo != null ? _vmo.GrantReadWrite(out grantHandle) : BasaltStatus.InvalidArgument;
        }

        /// <summary>Unregisters the timeline semaphore from `GPU.VK` and releases its mapped VMO when owned.</summary>
        public void Dispose()
        {
            if (_timelineId != 0U && _gpuSession != null && _gpuSession.IsConnected)
            {
                _ = _gpuSession.Call(VulkanCapsuleProtocol.VkOpDestroyTimelineSemaphore, 0U, _timelineId);
            }
            _timelineId = 0U;
            if (_ownsVmo && _vmo != null)
            {
                ulong len = _vmo.ByteLength;
                _vmo.Dispose();
                if (_va != 0UL)
                {
                    BasaltVaAllocator.Release(_va, len);
                    _va = 0UL;
                }
            }
            _vmo = null;
        }
    }
}
