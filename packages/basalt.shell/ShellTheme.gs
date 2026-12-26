package Basalt.Sip.Shell

import Basalt.Desktop.Sdk

/// Provides Basalt mineral palettes synchronized with `UI.COMP`, copper active accents, and geometric Basalt mark rendering for `UI.SHELL`.
public class ShellTheme {
    /// Subtle success status tint for online and grant indicators.
    public const StatusOk uint32 = 0xFF4ADE80U

    /// Subtle alert tint for attention dots and destructive actions.
    public const StatusAlert uint32 = 0xFFEF4444U

    /// Active compositor theme preset identifier (`0`=Slate Dark, `1`=Midnight Indigo, `2`=Graphite Light).
    public var ActiveTheme uint32 = VulkanCapsuleProtocol.CompThemeSlateDark

    /// Initializes a new shell theme palette holder.
    public init() { }

    /// Updates the active theme preset when <paramref name="themeId"/> is valid.
    /// @param themeId Built-in theme identifier (`0..2`).
    /// @returns True when recognized.
    public func SetTheme(themeId uint32) bool {
        if themeId > VulkanCapsuleProtocol.CompThemeGraphiteLight {
            return false
        }
        ActiveTheme = themeId
        return true
    }

    /// Returns the restrained copper focus accent synchronized with `CompositorTheme`.
    /// @returns 32-bit B8G8R8A8 copper accent color.
    public func AccentCopper() uint32 {
        if ActiveTheme == VulkanCapsuleProtocol.CompThemeGraphiteLight {
            return 0xFFC86428U
        }
        return 0xFFD97736U
    }

    /// Returns the translucent surface fill color for Shell overlays.
    /// @returns 32-bit B8G8R8A8 surface color.
    public func PanelBg() uint32 {
        if ActiveTheme == VulkanCapsuleProtocol.CompThemeMidnightIndigo {
            return 0xF0151332U
        }
        if ActiveTheme == VulkanCapsuleProtocol.CompThemeGraphiteLight {
            return 0xF2F4F3EFU
        }
        return 0xF0161B23U
    }

    /// Returns the elevated card fill color inside Start, Switcher, and dialogs.
    /// @returns 32-bit B8G8R8A8 card fill color.
    public func CardBg() uint32 {
        if ActiveTheme == VulkanCapsuleProtocol.CompThemeMidnightIndigo {
            return 0xFF1F1B42U
        }
        if ActiveTheme == VulkanCapsuleProtocol.CompThemeGraphiteLight {
            return 0xFFFFFFFFU
        }
        return 0xFF1D2430U
    }

    /// Returns the hovered or selected row/cell fill color.
    /// @returns 32-bit B8G8R8A8 hover fill color.
    public func HoverBg() uint32 {
        if ActiveTheme == VulkanCapsuleProtocol.CompThemeMidnightIndigo {
            return 0xFF2B2656U
        }
        if ActiveTheme == VulkanCapsuleProtocol.CompThemeGraphiteLight {
            return 0xFFE4E0D8U
        }
        return 0xFF2A3445U
    }

    /// Returns the fine hairline border color synchronized with `CompositorTheme`.
    /// @returns 32-bit B8G8R8A8 border color.
    public func Border() uint32 {
        if ActiveTheme == VulkanCapsuleProtocol.CompThemeMidnightIndigo {
            return 0xFF3730A3U
        }
        if ActiveTheme == VulkanCapsuleProtocol.CompThemeGraphiteLight {
            return 0xFFC5C1B8U
        }
        return 0xFF2A313EU
    }

    /// Returns the primary readable text foreground color.
    /// @returns 32-bit B8G8R8A8 foreground color.
    public func TextPrimary() uint32 {
        if ActiveTheme == VulkanCapsuleProtocol.CompThemeGraphiteLight {
            return 0xFF1B1917U
        }
        return 0xFFF1F3F5U
    }

    /// Returns the secondary muted text foreground color.
    /// @returns 32-bit B8G8R8A8 muted foreground color.
    public func TextMuted() uint32 {
        if ActiveTheme == VulkanCapsuleProtocol.CompThemeGraphiteLight {
            return 0xFF6B655CU
        }
        return 0xFF8C97A8U
    }

    /// Returns the translucent backdrop scrim color behind recovery overlays.
    /// @returns 32-bit B8G8R8A8 translucent scrim color.
    public func Scrim() uint32 {
        if ActiveTheme == VulkanCapsuleProtocol.CompThemeGraphiteLight {
            return 0x7A141210U
        }
        return 0x9805070AU
    }

    /// Draws the three-column angled Basalt mark with no wordmark at the specified top-left position.
    /// @param win Target window surface.
    /// @param x Left pixel coordinate.
    /// @param y Top pixel coordinate.
    /// @param size Square pixel dimension.
    /// @param color 32-bit B8G8R8A8 mark fill color.
    public func DrawBasaltSymbol(win BasaltWindow, x int32, y int32, size uint32, color uint32) void {
        BasaltDesktopIcons.DrawBasaltMark(win, x, y, size, color)
    }
}
