package now.steadlane.app.ui.theme

internal enum class AppearancePreference(val label: String, val detail: String) {
    SYSTEM("Use device setting", "Match your Android light or dark mode."),
    LIGHT("Light", "Use a light background."),
    DARK("Dark", "Use a dark background.");

    fun isDark(systemDark: Boolean): Boolean = when (this) {
        SYSTEM -> systemDark
        LIGHT -> false
        DARK -> true
    }

    companion object {
        fun fromStored(value: String?): AppearancePreference =
            entries.firstOrNull { it.name == value } ?: SYSTEM
    }
}

internal fun navigationMotionAllowed(systemAllows: Boolean, reduceMotion: Boolean): Boolean =
    systemAllows && !reduceMotion
