using Basalt.Sdk.Abi;

namespace Basalt.Desktop.Sdk
{
    /// <summary>Shared zero-copy Vulkan capsule ABI, command-buffer stream encoders, compositor RPC opcodes, and FNV-1a frame hashing helpers.</summary>
    public static unsafe class VulkanCapsuleProtocol
    {
        /// <summary>8-byte little-endian ASCII image tag for GPUDRV.EXE.</summary>
        public const ulong ImageTagGpuDrv = 0x0000565244555047UL;

        /// <summary>8-byte little-endian ASCII image tag for COMP.EXE.</summary>
        public const ulong ImageTagComp = 0x00000000504D4F43UL;

        /// <summary>8-byte little-endian ASCII service tag for the Ring-3 Vulkan GPU driver capsule (GPU.VK).</summary>
        public const ulong ServiceTagGpuVk = ServiceTags.GpuVulkan;

        /// <summary>8-byte little-endian ASCII service tag for the Ring-3 desktop compositor (UI.COMP).</summary>
        public const ulong ServiceTagUiComp = ServiceTags.UiComp;

        /// <summary>8-byte little-endian ASCII service tag for the Ring-3 desktop shell (UI.SHELL).</summary>
        public const ulong ServiceTagUiShell = ServiceTags.UiShell;

        /// <summary>UI.SHELL RPC opcode querying active desktop dimensions, active shell window mask, theme preset, and focused window identifier.</summary>
        public const uint ShellOpQueryStatus = 1U;

        /// <summary>UI.SHELL RPC opcode updating and persisting the active desktop chrome theme preset.</summary>
        public const uint ShellOpSetTheme = 2U;

        /// <summary>UI.SHELL RPC opcode opening or focusing a built-in shell surface (`1`=Start, `2`=Workspaces, `3`=Quick Settings).</summary>
        public const uint ShellOpToggleWindow = 3U;

        /// <summary>UI.SHELL RPC opcode querying persisted desktop preferences (theme, brightness, toast duration, DND, and cached network state).</summary>
        public const uint ShellOpQueryPrefs = 4U;

        /// <summary>UI.SHELL RPC opcode updating persisted desktop preferences (`arg0`=brightness 0=keep/20..100, `arg1`=toast seconds 0=keep/2..15, `arg2`=DND 0=keep/1=off/2=on).</summary>
        public const uint ShellOpSetPrefs = 5U;

        /// <summary>UI.SHELL RPC opcode returning a read-only server-allocated VMO snapshot of registered Supervisor services.</summary>
        public const uint ShellOpListServices = 6U;

        /// <summary>UI.SHELL RPC opcode returning a read-only server-allocated VMO snapshot of installed `.bpkg` package summaries.</summary>
        public const uint ShellOpListPackages = 7U;

        /// <summary>UI.SHELL RPC opcode returning a read-only server-allocated VMO snapshot of active `UI.COMP` window records.</summary>
        public const uint ShellOpListWindows = 8U;

        /// <summary>UI.SHELL RPC opcode refreshing and querying live `NET.IP` and optional `SVC.WIFI` status.</summary>
        public const uint ShellOpQueryNetwork = 9U;

        /// <summary>UI.SHELL RPC opcode writing or clearing the shared UTF-8 desktop clipboard buffer (`arg0`=byteLen, `flags`=0 replace / 1 append / 2 clear).</summary>
        public const uint ShellOpClipboardSet = 10U;

        /// <summary>UI.SHELL RPC opcode reading the shared UTF-8 desktop clipboard buffer (`arg0`=knownSequence; returns RO VMO grant when non-empty and changed).</summary>
        public const uint ShellOpClipboardGet = 11U;

        /// <summary>UI.SHELL RPC opcode requesting a topmost trusted permission prompt card (`flags`=PermissionKind*, `arg0`=(iconKind &lt;&lt; 32) | winId, `arg1`=packed lengths).</summary>
        public const uint ShellOpRequestPermission = 12U;

        /// <summary>UI.SHELL RPC opcode polling or cancelling an active permission prompt (`arg0`=promptId, `flags`=0 poll / 1 cancel).</summary>
        public const uint ShellOpPollPermission = 13U;

        /// <summary>UI.SHELL RPC opcode opening a shell-mediated file or folder picker (`flags`=FilePickerMode*, `arg0`=winId, `arg1`=packed lengths).</summary>
        public const uint ShellOpOpenFilePicker = 14U;

        /// <summary>UI.SHELL RPC opcode polling or cancelling an active file picker (`arg0`=pickerId, `flags`=0 poll / 1 cancel).</summary>
        public const uint ShellOpPollFilePicker = 15U;

        /// <summary>Maximum UTF-8 byte capacity of the shared `UI.SHELL` desktop clipboard buffer.</summary>
        public const uint ClipboardMaxBytes = 2048U;

        /// <summary>Clipboard flag appending staged bytes to the existing clipboard buffer instead of replacing it.</summary>
        public const uint ClipboardFlagAppend = 1U;

        /// <summary>Clipboard flag clearing the clipboard buffer and advancing its sequence number.</summary>
        public const uint ClipboardFlagClear = 2U;

        /// <summary>Trusted permission request kind granting read access to a folder scope.</summary>
        public const uint PermissionKindReadFolder = 1U;

        /// <summary>Trusted permission request kind granting write access to a folder scope.</summary>
        public const uint PermissionKindWriteFolder = 2U;

        /// <summary>Trusted permission request kind granting read access to a single file.</summary>
        public const uint PermissionKindReadFile = 3U;

        /// <summary>Trusted permission request kind granting access to a hardware device.</summary>
        public const uint PermissionKindDeviceAccess = 4U;

        /// <summary>Trusted permission request kind granting outbound network access.</summary>
        public const uint PermissionKindNetworkAccess = 5U;

        /// <summary>Shell file picker mode allowing the user to select a single regular file.</summary>
        public const uint FilePickerModeOpenFile = 1U;

        /// <summary>Shell file picker mode allowing the user to select a directory.</summary>
        public const uint FilePickerModeSelectFolder = 2U;

        /// <summary>Prompt or picker poll flag cancelling the active request belonging to the calling client.</summary>
        public const uint PromptOpCancel = 1U;

        /// <summary>Prompt or picker state indicating the user has not yet responded.</summary>
        public const uint PromptStatePending = 1U;

        /// <summary>Prompt or picker state indicating the user approved access or confirmed a selection.</summary>
        public const uint PromptStateAllowed = 2U;

        /// <summary>Prompt or picker state indicating the user explicitly denied access.</summary>
        public const uint PromptStateDenied = 3U;

        /// <summary>Prompt or picker state indicating the request was cancelled or dismissed.</summary>
        public const uint PromptStateCancelled = 4U;

        /// <summary>GPU backend identifier indicating live hardware virtio-gpu-pci under Intel VT-d DMA and MSI-X.</summary>
        public const uint GpuBackendVirtioVtd = 1U;

        /// <summary>GPU backend identifier indicating UEFI GOP write-combining physical MMIO framebuffer fallback.</summary>
        public const uint GpuBackendGopFallback = 2U;

        /// <summary>GPU backend identifier indicating a bare-metal vendor PCIe Class 0x03 GPU hardware backend.</summary>
        public const uint GpuBackendVendorPcie = 3U;

        /// <summary>PCI Vendor ID for VirtIO PCIe graphics adapters.</summary>
        public const ushort PciVendorVirtio = 0x1AF4;

        /// <summary>PCI Vendor ID for AMD and ATI Radeon PCIe graphics adapters.</summary>
        public const ushort PciVendorAmd = 0x1002;

        /// <summary>PCI Vendor ID for Intel PCIe graphics adapters.</summary>
        public const ushort PciVendorIntel = 0x8086;

        /// <summary>PCI Vendor ID for NVIDIA PCIe graphics adapters.</summary>
        public const ushort PciVendorNvidia = 0x10DE;

        /// <summary>Vulkan surface pixel format identifier matching VK_FORMAT_B8G8R8A8_UNORM.</summary>
        public const uint VkFormatB8G8R8A8Unorm = 44U;

        /// <summary>Vulkan single-channel coverage mask format identifier matching VK_FORMAT_R8_UNORM (1 byte per pixel).</summary>
        public const uint VkFormatR8Unorm = 9U;

        /// <summary>Image blit blend mode performing opaque pixel row copies.</summary>
        public const uint VkBlendOpaque = 0U;

        /// <summary>Image blit blend mode performing straight-alpha SrcOver compositing.</summary>
        public const uint VkBlendSrcOver = 1U;

        /// <summary>Image blit blend mode performing premultiplied-alpha SrcOver compositing.</summary>
        public const uint VkBlendPremultiplied = 2U;

        /// <summary>Scaled image blit filter mode selecting nearest-neighbor sampling.</summary>
        public const uint VkFilterNearest = 0U;

        /// <summary>Scaled image blit filter mode selecting bilinear filtering.</summary>
        public const uint VkFilterBilinear = 1U;

        /// <summary>Linear gradient flag selecting horizontal left-to-right interpolation instead of vertical top-to-bottom.</summary>
        public const uint VkGradFlagHorizontal = 1U;

        /// <summary>Linear gradient flag enabling SrcOver alpha blending over existing destination pixels.</summary>
        public const uint VkGradFlagAlphaBlend = 2U;

        /// <summary>Present flag forcing the UEFI GOP write-combining fallback scanout path without VirtIO DMA.</summary>
        public const uint PresentFlagForceGopOnly = 1U;

        /// <summary>Present flag mirroring presented VirtIO GPU scanout pixels to the UEFI GOP write-combining framebuffer.</summary>
        public const uint PresentFlagMirrorGop = 2U;

        /// <summary>Present flag skipping full-frame FNV-1a scanout readback on high-rate animation frames.</summary>
        public const uint PresentFlagSkipHash = 4U;

        /// <summary>Command-buffer submission flag skipping full-target FNV-1a readback when caller does not consume the intermediate render hash.</summary>
        public const uint SubmitFlagSkipHash = 1U;

        /// <summary>Default compositor desktop scanout width in pixels.</summary>
        public const uint DesktopWidth = 640U;

        /// <summary>Default compositor desktop scanout height in pixels.</summary>
        public const uint DesktopHeight = 480U;

        /// <summary>Default compositor desktop scanout stride in bytes (640 * 4).</summary>
        public const uint DesktopStrideBytes = 2560U;

        /// <summary>Default compositor desktop scanout VMO byte length (640 * 480 * 4 = 1,228,800 bytes = 300 pages).</summary>
        public const ulong DesktopByteLength = 1228800UL;

        /// <summary>GPU.VK RPC opcode querying physical adapter identity, backend kind, scanout size, and DMA/IRQ counters.</summary>
        public const uint VkOpQueryPhysicalDevice = 1U;

        /// <summary>GPU.VK RPC opcode registering a linearly transferred image VMO grant and binding it into hardware IOMMU SLPT.</summary>
        public const uint VkOpRegisterImageVmo = 2U;

        /// <summary>GPU.VK RPC opcode detaching, unbinding, unmapping, and closing a registered image VMO slot.</summary>
        public const uint VkOpUnregisterImageVmo = 3U;

        /// <summary>GPU.VK RPC opcode registering a per-session read-only Vulkan command buffer VMO grant.</summary>
        public const uint VkOpRegisterCommandVmo = 4U;

        /// <summary>GPU.VK RPC opcode registering a 4 KB shared Vulkan timeline semaphore VMO grant.</summary>
        public const uint VkOpCreateTimelineSemaphore = 5U;

        /// <summary>GPU.VK RPC opcode unmapping and closing a registered Vulkan timeline semaphore VMO slot.</summary>
        public const uint VkOpDestroyTimelineSemaphore = 6U;

        /// <summary>GPU.VK RPC opcode executing a bounded Vulkan command stream with optional timeline wait and signal values.</summary>
        public const uint VkOpSubmitCommandBuffer = 7U;

        /// <summary>GPU.VK RPC opcode presenting a registered image VMO over virtio-gpu-pci DMA and/or UEFI GOP WC scanout.</summary>
        public const uint VkOpPresentScanout = 8U;

        /// <summary>GPU.VK RPC opcode querying bare-metal vendor PCIe GPU identity, mapped BAR sizes, hardware blit count, and VRAM scanout digest.</summary>
        public const uint VkOpQueryVendorGpu = 9U;

        /// <summary>GPU.VK RPC opcode monotonically advancing a writable timeline semaphore and waking satisfied waiters.</summary>
        public const uint VkOpSignalTimeline = 10U;

        /// <summary>GPU.VK RPC opcode blocking until a timeline semaphore reaches or exceeds a target 64-bit value.</summary>
        public const uint VkOpWaitTimeline = 11U;

        /// <summary>GPU.VK RPC opcode importing an existing 4 KB shared timeline semaphore VMO without overwriting its counter.</summary>
        public const uint VkOpImportTimelineSemaphore = 12U;

        /// <summary>GPU.VK RPC opcode querying display geometry, refresh rate, scanout count, scale factor, and last present timestamp.</summary>
        public const uint VkOpQueryDisplayInfo = 13U;

        /// <summary>GPU.VK RPC opcode returning current VSync sequence and next vblank TSC, or parking until a target sequence presents.</summary>
        public const uint VkOpWaitVSync = 14U;

        /// <summary>GPU.VK RPC opcode unmapping and closing a registered command buffer VMO slot.</summary>
        public const uint VkOpUnregisterCommandVmo = 15U;

        /// <summary>UI.COMP RPC opcode creating a positioned, Z-ordered compositor client window.</summary>
        public const uint CompOpCreateWindow = 1U;

        /// <summary>UI.COMP RPC opcode attaching a client swapchain surface VMO grant to an existing window.</summary>
        public const uint CompOpAttachSwapchainVmo = 2U;

        /// <summary>`CompOpAttachSwapchainVmo` flag requesting `UI.COMP` to allocate the root swapchain VMO and return a derived RW client grant.</summary>
        public const uint AttachFlagServerAlloc = 1U;

        /// <summary>UI.COMP RPC opcode compositing all active windows and presenting the next double-buffered desktop frame.</summary>
        public const uint CompOpPresentWindow = 3U;

        /// <summary>UI.COMP RPC opcode destroying a client window and releasing its swapchain VMO grants.</summary>
        public const uint CompOpDestroyWindow = 4U;

        /// <summary>UI.COMP RPC opcode querying active window count, composited frame count, last frame digest, and GPU reconnect stats.</summary>
        public const uint CompOpQueryStats = 5U;

        /// <summary>UI.COMP RPC opcode delivering pointer coordinates and button state for window hit-testing, focus, and Z-order raise.</summary>
        public const uint CompOpPointerInput = 6U;

        /// <summary>UI.COMP RPC opcode querying composited frame count, partial-damage frame count, and recent/max frame cycle pacing counters.</summary>
        public const uint CompOpQueryPacingStats = 7U;

        /// <summary>UI.COMP RPC opcode writing 128-byte active window records into a caller-transferred output VMO grant.</summary>
        public const uint CompOpListWindows = 8U;

        /// <summary>UI.COMP RPC opcode focusing and raising a window by its one-based identifier.</summary>
        public const uint CompOpFocusWindow = 9U;

        /// <summary>UI.COMP RPC opcode moving a window to new screen coordinates ((y &lt;&lt; 32) | x).</summary>
        public const uint CompOpMoveWindow = 10U;

        /// <summary>UI.COMP RPC opcode updating a window visible extent ((h &lt;&lt; 32) | w).</summary>
        public const uint CompOpResizeWindow = 11U;

        /// <summary>UI.COMP RPC opcode closing any active window by its one-based identifier.</summary>
        public const uint CompOpCloseWindow = 12U;

        /// <summary>UI.COMP RPC opcode compositing and presenting any pending desktop, cursor, or window-chrome damage.</summary>
        public const uint CompOpPresentDesktop = 13U;

        /// <summary>UI.COMP RPC opcode querying active desktop width, height, HiDPI UI scale, cursor coordinates, and focused window identifier.</summary>
        public const uint CompOpQueryDesktopGeometry = 14U;

        /// <summary>UI.COMP RPC opcode delivering a keyboard press or release event to the currently focused client window.</summary>
        public const uint CompOpKeyInput = 15U;

        /// <summary>UI.COMP RPC opcode popping one queued input or window lifecycle event for the calling client session.</summary>
        public const uint CompOpPollEvent = 16U;

        /// <summary>UI.COMP RPC opcode attaching a 4 KB SPSC event ring VMO and wake channel endpoint for tickless event delivery.</summary>
        public const uint CompOpSubscribeEvents = 17U;

        /// <summary>UI.COMP RPC opcode updating an existing window UTF-8 title staged in the session ring path buffer or inline words.</summary>
        public const uint CompOpSetWindowTitle = 18U;

        /// <summary>UI.COMP RPC opcode selecting the active interactive desktop chrome theme preset.</summary>
        public const uint CompOpSetTheme = 19U;

        /// <summary>UI.COMP RPC opcode querying active display dimensions, refresh rate, display count, scale factor, and present sequence.</summary>
        public const uint CompOpQueryDisplayInfo = 20U;

        /// <summary>UI.COMP RPC opcode applying a Desktop GUI v1 window state transition or Always on top toggle.</summary>
        public const uint CompOpSetWindowState = 21U;

        /// <summary>UI.COMP RPC opcode assigning or clearing a lifetime-bound numbered switcher pin (1..9) on a window.</summary>
        public const uint CompOpSetWindowPin = 22U;

        /// <summary>UI.COMP RPC opcode moving a window to another linked workspace without changing the active workspace.</summary>
        public const uint CompOpSetWindowWorkspace = 23U;

        /// <summary>UI.COMP RPC opcode querying, switching, creating, renaming, or removing empty linked workspaces.</summary>
        public const uint CompOpManageWorkspace = 24U;

        /// <summary>UI.COMP RPC opcode updating window parent/group relations, shared title bar rects, or attention requests.</summary>
        public const uint CompOpSetWindowRelation = 25U;

        /// <summary>UI.COMP RPC opcode adjusting or centering Flush split dividers in the active workspace.</summary>
        public const uint CompOpAdjustFlushDivider = 26U;

        /// <summary>UI.COMP RPC opcode configuring Open Edge reserved display insets and registering the shell action subscriber.</summary>
        public const uint CompOpSetShellInsets = 27U;

        /// <summary>UI.COMP RPC opcode routing pointer scroll wheel deltas to the window under the cursor without raising or focusing it.</summary>
        public const uint CompOpPointerWheel = 28U;

        /// <summary>UI.COMP RPC opcode enabling or releasing relative pointer capture on a focused window (arg0 = winId, arg1 = 1 enable or 0 release).</summary>
        public const uint CompOpSetPointerCapture = 30U;

        /// <summary>UI.COMP RPC opcode sending a liveness ping (flags = 0), owner pong (flags = 1), or querying responsiveness (flags = 2).</summary>
        public const uint CompOpPingClient = 31U;

        /// <summary>UI.COMP RPC opcode setting (flags = 0, arg0 = 10..100 percent) or querying (flags = 1) compositor display dimming brightness.</summary>
        public const uint CompOpSetBrightness = 32U;

        /// <summary>Window creation flag marking a chromeless pinned surface such as the desktop top telemetry bar.</summary>
        public const uint WindowFlagChromeless = 1U;

        /// <summary>Window creation flag enabling shared title bar interactive regions drawn by the client.</summary>
        public const uint WindowFlagSharedTitleBar = 2U;

        /// <summary>Window creation flag designating application-drawn custom chrome without server title bar rendering.</summary>
        public const uint WindowFlagCustomChrome = 4U;

        /// <summary>Window flag pinning a window into the Always on top stacking layer above normal windows.</summary>
        public const uint WindowFlagAlwaysOnTop = 8U;

        /// <summary>Window flag marking a parent-blocking modal dialog.</summary>
        public const uint WindowFlagModal = 16U;

        /// <summary>Window flag marking a non-blocking modeless tool window stacked above its owner.</summary>
        public const uint WindowFlagModelessTool = 32U;

        /// <summary>Window flag marking a transient popup or context menu surface.</summary>
        public const uint WindowFlagPopupMenu = 64U;

        /// <summary>Privileged window flag reserving the topmost trusted permission prompt layer.</summary>
        public const uint WindowFlagTrustedOverlay = 128U;

        /// <summary>Privileged window flag reserving the shell overlay layer such as Open Edge and Start.</summary>
        public const uint WindowFlagShellOverlay = 256U;

        /// <summary>Window flag marking borderless fullscreen presentation hiding chrome and Open Edge.</summary>
        public const uint WindowFlagBorderlessFullscreen = 512U;

        /// <summary>Window flag enabling SrcOver alpha blending during compositor scanout blitting.</summary>
        public const uint WindowFlagTransparent = 1024U;

        /// <summary>Window state value indicating a free-floating window.</summary>
        public const uint WindowStateFloating = 0U;

        /// <summary>Window state value indicating a maximized window filling the display.</summary>
        public const uint WindowStateMaximized = 1U;

        /// <summary>Window state value indicating a hidden minimized window.</summary>
        public const uint WindowStateMinimized = 2U;

        /// <summary>Window state value indicating a left-half Flush split snap.</summary>
        public const uint WindowStateSnapLeft = 3U;

        /// <summary>Window state value indicating a right-half Flush split snap.</summary>
        public const uint WindowStateSnapRight = 4U;

        /// <summary>Window state value indicating a top-left quadrant Flush split snap.</summary>
        public const uint WindowStateSnapTopLeft = 5U;

        /// <summary>Window state value indicating a top-right quadrant Flush split snap.</summary>
        public const uint WindowStateSnapTopRight = 6U;

        /// <summary>Window state value indicating a bottom-left quadrant Flush split snap.</summary>
        public const uint WindowStateSnapBottomLeft = 7U;

        /// <summary>Window state value indicating a bottom-right quadrant Flush split snap.</summary>
        public const uint WindowStateSnapBottomRight = 8U;

        /// <summary>Window state value indicating borderless fullscreen presentation.</summary>
        public const uint WindowStateFullscreen = 9U;

        /// <summary>Window state action restoring one placement history step backward.</summary>
        public const uint WindowActionRestoreStep = 0U;

        /// <summary>Window state action maximizing the window to the active display.</summary>
        public const uint WindowActionMaximize = 1U;

        /// <summary>Window state action minimizing the window.</summary>
        public const uint WindowActionMinimize = 2U;

        /// <summary>Window state action snapping the window to the left half.</summary>
        public const uint WindowActionSnapLeft = 3U;

        /// <summary>Window state action snapping the window to the right half.</summary>
        public const uint WindowActionSnapRight = 4U;

        /// <summary>Window state action snapping the window to the top-left quadrant.</summary>
        public const uint WindowActionSnapTopLeft = 5U;

        /// <summary>Window state action snapping the window to the top-right quadrant.</summary>
        public const uint WindowActionSnapTopRight = 6U;

        /// <summary>Window state action snapping the window to the bottom-left quadrant.</summary>
        public const uint WindowActionSnapBottomLeft = 7U;

        /// <summary>Window state action snapping the window to the bottom-right quadrant.</summary>
        public const uint WindowActionSnapBottomRight = 8U;

        /// <summary>Window state action entering borderless fullscreen presentation.</summary>
        public const uint WindowActionFullscreen = 9U;

        /// <summary>Window state action toggling the Always on top layer flag.</summary>
        public const uint WindowActionToggleAlwaysOnTop = 10U;

        /// <summary>Window state action exiting borderless fullscreen back to the prior state.</summary>
        public const uint WindowActionExitFullscreen = 11U;

        /// <summary>Workspace management sub-operation querying active workspace metadata.</summary>
        public const uint WorkspaceOpQuery = 0U;

        /// <summary>Workspace management sub-operation switching linked displays to an explicit workspace index.</summary>
        public const uint WorkspaceOpSwitchTo = 1U;

        /// <summary>Workspace management sub-operation stepping linked displays by a signed delta.</summary>
        public const uint WorkspaceOpSwitchDelta = 2U;

        /// <summary>Workspace management sub-operation creating a new linked workspace.</summary>
        public const uint WorkspaceOpCreate = 3U;

        /// <summary>Workspace management sub-operation renaming an existing workspace.</summary>
        public const uint WorkspaceOpRename = 4U;

        /// <summary>Workspace management sub-operation removing an empty workspace.</summary>
        public const uint WorkspaceOpRemoveEmpty = 5U;

        /// <summary>Workspace management sub-operation querying the active workspace at zero-based ordinal rank <c>arg0</c> across sparse workspace identifiers.</summary>
        public const uint WorkspaceOpQueryAt = 6U;

        /// <summary>Flush split axis selecting the shared vertical column divider.</summary>
        public const uint FlushAxisVertical = 0U;

        /// <summary>Flush split axis selecting the left column horizontal divider.</summary>
        public const uint FlushAxisHorizontalLeft = 1U;

        /// <summary>Flush split axis selecting the right column horizontal divider.</summary>
        public const uint FlushAxisHorizontalRight = 2U;

        /// <summary>Flush split axis centering the vertical divider at 50 percent.</summary>
        public const uint FlushAxisCenterVertical = 3U;

        /// <summary>Flush split axis centering both horizontal dividers at 50 percent.</summary>
        public const uint FlushAxisCenterHorizontal = 4U;

        /// <summary>Flush split axis centering all dividers into equal quadrants.</summary>
        public const uint FlushAxisCenterAll = 5U;

        /// <summary>Relation sub-operation assigning parent window, modal flag, and application group tag.</summary>
        public const uint WindowRelationOpSet = 0U;

        /// <summary>Relation sub-operation defining the interactive application control rectangle inside a shared title bar.</summary>
        public const uint WindowRelationOpSharedRect = 1U;

        /// <summary>Relation sub-operation updating a window attention request without stealing focus.</summary>
        public const uint WindowRelationOpAttention = 2U;

        /// <summary>Extended window metadata flag indicating an active attention request.</summary>
        public const uint WindowMetaFlagAttention = 1U;

        /// <summary>Extended window metadata flag indicating Always on top stacking.</summary>
        public const uint WindowMetaFlagAlwaysOnTop = 2U;

        /// <summary>Extended window metadata flag indicating a minimized window.</summary>
        public const uint WindowMetaFlagMinimized = 4U;

        /// <summary>Extended window metadata flag indicating temporary display-disconnect displacement.</summary>
        public const uint WindowMetaFlagDisplaced = 8U;

        /// <summary>Extended window metadata flag indicating that the window currently holds keyboard focus.</summary>
        public const uint WindowMetaFlagFocused = 16U;

        /// <summary>Built-in dark slate and sky interactive desktop theme preset.</summary>
        public const uint CompThemeSlateDark = 0U;

        /// <summary>Built-in deep midnight indigo interactive desktop theme preset.</summary>
        public const uint CompThemeMidnightIndigo = 1U;

        /// <summary>Built-in crisp light graphite interactive desktop theme preset.</summary>
        public const uint CompThemeGraphiteLight = 2U;

        /// <summary>Key input flag indicating a key release event rather than a key press.</summary>
        public const uint CompKeyFlagRelease = 1U;

        /// <summary>Compositor client event kind indicating no event is pending.</summary>
        public const uint CompEventNone = 0U;

        /// <summary>Compositor client event kind for window-local pointer motion (Param0 = X, Param1 = Y, Param2 = buttons, Param3 = modifiers).</summary>
        public const uint CompEventPointerMove = 1U;

        /// <summary>Compositor client event kind for window-local pointer button press (Param0 = X, Param1 = Y, Param2 = button, Param3 = buttons).</summary>
        public const uint CompEventPointerDown = 2U;

        /// <summary>Compositor client event kind for window-local pointer button release (Param0 = X, Param1 = Y, Param2 = button, Param3 = buttons).</summary>
        public const uint CompEventPointerUp = 3U;

        /// <summary>Compositor client event kind when the pointer leaves a window surface (Param0 = buttons).</summary>
        public const uint CompEventPointerLeave = 4U;

        /// <summary>Compositor client event kind for pointer scroll wheel input (Param0 = signed deltaX, Param1 = signed deltaY, Param2 = modifiers).</summary>
        public const uint CompEventPointerWheel = 5U;

        /// <summary>Compositor client event kind for keyboard key press (Param0 = keyCode, Param1 = modifiers, Param2 = unicodeChar).</summary>
        public const uint CompEventKeyDown = 6U;

        /// <summary>Compositor client event kind for keyboard key release (Param0 = keyCode, Param1 = modifiers, Param2 = unicodeChar).</summary>
        public const uint CompEventKeyUp = 7U;

        /// <summary>Compositor client event kind when a window gains or loses keyboard focus (Param0 = 1 focused or 0 unfocused).</summary>
        public const uint CompEventFocusChanged = 8U;

        /// <summary>Compositor client event kind when a window position changes (Param0 = x, Param1 = y).</summary>
        public const uint CompEventMoved = 9U;

        /// <summary>Compositor client event kind when a window size or DPI scale changes (Param0 = width, Param1 = height, Param2 = uiScale).</summary>
        public const uint CompEventResized = 10U;

        /// <summary>Compositor client event kind requesting that the owning client close its window.</summary>
        public const uint CompEventCloseRequested = 11U;

        /// <summary>Compositor event kind requesting the window menu for a target window.</summary>
        public const uint CompEventWindowMenuRequested = 12U;

        /// <summary>Compositor event kind delivering a privileged shell action notification (Param0 = ShellAction*).</summary>
        public const uint CompEventShellAction = 13U;

        /// <summary>Compositor event kind notifying a window owner of a state transition (Param0 = state, Param1 = flags).</summary>
        public const uint CompEventStateChanged = 14U;

        /// <summary>Compositor event kind delivering relative pointer motion while captured (Param0 = signed dx, Param1 = signed dy, Param2 = buttons, Param3 = modifiers).</summary>
        public const uint CompEventPointerRelative = 15U;

        /// <summary>Compositor event kind notifying a window owner when pointer capture changes (Param0 = 1 captured or 0 released).</summary>
        public const uint CompEventCaptureChanged = 16U;

        /// <summary>Compositor event kind requesting a liveness pong echo from a window owner (Param0 = nonce).</summary>
        public const uint CompEventPing = 17U;

        /// <summary>Compositor event kind notifying a window owner of an active theme preset change (Param0 = themeId).</summary>
        public const uint CompEventThemeChanged = 18U;

        /// <summary>Shell action toggling the Start panel over Open Edge.</summary>
        public const uint ShellActionToggleStart = 1U;

        /// <summary>Shell action opening the Alt + Tab window switcher overlay.</summary>
        public const uint ShellActionSwitcherOpen = 2U;

        /// <summary>Shell action stepping selection inside the Alt + Tab switcher (Param1 = signed delta).</summary>
        public const uint ShellActionSwitcherStep = 3U;

        /// <summary>Shell action committing the active Alt + Tab switcher selection.</summary>
        public const uint ShellActionSwitcherCommit = 4U;

        /// <summary>Shell action cancelling the Alt + Tab switcher without altering focus history.</summary>
        public const uint ShellActionSwitcherCancel = 5U;

        /// <summary>Shell action jumping to a numbered switcher pin (Param1 = pin 1..9).</summary>
        public const uint ShellActionSwitcherPinJump = 6U;

        /// <summary>Shell action toggling the Super + Tab workspace overview.</summary>
        public const uint ShellActionWorkspaceOverview = 7U;

        /// <summary>Shell action reporting a linked workspace switch (Param1 = active workspace id).</summary>
        public const uint ShellActionWorkspaceChanged = 8U;

        /// <summary>Shell action reporting a background attention flag change (Param1 = window id, Param2 = active).</summary>
        public const uint ShellActionAttentionChanged = 9U;

        /// <summary>Shell action requesting temporary reveal of Open Edge over a maximized window.</summary>
        public const uint ShellActionRevealOpenEdge = 10U;

        /// <summary>Shell action signalling fullscreen recovery and input-capture release (Param1 = targetWinId, Param2 = flags: bit 0 wasFullscreen, bit 1 wasCaptured, bit 2 isStalled).</summary>
        public const uint ShellActionFullscreenRecovery = 11U;

        /// <summary>Shell action signalling a change to window list membership, state, or pin assignment.</summary>
        public const uint ShellActionWindowListChanged = 12U;

        /// <summary>Shell action signalling a live display geometry or HiDPI scale change (Param1 = (height &lt;&lt; 16) | width, Param2 = uiScale).</summary>
        public const uint ShellActionDisplayChanged = 13U;

        /// <summary>Magic signature validating an initialized 4 KB UI.COMP SPSC client event ring VMO.</summary>
        public const ulong CompEventRingMagic = 0xBA5A174556454E54UL;

        /// <summary>Wire version of the 4 KB UI.COMP SPSC client event ring header.</summary>
        public const uint CompEventRingVersion = 1U;

        /// <summary>Slot capacity of the 4 KB UI.COMP SPSC client event ring (64 entries of 32 bytes).</summary>
        public const uint CompEventRingSlots = 64U;

        /// <summary>Power-of-two index mask for the 64-slot UI.COMP SPSC client event ring.</summary>
        public const uint CompEventRingSlotMask = 63U;

        /// <summary>Byte offset from the start of a 4 KB event ring VMO to slot 0.</summary>
        public const ulong CompEventRingSlotsOffset = 64UL;

        /// <summary>Byte stride of one compositor event slot inside the 4 KB event ring VMO.</summary>
        public const ulong CompEventSlotStride = 32UL;

        /// <summary>Vulkan command packet opcode beginning a rendering pass on a registered target image (24 bytes).</summary>
        public const uint VkCmdBeginRendering = 1U;

        /// <summary>Vulkan command packet opcode clearing a clipped axis-aligned rectangle (32 bytes).</summary>
        public const uint VkCmdClearColorRect = 2U;

        /// <summary>Vulkan command packet opcode rasterizing a deterministic integer-barycentric gradient triangle (48 bytes).</summary>
        public const uint VkCmdDrawGradientTriangle = 3U;

        /// <summary>Vulkan command packet opcode blitting a clipped source image region into the active render target (40 bytes).</summary>
        public const uint VkCmdBlitImage = 4U;

        /// <summary>Vulkan command packet opcode executing a deterministic compute-style XOR tile fill (32 bytes).</summary>
        public const uint VkCmdComputeXorPattern = 5U;

        /// <summary>Vulkan command packet opcode issuing an explicit memory pipeline barrier (16 bytes).</summary>
        public const uint VkCmdPipelineBarrier = 6U;

        /// <summary>Vulkan command packet opcode ending the active rendering pass (16 bytes).</summary>
        public const uint VkCmdEndRendering = 7U;

        /// <summary>Vulkan command packet opcode configuring the active render-pass scissor clip rectangle (24 bytes).</summary>
        public const uint VkCmdSetScissor = 8U;

        /// <summary>Vulkan command packet opcode rasterizing an anti-aliased SDF rounded rectangle with optional border (48 bytes).</summary>
        public const uint VkCmdDrawRoundedRect = 9U;

        /// <summary>Vulkan command packet opcode rasterizing an exterior-only soft rounded drop shadow (48 bytes).</summary>
        public const uint VkCmdDrawBoxShadow = 10U;

        /// <summary>Vulkan command packet opcode rasterizing a clipped linear-gradient rectangle with optional corner rounding (48 bytes).</summary>
        public const uint VkCmdDrawLinearGradientRect = 11U;

        /// <summary>Vulkan command packet opcode blitting an R8_UNORM alpha coverage mask or glyph tile with BGRA tint (40 bytes).</summary>
        public const uint VkCmdBlitAlphaMask = 12U;

        /// <summary>Vulkan command packet opcode blitting a scaled and optionally tinted BGRA8888 source rectangle with nearest or bilinear filtering (56 bytes).</summary>
        public const uint VkCmdBlitImageScaled = 13U;

        /// <summary>Vulkan command packet opcode rasterizing a scissor-clipped anti-aliased round-cap line segment (40 bytes).</summary>
        public const uint VkCmdDrawLine = 14U;

        /// <summary>Vulkan command packet opcode pushing an intersected child scissor clip rectangle onto the render-pass clip stack (24 bytes).</summary>
        public const uint VkCmdPushScissor = 15U;

        /// <summary>Vulkan command packet opcode popping the top scissor clip rectangle from the render-pass clip stack (16 bytes).</summary>
        public const uint VkCmdPopScissor = 16U;

        /// <summary>Writes a 24-byte VkCmdBeginRendering packet into <paramref name="bufVaddr"/> at <paramref name="offset"/>.</summary>
        /// <param name="bufVaddr">Writable command buffer virtual base address.</param>
        /// <param name="offset">Current 8-byte-aligned byte cursor inside the command buffer.</param>
        /// <param name="targetImageId">Registered target image identifier.</param>
        /// <param name="loadOp">Zero to preserve existing pixels, or 1 to clear the entire target image.</param>
        /// <param name="clearColorBgra">32-bit B8G8R8A8 clear color value.</param>
        /// <returns>Updated byte offset after writing the packet.</returns>
        public static ulong WriteCmdBeginRendering(ulong bufVaddr, ulong offset, uint targetImageId, uint loadOp, uint clearColorBgra)
        {
            uint* p = (uint*)(bufVaddr + offset);
            p[0] = VkCmdBeginRendering;
            p[1] = 24U;
            p[2] = targetImageId;
            p[3] = loadOp;
            p[4] = clearColorBgra;
            p[5] = 0U;
            return offset + 24UL;
        }

        /// <summary>Writes a 32-byte VkCmdClearColorRect packet into <paramref name="bufVaddr"/> at <paramref name="offset"/>.</summary>
        /// <param name="bufVaddr">Writable command buffer virtual base address.</param>
        /// <param name="offset">Current 8-byte-aligned byte cursor inside the command buffer.</param>
        /// <param name="x">Left pixel coordinate.</param>
        /// <param name="y">Top pixel coordinate.</param>
        /// <param name="width">Rectangle width in pixels.</param>
        /// <param name="height">Rectangle height in pixels.</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 fill color.</param>
        /// <returns>Updated byte offset after writing the packet.</returns>
        public static ulong WriteCmdClearColorRect(ulong bufVaddr, ulong offset, uint x, uint y, uint width, uint height, uint colorBgra)
        {
            uint* p = (uint*)(bufVaddr + offset);
            p[0] = VkCmdClearColorRect;
            p[1] = 32U;
            p[2] = x;
            p[3] = y;
            p[4] = width;
            p[5] = height;
            p[6] = colorBgra;
            p[7] = 0U;
            return offset + 32UL;
        }

        /// <summary>Writes a 48-byte VkCmdDrawGradientTriangle packet into <paramref name="bufVaddr"/> at <paramref name="offset"/>.</summary>
        /// <param name="bufVaddr">Writable command buffer virtual base address.</param>
        /// <param name="offset">Current 8-byte-aligned byte cursor inside the command buffer.</param>
        /// <param name="x0">First vertex X coordinate.</param>
        /// <param name="y0">First vertex Y coordinate.</param>
        /// <param name="color0Bgra">First vertex B8G8R8A8 color.</param>
        /// <param name="x1">Second vertex X coordinate.</param>
        /// <param name="y1">Second vertex Y coordinate.</param>
        /// <param name="color1Bgra">Second vertex B8G8R8A8 color.</param>
        /// <param name="x2">Third vertex X coordinate.</param>
        /// <param name="y2">Third vertex Y coordinate.</param>
        /// <param name="color2Bgra">Third vertex B8G8R8A8 color.</param>
        /// <returns>Updated byte offset after writing the packet.</returns>
        public static ulong WriteCmdDrawGradientTriangle(
            ulong bufVaddr,
            ulong offset,
            int x0,
            int y0,
            uint color0Bgra,
            int x1,
            int y1,
            uint color1Bgra,
            int x2,
            int y2,
            uint color2Bgra)
        {
            uint* p = (uint*)(bufVaddr + offset);
            p[0] = VkCmdDrawGradientTriangle;
            p[1] = 48U;
            p[2] = (uint)x0;
            p[3] = (uint)y0;
            p[4] = color0Bgra;
            p[5] = (uint)x1;
            p[6] = (uint)y1;
            p[7] = color1Bgra;
            p[8] = (uint)x2;
            p[9] = (uint)y2;
            p[10] = color2Bgra;
            p[11] = 0U;
            return offset + 48UL;
        }

        /// <summary>Writes a 40-byte VkCmdBlitImage packet into <paramref name="bufVaddr"/> at <paramref name="offset"/>.</summary>
        /// <param name="bufVaddr">Writable command buffer virtual base address.</param>
        /// <param name="offset">Current 8-byte-aligned byte cursor inside the command buffer.</param>
        /// <param name="srcImageId">Registered source image identifier.</param>
        /// <param name="blendMode">Zero for opaque row copy, 1 for straight-alpha SrcOver, or 2 for premultiplied SrcOver.</param>
        /// <param name="srcX">Source region left X coordinate.</param>
        /// <param name="srcY">Source region top Y coordinate.</param>
        /// <param name="dstX">Destination region left X coordinate.</param>
        /// <param name="dstY">Destination region top Y coordinate.</param>
        /// <param name="width">Blit width in pixels.</param>
        /// <param name="height">Blit height in pixels.</param>
        /// <returns>Updated byte offset after writing the packet.</returns>
        public static ulong WriteCmdBlitImage(
            ulong bufVaddr,
            ulong offset,
            uint srcImageId,
            uint blendMode,
            uint srcX,
            uint srcY,
            uint dstX,
            uint dstY,
            uint width,
            uint height)
        {
            uint* p = (uint*)(bufVaddr + offset);
            p[0] = VkCmdBlitImage;
            p[1] = 40U;
            p[2] = srcImageId;
            p[3] = blendMode;
            p[4] = srcX;
            p[5] = srcY;
            p[6] = dstX;
            p[7] = dstY;
            p[8] = width;
            p[9] = height;
            return offset + 40UL;
        }

        /// <summary>Writes a 32-byte VkCmdComputeXorPattern packet into <paramref name="bufVaddr"/> at <paramref name="offset"/>.</summary>
        /// <param name="bufVaddr">Writable command buffer virtual base address.</param>
        /// <param name="offset">Current 8-byte-aligned byte cursor inside the command buffer.</param>
        /// <param name="x">Region left X coordinate.</param>
        /// <param name="y">Region top Y coordinate.</param>
        /// <param name="width">Region width in pixels.</param>
        /// <param name="height">Region height in pixels.</param>
        /// <param name="seedMask">Deterministic 32-bit pattern bias.</param>
        /// <returns>Updated byte offset after writing the packet.</returns>
        public static ulong WriteCmdComputeXorPattern(ulong bufVaddr, ulong offset, uint x, uint y, uint width, uint height, uint seedMask)
        {
            uint* p = (uint*)(bufVaddr + offset);
            p[0] = VkCmdComputeXorPattern;
            p[1] = 32U;
            p[2] = x;
            p[3] = y;
            p[4] = width;
            p[5] = height;
            p[6] = seedMask;
            p[7] = 0U;
            return offset + 32UL;
        }

        /// <summary>Writes a 16-byte VkCmdPipelineBarrier packet into <paramref name="bufVaddr"/> at <paramref name="offset"/>.</summary>
        /// <param name="bufVaddr">Writable command buffer virtual base address.</param>
        /// <param name="offset">Current 8-byte-aligned byte cursor inside the command buffer.</param>
        /// <param name="srcStageMask">Source pipeline stage mask.</param>
        /// <param name="dstStageMask">Destination pipeline stage mask.</param>
        /// <returns>Updated byte offset after writing the packet.</returns>
        public static ulong WriteCmdPipelineBarrier(ulong bufVaddr, ulong offset, uint srcStageMask, uint dstStageMask)
        {
            uint* p = (uint*)(bufVaddr + offset);
            p[0] = VkCmdPipelineBarrier;
            p[1] = 16U;
            p[2] = srcStageMask;
            p[3] = dstStageMask;
            return offset + 16UL;
        }

        /// <summary>Writes a 16-byte VkCmdEndRendering packet into <paramref name="bufVaddr"/> at <paramref name="offset"/>.</summary>
        /// <param name="bufVaddr">Writable command buffer virtual base address.</param>
        /// <param name="offset">Current 8-byte-aligned byte cursor inside the command buffer.</param>
        /// <param name="flags">Optional end-of-pass flags.</param>
        /// <returns>Updated byte offset after writing the packet.</returns>
        public static ulong WriteCmdEndRendering(ulong bufVaddr, ulong offset, uint flags)
        {
            uint* p = (uint*)(bufVaddr + offset);
            p[0] = VkCmdEndRendering;
            p[1] = 16U;
            p[2] = flags;
            p[3] = 0U;
            return offset + 16UL;
        }

        /// <summary>Writes a 24-byte VkCmdSetScissor packet into <paramref name="bufVaddr"/> at <paramref name="offset"/>.</summary>
        /// <param name="bufVaddr">Writable command buffer virtual base address.</param>
        /// <param name="offset">Current 8-byte-aligned byte cursor inside the command buffer.</param>
        /// <param name="x">Scissor left X coordinate in pixels.</param>
        /// <param name="y">Scissor top Y coordinate in pixels.</param>
        /// <param name="width">Scissor width in pixels (0 resets scissor to full target bounds).</param>
        /// <param name="height">Scissor height in pixels (0 resets scissor to full target bounds).</param>
        /// <returns>Updated byte offset after writing the packet.</returns>
        public static ulong WriteCmdSetScissor(ulong bufVaddr, ulong offset, uint x, uint y, uint width, uint height)
        {
            uint* p = (uint*)(bufVaddr + offset);
            p[0] = VkCmdSetScissor;
            p[1] = 24U;
            p[2] = x;
            p[3] = y;
            p[4] = width;
            p[5] = height;
            return offset + 24UL;
        }

        /// <summary>Writes a 48-byte VkCmdDrawRoundedRect packet into <paramref name="bufVaddr"/> at <paramref name="offset"/>.</summary>
        /// <param name="bufVaddr">Writable command buffer virtual base address.</param>
        /// <param name="offset">Current 8-byte-aligned byte cursor inside the command buffer.</param>
        /// <param name="x">Rectangle left X coordinate in pixels.</param>
        /// <param name="y">Rectangle top Y coordinate in pixels.</param>
        /// <param name="width">Rectangle width in pixels.</param>
        /// <param name="height">Rectangle height in pixels.</param>
        /// <param name="radiusPx">Uniform corner radius in pixels.</param>
        /// <param name="borderPx">Inner border thickness in pixels (0 for fill only).</param>
        /// <param name="fillBgra">32-bit B8G8R8A8 interior fill color.</param>
        /// <param name="borderBgra">32-bit B8G8R8A8 border stroke color.</param>
        /// <param name="flags">Optional corner bitmask flags (0 = all corners rounded, 1 = top corners only, 2 = bottom corners only).</param>
        /// <returns>Updated byte offset after writing the packet.</returns>
        public static ulong WriteCmdDrawRoundedRect(
            ulong bufVaddr,
            ulong offset,
            int x,
            int y,
            uint width,
            uint height,
            uint radiusPx,
            uint borderPx,
            uint fillBgra,
            uint borderBgra,
            uint flags = 0U)
        {
            uint* p = (uint*)(bufVaddr + offset);
            p[0] = VkCmdDrawRoundedRect;
            p[1] = 48U;
            p[2] = (uint)x;
            p[3] = (uint)y;
            p[4] = width;
            p[5] = height;
            p[6] = radiusPx;
            p[7] = borderPx;
            p[8] = fillBgra;
            p[9] = borderBgra;
            p[10] = flags;
            p[11] = 0U;
            return offset + 48UL;
        }

        /// <summary>Writes a 48-byte VkCmdDrawBoxShadow packet into <paramref name="bufVaddr"/> at <paramref name="offset"/>.</summary>
        /// <param name="bufVaddr">Writable command buffer virtual base address.</param>
        /// <param name="offset">Current 8-byte-aligned byte cursor inside the command buffer.</param>
        /// <param name="x">Casting box left X coordinate in pixels.</param>
        /// <param name="y">Casting box top Y coordinate in pixels.</param>
        /// <param name="width">Casting box width in pixels.</param>
        /// <param name="height">Casting box height in pixels.</param>
        /// <param name="radiusPx">Casting box corner radius in pixels.</param>
        /// <param name="blurPx">Gaussian shadow blur radius in pixels.</param>
        /// <param name="spreadPx">Signed outward shadow spread in pixels.</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 shadow color including alpha.</param>
        /// <param name="offsetX">Horizontal shadow offset in pixels.</param>
        /// <param name="offsetY">Vertical shadow offset in pixels.</param>
        /// <returns>Updated byte offset after writing the packet.</returns>
        public static ulong WriteCmdDrawBoxShadow(
            ulong bufVaddr,
            ulong offset,
            int x,
            int y,
            uint width,
            uint height,
            uint radiusPx,
            uint blurPx,
            int spreadPx,
            uint colorBgra,
            int offsetX,
            int offsetY)
        {
            uint* p = (uint*)(bufVaddr + offset);
            p[0] = VkCmdDrawBoxShadow;
            p[1] = 48U;
            p[2] = (uint)x;
            p[3] = (uint)y;
            p[4] = width;
            p[5] = height;
            p[6] = radiusPx;
            p[7] = blurPx;
            p[8] = (uint)spreadPx;
            p[9] = colorBgra;
            p[10] = ((uint)(offsetY & 0xFFFF) << 16) | (uint)(offsetX & 0xFFFF);
            p[11] = 0U;
            return offset + 48UL;
        }

        /// <summary>Writes a 48-byte VkCmdDrawLinearGradientRect packet into <paramref name="bufVaddr"/> at <paramref name="offset"/>.</summary>
        /// <param name="bufVaddr">Writable command buffer virtual base address.</param>
        /// <param name="offset">Current 8-byte-aligned byte cursor inside the command buffer.</param>
        /// <param name="x">Rectangle left X coordinate in pixels.</param>
        /// <param name="y">Rectangle top Y coordinate in pixels.</param>
        /// <param name="width">Rectangle width in pixels.</param>
        /// <param name="height">Rectangle height in pixels.</param>
        /// <param name="startBgra">Start edge B8G8R8A8 color (top or left).</param>
        /// <param name="endBgra">End edge B8G8R8A8 color (bottom or right).</param>
        /// <param name="radiusPx">Optional corner radius in pixels (0 for sharp rectangle).</param>
        /// <param name="flags">Gradient orientation, blend, and corner flags (`VkGradFlag*`).</param>
        /// <returns>Updated byte offset after writing the packet.</returns>
        public static ulong WriteCmdDrawLinearGradientRect(
            ulong bufVaddr,
            ulong offset,
            int x,
            int y,
            uint width,
            uint height,
            uint startBgra,
            uint endBgra,
            uint radiusPx = 0U,
            uint flags = 0U)
        {
            uint* p = (uint*)(bufVaddr + offset);
            p[0] = VkCmdDrawLinearGradientRect;
            p[1] = 48U;
            p[2] = (uint)x;
            p[3] = (uint)y;
            p[4] = width;
            p[5] = height;
            p[6] = startBgra;
            p[7] = endBgra;
            p[8] = radiusPx;
            p[9] = flags;
            p[10] = 0U;
            p[11] = 0U;
            return offset + 48UL;
        }

        /// <summary>Writes a 40-byte VkCmdBlitAlphaMask packet into <paramref name="bufVaddr"/> at <paramref name="offset"/>.</summary>
        /// <param name="bufVaddr">Writable command buffer virtual base address.</param>
        /// <param name="offset">Current 8-byte-aligned byte cursor inside the command buffer.</param>
        /// <param name="srcImageId">Registered R8_UNORM coverage mask or glyph atlas image identifier.</param>
        /// <param name="tintBgra">32-bit B8G8R8A8 foreground tint color including alpha.</param>
        /// <param name="srcX">Source region left X coordinate.</param>
        /// <param name="srcY">Source region top Y coordinate.</param>
        /// <param name="dstX">Destination region left X coordinate.</param>
        /// <param name="dstY">Destination region top Y coordinate.</param>
        /// <param name="width">Blit width in pixels.</param>
        /// <param name="height">Blit height in pixels.</param>
        /// <returns>Updated byte offset after writing the packet.</returns>
        public static ulong WriteCmdBlitAlphaMask(
            ulong bufVaddr,
            ulong offset,
            uint srcImageId,
            uint tintBgra,
            uint srcX,
            uint srcY,
            int dstX,
            int dstY,
            uint width,
            uint height)
        {
            uint* p = (uint*)(bufVaddr + offset);
            p[0] = VkCmdBlitAlphaMask;
            p[1] = 40U;
            p[2] = srcImageId;
            p[3] = tintBgra;
            p[4] = srcX;
            p[5] = srcY;
            p[6] = (uint)dstX;
            p[7] = (uint)dstY;
            p[8] = width;
            p[9] = height;
            return offset + 40UL;
        }

        /// <summary>Writes a 56-byte VkCmdBlitImageScaled packet into <paramref name="bufVaddr"/> at <paramref name="offset"/>.</summary>
        /// <param name="bufVaddr">Writable command buffer virtual base address.</param>
        /// <param name="offset">Current 8-byte-aligned byte cursor inside the command buffer.</param>
        /// <param name="srcImageId">Registered BGRA8888 source image identifier.</param>
        /// <param name="blendMode">Blend mode (`VkBlendOpaque`, `VkBlendSrcOver`, or `VkBlendPremultiplied`).</param>
        /// <param name="filterMode">Sampling filter (`VkFilterNearest` or `VkFilterBilinear`).</param>
        /// <param name="srcX">Source rectangle left X coordinate in pixels.</param>
        /// <param name="srcY">Source rectangle top Y coordinate in pixels.</param>
        /// <param name="srcWidth">Source rectangle width in pixels.</param>
        /// <param name="srcHeight">Source rectangle height in pixels.</param>
        /// <param name="dstX">Signed destination rectangle left X coordinate in pixels.</param>
        /// <param name="dstY">Signed destination rectangle top Y coordinate in pixels.</param>
        /// <param name="dstWidth">Destination rectangle width in pixels.</param>
        /// <param name="dstHeight">Destination rectangle height in pixels.</param>
        /// <param name="tintBgra">Optional 32-bit B8G8R8A8 modulation tint (`0xFFFFFFFF` for untinted).</param>
        /// <returns>Updated byte offset after writing the packet.</returns>
        public static ulong WriteCmdBlitImageScaled(
            ulong bufVaddr,
            ulong offset,
            uint srcImageId,
            uint blendMode,
            uint filterMode,
            uint srcX,
            uint srcY,
            uint srcWidth,
            uint srcHeight,
            int dstX,
            int dstY,
            uint dstWidth,
            uint dstHeight,
            uint tintBgra = 0xFFFFFFFFU)
        {
            uint* p = (uint*)(bufVaddr + offset);
            p[0] = VkCmdBlitImageScaled;
            p[1] = 56U;
            p[2] = srcImageId;
            p[3] = ((filterMode & 0xFFFFU) << 16) | (blendMode & 0xFFFFU);
            p[4] = srcX;
            p[5] = srcY;
            p[6] = srcWidth;
            p[7] = srcHeight;
            p[8] = (uint)dstX;
            p[9] = (uint)dstY;
            p[10] = dstWidth;
            p[11] = dstHeight;
            p[12] = tintBgra;
            p[13] = 0U;
            return offset + 56UL;
        }

        /// <summary>Writes a 40-byte VkCmdDrawLine packet into <paramref name="bufVaddr"/> at <paramref name="offset"/>.</summary>
        /// <param name="bufVaddr">Writable command buffer virtual base address.</param>
        /// <param name="offset">Current 8-byte-aligned byte cursor inside the command buffer.</param>
        /// <param name="x0">Start endpoint X coordinate in pixels.</param>
        /// <param name="y0">Start endpoint Y coordinate in pixels.</param>
        /// <param name="x1">End endpoint X coordinate in pixels.</param>
        /// <param name="y1">End endpoint Y coordinate in pixels.</param>
        /// <param name="thickness256">Stroke thickness in 1/256-pixel fixed-point units (256 = 1 px).</param>
        /// <param name="colorBgra">32-bit B8G8R8A8 stroke color including alpha.</param>
        /// <returns>Updated byte offset after writing the packet.</returns>
        public static ulong WriteCmdDrawLine(
            ulong bufVaddr,
            ulong offset,
            int x0,
            int y0,
            int x1,
            int y1,
            uint thickness256,
            uint colorBgra)
        {
            uint* p = (uint*)(bufVaddr + offset);
            p[0] = VkCmdDrawLine;
            p[1] = 40U;
            p[2] = (uint)x0;
            p[3] = (uint)y0;
            p[4] = (uint)x1;
            p[5] = (uint)y1;
            p[6] = thickness256;
            p[7] = colorBgra;
            p[8] = 0U;
            p[9] = 0U;
            return offset + 40UL;
        }

        /// <summary>Writes a 24-byte VkCmdPushScissor packet into <paramref name="bufVaddr"/> at <paramref name="offset"/>.</summary>
        /// <param name="bufVaddr">Writable command buffer virtual base address.</param>
        /// <param name="offset">Current 8-byte-aligned byte cursor inside the command buffer.</param>
        /// <param name="x">Child scissor left X coordinate in pixels.</param>
        /// <param name="y">Child scissor top Y coordinate in pixels.</param>
        /// <param name="width">Child scissor width in pixels (0 yields an empty clip).</param>
        /// <param name="height">Child scissor height in pixels (0 yields an empty clip).</param>
        /// <returns>Updated byte offset after writing the packet.</returns>
        public static ulong WriteCmdPushScissor(ulong bufVaddr, ulong offset, uint x, uint y, uint width, uint height)
        {
            uint* p = (uint*)(bufVaddr + offset);
            p[0] = VkCmdPushScissor;
            p[1] = 24U;
            p[2] = x;
            p[3] = y;
            p[4] = width;
            p[5] = height;
            return offset + 24UL;
        }

        /// <summary>Writes a 16-byte VkCmdPopScissor packet into <paramref name="bufVaddr"/> at <paramref name="offset"/>.</summary>
        /// <param name="bufVaddr">Writable command buffer virtual base address.</param>
        /// <param name="offset">Current 8-byte-aligned byte cursor inside the command buffer.</param>
        /// <returns>Updated byte offset after writing the packet.</returns>
        public static ulong WriteCmdPopScissor(ulong bufVaddr, ulong offset)
        {
            uint* p = (uint*)(bufVaddr + offset);
            p[0] = VkCmdPopScissor;
            p[1] = 16U;
            p[2] = 0U;
            p[3] = 0U;
            return offset + 16UL;
        }

        /// <summary>Packs two 32-bit unsigned integers into one 64-bit wire word (low in bits 0..31, high in bits 32..63).</summary>
        /// <param name="low">Low 32-bit value.</param>
        /// <param name="high">High 32-bit value.</param>
        /// <returns>Packed 64-bit wire word.</returns>
        public static ulong PackU32Pair(uint low, uint high)
            => ((ulong)high << 32) | (ulong)low;

        /// <summary>Unpacks the low 32-bit unsigned integer from a packed 64-bit wire word.</summary>
        /// <param name="packed">Packed 64-bit wire word.</param>
        /// <returns>Low 32-bit value.</returns>
        public static uint UnpackLowU32(ulong packed)
            => (uint)(packed & 0xFFFFFFFFUL);

        /// <summary>Unpacks the high 32-bit unsigned integer from a packed 64-bit wire word.</summary>
        /// <param name="packed">Packed 64-bit wire word.</param>
        /// <returns>High 32-bit value.</returns>
        public static uint UnpackHighU32(ulong packed)
            => (uint)(packed >> 32);

        /// <summary>Initializes a 4 KB UI.COMP SPSC client event ring header at <paramref name="ringVaddr"/>.</summary>
        /// <param name="ringVaddr">Writable virtual base address of the 4 KB event ring VMO.</param>
        public static void InitEventRing(ulong ringVaddr)
        {
            InitEventRingMemory(ringVaddr);
            BasaltAbi.MemoryFence();
        }

        /// <summary>Initializes a 4 KB UI.COMP SPSC client event ring header in <paramref name="ringBuffer"/> without invoking Ring-3 hardware fence P/Invokes.</summary>
        /// <param name="ringBuffer">Writable 4 KB buffer backing the event ring.</param>
        public static void InitEventRing(System.Span<byte> ringBuffer)
        {
            if (ringBuffer.Length < 4096)
            {
                return;
            }
            fixed (byte* p = ringBuffer)
            {
                InitEventRingMemory((ulong)p);
            }
        }

        /// <summary>Pushes one 32-byte compositor event into the 4 KB SPSC event ring at <paramref name="ringVaddr"/> with hardware memory fencing.</summary>
        /// <param name="ringVaddr">Writable virtual base address of the initialized 4 KB event ring VMO.</param>
        /// <param name="windowId">Target one-based window identifier, or 0 for desktop-level events.</param>
        /// <param name="eventKind">Event kind constant (<see cref="CompEventPointerMove"/>..).</param>
        /// <param name="param0">First 32-bit event payload word.</param>
        /// <param name="param1">Second 32-bit event payload word.</param>
        /// <param name="param2">Third 32-bit event payload word.</param>
        /// <param name="param3">Fourth 32-bit event payload word.</param>
        /// <param name="timestampTsc">Monotonic TSC timestamp captured when the event was produced.</param>
        /// <returns>True when the event was written, or false when the ring header was invalid or full.</returns>
        public static bool TryPushEvent(
            ulong ringVaddr,
            uint windowId,
            uint eventKind,
            uint param0,
            uint param1,
            uint param2,
            uint param3,
            ulong timestampTsc)
        {
            if (ringVaddr == 0UL || *(ulong*)ringVaddr != CompEventRingMagic)
            {
                return false;
            }
            uint head = *(uint*)(ringVaddr + 0x10UL);
            uint tail = *(uint*)(ringVaddr + 0x14UL);
            if ((head - tail) >= CompEventRingSlots)
            {
                *(ulong*)(ringVaddr + 0x18UL) = *(ulong*)(ringVaddr + 0x18UL) + 1UL;
                BasaltAbi.MemoryFence();
                return false;
            }
            WriteEventSlot(ringVaddr + CompEventRingSlotsOffset + ((ulong)(head & CompEventRingSlotMask) * CompEventSlotStride), windowId, eventKind, param0, param1, param2, param3, timestampTsc);
            BasaltAbi.MemoryFence();
            *(uint*)(ringVaddr + 0x10UL) = head + 1U;
            BasaltAbi.MemoryFence();
            return true;
        }

        /// <summary>Pushes one 32-byte compositor event into a local 4 KB buffer <paramref name="ringBuffer"/> without invoking Ring-3 hardware fence P/Invokes.</summary>
        /// <param name="ringBuffer">Writable 4 KB buffer backing the event ring.</param>
        /// <param name="windowId">Target one-based window identifier, or 0 for desktop-level events.</param>
        /// <param name="eventKind">Event kind constant.</param>
        /// <param name="param0">First 32-bit event payload word.</param>
        /// <param name="param1">Second 32-bit event payload word.</param>
        /// <param name="param2">Third 32-bit event payload word.</param>
        /// <param name="param3">Fourth 32-bit event payload word.</param>
        /// <param name="timestampTsc">Monotonic TSC timestamp.</param>
        /// <returns>True when the event was written, or false when invalid or full.</returns>
        public static bool TryPushEvent(
            System.Span<byte> ringBuffer,
            uint windowId,
            uint eventKind,
            uint param0,
            uint param1,
            uint param2,
            uint param3,
            ulong timestampTsc)
        {
            if (ringBuffer.Length < 4096)
            {
                return false;
            }
            fixed (byte* p = ringBuffer)
            {
                ulong ringVaddr = (ulong)p;
                if (*(ulong*)ringVaddr != CompEventRingMagic)
                {
                    return false;
                }
                uint head = *(uint*)(ringVaddr + 0x10UL);
                uint tail = *(uint*)(ringVaddr + 0x14UL);
                if ((head - tail) >= CompEventRingSlots)
                {
                    *(ulong*)(ringVaddr + 0x18UL) = *(ulong*)(ringVaddr + 0x18UL) + 1UL;
                    return false;
                }
                WriteEventSlot(ringVaddr + CompEventRingSlotsOffset + ((ulong)(head & CompEventRingSlotMask) * CompEventSlotStride), windowId, eventKind, param0, param1, param2, param3, timestampTsc);
                *(uint*)(ringVaddr + 0x10UL) = head + 1U;
                return true;
            }
        }

        /// <summary>Pops the next pending 32-byte compositor event from the 4 KB SPSC event ring at <paramref name="ringVaddr"/> with hardware memory fencing.</summary>
        /// <param name="ringVaddr">Writable virtual base address of the initialized 4 KB event ring VMO.</param>
        /// <param name="windowId">Receives the one-based target window identifier.</param>
        /// <param name="eventKind">Receives the event kind constant.</param>
        /// <param name="param0">Receives the first 32-bit payload word.</param>
        /// <param name="param1">Receives the second 32-bit payload word.</param>
        /// <param name="param2">Receives the third 32-bit payload word.</param>
        /// <param name="param3">Receives the fourth 32-bit payload word.</param>
        /// <param name="timestampTsc">Receives the producer monotonic TSC timestamp.</param>
        /// <returns>True when an event was popped, or false when the ring is empty or uninitialized.</returns>
        public static bool TryPopEvent(
            ulong ringVaddr,
            out uint windowId,
            out uint eventKind,
            out uint param0,
            out uint param1,
            out uint param2,
            out uint param3,
            out ulong timestampTsc)
        {
            windowId = 0U;
            eventKind = CompEventNone;
            param0 = 0U;
            param1 = 0U;
            param2 = 0U;
            param3 = 0U;
            timestampTsc = 0UL;
            if (ringVaddr == 0UL || *(ulong*)ringVaddr != CompEventRingMagic)
            {
                return false;
            }
            BasaltAbi.MemoryFence();
            uint head = *(uint*)(ringVaddr + 0x10UL);
            uint tail = *(uint*)(ringVaddr + 0x14UL);
            if (head == tail)
            {
                return false;
            }
            ReadEventSlot(ringVaddr + CompEventRingSlotsOffset + ((ulong)(tail & CompEventRingSlotMask) * CompEventSlotStride), out windowId, out eventKind, out param0, out param1, out param2, out param3, out timestampTsc);
            BasaltAbi.MemoryFence();
            *(uint*)(ringVaddr + 0x14UL) = tail + 1U;
            BasaltAbi.MemoryFence();
            return true;
        }

        /// <summary>Pops the next pending 32-byte compositor event from a local 4 KB buffer <paramref name="ringBuffer"/> without invoking Ring-3 hardware fence P/Invokes.</summary>
        /// <param name="ringBuffer">Writable 4 KB buffer backing the event ring.</param>
        /// <param name="windowId">Receives the one-based target window identifier.</param>
        /// <param name="eventKind">Receives the event kind constant.</param>
        /// <param name="param0">Receives the first 32-bit payload word.</param>
        /// <param name="param1">Receives the second 32-bit payload word.</param>
        /// <param name="param2">Receives the third 32-bit payload word.</param>
        /// <param name="param3">Receives the fourth 32-bit payload word.</param>
        /// <param name="timestampTsc">Receives the producer monotonic TSC timestamp.</param>
        /// <returns>True when an event was popped, or false when empty or uninitialized.</returns>
        public static bool TryPopEvent(
            System.Span<byte> ringBuffer,
            out uint windowId,
            out uint eventKind,
            out uint param0,
            out uint param1,
            out uint param2,
            out uint param3,
            out ulong timestampTsc)
        {
            windowId = 0U;
            eventKind = CompEventNone;
            param0 = 0U;
            param1 = 0U;
            param2 = 0U;
            param3 = 0U;
            timestampTsc = 0UL;
            if (ringBuffer.Length < 4096)
            {
                return false;
            }
            fixed (byte* p = ringBuffer)
            {
                ulong ringVaddr = (ulong)p;
                if (*(ulong*)ringVaddr != CompEventRingMagic)
                {
                    return false;
                }
                uint head = *(uint*)(ringVaddr + 0x10UL);
                uint tail = *(uint*)(ringVaddr + 0x14UL);
                if (head == tail)
                {
                    return false;
                }
                ReadEventSlot(ringVaddr + CompEventRingSlotsOffset + ((ulong)(tail & CompEventRingSlotMask) * CompEventSlotStride), out windowId, out eventKind, out param0, out param1, out param2, out param3, out timestampTsc);
                *(uint*)(ringVaddr + 0x14UL) = tail + 1U;
                return true;
            }
        }

        /// <summary>Zeroes a 4 KB event ring buffer and writes its canonical header fields without issuing a hardware fence.</summary>
        /// <param name="ringVaddr">Writable virtual base address of the 4 KB buffer.</param>
        private static void InitEventRingMemory(ulong ringVaddr)
        {
            ulong* q = (ulong*)ringVaddr;
            for (int i = 0; i < 512; i++)
            {
                q[i] = 0UL;
            }
            *(ulong*)(ringVaddr + 0x00UL) = CompEventRingMagic;
            *(uint*)(ringVaddr + 0x08UL) = CompEventRingVersion;
            *(uint*)(ringVaddr + 0x0CUL) = CompEventRingSlots;
            *(uint*)(ringVaddr + 0x10UL) = 0U;
            *(uint*)(ringVaddr + 0x14UL) = 0U;
            *(ulong*)(ringVaddr + 0x18UL) = 0UL;
        }

        /// <summary>Writes one 32-byte event record to <paramref name="slotAddr"/>.</summary>
        /// <param name="slotAddr">Slot virtual base address.</param>
        /// <param name="windowId">Target window identifier.</param>
        /// <param name="eventKind">Event kind constant.</param>
        /// <param name="param0">Payload word 0.</param>
        /// <param name="param1">Payload word 1.</param>
        /// <param name="param2">Payload word 2.</param>
        /// <param name="param3">Payload word 3.</param>
        /// <param name="timestampTsc">Monotonic timestamp.</param>
        private static void WriteEventSlot(ulong slotAddr, uint windowId, uint eventKind, uint param0, uint param1, uint param2, uint param3, ulong timestampTsc)
        {
            *(uint*)(slotAddr + 0x00UL) = windowId;
            *(uint*)(slotAddr + 0x04UL) = eventKind;
            *(uint*)(slotAddr + 0x08UL) = param0;
            *(uint*)(slotAddr + 0x0CUL) = param1;
            *(uint*)(slotAddr + 0x10UL) = param2;
            *(uint*)(slotAddr + 0x14UL) = param3;
            *(ulong*)(slotAddr + 0x18UL) = timestampTsc;
        }

        /// <summary>Reads one 32-byte event record from <paramref name="slotAddr"/>.</summary>
        /// <param name="slotAddr">Slot virtual base address.</param>
        /// <param name="windowId">Receives target window identifier.</param>
        /// <param name="eventKind">Receives event kind constant.</param>
        /// <param name="param0">Receives payload word 0.</param>
        /// <param name="param1">Receives payload word 1.</param>
        /// <param name="param2">Receives payload word 2.</param>
        /// <param name="param3">Receives payload word 3.</param>
        /// <param name="timestampTsc">Receives monotonic timestamp.</param>
        private static void ReadEventSlot(ulong slotAddr, out uint windowId, out uint eventKind, out uint param0, out uint param1, out uint param2, out uint param3, out ulong timestampTsc)
        {
            windowId = *(uint*)(slotAddr + 0x00UL);
            eventKind = *(uint*)(slotAddr + 0x04UL);
            param0 = *(uint*)(slotAddr + 0x08UL);
            param1 = *(uint*)(slotAddr + 0x0CUL);
            param2 = *(uint*)(slotAddr + 0x10UL);
            param3 = *(uint*)(slotAddr + 0x14UL);
            timestampTsc = *(ulong*)(slotAddr + 0x18UL);
        }

        /// <summary>Packs window placement state, numbered pin, and metadata flags into a 32-bit wire field without truncating IDs.</summary>
        /// <param name="state">Window state constant (`WindowState*`).</param>
        /// <param name="pinNumber">Numbered switcher pin (`0` or `1..9`).</param>
        /// <param name="metaFlags">Metadata flag bitmask (`WindowMetaFlag*`).</param>
        /// <returns>Packed 32-bit state and metadata word stored at offset `0x20` in 128-byte `CompOpListWindows` records.</returns>
        public static uint PackWindowStateMeta(uint state, uint pinNumber, uint metaFlags)
            => (state & 0x0FU) |
               ((pinNumber & 0x0FU) << 4) |
               ((metaFlags & 0xFFU) << 8);

        /// <summary>Extracts the window state constant (`0..15`) from a packed state-meta word.</summary>
        /// <param name="packedMeta">Packed state-meta word from record offset `0x20`.</param>
        /// <returns>Decoded `WindowState*` value.</returns>
        public static uint UnpackWindowState(uint packedMeta) => packedMeta & 0x0FU;

        /// <summary>Extracts the numbered switcher pin (`0` or `1..9`) from a packed state-meta word.</summary>
        /// <param name="packedMeta">Packed state-meta word from record offset `0x20`.</param>
        /// <returns>Pin number, or 0 when unpinned.</returns>
        public static uint UnpackWindowPin(uint packedMeta) => (packedMeta >> 4) & 0x0FU;

        /// <summary>Extracts the `WindowMetaFlag*` bitmask from a packed state-meta word.</summary>
        /// <param name="packedMeta">Packed state-meta word from record offset `0x20`.</param>
        /// <returns>Decoded metadata flags.</returns>
        public static uint UnpackWindowMetaFlags(uint packedMeta) => (packedMeta >> 8) & 0xFFU;

        /// <summary>Computes an exact 64-bit FNV-1a digest over <paramref name="byteLen"/> bytes using 8-byte aligned reads.</summary>
        /// <param name="vaddr">8-byte-aligned readable virtual base address.</param>
        /// <param name="byteLen">Exact number of bytes to hash.</param>
        /// <returns>Standard 64-bit FNV-1a digest matching byte-wise hashing.</returns>
        public static ulong ComputeFnv1a64Aligned8(ulong vaddr, ulong byteLen)
        {
            ulong hash = 0xCBF29CE484222325UL;
            const ulong prime = 0x00000100000001B3UL;
            ulong offset = 0UL;
            ulong alignedEnd = byteLen & 0xFFFFFFFFFFFFFFF8UL;
            while (offset < alignedEnd)
            {
                ulong word = *(ulong*)(vaddr + offset);
                hash = (hash ^ (word & 0xFFUL)) * prime;
                hash = (hash ^ ((word >> 8) & 0xFFUL)) * prime;
                hash = (hash ^ ((word >> 16) & 0xFFUL)) * prime;
                hash = (hash ^ ((word >> 24) & 0xFFUL)) * prime;
                hash = (hash ^ ((word >> 32) & 0xFFUL)) * prime;
                hash = (hash ^ ((word >> 40) & 0xFFUL)) * prime;
                hash = (hash ^ ((word >> 48) & 0xFFUL)) * prime;
                hash = (hash ^ ((word >> 56) & 0xFFUL)) * prime;
                offset += 8UL;
            }
            while (offset < byteLen)
            {
                ulong b = *(byte*)(vaddr + offset);
                hash = (hash ^ b) * prime;
                offset++;
            }
            return hash;
        }
    }
}
