package now.steadlane.app.ui

import android.Manifest
import android.content.pm.PackageManager
import android.content.Intent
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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Divider
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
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
import now.steadlane.app.data.Booking
import now.steadlane.app.data.Profile
import now.steadlane.app.data.RideTracking
import now.steadlane.app.data.SupportTicket
import now.steadlane.app.location.DriverLocationService
import now.steadlane.app.location.RideNotifications
import now.steadlane.app.ui.components.EmptyMessage
import now.steadlane.app.ui.components.ErrorMessage
import now.steadlane.app.ui.components.FeatureClosed
import now.steadlane.app.ui.components.LoadingMessage
import now.steadlane.app.ui.components.RouteMapPanel
import now.steadlane.app.ui.components.ScreenContent
import now.steadlane.app.ui.components.ScreenHeading
import now.steadlane.app.ui.components.SolidPanel

private val activeRideStatuses = setOf("assigned", "driver_en_route", "arrived", "in_progress")
private val supportCategories = listOf("safety", "ride", "payment", "account", "other")

@Composable
internal fun RideDetailScreen(
    graph: AppGraph,
    profile: Profile,
    bookingId: String,
    driverMode: Boolean,
    onBack: () -> Unit,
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
    var notificationEnabled by rememberSaveable(bookingId) { mutableStateOf(false) }
    var notificationPermissionError by remember(bookingId) { mutableStateOf<String?>(null) }
    var checkoutWorking by rememberSaveable(bookingId) { mutableStateOf(false) }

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
    val passengerCanTrack = !driverMode && currentBooking?.status?.let { it in activeRideStatuses } == true
    LaunchedEffect(bookingId, currentBooking?.status, graph.config.driverTrackingEnabled, passengerCanTrack, lifecycleOwner) {
        if (passengerCanTrack && graph.config.driverTrackingEnabled) {
            lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
                while (isActive) {
                    try {
                        tracking = graph.api.getTracking(bookingId)
                        trackingError = null
                    } catch (cause: Exception) {
                        trackingError = cause.message ?: "Live ride details are temporarily unavailable."
                    }
                    delay(8_000)
                }
            }
        } else {
            tracking = null
            trackingError = null
        }
    }

    LaunchedEffect(notificationEnabled, tracking?.status, tracking?.location, tracking?.etaSeconds, tracking?.etaUpdatedAt, tracking?.activity) {
        val current = tracking
        if (notificationEnabled && current != null && current.status in activeRideStatuses) {
            RideNotifications.showPassengerUpdate(context, current)
        } else {
            RideNotifications.cancelPassengerUpdate(context)
        }
    }
    DisposableEffect(bookingId) {
        onDispose { RideNotifications.cancelPassengerUpdate(context) }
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
    val lifecycleLabel = when (lifecycleNext) {
        "driver_en_route" -> "Start route"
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

    val notificationLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) {
            notificationEnabled = true
            tracking?.let { RideNotifications.showPassengerUpdate(context, it) }
            notificationPermissionError = null
        } else {
            notificationPermissionError = "Notifications are off. Allow them in Android settings to see ride updates outside the app."
        }
    }

    ScreenContent(modifier = Modifier.verticalScroll(rememberScrollState())) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Start) {
            TextButton(onClick = onBack, modifier = Modifier.height(48.dp)) { Text("Back") }
        }
        ScreenHeading("Ride", "Ride details", "Review the status, route, and payment record for this ride.")
        if (loading && currentBooking == null) LoadingMessage("Loading ride details…")
        error?.let { ErrorMessage(it, ::refreshRide) }

        currentBooking?.let { ride ->
            actionError?.let { ErrorMessage(it) }
            actionMessage?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary) }
            if (ride.routeGeometry != null) {
                RouteMapPanel(
                    graph = graph,
                    geometry = ride.routeGeometry,
                    stops = ride.stops,
                    driverLocation = tracking?.location?.let { now.steadlane.app.data.MapLocation(it.latitude, it.longitude) },
                    mapDescription = "Map showing the ride route${if (tracking?.location != null) " and the driver's latest shared location" else ""}.",
                    heightDp = 360,
                    overlay = if (passengerCanTrack && graph.config.driverTrackingEnabled) {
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
                                    Text("To pickup", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    Text(formatDistance(liveTracking.distanceMeters), style = MaterialTheme.typography.headlineSmall)
                                    Text("Arrival estimate · ${formatEta(liveTracking.etaSeconds)}", style = MaterialTheme.typography.bodyLarge)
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
                Text(statusLabel(ride.status), style = MaterialTheme.typography.headlineSmall, color = MaterialTheme.colorScheme.primary)
                Text("Pickup", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(ride.pickupLabel, style = MaterialTheme.typography.bodyLarge)
                ride.requestedDriverName?.let { Text("Requested driver · $it", style = MaterialTheme.typography.bodyMedium) }
                ride.driverName?.let { Text("Driver · $it", style = MaterialTheme.typography.bodyMedium) }
                when (ride.dispatchStatus) {
                    "waiting" -> Text("Waiting for your requested driver.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    "fallback" -> Text("The request is being offered to other available drivers.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    "cancelled_no_drivers" -> Text(
                        ride.cancellationReason?.takeIf(String::isNotBlank) ?: "The request was cancelled because no drivers were available.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.error,
                    )
                }
                ride.dispatchMessage?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                if (ride.dispatchStatus != "cancelled_no_drivers") {
                    ride.cancellationReason?.let { Text("Cancellation reason · $it", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error) }
                }
                Text("Destination", style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(ride.destinationLabel, style = MaterialTheme.typography.bodyLarge)
                Text(formatRideTime(ride.pickupAt), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text("${ride.passengerCount} passenger${if (ride.passengerCount == 1) "" else "s"}", style = MaterialTheme.typography.bodyMedium)
                Text(
                    ride.fareTotalCents?.let { "Fare record: ${formatMoneyCents(it, ride.currency)}" } ?: "Fare record unavailable",
                    style = MaterialTheme.typography.bodyMedium,
                )
                Text(paymentStatusLabel(ride.paymentStatus), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }

            if (
                graph.config.stripePaymentsEnabled && ride.paymentMethod == "card" &&
                ride.status in setOf("pending", "requested") &&
                ride.paymentStatus in setOf("authorization_pending", "authorization_failed", "authorization_expired")
            ) {
                Button(
                    onClick = {
                        checkoutWorking = true
                        actionError = null
                        scope.launch {
                            try {
                                val checkoutUrl = graph.api.createCheckoutSession(ride.id)
                                context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(checkoutUrl)))
                            } catch (cause: Exception) {
                                actionError = cause.message ?: "Card authorization could not be opened. Refresh the ride and try again."
                            } finally {
                                checkoutWorking = false
                            }
                        }
                    },
                    enabled = !checkoutWorking,
                    modifier = Modifier.fillMaxWidth().height(52.dp),
                ) { Text(if (checkoutWorking) "Opening Stripe Checkout…" else "Continue card authorization") }
            }

            if (isAssignedDriver) {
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
                                        RideNotifications.cancelPassengerUpdate(context)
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
            }

            if (passengerCanTrack) {
                if (!graph.config.driverTrackingEnabled) {
                    FeatureClosed("Live tracking is closed", "Live driver location and arrival estimates stay unavailable until the tracking launch gate passes.")
                } else {
                    Text("Live ride updates", style = MaterialTheme.typography.headlineSmall)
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
                    if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                        notificationPermissionError?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }
                        OutlinedButton(
                            onClick = { notificationLauncher.launch(Manifest.permission.POST_NOTIFICATIONS) },
                            modifier = Modifier.fillMaxWidth().height(48.dp),
                        ) { Text("Allow ride notifications") }
                    } else if (notificationEnabled) {
                        OutlinedButton(
                            onClick = { notificationEnabled = false; RideNotifications.cancelPassengerUpdate(context) },
                            modifier = Modifier.fillMaxWidth().height(48.dp),
                        ) { Text("Turn off ride notification") }
                    } else {
                        OutlinedButton(
                            onClick = {
                                notificationEnabled = true
                                tracking?.let { RideNotifications.showPassengerUpdate(context, it) }
                            },
                            modifier = Modifier.fillMaxWidth().height(48.dp),
                        ) { Text("Show ride notification") }
                    }
                    Text("Android may show this as a Live Update when supported; otherwise it remains a standard ongoing notification.", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            if (tracking?.activity?.isNotEmpty() == true) {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("Ride activity", style = MaterialTheme.typography.titleLarge)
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

            if (graph.config.supportTicketsEnabled) {
                TextButton(onClick = { showSupport = true }, modifier = Modifier.height(48.dp)) { Text("Contact ride support") }
            }
            TextButton(onClick = ::refreshRide, enabled = !loading, modifier = Modifier.height(48.dp)) { Text("Refresh ride details") }
        }
    }
}

@Composable
internal fun SupportScreen(
    graph: AppGraph,
    bookingId: String?,
    onBack: (() -> Unit)? = null,
) {
    val scope = rememberCoroutineScope()
    var tickets by remember(bookingId) { mutableStateOf<List<SupportTicket>?>(null) }
    var loading by remember(bookingId) { mutableStateOf(true) }
    var error by remember(bookingId) { mutableStateOf<String?>(null) }
    var submitError by remember(bookingId) { mutableStateOf<String?>(null) }
    var sending by remember(bookingId) { mutableStateOf(false) }
    var confirmation by remember(bookingId) { mutableStateOf<String?>(null) }
    var category by rememberSaveable(bookingId) { mutableStateOf("ride") }
    var message by rememberSaveable(bookingId) { mutableStateOf("") }
    var menuExpanded by remember { mutableStateOf(false) }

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
            if (bookingId == null) "Send a message to the Steadlane support team and review your requests." else "This request will be linked to the selected ride.",
        )
        if (!graph.config.supportTicketsEnabled) {
            FeatureClosed("Support requests are closed", "Support tickets stay unavailable until their launch gate passes.")
            return@ScreenContent
        }

        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
            Text("Category", style = MaterialTheme.typography.titleMedium)
            androidx.compose.foundation.layout.Box {
                OutlinedButton(
                    onClick = { menuExpanded = true },
                    modifier = Modifier.fillMaxWidth().height(48.dp).semantics { contentDescription = "Support category: $category" },
                ) { Text(category.replaceFirstChar { it.uppercase() }) }
                DropdownMenu(expanded = menuExpanded, onDismissRequest = { menuExpanded = false }) {
                    supportCategories.forEach { item ->
                        DropdownMenuItem(
                            text = { Text(item.replaceFirstChar { it.uppercase() }) },
                            onClick = { category = item; menuExpanded = false },
                        )
                    }
                }
            }
        }
        OutlinedTextField(
            value = message,
            onValueChange = { next -> message = next.take(2_000); submitError = null; confirmation = null },
            modifier = Modifier.fillMaxWidth(),
            label = { Text("How can we help?") },
            supportingText = { Text("${message.length} / 2,000 characters") },
            minLines = 5,
            maxLines = 8,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            enabled = !sending,
        )
        submitError?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }
        confirmation?.let { Text(it, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.bodyMedium) }
        Button(
            onClick = {
                val trimmed = message.trim()
                if (trimmed.length !in 1..2_000) {
                    submitError = "Write a message from 1 to 2,000 characters."
                } else {
                    sending = true
                    submitError = null
                    confirmation = null
                    scope.launch {
                        try {
                            graph.api.submitSupportTicket(category, trimmed, bookingId)
                            message = ""
                            confirmation = "Support request sent. You can review its status below."
                            loadTickets()
                        } catch (cause: Exception) {
                            submitError = cause.message ?: "The support request could not be sent."
                        } finally {
                            sending = false
                        }
                    }
                }
            },
            enabled = !sending && message.trim().isNotEmpty(),
            modifier = Modifier.fillMaxWidth().height(52.dp),
        ) { Text(if (sending) "Sending request…" else "Send support request") }

        Text("Your requests", style = MaterialTheme.typography.headlineSmall)
        if (loading && tickets == null) LoadingMessage("Loading support requests…")
        error?.let { ErrorMessage(it, ::loadTickets) }
        val rows = tickets.orEmpty()
        if (!loading && error == null && rows.isEmpty()) EmptyMessage("No support requests yet", "Messages you send will appear here with their review status.")
        rows.forEachIndexed { index, ticket ->
            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Text("${ticket.category.replaceFirstChar { it.uppercase() }} · ${ticket.status.replace('_', ' ')}", style = MaterialTheme.typography.titleMedium)
                Text(ticket.message, style = MaterialTheme.typography.bodyMedium)
                Text("Submitted ${formatRideTime(ticket.createdAt)}", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (index != rows.lastIndex) Divider(color = MaterialTheme.colorScheme.outlineVariant)
        }
    }
}

@Composable
internal fun AccountScreen(
    graph: AppGraph,
    profile: Profile,
    onRefresh: () -> Unit,
    refreshing: Boolean,
    onSignOut: () -> Unit,
) {
    ScreenContent(modifier = Modifier.verticalScroll(rememberScrollState())) {
        ScreenHeading("Account", "Your account", "Sign-in and profile details for this Steadlane account.")
        SolidPanel {
            Text(profile.fullName?.takeIf(String::isNotBlank) ?: "Name not set", style = MaterialTheme.typography.headlineSmall)
            Text(profile.email ?: "Email not available", style = MaterialTheme.typography.bodyLarge)
            Text(
                if (profile.role == "driver") "Driver + passenger access" else "Passenger only",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        if (profile.role == "driver") {
            SolidPanel { DriverDirectoryEditor(graph) }
        }
        if (profile.pricingAdmin) {
            SolidPanel { OwnerRatesEditor(graph) }
            SolidPanel { OwnerAccountRoleManager(graph, profile.id, onRefresh) }
        }
        OutlinedButton(onClick = onRefresh, enabled = !refreshing, modifier = Modifier.fillMaxWidth().height(48.dp)) {
            Text(if (refreshing) "Refreshing account…" else "Refresh account")
        }
        Text("Your ride and account data is loaded from the Steadlane service after sign-in.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Button(onClick = onSignOut, modifier = Modifier.fillMaxWidth().height(52.dp)) { Text("Sign out") }
    }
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

    fun changeAccountRole(account: AdminAccount, role: String) {
        if (loading || savingAccountId != null || account.role == role) return
        if (account.emailConfirmedAt.isNullOrBlank()) {
            error = "Confirm this account’s email before changing its access."
            return
        }
        if (role !in setOf("passenger", "driver")) return
        savingAccountId = account.id
        error = null
        confirmation = null
        roleMenuAccountId = null
        scope.launch {
            try {
                val updated = graph.api.updateAdminAccountRole(account.id, role)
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
}
