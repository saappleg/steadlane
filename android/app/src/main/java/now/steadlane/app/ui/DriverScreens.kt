package now.steadlane.app.ui

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.TimePickerDialog
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.Looper
import android.text.format.DateFormat
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Divider
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.exifinterface.media.ExifInterface
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import java.time.LocalTime
import java.time.Instant
import java.util.Locale
import java.io.ByteArrayOutputStream
import java.io.ByteArrayInputStream
import java.io.InputStream
import kotlin.coroutines.resume
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.withTimeoutOrNull
import now.steadlane.app.AppGraph
import now.steadlane.app.MainActivity
import now.steadlane.app.NotificationLinks
import now.steadlane.app.data.AvailabilityWindow
import now.steadlane.app.data.Booking
import now.steadlane.app.data.DriverDirectoryProfile
import now.steadlane.app.data.DriverEarnings
import now.steadlane.app.data.DriverRouteEstimate
import now.steadlane.app.data.MapLocation
import now.steadlane.app.data.PlaceSuggestion
import now.steadlane.app.data.RateSchedule
import now.steadlane.app.location.DriverReservationMonitorService
import now.steadlane.app.location.DriverReservationPreferences
import now.steadlane.app.R
import now.steadlane.app.ui.components.EmptyMessage
import now.steadlane.app.ui.components.ErrorMessage
import now.steadlane.app.ui.components.FeatureClosed
import now.steadlane.app.ui.components.LoadingMessage
import now.steadlane.app.ui.components.RouteMapPanel
import now.steadlane.app.ui.components.RoutePreview
import now.steadlane.app.ui.components.RideMetricWell
import now.steadlane.app.ui.components.AddressLookup
import now.steadlane.app.ui.components.ScreenContent
import now.steadlane.app.ui.components.ScreenHeading
import now.steadlane.app.ui.components.SolidPanel

private data class EditableWindow(
    val dayOfWeek: Int,
    val name: String,
    val enabled: Boolean = false,
    val startTime: String = "09:00",
    val endTime: String = "17:00",
)

@Composable
internal fun DriverQueueScreen(
    graph: AppGraph,
    profileId: String,
    onOpenRide: (String) -> Unit,
    onOpenDriverProfile: () -> Unit = {},
    focusBookingId: String? = null,
    onFocusConsumed: () -> Unit = {},
) {
    val backdropBlurEnabled = rememberBackdropBlurEnabled()
    var bookings by remember { mutableStateOf<List<Booking>?>(null) }
    var loading by remember { mutableStateOf(true) }
    var refreshInProgress by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var refreshWarning by remember { mutableStateOf<String?>(null) }
    var workingId by remember { mutableStateOf<String?>(null) }
    var location by remember { mutableStateOf<Location?>(null) }
    var locationBusy by remember { mutableStateOf(false) }
    var locationError by remember { mutableStateOf<String?>(null) }
    val routeEstimates = remember { mutableStateMapOf<String, DriverRouteEstimate>() }
    val routeEstimateErrors = remember { mutableStateMapOf<String, String>() }
    val routeEstimateBusy = remember { mutableStateMapOf<String, Boolean>() }
    val offersToReview = remember { mutableStateListOf<Booking>() }
    val seenOfferIds = remember { mutableSetOf<String>() }
    var completedInitialLoad by remember { mutableStateOf(false) }
    var lastAutoEstimateLocationTime by remember(profileId) { mutableStateOf(0L) }
    val lifecycleOwner = LocalLifecycleOwner.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val refreshMutex = remember { Mutex() }

    suspend fun refreshQueue(showLoading: Boolean, detectOffers: Boolean) {
        if (!refreshMutex.tryLock()) return
        refreshInProgress = true
        if (showLoading) loading = true
        error = null
        try {
            val latest = graph.api.listBookings()
            val offers = latest.filter { booking ->
                booking.isOwnRequest == false && booking.status in setOf("pending", "requested")
            }
            if (!completedInitialLoad) {
                offers.forEach { seenOfferIds += it.id }
                completedInitialLoad = true
            } else {
                val newOffers = offers.filter { seenOfferIds.add(it.id) }
                if (detectOffers && graph.config.bookingRequestsEnabled) {
                    newOffers.forEach { offer ->
                        offersToReview += offer
                        DriverOfferNotifications.post(context, offer)
                    }
                    val hasLocationPermission = hasQueueLocationPermission(context)
                    if (
                        newOffers.isNotEmpty() && hasLocationPermission && !locationBusy &&
                        !hasFreshQueueLocation(location)
                    ) {
                        locationBusy = true
                        locationError = null
                        scope.launch {
                            try {
                                location = requestQueueLocation(context)
                                if (location == null) {
                                    locationError = "A fresh location fix was not available. Use Check pickup distances to try again."
                                }
                            } finally {
                                locationBusy = false
                            }
                        }
                    }
                }
            }
            bookings = latest
            refreshWarning = null
        } catch (cause: CancellationException) {
            throw cause
        } catch (cause: Exception) {
            val message = cause.message ?: "The ride queue could not be loaded."
            if (bookings == null) error = message else refreshWarning = "Queue refresh failed. Showing the last loaded requests. $message"
        } finally {
            loading = false
            refreshInProgress = false
            refreshMutex.unlock()
        }
    }

    fun refresh() {
        scope.launch { refreshQueue(showLoading = bookings == null, detectOffers = completedInitialLoad) }
    }

    val locationPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions(),
    ) { results ->
        val granted = results[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            results[Manifest.permission.ACCESS_COARSE_LOCATION] == true ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
        if (granted) {
            scope.launch {
                locationBusy = true
                locationError = null
                location = requestQueueLocation(context)
                if (location == null) locationError = "A fresh location fix was not available. Turn on device location and try again."
                locationBusy = false
            }
        } else {
            locationError = "Location permission was not granted. The queue still works without distance estimates."
        }
    }

    LaunchedEffect(lifecycleOwner, graph.api) {
        lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            refreshQueue(showLoading = bookings == null, detectOffers = completedInitialLoad)
            while (isActive) {
                delay(30_000)
                refreshQueue(showLoading = false, detectOffers = completedInitialLoad)
            }
        }
    }

    LaunchedEffect(location?.time) {
        val fix = location ?: return@LaunchedEffect
        val remainingMillis = (MAX_QUEUE_LOCATION_AGE_MILLIS - (System.currentTimeMillis() - fix.time)).coerceAtLeast(0L)
        delay(remainingMillis)
        if (location?.time == fix.time) locationError = "This location fix expired. Refresh it before using pickup distances."
    }

    val pendingRouteOffers = bookings.orEmpty()
        .filter { it.isOwnRequest == false && it.status in setOf("pending", "requested") }
        .sortedBy { it.id }
    LaunchedEffect(location?.time, pendingRouteOffers.map { it.id }, graph.config.driverRouteEstimatesEnabled, graph.config.bookingRequestsEnabled) {
        val fix = location ?: return@LaunchedEffect
        if (!graph.config.bookingRequestsEnabled || !graph.config.driverRouteEstimatesEnabled || !hasFreshQueueLocation(fix) ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED
        ) return@LaunchedEffect

        val locationChanged = lastAutoEstimateLocationTime != fix.time
        for (offer in pendingRouteOffers) {
            if (!locationChanged && (routeEstimates.containsKey(offer.id) || routeEstimateErrors.containsKey(offer.id))) continue
            if (routeEstimateBusy[offer.id] == true) continue
            routeEstimateBusy[offer.id] = true
            routeEstimateErrors.remove(offer.id)
            try {
                val estimate = graph.api.getDriverRouteEstimate(
                    offer.id,
                    MapLocation(fix.latitude, fix.longitude),
                )
                routeEstimates[offer.id] = estimate
                DriverOfferNotifications.post(context, offer, estimate, onlyAlertOnce = true)
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                routeEstimateErrors[offer.id] = cause.message ?: "The road estimate is unavailable. Open the request to try again."
            } finally {
                routeEstimateBusy[offer.id] = false
            }
        }
        lastAutoEstimateLocationTime = fix.time
    }

    val activeQueueRows = bookings.orEmpty().filter { it.isOwnRequest == false && it.status !in setOf("completed", "cancelled") }
    var handledFocusId by remember(profileId) { mutableStateOf<String?>(null) }
    // Opens the request a notification points to when it is still in the queue.
    LaunchedEffect(focusBookingId, bookings, completedInitialLoad) {
        val targetId = focusBookingId ?: return@LaunchedEffect
        if (handledFocusId == targetId) return@LaunchedEffect
        val list = bookings ?: return@LaunchedEffect
        val match = list.firstOrNull {
            it.id == targetId && it.isOwnRequest == false && it.status !in setOf("completed", "cancelled")
        }
        if (match == null) {
            if (completedInitialLoad) {
                handledFocusId = targetId
                onFocusConsumed()
            }
            return@LaunchedEffect
        }
        handledFocusId = targetId
        if (match.status in setOf("pending", "requested")) {
            if (offersToReview.none { it.id == match.id }) offersToReview.add(match)
        } else {
            onOpenRide(match.id)
        }
        onFocusConsumed()
    }

    ScreenContent(modifier = Modifier.verticalScroll(rememberScrollState())) {
        ScreenHeading("Driver", "Your next ride", "Review offers, passenger route details, and upcoming reservations.")
        if (graph.config.driverProfilesEnabled) {
            TextButton(onClick = onOpenDriverProfile, modifier = Modifier.height(48.dp)) {
                Text("Edit driver profile")
            }
        }
        if (!graph.config.bookingRequestsEnabled) {
            FeatureClosed(
                title = "Ride requests are closed",
                detail = "Offers will appear here after the booking launch checks are complete.",
            )
        }
        DriverReservationPanel(graph, profileId, bookings.orEmpty(), location)
        if (graph.config.bookingRequestsEnabled) {
        TextButton(onClick = ::refresh, enabled = !refreshInProgress, modifier = Modifier.height(48.dp)) {
            Text(if (refreshInProgress) "Refreshing queue…" else "Refresh queue")
        }
        Text(
            "Queue refreshes while this screen is open. Straight-line distance stays on this device. With precise location allowed and road estimates open, new offers use one fresh location to calculate the road distance and ETA; Steadlane does not save that point as ride tracking.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            OutlinedButton(
                onClick = {
                    if (location != null) {
                        location = null
                        locationError = null
                    } else {
                        val hasPermission = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
                            ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
                        if (hasPermission) {
                            scope.launch {
                                locationBusy = true
                                locationError = null
                                location = requestQueueLocation(context)
                                if (location == null) locationError = "A fresh location fix was not available. Turn on device location and try again."
                                locationBusy = false
                            }
                        } else {
                            locationPermissionLauncher.launch(arrayOf(
                                Manifest.permission.ACCESS_COARSE_LOCATION,
                                Manifest.permission.ACCESS_FINE_LOCATION,
                            ))
                        }
                    }
                },
                enabled = !locationBusy,
                modifier = Modifier.height(48.dp),
            ) {
                Text(when {
                    locationBusy -> "Finding location…"
                    location != null -> "Hide pickup distances"
                    else -> "Check pickup distances"
                })
            }
            if (location != null) TextButton(
                onClick = {
                    scope.launch {
                        locationBusy = true
                        locationError = null
                        location = requestQueueLocation(context)
                        if (location == null) locationError = "A fresh location fix was not available. Turn on device location and try again."
                        locationBusy = false
                    }
                },
                enabled = !locationBusy,
                modifier = Modifier.height(48.dp),
            ) { Text("Refresh fix") }
        }
        location?.let { fix ->
            Text(
                "Device fix ±${fix.accuracy.toInt()} m · ${formatFixAge(fix.time)}. Distance to route start is straight-line, not road distance or ETA.",
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        locationError?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }
        refreshWarning?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }
        if (loading && bookings == null) LoadingMessage("Loading ride requests…")
        error?.let { ErrorMessage(it, title = "Ride requests unavailable", retry = ::refresh) }
        val rows = activeQueueRows
        if (!loading && error == null && rows.isEmpty()) {
            EmptyMessage("No active rides", "New requests will appear here when they are available to you.")
        }
        rows.forEach { booking ->
            DriverQueueRow(
                graph = graph,
                booking = booking,
                directDistanceMeters = location?.let { directDistanceMeters(it, booking) },
                hasLocationFix = location != null,
                routeEstimate = routeEstimates[booking.id],
                routeEstimateLoading = routeEstimateBusy[booking.id] == true,
                routeEstimateError = routeEstimateErrors[booking.id],
                routeEstimateEnabled = graph.config.driverRouteEstimatesEnabled,
                working = workingId == booking.id,
                onEstimateRoute = {
                    val fix = location
                    if (fix == null || !hasFreshQueueLocation(fix)) {
                        routeEstimateErrors[booking.id] = "Check pickup distances first for a fresh location fix. With road estimates open, new offers use that fix for a temporary approach route."
                    } else if (ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
                        routeEstimateErrors[booking.id] = "Precise location permission is required before requesting a road route. The straight-line estimate still works on this device."
                    } else if (!graph.config.driverRouteEstimatesEnabled) {
                        routeEstimateErrors[booking.id] = "Road estimates are unavailable while their launch gate is closed."
                    } else {
                        routeEstimateBusy[booking.id] = true
                        routeEstimateErrors.remove(booking.id)
                        scope.launch {
                            try {
                                routeEstimates[booking.id] = graph.api.getDriverRouteEstimate(
                                    booking.id,
                                    MapLocation(fix.latitude, fix.longitude),
                                )
                            } catch (cause: Exception) {
                                routeEstimateErrors[booking.id] = cause.message ?: "The road estimate is unavailable."
                            } finally {
                                routeEstimateBusy[booking.id] = false
                            }
                        }
                    }
                },
                onAction = { decision ->
                    if (!graph.config.bookingRequestsEnabled) return@DriverQueueRow
                    if (decision == "accept" && booking.paymentMethod == "card" && !graph.config.stripePaymentsEnabled) return@DriverQueueRow
                    workingId = booking.id
                    scope.launch {
                        try {
                            graph.api.respondToBooking(booking.id, decision)
                            refreshQueue(showLoading = false, detectOffers = false)
                        } catch (cause: Exception) {
                            error = cause.message ?: "The ride request could not be updated."
                        } finally {
                            workingId = null
                        }
                    }
                },
                onOpen = { onOpenRide(booking.id) },
            )
        }
        }
    }

    offersToReview.firstOrNull()?.takeIf { graph.config.bookingRequestsEnabled }?.let { offer ->
        val pickupRoute = routeEstimates[offer.id]
        val pickupRouteValue = pickupRoute?.let { formatDistance(it.distanceMeters) }
            ?: when {
                routeEstimateBusy[offer.id] == true -> "Calculating…"
                !graph.config.driverRouteEstimatesEnabled -> "Unavailable"
                routeEstimateErrors[offer.id] != null -> "Unavailable"
                else -> "Not estimated"
            }
        val pickupRouteDetail = pickupRoute?.let { formatEta(it.durationSeconds) }
            ?: routeEstimateErrors[offer.id]
            ?: location?.let { fix ->
                directDistanceMeters(fix, offer)?.let { "${formatDistance(it.toDouble())} straight-line on device" }
            }
            ?: if (routeEstimateBusy[offer.id] == true) "Waiting for road route" else "Road route unavailable"
        AlertDialog(
            onDismissRequest = { offersToReview.removeAt(0) },
            containerColor = MaterialTheme.colorScheme.surface.copy(
                alpha = if (backdropBlurEnabled) 0.9f else 1f,
            ),
            title = { Text("New ride request") },
            text = {
                Column(
                    modifier = Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                ) {
                    ApplyDialogBackdropBlur(backdropBlurEnabled)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        RideMetricWell(
                            label = "Gross fare",
                            value = offer.fareTotalCents?.let { formatMoneyCents(it, offer.currency) } ?: "Unavailable",
                            modifier = Modifier.weight(1f),
                        )
                        RideMetricWell(
                            label = "Road to pickup",
                            value = pickupRouteValue,
                            supportingText = pickupRouteDetail,
                            modifier = Modifier.weight(1f),
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        RideMetricWell(
                            label = "Passenger trip",
                            value = offer.distanceMiles?.let { "%.1f mi".format(Locale.US, it) } ?: "Unavailable",
                            supportingText = offer.durationMinutes?.let { "${it.toInt()} min" } ?: "Time unavailable",
                            modifier = Modifier.weight(1f),
                        )
                        RideMetricWell(
                            label = "Pickup time",
                            value = formatRideTime(offer.pickupAt),
                            modifier = Modifier.weight(1f),
                        )
                    }
                    val pickupGeometry = pickupRoute?.geometry
                    val previewGeometry = pickupGeometry ?: offer.routeGeometry
                    if (previewGeometry != null) {
                        val showingPickupRoute = pickupGeometry != null
                        Text(
                            if (showingPickupRoute) "Road to pickup" else "Passenger trip route",
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        RouteMapPanel(
                            graph = graph,
                            geometry = previewGeometry,
                            stops = if (showingPickupRoute) emptyList() else offer.stops,
                            driverLocation = if (showingPickupRoute) {
                                location?.let { MapLocation(it.latitude, it.longitude) }
                            } else {
                                null
                            },
                            mapDescription = if (showingPickupRoute) {
                                "Road route from the driver's current location to ${offer.pickupLabel}"
                            } else {
                                "Passenger trip route from ${offer.pickupLabel} to ${offer.destinationLabel}"
                            },
                            heightDp = 140,
                        )
                    } else {
                        Text(
                            "The route map is unavailable for this request.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("Pickup", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(offer.pickupLabel, style = MaterialTheme.typography.bodyMedium)
                        Text("Drop-off", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(offer.destinationLabel, style = MaterialTheme.typography.bodyMedium)
                        Text(formatRideTime(offer.pickupAt), style = MaterialTheme.typography.bodyMedium)
                    }
                    if (pickupRoute == null) {
                        Text(
                            when {
                                !graph.config.driverRouteEstimatesEnabled -> "Road distance and ETA are closed."
                                routeEstimateBusy[offer.id] == true -> "Calculating road distance and ETA…"
                                routeEstimateErrors[offer.id] != null -> routeEstimateErrors[offer.id].orEmpty()
                                else -> "Road distance and ETA are not available yet."
                            },
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    Text("Open the request to review its details and respond.", style = MaterialTheme.typography.bodyMedium)
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    offersToReview.removeAt(0)
                    onOpenRide(offer.id)
                }) { Text("Review request") }
            },
            dismissButton = { TextButton(onClick = { offersToReview.removeAt(0) }) { Text("Dismiss") } },
        )
    }
}

@Composable
private fun DriverReservationPanel(
    graph: AppGraph,
    profileId: String,
    bookings: List<Booking>,
    currentLocation: Location?,
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var homeBase by remember(profileId) { mutableStateOf(DriverReservationPreferences.loadHomeBase(context, profileId)) }
    var monitorActive by remember(profileId) { mutableStateOf(DriverReservationMonitorService.isMonitoring(context, profileId)) }
    var arrivalBufferMinutes by remember(profileId) {
        mutableStateOf(DriverReservationPreferences.arrivalBufferMinutes(context, profileId))
    }
    var busy by remember(profileId) { mutableStateOf(false) }
    var message by remember(profileId) { mutableStateOf<String?>(null) }
    var error by remember(profileId) { mutableStateOf<String?>(null) }
    val estimates = remember(profileId) { mutableStateMapOf<String, DriverRouteEstimate>() }
    val estimateErrors = remember(profileId) { mutableStateMapOf<String, String>() }
    val estimateBusy = remember(profileId) { mutableStateMapOf<String, Boolean>() }

    fun startWithLocation() {
        if (!graph.config.driverRouteEstimatesEnabled) {
            error = "Reservation monitoring stays unavailable while road estimates are closed."
            return
        }
        scope.launch {
            busy = true
            error = null
            try {
                val fix = requestQueueLocation(context) ?: currentLocation?.takeIf(::hasFreshQueueLocation)
                    ?: throw IllegalStateException("A fresh precise location could not be read. Turn on device location and try again.")
                if (ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
                    throw IllegalStateException("Precise location is required for reservation arrival estimates.")
                }
                DriverReservationMonitorService.start(context, fix, profileId)
                monitorActive = true
                message = "Reservation monitoring is on. Stop it from this screen or the persistent notification."
            } catch (cause: Exception) {
                error = cause.message ?: "Reservation monitoring could not start."
            } finally {
                busy = false
            }
        }
    }

    val monitorPermissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions(),
    ) { results ->
        val fineGranted = results[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        val notificationsGranted = Build.VERSION.SDK_INT < 33 ||
            results[Manifest.permission.POST_NOTIFICATIONS] == true ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        if (fineGranted && notificationsGranted) startWithLocation()
        else error = "Precise location and notifications are required for reservation monitoring. No monitoring was started."
    }

    LaunchedEffect(context, profileId) {
        while (true) {
            monitorActive = DriverReservationMonitorService.isMonitoring(context, profileId)
            delay(3_000)
        }
    }

    val reservations = bookings.asSequence()
        .filter { it.isOwnRequest == false && it.status in setOf("assigned", "driver_en_route", "arrived") }
        .mapNotNull { booking ->
            val pickupAt = booking.pickupAt?.let { runCatching { Instant.parse(it) }.getOrNull() } ?: return@mapNotNull null
            if (!pickupAt.isAfter(Instant.now())) return@mapNotNull null
            booking to pickupAt
        }
        .sortedBy { it.second }
        .take(10)
        .toList()

    LaunchedEffect(
        homeBase?.latitude,
        homeBase?.longitude,
        reservations.map { it.first.id to it.second.epochSecond },
        graph.config.driverRouteEstimatesEnabled,
    ) {
        val base = homeBase ?: return@LaunchedEffect
        if (!graph.config.driverRouteEstimatesEnabled) return@LaunchedEffect
        for ((booking, _) in reservations) {
            if (estimates.containsKey(booking.id) || estimateBusy[booking.id] == true) continue
            estimateBusy[booking.id] = true
            estimateErrors.remove(booking.id)
            try {
                estimates[booking.id] = graph.api.getDriverRouteEstimate(
                    booking.id,
                    MapLocation(base.latitude, base.longitude),
                )
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                estimateErrors[booking.id] = cause.message ?: "The route from home could not be estimated."
            } finally {
                estimateBusy.remove(booking.id)
            }
        }
    }

    SolidPanel {
        Text(
            "Reservation planner",
            style = MaterialTheme.typography.titleLarge,
            modifier = Modifier.semantics { heading() },
        )
        Text(
            "Set a home base on this phone, compare the road to your next pickup, and optionally monitor your route while you are away.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        homeBase?.let { base ->
            Text("Saved home base", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(base.label, style = MaterialTheme.typography.bodyLarge)
            TextButton(
                onClick = {
                    DriverReservationPreferences.clearHomeBase(context, profileId)
                    homeBase = null
                    estimates.clear()
                    estimateErrors.clear()
                    message = "Home base removed from this phone."
                },
                modifier = Modifier.height(48.dp),
            ) { Text("Remove home base") }
        }
        AddressLookup(
            label = "Home base",
            onSearch = graph.api::searchAddresses,
            resolve = graph.api::resolveHomeBase,
            onSelectionChanged = { place ->
                if (place != null) {
                    if (homeBase?.latitude != place.latitude || homeBase?.longitude != place.longitude) {
                        estimates.clear()
                        estimateErrors.clear()
                    }
                    runCatching { DriverReservationPreferences.saveHomeBase(context, profileId, place) }
                        .onSuccess { savedBase ->
                            homeBase = savedBase
                            message = "Home base encrypted on this phone. It is not uploaded with your driver profile."
                            error = null
                        }
                        .onFailure { cause ->
                            message = null
                            error = cause.message ?: "Home base could not be saved securely on this phone."
                        }
                }
            },
        )
        Text(
            "Address search sends the search text to Steadlane to find a match. The selected home location stays on this phone. For assigned reservations, its coordinates go once to Steadlane and the routing provider to calculate the road route; that route request does not save them.",
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (!graph.config.driverRouteEstimatesEnabled) {
            FeatureClosed("Road estimates are closed", "Home-base and reservation road estimates stay unavailable until the route-estimate gate passes.")
        }
        Text("Upcoming reservations", style = MaterialTheme.typography.titleMedium)
        if (reservations.isEmpty()) {
            EmptyMessage("No upcoming assigned reservations", "Accepted reservations will appear here with their pickup time and route details.")
        } else {
            reservations.forEachIndexed { index, (booking, pickupAt) ->
                Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    Text(formatRideTime(pickupAt.toString()), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                    Text(booking.pickupLabel, style = MaterialTheme.typography.titleMedium)
                    Text(
                        "Passenger route · ${booking.distanceMiles?.let { "%.1f mi".format(Locale.US, it) } ?: "distance unavailable"} · ${booking.durationMinutes?.let { "${it.toInt()} min" } ?: "time unavailable"}",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column {
                            Text("Home to pickup", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Text(estimates[booking.id]?.let { "${formatDistance(it.distanceMeters)} · ${formatEta(it.durationSeconds)}" } ?: "Not estimated", style = MaterialTheme.typography.titleMedium)
                        }
                        OutlinedButton(
                            enabled = !busy && estimateBusy[booking.id] != true && graph.config.driverRouteEstimatesEnabled && homeBase != null,
                            onClick = {
                                val base = homeBase ?: return@OutlinedButton
                                estimateBusy[booking.id] = true
                                estimateErrors.remove(booking.id)
                                scope.launch {
                                    try {
                                        estimates[booking.id] = graph.api.getDriverRouteEstimate(
                                            booking.id,
                                            MapLocation(base.latitude, base.longitude),
                                        )
                                    } catch (cause: Exception) {
                                        estimateErrors[booking.id] = cause.message ?: "The route from home could not be estimated."
                                    } finally {
                                        estimateBusy.remove(booking.id)
                                    }
                                }
                            },
                            modifier = Modifier.height(48.dp),
                        ) { Text(if (estimateBusy[booking.id] == true) "Calculating…" else "Route from home") }
                    }
                    estimates[booking.id]?.geometry?.let { geometry ->
                        RoutePreview(geometry, "Road from your saved home base to this reservation pickup", heightDp = 132)
                    }
                    estimateErrors[booking.id]?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }
                }
                if (index != reservations.lastIndex) Divider(color = MaterialTheme.colorScheme.outlineVariant)
            }
        }
        Divider(color = MaterialTheme.colorScheme.outlineVariant)
        Text("Monitor while driving elsewhere", style = MaterialTheme.typography.titleMedium)
        Text("Arrival warning cushion", style = MaterialTheme.typography.titleMedium)
        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
            DriverReservationPreferences.ARRIVAL_BUFFER_OPTIONS_MINUTES.forEach { minutes ->
                FilterChip(
                    selected = arrivalBufferMinutes == minutes,
                    onClick = {
                        DriverReservationPreferences.saveArrivalBufferMinutes(context, profileId, minutes)
                        arrivalBufferMinutes = minutes
                    },
                    label = { Text("$minutes min") },
                )
            }
        }
        Text(
            "When you drive for another app, start this monitor to check assigned reservations in the next 24 hours every five minutes and after you move about 1 km. It warns when the estimated drive plus $arrivalBufferMinutes minutes reaches the pickup time. Steadlane cannot tell whether you are driving for Uber or another app. Traffic can change; keep using your navigation app.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (!graph.config.driverRouteEstimatesEnabled) {
            Text("Monitoring is unavailable until road estimates are enabled.", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
        } else if (monitorActive || DriverReservationMonitorService.isMonitoring(context, profileId)) {
            OutlinedButton(
                onClick = {
                    DriverReservationMonitorService.stop(context, profileId)
                    monitorActive = false
                    message = "Reservation monitoring stopped."
                },
                modifier = Modifier.fillMaxWidth().height(48.dp),
            ) { Text("Stop reservation monitoring") }
        } else {
            Button(
                onClick = {
                    val required = buildList {
                        add(Manifest.permission.ACCESS_FINE_LOCATION)
                        if (Build.VERSION.SDK_INT >= 33) add(Manifest.permission.POST_NOTIFICATIONS)
                    }
                    val missing = required.filter { ContextCompat.checkSelfPermission(context, it) != PackageManager.PERMISSION_GRANTED }
                    if (missing.isEmpty()) startWithLocation() else monitorPermissionLauncher.launch(missing.toTypedArray())
                },
                enabled = !busy,
                modifier = Modifier.fillMaxWidth().height(52.dp),
            ) { Text(if (busy) "Starting monitor…" else "Start monitoring while driving elsewhere") }
        }
        message?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary) }
        error?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error) }
        Text("A persistent Android notification stays visible while monitoring is on. Location runs in the foreground and may use extra battery. Stop it at any time. Monitoring stops if you sign out or lose driver access. Location is not written to passenger ride tracking.", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun DriverQueueRow(
    graph: AppGraph,
    booking: Booking,
    directDistanceMeters: Float?,
    hasLocationFix: Boolean,
    routeEstimate: DriverRouteEstimate?,
    routeEstimateLoading: Boolean,
    routeEstimateError: String?,
    routeEstimateEnabled: Boolean,
    working: Boolean,
    onEstimateRoute: () -> Unit,
    onAction: (String) -> Unit,
    onOpen: () -> Unit,
) {
    val pending = booking.status == "pending" || booking.status == "requested"
    val cardAcceptanceClosed = booking.paymentMethod == "card" && !graph.config.stripePaymentsEnabled
    var detailsExpanded by remember(booking.id) { mutableStateOf(false) }
    SolidPanel {
        booking.routeGeometry?.let { geometry ->
            RoutePreview(
                geometry = geometry,
                mapDescription = "Route preview from ${booking.pickupLabel.take(100)} to ${booking.destinationLabel.take(100)}",
                heightDp = 152,
            )
        } ?: Text(
            "Route preview unavailable for this request.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            RideMetricWell(
                label = "Gross fare",
                value = booking.fareTotalCents?.let { formatMoneyCents(it, booking.currency) } ?: "Unavailable",
                modifier = Modifier.weight(1f),
            )
            RideMetricWell(
                label = "Road to pickup",
                value = routeEstimate?.let { formatDistance(it.distanceMeters) }
                    ?: if (routeEstimateLoading) "Calculating…" else "Not estimated",
                supportingText = routeEstimate?.let { formatEta(it.durationSeconds) }
                    ?: routeEstimateError?.takeIf(String::isNotBlank)
                    ?: "Road miles and ETA",
                modifier = Modifier.weight(1f),
            )
        }
        if (directDistanceMeters != null) {
            Text("${formatDistance(directDistanceMeters.toDouble())} straight-line to pickup · calculated on this device", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        } else if (booking.routeGeometry == null) {
            Text("Pickup coordinates are unavailable, so distance cannot be estimated.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        } else if (hasLocationFix) {
            Text("The location fix is too old. Refresh it to see distance.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        } else {
            Text("Check pickup distances for an on-device estimate.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }

        if (routeEstimate?.geometry != null) {
            RoutePreview(
                geometry = routeEstimate.geometry,
                mapDescription = "Road route from the driver's current location to the pickup",
                heightDp = 132,
            )
        }
        OutlinedButton(
            onClick = onEstimateRoute,
            enabled = !routeEstimateLoading && routeEstimateEnabled,
            modifier = Modifier.fillMaxWidth().height(48.dp),
        ) {
            Text(when {
                routeEstimateLoading -> "Calculating road route…"
                !routeEstimateEnabled -> "Road estimate unavailable"
                routeEstimate != null -> "Refresh road distance and ETA"
                else -> "Get road distance and ETA"
            })
        }
        if (!routeEstimateEnabled) {
            Text("Road estimates stay off until the server launch gate is enabled.", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        routeEstimateError?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error) }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            RideMetricWell(
                label = "Passenger trip",
                value = booking.distanceMiles?.let { "%.1f mi".format(Locale.US, it) } ?: "Unavailable",
                supportingText = booking.durationMinutes?.let { "${it.toInt()} min" } ?: "Time unavailable",
                modifier = Modifier.weight(1f),
            )
            RideMetricWell(
                label = "Pickup time",
                value = formatRideTime(booking.pickupAt),
                supportingText = "${booking.passengerCount} passenger${if (booking.passengerCount == 1) "" else "s"} · ${paymentStatusLabel(booking.paymentStatus)}",
                modifier = Modifier.weight(1f),
            )
        }

        Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text("Pickup", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(
                booking.pickupLabel,
                style = MaterialTheme.typography.bodyLarge,
                maxLines = if (detailsExpanded) Int.MAX_VALUE else 2,
                overflow = TextOverflow.Ellipsis,
            )
        }
        Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text("Drop-off", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(
                booking.destinationLabel,
                style = MaterialTheme.typography.bodyLarge,
                maxLines = if (detailsExpanded) Int.MAX_VALUE else 2,
                overflow = TextOverflow.Ellipsis,
            )
        }

        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text("Request status", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(statusLabel(booking.status, booking.driverOnOtherRideAt), style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary)
        }
        TextButton(
            onClick = { detailsExpanded = !detailsExpanded },
            modifier = Modifier.height(48.dp),
        ) { Text(if (detailsExpanded) "Hide request details" else "More request details") }
        if (detailsExpanded) {
            booking.requestedDriverName?.let { Text("Requested driver · $it", style = MaterialTheme.typography.bodyMedium) }
            booking.driverName?.let { Text("Driver · $it", style = MaterialTheme.typography.bodyMedium) }
            when (booking.dispatchStatus) {
                "waiting" -> Text("Waiting for the requested driver.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                "fallback" -> Text("This request is open to other available drivers.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            booking.dispatchMessage?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        }
        if (cardAcceptanceClosed) {
            Text(
                "Card capture is unavailable while the payment gate is closed.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.error,
            )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            if (pending) {
                Button(
                    onClick = { onAction("accept") },
                    enabled = graph.config.bookingRequestsEnabled && !working && !cardAcceptanceClosed,
                    modifier = Modifier.weight(1f).height(52.dp),
                ) { Text(if (working) "Saving…" else "Accept") }
                OutlinedButton(
                    onClick = { onAction("decline") },
                    enabled = graph.config.bookingRequestsEnabled && !working,
                    modifier = Modifier.weight(1f).height(52.dp),
                ) { Text("Decline") }
            } else {
                OutlinedButton(onClick = onOpen, modifier = Modifier.height(52.dp)) { Text("Ride details") }
            }
        }
    }
}

private fun directDistanceMeters(origin: Location, booking: Booking): Float? {
    val ageMillis = System.currentTimeMillis() - origin.time
    if (ageMillis !in 0L..MAX_QUEUE_LOCATION_AGE_MILLIS) return null
    val pickup = booking.routeGeometry?.points?.firstOrNull() ?: return null
    val distance = FloatArray(1)
    Location.distanceBetween(
        origin.latitude,
        origin.longitude,
        pickup.latitude,
        pickup.longitude,
        distance,
    )
    return distance.firstOrNull()?.takeIf { it.isFinite() && it >= 0f }
}

private fun formatFixAge(epochMillis: Long): String {
    val capturedAt = runCatching { Instant.ofEpochMilli(epochMillis) }.getOrNull() ?: return "time unavailable"
    val secondsOld = ((System.currentTimeMillis() - capturedAt.toEpochMilli()) / 1_000L).coerceAtLeast(0L)
    return if (secondsOld < 5L) "just now" else "$secondsOld sec ago"
}

private const val MAX_QUEUE_LOCATION_ACCURACY_METERS = 1_500f
private const val MAX_QUEUE_LOCATION_AGE_MILLIS = 20_000L

private fun hasQueueLocationPermission(context: Context): Boolean =
    ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED ||
        ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

private fun hasFreshQueueLocation(location: Location?): Boolean {
    val ageMillis = location?.let { System.currentTimeMillis() - it.time } ?: return false
    return ageMillis in 0L..MAX_QUEUE_LOCATION_AGE_MILLIS
}

private suspend fun requestQueueLocation(context: Context): Location? = withTimeoutOrNull(12_000L) {
    val manager = context.getSystemService(LocationManager::class.java)
    suspendCancellableCoroutine { continuation ->
        val fineGranted = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        val coarseGranted = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
        if (!fineGranted && !coarseGranted) {
            continuation.resume(null)
            return@suspendCancellableCoroutine
        }

        val providers = buildList {
            if (fineGranted && runCatching { manager.isProviderEnabled(LocationManager.GPS_PROVIDER) }.getOrDefault(false)) {
                add(LocationManager.GPS_PROVIDER)
            }
            if (runCatching { manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER) }.getOrDefault(false)) {
                add(LocationManager.NETWORK_PROVIDER)
            }
        }.distinct()
        if (providers.isEmpty()) {
            continuation.resume(null)
            return@suspendCancellableCoroutine
        }

        var finished = false
        lateinit var listener: LocationListener
        fun removeListener() {
            runCatching { manager.removeUpdates(listener) }
        }
        listener = object : LocationListener {
            override fun onLocationChanged(location: Location) {
                val ageMillis = System.currentTimeMillis() - location.time
                if (!location.hasAccuracy() || location.accuracy > MAX_QUEUE_LOCATION_ACCURACY_METERS || ageMillis !in 0L..MAX_QUEUE_LOCATION_AGE_MILLIS) return
                if (finished || !continuation.isActive) return
                finished = true
                removeListener()
                continuation.resume(location)
            }

            override fun onProviderDisabled(provider: String) {
                if (providers.all { candidate -> runCatching { manager.isProviderEnabled(candidate) }.getOrDefault(false).not() }) {
                    if (!finished && continuation.isActive) {
                        finished = true
                        removeListener()
                        continuation.resume(null)
                    }
                }
            }
        }
        continuation.invokeOnCancellation { removeListener() }
        try {
            providers.forEach { provider ->
                manager.requestLocationUpdates(
                    provider,
                    0L,
                    0f,
                    listener,
                    Looper.getMainLooper(),
                )
            }
        } catch (_: SecurityException) {
            finished = true
            removeListener()
            if (continuation.isActive) continuation.resume(null)
        } catch (_: IllegalArgumentException) {
            finished = true
            removeListener()
            if (continuation.isActive) continuation.resume(null)
        }
    }
}

private object DriverOfferNotifications {
    private const val CHANNEL_ID = "steadlane_driver_offers"
    private const val CHANNEL_NAME = "New driver requests"

    fun post(
        context: Context,
        booking: Booking,
        pickupRoute: DriverRouteEstimate? = null,
        onlyAlertOnce: Boolean = false,
    ) {
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val manager = context.getSystemService(NotificationManager::class.java)
        if (!manager.areNotificationsEnabled()) return
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, CHANNEL_NAME, NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "Alerts you when a new ride request appears in the driver queue."
                setShowBadge(true)
            },
        )
        val openApp = PendingIntent.getActivity(
            context,
            31_000 + (booking.id.hashCode() and 0x3fff),
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP).apply {
                putExtra(NotificationLinks.EXTRA_URL, NotificationLinks.DRIVER_PANEL)
                putExtra(NotificationLinks.EXTRA_BOOKING_ID, booking.id)
                putExtra(NotificationLinks.EXTRA_TAG, "steadlane-offer-${booking.id}")
            },
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val approach = pickupRoute?.let { "Pickup ${formatDistance(it.distanceMeters)} · ${formatEta(it.durationSeconds)}" }
        val trip = booking.distanceMiles?.let { "Trip %.1f mi".format(Locale.US, it) }
        val fare = booking.fareTotalCents?.let { formatMoneyCents(it, booking.currency) }
        val detail = listOfNotNull(approach, trip, fare, formatRideTime(booking.pickupAt)).joinToString(" · ")
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_steadlane)
            .setContentTitle("New ride request")
            .setContentText(detail)
            .setStyle(NotificationCompat.BigTextStyle().bigText("$detail. Open Steadlane to review and respond."))
            .setCategory(NotificationCompat.CATEGORY_EVENT)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setOnlyAlertOnce(onlyAlertOnce)
            .setAutoCancel(true)
            .setContentIntent(openApp)
            .build()
        manager.notify(31_000 + (booking.id.hashCode() and 0x3fff), notification)
    }

}

@Composable
internal fun DriverAvailabilityScreen(graph: AppGraph) {
    val scope = rememberCoroutineScope()
    val days = remember {
        mutableStateListOf(
            EditableWindow(1, "Monday"),
            EditableWindow(2, "Tuesday"),
            EditableWindow(3, "Wednesday"),
            EditableWindow(4, "Thursday"),
            EditableWindow(5, "Friday"),
            EditableWindow(6, "Saturday"),
            EditableWindow(7, "Sunday"),
        )
    }
    var loading by remember { mutableStateOf(true) }
    var loaded by remember { mutableStateOf(false) }
    var saving by remember { mutableStateOf(false) }
    var loadError by remember { mutableStateOf<String?>(null) }
    var saveError by remember { mutableStateOf<String?>(null) }
    var savedMessage by remember { mutableStateOf<String?>(null) }

    fun load() {
        loading = true
        loadError = null
        scope.launch {
            try {
                val saved = graph.api.getDriverAvailability().associateBy(AvailabilityWindow::dayOfWeek)
                days.indices.forEach { index ->
                    val old = days[index]
                    val window = saved[old.dayOfWeek]
                    days[index] = old.copy(
                        enabled = window != null,
                        startTime = window?.startTime?.take(5) ?: "09:00",
                        endTime = window?.endTime?.take(5) ?: "17:00",
                    )
                }
                loaded = true
            } catch (cause: Exception) {
                loadError = cause.message ?: "Your schedule could not be loaded."
            } finally {
                loading = false
            }
        }
    }
    androidx.compose.runtime.LaunchedEffect(Unit) { load() }

    ScreenContent(modifier = Modifier.verticalScroll(rememberScrollState())) {
        ScreenHeading(
            "Driver",
            "Weekly schedule",
            "Saved windows use America/New_York local time. They do not switch you online right now.",
        )
        if (loading && !loaded) LoadingMessage("Loading saved days…")
        loadError?.let { ErrorMessage(it, ::load) }
        if (loaded && loadError == null) {
            days.forEachIndexed { index, day ->
                AvailabilityDay(
                    day = day,
                    onChange = { next -> days[index] = next; savedMessage = null; saveError = null },
                )
                if (index != days.lastIndex) Divider(color = MaterialTheme.colorScheme.outlineVariant)
            }
            saveError?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }
            savedMessage?.let { Text(it, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodyMedium) }
            Button(
                onClick = {
                    saveError = null
                    savedMessage = null
                    val selected = days.filter(EditableWindow::enabled)
                    val invalid = selected.firstOrNull { window ->
                        runCatching { LocalTime.parse(window.startTime) >= LocalTime.parse(window.endTime) }.getOrDefault(true)
                    }
                    if (invalid != null) {
                        saveError = "${invalid.name} must end later than it starts. Overnight windows are not supported."
                    } else {
                        saving = true
                        scope.launch {
                            try {
                                val saved = graph.api.saveDriverAvailability(selected.map {
                                    AvailabilityWindow(it.dayOfWeek, it.startTime, it.endTime)
                                })
                                val byDay = saved.associateBy(AvailabilityWindow::dayOfWeek)
                                days.indices.forEach { index ->
                                    val old = days[index]
                                    val window = byDay[old.dayOfWeek]
                                    days[index] = old.copy(
                                        enabled = window != null,
                                        startTime = window?.startTime?.take(5) ?: old.startTime,
                                        endTime = window?.endTime?.take(5) ?: old.endTime,
                                    )
                                }
                                savedMessage = "Schedule saved."
                            } catch (cause: Exception) {
                                saveError = cause.message ?: "Your schedule could not be saved."
                            } finally {
                                saving = false
                            }
                        }
                    }
                },
                enabled = loaded && !saving,
                modifier = Modifier.fillMaxWidth().height(52.dp),
            ) { Text(if (saving) "Saving schedule…" else "Save weekly schedule") }
        }
    }
}

@Composable
private fun AvailabilityDay(
    day: EditableWindow,
    onChange: (EditableWindow) -> Unit,
) {
    Column(modifier = Modifier.fillMaxWidth().padding(vertical = 9.dp), verticalArrangement = Arrangement.spacedBy(7.dp)) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(
                checked = day.enabled,
                onCheckedChange = { onChange(day.copy(enabled = it)) },
                modifier = Modifier.semantics { contentDescription = "Include ${day.name}" },
            )
            Text(day.name, style = MaterialTheme.typography.titleMedium)
        }
        if (day.enabled) {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                TimeButton("From", day.startTime, Modifier.weight(1f)) { selected ->
                    onChange(day.copy(startTime = selected))
                }
                TimeButton("To", day.endTime, Modifier.weight(1f)) { selected ->
                    onChange(day.copy(endTime = selected))
                }
            }
        }
    }
}

@Composable
private fun TimeButton(label: String, value: String, modifier: Modifier = Modifier, onPicked: (String) -> Unit) {
    val context = LocalContext.current
    val time = runCatching { LocalTime.parse(value) }.getOrNull() ?: LocalTime.of(9, 0)
    OutlinedButton(
        onClick = {
            TimePickerDialog(
                context,
                { _, hour, minute -> onPicked(LocalTime.of(hour, minute).format(java.time.format.DateTimeFormatter.ofPattern("HH:mm"))) },
                time.hour,
                time.minute,
                DateFormat.is24HourFormat(context),
            ).show()
        },
        modifier = modifier.height(48.dp),
    ) {
        Text("$label · ${time.format(java.time.format.DateTimeFormatter.ofPattern(if (DateFormat.is24HourFormat(context)) "HH:mm" else "h:mm a"))}")
    }
}

@Composable
internal fun DriverEarningsScreen(graph: AppGraph) {
    if (!graph.config.driverEarningsEnabled) {
        ScreenContent(modifier = Modifier.verticalScroll(rememberScrollState())) {
            ScreenHeading("Driver", "Completed fares", "Gross totals and payment records.")
            FeatureClosed("Fare history is closed", "Driver earnings stay unavailable until the earnings launch gate passes.")
        }
        return
    }
    var earnings by remember { mutableStateOf<DriverEarnings?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(true) }
    val scope = rememberCoroutineScope()
    fun refresh() {
        loading = true
        error = null
        scope.launch {
            try {
                earnings = graph.api.getDriverEarnings()
            } catch (cause: Exception) {
                error = cause.message ?: "Completed fare history could not be loaded."
            } finally {
                loading = false
            }
        }
    }
    androidx.compose.runtime.LaunchedEffect(Unit) { refresh() }

    ScreenContent(modifier = Modifier.verticalScroll(rememberScrollState())) {
        ScreenHeading("Driver", "Completed fares", "Gross fare records from completed rides.")
        TextButton(onClick = ::refresh, enabled = !loading, modifier = Modifier.height(48.dp)) { Text("Refresh") }
        if (loading && earnings == null) LoadingMessage("Loading completed fare history…")
        error?.let { ErrorMessage(it, title = "Fare history unavailable", retry = ::refresh) }
        earnings?.let { result ->
            SolidPanel {
                Text("Gross completed fares", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                Text(
                    formatMoneyCents(result.summary.grossCompletedFareCents, result.summary.currency),
                    style = MaterialTheme.typography.displaySmall,
                )
                Text("${result.summary.completedRideCount} completed rides", style = MaterialTheme.typography.titleMedium)
                Text(
                    result.summary.description,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                if (result.summary.provisional) {
                    Text("Provisional beta records", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.tertiary)
                }
            }
            result.transferredTips?.let { tips ->
                SolidPanel {
                    Text("Transferred tips", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                    Text(
                        formatMoneyCents(tips.summary.transferredTipCents, tips.summary.currency),
                        style = MaterialTheme.typography.headlineMedium,
                    )
                    Text("${tips.summary.tipCount} confirmed Stripe transfers", style = MaterialTheme.typography.titleMedium)
                    Text(
                        "Sent to your connected payout account. Bank payout timing is separate.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    if (tips.activity.isEmpty()) {
                        Text("No tips transferred yet.", style = MaterialTheme.typography.bodyMedium)
                    } else {
                        tips.activity.forEach { tip ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Text(formatRideTime(tip.transferredAt), style = MaterialTheme.typography.bodyMedium)
                                Text(formatMoneyCents(tip.amountCents, tip.currency), style = MaterialTheme.typography.labelLarge)
                            }
                        }
                    }
                }
            }
            if (result.activity.isEmpty()) {
                EmptyMessage("No completed rides yet", "Completed fare records will appear here.")
            }
            result.activity.forEachIndexed { index, row ->
                Column(verticalArrangement = Arrangement.spacedBy(4.dp), modifier = Modifier.fillMaxWidth()) {
                    Text("${row.pickupLabel} → ${row.destinationLabel}", style = MaterialTheme.typography.titleMedium)
                    Text(formatRideTime(row.completedAt), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(if (row.provisional) "Provisional gross fare" else "Gross fare", style = MaterialTheme.typography.bodyMedium)
                        Text(formatMoneyCents(row.grossFareCents, row.currency), style = MaterialTheme.typography.labelLarge)
                    }
                    Text(paymentStatusLabel(row.paymentStatus), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text("Not net earnings or a payout.", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                if (index != result.activity.lastIndex) Divider(color = MaterialTheme.colorScheme.outlineVariant)
            }
        }
    }
}

@Composable
internal fun DriverDirectoryEditor(graph: AppGraph) {
    if (!graph.config.driverProfilesEnabled) {
        FeatureClosed("Driver profiles are closed", "Profile publishing and photo upload stay unavailable until their launch gate passes.")
        return
    }
    var profile by remember { mutableStateOf<DriverDirectoryProfile?>(null) }
    var visible by remember { mutableStateOf(false) }
    var displayName by remember { mutableStateOf("") }
    var hometown by remember { mutableStateOf("") }
    var languages by remember { mutableStateOf("") }
    var vehicleMake by remember { mutableStateOf("") }
    var vehicleModel by remember { mutableStateOf("") }
    var vehicleColor by remember { mutableStateOf("") }
    var licensePlate by remember { mutableStateOf("") }
    var drivingStory by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(true) }
    var saving by remember { mutableStateOf(false) }
    var photoSaving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val photoPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
        if (uri == null) return@rememberLauncherForActivityResult
        photoSaving = true
        error = null
        scope.launch {
            try {
                val contentType = context.contentResolver.getType(uri)
                    ?.lowercase()?.takeIf { it in setOf("image/jpeg", "image/png", "image/webp") }
                    ?: throw IllegalArgumentException("Choose a JPEG, PNG, or WebP image.")
                val bytes = context.contentResolver.openInputStream(uri)?.use { input ->
                    readBoundedImage(input, 15 * 1024 * 1024)
                } ?: throw IllegalArgumentException("The selected image could not be opened.")
                val normalized = normalizeDriverPhoto(bytes)
                profile = graph.api.uploadDriverPhoto("image/jpeg", normalized)
                message = "Private driver photo uploaded. Passengers can see it after you are assigned to their ride."
            } catch (cause: Exception) {
                error = cause.message ?: "The driver photo could not be uploaded."
            } finally {
                photoSaving = false
            }
        }
    }

    fun load() {
        loading = true
        error = null
        scope.launch {
            try {
                val saved = graph.api.getDriverDirectoryProfile()
                profile = saved
                visible = saved.visible
                displayName = saved.displayName
                hometown = saved.hometown
                languages = saved.languages.joinToString(", ")
                vehicleMake = saved.vehicle.make
                vehicleModel = saved.vehicle.model
                vehicleColor = saved.vehicle.color
                licensePlate = saved.licensePlate
                drivingStory = saved.drivingStory
            } catch (cause: Exception) {
                error = cause.message ?: "Your public driver profile could not be loaded."
            } finally {
                loading = false
            }
        }
    }
    LaunchedEffect(graph.api) { load() }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Public driver profile", style = MaterialTheme.typography.titleLarge)
        Text(
            "Your listing shows your hometown, languages, vehicle, story, and average rating. Your plate and photo are shared only with the passenger after you are assigned.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (loading && profile == null) LoadingMessage("Loading driver listing…")
        error?.let { ErrorMessage(it, ::load) }
        if (profile != null) {
            OutlinedTextField(
                value = displayName,
                onValueChange = { displayName = it.take(120); message = null; error = null },
                modifier = Modifier.fillMaxWidth(),
                label = { Text("Public display name") },
                supportingText = { Text("${displayName.length} / 120 characters · at least 2 when listed") },
                singleLine = true,
                enabled = !saving,
            )
            OutlinedTextField(
                value = hometown,
                onValueChange = { hometown = it.take(100); message = null; error = null },
                modifier = Modifier.fillMaxWidth(),
                label = { Text("Hometown") },
                supportingText = { Text("City or hometown only; no street address") },
                singleLine = true,
                enabled = !saving,
            )
            OutlinedTextField(
                value = languages,
                onValueChange = { languages = it.take(520); message = null; error = null },
                modifier = Modifier.fillMaxWidth(),
                label = { Text("Languages") },
                supportingText = { Text("Separate languages with commas") },
                singleLine = true,
                enabled = !saving,
            )
            Text("Vehicle shown to assigned passengers", style = MaterialTheme.typography.titleMedium)
            OutlinedTextField(vehicleMake, { vehicleMake = it.take(80); message = null }, Modifier.fillMaxWidth(), label = { Text("Make") }, singleLine = true, enabled = !saving)
            OutlinedTextField(vehicleModel, { vehicleModel = it.take(80); message = null }, Modifier.fillMaxWidth(), label = { Text("Model") }, singleLine = true, enabled = !saving)
            OutlinedTextField(vehicleColor, { vehicleColor = it.take(80); message = null }, Modifier.fillMaxWidth(), label = { Text("Color") }, singleLine = true, enabled = !saving)
            OutlinedTextField(
                value = licensePlate,
                onValueChange = { licensePlate = it.filterNot(Char::isISOControl).take(16).uppercase(); message = null; error = null },
                modifier = Modifier.fillMaxWidth(),
                label = { Text("License plate") },
                supportingText = { Text("Visible only after assignment to a passenger") },
                singleLine = true,
                enabled = !saving,
            )
            OutlinedTextField(
                value = drivingStory,
                onValueChange = { drivingStory = it.take(500); message = null; error = null },
                modifier = Modifier.fillMaxWidth(),
                label = { Text("Why you drive") },
                supportingText = { Text("${drivingStory.length} / 500 · optional") },
                minLines = 3,
                enabled = !saving,
            )
            Text("Driver photo", style = MaterialTheme.typography.titleMedium)
            Text("The photo is stored privately and is available to a passenger only after assignment.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            OutlinedButton(
                onClick = { photoPicker.launch("image/*") },
                enabled = !photoSaving && !saving,
                modifier = Modifier.fillMaxWidth().height(48.dp),
            ) { Text(if (photoSaving) "Uploading private photo…" else if (profile?.photoAvailable == true) "Replace driver photo" else "Add driver photo") }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(
                    checked = visible,
                    onCheckedChange = { visible = it; message = null; error = null },
                )
                Text("Show my name in customer driver search", style = MaterialTheme.typography.bodyMedium)
            }
            if (saving) Text("Saving profile…", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            message?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary) }
            Button(
                onClick = {
                    val trimmed = displayName.trim()
                    if (visible && trimmed.length !in 2..120) {
                        error = "A public display name must be 2–120 characters when your profile is listed."
                    } else {
                        saving = true
                        error = null
                        message = null
                        scope.launch {
                            try {
                                val saved = graph.api.saveDriverDirectoryProfile(
                                    DriverDirectoryProfile(
                                        visible = visible,
                                        displayName = trimmed,
                                        hometown = hometown.trim(),
                                        languages = languages.split(',').map(String::trim).filter(String::isNotEmpty),
                                        vehicle = now.steadlane.app.data.DriverVehicle(vehicleMake, vehicleModel, vehicleColor),
                                        drivingStory = drivingStory,
                                        licensePlate = licensePlate,
                                        photoAvailable = profile?.photoAvailable == true,
                                    ),
                                )
                                profile = saved
                                visible = saved.visible
                                displayName = saved.displayName
                                hometown = saved.hometown
                                languages = saved.languages.joinToString(", ")
                                vehicleMake = saved.vehicle.make
                                vehicleModel = saved.vehicle.model
                                vehicleColor = saved.vehicle.color
                                licensePlate = saved.licensePlate
                                drivingStory = saved.drivingStory
                                message = if (saved.visible) "Your public driver listing is saved." else "Your public driver listing is off."
                            } catch (cause: Exception) {
                                error = cause.message ?: "Your public driver profile could not be saved."
                            } finally {
                                saving = false
                            }
                        }
                    }
                },
                enabled = profile != null && !saving,
                modifier = Modifier.fillMaxWidth().height(48.dp),
            ) { Text(if (saving) "Saving listing…" else "Save public profile") }
            DriverFeedbackPanel(graph)
        }
    }
}

@Composable
private fun DriverFeedbackPanel(graph: AppGraph) {
    if (!graph.config.driverFeedbackEnabled) {
        FeatureClosed("Driver feedback is closed", "Ratings and private comments appear here after their launch gate passes.")
        return
    }
    var feedback by remember { mutableStateOf<now.steadlane.app.data.DriverFeedbackSummary?>(null) }
    var loading by remember { mutableStateOf(true) }
    var loadingMore by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var retryingMore by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    fun refresh() {
        loading = true
        error = null
        retryingMore = false
        scope.launch {
            try {
                feedback = graph.api.getDriverFeedback()
            } catch (cause: Exception) {
                error = cause.message ?: "Driver feedback could not be loaded."
            } finally {
                loading = false
            }
        }
    }

    fun loadMore() {
        val cursor = feedback?.nextCursor ?: return
        if (loading || loadingMore) return
        loadingMore = true
        error = null
        retryingMore = true
        scope.launch {
            try {
                val page = graph.api.getDriverFeedback(cursor)
                val previous = feedback?.feedback.orEmpty()
                feedback = now.steadlane.app.data.DriverFeedbackSummary(
                    (previous + page.feedback).distinctBy { it.bookingId },
                    page.nextCursor,
                )
                retryingMore = false
            } catch (cause: Exception) {
                error = cause.message ?: "Older driver feedback could not be loaded."
            } finally {
                loadingMore = false
            }
        }
    }
    LaunchedEffect(graph.api) { refresh() }
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Divider(color = MaterialTheme.colorScheme.outlineVariant)
        Text(
            "Passenger feedback",
            style = MaterialTheme.typography.titleLarge,
            modifier = Modifier.semantics { heading() },
        )
        Text("Star ratings are public. Written comments are private to you.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        TextButton(onClick = ::refresh, enabled = !loading && !loadingMore, modifier = Modifier.height(48.dp)) { Text(if (loading) "Refreshing…" else "Refresh feedback") }
        if (loading && feedback == null) LoadingMessage("Loading driver feedback…")
        error?.let { ErrorMessage(it) { if (retryingMore) loadMore() else refresh() } }
        val rows = feedback?.feedback.orEmpty()
        if (!loading && error == null && rows.isEmpty()) EmptyMessage("No ratings yet", "Completed passenger rides with a rating will appear here.")
        rows.forEachIndexed { index, row ->
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("${"★".repeat(row.stars)}${"☆".repeat(5 - row.stars)} · ${formatRideTime(row.createdAt)}", style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary)
                row.comment?.let { Text(it, style = MaterialTheme.typography.bodyMedium) }
            }
            if (index != rows.lastIndex) Divider(color = MaterialTheme.colorScheme.outlineVariant)
        }
        if (loadingMore) LoadingMessage("Loading older feedback…")
        if (feedback?.nextCursor != null) {
            OutlinedButton(
                onClick = ::loadMore,
                enabled = !loading && !loadingMore,
                modifier = Modifier.fillMaxWidth().height(48.dp),
            ) { Text(if (loadingMore) "Loading feedback…" else "Load more feedback") }
        }
    }
}

private fun readBoundedImage(input: InputStream, maxBytes: Int): ByteArray {
    val output = ByteArrayOutputStream(minOf(maxBytes, 64 * 1024))
    val buffer = ByteArray(8 * 1024)
    var total = 0
    while (true) {
        val read = input.read(buffer)
        if (read < 0) break
        if (read == 0) continue
        total += read
        require(total <= maxBytes) { "Choose an image smaller than 15 MB." }
        output.write(buffer, 0, read)
    }
    require(total > 0) { "The selected photo is empty." }
    return output.toByteArray()
}

private fun normalizeDriverPhoto(bytes: ByteArray): ByteArray {
    require(bytes.size in 1..(15 * 1024 * 1024)) { "Choose an image smaller than 15 MB." }
    val orientation = runCatching {
        ExifInterface(ByteArrayInputStream(bytes)).getAttributeInt(
            ExifInterface.TAG_ORIENTATION,
            ExifInterface.ORIENTATION_NORMAL,
        )
    }.getOrDefault(ExifInterface.ORIENTATION_NORMAL)
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    require(bounds.outWidth in 1..50_000 && bounds.outHeight in 1..50_000) { "The selected image could not be decoded." }
    val options = BitmapFactory.Options().apply {
        inSampleSize = 1
        while (maxOf(bounds.outWidth / inSampleSize, bounds.outHeight / inSampleSize) > 2_000) inSampleSize *= 2
        inPreferredConfig = Bitmap.Config.ARGB_8888
    }
    val decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
        ?: throw IllegalArgumentException("The selected image could not be decoded.")
    val rotation = when (orientation) {
        ExifInterface.ORIENTATION_ROTATE_90, ExifInterface.ORIENTATION_TRANSPOSE -> 90f
        ExifInterface.ORIENTATION_ROTATE_180, ExifInterface.ORIENTATION_FLIP_VERTICAL -> 180f
        ExifInterface.ORIENTATION_ROTATE_270, ExifInterface.ORIENTATION_TRANSVERSE -> 270f
        else -> 0f
    }
    val mirrored = orientation in setOf(
        ExifInterface.ORIENTATION_FLIP_HORIZONTAL,
        ExifInterface.ORIENTATION_FLIP_VERTICAL,
        ExifInterface.ORIENTATION_TRANSPOSE,
        ExifInterface.ORIENTATION_TRANSVERSE,
    )
    val transform = Matrix().apply {
        if (rotation != 0f) postRotate(rotation)
        if (mirrored) postScale(-1f, 1f)
    }
    val oriented = if (rotation != 0f || mirrored) {
        Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, transform, true)
    } else decoded
    if (oriented !== decoded) decoded.recycle()
    val maxDimension = maxOf(oriented.width, oriented.height)
    val normalized = if (maxDimension > 1_600) {
        val scale = 1_600f / maxDimension
        Bitmap.createScaledBitmap(oriented, (oriented.width * scale).toInt().coerceAtLeast(1), (oriented.height * scale).toInt().coerceAtLeast(1), true)
            .also { if (it !== oriented) oriented.recycle() }
    } else oriented
    try {
        for (quality in listOf(90, 82, 74, 66, 58)) {
            val output = ByteArrayOutputStream()
            normalized.compress(Bitmap.CompressFormat.JPEG, quality, output)
            val result = output.toByteArray()
            if (result.size in 1..(2 * 1024 * 1024)) return result
        }
        throw IllegalArgumentException("The driver photo could not be compressed below 2 MB.")
    } finally {
        normalized.recycle()
    }
}

@Composable
internal fun OwnerRatesEditor(graph: AppGraph) {
    val backdropBlurEnabled = rememberBackdropBlurEnabled()
    var rates by remember { mutableStateOf<RateSchedule?>(null) }
    var baseFare by remember { mutableStateOf("") }
    var perMile by remember { mutableStateOf("") }
    var perMinute by remember { mutableStateOf("") }
    var minimumFare by remember { mutableStateOf("") }
    var bookingFee by remember { mutableStateOf("") }
    var stopFee by remember { mutableStateOf("") }
    var stopWaitPerMinute by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(true) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf<String?>(null) }
    var pendingRates by remember { mutableStateOf<RateSchedule?>(null) }
    val scope = rememberCoroutineScope()

    fun apply(schedule: RateSchedule) {
        rates = schedule
        baseFare = schedule.baseFare.toString()
        perMile = schedule.perMile.toString()
        perMinute = schedule.perMinute.toString()
        minimumFare = schedule.minimumFare.toString()
        bookingFee = schedule.bookingFee.toString()
        stopFee = schedule.stopFeePerStop?.toString().orEmpty()
        stopWaitPerMinute = schedule.stopWaitPerMinute.toString()
    }

    fun load() {
        loading = true
        error = null
        scope.launch {
            try {
                apply(graph.api.getRates())
            } catch (cause: Exception) {
                error = cause.message ?: "Fare rates could not be loaded."
            } finally {
                loading = false
            }
        }
    }
    LaunchedEffect(graph.api) { load() }

    fun number(raw: String): Double? = raw.trim().takeIf(String::isNotEmpty)?.toDoubleOrNull()
        ?.takeIf { it.isFinite() && it >= 0.0 }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Fare rates", style = MaterialTheme.typography.titleLarge)
        Text(
            "Edits change the rates used for new fare estimates. Existing ride quotes keep their saved rate snapshot.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (loading && rates == null) LoadingMessage("Loading current fare rates…")
        error?.let { ErrorMessage(it, ::load) }
        rates?.let { current ->
            if (current.provisional) {
                Text(
                    "The current values are marked provisional. They have not been changed by this screen.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.tertiary,
                )
            }
            RateField("Base fare", baseFare, !saving) { baseFare = it; message = null; error = null }
            RateField("Per mile", perMile, !saving) { perMile = it; message = null; error = null }
            RateField("Per minute driving", perMinute, !saving) { perMinute = it; message = null; error = null }
            RateField("Per minute waiting at a stop", stopWaitPerMinute, !saving) { stopWaitPerMinute = it; message = null; error = null }
            RateField("Minimum fare", minimumFare, !saving) { minimumFare = it; message = null; error = null }
            RateField("Booking fee", bookingFee, !saving) { bookingFee = it; message = null; error = null }
            RateField("Stop fee per stop (blank means unset)", stopFee, !saving) { stopFee = it; message = null; error = null }
            Text("Amounts are in ${current.currency}. Stop-wait rate applies to the driver wait timer during rides.", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            message?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary) }
            val parsedBase = number(baseFare)
            val parsedMile = number(perMile)
            val parsedMinute = number(perMinute)
            val parsedStopWait = number(stopWaitPerMinute)
            val parsedMinimum = number(minimumFare)
            val parsedBookingFee = number(bookingFee)
            val parsedStopFee = if (stopFee.isBlank()) null else number(stopFee)
            val ratesChanged = baseFare != current.baseFare.toString() || perMile != current.perMile.toString() ||
                perMinute != current.perMinute.toString() || stopWaitPerMinute != current.stopWaitPerMinute.toString() ||
                minimumFare != current.minimumFare.toString() || bookingFee != current.bookingFee.toString() ||
                stopFee != current.stopFeePerStop?.toString().orEmpty()
            Button(
                onClick = {
                    if (parsedBase == null || parsedMile == null || parsedMinute == null || parsedStopWait == null || parsedMinimum == null || parsedBookingFee == null || (stopFee.isNotBlank() && parsedStopFee == null)) {
                        error = "Enter finite, non-negative amounts. Leave the stop fee blank only when stop pricing is unset."
                    } else {
                        error = null
                        message = null
                        pendingRates = RateSchedule(
                            currency = current.currency,
                            provisional = current.provisional,
                            baseFare = parsedBase,
                            perMile = parsedMile,
                            perMinute = parsedMinute,
                            minimumFare = parsedMinimum,
                            bookingFee = parsedBookingFee,
                            stopFeePerStop = parsedStopFee,
                            stopWaitPerMinute = parsedStopWait,
                        )
                    }
                },
                enabled = !saving && !loading && ratesChanged,
                modifier = Modifier.fillMaxWidth().height(48.dp),
            ) { Text(if (saving) "Saving rates…" else "Save fare rates") }
        }
    }

    pendingRates?.let { requested ->
        AlertDialog(
            onDismissRequest = { if (!saving) pendingRates = null },
            containerColor = MaterialTheme.colorScheme.surface.copy(
                alpha = if (backdropBlurEnabled) 0.9f else 1f,
            ),
            title = { Text("Save fare rate changes?") },
            text = {
                Column {
                    ApplyDialogBackdropBlur(backdropBlurEnabled)
                    Text("These values will be used for new estimates. Existing ride quotes keep their saved rate snapshot.")
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        if (!saving) {
                            saving = true
                            pendingRates = null
                            scope.launch {
                                try {
                                    val saved = graph.api.saveRates(requested)
                                    apply(saved)
                                    message = "Fare rates saved for new estimates."
                                } catch (cause: Exception) {
                                    error = cause.message ?: "Fare rates could not be saved."
                                } finally {
                                    saving = false
                                }
                            }
                        }
                    },
                    enabled = !saving,
                ) { Text("Confirm save") }
            },
            dismissButton = {
                TextButton(onClick = { pendingRates = null }, enabled = !saving) { Text("Cancel") }
            },
        )
    }
}

@Composable
private fun RateField(label: String, value: String, enabled: Boolean, onValueChange: (String) -> Unit) {
    OutlinedTextField(
        value = value,
        onValueChange = { raw -> onValueChange(raw.filter { it.isDigit() || it == '.' }.take(16)) },
        modifier = Modifier.fillMaxWidth(),
        label = { Text(label) },
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
        singleLine = true,
        enabled = enabled,
    )
}
