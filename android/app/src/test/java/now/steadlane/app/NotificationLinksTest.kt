package now.steadlane.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class NotificationLinksTest {
    private val bookingId = "22222222-2222-4222-8222-222222222222"

    @Test
    fun parsesWebDeepLinkSections() {
        assertEquals(
            NotificationDestination(NotificationTarget.RIDE_TRACKING),
            NotificationLinks.parseDestination("/#ride-tracking-section"),
        )
        assertEquals(
            NotificationDestination(NotificationTarget.PASSENGER_HISTORY),
            NotificationLinks.parseDestination("/#passenger-history-panel"),
        )
        assertEquals(
            NotificationDestination(NotificationTarget.DRIVER_PANEL),
            NotificationLinks.parseDestination("/#driver-panel"),
        )
        assertNull(NotificationLinks.parseDestination(null))
        assertNull(NotificationLinks.parseDestination("/#unknown"))
    }

    @Test
    fun normalizesOnlyValidBookingIds() {
        assertEquals(bookingId, NotificationLinks.normalizeBookingId(bookingId))
        assertEquals(bookingId, NotificationLinks.normalizeBookingId("  $bookingId  "))
        assertNull(NotificationLinks.normalizeBookingId(null))
        assertNull(NotificationLinks.normalizeBookingId(""))
        assertNull(NotificationLinks.normalizeBookingId("not-a-uuid"))
    }

    @Test
    fun keepsValidBookingIdAndFallsBackToTag() {
        assertEquals(
            NotificationDestination(NotificationTarget.RIDE_TRACKING, bookingId),
            NotificationLinks.parseDestination("/#ride-tracking-section", bookingId),
        )
        assertEquals(
            NotificationDestination(NotificationTarget.RIDE_TRACKING, bookingId),
            NotificationLinks.parseDestination("/#ride-tracking-section", tag = "steadlane-ride-$bookingId"),
        )
        assertEquals(
            NotificationDestination(NotificationTarget.RIDE_TRACKING),
            NotificationLinks.parseDestination("/#ride-tracking-section", bookingId = "not-a-uuid"),
        )
    }
}
