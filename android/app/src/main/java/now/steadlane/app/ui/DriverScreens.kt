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
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.text.format.DateFormat
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.wrapContentHeight
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.BottomSheetDefaults
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.SheetValue
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.material3.Divider
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.exifinterface.media.ExifInterface
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import java.time.LocalTime
import java.time.Instant
import java.util.Locale
import java.io.ByteArrayOutputStream
import java.io.ByteArrayInputStream
import java.io.InputStream
import kotlin.math.roundToInt
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.launch
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.sync.Mutex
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
import now.steadlane.app.location.DriverLocationEvent
import now.steadlane.app.location.DriverLocationFix
import now.steadlane.app.location.DriverLocationResult
import now.steadlane.app.location.DriverReservationMonitorService
import now.steadlane.app.location.DriverReservationPreferences
import now.steadlane.app.location.QUEUE_LOCATION_FRESH_MILLIS
import now.steadlane.app.location.acquireDriverLocation
import now.steadlane.app.location.driverLocationUpdates
import now.steadlane.app.location.hasPreciseQueueLocationPermission
import now.steadlane.app.location.hasQueueLocationPermission
import now.steadlane.app.location.isDeviceLocationEnabled
import now.steadlane.app.location.isFreshDriverFix
import now.steadlane.app.location.isNewerDriverFix
import now.steadlane.app.location.isUsableDriverFix
import now.steadlane.app.R
import now.steadlane.app.ui.components.EmptyMessage
import now.steadlane.app.ui.components.ErrorMessage
import now.steadlane.app.ui.components.FeatureClosed
import now.steadlane.app.ui.components.LoadingMessage
import now.steadlane.app.ui.components.MapLocateButton
import now.steadlane.app.ui.components.MapRouteStyle
import now.steadlane.app.ui.components.RouteMapPanel
import now.steadlane.app.ui.components.RoutePreview
import now.steadlane.app.ui.components.ServiceAreaMapPanel
import now.steadlane.app.ui.components.RideMetricWell
import now.steadlane.app.ui.components.responsiveMapHeightDp
import now.steadlane.app.ui.components.AddressLookup
import now.steadlane.app.ui.components.ScreenContent
import now.steadlane.app.ui.components.ScreenHeading
import now.steadlane.app.ui.components.SolidPanel
import now.steadlane.app.ui.i18n.AppLanguageStore
import now.steadlane.app.ui.i18n.tr
import now.steadlane.app.ui.i18n.trNow
import now.steadlane.app.ui.i18n.translate

private fun spanishDayName(english: String): String = when (english) {
    "Monday" -> "Lunes"
    "Tuesday" -> "Martes"
    "Wednesday" -> "Miércoles"
    "Thursday" -> "Jueves"
    "Friday" -> "Viernes"
    "Saturday" -> "Sábado"
    "Sunday" -> "Domingo"
    else -> english
}

private fun driverPayHourly(cents: Long, currency: String): String =
    "${formatMoneyCents(cents, currency)}/${trNow("hr", "h")}"

private fun driverPayPerMile(cents: Long, currency: String): String =
    "${formatMoneyCents(cents, currency)}/mi"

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
    var bookings by remember { mutableStateOf<List<Booking>?>(null) }
    var loading by remember { mutableStateOf(true) }
    var refreshInProgress by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var refreshWarning by remember { mutableStateOf<String?>(null) }
    var workingId by remember { mutableStateOf<String?>(null) }
    var location by remember { mutableStateOf<DriverLocationFix?>(null) }
    var locationBusy by remember { mutableStateOf(false) }
    var locationError by remember { mutableStateOf<String?>(null) }
    var locationIssue by remember { mutableStateOf<DriverLocationIssue?>(null) }
    var locationLive by remember { mutableStateOf(false) }
    var locateRequestToken by remember { mutableStateOf(0) }
    var autoLocationStarted by remember(profileId) { mutableStateOf(false) }
    var routeEstimateRefreshToken by remember { mutableStateOf(0) }
    var lastHandledEstimateRefreshToken by remember { mutableStateOf(-1) }
    var resumeCount by remember { mutableStateOf(0) }
    val routeEstimates = remember { mutableStateMapOf<String, DriverRouteEstimate>() }
    val routeEstimateErrors = remember { mutableStateMapOf<String, String>() }
    val routeEstimateBusy = remember { mutableStateMapOf<String, Boolean>() }
    val offersToReview = remember { mutableStateListOf<Booking>() }
    val seenOfferIds = remember { mutableSetOf<String>() }
    var completedInitialLoad by remember { mutableStateOf(false) }
    val lifecycleOwner = LocalLifecycleOwner.current
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val refreshMutex = remember { Mutex() }
    var driverOnline by remember(profileId) { mutableStateOf<Boolean?>(null) }
    var onlineBusy by remember(profileId) { mutableStateOf(false) }
    var onlineError by remember(profileId) { mutableStateOf<String?>(null) }
    var onlineRefresh by remember(profileId) { mutableStateOf(0) }

    LaunchedEffect(lifecycleOwner, graph.api, profileId, onlineRefresh) {
        lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            try {
                driverOnline = graph.api.getDriverOnline()
                onlineError = null
            } catch (cause: CancellationException) { throw cause }
            catch (cause: Exception) { driverOnline = null; onlineError = cause.message ?: "Availability could not be checked." }
            while (isActive) {
                delay(60_000)
                if (driverOnline == true && !onlineBusy) {
                    try { driverOnline = graph.api.setDriverOnline(true); onlineError = null }
                    catch (cause: CancellationException) { throw cause }
                    catch (cause: Exception) {
                        driverOnline = null
                        onlineError = cause.message ?: "Online status could not be renewed."
                    }
                }
            }
        }
    }

    fun changeOnline(next: Boolean) {
        if (onlineBusy) return
        onlineBusy = true
        onlineError = null
        scope.launch {
            try { driverOnline = graph.api.setDriverOnline(next) }
            catch (cause: CancellationException) { throw cause }
            catch (cause: Exception) {
                driverOnline = null
                onlineError = cause.message ?: "Availability could not be changed."
            } finally { onlineBusy = false }
        }
    }

    val onlineControl: @Composable () -> Unit = {
        Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(
                when (driverOnline) {
                    true -> tr("Online · accepting offers", "En línea · acepta ofertas")
                    false -> tr("Offline · not accepting offers", "Desconectado · sin ofertas")
                    null -> tr("Availability unverified", "Disponibilidad sin verificar")
                },
                modifier = Modifier.weight(1f), style = MaterialTheme.typography.labelLarge,
            )
            TextButton(enabled = !onlineBusy, onClick = {
                val current = driverOnline
                if (current == null) onlineRefresh++ else changeOnline(!current)
            }) {
                Text(when (driverOnline) {
                    true -> tr("Go offline", "Desconectarse")
                    false -> tr("Go online", "Conectarse")
                    null -> tr("Retry", "Reintentar")
                })
            }
        }
        onlineError?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
        if (driverOnline == true) Text(
            tr("Keep driver home open to renew online status.", "Mantén abierto el inicio del conductor para renovar tu estado en línea."),
            style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }

    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME) resumeCount += 1
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    fun applyLocationResult(result: DriverLocationResult, refreshEstimates: Boolean) {
        when (result) {
            is DriverLocationResult.Available -> {
                location = result.fix
                locationError = null
                locationIssue = null
                locationLive = true
                if (refreshEstimates) routeEstimateRefreshToken += 1
            }
            else -> {
                val ignorable = result is DriverLocationResult.Imprecise || result is DriverLocationResult.Timeout
                if (!(ignorable && isUsableDriverFix(location, System.currentTimeMillis()))) {
                    locationError = driverLocationErrorMessage(result)
                    locationIssue = driverLocationIssue(result)
                    if (!ignorable) {
                        locationLive = false
                    }
                }
            }
        }
    }

    fun requestLocationFix(refreshEstimates: Boolean) {
        if (locationBusy) return
        locationBusy = true
        locationError = null
        locationIssue = null
        scope.launch {
            try {
                val result = acquireDriverLocation(context)
                applyLocationResult(result, refreshEstimates)
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                locationIssue = DriverLocationIssue.UNAVAILABLE
                locationError = cause.message ?: trNow("Location could not be read. Try again.", "No se pudo leer la ubicación. Inténtalo de nuevo.")
                locationLive = false
            } finally {
                locationBusy = false
            }
        }
    }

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
                    if (
                        newOffers.isNotEmpty() && hasQueueLocationPermission(context) && !locationBusy &&
                        !hasFreshQueueLocation(location)
                    ) {
                        requestLocationFix(refreshEstimates = false)
                    }
                }
            }
            bookings = latest
            refreshWarning = null
        } catch (cause: CancellationException) {
            throw cause
        } catch (cause: Exception) {
            val message = cause.message ?: trNow("The ride queue could not be loaded.", "No se pudo cargar la cola de viajes.")
            if (bookings == null) error = message else refreshWarning = trNow("Queue refresh failed. Showing the last loaded requests. $message", "La actualización de la cola falló. Se muestran las últimas solicitudes cargadas. $message")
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
            hasQueueLocationPermission(context)
        if (granted) {
            requestLocationFix(refreshEstimates = true)
        } else {
            locationIssue = DriverLocationIssue.PERMISSION
            locationError = trNow(
                "Location permission was not granted. Allow location for Steadlane or keep using the queue without distance estimates.",
                "No se otorgó permiso de ubicación. Permite la ubicación para Steadlane o sigue usando la cola sin estimaciones de distancia.",
            )
            locationLive = false
        }
    }

    fun locateDriver() {
        locateRequestToken += 1
        if (hasQueueLocationPermission(context)) {
            if (!locationBusy) requestLocationFix(refreshEstimates = true)
        } else if (!locationBusy) {
            locationPermissionLauncher.launch(
                arrayOf(
                    Manifest.permission.ACCESS_FINE_LOCATION,
                    Manifest.permission.ACCESS_COARSE_LOCATION,
                ),
            )
        }
    }

    LaunchedEffect(lifecycleOwner, profileId) {
        lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            if (autoLocationStarted) return@repeatOnLifecycle
            autoLocationStarted = true
            if (hasQueueLocationPermission(context)) {
                locationLive = true
                if (!isUsableDriverFix(location, System.currentTimeMillis())) {
                    requestLocationFix(refreshEstimates = false)
                }
            } else {
                locationPermissionLauncher.launch(
                    arrayOf(
                        Manifest.permission.ACCESS_FINE_LOCATION,
                        Manifest.permission.ACCESS_COARSE_LOCATION,
                    ),
                )
            }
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

    LaunchedEffect(locationIssue, resumeCount) {
        if (resumeCount == 0 || locationBusy) return@LaunchedEffect
        val shouldRetry = when (locationIssue) {
            DriverLocationIssue.PERMISSION -> hasQueueLocationPermission(context)
            DriverLocationIssue.SERVICES -> isDeviceLocationEnabled(context)
            else -> false
        }
        if (shouldRetry) requestLocationFix(refreshEstimates = false)
    }

    LaunchedEffect(locationLive, lifecycleOwner) {
        if (!locationLive) return@LaunchedEffect
        lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            driverLocationUpdates(context).collect { event ->
                if (!locationLive) return@collect
                when (event) {
                    is DriverLocationEvent.Fix -> {
                        if (isNewerDriverFix(event.fix, location) || !isUsableDriverFix(location, System.currentTimeMillis())) {
                            location = event.fix
                        }
                        locationError = null
                        locationIssue = null
                    }
                    is DriverLocationEvent.Unavailable -> {
                        locationError = driverLocationErrorMessage(event.result)
                        locationIssue = driverLocationIssue(event.result)
                        if (
                            event.result is DriverLocationResult.PermissionDenied ||
                            event.result is DriverLocationResult.ServicesOff ||
                            event.result is DriverLocationResult.ProvidersUnavailable
                        ) {
                            locationLive = false
                        }
                    }
                }
            }
        }
    }

    LaunchedEffect(location?.capturedAtMillis, locationLive) {
        val fix = location ?: return@LaunchedEffect
        val remainingMillis = (QUEUE_LOCATION_FRESH_MILLIS - (System.currentTimeMillis() - fix.capturedAtMillis)).coerceAtLeast(0L)
        delay(remainingMillis + 250L)
        if (location?.capturedAtMillis == fix.capturedAtMillis && !isUsableDriverFix(location, System.currentTimeMillis())) {
            locationError = trNow(
                "This location fix is old. Tap the location button for a new fix before using pickup distances.",
                "Esta ubicación es antigua. Toca el botón de ubicación para obtener una nueva antes de usar las distancias de recogida.",
            )
        }
    }

    val pendingRouteOffers = bookings.orEmpty()
        .filter { it.isOwnRequest == false && it.status in setOf("pending", "requested") }
        .sortedBy { it.id }
    LaunchedEffect(
        location?.capturedAtMillis,
        pendingRouteOffers.map { it.id },
        graph.config.driverRouteEstimatesEnabled,
        graph.config.bookingRequestsEnabled,
        routeEstimateRefreshToken,
    ) {
        val fix = location ?: return@LaunchedEffect
        if (!graph.config.bookingRequestsEnabled || !graph.config.driverRouteEstimatesEnabled || !hasFreshQueueLocation(fix) ||
            !hasPreciseQueueLocationPermission(context)
        ) return@LaunchedEffect

        val manualRefresh = routeEstimateRefreshToken != lastHandledEstimateRefreshToken
        for (offer in pendingRouteOffers) {
            val neverTried = !routeEstimates.containsKey(offer.id) && !routeEstimateErrors.containsKey(offer.id)
            if (!manualRefresh && !neverTried) continue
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
                routeEstimateErrors[offer.id] = cause.message ?: trNow("The road estimate is unavailable. Open the request to try again.", "La estimación por carretera no está disponible. Abre la solicitud para intentarlo de nuevo.")
            } finally {
                routeEstimateBusy[offer.id] = false
            }
        }
        lastHandledEstimateRefreshToken = routeEstimateRefreshToken
    }

    val activeQueueRows = bookings.orEmpty().filter { it.isOwnRequest == false && it.status !in setOf("completed", "cancelled") }
    val activeRideRows = activeQueueRows.filter { it.status !in setOf("pending", "requested") }
    val newOfferRows = activeQueueRows.filter { it.status in setOf("pending", "requested") }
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

    var selectedBookingId by rememberSaveable(profileId) { mutableStateOf<String?>(null) }
    var workingDecision by remember(profileId) { mutableStateOf<String?>(null) }
    var decisionError by remember(profileId) { mutableStateOf<String?>(null) }
    var locationHelpExpanded by rememberSaveable(profileId) { mutableStateOf(false) }
    var reservationPlannerExpanded by rememberSaveable(profileId) { mutableStateOf(false) }
    var sheetCollapsed by rememberSaveable(profileId) { mutableStateOf(false) }
    var sheetHeaderHeightPx by remember { mutableStateOf(0) }
    val rows = activeRideRows + newOfferRows
    val primaryBooking = rows.firstOrNull { it.id == selectedBookingId } ?: rows.firstOrNull()
    val secondaryBookings = rows.filter { it.id != primaryBooking?.id }

    fun estimateRouteFor(booking: Booking) {
        val fix = location
        if (fix == null || !hasFreshQueueLocation(fix)) {
            routeEstimateErrors[booking.id] = trNow(
                "Get a fresh location with the location button first. With road estimates open, new offers use that fix for a temporary approach route.",
                "Obtén primero una ubicación reciente con el botón de ubicación. Con las estimaciones por carretera activas, las nuevas ofertas usan esa ubicación para una ruta de aproximación temporal.",
            )
        } else if (!hasPreciseQueueLocationPermission(context)) {
            routeEstimateErrors[booking.id] = trNow(
                "Precise location permission is required before requesting a road route. The straight-line estimate still works on this device.",
                "Se necesita permiso de ubicación precisa antes de pedir una ruta por carretera. La estimación en línea recta sigue funcionando en este dispositivo.",
            )
        } else if (!graph.config.driverRouteEstimatesEnabled) {
            routeEstimateErrors[booking.id] = trNow(
                "Road estimates are unavailable while their launch gate is closed.",
                "Las estimaciones por carretera no están disponibles mientras su puerta de lanzamiento esté cerrada.",
            )
        } else {
            routeEstimateBusy[booking.id] = true
            routeEstimateErrors.remove(booking.id)
            scope.launch {
                try {
                    routeEstimates[booking.id] = graph.api.getDriverRouteEstimate(
                        booking.id,
                        MapLocation(fix.latitude, fix.longitude),
                    )
                } catch (cause: CancellationException) {
                    throw cause
                } catch (cause: Exception) {
                    routeEstimateErrors[booking.id] = cause.message ?: trNow("The road estimate is unavailable.", "La estimación por carretera no está disponible.")
                } finally {
                    routeEstimateBusy[booking.id] = false
                }
            }
        }
    }

    fun submitDecision(booking: Booking, decision: String) {
        if (!graph.config.bookingRequestsEnabled || workingId != null) return
        if (decision == "accept" && booking.paymentMethod == "card" && !graph.config.stripePaymentsEnabled) return
        workingId = booking.id
        workingDecision = decision
        decisionError = null
        scope.launch {
            try {
                graph.api.respondToBooking(booking.id, decision)
                offersToReview.removeAll { it.id == booking.id }
                refreshQueue(showLoading = false, detectOffers = false)
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                decisionError = cause.message ?: trNow("The ride request could not be updated.", "No se pudo actualizar la solicitud de viaje.")
            } finally {
                workingId = null
                workingDecision = null
            }
        }
    }

    val mapLocationControl: @Composable () -> Unit = {
        DriverMapLocationControl(
            locationLive = locationLive,
            locationBusy = locationBusy,
            locationFix = location,
            locationFresh = hasFreshQueueLocation(location),
            locationIssue = locationIssue,
            onLocate = ::locateDriver,
        )
    }

    BoxWithConstraints(modifier = Modifier.fillMaxSize()) {
        val landscape = maxWidth > maxHeight
        val sheetMaxHeight = maxHeight * 0.64f
        val hasRows = graph.config.bookingRequestsEnabled && primaryBooking != null
        val portraitSheetCollapsed = !landscape && sheetCollapsed
        val density = LocalDensity.current
        val collapsedSheetHeight = (if (sheetHeaderHeightPx > 0) {
            with(density) { sheetHeaderHeightPx.toDp() }
        } else {
            104.dp
        }) + 6.dp
        val effectiveSheetHeight = if (portraitSheetCollapsed) collapsedSheetHeight else sheetMaxHeight
        val visibleMapHeight = (maxHeight - effectiveSheetHeight).coerceAtLeast(0.dp)
        val mapStageHeight = if (hasRows) (visibleMapHeight + 8.dp).coerceAtMost(maxHeight) else maxHeight
        LaunchedEffect(primaryBooking?.id, landscape) {
            if (!landscape && hasRows) sheetCollapsed = false
        }
        val primaryGeometry = primaryBooking?.let { booking ->
            routeEstimates[booking.id]?.geometry ?: booking.routeGeometry
        }
        val sheetWidth = (maxWidth * 0.46f).coerceIn(320.dp, 400.dp)
        val sheet: @Composable () -> Unit = {
            Surface(
                modifier = if (landscape) {
                    Modifier.width(sheetWidth).fillMaxHeight()
                } else {
                    Modifier
                        .align(Alignment.BottomCenter)
                        .fillMaxWidth()
                        .animateContentSize()
                        .then(
                            when {
                                portraitSheetCollapsed -> Modifier.height(collapsedSheetHeight)
                                hasRows -> Modifier.height(sheetMaxHeight)
                                else -> Modifier.wrapContentHeight().heightIn(max = sheetMaxHeight)
                            },
                        )
                },
                shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp),
                color = MaterialTheme.colorScheme.surface,
                contentColor = MaterialTheme.colorScheme.onSurface,
                tonalElevation = 0.dp,
                shadowElevation = 12.dp,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.55f)),
            ) {
                if (graph.config.bookingRequestsEnabled && primaryBooking != null) {
                    Column(modifier = Modifier.fillMaxSize()) {
                        Column(
                            modifier = Modifier.fillMaxWidth().onSizeChanged { sheetHeaderHeightPx = it.height },
                        ) {
                            if (!landscape) {
                                DriverSheetDragHandle(
                                    collapsed = sheetCollapsed,
                                    onToggle = { sheetCollapsed = !sheetCollapsed },
                                )
                            }
                            DriverSheetHeader(
                                requestsOpen = graph.config.bookingRequestsEnabled,
                                activeRideCount = activeRideRows.size,
                                newOfferCount = newOfferRows.size,
                                refreshing = refreshInProgress,
                                onRefresh = ::refresh,
                                onEditProfile = if (graph.config.driverProfilesEnabled) onOpenDriverProfile else null,
                                compact = landscape,
                                onlineControl = onlineControl,
                            )
                        }
                        if (!portraitSheetCollapsed) {
                            Column(
                                modifier = Modifier
                                    .weight(1f)
                                    .fillMaxWidth()
                                    .verticalScroll(rememberScrollState())
                                    .padding(horizontal = 16.dp),
                                verticalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                refreshWarning?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }
                                error?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }
                                locationError?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }
                                DriverPrimaryBooking(
                                    booking = primaryBooking,
                                    directDistanceMeters = location?.let { directDistanceMeters(it, primaryBooking) },
                                    hasLocationFix = location != null,
                                    routeEstimate = routeEstimates[primaryBooking.id],
                                    routeEstimateLoading = routeEstimateBusy[primaryBooking.id] == true,
                                    routeEstimateError = routeEstimateErrors[primaryBooking.id],
                                    routeEstimateEnabled = graph.config.driverRouteEstimatesEnabled,
                                    onEstimateRoute = { estimateRouteFor(primaryBooking) },
                                )
                                DriverSecondaryBookings(
                                    bookings = secondaryBookings,
                                    routeEstimates = routeEstimates,
                                    onSelect = {
                                        decisionError = null
                                        selectedBookingId = it
                                    },
                                )
                                DriverSheetTools(
                                    graph = graph,
                                    profileId = profileId,
                                    bookings = bookings.orEmpty(),
                                    location = location,
                                    locationHelpExpanded = locationHelpExpanded,
                                    onToggleLocationHelp = { locationHelpExpanded = !locationHelpExpanded },
                                    reservationPlannerExpanded = reservationPlannerExpanded,
                                    onToggleReservationPlanner = { reservationPlannerExpanded = !reservationPlannerExpanded },
                                )
                                Spacer(Modifier.height(4.dp))
                            }
                            DriverPrimaryActionBar(
                                graph = graph,
                                booking = primaryBooking,
                                workingDecision = if (workingId == primaryBooking.id) workingDecision else null,
                                actionError = if (workingId == null) decisionError else null,
                                compact = landscape,
                                onAccept = { submitDecision(primaryBooking, "accept") },
                                onDecline = { submitDecision(primaryBooking, "decline") },
                                onOpen = { onOpenRide(primaryBooking.id) },
                            )
                        }
                    }
                } else {
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .then(if (portraitSheetCollapsed) Modifier else Modifier.verticalScroll(rememberScrollState())),
                    ) {
                        Column(
                            modifier = Modifier.fillMaxWidth().onSizeChanged { sheetHeaderHeightPx = it.height },
                        ) {
                            if (!landscape) {
                                DriverSheetDragHandle(
                                    collapsed = sheetCollapsed,
                                    onToggle = { sheetCollapsed = !sheetCollapsed },
                                )
                            }
                            DriverSheetHeader(
                                requestsOpen = graph.config.bookingRequestsEnabled,
                                activeRideCount = activeRideRows.size,
                                newOfferCount = newOfferRows.size,
                                refreshing = refreshInProgress,
                                onRefresh = ::refresh,
                                onEditProfile = if (graph.config.driverProfilesEnabled) onOpenDriverProfile else null,
                                compact = landscape,
                                onlineControl = onlineControl,
                            )
                        }
                        if (!portraitSheetCollapsed) {
                        Column(
                            modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(bottom = 12.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp),
                        ) {
                            if (!graph.config.bookingRequestsEnabled) {
                                FeatureClosed(
                                    title = tr("Ride requests are closed", "Las solicitudes de viaje están cerradas"),
                                    detail = tr("Offers will appear here after the booking launch checks are complete.", "Las ofertas aparecerán aquí cuando terminen las comprobaciones de lanzamiento de reservas."),
                                )
                            } else {
                                refreshWarning?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }
                                if (loading && bookings == null) {
                                    LoadingMessage(tr("Loading ride requests…", "Cargando solicitudes de viaje…"))
                                } else if (error != null && bookings == null) {
                                    ErrorMessage(error!!, title = tr("Ride requests unavailable", "Solicitudes de viaje no disponibles"), retry = ::refresh)
                                } else {
                                    error?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }
                                    if (rows.isEmpty()) {
                                        EmptyMessage(
                                            tr("No active rides", "No hay viajes activos"),
                                            tr("New requests will appear here when they are available to you.", "Las nuevas solicitudes aparecerán aquí cuando estén disponibles para ti."),
                                        )
                                    }
                                }
                            }
                            locationError?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }
                            DriverSheetTools(
                                graph = graph,
                                profileId = profileId,
                                bookings = bookings.orEmpty(),
                                location = location,
                                locationHelpExpanded = locationHelpExpanded,
                                onToggleLocationHelp = { locationHelpExpanded = !locationHelpExpanded },
                                reservationPlannerExpanded = reservationPlannerExpanded,
                                onToggleReservationPlanner = { reservationPlannerExpanded = !reservationPlannerExpanded },
                            )
                        }
                        }
                    }
                }
            }
        }
        if (landscape) {
            Row(modifier = Modifier.fillMaxSize()) {
                Box(modifier = Modifier.weight(1f).fillMaxHeight()) {
                    DriverHomeMapStage(
                        graph = graph,
                        booking = primaryBooking,
                        routeEstimate = primaryBooking?.let { routeEstimates[it.id] },
                        driverLocation = location,
                        showControls = true,
                        compactControls = true,
                        centerRequestToken = locateRequestToken,
                        modifier = Modifier.fillMaxSize(),
                    )
                    Box(
                        modifier = Modifier
                            .align(Alignment.TopStart)
                            .padding(start = 10.dp, top = 54.dp),
                    ) {
                        mapLocationControl()
                    }
                }
                sheet()
            }
        } else {
            DriverHomeMapStage(
                graph = graph,
                booking = primaryBooking,
                routeEstimate = primaryBooking?.let { routeEstimates[it.id] },
                driverLocation = location,
                showControls = visibleMapHeight >= 140.dp,
                compactControls = true,
                centerRequestToken = locateRequestToken,
                modifier = Modifier.align(Alignment.TopCenter).fillMaxWidth().height(mapStageHeight),
            )
            Box(
                modifier = Modifier
                    .align(Alignment.TopStart)
                    .padding(start = 10.dp, top = 54.dp),
            ) {
                mapLocationControl()
            }
            sheet()
        }
    }

    offersToReview.firstOrNull()?.takeIf { graph.config.bookingRequestsEnabled }?.let { offer ->
        DriverOfferSheet(
            graph = graph,
            offer = offer,
            pickupRoute = routeEstimates[offer.id],
            pickupRouteBusy = routeEstimateBusy[offer.id] == true,
            pickupRouteError = routeEstimateErrors[offer.id],
            location = location,
            workingDecision = if (workingId == offer.id) workingDecision else null,
            actionError = if (workingId == null) decisionError else null,
            onAccept = { submitDecision(offer, "accept") },
            onDecline = { submitDecision(offer, "decline") },
            onReview = {
                offersToReview.removeAt(0)
                decisionError = null
                onOpenRide(offer.id)
            },
            onDismiss = {
                if (workingId != offer.id) {
                    offersToReview.removeAt(0)
                    decisionError = null
                }
            },
        )
    }
}

@Composable
private fun DriverReservationPanel(
    graph: AppGraph,
    profileId: String,
    bookings: List<Booking>,
    currentLocation: DriverLocationFix?,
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
            error = trNow("Reservation monitoring stays unavailable while road estimates are closed.", "El monitoreo de reservas no está disponible mientras las estimaciones por carretera estén cerradas.")
            return
        }
        scope.launch {
            busy = true
            error = null
            try {
                val result = acquireDriverLocation(context)
                val fix = when (result) {
                    is DriverLocationResult.Available -> result.fix
                    else -> currentLocation?.takeIf { isFreshDriverFix(it, System.currentTimeMillis()) }
                        ?: throw IllegalStateException(trNow("A fresh precise location could not be read. Turn on device location and try again.", "No se pudo leer una ubicación precisa reciente. Activa la ubicación del dispositivo e inténtalo de nuevo."))
                }
                if (!hasPreciseQueueLocationPermission(context)) {
                    throw IllegalStateException(trNow("Precise location is required for reservation arrival estimates.", "Se necesita ubicación precisa para las estimaciones de llegada a reservas."))
                }
                DriverReservationMonitorService.start(context, fix, profileId)
                monitorActive = true
                message = trNow("Reservation monitoring is on. Stop it from this screen or the persistent notification.", "El monitoreo de reservas está activo. Detenlo desde esta pantalla o desde la notificación persistente.")
            } catch (cause: Exception) {
                error = cause.message ?: trNow("Reservation monitoring could not start.", "No se pudo iniciar el monitoreo de reservas.")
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
        else error = trNow("Precise location and notifications are required for reservation monitoring. No monitoring was started.", "Se necesitan ubicación precisa y notificaciones para el monitoreo de reservas. No se inició ningún monitoreo.")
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
                estimateErrors[booking.id] = cause.message ?: trNow("The route from home could not be estimated.", "No se pudo estimar la ruta desde la base de inicio.")
            } finally {
                estimateBusy.remove(booking.id)
            }
        }
    }

    SolidPanel {
        Text(
            tr("Reservation planner", "Planificador de reservas"),
            style = MaterialTheme.typography.titleLarge,
            modifier = Modifier.semantics { heading() },
        )
        Text(
            tr("Set a home base on this phone, compare the road to your next pickup, and optionally monitor your route while you are away.", "Define una base de inicio en este teléfono, compara la ruta hasta tu próxima recogida y, si quieres, monitorea tu ruta mientras estás fuera."),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        homeBase?.let { base ->
            Text(tr("Saved home base", "Base de inicio guardada"), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(base.label, style = MaterialTheme.typography.bodyLarge)
            TextButton(
                onClick = {
                    DriverReservationPreferences.clearHomeBase(context, profileId)
                    homeBase = null
                    estimates.clear()
                    estimateErrors.clear()
                    message = trNow("Home base removed from this phone.", "Se quitó la base de inicio de este teléfono.")
                },
                modifier = Modifier.height(48.dp),
            ) { Text(tr("Remove home base", "Quitar base de inicio")) }
        }
        AddressLookup(
            label = tr("Home base", "Base de inicio"),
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
                            message = trNow("Home base encrypted on this phone. It is not uploaded with your driver profile.", "Base de inicio cifrada en este teléfono. No se sube con tu perfil de conductor.")
                            error = null
                        }
                        .onFailure { cause ->
                            message = null
                            error = cause.message ?: trNow("Home base could not be saved securely on this phone.", "No se pudo guardar la base de inicio de forma segura en este teléfono.")
                        }
                }
            },
        )
        Text(
            tr("Address search sends the search text to Steadlane to find a match. The selected home location stays on this phone. For assigned reservations, its coordinates go once to Steadlane and the routing provider to calculate the road route; that route request does not save them.", "La búsqueda de direcciones envía el texto a Steadlane para encontrar una coincidencia. La ubicación de inicio seleccionada permanece en este teléfono. Para reservas asignadas, sus coordenadas se envían una vez a Steadlane y al proveedor de rutas para calcular la ruta por carretera; esa solicitud de ruta no las guarda."),
            style = MaterialTheme.typography.labelMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (!graph.config.driverRouteEstimatesEnabled) {
            FeatureClosed(tr("Road estimates are closed", "Estimaciones por carretera cerradas"), tr("Home-base and reservation road estimates stay unavailable until the route-estimate gate passes.", "Las estimaciones de base de inicio y de reservas siguen sin estar disponibles hasta que se active la puerta de estimaciones de ruta."))
        }
        Text(tr("Upcoming reservations", "Próximas reservas"), style = MaterialTheme.typography.titleMedium)
        if (reservations.isEmpty()) {
            EmptyMessage(tr("No upcoming assigned reservations", "No hay reservas asignadas próximas"), tr("Accepted reservations will appear here with their pickup time and route details.", "Las reservas aceptadas aparecerán aquí con su hora de recogida y detalles de ruta."))
        } else {
            reservations.forEachIndexed { index, (booking, pickupAt) ->
                Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                    Text(formatRideTime(pickupAt.toString()), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
                    Text(booking.pickupLabel, style = MaterialTheme.typography.titleMedium)
                    Text(
                        tr(
                            "Passenger route · ${booking.distanceMiles?.let { "%.1f mi".format(Locale.US, it) } ?: "distance unavailable"} · ${booking.durationMinutes?.let { "${it.toInt()} min" } ?: "time unavailable"}",
                            "Ruta del pasajero · ${booking.distanceMiles?.let { "%.1f mi".format(Locale.US, it) } ?: "distancia no disponible"} · ${booking.durationMinutes?.let { "${it.toInt()} min" } ?: "tiempo no disponible"}",
                        ),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column {
                            Text(tr("Home to pickup", "De la base a la recogida"), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Text(estimates[booking.id]?.let { "${formatDistance(it.distanceMeters)} · ${formatEta(it.durationSeconds)}" } ?: tr("Not estimated", "Sin estimar"), style = MaterialTheme.typography.titleMedium)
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
                                        estimateErrors[booking.id] = cause.message ?: trNow("The route from home could not be estimated.", "No se pudo estimar la ruta desde la base de inicio.")
                                    } finally {
                                        estimateBusy.remove(booking.id)
                                    }
                                }
                            },
                            modifier = Modifier.height(48.dp),
                        ) { Text(if (estimateBusy[booking.id] == true) tr("Calculating…", "Calculando…") else tr("Route from home", "Ruta desde la base")) }
                    }
                    estimates[booking.id]?.geometry?.let { geometry ->
                        RoutePreview(geometry, tr("Road from your saved home base to this reservation pickup", "Ruta por carretera desde tu base de inicio guardada hasta la recogida de esta reserva"), heightDp = 132)
                    }
                    estimateErrors[booking.id]?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }
                }
                if (index != reservations.lastIndex) Divider(color = MaterialTheme.colorScheme.outlineVariant)
            }
        }
        Divider(color = MaterialTheme.colorScheme.outlineVariant)
        Text(tr("Monitor while driving elsewhere", "Monitorear mientras conduces para otra app"), style = MaterialTheme.typography.titleMedium)
        Text(tr("Arrival warning cushion", "Margen de aviso de llegada"), style = MaterialTheme.typography.titleMedium)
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
            tr(
                "When you drive for another app, start this monitor to check assigned reservations in the next 24 hours every five minutes and after you move about 1 km. It warns when the estimated drive plus $arrivalBufferMinutes minutes reaches the pickup time. Steadlane cannot tell whether you are driving for Uber or another app. Traffic can change; keep using your navigation app.",
                "Cuando conduces para otra app, inicia este monitor para revisar las reservas asignadas de las próximas 24 horas cada cinco minutos y después de moverte unos 1 km. Avisa cuando el trayecto estimado más $arrivalBufferMinutes minutos llega a la hora de recogida. Steadlane no puede saber si conduces para Uber u otra app. El tráfico puede cambiar; sigue usando tu app de navegación.",
            ),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (!graph.config.driverRouteEstimatesEnabled) {
            Text(tr("Monitoring is unavailable until road estimates are enabled.", "El monitoreo no está disponible hasta que se activen las estimaciones por carretera."), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurfaceVariant)
        } else if (monitorActive || DriverReservationMonitorService.isMonitoring(context, profileId)) {
            OutlinedButton(
                onClick = {
                    DriverReservationMonitorService.stop(context, profileId)
                    monitorActive = false
                    message = trNow("Reservation monitoring stopped.", "Monitoreo de reservas detenido.")
                },
                modifier = Modifier.fillMaxWidth().height(48.dp),
            ) { Text(tr("Stop reservation monitoring", "Detener monitoreo de reservas")) }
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
            ) { Text(if (busy) tr("Starting monitor…", "Iniciando monitoreo…") else tr("Start monitoring while driving elsewhere", "Iniciar monitoreo mientras conduces para otra app")) }
        }
        message?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary) }
        error?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error) }
        Text(tr("A persistent Android notification stays visible while monitoring is on. Location runs in the foreground and may use extra battery. Stop it at any time. Monitoring stops if you sign out or lose driver access. Location is not written to passenger ride tracking.", "Una notificación persistente de Android permanece visible mientras el monitoreo está activo. La ubicación funciona en primer plano y puede consumir más batería. Detenlo cuando quieras. El monitoreo se detiene si cierras sesión o pierdes el acceso de conductor. La ubicación no se escribe en el seguimiento del viaje del pasajero."), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun DriverSheetDragHandle(
    collapsed: Boolean,
    onToggle: () -> Unit,
) {
    val label = if (collapsed) {
        tr("Expand offers and rides", "Expandir ofertas y viajes")
    } else {
        tr("Collapse offers and rides", "Contraer ofertas y viajes")
    }
    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(44.dp)
            .clickable(
                onClickLabel = label,
                role = Role.Button,
                onClick = onToggle,
            )
            .semantics { contentDescription = label }
            .pointerInput(collapsed) {
                var totalDrag = 0f
                val threshold = 24.dp.toPx()
                detectVerticalDragGestures(
                    onDragStart = { totalDrag = 0f },
                    onDragCancel = { totalDrag = 0f },
                    onDragEnd = {
                        if ((collapsed && totalDrag < -threshold) || (!collapsed && totalDrag > threshold)) {
                            onToggle()
                        }
                        totalDrag = 0f
                    },
                ) { change, dragAmount ->
                    totalDrag += dragAmount
                    change.consume()
                }
            },
        contentAlignment = Alignment.Center,
    ) {
        Box(
            modifier = Modifier
                .width(36.dp)
                .height(4.dp)
                .clip(RoundedCornerShape(2.dp))
                .background(MaterialTheme.colorScheme.outlineVariant),
        )
    }
}

@Composable
private fun DriverSheetHeader(
    requestsOpen: Boolean,
    activeRideCount: Int?,
    newOfferCount: Int?,
    refreshing: Boolean,
    onRefresh: () -> Unit,
    onEditProfile: (() -> Unit)?,
    compact: Boolean = false,
    onlineControl: @Composable () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp)
            .padding(top = if (compact) 4.dp else 8.dp, bottom = if (compact) 2.dp else 6.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                Text(
                    if (requestsOpen) tr("Offers and rides", "Ofertas y viajes") else tr("Driver home", "Inicio del conductor"),
                    style = MaterialTheme.typography.titleLarge,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.semantics { heading() },
                )
                if (requestsOpen) {
                    Text(
                        driverQueueSummary(activeRideCount, newOfferCount),
                        style = MaterialTheme.typography.labelMedium.copy(fontFeatureSettings = "tnum"),
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            if (requestsOpen) {
                TextButton(onClick = onRefresh, enabled = !refreshing, modifier = Modifier.height(48.dp)) {
                    Text(
                        if (refreshing) tr("Refreshing…", "Actualizando…") else tr("Refresh", "Actualizar"),
                        style = MaterialTheme.typography.labelLarge,
                        maxLines = 1,
                    )
                }
            }
            if (onEditProfile != null) {
                TextButton(onClick = onEditProfile, modifier = Modifier.height(48.dp)) {
                    Text(tr("Profile", "Perfil"), style = MaterialTheme.typography.labelLarge, maxLines = 1)
                }
            }
        }
        onlineControl()
    }
}

private fun driverQueueSummary(activeRideCount: Int?, newOfferCount: Int?): String {
    if (activeRideCount == null || newOfferCount == null) return trNow("Loading rides…", "Cargando viajes…")
    val active = trNow(
        if (activeRideCount == 1) "1 active ride" else "$activeRideCount active rides",
        if (activeRideCount == 1) "1 viaje activo" else "$activeRideCount viajes activos",
    )
    val offers = trNow(
        if (newOfferCount == 1) "1 new offer" else "$newOfferCount new offers",
        if (newOfferCount == 1) "1 oferta nueva" else "$newOfferCount ofertas nuevas",
    )
    return "$active · $offers"
}

@Composable
private fun DriverPayHero(
    label: String,
    amount: String,
    supportingText: String?,
    sideLabel: String,
    sideValue: String,
    sideSupporting: String?,
    modifier: Modifier = Modifier,
) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        color = MaterialTheme.colorScheme.primaryContainer,
        contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
        shape = MaterialTheme.shapes.medium,
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(10.dp),
                verticalAlignment = Alignment.Top,
            ) {
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                    Text(label, style = MaterialTheme.typography.labelMedium)
                    Text(
                        amount,
                        style = MaterialTheme.typography.displaySmall.copy(fontFeatureSettings = "tnum"),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
                Column(
                    modifier = Modifier.weight(0.9f),
                    horizontalAlignment = Alignment.End,
                    verticalArrangement = Arrangement.spacedBy(1.dp),
                ) {
                    Text(sideLabel, style = MaterialTheme.typography.labelMedium, maxLines = 2, overflow = TextOverflow.Ellipsis)
                    Text(
                        sideValue,
                        style = MaterialTheme.typography.titleMedium.copy(fontFeatureSettings = "tnum"),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            sideSupporting?.let {
                Text(
                    it,
                    style = MaterialTheme.typography.bodySmall,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            supportingText?.let {
                Text(it, style = MaterialTheme.typography.bodySmall)
            }
        }
    }
}

@Composable
private fun DriverRouteStops(
    pickupLabel: String,
    destinationLabel: String,
    meta: String?,
) {
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            Surface(
                modifier = Modifier.size(24.dp),
                shape = CircleShape,
                color = MaterialTheme.colorScheme.primary,
                contentColor = MaterialTheme.colorScheme.onPrimary,
            ) {
                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Text("A", style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.Bold))
                }
            }
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                Text(tr("Pickup", "Recogida"), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(pickupLabel, style = MaterialTheme.typography.bodyLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
            Surface(
                modifier = Modifier.size(24.dp),
                shape = RoundedCornerShape(6.dp),
                color = MaterialTheme.colorScheme.primary,
                contentColor = MaterialTheme.colorScheme.onPrimary,
            ) {
                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Text("B", style = MaterialTheme.typography.labelMedium.copy(fontWeight = FontWeight.Bold))
                }
            }
            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                Text(tr("Drop-off", "Destino"), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(destinationLabel, style = MaterialTheme.typography.bodyLarge, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        }
        meta?.let {
            Text(it, style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun DriverPrimaryBooking(
    booking: Booking,
    directDistanceMeters: Float?,
    hasLocationFix: Boolean,
    routeEstimate: DriverRouteEstimate?,
    routeEstimateLoading: Boolean,
    routeEstimateError: String?,
    routeEstimateEnabled: Boolean,
    onEstimateRoute: () -> Unit,
) {
    val pending = booking.status == "pending" || booking.status == "requested"
    var detailsExpanded by remember(booking.id) { mutableStateOf(false) }
    Column(modifier = Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        val basePay = routeEstimate?.offer ?: booking.offerBase
        val payAmount = basePay?.let { formatMoneyCents(it.total.payCents, it.currency) }
            ?: booking.fareTotalCents?.let { formatMoneyCents(it, booking.currency) }
            ?: tr("Unavailable", "No disponible")
        val paySupporting = basePay?.let { pay ->
            val feeText = tr(
                "After ${formatMoneyCents(pay.feesCents, pay.currency)} fees",
                "Después de ${formatMoneyCents(pay.feesCents, pay.currency)} en cargos",
            )
            if (pay.pickupFeeCents > 0 && !pay.pickupFeeApproved) {
                "$feeText · " + tr("includes pickup fee if approved", "incluye cargo de recogida si se aprueba")
            } else {
                "$feeText · " + tr("Before tips", "Antes de propinas")
            }
        }
        val passengerPayment = tr(
            "${booking.passengerCount} passenger${if (booking.passengerCount == 1) "" else "s"} · ${paymentStatusLabel(booking.paymentStatus)}",
            "${booking.passengerCount} ${if (booking.passengerCount == 1) "pasajero" else "pasajeros"} · ${paymentStatusLabel(booking.paymentStatus)}",
        )
        val tripValue = booking.distanceMiles?.let { "%.1f mi".format(Locale.US, it) } ?: tr("Unavailable", "No disponible")
        val tripDetail = booking.durationMinutes?.let { "${it.toInt()} min" } ?: tr("Time unavailable", "Hora no disponible")
        val hasPreviewGeometry = routeEstimate?.geometry != null || booking.routeGeometry != null
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.Top) {
            Text(
                if (pending) tr("New ride offer", "Nueva oferta de viaje") else statusLabel(booking.status, booking.driverOnOtherRideAt),
                style = MaterialTheme.typography.titleLarge,
                color = MaterialTheme.colorScheme.primary,
                modifier = Modifier.weight(1f).semantics { heading() },
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
            if (pending) {
                Text(
                    statusLabel(booking.status, booking.driverOnOtherRideAt),
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    textAlign = TextAlign.End,
                )
            }
        }
        DriverPayHero(
            label = if (basePay != null) tr("Est. take-home", "Pago neto est.") else tr("Gross fare", "Tarifa bruta"),
            amount = payAmount,
            supportingText = paySupporting,
            sideLabel = if (pending) tr("Road to pickup", "Ruta a la recogida") else tr("Pickup time", "Hora de recogida"),
            sideValue = if (pending) {
                routeEstimate?.let { formatDistance(it.distanceMeters) }
                    ?: if (routeEstimateLoading) tr("Calculating…", "Calculando…") else tr("Not estimated", "Sin estimar")
            } else {
                formatRideTime(booking.pickupAt)
            },
            sideSupporting = if (pending) {
                routeEstimate?.let { formatEta(it.durationSeconds) }
                    ?: routeEstimateError?.takeIf(String::isNotBlank)
                    ?: tr("Road miles and ETA", "Millas y tiempo estimado por carretera")
            } else {
                passengerPayment
            },
        )
        DriverRouteStops(
            pickupLabel = booking.pickupLabel,
            destinationLabel = booking.destinationLabel,
            meta = null,
        )
        if (!hasPreviewGeometry) {
            Text(
                tr("Route map is unavailable for this request.", "El mapa de la ruta no está disponible para esta solicitud."),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            RideMetricWell(
                label = tr("Passenger trip", "Viaje del pasajero"),
                value = tripValue,
                supportingText = tripDetail,
                modifier = Modifier.weight(1f),
            )
            if (pending) {
                RideMetricWell(
                    label = tr("Pickup time", "Hora de recogida"),
                    value = formatRideTime(booking.pickupAt),
                    supportingText = passengerPayment,
                    modifier = Modifier.weight(1f),
                )
            } else {
                RideMetricWell(
                    label = tr("Passengers", "Pasajeros"),
                    value = booking.passengerCount.toString(),
                    supportingText = paymentStatusLabel(booking.paymentStatus),
                    modifier = Modifier.weight(1f),
                )
            }
        }
        OutlinedButton(
            onClick = onEstimateRoute,
            enabled = !routeEstimateLoading && routeEstimateEnabled,
            modifier = Modifier.fillMaxWidth().height(48.dp),
        ) {
            Text(
                when {
                    routeEstimateLoading -> tr("Calculating road route…", "Calculando ruta por carretera…")
                    !routeEstimateEnabled -> tr("Road estimate unavailable", "Estimación por carretera no disponible")
                    routeEstimate != null -> tr("Refresh road distance and ETA", "Actualizar distancia y tiempo por carretera")
                    else -> tr("Get road distance and ETA", "Obtener distancia y tiempo por carretera")
                },
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        routeEstimateError?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error) }
        TextButton(
            onClick = { detailsExpanded = !detailsExpanded },
            modifier = Modifier.height(48.dp),
        ) { Text(if (detailsExpanded) tr("Hide trip details", "Ocultar detalles del viaje") else tr("Trip details and fees", "Detalles del viaje y cargos")) }
        if (detailsExpanded) {
        if (directDistanceMeters != null) {
            Text(tr("${formatDistance(directDistanceMeters.toDouble())} straight-line to pickup · calculated on this device", "${formatDistance(directDistanceMeters.toDouble())} en línea recta hasta la recogida · calculado en este dispositivo"), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        } else if (booking.routeGeometry == null) {
            Text(tr("Pickup coordinates are unavailable, so distance cannot be estimated.", "Las coordenadas de recogida no están disponibles, así que no se puede estimar la distancia."), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        } else if (hasLocationFix) {
            Text(tr("The location fix is too old. Refresh it to see distance.", "La ubicación es demasiado antigua. Actualízala para ver la distancia."), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                } else {
            Text(tr("Tap the location button for an on-device estimate.", "Toca el botón de ubicación para obtener una estimación en el dispositivo."), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        val offerPay = routeEstimate?.offer
        if (offerPay != null) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                RideMetricWell(
                    label = tr("Est. take-home per hour", "Pago neto est. por hora"),
                    value = offerPay.total.payPerHourCents?.let { driverPayHourly(it, offerPay.currency) }
                        ?: tr("Unavailable", "No disponible"),
                    supportingText = tr(
                        "Take-home ${formatMoneyCents(offerPay.total.payCents, offerPay.currency)}",
                        "Pago neto ${formatMoneyCents(offerPay.total.payCents, offerPay.currency)}",
                    ),
                    modifier = Modifier.weight(1f),
                )
                RideMetricWell(
                    label = tr("Est. take-home per mile", "Pago neto est. por milla"),
                    value = offerPay.total.payPerMileCents?.let { driverPayPerMile(it, offerPay.currency) }
                        ?: tr("Unavailable", "No disponible"),
                    supportingText = tr(
                        "To pickup ${offerPay.pickup.payPerMileCents?.let { driverPayPerMile(it, offerPay.currency) } ?: "—"} · Trip ${offerPay.trip.payPerMileCents?.let { driverPayPerMile(it, offerPay.currency) } ?: "—"}",
                        "A recogida ${offerPay.pickup.payPerMileCents?.let { driverPayPerMile(it, offerPay.currency) } ?: "—"} · Viaje ${offerPay.trip.payPerMileCents?.let { driverPayPerMile(it, offerPay.currency) } ?: "—"}",
                    ),
                    modifier = Modifier.weight(1f),
                )
            }
            Text(
                tr(
                    "After fees: ${formatMoneyCents(offerPay.bookingFeeCents, offerPay.currency)} booking fee + ${formatMoneyCents(offerPay.stripeFeeCents, offerPay.currency)} est. Stripe fee. Before tips." +
                        if (offerPay.pickupFeeCents > 0 && !offerPay.pickupFeeApproved) {
                            " Total includes the ${formatMoneyCents(offerPay.pickupFeeCents, offerPay.currency)} pickup fee if the passenger approves it."
                        } else "",
                    "Después de cargos: ${formatMoneyCents(offerPay.bookingFeeCents, offerPay.currency)} de cargo de reserva + ${formatMoneyCents(offerPay.stripeFeeCents, offerPay.currency)} de comisión est. de Stripe. Antes de propinas." +
                        if (offerPay.pickupFeeCents > 0 && !offerPay.pickupFeeApproved) {
                            " El total incluye el cargo de recogida de ${formatMoneyCents(offerPay.pickupFeeCents, offerPay.currency)} si el pasajero lo aprueba."
                        } else "",
                ),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }

        if (!routeEstimateEnabled) {
            Text(
                tr("Road estimates stay off until the server launch gate is enabled.", "Las estimaciones por carretera permanecen desactivadas hasta que se active la puerta de lanzamiento del servidor."),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        booking.requestedDriverName?.let { Text(tr("Requested driver · $it", "Conductor solicitado · $it"), style = MaterialTheme.typography.bodyMedium) }
        booking.driverName?.let { Text(tr("Driver · $it", "Conductor · $it"), style = MaterialTheme.typography.bodyMedium) }
        when (booking.dispatchStatus) {
            "waiting" -> Text(tr("Waiting for the requested driver.", "Esperando al conductor solicitado."), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            "fallback" -> Text(tr("This request is open to other available drivers.", "Esta solicitud está abierta a otros conductores disponibles."), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
        booking.dispatchMessage?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant) }
        }
    }
}

@Composable
private fun DriverHomeMapStage(
    graph: AppGraph,
    booking: Booking?,
    routeEstimate: DriverRouteEstimate?,
    driverLocation: DriverLocationFix?,
    showControls: Boolean = true,
    compactControls: Boolean = true,
    centerRequestToken: Int = 0,
    modifier: Modifier = Modifier,
) {
    val pickupGeometry = routeEstimate?.geometry
    val geometry = pickupGeometry ?: booking?.routeGeometry
    if (booking != null && geometry != null) {
        val showingPickupRoute = pickupGeometry != null
        RouteMapPanel(
            graph = graph,
            geometry = geometry,
            stops = if (showingPickupRoute) emptyList() else booking.stops,
            driverLocation = driverLocation?.let { MapLocation(it.latitude, it.longitude) },
            driverAccuracyMeters = driverLocation?.accuracyMeters,
            routeStyle = if (showingPickupRoute) MapRouteStyle.PICKUP else MapRouteStyle.TRIP,
            mapDescription = if (showingPickupRoute) {
                tr("Road route from the driver's current location to ${booking.pickupLabel}", "Ruta por carretera desde la ubicación actual del conductor hasta ${booking.pickupLabel}")
            } else {
                tr("Passenger trip route from ${booking.pickupLabel} to ${booking.destinationLabel}", "Ruta del viaje del pasajero de ${booking.pickupLabel} a ${booking.destinationLabel}")
            },
            modifier = modifier,
            fillHeight = true,
            showControls = showControls,
            compactControls = compactControls,
            centerRequestToken = centerRequestToken,
        )
    } else {
        DriverIdleMap(graph, driverLocation, centerRequestToken, modifier)
    }
}

@Composable
private fun DriverIdleMap(
    graph: AppGraph,
    driverLocation: DriverLocationFix? = null,
    centerRequestToken: Int = 0,
    modifier: Modifier = Modifier,
) {
    ServiceAreaMapPanel(
        graph = graph,
        modifier = modifier,
        driverLocation = driverLocation?.let { MapLocation(it.latitude, it.longitude) },
        driverAccuracyMeters = driverLocation?.accuracyMeters,
        centerRequestToken = centerRequestToken,
        mapDescription = tr(
            "Interactive map. When location is on, it centers on your current area. Drag to pan, pinch or double-tap to zoom.",
            "Mapa interactivo. Con la ubicación activa, se centra en tu zona actual. Arrastra para mover, pellizca o toca dos veces para acercar.",
        ),
    )
}

@Composable
private fun DriverMapLocationControl(
    locationLive: Boolean,
    locationBusy: Boolean,
    locationFix: DriverLocationFix?,
    locationFresh: Boolean,
    locationIssue: DriverLocationIssue?,
    onLocate: () -> Unit,
) {
    val context = LocalContext.current
    Column(
        modifier = Modifier.widthIn(max = 190.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        if (locationIssue != null) {
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = MaterialTheme.colorScheme.surface,
                contentColor = MaterialTheme.colorScheme.onSurface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.error.copy(alpha = 0.5f)),
                tonalElevation = 0.dp,
                shadowElevation = 2.dp,
            ) {
                Column(
                    modifier = Modifier.padding(start = 10.dp, end = 4.dp, top = 2.dp, bottom = 2.dp),
                ) {
                    Text(
                        when (locationIssue) {
                            DriverLocationIssue.PERMISSION -> tr("Location permission is off", "El permiso de ubicación está desactivado")
                            DriverLocationIssue.SERVICES -> tr("Device location is off", "La ubicación del dispositivo está desactivada")
                            DriverLocationIssue.WEAK_SIGNAL -> tr("Weak location signal", "Señal de ubicación débil")
                            DriverLocationIssue.NO_FIX -> tr("No location fix yet", "Aún no hay ubicación")
                            DriverLocationIssue.UNAVAILABLE -> tr("Location unavailable", "Ubicación no disponible")
                        },
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.error,
                        maxLines = 2,
                    )
                    when (locationIssue) {
                        DriverLocationIssue.PERMISSION -> Row(verticalAlignment = Alignment.CenterVertically) {
                            CompactMapAction(tr("Allow", "Permitir"), onClick = onLocate, enabled = !locationBusy)
                            CompactMapAction(tr("App settings", "Ajustes de la app"), onClick = { openAppLocationSettings(context) })
                        }
                        DriverLocationIssue.SERVICES -> CompactMapAction(tr("Location settings", "Ajustes de ubicación"), onClick = { openLocationSettings(context) })
                        DriverLocationIssue.WEAK_SIGNAL, DriverLocationIssue.NO_FIX -> CompactMapAction(tr("Try again", "Reintentar"), onClick = onLocate, enabled = !locationBusy)
                        DriverLocationIssue.UNAVAILABLE -> CompactMapAction(tr("Location settings", "Ajustes de ubicación"), onClick = { openLocationSettings(context) })
                    }
                }
            }
        }
        MapLocateButton(
            busy = locationBusy,
            active = locationFresh || (locationLive && locationFix != null),
            description = tr("My location", "Mi ubicación"),
            onClick = onLocate,
        )
        locationFix?.let { fix ->
            Surface(
                shape = RoundedCornerShape(10.dp),
                color = MaterialTheme.colorScheme.surface.copy(alpha = 0.92f),
                contentColor = if (locationFresh) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.error,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                tonalElevation = 0.dp,
                shadowElevation = 1.dp,
            ) {
                Text(
                    if (locationFresh) {
                        tr(
                            "±${fix.accuracyMeters.roundToInt()} m · ${formatFixAge(fix.capturedAtMillis)}",
                            "±${fix.accuracyMeters.roundToInt()} m · ${formatFixAge(fix.capturedAtMillis)}",
                        )
                    } else {
                        tr(
                            "Last fix · ${formatFixAge(fix.capturedAtMillis)}",
                            "Última lectura · ${formatFixAge(fix.capturedAtMillis)}",
                        )
                    },
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp),
                    style = MaterialTheme.typography.labelSmall,
                    maxLines = 1,
                )
            }
        }
    }
}

@Composable
private fun CompactMapAction(label: String, onClick: () -> Unit, enabled: Boolean = true) {
    TextButton(
        onClick = onClick,
        enabled = enabled,
        modifier = Modifier.height(48.dp),
        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 0.dp),
    ) {
        Text(label, style = MaterialTheme.typography.labelLarge, maxLines = 1)
    }
}

@Composable
private fun DriverSecondaryBookings(
    bookings: List<Booking>,
    routeEstimates: Map<String, DriverRouteEstimate>,
    onSelect: (String) -> Unit,
) {
    if (bookings.isEmpty()) return
    Column(modifier = Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(6.dp)) {
        Text(
            tr("Other rides", "Otros viajes"),
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        bookings.forEach { booking ->
            val pending = booking.status == "pending" || booking.status == "requested"
            val basePay = routeEstimates[booking.id]?.offer ?: booking.offerBase
            val pay = basePay?.let { formatMoneyCents(it.total.payCents, it.currency) }
                ?: booking.fareTotalCents?.let { formatMoneyCents(it, booking.currency) }
                ?: tr("Unavailable", "No disponible")
            Surface(
                onClick = { onSelect(booking.id) },
                modifier = Modifier.fillMaxWidth(),
                shape = MaterialTheme.shapes.small,
                color = MaterialTheme.colorScheme.surface,
                contentColor = MaterialTheme.colorScheme.onSurface,
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.7f)),
                tonalElevation = 0.dp,
                shadowElevation = 0.dp,
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                        Text(
                            if (pending) tr("New offer", "Nueva oferta") else statusLabel(booking.status, booking.driverOnOtherRideAt),
                            style = MaterialTheme.typography.labelLarge,
                            color = MaterialTheme.colorScheme.primary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            "${booking.pickupLabel} → ${booking.destinationLabel}",
                            style = MaterialTheme.typography.bodyMedium,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    Text(
                        pay,
                        style = MaterialTheme.typography.titleMedium.copy(fontFeatureSettings = "tnum"),
                        maxLines = 1,
                    )
                }
            }
        }
    }
}

@Composable
private fun DriverPrimaryActionBar(
    graph: AppGraph,
    booking: Booking,
    workingDecision: String?,
    actionError: String?,
    compact: Boolean = false,
    onAccept: () -> Unit,
    onDecline: () -> Unit,
    onOpen: () -> Unit,
) {
    val pending = booking.status == "pending" || booking.status == "requested"
    val working = workingDecision != null
    val cardAcceptanceClosed = booking.paymentMethod == "card" && !graph.config.stripePaymentsEnabled
    val buttonHeight = if (compact) 48.dp else 52.dp
    Surface(
        color = MaterialTheme.colorScheme.surface,
        contentColor = MaterialTheme.colorScheme.onSurface,
        tonalElevation = 0.dp,
        shadowElevation = 0.dp,
    ) {
        Column(modifier = Modifier.fillMaxWidth()) {
            Box(modifier = Modifier.fillMaxWidth().height(1.dp).background(MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.6f)))
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp)
                    .padding(top = if (compact) 4.dp else 10.dp, bottom = if (compact) 6.dp else 12.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                actionError?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }
                if (pending) {
                    if (cardAcceptanceClosed) {
                        Text(
                            tr("Card capture is unavailable while the payment gate is closed.", "El cobro con tarjeta no está disponible mientras la puerta de pagos esté cerrada."),
                            style = MaterialTheme.typography.labelMedium,
                            color = MaterialTheme.colorScheme.error,
                        )
                    }
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        OutlinedButton(
                            onClick = onDecline,
                            enabled = graph.config.bookingRequestsEnabled && !working,
                            modifier = Modifier.weight(1f).height(buttonHeight),
                        ) { Text(if (workingDecision == "decline") tr("Saving…", "Guardando…") else tr("Decline", "Rechazar")) }
                        Button(
                            onClick = onAccept,
                            enabled = graph.config.bookingRequestsEnabled && !working && !cardAcceptanceClosed,
                            modifier = Modifier.weight(1.25f).height(buttonHeight),
                        ) { Text(if (workingDecision == "accept") tr("Saving…", "Guardando…") else tr("Accept ride", "Aceptar viaje")) }
                    }
                } else {
                    Button(
                        onClick = onOpen,
                        modifier = Modifier.fillMaxWidth().height(buttonHeight),
                    ) { Text(tr("Open ride", "Abrir viaje")) }
                }
            }
        }
    }
}

@Composable
private fun DriverSheetTools(
    graph: AppGraph,
    profileId: String,
    bookings: List<Booking>,
    location: DriverLocationFix?,
    locationHelpExpanded: Boolean,
    onToggleLocationHelp: () -> Unit,
    reservationPlannerExpanded: Boolean,
    onToggleReservationPlanner: () -> Unit,
) {
    val context = LocalContext.current
    Column(modifier = Modifier.fillMaxWidth()) {
        location?.let { fix ->
            val fresh = hasFreshQueueLocation(fix)
            Text(
                tr(
                    "${if (fresh) "Location ready" else "Location is old"} · ±${fix.accuracyMeters.roundToInt()} m · ${formatFixAge(fix.capturedAtMillis)}",
                    "${if (fresh) "Ubicación lista" else "La ubicación es antigua"} · ±${fix.accuracyMeters.roundToInt()} m · ${formatFixAge(fix.capturedAtMillis)}",
                ),
                style = MaterialTheme.typography.labelMedium,
                color = if (fresh) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.error,
            )
        }
        TextButton(onClick = onToggleLocationHelp, modifier = Modifier.height(48.dp)) {
            Text(
                if (locationHelpExpanded) tr("Hide location & privacy", "Ocultar ubicación y privacidad") else tr("Location & privacy", "Ubicación y privacidad"),
                style = MaterialTheme.typography.labelLarge,
            )
        }
        if (locationHelpExpanded) {
            Column(modifier = Modifier.fillMaxWidth().padding(bottom = 4.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                location?.let { fix ->
                    Text(
                        tr("Device fix ±${fix.accuracyMeters.roundToInt()} m · ${formatFixAge(fix.capturedAtMillis)}. Distance to route start is straight-line, not road distance or ETA.", "Ubicación del dispositivo ±${fix.accuracyMeters.roundToInt()} m · ${formatFixAge(fix.capturedAtMillis)}. La distancia al inicio de la ruta es en línea recta, no distancia por carretera ni tiempo estimado."),
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                if (!hasPreciseQueueLocationPermission(context)) {
                    Text(
                        tr("Approximate location only. Allow precise location to use road estimates.", "Solo ubicación aproximada. Permite la ubicación precisa para usar estimaciones por carretera."),
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                Text(
                    tr("Queue refreshes while this screen is open. Straight-line distance stays on this device. With precise location allowed and road estimates open, new offers use one fresh location to calculate the road distance and ETA; Steadlane does not save that point as ride tracking.", "La cola se actualiza mientras esta pantalla está abierta. La distancia en línea recta permanece en este dispositivo. Con la ubicación precisa permitida y las estimaciones por carretera activas, las nuevas ofertas usan una ubicación reciente para calcular la distancia por carretera y el tiempo estimado; Steadlane no guarda ese punto como seguimiento del viaje."),
                    style = MaterialTheme.typography.labelMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
        TextButton(onClick = onToggleReservationPlanner, modifier = Modifier.height(48.dp)) {
            Text(
                if (reservationPlannerExpanded) tr("Hide reservation planner", "Ocultar planificador de reservas") else tr("Reservation planner", "Planificador de reservas"),
                style = MaterialTheme.typography.labelLarge,
            )
        }
        if (reservationPlannerExpanded) {
            DriverReservationPanel(graph, profileId, bookings, location)
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DriverOfferSheet(
    graph: AppGraph,
    offer: Booking,
    pickupRoute: DriverRouteEstimate?,
    pickupRouteBusy: Boolean,
    pickupRouteError: String?,
    location: DriverLocationFix?,
    workingDecision: String?,
    actionError: String?,
    onAccept: () -> Unit,
    onDecline: () -> Unit,
    onReview: () -> Unit,
    onDismiss: () -> Unit,
) {
    val working = workingDecision != null
    val sheetState = rememberModalBottomSheetState(
        skipPartiallyExpanded = true,
        confirmValueChange = { value -> !(working && value == SheetValue.Hidden) },
    )
    var offerDetailsExpanded by remember(offer.id) { mutableStateOf(false) }
    val cardAcceptanceClosed = offer.paymentMethod == "card" && !graph.config.stripePaymentsEnabled
    val pickupRouteValue = pickupRoute?.let { formatDistance(it.distanceMeters) }
        ?: when {
            pickupRouteBusy -> tr("Calculating…", "Calculando…")
            !graph.config.driverRouteEstimatesEnabled -> tr("Unavailable", "No disponible")
            pickupRouteError != null -> tr("Unavailable", "No disponible")
            else -> tr("Not estimated", "Sin estimar")
        }
    val pickupRouteDetail = pickupRoute?.let { formatEta(it.durationSeconds) }
        ?: pickupRouteError
        ?: location?.let { fix ->
            directDistanceMeters(fix, offer)?.let {
                tr("${formatDistance(it.toDouble())} straight-line on device", "${formatDistance(it.toDouble())} en línea recta en el dispositivo")
            }
        }
        ?: if (pickupRouteBusy) tr("Waiting for road route", "Esperando ruta por carretera") else tr("Road route unavailable", "Ruta por carretera no disponible")
    val offerPay = pickupRoute?.offer
    val totalPay = offerPay ?: offer.offerBase
    val payAmount = totalPay?.total?.payCents?.let {
        formatMoneyCents(it, totalPay.currency)
    } ?: offer.fareTotalCents?.let {
        formatMoneyCents(it, offer.currency)
    } ?: tr("Unavailable", "No disponible")
    val passengerPayment = tr(
        "${offer.passengerCount} passenger${if (offer.passengerCount == 1) "" else "s"} · ${paymentStatusLabel(offer.paymentStatus)}",
        "${offer.passengerCount} ${if (offer.passengerCount == 1) "pasajero" else "pasajeros"} · ${paymentStatusLabel(offer.paymentStatus)}",
    )

    ModalBottomSheet(
        onDismissRequest = { if (!working) onDismiss() },
        sheetState = sheetState,
        containerColor = MaterialTheme.colorScheme.surface,
        contentColor = MaterialTheme.colorScheme.onSurface,
        shape = RoundedCornerShape(topStart = 24.dp, topEnd = 24.dp),
        dragHandle = { BottomSheetDefaults.DragHandle() },
        tonalElevation = 0.dp,
    ) {
        Column(modifier = Modifier.fillMaxWidth()) {
            Row(
                modifier = Modifier.fillMaxWidth().padding(start = 16.dp, end = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
                    Text(
                        tr("New ride request", "Nueva solicitud de viaje"),
                        style = MaterialTheme.typography.titleLarge,
                        modifier = Modifier.semantics { heading() },
                    )
                    Text(
                        formatRideTime(offer.pickupAt),
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                TextButton(onClick = onDismiss, enabled = !working, modifier = Modifier.height(48.dp)) {
                    Text(tr("Dismiss", "Descartar"))
                }
            }
            Column(
                modifier = Modifier
                    .weight(1f, fill = false)
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(horizontal = 16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                DriverPayHero(
                    label = tr("Est. take-home", "Pago neto est."),
                    amount = payAmount,
                    supportingText = totalPay?.let { pay ->
                        tr(
                            "After ${formatMoneyCents(pay.feesCents, pay.currency)} fees · before tips",
                            "Después de ${formatMoneyCents(pay.feesCents, pay.currency)} en cargos · antes de propinas",
                        )
                    },
                    sideLabel = tr("Est. take-home per hour", "Pago neto est. por hora"),
                    sideValue = offerPay?.total?.payPerHourCents?.let { driverPayHourly(it, offerPay.currency) }
                        ?: tr("Unavailable", "No disponible"),
                    sideSupporting = offerPay?.let {
                        tr(
                            "${it.total.durationMinutes.toInt()} min: pickup drive + trip",
                            "${it.total.durationMinutes.toInt()} min: ida a recogida + viaje",
                        )
                    },
                )
                DriverRouteStops(
                    pickupLabel = offer.pickupLabel,
                    destinationLabel = offer.destinationLabel,
                    meta = passengerPayment,
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    RideMetricWell(
                        label = tr("Road to pickup", "Ruta a la recogida"),
                        value = pickupRouteValue,
                        supportingText = pickupRouteDetail,
                        modifier = Modifier.weight(1f),
                    )
                    RideMetricWell(
                        label = tr("Passenger trip", "Viaje del pasajero"),
                        value = offer.distanceMiles?.let { "%.1f mi".format(Locale.US, it) } ?: tr("Unavailable", "No disponible"),
                        supportingText = offer.durationMinutes?.let { "${it.toInt()} min" } ?: tr("Time unavailable", "Hora no disponible"),
                        modifier = Modifier.weight(1f),
                    )
                }
                if (pickupRoute == null) {
                    Text(
                        when {
                            !graph.config.driverRouteEstimatesEnabled -> tr("Road distance and ETA are closed.", "La distancia por carretera y el tiempo estimado están cerrados.")
                            pickupRouteBusy -> tr("Calculating road distance and ETA…", "Calculando distancia por carretera y tiempo estimado…")
                            pickupRouteError != null -> pickupRouteError
                            else -> tr("Road distance and ETA are not available yet.", "La distancia por carretera y el tiempo estimado aún no están disponibles.")
                        },
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                TextButton(
                    onClick = { offerDetailsExpanded = !offerDetailsExpanded },
                    modifier = Modifier.height(48.dp),
                ) { Text(if (offerDetailsExpanded) tr("Hide trip details", "Ocultar detalles del viaje") else tr("Trip details and fees", "Detalles del viaje y cargos")) }
                if (offerDetailsExpanded) {
                    Column(modifier = Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        totalPay?.let { pay ->
                            val pickupNote = if (pay.pickupFeeCents > 0 && !pay.pickupFeeApproved) {
                                tr(
                                    " Includes the ${formatMoneyCents(pay.pickupFeeCents, pay.currency)} pickup fee if the passenger approves it.",
                                    " Incluye el cargo de recogida de ${formatMoneyCents(pay.pickupFeeCents, pay.currency)} si el pasajero lo aprueba.",
                                )
                            } else {
                                ""
                            }
                            Text(
                                tr(
                                    "After ${formatMoneyCents(pay.feesCents, pay.currency)} fees: ${formatMoneyCents(pay.bookingFeeCents, pay.currency)} booking fee + ${formatMoneyCents(pay.stripeFeeCents, pay.currency)} est. Stripe fee.$pickupNote",
                                    "Después de ${formatMoneyCents(pay.feesCents, pay.currency)} en cargos: ${formatMoneyCents(pay.bookingFeeCents, pay.currency)} de cargo de reserva + ${formatMoneyCents(pay.stripeFeeCents, pay.currency)} de comisión est. de Stripe.$pickupNote",
                                ),
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            RideMetricWell(
                                label = tr("Per mile to pickup", "Por milla a la recogida"),
                                value = offerPay?.pickup?.payPerMileCents?.let { driverPayPerMile(it, offerPay.currency) }
                                    ?: tr("Unavailable", "No disponible"),
                                supportingText = offerPay?.let { pay ->
                                    if (pay.pickupFeeCents > 0 && !pay.pickupFeeApproved) {
                                        tr("Pickup fee if approved", "Cargo de recogida si se aprueba")
                                    } else {
                                        tr("Pickup distance fee", "Cargo por distancia de recogida")
                                    }
                                },
                                modifier = Modifier.weight(1f),
                            )
                            RideMetricWell(
                                label = tr("Per mile trip", "Por milla del viaje"),
                                value = offerPay?.trip?.payPerMileCents?.let { driverPayPerMile(it, offerPay.currency) }
                                    ?: tr("Unavailable", "No disponible"),
                                supportingText = offerPay?.let {
                                    tr(
                                        "Take-home over ${"%.1f".format(Locale.US, it.trip.distanceMiles)} mi",
                                        "Pago neto por ${"%.1f".format(Locale.US, it.trip.distanceMiles)} mi",
                                    )
                                },
                                modifier = Modifier.weight(1f),
                            )
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            RideMetricWell(
                                label = tr("Total per mile", "Total por milla"),
                                value = offerPay?.total?.payPerMileCents?.let { driverPayPerMile(it, offerPay.currency) }
                                    ?: tr("Unavailable", "No disponible"),
                                supportingText = offerPay?.let {
                                    tr(
                                        "${"%.1f".format(Locale.US, it.total.distanceMiles)} mi total",
                                        "${"%.1f".format(Locale.US, it.total.distanceMiles)} mi en total",
                                    )
                                },
                                modifier = Modifier.weight(1f),
                            )
                            RideMetricWell(
                                label = tr("Pickup time", "Hora de recogida"),
                                value = formatRideTime(offer.pickupAt),
                                modifier = Modifier.weight(1f),
                            )
                        }
                    }
                }
                TextButton(onClick = onReview, enabled = !working, modifier = Modifier.height(48.dp)) {
                    Text(tr("Review request", "Revisar solicitud"), style = MaterialTheme.typography.labelLarge)
                }
                Spacer(Modifier.height(2.dp))
            }
            Column(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp).padding(top = 8.dp, bottom = 16.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                actionError?.let { Text(it, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodyMedium) }
                if (cardAcceptanceClosed) {
                    Text(
                        tr("Card capture is unavailable while the payment gate is closed.", "El cobro con tarjeta no está disponible mientras la puerta de pagos esté cerrada."),
                        style = MaterialTheme.typography.labelMedium,
                        color = MaterialTheme.colorScheme.error,
                    )
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedButton(
                        onClick = onDecline,
                        enabled = graph.config.bookingRequestsEnabled && !working,
                        modifier = Modifier.weight(1f).height(52.dp),
                    ) { Text(if (workingDecision == "decline") tr("Saving…", "Guardando…") else tr("Decline", "Rechazar")) }
                    Button(
                        onClick = onAccept,
                        enabled = graph.config.bookingRequestsEnabled && !working && !cardAcceptanceClosed,
                        modifier = Modifier.weight(1.25f).height(52.dp),
                    ) { Text(if (workingDecision == "accept") tr("Saving…", "Guardando…") else tr("Accept ride", "Aceptar viaje")) }
                }
            }
        }
    }
}

private enum class DriverLocationIssue { PERMISSION, SERVICES, WEAK_SIGNAL, NO_FIX, UNAVAILABLE }

private fun driverLocationIssue(result: DriverLocationResult): DriverLocationIssue? = when (result) {
    is DriverLocationResult.Available -> null
    is DriverLocationResult.Imprecise -> DriverLocationIssue.WEAK_SIGNAL
    DriverLocationResult.PermissionDenied -> DriverLocationIssue.PERMISSION
    DriverLocationResult.ServicesOff -> DriverLocationIssue.SERVICES
    DriverLocationResult.ProvidersUnavailable -> DriverLocationIssue.UNAVAILABLE
    DriverLocationResult.Timeout -> DriverLocationIssue.NO_FIX
}

private fun driverLocationErrorMessage(result: DriverLocationResult): String? = when (result) {
    is DriverLocationResult.Available -> null
    is DriverLocationResult.Imprecise -> trNow(
        "Only a weak location was found (±${result.bestAccuracyMeters.roundToInt()} m). Move to an open area and try again.",
        "Solo se encontró una ubicación débil (±${result.bestAccuracyMeters.roundToInt()} m). Muévete a un área abierta e inténtalo de nuevo.",
    )
    DriverLocationResult.PermissionDenied -> trNow(
        "Location permission is off. Allow location for Steadlane or keep using the queue without distance estimates.",
        "El permiso de ubicación está desactivado. Permite la ubicación para Steadlane o sigue usando la cola sin estimaciones de distancia.",
    )
    DriverLocationResult.ServicesOff -> trNow(
        "Device location is off. Turn on location to get a fix.",
        "La ubicación del dispositivo está desactivada. Actívala para obtener una ubicación.",
    )
    DriverLocationResult.ProvidersUnavailable -> trNow(
        "No location provider is available on this device. The queue works without distance estimates.",
        "No hay un proveedor de ubicación disponible en este dispositivo. La cola funciona sin estimaciones de distancia.",
    )
    DriverLocationResult.Timeout -> trNow(
        "No fresh location fix yet. Move to an open area and tap Try again.",
        "Aún no hay una ubicación reciente. Muévete a un área abierta y toca Reintentar.",
    )
}

private fun openLocationSettings(context: Context) {
    val intent = Intent(Settings.ACTION_LOCATION_SOURCE_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    runCatching { context.startActivity(intent) }
}

private fun openAppLocationSettings(context: Context) {
    val intent = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${context.packageName}"))
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    runCatching { context.startActivity(intent) }.onFailure { openLocationSettings(context) }
}

private fun directDistanceMeters(origin: DriverLocationFix, booking: Booking): Float? {
    if (!isFreshDriverFix(origin, System.currentTimeMillis())) return null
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
    val secondsOld = ((System.currentTimeMillis() - epochMillis) / 1_000L).coerceAtLeast(0L)
    return when {
        secondsOld < 5L -> trNow("just now", "ahora mismo")
        secondsOld < 60L -> trNow("$secondsOld sec ago", "hace $secondsOld s")
        secondsOld < 3_600L -> trNow("${secondsOld / 60L} min ago", "hace ${secondsOld / 60L} min")
        else -> trNow("${secondsOld / 3_600L} h ago", "hace ${secondsOld / 3_600L} h")
    }
}

private fun hasFreshQueueLocation(location: DriverLocationFix?): Boolean =
    isUsableDriverFix(location, System.currentTimeMillis())

private object DriverOfferNotifications {
    private const val CHANNEL_ID = "steadlane_driver_offers_v2"

    fun post(
        context: Context,
        booking: Booking,
        pickupRoute: DriverRouteEstimate? = null,
        onlyAlertOnce: Boolean = false,
    ) {
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return
        val manager = context.getSystemService(NotificationManager::class.java)
        if (!manager.areNotificationsEnabled()) return
        val language = AppLanguageStore.load(context)
        fun loc(english: String, spanish: String): String = translate(language, english, spanish)
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, loc("New driver requests", "Nuevas solicitudes de conductor"), NotificationManager.IMPORTANCE_HIGH).apply {
                description = loc("Alerts you when a new ride request appears in the driver queue.", "Te avisa cuando aparece una nueva solicitud de viaje en la cola del conductor.")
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
        val offerPay = pickupRoute?.offer
        val basePay = offerPay ?: booking.offerBase
        val approach = pickupRoute?.let { loc("Pickup ${formatDistance(it.distanceMeters)} · ${formatEta(it.durationSeconds)}", "Recogida ${formatDistance(it.distanceMeters)} · ${formatEta(it.durationSeconds)}") }
        val trip = booking.distanceMiles?.let { loc("Trip %.1f mi".format(Locale.US, it), "Viaje %.1f mi".format(Locale.US, it)) }
        val fare = booking.fareTotalCents?.let { formatMoneyCents(it, booking.currency) }
        val payHeadline = basePay?.total?.payCents?.let { formatMoneyCents(it, basePay.currency) }
        val hourly = offerPay?.total?.payPerHourCents?.let { driverPayHourly(it, offerPay.currency) }
        val perMile = offerPay?.total?.payPerMileCents?.let { driverPayPerMile(it, offerPay.currency) }
        val pickupRate = offerPay?.let { pay ->
            pay.pickup.payPerMileCents?.let {
                loc("${driverPayPerMile(it, pay.currency)} to pickup", "${driverPayPerMile(it, pay.currency)} a la recogida")
            }
        }
        val tripRate = offerPay?.let { pay ->
            pay.trip.payPerMileCents?.let {
                loc("${driverPayPerMile(it, pay.currency)} trip", "${driverPayPerMile(it, pay.currency)} viaje")
            }
        }
        val pickupFeeNote = offerPay?.takeIf { it.pickupFeeCents > 0 && !it.pickupFeeApproved }?.let { pay ->
            loc(
                "Includes ${formatMoneyCents(pay.pickupFeeCents, pay.currency)} pickup fee if approved.",
                "Incluye ${formatMoneyCents(pay.pickupFeeCents, pay.currency)} de cargo de recogida si se aprueba.",
            )
        }
        val feeNote = basePay?.let { pay ->
            loc(
                "After ${formatMoneyCents(pay.feesCents, pay.currency)} fees: ${formatMoneyCents(pay.bookingFeeCents, pay.currency)} booking fee + ${formatMoneyCents(pay.stripeFeeCents, pay.currency)} est. Stripe fee",
                "Después de ${formatMoneyCents(pay.feesCents, pay.currency)} en cargos: ${formatMoneyCents(pay.bookingFeeCents, pay.currency)} de cargo de reserva + ${formatMoneyCents(pay.stripeFeeCents, pay.currency)} de comisión est. de Stripe",
            )
        }
        val fareNote = if (payHeadline == null) fare?.let { loc("Passenger fare $it", "Tarifa del pasajero $it") } else null
        val detail = listOfNotNull(hourly, perMile, approach, trip, formatRideTime(booking.pickupAt)).joinToString(" · ")
        val detailLong = listOfNotNull(
            payHeadline?.let { loc("Est. take-home $it", "Pago neto est. $it") },
            feeNote ?: fareNote,
            hourly,
            perMile?.let { loc("$it total", "$it total") },
            pickupRate,
            tripRate,
            approach,
            trip,
            formatRideTime(booking.pickupAt),
            pickupFeeNote,
        ).joinToString(" · ")
        val title = if (payHeadline != null) {
            loc("New ride request · $payHeadline", "Nueva solicitud de viaje · $payHeadline")
        } else {
            loc("New ride request", "Nueva solicitud de viaje")
        }
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_steadlane)
            .setContentTitle(title)
            .setContentText(detail)
            .setStyle(NotificationCompat.BigTextStyle().bigText(loc("$detailLong. Open Steadlane to review and respond.", "$detailLong. Abre Steadlane para revisar y responder.")))
            .setCategory(NotificationCompat.CATEGORY_EVENT)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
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
                loadError = cause.message ?: trNow("Your schedule could not be loaded.", "No se pudo cargar tu horario.")
            } finally {
                loading = false
            }
        }
    }
    androidx.compose.runtime.LaunchedEffect(Unit) { load() }

    ScreenContent(modifier = Modifier.verticalScroll(rememberScrollState())) {
        ScreenHeading(
            tr("Driver", "Conductor"),
            tr("Weekly schedule", "Horario semanal"),
            tr("Saved windows use America/New_York local time. Use driver home to go online or offline.", "Los horarios guardados usan la hora local de America/New_York. Usa el inicio del conductor para conectarte o desconectarte."),
        )
        if (loading && !loaded) LoadingMessage(tr("Loading saved days…", "Cargando días guardados…"))
        loadError?.let { ErrorMessage(it, ::load) }
        if (loaded && loadError == null) {
            SolidPanel {
                Column(modifier = Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    days.forEachIndexed { index, day ->
                        AvailabilityDay(
                            day = day,
                            onChange = { next -> days[index] = next; savedMessage = null; saveError = null },
                        )
                    }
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
                            saveError = trNow("${invalid.name} must end later than it starts. Overnight windows are not supported.", "${spanishDayName(invalid.name)} debe terminar después de que empiece. No se admiten horarios nocturnos.")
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
                                    savedMessage = trNow("Schedule saved.", "Horario guardado.")
                                } catch (cause: Exception) {
                                    saveError = cause.message ?: trNow("Your schedule could not be saved.", "No se pudo guardar tu horario.")
                                } finally {
                                    saving = false
                                }
                            }
                        }
                    },
                    enabled = loaded && !saving,
                    modifier = Modifier.fillMaxWidth().height(52.dp),
                ) { Text(if (saving) tr("Saving schedule…", "Guardando horario…") else tr("Save weekly schedule", "Guardar horario semanal")) }
            }
        }
    }
}

@Composable
private fun AvailabilityDay(
    day: EditableWindow,
    onChange: (EditableWindow) -> Unit,
) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        color = MaterialTheme.colorScheme.surfaceVariant,
        contentColor = MaterialTheme.colorScheme.onSurface,
        shape = MaterialTheme.shapes.small,
    ) {
        Column(
            modifier = Modifier.padding(horizontal = 8.dp, vertical = 8.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(
                    checked = day.enabled,
                    onCheckedChange = { onChange(day.copy(enabled = it)) },
                    modifier = Modifier.semantics { contentDescription = trNow("Include ${day.name}", "Incluir ${spanishDayName(day.name)}") },
                )
                Text(
                    tr(day.name, spanishDayName(day.name)),
                    style = MaterialTheme.typography.titleMedium,
                    modifier = Modifier.weight(1f),
                )
            }
            if (day.enabled) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    TimeButton(tr("From", "Desde"), day.startTime, Modifier.weight(1f)) { selected ->
                        onChange(day.copy(startTime = selected))
                    }
                    TimeButton(tr("To", "Hasta"), day.endTime, Modifier.weight(1f)) { selected ->
                        onChange(day.copy(endTime = selected))
                    }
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
        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 0.dp),
    ) {
        Text(
            "$label · ${time.format(java.time.format.DateTimeFormatter.ofPattern(if (DateFormat.is24HourFormat(context)) "HH:mm" else "h:mm a"))}",
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
internal fun DriverEarningsScreen(graph: AppGraph) {
    if (!graph.config.driverEarningsEnabled) {
        ScreenContent(modifier = Modifier.verticalScroll(rememberScrollState())) {
            ScreenHeading(tr("Driver", "Conductor"), tr("Take-home pay", "Pago neto"), tr("Completed ride pay and payment records.", "Pago de viajes completados y registros de pago."))
            FeatureClosed(tr("Fare history is closed", "El historial de tarifas está cerrado"), tr("Driver earnings stay unavailable until the earnings launch gate passes.", "Las ganancias del conductor siguen sin estar disponibles hasta que se active la puerta de lanzamiento de ganancias."))
        }
        return
    }
    var earnings by remember { mutableStateOf<DriverEarnings?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(true) }
    var shareError by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    fun refresh() {
        loading = true
        error = null
        scope.launch {
            try {
                earnings = graph.api.getDriverEarnings()
            } catch (cause: Exception) {
                error = cause.message ?: trNow("Take-home pay could not be loaded.", "No se pudo cargar el pago neto.")
            } finally {
                loading = false
            }
        }
    }
    androidx.compose.runtime.LaunchedEffect(Unit) { refresh() }

    ScreenContent(modifier = Modifier.verticalScroll(rememberScrollState())) {
        ScreenHeading(tr("Driver", "Conductor"), tr("Take-home pay", "Pago neto"), tr("Completed ride pay after booking fees and Stripe fees.", "Pago de viajes completados después de cargos de reserva y comisiones de Stripe."))
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
            TextButton(onClick = ::refresh, enabled = !loading, modifier = Modifier.height(48.dp)) { Text(tr("Refresh", "Actualizar")) }
        }
        if (loading && earnings == null) LoadingMessage(tr("Loading take-home pay…", "Cargando pago neto…"))
        error?.let { ErrorMessage(it, title = tr("Take-home pay unavailable", "Pago neto no disponible"), retry = ::refresh) }
        earnings?.let { result ->
            Surface(
                modifier = Modifier.fillMaxWidth(),
                color = MaterialTheme.colorScheme.primaryContainer,
                contentColor = MaterialTheme.colorScheme.onPrimaryContainer,
                shape = MaterialTheme.shapes.medium,
            ) {
                Column(modifier = Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Text(tr("Take-home pay", "Pago neto"), style = MaterialTheme.typography.labelLarge)
                    Text(
                        formatMoneyCents(result.summary.takeHomePayCents, result.summary.currency),
                        style = MaterialTheme.typography.displaySmall,
                    )
                    Text(
                        tr("${result.summary.completedRideCount} completed rides", "${result.summary.completedRideCount} ${if (result.summary.completedRideCount == 1) "viaje completado" else "viajes completados"}"),
                        style = MaterialTheme.typography.titleMedium,
                    )
                    if (result.summary.provisional) {
                        Text(tr("Provisional beta records", "Registros provisionales de beta"), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.tertiary)
                    }
                }
            }
            SolidPanel {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        tr("Gross passenger fares", "Tarifas brutas del pasajero"),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.weight(1f),
                    )
                    Text(
                        formatMoneyCents(result.summary.grossCompletedFareCents, result.summary.currency),
                        style = MaterialTheme.typography.titleMedium,
                    )
                }
                Text(
                    result.summary.takeHomeDescription,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                OutlinedButton(
                    onClick = {
                        shareError = null
                        if (!shareText(context, trNow("Share driver statement", "Compartir estado de cuenta del conductor"), buildDriverStatementCsv(result), "text/csv")) {
                            shareError = trNow("The share sheet did not open. Try again.", "No se abrió el menú para compartir. Inténtalo de nuevo.")
                        }
                    },
                    modifier = Modifier.fillMaxWidth().height(48.dp),
                ) { Text(tr("Share statement (CSV)", "Compartir estado de cuenta (CSV)")) }
                shareError?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.error) }
            }
            result.transferredTips?.let { tips ->
                SolidPanel {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            tr("Transferred tips", "Propinas transferidas"),
                            style = MaterialTheme.typography.titleMedium,
                            modifier = Modifier.weight(1f),
                        )
                        Text(
                            formatMoneyCents(tips.summary.transferredTipCents, tips.summary.currency),
                            style = MaterialTheme.typography.titleLarge,
                            color = MaterialTheme.colorScheme.primary,
                        )
                    }
                    Text(
                        tr("${tips.summary.tipCount} confirmed Stripe transfers", "${tips.summary.tipCount} ${if (tips.summary.tipCount == 1) "transferencia de Stripe confirmada" else "transferencias de Stripe confirmadas"}"),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                    Text(
                        tr("Sent to your connected payout account. Bank payout timing is separate.", "Enviadas a tu cuenta de pagos conectada. El plazo del depósito bancario es independiente."),
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    if (tips.activity.isEmpty()) {
                        Text(tr("No tips transferred yet.", "Aún no se han transferido propinas."), style = MaterialTheme.typography.bodyMedium)
                    } else {
                        tips.activity.forEach { tip ->
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                            ) {
                                Text(formatRideTime(tip.transferredAt), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                Text(formatMoneyCents(tip.amountCents, tip.currency), style = MaterialTheme.typography.labelLarge)
                            }
                        }
                    }
                }
            }
            if (result.activity.isEmpty()) {
                EmptyMessage(tr("No completed rides yet", "Aún no hay viajes completados"), tr("Completed ride pay will appear here.", "El pago de viajes completados aparecerá aquí."))
            } else {
                Text(
                    tr("Completed rides", "Viajes completados"),
                    style = MaterialTheme.typography.titleLarge,
                    modifier = Modifier.semantics { heading() },
                )
                SolidPanel {
                    result.activity.forEachIndexed { index, row ->
                        val feesCents = row.bookingFeeCents + row.stripeFeeCents
                        val pickupNote = if (row.pickupFeeCents > 0) {
                            tr(
                                " Includes the ${formatMoneyCents(row.pickupFeeCents, row.currency)} approved pickup fee.",
                                " Incluye el cargo de recogida aprobado de ${formatMoneyCents(row.pickupFeeCents, row.currency)}.",
                            )
                        } else {
                            ""
                        }
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp), modifier = Modifier.fillMaxWidth()) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                                verticalAlignment = Alignment.Top,
                            ) {
                                Text(
                                    "${row.pickupLabel} → ${row.destinationLabel}",
                                    style = MaterialTheme.typography.titleMedium,
                                    modifier = Modifier.weight(1f),
                                    maxLines = 3,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(
                                        if (row.stripeFeeEstimated) tr("Est. take-home", "Pago neto est.") else tr("Take-home", "Pago neto"),
                                        style = MaterialTheme.typography.labelMedium,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    )
                                    Text(
                                        formatMoneyCents(row.takeHomePayCents, row.currency),
                                        style = MaterialTheme.typography.titleMedium,
                                        color = MaterialTheme.colorScheme.primary,
                                    )
                                }
                            }
                            Text(
                                "${formatRideTime(row.completedAt)} · ${paymentStatusLabel(row.paymentStatus)}",
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                            Text(
                                if (row.stripeFeeEstimated) {
                                    tr(
                                        "Passenger fare ${formatMoneyCents(row.grossFareCents, row.currency)}. Est. after ${formatMoneyCents(feesCents, row.currency)} fees: ${formatMoneyCents(row.bookingFeeCents, row.currency)} booking fee + ${formatMoneyCents(row.stripeFeeCents, row.currency)} Stripe fee.$pickupNote Stripe fee is estimated until the card payment settles.",
                                        "Tarifa del pasajero ${formatMoneyCents(row.grossFareCents, row.currency)}. Est. después de ${formatMoneyCents(feesCents, row.currency)} en cargos: ${formatMoneyCents(row.bookingFeeCents, row.currency)} de cargo de reserva + ${formatMoneyCents(row.stripeFeeCents, row.currency)} de comisión de Stripe.$pickupNote La comisión de Stripe es una estimación hasta que se liquide el pago con tarjeta.",
                                    )
                                } else {
                                    tr(
                                        "Passenger fare ${formatMoneyCents(row.grossFareCents, row.currency)}. After ${formatMoneyCents(feesCents, row.currency)} fees: ${formatMoneyCents(row.bookingFeeCents, row.currency)} booking fee + ${formatMoneyCents(row.stripeFeeCents, row.currency)} Stripe fee.$pickupNote",
                                        "Tarifa del pasajero ${formatMoneyCents(row.grossFareCents, row.currency)}. Después de ${formatMoneyCents(feesCents, row.currency)} en cargos: ${formatMoneyCents(row.bookingFeeCents, row.currency)} de cargo de reserva + ${formatMoneyCents(row.stripeFeeCents, row.currency)} de comisión de Stripe.$pickupNote",
                                    )
                                },
                                style = MaterialTheme.typography.bodySmall,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                        if (index != result.activity.lastIndex) Divider(color = MaterialTheme.colorScheme.outlineVariant)
                    }
                }
            }
        }
    }
}

@Composable
internal fun DriverDirectoryEditor(graph: AppGraph) {
    if (!graph.config.driverProfilesEnabled) {
        FeatureClosed(tr("Driver profiles are closed", "Los perfiles de conductor están cerrados"), tr("Profile publishing and photo upload stay unavailable until their launch gate passes.", "La publicación de perfiles y la subida de fotos siguen sin estar disponibles hasta que se active su puerta de lanzamiento."))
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
                    ?: throw IllegalArgumentException(trNow("Choose a JPEG, PNG, or WebP image.", "Elige una imagen JPEG, PNG o WebP."))
                val bytes = context.contentResolver.openInputStream(uri)?.use { input ->
                    readBoundedImage(input, 15 * 1024 * 1024)
                } ?: throw IllegalArgumentException(trNow("The selected image could not be opened.", "No se pudo abrir la imagen seleccionada."))
                val normalized = normalizeDriverPhoto(bytes)
                profile = graph.api.uploadDriverPhoto("image/jpeg", normalized)
                message = trNow("Private driver photo uploaded. Passengers can see it after you are assigned to their ride.", "Foto privada del conductor subida. Los pasajeros pueden verla después de que te asignen a su viaje.")
            } catch (cause: Exception) {
                error = cause.message ?: trNow("The driver photo could not be uploaded.", "No se pudo subir la foto del conductor.")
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
                error = cause.message ?: trNow("Your public driver profile could not be loaded.", "No se pudo cargar tu perfil público de conductor.")
            } finally {
                loading = false
            }
        }
    }
    LaunchedEffect(graph.api) { load() }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(tr("Public driver profile", "Perfil público de conductor"), style = MaterialTheme.typography.titleLarge)
        Text(
            tr("Your listing shows your hometown, languages, vehicle, story, and average rating. Your plate and photo are shared only with the passenger after you are assigned.", "Tu perfil muestra tu ciudad natal, idiomas, vehículo, historia y calificación promedio. Tu placa y foto se comparten solo con el pasajero después de que te asignen."),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (loading && profile == null) LoadingMessage(tr("Loading driver listing…", "Cargando perfil público…"))
        error?.let { ErrorMessage(it, ::load) }
        if (profile != null) {
            OutlinedTextField(
                value = displayName,
                onValueChange = { displayName = it.take(120); message = null; error = null },
                modifier = Modifier.fillMaxWidth(),
                label = { Text(tr("Public display name", "Nombre público")) },
                supportingText = { Text(tr("${displayName.length} / 120 characters · at least 2 when listed", "${displayName.length} / 120 caracteres · al menos 2 si aparece en la lista")) },
                singleLine = true,
                enabled = !saving,
            )
            OutlinedTextField(
                value = hometown,
                onValueChange = { hometown = it.take(100); message = null; error = null },
                modifier = Modifier.fillMaxWidth(),
                label = { Text(tr("Hometown", "Ciudad natal")) },
                supportingText = { Text(tr("City or hometown only; no street address", "Solo ciudad o ciudad natal; sin dirección exacta")) },
                singleLine = true,
                enabled = !saving,
            )
            OutlinedTextField(
                value = languages,
                onValueChange = { languages = it.take(520); message = null; error = null },
                modifier = Modifier.fillMaxWidth(),
                label = { Text(tr("Languages", "Idiomas")) },
                supportingText = { Text(tr("Separate languages with commas", "Separa los idiomas con comas")) },
                singleLine = true,
                enabled = !saving,
            )
            Text(tr("Vehicle shown to assigned passengers", "Vehículo visible para pasajeros asignados"), style = MaterialTheme.typography.titleMedium)
            OutlinedTextField(vehicleMake, { vehicleMake = it.take(80); message = null }, Modifier.fillMaxWidth(), label = { Text(tr("Make", "Marca")) }, singleLine = true, enabled = !saving)
            OutlinedTextField(vehicleModel, { vehicleModel = it.take(80); message = null }, Modifier.fillMaxWidth(), label = { Text(tr("Model", "Modelo")) }, singleLine = true, enabled = !saving)
            OutlinedTextField(vehicleColor, { vehicleColor = it.take(80); message = null }, Modifier.fillMaxWidth(), label = { Text(tr("Color", "Color")) }, singleLine = true, enabled = !saving)
            OutlinedTextField(
                value = licensePlate,
                onValueChange = { licensePlate = it.filterNot(Char::isISOControl).take(16).uppercase(); message = null; error = null },
                modifier = Modifier.fillMaxWidth(),
                label = { Text(tr("License plate", "Placa")) },
                supportingText = { Text(tr("Visible only after assignment to a passenger", "Visible solo después de asignarte a un pasajero")) },
                singleLine = true,
                enabled = !saving,
            )
            OutlinedTextField(
                value = drivingStory,
                onValueChange = { drivingStory = it.take(500); message = null; error = null },
                modifier = Modifier.fillMaxWidth(),
                label = { Text(tr("Why you drive", "Por qué conduces")) },
                supportingText = { Text(tr("${drivingStory.length} / 500 · optional", "${drivingStory.length} / 500 · opcional")) },
                minLines = 3,
                enabled = !saving,
            )
            Text(tr("Driver photo", "Foto de conductor"), style = MaterialTheme.typography.titleMedium)
            Text(tr("The photo is stored privately and is available to a passenger only after assignment.", "La foto se guarda de forma privada y está disponible para un pasajero solo después de la asignación."), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            OutlinedButton(
                onClick = { photoPicker.launch("image/*") },
                enabled = !photoSaving && !saving,
                modifier = Modifier.fillMaxWidth().height(48.dp),
            ) { Text(if (photoSaving) tr("Uploading private photo…", "Subiendo foto privada…") else if (profile?.photoAvailable == true) tr("Replace driver photo", "Reemplazar foto de conductor") else tr("Add driver photo", "Agregar foto de conductor")) }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Checkbox(
                    checked = visible,
                    onCheckedChange = { visible = it; message = null; error = null },
                )
                Text(tr("Show my name in customer driver search", "Mostrar mi nombre en la búsqueda de conductores para clientes"), style = MaterialTheme.typography.bodyMedium)
            }
            if (saving) Text(tr("Saving profile…", "Guardando perfil…"), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            message?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.primary) }
            Button(
                onClick = {
                    val trimmed = displayName.trim()
                    if (visible && trimmed.length !in 2..120) {
                        error = trNow("A public display name must be 2–120 characters when your profile is listed.", "El nombre público debe tener entre 2 y 120 caracteres cuando tu perfil aparece en la lista.")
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
                                message = if (saved.visible) trNow("Your public driver listing is saved.", "Tu perfil público de conductor está guardado.") else trNow("Your public driver listing is off.", "Tu perfil público de conductor está oculto.")
                            } catch (cause: Exception) {
                                error = cause.message ?: trNow("Your public driver profile could not be saved.", "No se pudo guardar tu perfil público de conductor.")
                            } finally {
                                saving = false
                            }
                        }
                    }
                },
                enabled = profile != null && !saving,
                modifier = Modifier.fillMaxWidth().height(48.dp),
            ) { Text(if (saving) tr("Saving listing…", "Guardando perfil público…") else tr("Save public profile", "Guardar perfil público")) }
            DriverFeedbackPanel(graph)
        }
    }
}

@Composable
private fun DriverFeedbackPanel(graph: AppGraph) {
    if (!graph.config.driverFeedbackEnabled) {
        FeatureClosed(tr("Driver feedback is closed", "Los comentarios de pasajeros están cerrados"), tr("Ratings and private comments appear here after their launch gate passes.", "Las calificaciones y los comentarios privados aparecerán aquí cuando se active su puerta de lanzamiento."))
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
                error = cause.message ?: trNow("Driver feedback could not be loaded.", "No se pudieron cargar los comentarios de pasajeros.")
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
                error = cause.message ?: trNow("Older driver feedback could not be loaded.", "No se pudieron cargar los comentarios anteriores de pasajeros.")
            } finally {
                loadingMore = false
            }
        }
    }
    LaunchedEffect(graph.api) { refresh() }
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Divider(color = MaterialTheme.colorScheme.outlineVariant)
        Text(
            tr("Passenger feedback", "Comentarios de pasajeros"),
            style = MaterialTheme.typography.titleLarge,
            modifier = Modifier.semantics { heading() },
        )
        Text(tr("Star ratings are public. Written comments are private to you.", "Las calificaciones con estrellas son públicas. Los comentarios escritos son privados para ti."), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
        TextButton(onClick = ::refresh, enabled = !loading && !loadingMore, modifier = Modifier.height(48.dp)) { Text(if (loading) tr("Refreshing…", "Actualizando…") else tr("Refresh feedback", "Actualizar comentarios")) }
        if (loading && feedback == null) LoadingMessage(tr("Loading driver feedback…", "Cargando comentarios de pasajeros…"))
        error?.let { ErrorMessage(it) { if (retryingMore) loadMore() else refresh() } }
        val rows = feedback?.feedback.orEmpty()
        if (!loading && error == null && rows.isEmpty()) EmptyMessage(tr("No ratings yet", "Aún no hay calificaciones"), tr("Completed passenger rides with a rating will appear here.", "Los viajes completados de pasajeros con calificación aparecerán aquí."))
        rows.forEachIndexed { index, row ->
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text("${"★".repeat(row.stars)}${"☆".repeat(5 - row.stars)} · ${formatRideTime(row.createdAt)}", style = MaterialTheme.typography.titleMedium, color = MaterialTheme.colorScheme.primary)
                row.comment?.let { Text(it, style = MaterialTheme.typography.bodyMedium) }
            }
            if (index != rows.lastIndex) Divider(color = MaterialTheme.colorScheme.outlineVariant)
        }
        if (loadingMore) LoadingMessage(tr("Loading older feedback…", "Cargando comentarios anteriores…"))
        if (feedback?.nextCursor != null) {
            OutlinedButton(
                onClick = ::loadMore,
                enabled = !loading && !loadingMore,
                modifier = Modifier.fillMaxWidth().height(48.dp),
            ) { Text(if (loadingMore) tr("Loading feedback…", "Cargando comentarios…") else tr("Load more feedback", "Cargar más comentarios")) }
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
        require(total <= maxBytes) { trNow("Choose an image smaller than 15 MB.", "Elige una imagen de menos de 15 MB.") }
        output.write(buffer, 0, read)
    }
    require(total > 0) { trNow("The selected photo is empty.", "La foto seleccionada está vacía.") }
    return output.toByteArray()
}

private fun normalizeDriverPhoto(bytes: ByteArray): ByteArray {
    require(bytes.size in 1..(15 * 1024 * 1024)) { trNow("Choose an image smaller than 15 MB.", "Elige una imagen de menos de 15 MB.") }
    val orientation = runCatching {
        ExifInterface(ByteArrayInputStream(bytes)).getAttributeInt(
            ExifInterface.TAG_ORIENTATION,
            ExifInterface.ORIENTATION_NORMAL,
        )
    }.getOrDefault(ExifInterface.ORIENTATION_NORMAL)
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    require(bounds.outWidth in 1..50_000 && bounds.outHeight in 1..50_000) { trNow("The selected image could not be decoded.", "No se pudo decodificar la imagen seleccionada.") }
    val options = BitmapFactory.Options().apply {
        inSampleSize = 1
        while (maxOf(bounds.outWidth / inSampleSize, bounds.outHeight / inSampleSize) > 2_000) inSampleSize *= 2
        inPreferredConfig = Bitmap.Config.ARGB_8888
    }
    val decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
        ?: throw IllegalArgumentException(trNow("The selected image could not be decoded.", "No se pudo decodificar la imagen seleccionada."))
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
        throw IllegalArgumentException(trNow("The driver photo could not be compressed below 2 MB.", "No se pudo comprimir la foto del conductor a menos de 2 MB."))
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
                error = cause.message ?: trNow("Fare rates could not be loaded.", "No se pudieron cargar las tarifas.")
            } finally {
                loading = false
            }
        }
    }
    LaunchedEffect(graph.api) { load() }

    fun number(raw: String): Double? = raw.trim().takeIf(String::isNotEmpty)?.toDoubleOrNull()
        ?.takeIf { it.isFinite() && it >= 0.0 }

    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text(tr("Fare rates", "Tarifas"), style = MaterialTheme.typography.titleLarge)
        Text(
            tr("Edits change the rates used for new fare estimates. Existing ride quotes keep their saved rate snapshot.", "Las ediciones cambian las tarifas usadas para nuevas estimaciones. Las cotizaciones existentes conservan su tarifa guardada."),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        if (loading && rates == null) LoadingMessage(tr("Loading current fare rates…", "Cargando tarifas actuales…"))
        error?.let { ErrorMessage(it, ::load) }
        rates?.let { current ->
            if (current.provisional) {
                Text(
                    tr("The current values are marked provisional. They have not been changed by this screen.", "Los valores actuales están marcados como provisionales. Esta pantalla no los ha cambiado."),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.tertiary,
                )
            }
            RateField(tr("Base fare", "Tarifa base"), baseFare, !saving) { baseFare = it; message = null; error = null }
            RateField(tr("Per mile", "Por milla"), perMile, !saving) { perMile = it; message = null; error = null }
            RateField(tr("Per minute driving", "Por minuto de conducción"), perMinute, !saving) { perMinute = it; message = null; error = null }
            RateField(tr("Per minute waiting at a stop", "Por minuto de espera en una parada"), stopWaitPerMinute, !saving) { stopWaitPerMinute = it; message = null; error = null }
            RateField(tr("Minimum fare", "Tarifa mínima"), minimumFare, !saving) { minimumFare = it; message = null; error = null }
            RateField(tr("Booking fee", "Cargo por reserva"), bookingFee, !saving) { bookingFee = it; message = null; error = null }
            RateField(tr("Stop fee per stop (blank means unset)", "Cargo por parada (vacío significa sin definir)"), stopFee, !saving) { stopFee = it; message = null; error = null }
            Text(tr("Amounts are in ${current.currency}. Stop-wait rate applies to the driver wait timer during rides.", "Los montos están en ${current.currency}. La tarifa de espera en paradas se aplica al temporizador de espera del conductor durante los viajes."), style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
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
                        error = trNow("Enter finite, non-negative amounts. Leave the stop fee blank only when stop pricing is unset.", "Ingresa montos finitos y no negativos. Deja el cargo por parada vacío solo cuando el precio por parada no esté definido.")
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
            ) { Text(if (saving) tr("Saving rates…", "Guardando tarifas…") else tr("Save fare rates", "Guardar tarifas")) }
        }
    }

    pendingRates?.let { requested ->
        AlertDialog(
            onDismissRequest = { if (!saving) pendingRates = null },
            containerColor = MaterialTheme.colorScheme.surface.copy(
                alpha = if (backdropBlurEnabled) 0.9f else 1f,
            ),
            title = { Text(tr("Save fare rate changes?", "¿Guardar cambios de tarifas?")) },
            text = {
                Column {
                    ApplyDialogBackdropBlur(backdropBlurEnabled)
                    Text(tr("These values will be used for new estimates. Existing ride quotes keep their saved rate snapshot.", "Estos valores se usarán para nuevas estimaciones. Las cotizaciones existentes conservan su tarifa guardada."))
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
                                    message = trNow("Fare rates saved for new estimates.", "Tarifas guardadas para nuevas estimaciones.")
                                } catch (cause: Exception) {
                                    error = cause.message ?: trNow("Fare rates could not be saved.", "No se pudieron guardar las tarifas.")
                                } finally {
                                    saving = false
                                }
                            }
                        }
                    },
                    enabled = !saving,
                ) { Text(tr("Confirm save", "Confirmar guardado")) }
            },
            dismissButton = {
                TextButton(onClick = { pendingRates = null }, enabled = !saving) { Text(tr("Cancel", "Cancelar")) }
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
