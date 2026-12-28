package now.steadlane.app.location

import android.location.LocationManager
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DriverLocationFixTest {
    private val now = 1_800_000_000_000L

    private fun fix(
        accuracy: Float = 12f,
        capturedAt: Long = now - 5_000L,
        latitude: Double = 39.1031,
        longitude: Double = -84.5120,
    ) = DriverLocationFix(
        latitude = latitude,
        longitude = longitude,
        accuracyMeters = accuracy,
        capturedAtMillis = capturedAt,
        provider = LocationManager.GPS_PROVIDER,
    )

    @Test
    fun fixFactoryRejectsInvalidValues() {
        assertNull(driverLocationFixOrNull(Double.NaN, -84.5, 10f, now, "gps"))
        assertNull(driverLocationFixOrNull(39.1, 181.0, 10f, now, "gps"))
        assertNull(driverLocationFixOrNull(39.1, -84.5, 0f, now, "gps"))
        assertNull(driverLocationFixOrNull(39.1, -84.5, 10f, 0L, "gps"))
        val created = driverLocationFixOrNull(39.1, -84.5, 10f, now, "  ")
        assertNotNull(created)
        assertEquals("unknown", created!!.provider)
    }

    @Test
    fun freshFixWindowAllowsSmallClockSkew() {
        assertTrue(isFreshDriverFix(fix(capturedAt = now), now))
        assertTrue(isFreshDriverFix(fix(capturedAt = now - QUEUE_LOCATION_FRESH_MILLIS), now))
        assertFalse(isFreshDriverFix(fix(capturedAt = now - QUEUE_LOCATION_FRESH_MILLIS - 1L), now))
        assertTrue(isFreshDriverFix(fix(capturedAt = now + 5_000L), now))
        assertFalse(isFreshDriverFix(fix(capturedAt = now + 5_001L), now))
        assertFalse(isFreshDriverFix(null, now))
    }

    @Test
    fun usableFixRequiresValidCoordinatesAccuracyAndFreshness() {
        assertTrue(isUsableDriverFix(fix(), now))
        assertFalse(isUsableDriverFix(fix(accuracy = QUEUE_LOCATION_MAX_ACCURACY_METERS + 1f), now))
        assertFalse(isUsableDriverFix(fix(capturedAt = now - QUEUE_LOCATION_FRESH_MILLIS - 1L), now))
        assertFalse(isUsableDriverFix(fix(latitude = 95.0), now))
        assertFalse(isUsableDriverFix(null, now))
    }

    @Test
    fun chooseBestDriverFixPrefersUsableAccuracy() {
        val coarse = fix(accuracy = 800f)
        val good = fix(accuracy = 15f)
        val stale = fix(accuracy = 5f, capturedAt = now - 120_000L)
        val weak = fix(accuracy = 2_000f)
        val best = chooseBestDriverFix(listOf(coarse, stale, weak, good), now)
        assertEquals(good, best)
        assertNull(chooseBestDriverFix(listOf(stale, weak), now))
    }

    @Test
    fun newerFixPrefersLaterCaptureThenBetterAccuracy() {
        val older = fix(capturedAt = now - 10_000L)
        val newer = fix(capturedAt = now - 2_000L, accuracy = 40f)
        assertTrue(isNewerDriverFix(older, null))
        assertTrue(isNewerDriverFix(newer, older))
        assertFalse(isNewerDriverFix(older, newer))
        val moreAccurateSameTime = newer.copy(accuracyMeters = 10f)
        assertTrue(isNewerDriverFix(moreAccurateSameTime, newer))
        assertFalse(isNewerDriverFix(newer, moreAccurateSameTime))
    }

    @Test
    fun readinessRequiresPermissionAndEnabledProvider() {
        assertEquals(
            DriverLocationReadiness.PermissionDenied,
            driverLocationReadiness(DriverLocationProviderAccess(false, false, true, true, true, true)),
        )
        assertEquals(
            DriverLocationReadiness.ServicesOff,
            driverLocationReadiness(DriverLocationProviderAccess(true, true, true, true, false, false)),
        )
        assertEquals(
            DriverLocationReadiness.ProvidersUnavailable,
            driverLocationReadiness(DriverLocationProviderAccess(true, true, false, false, false, false)),
        )
        assertEquals(
            DriverLocationReadiness.Ready(listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)),
            driverLocationReadiness(DriverLocationProviderAccess(true, true, true, true, true, true)),
        )
    }

    @Test
    fun coarseOnlyUsesNetworkProviderOnly() {
        assertEquals(
            DriverLocationReadiness.Ready(listOf(LocationManager.NETWORK_PROVIDER)),
            driverLocationReadiness(DriverLocationProviderAccess(false, true, true, true, true, true)),
        )
        assertEquals(
            DriverLocationReadiness.Ready(listOf(LocationManager.NETWORK_PROVIDER)),
            driverLocationReadiness(DriverLocationProviderAccess(true, false, true, true, false, true)),
        )
        assertEquals(
            DriverLocationReadiness.ServicesOff,
            driverLocationReadiness(DriverLocationProviderAccess(true, false, true, false, false, false)),
        )
    }
}
