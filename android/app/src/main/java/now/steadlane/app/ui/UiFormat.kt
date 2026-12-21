package now.steadlane.app.ui

import java.text.NumberFormat
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Currency
import java.util.Locale

internal fun moneyFromDollars(amount: Double?, currency: String = "USD"): String {
    if (amount == null || !amount.isFinite()) return "Not available"
    return formatMoneyCents((amount * 100).toLong(), currency)
}

internal fun formatMoneyCents(cents: Long, currency: String = "USD"): String {
    val formatter = NumberFormat.getCurrencyInstance(Locale.getDefault())
    val code = runCatching { Currency.getInstance(currency) }.getOrNull()
    if (code != null) formatter.currency = code
    return formatter.format(cents / 100.0)
}

internal fun formatRideTime(value: String?): String {
    if (value.isNullOrBlank()) return "Time not available"
    val instant = runCatching { Instant.parse(value) }.getOrNull() ?: return value
    return DateTimeFormatter.ofPattern("EEE, MMM d · h:mm a", Locale.getDefault())
        .withZone(ZoneId.systemDefault())
        .format(instant)
}

internal fun statusLabel(value: String, driverOnOtherRideAt: String? = null): String {
    val normalized = value.lowercase()
    if (normalized == "assigned" && !driverOnOtherRideAt.isNullOrBlank()) {
        return "Driver finishing another ride"
    }
    return when (normalized) {
        "requested", "pending" -> "Requested"
        "assigned", "accepted" -> "Driver assigned"
        "driver_en_route" -> "Driver on the way"
        "arrived" -> "Driver arrived"
        "in_progress" -> "Ride in progress"
        "completed" -> "Completed"
        "cancelled" -> "Cancelled"
        else -> value.replace('_', ' ').replaceFirstChar { it.uppercase() }
    }
}

internal fun paymentStatusLabel(value: String?): String = when (value?.lowercase()) {
    null, "" -> "Payment status unavailable"
    "method_required" -> "Payment method needed"
    "authorization_pending" -> "Card authorization pending"
    "authorized" -> "Card hold placed"
    "capture_pending" -> "Card charge pending"
    "capture_failed" -> "Card charge failed"
    "authorization_failed" -> "Card hold failed"
    "authorization_expired" -> "Card hold expired"
    "due_on_arrival" -> "Due on arrival"
    "received" -> "Driver recorded payment received"
    "paid" -> "Paid"
    "partially_refunded" -> "Partially refunded"
    "refunded" -> "Refunded"
    "reconciliation_required" -> "Payment review needed"
    "cancelled" -> "No payment due"
    "new" -> "New"
    else -> value.replace('_', ' ').replaceFirstChar { it.uppercase() }
}

internal fun formatDistance(meters: Double?): String {
    if (meters == null || !meters.isFinite() || meters < 0) return "Distance unavailable"
    return if (meters < 1_609.344) {
        "${(meters * 3.28084).toInt()} ft away"
    } else {
        "${"%.1f".format(Locale.US, meters / 1_609.344)} mi away"
    }
}

internal fun formatEta(seconds: Long?): String {
    if (seconds == null || seconds < 0) return "ETA unavailable"
    val minutes = ((seconds + 59) / 60).coerceAtLeast(1)
    return "About $minutes min"
}
