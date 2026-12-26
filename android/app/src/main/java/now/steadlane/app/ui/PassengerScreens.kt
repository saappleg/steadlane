package now.steadlane.app.ui

import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.text.format.DateFormat
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Divider
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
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
import now.steadlane.app.data.PaymentIntentDetails
import now.steadlane.app.data.RouteQuote
import now.steadlane.app.ui.components.AddressEndpoint
import now.steadlane.app.ui.components.AddressLookup
import now.steadlane.app.ui.components.BrandLockup
import now.steadlane.app.ui.components.EmptyMessage
import now.steadlane.app.ui.components.ErrorMessage
import now.steadlane.app.ui.components.FeatureClosed
import now.steadlane.app.ui.components.LoadingMessage
import now.steadlane.app.ui.components.RouteMapPanel
import now.steadlane.app.ui.components.RideMetricWell
import now.steadlane.app.ui.components.ScreenContent
import now.steadlane.app.ui.components.ScreenHeading
import now.steadlane.app.ui.components.SolidPanel

internal const val NO_DRIVER_CANCELLATION_MESSAGE =
    "All eligible drivers declined or were unavailable, so this request was cancelled. Steadlane is releasing or reconciling the card authorization; check the payment status below. Please check another rideshare app for this trip."

internal data class PlannerDraft(
    val pickup: PlaceSuggestion?,
    val destination: PlaceSuggestion?,
    val pickupAt: Instant,
    val passengerCount: Int,
)

@Composable
internal fun PassengerPlanScreen(
    graph: AppGraph,
    onOpenRide: (String) -> Unit,
    guestMode: Boolean = false,
    onSignIn: () -> Unit = {},
    rebookBooking: Booking? = null,
    onRebookConsumed: () -> Unit = {},
    initialDraft: PlannerDraft? = null,
    onInitialDraftConsumed: () -> Unit = {},
    onDraftChanged: ((PlannerDraft) -> Unit)? = null,
    modifier: Modifier = Modifier,
) {
    var pickup by remember { mutableStateOf(initialDraft?.pickup) }
    var destination by remember { mutableStateOf(initialDraft?.destination) }
    var prefillPickup by remember { mutableStateOf(initialDraft?.pickup) }
    var prefillDestination by remember { mutableStateOf(initialDraft?.destination) }
    var pickupCount by remember { mutableStateOf(initialDraft?.passengerCount?.coerceIn(1, 6) ?: 1) }
    var pickupAt by remember { mutableStateOf(initialDraft?.pickupAt ?: Instant.now().plusSeconds(3_600)) }
    var quote by remember { mutableStateOf<RouteQuote?>(null) }
    var editingTrip by rememberSaveable { mutableStateOf(true) }
    var rebookSourceId by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val context = LocalContext.current

    LaunchedEffect(Unit) {
        if (initialDraft != null) onInitialDraftConsumed()
    }

    LaunchedEffect(guestMode, pickup, destination, pickupAt, pickupCount) {
        if (guestMode) onDraftChanged?.invoke(PlannerDraft(pickup, destination, pickupAt, pickupCount))
    }

    LaunchedEffect(rebookBooking?.id) {
        val source = rebookBooking ?: return@LaunchedEffect
        val savedPickupLabel = source.pickupLabel.trim()
        val savedDestinationLabel = source.destinationLabel.trim()
        if (source.stops.isNotEmpty()) {
            error = "Book again is not available for rides with stops here. Search for the addresses again."
        } else if (savedPickupLabel.isNotEmpty() && savedDestinationLabel.isNotEmpty()) {
            // Pickup and destination place IDs are not saved on a booking. The
            // rebook-quote endpoint resolves them on the server from the saved
            // ride, so these labels only fill the form until the user edits them.
            val savedPickup = PlaceSuggestion(
                placeId = "",
                label = savedPickupLabel,
                latitude = Double.NaN,
                longitude = Double.NaN,
            )
            val savedDestination = PlaceSuggestion(
                placeId = "",
                label = savedDestinationLabel,
                latitude = Double.NaN,
                longitude = Double.NaN,
            )
            pickup = savedPickup
            destination = savedDestination
            prefillPickup = savedPickup
            prefillDestination = savedDestination
            pickupCount = source.passengerCount.coerceIn(1, 6)
            pickupAt = Instant.now().plusSeconds(3_600)
            quote = null
            editingTrip = true
            error = null
            rebookSourceId = source.id
        } else {
            error = "This ride’s pickup or destination is unavailable. Search for the addresses again."
        }
        onRebookConsumed()
    }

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

    if (showingEstimate) {
        ScreenContent(modifier = modifier.verticalScroll(rememberScrollState())) {
            if (guestMode) GuestPlannerHeader(onSignIn)
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text("ROUTE ESTIMATE", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                    Text("Your route", style = MaterialTheme.typography.headlineMedium)
                }
                TextButton(onClick = { editingTrip = true }, modifier = Modifier.height(48.dp)) {
                    Text("Edit trip")
                }
            }
            quote?.let { result ->
                EstimateResult(
                    graph = graph,
                    quote = result,
                    pickupLabel = pickup?.label.orEmpty(),
                    destinationLabel = destination?.label.orEmpty(),
                    pickupAt = pickupAt,
                    passengerCount = pickupCount,
                    guestMode = guestMode,
                    onSignIn = onSignIn,
                    onOpenRide = onOpenRide,
                )
            }
        }
    } else {
        ScreenContent(modifier = modifier.verticalScroll(rememberScrollState())) {
            if (guestMode) GuestPlannerHeader(onSignIn)
            ScreenHeading(
                eyebrow = "Ride",
                title = "Where to?",
                detail = "Search for an address or place to check its route and fare estimate.",
            )
            SolidPanel {
                Text("Choose your stops", style = MaterialTheme.typography.titleLarge)
                AddressLookup(
                    label = "Pickup",
                    onSearch = graph.api::searchAddresses,
                    onSelectionChanged = { selected -> pickup = selected; rebookSourceId = null; quote = null; editingTrip = true },
                    endpoint = AddressEndpoint.PICKUP,
                    initialSelection = prefillPickup,
                )
                AddressLookup(
                    label = "Destination",
                    onSearch = graph.api::searchAddresses,
                    onSelectionChanged = { selected -> destination = selected; rebookSourceId = null; quote = null; editingTrip = true },
                    endpoint = AddressEndpoint.DESTINATION,
                    initialSelection = prefillDestination,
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
                        val rebookId = rebookSourceId
                        if (chosenPickup == null || chosenDestination == null) {
                            error = "Choose a pickup and destination from the search results."
                        } else if (rebookId == null && (chosenPickup.placeId.isBlank() || chosenDestination.placeId.isBlank())) {
                            error = "Choose a pickup and destination from the search results."
                        } else if (rebookId == null && chosenPickup.placeId == chosenDestination.placeId) {
                            error = "Choose a different pickup and destination."
                        } else if (pickupAt.isBefore(Instant.now().plusSeconds(300))) {
                            error = "Choose a pickup time at least five minutes from now."
                        } else {
                            error = null
                            loading = true
                            quote = null
                            scope.launch {
                                try {
                                    quote = if (rebookId != null) {
                                        graph.api.createRebookQuote(
                                            bookingId = rebookId,
                                            pickupAt = pickupAt.toString(),
                                            passengerCount = pickupCount,
                                        )
                                    } else {
                                        graph.api.createRouteQuote(
                                            pickup = chosenPickup,
                                            destination = chosenDestination,
                                            pickupAt = pickupAt.toString(),
                                            passengerCount = pickupCount,
                                        )
                                    }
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

            error?.let { ErrorMessage(it) }
            if (loading) LoadingMessage("Getting driving distance and fare…")
        }
    }
}

@Composable
private fun GuestPlannerHeader(onSignIn: () -> Unit) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        BrandLockup(markSize = 32.dp)
        TextButton(onClick = onSignIn, modifier = Modifier.height(48.dp)) {
            Text("Sign in")
        }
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
    guestMode: Boolean,
    onSignIn: () -> Unit,
    onOpenRide: (String) -> Unit,
) {
    var showFareBreakdown by remember(quote.id) { mutableStateOf(false) }
    val backdropBlurEnabled = rememberBackdropBlurEnabled()
    val fareLabel = moneyFromDollars(quote.fare.total ?: quote.fare.knownSubtotal, quote.fare.currency)
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Five extra minutes are free. Additional travel is $0.30/min, one cent per two seconds. Stop waits are excluded. Pay separately after the ride. A failed extra payment pauses new bookings until paid. Balances under $0.50 are waived.", style = MaterialTheme.typography.bodyMedium)
        RouteMapPanel(
            graph = graph,
            geometry = quote.geometry,
            stops = quote.stops,
            mapDescription = "Map for the selected driving route, ${"%.1f".format(Locale.US, quote.distanceMiles)} miles.",
            heightDp = 420,
            overlay = {
                FrostedOverlayPanel(
                    blurEnabled = backdropBlurEnabled,
                    modifier = Modifier.align(Alignment.BottomStart).padding(12.dp).widthIn(max = 320.dp),
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                            Text(
                                if (quote.fare.total == null) "KNOWN SUBTOTAL" else "ESTIMATED FARE",
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.primary,
                            )
                            Text(fareLabel, style = MaterialTheme.typography.displaySmall)
                        }
                        Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(1.dp)) {
                            Text("${"%.1f".format(Locale.US, quote.distanceMiles)} mi", style = MaterialTheme.typography.titleLarge)
                            Text("${quote.durationMinutes.toInt()} min", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                    Text(
                        if (quote.fare.provisional) "Provisional beta estimate · not a confirmed fare"
                        else "Estimate from the selected route and current fare configuration",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            },
        )
        SolidPanel {
            Text("Trip details", style = MaterialTheme.typography.titleLarge)
            Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
                RouteStopSummary("Pickup", pickupLabel)
                RouteStopSummary("Destination", destinationLabel)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                RideMetricWell(
                    label = "Pickup time",
                    value = DateTimeFormatter.ofPattern("EEE, MMM d · h:mm a", Locale.getDefault())
                        .withZone(ZoneId.systemDefault()).format(pickupAt),
                    modifier = Modifier.weight(1f),
                )
                RideMetricWell(
                    label = "Passengers",
                    value = "$passengerCount",
                    supportingText = if (passengerCount == 1) "one rider" else "riders",
                    modifier = Modifier.weight(1f),
                )
            }
            Divider(color = MaterialTheme.colorScheme.outlineVariant)
            TextButton(
                onClick = { showFareBreakdown = !showFareBreakdown },
                modifier = Modifier.height(48.dp),
            ) {
                Text(if (showFareBreakdown) "Hide fare breakdown" else "View fare breakdown")
            }
            if (showFareBreakdown) {
                FareLine(if (quote.fare.total == null) "Known subtotal" else "Estimated fare", quote.fare.total ?: quote.fare.knownSubtotal, quote.fare.currency)
                FareLine("Base fare", quote.fare.baseFare, quote.fare.currency)
                FareLine("Distance", quote.fare.distanceCharge, quote.fare.currency)
                FareLine("Time", quote.fare.durationCharge, quote.fare.currency)
                if (quote.fare.minimumAdjustment != null && quote.fare.minimumAdjustment > 0) {
                    FareLine("Minimum fare adjustment", quote.fare.minimumAdjustment, quote.fare.currency)
                }
                FareLine("Booking fee", quote.fare.bookingFee, quote.fare.currency)
            }
            Text(
                "The shown fare is an estimate. The exact authorization and any final charge are confirmed in the secure payment sheet.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        if (guestMode) {
            SolidPanel {
                Text("Ready to request this ride?", style = MaterialTheme.typography.titleLarge)
                Text(
                    "Sign in to choose a driver, save favorites, and continue to secure card authorization.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Button(onClick = onSignIn, modifier = Modifier.fillMaxWidth().height(52.dp)) {
                    Text("Sign in to continue")
                }
            }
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
    val scope = rememberCoroutineScope()
    var drivers by remember(quote.id) { mutableStateOf<List<CustomerDriver>?>(null) }
    var favoriteIds by remember(quote.id) { mutableStateOf<List<String>>(emptyList()) }
    var directoryLoading by remember(quote.id) { mutableStateOf(true) }
    var directoryError by remember(quote.id) { mutableStateOf<String?>(null) }
    var savingFavorites by remember(quote.id) { mutableStateOf(false) }
    var favoriteError by remember(quote.id) { mutableStateOf<String?>(null) }
    var selectedDriverId by rememberSaveable(quote.id) { mutableStateOf<String?>(null) }
    var profileDriver by remember(quote.id) { mutableStateOf<CustomerDriver?>(null) }
    var driverMenuExpanded by remember(quote.id) { mutableStateOf(false) }
    var requestRunning by remember(quote.id) { mutableStateOf(false) }
    var paymentIntent by remember(quote.id) { mutableStateOf<PaymentIntentDetails?>(null) }
    var paymentBookingId by rememberSaveable(quote.id) { mutableStateOf<String?>(null) }
    var requestError by remember(quote.id) { mutableStateOf<String?>(null) }
    var idempotencyKey by rememberSaveable(quote.id) { mutableStateOf(UUID.randomUUID().toString()) }

    suspend fun loadDirectory() {
        directoryLoading = true
        directoryError = null
        if (!graph.config.driverProfilesEnabled) {
            drivers = emptyList()
            favoriteIds = emptyList()
            directoryLoading = false
            return
        }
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
    val quoteIsCurrent = quote.id != null && quote.bookingEligible &&
        quote.fare.total != null && quote.fare.total.isFinite() &&
        (quote.stops.isEmpty() || quote.fare.stopCharge != null) &&
        quote.expiresAt?.let { expiry ->
            runCatching { Instant.parse(expiry).isAfter(Instant.now()) }.getOrDefault(false)
        } == true

    SolidPanel {
        if (!graph.config.driverProfilesEnabled) {
            FeatureClosed("Driver selection is closed", "The public driver directory and favorites stay off until their launch gate passes.")
        } else {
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
                                "${driver.vehicle.color} ${driver.vehicle.make} ${driver.vehicle.model} · from ${driver.hometown}",
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            Text(
                                if (driver.ratingCount > 0) "★ ${"%.1f".format(Locale.US, driver.averageRating)} · ${driver.ratingCount} rides rated"
                                else "New driver · no ratings yet",
                                style = MaterialTheme.typography.labelLarge,
                                color = MaterialTheme.colorScheme.primary,
                            )
                            if (driver.languages.isNotEmpty()) Text("Languages · ${driver.languages.joinToString()}", style = MaterialTheme.typography.bodySmall)
                            if (driver.drivingStory.isNotBlank()) Text(driver.drivingStory, style = MaterialTheme.typography.bodySmall, maxLines = 3)
                            Text(
                                when (driver.available) {
                                    true -> "Available for this pickup time"
                                    false -> "Unavailable for this pickup time"
                                    null -> "Availability not confirmed"
                                },
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            TextButton(
                                onClick = { profileDriver = driver },
                                modifier = Modifier.height(44.dp),
                            ) { Text("View driver profile") }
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
        }

        if (!graph.config.bookingRequestsEnabled) {
            FeatureClosed("Ride requests are closed", "You can review the route and driver options while booking remains disabled.")
        } else if (!graph.config.stripePaymentsEnabled) {
            FeatureClosed("In-app card payment is closed", "Ride requests stay unavailable until card authorization and the payment launch checks are ready.")
        } else {
            Divider(color = MaterialTheme.colorScheme.outlineVariant)
            Text("Pay in Steadlane", style = MaterialTheme.typography.titleLarge)
            Text(
                "Your card is authorized before your driver receives the request. You are charged when your driver accepts.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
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
                if (!quoteIsCurrent) {
                    requestError = "Get a current, complete route estimate before requesting this ride."
                } else {
                    requestRunning = true
                    requestError = null
                    scope.launch {
                        try {
                            val booking = graph.api.createBooking(
                                quoteId = quote.id,
                                idempotencyKey = idempotencyKey,
                                paymentMethod = "card",
                                requestedDriverId = selectedDriverId,
                            )
                            idempotencyKey = UUID.randomUUID().toString()
                            paymentBookingId = booking.id
                            try {
                                paymentIntent = graph.api.createBookingPaymentIntent(booking.id)
                                requestError = null
                            } catch (cause: Exception) {
                                requestError = "Your ride request was created, but card authorization could not be started. Open its details and retry there; do not send another request."
                                onOpenRide(booking.id)
                                return@launch
                            }
                        } catch (cause: Exception) {
                            requestError = cause.message ?: "The ride request could not be confirmed. Retry this request to safely reuse its request key."
                        } finally {
                            requestRunning = false
                        }
                    }
                }
            },
            enabled = !requestRunning && paymentIntent == null && paymentBookingId == null && quoteIsCurrent,
            modifier = Modifier.fillMaxWidth().height(52.dp),
            ) { Text(if (requestRunning) "Preparing secure authorization…" else "Request and authorize ride") }
            paymentBookingId?.let { rideId ->
                TextButton(onClick = { onOpenRide(rideId) }, modifier = Modifier.height(48.dp)) { Text("Open ride request") }
            }
            paymentIntent?.let { details ->
                Text(if (graph.config.stripeTestMode == true) "Test mode · Use a Stripe test card." else "Confirm the card hold in Stripe.", style = MaterialTheme.typography.bodyMedium)
                StripePaymentSheet(details) { result ->
                paymentIntent = null
                when (result) {
                    NativePaymentOutcome.Completed -> {
                        val rideId = paymentBookingId
                        if (rideId == null) {
                            requestError = "Payment was confirmed, but the ride request could not be identified. Refresh your rides."
                        } else {
                            requestRunning = true
                            scope.launch {
                                var authorized = false
                                var attempts = 0
                                try {
                                    while (attempts < 15 && !authorized) {
                                        attempts += 1
                                        val refreshed = runCatching { graph.api.listBookings() }.getOrNull()
                                        if (refreshed?.firstOrNull { it.id == rideId }?.paymentStatus == "authorized") {
                                            authorized = true
                                        }
                                        if (!authorized) kotlinx.coroutines.delay(2_000)
                                    }
                                } finally {
                                    requestRunning = false
                                }
                                if (authorized) {
                                    paymentBookingId = null
                                } else {
                                    requestError = "Stripe completed the card authorization. Steadlane is still waiting for its signed payment confirmation; refresh the ride details before trying again."
                                }
                                onOpenRide(rideId)
                            }
                        }
                    }
                    NativePaymentOutcome.Cancelled -> requestError = "Card authorization was canceled. The request is still awaiting payment; open its details to continue."
                    NativePaymentOutcome.Failed -> requestError = "Card authorization could not be confirmed. Open the ride details to retry safely."
                }
                }
            }
        }
    }

    profileDriver?.let { driver ->
        CustomerDriverProfileDialog(
            driver = driver,
            favorite = driver.id in favoriteIds,
            canChoose = driver.available != false,
            onDismiss = { profileDriver = null },
            onChooseDriver = {
                selectedDriverId = driver.id
                profileDriver = null
            },
            onToggleFavorite = {
                val next = if (driver.id in favoriteIds) favoriteIds.filterNot { it == driver.id } else favoriteIds + driver.id
                saveFavorites(next)
            },
        )
    }
}

@Composable
private fun CustomerDriverProfileDialog(
    driver: CustomerDriver,
    favorite: Boolean,
    canChoose: Boolean,
    onDismiss: () -> Unit,
    onChooseDriver: () -> Unit,
    onToggleFavorite: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(driver.displayName) },
        text = {
            Column(
                modifier = Modifier.verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text("From ${driver.hometown}", style = MaterialTheme.typography.bodyLarge)
                Text(
                    "${driver.vehicle.color} ${driver.vehicle.make} ${driver.vehicle.model}",
                    style = MaterialTheme.typography.titleMedium,
                )
                Text(
                    if (driver.ratingCount > 0) "★ ${"%.1f".format(Locale.US, driver.averageRating)} · ${driver.ratingCount} passenger ratings"
                    else "New driver · no ratings yet",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.primary,
                )
                if (driver.languages.isNotEmpty()) {
                    Text("Languages · ${driver.languages.joinToString()}", style = MaterialTheme.typography.bodyMedium)
                }
                if (driver.drivingStory.isNotBlank()) {
                    Text("Why I drive", style = MaterialTheme.typography.labelLarge)
                    Text(driver.drivingStory, style = MaterialTheme.typography.bodyMedium)
                }
                Text(
                    when (driver.available) {
                        true -> "Available for this pickup time"
                        false -> "Unavailable for this pickup time"
                        null -> "Availability not confirmed"
                    },
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        },
        confirmButton = {
            TextButton(onClick = onChooseDriver, enabled = canChoose, modifier = Modifier.height(48.dp)) {
                Text("Choose this driver")
            }
        },
        dismissButton = {
            Row {
                TextButton(onClick = onToggleFavorite, modifier = Modifier.height(48.dp)) {
                    Text(if (favorite) "Remove favorite" else "Add favorite")
                }
                TextButton(onClick = onDismiss, modifier = Modifier.height(48.dp)) {
                    Text("Close")
                }
            }
        },
    )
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
internal fun PassengerRidesScreen(
    graph: AppGraph,
    onOpenRide: (String) -> Unit,
    onBookAgain: ((Booking) -> Unit)? = null,
) {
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
            BookingRow(
                booking = booking,
                onOpen = { onOpenRide(booking.id) },
                onBookAgain = if (onBookAgain != null &&
                    booking.status in setOf("completed", "cancelled", "declined") &&
                    booking.pickupLabel.isNotBlank() && booking.destinationLabel.isNotBlank() && booking.stops.isEmpty()
                ) {
                    { onBookAgain(booking) }
                } else null,
            )
            if (index != visibleRows.lastIndex) Divider(color = MaterialTheme.colorScheme.outlineVariant)
        }
    }
}

@Composable
private fun BookingRow(booking: Booking, onOpen: () -> Unit, onBookAgain: (() -> Unit)? = null) {
    Column(verticalArrangement = Arrangement.spacedBy(5.dp), modifier = Modifier.fillMaxWidth()) {
        Text(booking.destinationLabel, style = MaterialTheme.typography.titleLarge)
        Text("From ${booking.pickupLabel}", style = MaterialTheme.typography.bodyMedium)
        booking.requestedDriverName?.let { Text("Requested driver · $it", style = MaterialTheme.typography.bodyMedium) }
        booking.driverName?.let { Text("Driver · $it", style = MaterialTheme.typography.bodyMedium) }
        when (booking.dispatchStatus) {
            "waiting" -> Text("Waiting for the requested driver.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            "fallback" -> Text("The request is being offered to other available drivers.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            "cancelled_no_drivers" -> Text(
                NO_DRIVER_CANCELLATION_MESSAGE,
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
            Text(statusLabel(booking.status, booking.driverOnOtherRideAt), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
            Text(
                booking.fareTotalCents?.let { formatMoneyCents(it, booking.currency) } ?: "Fare unavailable",
                style = MaterialTheme.typography.labelLarge,
            )
        }
        Text(paymentStatusLabel(booking.paymentStatus), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            TextButton(onClick = onOpen, modifier = Modifier.height(48.dp)) { Text("Ride details") }
            if (onBookAgain != null) {
                TextButton(onClick = onBookAgain, modifier = Modifier.height(48.dp)) { Text("Book again") }
            }
        }
    }
}
