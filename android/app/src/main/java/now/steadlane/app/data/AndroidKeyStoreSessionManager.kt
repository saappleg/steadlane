package now.steadlane.app.data

import android.content.Context
import io.github.jan.supabase.auth.SessionManager
import io.github.jan.supabase.auth.exception.NoSessionFoundException
import io.github.jan.supabase.auth.user.UserSession
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

/** Keeps the Supabase session encrypted with a non-exportable Android Keystore key. */
class AndroidKeyStoreSessionManager(context: Context) : SessionManager {
    private val preferences = context.applicationContext.getSharedPreferences(
        PREFERENCES_NAME,
        Context.MODE_PRIVATE,
    )

    override suspend fun saveSession(session: UserSession) {
        val encoded = AndroidKeyStoreCipher.encrypt(
            KEY_ALIAS,
            sessionJson.encodeToString(session).toByteArray(Charsets.UTF_8),
        )
        check(preferences.edit().putString(SESSION_KEY, encoded).commit()) {
            "The sign-in session could not be stored securely."
        }
    }

    override suspend fun loadSession(): UserSession {
        val encoded = preferences.getString(SESSION_KEY, null) ?: throw NoSessionFoundException()
        return try {
            val plaintext = AndroidKeyStoreCipher.decrypt(KEY_ALIAS, encoded)
            sessionJson.decodeFromString(String(plaintext, Charsets.UTF_8))
        } catch (error: NoSessionFoundException) {
            preferences.edit().remove(SESSION_KEY).apply()
            throw error
        } catch (_: Exception) {
            preferences.edit().remove(SESSION_KEY).apply()
            throw NoSessionFoundException()
        }
    }

    override suspend fun deleteSession() {
        preferences.edit().remove(SESSION_KEY).apply()
    }

    private companion object {
        const val KEY_ALIAS = "steadlane.supabase.session.v1"
        const val PREFERENCES_NAME = "steadlane.auth.session.v1"
        const val SESSION_KEY = "encrypted-session"

        val sessionJson = Json { encodeDefaults = true }
    }
}
