package now.steadlane.app.location

import android.content.Context
import now.steadlane.app.data.AndroidKeyStoreCipher
import now.steadlane.app.data.PlaceSuggestion
import java.nio.charset.StandardCharsets.UTF_8

internal data class DriverHomeBase(
    val label: String,
    val latitude: Double,
    val longitude: Double,
)

internal object DriverReservationPreferences {
    private const val NAME = "steadlane.driver.reservations.v1"
    private const val KEY_ACTIVE_PROFILE_ID = "active_monitoring_profile_id"
    private const val KEY_LABEL = "home_base_label"
    private const val KEY_LATITUDE = "home_base_latitude"
    private const val KEY_LONGITUDE = "home_base_longitude"
    private const val KEY_ENCRYPTED_HOME_BASE = "encrypted_home_base"
    private const val KEY_MONITORING = "reservation_monitoring"
    private const val KEY_ARRIVAL_BUFFER_MINUTES = "arrival_buffer_minutes"
    private const val HOME_BASE_KEY_ALIAS = "steadlane.driver.home-base.v1"
    private const val MAX_ENCRYPTED_HOME_BASE_LENGTH = 4 * 1024
    internal val ARRIVAL_BUFFER_OPTIONS_MINUTES = listOf(15, 20, 30, 45)
    internal const val DEFAULT_ARRIVAL_BUFFER_MINUTES = 30

    fun loadHomeBase(context: Context, profileId: String): DriverHomeBase? {
        clearLegacyHomeBase(context)
        val prefs = homeBasePreferences(context, profileId)
        prefs.getString(KEY_ENCRYPTED_HOME_BASE, null)?.let { encrypted ->
            return try {
                require(encrypted.length in 1..MAX_ENCRYPTED_HOME_BASE_LENGTH)
                val plaintext = AndroidKeyStoreCipher.decrypt(
                    HOME_BASE_KEY_ALIAS,
                    encrypted,
                    associatedData(profileId),
                )
                parseHomeBase(plaintext.toString(UTF_8))
                    ?: throw IllegalArgumentException("Saved home location is invalid.")
            } catch (_: Exception) {
                prefs.edit().remove(KEY_ENCRYPTED_HOME_BASE).remove(KEY_LABEL).remove(KEY_LATITUDE).remove(KEY_LONGITUDE).apply()
                null
            }
        }
        return migratePlaintextHomeBase(profileId, prefs)
    }

    fun saveHomeBase(context: Context, profileId: String, place: PlaceSuggestion): DriverHomeBase {
        clearLegacyHomeBase(context)
        val base = DriverHomeBase(normalizeLabel(place.label), place.latitude, place.longitude)
        require(base.label.length in 1..240)
        require(place.latitude.isFinite() && place.latitude in -90.0..90.0)
        require(place.longitude.isFinite() && place.longitude in -180.0..180.0)
        val prefs = homeBasePreferences(context, profileId)
        val saved = prefs.edit()
            .putString(KEY_ENCRYPTED_HOME_BASE, encryptHomeBase(profileId, base))
            .remove(KEY_LABEL)
            .remove(KEY_LATITUDE)
            .remove(KEY_LONGITUDE)
            .commit()
        check(saved) { "Home base could not be saved securely on this phone." }
        return base
    }

    fun clearHomeBase(context: Context, profileId: String) {
        clearLegacyHomeBase(context)
        homeBasePreferences(context, profileId).edit()
            .remove(KEY_ENCRYPTED_HOME_BASE)
            .remove(KEY_LABEL)
            .remove(KEY_LATITUDE)
            .remove(KEY_LONGITUDE)
            .commit()
    }

    fun isMonitoring(context: Context, profileId: String): Boolean =
        homeBasePreferences(context, profileId).getBoolean(KEY_MONITORING, false) &&
            activeMonitoringProfileId(context) == profileId

    fun setMonitoring(context: Context, profileId: String, enabled: Boolean) {
        homeBasePreferences(context, profileId).edit().putBoolean(KEY_MONITORING, enabled).apply()
        val shared = context.getSharedPreferences(NAME, Context.MODE_PRIVATE)
        if (enabled) {
            shared.edit().putString(KEY_ACTIVE_PROFILE_ID, profileId).apply()
        } else if (activeMonitoringProfileId(context) == profileId) {
            shared.edit().remove(KEY_ACTIVE_PROFILE_ID).apply()
        }
    }

    fun arrivalBufferMinutes(context: Context, profileId: String): Int =
        homeBasePreferences(context, profileId)
            .getInt(KEY_ARRIVAL_BUFFER_MINUTES, DEFAULT_ARRIVAL_BUFFER_MINUTES)
            .takeIf { it in ARRIVAL_BUFFER_OPTIONS_MINUTES }
            ?: DEFAULT_ARRIVAL_BUFFER_MINUTES

    fun saveArrivalBufferMinutes(context: Context, profileId: String, minutes: Int) {
        require(minutes in ARRIVAL_BUFFER_OPTIONS_MINUTES) { "Choose a supported arrival warning buffer." }
        homeBasePreferences(context, profileId).edit().putInt(KEY_ARRIVAL_BUFFER_MINUTES, minutes).apply()
    }

    fun activeMonitoringProfileId(context: Context): String? =
        context.getSharedPreferences(NAME, Context.MODE_PRIVATE).getString(KEY_ACTIVE_PROFILE_ID, null)

    internal fun homeBasePreferencesName(profileId: String): String {
        require(PROFILE_ID_PATTERN.matches(profileId)) { "The driver account ID is invalid." }
        return "$NAME.home.${profileId.lowercase()}"
    }

    private fun homeBasePreferences(context: Context, profileId: String) =
        context.getSharedPreferences(homeBasePreferencesName(profileId), Context.MODE_PRIVATE)

    private fun migratePlaintextHomeBase(
        profileId: String,
        prefs: android.content.SharedPreferences,
    ): DriverHomeBase? {
        val oldLabel = prefs.getString(KEY_LABEL, null) ?: return null
        val oldLatitude = prefs.getString(KEY_LATITUDE, null)
        val oldLongitude = prefs.getString(KEY_LONGITUDE, null)
        val legacy = parseHomeBase("${normalizeLabel(oldLabel)}\n${oldLatitude.orEmpty()}\n${oldLongitude.orEmpty()}")
        if (legacy == null) {
            prefs.edit().remove(KEY_LABEL).remove(KEY_LATITUDE).remove(KEY_LONGITUDE).commit()
            return null
        }
        val saved = runCatching { encryptHomeBase(profileId, legacy) }.getOrNull()
        if (saved == null || !prefs.edit()
                .putString(KEY_ENCRYPTED_HOME_BASE, saved)
                .remove(KEY_LABEL)
                .remove(KEY_LATITUDE)
                .remove(KEY_LONGITUDE)
                .commit()
        ) {
            prefs.edit().remove(KEY_LABEL).remove(KEY_LATITUDE).remove(KEY_LONGITUDE).commit()
            return null
        }
        return legacy
    }

    private fun encryptHomeBase(profileId: String, base: DriverHomeBase): String =
        AndroidKeyStoreCipher.encrypt(
            HOME_BASE_KEY_ALIAS,
            "${base.label}\n${base.latitude}\n${base.longitude}".toByteArray(UTF_8),
            associatedData(profileId),
        )

    private fun parseHomeBase(serialized: String): DriverHomeBase? {
        val parts = serialized.split('\n', limit = 3)
        if (parts.size != 3) return null
        val label = normalizeLabel(parts[0]).takeIf { it.length in 1..240 } ?: return null
        val latitude = parts[1].toDoubleOrNull()?.takeIf { it.isFinite() && it in -90.0..90.0 } ?: return null
        val longitude = parts[2].toDoubleOrNull()?.takeIf { it.isFinite() && it in -180.0..180.0 } ?: return null
        return DriverHomeBase(label, latitude, longitude)
    }

    private fun normalizeLabel(value: String): String = value
        .replace(Regex("[\\r\\n\\t]+"), " ")
        .replace(Regex(" +"), " ")
        .trim()

    private fun associatedData(profileId: String): ByteArray =
        "${homeBasePreferencesName(profileId)}:$KEY_ENCRYPTED_HOME_BASE".toByteArray(UTF_8)

    private fun clearLegacyHomeBase(context: Context) {
        context.getSharedPreferences(NAME, Context.MODE_PRIVATE).edit()
            .remove(KEY_LABEL)
            .remove(KEY_LATITUDE)
            .remove(KEY_LONGITUDE)
            .remove(KEY_MONITORING)
            .apply()
    }

    private const val PROFILE_ID_PATTERN_TEXT = "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$"

    private val PROFILE_ID_PATTERN = Regex(PROFILE_ID_PATTERN_TEXT)
}
