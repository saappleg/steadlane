package now.steadlane.app.ui

import java.time.Instant
import now.steadlane.app.data.Fare
import now.steadlane.app.data.PlaceSuggestion
import now.steadlane.app.data.RouteGeometry
import now.steadlane.app.data.RoutePoint
import now.steadlane.app.data.RouteQuote
import now.steadlane.app.data.RouteStop
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PlannerDraftTest {
    @Test
    fun roundTripsDraftWithQuoteAndRebookSource() {
        val pickup = PlaceSuggestion("gp_pickup", "Cincinnati Union Terminal, Cincinnati, OH", 39.11, -84.537)
        val destination = PlaceSuggestion("gp_dest", "Newport Aquarium, Newport, KY", 39.094, -84.496)
        val quote = RouteQuote(
            id = "quote-1",
            expiresAt = "2026-12-27T16:00:00.000Z",
            bookingEligible = true,
            distanceMiles = 9.4,
            durationMinutes = 17.5,
            geometry = RouteGeometry(listOf(RoutePoint(-84.5, 39.1), RoutePoint(-84.49, 39.09))),
            stops = listOf(RouteStop("gp_stop", "The Banks, Cincinnati, OH", 39.097, -84.51)),
            fare = Fare(
                baseFare = 3.0,
                distanceCharge = 12.0,
                durationCharge = 4.0,
                minimumAdjustment = null,
                bookingFee = 2.5,
                stopCharge = null,
                knownSubtotal = 19.0,
                total = 24.0,
                currency = "USD",
                provisional = true,
            ),
        )
        val draft = PlannerDraft(
            pickup = pickup,
            destination = destination,
            pickupAt = Instant.parse("2026-12-27T15:30:00Z"),
            passengerCount = 3,
            quote = quote,
            editingTrip = false,
            rebookSourceId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2",
            rebookSourceAt = "2026-12-20T18:00:00+00:00",
        )
        val restored = decodePlannerDraft(encodePlannerDraft(draft))
        // Route geometry is left out of saved state; the rest of the quote must match.
        assertEquals(draft.copy(quote = draft.quote?.copy(geometry = RouteGeometry(emptyList()))), restored)
        val restoredQuote = requireNotNull(restored?.quote)
        assertEquals(emptyList<RoutePoint>(), restoredQuote.geometry.points)
        assertEquals(listOf("gp_stop"), restoredQuote.stops.map { it.placeId })
        assertEquals(24.0, restoredQuote.fare.total ?: 0.0, 0.0)
    }

    @Test
    fun roundTripsDraftWithoutQuoteOrDestination() {
        val draft = PlannerDraft(
            pickup = PlaceSuggestion("", "Old label", Double.NaN, Double.NaN),
            destination = null,
            pickupAt = Instant.ofEpochMilli(1_700_000_000_000),
            passengerCount = 1,
        )
        assertEquals(draft, decodePlannerDraft(encodePlannerDraft(draft)))
    }

    @Test
    fun rejectsDamagedDraftData() {
        assertNull(decodePlannerDraft(emptyList()))
        assertNull(decodePlannerDraft(listOf("1", "missing")))
    }
}
