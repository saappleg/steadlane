package now.steadlane.app

enum class NotificationTarget {
    RIDE_TRACKING,
    PASSENGER_HISTORY,
    DRIVER_PANEL,
}

data class NotificationDestination(
    val target: NotificationTarget,
    val bookingId: String? = null,
)

internal object NotificationLinks {
    /** Same keys the Worker puts in FCM data, so background FCM taps work too. */
    const val EXTRA_URL = "url"
    const val EXTRA_TAG = "tag"
    const val EXTRA_BOOKING_ID = "bookingId"

    const val RIDE_TRACKING = "/#ride-tracking-section"
    const val PASSENGER_HISTORY = "/#passenger-history-panel"
    const val DRIVER_PANEL = "/#driver-panel"

    private val UUID_PATTERN = Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$")
    private val TAG_ID_PATTERN = Regex("([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})$")

    fun parseDestination(url: String?, bookingId: String? = null, tag: String? = null): NotificationDestination? {
        val raw = url?.trim().orEmpty()
        if (raw.isEmpty()) return null
        val section = raw.substringAfter('#', raw).substringBefore('?').trim('/').lowercase()
        val target = when (section) {
            "ride-tracking-section" -> NotificationTarget.RIDE_TRACKING
            "passenger-history-panel" -> NotificationTarget.PASSENGER_HISTORY
            "driver-panel" -> NotificationTarget.DRIVER_PANEL
            else -> return null
        }
        val id = normalizeBookingId(bookingId) ?: bookingIdFromTag(tag)
        return NotificationDestination(target, id)
    }

    fun bookingIdFromTag(tag: String?): String? =
        tag?.trim()?.let { TAG_ID_PATTERN.find(it)?.groupValues?.getOrNull(1) }?.takeIf(::isUuid)

    fun normalizeBookingId(value: String?): String? = value?.trim()?.takeIf(::isUuid)

    private fun isUuid(value: String): Boolean = UUID_PATTERN.matches(value)
}
