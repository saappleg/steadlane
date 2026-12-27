package now.steadlane.app.ui.theme

import now.steadlane.app.ui.i18n.trNow

internal enum class AppearancePreference {
    SYSTEM,
    LIGHT,
    DARK;

    val label: String
        get() = when (this) {
            SYSTEM -> trNow("Use device setting", "Usar ajuste del dispositivo")
            LIGHT -> trNow("Light", "Claro")
            DARK -> trNow("Dark", "Oscuro")
        }

    val detail: String
        get() = when (this) {
            SYSTEM -> trNow("Match your Android light or dark mode.", "Sigue el modo claro u oscuro de Android.")
            LIGHT -> trNow("Use a light background.", "Usa un fondo claro.")
            DARK -> trNow("Use a dark background.", "Usa un fondo oscuro.")
        }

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
