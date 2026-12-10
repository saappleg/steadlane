package now.steadlane.app.location

import java.time.Duration
import java.time.Instant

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
): String {
    require(reservationCount >= 0)
    require(successfulEstimateCount in 0..reservationCount)
    require(atRiskCount in 0..successfulEstimateCount)
    require(nextPickupSeconds == null || nextPickupSeconds >= 0L)
    if (reservationCount == 0) return "Monitoring for assigned reservations in the next 24 hours."
    require(nextPickupSeconds != null)

    val estimatesUnavailable = successfulEstimateCount < reservationCount
    if (atRiskCount > 0) {
        return if (estimatesUnavailable) {
            "A reservation may be difficult to reach on time. Some route estimates are unavailable."
        } else {
            "A reservation may be difficult to reach on time."
        }
    }
    if (successfulEstimateCount == 0) {
        return "No reservation route estimate succeeded. Arrival risk is unknown."
    }
    if (estimatesUnavailable) {
        return "Some reservation route estimates are unavailable. Arrival risk is unknown for those pickups."
    }

    val minutes = (nextPickupSeconds + 59L) / 60L
    val untilPickup = when {
        minutes == 0L -> "under 1 min"
        minutes < 60L -> "$minutes min"
        minutes % 60L == 0L -> "${minutes / 60L} hr"
        else -> "${minutes / 60L} hr ${minutes % 60L} min"
    }
    return if (reservationCount == 1) "Next reservation in $untilPickup."
    else "$reservationCount reservations monitored in the next 24 hours."
}
