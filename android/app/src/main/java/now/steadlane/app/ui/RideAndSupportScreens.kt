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
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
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
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import now.steadlane.app.AppGraph
import now.steadlane.app.data.ApiException
import now.steadlane.app.data.BookingSafety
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
import now.steadlane.app.ui.i18n.AppLanguage
import now.steadlane.app.ui.i18n.LocalAppLanguage
import now.steadlane.app.ui.i18n.translate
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
import java.io.File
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
    val language = LocalAppLanguage.current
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
    var boardingPin by remember(bookingId) { mutableStateOf("") }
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
    var mapExpanded by rememberSaveable(bookingId) { mutableStateOf(false) }
    val savedPlacesStore = remember(context) { SavedPlacesStore(context) }
    var savedPlaceTarget by rememberSaveable(bookingId) { mutableStateOf<String?>(null) }
    var savedPlaceLabel by rememberSaveable(bookingId) { mutableStateOf("") }
    var savedPlaceDialogError by remember { mutableStateOf<String?>(null) }
    var savedPlaceBusy by remember(bookingId) { mutableStateOf(false) }
    var savedPlaceMessage by rememberSaveable(bookingId) { mutableStateOf<String?>(null) }

    fun refreshRide() {
        loading = true
        error = null
        scope.launch {
            try {
                booking = graph.api.listBookings().firstOrNull { it.id == bookingId }
                    ?: throw IllegalStateException(translate(language, "This ride is not available in your account.", "Este viaje no está disponible en tu cuenta."))
                sharing = DriverLocationService.isSharing(context, bookingId)
            } catch (cause: Exception) {
                error = cause.message ?: translate(language, "Ride details could not be loaded.", "No se pudieron cargar los detalles del viaje.")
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
                assignedDriverProfileError = cause.message ?: translate(language, "Assigned driver details are temporarily unavailable.", "Los datos del conductor asignado no están disponibles temporalmente.")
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
                .onFailure { tipError = it.message ?: translate(language, "Tip status could not be loaded.", "No se pudo cargar el estado de la propina.") }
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
                        trackingError = cause.message ?: translate(language, "Live ride details are temporarily unavailable.", "Los detalles del viaje en vivo no están disponibles temporalmente.")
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
        "driver_en_route" -> if (isOnOtherRide) translate(language, "Done with ride — I’m on the way", "Terminé el viaje anterior — voy en camino") else translate(language, "I’m on the way", "Voy en camino")
        "arrived" -> translate(language, "Mark arrived", "Marcar llegada")
        "in_progress" -> translate(language, "Start ride", "Iniciar viaje")
        "completed" -> translate(language, "Complete ride", "Completar viaje")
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
                .onSuccess { sharing = true; actionError = null; actionMessage = translate(language, "Location sharing started for this ride.", "Se compartió tu ubicación para este viaje.") }
                .onFailure { actionError = it.message ?: translate(language, "Location sharing could not start.", "No se pudo iniciar el uso compartido de ubicación.") }
        } else {
            actionError = translate(language, "Precise location and notification permission are required to share your ride location.", "Se necesitan permisos de ubicación precisa y notificaciones para compartir la ubicación de tu viaje.")
        }
    }

    fun enableAlerts() {
        notificationPermissionError = null
        runCatching { PassengerRideService.start(context, bookingId) }
            .onFailure { notificationPermissionError = translate(language, "Allow notifications in Android settings and try again.", "Permite las notificaciones en los ajustes de Android e inténtalo de nuevo.") }
    }
    val notificationLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) {
            enableAlerts()
        } else {
            notificationPermissionError = translate(language, "Notifications are off. Allow them in Android settings to see ride updates outside the app.", "Las notificaciones están desactivadas. Permítelas en los ajustes de Android para ver novedades del viaje fuera de la app.")
        }
    }

    ScreenContent(modifier = Modifier.verticalScroll(rememberScrollState())) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Start) {
            TextButton(onClick = onBack, modifier = Modifier.height(48.dp)) { Text(translate(language, "Back", "Atrás")) }
        }
        if (loading && currentBooking == null) LoadingMessage(translate(language, "Loading ride details…", "Cargando detalles del viaje…"))
        error?.let { ErrorMessage(it, ::refreshRide) }
        if (currentBooking == null) {
            ScreenHeading(translate(language, "Ride", "Viaje"), translate(language, "Ride details", "Detalles del viaje"), translate(language, "Review the status, route, and payment record for this ride.", "Revisa el estado, la ruta y el registro de pago de este viaje."))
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
                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(translate(language, "ACTIVE RIDE", "VIAJE ACTIVO"), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                        Text(statusLabel(ride.status, ride.driverOnOtherRideAt), style = MaterialTheme.typography.headlineSmall)
                    }
                    TextButton(
                        onClick = { mapExpanded = true },
                        modifier = Modifier.height(48.dp).semantics {
                            contentDescription = translate(language, "Open large map", "Abrir mapa grande")
                        },
                    ) { Text(translate(language, "Large map", "Mapa grande")) }
                }
            } else {
                ScreenHeading(translate(language, "Ride", "Viaje"), translate(language, "Ride details", "Detalles del viaje"), translate(language, "Review the status, route, and payment record for this ride.", "Revisa el estado, la ruta y el registro de pago de este viaje."))
            }
            if (ride.extraTime && ride.status in setOf("in_progress", "completed")) {
                TravelTimeMeter(ride)
                if (!driverMode && ride.extraFailed && ride.extraPaidAt == null) {
                    Text(translate(language, "Payment failed. Pay the extra time balance to request new rides.", "El pago falló. Paga el saldo de tiempo extra para pedir nuevos viajes."), color = MaterialTheme.colorScheme.error)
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
                                    actionError = cause.message ?: translate(language, "Refresh this ride to check your balance.", "Actualiza este viaje para comprobar tu saldo.")
                                    refreshRide()
                                } finally { paymentWorking = false }
                            }
                        },
                    ) { Text(translate(language, "Pay extra time " + formatMoneyCents(ride.extraCents.toLong(), ride.currency), "Pagar tiempo extra " + formatMoneyCents(ride.extraCents.toLong(), ride.currency))) }
                }
                timeIntent?.let { details ->
                    StripePaymentSheet(details) { outcome ->
                        timeIntent = null
                        when (outcome) {
                            NativePaymentOutcome.Completed -> scope.launch {
                                actionMessage = translate(language, "Checking your separate payment…", "Comprobando tu pago separado…")
                                repeat(8) {
                                    delay(1500)
                                    val updated = runCatching { graph.api.listBookings().firstOrNull { it.id == ride.id } }.getOrNull()
                                    if (updated?.extraPaidAt != null) {
                                        booking = updated
                                        actionMessage = translate(language, "Extra time paid.", "Tiempo extra pagado.")
                                        return@launch
                                    }
                                }
                                actionMessage = translate(language, "Awaiting payment confirmation. Refresh before retrying.", "Esperando confirmación del pago. Actualiza antes de reintentar.")
                            }
                            NativePaymentOutcome.Cancelled -> actionMessage = translate(language, "Extra payment canceled.", "Pago extra cancelado.")
                            NativePaymentOutcome.Failed -> actionError = translate(language, "Check your ride before retrying payment.", "Revisa tu viaje antes de reintentar el pago.")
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
                    mapDescription = translate(language, "Map showing the ride route${if (tracking?.location != null) " and the driver's latest shared location" else ""}.", "Mapa que muestra la ruta del viaje${if (tracking?.location != null) " y la última ubicación compartida del conductor" else ""}."),
                    heightDp = responsiveMapHeightDp(maxDp = if (mapLedActiveRide) 400 else 360),
                    showControls = mapLedActiveRide,
                    overlay = if (liveTrackActive && graph.config.driverTrackingEnabled) {
                        {
                            LiveRideMapOverlay(
                                tracking = tracking,
                                language = language,
                                blurEnabled = backdropBlurEnabled,
                                modifier = Modifier.align(Alignment.BottomStart).padding(12.dp).widthIn(max = 300.dp),
                            )
                        }
                    } else null,
                )
            }
            val activeMapGeometry = ride.routeGeometry
            if (mapExpanded && activeMapGeometry != null) {
                Dialog(
                    onDismissRequest = { mapExpanded = false },
                    properties = DialogProperties(usePlatformDefaultWidth = false),
                ) {
                    Surface(
                        modifier = Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing),
                        color = MaterialTheme.colorScheme.background,
                    ) {
                        Column(modifier = Modifier.fillMaxSize()) {
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp, top = 8.dp, bottom = 4.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(
                                        translate(language, "Live map", "Mapa en vivo"),
                                        style = MaterialTheme.typography.titleLarge,
                                        modifier = Modifier.semantics { heading() },
                                    )
                                    tracking?.let { liveTracking ->
                                        Text(
                                            statusLabel(liveTracking.status),
                                            style = MaterialTheme.typography.bodyMedium,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                                        )
                                    }
                                }
                                TextButton(
                                    onClick = { mapExpanded = false },
                                    modifier = Modifier.height(48.dp),
                                ) { Text(translate(language, "Close", "Cerrar")) }
                            }
                            Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                                RouteMapPanel(
                                    graph = graph,
                                    geometry = activeMapGeometry,
                                    stops = ride.stops,
                                    driverLocation = tracking?.location?.let { now.steadlane.app.data.MapLocation(it.latitude, it.longitude) },
                                    mapDescription = translate(language, "Map showing the ride route${if (tracking?.location != null) " and the driver's latest shared location" else ""}.", "Mapa que muestra la ruta del viaje${if (tracking?.location != null) " y la última ubicación compartida del conductor" else ""}."),
                                    fillHeight = true,
                                    showControls = true,
                                    modifier = Modifier.fillMaxSize(),
                                    overlay = if (liveTrackActive && graph.config.driverTrackingEnabled) {
                                        {
                                            LiveRideMapOverlay(
                                                tracking = tracking,
                                                language = language,
                                                blurEnabled = backdropBlurEnabled,
                                                modifier = Modifier.align(Alignment.BottomStart).padding(12.dp).widthIn(max = 300.dp),
                                            )
                                        }
                                    } else null,
                                )
                            }
                        }
                    }
                }
            }
            SolidPanel {
                if (!mapLedActiveRide) {
                    Text(statusLabel(ride.status, ride.driverOnOtherRideAt), style = MaterialTheme.typography.headlineSmall, color = MaterialTheme.colorScheme.primary)
                }
                Text(translate(language, "Pickup", "Recogida"), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(
                    ride.pickupLabel,
                    style = MaterialTheme.typography.bodyLarge,
                    maxLines = if (mapLedActiveRide && !rideDetailsExpanded) 2 else Int.MAX_VALUE,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(translate(language, "Destination", "Destino"), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(
                    ride.destinationLabel,
                    style = MaterialTheme.typography.bodyLarge,
                    maxLines = if (mapLedActiveRide && !rideDetailsExpanded) 2 else Int.MAX_VALUE,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(formatRideTime(ride.pickupAt), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(translate(language, "${ride.passengerCount} passenger${if (ride.passengerCount == 1) "" else "s"}", "${ride.passengerCount} pasajero${if (ride.passengerCount == 1) "" else "s"}"), style = MaterialTheme.typography.bodyMedium)
                if (mapLedActiveRide) {
                    ride.driverName?.let { Text(translate(language, "Driver · $it", "Conductor · $it"), style = MaterialTheme.typography.bodyMedium) }
                } else {
                    ride.requestedDriverName?.let { Text(translate(language, "Requested driver · $it", "Conductor solicitado · $it"), style = MaterialTheme.typography.bodyMedium) }
                    ride.driverName?.let { Text(translate(language, "Driver · $it", "Conductor · $it"), style = MaterialTheme.typography.bodyMedium) }
                }
                // Fare, payment and dispatch status stay visible while a ride is
                // active; only secondary details sit behind the details toggle.
                when (ride.dispatchStatus) {
                    "waiting" -> Text(translate(language, "Waiting for your requested driver.", "Esperando a tu conductor solicitado."), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    "fallback" -> Text(translate(language, "The request is being offered to other available drivers.", "La solicitud se está ofreciendo a otros conductores disponibles."), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    "cancelled_no_drivers" -> Text(
                        translate(language, NO_DRIVER_CANCELLATION_MESSAGE, "Todos los conductores aptos rechazaron la solicitud o no estaban disponibles, así que esta solicitud se canceló. Steadlane está liberando o conciliando la autorización de la tarjeta; revisa el estado del pago abajo. Busca otro servicio de viajes compartidos para este trayecto."),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.error,
                    )
                }
                if (ride.dispatchStatus != "cancelled_no_drivers") {
                    ride.dispatchMessage?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                }
                Text(
                    ride.fareTotalCents?.let { translate(language, "Fare record: ${formatMoneyCents(it, ride.currency)}", "Registro de tarifa: ${formatMoneyCents(it, ride.currency)}") } ?: translate(language, "Fare record unavailable", "Registro de tarifa no disponible"),
                    style = MaterialTheme.typography.bodyMedium,
                )
                Text(paymentStatusLabel(ride.paymentStatus), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                if (mapLedActiveRide) {
                    TextButton(
                        onClick = { rideDetailsExpanded = !rideDetailsExpanded },
                        modifier = Modifier.height(48.dp),
                    ) { Text(if (rideDetailsExpanded) translate(language, "Hide ride details", "Ocultar detalles del viaje") else translate(language, "More ride details", "Más detalles del viaje")) }
                    if (rideDetailsExpanded) {
                        ride.requestedDriverName?.let { Text(translate(language, "Requested driver · $it", "Conductor solicitado · $it"), style = MaterialTheme.typography.bodyMedium) }
                        if (ride.dispatchStatus != "cancelled_no_drivers") {
                            ride.cancellationReason?.let { Text(translate(language, "Cancellation reason · $it", "Motivo de cancelación · $it"), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error) }
                        }
                    }
                } else if (ride.dispatchStatus != "cancelled_no_drivers") {
                    ride.cancellationReason?.let { Text(translate(language, "Cancellation reason · $it", "Motivo de cancelación · $it"), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error) }
                }
            }

            val passengerSafetyVisible = !driverMode && ride.isOwnRequest == true && ride.status in activeRideStatuses
            val driverSafetyVisible = isAssignedDriver && ride.status in activeRideStatuses
            if (passengerSafetyVisible) {
                RideSafetyPanel(
                    graph = graph,
                    bookingId = bookingId,
                    passenger = true,
                )
            }
            if (passengerSafetyVisible || driverSafetyVisible) {
                QuickMessagesPanel(
                    bookingId = bookingId,
                    ownRole = if (driverSafetyVisible) "driver" else "passenger",
                    api = graph.api,
                    enabled = graph.config.rideMessagesEnabled,
                )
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
                        Text(translate(language, "Your driver", "Tu conductor"), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                        Row(horizontalArrangement = Arrangement.spacedBy(14.dp), verticalAlignment = Alignment.CenterVertically) {
                            if (photo != null) {
                                Image(
                                    bitmap = photo,
                                    contentDescription = translate(language, "Assigned driver photo", "Foto del conductor asignado"),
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
                                Text(translate(language, "From ${driver.hometown}", "De ${driver.hometown}"), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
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
                                    Text(translate(language, "PICKUP VEHICLE", "VEHÍCULO DE RECOGIDA"), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    Text("${driver.vehicle.color} ${driver.vehicle.make} ${driver.vehicle.model}", style = MaterialTheme.typography.titleMedium)
                                }
                                Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(translate(language, "PLATE", "PLACA"), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    Text(driver.licensePlate, style = MaterialTheme.typography.titleLarge)
                                }
                            }
                        }
                        if (driver.languages.isNotEmpty()) Text(translate(language, "Languages · ${driver.languages.joinToString()}", "Idiomas · ${driver.languages.joinToString()}"), style = MaterialTheme.typography.bodyMedium)
                        if (driver.drivingStory.isNotBlank()) Text(driver.drivingStory, style = MaterialTheme.typography.bodyMedium)
                    }
                }
            }

            if (!driverMode && ride.isOwnRequest == true && ride.status in setOf("pending", "requested") &&
                ride.paymentMethod in setOf("paypal", "venmo", "venmo_manual", "cash_app", "zelle") &&
                ride.paymentStatus !in setOf("authorized", "captured", "paid")) {
                key(ride.id, ride.paymentMethod) {
                    DirectRideCheckout(graph, ride.id, ride.paymentMethod ?: "") { refreshRide() }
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
                                actionError = cause.message ?: translate(language, "Card authorization could not be prepared. Refresh the ride and try again.", "No se pudo preparar la autorización de la tarjeta. Actualiza el viaje e inténtalo de nuevo.")
                            } finally {
                                paymentWorking = false
                            }
                        }
                    },
                    enabled = !paymentWorking && paymentIntent == null,
                    modifier = Modifier.fillMaxWidth().height(52.dp),
                ) { Text(if (paymentWorking) translate(language, "Preparing secure authorization…", "Preparando autorización segura…") else translate(language, "Continue card authorization", "Continuar autorización de tarjeta")) }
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
                                actionMessage = translate(language, "Card authorization confirmed. The request can now be offered to drivers.", "Autorización de tarjeta confirmada. La solicitud ya se puede ofrecer a conductores.")
                                refreshRide()
                            } else {
                                actionError = translate(language, "Stripe completed the card authorization. Steadlane is waiting for its signed confirmation; refresh before retrying.", "Stripe completó la autorización de la tarjeta. Steadlane espera su confirmación firmada; actualiza antes de reintentar.")
                                refreshRide()
                            }
                        }
                        NativePaymentOutcome.Cancelled -> actionMessage = translate(language, "Card authorization was canceled. The ride remains unavailable to drivers until payment is confirmed.", "Se canceló la autorización de la tarjeta. El viaje sigue sin estar disponible para conductores hasta confirmar el pago.")
                        NativePaymentOutcome.Failed -> actionError = translate(language, "Card authorization could not be confirmed. Refresh the ride and retry safely.", "No se pudo confirmar la autorización de la tarjeta. Actualiza el viaje y reintenta de forma segura.")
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
                                        if (!NavigationApps.launch(context, navTarget, preferred)) actionError = translate(language, "Could not open Google Maps.", "No se pudo abrir Google Maps.")
                                    }
                                    matchingPreferred != null -> {
                                        if (!NavigationApps.launch(context, navTarget, matchingPreferred.packageName)) {
                                            actionError = translate(language, "Could not open ${matchingPreferred.label}.", "No se pudo abrir ${matchingPreferred.label}.")
                                        }
                                    }
                                    installed.size == 1 -> {
                                        if (!NavigationApps.launch(context, navTarget, installed[0].packageName)) {
                                            actionError = translate(language, "Could not open ${installed[0].label}.", "No se pudo abrir ${installed[0].label}.")
                                        }
                                    }
                                    installed.isNotEmpty() -> {
                                        navApps = installed
                                        rememberNavChoice = false
                                        navDialogTarget = navTarget
                                    }
                                    else -> {
                                        if (!NavigationApps.launch(context, navTarget, null)) {
                                            actionError = translate(language, "No compatible navigation app was found on this phone.", "No se encontró una app de navegación compatible en este teléfono.")
                                        }
                                    }
                                }
                            },
                            modifier = Modifier.weight(1f).height(48.dp),
                        ) { Text(if (navTarget.isPickup) translate(language, "Navigate to pickup", "Navegar a la recogida") else translate(language, "Navigate to drop-off", "Navegar al destino")) }
                        if (NavigationApps.getPreferredPackage(context) != null) {
                            TextButton(
                                onClick = {
                                    val installed = NavigationApps.installedApps(context)
                                    if (installed.isNotEmpty()) {
                                        navApps = installed
                                        rememberNavChoice = true
                                        navDialogTarget = navTarget
                                    } else {
                                        actionError = translate(language, "No compatible navigation app was found on this phone.", "No se encontró una app de navegación compatible en este teléfono.")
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
                        title = { Text(translate(language, "Choose navigation app", "Elegir app de navegación")) },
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
                                                actionError = translate(language, "Could not open ${app.label}.", "No se pudo abrir ${app.label}.")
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
                                    Text(translate(language, "Remember my choice", "Recordar mi elección"), style = MaterialTheme.typography.bodyMedium)
                                }
                            }
                        },
                        confirmButton = {
                            TextButton(onClick = { navDialogTarget = null }) { Text(translate(language, "Cancel", "Cancelar")) }
                        },
                    )
                }

                if (graph.config.rideLifecycleEnabled && lifecycleNext != null) {
                    if (lifecycleNext == "in_progress" && ride.boardingPinRequired) {
                        Text(translate(language, "Ask the rider for their six-digit boarding PIN before starting.", "Pide al pasajero su PIN de abordaje de seis dígitos antes de iniciar."))
                        OutlinedTextField(
                            value = boardingPin,
                            onValueChange = { boardingPin = it.filter(Char::isDigit).take(6); actionError = null },
                            label = { Text(translate(language, "Rider boarding PIN", "PIN del pasajero")) },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.NumberPassword),
                            visualTransformation = PasswordVisualTransformation(),
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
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
                                    val updated = graph.api.updateLifecycle(ride.id, lifecycleNext, boardingPin.takeIf { lifecycleNext == "in_progress" && ride.boardingPinRequired })
                                    boardingPin = ""
                                    booking = updated
                                    if (updated.status in setOf("completed", "cancelled")) {
                                        DriverLocationService.stopLocal(context)
                                        sharing = false
                                        if (notificationEnabled) PassengerRideService.stop(context)
                                    }
                                    if (locationClearFailed) {
                                        actionError = translate(language, "Ride status updated. The service could not confirm clearing the last location before completion; refresh the ride and ask the passenger to refresh too.", "Estado del viaje actualizado. El servicio no pudo confirmar la limpieza de la última ubicación antes de completar; actualiza el viaje y pide al pasajero que también actualice.")
                                    } else {
                                        actionMessage = translate(language, "Ride status updated.", "Estado del viaje actualizado.")
                                    }
                                } catch (cause: Exception) {
                                    actionError = cause.message ?: translate(language, "Ride status could not be updated.", "No se pudo actualizar el estado del viaje.")
                                } finally {
                                    working = false
                                }
                            }
                        },
                        enabled = !working && (lifecycleNext != "in_progress" || !ride.boardingPinRequired || boardingPin.length == 6),
                        modifier = Modifier.fillMaxWidth().height(52.dp),
                    ) { Text(if (working) translate(language, "Updating ride…", "Actualizando viaje…") else lifecycleLabel ?: translate(language, "Update ride", "Actualizar viaje")) }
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
                                            actionMessage = translate(language, "Customer notified that you are currently on another ride.", "Se avisó al cliente que estás en otro viaje.")
                                        } catch (cause: Exception) {
                                            actionError = cause.message ?: translate(language, "Ride status could not be updated.", "No se pudo actualizar el estado del viaje.")
                                        } finally {
                                            working = false
                                        }
                                    }
                                },
                                enabled = !working,
                                modifier = Modifier.fillMaxWidth().height(48.dp),
                            ) { Text(translate(language, "Currently on a ride", "En otro viaje ahora")) }
                        } else {
                            Text(
                                translate(language, "Marked as currently on another ride. The customer was notified and can cancel for free until you tap that you’re on the way.", "Marcado como en otro viaje. Se avisó al cliente y puede cancelar sin costo hasta que marques que vas en camino."),
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    }
                } else if (!graph.config.rideLifecycleEnabled && ride.status in activeRideStatuses) {
                    FeatureClosed(translate(language, "Ride updates are closed", "Las actualizaciones de viaje están cerradas"), translate(language, "Driver status changes stay disabled until the lifecycle launch gate passes.", "Los cambios de estado del conductor siguen desactivados hasta que se active el ciclo de viaje."))
                }

                if (!graph.config.driverTrackingEnabled && ride.status in activeRideStatuses) {
                    FeatureClosed(translate(language, "Location sharing is closed", "El uso compartido de ubicación está cerrado"), translate(language, "Driver location sharing stays disabled until its launch gate passes.", "El uso compartido de ubicación del conductor sigue desactivado hasta que se active su función."))
                } else if (canShare) {
                    if (sharing) {
                        Text(translate(language, "Your location is being shared with this ride’s passenger.", "Tu ubicación se está compartiendo con el pasajero de este viaje."), style = MaterialTheme.typography.bodyMedium)
                        OutlinedButton(
                            onClick = {
                                scope.launch {
                                    val cleared = DriverLocationService.stopWithClear(context, graph.api, bookingId)
                                    sharing = false
                                    actionMessage = if (cleared) translate(language, "Location sharing stopped and the last point was cleared.", "Se detuvo el uso compartido y se borró el último punto.") else null
                                    actionError = if (cleared) null else translate(language, "Location sharing stopped on this device, but Steadlane could not confirm that the last location was cleared. Reconnect and try clearing it again.", "El uso compartido se detuvo en este dispositivo, pero Steadlane no pudo confirmar que se borró la última ubicación. Vuelve a conectarte e intenta borrarla de nuevo.")
                                }
                            },
                            modifier = Modifier.fillMaxWidth().height(48.dp),
                        ) { Text(translate(language, "Stop sharing and clear location", "Detener uso compartido y borrar ubicación")) }
                    } else {
                        Text(
                            translate(language, "Location is shared only for this active ride. You can stop and clear it at any time.", "La ubicación solo se comparte para este viaje activo. Puedes detenerla y borrarla cuando quieras."),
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
                                        .onSuccess { sharing = true; actionError = null; actionMessage = translate(language, "Location sharing started for this ride.", "Se compartió tu ubicación para este viaje.") }
                                        .onFailure { actionError = it.message ?: translate(language, "Location sharing could not start.", "No se pudo iniciar el uso compartido de ubicación.") }
                                } else {
                                    permissionLauncher.launch(missing.toTypedArray())
                                }
                            },
                            modifier = Modifier.fillMaxWidth().height(52.dp),
                        ) { Text(translate(language, "Start location sharing", "Iniciar uso compartido de ubicación")) }
                    }
                }

                val isPassengerOwnRide = !driverMode && ride.isOwnRequest == true
                ride.pickupDistanceMiles?.let { miles ->
                    val estCents = Math.round(miles * ride.pickupRatePerMile * 100.0).toLong().coerceIn(0L, 100_000L)
                    val shownCents = if (ride.status == "completed") ride.pickupFeeCents.toLong() else estCents
                    val approved = !ride.pickupFeeApprovedAt.isNullOrBlank()
                    val label = when {
                        ride.status == "completed" -> translate(language, "Pickup distance fee", "Cargo por distancia de recogida")
                        approved -> translate(language, "Pickup distance fee (approved)", "Cargo por distancia de recogida (aprobado)")
                        else -> translate(language, "Pickup distance fee (approval required)", "Cargo por distancia de recogida (requiere aprobación)")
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
                                            actionMessage = translate(language, "Pickup distance fee approved.", "Cargo por distancia de recogida aprobado.")
                                        } catch (cause: Exception) {
                                            actionError = cause.message ?: translate(language, "Pickup fee could not be approved.", "No se pudo aprobar el cargo por recogida.")
                                        } finally {
                                            working = false
                                        }
                                    }
                                },
                                enabled = !working,
                                modifier = Modifier.fillMaxWidth().height(48.dp),
                            ) { Text(translate(language, "Approve pickup fee (${formatMoneyCents(estCents, ride.currency)})", "Aprobar cargo por recogida (${formatMoneyCents(estCents, ride.currency)})")) }
                        } else if (isAssignedDriver) {
                            Text(
                                translate(language, "Waiting for passenger to approve the pickup distance fee before starting the ride.", "Esperando a que el pasajero apruebe el cargo por distancia de recogida antes de iniciar el viaje."),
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
                    val cancelButtonLabel = if (isAssignedDriver) translate(language, "Cancel and refund passenger", "Cancelar y reembolsar al pasajero") else translate(language, "Cancel ride", "Cancelar viaje")
                    val cancelMessage = when {
                        canCancelPending -> translate(language, "Cancel this ride request?", "¿Cancelar esta solicitud de viaje?")
                        isAssignedDriver -> translate(language, "Cancel this ride and refund the passenger ${formatMoneyCents(refundCents, ride.currency)}?", "¿Cancelar este viaje y reembolsar al pasajero ${formatMoneyCents(refundCents, ride.currency)}?")
                        feeCents == 0L && !ride.driverOnOtherRideAt.isNullOrBlank() ->
                            translate(language, "Your driver is currently finishing another ride. Cancel for free? Your refund will be ${formatMoneyCents(refundCents, ride.currency)}.", "Tu conductor está terminando otro viaje. ¿Cancelar sin costo? Tu reembolso será ${formatMoneyCents(refundCents, ride.currency)}.")
                        feeCents == 0L ->
                            translate(language, "Cancel for free? Your refund will be ${formatMoneyCents(refundCents, ride.currency)}.", "¿Cancelar sin costo? Tu reembolso será ${formatMoneyCents(refundCents, ride.currency)}.")
                        refundCents > 0L ->
                            translate(language, "Your driver has left for pickup. Cancel for a 50% fee of ${formatMoneyCents(feeCents, ride.currency)}? Your refund will be ${formatMoneyCents(refundCents, ride.currency)}.", "Tu conductor ya salió a la recogida. ¿Cancelar con un cargo del 50 % de ${formatMoneyCents(feeCents, ride.currency)}? Tu reembolso será ${formatMoneyCents(refundCents, ride.currency)}.")
                        else ->
                            translate(language, "Your driver has already arrived. Cancelling now charges the full fare (${formatMoneyCents(feeCents, ride.currency)}) with no refund. Cancel anyway?", "Tu conductor ya llegó. Cancelar ahora cobra la tarifa completa (${formatMoneyCents(feeCents, ride.currency)}) sin reembolso. ¿Cancelar de todos modos?")
                    }
                    OutlinedButton(
                        onClick = { showCancelDialog = true },
                        enabled = !working,
                        modifier = Modifier.fillMaxWidth().height(48.dp),
                    ) { Text(cancelButtonLabel) }
                    if (showCancelDialog) {
                        AlertDialog(
                            onDismissRequest = { if (!working) showCancelDialog = false },
                            title = { Text(if (isAssignedDriver) translate(language, "Cancel ride?", "¿Cancelar viaje?") else translate(language, "Cancel this ride?", "¿Cancelar este viaje?")) },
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
                                                    canCancelPending -> translate(language, "Ride request cancelled.", "Solicitud de viaje cancelada.")
                                                    refundCents > 0L -> translate(language, "Ride cancelled. Refund requested. Your bank may take time to post it.", "Viaje cancelado. Reembolso solicitado. Tu banco puede tardar en reflejarlo.")
                                                    else -> translate(language, "Ride cancelled. Full fare charged because the driver had already arrived.", "Viaje cancelado. Se cobró la tarifa completa porque el conductor ya había llegado.")
                                                }
                                            } catch (cause: Exception) {
                                                actionError = cause.message ?: translate(language, "Ride could not be cancelled. Refresh and try again.", "No se pudo cancelar el viaje. Actualiza e inténtalo de nuevo.")
                                                showCancelDialog = false
                                            } finally {
                                                working = false
                                            }
                                        }
                                    },
                                    enabled = !working,
                                ) { Text(translate(language, "Confirm cancel", "Confirmar cancelación")) }
                            },
                            dismissButton = {
                                TextButton(
                                    onClick = { showCancelDialog = false },
                                    enabled = !working,
                                ) { Text(translate(language, "Keep ride", "Conservar viaje")) }
                            },
                        )
                    }
                }
            }

            if (passengerCanTrack) {
                if (!graph.config.driverTrackingEnabled) {
                    FeatureClosed(translate(language, "Live tracking is closed", "El seguimiento en vivo está cerrado"), translate(language, "Live driver location and arrival estimates stay unavailable until the tracking launch gate passes.", "La ubicación del conductor y las estimaciones de llegada siguen sin estar disponibles hasta que se active el seguimiento."))
                } else {
                    Text(
                        translate(language, "Live ride updates", "Novedades del viaje en vivo"),
                        style = MaterialTheme.typography.headlineSmall,
                        modifier = Modifier.semantics { heading() },
                    )
                    Text(translate(language, "Updates refresh while this ride is open. Location appears only when the driver shares it.", "Las novedades se actualizan mientras el viaje está abierto. La ubicación aparece solo cuando el conductor la comparte."), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    if (trackingError != null) ErrorMessage(trackingError!!)
                    val liveTracking = tracking
                    if (liveTracking != null && ride.routeGeometry == null) {
                        FrostedOverlayPanel(blurEnabled = backdropBlurEnabled) {
                            Text(liveTracking.driverName?.takeIf(String::isNotBlank)?.let { translate(language, "Driver · $it", "Conductor · $it") } ?: translate(language, "Driver assigned", "Conductor asignado"), style = MaterialTheme.typography.titleMedium)
                            Text(formatDistance(liveTracking.distanceMeters), style = MaterialTheme.typography.headlineSmall)
                            Text(formatEta(liveTracking.etaSeconds), style = MaterialTheme.typography.bodyLarge)
                            Text(
                                liveTracking.location?.let { translate(language, "Last location update ${formatRideTime(it.recordedAt)}", "Última actualización de ubicación ${formatRideTime(it.recordedAt)}") } ?: translate(language, "Waiting for the driver to share a location.", "Esperando a que el conductor comparta su ubicación."),
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            if (liveTracking.etaUpdatedAt != null) Text(translate(language, "Arrival estimate updated ${formatRideTime(liveTracking.etaUpdatedAt)}", "Llegada estimada actualizada ${formatRideTime(liveTracking.etaUpdatedAt)}"), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    } else if (liveTracking == null && trackingError == null) {
                        LoadingMessage(translate(language, "Loading live ride updates…", "Cargando novedades del viaje en vivo…"))
                    }
                    if (ride.status in activeRideStatuses) {
                        notificationPermissionError?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }
                        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                            OutlinedButton(
                                onClick = { notificationLauncher.launch(Manifest.permission.POST_NOTIFICATIONS) },
                                modifier = Modifier.fillMaxWidth().height(48.dp),
                            ) { Text(translate(language, "Allow ride notifications", "Permitir notificaciones del viaje")) }
                        } else if (notificationEnabled) {
                            OutlinedButton(
                                onClick = { PassengerRideService.stop(context) },
                                modifier = Modifier.fillMaxWidth().height(48.dp),
                            ) { Text(translate(language, "Turn off ride notification", "Desactivar notificación del viaje")) }
                        } else {
                            OutlinedButton(
                                onClick = {
                                    enableAlerts()
                                },
                                modifier = Modifier.fillMaxWidth().height(48.dp),
                            ) { Text(translate(language, "Notify me with live updates", "Avisarme con novedades en vivo")) }
                        }
                    Text(translate(language, "Get alerts when your driver leaves, arrives, starts the trip, and completes your ride—including with the screen locked.", "Recibe avisos cuando tu conductor sale, llega, inicia el viaje y lo completa, incluso con la pantalla bloqueada."), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
            if (tracking?.activity?.isNotEmpty() == true) {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text(
                                translate(language, "Ride activity", "Actividad del viaje"),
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
                TextButton(onClick = { showSupport = true }, modifier = Modifier.height(48.dp)) { Text(translate(language, "Contact ride support", "Contactar soporte del viaje")) }
            }
            val bookAgainEligible = !driverMode && ride.isOwnRequest == true && onBookAgain != null &&
                ride.status in setOf("completed", "cancelled", "declined") &&
                ride.pickupLabel.isNotBlank() && ride.destinationLabel.isNotBlank()
            if (bookAgainEligible) {
                if (ride.stops.isEmpty()) {
                    Button(
                        onClick = { onBookAgain(ride) },
                        modifier = Modifier.fillMaxWidth().height(52.dp),
                    ) { Text(translate(language, "Book again", "Reservar de nuevo")) }
                } else {
                    OutlinedButton(
                        onClick = {},
                        enabled = false,
                        modifier = Modifier.fillMaxWidth().height(52.dp),
                    ) { Text(translate(language, "Book again", "Reservar de nuevo")) }
                    Text(
                        translate(language, BOOK_AGAIN_STOPS_REASON, "Reservar de nuevo no está disponible para viajes con paradas. Busca las direcciones otra vez para reservar un viaje similar."),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            val ownCompletedRide = !driverMode && ride.isOwnRequest == true && ride.status == "completed"
            if (ownCompletedRide) {
                SolidPanel {
                    Text(
                        translate(language, "Saved places", "Lugares guardados"),
                        style = MaterialTheme.typography.titleLarge,
                        modifier = Modifier.semantics { heading() },
                    )
                    Text(
                        translate(language, "Save a pickup or destination from this ride for faster booking.", "Guarda una recogida o un destino de este viaje para reservar más rápido."),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    savedPlaceMessage?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary) }
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(
                            onClick = {
                                savedPlaceTarget = "pickup"
                                savedPlaceLabel = ""
                                savedPlaceDialogError = null
                                savedPlaceMessage = null
                            },
                            modifier = Modifier.weight(1f).height(48.dp),
                        ) { Text(translate(language, "Save pickup", "Guardar recogida")) }
                        OutlinedButton(
                            onClick = {
                                savedPlaceTarget = "destination"
                                savedPlaceLabel = ""
                                savedPlaceDialogError = null
                                savedPlaceMessage = null
                            },
                            modifier = Modifier.weight(1f).height(48.dp),
                        ) { Text(translate(language, "Save destination", "Guardar destino")) }
                    }
                }
                savedPlaceTarget?.let { target ->
                    val isPickup = target == "pickup"
                    val address = if (isPickup) ride.pickupLabel else ride.destinationLabel
                    val geometry = ride.routeGeometry
                    AlertDialog(
                        onDismissRequest = {
                            if (!savedPlaceBusy) {
                                savedPlaceTarget = null
                                savedPlaceDialogError = null
                            }
                        },
                        title = {
                            Text(
                                if (isPickup) translate(language, "Save pickup", "Guardar recogida")
                                else translate(language, "Save destination", "Guardar destino")
                            )
                        },
                        text = {
                            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(address, style = MaterialTheme.typography.bodyMedium)
                                OutlinedTextField(
                                    value = savedPlaceLabel,
                                    onValueChange = {
                                        savedPlaceLabel = it.take(MAX_SAVED_PLACE_LABEL_LENGTH + 8)
                                        savedPlaceDialogError = null
                                    },
                                    label = { Text(translate(language, "Label", "Etiqueta")) },
                                    singleLine = true,
                                    enabled = !savedPlaceBusy,
                                    modifier = Modifier.fillMaxWidth(),
                                )
                                Text(
                                    translate(language, "Use a short name like Home or Work. You can save up to $MAX_SAVED_PLACES places.", "Usa un nombre corto como Casa o Trabajo. Puedes guardar hasta $MAX_SAVED_PLACES lugares."),
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                                savedPlaceDialogError?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error) }
                                if (savedPlaceBusy) {
                                    Text(translate(language, "Saving place…", "Guardando lugar…"), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }
                        },
                        confirmButton = {
                            TextButton(
                                onClick = {
                                    val rawLabel = savedPlaceLabel
                                    val normalizedLabel = normalizeSavedPlaceLabel(rawLabel)
                                    if (normalizedLabel == null) {
                                        savedPlaceDialogError = savedPlaceFailureMessage(language, SavedPlaceFailure.InvalidLabel)
                                    } else {
                                        val endpoint = rideEndpoint(geometry, forPickup = isPickup)
                                        if (endpoint == null) {
                                            savedPlaceDialogError = translate(language, "This ride does not have saved route details. Search for the address instead.", "Este viaje no tiene los datos de ruta guardados. Busca la dirección en su lugar.")
                                        } else {
                                            savedPlaceBusy = true
                                            savedPlaceDialogError = null
                                            scope.launch {
                                                try {
                                                    val place = graph.api.lookupCoordinates(endpoint.latitude, endpoint.longitude)
                                                    val existing = savedPlacesStore.load()
                                                    val failure = savedPlaceFailure(existing, rawLabel, place)
                                                    if (failure != null) {
                                                        savedPlaceDialogError = savedPlaceFailureMessage(language, failure)
                                                    } else {
                                                        val updated = addOrReplaceSavedPlace(existing, rawLabel, place)
                                                        if (updated == null) {
                                                            savedPlaceDialogError = savedPlaceFailureMessage(language, SavedPlaceFailure.InvalidPlace)
                                                        } else {
                                                            savedPlacesStore.save(updated)
                                                            savedPlaceTarget = null
                                                            savedPlaceLabel = ""
                                                            savedPlaceMessage = translate(language, "Saved “$normalizedLabel”.", "Se guardó “$normalizedLabel”.")
                                                        }
                                                    }
                                                } catch (cancelled: kotlinx.coroutines.CancellationException) {
                                                    throw cancelled
                                                } catch (cause: Exception) {
                                                    val fallback = translate(language, "We couldn’t look up that place. Check your connection and try again.", "No pudimos buscar ese lugar. Revisa tu conexión e inténtalo de nuevo.")
                                                    savedPlaceDialogError = (cause as? ApiException)?.message ?: fallback
                                                } finally {
                                                    savedPlaceBusy = false
                                                }
                                            }
                                        }
                                    }
                                },
                                enabled = !savedPlaceBusy,
                                modifier = Modifier.height(48.dp),
                            ) { Text(if (savedPlaceBusy) translate(language, "Saving…", "Guardando…") else translate(language, "Save", "Guardar")) }
                        },
                        dismissButton = {
                            TextButton(
                                onClick = {
                                    savedPlaceTarget = null
                                    savedPlaceDialogError = null
                                },
                                enabled = !savedPlaceBusy,
                                modifier = Modifier.height(48.dp),
                            ) { Text(translate(language, "Cancel", "Cancelar")) }
                        },
                    )
                }
            }
            if (!driverMode && ride.isOwnRequest == true) {
                RideCompletionActions(graph, ride) { updated -> booking = updated }
            }
            if (ride.status == "completed" && (isAssignedDriver || (!driverMode && ride.isOwnRequest == true))) {
                if (isAssignedDriver && graph.config.driverFeedbackEnabled) {
                    DriverRiderRatingPanel(graph, ride.id)
                }
                RideParticipantBlockPanel(graph, ride.id)
            }
            TextButton(onClick = ::refreshRide, enabled = !loading, modifier = Modifier.height(48.dp)) { Text(translate(language, "Refresh ride details", "Actualizar detalles del viaje")) }
        }
    }
}

@Composable
private fun DriverRiderRatingPanel(graph: AppGraph, bookingId: String) {
    val language = LocalAppLanguage.current
    val scope = rememberCoroutineScope()
    var loading by remember(bookingId) { mutableStateOf(true) }
    var loaded by remember(bookingId) { mutableStateOf(false) }
    var savedStars by remember(bookingId) { mutableStateOf<Int?>(null) }
    var selectedStars by remember(bookingId) { mutableStateOf(0) }
    var comment by remember(bookingId) { mutableStateOf("") }
    var busy by remember(bookingId) { mutableStateOf(false) }
    var error by remember(bookingId) { mutableStateOf<String?>(null) }
    var attempt by remember(bookingId) { mutableStateOf(0) }
    LaunchedEffect(bookingId, attempt) {
        loading = true
        error = null
        try {
            savedStars = graph.api.getRiderRating(bookingId)?.stars
            loaded = true
        } catch (cause: Exception) {
            loaded = false
            error = cause.message ?: translate(language, "Could not check the rider rating.", "No se pudo consultar la calificación del pasajero.")
        } finally {
            loading = false
        }
    }
    SolidPanel {
        Text(translate(language, "Rate your rider", "Califica a tu pasajero"), style = MaterialTheme.typography.titleLarge)
        when {
            loading -> LoadingMessage(translate(language, "Checking rating…", "Comprobando calificación…"))
            !loaded -> {
                error?.let { ErrorMessage(it) }
                TextButton(onClick = { attempt++ }, modifier = Modifier.height(48.dp)) {
                    Text(translate(language, "Try again", "Reintentar"))
                }
            }
            savedStars != null -> Text(
                "${"★".repeat(savedStars ?: 0)}${"☆".repeat(5 - (savedStars ?: 0))}",
                style = MaterialTheme.typography.headlineMedium,
                color = MaterialTheme.colorScheme.primary,
            )
            else -> {
                Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                    (1..5).forEach { stars ->
                        TextButton(
                            onClick = { selectedStars = stars; error = null },
                            enabled = !busy,
                            modifier = Modifier.size(52.dp).semantics {
                                contentDescription = translate(language, "Rate rider $stars out of 5 stars", "Califica al pasajero con $stars de 5 estrellas")
                            },
                        ) {
                            Text(if (selectedStars >= stars) "★" else "☆", style = MaterialTheme.typography.headlineMedium, color = MaterialTheme.colorScheme.primary)
                        }
                    }
                }
                OutlinedTextField(
                    value = comment,
                    onValueChange = { comment = it.take(1_000); error = null },
                    label = { Text(translate(language, "Comment (optional)", "Comentario (opcional)")) },
                    modifier = Modifier.fillMaxWidth(),
                    enabled = !busy,
                    minLines = 2,
                )
                error?.let { ErrorMessage(it) }
                Button(
                    onClick = {
                        busy = true
                        error = null
                        scope.launch {
                            try {
                                savedStars = graph.api.submitRiderRating(bookingId, selectedStars, comment).stars
                            } catch (cause: Exception) {
                                error = cause.message ?: translate(language, "Could not save the rating.", "No se pudo guardar la calificación.")
                            } finally {
                                busy = false
                            }
                        }
                    },
                    enabled = selectedStars in 1..5 && !busy,
                    modifier = Modifier.fillMaxWidth().height(48.dp),
                ) { Text(if (busy) translate(language, "Saving…", "Guardando…") else translate(language, "Submit rating", "Enviar calificación")) }
            }
        }
    }
}

@Composable
private fun RideParticipantBlockPanel(graph: AppGraph, bookingId: String) {
    val language = LocalAppLanguage.current
    val scope = rememberCoroutineScope()
    var dialog by remember(bookingId) { mutableStateOf(false) }
    var busy by remember(bookingId) { mutableStateOf(false) }
    var blocked by remember(bookingId) { mutableStateOf(false) }
    var error by remember(bookingId) { mutableStateOf<String?>(null) }
    SolidPanel {
        Text(translate(language, "Ride safety", "Seguridad del viaje"), style = MaterialTheme.typography.titleLarge)
        if (blocked) {
            Text(translate(language, "This participant has been blocked.", "Este participante se ha bloqueado."), color = MaterialTheme.colorScheme.primary)
        } else {
            error?.let { ErrorMessage(it) }
            OutlinedButton(onClick = { error = null; dialog = true }, modifier = Modifier.height(48.dp)) {
                Text(translate(language, "Block participant", "Bloquear participante"))
            }
        }
    }
    if (dialog) {
        AlertDialog(
            onDismissRequest = { if (!busy) dialog = false },
            title = { Text(translate(language, "Block this participant?", "¿Bloquear a este participante?")) },
            text = { Text(translate(language, "This prevents future matching with this participant.", "Esto evita futuras asignaciones con este participante.")) },
            confirmButton = {
                TextButton(
                    enabled = !busy,
                    onClick = {
                        busy = true
                        scope.launch {
                            try {
                                graph.api.blockRideParticipant(bookingId)
                                blocked = true
                                dialog = false
                            } catch (cause: Exception) {
                                error = cause.message ?: translate(language, "Could not block this participant.", "No se pudo bloquear a este participante.")
                                dialog = false
                            } finally {
                                busy = false
                            }
                        }
                    },
                ) { Text(if (busy) translate(language, "Blocking…", "Bloqueando…") else translate(language, "Block", "Bloquear")) }
            },
            dismissButton = {
                TextButton(onClick = { dialog = false }, enabled = !busy) { Text(translate(language, "Cancel", "Cancelar")) }
            },
        )
    }
}

@Composable
private fun LiveRideMapOverlay(
    tracking: RideTracking?,
    language: AppLanguage,
    blurEnabled: Boolean,
    modifier: Modifier = Modifier,
) {
    val liveTracking = tracking ?: return
    FrostedOverlayPanel(blurEnabled = blurEnabled, modifier = modifier) {
        Text(
            liveTracking.driverName?.takeIf(String::isNotBlank)?.let { translate(language, "Driver · $it", "Conductor · $it") } ?: translate(language, "Driver assigned", "Conductor asignado"),
            style = MaterialTheme.typography.titleMedium,
        )
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            RideMetricWell(
                label = translate(language, "To pickup", "A la recogida"),
                value = formatDistance(liveTracking.distanceMeters),
                modifier = Modifier.weight(1f),
            )
            RideMetricWell(
                label = translate(language, "Arrival estimate", "Llegada estimada"),
                value = formatEta(liveTracking.etaSeconds),
                modifier = Modifier.weight(1f),
            )
        }
        Text(
            liveTracking.location?.let { translate(language, "Location updated ${formatRideTime(it.recordedAt)}", "Ubicación actualizada ${formatRideTime(it.recordedAt)}") } ?: translate(language, "Waiting for the driver to share a location.", "Esperando a que el conductor comparta su ubicación."),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

@Composable
private fun RideSafetyPanel(
    graph: AppGraph,
    bookingId: String,
    passenger: Boolean,
) {
    val language = LocalAppLanguage.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var safety by remember(bookingId) { mutableStateOf<BookingSafety?>(null) }
    var loading by remember(bookingId) { mutableStateOf(false) }
    var error by remember(bookingId) { mutableStateOf<String?>(null) }
    var shareMessage by remember(bookingId) { mutableStateOf<String?>(null) }

    fun loadSafety() {
        if (loading) return
        loading = true
        error = null
        scope.launch {
            try {
                safety = graph.api.getBookingSafety(bookingId)
            } catch (cause: Exception) {
                error = cause.message ?: translate(language, "Boarding code is temporarily unavailable.", "El código de abordaje no está disponible temporalmente.")
            } finally {
                loading = false
            }
        }
    }

    LaunchedEffect(bookingId) { loadSafety() }

    SolidPanel {
        safety?.let { value ->
            value.boardingCode?.let { code ->
            Text(translate(language, "Boarding code", "Código de abordaje"), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
            Text(
                code,
                style = MaterialTheme.typography.displaySmall,
                modifier = Modifier.semantics {
                    contentDescription = translate(language, "Boarding code ${code.toCharArray().joinToString(" ")}", "Código de abordaje ${code.toCharArray().joinToString(" ")}")
                },
            )
            Text(
                if (passenger) translate(language, "Show this code to your driver before boarding.", "Muestra este código a tu conductor antes de subir.") else translate(language, "Ask the rider for this code before starting.", "Pide este código al pasajero antes de iniciar."),
                style = MaterialTheme.typography.bodyMedium,
            )
            }
            if (passenger) {
                OutlinedButton(
                    onClick = {
                        val shared = shareText(context, translate(language, "Share trip", "Compartir viaje"), translate(language, "Follow my Steadlane ride: ${value.shareUrl}", "Sigue mi viaje de Steadlane: ${value.shareUrl}"))
                        if (shared) {
                            shareMessage = null
                        } else {
                            copyText(context, translate(language, "Steadlane trip link", "Enlace del viaje de Steadlane"), value.shareUrl)
                            shareMessage = translate(language, "The share sheet did not open. Trip link copied instead.", "No se abrió el menú para compartir. Se copió el enlace del viaje.")
                        }
                    },
                    modifier = Modifier.fillMaxWidth().height(48.dp),
                ) { Text(translate(language, "Share trip", "Compartir viaje")) }
                value.shareExpiresAt?.let { expiresAt ->
                    Text(
                        translate(language, "Trip link expires ${formatRideTime(expiresAt)}.", "El enlace del viaje vence ${formatRideTime(expiresAt)}."),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                shareMessage?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary) }
            }
        }
        if (loading && safety == null) {
            Text(translate(language, "Loading boarding code…", "Cargando código de abordaje…"), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        error?.let { message ->
            Text(message, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
            TextButton(onClick = ::loadSafety, enabled = !loading, modifier = Modifier.height(48.dp)) { Text(translate(language, "Retry boarding code", "Reintentar código de abordaje")) }
        }
    }
}

@Composable
private fun DriverWaitTimerPanel(
    graph: AppGraph,
    ride: Booking,
    onUpdated: (now.steadlane.app.data.WaitTimerState) -> Unit,
) {
    val language = LocalAppLanguage.current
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
                    "start" -> translate(language, "Wait timer started.", "Temporizador de espera iniciado.")
                    "stop" -> translate(language, "Wait timer paused.", "Temporizador de espera pausado.")
                    else -> translate(language, "Wait time updated.", "Tiempo de espera actualizado.")
                }
            } catch (cause: Exception) {
                error = cause.message ?: translate(language, "Wait timer could not be updated.", "No se pudo actualizar el temporizador de espera.")
            } finally {
                busy = false
            }
        }
    }

    SolidPanel {
        Text(translate(language, "Stop wait timer", "Temporizador de espera"), style = MaterialTheme.typography.titleLarge)
        Text(
            "${formatWaitClock(totalSeconds)} · ${formatMoneyCents(liveFeeCents.toLong(), ride.currency)} (${formatMoneyCents(kotlin.math.round(ratePerMinute * 100.0).toLong(), ride.currency)}/min)",
            style = MaterialTheme.typography.headlineSmall,
        )
        Text(
            translate(language, "Tracks waiting time at a stop. Upfront card capture covers the quoted fare only; recorded wait adjustments are tracked on this ride and are not silently charged off-session.", "Registra el tiempo de espera en una parada. El cargo previo con tarjeta cubre solo la tarifa cotizada; los ajustes de espera registrados se anotan en este viaje y no se cobran en silencio fuera de sesión."),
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
                ) { Text(if (running) translate(language, "Pause timer", "Pausar temporizador") else translate(language, "Start wait timer", "Iniciar temporizador de espera")) }
            }
            OutlinedButton(
                onClick = {
                    adjustSeconds = totalSeconds
                    showAdjust = true
                },
                enabled = !busy,
                modifier = Modifier.weight(1f).height(48.dp),
            ) { Text(translate(language, "Adjust time", "Ajustar tiempo")) }
        }
    }

    if (showAdjust) {
        val previewFeeCents = kotlin.math.round((adjustSeconds / 60.0) * ratePerMinute * 100.0).toInt().coerceIn(0, 100_000)
        AlertDialog(
            onDismissRequest = { if (!busy) showAdjust = false },
            title = { Text(translate(language, "Adjust stop wait time", "Ajustar tiempo de espera en la parada")) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text(
                        "${formatWaitClock(adjustSeconds)} · ${formatMoneyCents(previewFeeCents.toLong(), ride.currency)}",
                        style = MaterialTheme.typography.headlineSmall,
                    )
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = { adjustSeconds = (adjustSeconds - 60).coerceAtLeast(0) }, modifier = Modifier.weight(1f)) { Text(translate(language, "-1 min", "-1 min")) }
                        OutlinedButton(onClick = { adjustSeconds = (adjustSeconds + 60).coerceAtMost(86_400) }, modifier = Modifier.weight(1f)) { Text(translate(language, "+1 min", "+1 min")) }
                    }
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedButton(onClick = { adjustSeconds = (adjustSeconds - 15).coerceAtLeast(0) }, modifier = Modifier.weight(1f)) { Text(translate(language, "-15 sec", "-15 s")) }
                        OutlinedButton(onClick = { adjustSeconds = (adjustSeconds + 15).coerceAtMost(86_400) }, modifier = Modifier.weight(1f)) { Text(translate(language, "+15 sec", "+15 s")) }
                    }
                    TextButton(onClick = { adjustSeconds = 0 }) { Text(translate(language, "Reset to 0:00", "Restablecer a 0:00")) }
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        showAdjust = false
                        runAction("adjust", adjustSeconds)
                    },
                    enabled = !busy,
                ) { Text(translate(language, "Save", "Guardar")) }
            },
            dismissButton = {
                TextButton(onClick = { showAdjust = false }, enabled = !busy) { Text(translate(language, "Cancel", "Cancelar")) }
            },
        )
    }
}

@Composable
private fun PassengerWaitSummaryPanel(ride: Booking) {
    val language = LocalAppLanguage.current
    val rate = ride.waitRatePerMinute ?: 0.30
    SolidPanel {
        Text(translate(language, "Stop wait time", "Tiempo de espera en la parada"), style = MaterialTheme.typography.titleMedium)
        Text(
            "${formatWaitClock(ride.waitSeconds)} · ${formatMoneyCents(ride.waitFeeCents.toLong(), ride.currency)} (${formatMoneyCents(kotlin.math.round(rate * 100.0).toLong(), ride.currency)}/min)",
            style = MaterialTheme.typography.titleLarge,
        )
        Text(
            if (!ride.waitStartedAt.isNullOrBlank()) translate(language, "Your driver’s stop wait timer is currently running.", "El temporizador de espera de tu conductor está activo.")
            else translate(language, "Recorded stop wait time for this ride. Upfront card capture covers the quoted fare only.", "Tiempo de espera registrado para este viaje. El cargo previo con tarjeta cubre solo la tarifa cotizada."),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

internal fun formatWaitClock(totalSeconds: Int): String {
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
    val language = LocalAppLanguage.current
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
    var receiptBusy by rememberSaveable(ride.id) { mutableStateOf(false) }
    var receiptMessage by rememberSaveable(ride.id) { mutableStateOf<String?>(null) }
    var receiptError by rememberSaveable(ride.id) { mutableStateOf<String?>(null) }
    var showReceiptFallback by rememberSaveable(ride.id) { mutableStateOf(false) }

    fun refreshTipStatus() {
        if (tipBusy) return
        tipBusy = true
        tipError = null
        scope.launch {
            try {
                tip = graph.api.getBookingTip(ride.id)
            } catch (cause: Exception) {
                tipError = cause.message ?: translate(language, "Tip status could not be loaded.", "No se pudo cargar el estado de la propina.")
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
                .onFailure { tipError = it.message ?: translate(language, "Tip status could not be loaded.", "No se pudo cargar el estado de la propina.") }
            tipBusy = false
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        SolidPanel {
            Text(translate(language, "Ride receipt", "Recibo del viaje"), style = MaterialTheme.typography.titleLarge)
            Text(
                "${ride.pickupLabel} → ${ride.destinationLabel}",
                style = MaterialTheme.typography.bodyMedium,
            )
            ride.fareTotalCents?.let { total ->
                Text(translate(language, "Fare total: ${formatMoneyCents(total, ride.currency)}", "Tarifa total: ${formatMoneyCents(total, ride.currency)}"), style = MaterialTheme.typography.titleMedium)
            }
            if (ride.waitSeconds > 0) {
                Text(
                    translate(language, "Recorded stop wait: ${formatWaitClock(ride.waitSeconds)} (${formatMoneyCents(ride.waitFeeCents.toLong(), ride.currency)})", "Espera registrada en parada: ${formatWaitClock(ride.waitSeconds)} (${formatMoneyCents(ride.waitFeeCents.toLong(), ride.currency)})"),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Text(
                translate(language, "Payment status: ${ride.paymentStatus?.replace('_', ' ') ?: "Unavailable"}", "Estado de pago: ${ride.paymentStatus?.replace('_', ' ') ?: "No disponible"}"),
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            OutlinedButton(
                onClick = {
                    if (!shareText(context, translate(language, "Share receipt", "Compartir recibo"), buildRideReceiptText(ride))) {
                        receiptMessage = translate(language, "The share sheet did not open. Try again.", "No se abrió el menú para compartir. Inténtalo de nuevo.")
                    }
                },
                modifier = Modifier.fillMaxWidth().height(48.dp),
            ) { Text(translate(language, "Share receipt", "Compartir recibo")) }
            OutlinedButton(
                onClick = {
                    if (receiptBusy) return@OutlinedButton
                    receiptBusy = true
                    receiptMessage = null
                    receiptError = null
                    scope.launch {
                        try {
                            graph.api.sendBookingReceipt(ride.id)
                            receiptMessage = translate(language, "Receipt sent to your email.", "Recibo enviado a tu correo.")
                        } catch (cause: Exception) {
                            val code = (cause as? ApiException)?.code
                            receiptError = if (code == "email_not_configured") {
                                translate(language, "Email receipts are not set up yet.", "Los recibos por correo aún no están configurados.")
                            } else {
                                cause.message ?: translate(language, "The receipt email could not be sent.", "No se pudo enviar el recibo por correo.")
                            }
                            showReceiptFallback = true
                        } finally {
                            receiptBusy = false
                        }
                    }
                },
                enabled = !receiptBusy,
                modifier = Modifier.fillMaxWidth().height(48.dp),
            ) { Text(if (receiptBusy) translate(language, "Sending receipt…", "Enviando recibo…") else translate(language, "Email receipt", "Enviar recibo por correo")) }
            receiptMessage?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary) }
        }
        if (showReceiptFallback) {
            AlertDialog(
                onDismissRequest = { showReceiptFallback = false },
                title = { Text(translate(language, "Receipt was not emailed", "El recibo no se envió por correo")) },
                text = { Text((receiptError ?: translate(language, "The receipt email could not be sent.", "No se pudo enviar el recibo por correo.")) + translate(language, " You can share or copy this receipt instead.", " Puedes compartir o copiar este recibo en su lugar.")) },
                confirmButton = {
                    TextButton(
                        onClick = {
                            showReceiptFallback = false
                            if (!shareText(context, translate(language, "Share receipt", "Compartir recibo"), buildRideReceiptText(ride))) {
                                copyText(context, translate(language, "Steadlane receipt", "Recibo de Steadlane"), buildRideReceiptText(ride))
                                receiptMessage = translate(language, "Receipt copied to the clipboard.", "Recibo copiado al portapapeles.")
                            }
                        },
                        modifier = Modifier.height(48.dp),
                    ) { Text(translate(language, "Share receipt", "Compartir recibo")) }
                },
                dismissButton = {
                    TextButton(onClick = { showReceiptFallback = false }, modifier = Modifier.height(48.dp)) { Text(translate(language, "Close", "Cerrar")) }
                },
            )
        }
        if (!graph.config.driverFeedbackEnabled) {
            FeatureClosed(translate(language, "Ride ratings are closed", "Las calificaciones de viaje están cerradas"), translate(language, "A rating can be left here after the feedback launch gate passes.", "Aquí se podrá dejar una calificación cuando se active la función de comentarios."))
        } else {
            SolidPanel {
                Text(translate(language, "Rate your driver", "Califica a tu conductor"), style = MaterialTheme.typography.titleLarge)
                if (ride.hasRated) {
                    Text(translate(language, "Your rating", "Tu calificación"), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text("${"★".repeat(ride.myRatingStars ?: 0)}${"☆".repeat(5 - (ride.myRatingStars ?: 0))}", style = MaterialTheme.typography.headlineMedium, color = MaterialTheme.colorScheme.primary)
                } else {
                    Text(translate(language, "How was your ride? Your star rating is public; your comment is visible only to your driver.", "¿Cómo fue tu viaje? Tu calificación con estrellas es pública; tu comentario solo lo ve tu conductor."), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                        (1..5).forEach { stars ->
                            TextButton(
                                onClick = { selectedStars = stars; ratingError = null },
                                enabled = !ratingBusy,
                                modifier = Modifier.size(52.dp).semantics { contentDescription = translate(language, "Rate driver $stars out of 5 stars", "Califica al conductor con $stars de 5 estrellas") },
                            ) { Text(if (selectedStars >= stars) "★" else "☆", style = MaterialTheme.typography.headlineMedium, color = MaterialTheme.colorScheme.primary) }
                        }
                    }
                    OutlinedTextField(
                        value = comment,
                        onValueChange = { comment = it.take(1_000); ratingError = null },
                        modifier = Modifier.fillMaxWidth(),
                        label = { Text(translate(language, "Private comment for your driver", "Comentario privado para tu conductor")) },
                        supportingText = { Text(translate(language, "${comment.length} / 1,000 · optional", "${comment.length} / 1,000 · opcional")) },
                        minLines = 3,
                        enabled = !ratingBusy,
                    )
                    ratingError?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error) }
                    ratingMessage?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary) }
                    Button(
                        onClick = {
                            if (selectedStars !in 1..5) {
                                ratingError = translate(language, "Choose one to five stars before submitting.", "Elige de una a cinco estrellas antes de enviar.")
                            } else {
                                ratingBusy = true
                                ratingError = null
                                scope.launch {
                                    try {
                                        val saved = graph.api.submitRideRating(ride.id, selectedStars, comment)
                                        onUpdated(ride.copy(hasRated = true, myRatingStars = saved.stars))
                                        ratingMessage = translate(language, "Thanks. Your rating was saved.", "Gracias. Tu calificación se guardó.")
                                    } catch (cause: Exception) {
                                        ratingError = cause.message ?: translate(language, "Your rating could not be saved. Refresh the ride and try again.", "No se pudo guardar tu calificación. Actualiza el viaje e inténtalo de nuevo.")
                                    } finally {
                                        ratingBusy = false
                                    }
                                }
                            }
                        },
                        enabled = !ratingBusy && !ride.hasRated,
                        modifier = Modifier.fillMaxWidth().height(50.dp),
                    ) { Text(if (ratingBusy) translate(language, "Saving rating…", "Guardando calificación…") else translate(language, "Submit rating", "Enviar calificación")) }
                }
            }
        }

        if (!graph.config.driverTipsEnabled || !graph.config.stripePaymentsEnabled) {
            FeatureClosed(translate(language, "Tips are closed", "Las propinas están cerradas"), translate(language, "Post-ride test tips stay disabled until card and driver payout checks pass.", "Las propinas de prueba posteriores al viaje siguen desactivadas hasta que se completen las verificaciones de tarjeta y pagos al conductor."))
        } else {
            SolidPanel {
                Text(translate(language, "Leave a tip", "Dejar propina"), style = MaterialTheme.typography.titleLarge)
                Text(translate(language, "Tips are optional and appear only after the ride is complete. The full tip goes to your driver; Steadlane covers processing fees.", "Las propinas son opcionales y aparecen solo al completar el viaje. El total de la propina va a tu conductor; Steadlane cubre las comisiones de procesamiento."), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                tipError?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error) }
                tipMessage?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary) }
                when {
                    tipBusy && tip == null -> LoadingMessage(translate(language, "Checking tip status…", "Comprobando estado de la propina…"))
                    tip?.status == "transferred" -> Text(translate(language, "Tip sent · ${tip?.amountCents?.let { formatMoneyCents(it.toLong(), tip?.currency ?: "USD") } ?: "amount unavailable"}", "Propina enviada · ${tip?.amountCents?.let { formatMoneyCents(it.toLong(), tip?.currency ?: "USD") } ?: "monto no disponible"}"), style = MaterialTheme.typography.titleMedium)
                    tip?.status == "pending" || tip?.status == "transfer_pending" -> {
                        Text(translate(language, "Your tip is processing. No second payment will be requested.", "Tu propina está en proceso. No se pedirá un segundo pago."), style = MaterialTheme.typography.bodyMedium)
                        TextButton(onClick = ::refreshTipStatus, enabled = !tipBusy, modifier = Modifier.height(48.dp)) {
                            Text(if (tipBusy) translate(language, "Checking tip…", "Comprobando propina…") else translate(language, "Check tip status", "Comprobar estado de la propina"))
                        }
                    }
                    tip?.status == "reconciliation_required" -> Text(translate(language, "This tip needs a payout review. Do not submit another tip; contact Steadlane support.", "Esta propina necesita una revisión de pago. No envíes otra propina; contacta con soporte de Steadlane."), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
                    tip?.status == "refunded" -> Text(translate(language, "This tip was refunded.", "Esta propina fue reembolsada."), style = MaterialTheme.typography.bodyMedium)
                    tip?.status == "failed" -> Text(translate(language, "The tip payment failed and was not transferred. You can try again.", "El pago de la propina falló y no se transfirió. Puedes intentarlo de nuevo."), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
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
                            label = { Text(translate(language, "Tip amount in dollars", "Monto de la propina en dólares")) },
                            supportingText = { Text(translate(language, "$0.50–$100.00 · test card payment", "$0.50–$100.00 · pago de prueba con tarjeta")) },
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
                                    tipError = translate(language, "Choose a tip from $0.50 to $100.00.", "Elige una propina de $0.50 a $100.00.")
                                } else {
                                    tipBusy = true
                                    tipError = null
                                    scope.launch {
                                        try {
                                            tipPayment = graph.api.createTipPaymentIntent(ride.id, cents)
                                        } catch (cause: Exception) {
                                            tipError = cause.message ?: translate(language, "The test tip could not be started.", "No se pudo iniciar la propina de prueba.")
                                        } finally {
                                            tipBusy = false
                                        }
                                    }
                                }
                            },
                            enabled = !tipBusy && tipPayment == null && (tip == null || tip?.status == "failed"),
                            modifier = Modifier.fillMaxWidth().height(50.dp),
                        ) { Text(if (tipBusy) translate(language, "Preparing secure tip…", "Preparando propina segura…") else translate(language, "Continue to secure tip", "Continuar a propina segura")) }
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
                                        "transferred" -> translate(language, "Tip sent. Thank you.", "Propina enviada. Gracias.")
                                        "failed" -> translate(language, "The tip payment failed and was not transferred. You can try again.", "El pago de la propina falló y no se transfirió. Puedes intentarlo de nuevo.")
                                        "refunded" -> translate(language, "The tip was refunded.", "La propina fue reembolsada.")
                                        "reconciliation_required" -> translate(language, "The tip needs a payout review. Do not submit another tip; contact Steadlane support.", "La propina necesita una revisión de pago. No envíes otra propina; contacta con soporte de Steadlane.")
                                        else -> translate(language, "Stripe completed the test payment. The driver transfer is still confirming; check the status again later.", "Stripe completó el pago de prueba. La transferencia al conductor aún se está confirmando; revisa el estado más tarde.")
                                    }
                                } catch (cause: Exception) {
                                    tipError = cause.message ?: translate(language, "Tip status could not be confirmed.", "No se pudo confirmar el estado de la propina.")
                                } finally {
                                    tipBusy = false
                                }
                            }
                            NativePaymentOutcome.Cancelled -> tipMessage = translate(language, "Tip payment was canceled. No tip was sent.", "Se canceló el pago de la propina. No se envió ninguna propina.")
                            NativePaymentOutcome.Failed -> tipError = translate(language, "Tip payment could not be confirmed. Try again if the ride still shows no tip.", "No se pudo confirmar el pago de la propina. Inténtalo de nuevo si el viaje aún no muestra propina.")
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
    val language = LocalAppLanguage.current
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
                error = cause.message ?: translate(language, "Support requests could not be loaded.", "No se pudieron cargar las solicitudes de soporte.")
            } finally {
                loading = false
            }
        }
    }
    LaunchedEffect(bookingId, graph.config.supportTicketsEnabled) { loadTickets() }

    ScreenContent(modifier = Modifier.verticalScroll(rememberScrollState())) {
        if (onBack != null) TextButton(onClick = onBack, modifier = Modifier.height(48.dp)) { Text(translate(language, "Back to ride", "Volver al viaje")) }
        ScreenHeading(
            translate(language, "Support", "Soporte"),
            if (bookingId == null) translate(language, "Contact support", "Contactar soporte") else translate(language, "Ride support", "Soporte del viaje"),
            if (bookingId == null) translate(language, "Use the private conversation below to message Steadlane support.", "Usa la conversación privada de abajo para escribir a soporte de Steadlane.") else translate(language, "Your private support conversation is linked to this ride.", "Tu conversación privada de soporte está vinculada a este viaje."),
        )
        OutlinedButton(
            onClick = { context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:911"))) },
            modifier = Modifier.fillMaxWidth().height(48.dp),
        ) { Text(translate(language, "Emergency? Call 911", "¿Emergencia? Llama al 911")) }
        if (graph.config.supportAssistantEnabled) {
            SupportAssistantPanel(graph, bookingId)
        } else {
            FeatureClosed(translate(language, "AI support is closed", "El soporte con IA está cerrado"), translate(language, "Email support@steadlane.now for help. An assistant and owner escalation will appear here after support is enabled.", "Escribe a support@steadlane.now para recibir ayuda. Un asistente y la escalación al propietario aparecerán aquí cuando se active el soporte."))
        }
        if (graph.config.supportTicketsEnabled) {
        Text(
            translate(language, "Previous support tickets", "Tickets de soporte anteriores"),
            style = MaterialTheme.typography.headlineSmall,
            modifier = Modifier.semantics { heading() },
        )
        if (loading && tickets == null) LoadingMessage(translate(language, "Loading support requests…", "Cargando solicitudes de soporte…"))
        error?.let { ErrorMessage(it, ::loadTickets) }
        val rows = tickets.orEmpty()
        if (!loading && error == null && rows.isEmpty()) EmptyMessage(translate(language, "No previous support tickets", "No hay tickets de soporte anteriores"), translate(language, "New messages are saved in the private conversation above.", "Los mensajes nuevos se guardan en la conversación privada de arriba."))
        rows.forEachIndexed { index, ticket ->
            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Text("${localizedSupportCategory(ticket.category, language)} · ${localizedSupportStatus(ticket.status, language)}", style = MaterialTheme.typography.titleMedium)
                Text(ticket.message, style = MaterialTheme.typography.bodyMedium)
                Text(translate(language, "Submitted ${formatRideTime(ticket.createdAt)}", "Enviado ${formatRideTime(ticket.createdAt)}"), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (index != rows.lastIndex) Divider(color = MaterialTheme.colorScheme.outlineVariant)
        }
        } else {
            FeatureClosed(translate(language, "Support requests are closed", "Las solicitudes de soporte están cerradas"), translate(language, "Email support@steadlane.now for help. If someone is in immediate danger, call 911.", "Escribe a support@steadlane.now para recibir ayuda. Si alguien está en peligro inmediato, llama al 911."))
        }
    }
}

@Composable
private fun SupportAssistantPanel(graph: AppGraph, bookingId: String?) {
    val language = LocalAppLanguage.current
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
                error = cause.message ?: translate(language, "Support conversation could not be refreshed.", "No se pudo actualizar la conversación de soporte.")
            } finally {
                loading = false
            }
        }
    }

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(
            translate(language, "AI support", "Soporte con IA"),
            style = MaterialTheme.typography.titleLarge,
            modifier = Modifier.semantics { heading() },
        )
        Text(translate(language, "Your message is saved in a private conversation. A human review may be requested; email acceptance is reported after sending. For immediate danger, call 911.", "Tu mensaje se guarda en una conversación privada. Se puede pedir una revisión humana; la aceptación del correo se informa después de enviar. Si hay peligro inmediato, llama al 911."), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        status?.let { Text("${translate(language, "Conversation", "Conversación")} · ${localizedSupportStatus(it, language)}", style = MaterialTheme.typography.labelLarge, color = if (it == "escalated") MaterialTheme.colorScheme.tertiary else MaterialTheme.colorScheme.primary) }
        alertDeliveryStatus?.let { deliveryStatus ->
            val deliveryCopy = when (deliveryStatus) {
                "accepted" -> translate(language, "Your message was saved. Resend accepted the owner alert email for sending; delivery is not confirmed.", "Tu mensaje se guardó. El reenvío aceptó el correo de alerta al propietario para envío; la entrega no está confirmada.")
                "already_accepted" -> translate(language, "Your message was saved. Resend had already accepted the owner alert email for sending; delivery is not confirmed.", "Tu mensaje se guardó. El reenvío ya había aceptado el correo de alerta al propietario para envío; la entrega no está confirmada.")
                "pending" -> translate(language, "Your message was saved. Its owner alert is queued for sending; email acceptance is not confirmed yet. Retry the same message to check again.", "Tu mensaje se guardó. Su alerta al propietario está en cola para envío; aún no se confirma la aceptación del correo. Reintenta el mismo mensaje para comprobar de nuevo.")
                "not_configured" -> translate(language, "Your message was saved, but owner alert email is not configured. You can retry the same message later; do not assume the owner has seen it.", "Tu mensaje se guardó, pero el correo de alerta al propietario no está configurado. Puedes reintentar el mismo mensaje más tarde; no supongas que el propietario lo vio.")
                "failed", "unknown" -> translate(language, "Your message was saved, but email acceptance could not be confirmed. Retry the same message; do not assume the owner has seen it.", "Tu mensaje se guardó, pero no se pudo confirmar la aceptación del correo. Reintenta el mismo mensaje; no supongas que el propietario lo vio.")
                else -> translate(language, "Your message was saved. No owner alert was needed for this reply.", "Tu mensaje se guardó. No se necesitó alerta al propietario para esta respuesta.")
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
                                "user" -> translate(language, "You", "Tú")
                                "owner" -> translate(language, "Steadlane support", "Soporte de Steadlane")
                                else -> translate(language, "Support assistant", "Asistente de soporte")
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
            EmptyMessage(translate(language, "No support conversation yet", "Aún no hay conversación de soporte"), translate(language, "Send a message to start a private conversation.", "Envía un mensaje para iniciar una conversación privada."))
        }
        if (conversationId != null) TextButton(onClick = ::refreshConversation, enabled = !loading, modifier = Modifier.height(48.dp)) { Text(if (loading) translate(language, "Refreshing conversation…", "Actualizando conversación…") else translate(language, "Refresh owner replies", "Actualizar respuestas del propietario")) }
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
            label = { Text(translate(language, "Message support", "Mensaje a soporte")) },
            supportingText = { Text(translate(language, "${input.length} / 2,000 characters", "${input.length} / 2000 caracteres")) },
            minLines = 3,
            maxLines = 6,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            enabled = !sending,
        )
        error?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error) }
        if (emergency) {
            Text(translate(language, "This may need immediate help. Contact emergency services now.", "Esto puede requerir ayuda inmediata. Contacta ahora con los servicios de emergencia."), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error)
            OutlinedButton(onClick = { context.startActivity(Intent(Intent.ACTION_DIAL, Uri.parse("tel:911"))) }, modifier = Modifier.fillMaxWidth().height(48.dp)) { Text(translate(language, "Call 911", "Llamar al 911")) }
        }
        Button(
            onClick = {
                val safeMessage = input.trim()
                if (safeMessage.length !in 1..2_000) {
                    error = translate(language, "Write a message from 1 to 2,000 characters.", "Escribe un mensaje de 1 a 2000 caracteres.")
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
                            error = cause.message ?: translate(language, "Support could not send that message. Retry to reuse the same message ID.", "Soporte no pudo enviar ese mensaje. Reintenta para usar el mismo ID de mensaje.")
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
                    sending -> translate(language, "Sending to support…", "Enviando a soporte…")
                    pendingMessageId != null && alertDeliveryStatus in setOf("pending", "not_configured", "failed", "unknown") -> translate(language, "Retry owner alert", "Reintentar alerta al propietario")
                    status == "escalated" -> translate(language, "Send follow-up", "Enviar seguimiento")
                    else -> translate(language, "Send to support", "Enviar a soporte")
                },
            )
        }
    }
}

@Composable
private fun OwnerSupportInbox(graph: AppGraph, onBack: (() -> Unit)?) {
    val language = LocalAppLanguage.current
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
                error = cause.message ?: translate(language, "Owner support queue could not be loaded.", "No se pudo cargar la cola de soporte del propietario.")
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
            error = cause.message ?: translate(language, "Support conversation could not be loaded.", "No se pudo cargar la conversación de soporte.")
        }
    }

    ScreenContent(modifier = Modifier.verticalScroll(rememberScrollState())) {
        if (onBack != null) TextButton(onClick = onBack, modifier = Modifier.height(48.dp)) { Text(translate(language, "Back", "Atrás")) }
        ScreenHeading(translate(language, "Owner support", "Soporte del propietario"), translate(language, "Support inbox", "Bandeja de soporte"), translate(language, "Review escalated conversations and reply to riders.", "Revisa conversaciones escaladas y responde a los pasajeros."))
        if (!graph.config.supportAssistantEnabled) {
            FeatureClosed(translate(language, "Support inbox is closed", "La bandeja de soporte está cerrada"), translate(language, "Owner replies stay unavailable while support is disabled.", "Las respuestas del propietario siguen deshabilitadas mientras el soporte esté desactivado."))
            return@ScreenContent
        }
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            androidx.compose.foundation.layout.Box {
                OutlinedButton(onClick = { menuExpanded = true }, modifier = Modifier.height(48.dp)) { Text(ownerQueueFilterLabel(statusFilter, language)) }
                DropdownMenu(expanded = menuExpanded, onDismissRequest = { menuExpanded = false }) {
                    listOf("open", "escalated", "resolved").forEach { option ->
                        DropdownMenuItem(text = { Text(localizedSupportStatus(option, language)) }, onClick = { statusFilter = option; menuExpanded = false })
                    }
                }
            }
            TextButton(onClick = ::loadQueue, enabled = !loading, modifier = Modifier.height(48.dp)) { Text(if (loading) translate(language, "Loading…", "Cargando…") else translate(language, "Refresh", "Actualizar")) }
        }
        if (loading && conversations == null) LoadingMessage(translate(language, "Loading owner support queue…", "Cargando cola de soporte del propietario…"))
        error?.let { ErrorMessage(it, ::loadQueue) }
        val rows = conversations.orEmpty()
        if (!loading && error == null && rows.isEmpty()) EmptyMessage(translate(language, "No ${statusFilter} conversations", when (statusFilter) { "open" -> "No hay conversaciones abiertas"; "escalated" -> "No hay conversaciones escaladas"; else -> "No hay conversaciones resueltas" }), translate(language, "New AI escalations will appear here.", "Las nuevas escalaciones de IA aparecerán aquí."))
        rows.forEach { item ->
            TextButton(
                onClick = { selectedId = item.id; error = null },
                modifier = Modifier.fillMaxWidth().height(64.dp),
            ) {
                Column(modifier = Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(item.fullName ?: item.email ?: translate(language, "Rider", "Pasajero"), style = MaterialTheme.typography.titleMedium)
                    Text("${localizedSupportStatus(item.status, language)} · ${formatRideTime(item.lastActivityAt)}", style = MaterialTheme.typography.bodySmall)
                }
            }
            Divider(color = MaterialTheme.colorScheme.outlineVariant)
        }
        conversation?.let { selected ->
            SolidPanel {
                Text(localizedSupportStatus(selected.status, language), style = MaterialTheme.typography.titleLarge)
                selected.bookingId?.let { Text(translate(language, "Ride · $it", "Viaje · $it"), style = MaterialTheme.typography.labelMedium) }
                selected.messages.forEach { item ->
                    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text(localizedSupportSender(item.sender, language), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                        Text(item.message, style = MaterialTheme.typography.bodyMedium)
                        Text(formatRideTime(item.createdAt), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    Divider(color = MaterialTheme.colorScheme.outlineVariant)
                }
                OutlinedTextField(
                    value = reply,
                    onValueChange = { reply = it.take(2_000); error = null },
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text(translate(language, "Reply to rider", "Responder al pasajero")) },
                    minLines = 3,
                    enabled = !busy,
                )
                Button(
                    onClick = {
                        val text = reply.trim()
                        if (text.isEmpty()) error = translate(language, "Write a reply before sending.", "Escribe una respuesta antes de enviar.")
                        else {
                            busy = true
                            scope.launch {
                                try {
                                    graph.api.replyToAdminSupportConversation(selected.id, text)
                                    reply = ""
                                    conversation = graph.api.getAdminSupportConversation(selected.id)
                                } catch (cause: Exception) {
                                    error = cause.message ?: translate(language, "The reply could not be sent.", "No se pudo enviar la respuesta.")
                                } finally {
                                    busy = false
                                }
                            }
                        }
                    },
                    enabled = !busy && reply.trim().isNotEmpty(),
                    modifier = Modifier.fillMaxWidth().height(50.dp),
                ) { Text(if (busy) translate(language, "Sending reply…", "Enviando respuesta…") else translate(language, "Send reply", "Enviar respuesta")) }
                OutlinedButton(
                    onClick = {
                        busy = true
                        scope.launch {
                            try {
                                conversation = graph.api.updateAdminSupportConversationStatus(selected.id, if (selected.status == "resolved") "open" else "resolved")
                                loadQueue()
                            } catch (cause: Exception) {
                                error = cause.message ?: translate(language, "Conversation status could not be updated.", "No se pudo actualizar el estado de la conversación.")
                            } finally {
                                busy = false
                            }
                        }
                    },
                    enabled = !busy,
                    modifier = Modifier.fillMaxWidth().height(48.dp),
                ) { Text(if (selected.status == "resolved") translate(language, "Reopen conversation", "Reabrir conversación") else translate(language, "Mark resolved", "Marcar como resuelta")) }
            }
        }
        error?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }
    }
}

@Composable
private fun HelpAndSafetyPanel() {
    val language = LocalAppLanguage.current
    val context = LocalContext.current
    var message by remember { mutableStateOf<String?>(null) }
    SolidPanel {
        Text(
            translate(language, "Help and safety", "Ayuda y seguridad"),
            style = MaterialTheme.typography.titleLarge,
            modifier = Modifier.semantics { heading() },
        )
        Text(
            translate(language, "Questions about an account, ride, or payment? Email support@steadlane.now. If you are in immediate danger, call 911.", "¿Tienes preguntas sobre una cuenta, un viaje o un pago? Escribe a support@steadlane.now. Si estás en peligro inmediato, llama al 911."),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        OutlinedButton(
            onClick = {
                if (!openSupportEmail(context)) message = translate(language, "No email app was found. Email support@steadlane.now.", "No se encontró una app de correo. Escribe a support@steadlane.now.")
            },
            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
        ) { Text(translate(language, "Email support", "Escribir a soporte")) }
        OutlinedButton(
            onClick = {
                if (!dialPhone(context, "911")) message = translate(language, "No phone app was found. Call 911 from another phone.", "No se encontró una app de teléfono. Llama al 911 desde otro teléfono.")
            },
            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
        ) { Text(translate(language, "Call 911 for an emergency", "Llamar al 911 en una emergencia")) }
        message?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error) }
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
    val language = LocalAppLanguage.current
    var selectedName by rememberSaveable(profile.id, initialSection?.name) {
        mutableStateOf(initialSection?.name)
    }
    val section = SettingsSection.entries.firstOrNull { it.name == selectedName }
        ?.takeIf { (it != SettingsSection.OWNER && it != SettingsSection.FARES) || profile.pricingAdmin }
    var ownerSupportOpen by rememberSaveable(profile.id) { mutableStateOf(false) }
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var exportBusy by rememberSaveable(profile.id) { mutableStateOf(false) }
    var exportMessage by rememberSaveable(profile.id) { mutableStateOf<String?>(null) }
    var exportError by rememberSaveable(profile.id) { mutableStateOf<String?>(null) }

    fun downloadAccountData() {
        if (exportBusy) return
        exportBusy = true
        exportMessage = null
        exportError = null
        scope.launch {
            try {
                val json = graph.api.getAccountExportJson()
                val file = withContext(Dispatchers.IO) {
                    val directory = File(context.cacheDir, "exports").apply { mkdirs() }
                    val target = File(directory, "steadlane-data-export.json")
                    target.writeText(json)
                    target
                }
                val uri = FileProvider.getUriForFile(context, "${context.packageName}.fileprovider", file)
                if (shareFile(context, uri, translate(language, "Share Steadlane data export", "Compartir exportación de datos de Steadlane"), "application/json")) {
                    exportMessage = translate(language, "Your data export is ready to share or save.", "Tu exportación de datos está lista para compartir o guardar.")
                } else {
                    copyText(context, translate(language, "Steadlane data export", "Exportación de datos de Steadlane"), json)
                    exportMessage = translate(language, "No share app was found. Your data export was copied to the clipboard.", "No se encontró una app para compartir. Tu exportación de datos se copió al portapapeles.")
                }
            } catch (cause: Exception) {
                exportError = cause.message ?: translate(language, "Your data export could not be prepared. Try again.", "No se pudo preparar tu exportación de datos. Inténtalo de nuevo.")
            } finally {
                exportBusy = false
            }
        }
    }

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
                    Text(translate(language, "All settings", "Todos los ajustes"))
                }
                SettingsSectionHeading(section.label, section.description)
            }
            when (section) {
                null -> {
                    SettingsSectionHeading(translate(language, "Settings", "Ajustes"), translate(language, "Make Steadlane work the way you want.", "Haz que Steadlane funcione a tu manera."))
                    SettingsSection.entries
                        .filter { (it != SettingsSection.OWNER && it != SettingsSection.FARES) || profile.pricingAdmin }
                        .forEach { option -> SettingsTile(option) { selectedName = option.name } }
                    HelpAndSafetyPanel()
                }
                SettingsSection.APPEARANCE -> AppearanceSettingsPanel()
                SettingsSection.ACCOUNT -> {
                    SolidPanel {
                        Text(profile.fullName?.takeIf(String::isNotBlank) ?: translate(language, "Name not set", "Nombre no definido"), style = MaterialTheme.typography.headlineSmall)
                        Text(profile.email ?: translate(language, "Email not available", "Correo no disponible"), style = MaterialTheme.typography.bodyLarge)
                        Text(
                            if (profile.role == "driver") translate(language, "Driver + passenger access", "Acceso de conductor y pasajero") else translate(language, "Passenger only", "Solo pasajero"),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                    }
                    OutlinedButton(onClick = onRefresh, enabled = !refreshing, modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp)) {
                        Text(if (refreshing) translate(language, "Refreshing account…", "Actualizando cuenta…") else translate(language, "Refresh account", "Actualizar cuenta"))
                    }
                    SolidPanel {
                        Text(
                            translate(language, "Your data", "Tus datos"),
                            style = MaterialTheme.typography.titleLarge,
                            modifier = Modifier.semantics { heading() },
                        )
                        Text(
                            translate(language, "Download a copy of your account and ride data as a JSON file. To request account deletion, email support. Steadlane confirms your identity and keeps records the law requires.", "Descarga una copia de tus datos de cuenta y viajes en un archivo JSON. Para pedir la eliminación de tu cuenta, escribe a soporte. Steadlane confirma tu identidad y conserva los registros que exige la ley."),
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        OutlinedButton(
                            onClick = ::downloadAccountData,
                            enabled = !exportBusy,
                            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                        ) { Text(if (exportBusy) translate(language, "Preparing data export…", "Preparando exportación de datos…") else translate(language, "Download my data", "Descargar mis datos")) }
                        OutlinedButton(
                            onClick = {
                                exportError = null
                                exportMessage = null
                                if (!openSupportEmail(context, translate(language, "Account deletion request", "Solicitud de eliminación de cuenta"))) {
                                    exportError = translate(language, "No email app was found. Email support@steadlane.now to request deletion.", "No se encontró una app de correo. Escribe a support@steadlane.now para pedir la eliminación.")
                                }
                            },
                            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
                        ) { Text(translate(language, "Request account deletion", "Solicitar eliminación de cuenta")) }
                        exportMessage?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary) }
                        exportError?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error) }
                    }
                    Button(onClick = onSignOut, modifier = Modifier.fillMaxWidth().heightIn(min = 52.dp)) { Text(translate(language, "Sign out", "Cerrar sesión")) }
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
                    ) { Text(translate(language, "Open owner support inbox", "Abrir bandeja de soporte del propietario")) }
                }
            }
        }
    }
}

@Composable
private fun OwnerTipReconciliationPanel(graph: AppGraph) {
    val language = LocalAppLanguage.current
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
                error = cause.message ?: translate(language, "Tip transfer review could not be loaded.", "No se pudo cargar la revisión de transferencias de propinas.")
            } finally {
                loading = false
            }
        }
    }

    LaunchedEffect(graph.api) { refresh() }
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        ScreenHeading(translate(language, "Owner tools", "Herramientas del propietario"), translate(language, "Tip transfer review", "Revisión de transferencias de propinas"), translate(language, "Inspect tips that need manual reconciliation.", "Revisa propinas que necesitan conciliación manual."))
        Text(
            translate(language, "Review only. This screen does not retry, refund, or change a Stripe transfer.", "Solo revisión. Esta pantalla no reintenta, reembolsa ni cambia una transferencia de Stripe."),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        TextButton(onClick = ::refresh, enabled = !loading, modifier = Modifier.height(48.dp)) { Text(translate(language, "Refresh review queue", "Actualizar cola de revisión")) }
        if (loading && items == null) LoadingMessage(translate(language, "Loading tip review queue…", "Cargando cola de revisión de propinas…"))
        error?.let { ErrorMessage(it, title = translate(language, "Tip review unavailable", "Revisión de propinas no disponible"), retry = ::refresh) }
        items?.let { records ->
            if (records.isEmpty()) {
                EmptyMessage(translate(language, "No tips need review", "No hay propinas que revisar"), translate(language, "Stripe tip reconciliation records will appear here if an exception occurs.", "Los registros de conciliación de propinas de Stripe aparecerán aquí si ocurre una excepción."))
            } else {
                records.forEachIndexed { index, record ->
                    Column(verticalArrangement = Arrangement.spacedBy(5.dp), modifier = Modifier.fillMaxWidth()) {
                        Text(translate(language, "Ride ending ${record.bookingId.takeLast(8)}", "Viaje que termina en ${record.bookingId.takeLast(8)}"), style = MaterialTheme.typography.titleMedium)
                        Text(formatMoneyCents(record.amountCents, "USD"), style = MaterialTheme.typography.headlineSmall)
                        Text(tipReconciliationLabel(record.lastError, language), style = MaterialTheme.typography.bodyMedium)
                        Text(translate(language, "Updated ${formatRideTime(record.updatedAt)}", "Actualizado ${formatRideTime(record.updatedAt)}"), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        record.paymentIntentId?.let { Text(translate(language, "Payment reference: $it", "Referencia de pago: $it"), style = MaterialTheme.typography.bodySmall) }
                        record.transferId?.let { Text(translate(language, "Transfer reference: $it", "Referencia de transferencia: $it"), style = MaterialTheme.typography.bodySmall) }
                    }
                    if (index != records.lastIndex) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                }
            }
        }
    }
}

private fun tipReconciliationLabel(code: String?, language: AppLanguage): String = when (code) {
    "stripe_unavailable" -> translate(language, "Stripe did not confirm the transfer.", "Stripe no confirmó la transferencia.")
    "transfer_invalid_response" -> translate(language, "Stripe returned transfer details that need review.", "Stripe devolvió datos de transferencia que necesitan revisión.")
    "storage_unavailable" -> translate(language, "The transfer may have completed, but the saved status needs review.", "La transferencia puede haberse completado, pero el estado guardado necesita revisión.")
    "late_success_after_closed" -> translate(language, "A successful payment arrived after the attempt was closed.", "Un pago exitoso llegó después de cerrar el intento.")
    "max_attempts" -> translate(language, "Automatic retries stopped after the retry limit.", "Los reintentos automáticos se detuvieron al alcanzar el límite.")
    "retry_window_expired" -> translate(language, "Automatic retries stopped after the retry window.", "Los reintentos automáticos se detuvieron al vencer el plazo.")
    "refund_requires_review" -> translate(language, "A Stripe refund needs manual transfer review.", "Un reembolso de Stripe necesita revisión manual de la transferencia.")
    else -> translate(language, "The tip needs manual review.", "La propina necesita revisión manual.")
}

private fun localizedSupportCategory(value: String, language: AppLanguage): String = when (value.lowercase()) {
    "safety" -> translate(language, "Safety", "Seguridad")
    "ride" -> translate(language, "Ride", "Viaje")
    "payment" -> translate(language, "Payment", "Pago")
    "account" -> translate(language, "Account", "Cuenta")
    "other" -> translate(language, "Other", "Otro")
    else -> value.replace('_', ' ').replaceFirstChar { it.uppercase() }
}

private fun localizedSupportStatus(value: String, language: AppLanguage): String = when (value.lowercase()) {
    "open" -> translate(language, "Open", "Abierta")
    "pending" -> translate(language, "Pending", "Pendiente")
    "in_progress" -> translate(language, "In progress", "En progreso")
    "waiting" -> translate(language, "Waiting", "En espera")
    "escalated" -> translate(language, "Escalated", "Escalada")
    "resolved" -> translate(language, "Resolved", "Resuelta")
    "closed" -> translate(language, "Closed", "Cerrada")
    else -> value.replace('_', ' ').replaceFirstChar { it.uppercase() }
}

private fun localizedSupportSender(value: String, language: AppLanguage): String = when (value.lowercase()) {
    "user" -> translate(language, "You", "Tú")
    "owner" -> translate(language, "Steadlane support", "Soporte de Steadlane")
    else -> translate(language, "Support assistant", "Asistente de soporte")
}

private fun ownerQueueFilterLabel(value: String, language: AppLanguage): String = when (value) {
    "open" -> translate(language, "Open requests", "Solicitudes abiertas")
    "escalated" -> translate(language, "Escalated requests", "Solicitudes escaladas")
    else -> translate(language, "Resolved requests", "Solicitudes resueltas")
}

private fun localizedAccessApplicationStatus(value: String, language: AppLanguage): String = when (value.lowercase()) {
    "pending" -> translate(language, "Pending", "Pendiente")
    "approved" -> translate(language, "Approved", "Aprobada")
    "declined" -> translate(language, "Declined", "Rechazada")
    else -> value.replace('_', ' ').replaceFirstChar { it.uppercase() }
}

@Composable
private fun DriverAccessApplicationPanel(
    graph: AppGraph,
    onRefreshProfile: () -> Unit,
    canRequest: Boolean,
) {
    val language = LocalAppLanguage.current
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
                error = cause.message ?: translate(language, "Driver access status could not be loaded.", "No se pudo cargar el estado del acceso de conductor.")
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
                confirmation = translate(language, "Your request was sent for owner review.", "Tu solicitud se envió para revisión del propietario.")
            } catch (cause: Exception) {
                error = cause.message ?: translate(language, "The driver access request could not be sent.", "No se pudo enviar la solicitud de acceso de conductor.")
            } finally {
                submitting = false
            }
        }
    }

    LaunchedEffect(graph.api) { loadApplication() }

    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(translate(language, "Driver access", "Acceso de conductor"), style = MaterialTheme.typography.titleLarge)
        Text(
            translate(language, "Request driver access using your existing account. This request does not collect license, insurance, or background-check documents. If approved, you still choose separately whether to appear in the customer driver list.", "Solicita acceso de conductor con tu cuenta actual. Esta solicitud no recopila documentos de licencia, seguro ni antecedentes. Si se aprueba, aún eliges por separado si apareces en la lista de conductores para clientes."),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )

        if (loading && !loaded) LoadingMessage(translate(language, "Loading driver access status…", "Cargando estado del acceso de conductor…"))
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
                EmptyMessage(translate(language, "No driver access request", "Sin solicitud de acceso de conductor"), translate(language, "You can request driver access with your current account details.", "Puedes solicitar acceso de conductor con los datos de tu cuenta actual."))
            } else {
                Text(translate(language, "Driver app access is enabled.", "El acceso a la app para conductor está habilitado."), style = MaterialTheme.typography.bodyMedium)
                Text(
                    translate(language, "Your driver listing remains separately controlled in your driver profile.", "Tu presencia en la lista de conductores se controla por separado en tu perfil de conductor."),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        } else if (current != null) {
            Text(
                when (current.status) {
                    "pending" -> translate(language, "Request pending", "Solicitud pendiente")
                    "approved" -> translate(language, "Request approved", "Solicitud aprobada")
                    else -> translate(language, "Request declined", "Solicitud rechazada")
                },
                style = MaterialTheme.typography.headlineSmall,
                color = if (current.status == "declined") MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.primary,
            )
            Text(translate(language, "Submitted ${formatRideTime(current.submittedAt)}", "Enviado ${formatRideTime(current.submittedAt)}"), style = MaterialTheme.typography.bodyMedium)
            when (current.status) {
                "pending" -> Text(
                    translate(language, "An owner will review the request. You can refresh this screen to check for an update.", "Un propietario revisará la solicitud. Puedes actualizar esta pantalla para ver si hay cambios."),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                "approved" -> Text(
                    translate(language, "Driver and passenger modes are available. Directory listing remains off until you enable it in your driver profile.", "Los modos de conductor y pasajero están disponibles. La presencia en el directorio sigue desactivada hasta que la actives en tu perfil de conductor."),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                "declined" -> Text(
                    translate(language, "This request was declined. You may submit another request with your current account details.", "Esta solicitud fue rechazada. Puedes enviar otra con los datos de tu cuenta actual."),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (current.checksAttested && current.attestedAt != null) {
                Text(
                    translate(language, "The owner recorded an off-app check attestation ${formatRideTime(current.attestedAt)}. Steadlane stores no check documents.", "El propietario registró una atestación de verificación fuera de la app ${formatRideTime(current.attestedAt)}. Steadlane no guarda documentos de verificación."),
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            if (current.history.isNotEmpty()) {
                TextButton(
                    onClick = { historyExpanded = !historyExpanded },
                    modifier = Modifier.height(48.dp),
                ) { Text(if (historyExpanded) translate(language, "Hide request history", "Ocultar historial de solicitudes") else translate(language, "Show request history", "Mostrar historial de solicitudes")) }
                if (historyExpanded) {
                    current.history.asReversed().forEachIndexed { index, entry ->
                        Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            Text(
                                "${localizedAccessApplicationStatus(entry.status, language)} · ${translate(language, "submission", "envío")} ${entry.submissionNumber}",
                                style = MaterialTheme.typography.bodyMedium,
                            )
                            Text(formatRideTime(entry.createdAt), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            if (entry.checksAttested && entry.attestedAt != null) {
                                Text(translate(language, "Owner check attestation recorded", "Atestación de verificación del propietario registrada"), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                        if (index < current.history.lastIndex) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                    }
                    if (current.historyHasMore) {
                        Text(translate(language, "Older request history is not shown here.", "El historial de solicitudes anterior no se muestra aquí."), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }

        if (loaded && canRequest && (current == null || current.status == "declined")) {
            Button(
                onClick = ::submitApplication,
                enabled = !loading && !submitting,
                modifier = Modifier.fillMaxWidth().height(52.dp),
            ) { Text(if (submitting) translate(language, "Sending request…", "Enviando solicitud…") else if (current == null) translate(language, "Request driver access", "Solicitar acceso de conductor") else translate(language, "Apply again", "Solicitar de nuevo")) }
        } else if (current?.status == "approved") {
            OutlinedButton(
                onClick = onRefreshProfile,
                modifier = Modifier.fillMaxWidth().height(48.dp),
            ) { Text(translate(language, "Refresh account access", "Actualizar acceso de la cuenta")) }
        }
        if (loading && loaded) Text(translate(language, "Refreshing request status…", "Actualizando estado de la solicitud…"), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        if (current != null) {
            TextButton(onClick = ::loadApplication, enabled = !loading && !submitting, modifier = Modifier.height(48.dp)) { Text(translate(language, "Refresh request status", "Actualizar estado de la solicitud")) }
        }
    }
}

@Composable
private fun OwnerDriverAccessApplications(graph: AppGraph) {
    val language = LocalAppLanguage.current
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
                error = cause.message ?: translate(language, "Driver access requests could not be loaded.", "No se pudieron cargar las solicitudes de acceso de conductor.")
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
                val accountName = application.fullName?.takeIf(String::isNotBlank) ?: application.email ?: translate(language, "this account", "esta cuenta")
                confirmation = if (decision == "approved") {
                    translate(language, "Driver app access approved for $accountName. Directory listing remains separate.", "Acceso a la app de conductor aprobado para $accountName. La presencia en el directorio sigue siendo independiente.")
                } else {
                    translate(language, "Request declined for $accountName.", "Solicitud rechazada para $accountName.")
                }
                if (reloadAfterReview) nextCursor = null
            } catch (cause: Exception) {
                error = cause.message ?: translate(language, "The driver access decision could not be saved.", "No se pudo guardar la decisión de acceso de conductor.")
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
        Text(translate(language, "Driver access requests", "Solicitudes de acceso de conductor"), style = MaterialTheme.typography.titleLarge)
        Text(
            translate(language, "Approving grants app access only. Confirm the required checks were completed outside Steadlane; no documents are collected or stored here. Drivers must separately opt in to the customer list.", "Aprobar solo otorga acceso a la app. Confirma que las verificaciones requeridas se completaron fuera de Steadlane; aquí no se recopilan ni guardan documentos. Los conductores deben aceptar por separado aparecer en la lista de clientes."),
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
            label = { Text(translate(language, "Search pending requests", "Buscar solicitudes pendientes")) },
            singleLine = true,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = { loadApplications(reset = true) }),
            enabled = !loading && savingApplicationId == null,
        )
        OutlinedButton(
            onClick = { loadApplications(reset = true) },
            enabled = !loading && savingApplicationId == null,
            modifier = Modifier.fillMaxWidth().height(48.dp),
        ) { Text(if (loading && applications == null) translate(language, "Searching requests…", "Buscando solicitudes…") else translate(language, "Search requests", "Buscar solicitudes")) }

        if (loading && applications == null) LoadingMessage(translate(language, "Loading driver access requests…", "Cargando solicitudes de acceso de conductor…"))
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
            EmptyMessage(translate(language, "No pending driver requests", "No hay solicitudes de conductor pendientes"), translate(language, "New requests that match this search will appear here.", "Las solicitudes nuevas que coincidan con esta búsqueda aparecerán aquí."))
        } else if (!loading && error == null && loadedSearch == null && rows.isEmpty()) {
            EmptyMessage(translate(language, "No pending driver requests", "No hay solicitudes de conductor pendientes"), translate(language, "Requests will appear here when passengers ask for driver access.", "Las solicitudes aparecerán aquí cuando los pasajeros pidan acceso de conductor."))
        }
        rows.forEachIndexed { index, application ->
            if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Text(application.fullName?.takeIf(String::isNotBlank) ?: translate(language, "Name not set", "Nombre no definido"), style = MaterialTheme.typography.titleMedium)
                Text(application.email ?: translate(language, "Email unavailable", "Correo no disponible"), style = MaterialTheme.typography.bodyMedium)
                Text(translate(language, "Submitted ${formatRideTime(application.submittedAt)}", "Enviado ${formatRideTime(application.submittedAt)}"), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(
                    if (application.emailConfirmedAt != null) translate(language, "Email confirmed", "Correo confirmado") else translate(language, "Email not confirmed. Approval is unavailable.", "Correo no confirmado. La aprobación no está disponible."),
                    style = MaterialTheme.typography.bodySmall,
                    color = if (application.emailConfirmedAt != null) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.error,
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = { attestationApplication = application; checksAttested = false },
                        enabled = application.emailConfirmedAt != null && savingApplicationId == null && !loading,
                        modifier = Modifier.weight(1f).height(48.dp),
                    ) { Text(if (savingApplicationId == application.id) translate(language, "Saving…", "Guardando…") else translate(language, "Review and approve", "Revisar y aprobar")) }
                    OutlinedButton(
                        onClick = { review(application, "declined", false) },
                        enabled = savingApplicationId == null && !loading,
                        modifier = Modifier.weight(1f).height(48.dp),
                    ) { Text(translate(language, "Decline", "Rechazar")) }
                }
            }
        }
        if (loading && applications != null) LoadingMessage(translate(language, "Loading more requests…", "Cargando más solicitudes…"))
        if (nextCursor != null) {
            OutlinedButton(
                onClick = { loadApplications(reset = false) },
                enabled = !loading && savingApplicationId == null,
                modifier = Modifier.fillMaxWidth().height(48.dp),
            ) { Text(translate(language, "Load more requests", "Cargar más solicitudes")) }
        }
    }

    attestationApplication?.let { application ->
        DriverChecksAttestationDialog(
            accountName = application.fullName?.takeIf(String::isNotBlank) ?: application.email ?: translate(language, "this account", "esta cuenta"),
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
    val language = LocalAppLanguage.current
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(translate(language, "Confirm driver checks", "Confirmar verificaciones del conductor")) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text(translate(language, "Before granting driver access to $accountName, confirm that you completed the checks outside Steadlane.", "Antes de otorgar acceso de conductor a $accountName, confirma que completaste las verificaciones fuera de Steadlane."))
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .toggleable(value = checked, role = Role.Checkbox, onValueChange = onCheckedChange),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Checkbox(checked = checked, onCheckedChange = null)
                    Text(translate(language, "I confirm the license, auto insurance, and background checks were reviewed outside Steadlane.", "Confirmo que la licencia, el seguro de auto y los antecedentes se revisaron fuera de Steadlane."))
                }
                Text(translate(language, "Steadlane does not collect or store those documents. This grants app access and does not display a public verification badge.", "Steadlane no recopila ni guarda esos documentos. Esto otorga acceso a la app y no muestra una insignia pública de verificación."), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        },
        confirmButton = {
            TextButton(onClick = onConfirm, enabled = checked) { Text(translate(language, "Approve driver access", "Aprobar acceso de conductor")) }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text(translate(language, "Cancel", "Cancelar")) }
        },
    )
}

@Composable
private fun OwnerAccountRoleManager(
    graph: AppGraph,
    ownerId: String,
    onRefreshOwnerProfile: () -> Unit,
) {
    val language = LocalAppLanguage.current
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
                error = cause.message ?: translate(language, "Accounts could not be loaded.", "No se pudieron cargar las cuentas.")
            } finally {
                loading = false
            }
        }
    }

    fun saveAccountRole(account: AdminAccount, role: String, attested: Boolean) {
        if (loading || savingAccountId != null || account.role == role) return
        if (account.emailConfirmedAt.isNullOrBlank()) {
            error = translate(language, "Confirm this account’s email before changing its access.", "Confirma el correo de esta cuenta antes de cambiar su acceso.")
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
                val accessLabel = if (updated.role == "driver") translate(language, "Driver + passenger", "Conductor + pasajero") else translate(language, "Passenger only", "Solo pasajero")
                val targetName = updated.fullName?.takeIf(String::isNotBlank) ?: updated.email ?: translate(language, "this account", "esta cuenta")
                confirmation = translate(language, "Access updated for $targetName: $accessLabel.", "Acceso actualizado para $targetName: $accessLabel.")
                if (updated.id == ownerId) onRefreshOwnerProfile()
            } catch (cause: Exception) {
                error = cause.message ?: translate(language, "Account access could not be updated.", "No se pudo actualizar el acceso de la cuenta.")
            } finally {
                savingAccountId = null
            }
        }
    }

    fun changeAccountRole(account: AdminAccount, role: String) {
        if (loading || savingAccountId != null || account.role == role) return
        if (role == "driver") {
            if (account.emailConfirmedAt.isNullOrBlank()) {
                error = translate(language, "Confirm this account’s email before changing its access.", "Confirma el correo de esta cuenta antes de cambiar su acceso.")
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
        ScreenHeading(translate(language, "Owner tools", "Herramientas del propietario"), translate(language, "Account access", "Acceso de cuentas"), translate(language, "Search for an account and choose passenger-only access or driver and passenger access.", "Busca una cuenta y elige acceso solo de pasajero o acceso de conductor y pasajero."))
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
            label = { Text(translate(language, "Search by name or email", "Buscar por nombre o correo")) },
            singleLine = true,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.None, imeAction = ImeAction.Search),
            keyboardActions = KeyboardActions(onSearch = { loadAccounts(reset = true) }),
            enabled = !loading && savingAccountId == null,
        )
        OutlinedButton(
            onClick = { loadAccounts(reset = true) },
            enabled = !loading && savingAccountId == null,
            modifier = Modifier.fillMaxWidth().height(48.dp),
        ) { Text(if (loading && accounts == null) translate(language, "Searching accounts…", "Buscando cuentas…") else translate(language, "Search accounts", "Buscar cuentas")) }

        if (loading && accounts == null) LoadingMessage(translate(language, "Loading accounts…", "Cargando cuentas…"))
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
            EmptyMessage(translate(language, "No matching accounts", "No hay cuentas coincidentes"), translate(language, "Try a different name or email address.", "Prueba con otro nombre o dirección de correo."))
        } else if (!loading && error == null && loadedSearch == null && rows.isEmpty()) {
            EmptyMessage(translate(language, "Search for an account", "Buscar una cuenta"), translate(language, "Enter a name or email address, then search to view account access.", "Escribe un nombre o correo y busca para ver el acceso de la cuenta."))
        }
        rows.forEachIndexed { index, account ->
            if (index > 0) HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                Text(account.fullName ?: translate(language, "Name not set", "Nombre no definido"), style = MaterialTheme.typography.titleMedium)
                Text(account.email ?: translate(language, "Email unavailable", "Correo no disponible"), style = MaterialTheme.typography.bodyMedium)
                val verified = !account.emailConfirmedAt.isNullOrBlank()
                Text(
                    if (verified) translate(language, "Email confirmed", "Correo confirmado") else translate(language, "Email not confirmed. Confirm it before granting driver access.", "Correo no confirmado. Confírmalo antes de otorgar acceso de conductor."),
                    style = MaterialTheme.typography.bodySmall,
                    color = if (verified) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.error,
                )
                androidx.compose.foundation.layout.Box {
                    OutlinedButton(
                        onClick = { roleMenuAccountId = account.id },
                        enabled = verified && savingAccountId == null && !loading,
                        modifier = Modifier.fillMaxWidth().height(48.dp).semantics {
                            val accountName = account.fullName?.takeIf(String::isNotBlank) ?: account.email ?: translate(language, "account", "cuenta")
                            val currentAccess = if (account.role == "driver") translate(language, "Driver and passenger", "Conductor y pasajero") else translate(language, "Passenger only", "Solo pasajero")
                            contentDescription = translate(language, "Change access for $accountName. Current setting: $currentAccess.", "Cambiar acceso de $accountName. Configuración actual: $currentAccess.")
                        },
                    ) {
                        Text(
                            when {
                                savingAccountId == account.id -> translate(language, "Saving access…", "Guardando acceso…")
                                account.role == "driver" -> translate(language, "Driver + passenger", "Conductor + pasajero")
                                else -> translate(language, "Passenger only", "Solo pasajero")
                            },
                        )
                    }
                    DropdownMenu(
                        expanded = roleMenuAccountId == account.id,
                        onDismissRequest = { roleMenuAccountId = null },
                    ) {
                        DropdownMenuItem(
                            text = { Text(translate(language, "Passenger only", "Solo pasajero")) },
                            onClick = { changeAccountRole(account, "passenger") },
                            enabled = account.role != "passenger" && savingAccountId == null,
                        )
                        DropdownMenuItem(
                            text = { Text(translate(language, "Driver + passenger", "Conductor + pasajero")) },
                            onClick = { changeAccountRole(account, "driver") },
                            enabled = account.role != "driver" && savingAccountId == null,
                        )
                    }
                }
            }
        }
        if (loading && accounts != null) LoadingMessage(translate(language, "Loading more accounts…", "Cargando más cuentas…"))
        if (nextCursor != null) {
            OutlinedButton(
                onClick = { loadAccounts(reset = false) },
                enabled = !loading && savingAccountId == null,
                modifier = Modifier.fillMaxWidth().height(48.dp),
            ) { Text(translate(language, "Load more accounts", "Cargar más cuentas")) }
        }
    }

    roleAttestationAccount?.let { account ->
        DriverChecksAttestationDialog(
            accountName = account.fullName?.takeIf(String::isNotBlank) ?: account.email ?: translate(language, "this account", "esta cuenta"),
            checked = checksAttested,
            onCheckedChange = { checksAttested = it },
            onDismiss = { roleAttestationAccount = null; checksAttested = false },
            onConfirm = { saveAccountRole(account, "driver", attested = checksAttested) },
        )
    }
}

@Composable
private fun TravelTimeMeter(ride: Booking) {
    val language = LocalAppLanguage.current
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
        Text(
            if (ride.paymentStatus == "paid") translate(language, "Charged so far " + money(original + paid), "Cobrado hasta ahora " + money(original + paid))
            else translate(language, "Quoted fare " + money(original), "Tarifa cotizada " + money(original)),
            style = MaterialTheme.typography.titleLarge,
        )
        Text(when {
            done -> translate(language, "Extra travel " + formatWaitClock(extra) + " · " + money(cents.toLong()), "Tiempo extra " + formatWaitClock(extra) + " · " + money(cents.toLong()))
            paused != null -> translate(language, "Travel timer paused for stop", "Temporizador de viaje pausado por una parada")
            left > 300 -> translate(language, "Estimated time left " + formatWaitClock(left - 300), "Tiempo estimado restante " + formatWaitClock(left - 300))
            left > 0 -> translate(language, "Free time left " + formatWaitClock(left), "Tiempo gratis restante " + formatWaitClock(left))
            else -> translate(language, "Extra travel " + formatWaitClock(extra) + " · " + money(cents.toLong()), "Tiempo extra " + formatWaitClock(extra) + " · " + money(cents.toLong()))
        }, style = MaterialTheme.typography.titleMedium)
        Text(when {
            ride.extraRefund > 0 -> translate(language, "Refunded " + money(ride.extraRefund.toLong()), "Reembolsado " + money(ride.extraRefund.toLong()))
            ride.extraPaidAt != null -> translate(language, "Extra time paid separately", "Tiempo extra pagado por separado")
            done && cents == 0 -> if (extra > 0) translate(language, "Under $0.50 · waived", "Menos de $0.50 · exento") else translate(language, "No extra travel charge", "Sin cargo por tiempo extra")
            done -> translate(language, "Extra balance " + money(cents.toLong()) + " · Fare with extra time " + money(original + cents), "Saldo extra " + money(cents.toLong()) + " · Tarifa con tiempo extra " + money(original + cents))
            else -> translate(language, "Estimated fare with extra time " + money(original + if (cents >= 50) cents else 0) + ". Five minutes free, then $0.30/min. Pay separately at completion. Under $0.50 is waived.", "Tarifa estimada con tiempo extra " + money(original + if (cents >= 50) cents else 0) + ". Cinco minutos gratis y luego $0.30/min. Se paga por separado al completar. Menos de $0.50 es exento.")
        }, style = MaterialTheme.typography.bodyMedium)
    }
}
