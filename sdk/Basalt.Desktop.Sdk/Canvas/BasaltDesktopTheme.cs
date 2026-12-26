namespace Basalt.Desktop.Sdk
{
    /// <summary>Provides zero-allocation semantic BGRA8888 color tokens synchronized with `CompositorTheme` and `ShellTheme` across all built-in desktop presets.</summary>
    public readonly struct BasaltDesktopTheme
    {
        /// <summary>Active built-in theme preset identifier (`VulkanCapsuleProtocol.CompTheme*`).</summary>
        public readonly uint ThemeId;

        /// <summary>Initializes a new semantic theme token view for <paramref name="themeId"/>.</summary>
        /// <param name="themeId">Validated preset identifier (`0..2`).</param>
        private BasaltDesktopTheme(uint themeId)
        {
            ThemeId = themeId;
        }

        /// <summary>Resolves a <see cref="BasaltDesktopTheme"/> from <paramref name="themeId"/>, falling back to Slate Dark for unrecognized identifiers.</summary>
        /// <param name="themeId">Theme preset identifier (`VulkanCapsuleProtocol.CompTheme*`).</param>
        /// <returns>Matching semantic theme token view.</returns>
        public static BasaltDesktopTheme FromId(uint themeId)
        {
            if (themeId > VulkanCapsuleProtocol.CompThemeGraphiteLight)
            {
                return new BasaltDesktopTheme(VulkanCapsuleProtocol.CompThemeSlateDark);
            }
            return new BasaltDesktopTheme(themeId);
        }

        /// <summary>Gets a value indicating whether the active preset is the light Graphite theme.</summary>
        public bool IsLight => ThemeId == VulkanCapsuleProtocol.CompThemeGraphiteLight;

        /// <summary>Gets the primary window client surface background color.</summary>
        public uint WindowBg => ThemeId == VulkanCapsuleProtocol.CompThemeMidnightIndigo
            ? 0xFF151332U
            : ThemeId == VulkanCapsuleProtocol.CompThemeGraphiteLight
                ? 0xFFF4F3EFU
                : 0xFF161B23U;

        /// <summary>Gets the header, toolbar, and tab strip surface background color.</summary>
        public uint HeaderBg => ThemeId == VulkanCapsuleProtocol.CompThemeMidnightIndigo
            ? 0xFF1F1B42U
            : ThemeId == VulkanCapsuleProtocol.CompThemeGraphiteLight
                ? 0xFFEAE8E2U
                : 0xFF1C222DU;

        /// <summary>Gets the elevated card or secondary control surface color.</summary>
        public uint CardBg => ThemeId == VulkanCapsuleProtocol.CompThemeMidnightIndigo
            ? 0xFF231E4AU
            : ThemeId == VulkanCapsuleProtocol.CompThemeGraphiteLight
                ? 0xFFFFFFFFU
                : 0xFF1D2430U;

        /// <summary>Gets the hovered control or row highlight fill color.</summary>
        public uint HoverBg => ThemeId == VulkanCapsuleProtocol.CompThemeMidnightIndigo
            ? 0xFF2B2656U
            : ThemeId == VulkanCapsuleProtocol.CompThemeGraphiteLight
                ? 0xFFE4E0D8U
                : 0xFF2A3445U;

        /// <summary>Gets the selected list row background fill color.</summary>
        public uint SelectedBg => ThemeId == VulkanCapsuleProtocol.CompThemeMidnightIndigo
            ? 0xFF312A66U
            : ThemeId == VulkanCapsuleProtocol.CompThemeGraphiteLight
                ? 0xFFDCE6F2U
                : 0xFF263348U;

        /// <summary>Gets the text input field background fill color.</summary>
        public uint InputBg => ThemeId == VulkanCapsuleProtocol.CompThemeMidnightIndigo
            ? 0xFF100E26U
            : ThemeId == VulkanCapsuleProtocol.CompThemeGraphiteLight
                ? 0xFFFFFFFFU
                : 0xFF11151CU;

        /// <summary>Gets the outer hairline border color.</summary>
        public uint Border => ThemeId == VulkanCapsuleProtocol.CompThemeMidnightIndigo
            ? 0xFF3730A3U
            : ThemeId == VulkanCapsuleProtocol.CompThemeGraphiteLight
                ? 0xFFC5C1B8U
                : 0xFF2A313EU;

        /// <summary>Gets the subtle interior section divider line color.</summary>
        public uint Divider => ThemeId == VulkanCapsuleProtocol.CompThemeMidnightIndigo
            ? 0xFF2E2866U
            : ThemeId == VulkanCapsuleProtocol.CompThemeGraphiteLight
                ? 0xFFD4D0C7U
                : 0xFF252D3AU;

        /// <summary>Gets the primary readable text foreground color.</summary>
        public uint TextPrimary => ThemeId == VulkanCapsuleProtocol.CompThemeGraphiteLight
            ? 0xFF1B1917U
            : 0xFFF1F3F5U;

        /// <summary>Gets the secondary muted text and inactive glyph foreground color.</summary>
        public uint TextMuted => ThemeId == VulkanCapsuleProtocol.CompThemeMidnightIndigo
            ? 0xFF9EA6C8U
            : ThemeId == VulkanCapsuleProtocol.CompThemeGraphiteLight
                ? 0xFF6B655CU
                : 0xFF8C97A8U;

        /// <summary>Gets the restrained copper active accent color.</summary>
        public uint AccentCopper => ThemeId == VulkanCapsuleProtocol.CompThemeGraphiteLight
            ? 0xFFC86428U
            : 0xFFD97736U;

        /// <summary>Gets the success and online indicator color.</summary>
        public uint StatusOk => ThemeId == VulkanCapsuleProtocol.CompThemeGraphiteLight
            ? 0xFF15803DU
            : 0xFF4ADE80U;

        /// <summary>Gets the warning indicator color.</summary>
        public uint StatusWarn => ThemeId == VulkanCapsuleProtocol.CompThemeGraphiteLight
            ? 0xFFB45309U
            : 0xFFFBBF24U;

        /// <summary>Gets the error and offline indicator color.</summary>
        public uint StatusAlert => ThemeId == VulkanCapsuleProtocol.CompThemeGraphiteLight
            ? 0xFFDC2626U
            : 0xFFEF4444U;

        /// <summary>Gets the terminal scrollback viewport background color.</summary>
        public uint TerminalBg => ThemeId == VulkanCapsuleProtocol.CompThemeMidnightIndigo
            ? 0xFF0E0D22U
            : ThemeId == VulkanCapsuleProtocol.CompThemeGraphiteLight
                ? 0xFFFAF9F6U
                : 0xFF10151DU;

        /// <summary>Gets the terminal primary text foreground color.</summary>
        public uint TerminalText => ThemeId == VulkanCapsuleProtocol.CompThemeMidnightIndigo
            ? 0xFFE8EAFCU
            : ThemeId == VulkanCapsuleProtocol.CompThemeGraphiteLight
                ? 0xFF1B1917U
                : 0xFFE6ECF5U;

        /// <summary>Gets the terminal muted text foreground color.</summary>
        public uint TerminalMuted => ThemeId == VulkanCapsuleProtocol.CompThemeMidnightIndigo
            ? 0xFF8F96BAU
            : ThemeId == VulkanCapsuleProtocol.CompThemeGraphiteLight
                ? 0xFF6B655CU
                : 0xFF7B8798U;

        /// <summary>Gets the terminal prompt accent foreground color.</summary>
        public uint TerminalPrompt => ThemeId == VulkanCapsuleProtocol.CompThemeMidnightIndigo
            ? 0xFF6EE7B7U
            : ThemeId == VulkanCapsuleProtocol.CompThemeGraphiteLight
                ? 0xFF15803DU
                : 0xFF4ADE80U;
    }
}
