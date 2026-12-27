package now.steadlane.app.ui

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import androidx.activity.compose.BackHandler
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.Image
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Checkbox
import androidx.compose.material3.Divider
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import now.steadlane.app.AppGraph
import now.steadlane.app.data.AdminAccount
import now.steadlane.app.data.AdminAccountCursor
import now.steadlane.app.data.AdminDriverAccessApplication
import now.steadlane.app.data.DriverAccessApplicationCursor
import now.steadlane.app.data.Booking
import now.steadlane.app.data.MyDriverAccessApplication
import now.steadlane.app.data.Profile
import now.steadlane.app.data.DriverDirectoryProfile
import now.steadlane.app.data.PaymentIntentDetails
import now.steadlane.app.data.RideTracking
import now.steadlane.app.data.SupportConversation
import now.steadlane.app.data.SupportConversationMessage
import now.steadlane.app.data.AdminSupportConversationSummary
import now.steadlane.app.data.AdminTipReconciliation
import now.steadlane.app.data.SupportTicket
import now.steadlane.app.location.DriverLocationService
import now.steadlane.app.location.InstalledNavApp
import now.steadlane.app.location.NavigationApps
import now.steadlane.app.location.NavigationTarget
import now.steadlane.app.location.PassengerRideService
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
import java.math.BigDecimal
import java.math.RoundingMode
import java.util.Locale
import java.util.UUID
import java.time.Instant

internal val activeRideStatuses = setOf("assigned", "driver_en_route", "arrived", "in_progress")

@Composable
internal fun RideDetailScreen(
    graph: AppGraph,
    profile: Profile,
    bookingId: String,
    driverMode: Boolean,
    onBack: () -> Unit,
    onBookAgain: ((Booking) -> Unit)? = null,
) {
    val context = LocalContext.current
    val backdropBlurEnabled = rememberBackdropBlurEnabled()
    val lifecycleOwner = LocalLifecycleOwner.current
    val scope = rememberCoroutineScope()
    var booking by remember(bookingId) { mutableStateOf<Booking?>(null) }
    var tracking by remember(bookingId) { mutableStateOf<RideTracking?>(null) }
    var loading by remember(bookingId) { mutableStateOf(true) }
    var error by remember(bookingId) { mutableStateOf<String?>(null) }
    var trackingError by remember(bookingId) { mutableStateOf<String?>(null) }
    var working by rememberSaveable(bookingId) { mutableStateOf(false) }
    var actionError by rememberSaveable(bookingId) { mutableStateOf<String?>(null) }
    var actionMessage by rememberSaveable(bookingId) { mutableStateOf<String?>(null) }
    var sharing by remember(bookingId) { mutableStateOf(DriverLocationService.isSharing(context, bookingId)) }
    var showSupport by rememberSaveable(bookingId) { mutableStateOf(false) }
    val monitoredRide by PassengerRideService.active.collectAsState()
    val notificationEnabled = monitoredRide == bookingId
    var notificationPermissionError by remember(bookingId) { mutableStateOf<String?>(null) }
    var timeIntent by remember(bookingId) { mutableStateOf<PaymentIntentDetails?>(null) }
    var paymentIntent by remember(bookingId) { mutableStateOf<PaymentIntentDetails?>(null) }
    var paymentWorking by rememberSaveable(bookingId) { mutableStateOf(false) }
    var assignedDriverProfile by remember(bookingId) { mutableStateOf<DriverDirectoryProfile?>(null) }
    var assignedDriverPhoto by remember(bookingId) { mutableStateOf<ByteArray?>(null) }
    var assignedDriverProfileError by remember(bookingId) { mutableStateOf<String?>(null) }
    var rideTip by remember(bookingId) { mutableStateOf<now.steadlane.app.data.RideTip?>(null) }
    var tipAmount by rememberSaveable(bookingId) { mutableStateOf("5.00") }
    var tipPaymentIntent by remember(bookingId) { mutableStateOf<PaymentIntentDetails?>(null) }
    var tipBusy by rememberSaveable(bookingId) { mutableStateOf(false) }
    var tipError by rememberSaveable(bookingId) { mutableStateOf<String?>(null) }
    var tipMessage by rememberSaveable(bookingId) { mutableStateOf<String?>(null) }
    var ratingStars by rememberSaveable(bookingId) { mutableStateOf(0) }
    var ratingComment by rememberSaveable(bookingId) { mutableStateOf("") }
    var ratingBusy by rememberSaveable(bookingId) { mutableStateOf(false) }
    var ratingError by rememberSaveable(bookingId) { mutableStateOf<String?>(null) }
    var rideDetailsExpanded by rememberSaveable(bookingId) { mutableStateOf(false) }

    fun refreshRide() {
        loading = true
        error = null
        scope.launch {
            try {
                booking = graph.api.listBookings().firstOrNull { it.id == bookingId }
                    ?: throw IllegalStateException("This ride is not available in your account.")
                sharing = DriverLocationService.isSharing(context, bookingId)
            } catch (cause: Exception) {
                error = cause.message ?: "Ride details could not be loaded."
            } finally {
                loading = false
            }
        }
    }

    LaunchedEffect(bookingId) { refreshRide() }

    val currentBooking = booking
    LaunchedEffect(bookingId, driverMode, currentBooking?.driverId, currentBooking?.status, currentBooking?.isOwnRequest) {
        val ride = currentBooking
        val canViewAssignedProfile = graph.config.driverProfilesEnabled && !driverMode && ride?.isOwnRequest == true && ride.driverId != null && ride.status in activeRideStatuses
        if (canViewAssignedProfile) {
            assignedDriverProfile = null
            assignedDriverPhoto = null
            assignedDriverProfileError = null
            try {
                val driver = graph.api.getAssignedDriverProfile(bookingId)
                assignedDriverProfile = driver
                assignedDriverPhoto = driver.photoUrl?.let { graph.api.loadAssignedDriverPhoto(it) }
            } catch (cause: Exception) {
                assignedDriverProfileError = cause.message ?: "Assigned driver details are temporarily unavailable."
            }
        } else {
            assignedDriverProfile = null
            assignedDriverPhoto = null
            assignedDriverProfileError = null
        }
    }

    LaunchedEffect(bookingId, currentBooking?.status, graph.config.driverTipsEnabled) {
        val ride = currentBooking
        if (ride?.isOwnRequest == true && ride.status == "completed" && graph.config.driverTipsEnabled) {
            runCatching { graph.api.getBookingTip(bookingId) }
                .onSuccess { rideTip = it }
                .onFailure { tipError = it.message ?: "Tip status could not be loaded." }
        } else {
            rideTip = null
        }
    }

    LaunchedEffect(bookingId, currentBooking?.status, currentBooking?.extraTime, lifecycleOwner) {
        if (currentBooking?.extraTime == true && currentBooking.status in setOf("assigned", "driver_en_route", "arrived", "in_progress", "completed")) {
            lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
                while (isActive) {
                    val refreshed = runCatching { graph.api.listBookings().firstOrNull { it.id == bookingId } }.getOrNull()
                    if (refreshed != null) {
                        booking = refreshed
                        if (refreshed.status == "completed") break
                    }
                    delay(10_000)
                }
            }
        }
    }

    val passengerCanTrack = !driverMode && currentBooking?.isOwnRequest == true && currentBooking?.status?.let { it in activeRideStatuses } == true
    val driverCanTrack = driverMode && profile.role == "driver" && currentBooking?.driverId == profile.id &&
        currentBooking?.status?.let { it in setOf("driver_en_route", "arrived", "in_progress") } == true
    val liveTrackActive = passengerCanTrack || driverCanTrack
    LaunchedEffect(bookingId, currentBooking?.status, graph.config.driverTrackingEnabled, liveTrackActive, lifecycleOwner) {
        if (liveTrackActive && graph.config.driverTrackingEnabled) {
            lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
                while (isActive) {
                    try {
                        val latest = graph.api.getTracking(bookingId)
                        tracking = latest
                        if (latest.status != booking?.status) booking = booking?.copy(status = latest.status)
                        trackingError = null
                    } catch (cause: Exception) {
                        trackingError = cause.message ?: "Live ride details are temporarily unavailable."
                    }
                    delay(if (booking?.status in setOf("driver_en_route", "arrived", "in_progress")) 5_000 else 10_000)
                }
            }
        } else {
            tracking = null
            trackingError = null
        }
    }

    if (showSupport) {
        BackHandler { showSupport = false }
        SupportScreen(graph = graph, bookingId = bookingId, onBack = { showSupport = false })
        return
    }

    val isAssignedDriver = driverMode && profile.role == "driver" && currentBooking?.driverId == profile.id
    val lifecycleNext = when (currentBooking?.status) {
        "assigned" -> "driver_en_route"
        "driver_en_route" -> "arrived"
        "arrived" -> "in_progress"
        "in_progress" -> "completed"
        else -> null
    }
    val isOnOtherRide = currentBooking?.status == "assigned" && !currentBooking?.driverOnOtherRideAt.isNullOrBlank()
    var showCancelDialog by remember { mutableStateOf(false) }
    val lifecycleLabel = when (lifecycleNext) {
        "driver_en_route" -> if (isOnOtherRide) "Done with ride — I’m on the way" else "I’m on the way"
        "arrived" -> "Mark arrived"
        "in_progress" -> "Start ride"
        "completed" -> "Complete ride"
        else -> null
    }
    val canShare = isAssignedDriver && currentBooking?.status?.let { it in setOf("driver_en_route", "arrived", "in_progress") } == true

    val permissionLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions(),
    ) { results ->
        val fineGranted = results[Manifest.permission.ACCESS_FINE_LOCATION] == true ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        val notificationsGranted = Build.VERSION.SDK_INT < 33 ||
            results[Manifest.permission.POST_NOTIFICATIONS] == true ||
            ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        if (fineGranted && notificationsGranted && canShare && graph.config.driverTrackingEnabled) {
            runCatching { DriverLocationService.start(context, bookingId) }
                .onSuccess { sharing = true; actionError = null; actionMessage = "Location sharing started for this ride." }
                .onFailure { actionError = it.message ?: "Location sharing could not start." }
        } else {
            actionError = "Precise location and notification permission are required to share your ride location."
        }
    }

    fun enableAlerts() {
        notificationPermissionError = null
        runCatching { PassengerRideService.start(context, bookingId) }
            .onFailure { notificationPermissionError = "Allow notifications in Android settings and try again." }
    }
    val notificationLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) {
            enableAlerts()
        } else {
            notificationPermissionError = "Notifications are off. Allow them in Android settings to see ride updates outside the app."
        }
    }

    ScreenContent(modifier = Modifier.verticalScroll(rememberScrollState())) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Start) {
            TextButton(onClick = onBack, modifier = Modifier.height(48.dp)) { Text("Back") }
        }
        if (loading && currentBooking == null) LoadingMessage("Loading ride details…")
        error?.let { ErrorMessage(it, ::refreshRide) }
        if (currentBooking == null) {
            ScreenHeading("Ride", "Ride details", "Review the status, route, and payment record for this ride.")
        }

        currentBooking?.let { ride ->
            val mapLedActiveRide = ride.status in activeRideStatuses && ride.routeGeometry != null
            actionError?.let { ErrorMessage(it) }
            actionMessage?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary) }
            if (mapLedActiveRide) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text("ACTIVE RIDE", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                        Text(statusLabel(ride.status, ride.driverOnOtherRideAt), style = MaterialTheme.typography.headlineSmall)
                    }
                }
            } else {
                ScreenHeading("Ride", "Ride details", "Review the status, route, and payment record for this ride.")
            }
            if (ride.extraTime && ride.status in setOf("in_progress", "completed")) {
                TravelTimeMeter(ride)
                if (!driverMode && ride.extraFailed && ride.extraPaidAt == null) {
                    Text("Payment failed. Pay the extra time balance to request new rides.", color = MaterialTheme.colorScheme.error)
                }
                if (!driverMode && ride.isOwnRequest == true && ride.status == "completed" &&
                    ride.extraCents >= 50 && ride.extraPaidAt == null && ride.extraRefund == 0 && ride.paymentStatus == "paid") {
                    Button(
                        enabled = !paymentWorking && timeIntent == null,
                        onClick = {
                            paymentWorking = true
                            scope.launch {
                                try {
                                    timeIntent = graph.api.extraTimePayment(ride.id, ride.extraCents)
                                } catch (cause: Exception) {
                                    actionError = cause.message ?: "Refresh this ride to check your balance."
                                    refreshRide()
                                } finally { paymentWorking = false }
                            }
                        },
                    ) { Text("Pay extra time " + formatMoneyCents(ride.extraCents.toLong(), ride.currency)) }
                }
                timeIntent?.let { details ->
                    StripePaymentSheet(details) { outcome ->
                        timeIntent = null
                        when (outcome) {
                            NativePaymentOutcome.Completed -> scope.launch {
                                actionMessage = "Checking your separate payment…"
                                repeat(8) {
                                    delay(1500)
                                    val updated = runCatching { graph.api.listBookings().firstOrNull { it.id == ride.id } }.getOrNull()
                                    if (updated?.extraPaidAt != null) {
                                        booking = updated
                                        actionMessage = "Extra time paid."
                                        return@launch
                                    }
                                }
                                actionMessage = "Awaiting payment confirmation. Refresh before retrying."
                            }
                            NativePaymentOutcome.Cancelled -> actionMessage = "Extra payment canceled."
                            NativePaymentOutcome.Failed -> actionError = "Check your ride before retrying payment."
                        }
                    }
                }
            }
            if (ride.routeGeometry != null) {
                RouteMapPanel(
                    graph = graph,
                    geometry = ride.routeGeometry,
                    stops = ride.stops,
                    driverLocation = tracking?.location?.let { now.steadlane.app.data.MapLocation(it.latitude, it.longitude) },
                    mapDescription = "Map showing the ride route${if (tracking?.location != null) " and the driver's latest shared location" else ""}.",
                    heightDp = responsiveMapHeightDp(maxDp = if (mapLedActiveRide) 400 else 360),
                    overlay = if (liveTrackActive && graph.config.driverTrackingEnabled) {
                        {
                            tracking?.let { liveTracking ->
                                FrostedOverlayPanel(
                                    blurEnabled = backdropBlurEnabled,
                                    modifier = Modifier.align(Alignment.BottomStart).padding(12.dp).widthIn(max = 300.dp),
                                ) {
                                    Text(
                                        liveTracking.driverName?.takeIf(String::isNotBlank)?.let { "Driver · $it" } ?: "Driver assigned",
                                        style = MaterialTheme.typography.titleMedium,
                                    )
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        RideMetricWell(
                                            label = "To pickup",
                                            value = formatDistance(liveTracking.distanceMeters),
                                            modifier = Modifier.weight(1f),
                                        )
                                        RideMetricWell(
                                            label = "Arrival estimate",
                                            value = formatEta(liveTracking.etaSeconds),
                                            modifier = Modifier.weight(1f),
                                        )
                                    }
                                    Text(
                                        liveTracking.location?.let { "Location updated ${formatRideTime(it.recordedAt)}" } ?: "Waiting for the driver to share a location.",
                                        style = MaterialTheme.typography.bodyMedium,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                }
                            }
                        }
                    } else null,
                )
            }
            SolidPanel {
                if (!mapLedActiveRide) {
                    Text(statusLabel(ride.status, ride.driverOnOtherRideAt), style = MaterialTheme.typography.headlineSmall, color = MaterialTheme.colorScheme.primary)
                }
                Text("Pickup", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(
                    ride.pickupLabel,
                    style = MaterialTheme.typography.bodyLarge,
                    maxLines = if (mapLedActiveRide && !rideDetailsExpanded) 2 else Int.MAX_VALUE,
                    overflow = TextOverflow.Ellipsis,
                )
                Text("Destination", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(
                    ride.destinationLabel,
                    style = MaterialTheme.typography.bodyLarge,
                    maxLines = if (mapLedActiveRide && !rideDetailsExpanded) 2 else Int.MAX_VALUE,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(formatRideTime(ride.pickupAt), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text("${ride.passengerCount} passenger${if (ride.passengerCount == 1) "" else "s"}", style = MaterialTheme.typography.bodyMedium)
                if (mapLedActiveRide) {
                    ride.driverName?.let { Text("Driver · $it", style = MaterialTheme.typography.bodyMedium) }
                } else {
                    ride.requestedDriverName?.let { Text("Requested driver · $it", style = MaterialTheme.typography.bodyMedium) }
                    ride.driverName?.let { Text("Driver · $it", style = MaterialTheme.typography.bodyMedium) }
                }
                // Fare, payment and dispatch status stay visible while a ride is
                // active; only secondary details sit behind the details toggle.
                when (ride.dispatchStatus) {
                    "waiting" -> Text("Waiting for your requested driver.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    "fallback" -> Text("The request is being offered to other available drivers.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    "cancelled_no_drivers" -> Text(
                        NO_DRIVER_CANCELLATION_MESSAGE,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.error,
                    )
                }
                if (ride.dispatchStatus != "cancelled_no_drivers") {
                    ride.dispatchMessage?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                }
                Text(
                    ride.fareTotalCents?.let { "Fare record: ${formatMoneyCents(it, ride.currency)}" } ?: "Fare record unavailable",
                    style = MaterialTheme.typography.bodyMedium,
                )
                Text(paymentStatusLabel(ride.paymentStatus), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                if (mapLedActiveRide) {
                    TextButton(
                        onClick = { rideDetailsExpanded = !rideDetailsExpanded },
                        modifier = Modifier.height(48.dp),
                    ) { Text(if (rideDetailsExpanded) "Hide ride details" else "More ride details") }
                    if (rideDetailsExpanded) {
                        ride.requestedDriverName?.let { Text("Requested driver · $it", style = MaterialTheme.typography.bodyMedium) }
                        if (ride.dispatchStatus != "cancelled_no_drivers") {
                            ride.cancellationReason?.let { Text("Cancellation reason · $it", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error) }
                        }
                    }
                } else if (ride.dispatchStatus != "cancelled_no_drivers") {
                    ride.cancellationReason?.let { Text("Cancellation reason · $it", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error) }
                }
            }

            if (!driverMode && ride.isOwnRequest == true && ride.driverId != null && ride.status in activeRideStatuses) {
                assignedDriverProfileError?.let { ErrorMessage(it) }
                assignedDriverProfile?.let { driver ->
                    val photo = remember(assignedDriverPhoto) {
                        assignedDriverPhoto?.let { bytes ->
                            runCatching { BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap() }.getOrNull()
                        }
                    }
                    SolidPanel {
                        Text("Your driver", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                        Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
                            if (photo != null) {
                                Image(
                                    bitmap = photo,
                                    contentDescription = "Assigned driver photo",
                                    contentScale = ContentScale.Crop,
                                    modifier = Modifier.size(84.dp).clip(CircleShape),
                                )
                            } else {
                                androidx.compose.material3.Surface(
                                    modifier = Modifier.size(84.dp),
                                    shape = CircleShape,
                                    color = MaterialTheme.colorScheme.primaryContainer,
                                ) {
                                    androidx.compose.foundation.layout.Box(contentAlignment = Alignment.Center) {
                                        Text(driver.displayName.firstOrNull()?.uppercaseChar()?.toString() ?: "D", style = MaterialTheme.typography.headlineMedium)
                                    }
                                }
                            }
                            Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                Text(
                                    driver.displayName,
                                    style = MaterialTheme.typography.headlineSmall,
                                    modifier = Modifier.semantics { heading() },
                                )
                                Text("From ${driver.hometown}", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                        Surface(
                            modifier = Modifier.fillMaxWidth(),
                            color = MaterialTheme.colorScheme.surfaceVariant,
                            contentColor = MaterialTheme.colorScheme.onSurface,
                            shape = MaterialTheme.shapes.small,
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text("PICKUP VEHICLE", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    Text("${driver.vehicle.color} ${driver.vehicle.make} ${driver.vehicle.model}", style = MaterialTheme.typography.titleMedium)
                                }
                                Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text("PLATE", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    Text(driver.licensePlate, style = MaterialTheme.typography.titleLarge)
                                }
                            }
                        }
                        if (driver.languages.isNotEmpty()) Text("Languages · ${driver.languages.joinToString()}", style = MaterialTheme.typography.bodyMedium)
                        if (driver.drivingStory.isNotBlank()) Text(driver.drivingStory, style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }

            if (
                graph.config.stripePaymentsEnabled && ride.paymentMethod == "card" &&
                ride.status in setOf("pending", "requested") &&
                ride.paymentStatus in setOf("authorization_pending", "authorization_failed", "authorization_expired")
            ) {
                Button(
                    onClick = {
                        paymentWorking = true
                        actionError = null
                        scope.launch {
                            try {
                                paymentIntent = graph.api.createBookingPaymentIntent(ride.id)
                            } catch (cause: Exception) {
                                actionError = cause.message ?: "Card authorization could not be prepared. Refresh the ride and try again."
                            } finally {
                                paymentWorking = false
                            }
                        }
                    },
                    enabled = !paymentWorking && paymentIntent == null,
                    modifier = Modifier.fillMaxWidth().height(52.dp),
                ) { Text(if (paymentWorking) "Preparing secure authorization…" else "Continue card authorization") }
            }

            paymentIntent?.let { details ->
                StripePaymentSheet(details) { result ->
                    paymentIntent = null
                    when (result) {
                        NativePaymentOutcome.Completed -> scope.launch {
                            var authorized = false
                            var attempts = 0
                            while (attempts < 15 && !authorized) {
                                attempts += 1
                                val refreshed = runCatching { graph.api.listBookings() }.getOrNull()
                                val updated = refreshed?.firstOrNull { it.id == ride.id }
                                if (updated?.paymentStatus == "authorized") {
                                    booking = updated
                                    authorized = true
                                    break
                                }
                                if (!authorized) delay(2_000)
                            }
                            if (authorized) {
                                actionMessage = "Card authorization confirmed. The request can now be offered to drivers."
                                refreshRide()
                            } else {
                                actionError = "Stripe completed the card authorization. Steadlane is waiting for its signed confirmation; refresh before retrying."
                                refreshRide()
                            }
                        }
                        NativePaymentOutcome.Cancelled -> actionMessage = "Card authorization was canceled. The ride remains unavailable to drivers until payment is confirmed."
                        NativePaymentOutcome.Failed -> actionError = "Card authorization could not be confirmed. Refresh the ride and retry safely."
                    }
                }
            }

            if (isAssignedDriver) {
                var navDialogTarget by remember { mutableStateOf<NavigationTarget?>(null) }
                var navApps by remember { mutableStateOf<List<InstalledNavApp>>(emptyList()) }
                var rememberNavChoice by remember { mutableStateOf(false) }

                val navTarget = when (ride.status) {
                    "assigned", "accepted", "driver_en_route" -> {
                        val stop = ride.routeGeometry?.points?.firstOrNull()
                        NavigationTarget(
                            label = ride.pickupLabel,
                            latitude = stop?.latitude,
                            longitude = stop?.longitude,
                            isPickup = true,
                        )
                    }
                    "arrived", "in_progress" -> {
                        val stop = ride.routeGeometry?.points?.lastOrNull()
                        NavigationTarget(
                            label = ride.destinationLabel,
                            latitude = stop?.latitude,
                            longitude = stop?.longitude,
                            isPickup = false,
                            waypoints = ride.stops.map { "${it.latitude},${it.longitude}" },
                        )
                    }
                    else -> null
                }

                if (navTarget != null) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            onClick = {
                                val installed = NavigationApps.installedApps(context)
                                val preferred = NavigationApps.getPreferredPackage(context)
                                val matchingPreferred = installed.firstOrNull { it.packageName == preferred }
                                when {
                                    preferred == NavigationApps.GOOGLE_MAPS_PACKAGE -> {
                                        if (!NavigationApps.launch(context, navTarget, preferred)) actionError = "Could not open Google Maps."
                                    }
                                    matchingPreferred != null -> {
                                        if (!NavigationApps.launch(context, navTarget, matchingPreferred.packageName)) {
                                            actionError = "Could not open ${matchingPreferred.label}."
                                        }
                                    }
                                    installed.size == 1 -> {
                                        if (!NavigationApps.launch(context, navTarget, installed[0].packageName)) {
                                            actionError = "Could not open ${installed[0].label}."
                                        }
                                    }
                                    installed.isNotEmpty() -> {
                                        navApps = installed
                                        rememberNavChoice = false
                                        navDialogTarget = navTarget
                                    }
                                    else -> {
                                        if (!NavigationApps.launch(context, navTarget, null)) {
                                            actionError = "No compatible navigation app was found on this phone."
                                        }
                                    }
                                }
                            },
                            modifier = Modifier.weight(1f).height(48.dp),
                        ) { Text(if (navTarget.isPickup) "Navigate to pickup" else "Navigate to drop-off") }
                        if (NavigationApps.getPreferredPackage(context) != null) {
                            TextButton(
                                onClick = {
                                    val installed = NavigationApps.installedApps(context)
                                    if (installed.isNotEmpty()) {
                                        navApps = installed
                                        rememberNavChoice = true
                                        navDialogTarget = navTarget
                                    } else {
                                        actionError = "No compatible navigation app was found on this phone."
                                    }
                                },
                                modifier = Modifier.height(48.dp),
                            ) { Text("App") }
                        }
                    }
                }

                navDialogTarget?.let { target ->
                    AlertDialog(
                        onDismissRequest = { navDialogTarget = null },
                        title = { Text("Choose navigation app") },
                        text = {
                            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                navApps.forEach { app ->
                                    TextButton(
                                        onClick = {
                                            if (rememberNavChoice) {
                                                NavigationApps.setPreferredPackage(context, app.packageName)
                                            }
                                            navDialogTarget = null
                                            if (!NavigationApps.launch(context, target, app.packageName)) {
                                                actionError = "Could not open ${app.label}."
                                            }
                                        },
                                        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                                    ) {
                                        Text(app.label, modifier = Modifier.fillMaxWidth(), style = MaterialTheme.typography.titleMedium)
                                    }
                                }
                                Row(
                                    Modifier.fillMaxWidth()
                                        .toggleable(value = rememberNavChoice, role = Role.Checkbox, onValueChange = { rememberNavChoice = it })
                                        .padding(top = 8.dp),
                                    verticalAlignment = Alignment.CenterVertically,
                                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                                ) {
                                    Checkbox(checked = rememberNavChoice, onCheckedChange = null)
                                    Text("Remember my choice", style = MaterialTheme.typography.bodyMedium)
                                }
                            }
                        },
                        confirmButton = {
                            TextButton(onClick = { navDialogTarget = null }) { Text("Cancel") }
                        },
                    )
                }

                if (graph.config.rideLifecycleEnabled && lifecycleNext != null) {
                    Button(
                        onClick = {
                            working = true
                            actionError = null
                            actionMessage = null
                            scope.launch {
                                try {
                                    var locationClearFailed = false
                                    if (lifecycleNext == "completed" && sharing) {
                                        locationClearFailed = !DriverLocationService.stopWithClear(context, graph.api, ride.id)
                                        sharing = false
                                    }
                                    val updated = graph.api.updateLifecycle(ride.id, lifecycleNext)
                                    booking = updated
                                    if (updated.status in setOf("completed", "cancelled")) {
                                        DriverLocationService.stopLocal(context)
                                        sharing = false
                                        if (notificationEnabled) PassengerRideService.stop(context)
                                    }
                                    if (locationClearFailed) {
                                        actionError = "Ride status updated. The service could not confirm clearing the last location before completion; refresh the ride and ask the passenger to refresh too."
                                    } else {
                                        actionMessage = "Ride status updated."
                                    }
                                } catch (cause: Exception) {
                                    actionError = cause.message ?: "Ride status could not be updated."
                                } finally {
                                    working = false
                                }
                            }
                        },
                        enabled = !working,
                        modifier = Modifier.fillMaxWidth().height(52.dp),
                    ) { Text(if (working) "Updating ride…" else lifecycleLabel ?: "Update ride") }
                    if (ride.status == "assigned") {
                        if (ride.driverOnOtherRideAt.isNullOrBlank()) {
                            OutlinedButton(
                                onClick = {
                                    working = true
                                    actionError = null
                                    actionMessage = null
                                    scope.launch {
                                        try {
                                            booking = graph.api.setDriverOnOtherRide(ride.id, true)
                                            actionMessage = "Customer notified that you are currently on another ride."
                                        } catch (cause: Exception) {
                                            actionError = cause.message ?: "Ride status could not be updated."
                                        } finally {
                                            working = false
                                        }
                                    }
                                },
                                enabled = !working,
                                modifier = Modifier.fillMaxWidth().height(48.dp),
                            ) { Text("Currently on a ride") }
                        } else {
                            Text(
                                "Marked as currently on another ride. The customer was notified and can cancel for free until you tap that you’re on the way.",
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                } else if (!graph.config.rideLifecycleEnabled && ride.status in activeRideStatuses) {
                    FeatureClosed("Ride updates are closed", "Driver status changes stay disabled until the lifecycle launch gate passes.")
                }

                if (!graph.config.driverTrackingEnabled && ride.status in activeRideStatuses) {
                    FeatureClosed("Location sharing is closed", "Driver location sharing stays disabled until its launch gate passes.")
                } else if (canShare) {
                    if (sharing) {
                        Text("Your location is being shared with this ride’s passenger.", style = MaterialTheme.typography.bodyMedium)
                        OutlinedButton(
                            onClick = {
                                scope.launch {
                                    val cleared = DriverLocationService.stopWithClear(context, graph.api, bookingId)
                                    sharing = false
                                    actionMessage = if (cleared) "Location sharing stopped and the last point was cleared." else null
                                    actionError = if (cleared) null else "Location sharing stopped on this device, but Steadlane could not confirm that the last location was cleared. Reconnect and try clearing it again."
                                }
                            },
                            modifier = Modifier.fillMaxWidth().height(48.dp),
                        ) { Text("Stop sharing and clear location") }
                    } else {
                        Text(
                            "Location is shared only for this active ride. You can stop and clear it at any time.",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Button(
                            onClick = {
                                val permissions = buildList {
                                    add(Manifest.permission.ACCESS_COARSE_LOCATION)
                                    add(Manifest.permission.ACCESS_FINE_LOCATION)
                                    if (Build.VERSION.SDK_INT >= 33) add(Manifest.permission.POST_NOTIFICATIONS)
                                }
                                val missing = permissions.filter {
                                    ContextCompat.checkSelfPermission(context, it) != PackageManager.PERMISSION_GRANTED
                                }
                                if (missing.isEmpty()) {
                                    runCatching { DriverLocationService.start(context, bookingId) }
                                        .onSuccess { sharing = true; actionError = null; actionMessage = "Location sharing started for this ride." }
                                        .onFailure { actionError = it.message ?: "Location sharing could not start." }
                                } else {
                                    permissionLauncher.launch(missing.toTypedArray())
                                }
                            },
                            modifier = Modifier.fillMaxWidth().height(52.dp),
                        ) { Text("Start location sharing") }
                    }
                }

                val isPassengerOwnRide = !driverMode && ride.isOwnRequest == true
                ride.pickupDistanceMiles?.let { miles ->
                    val estCents = Math.round(miles * ride.pickupRatePerMile * 100.0).toLong().coerceIn(0L, 100_000L)
                    val shownCents = if (ride.status == "completed") ride.pickupFeeCents.toLong() else estCents
                    val approved = !ride.pickupFeeApprovedAt.isNullOrBlank()
                    val label = when {
                        ride.status == "completed" -> "Pickup distance fee"
                        approved -> "Pickup distance fee (approved)"
                        else -> "Pickup distance fee (approval required)"
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(label, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text("${"%.2f".format(miles)} mi · ${formatMoneyCents(shownCents, ride.currency)}", style = MaterialTheme.typography.bodyMedium)
                    }
                    if (miles > 0.0 && !approved && ride.status in setOf("assigned", "driver_en_route", "arrived")) {
                        if (isPassengerOwnRide) {
                            Button(
                                onClick = {
                                    working = true
                                    actionError = null
                                    actionMessage = null
                                    scope.launch {
                                        try {
                                            booking = graph.api.approvePickupFee(ride.id)
                                            actionMessage = "Pickup distance fee approved."
                                        } catch (cause: Exception) {
                                            actionError = cause.message ?: "Pickup fee could not be approved."
                                        } finally {
                                            working = false
                                        }
                                    }
                                },
                                enabled = !working,
                                modifier = Modifier.fillMaxWidth().height(48.dp),
                            ) { Text("Approve pickup fee (${formatMoneyCents(estCents, ride.currency)})") }
                        } else if (isAssignedDriver) {
                            Text(
                                "Waiting for passenger to approve the pickup distance fee before starting the ride.",
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                }
                val isAcceptedPaid = ride.paymentStatus == "paid" && ride.status in setOf("assigned", "driver_en_route", "arrived", "in_progress") && (ride.fareTotalCents ?: 0L) > 0L
                val canCancelPending = isPassengerOwnRide && ride.status == "pending"
                val canCancelAccepted = (isPassengerOwnRide || isAssignedDriver) && isAcceptedPaid
                if (canCancelPending || canCancelAccepted) {
                    val fareCents = ride.fareTotalCents ?: 0L
                    val feeCents = if (isAssignedDriver || ride.status == "assigned" || ride.status == "pending") {
                        0L
                    } else if (ride.status == "driver_en_route") {
                        fareCents / 2L
                    } else {
                        fareCents
                    }
                    val refundCents = fareCents - feeCents
                    val cancelButtonLabel = if (isAssignedDriver) "Cancel and refund passenger" else "Cancel ride"
                    val cancelMessage = when {
                        canCancelPending -> "Cancel this ride request?"
                        isAssignedDriver -> "Cancel this ride and refund the passenger ${formatMoneyCents(refundCents, ride.currency)}?"
                        feeCents == 0L && !ride.driverOnOtherRideAt.isNullOrBlank() ->
                            "Your driver is currently finishing another ride. Cancel for free? Your refund will be ${formatMoneyCents(refundCents, ride.currency)}."
                        feeCents == 0L ->
                            "Cancel for free? Your refund will be ${formatMoneyCents(refundCents, ride.currency)}."
                        refundCents > 0L ->
                            "Your driver has left for pickup. Cancel for a 50% fee of ${formatMoneyCents(feeCents, ride.currency)}? Your refund will be ${formatMoneyCents(refundCents, ride.currency)}."
                        else ->
                            "Your driver has already arrived. Cancelling now charges the full fare (${formatMoneyCents(feeCents, ride.currency)}) with no refund. Cancel anyway?"
                    }
                    OutlinedButton(
                        onClick = { showCancelDialog = true },
                        enabled = !working,
                        modifier = Modifier.fillMaxWidth().height(48.dp),
                    ) { Text(cancelButtonLabel) }
                    if (showCancelDialog) {
                        AlertDialog(
                            onDismissRequest = { if (!working) showCancelDialog = false },
                            title = { Text(if (isAssignedDriver) "Cancel ride?" else "Cancel this ride?") },
                            text = { Text(cancelMessage) },
                            confirmButton = {
                                TextButton(
                                    onClick = {
                                        working = true
                                        actionError = null
                                        actionMessage = null
                                        scope.launch {
                                            try {
                                                val updated = if (canCancelAccepted) {
                                                    graph.api.cancelBooking(ride.id, ride.status, feeCents.toInt())
                                                } else {
                                                    graph.api.cancelBooking(ride.id)
                                                }
                                                if (sharing) {
                                                    DriverLocationService.stopLocal(context)
                                                    sharing = false
                                                }
                                                if (notificationEnabled) PassengerRideService.stop(context)
                                                booking = updated
                                                showCancelDialog = false
                                                actionMessage = when {
                                                    canCancelPending -> "Ride request cancelled."
                                                    refundCents > 0L -> "Ride cancelled. Refund requested. Your bank may take time to post it."
                                                    else -> "Ride cancelled. Full fare charged because the driver had already arrived."
                                                }
                                            } catch (cause: Exception) {
                                                actionError = cause.message ?: "Ride could not be cancelled. Refresh and try again."
                                                showCancelDialog = false
                                            } finally {
                                                working = false
                                            }
                                        }
                                    },
                                    enabled = !working,
                                ) { Text("Confirm cancel") }
                            },
                            dismissButton = {
                                TextButton(
                                    onClick = { showCancelDialog = false },
                                    enabled = !working,
                                ) { Text("Keep ride") }
                            },
                        )
                    }
                }
            }

            if (passengerCanTrack) {
                if (!graph.config.driverTrackingEnabled) {
                    FeatureClosed("Live tracking is closed", "Live driver location and arrival estimates stay unavailable until the tracking launch gate passes.")
                } else {
                    Text(
                        "Live ride updates",
                        style = MaterialTheme.typography.headlineSmall,
                        modifier = Modifier.semantics { heading() },
                    )
                    Text("Updates refresh while this ride is open. Location appears only when the driver shares it.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    if (trackingError != null) ErrorMessage(trackingError!!)
                    val liveTracking = tracking
                    if (liveTracking != null && ride.routeGeometry == null) {
                        FrostedOverlayPanel(blurEnabled = backdropBlurEnabled) {
                            Text(liveTracking.driverName?.takeIf(String::isNotBlank)?.let { "Driver · $it" } ?: "Driver assigned", style = MaterialTheme.typography.titleMedium)
                            Text(formatDistance(liveTracking.distanceMeters), style = MaterialTheme.typography.headlineSmall)
                            Text(formatEta(liveTracking.etaSeconds), style = MaterialTheme.typography.bodyLarge)
                            Text(
                                liveTracking.location?.let { "Last location update ${formatRideTime(it.recordedAt)}" } ?: "Waiting for the driver to share a location.",
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            if (liveTracking.etaUpdatedAt != null) Text("Arrival estimate updated ${formatRideTime(liveTracking.etaUpdatedAt)}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    } else if (liveTracking == null && trackingError == null) {
                        LoadingMessage("Loading live ride updates…")
                    }
                    if (ride.status in activeRideStatuses) {
                        notificationPermissionError?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }
                        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                            OutlinedButton(
                                onClick = { notificationLauncher.launch(Manifest.permission.POST_NOTIFICATIONS) },
                                modifier = Modifier.fillMaxWidth().height(48.dp),
                            ) { Text("Allow ride notifications") }
                        } else if (notificationEnabled) {
                            OutlinedButton(
                                onClick = { PassengerRideService.stop(context) },
                                modifier = Modifier.fillMaxWidth().height(48.dp),
                            ) { Text("Turn off ride notification") }
                        } else {
                            OutlinedButton(
                                onClick = {
                                    enableAlerts()
                                },
                                modifier = Modifier.fillMaxWidth().height(48.dp),
                            ) { Text("Notify me with live updates") }
                        }
                    Text("Get alerts when your driver leaves, arrives, starts the trip, and completes your ride—including with the screen locked.", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
            if (tracking?.activity?.isNotEmpty() == true) {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(
                                "Ride activity",
                                style = MaterialTheme.typography.titleLarge,
                                modifier = Modifier.semantics { heading() },
                            )
                            tracking?.activity.orEmpty().forEachIndexed { index, activity ->
                                Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                    Text(statusLabel(activity.status), style = MaterialTheme.typography.titleMedium)
                                    Text(formatRideTime(activity.createdAt), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                if (index != tracking?.activity?.lastIndex) Divider(color = MaterialTheme.colorScheme.outlineVariant)
                            }
                        }
                    }
                }
            }

            if (isAssignedDriver && ride.status in setOf("arrived", "in_progress", "completed")) {
                DriverWaitTimerPanel(
                    graph = graph,
                    ride = ride,
                    onUpdated = { state ->
                        booking = ride.copy(
                            waitStartedAt = state.waitStartedAt,
                            waitSeconds = state.waitSeconds,
                            waitRatePerMinute = state.waitRatePerMinute,
                            waitFeeCents = state.waitFeeCents,
                        )
                    },
                )
            } else if (!isAssignedDriver && (ride.waitSeconds > 0 || ride.waitStartedAt != null)) {
                PassengerWaitSummaryPanel(ride)
            }

            if (graph.config.supportTicketsEnabled) {
                TextButton(onClick = { showSupport = true }, modifier = Modifier.height(48.dp)) { Text("Contact ride support") }
            }
            val bookAgainEligible = !driverMode && ride.isOwnRequest == true && onBookAgain != null &&
                ride.status in setOf("completed", "cancelled", "declined") &&
                ride.pickupLabel.isNotBlank() && ride.destinationLabel.isNotBlank()
            if (bookAgainEligible) {
                if (ride.stops.isEmpty()) {
                    Button(
                        onClick = { onBookAgain(ride) },
                        modifier = Modifier.fillMaxWidth().height(52.dp),
                    ) { Text("Book again") }
                } else {
                    OutlinedButton(
                        onClick = {},
                        enabled = false,
                        modifier = Modifier.fillMaxWidth().height(52.dp),
                    ) { Text("Book again") }
                    Text(
                        BOOK_AGAIN_STOPS_REASON,
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            if (!driverMode && ride.isOwnRequest == true) {
                RideCompletionActions(graph, ride) { updated -> booking = updated }
            }
            TextButton(onClick = ::refreshRide, enabled = !loading, modifier = Modifier.height(48.dp)) { Text("Refresh ride details") }
        }
    }
}

@Composable
private fun DriverWaitTimerPanel(
    graph: AppGraph,
    ride: Booking,
    onUpdated: (now.steadlane.app.data.WaitTimerState) -> Unit,
) {
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf<String?>(null) }
    var showAdjust by remember { mutableStateOf(false) }
    var adjustSeconds by remember { mutableStateOf(ride.waitSeconds) }
    var tick by remember { mutableStateOf(System.currentTimeMillis()) }

    val running = !ride.waitStartedAt.isNullOrBlank()
    val startedMs = remember(ride.waitStartedAt) {
        ride.waitStartedAt?.let { runCatching { java.time.Instant.parse(it).toEpochMilli() }.getOrNull() }
    }
    LaunchedEffect(running, startedMs) {
        while (running && startedMs != null) {
            tick = System.currentTimeMillis()
            delay(1_000)
        }
    }
    val liveElapsed = if (running && startedMs != null) {
        ((tick - startedMs) / 1000L).coerceAtLeast(0L).toInt()
    } else {
        0
    }
    val totalSeconds = (ride.waitSeconds + liveElapsed).coerceIn(0, 86_400)
    val ratePerMinute = ride.waitRatePerMinute ?: 0.30
    val liveFeeCents = kotlin.math.round((totalSeconds / 60.0) * ratePerMinute * 100.0).toInt().coerceIn(0, 100_000)

    fun runAction(action: String, seconds: Int? = null) {
        busy = true
        error = null
        message = null
        scope.launch {
            try {
                val state = graph.api.updateWaitTimer(ride.id, action, seconds)
                onUpdated(state)
                message = when (action) {
                    "start" -> "Wait timer started."
                    "stop" -> "Wait timer paused."
                    else -> "Wait time updated."
                }
            } catch (cause: Exception) {
                error = cause.message ?: "Wait timer could not be updated."
            } finally {
                busy = false
            }
        }
    }

    SolidPanel {
        Text("Stop wait timer", style = MaterialTheme.typography.titleLarge)
        Text(
            "${formatWaitClock(totalSeconds)} · ${formatMoneyCents(liveFeeCents.toLong(), ride.currency)} (${formatMoneyCents(kotlin.math.round(ratePerMinute * 100.0).toLong(), ride.currency)}/min)",
            style = MaterialTheme.typography.headlineSmall,
        )
        Text(
            "Tracks waiting time at a stop. Upfront card capture covers the quoted fare only; recorded wait adjustments are tracked on this ride and are not silently charged off-session.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        error?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }
        message?.let { Text(it, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodyMedium) }
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            if (ride.status in setOf("arrived", "in_progress")) {
                Button(
                    onClick = { runAction(if (running) "stop" else "start") },
                    enabled = !busy,
                    modifier = Modifier.weight(1f).height(48.dp),
                ) { Text(if (running) "Pause timer" else "Start wait timer") }
            }
            OutlinedButton(
                onClick = {
                    adjustSeconds = totalSeconds
                    showAdjust = true
                },
                enabled = !busy,
                modifier = Modifier.weight(1f).height(48.dp),
            ) { Text("Adjust time") }
        }
    }

    if (showAdjust) {
        val previewFeeCents = kotlin.math.round((adjustSeconds / 60.0) * ratePerMinute * 100.0).toInt().coerceIn(0, 100_000)
        AlertDialog(
            onDismissRequest = { if (!busy) showAdjust = false },
            title = { Text("Adjust stop wait time") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(
                        "${formatWaitClock(adjustSeconds)} · ${formatMoneyCents(previewFeeCents.toLong(), ride.currency)}",
                        style = MaterialTheme.typography.headlineSmall,
                    )
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = { adjustSeconds = (adjustSeconds - 60).coerceAtLeast(0) }, modifier = Modifier.weight(1f)) { Text("-1 min") }
                        OutlinedButton(onClick = { adjustSeconds = (adjustSeconds + 60).coerceAtMost(86_400) }, modifier = Modifier.weight(1f)) { Text("+1 min") }
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = { adjustSeconds = (adjustSeconds - 15).coerceAtLeast(0) }, modifier = Modifier.weight(1f)) { Text("-15 sec") }
                        OutlinedButton(onClick = { adjustSeconds = (adjustSeconds + 15).coerceAtMost(86_400) }, modifier = Modifier.weight(1f)) { Text("+15 sec") }
                    }
                    TextButton(onClick = { adjustSeconds = 0 }) { Text("Reset to 0:00") }
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        showAdjust = false
                        runAction("adjust", adjustSeconds)
                    },
                    enabled = !busy,
                ) { Text("Save") }
            },
            dismissButton = {
                TextButton(onClick = { showAdjust = false }, enabled = !busy) { Text("Cancel") }
            },
        )
    }
}

@Composable
private fun PassengerWaitSummaryPanel(ride: Booking) {
    val rate = ride.waitRatePerMinute ?: 0.30
    SolidPanel {
        Text("Stop wait time", style = MaterialTheme.typography.titleMedium)
        Text(
            "${formatWaitClock(ride.waitSeconds)} · ${formatMoneyCents(ride.waitFeeCents.toLong(), ride.currency)} (${formatMoneyCents(kotlin.math.round(rate * 100.0).toLong(), ride.currency)}/min)",
            style = MaterialTheme.typography.titleLarge,
        )
        Text(
            if (!ride.waitStartedAt.isNullOrBlank()) "Your driver’s stop wait timer is currently running."
            else "Recorded stop wait time for this ride. Upfront card capture covers the quoted fare only.",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

private fun formatWaitClock(totalSeconds: Int): String {
    val safe = totalSeconds.coerceAtLeast(0)
    val mins = safe / 60
    val secs = safe % 60
    return "%d:%02d".format(mins, secs)
}

@Composable
private fun RideCompletionActions(
    graph: AppGraph,
    ride: Booking,
    onUpdated: (Booking) -> Unit,
) {
    if (ride.status != "completed") return

    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var selectedStars by rememberSaveable(ride.id) { mutableStateOf(ride.myRatingStars ?: 0) }
    var comment by rememberSaveable(ride.id) { mutableStateOf("") }
    var ratingBusy by rememberSaveable(ride.id) { mutableStateOf(false) }
    var ratingError by rememberSaveable(ride.id) { mutableStateOf<String?>(null) }
    var ratingMessage by rememberSaveable(ride.id) { mutableStateOf<String?>(null) }
    var tip by remember(ride.id) { mutableStateOf<now.steadlane.app.data.RideTip?>(null) }
    var tipAmount by rememberSaveable(ride.id) { mutableStateOf("5.00") }
    var tipPayment by remember(ride.id) { mutableStateOf<PaymentIntentDetails?>(null) }
    var tipBusy by rememberSaveable(ride.id) { mutableStateOf(false) }
    var tipError by rememberSaveable(ride.id) { mutableStateOf<String?>(null) }
    var tipMessage by rememberSaveable(ride.id) { mutableStateOf<String?>(null) }

    fun refreshTipStatus() {
        if (tipBusy) return
        tipBusy = true
        tipError = null
        scope.launch {
            try {
                tip = graph.api.getBookingTip(ride.id)
            } catch (cause: Exception) {
                tipError = cause.message ?: "Tip status could not be loaded."
            } finally {
                tipBusy = false
            }
        }
    }

    LaunchedEffect(ride.id, graph.config.driverTipsEnabled, graph.config.stripePaymentsEnabled) {
        if (graph.config.driverTipsEnabled && graph.config.stripePaymentsEnabled) {
            tipBusy = true
            runCatching { graph.api.getBookingTip(ride.id) }
                .onSuccess { tip = it }
                .onFailure { tipError = it.message ?: "Tip status could not be loaded." }
            tipBusy = false
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        SolidPanel {
            Text("Ride receipt", style = MaterialTheme.typography.titleLarge)
            Text(
                "${ride.pickupLabel} → ${ride.destinationLabel}",
                style = MaterialTheme.typography.bodyMedium,
            )
            ride.fareTotalCents?.let { total ->
                Text("Fare total: ${formatMoneyCents(total, ride.currency)}", style = MaterialTheme.typography.titleMedium)
            }
            if (ride.waitSeconds > 0) {
                Text(
                    "Recorded stop wait: ${formatWaitClock(ride.waitSeconds)} (${formatMoneyCents(ride.waitFeeCents.toLong(), ride.currency)})",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Text(
                "Payment status: ${ride.paymentStatus?.replace('_', ' ') ?: "Unavailable"}",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            OutlinedButton(
                onClick = {
                    val receiptText = buildList {
                        add("Steadlane Ride Receipt")
                        add("Ride ID: ${ride.id}")
                        ride.pickupAt?.let { add("Date: ${formatRideTime(it)}") }
                        add("From: ${ride.pickupLabel}")
                        add("To: ${ride.destinationLabel}")
                        add("Passengers: ${ride.passengerCount}")
                        ride.driverName?.takeIf(String::isNotBlank)?.let { add("Driver: $it") }
                        ride.fareTotalCents?.let { add("Fare total: ${formatMoneyCents(it, ride.currency)}") }
                        if (ride.waitSeconds > 0) {
                            add("Recorded stop wait: ${formatWaitClock(ride.waitSeconds)} (${formatMoneyCents(ride.waitFeeCents.toLong(), ride.currency)})")
                        }
                        add("Payment status: ${ride.paymentStatus?.replace('_', ' ') ?: "Unavailable"}")
                    }.joinToString("\n")
                    val sendIntent = Intent(Intent.ACTION_SEND).apply {
                        type = "text/plain"
                        putExtra(Intent.EXTRA_SUBJECT, "Steadlane Ride Receipt")
                        putExtra(Intent.EXTRA_TEXT, receiptText)
                    }
                    runCatching {
                        context.startActivity(Intent.createChooser(sendIntent, "Share receipt"))
                    }
                },
                modifier = Modifier.fillMaxWidth().height(48.dp),
            ) { Text("Share receipt") }
        }
        if (!graph.config.driverFeedbackEnabled) {
            FeatureClosed("Ride ratings are closed", "A rating can be left here after the feedback launch gate passes.")
        } else {
            SolidPanel {
                Text("Rate your driver", style = MaterialTheme.typography.titleLarge)
                if (ride.hasRated) {
                    Text("Your rating", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text("${"★".repeat(ride.myRatingStars ?: 0)}${"☆".repeat(5 - (ride.myRatingStars ?: 0))}", style = MaterialTheme.typography.headlineMedium, color = MaterialTheme.colorScheme.primary)
                } else {
                    Text("How was your ride? Your star rating is public; your comment is visible only to your driver.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                        (1..5).forEach { stars ->
                            TextButton(
                                onClick = { selectedStars = stars; ratingError = null },
                                enabled = !ratingBusy,
                                modifier = Modifier.size(52.dp).semantics { contentDescription = "Rate driver $stars out of 5 stars" },
                            ) { Text(if (selectedStars >= stars) "★" else "☆", style = MaterialTheme.typography.headlineMedium, color = MaterialTheme.colorScheme.primary) }
                        }
                    }
                    OutlinedTextField(
                        value = comment,
                        onValueChange = { comment = it.take(1_000); ratingError = null },
                        modifier = Modifier.fillMaxWidth(),
                        label = { Text("Private comment for your driver") },
                        supportingText = { Text("${comment.length} / 1,000 · optional") },
                        minLines = 3,
                        enabled = !ratingBusy,
                    )
                    ratingError?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error) }
                    ratingMessage?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary) }
                    Button(
                        onClick = {
                            if (selectedStars !in 1..5) {
                                ratingError = "Choose one to five stars before submitting."
                            } else {
                                ratingBusy = true
                                ratingError = null
                                scope.launch {
                                    try {
                                        val saved = graph.api.submitRideRating(ride.id, selectedStars, comment)
                                        onUpdated(ride.copy(hasRated = true, myRatingStars = saved.stars))
                                        ratingMessage = "Thanks. Your rating was saved."
                                    } catch (cause: Exception) {
                                        ratingError = cause.message ?: "Your rating could not be saved. Refresh the ride and try again."
                                    } finally {
                                        ratingBusy = false
                                    }
                                }
                            }
                        },
                        enabled = !ratingBusy && !ride.hasRated,
                        modifier = Modifier.fillMaxWidth().height(50.dp),
                    ) { Text(if (ratingBusy) "Saving rating…" else "Submit rating") }
                }
            }
        }

        if (!graph.config.driverTipsEnabled || !graph.config.stripePaymentsEnabled) {
            FeatureClosed("Tips are closed", "Post-ride test tips stay disabled until card and driver payout checks pass.")
        } else {
            SolidPanel {
                Text("Leave a tip", style = MaterialTheme.typography.titleLarge)
                Text("Tips are optional and appear only after the ride is complete. The full tip goes to your driver; Steadlane covers processing fees.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                tipError?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error) }
                tipMessage?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary) }
                when {
                    tipBusy && tip == null -> LoadingMessage("Checking tip status…")
                    tip?.status == "transferred" -> Text("Tip sent · ${tip?.amountCents?.let { formatMoneyCents(it.toLong(), tip?.currency ?: "USD") } ?: "amount unavailable"}", style = MaterialTheme.typography.titleMedium)
                    tip?.status == "pending" || tip?.status == "transfer_pending" -> {
                        Text("Your tip is processing. No second payment will be requested.", style = MaterialTheme.typography.bodyMedium)
                        TextButton(onClick = ::refreshTipStatus, enabled = !tipBusy, modifier = Modifier.height(48.dp)) {
                            Text(if (tipBusy) "Checking tip…" else "Check tip status")
                        }
                    }
                    tip?.status == "reconciliation_required" -> Text("This tip needs a payout review. Do not submit another tip; contact Steadlane support.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
                    tip?.status == "refunded" -> Text("This tip was refunded.", style = MaterialTheme.typography.bodyMedium)
                    tip?.status == "failed" -> Text("The tip payment failed and was not transferred. You can try again.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
                    else -> {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            listOf("3.00", "5.00", "10.00").forEach { value ->
                                OutlinedButton(
                                    onClick = { tipAmount = value; tipError = null },
                                    modifier = Modifier.height(48.dp),
                                ) { Text("$$value") }
                            }
                        }
                        OutlinedTextField(
                            value = tipAmount,
                            onValueChange = { tipAmount = it.filter { char -> char.isDigit() || char == '.' }.take(7); tipError = null },
                            modifier = Modifier.fillMaxWidth(),
                            label = { Text("Tip amount in dollars") },
                            supportingText = { Text("$0.50–$100.00 · test card payment") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal, imeAction = ImeAction.Done),
                            singleLine = true,
                            enabled = !tipBusy,
                        )
                        OutlinedButton(
                            onClick = {
                                val cents = runCatching {
                                    BigDecimal(tipAmount.trim()).setScale(2, RoundingMode.UNNECESSARY).movePointRight(2).intValueExact()
                                }.getOrNull()
                                if (cents == null || cents !in 50..10_000) {
                                    tipError = "Choose a tip from $0.50 to $100.00."
                                } else {
                                    tipBusy = true
                                    tipError = null
                                    scope.launch {
                                        try {
                                            tipPayment = graph.api.createTipPaymentIntent(ride.id, cents)
                                        } catch (cause: Exception) {
                                            tipError = cause.message ?: "The test tip could not be started."
                                        } finally {
                                            tipBusy = false
                                        }
                                    }
                                }
                            },
                            enabled = !tipBusy && tipPayment == null && (tip == null || tip?.status == "failed"),
                            modifier = Modifier.fillMaxWidth().height(50.dp),
                        ) { Text(if (tipBusy) "Preparing secure tip…" else "Continue to secure tip") }
                    }
                }
                tipPayment?.let { details ->
                    StripePaymentSheet(details) { result ->
                        tipPayment = null
                        when (result) {
                            NativePaymentOutcome.Completed -> scope.launch {
                                tipBusy = true
                                var terminal = false
                                var attempts = 0
                                try {
                                    while (attempts < 15 && !terminal) {
                                        attempts += 1
                                        tip = graph.api.getBookingTip(ride.id)
                                        terminal = tip?.status?.let {
                                            it in setOf("transferred", "failed", "refunded", "reconciliation_required")
                                        } == true
                                        if (!terminal) kotlinx.coroutines.delay(2_000)
                                    }
                                    tipMessage = when (tip?.status) {
                                        "transferred" -> "Tip sent. Thank you."
                                        "failed" -> "The tip payment failed and was not transferred. You can try again."
                                        "refunded" -> "The tip was refunded."
                                        "reconciliation_required" -> "The tip needs a payout review. Do not submit another tip; contact Steadlane support."
                                        else -> "Stripe completed the test payment. The driver transfer is still confirming; check the status again later."
                                    }
                                } catch (cause: Exception) {
                                    tipError = cause.message ?: "Tip status could not be confirmed."
                                } finally {
                                    tipBusy = false
                                }
                            }
                            NativePaymentOutcome.Cancelled -> tipMessage = "Tip payment was canceled. No tip was sent."
                            NativePaymentOutcome.Failed -> tipError = "Tip payment could not be confirmed. Try again if the ride still shows no tip."
                        }
                    }
                }
            }
        }
    }
}

@Composable
internal fun SupportScreen(
    graph: AppGraph,
    bookingId: String?,
    onBack: (() -> Unit)? = null,
    ownerMode: Boolean = false,
) {
    val context = LocalContext.current
    if (ownerMode) {
        OwnerSupportInbox(graph, onBack)
        return
    }
    val scope = rememberCoroutineScope()
    var tickets by remember(bookingId) { mutableStateOf<List<SupportTicket>?>(null) }
    var loading by remember(bookingId) { mutableStateOf(true) }
    var error by remember(bookingId) { mutableStateOf<String?>(null) }

    fun loadTickets() {
        if (!graph.config.supportTicketsEnabled) return
        loading = true
        error = null
        scope.launch {
            try {
                tickets = graph.api.listSupportTickets(bookingId)
            } catch (cause: Exception) {
                error = cause.message ?: "Support requests could not be loaded."
            } finally {
                loading = false
            }
        }
    }
    LaunchedEffect(bookingId, graph.config.supportTicketsEnabled) { loadTickets() }

    ScreenContent(modifier = Modifier.verticalScroll(rememberScrollState())) {
        if (onBack != null) TextButton(onClick = onBack, modifier = Modifier.height(48.dp)) { Text("Back to ride") }
        ScreenHeading(
            "Support",
            if (bookingId == null) "Contact support" else "Ride support",
            if (bookingId == null) "Use the private conversation below to message Steadlane support." else "Your private support conversation is linked to this ride.",
        )
        OutlinedButton(
            onClick = { context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:911"))) },
            modifier = Modifier.fillMaxWidth().height(48.dp),
        ) { Text("Emergency? Call 911") }
        if (graph.config.supportAssistantEnabled) {
            SupportAssistantPanel(graph, bookingId)
        } else {
            FeatureClosed("AI support is closed", "An assistant and owner escalation will appear here after support is enabled.")
        }
        if (graph.config.supportTicketsEnabled) {
        Text(
            "Previous support tickets",
            style = MaterialTheme.typography.headlineSmall,
            modifier = Modifier.semantics { heading() },
        )
        if (loading && tickets == null) LoadingMessage("Loading support requests…")
        error?.let { ErrorMessage(it, ::loadTickets) }
        val rows = tickets.orEmpty()
        if (!loading && error == null && rows.isEmpty()) EmptyMessage("No previous support tickets", "New messages are saved in the private conversation above.")
        rows.forEachIndexed { index, ticket ->
            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Text("${ticket.category.replaceFirstChar { it.uppercase() }} · ${ticket.status.replace('_', ' ')}", style = MaterialTheme.typography.titleMedium)
                Text(ticket.message, style = MaterialTheme.typography.bodyMedium)
                Text("Submitted ${formatRideTime(ticket.createdAt)}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (index != rows.lastIndex) Divider(color = MaterialTheme.colorScheme.outlineVariant)
        }
        } else {
            FeatureClosed("Support requests are closed", "Written support requests stay unavailable until their launch gate passes.")
        }
    }
}

@Composable
private fun SupportAssistantPanel(graph: AppGraph, bookingId: String?) {
    val scope = rememberCoroutineScope()
    var conversationId by rememberSaveable(bookingId) { mutableStateOf<String?>(null) }
    var messages by remember(bookingId) { mutableStateOf<List<SupportConversationMessage>>(emptyList()) }
    var input by rememberSaveable(bookingId) { mutableStateOf("") }
    var pendingMessageId by rememberSaveable(bookingId) { mutableStateOf<String?>(null) }
    var loading by remember(bookingId) { mutableStateOf(false) }
    var sending by remember(bookingId) { mutableStateOf(false) }
    var error by remember(bookingId) { mutableStateOf<String?>(null) }
    var status by remember(bookingId) { mutableStateOf<String?>(null) }
    var alertDeliveryStatus by remember(bookingId) { mutableStateOf<String?>(null) }
    var emergency by remember(bookingId) { mutableStateOf(false) }
    val context = LocalContext.current

    fun refreshConversation() {
        val id = conversationId ?: return
        if (loading) return
        loading = true
        error = null
        scope.launch {
            try {
                val conversation = graph.api.getSupportConversation(id)
                messages = conversation.messages
                status = conversation.status
            } catch (cause: Exception) {
                error = cause.message ?: "Support conversation could not be refreshed."
            } finally {
                loading = false
            }
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(
            "AI support",
            style = MaterialTheme.typography.titleLarge,
            modifier = Modifier.semantics { heading() },
        )
        Text("Your message is saved in a private conversation. A human review may be requested; email acceptance is reported after sending. For immediate danger, call 911.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        status?.let { Text("Conversation · ${it.replace('_', ' ')}", style = MaterialTheme.typography.labelLarge, color = if (it == "escalated") MaterialTheme.colorScheme.tertiary else MaterialTheme.colorScheme.primary) }
        alertDeliveryStatus?.let { deliveryStatus ->
            val deliveryCopy = when (deliveryStatus) {
                "accepted" -> "Your message was saved. Resend accepted the owner alert email for sending; delivery is not confirmed."
                "already_accepted" -> "Your message was saved. Resend had already accepted the owner alert email for sending; delivery is not confirmed."
                "pending" -> "Your message was saved. Its owner alert is queued for sending; email acceptance is not confirmed yet. Retry the same message to check again."
                "not_configured" -> "Your message was saved, but owner alert email is not configured. You can retry the same message later; do not assume the owner has seen it."
                "failed", "unknown" -> "Your message was saved, but email acceptance could not be confirmed. Retry the same message; do not assume the owner has seen it."
                else -> "Your message was saved. No owner alert was needed for this reply."
            }
            Text(
                deliveryCopy,
                style = MaterialTheme.typography.bodyMedium,
                color = if (deliveryStatus in setOf("failed", "unknown", "not_configured")) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
            )
        }
        if (messages.isNotEmpty()) {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                messages.takeLast(30).forEach { item ->
                    SolidPanel {
                        Text(
                            when (item.sender) {
                                "user" -> "You"
                                "owner" -> "Steadlane support"
                                else -> "Support assistant"
                            },
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.primary,
                        )
                        Text(item.message, style = MaterialTheme.typography.bodyMedium)
                        Text(formatRideTime(item.createdAt), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        } else {
            EmptyMessage("No support conversation yet", "Send a message to start a private conversation.")
        }
        if (conversationId != null) TextButton(onClick = ::refreshConversation, enabled = !loading, modifier = Modifier.height(48.dp)) { Text(if (loading) "Refreshing conversation…" else "Refresh owner replies") }
        OutlinedTextField(
            value = input,
            onValueChange = { next ->
                val changed = next != input
                if (changed) pendingMessageId = null
                input = next.take(2_000)
                error = null
                emergency = false
                if (changed) alertDeliveryStatus = null
            },
            modifier = Modifier.fillMaxWidth(),
            label = { Text("Message support") },
            supportingText = { Text("${input.length} / 2,000 characters") },
            minLines = 3,
            maxLines = 6,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            enabled = !sending,
        )
        error?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error) }
        if (emergency) {
            Text("This may need immediate help. Contact emergency services now.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
            OutlinedButton(onClick = { context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:911"))) }, modifier = Modifier.fillMaxWidth().height(48.dp)) { Text("Call 911") }
        }
        Button(
            onClick = {
                val safeMessage = input.trim()
                if (safeMessage.length !in 1..2_000) {
                    error = "Write a message from 1 to 2,000 characters."
                } else {
                    val messageId = pendingMessageId ?: UUID.randomUUID().toString().also { pendingMessageId = it }
                    sending = true
                    error = null
                    scope.launch {
                        try {
                            val response = graph.api.askSupportAssistant(
                                message = safeMessage,
                                conversationId = conversationId,
                                bookingId = bookingId,
                                messageId = messageId,
                            )
                            conversationId = response.conversationId
                            emergency = response.emergency
                            status = if (response.escalated) "escalated" else status ?: "open"
                            alertDeliveryStatus = response.alertDeliveryStatus
                            val timestamp = Instant.now().toString()
                            messages = messages + listOf(
                                SupportConversationMessage(messageId, "user", safeMessage, timestamp),
                                SupportConversationMessage(UUID.randomUUID().toString(), "assistant", response.reply, timestamp),
                            )
                            if (response.alertDeliveryStatus !in setOf("pending", "not_configured", "failed", "unknown")) {
                                input = ""
                                pendingMessageId = null
                            }
                            refreshConversation()
                        } catch (cause: Exception) {
                            error = cause.message ?: "Support could not send that message. Retry to reuse the same message ID."
                        } finally {
                            sending = false
                        }
                    }
                }
            },
            enabled = !sending && input.trim().isNotEmpty(),
            modifier = Modifier.fillMaxWidth().height(50.dp),
        ) {
            Text(
                when {
                    sending -> "Sending to support…"
                    pendingMessageId != null && alertDeliveryStatus in setOf("pending", "not_configured", "failed", "unknown") -> "Retry owner alert"
                    status == "escalated" -> "Send follow-up"
                    else -> "Send to support"
                },
            )
        }
    }
}

@Composable
private fun OwnerSupportInbox(graph: AppGraph, onBack: (() -> Unit)?) {
    val scope = rememberCoroutineScope()
    var statusFilter by rememberSaveable { mutableStateOf("open") }
    var conversations by remember { mutableStateOf<List<AdminSupportConversationSummary>?>(null) }
    var selectedId by rememberSaveable { mutableStateOf<String?>(null) }
    var conversation by remember { mutableStateOf<SupportConversation?>(null) }
    var loading by remember { mutableStateOf(true) }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var reply by rememberSaveable(selectedId) { mutableStateOf("") }
    var menuExpanded by remember { mutableStateOf(false) }

    fun loadQueue() {
        loading = true
        error = null
        scope.launch {
            try {
                conversations = graph.api.listAdminSupportConversations(statusFilter)
                if (selectedId != null && conversations.orEmpty().none { it.id == selectedId }) {
                    selectedId = null
                    conversation = null
                }
            } catch (cause: Exception) {
                error = cause.message ?: "Owner support queue could not be loaded."
            } finally {
                loading = false
            }
        }
    }

    LaunchedEffect(statusFilter, graph.api) { selectedId = null; conversation = null; loadQueue() }
    LaunchedEffect(selectedId) {
        val id = selectedId ?: return@LaunchedEffect
        try {
            conversation = graph.api.getAdminSupportConversation(id)
        } catch (cause: Exception) {
            error = cause.message ?: "Support conversation could not be loaded."
        }
    }

    ScreenContent(modifier = Modifier.verticalScroll(rememberScrollState())) {
        if (onBack != null) TextButton(onClick = onBack, modifier = Modifier.height(48.dp)) { Text("Back") }
        ScreenHeading("Owner support", "Support inbox", "Review escalated conversations and reply to riders.")
        if (!graph.config.supportAssistantEnabled) {
            FeatureClosed("Support inbox is closed", "Owner replies stay unavailable while support is disabled.")
            return@ScreenContent
        }
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            androidx.compose.foundation.layout.Box {
                OutlinedButton(onClick = { menuExpanded = true }, modifier = Modifier.height(48.dp)) { Text("${statusFilter.replaceFirstChar(Char::uppercase)} requests") }
                DropdownMenu(expanded = menuExpanded, onDismissRequest = { menuExpanded = false }) {
                    listOf("open", "escalated", "resolved").forEach { option ->
                        DropdownMenuItem(text = { Text(option.replaceFirstChar(Char::uppercase)) }, onClick = { statusFilter = option; menuExpanded = false })
                    }
                }
            }
            TextButton(onClick = ::loadQueue, enabled = !loading, modifier = Modifier.height(48.dp)) { Text(if (loading) "Loading…" else "Refresh") }
        }
        if (loading && conversations == null) LoadingMessage("Loading owner support queue…")
        error?.let { ErrorMessage(it, ::loadQueue) }
        val rows = conversations.orEmpty()
        if (!loading && error == null && rows.isEmpty()) EmptyMessage("No ${statusFilter} conversations", "New AI escalations will appear here.")
        rows.forEach { item ->
            TextButton(
                onClick = { selectedId = item.id; error = null },
                modifier = Modifier.fillMaxWidth().height(64.dp),
            ) {
                Column(modifier = Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(item.fullName ?: item.email ?: "Rider", style = MaterialTheme.typography.titleMedium)
                    Text("${item.status.replace('_', ' ')} · ${formatRideTime(item.lastActivityAt)}", style = MaterialTheme.typography.bodySmall)
                }
            }
            Divider(color = MaterialTheme.colorScheme.outlineVariant)
        }
        conversation?.let { selected ->
            SolidPanel {
                Text(selected.status.replaceFirstChar(Char::uppercase), style = MaterialTheme.typography.titleLarge)
                selected.bookingId?.let { Text("Ride · $it", style = MaterialTheme.typography.labelMedium) }
                selected.messages.forEach { item ->
                    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text(item.sender.replaceFirstChar(Char::uppercase), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                        Text(item.message, style = MaterialTheme.typography.bodyMedium)
                        Text(formatRideTime(item.createdAt), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    Divider(color = MaterialTheme.colorScheme.outlineVariant)
                }
                OutlinedTextField(
                    value = reply,
                    onValueChange = { reply = it.take(2_000); error = null },
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text("Reply to rider") },
                    minLines = 3,
                    enabled = !busy,
                )
                Button(
                    onClick = {
                        val text = reply.trim()
                        if (text.isEmpty()) error = "Write a reply before sending."
                        else {
                            busy = true
                            scope.launch {
                                try {
                                    graph.api.replyToAdminSupportConversation(selected.id, text)
                                    reply = ""
                                    conversation = graph.api.getAdminSupportConversation(selected.id)
                                } catch (cause: Exception) {
                                    error = cause.message ?: "The reply could not be sent."
                                } finally {
                                    busy = false
                                }
                            }
                        }
                    },
                    enabled = !busy && reply.trim().isNotEmpty(),
                    modifier = Modifier.fillMaxWidth().height(50.dp),
                ) { Text(if (busy) "Sending reply…" else "Send reply") }
                OutlinedButton(
                    onClick = {
                        busy = true
                        scope.launch {
                            try {
                                conversation = graph.api.updateAdminSupportConversationStatus(selected.id, if (selected.status == "resolved") "open" else "resolved")
                                loadQueue()
                            } catch (cause: Exception) {
                                error = cause.message ?: "Conversation status could not be updated."
                            } finally {
                                busy = false
                            }
                        }
                    },
                    enabled = !busy,
                    modifier = Modifier.fillMaxWidth().height(48.dp),
                ) { Text(if (selected.status == "resolved") "Reopen conversation" else "Mark resolved") }
            }
        }
        error?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }
    }
}

@Composable
internal fun AccountScreen(
    graph: AppGraph,
    profile: Profile,
    onRefresh: () -> Unit,
    refreshing: Boolean,
    onSignOut: () -> Unit,
    initialSection: SettingsSection? = null,
) {
    var selectedName by rememberSaveable(profile.id, initialSection?.name) {
        mutableStateOf(initialSection?.name)
    }
    val section = SettingsSection.entries.firstOrNull { it.name == selectedName }
        ?.takeIf { (it != SettingsSection.OWNER && it != SettingsSection.FARES) || profile.pricingAdmin }
    var ownerSupportOpen by rememberSaveable(profile.id) { mutableStateOf(false) }
    BackHandler(enabled = section != null) {
        if (ownerSupportOpen) ownerSupportOpen = false else selectedName = null
    }
    if (section == SettingsSection.OWNER && ownerSupportOpen) {
        OwnerSupportInbox(graph) { ownerSupportOpen = false }
        return
    }
    key(section) {
        ScreenContent(modifier = Modifier.verticalScroll(rememberScrollState())) {
            if (section != null) {
                TextButton(onClick = { selectedName = null }, modifier = Modifier.heightIn(min = 48.dp)) {
                    Text("All settings")
                }
                SettingsSectionHeading(section.label, section.description)
            }
            when (section) {
                null -> {
                    SettingsSectionHeading("Settings", "Make Steadlane work the way you want.")
                    SettingsSection.entries
                        .filter { (it != SettingsSection.OWNER && it != SettingsSection.FARES) || profile.pricingAdmin }
                        .forEach { option -> SettingsTile(option) { selectedName = option.name } }
                }
                SettingsSection.APPEARANCE -> AppearanceSettingsPanel()
                SettingsSection.ACCOUNT -> {
                    SolidPanel {
                        Text(profile.fullName?.takeIf(String::isNotBlank) ?: "Name not set", style = MaterialTheme.typography.headlineSmall)
                        Text(profile.email ?: "Email not available", style = MaterialTheme.typography.bodyLarge)
                        Text(
                            if (profile.role == "driver") "Driver + passenger access" else "Passenger only",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    OutlinedButton(onClick = onRefresh, enabled = !refreshing, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
                        Text(if (refreshing) "Refreshing account…" else "Refresh account")
                    }
                    Button(onClick = onSignOut, modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp)) { Text("Sign out") }
                }
                SettingsSection.DRIVER -> {
                    if (profile.role == "driver") SolidPanel { DriverDirectoryEditor(graph) }
                    SolidPanel { DriverAccessApplicationPanel(graph, onRefresh, canRequest = profile.role == "passenger") }
                }
                SettingsSection.FARES -> {
                    SolidPanel { OwnerRatesEditor(graph) }
                }
                SettingsSection.OWNER -> {
                    SolidPanel { OwnerDriverAccessApplications(graph) }
                    SolidPanel { OwnerAccountRoleManager(graph, profile.id, onRefresh) }
                    SolidPanel { OwnerTipReconciliationPanel(graph) }
                    OutlinedButton(
                        onClick = { ownerSupportOpen = true },
                        modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                    ) { Text("Open owner support inbox") }
                }
            }
        }
    }
}

@Composable
private fun OwnerTipReconciliationPanel(graph: AppGraph) {
    var items by remember { mutableStateOf<List<AdminTipReconciliation>?>(null) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    fun refresh() {
        loading = true
        error = null
        scope.launch {
            try {
                items = graph.api.listAdminTipReconciliations()
            } catch (cause: Exception) {
                error = cause.message ?: "Tip transfer review could not be loaded."
            } finally {
                loading = false
            }
        }
    }

    LaunchedEffect(graph.api) { refresh() }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        ScreenHeading("Owner tools", "Tip transfer review", "Inspect tips that need manual reconciliation.")
        Text(
            "Review only. This screen does not retry, refund, or change a Stripe transfer.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        TextButton(onClick = ::refresh, enabled = !loading, modifier = Modifier.height(48.dp)) { Text("Refresh review queue") }
        if (loading && items == null) LoadingMessage("Loading tip review queue…")
        error?.let { ErrorMessage(it, title = "Tip review unavailable", retry = ::refresh) }
        items?.let { records ->
            if (records.isEmpty()) {
                EmptyMessage("No tips need review", "Stripe tip reconciliation records will appear here if an exception occurs.")
            } else {
                records.forEachIndexed { index, record ->
                    Column(verticalArrangement = Arrangement.spacedBy(5.dp), modifier = Modifier.fillMaxWidth()) {
                        Text("Ride ending ${record.bookingId.takeLast(8)}", style = MaterialTheme.typography.titleMedium)
                        Text(formatMoneyCents(record.amountCents, "USD"), style = MaterialTheme.typography.headlineSmall)
                        Text(tipReconciliationLabel(record.lastError), style = MaterialTheme.typography.bodyMedium)
                        Text("Updated ${formatRideTime(record.updatedAt)}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        record.paymentIntentId?.let { Text("Payment reference: $it", style = MaterialTheme.typography.bodySmall) }
                        record.transferId?.let { Text("Transfer reference: $it", style = MaterialTheme.typography.bodySmall) }
                    }
                    if (index != records.lastIndex) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                }
            }
        }
    }
}

private fun tipReconciliationLabel(code: String?): String = when (code) {
    "stripe_unavailable" -> "Stripe did not confirm the transfer."
    "transfer_invalid_response" -> "Stripe returned transfer details that need review."
    "storage_unavailable" -> "The transfer may have completed, but the saved status needs review."
    "late_success_after_closed" -> "A successful payment arrived after the attempt was closed."
    "max_attempts" -> "Automatic retries stopped after the retry limit."
    "retry_window_expired" -> "Automatic retries stopped after the retry window."
    "refund_requires_review" -> "A Stripe refund needs manual transfer review."
    else -> "The tip needs manual review."
}

@Composable
private fun DriverAccessApplicationPanel(
    graph: AppGraph,
    onRefreshProfile: () -> Unit,
    canRequest: Boolean,
) {
    val scope = rememberCoroutineScope()
    var application by remember { mutableStateOf<MyDriverAccessApplication?>(null) }
    var loaded by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(false) }
    var submitting by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var confirmation by remember { mutableStateOf<String?>(null) }
    var historyExpanded by rememberSaveable { mutableStateOf(false) }

    fun loadApplication() {
        if (loading || submitting) return
        loading = true
        error = null
        scope.launch {
            try {
                application = graph.api.getMyDriverAccessApplication()
                loaded = true
            } catch (cause: Exception) {
                error = cause.message ?: "Driver access status could not be loaded."
            } finally {
                loading = false
            }
        }
    }

    fun submitApplication() {
        if (loading || submitting) return
        submitting = true
        error = null
        confirmation = null
        scope.launch {
            try {
                application = graph.api.submitDriverAccessApplication()
                loaded = true
                confirmation = "Your request was sent for owner review."
            } catch (cause: Exception) {
                error = cause.message ?: "The driver access request could not be sent."
            } finally {
                submitting = false
            }
        }
    }

    LaunchedEffect(graph.api) { loadApplication() }

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("Driver access", style = MaterialTheme.typography.titleLarge)
        Text(
            "Request driver access using your existing account. This request does not collect license, insurance, or background-check documents. If approved, you still choose separately whether to appear in the customer driver list.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )

        if (loading && !loaded) LoadingMessage("Loading driver access status…")
        error?.let { ErrorMessage(it, ::loadApplication) }
        confirmation?.let {
            Text(
                it,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.primary,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
            )
        }

        val current = application
        if (loaded && current == null) {
            if (canRequest) {
                EmptyMessage("No driver access request", "You can request driver access with your current account details.")
            } else {
                Text("Driver app access is enabled.", style = MaterialTheme.typography.bodyMedium)
                Text(
                    "Your driver listing remains separately controlled in your driver profile.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        } else if (current != null) {
            Text(
                when (current.status) {
                    "pending" -> "Request pending"
                    "approved" -> "Request approved"
                    else -> "Request declined"
                },
                style = MaterialTheme.typography.headlineSmall,
                color = if (current.status == "declined") MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.primary,
            )
            Text("Submitted ${formatRideTime(current.submittedAt)}", style = MaterialTheme.typography.bodyMedium)
            when (current.status) {
                "pending" -> Text(
                    "An owner will review the request. You can refresh this screen to check for an update.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                "approved" -> Text(
                    "Driver and passenger modes are available. Directory listing remains off until you enable it in your driver profile.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                "declined" -> Text(
                    "This request was declined. You may submit another request with your current account details.",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (current.checksAttested && current.attestedAt != null) {
                Text(
                    "The owner recorded an off-app check attestation ${formatRideTime(current.attestedAt)}. Steadlane stores no check documents.",
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (current.history.isNotEmpty()) {
                TextButton(
                    onClick = { historyExpanded = !historyExpanded },
                    modifier = Modifier.height(48.dp),
                ) { Text(if (historyExpanded) "Hide request history" else "Show request history") }
                if (historyExpanded) {
                    current.history.asReversed().forEachIndexed { index, entry ->
                        Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            Text(
                                "${entry.status.replaceFirstChar { it.uppercase() }} · submission ${entry.submissionNumber}",
                                style = MaterialTheme.typography.bodyMedium,
                            )
                            Text(formatRideTime(entry.createdAt), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            if (entry.checksAttested && entry.attestedAt != null) {
                                Text("Owner check attestation recorded", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                        if (index < current.history.lastIndex) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    }
                    if (current.historyHasMore) {
                        Text("Older request history is not shown here.", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }

        if (loaded && canRequest && (current == null || current.status == "declined")) {
            Button(
                onClick = ::submitApplication,
                enabled = !loading && !submitting,
                modifier = Modifier.fillMaxWidth().height(52.dp),
            ) { Text(if (submitting) "Sending request…" else if (current == null) "Request driver access" else "Apply again") }
        } else if (current?.status == "approved") {
            OutlinedButton(
                onClick = onRefreshProfile,
                modifier = Modifier.fillMaxWidth().height(48.dp),
            ) { Text("Refresh account access") }
        }
        if (loading && loaded) Text("Refreshing request status…", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (current != null) {
            TextButton(onClick = ::loadApplication, enabled = !loading && !submitting, modifier = Modifier.height(48.dp)) { Text("Refresh request status") }
        }
    }
}

@Composable
private fun OwnerDriverAccessApplications(graph: AppGraph) {
    val scope = rememberCoroutineScope()
    var search by rememberSaveable { mutableStateOf("") }
    var loadedSearch by remember { mutableStateOf<String?>(null) }
    var applications by remember { mutableStateOf<List<AdminDriverAccessApplication>?>(null) }
    var nextCursor by remember { mutableStateOf<DriverAccessApplicationCursor?>(null) }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var confirmation by remember { mutableStateOf<String?>(null) }
    var savingApplicationId by remember { mutableStateOf<String?>(null) }
    var attestationApplication by remember { mutableStateOf<AdminDriverAccessApplication?>(null) }
    var checksAttested by rememberSaveable { mutableStateOf(false) }

    fun loadApplications(reset: Boolean) {
        if (loading || savingApplicationId != null) return
        loading = true
        error = null
        confirmation = null
        if (reset) {
            applications = null
            nextCursor = null
        }
        val requestedCursor = if (reset) null else nextCursor
        val requestedSearch = search.trim()
        scope.launch {
            try {
                val page = graph.api.listAdminDriverAccessApplications("pending", requestedSearch, requestedCursor)
                val previous = if (reset) emptyList() else applications.orEmpty()
                applications = (previous + page.applications).distinctBy(AdminDriverAccessApplication::id)
                loadedSearch = requestedSearch
                nextCursor = page.nextCursor
            } catch (cause: Exception) {
                error = cause.message ?: "Driver access requests could not be loaded."
            } finally {
                loading = false
            }
        }
    }

    fun review(application: AdminDriverAccessApplication, decision: String, attested: Boolean) {
        if (loading || savingApplicationId != null) return
        if (decision == "approved" && !attested) return
        savingApplicationId = application.id
        error = null
        confirmation = null
        attestationApplication = null
        checksAttested = false
        scope.launch {
            var reloadAfterReview = false
            try {
                val result = graph.api.reviewAdminDriverAccessApplication(application.id, decision, attested)
                reloadAfterReview = nextCursor != null
                applications = applications.orEmpty().filterNot { it.id == result.id }
                confirmation = if (decision == "approved") {
                    "Driver app access approved for ${application.fullName?.takeIf(String::isNotBlank) ?: application.email ?: "this account"}. Directory listing remains separate."
                } else {
                    "Request declined for ${application.fullName?.takeIf(String::isNotBlank) ?: application.email ?: "this account"}."
                }
                if (reloadAfterReview) nextCursor = null
            } catch (cause: Exception) {
                error = cause.message ?: "The driver access decision could not be saved."
            } finally {
                savingApplicationId = null
            }
            if (reloadAfterReview) {
                loadApplications(reset = true)
            }
        }
    }

    LaunchedEffect(graph.api) { loadApplications(reset = true) }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Driver access requests", style = MaterialTheme.typography.titleLarge)
        Text(
            "Approving grants app access only. Confirm the required checks were completed outside Steadlane; no documents are collected or stored here. Drivers must separately opt in to the customer list.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        OutlinedTextField(
            value = search,
            onValueChange = {
                search = it.take(120)
                loadedSearch = null
                applications = null
                nextCursor = null
                error = null
                confirmation = null
            },
            modifier = Modifier.fillMaxWidth(),
            label = { Text("Search pending requests") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = { loadApplications(reset = true) }),
            enabled = !loading && savingApplicationId == null,
        )
        OutlinedButton(
            onClick = { loadApplications(reset = true) },
            enabled = !loading && savingApplicationId == null,
            modifier = Modifier.fillMaxWidth().height(48.dp),
        ) { Text(if (loading && applications == null) "Searching requests…" else "Search requests") }

        if (loading && applications == null) LoadingMessage("Loading driver access requests…")
        error?.let { ErrorMessage(it) { loadApplications(reset = applications == null) } }
        confirmation?.let {
            Text(
                it,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.primary,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
            )
        }

        val rows = applications.orEmpty()
        if (!loading && error == null && loadedSearch != null && rows.isEmpty()) {
            EmptyMessage("No pending driver requests", "New requests that match this search will appear here.")
        } else if (!loading && error == null && loadedSearch == null && rows.isEmpty()) {
            EmptyMessage("No pending driver requests", "Requests will appear here when passengers ask for driver access.")
        }
        rows.forEachIndexed { index, application ->
            if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Text(application.fullName?.takeIf(String::isNotBlank) ?: "Name not set", style = MaterialTheme.typography.titleMedium)
                Text(application.email ?: "Email unavailable", style = MaterialTheme.typography.bodyMedium)
                Text("Submitted ${formatRideTime(application.submittedAt)}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(
                    if (application.emailConfirmedAt != null) "Email confirmed" else "Email not confirmed. Approval is unavailable.",
                    style = MaterialTheme.typography.bodySmall,
                    color = if (application.emailConfirmedAt != null) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.error,
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = { attestationApplication = application; checksAttested = false },
                        enabled = application.emailConfirmedAt != null && savingApplicationId == null && !loading,
                        modifier = Modifier.weight(1f).height(48.dp),
                    ) { Text(if (savingApplicationId == application.id) "Saving…" else "Review and approve") }
                    OutlinedButton(
                        onClick = { review(application, "declined", false) },
                        enabled = savingApplicationId == null && !loading,
                        modifier = Modifier.weight(1f).height(48.dp),
                    ) { Text("Decline") }
                }
            }
        }
        if (loading && applications != null) LoadingMessage("Loading more requests…")
        if (nextCursor != null) {
            OutlinedButton(
                onClick = { loadApplications(reset = false) },
                enabled = !loading && savingApplicationId == null,
                modifier = Modifier.fillMaxWidth().height(48.dp),
            ) { Text("Load more requests") }
        }
    }

    attestationApplication?.let { application ->
        DriverChecksAttestationDialog(
            accountName = application.fullName?.takeIf(String::isNotBlank) ?: application.email ?: "this account",
            checked = checksAttested,
            onCheckedChange = { checksAttested = it },
            onDismiss = { attestationApplication = null; checksAttested = false },
            onConfirm = { review(application, "approved", checksAttested) },
        )
    }
}

@Composable
private fun DriverChecksAttestationDialog(
    accountName: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit,
    onDismiss: () -> Unit,
    onConfirm: () -> Unit,
) {
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Confirm driver checks") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Before granting driver access to $accountName, confirm that you completed the checks outside Steadlane.")
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .toggleable(value = checked, role = Role.Checkbox, onValueChange = onCheckedChange),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Checkbox(checked = checked, onCheckedChange = null)
                    Text("I confirm the license, auto insurance, and background checks were reviewed outside Steadlane.")
                }
                Text("Steadlane does not collect or store those documents. This grants app access and does not display a public verification badge.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        },
        confirmButton = {
            TextButton(onClick = onConfirm, enabled = checked) { Text("Approve driver access") }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancel") }
        },
    )
}

@Composable
private fun OwnerAccountRoleManager(
    graph: AppGraph,
    ownerId: String,
    onRefreshOwnerProfile: () -> Unit,
) {
    val scope = rememberCoroutineScope()
    var search by rememberSaveable { mutableStateOf("") }
    var loadedSearch by remember { mutableStateOf<String?>(null) }
    var accounts by remember { mutableStateOf<List<AdminAccount>?>(null) }
    var nextCursor by remember { mutableStateOf<AdminAccountCursor?>(null) }
    var loading by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var confirmation by remember { mutableStateOf<String?>(null) }
    var savingAccountId by remember { mutableStateOf<String?>(null) }
    var roleMenuAccountId by remember { mutableStateOf<String?>(null) }
    var roleAttestationAccount by remember { mutableStateOf<AdminAccount?>(null) }
    var checksAttested by rememberSaveable { mutableStateOf(false) }

    fun loadAccounts(reset: Boolean) {
        if (loading || savingAccountId != null) return
        loading = true
        error = null
        confirmation = null
        if (reset) {
            accounts = null
            nextCursor = null
        }
        val requestedCursor = if (reset) null else nextCursor
        val requestedSearch = search.trim()
        scope.launch {
            try {
                val page = graph.api.listAdminAccounts(requestedSearch, requestedCursor)
                val previous = if (reset) emptyList() else accounts.orEmpty()
                accounts = (previous + page.accounts).distinctBy(AdminAccount::id)
                loadedSearch = requestedSearch
                nextCursor = page.nextCursor
            } catch (cause: Exception) {
                error = cause.message ?: "Accounts could not be loaded."
            } finally {
                loading = false
            }
        }
    }

    fun saveAccountRole(account: AdminAccount, role: String, attested: Boolean) {
        if (loading || savingAccountId != null || account.role == role) return
        if (account.emailConfirmedAt.isNullOrBlank()) {
            error = "Confirm this account’s email before changing its access."
            return
        }
        if (role !in setOf("passenger", "driver")) return
        if (role == "driver" && !attested) return
        savingAccountId = account.id
        error = null
        confirmation = null
        roleMenuAccountId = null
        roleAttestationAccount = null
        checksAttested = false
        scope.launch {
            try {
                val updated = graph.api.updateAdminAccountRole(account.id, role, attested)
                accounts = accounts.orEmpty().map { current ->
                    if (current.id == updated.id) updated else current
                }
                val accessLabel = if (updated.role == "driver") "Driver + passenger" else "Passenger only"
                confirmation = "Access updated for ${updated.fullName?.takeIf(String::isNotBlank) ?: updated.email ?: "this account"}: $accessLabel."
                if (updated.id == ownerId) onRefreshOwnerProfile()
            } catch (cause: Exception) {
                error = cause.message ?: "Account access could not be updated."
            } finally {
                savingAccountId = null
            }
        }
    }

    fun changeAccountRole(account: AdminAccount, role: String) {
        if (loading || savingAccountId != null || account.role == role) return
        if (role == "driver") {
            if (account.emailConfirmedAt.isNullOrBlank()) {
                error = "Confirm this account’s email before changing its access."
                return
            }
            roleMenuAccountId = null
            checksAttested = false
            roleAttestationAccount = account
            return
        }
        saveAccountRole(account, role, attested = false)
    }

    LaunchedEffect(graph.api) { loadAccounts(reset = true) }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        ScreenHeading("Owner tools", "Account access", "Search for an account and choose passenger-only access or driver and passenger access.")
        OutlinedTextField(
            value = search,
            onValueChange = {
                search = it.take(120)
                loadedSearch = null
                accounts = null
                nextCursor = null
                error = null
                confirmation = null
            },
            modifier = Modifier.fillMaxWidth(),
            label = { Text("Search by name or email") },
            singleLine = true,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = { loadAccounts(reset = true) }),
            enabled = !loading && savingAccountId == null,
        )
        OutlinedButton(
            onClick = { loadAccounts(reset = true) },
            enabled = !loading && savingAccountId == null,
            modifier = Modifier.fillMaxWidth().height(48.dp),
        ) { Text(if (loading && accounts == null) "Searching accounts…" else "Search accounts") }

        if (loading && accounts == null) LoadingMessage("Loading accounts…")
        error?.let {
            ErrorMessage(it) {
                loadAccounts(reset = accounts == null)
            }
        }
        confirmation?.let {
            Text(
                it,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.primary,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
            )
        }

        val rows = accounts.orEmpty()
        if (!loading && error == null && loadedSearch != null && rows.isEmpty()) {
            EmptyMessage("No matching accounts", "Try a different name or email address.")
        } else if (!loading && error == null && loadedSearch == null && rows.isEmpty()) {
            EmptyMessage("Search for an account", "Enter a name or email address, then search to view account access.")
        }
        rows.forEachIndexed { index, account ->
            if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Text(account.fullName ?: "Name not set", style = MaterialTheme.typography.titleMedium)
                Text(account.email ?: "Email unavailable", style = MaterialTheme.typography.bodyMedium)
                val verified = !account.emailConfirmedAt.isNullOrBlank()
                Text(
                    if (verified) "Email confirmed" else "Email not confirmed. Confirm it before granting driver access.",
                    style = MaterialTheme.typography.bodySmall,
                    color = if (verified) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.error,
                )
                androidx.compose.foundation.layout.Box {
                    OutlinedButton(
                        onClick = { roleMenuAccountId = account.id },
                        enabled = verified && savingAccountId == null && !loading,
                        modifier = Modifier.fillMaxWidth().height(48.dp).semantics {
                            val accountName = account.fullName?.takeIf(String::isNotBlank) ?: account.email ?: "account"
                            val currentAccess = if (account.role == "driver") "Driver and passenger" else "Passenger only"
                            contentDescription = "Change access for $accountName. Current setting: $currentAccess."
                        },
                    ) {
                        Text(
                            when {
                                savingAccountId == account.id -> "Saving access…"
                                account.role == "driver" -> "Driver + passenger"
                                else -> "Passenger only"
                            },
                        )
                    }
                    DropdownMenu(
                        expanded = roleMenuAccountId == account.id,
                        onDismissRequest = { roleMenuAccountId = null },
                    ) {
                        DropdownMenuItem(
                            text = { Text("Passenger only") },
                            onClick = { changeAccountRole(account, "passenger") },
                            enabled = account.role != "passenger" && savingAccountId == null,
                        )
                        DropdownMenuItem(
                            text = { Text("Driver + passenger") },
                            onClick = { changeAccountRole(account, "driver") },
                            enabled = account.role != "driver" && savingAccountId == null,
                        )
                    }
                }
            }
        }
        if (loading && accounts != null) LoadingMessage("Loading more accounts…")
        if (nextCursor != null) {
            OutlinedButton(
                onClick = { loadAccounts(reset = false) },
                enabled = !loading && savingAccountId == null,
                modifier = Modifier.fillMaxWidth().height(48.dp),
            ) { Text("Load more accounts") }
        }
    }

    roleAttestationAccount?.let { account ->
        DriverChecksAttestationDialog(
            accountName = account.fullName?.takeIf(String::isNotBlank) ?: account.email ?: "this account",
            checked = checksAttested,
            onCheckedChange = { checksAttested = it },
            onDismiss = { roleAttestationAccount = null; checksAttested = false },
            onConfirm = { saveAccountRole(account, "driver", attested = checksAttested) },
        )
    }
}

@Composable
private fun TravelTimeMeter(ride: Booking) {
    val done = ride.status == "completed"
    val start = runCatching { java.time.Instant.parse(ride.rideStartedAt).toEpochMilli() }.getOrNull() ?: return
    val original = ride.fareTotalCents ?: return
    val minutes = ride.durationMinutes?.toInt() ?: return
    val paused = ride.waitStartedAt?.let { runCatching { java.time.Instant.parse(it).toEpochMilli() }.getOrNull() }
    var now by remember(ride.id) { mutableStateOf(System.currentTimeMillis()) }
    LaunchedEffect(ride.id, done) {
        while (!done && isActive) {
            now = System.currentTimeMillis()
            delay(1000)
        }
    }
    val elapsed = (((paused ?: (now + ride.serverClockOffset)) - start) / 1000).toInt() - ride.pauseSeconds
    val left = (minutes + 5) * 60 - elapsed.coerceAtLeast(0)
    val extra = if (done) ride.extraSeconds else (-left).coerceAtLeast(0)
    val cents = if (done) ride.extraCents else extra / 2
    val paid = if (ride.extraPaidAt != null) cents - ride.extraRefund else 0
    fun money(value: Long) = formatMoneyCents(value, ride.currency)
    SolidPanel {
        Text(if (ride.paymentStatus == "paid") "Charged so far " + money(original + paid)
            else "Quoted fare " + money(original), style = MaterialTheme.typography.titleLarge)
        Text(when {
            done -> "Extra travel " + formatWaitClock(extra) + " · " + money(cents.toLong())
            paused != null -> "Travel timer paused for stop"
            left > 300 -> "Estimated time left " + formatWaitClock(left - 300)
            left > 0 -> "Free time left " + formatWaitClock(left)
            else -> "Extra travel " + formatWaitClock(extra) + " · " + money(cents.toLong())
        }, style = MaterialTheme.typography.titleMedium)
        Text(when {
            ride.extraRefund > 0 -> "Refunded " + money(ride.extraRefund.toLong())
            ride.extraPaidAt != null -> "Extra time paid separately"
            done && cents == 0 -> if (extra > 0) "Under $0.50 · waived" else "No extra travel charge"
            done -> "Extra balance " + money(cents.toLong()) + " · Fare with extra time " + money(original + cents)
            else -> "Estimated fare with extra time " + money(original + if (cents >= 50) cents else 0) +
                ". Five minutes free, then $0.30/min. Pay separately at completion. Under $0.50 is waived."
        }, style = MaterialTheme.typography.bodyMedium)
    }
}
