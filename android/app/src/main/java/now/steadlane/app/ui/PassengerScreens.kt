package now.steadlane.app.ui

import android.app.DatePickerDialog
import android.app.TimePickerDialog
import android.text.format.DateFormat
import androidx.compose.foundation.horizontalScroll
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
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Divider
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import androidx.compose.ui.Alignment
import java.time.Instant
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.LocalTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.UUID
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import now.steadlane.app.AppGraph
import now.steadlane.app.data.Booking
import now.steadlane.app.data.CustomerDriver
import now.steadlane.app.data.Fare
import now.steadlane.app.data.PlaceSuggestion
import now.steadlane.app.data.PaymentIntentDetails
import now.steadlane.app.data.RouteGeometry
import now.steadlane.app.data.RoutePoint
import now.steadlane.app.data.RouteQuote
import now.steadlane.app.data.RouteStop
import now.steadlane.app.data.SteadlaneApi
import now.steadlane.app.ui.components.AddressEndpoint
import now.steadlane.app.ui.components.AddressLookup
import now.steadlane.app.ui.components.BrandLockup
import now.steadlane.app.ui.components.EmptyMessage
import now.steadlane.app.ui.components.ErrorMessage
import now.steadlane.app.ui.components.FeatureClosed
import now.steadlane.app.ui.components.LoadingMessage
import now.steadlane.app.ui.components.RouteMapPanel
import now.steadlane.app.ui.components.RideMetricWell
import now.steadlane.app.ui.components.responsiveMapHeightDp
import now.steadlane.app.ui.components.ScreenContent
import now.steadlane.app.ui.components.ScreenHeading
import now.steadlane.app.ui.components.SolidPanel
import now.steadlane.app.ui.i18n.AppLanguage
import now.steadlane.app.ui.i18n.LocalAppLanguage
import now.steadlane.app.ui.i18n.trNow

private const val NO_DRIVER_CANCELLATION_MESSAGE_ES =
    "Todos los conductores aptos rechazaron la solicitud o no estaban disponibles, así que esta solicitud se canceló. Steadlane está liberando o conciliando la autorización de la tarjeta; revisa el estado del pago abajo. Busca otro servicio de viajes compartidos para este trayecto."

private const val BOOK_AGAIN_STOPS_REASON_ES =
    "Reservar de nuevo no está disponible para viajes con paradas. Busca las direcciones otra vez para reservar un viaje similar."

private fun appLocaleFor(language: AppLanguage): Locale =
    if (language == AppLanguage.ES) Locale.forLanguageTag("es") else Locale.ENGLISH

internal const val NO_DRIVER_CANCELLATION_MESSAGE =
    "All eligible drivers declined or were unavailable, so this request was cancelled. Steadlane is releasing or reconciling the card authorization; check the payment status below. Please check another rideshare app for this trip."

internal const val BOOK_AGAIN_STOPS_REASON =
    "Book again is not available for rides with stops. Search for the addresses again to book a similar ride."

internal data class PlannerDraft(
    val pickup: PlaceSuggestion?,
    val destination: PlaceSuggestion?,
    val pickupAt: Instant,
    val passengerCount: Int,
    val quote: RouteQuote? = null,
    val editingTrip: Boolean = true,
    val rebookSourceId: String? = null,
    val rebookSourceAt: String? = null,
)

internal fun encodePlannerDraft(draft: PlannerDraft): List<String> {
    val out = ArrayList<String>()
    fun putFlag(value: Boolean) { out += if (value) "1" else "0" }
    fun putText(value: String?) {
        putFlag(value != null)
        if (value != null) out += value
    }
    fun putDouble(value: Double?) { putText(value?.toString()) }
    fun putPlace(place: PlaceSuggestion?) {
        putFlag(place != null)
        if (place != null) {
            out += place.placeId
            out += place.label
            out += place.latitude.toString()
            out += place.longitude.toString()
        }
    }
    putPlace(draft.pickup)
    putPlace(draft.destination)
    out += draft.pickupAt.toEpochMilli().toString()
    out += draft.passengerCount.toString()
    putFlag(draft.editingTrip)
    putText(draft.rebookSourceId)
    putText(draft.rebookSourceAt)
    val quote = draft.quote
    putFlag(quote != null)
    if (quote != null) {
        putText(quote.id)
        putText(quote.expiresAt)
        putFlag(quote.bookingEligible)
        out += quote.distanceMiles.toString()
        out += quote.durationMinutes.toString()
        // Route geometry can hold thousands of points. Keep it out of saved
        // instance state so rotation stays fast; a restored quote keeps the
        // fare and stops but redraws the map without the route line.
        out += "0"
        out += quote.stops.size.toString()
        quote.stops.forEach { stop ->
            putText(stop.placeId)
            out += stop.label
            out += stop.latitude.toString()
            out += stop.longitude.toString()
        }
        val fare = quote.fare
        putDouble(fare.baseFare)
        putDouble(fare.distanceCharge)
        putDouble(fare.durationCharge)
        putDouble(fare.minimumAdjustment)
        putDouble(fare.bookingFee)
        putDouble(fare.stopCharge)
        putDouble(fare.knownSubtotal)
        putDouble(fare.total)
        out += fare.currency
        putFlag(fare.provisional)
    }
    return out
}

internal fun decodePlannerDraft(values: List<String>): PlannerDraft? {
    if (values.isEmpty()) return null
    var index = 0
    fun next(): String = values.getOrNull(index++) ?: error("Missing planner draft value")
    fun readFlag(): Boolean = next() == "1"
    fun readText(): String? = if (readFlag()) next() else null
    fun readDouble(): Double = next().toDouble()
    fun readDoubleOrNull(): Double? = readText()?.toDouble()
    fun readPlace(): PlaceSuggestion? {
        if (!readFlag()) return null
        val placeId = next()
        val label = next()
        val latitude = readDouble()
        val longitude = readDouble()
        return PlaceSuggestion(placeId, label, latitude, longitude)
    }
    return runCatching {
        val pickup = readPlace()
        val destination = readPlace()
        val pickupAt = Instant.ofEpochMilli(next().toLong())
        val passengerCount = next().toInt()
        val editingTrip = readFlag()
        val rebookSourceId = readText()
        val rebookSourceAt = readText()
        val quote = if (readFlag()) {
            val id = readText()
            val expiresAt = readText()
            val bookingEligible = readFlag()
            val distanceMiles = readDouble()
            val durationMinutes = readDouble()
            val pointCount = next().toInt()
            val points = List(pointCount) { RoutePoint(longitude = readDouble(), latitude = readDouble()) }
            val stopCount = next().toInt()
            val stops = List(stopCount) {
                val placeId = readText()
                val label = next()
                val latitude = readDouble()
                val longitude = readDouble()
                RouteStop(placeId = placeId, label = label, latitude = latitude, longitude = longitude)
            }
            val fare = Fare(
                baseFare = readDoubleOrNull(),
                distanceCharge = readDoubleOrNull(),
                durationCharge = readDoubleOrNull(),
                minimumAdjustment = readDoubleOrNull(),
                bookingFee = readDoubleOrNull(),
                stopCharge = readDoubleOrNull(),
                knownSubtotal = readDoubleOrNull(),
                total = readDoubleOrNull(),
                currency = next(),
                provisional = readFlag(),
            )
            RouteQuote(
                id = id,
                expiresAt = expiresAt,
                bookingEligible = bookingEligible,
                distanceMiles = distanceMiles,
                durationMinutes = durationMinutes,
                geometry = RouteGeometry(points),
                stops = stops,
                fare = fare,
            )
        } else null
        PlannerDraft(
            pickup = pickup,
            destination = destination,
            pickupAt = pickupAt,
            passengerCount = passengerCount,
            quote = quote,
            editingTrip = editingTrip,
            rebookSourceId = rebookSourceId,
            rebookSourceAt = rebookSourceAt,
        )
    }.getOrNull()
}

// Keeps the planner form, quote and rebook source across rotation and process
// recreation while the signed-in rider moves between tabs.
internal val PlannerDraftSaver: Saver<PlannerDraft?, Any> = Saver(
    save = { draft -> if (draft == null) emptyList<String>() else encodePlannerDraft(draft) },
    restore = { saved ->
        val values = (saved as? List<*>)?.mapNotNull { it as? String }.orEmpty()
        if (values.isEmpty()) null else decodePlannerDraft(values)
    },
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
    var quote by remember { mutableStateOf(initialDraft?.quote) }
    var editingTrip by rememberSaveable { mutableStateOf(initialDraft?.editingTrip ?: true) }
    var rebookSourceId by remember { mutableStateOf(initialDraft?.rebookSourceId) }
    var rebookSourceAt by remember { mutableStateOf(initialDraft?.rebookSourceAt) }
    var error by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val language = LocalAppLanguage.current
    val appLocale = appLocaleFor(language)
    val lifecycleOwner = LocalLifecycleOwner.current
    var activeRide by remember { mutableStateOf<Booking?>(null) }
    val savedPlacesStore = remember(context) { SavedPlacesStore(context) }
    var savedPlaces by remember(savedPlacesStore) { mutableStateOf(savedPlacesStore.load()) }
    var pickupSelectionRevision by remember { mutableStateOf(0) }
    var destinationSelectionRevision by remember { mutableStateOf(0) }
    var savedPlaceTarget by rememberSaveable { mutableStateOf<String?>(null) }
    var savedPlaceLabel by rememberSaveable { mutableStateOf("") }
    var savedPlaceError by remember { mutableStateOf<String?>(null) }
    var showManageSavedPlaces by rememberSaveable { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        if (initialDraft != null) onInitialDraftConsumed()
    }

    LaunchedEffect(lifecycleOwner, graph.api, guestMode) {
        if (guestMode) {
            activeRide = null
            return@LaunchedEffect
        }
        lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            while (isActive) {
                val latest = runCatching { graph.api.listBookings() }.getOrNull()
                if (latest != null) {
                    activeRide = latest
                        .filter { it.isOwnRequest == true && it.status in activeRideStatuses }
                        .minByOrNull { it.pickupAt.orEmpty() }
                }
                delay(15_000)
            }
        }
    }

    LaunchedEffect(pickup, destination, pickupAt, pickupCount, quote, editingTrip, rebookSourceId, rebookSourceAt) {
        onDraftChanged?.invoke(
            PlannerDraft(
                pickup = pickup,
                destination = destination,
                pickupAt = pickupAt,
                passengerCount = pickupCount,
                quote = quote,
                editingTrip = editingTrip,
                rebookSourceId = rebookSourceId,
                rebookSourceAt = rebookSourceAt,
            ),
        )
    }

    LaunchedEffect(rebookBooking?.id) {
        val source = rebookBooking ?: return@LaunchedEffect
        val savedPickupLabel = source.pickupLabel.trim()
        val savedDestinationLabel = source.destinationLabel.trim()
        if (source.stops.isNotEmpty()) {
            error = BOOK_AGAIN_STOPS_REASON
            rebookSourceId = null
            rebookSourceAt = null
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
            rebookSourceAt = source.pickupAt
        } else {
            error = trNow("This ride’s pickup or destination is unavailable. Search for the addresses again.", "La recogida o el destino de este viaje no está disponible. Busca las direcciones de nuevo.")
            rebookSourceId = null
            rebookSourceAt = null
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

    fun chooseQuickPickup(option: QuickPickupOption) {
        pickupAt = quickPickupInstant(Instant.now(), option)
        quote = null
        editingTrip = true
        error = null
    }

    fun useSavedPlace(saved: SavedPlace, forPickup: Boolean) {
        if (forPickup) {
            pickup = saved.place
            prefillPickup = saved.place
            pickupSelectionRevision += 1
        } else {
            destination = saved.place
            prefillDestination = saved.place
            destinationSelectionRevision += 1
        }
        rebookSourceId = null
        rebookSourceAt = null
        quote = null
        editingTrip = true
        error = null
    }

    fun openSavePlaceDialog(target: String) {
        savedPlaceTarget = target
        savedPlaceLabel = ""
        savedPlaceError = null
    }

    val showingEstimate = quote != null && !editingTrip

    if (showingEstimate) {
        ScreenContent(modifier = modifier.verticalScroll(rememberScrollState())) {
            if (guestMode) GuestPlannerHeader(onSignIn)
            ActiveRideBanner(activeRide, onOpenRide)
            if (rebookSourceId != null) RebookNotice(rebookSourceAt)
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(trNow("ROUTE ESTIMATE", "ESTIMACIÓN DE RUTA"), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                    Text(
                        trNow("Your route", "Tu ruta"),
                        style = MaterialTheme.typography.headlineMedium,
                        modifier = Modifier.semantics { heading() },
                    )
                }
                TextButton(onClick = { editingTrip = true }, modifier = Modifier.height(48.dp)) {
                    Text(trNow("Edit trip", "Editar viaje"))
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
            ActiveRideBanner(activeRide, onOpenRide)
            if (rebookSourceId != null) RebookNotice(rebookSourceAt)
            ScreenHeading(
                eyebrow = trNow("Ride", "Viaje"),
                title = trNow("Where to?", "¿A dónde vas?"),
                detail = trNow(
                    "Search for an address or place to check its route and fare estimate.",
                    "Busca una dirección o un lugar para ver su ruta y la estimación de tarifa.",
                ),
            )
            SolidPanel {
                if (savedPlaces.isNotEmpty()) {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(
                            trNow("Saved destinations", "Destinos guardados"),
                            style = MaterialTheme.typography.titleLarge,
                            modifier = Modifier.semantics { heading() },
                        )
                        Text(
                            trNow("Tap a saved place to fill your destination.", "Toca un lugar guardado para llenar tu destino."),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Row(
                            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            savedPlaces.forEach { saved ->
                                OutlinedButton(
                                    onClick = { useSavedPlace(saved, forPickup = false) },
                                    modifier = Modifier.height(48.dp).semantics {
                                        contentDescription = trNow("Use ${saved.label} as destination", "Usar ${saved.label} como destino")
                                    },
                                ) { Text(saved.label) }
                            }
                        }
                    }
                    Divider(color = MaterialTheme.colorScheme.outlineVariant)
                }
                Text(
                    trNow("Choose your stops", "Elige tus paradas"),
                    style = MaterialTheme.typography.titleLarge,
                    modifier = Modifier.semantics { heading() },
                )
                AddressLookup(
                    label = trNow("Pickup", "Recogida"),
                    onSearch = graph.api::searchAddresses,
                    onSelectionChanged = { selected -> pickup = selected; rebookSourceId = null; rebookSourceAt = null; quote = null; editingTrip = true },
                    endpoint = AddressEndpoint.PICKUP,
                    initialSelection = prefillPickup,
                    selectionRevision = pickupSelectionRevision,
                )
                SavedPlaceActions(
                    endpointLabel = "pickup",
                    savedPlaces = savedPlaces,
                    onApply = { useSavedPlace(it, forPickup = true) },
                    canSave = validSavedPlace(pickup),
                    onSave = { openSavePlaceDialog("pickup") },
                )
                AddressLookup(
                    label = trNow("Destination", "Destino"),
                    onSearch = graph.api::searchAddresses,
                    onSelectionChanged = { selected -> destination = selected; rebookSourceId = null; rebookSourceAt = null; quote = null; editingTrip = true },
                    endpoint = AddressEndpoint.DESTINATION,
                    initialSelection = prefillDestination,
                    selectionRevision = destinationSelectionRevision,
                )
                SavedPlaceActions(
                    endpointLabel = "destination",
                    savedPlaces = savedPlaces,
                    onApply = { useSavedPlace(it, forPickup = false) },
                    canSave = validSavedPlace(destination),
                    onSave = { openSavePlaceDialog("destination") },
                )
                if (savedPlaces.isNotEmpty()) {
                    TextButton(onClick = { showManageSavedPlaces = true }, modifier = Modifier.height(48.dp)) {
                        Text(trNow("Manage saved places", "Gestionar lugares guardados"))
                    }
                }

                Divider(color = MaterialTheme.colorScheme.outlineVariant)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text(trNow("Pickup time", "Hora de recogida"), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(
                            DateTimeFormatter.ofPattern("EEE, MMM d · h:mm a", appLocale)
                                .withZone(ZoneId.systemDefault()).format(pickupAt),
                            style = MaterialTheme.typography.bodyLarge,
                        )
                    }
                    OutlinedButton(onClick = ::choosePickupDate, modifier = Modifier.height(48.dp)) {
                        Text(trNow("Change", "Cambiar"))
                    }
                }
                Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    QuickPickupOption.entries.forEach { option ->
                        OutlinedButton(
                            onClick = { chooseQuickPickup(option) },
                            modifier = Modifier.height(48.dp),
                        ) { Text(option.label) }
                    }
                }
                if (isAirportLabel(pickup?.label) || isAirportLabel(destination?.label)) {
                    Text(
                        trNow(
                            "Flying in? Choose a pickup time at least 20 minutes after landing.",
                            "¿Llegas en avión? Elige una hora de recogida al menos 20 minutos después de aterrizar.",
                        ),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }

                Row(
                    modifier = Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text(trNow("Passengers", "Pasajeros"), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(trNow("$pickupCount of 6", "$pickupCount de 6"), style = MaterialTheme.typography.titleMedium)
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                        OutlinedButton(
                            onClick = { pickupCount = (pickupCount - 1).coerceAtLeast(1); quote = null; editingTrip = true },
                            enabled = pickupCount > 1,
                            modifier = Modifier.height(48.dp).semantics { contentDescription = trNow("Decrease passenger count", "Reducir número de pasajeros") },
                        ) { Text("−") }
                        OutlinedButton(
                            onClick = { pickupCount = (pickupCount + 1).coerceAtMost(6); quote = null; editingTrip = true },
                            enabled = pickupCount < 6,
                            modifier = Modifier.height(48.dp).semantics { contentDescription = trNow("Increase passenger count", "Aumentar número de pasajeros") },
                        ) { Text("+") }
                    }
                }

                Button(
                    onClick = {
                        val chosenPickup = pickup
                        val chosenDestination = destination
                        val rebookId = rebookSourceId
                        if (chosenPickup == null || chosenDestination == null) {
                            error = trNow("Choose a pickup and destination from the search results.", "Elige una recogida y un destino de los resultados de búsqueda.")
                        } else if (rebookId == null && (chosenPickup.placeId.isBlank() || chosenDestination.placeId.isBlank())) {
                            error = trNow("Choose a pickup and destination from the search results.", "Elige una recogida y un destino de los resultados de búsqueda.")
                        } else if (rebookId == null && chosenPickup.placeId == chosenDestination.placeId) {
                            error = trNow("Choose a different pickup and destination.", "Elige una recogida y un destino diferentes.")
                        } else if (pickupAt.isBefore(Instant.now().plusSeconds(300))) {
                            error = trNow("Choose a pickup time at least five minutes from now.", "Elige una hora de recogida al menos cinco minutos a partir de ahora.")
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
                                    error = cause.message ?: trNow("The route estimate could not be calculated.", "No se pudo calcular la estimación de la ruta.")
                                } finally {
                                    loading = false
                                }
                            }
                        }
                    },
                    enabled = !loading,
                    modifier = Modifier.fillMaxWidth().height(52.dp),
                ) {
                    Text(if (loading) trNow("Calculating route…", "Calculando ruta…") else trNow("See route and fare", "Ver ruta y tarifa"))
                }
            }

            error?.let { ErrorMessage(it) }
            if (loading) LoadingMessage(trNow("Getting driving distance and fare…", "Obteniendo distancia de conducción y tarifa…"))
        }
    }

    savedPlaceTarget?.let { target ->
        val isPickup = target == "pickup"
        val selectedPlace = if (isPickup) pickup else destination
        AlertDialog(
            onDismissRequest = { savedPlaceTarget = null },
            title = { Text(if (isPickup) trNow("Save pickup", "Guardar recogida") else trNow("Save destination", "Guardar destino")) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(selectedPlace?.label.orEmpty(), style = MaterialTheme.typography.bodyMedium)
                    OutlinedTextField(
                        value = savedPlaceLabel,
                        onValueChange = {
                            savedPlaceLabel = it.take(MAX_SAVED_PLACE_LABEL_LENGTH + 8)
                            savedPlaceError = null
                        },
                        label = { Text(trNow("Label", "Etiqueta")) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    Text(
                        trNow(
                            "Use a short name like Home or Work. You can save up to $MAX_SAVED_PLACES places.",
                            "Usa un nombre corto como Casa o Trabajo. Puedes guardar hasta $MAX_SAVED_PLACES lugares.",
                        ),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    savedPlaceError?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error) }
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        val place = selectedPlace
                        if (place == null) {
                            savedPlaceError = trNow("Choose a pickup or destination from search results first.", "Primero elige una recogida o un destino de los resultados de búsqueda.")
                        } else {
                            val failure = savedPlaceFailure(savedPlaces, savedPlaceLabel, place)
                            if (failure != null) {
                                savedPlaceError = savedPlaceFailureMessage(language, failure)
                            } else {
                                val updated = addOrReplaceSavedPlace(savedPlaces, savedPlaceLabel, place)
                                if (updated == null) {
                                    savedPlaceError = savedPlaceFailureMessage(language, SavedPlaceFailure.InvalidPlace)
                                } else {
                                    savedPlaces = updated
                                    savedPlacesStore.save(updated)
                                    savedPlaceTarget = null
                                    savedPlaceError = null
                                }
                            }
                        }
                    },
                    modifier = Modifier.height(48.dp),
                ) { Text(trNow("Save", "Guardar")) }
            },
            dismissButton = {
                TextButton(onClick = { savedPlaceTarget = null }, modifier = Modifier.height(48.dp)) { Text(trNow("Cancel", "Cancelar")) }
            },
        )
    }

    if (showManageSavedPlaces) {
        AlertDialog(
            onDismissRequest = { showManageSavedPlaces = false },
            title = { Text(trNow("Saved places", "Lugares guardados")) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    if (savedPlaces.isEmpty()) {
                        Text(trNow("No saved places yet.", "Aún no tienes lugares guardados."), style = MaterialTheme.typography.bodyMedium)
                    }
                    savedPlaces.forEach { saved ->
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(saved.label, style = MaterialTheme.typography.titleMedium)
                                Text(saved.place.label, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            }
                            TextButton(
                                onClick = {
                                    val updated = removeSavedPlace(savedPlaces, saved.label)
                                    savedPlaces = updated
                                    savedPlacesStore.save(updated)
                                },
                                modifier = Modifier.height(48.dp).semantics { contentDescription = trNow("Remove ${saved.label}", "Eliminar ${saved.label}") },
                            ) { Text(trNow("Remove", "Eliminar")) }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { showManageSavedPlaces = false }, modifier = Modifier.height(48.dp)) { Text(trNow("Done", "Listo")) }
            },
        )
    }
}

@Composable
private fun SavedPlaceActions(
    endpointLabel: String,
    savedPlaces: List<SavedPlace>,
    onApply: (SavedPlace) -> Unit,
    canSave: Boolean,
    onSave: () -> Unit,
) {
    val endpointDisplay = if (endpointLabel == "pickup") trNow("pickup", "recogida") else trNow("destination", "destino")
    if (savedPlaces.isNotEmpty()) {
        Row(
            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            savedPlaces.forEach { saved ->
                OutlinedButton(
                    onClick = { onApply(saved) },
                    modifier = Modifier.height(48.dp).semantics {
                        contentDescription = trNow("Use ${saved.label} for $endpointLabel", "Usar ${saved.label} para $endpointDisplay")
                    },
                ) { Text(saved.label) }
            }
        }
    }
    if (canSave) {
        TextButton(onClick = onSave, modifier = Modifier.height(48.dp)) {
            Text(trNow("Save $endpointLabel for later", "Guardar $endpointDisplay para después"))
        }
    }
}

@Composable
private fun ActiveRideBanner(ride: Booking?, onOpenRide: (String) -> Unit) {
    val active = ride ?: return
    Surface(
        color = MaterialTheme.colorScheme.primaryContainer,
        contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
        shape = MaterialTheme.shapes.medium,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text(trNow("RIDE IN PROGRESS", "VIAJE EN CURSO"), style = MaterialTheme.typography.labelLarge)
            Text(statusLabel(active.status, active.driverOnOtherRideAt), style = MaterialTheme.typography.titleMedium)
            Text(
                trNow("To ${active.destinationLabel}", "A ${active.destinationLabel}"),
                style = MaterialTheme.typography.bodyMedium,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            OutlinedButton(onClick = { onOpenRide(active.id) }, modifier = Modifier.height(48.dp)) {
                Text(trNow("View ride", "Ver viaje"))
            }
        }
    }
}

@Composable
private fun RebookNotice(rebookSourceAt: String?) {
    Surface(
        color = MaterialTheme.colorScheme.secondaryContainer,
        contentColor = MaterialTheme.colorScheme.onSecondaryContainer,
        shape = MaterialTheme.shapes.medium,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(trNow("Booking again from an earlier ride", "Reservando de nuevo desde un viaje anterior"), style = MaterialTheme.typography.titleSmall)
            Text(
                if (!rebookSourceAt.isNullOrBlank()) {
                    trNow(
                        "This quote uses the pickup and destination from ${formatRideTime(rebookSourceAt)}. The pickup time and passenger count are new.",
                        "Esta cotización usa la recogida y el destino de ${formatRideTime(rebookSourceAt)}. La hora de recogida y la cantidad de pasajeros son nuevas.",
                    )
                } else {
                    trNow(
                        "This quote uses the pickup and destination from an earlier ride. The pickup time and passenger count are new.",
                        "Esta cotización usa la recogida y el destino de un viaje anterior. La hora de recogida y la cantidad de pasajeros son nuevas.",
                    )
                },
                style = MaterialTheme.typography.bodyMedium,
            )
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
            Text(trNow("Sign in", "Iniciar sesión"))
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
    val appLocale = appLocaleFor(LocalAppLanguage.current)
    val backdropBlurEnabled = rememberBackdropBlurEnabled()
    val fareLabel = moneyFromDollars(quote.fare.total ?: quote.fare.knownSubtotal, quote.fare.currency)
    val mapHeightDp = responsiveMapHeightDp(maxDp = 420)
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(
            trNow(
                "Five extra minutes are free. Additional travel is $0.30/min, one cent per two seconds. Stop waits are excluded. Pay separately after the ride. A failed extra payment pauses new bookings until paid. Balances under $0.50 are waived.",
                "Cinco minutos adicionales son gratis. El recorrido adicional cuesta $0.30/min, un centavo cada dos segundos. Las esperas en paradas no están incluidas. Paga por separado después del viaje. Un pago adicional fallido pausa nuevas reservas hasta que se pague. Los saldos menores a $0.50 se condonan.",
            ),
            style = MaterialTheme.typography.bodyMedium,
        )
        RouteMapPanel(
            graph = graph,
            geometry = quote.geometry,
            stops = quote.stops,
            mapDescription = trNow(
                "Map for the selected driving route, ${"%.1f".format(appLocale, quote.distanceMiles)} miles.",
                "Mapa de la ruta de conducción seleccionada, ${"%.1f".format(appLocale, quote.distanceMiles)} millas.",
            ),
            heightDp = mapHeightDp,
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
                                if (quote.fare.total == null) trNow("KNOWN SUBTOTAL", "SUBTOTAL CONOCIDO") else trNow("ESTIMATED FARE", "TARIFA ESTIMADA"),
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.primary,
                            )
                            Text(fareLabel, style = MaterialTheme.typography.displaySmall)
                        }
                        Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(1.dp)) {
                            Text(trNow("${"%.1f".format(appLocale, quote.distanceMiles)} mi", "${"%.1f".format(appLocale, quote.distanceMiles)} mi"), style = MaterialTheme.typography.titleLarge)
                            Text("${quote.durationMinutes.toInt()} min", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                    Text(
                        if (quote.fare.provisional) trNow("Provisional beta estimate · not a confirmed fare", "Estimación beta provisional · tarifa no confirmada")
                        else trNow("Estimate from the selected route and current fare configuration", "Estimación según la ruta seleccionada y la configuración de tarifas actual"),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            },
        )
        SolidPanel {
            Text(
                trNow("Trip details", "Detalles del viaje"),
                style = MaterialTheme.typography.titleLarge,
                modifier = Modifier.semantics { heading() },
            )
            Column(verticalArrangement = Arrangement.spacedBy(7.dp)) {
                RouteStopSummary(trNow("Pickup", "Recogida"), pickupLabel)
                RouteStopSummary(trNow("Destination", "Destino"), destinationLabel)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                RideMetricWell(
                    label = trNow("Pickup time", "Hora de recogida"),
                    value = DateTimeFormatter.ofPattern("EEE, MMM d · h:mm a", appLocale)
                        .withZone(ZoneId.systemDefault()).format(pickupAt),
                    modifier = Modifier.weight(1f),
                )
                RideMetricWell(
                    label = trNow("Passengers", "Pasajeros"),
                    value = "$passengerCount",
                    supportingText = if (passengerCount == 1) trNow("one rider", "1 pasajero") else trNow("riders", "pasajeros"),
                    modifier = Modifier.weight(1f),
                )
            }
            Divider(color = MaterialTheme.colorScheme.outlineVariant)
            TextButton(
                onClick = { showFareBreakdown = !showFareBreakdown },
                modifier = Modifier.height(48.dp),
            ) {
                Text(if (showFareBreakdown) trNow("Hide fare breakdown", "Ocultar desglose de tarifa") else trNow("View fare breakdown", "Ver desglose de tarifa"))
            }
            if (showFareBreakdown) {
                FareLine(if (quote.fare.total == null) trNow("Known subtotal", "Subtotal conocido") else trNow("Estimated fare", "Tarifa estimada"), quote.fare.total ?: quote.fare.knownSubtotal, quote.fare.currency)
                FareLine(trNow("Base fare", "Tarifa base"), quote.fare.baseFare, quote.fare.currency)
                FareLine(trNow("Distance", "Distancia"), quote.fare.distanceCharge, quote.fare.currency)
                FareLine(trNow("Time", "Tiempo"), quote.fare.durationCharge, quote.fare.currency)
                if (quote.fare.minimumAdjustment != null && quote.fare.minimumAdjustment > 0) {
                    FareLine(trNow("Minimum fare adjustment", "Ajuste de tarifa mínima"), quote.fare.minimumAdjustment, quote.fare.currency)
                }
                FareLine(trNow("Booking fee", "Cargo por reserva"), quote.fare.bookingFee, quote.fare.currency)
            }
            Text(
                trNow(
                    "The shown fare is an estimate. The exact authorization and any final charge are confirmed in the secure payment sheet.",
                    "La tarifa mostrada es una estimación. La autorización exacta y cualquier cargo final se confirman en la hoja de pago segura.",
                ),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        if (guestMode) {
            SolidPanel {
                Text(
                    trNow("Ready to request this ride?", "¿Quieres solicitar este viaje?"),
                    style = MaterialTheme.typography.titleLarge,
                    modifier = Modifier.semantics { heading() },
                )
                Text(
                    trNow(
                        "Sign in to choose a driver, save favorites, and continue to secure card authorization.",
                        "Inicia sesión para elegir un conductor, guardar favoritos y continuar con la autorización segura de la tarjeta.",
                    ),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                Button(onClick = onSignIn, modifier = Modifier.fillMaxWidth().height(52.dp)) {
                    Text(trNow("Sign in to continue", "Iniciar sesión para continuar"))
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
    var paymentChoice by remember(quote.id) { mutableStateOf(PaymentChoice()) }
    var requestError by remember(quote.id) { mutableStateOf<String?>(null) }
    var termsAccepted by rememberSaveable(quote.id) { mutableStateOf(false) }
    var boardingPinRequired by rememberSaveable(quote.id) { mutableStateOf(false) }
    var chosenBoardingPin by remember(quote.id) { mutableStateOf("") }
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
            directoryError = cause.message ?: trNow("Public driver options could not be loaded.", "No se pudieron cargar las opciones públicas de conductores.")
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
                favoriteError = cause.message ?: trNow("Favorite drivers could not be saved.", "No se pudieron guardar los conductores favoritos.")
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
            FeatureClosed(
                trNow("Driver selection is closed", "La selección de conductor está cerrada"),
                trNow(
                    "The public driver directory and favorites stay off until their launch gate passes.",
                    "El directorio público de conductores y los favoritos permanecen desactivados hasta que se cumplan los requisitos de lanzamiento.",
                ),
            )
        } else {
        Text(
            trNow("Choose a driver", "Elige un conductor"),
            style = MaterialTheme.typography.titleLarge,
            modifier = Modifier.semantics { heading() },
        )
        Text(
            trNow(
                "Only drivers who chose to appear publicly are listed. Availability is checked for this pickup time.",
                "Solo se muestran los conductores que eligieron aparecer públicamente. La disponibilidad se comprueba para esta hora de recogida.",
            ),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Text(trNow("Preferred driver", "Conductor preferido"), style = MaterialTheme.typography.titleMedium)
        androidx.compose.foundation.layout.Box {
            OutlinedButton(
                onClick = { driverMenuExpanded = true },
                modifier = Modifier.fillMaxWidth().height(48.dp),
            ) {
                Text(currentDrivers.firstOrNull { it.id == selectedDriverId }?.displayName ?: trNow("No driver preference", "Sin preferencia de conductor"))
            }
            DropdownMenu(expanded = driverMenuExpanded, onDismissRequest = { driverMenuExpanded = false }) {
                DropdownMenuItem(
                    text = { Text(trNow("No driver preference", "Sin preferencia de conductor")) },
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
                                        true -> if (driver.isFavorite) trNow("Favorite · available", "Favorito · disponible") else trNow("Available for this time", "Disponible para esta hora")
                                        false -> trNow("Unavailable for this time", "No disponible para esta hora")
                                        null -> trNow("Availability not confirmed", "Disponibilidad no confirmada")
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

        Text(trNow("Favorite drivers", "Conductores favoritos"), style = MaterialTheme.typography.titleMedium)
        if (directoryLoading && drivers == null) {
            LoadingMessage(trNow("Loading public driver options…", "Cargando opciones públicas de conductores…"))
        } else if (directoryError != null) {
            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Text(trNow("Driver options are unavailable", "Las opciones de conductores no están disponibles"), color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.titleMedium)
                Text(directoryError!!, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                TextButton(onClick = { scope.launch { loadDirectory() } }, modifier = Modifier.height(48.dp)) { Text(trNow("Retry", "Reintentar")) }
            }
        } else if (sortedDrivers.isEmpty() && favoriteIds.isEmpty()) {
            EmptyMessage(trNow("No public drivers available", "No hay conductores públicos disponibles"), trNow("You can request a ride without choosing a driver.", "Puedes solicitar un viaje sin elegir un conductor."))
        } else {
            favoriteIds.forEachIndexed { index, id ->
                val driver = currentDrivers.firstOrNull { it.id == id }
                val favoriteName = driver?.displayName ?: trNow("saved driver", "conductor guardado")
                Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        DriverNameMark(driver?.displayName ?: trNow("Saved driver", "Conductor guardado"), modifier = Modifier.size(42.dp))
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(
                                driver?.displayName ?: trNow("Saved driver no longer listed", "El conductor guardado ya no aparece"),
                                style = MaterialTheme.typography.titleMedium,
                            )
                            Text(trNow("Favorite ${index + 1}", "Favorito ${index + 1}"), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        TextButton(
                            onClick = { saveFavorites(favoriteIds.toMutableList().apply { add(index - 1, removeAt(index)) }) },
                            enabled = !savingFavorites && index > 0,
                            modifier = Modifier.size(48.dp).semantics { contentDescription = trNow("Move $favoriteName up in favorites", "Subir a $favoriteName en favoritos") },
                        ) { Text("↑") }
                        TextButton(
                            onClick = { saveFavorites(favoriteIds.toMutableList().apply { add(index + 1, removeAt(index)) }) },
                            enabled = !savingFavorites && index < favoriteIds.lastIndex,
                            modifier = Modifier.size(48.dp).semantics { contentDescription = trNow("Move $favoriteName down in favorites", "Bajar a $favoriteName en favoritos") },
                        ) { Text("↓") }
                    }
                    TextButton(
                        onClick = { saveFavorites(favoriteIds.filterNot { it == id }) },
                        enabled = !savingFavorites,
                        modifier = Modifier.height(48.dp).semantics { contentDescription = trNow("Remove $favoriteName from favorites", "Quitar a $favoriteName de favoritos") },
                    ) { Text(trNow("Remove favorite", "Quitar de favoritos")) }
                }
                if (index != favoriteIds.lastIndex) Divider(color = MaterialTheme.colorScheme.outlineVariant)
            }
            if (sortedDrivers.isNotEmpty()) {
                sortedDrivers.forEachIndexed { driverIndex, driver ->
                    val isFavorite = driver.id in favoriteIds
                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            DriverNameMark(driver.displayName, modifier = Modifier.size(42.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(driver.displayName, style = MaterialTheme.typography.titleMedium)
                                Text(
                                    trNow(
                                        "${driver.vehicle.color} ${driver.vehicle.make} ${driver.vehicle.model} · from ${driver.hometown}",
                                        "${driver.vehicle.color} ${driver.vehicle.make} ${driver.vehicle.model} · de ${driver.hometown}",
                                    ),
                                    style = MaterialTheme.typography.bodyMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                                Text(
                                    if (driver.ratingCount > 0) "★ ${"%.1f".format(Locale.US, driver.averageRating)} · " + trNow(
                                        "${driver.ratingCount} rides rated",
                                        if (driver.ratingCount == 1) "1 viaje calificado" else "${driver.ratingCount} viajes calificados",
                                    )
                                    else trNow("New driver · no ratings yet", "Conductor nuevo · aún sin calificaciones"),
                                    style = MaterialTheme.typography.labelLarge,
                                    color = MaterialTheme.colorScheme.primary,
                                )
                                if (driver.languages.isNotEmpty()) Text(trNow("Languages · ${driver.languages.joinToString()}", "Idiomas · ${driver.languages.joinToString()}"), style = MaterialTheme.typography.bodySmall)
                                if (driver.drivingStory.isNotBlank()) Text(driver.drivingStory, style = MaterialTheme.typography.bodySmall, maxLines = 3)
                                Text(
                                    when (driver.available) {
                                        true -> trNow("Available for this pickup time", "Disponible para esta hora de recogida")
                                        false -> trNow("Unavailable for this pickup time", "No disponible para esta hora de recogida")
                                        null -> trNow("Availability not confirmed", "Disponibilidad no confirmada")
                                    },
                                    style = MaterialTheme.typography.labelMedium,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            TextButton(
                                onClick = { profileDriver = driver },
                                modifier = Modifier.height(48.dp),
                            ) { Text(trNow("View driver profile", "Ver perfil del conductor")) }
                            TextButton(
                                onClick = {
                                    val next = if (isFavorite) favoriteIds.filterNot { it == driver.id } else favoriteIds + driver.id
                                    saveFavorites(next)
                                },
                                enabled = !savingFavorites && (isFavorite || favoriteIds.size < 20),
                                modifier = Modifier.height(48.dp),
                            ) { Text(if (isFavorite) trNow("Remove favorite", "Quitar de favoritos") else trNow("Add favorite", "Agregar a favoritos")) }
                        }
                    }
                    if (driverIndex < sortedDrivers.lastIndex) Divider(color = MaterialTheme.colorScheme.outlineVariant)
                }
            }
        }

        if (savingFavorites) Text(trNow("Saving favorite order…", "Guardando orden de favoritos…"), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        favoriteError?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }
        }

        if (!graph.config.bookingRequestsEnabled) {
            FeatureClosed(
                trNow("Ride requests are closed", "Las solicitudes de viaje están cerradas"),
                trNow("You can review the route and driver options while booking remains disabled.", "Puedes revisar la ruta y las opciones de conductores mientras las reservas siguen desactivadas."),
            )
        } else if (!graph.config.stripePaymentsEnabled) {
            FeatureClosed(
                trNow("In-app card payment is closed", "El pago con tarjeta en la app está cerrado"),
                trNow(
                    "Ride requests stay unavailable until card authorization and the payment launch checks are ready.",
                    "Las solicitudes de viaje siguen no disponibles hasta que la autorización de tarjeta y las comprobaciones de lanzamiento del pago estén listas.",
                ),
            )
        } else {
            Divider(color = MaterialTheme.colorScheme.outlineVariant)
            Text(
                trNow("Pay in Steadlane", "Paga en Steadlane"),
                style = MaterialTheme.typography.titleLarge,
                modifier = Modifier.semantics { heading() },
            )
            Text(
                trNow(
                    "Your driver receives the request after payment is authorized or the transfer is verified. Cash requires a saved backup card.",
                    "Tu conductor recibe la solicitud después de autorizar el pago o verificar la transferencia. El efectivo requiere una tarjeta de respaldo guardada.",
                ),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            PaymentMethodPicker(graph, paymentChoice) { paymentChoice = it }
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Checkbox(checked = boardingPinRequired, onCheckedChange = {
                    boardingPinRequired = it
                    if (!it) chosenBoardingPin = ""
                })
                Text(trNow("Require a boarding PIN for this ride (optional)", "Solicitar un PIN de abordaje para este viaje (opcional)"), modifier = Modifier.weight(1f))
            }
            if (boardingPinRequired) {
                OutlinedTextField(
                    value = chosenBoardingPin,
                    onValueChange = { chosenBoardingPin = it.filter { digit -> digit in '0'..'9' }.take(6) },
                    label = { Text(trNow("Choose a six-digit boarding PIN", "Elige un PIN de abordaje de seis dígitos")) },
                    supportingText = { Text(trNow("Share it with your driver at pickup.", "Compártelo con tu conductor al recogerte.")) },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                    visualTransformation = PasswordVisualTransformation(),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
            }
            if (!quoteIsCurrent) {
                Text(
                    trNow(
                        "Get a current, complete route estimate before requesting this ride.",
                        "Obtén una estimación de ruta actual y completa antes de solicitar este viaje.",
                    ),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            requestError?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }
            Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Checkbox(checked = termsAccepted, onCheckedChange = { termsAccepted = it })
                Text(
                    trNow(
                        "I agree to the Service terms and the cancellation and refund policy.",
                        "Acepto los Términos del servicio y la política de cancelación y reembolso.",
                    ),
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.weight(1f),
                )
            }
            Text(
                trNow(
                    "Late cancellation after a driver starts pickup costs 50% of the fare. A driver cancellation gives a full refund. Fares are in US dollars. Service terms: steadlane.now/terms#cancellation-and-refunds · Privacy Policy: steadlane.now/privacy",
                    "La cancelación tardía después de que un conductor inicia el trayecto de recogida cuesta el 50% de la tarifa. Si el conductor cancela, recibes un reembolso completo. Las tarifas están en dólares estadounidenses. Términos del servicio: steadlane.now/terms#cancellation-and-refunds · Política de Privacidad: steadlane.now/privacy",
                ),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Button(
            onClick = {
                if (!quoteIsCurrent) {
                    requestError = trNow("Get a current, complete route estimate before requesting this ride.", "Obtén una estimación de ruta actual y completa antes de solicitar este viaje.")
                } else if (!termsAccepted) {
                    requestError = trNow("Agree to the Service terms before requesting this ride.", "Acepta los Términos del servicio antes de solicitar este viaje.")
                } else if (boardingPinRequired && chosenBoardingPin.length != 6) {
                    requestError = trNow("Enter six digits for your boarding PIN.", "Ingresa seis dígitos para tu PIN de abordaje.")
                } else {
                    requestRunning = true
                    requestError = null
                    scope.launch {
                        try {
                            val booking = graph.api.createBooking(
                                quoteId = quote.id,
                                idempotencyKey = idempotencyKey,
                                paymentMethod = paymentChoice.method,
                                requestedDriverId = selectedDriverId,
                                termsAccepted = termsAccepted,
                                termsVersion = SteadlaneApi.BOOKING_TERMS_VERSION,
                                boardingPinRequired = boardingPinRequired,
                                boardingPin = chosenBoardingPin.takeIf { boardingPinRequired },
                            )
                            chosenBoardingPin = ""
                            idempotencyKey = UUID.randomUUID().toString()
                            termsAccepted = false
                            paymentBookingId = booking.id
                            if (paymentChoice.method != "card") {
                                onOpenRide(booking.id)
                                return@launch
                            }
                            try {
                                paymentIntent = graph.api.createBookingPaymentIntent(booking.id, paymentChoice.savedCardId)
                                requestError = null
                            } catch (cause: Exception) {
                                requestError = trNow("Your ride request was created, but card authorization could not be started. Open its details and retry there; do not send another request.", "Tu solicitud de viaje se creó, pero no se pudo iniciar la autorización de la tarjeta. Abre sus detalles y reintenta allí; no envíes otra solicitud.")
                                onOpenRide(booking.id)
                                return@launch
                            }
                        } catch (cause: Exception) {
                            requestError = cause.message ?: trNow("The ride request could not be confirmed. Retry this request to safely reuse its request key.", "No se pudo confirmar la solicitud de viaje. Reintenta esta solicitud para reutilizar su clave de forma segura.")
                        } finally {
                            requestRunning = false
                        }
                    }
                }
            },
            enabled = !requestRunning && paymentIntent == null && paymentBookingId == null && quoteIsCurrent && termsAccepted,
            modifier = Modifier.fillMaxWidth().height(52.dp),
            ) { Text(if (requestRunning) trNow("Preparing secure authorization…", "Preparando autorización segura…") else trNow("Request and authorize ride", "Solicitar y autorizar viaje")) }
            paymentBookingId?.let { rideId ->
                TextButton(onClick = { onOpenRide(rideId) }, modifier = Modifier.height(48.dp)) { Text(trNow("Open ride request", "Abrir solicitud de viaje")) }
            }
            paymentIntent?.let { details ->
                if (details.savedCardStatus == "requires_capture" || details.savedCardStatus == "succeeded") {
                    LaunchedEffect(details.paymentIntentId) {
                        paymentIntent = null
                        paymentBookingId?.let(onOpenRide)
                    }
                } else {
                Text(if (graph.config.stripeTestMode == true) trNow("Test mode · Use a Stripe test card.", "Modo de prueba · Usa una tarjeta de prueba de Stripe.") else trNow("Confirm the card hold in Stripe.", "Confirma la retención de la tarjeta en Stripe."), style = MaterialTheme.typography.bodyMedium)
                val handleResult: (NativePaymentOutcome) -> Unit = { result ->
                paymentIntent = null
                when (result) {
                    NativePaymentOutcome.Completed -> {
                        val rideId = paymentBookingId
                        if (rideId == null) {
                            requestError = trNow("Payment was confirmed, but the ride request could not be identified. Refresh your rides.", "El pago se confirmó, pero no se pudo identificar la solicitud de viaje. Actualiza tus viajes.")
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
                                    requestError = trNow("Stripe completed the card authorization. Steadlane is still waiting for its signed payment confirmation; refresh the ride details before trying again.", "Stripe completó la autorización de la tarjeta. Steadlane aún espera su confirmación de pago firmada; actualiza los detalles del viaje antes de intentar de nuevo.")
                                }
                                onOpenRide(rideId)
                            }
                        }
                    }
                    NativePaymentOutcome.Cancelled -> requestError = trNow("Card authorization was canceled. The request is still awaiting payment; open its details to continue.", "La autorización de la tarjeta se canceló. La solicitud sigue esperando el pago; abre sus detalles para continuar.")
                    NativePaymentOutcome.Failed -> requestError = trNow("Card authorization could not be confirmed. Open the ride details to retry safely.", "No se pudo confirmar la autorización de la tarjeta. Abre los detalles del viaje para reintentar de forma segura.")
                }
                }
                if (details.savedCardStatus == "requires_action") StripeSavedCardAction(details, handleResult)
                else StripePaymentSheet(details, handleResult)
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
                Text(trNow("From ${driver.hometown}", "De ${driver.hometown}"), style = MaterialTheme.typography.bodyLarge)
                Text(
                    "${driver.vehicle.color} ${driver.vehicle.make} ${driver.vehicle.model}",
                    style = MaterialTheme.typography.titleMedium,
                )
                Text(
                    if (driver.ratingCount > 0) "★ ${"%.1f".format(Locale.US, driver.averageRating)} · " + trNow(
                        "${driver.ratingCount} passenger ratings",
                        if (driver.ratingCount == 1) "1 calificación de pasajeros" else "${driver.ratingCount} calificaciones de pasajeros",
                    )
                    else trNow("New driver · no ratings yet", "Conductor nuevo · aún sin calificaciones"),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.primary,
                )
                if (driver.languages.isNotEmpty()) {
                    Text(trNow("Languages · ${driver.languages.joinToString()}", "Idiomas · ${driver.languages.joinToString()}"), style = MaterialTheme.typography.bodyMedium)
                }
                if (driver.drivingStory.isNotBlank()) {
                    Text(trNow("Why I drive", "Por qué conduzco"), style = MaterialTheme.typography.labelLarge)
                    Text(driver.drivingStory, style = MaterialTheme.typography.bodyMedium)
                }
                Text(
                    when (driver.available) {
                        true -> trNow("Available for this pickup time", "Disponible para esta hora de recogida")
                        false -> trNow("Unavailable for this pickup time", "No disponible para esta hora de recogida")
                        null -> trNow("Availability not confirmed", "Disponibilidad no confirmada")
                    },
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        },
        confirmButton = {
            TextButton(onClick = onChooseDriver, enabled = canChoose, modifier = Modifier.height(48.dp)) {
                Text(trNow("Choose this driver", "Elegir este conductor"))
            }
        },
        dismissButton = {
            Row {
                TextButton(onClick = onToggleFavorite, modifier = Modifier.height(48.dp)) {
                    Text(if (favorite) trNow("Remove favorite", "Quitar de favoritos") else trNow("Add favorite", "Agregar a favoritos"))
                }
                TextButton(onClick = onDismiss, modifier = Modifier.height(48.dp)) {
                    Text(trNow("Close", "Cerrar"))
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
    var refreshInFlight by remember { mutableStateOf(false) }
    var lastUpdatedAt by remember { mutableStateOf<Long?>(null) }
    val scope = rememberCoroutineScope()
    val lifecycleOwner = LocalLifecycleOwner.current
    val context = LocalContext.current
    val appLocale = appLocaleFor(LocalAppLanguage.current)

    fun refresh(quiet: Boolean = false) {
        if (refreshInFlight) return
        refreshInFlight = true
        if (!quiet) {
            loading = true
            error = null
        }
        scope.launch {
            try {
                bookings = graph.api.listBookings()
                lastUpdatedAt = System.currentTimeMillis()
                if (quiet) error = null
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                // A background refresh keeps the rides already on screen.
                if (!quiet || bookings == null) {
                    error = cause.message ?: trNow("Your rides could not be loaded.", "No se pudieron cargar tus viajes.")
                }
            } finally {
                if (!quiet) loading = false
                refreshInFlight = false
            }
        }
    }
    LaunchedEffect(lifecycleOwner, graph.api) {
        lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            refresh()
            while (isActive) {
                delay(15_000)
                refresh(quiet = true)
            }
        }
    }

    ScreenContent(modifier = Modifier.verticalScroll(rememberScrollState())) {
        ScreenHeading(
            trNow("Passenger", "Pasajero"),
            trNow("Your rides", "Tus viajes"),
            trNow("Ride status and payment records from your account.", "Estado de los viajes y registros de pago de tu cuenta."),
        )
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                when {
                    loading -> trNow("Refreshing rides…", "Actualizando viajes…")
                    lastUpdatedAt != null -> trNow(
                        "Updated ${SimpleDateFormat("h:mm a", appLocale).format(Date(lastUpdatedAt ?: 0L))}",
                        "Actualizado ${SimpleDateFormat("h:mm a", appLocale).format(Date(lastUpdatedAt ?: 0L))}",
                    )
                    else -> ""
                },
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.weight(1f),
            )
            TextButton(onClick = ::refresh, enabled = !loading, modifier = Modifier.height(48.dp)) {
                Text(if (loading) trNow("Refreshing…", "Actualizando…") else trNow("Refresh", "Actualizar"))
            }
        }
        if (loading && bookings == null) LoadingMessage(trNow("Loading your rides…", "Cargando tus viajes…"))
        error?.let { ErrorMessage(it, ::refresh) }
        val rows = bookings?.filter { it.isOwnRequest == true }
        if (!loading && error == null && rows.isNullOrEmpty()) {
            EmptyMessage(trNow("No rides yet", "Aún no hay viajes"), trNow("When rides are available, they’ll appear here.", "Cuando haya viajes disponibles, aparecerán aquí."))
        }
        // Show rides in progress first so an active ride is easy to find.
        val visibleRows = rows.orEmpty().let { list ->
            val (active, rest) = list.partition { it.status in activeRideStatuses }
            active + rest
        }
        visibleRows.forEachIndexed { index, booking ->
            val eligibleForBookAgain = onBookAgain != null &&
                booking.status in setOf("completed", "cancelled", "declined") &&
                booking.pickupLabel.isNotBlank() && booking.destinationLabel.isNotBlank()
            BookingRow(
                booking = booking,
                onOpen = { onOpenRide(booking.id) },
                onBookAgain = if (eligibleForBookAgain && booking.stops.isEmpty()) {
                    { onBookAgain(booking) }
                } else null,
                bookAgainDisabledReason = if (eligibleForBookAgain && booking.stops.isNotEmpty()) {
                    trNow(BOOK_AGAIN_STOPS_REASON, BOOK_AGAIN_STOPS_REASON_ES)
                } else null,
            )
            if (index != visibleRows.lastIndex) Divider(color = MaterialTheme.colorScheme.outlineVariant)
        }
    }
}

@Composable
private fun BookingRow(
    booking: Booking,
    onOpen: () -> Unit,
    onBookAgain: (() -> Unit)? = null,
    bookAgainDisabledReason: String? = null,
) {
    var cancellationExpanded by rememberSaveable(booking.id) { mutableStateOf(false) }
    Column(verticalArrangement = Arrangement.spacedBy(5.dp), modifier = Modifier.fillMaxWidth()) {
        Text(booking.destinationLabel, style = MaterialTheme.typography.titleLarge)
        Text(trNow("From ${booking.pickupLabel}", "Desde ${booking.pickupLabel}"), style = MaterialTheme.typography.bodyMedium)
        booking.requestedDriverName?.let { Text(trNow("Requested driver · $it", "Conductor solicitado · $it"), style = MaterialTheme.typography.bodyMedium) }
        booking.driverName?.let { Text(trNow("Driver · $it", "Conductor · $it"), style = MaterialTheme.typography.bodyMedium) }
        when (booking.dispatchStatus) {
            "waiting" -> Text(trNow("Waiting for the requested driver.", "Esperando al conductor solicitado."), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            "fallback" -> Text(trNow("The request is being offered to other available drivers.", "La solicitud se está ofreciendo a otros conductores disponibles."), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            "cancelled_no_drivers" -> {
                Text(
                    if (cancellationExpanded) trNow(NO_DRIVER_CANCELLATION_MESSAGE, NO_DRIVER_CANCELLATION_MESSAGE_ES) else trNow("All eligible drivers declined or were unavailable.", "Todos los conductores aptos rechazaron la solicitud o no estaban disponibles."),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.error,
                )
                TextButton(
                    onClick = { cancellationExpanded = !cancellationExpanded },
                    modifier = Modifier.height(48.dp),
                ) { Text(if (cancellationExpanded) trNow("Hide cancellation details", "Ocultar detalles de cancelación") else trNow("Cancellation details", "Detalles de cancelación")) }
            }
        }
        booking.dispatchMessage?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        if (booking.dispatchStatus != "cancelled_no_drivers") {
            booking.cancellationReason?.let { Text(trNow("Cancellation reason · $it", "Motivo de cancelación · $it"), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error) }
        }
        Text(formatRideTime(booking.pickupAt), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
            Text(statusLabel(booking.status, booking.driverOnOtherRideAt), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
            Text(
                booking.fareTotalCents?.let { formatMoneyCents(it, booking.currency) } ?: trNow("Fare unavailable", "Tarifa no disponible"),
                style = MaterialTheme.typography.labelLarge,
            )
        }
        Text(paymentStatusLabel(booking.paymentStatus), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            TextButton(onClick = onOpen, modifier = Modifier.height(48.dp)) { Text(trNow("Ride details", "Detalles del viaje")) }
            if (onBookAgain != null) {
                TextButton(onClick = onBookAgain, modifier = Modifier.height(48.dp)) { Text(trNow("Book again", "Reservar de nuevo")) }
            } else if (bookAgainDisabledReason != null) {
                TextButton(onClick = {}, enabled = false, modifier = Modifier.height(48.dp)) { Text(trNow("Book again", "Reservar de nuevo")) }
            }
        }
        bookAgainDisabledReason?.let {
            Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}
