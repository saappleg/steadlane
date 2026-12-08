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
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Build
import android.os.IBinder
import android.os.Looper
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withTimeoutOrNull
import now.steadlane.app.MainActivity
import now.steadlane.app.R
import now.steadlane.app.SteadlaneApplication
import now.steadlane.app.data.SteadlaneApi
import java.time.Instant

class DriverLocationService : Service() {
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var locationManager: LocationManager? = null
    private var locationListener: LocationListener? = null
    private var bookingId: String? = null
    private val uploadMutex = Mutex()
    @Volatile private var stopping = false
    @Volatile private var statusText = "Waiting for a precise location fix."

    override fun onCreate() {
        super.onCreate()
        createDriverChannel(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_STOP -> {
                val rideId = intent.getStringExtra(EXTRA_BOOKING_ID) ?: activeRideId(this)
                stopAndClear(rideId, startId)
            }
            ACTION_STOP_LOCAL -> {
                stopWithoutClear(startId)
            }
            ACTION_START -> {
                val rideId = intent.getStringExtra(EXTRA_BOOKING_ID)
                if (rideId.isNullOrBlank()) {
                    stopSelf(startId)
                    return START_NOT_STICKY
                }
                bookingId = rideId
                stopping = false
                setActiveRideId(this, rideId)
                startForeground(NOTIFICATION_ID, driverNotification(this, statusText, rideId))
                beginLocationUpdates(rideId)
            }
            else -> stopSelf(startId)
        }
        return START_NOT_STICKY
    }

    private fun beginLocationUpdates(rideId: String) {
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED) {
            statusText = "Precise location permission is required. Open Steadlane to start sharing."
            refreshDriverNotification(rideId)
            stopSelf()
            return
        }
        if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            statusText = "Notification permission is required to keep sharing visible."
            refreshDriverNotification(rideId)
            stopSelf()
            return
        }
        val app = application as SteadlaneApplication
        val graph = app.graph
        if (graph == null || !graph.config.driverTrackingEnabled) {
            statusText = "Location sharing is not enabled for this ride."
            refreshDriverNotification(rideId)
            stopSelf()
            return
        }
        val manager = getSystemService(LocationManager::class.java)
        locationManager = manager
        removeLocationUpdates()
        val listener = object : LocationListener {
            override fun onLocationChanged(location: Location) {
                if (stopping || activeRideId(this@DriverLocationService) != rideId) return
                if (!location.latitude.isFinite() || !location.longitude.isFinite()) return
                statusText = "Sharing your latest location with the passenger."
                refreshDriverNotification(rideId)
                val recordedAt = Instant.ofEpochMilli(location.time).toString()
                serviceScope.launch {
                    uploadMutex.withLock {
                        if (stopping || activeRideId(this@DriverLocationService) != rideId) return@withLock
                        try {
                            graph.api.uploadDriverLocation(
                                bookingId = rideId,
                                latitude = location.latitude,
                                longitude = location.longitude,
                                recordedAt = recordedAt,
                            )
                        } catch (_: Exception) {
                            if (!stopping) {
                                statusText = "Location upload is delayed. Check your connection."
                                refreshDriverNotification(rideId)
                            }
                        }
                    }
                }
            }

            override fun onProviderDisabled(provider: String) {
                statusText = "Location services are off. Turn them on to share your position."
                refreshDriverNotification(rideId)
            }

            override fun onProviderEnabled(provider: String) {
                statusText = "Waiting for a precise location fix."
                refreshDriverNotification(rideId)
            }
        }
        locationListener = listener
        try {
            manager.requestLocationUpdates(
                LocationManager.GPS_PROVIDER,
                LOCATION_INTERVAL_MILLIS,
                LOCATION_MIN_DISTANCE_METERS,
                listener,
                Looper.getMainLooper(),
            )
            val previous = manager.getLastKnownLocation(LocationManager.GPS_PROVIDER)
            if (previous != null && System.currentTimeMillis() - previous.time <= MAX_LAST_LOCATION_AGE_MILLIS) {
                listener.onLocationChanged(previous)
            }
        } catch (_: SecurityException) {
            statusText = "Precise location permission is required. Open Steadlane to start sharing."
            refreshDriverNotification(rideId)
            stopSelf()
        } catch (_: IllegalArgumentException) {
            statusText = "GPS is unavailable on this device. Location is not being shared."
            refreshDriverNotification(rideId)
            stopSelf()
        }
    }

    private fun refreshDriverNotification(rideId: String) {
        getSystemService(NotificationManager::class.java).notify(
            NOTIFICATION_ID,
            driverNotification(this, statusText, rideId),
        )
    }

    private fun stopAndClear(rideId: String?, startId: Int) {
        stopping = true
        removeLocationUpdates()
        setActiveRideId(this, null)
        serviceScope.launch {
            val api = (application as? SteadlaneApplication)?.graph?.api
            val cleared = rideId == null || (api != null && runCatching {
                uploadMutex.withLock { api.clearDriverLocation(rideId) }
            }.isSuccess)
            if (!cleared) postLocationClearWarning(this@DriverLocationService)
            rideId?.let { id -> pendingStops.remove(id)?.complete(cleared) }
            stopSelf(startId)
        }
    }

    private fun stopWithoutClear(startId: Int) {
        stopping = true
        removeLocationUpdates()
        setActiveRideId(this, null)
        serviceScope.launch {
            uploadMutex.withLock { }
            stopSelf(startId)
        }
    }

    private fun removeLocationUpdates() {
        locationListener?.let { listener -> runCatching { locationManager?.removeUpdates(listener) } }
        locationListener = null
    }

    override fun onDestroy() {
        removeLocationUpdates()
        locationManager = null
        setActiveRideId(this, null)
        stopForeground(STOP_FOREGROUND_REMOVE)
        serviceScope.cancel()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    companion object {
        private const val ACTION_START = "now.steadlane.app.location.START"
        private const val ACTION_STOP = "now.steadlane.app.location.STOP_AND_CLEAR"
        private const val ACTION_STOP_LOCAL = "now.steadlane.app.location.STOP_LOCAL"
        private const val EXTRA_BOOKING_ID = "booking_id"
        private const val PREFERENCES = "steadlane.driver.location.v1"
        private const val ACTIVE_RIDE = "active_booking_id"
        private const val NOTIFICATION_ID = 2901
        private const val CHANNEL_ID = "steadlane_driver_location"
        private const val LOCATION_INTERVAL_MILLIS = 5_000L
        private const val LOCATION_MIN_DISTANCE_METERS = 5f
        private const val MAX_LAST_LOCATION_AGE_MILLIS = 30_000L
        private const val STOP_CLEAR_TIMEOUT_MILLIS = 35_000L
        private val pendingStops = java.util.concurrent.ConcurrentHashMap<String, CompletableDeferred<Boolean>>()

        fun start(context: Context, bookingId: String) {
            val activeRide = activeRideId(context)
            check(activeRide == null || activeRide == bookingId) {
                "Stop sharing the current ride before starting another."
            }
            val intent = Intent(context, DriverLocationService::class.java)
                .setAction(ACTION_START)
                .putExtra(EXTRA_BOOKING_ID, bookingId)
            ContextCompat.startForegroundService(context, intent)
        }

        fun isSharing(context: Context, bookingId: String): Boolean =
            activeRideId(context) == bookingId

        fun stopLocal(context: Context) {
            context.startService(Intent(context, DriverLocationService::class.java).setAction(ACTION_STOP_LOCAL))
        }

        suspend fun stopWithClear(context: Context, api: SteadlaneApi, bookingId: String? = activeRideId(context)): Boolean {
            if (bookingId == null) {
                context.stopService(Intent(context, DriverLocationService::class.java))
                setActiveRideId(context, null)
                return true
            }
            if (!isSharing(context, bookingId)) {
                val cleared = runCatching { api.clearDriverLocation(bookingId) }.isSuccess
                setActiveRideId(context, null)
                context.stopService(Intent(context, DriverLocationService::class.java))
                if (!cleared) postLocationClearWarning(context)
                return cleared
            }
            val result = CompletableDeferred<Boolean>()
            pendingStops[bookingId] = result
            try {
                context.startService(
                    Intent(context, DriverLocationService::class.java)
                        .setAction(ACTION_STOP)
                        .putExtra(EXTRA_BOOKING_ID, bookingId),
                )
            } catch (_: Exception) {
                pendingStops.remove(bookingId)
                setActiveRideId(context, null)
                context.stopService(Intent(context, DriverLocationService::class.java))
                val cleared = runCatching { api.clearDriverLocation(bookingId) }.isSuccess
                if (!cleared) postLocationClearWarning(context)
                return cleared
            }
            val cleared = withTimeoutOrNull(STOP_CLEAR_TIMEOUT_MILLIS) { result.await() }
            if (cleared == null) pendingStops.remove(bookingId, result)
            return cleared ?: false
        }

        private fun activeRideId(context: Context): String? =
            context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE).getString(ACTIVE_RIDE, null)

        private fun setActiveRideId(context: Context, bookingId: String?) {
            context.getSharedPreferences(PREFERENCES, Context.MODE_PRIVATE)
                .edit()
                .putString(ACTIVE_RIDE, bookingId)
                .apply()
        }
    }
}

internal fun createDriverChannel(context: Context) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        val channel = NotificationChannel(
            "steadlane_driver_location",
            "Driver location sharing",
            NotificationManager.IMPORTANCE_LOW,
        ).apply {
            description = "Shows when location is being shared for an active Steadlane ride."
            setShowBadge(false)
            lockscreenVisibility = Notification.VISIBILITY_PRIVATE
        }
        context.getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
    }
}

private fun driverNotification(context: Context, message: String, bookingId: String): Notification {
    val openApp = PendingIntent.getActivity(
        context,
        2902,
        Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    val stop = PendingIntent.getService(
        context,
        2903,
        Intent(context, DriverLocationService::class.java)
            .setAction("now.steadlane.app.location.STOP_AND_CLEAR")
            .putExtra("booking_id", bookingId),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    return NotificationCompat.Builder(context, "steadlane_driver_location")
        .setSmallIcon(R.drawable.ic_steadlane)
        .setContentTitle("Steadlane ride location is on")
        .setContentText(message)
        .setStyle(NotificationCompat.BigTextStyle().bigText(message))
        .setCategory(NotificationCompat.CATEGORY_SERVICE)
        .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
        .setOngoing(true)
        .setOnlyAlertOnce(true)
        .setContentIntent(openApp)
        .addAction(0, "Stop sharing", stop)
        .build()
}

private fun postLocationClearWarning(context: Context) {
    val manager = context.getSystemService(NotificationManager::class.java)
    val channelId = "steadlane_location_clear_warning"
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        manager.createNotificationChannel(
            NotificationChannel(channelId, "Location clear warnings", NotificationManager.IMPORTANCE_DEFAULT).apply {
                description = "Alerts when Steadlane cannot clear a shared ride location."
                setShowBadge(false)
            },
        )
    }
    val openApp = PendingIntent.getActivity(
        context,
        2904,
        Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    val warning = NotificationCompat.Builder(context, channelId)
        .setSmallIcon(R.drawable.ic_steadlane)
        .setContentTitle("Location may still be visible")
        .setContentText("Steadlane could not confirm that the last shared point was cleared. Reconnect and try again.")
        .setStyle(NotificationCompat.BigTextStyle().bigText("Location sharing has stopped on this device, but the last reported point may still be visible to the passenger. Reconnect to Steadlane and try clearing it again."))
        .setContentIntent(openApp)
        .setAutoCancel(true)
        .build()
    manager.notify(2905, warning)
}

internal object RideNotifications {
    private const val CHANNEL_ID = "steadlane_live_ride_updates"
    private const val NOTIFICATION_ID = 2906

    fun showPassengerUpdate(context: Context, tracking: now.steadlane.app.data.RideTracking) {
        val manager = context.getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            manager.createNotificationChannel(
                NotificationChannel(CHANNEL_ID, "Active ride updates", NotificationManager.IMPORTANCE_LOW).apply {
                    description = "Ongoing status and arrival updates for an active ride."
                    setShowBadge(false)
                    lockscreenVisibility = Notification.VISIBILITY_PRIVATE
                },
            )
        }
        val openApp = PendingIntent.getActivity(
            context,
            2907,
            Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val eta = tracking.etaSeconds?.let { seconds -> " · ${((seconds + 59) / 60).coerceAtLeast(1)} min" }.orEmpty()
        val distance = tracking.distanceMeters?.takeIf { it >= 0 }?.let { meters ->
            if (meters < 1_609.344) "${(meters * 3.28084).toInt()} ft away" else "${"%.1f".format(java.util.Locale.US, meters / 1_609.344)} mi away"
        }.orEmpty()
        val locationLine = listOf(distance, eta.trimStart(' ', '·')).filter(String::isNotBlank).joinToString(" · ")
        val currentStatus = statusTitle(tracking.status)
        val latestActivity = tracking.activity.lastOrNull()
        val activityLine = latestActivity?.let { statusTitle(it.status) }
            ?.takeUnless { it == currentStatus }
            ?.let { "Latest update · $it" }
        val driverLine = tracking.driverName?.trim()?.takeIf(String::isNotEmpty)?.let { "Driver · $it" }
        val detail = listOfNotNull(
            locationLine.takeIf(String::isNotBlank),
            activityLine,
            driverLine,
        ).joinToString(" · ").ifBlank { "$currentStatus · waiting for driver location" }
        val notification = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_steadlane)
            .setContentTitle("Steadlane ride · $currentStatus")
            .setContentText(detail)
            .setStyle(NotificationCompat.BigTextStyle().bigText("$detail. Open Steadlane for the latest activity and route."))
            .setCategory(NotificationCompat.CATEGORY_STATUS)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setRequestPromotedOngoing(true)
            .setContentIntent(openApp)
            .build()
        manager.notify(NOTIFICATION_ID, notification)
    }

    fun cancelPassengerUpdate(context: Context) {
        context.getSystemService(NotificationManager::class.java).cancel(NOTIFICATION_ID)
    }

    private fun statusTitle(status: String): String = when (status) {
        "assigned" -> "Driver assigned"
        "driver_en_route" -> "Driver on the way"
        "arrived" -> "Driver arrived"
        "in_progress" -> "Ride in progress"
        else -> status.replace('_', ' ').replaceFirstChar { it.uppercase() }
    }
}
