package now.steadlane.app.location

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.coroutines.sync.Mutex
import now.steadlane.app.data.Booking
import now.steadlane.app.MainActivity
import now.steadlane.app.R
import now.steadlane.app.StartupState
import now.steadlane.app.SteadlaneApplication
import now.steadlane.app.data.MapLocation
import now.steadlane.app.ui.i18n.AppLanguage
import now.steadlane.app.ui.i18n.AppLanguageStore
import now.steadlane.app.ui.i18n.translate
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.time.Instant
import java.util.Locale
import java.util.concurrent.atomic.AtomicBoolean

internal fun reservationWarningDetails(
    pickupLabel: String,
    pickupAt: Instant,
    routeDistanceMeters: Double,
    routeDurationSeconds: Long,
    secondsUntilPickup: Long,
    bufferMinutes: Int,
    zoneId: ZoneId = ZoneId.systemDefault(),
    locale: Locale = Locale.getDefault(),
): String {
    require(bufferMinutes in 0..240)
    require(routeDistanceMeters.isFinite() && routeDistanceMeters >= 0.0)
    require(routeDurationSeconds >= 0L)
    require(secondsUntilPickup >= 0L)
    val spanish = locale.language == "es"
    val location = pickupLabel
        .replace(Regex("[\\r\\n\\t]+"), " ")
        .replace(Regex(" +"), " ")
        .trim()
        .take(100)
        .ifBlank { if (spanish) "la recogida guardada" else "the saved pickup" }
    val formattedPickupTime = DateTimeFormatter
        .ofPattern(if (spanish) "EEE d MMM 'a las' h:mm a" else "EEE, MMM d 'at' h:mm a", locale)
        .withZone(zoneId)
        .format(pickupAt)
    val pickupSummary = "$location · $formattedPickupTime"
    val distance = if (routeDistanceMeters < 1_609.344) {
        val feet = (routeDistanceMeters * 3.28084).toInt()
        if (spanish) "$feet pies" else "$feet ft"
    } else {
        val miles = "%.1f".format(locale, routeDistanceMeters / 1_609.344)
        if (spanish) "$miles millas" else "$miles mi"
    }
    val eta = formatReservationDuration(routeDurationSeconds, spanish)
    val timeUntilPickup = formatReservationDuration(secondsUntilPickup, spanish)
    return if (spanish) {
        "$pickupSummary. Estimación actual por carretera: $distance · $eta; la recogida es en $timeUntilPickup. Con tu margen de llegada de $bufferMinutes minutos, podrías no llegar a tiempo. El tráfico puede cambiar."
    } else {
        "$pickupSummary. Current road estimate: $distance · $eta; pickup is in $timeUntilPickup. With your $bufferMinutes-minute arrival buffer, you may not reach it on time. Traffic can change."
    }
}

private fun formatReservationDuration(seconds: Long, spanish: Boolean = false): String {
    val minutes = (seconds + 59L) / 60L
    if (minutes == 0L) return if (spanish) "menos de 1 min" else "under 1 min"
    val hours = minutes / 60L
    val remainingMinutes = minutes % 60L
    return when {
        hours == 0L -> "$minutes min"
        remainingMinutes == 0L -> if (spanish) "$hours h" else "$hours hr"
        else -> if (spanish) "$hours h $remainingMinutes min" else "$hours hr $remainingMinutes min"
    }
}

internal class DriverReservationMonitorService : Service() {
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val checkMutex = Mutex()
    private val checkRequested = AtomicBoolean(false)
    private val routeCallTimes = mutableListOf<Long>()
    private var monitorJob: Job? = null
    private var lastLocation: Location? = null
    private var lastRouteCheckLocation: Location? = null
    private var lastRouteCheckElapsed = 0L
    private val atRiskReservations = mutableSetOf<String>()
    private var monitoringProfileId: String? = null
    private lateinit var locationManager: LocationManager
    private var locationListener: LocationListener? = null
    private var notificationText = ""

    private fun t(english: String, spanish: String): String =
        translate(AppLanguageStore.load(this), english, spanish)

    override fun onCreate() {
        super.onCreate()
        notificationText = t("Waiting for a location fix.", "Esperando una ubicación.")
        createNotificationChannel()
        locationManager = getSystemService(LocationManager::class.java)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val requestedProfileId = intent?.getStringExtra(EXTRA_PROFILE_ID)
        if (requestedProfileId != null) {
            runCatching { DriverReservationPreferences.homeBasePreferencesName(requestedProfileId) }
                .onSuccess {
                    val previousProfileId = monitoringProfileId
                    if (previousProfileId != null && previousProfileId != requestedProfileId) {
                        DriverReservationPreferences.setMonitoring(this, previousProfileId, false)
                        clearArrivalWarnings()
                    }
                    monitoringProfileId = requestedProfileId
                }
                .onFailure {
                    stopMonitor()
                    return START_NOT_STICKY
                }
        } else if (intent?.action != ACTION_STOP) {
            monitoringProfileId = DriverReservationPreferences.activeMonitoringProfileId(this)
                ?.takeIf { runCatching { DriverReservationPreferences.homeBasePreferencesName(it) }.isSuccess }
        }
        if (intent?.action == ACTION_STOP) {
            stopMonitor()
            return START_NOT_STICKY
        }
        if (monitoringProfileId == null) {
            stopMonitor()
            return START_NOT_STICKY
        }
        val notification = ongoingNotification()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
        if (!hasRequiredPermissions()) {
            stopMonitor()
            return START_NOT_STICKY
        }
        DriverReservationPreferences.setMonitoring(this, monitoringProfileId!!, true)
        val latitude = intent?.getDoubleExtra(EXTRA_LATITUDE, Double.NaN) ?: Double.NaN
        val longitude = intent?.getDoubleExtra(EXTRA_LONGITUDE, Double.NaN) ?: Double.NaN
        if (latitude.isFinite() && latitude in -90.0..90.0 && longitude.isFinite() && longitude in -180.0..180.0) {
            lastLocation = Location("steadlane-reservation-consent").apply {
                this.latitude = latitude
                this.longitude = longitude
                time = System.currentTimeMillis()
                accuracy = 50f
            }
        }
        monitorJob?.cancel()
        locationListener?.let { listener -> runCatching { locationManager.removeUpdates(listener) } }
        locationListener = null
        startLocationUpdates()
        monitorJob = serviceScope.launch {
            checkReservations()
            var lastScheduledCheck = android.os.SystemClock.elapsedRealtime()
            while (isActive) {
                val elapsed = android.os.SystemClock.elapsedRealtime() - lastScheduledCheck
                delay((CHECK_INTERVAL_MILLIS - elapsed).coerceAtLeast(0L))
                lastScheduledCheck = android.os.SystemClock.elapsedRealtime()
                checkReservations()
            }
        }
        return START_STICKY
    }

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onDestroy() {
        locationListener?.let { listener -> runCatching { locationManager.removeUpdates(listener) } }
        monitorJob?.cancel()
        serviceScope.cancel()
        monitoringProfileId?.let { DriverReservationPreferences.setMonitoring(this, it, false) }
        clearArrivalWarnings()
        super.onDestroy()
    }

    private fun hasRequiredPermissions(): Boolean {
        val fine = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        val notifications = Build.VERSION.SDK_INT < 33 ||
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        return fine && notifications
    }

    private fun startLocationUpdates() {
        if (!hasRequiredPermissions()) return
        val listener = object : LocationListener {
            override fun onLocationChanged(location: Location) {
                if (!location.latitude.isFinite() || !location.longitude.isFinite()) return
                lastLocation = location
                val previous = lastRouteCheckLocation
                val elapsed = (android.os.SystemClock.elapsedRealtime() - lastRouteCheckElapsed).coerceAtLeast(0L)
                if (previous == null || reservationLocationCheckDue(previous.distanceTo(location), elapsed, MOVEMENT_RECHECK_METERS, CHECK_INTERVAL_MILLIS)) {
                    lastRouteCheckElapsed = android.os.SystemClock.elapsedRealtime()
                    serviceScope.launch { checkReservations() }
                }
            }

            override fun onProviderEnabled(provider: String) = Unit
            override fun onProviderDisabled(provider: String) {
                notificationText = t("Turn on device location to check reservation arrival estimates.", "Activa la ubicación del dispositivo para revisar las estimaciones de llegada a reservas.")
                updateOngoingNotification()
            }
        }
        locationListener = listener
        runCatching {
            locationManager.requestLocationUpdates(
                LocationManager.GPS_PROVIDER,
                LOCATION_UPDATE_MIN_INTERVAL_MILLIS,
                MOVEMENT_RECHECK_METERS,
                listener,
                Looper.getMainLooper(),
            )
        }.onFailure {
            notificationText = t("Device location is unavailable. Reservation checks are paused.", "La ubicación del dispositivo no está disponible. Las revisiones de reservas están en pausa.")
            updateOngoingNotification()
        }
    }

    private suspend fun checkReservations() {
        if (!checkMutex.tryLock()) {
            checkRequested.set(true)
            return
        }
        try {
            checkReservationsOnce()
        } finally {
            checkMutex.unlock()
            if (checkRequested.getAndSet(false) && hasRequiredPermissions()) {
                serviceScope.launch { checkReservations() }
            }
        }
    }

    private suspend fun checkReservationsOnce() {
        if (!hasRequiredPermissions()) {
            stopMonitor()
            return
        }
        val location = lastLocation
        if (location == null || System.currentTimeMillis() - location.time > STALE_LOCATION_MILLIS) {
            notificationText = t("Waiting for a fresh location fix.", "Esperando una ubicación reciente.")
            updateOngoingNotification()
            return
        }
        lastRouteCheckLocation = Location(location)
        lastRouteCheckElapsed = android.os.SystemClock.elapsedRealtime()
        val graph = (application as SteadlaneApplication).graph ?: withTimeoutOrNull(GRAPH_WAIT_MILLIS) {
            (application as SteadlaneApplication).startup.first { it is StartupState.Ready }
                .let { (it as StartupState.Ready).graph }
        }
        if (graph == null) {
            notificationText = t("Steadlane is reconnecting. Reservation checks are paused.", "Steadlane se está reconectando. Las revisiones de reservas están en pausa.")
            updateOngoingNotification()
            return
        }
        if (!graph.config.driverRouteEstimatesEnabled) {
            notificationText = t("Road estimates are closed. Reservation monitoring stopped.", "Las estimaciones por carretera están cerradas. La supervisión de reservas se detuvo.")
            stopMonitor()
            return
        }
        try {
            val profile = try {
                graph.api.getProfile()
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                val message = cause.message.orEmpty()
                if (message.contains("sign in", ignoreCase = true) || message.contains("permission", ignoreCase = true)) {
                    stopMonitor()
                } else {
                    notificationText = t("Steadlane is reconnecting. Reservation checks will retry.", "Steadlane se está reconectando. Las revisiones de reservas se reintentarán.")
                    updateOngoingNotification()
                }
                return
            }
            if (profile.role != "driver") {
                stopMonitor()
                return
            }
            if (profile.id != monitoringProfileId) {
                stopMonitor()
                return
            }
            val now = Instant.now()
            val reservations = graph.api.listBookings().asSequence()
                .filter { booking -> booking.isOwnRequest == false && booking.driverId == profile.id && booking.status in ACTIVE_DRIVER_STATUSES }
                .mapNotNull { booking ->
                    val pickupAt = booking.pickupAt?.let { runCatching { Instant.parse(it) }.getOrNull() } ?: return@mapNotNull null
                    val secondsUntilPickup = reservationSecondsUntilPickup(pickupAt, now)
                    if (secondsUntilPickup !in 0..MONITOR_LOOKAHEAD_SECONDS) return@mapNotNull null
                    booking to pickupAt
                }
                .sortedBy { (_, pickupAt) -> reservationSecondsUntilPickup(pickupAt, now) }
                .take(MAX_RESERVATIONS_PER_CHECK)
                .toList()
            if (reservations.isEmpty()) {
                clearArrivalWarnings()
                notificationText = t("Monitoring for assigned reservations in the next 24 hours.", "Supervisando reservas asignadas en las próximas 24 horas.")
                updateOngoingNotification()
                return
            }
            val currentlyAtRisk = mutableSetOf<String>()
            val successfullyChecked = mutableSetOf<String>()
            reservations.forEach { (booking, pickupAt) ->
                try {
                    waitForRouteCallSlot()
                    val route = graph.api.getDriverRouteEstimate(
                        booking.id,
                        MapLocation(location.latitude, location.longitude),
                    )
                    successfullyChecked += booking.id
                    val secondsUntilPickup = reservationSecondsUntilPickup(pickupAt, Instant.now())
                    val bufferMinutes = DriverReservationPreferences.arrivalBufferMinutes(this@DriverReservationMonitorService, profile.id)
                    if (reservationMayBeLate(route.durationSeconds, secondsUntilPickup, bufferMinutes * 60L)) {
                        currentlyAtRisk += booking.id
                        if (atRiskReservations.add(booking.id)) {
                            postArrivalWarning(
                                booking = booking,
                                routeDistanceMeters = route.distanceMeters,
                                routeDurationSeconds = route.durationSeconds,
                                secondsUntilPickup = secondsUntilPickup,
                                bufferMinutes = bufferMinutes,
                            )
                        }
                    }
                } catch (_: CancellationException) {
                    throw CancellationException()
                } catch (_: Exception) {
                    // A failed route lookup is not evidence that the driver will be late.
                }
            }
            val currentIds = reservations.mapTo(mutableSetOf()) { it.first.id }
            reservationWarningIdsToClear(
                activeWarningIds = atRiskReservations,
                currentReservationIds = currentIds,
                successfullyCheckedReservationIds = successfullyChecked,
                currentAtRiskReservationIds = currentlyAtRisk,
            ).forEach(::clearArrivalWarning)
            val nextPickupSeconds = reservations.firstOrNull()?.second?.let { pickupAt ->
                reservationSecondsUntilPickup(pickupAt, Instant.now())
            }
            notificationText = reservationMonitorStatusText(
                reservationCount = reservations.size,
                successfulEstimateCount = successfullyChecked.size,
                atRiskCount = currentlyAtRisk.size,
                nextPickupSeconds = nextPickupSeconds,
                language = AppLanguageStore.load(this),
            )
            updateOngoingNotification()
        } catch (cause: CancellationException) {
            throw cause
        } catch (_: Exception) {
            notificationText = t("Could not refresh a reservation estimate. Checks will retry.", "No se pudo actualizar una estimación de reserva. Se reintentará.")
            updateOngoingNotification()
        }
    }

    private suspend fun waitForRouteCallSlot() {
        while (true) {
            val now = android.os.SystemClock.elapsedRealtime()
            routeCallTimes.removeAll { now - it >= ROUTE_RATE_WINDOW_MILLIS }
            if (routeCallTimes.size < MAX_ROUTE_CALLS_PER_MINUTE) {
                routeCallTimes += now
                return
            }
            val waitMillis = (routeCallTimes.first() + ROUTE_RATE_WINDOW_MILLIS - now).coerceAtLeast(100L)
            delay(waitMillis)
        }
    }

    private fun postArrivalWarning(
        booking: Booking,
        routeDistanceMeters: Double,
        routeDurationSeconds: Long,
        secondsUntilPickup: Long,
        bufferMinutes: Int,
    ) {
        val language = AppLanguageStore.load(this)
        val pickupAt = booking.pickupAt?.let { runCatching { Instant.parse(it) }.getOrNull() } ?: return
        val details = reservationWarningDetails(
            pickupLabel = booking.pickupLabel,
            pickupAt = pickupAt,
            routeDistanceMeters = routeDistanceMeters,
            routeDurationSeconds = routeDurationSeconds,
            secondsUntilPickup = secondsUntilPickup,
            bufferMinutes = bufferMinutes,
            locale = if (language == AppLanguage.ES) Locale.forLanguageTag("es-US") else Locale.getDefault(),
        )
        val openApp = PendingIntent.getActivity(
            this,
            0,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = NotificationCompat.Builder(this, WARNING_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_steadlane)
            .setContentTitle(translate(language, "Reservation arrival may be tight", "La llegada a la reserva puede ser ajustada"))
            .setContentText(details.substringBefore(translate(language, ". Current road estimate:", ". Estimación actual por carretera:")))
            .setStyle(NotificationCompat.BigTextStyle().bigText(details))
            .setContentIntent(openApp)
            .setAutoCancel(true)
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .build()
        getSystemService(NotificationManager::class.java).notify(booking.id.hashCode(), notification)
    }

    private fun clearArrivalWarning(bookingId: String) {
        getSystemService(NotificationManager::class.java).cancel(bookingId.hashCode())
        atRiskReservations.remove(bookingId)
    }

    private fun clearArrivalWarnings() {
        atRiskReservations.toList().forEach(::clearArrivalWarning)
    }

    private fun ongoingNotification(): Notification = NotificationCompat.Builder(this, CHANNEL_ID)
        .setSmallIcon(R.drawable.ic_steadlane)
        .setContentTitle(t("Steadlane reservation monitor", "Monitor de reservas de Steadlane"))
        .setContentText(notificationText)
        .setOngoing(true)
        .setCategory(NotificationCompat.CATEGORY_SERVICE)
        .setContentIntent(PendingIntent.getActivity(
            this,
            1,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        ))
        .addAction(
            R.drawable.ic_steadlane,
            t("Stop monitoring", "Dejar de supervisar"),
            PendingIntent.getService(
                this,
                2,
                Intent(this, DriverReservationMonitorService::class.java)
                    .setAction(ACTION_STOP)
                    .putExtra(EXTRA_PROFILE_ID, monitoringProfileId.orEmpty()),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            ),
        )
        .build()

    private fun updateOngoingNotification() {
        getSystemService(NotificationManager::class.java).notify(NOTIFICATION_ID, ongoingNotification())
    }

    private fun createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val language = AppLanguageStore.load(this)
            val channel = NotificationChannel(
                CHANNEL_ID,
                translate(language, "Reservation monitoring", "Supervisión de reservas"),
                NotificationManager.IMPORTANCE_DEFAULT,
            ).apply {
                description = translate(language, "Shows when Steadlane is checking your location against an upcoming reservation.", "Muestra cuándo Steadlane compara tu ubicación con una próxima reserva.")
            }
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
            val warningChannel = NotificationChannel(
                WARNING_CHANNEL_ID,
                translate(language, "Reservation arrival alerts", "Alertas de llegada a reservas"),
                NotificationManager.IMPORTANCE_HIGH,
            ).apply {
                description = translate(language, "Heads-up alerts when a reservation may be difficult to reach on time.", "Avisos cuando una reserva podría ser difícil de alcanzar a tiempo.")
            }
            getSystemService(NotificationManager::class.java).createNotificationChannel(warningChannel)
        }
    }

    private fun stopMonitor() {
        monitoringProfileId?.let { DriverReservationPreferences.setMonitoring(this, it, false) }
        clearArrivalWarnings()
        stopForeground(STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    companion object {
        private const val CHANNEL_ID = "steadlane_reservation_monitor"
        private const val WARNING_CHANNEL_ID = "steadlane_reservation_alerts"
        private const val NOTIFICATION_ID = 42_102
        private const val ACTION_STOP = "now.steadlane.app.reservation-monitor.STOP"
        private const val EXTRA_LATITUDE = "reservation_monitor_latitude"
        private const val EXTRA_LONGITUDE = "reservation_monitor_longitude"
        private const val EXTRA_PROFILE_ID = "reservation_monitor_profile_id"
        private const val CHECK_INTERVAL_MILLIS = 5 * 60_000L
        private const val LOCATION_UPDATE_MIN_INTERVAL_MILLIS = 60_000L
        private const val MOVEMENT_RECHECK_METERS = 1_000f
        private const val STALE_LOCATION_MILLIS = 10 * 60_000L
        private const val GRAPH_WAIT_MILLIS = 30_000L
        private const val MONITOR_LOOKAHEAD_SECONDS = 24 * 60 * 60L
        private const val MAX_RESERVATIONS_PER_CHECK = 10
        private const val MAX_ROUTE_CALLS_PER_MINUTE = 6
        private const val ROUTE_RATE_WINDOW_MILLIS = 60_000L
        private val ACTIVE_DRIVER_STATUSES = setOf("assigned", "driver_en_route", "arrived")

        fun start(context: Context, location: Location, profileId: String) {
            DriverReservationPreferences.homeBasePreferencesName(profileId)
            require(location.latitude.isFinite() && location.latitude in -90.0..90.0)
            require(location.longitude.isFinite() && location.longitude in -180.0..180.0)
            val intent = Intent(context, DriverReservationMonitorService::class.java)
                .putExtra(EXTRA_PROFILE_ID, profileId)
                .putExtra(EXTRA_LATITUDE, location.latitude)
                .putExtra(EXTRA_LONGITUDE, location.longitude)
            ContextCompat.startForegroundService(context, intent)
        }

        fun stop(context: Context, profileId: String) {
            DriverReservationPreferences.setMonitoring(context, profileId, false)
            if (DriverReservationPreferences.activeMonitoringProfileId(context) != null) return
            context.startService(
                Intent(context, DriverReservationMonitorService::class.java)
                    .setAction(ACTION_STOP)
                    .putExtra(EXTRA_PROFILE_ID, profileId),
            )
        }

        fun isMonitoring(context: Context, profileId: String): Boolean =
            DriverReservationPreferences.isMonitoring(context, profileId)
    }
}
