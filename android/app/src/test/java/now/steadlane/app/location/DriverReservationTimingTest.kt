package now.steadlane.app.location

import org.junit.Assert.assertFalse
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.time.Instant
import java.time.ZoneId
import java.util.Locale

class DriverReservationTimingTest {
    @Test
    fun warnsWhenEtaPlusBufferExactlyReachesPickupTime() {
        assertTrue(reservationMayBeLate(routeEtaSeconds = 1_800, secondsUntilPickup = 2_700, safetyBufferSeconds = 15 * 60L))
    }

    @Test
    fun doesNotWarnWhenThereIsMoreThanTheBufferAfterEta() {
        assertFalse(reservationMayBeLate(routeEtaSeconds = 1_800, secondsUntilPickup = 2_701, safetyBufferSeconds = 15 * 60L))
    }

    @Test
    fun warnsForAnEtaThatAlreadyExceedsTimeRemaining() {
        assertTrue(reservationMayBeLate(routeEtaSeconds = 2_000, secondsUntilPickup = 1_000))
    }

    @Test
    fun defaultsToThirtyMinutesOfArrivalCushion() {
        assertTrue(reservationMayBeLate(routeEtaSeconds = 1_800, secondsUntilPickup = 3_600))
        assertFalse(reservationMayBeLate(routeEtaSeconds = 1_800, secondsUntilPickup = 3_601))
    }

    @Test
    fun pickupTimeRemainingIsRecomputedFromTheCurrentInstant() {
        val pickupAt = Instant.parse("2026-12-10T22:00:00Z")
        val beforeRoute = Instant.parse("2026-12-10T20:00:00Z")
        val afterRoute = beforeRoute.plusSeconds(15 * 60L)

        assertEquals(7_200L, reservationSecondsUntilPickup(pickupAt, beforeRoute))
        assertEquals(6_300L, reservationSecondsUntilPickup(pickupAt, afterRoute))
    }

    @Test
    fun pickupTimeRemainingNeverGoesNegativeAfterScheduledPickup() {
        assertEquals(
            0L,
            reservationSecondsUntilPickup(
                pickupAt = Instant.parse("2026-12-10T20:00:00Z"),
                now = Instant.parse("2026-12-10T20:00:01Z"),
            ),
        )
    }

    @Test
    fun failedRouteEstimatesKeepArrivalRiskExplicit() {
        assertEquals(
            "No reservation route estimate succeeded. Arrival risk is unknown.",
            reservationMonitorStatusText(2, 0, 0, 3_600L),
        )
        assertEquals(
            "Some reservation route estimates are unavailable. Arrival risk is unknown for those pickups.",
            reservationMonitorStatusText(2, 1, 0, 3_600L),
        )
    }

    @Test
    fun monitorStatusKeepsLateWarningWhenAnotherRouteEstimateFails() {
        assertEquals(
            "A reservation may be difficult to reach on time. Some route estimates are unavailable.",
            reservationMonitorStatusText(2, 1, 1, 3_600L),
        )
    }

    @Test
    fun monitorStatusUsesRecomputedRemainingTimeForNextReservation() {
        assertEquals(
            "Next reservation in 1 hr 45 min.",
            reservationMonitorStatusText(1, 1, 0, 6_300L),
        )
    }

    @Test
    fun movementThresholdAndFiveMinuteIntervalTriggerChecks() {
        assertTrue(reservationLocationCheckDue(1_000f, 1_000L))
        assertTrue(reservationLocationCheckDue(20f, 300_000L))
        assertFalse(reservationLocationCheckDue(999f, 299_999L))
    }

    @Test
    fun homeBasePreferencesAreSeparatedByDriverAccount() {
        val first = DriverReservationPreferences.homeBasePreferencesName("11111111-1111-4111-8111-111111111111")
        val second = DriverReservationPreferences.homeBasePreferencesName("22222222-2222-4222-8222-222222222222")

        assertNotEquals(first, second)
    }

    @Test
    fun staleArrivalWarningsAreClearedWhenReservationDisappearsOrIsSafe() {
        val toClear = reservationWarningIdsToClear(
            activeWarningIds = setOf("canceled", "still-risky"),
            currentReservationIds = setOf("still-risky", "now-safe"),
            successfullyCheckedReservationIds = setOf("now-safe", "still-risky"),
            currentAtRiskReservationIds = setOf("still-risky"),
        )

        assertEquals(setOf("canceled", "now-safe"), toClear)
    }

    @Test
    fun reservationWarningIdentifiesPickupAndLocalDateAndTime() {
        val details = reservationWarningDetails(
            pickupLabel = "CVG Terminal B",
            pickupAt = Instant.parse("2026-12-10T21:30:00Z"),
            routeDistanceMeters = 13_200.0,
            routeDurationSeconds = 1_320L,
            secondsUntilPickup = 2_700L,
            bufferMinutes = 15,
            zoneId = ZoneId.of("America/New_York"),
            locale = Locale.US,
        )

        assertTrue(details.contains("CVG Terminal B"))
        assertTrue(details.contains("Thu, Dec 10 at 4:30 PM"))
        assertTrue(details.contains("8.2 mi · 22 min"))
        assertTrue(details.contains("pickup is in 45 min"))
        assertTrue(details.contains("15-minute arrival buffer"))
    }

    @Test
    fun reservationWarningUsesSafeFallbackForBlankPickupName() {
        val details = reservationWarningDetails(
            pickupLabel = "  ",
            pickupAt = Instant.parse("2026-12-10T21:30:00Z"),
            routeDistanceMeters = 800.0,
            routeDurationSeconds = 360L,
            secondsUntilPickup = 1_800L,
            bufferMinutes = 30,
            zoneId = ZoneId.of("America/New_York"),
            locale = Locale.US,
        )

        assertTrue(details.startsWith("the saved pickup ·"))
    }
}
