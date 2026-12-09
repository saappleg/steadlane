package now.steadlane.app.ui

import android.Manifest
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.TimePickerDialog
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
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
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import java.time.LocalTime
import java.time.Instant
import java.util.Locale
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
import now.steadlane.app.data.AvailabilityWindow
import now.steadlane.app.data.Booking
import now.steadlane.app.data.DriverDirectoryProfile
import now.steadlane.app.data.DriverEarnings
import now.steadlane.app.data.RateSchedule
import now.steadlane.app.R
import now.steadlane.app.ui.components.EmptyMessage
import now.steadlane.app.ui.components.ErrorMessage
import now.steadlane.app.ui.components.FeatureClosed
import now.steadlane.app.ui.components.LoadingMessage
import now.steadlane.app.ui.components.RoutePreview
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
internal fun DriverQueueScreen(graph: AppGraph, onOpenRide: (String) -> Unit) {
    if (!graph.config.bookingRequestsEnabled) {
        ScreenContent(modifier = Modifier.verticalScroll(rememberScrollState())) {
            ScreenHeading("Driver", "Ride requests", "Review available offers and pickup details.")
            FeatureClosed(
                title = "Ride requests are closed",
                detail = "Offers will appear here after the booking launch checks are complete.",
            )
        }
        return
    }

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
    val offersToReview = remember { mutableStateListOf<Booking>() }
    val seenOfferIds = remember { mutableSetOf<String>() }
    var completedInitialLoad by remember { mutableStateOf(false) }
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

    ScreenContent(modifier = Modifier.verticalScroll(rememberScrollState())) {
        ScreenHeading("Driver", "Ride requests", "Review offers, pickup distance, and your next rides.")
        TextButton(onClick = ::refresh, enabled = !refreshInProgress, modifier = Modifier.height(48.dp)) {
            Text(if (refreshInProgress) "Refreshing queue…" else "Refresh queue")
        }
        Text(
            "Queue refreshes while this screen is open. Pickup distance is calculated on this device and is never sent to Steadlane.",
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
        val rows = bookings.orEmpty().filter { it.isOwnRequest == false && it.status !in setOf("completed", "cancelled") }
        if (!loading && error == null && rows.isEmpty()) {
            EmptyMessage("No active rides", "New requests will appear here when they are available to you.")
        }
        rows.forEach { booking ->
            DriverQueueRow(
                graph = graph,
                booking = booking,
                directDistanceMeters = location?.let { directDistanceMeters(it, booking) },
                hasLocationFix = location != null,
                working = workingId == booking.id,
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

    offersToReview.firstOrNull()?.let { offer ->
        AlertDialog(
            onDismissRequest = { offersToReview.removeAt(0) },
            containerColor = MaterialTheme.colorScheme.surface.copy(
                alpha = if (backdropBlurEnabled) 0.9f else 1f,
            ),
            title = { Text("New ride request") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    ApplyDialogBackdropBlur(backdropBlurEnabled)
                    Text("${offer.pickupLabel} → ${offer.destinationLabel}", style = MaterialTheme.typography.titleMedium)
                    Text(formatRideTime(offer.pickupAt), style = MaterialTheme.typography.bodyMedium)
                    location?.let { fix ->
                        directDistanceMeters(fix, offer)?.let { distance ->
                            Text("${formatDistance(distance.toDouble())} · straight-line", style = MaterialTheme.typography.bodyMedium)
                        }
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
private fun DriverQueueRow(
    graph: AppGraph,
    booking: Booking,
    directDistanceMeters: Float?,
    hasLocationFix: Boolean,
    working: Boolean,
    onAction: (String) -> Unit,
    onOpen: () -> Unit,
) {
    val pending = booking.status == "pending" || booking.status == "requested"
    val cardAcceptanceClosed = booking.paymentMethod == "card" && !graph.config.stripePaymentsEnabled
    SolidPanel {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("Gross fare", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(
                    booking.fareTotalCents?.let { formatMoneyCents(it, booking.currency) } ?: "Fare unavailable",
                    style = MaterialTheme.typography.displaySmall,
                    color = if (booking.fareTotalCents == null) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.primary,
                )
            }
            Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("To pickup", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(
                    directDistanceMeters?.let { formatDistance(it.toDouble()) } ?: "—",
                    style = MaterialTheme.typography.titleLarge,
                )
            }
        }
        booking.routeGeometry?.let { geometry ->
            RoutePreview(
                geometry = geometry,
                mapDescription = "Route preview from ${booking.pickupLabel.take(100)} to ${booking.destinationLabel.take(100)}",
                heightDp = 124,
            )
        } ?: Text(
            "Route preview unavailable for this request.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (directDistanceMeters != null) {
            Text("Straight-line distance · not road distance or ETA", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        } else if (booking.routeGeometry == null) {
            Text("Pickup distance is unavailable for this request.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        } else if (hasLocationFix) {
            Text("The location fix is too old. Refresh it to see distance.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }

        Divider(color = MaterialTheme.colorScheme.outlineVariant)
        Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text("Pickup", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(booking.pickupLabel, style = MaterialTheme.typography.titleMedium)
        }
        Divider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.65f))
        Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text("Drop-off", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(booking.destinationLabel, style = MaterialTheme.typography.titleMedium)
        }

        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text("Pickup time", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(formatRideTime(booking.pickupAt), style = MaterialTheme.typography.titleMedium)
            }
            Text(statusLabel(booking.status), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
        }
        Text("${booking.passengerCount} passengers · ${paymentStatusLabel(booking.paymentStatus)}", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        booking.requestedDriverName?.let { Text("Requested driver · $it", style = MaterialTheme.typography.bodyMedium) }
        booking.driverName?.let { Text("Driver · $it", style = MaterialTheme.typography.bodyMedium) }
        when (booking.dispatchStatus) {
            "waiting" -> Text("Waiting for the requested driver.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            "fallback" -> Text("This request is open to other available drivers.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        booking.dispatchMessage?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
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

    fun post(context: Context, booking: Booking) {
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
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val detail = "${booking.pickupLabel} → ${booking.destinationLabel} · ${formatRideTime(booking.pickupAt)}"
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_steadlane)
            .setContentTitle("New ride request")
            .setContentText(detail)
            .setStyle(NotificationCompat.BigTextStyle().bigText("$detail. Open Steadlane to review and respond."))
            .setCategory(NotificationCompat.CATEGORY_EVENT)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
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
    var profile by remember { mutableStateOf<DriverDirectoryProfile?>(null) }
    var visible by remember { mutableStateOf(false) }
    var displayName by remember { mutableStateOf("") }
    var loading by remember { mutableStateOf(true) }
    var saving by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    fun load() {
        loading = true
        error = null
        scope.launch {
            try {
                val saved = graph.api.getDriverDirectoryProfile()
                profile = saved
                visible = saved.visible
                displayName = saved.displayName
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
            "Customers see your display name only when you turn on the public listing. Your email and account name are not shown in driver search.",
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
                                val saved = graph.api.saveDriverDirectoryProfile(visible, trimmed)
                                profile = saved
                                visible = saved.visible
                                displayName = saved.displayName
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
        }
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
            RateField("Per minute", perMinute, !saving) { perMinute = it; message = null; error = null }
            RateField("Minimum fare", minimumFare, !saving) { minimumFare = it; message = null; error = null }
            RateField("Booking fee", bookingFee, !saving) { bookingFee = it; message = null; error = null }
            RateField("Stop fee per stop (blank means unset)", stopFee, !saving) { stopFee = it; message = null; error = null }
            Text("Amounts are in ${current.currency}.", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            message?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary) }
            val parsedBase = number(baseFare)
            val parsedMile = number(perMile)
            val parsedMinute = number(perMinute)
            val parsedMinimum = number(minimumFare)
            val parsedBookingFee = number(bookingFee)
            val parsedStopFee = if (stopFee.isBlank()) null else number(stopFee)
            val ratesChanged = baseFare != current.baseFare.toString() || perMile != current.perMile.toString() ||
                perMinute != current.perMinute.toString() || minimumFare != current.minimumFare.toString() ||
                bookingFee != current.bookingFee.toString() || stopFee != current.stopFeePerStop?.toString().orEmpty()
            Button(
                onClick = {
                    if (parsedBase == null || parsedMile == null || parsedMinute == null || parsedMinimum == null || parsedBookingFee == null || (stopFee.isNotBlank() && parsedStopFee == null)) {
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
