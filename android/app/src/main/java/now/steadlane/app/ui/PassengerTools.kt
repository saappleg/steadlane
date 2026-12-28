package now.steadlane.app.ui

import android.content.Context
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.put
import now.steadlane.app.data.PlaceSuggestion
import now.steadlane.app.data.RouteGeometry
import now.steadlane.app.ui.i18n.AppLanguage
import now.steadlane.app.ui.i18n.translate
import now.steadlane.app.ui.i18n.trNow
import java.time.Instant

internal const val MAX_SAVED_PLACES = 6
internal const val MAX_SAVED_PLACE_LABEL_LENGTH = 24
private const val SAVED_PLACES_PREFS = "steadlane_saved_places"
private const val SAVED_PLACES_KEY = "places_v1"

internal enum class QuickPickupOption(val offsetSeconds: Long) {
    SOONEST(0),
    IN_THIRTY_MINUTES(30 * 60),
    IN_ONE_HOUR(60 * 60);

    val label: String
        get() = when (this) {
            SOONEST -> trNow("Soonest", "Lo antes posible")
            IN_THIRTY_MINUTES -> trNow("In 30 min", "En 30 min")
            IN_ONE_HOUR -> trNow("In 1 hour", "En 1 hora")
        }
}

// Rounds up to a five-minute boundary and never returns earlier than five
// minutes from now, matching the planner's minimum pickup lead time.
internal fun quickPickupInstant(now: Instant, option: QuickPickupOption): Instant {
    fun ceilToFiveMinutes(value: Instant): Instant {
        val step = 300L
        val remainder = Math.floorMod(value.epochSecond, step)
        return if (remainder == 0L) value else value.plusSeconds(step - remainder)
    }
    val earliest = ceilToFiveMinutes(now.plusSeconds(300))
    val candidate = ceilToFiveMinutes(now.plusSeconds(option.offsetSeconds))
    return if (candidate.isBefore(earliest)) earliest else candidate
}

internal fun isAirportLabel(label: String?): Boolean {
    val text = label?.lowercase() ?: return false
    return "cincinnati/northern kentucky international airport" in text ||
        text.contains(Regex("\\bcvg\\b"))
}

internal data class SavedPlace(val label: String, val place: PlaceSuggestion)

internal data class RideEndpoint(val latitude: Double, val longitude: Double)

internal enum class SavedPlaceFailure { InvalidLabel, InvalidPlace, LimitReached }

internal fun rideEndpoint(geometry: RouteGeometry?, forPickup: Boolean): RideEndpoint? {
    val points = geometry?.points ?: return null
    if (points.size < 2) return null
    val point = if (forPickup) points.first() else points.last()
    if (!point.latitude.isFinite() || !point.longitude.isFinite()) return null
    if (point.latitude !in -90.0..90.0 || point.longitude !in -180.0..180.0) return null
    return RideEndpoint(point.latitude, point.longitude)
}

internal fun normalizeSavedPlaceLabel(raw: String): String? {
    val label = raw.trim().replace(Regex("\\s+"), " ")
    if (label.isEmpty() || label.length > MAX_SAVED_PLACE_LABEL_LENGTH) return null
    if (label.any { it.isISOControl() }) return null
    return label
}

internal fun validSavedPlace(place: PlaceSuggestion?): Boolean {
    if (place == null) return false
    return place.placeId.isNotBlank() && place.placeId.length <= 240 &&
        place.label.isNotBlank() && place.label.length <= 320 &&
        place.latitude.isFinite() && place.longitude.isFinite() &&
        place.latitude in -90.0..90.0 && place.longitude in -180.0..180.0
}

internal fun savedPlaceFailure(existing: List<SavedPlace>, rawLabel: String, place: PlaceSuggestion?): SavedPlaceFailure? {
    val label = normalizeSavedPlaceLabel(rawLabel) ?: return SavedPlaceFailure.InvalidLabel
    if (!validSavedPlace(place)) return SavedPlaceFailure.InvalidPlace
    val replacing = existing.any { it.label.equals(label, ignoreCase = true) }
    if (!replacing && existing.size >= MAX_SAVED_PLACES) return SavedPlaceFailure.LimitReached
    return null
}

internal fun savedPlaceFailureMessage(language: AppLanguage, failure: SavedPlaceFailure): String = when (failure) {
    SavedPlaceFailure.InvalidLabel -> translate(
        language,
        "Enter a label from 1 to $MAX_SAVED_PLACE_LABEL_LENGTH characters.",
        "Escribe una etiqueta de 1 a $MAX_SAVED_PLACE_LABEL_LENGTH caracteres.",
    )
    SavedPlaceFailure.LimitReached -> translate(
        language,
        "You can save up to $MAX_SAVED_PLACES places. Remove one first.",
        "Puedes guardar hasta $MAX_SAVED_PLACES lugares. Elimina uno primero.",
    )
    SavedPlaceFailure.InvalidPlace -> translate(
        language,
        "This place could not be saved.",
        "No se pudo guardar este lugar.",
    )
}

internal fun addOrReplaceSavedPlace(existing: List<SavedPlace>, rawLabel: String, place: PlaceSuggestion): List<SavedPlace>? {
    val label = normalizeSavedPlaceLabel(rawLabel) ?: return null
    if (!validSavedPlace(place)) return null
    val saved = SavedPlace(label, place)
    val matchIndex = existing.indexOfFirst { it.label.equals(label, ignoreCase = true) }
    if (matchIndex >= 0) {
        return existing.toMutableList().also { it[matchIndex] = saved }
    }
    if (existing.size >= MAX_SAVED_PLACES) return null
    return existing + saved
}

internal fun removeSavedPlace(existing: List<SavedPlace>, label: String): List<SavedPlace> =
    existing.filterNot { it.label.equals(label, ignoreCase = true) }

internal fun encodeSavedPlaces(places: List<SavedPlace>): String = buildJsonArray {
    places.take(MAX_SAVED_PLACES).forEach { saved ->
        add(buildJsonObject {
            put("label", saved.label)
            put("placeId", saved.place.placeId)
            put("placeLabel", saved.place.label)
            put("latitude", saved.place.latitude)
            put("longitude", saved.place.longitude)
        })
    }
}.toString()

private fun JsonObject.stringField(key: String): String? {
    val primitive = this[key] as? JsonPrimitive ?: return null
    if (!primitive.isString) return null
    return primitive.contentOrNull
}

private fun JsonObject.doubleField(key: String): Double? =
    (this[key] as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull

internal fun decodeSavedPlaces(raw: String?): List<SavedPlace> {
    if (raw.isNullOrBlank()) return emptyList()
    return runCatching {
        val result = ArrayList<SavedPlace>()
        Json.parseToJsonElement(raw).jsonArray.forEach { element ->
            val item = element as? JsonObject ?: return@forEach
            val label = normalizeSavedPlaceLabel(item.stringField("label").orEmpty()) ?: return@forEach
            val place = PlaceSuggestion(
                placeId = item.stringField("placeId")?.trim().orEmpty(),
                label = item.stringField("placeLabel")?.trim().orEmpty(),
                latitude = item.doubleField("latitude") ?: Double.NaN,
                longitude = item.doubleField("longitude") ?: Double.NaN,
            )
            if (!validSavedPlace(place)) return@forEach
            if (result.any { it.label.equals(label, ignoreCase = true) }) return@forEach
            result += SavedPlace(label, place)
        }
        result.take(MAX_SAVED_PLACES)
    }.getOrDefault(emptyList())
}

internal class SavedPlacesStore(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences(SAVED_PLACES_PREFS, Context.MODE_PRIVATE)

    fun load(): List<SavedPlace> = decodeSavedPlaces(prefs.getString(SAVED_PLACES_KEY, null))

    fun save(places: List<SavedPlace>) {
        prefs.edit().putString(SAVED_PLACES_KEY, encodeSavedPlaces(places.take(MAX_SAVED_PLACES))).apply()
    }
}
