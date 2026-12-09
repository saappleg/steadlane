package now.steadlane.app.ui

import android.content.Intent
import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.net.Uri
import android.text.format.DateFormat
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Divider
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import androidx.compose.ui.Alignment
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.UUID
import kotlinx.coroutines.launch
import now.steadlane.app.AppGraph
import now.steadlane.app.data.Booking
import now.steadlane.app.data.CustomerDriver
import now.steadlane.app.data.PlaceSuggestion
import now.steadlane.app.data.RouteQuote
import now.steadlane.app.ui.components.AddressLookup
import now.steadlane.app.ui.components.EmptyMessage
import now.steadlane.app.ui.components.ErrorMessage
import now.steadlane.app.ui.components.FeatureClosed
import now.steadlane.app.ui.components.LoadingMessage
import now.steadlane.app.ui.components.RouteMapPanel
import now.steadlane.app.ui.components.ScreenContent
import now.steadlane.app.ui.components.ScreenHeading
import now.steadlane.app.ui.components.SolidPanel

@Composable
internal fun PassengerPlanScreen(graph: AppGraph, onOpenRide: (String) -> Unit) {
    var pickup by remember { mutableStateOf<PlaceSuggestion?>(null) }
    var destination by remember { mutableStateOf<PlaceSuggestion?>(null) }
    var pickupCount by remember { mutableStateOf(1) }
    var pickupAt by remember { mutableStateOf(Instant.now().plusSeconds(3_600)) }
    var quote by remember { mutableStateOf<RouteQuote?>(null) }
    var editingTrip by rememberSaveable { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val context = LocalContext.current

    fun choosePickupDate() {
        val zone = ZoneId.systemDefault()
        val local = LocalDateTime.ofInstant(pickupAt, zone)
        DatePickerDialog(
            context,
            { _, year, month, day ->
                val date = LocalDate.of(year, month + 1, day)
                val selectedTime = LocalDateTime.ofInstant(pickupAt, zone).toLocalTime()
                val combined = LocalDateTime.of(date, selectedTime).atZone(zone).toInstant()
                pickupAt = combined
                quote = null
                editingTrip = true
                val localTime = LocalDateTime.ofInstant(combined, zone).toLocalTime()
                TimePickerDialog(
                    context,
                    { _, hour, minute ->
                        pickupAt = LocalDateTime.of(date, LocalTime.of(hour, minute)).atZone(zone).toInstant()
                        quote = null
                        editingTrip = true
                    },
                    localTime.hour,
                    localTime.minute,
                    DateFormat.is24HourFormat(context),
                ).show()
            },
            local.year,
            local.monthValue - 1,
            local.dayOfMonth,
        ).apply {
            datePicker.minDate = System.currentTimeMillis()
        }.show()
    }

    val showingEstimate = quote != null && !editingTrip

    ScreenContent(modifier = Modifier.verticalScroll(rememberScrollState())) {
        ScreenHeading(
            eyebrow = "Ride",
            title = if (showingEstimate) "Your route" else "Where to?",
            detail = if (showingEstimate) {
                "Review the route, pickup time, and current fare estimate."
            } else {
                "Choose your pickup and destination to see the route and estimated fare."
            },
        )

        if (showingEstimate) {
            quote?.let { result ->
                EstimateResult(
                    graph = graph,
                    quote = result,
                    pickupLabel = pickup?.label.orEmpty(),
                    destinationLabel = destination?.label.orEmpty(),
                    pickupAt = pickupAt,
                    passengerCount = pickupCount,
                    onOpenRide = onOpenRide,
                )
            }
            TextButton(onClick = { editingTrip = true }, modifier = Modifier.height(48.dp)) {
                Text("Change trip details")
            }
        } else {
            SolidPanel {
                Text("Trip details", style = MaterialTheme.typography.titleLarge)
                AddressLookup(
                    label = "Pickup",
                    onSearch = graph.api::searchAddresses,
                    onSelectionChanged = { selected -> pickup = selected; quote = null; editingTrip = true },
                )
                AddressLookup(
                    label = "Destination",
                    onSearch = graph.api::searchAddresses,
                    onSelectionChanged = { selected -> destination = selected; quote = null; editingTrip = true },
                )

                Divider(color = MaterialTheme.colorScheme.outlineVariant)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text("Pickup time", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(
                            DateTimeFormatter.ofPattern("EEE, MMM d · h:mm a", Locale.getDefault())
                                .withZone(ZoneId.systemDefault()).format(pickupAt),
                            style = MaterialTheme.typography.bodyLarge,
                        )
                    }
                    OutlinedButton(onClick = ::choosePickupDate, modifier = Modifier.height(48.dp)) {
                        Text("Change")
                    }
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text("Passengers", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text("$pickupCount of 6", style = MaterialTheme.typography.titleMedium)
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        OutlinedButton(
                            onClick = { pickupCount = (pickupCount - 1).coerceAtLeast(1); quote = null; editingTrip = true },
                            enabled = pickupCount > 1,
                            modifier = Modifier.height(48.dp).semantics { contentDescription = "Decrease passenger count" },
                        ) { Text("−") }
                        OutlinedButton(
                            onClick = { pickupCount = (pickupCount + 1).coerceAtMost(6); quote = null; editingTrip = true },
                            enabled = pickupCount < 6,
                            modifier = Modifier.height(48.dp).semantics { contentDescription = "Increase passenger count" },
                        ) { Text("+") }
                    }
                }

                Button(
                    onClick = {
                        val chosenPickup = pickup
                        val chosenDestination = destination
                        if (chosenPickup == null || chosenDestination == null) {
                            error = "Choose a pickup and destination from the search results."
                        } else if (chosenPickup.placeId == chosenDestination.placeId) {
                            error = "Choose a different pickup and destination."
                        } else if (pickupAt.isBefore(Instant.now().plusSeconds(300))) {
                            error = "Choose a pickup time at least five minutes from now."
                        } else {
                            error = null
                            loading = true
                            quote = null
                            scope.launch {
                                try {
                                    quote = graph.api.createRouteQuote(
                                        pickup = chosenPickup,
                                        destination = chosenDestination,
                                        pickupAt = pickupAt.toString(),
                                        passengerCount = pickupCount,
                                    )
                                    editingTrip = false
                                } catch (cause: Exception) {
                                    error = cause.message ?: "The route estimate could not be calculated."
                                } finally {
                                    loading = false
                                }
                            }
                        }
                    },
                    enabled = !loading,
                    modifier = Modifier.fillMaxWidth().height(52.dp),
                ) {
                    Text(if (loading) "Calculating route…" else "See route and fare")
                }
            }
        }

        error?.let { ErrorMessage(it) }
        if (loading) LoadingMessage("Getting driving distance and fare…")
    }
}

@Composable
private fun EstimateResult(
    graph: AppGraph,
    quote: RouteQuote,
    pickupLabel: String,
    destinationLabel: String,
    pickupAt: Instant,
    passengerCount: Int,
    onOpenRide: (String) -> Unit,
) {
    var showFareBreakdown by remember(quote.id) { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(16.dp)) {
        RouteMapPanel(
            graph = graph,
            geometry = quote.geometry,
            stops = quote.stops,
            mapDescription = "Map for the selected driving route, ${"%.1f".format(Locale.US, quote.distanceMiles)} miles.",
            heightDp = 372,
        )
        SolidPanel {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(
                        if (quote.fare.total == null) "Known subtotal" else "Estimated fare",
                        style = MaterialTheme.typography.labelLarge,
                        color = MaterialTheme.colorScheme.primary,
                    )
                    Text(
                        moneyFromDollars(quote.fare.total ?: quote.fare.knownSubtotal, quote.fare.currency),
                        style = MaterialTheme.typography.displaySmall,
                    )
                }
                Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Text("${"%.1f".format(Locale.US, quote.distanceMiles)} mi", style = MaterialTheme.typography.titleLarge)
                    Text("${quote.durationMinutes.toInt()} min drive", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
            Text(
                if (quote.fare.provisional) {
                    "Provisional beta estimate. It is not a confirmed fare."
                } else {
                    "Estimate from the route and current fare configuration."
                },
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Divider(color = MaterialTheme.colorScheme.outlineVariant)
            RouteStopSummary("Pickup", pickupLabel)
            RouteStopSummary("Destination", destinationLabel)
            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                MetricBlock(
                    "Pickup time",
                    DateTimeFormatter.ofPattern("EEE, MMM d · h:mm a", Locale.getDefault())
                        .withZone(ZoneId.systemDefault()).format(pickupAt),
                )
                MetricBlock("Passengers", "$passengerCount")
            }
            Divider(color = MaterialTheme.colorScheme.outlineVariant)
            TextButton(
                onClick = { showFareBreakdown = !showFareBreakdown },
                modifier = Modifier.height(48.dp),
            ) {
                Text(if (showFareBreakdown) "Hide fare breakdown" else "View fare breakdown")
            }
            if (showFareBreakdown) {
                FareLine("Base fare", quote.fare.baseFare, quote.fare.currency)
                FareLine("Distance", quote.fare.distanceCharge, quote.fare.currency)
                FareLine("Time", quote.fare.durationCharge, quote.fare.currency)
                if (quote.fare.minimumAdjustment != null && quote.fare.minimumAdjustment > 0) {
                    FareLine("Minimum fare adjustment", quote.fare.minimumAdjustment, quote.fare.currency)
                }
                FareLine("Booking fee", quote.fare.bookingFee, quote.fare.currency)
            }
            Text(
                "This fare is an estimate. Ride requests and payments are not available yet.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        if (!graph.config.bookingRequestsEnabled) {
            FeatureClosed(
                title = "Ride requests are closed",
                detail = "You can plan routes and review estimates while booking remains disabled.",
            )
        } else {
            CustomerDispatchRequestSection(graph, quote, pickupAt, onOpenRide)
        }
    }
}

@Composable
private fun RouteStopSummary(label: String, place: String) {
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(label, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(place, style = MaterialTheme.typography.bodyLarge)
    }
}

@Composable
private fun CustomerDispatchRequestSection(
    graph: AppGraph,
    quote: RouteQuote,
    pickupAt: Instant,
    onOpenRide: (String) -> Unit,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var drivers by remember(quote.id) { mutableStateOf<List<CustomerDriver>?>(null) }
    var favoriteIds by remember(quote.id) { mutableStateOf<List<String>>(emptyList()) }
    var directoryLoading by remember(quote.id) { mutableStateOf(true) }
    var directoryError by remember(quote.id) { mutableStateOf<String?>(null) }
    var savingFavorites by remember(quote.id) { mutableStateOf(false) }
    var favoriteError by remember(quote.id) { mutableStateOf<String?>(null) }
    var selectedDriverId by rememberSaveable(quote.id) { mutableStateOf<String?>(null) }
    var paymentMethod by rememberSaveable(quote.id) { mutableStateOf<String?>(null) }
    var driverMenuExpanded by remember(quote.id) { mutableStateOf(false) }
    var paymentMenuExpanded by remember(quote.id) { mutableStateOf(false) }
    var requestRunning by remember(quote.id) { mutableStateOf(false) }
    var requestError by remember(quote.id) { mutableStateOf<String?>(null) }
    var idempotencyKey by rememberSaveable(quote.id) { mutableStateOf(UUID.randomUUID().toString()) }

    suspend fun loadDirectory() {
        directoryLoading = true
        directoryError = null
        try {
            val savedFavorites = graph.api.listCustomerFavoriteIds()
            val listedDrivers = graph.api.listCustomerDrivers(pickupAt.toString())
            favoriteIds = savedFavorites
            drivers = listedDrivers
            if (selectedDriverId != null && listedDrivers.none { it.id == selectedDriverId && it.available != false }) {
                selectedDriverId = null
            }
        } catch (cause: Exception) {
            directoryError = cause.message ?: "Public driver options could not be loaded."
        } finally {
            directoryLoading = false
        }
    }

    androidx.compose.runtime.LaunchedEffect(quote.id, pickupAt) { loadDirectory() }

    fun saveFavorites(nextIds: List<String>) {
        if (savingFavorites || nextIds.size > 20 || nextIds.distinct().size != nextIds.size) return
        val previous = favoriteIds
        savingFavorites = true
        favoriteError = null
        scope.launch {
            try {
                favoriteIds = graph.api.saveCustomerFavoriteIds(nextIds)
            } catch (cause: Exception) {
                favoriteIds = previous
                favoriteError = cause.message ?: "Favorite drivers could not be saved."
            } finally {
                savingFavorites = false
            }
        }
    }

    val currentDrivers = drivers.orEmpty()
    val sortedDrivers = currentDrivers.sortedWith(
        compareBy<CustomerDriver> { favoriteIds.indexOf(it.id).let { position -> if (position < 0) Int.MAX_VALUE else position } }
            .thenByDescending { it.available == true }
            .thenBy { it.displayName.lowercase(Locale.getDefault()) },
    )
    val paymentOptions = buildList {
        add("cash" to "Cash on arrival")
        add("cash_app" to "Cash App on arrival")
        add("venmo" to "Venmo on arrival")
        add("zelle" to "Zelle on arrival")
        add("tap_to_pay" to "Tap to Pay on arrival")
        add("other" to "Other on-arrival payment")
        if (graph.config.stripePaymentsEnabled) add("card" to "Card through Stripe Checkout")
    }
    val selectedPaymentLabel = paymentOptions.firstOrNull { it.first == paymentMethod }?.second
    val quoteIsCurrent = quote.id != null && quote.bookingEligible &&
        quote.fare.total != null && quote.fare.total.isFinite() &&
        (quote.stops.isEmpty() || quote.fare.stopCharge != null) &&
        quote.expiresAt?.let { expiry ->
            runCatching { Instant.parse(expiry).isAfter(Instant.now()) }.getOrDefault(false)
        } == true

    SolidPanel {
        Text("Choose a driver", style = MaterialTheme.typography.titleLarge)
        Text(
            "Only drivers who chose to appear publicly are listed. Availability is checked for this pickup time.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text("Preferred driver", style = MaterialTheme.typography.titleMedium)
        androidx.compose.foundation.layout.Box {
            OutlinedButton(
                onClick = { driverMenuExpanded = true },
                modifier = Modifier.fillMaxWidth().height(48.dp),
            ) {
                Text(currentDrivers.firstOrNull { it.id == selectedDriverId }?.displayName ?: "No driver preference")
            }
            DropdownMenu(expanded = driverMenuExpanded, onDismissRequest = { driverMenuExpanded = false }) {
                DropdownMenuItem(
                    text = { Text("No driver preference") },
                    onClick = { selectedDriverId = null; driverMenuExpanded = false },
                )
                sortedDrivers.forEach { driver ->
                    DropdownMenuItem(
                        enabled = driver.available != false,
                        text = {
                            Column {
                                Text(driver.displayName)
                                Text(
                                    when (driver.available) {
                                        true -> if (driver.isFavorite) "Favorite · available" else "Available for this time"
                                        false -> "Unavailable for this time"
                                        null -> "Availability not confirmed"
                                    },
                                    style = MaterialTheme.typography.labelMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        },
                        onClick = { selectedDriverId = driver.id; driverMenuExpanded = false },
                    )
                }
            }
        }

        Text("Favorite drivers", style = MaterialTheme.typography.titleMedium)
        if (directoryLoading && drivers == null) {
            LoadingMessage("Loading public driver options…")
        } else if (directoryError != null) {
            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Text("Driver options are unavailable", color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.titleMedium)
                Text(directoryError!!, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                TextButton(onClick = { scope.launch { loadDirectory() } }, modifier = Modifier.height(48.dp)) { Text("Retry") }
            }
        } else if (sortedDrivers.isEmpty() && favoriteIds.isEmpty()) {
            EmptyMessage("No public drivers available", "You can request a ride without choosing a driver.")
        } else {
            favoriteIds.forEachIndexed { index, id ->
                val driver = currentDrivers.firstOrNull { it.id == id }
                val favoriteName = driver?.displayName ?: "saved driver"
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        DriverNameMark(driver?.displayName ?: "Saved driver", modifier = Modifier.size(42.dp))
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(
                                driver?.displayName ?: "Saved driver no longer listed",
                                style = MaterialTheme.typography.titleMedium,
                            )
                            Text("Favorite ${index + 1}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        TextButton(
                            onClick = { saveFavorites(favoriteIds.toMutableList().apply { add(index - 1, removeAt(index)) }) },
                            enabled = !savingFavorites && index > 0,
                            modifier = Modifier.size(44.dp).semantics { contentDescription = "Move $favoriteName up in favorites" },
                        ) { Text("↑") }
                        TextButton(
                            onClick = { saveFavorites(favoriteIds.toMutableList().apply { add(index + 1, removeAt(index)) }) },
                            enabled = !savingFavorites && index < favoriteIds.lastIndex,
                            modifier = Modifier.size(44.dp).semantics { contentDescription = "Move $favoriteName down in favorites" },
                        ) { Text("↓") }
                    }
                    TextButton(
                        onClick = { saveFavorites(favoriteIds.filterNot { it == id }) },
                        enabled = !savingFavorites,
                        modifier = Modifier.height(44.dp).semantics { contentDescription = "Remove $favoriteName from favorites" },
                    ) { Text("Remove favorite") }
                }
                if (index != favoriteIds.lastIndex) Divider(color = MaterialTheme.colorScheme.outlineVariant)
            }
            if (sortedDrivers.isNotEmpty()) {
                sortedDrivers.forEachIndexed { driverIndex, driver ->
                    val isFavorite = driver.id in favoriteIds
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        DriverNameMark(driver.displayName, modifier = Modifier.size(42.dp))
                        Column(modifier = Modifier.weight(1f)) {
                            Text(driver.displayName, style = MaterialTheme.typography.titleMedium)
                            Text(
                                when (driver.available) {
                                    true -> "Available for this pickup time"
                                    false -> "Unavailable for this pickup time"
                                    null -> "Availability not confirmed"
                                },
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        TextButton(
                            onClick = {
                                val next = if (isFavorite) favoriteIds.filterNot { it == driver.id } else favoriteIds + driver.id
                                saveFavorites(next)
                            },
                            enabled = !savingFavorites && (isFavorite || favoriteIds.size < 20),
                            modifier = Modifier.height(48.dp),
                        ) { Text(if (isFavorite) "Remove favorite" else "Add favorite") }
                    }
                    if (driverIndex < sortedDrivers.lastIndex) Divider(color = MaterialTheme.colorScheme.outlineVariant)
                }
            }
        }

        if (savingFavorites) Text("Saving favorite order…", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        favoriteError?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }

        Divider(color = MaterialTheme.colorScheme.outlineVariant)
        Text("Payment", style = MaterialTheme.typography.titleLarge)
        androidx.compose.foundation.layout.Box {
            OutlinedButton(
                onClick = { paymentMenuExpanded = true },
                modifier = Modifier.fillMaxWidth().height(48.dp),
            ) { Text(selectedPaymentLabel ?: "Choose a payment method") }
            DropdownMenu(expanded = paymentMenuExpanded, onDismissRequest = { paymentMenuExpanded = false }) {
                paymentOptions.forEach { (value, label) ->
                    DropdownMenuItem(
                        text = { Text(label) },
                        onClick = { paymentMethod = value; paymentMenuExpanded = false; requestError = null },
                    )
                }
            }
        }
        if (paymentMethod == "card") {
            Text(
                "Stripe Checkout opens in your browser to place a temporary authorization hold. The charge is captured only if a driver accepts.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        } else if (paymentMethod != null) {
            Text(
                if (paymentMethod == "tap_to_pay") {
                    "Tap to Pay is handled in the Stripe Dashboard mobile app. Steadlane only records the driver’s confirmation and cannot process or verify that payment."
                } else {
                    "Payment is collected on arrival. The driver records receipt; Steadlane does not verify the payment."
                },
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        if (!quoteIsCurrent) {
            Text(
                "Get a current, complete route estimate before requesting this ride.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        requestError?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }
        Button(
            onClick = {
                val selectedPaymentMethod = paymentMethod
                if (selectedPaymentMethod == null) {
                    requestError = "Choose how you’ll pay before requesting this ride."
                } else if (!quoteIsCurrent) {
                    requestError = "Get a current, complete route estimate before requesting this ride."
                } else {
                    requestRunning = true
                    requestError = null
                    scope.launch {
                        try {
                            val booking = graph.api.createBooking(
                                quoteId = quote.id,
                                idempotencyKey = idempotencyKey,
                                paymentMethod = selectedPaymentMethod,
                                requestedDriverId = selectedDriverId,
                            )
                            idempotencyKey = UUID.randomUUID().toString()
                            if (selectedPaymentMethod == "card") {
                                try {
                                    val checkoutUrl = graph.api.createCheckoutSession(booking.id)
                                    context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(checkoutUrl)))
                                } catch (cause: Exception) {
                                    requestError = "Your ride request was sent, but card authorization could not be opened. Open ride details and refresh; do not send another request."
                                    onOpenRide(booking.id)
                                    return@launch
                                }
                            }
                            onOpenRide(booking.id)
                        } catch (cause: Exception) {
                            requestError = cause.message ?: "The ride request could not be confirmed. Retry this request to safely reuse its request key."
                        } finally {
                            requestRunning = false
                        }
                    }
                }
            },
            enabled = !requestRunning && quoteIsCurrent && paymentMethod != null,
            modifier = Modifier.fillMaxWidth().height(52.dp),
        ) { Text(if (requestRunning) "Sending ride request…" else "Request this ride") }
    }
}

@Composable
private fun MetricBlock(label: String, value: String) {
    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
        Text(label, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, style = MaterialTheme.typography.titleLarge)
    }
}

@Composable
private fun DriverNameMark(name: String, modifier: Modifier = Modifier) {
    Surface(
        modifier = modifier,
        shape = CircleShape,
        color = MaterialTheme.colorScheme.primaryContainer,
        contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
    ) {
        Box(contentAlignment = Alignment.Center) {
            Text(
                name.trim().firstOrNull()?.uppercaseChar()?.toString() ?: "?",
                style = MaterialTheme.typography.titleMedium,
            )
        }
    }
}

@Composable
private fun FareLine(label: String, amount: Double?, currency: String) {
    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, style = MaterialTheme.typography.bodyMedium)
        Text(moneyFromDollars(amount, currency), style = MaterialTheme.typography.bodyMedium)
    }
}

@Composable
internal fun PassengerRidesScreen(graph: AppGraph, onOpenRide: (String) -> Unit) {
    var bookings by remember { mutableStateOf<List<Booking>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(true) }
    val scope = rememberCoroutineScope()

    fun refresh() {
        loading = true
        error = null
        scope.launch {
            try {
                bookings = graph.api.listBookings()
            } catch (cause: Exception) {
                error = cause.message ?: "Your rides could not be loaded."
            } finally {
                loading = false
            }
        }
    }
    androidx.compose.runtime.LaunchedEffect(Unit) { refresh() }

    ScreenContent(modifier = Modifier.verticalScroll(rememberScrollState())) {
        ScreenHeading("Passenger", "Your rides", "Ride status and payment records from your account.")
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
            TextButton(onClick = ::refresh, enabled = !loading) { Text("Refresh") }
        }
        if (loading && bookings == null) LoadingMessage("Loading your rides…")
        error?.let { ErrorMessage(it, ::refresh) }
        val rows = bookings?.filter { it.isOwnRequest == true }
        if (!loading && error == null && rows.isNullOrEmpty()) {
            EmptyMessage("No rides yet", "When rides are available, they’ll appear here.")
        }
        val visibleRows = rows.orEmpty()
        visibleRows.forEachIndexed { index, booking ->
            BookingRow(booking, onOpen = { onOpenRide(booking.id) })
            if (index != visibleRows.lastIndex) Divider(color = MaterialTheme.colorScheme.outlineVariant)
        }
    }
}

@Composable
private fun BookingRow(booking: Booking, onOpen: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(5.dp), modifier = Modifier.fillMaxWidth()) {
        Text(booking.destinationLabel, style = MaterialTheme.typography.titleLarge)
        Text("From ${booking.pickupLabel}", style = MaterialTheme.typography.bodyMedium)
        booking.requestedDriverName?.let { Text("Requested driver · $it", style = MaterialTheme.typography.bodyMedium) }
        booking.driverName?.let { Text("Driver · $it", style = MaterialTheme.typography.bodyMedium) }
        when (booking.dispatchStatus) {
            "waiting" -> Text("Waiting for the requested driver.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            "fallback" -> Text("The request is being offered to other available drivers.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            "cancelled_no_drivers" -> Text(
                booking.cancellationReason?.takeIf(String::isNotBlank) ?: "The request was cancelled because no drivers were available.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.error,
            )
        }
        booking.dispatchMessage?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        if (booking.dispatchStatus != "cancelled_no_drivers") {
            booking.cancellationReason?.let { Text("Cancellation reason · $it", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error) }
        }
        Text(formatRideTime(booking.pickupAt), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text(statusLabel(booking.status), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
            Text(
                booking.fareTotalCents?.let { formatMoneyCents(it, booking.currency) } ?: "Fare unavailable",
                style = MaterialTheme.typography.labelLarge,
            )
        }
        Text(paymentStatusLabel(booking.paymentStatus), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        TextButton(onClick = onOpen, modifier = Modifier.height(48.dp)) { Text("Ride details") }
    }
}
