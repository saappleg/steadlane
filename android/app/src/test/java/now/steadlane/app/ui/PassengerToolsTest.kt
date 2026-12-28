package now.steadlane.app.ui

import java.time.Instant
import now.steadlane.app.data.Booking
import now.steadlane.app.data.DriverEarnings
import now.steadlane.app.data.EarningsRow
import now.steadlane.app.data.EarningsSummary
import now.steadlane.app.data.PlaceSuggestion
import now.steadlane.app.data.RouteGeometry
import now.steadlane.app.data.RoutePoint
import now.steadlane.app.data.TransferredTipEarnings
import now.steadlane.app.data.TransferredTipRow
import now.steadlane.app.data.TransferredTipSummary
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PassengerToolsTest {
    @Test
    fun quickPickupTimesRoundUpAndRespectLeadTime() {
        val now = Instant.parse("2026-12-27T15:02:10Z")
        assertEquals(Instant.parse("2026-12-27T15:10:00Z"), quickPickupInstant(now, QuickPickupOption.SOONEST))
        assertEquals(Instant.parse("2026-12-27T15:35:00Z"), quickPickupInstant(now, QuickPickupOption.IN_THIRTY_MINUTES))
        assertEquals(Instant.parse("2026-12-27T16:05:00Z"), quickPickupInstant(now, QuickPickupOption.IN_ONE_HOUR))
        val onBoundary = Instant.parse("2026-12-27T15:00:00Z")
        assertEquals(Instant.parse("2026-12-27T15:05:00Z"), quickPickupInstant(onBoundary, QuickPickupOption.SOONEST))
    }

    @Test
    fun airportHintMatchesCvgNamesOnly() {
        assertTrue(isAirportLabel("Cincinnati/Northern Kentucky International Airport, Hebron, KY"))
        assertTrue(isAirportLabel("CVG Airport, Hebron, KY"))
        assertFalse(isAirportLabel("Cincinnati, OH"))
        assertFalse(isAirportLabel(null))
    }

    @Test
    fun savedPlacesRoundTripAndReplaceCaseInsensitively() {
        val home = SavedPlace("Home", PlaceSuggestion("gp_home", "123 Main St, Cincinnati, OH", 39.1, -84.5))
        val work = SavedPlace("Work", PlaceSuggestion("gp_work", "456 Vine St, Cincinnati, OH", 39.11, -84.51))
        var places = addOrReplaceSavedPlace(emptyList(), " Home ", home.place)
        assertEquals(listOf(home), places)
        places = addOrReplaceSavedPlace(places!!, "work", work.place)
        assertEquals(listOf("Home", "work"), places!!.map { it.label })
        val updatedHome = PlaceSuggestion("gp_home2", "789 Oak St, Cincinnati, OH", 39.12, -84.52)
        places = addOrReplaceSavedPlace(places, "home", updatedHome)
        assertEquals(2, places!!.size)
        assertEquals(updatedHome, places.first().place)
        val decoded = decodeSavedPlaces(encodeSavedPlaces(places))
        assertEquals(places, decoded)
        assertEquals(listOf(SavedPlace("work", work.place)), removeSavedPlace(places, "HOME"))
    }

    @Test
    fun savedPlacesRejectInvalidInputAndCapAtSix() {
        val place = PlaceSuggestion("gp_1", "One Place, Cincinnati, OH", 39.1, -84.5)
        assertNull(addOrReplaceSavedPlace(emptyList(), "   ", place))
        assertNull(addOrReplaceSavedPlace(emptyList(), "x".repeat(MAX_SAVED_PLACE_LABEL_LENGTH + 1), place))
        assertNull(addOrReplaceSavedPlace(emptyList(), "Home", PlaceSuggestion("gp_bad", "Bad", Double.NaN, -84.5)))
        assertNull(addOrReplaceSavedPlace(emptyList(), "Home", PlaceSuggestion("", "No ID", 39.1, -84.5)))
        var places = emptyList<SavedPlace>()
        (1..MAX_SAVED_PLACES).forEach { index ->
            places = addOrReplaceSavedPlace(places, "Place $index", place.copy(placeId = "gp_$index"))!!
        }
        assertEquals(MAX_SAVED_PLACES, places.size)
        assertNull(addOrReplaceSavedPlace(places, "Place 7", place.copy(placeId = "gp_7")))
        // Replacing an existing label still works at the cap.
        assertEquals(MAX_SAVED_PLACES, addOrReplaceSavedPlace(places, "place 1", place.copy(placeId = "gp_new"))!!.size)
        assertEquals(emptyList<SavedPlace>(), decodeSavedPlaces("not json"))
        assertEquals(emptyList<SavedPlace>(), decodeSavedPlaces("[]"))
    }

    @Test
    fun rideEndpointUsesRouteEndsAndRejectsInvalidGeometry() {
        val geometry = RouteGeometry(
            listOf(
                RoutePoint(longitude = -84.5, latitude = 39.1),
                RoutePoint(longitude = -84.6, latitude = 39.05),
            ),
        )
        assertEquals(RideEndpoint(39.1, -84.5), rideEndpoint(geometry, forPickup = true))
        assertEquals(RideEndpoint(39.05, -84.6), rideEndpoint(geometry, forPickup = false))
        assertNull(rideEndpoint(null, forPickup = true))
        assertNull(rideEndpoint(RouteGeometry(emptyList()), forPickup = true))
        assertNull(rideEndpoint(RouteGeometry(listOf(RoutePoint(-84.5, 39.1))), forPickup = false))
        assertNull(rideEndpoint(RouteGeometry(listOf(RoutePoint(-84.5, Double.NaN), RoutePoint(-84.6, 39.05))), forPickup = true))
        assertNull(rideEndpoint(RouteGeometry(listOf(RoutePoint(-84.5, 39.1), RoutePoint(-84.6, 91.0))), forPickup = false))
        assertNull(rideEndpoint(RouteGeometry(listOf(RoutePoint(181.0, 39.1), RoutePoint(-84.6, 39.05))), forPickup = true))
    }

    @Test
    fun savedPlaceFailureMatchesPlannerRules() {
        val place = PlaceSuggestion("gp_home", "123 Main St, Cincinnati, OH", 39.1, -84.5)
        val existing = listOf(SavedPlace("Home", place))
        assertEquals(SavedPlaceFailure.InvalidLabel, savedPlaceFailure(existing, "   ", place))
        assertEquals(SavedPlaceFailure.InvalidLabel, savedPlaceFailure(existing, "x".repeat(MAX_SAVED_PLACE_LABEL_LENGTH + 1), place))
        assertEquals(SavedPlaceFailure.InvalidPlace, savedPlaceFailure(existing, "Home", place.copy(latitude = Double.NaN)))
        assertNull(savedPlaceFailure(existing, "home", place.copy(placeId = "gp_other")))
        var full = emptyList<SavedPlace>()
        (1..MAX_SAVED_PLACES).forEach { index ->
            full = addOrReplaceSavedPlace(full, "Place $index", place.copy(placeId = "gp_$index"))!!
        }
        assertEquals(SavedPlaceFailure.LimitReached, savedPlaceFailure(full, "Place 7", place.copy(placeId = "gp_7")))
        assertNull(savedPlaceFailure(full, "place 1", place.copy(placeId = "gp_new")))
    }

    @Test
    fun receiptTextIncludesRideAndPaymentDetails() {
        val booking = Booking(
            id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
            pickupLabel = "Pickup A",
            destinationLabel = "Destination B",
            pickupAt = "2026-12-27T15:30:00Z",
            passengerCount = 2,
            status = "completed",
            fareTotalCents = 1234,
            currency = "USD",
            paymentMethod = "card",
            paymentStatus = "paid",
            driverId = null,
            routeGeometry = null,
            stops = emptyList(),
            driverName = "Sam",
        )
        val text = buildRideReceiptText(booking)
        assertTrue(text.contains("Ride ID: bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1"))
        assertTrue(text.contains("From: Pickup A"))
        assertTrue(text.contains("To: Destination B"))
        assertTrue(text.contains("Driver: Sam"))
        assertTrue(text.contains("Passengers: 2"))
        assertTrue(text.contains("Payment status: paid"))
    }

    @Test
    fun csvEscapesCellsAndBlocksSpreadsheetFormulas() {
        assertEquals("'=SUM(A1:A2)", csvCell("=SUM(A1:A2)"))
        assertEquals("'+1", csvCell("+1"))
        assertEquals("'-2", csvCell("-2"))
        assertEquals("'@cmd", csvCell("@cmd"))
        assertEquals("\"Main St, Apt 2\"", csvCell("Main St, Apt 2"))
        assertEquals("\"Say \"\"hi\"\"\"", csvCell("Say \"hi\""))
        assertEquals("plain", csvCell("plain"))
    }

    @Test
    fun driverStatementIncludesSummaryActivityAndTips() {
        val earnings = DriverEarnings(
            summary = EarningsSummary(
                "USD", 1, 1234, "Gross completed fares; not take-home pay or a payout.", false,
                takeHomePayCents = 1146,
                estimatedStripeFeeCount = 0,
                takeHomeDescription = "Take-home pay after booking fees and Stripe fees. Rides without a recorded Stripe fee use an estimate. Not a payout.",
            ),
            activity = listOf(
                EarningsRow(
                    bookingId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1",
                    completedAt = "2026-12-20T18:00:00Z",
                    grossFareCents = 1234,
                    currency = "USD",
                    pickupLabel = "=HYPERLINK(\"http://bad\")",
                    destinationLabel = "Main St, Apt 2",
                    paymentStatus = "paid",
                    provisional = false,
                    bookingFeeCents = 60,
                    stripeFeeCents = 28,
                    stripeFeeEstimated = false,
                    pickupFeeCents = 0,
                    takeHomePayCents = 1146,
                ),
            ),
            transferredTips = TransferredTipEarnings(
                summary = TransferredTipSummary("USD", 1, 250),
                activity = listOf(
                    TransferredTipRow("bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1", 250, "USD", "2026-12-20T19:00:00Z"),
                ),
            ),
        )
        val csv = buildDriverStatementCsv(earnings, Instant.parse("2026-12-27T12:00:00Z"))
        assertTrue(csv.contains("Steadlane driver statement"))
        assertTrue(csv.contains("Generated,2026-12-27T12:00:00Z"))
        assertTrue(csv.contains("Take-home pay,11.46,USD,Take-home pay after booking fees and Stripe fees. Rides without a recorded Stripe fee use an estimate. Not a payout."))
        assertTrue(csv.contains("Gross passenger fares,12.34,USD,Before booking fees and Stripe fees."))
        assertTrue(csv.contains("Ride,2026-12-20T18:00:00Z,bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1,\"'=HYPERLINK(\"\"http://bad\"\")\",\"Main St, Apt 2\",paid,11.46,12.34,0.60,0.28,Stripe reported,USD,Take-home pay"))
        assertTrue(csv.contains("Confirmed tips transferred,1,2.50,USD"))
        assertTrue(csv.contains("\"'=HYPERLINK(\"\"http://bad\"\")\""))
        assertTrue(csv.contains("\"Main St, Apt 2\""))
        assertTrue(csv.contains("Tip,2026-12-20T19:00:00Z,bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1,,,,"))
        assertTrue(csv.contains("Confirmed Stripe transfer"))
    }
}
