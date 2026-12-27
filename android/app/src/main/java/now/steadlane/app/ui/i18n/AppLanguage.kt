package now.steadlane.app.ui.i18n

import android.content.Context
import androidx.compose.runtime.Composable
import androidx.compose.runtime.staticCompositionLocalOf

internal enum class AppLanguage(val code: String) {
    EN("en"),
    ES("es");

    companion object {
        fun fromCode(value: String?): AppLanguage =
            entries.firstOrNull { it.code == value?.trim()?.lowercase() } ?: EN
    }
}

internal object AppLanguageStore {
    private const val PREFERENCES = "steadlane_language"
    private const val KEY = "language"

    fun load(context: Context): AppLanguage = AppLanguage.fromCode(
        runCatching {
            context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE).getString(KEY, null)
        }.getOrNull(),
    )

    fun save(context: Context, language: AppLanguage) {
        runCatching {
            context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY, language.code)
                .apply()
        }
    }
}

internal val LocalAppLanguage = staticCompositionLocalOf { AppLanguage.EN }
internal val LocalSetAppLanguage = staticCompositionLocalOf<(AppLanguage) -> Unit> { {} }

@Volatile
internal var currentAppLanguage: AppLanguage = AppLanguage.EN
    private set

internal fun setRuntimeLanguage(language: AppLanguage) {
    currentAppLanguage = language
}

internal fun translate(language: AppLanguage, english: String, spanish: String): String =
    if (language == AppLanguage.ES) spanish else english

/** Non-composable translation for formatting helpers, enums, notifications, and services. */
internal fun trNow(english: String, spanish: String): String =
    translate(currentAppLanguage, english, spanish)

@Composable
internal fun tr(english: String, spanish: String): String =
    translate(LocalAppLanguage.current, english, spanish)
