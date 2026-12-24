package Basalt.Sip.Shell

import Basalt.Sdk
import Basalt.Sdk.Abi
import Basalt.Sip.Common
import System.Runtime.InteropServices

/// Request and lifecycle handler serving `UI.SHELL` status, preferences, and read-only telemetry RPCs over <see cref="BasaltServiceHost"/>.
public class ShellServiceHandler : IServiceRequestHandler, IServiceLifecycleHandler {
    /// True once <see cref="OnShutdown"/> has torn down the active desktop shell session.
    public var SessionShutDown bool = false

    /// Instance-scoped desktop shell session controller.
    private var _controller ShellSessionController

    /// Initializes a new `UI.SHELL` service handler wrapping <paramref name="controller"/>.
    /// @param controller Active <see cref="ShellSessionController"/> instance.
    public init(controller ShellSessionController) {
        _controller = controller
    }

    /// Handles one decoded `UI.SHELL` client RPC request.
    /// @param request Decoded client RPC request.
    /// @returns Structured four-word RPC reply.
    public func HandleRequest(request ServiceRequest) RpcReply -> _controller.HandleRpc(request)

    /// Drains queued `UI.COMP` SPSC events and runs bounded reconnect or toast expiry timers.
    /// @param host Active service host instance.
    /// @returns True when any work occurred.
    public func OnPoll(host BasaltServiceHost) bool -> _controller.OnPoll(host)

    /// Reclaims any retained read-only snapshot VMO belonging to disconnected <paramref name="clientSlot"/>.
    /// @param clientSlot Zero-based disconnected client session slot.
    public func OnClientDisconnected(clientSlot int32) void {
        _controller.OnClientDisconnected(clientSlot)
    }

    /// Tears down all shell overlays and disconnects from `UI.COMP` prior to replying to `CtrlOpShutdown`.
    /// @param host Active service host instance.
    /// @returns Cumulative compositor events processed by this shell session.
    public func OnShutdown(host BasaltServiceHost) uint64 {
        _controller.Shutdown(host)
        SessionShutDown = true
        return _controller.EventCount
    }

    /// Handles closure of the `UI.COMP` event wake endpoint by scheduling bounded tickless reconnection.
    /// @param host Active service host instance.
    /// @param handle Closed extra handle.
    public func OnExtraHandleClosed(host BasaltServiceHost, handle uint64) void {
        _controller.HandleExtraHandleClosed(host, handle)
    }
}

/// Ring-3 G# desktop shell service package (`basalt.shell`, `UI.SHELL`) hosting Open Edge, Start, Switcher, Workspaces, and Recovery over `Basalt.Desktop.Sdk`.
public shared class ShellProgram {
    /// Primary SIP entry point invoked by SipStart with the Supervisor control channel endpoint in slot 0.
    /// @param ctrlEp Packed Supervisor control channel endpoint handle.
    /// @param reserved Unused secondary entry argument.
    @UnmanagedCallersOnly(EntryPoint: "SipMain")
    public func Main(ctrlEp uint64, reserved uint64) void {
        let _ = reserved
        let host BasaltServiceHost? = BasaltServiceHost.Bootstrap(ctrlEp, 0)
        if host == nil {
            return
        }

        let controller = ShellSessionController()
        if !controller.Initialize(host) {
            host.SignalFailure(
                if controller.LastInitError != 0UL {
                    controller.LastInitError
                } else {
                    0xDEAD9001UL
                }
            )
            host.Dispose()
            return
        }

        let handler = ShellServiceHandler(controller)
        host.SignalReady()
        host.Run(handler)
        if !handler.SessionShutDown {
            let _ = handler.OnShutdown(host)
        }
        host.Dispose()
    }
}
