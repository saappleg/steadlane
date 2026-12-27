package now.steadlane.app.ui

import java.text.NumberFormat
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Currency
import java.util.Locale
import now.steadlane.app.ui.i18n.AppLanguage
import now.steadlane.app.ui.i18n.currentAppLanguage
import now.steadlane.app.ui.i18n.trNow

private fun appLocale(): Locale =
    if (currentAppLanguage == AppLanguage.ES) Locale.forLanguageTag("es-US") else Locale.getDefault()

internal fun moneyFromDollars(amount: Double?, currency: String = "USD"): String {
    if (amount == null || !amount.isFinite()) return trNow("Not available", "No disponible")
    return formatMoneyCents((amount * 100).toLong(), currency)
}

internal fun formatMoneyCents(cents: Long, currency: String = "USD"): String {
    val formatter = NumberFormat.getCurrencyInstance(appLocale())
    val code = runCatching { Currency.getInstance(currency) }.getOrNull()
    if (code != null) formatter.currency = code
    return formatter.format(cents / 100.0)
}

internal fun formatRideTime(value: String?): String {
    if (value.isNullOrBlank()) return trNow("Time not available", "Hora no disponible")
    val instant = runCatching { Instant.parse(value) }.getOrNull() ?: return value
    val pattern = if (currentAppLanguage == AppLanguage.ES) "EEE d MMM · h:mm a" else "EEE, MMM d · h:mm a"
    return DateTimeFormatter.ofPattern(pattern, appLocale())
        .withZone(ZoneId.systemDefault())
        .format(instant)
}

internal fun statusLabel(value: String, driverOnOtherRideAt: String? = null): String {
    val normalized = value.lowercase()
    if (normalized == "assigned" && !driverOnOtherRideAt.isNullOrBlank()) {
        return trNow("Driver finishing another ride", "El conductor termina otro viaje")
    }
    return when (normalized) {
        "requested", "pending" -> trNow("Requested", "Solicitado")
        "assigned", "accepted" -> trNow("Driver assigned", "Conductor asignado")
        "driver_en_route" -> trNow("Driver on the way", "Conductor en camino")
        "arrived" -> trNow("Driver arrived", "Conductor llegó")
        "in_progress" -> trNow("Ride in progress", "Viaje en curso")
        "completed" -> trNow("Completed", "Completado")
        "cancelled" -> trNow("Cancelled", "Cancelado")
        else -> value.replace('_', ' ').replaceFirstChar { it.uppercase() }
    }
}

internal fun paymentStatusLabel(value: String?): String = when (value?.lowercase()) {
    null, "" -> trNow("Payment status unavailable", "Estado de pago no disponible")
    "method_required" -> trNow("Payment method needed", "Se necesita método de pago")
    "authorization_pending" -> trNow("Card authorization pending", "Autorización de tarjeta pendiente")
    "authorized" -> trNow("Card hold placed", "Retención de tarjeta aplicada")
    "capture_pending" -> trNow("Card charge pending", "Cargo de tarjeta pendiente")
    "capture_failed" -> trNow("Card charge failed", "Falló el cargo de tarjeta")
    "authorization_failed" -> trNow("Card hold failed", "Falló la retención de tarjeta")
    "authorization_expired" -> trNow("Card hold expired", "Retención de tarjeta vencida")
    "due_on_arrival" -> trNow("Due on arrival", "Pago al llegar")
    "received" -> trNow("Driver recorded payment received", "El conductor registró el pago recibido")
    "paid" -> trNow("Paid", "Pagado")
    "partially_refunded" -> trNow("Partially refunded", "Reembolsado en parte")
    "refunded" -> trNow("Refunded", "Reembolsado")
    "reconciliation_required" -> trNow("Payment review needed", "Revisión de pago necesaria")
    "cancelled" -> trNow("No payment due", "Sin pago pendiente")
    "new" -> trNow("New", "Nuevo")
    else -> value.replace('_', ' ').replaceFirstChar { it.uppercase() }
}

internal fun formatDistance(meters: Double?): String {
    if (meters == null || !meters.isFinite() || meters < 0) {
        return trNow("Distance unavailable", "Distancia no disponible")
    }
    return if (meters < 1_609.344) {
        val feet = (meters * 3.28084).toInt()
        trNow("$feet ft away", "$feet pies de distancia")
    } else {
        val miles = "%.1f".format(appLocale(), meters / 1_609.344)
        trNow("$miles mi away", "$miles millas de distancia")
    }
}

internal fun formatEta(seconds: Long?): String {
    if (seconds == null || seconds < 0) return trNow("ETA unavailable", "Tiempo estimado no disponible")
    val minutes = ((seconds + 59) / 60).coerceAtLeast(1)
    return trNow("About $minutes min", "Aprox. $minutes min")
}
