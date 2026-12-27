package now.steadlane.app.location

import java.time.Duration
import java.time.Instant
import now.steadlane.app.ui.i18n.AppLanguage
import now.steadlane.app.ui.i18n.translate

internal fun reservationSecondsUntilPickup(pickupAt: Instant, now: Instant): Long =
    Duration.between(now, pickupAt).seconds.coerceAtLeast(0L)

internal fun reservationMayBeLate(
    routeEtaSeconds: Long,
    secondsUntilPickup: Long,
    safetyBufferSeconds: Long = DriverReservationPreferences.DEFAULT_ARRIVAL_BUFFER_MINUTES * 60L,
): Boolean {
    require(routeEtaSeconds >= 0) { "Route ETA cannot be negative." }
    require(secondsUntilPickup >= 0) { "Time until pickup cannot be negative." }
    require(safetyBufferSeconds >= 0) { "The arrival buffer cannot be negative." }
    return routeEtaSeconds + safetyBufferSeconds >= secondsUntilPickup
}

internal fun reservationLocationCheckDue(
    distanceSinceLastCheckMeters: Float,
    elapsedSinceLastCheckMillis: Long,
    movementThresholdMeters: Float = 1_000f,
    intervalMillis: Long = 5 * 60_000L,
): Boolean {
    require(distanceSinceLastCheckMeters.isFinite() && distanceSinceLastCheckMeters >= 0f)
    require(elapsedSinceLastCheckMillis >= 0L)
    require(movementThresholdMeters.isFinite() && movementThresholdMeters > 0f)
    require(intervalMillis > 0L)
    return distanceSinceLastCheckMeters >= movementThresholdMeters || elapsedSinceLastCheckMillis >= intervalMillis
}

internal fun reservationWarningIdsToClear(
    activeWarningIds: Set<String>,
    currentReservationIds: Set<String>,
    successfullyCheckedReservationIds: Set<String>,
    currentAtRiskReservationIds: Set<String>,
): Set<String> = (activeWarningIds - currentReservationIds) +
    (successfullyCheckedReservationIds - currentAtRiskReservationIds)

internal fun reservationMonitorStatusText(
    reservationCount: Int,
    successfulEstimateCount: Int,
    atRiskCount: Int,
    nextPickupSeconds: Long?,
    language: AppLanguage = AppLanguage.EN,
): String {
    require(reservationCount >= 0)
    require(successfulEstimateCount in 0..reservationCount)
    require(atRiskCount in 0..successfulEstimateCount)
    require(nextPickupSeconds == null || nextPickupSeconds >= 0L)
    fun t(english: String, spanish: String) = translate(language, english, spanish)
    if (reservationCount == 0) return t("Monitoring for assigned reservations in the next 24 hours.", "Supervisando reservas asignadas en las próximas 24 horas.")
    require(nextPickupSeconds != null)

    val estimatesUnavailable = successfulEstimateCount < reservationCount
    if (atRiskCount > 0) {
        return if (estimatesUnavailable) {
            t("A reservation may be difficult to reach on time. Some route estimates are unavailable.", "Puede ser difícil llegar a tiempo a una reserva. Algunas estimaciones de ruta no están disponibles.")
        } else {
            t("A reservation may be difficult to reach on time.", "Puede ser difícil llegar a tiempo a una reserva.")
        }
    }
    if (successfulEstimateCount == 0) {
        return t("No reservation route estimate succeeded. Arrival risk is unknown.", "No se logró ninguna estimación de ruta para reservas. Se desconoce el riesgo de llegada.")
    }
    if (estimatesUnavailable) {
        return t("Some reservation route estimates are unavailable. Arrival risk is unknown for those pickups.", "Algunas estimaciones de ruta para reservas no están disponibles. Se desconoce el riesgo de llegada para esas recogidas.")
    }

    val minutes = (nextPickupSeconds + 59L) / 60L
    val untilPickup = when {
        minutes == 0L -> t("under 1 min", "menos de 1 min")
        minutes < 60L -> "$minutes min"
        minutes % 60L == 0L -> t("${minutes / 60L} hr", "${minutes / 60L} h")
        else -> t("${minutes / 60L} hr ${minutes % 60L} min", "${minutes / 60L} h ${minutes % 60L} min")
    }
    return if (reservationCount == 1) t("Next reservation in $untilPickup.", "Próxima reserva en $untilPickup.")
    else t("$reservationCount reservations monitored in the next 24 hours.", "$reservationCount reservas supervisadas en las próximas 24 horas.")
}
