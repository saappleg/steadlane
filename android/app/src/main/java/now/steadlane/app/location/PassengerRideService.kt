package now.steadlane.app.location

import android.app.*
import android.content.Context
import android.content.Intent
import android.os.SystemClock
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableStateFlow
import now.steadlane.app.MainActivity
import now.steadlane.app.NotificationLinks
import now.steadlane.app.R
import now.steadlane.app.SteadlaneApplication
import now.steadlane.app.ui.i18n.AppLanguageStore
import now.steadlane.app.ui.i18n.translate

/** Passenger-initiated pickup monitoring. Never requests the passenger's location. */
class PassengerRideService : Service() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var watching: Job? = null
    private var completionAlertShown = false
    private val manager by lazy { getSystemService(NotificationManager::class.java) }
    override fun onBind(intent: Intent?) = null

    private fun t(english: String, spanish: String): String =
        translate(AppLanguageStore.load(this), english, spanish)

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val ride = intent?.getStringExtra("ride")
        if (ride == null) {
            stopSelf()
            return START_NOT_STICKY
        }
        ensureChannels(this)
        completionAlertShown = false
        startForeground(
            WATCH,
            notification(
                t("Checking your ride", "Revisando tu viaje"),
                t("Open Steadlane for the live map", "Abre Steadlane para ver el mapa en vivo"),
                rideId = ride,
            ),
        )
        watching?.cancel()
        manager.cancel(ALERT)
        active.value = ride
        watching = scope.launch {
            val start = SystemClock.elapsedRealtime()
            var previous = ""
            var failures = 0
            val api = (application as SteadlaneApplication).graph?.api
            while (isActive && api != null && SystemClock.elapsedRealtime() - start < 7_200_000L) {
                try {
                    val info = api.getTracking(ride)
                    ensureActive()
                    if (info.bookingId != ride || info.status !in setOf("assigned", "driver_en_route", "arrived", "in_progress", "completed")) break
                    val title = when (info.status) {
                        "driver_en_route" -> t("Your driver is on the way", "Tu conductor va en camino")
                        "arrived" -> t("Your driver has arrived", "Tu conductor llegó")
                        "in_progress" -> t("Ride in progress", "Viaje en curso")
                        "completed" -> t("Ride completed", "Viaje completado")
                        else -> t("Driver assigned", "Conductor asignado")
                    }
                    val etaMinutes = info.etaSeconds?.takeIf { info.location != null && it > 0 }?.let { (it + 59) / 60 }
                    val detail = when (info.status) {
                        "arrived" -> t("Meet your driver at the pickup point.", "Reúnete con tu conductor en el punto de recogida.")
                        "in_progress" -> etaMinutes?.let { t("About $it min to drop-off", "Aprox. $it min hasta el destino") }
                            ?: t("Open Steadlane for the live trip map.", "Abre Steadlane para ver el mapa del viaje en vivo.")
                        "completed" -> t("Thanks for riding with Steadlane.", "Gracias por viajar con Steadlane.")
                        "driver_en_route" -> etaMinutes?.let {
                            t("About $it min to pickup", "Aprox. $it min hasta la recogida")
                        } ?: t("Open Steadlane for the latest ride status.", "Abre Steadlane para ver el estado más reciente del viaje.")
                        else -> t("Waiting for your driver to leave.", "Esperando a que tu conductor salga.")
                    }
                    val criticalText = when (info.status) {
                        "arrived" -> t("Arrived", "Llegó")
                        "in_progress" -> etaMinutes?.let { "$it min" } ?: t("In ride", "En viaje")
                        "completed" -> t("Done", "Listo")
                        "driver_en_route" -> etaMinutes?.let { "$it min" } ?: t("En route", "En camino")
                        else -> t("Assigned", "Asignado")
                    }
                    val progress = when (info.status) {
                        "completed" -> 100
                        "in_progress" -> 80
                        "arrived" -> 55
                        "driver_en_route" -> 35
                        else -> 15
                    }
                    if (info.status == "completed") {
                        completionAlertShown = true
                        manager.notify(ALERT, notification(title, detail, alert = true, shortText = criticalText, progress = progress, rideId = ride))
                        break
                    }
                    manager.notify(WATCH, notification(title, detail, shortText = criticalText, progress = progress, rideId = ride))
                    if (info.status != previous && info.status in setOf("driver_en_route", "arrived", "in_progress")) {
                        manager.notify(ALERT, notification(title, detail, alert = true, shortText = criticalText, progress = progress, rideId = ride))
                    }
                    previous = info.status
                    failures = 0
                } catch (cancelled: CancellationException) {
                    throw cancelled
                } catch (_: Exception) {
                    if (++failures >= 4 || !manager.areNotificationsEnabled()) break
                    manager.notify(
                        WATCH,
                        notification(
                            t("Reconnecting", "Reconectando"),
                            t("Open Steadlane to refresh your ride.", "Abre Steadlane para actualizar tu viaje."),
                            rideId = ride,
                        ),
                    )
                }
                delay(if (previous in setOf("driver_en_route", "in_progress")) 5_000 else 10_000)
            }
            stopSelf(startId)
        }
        return START_NOT_STICKY
    }

    private fun notification(
        title: String,
        detail: String,
        alert: Boolean = false,
        shortText: String? = null,
        progress: Int? = null,
        rideId: String? = null,
    ): Notification {
        val openIntent = Intent(this, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra(NotificationLinks.EXTRA_URL, NotificationLinks.RIDE_TRACKING)
        if (!rideId.isNullOrBlank()) openIntent.putExtra(NotificationLinks.EXTRA_BOOKING_ID, rideId)
        val open = PendingIntent.getActivity(
            this,
            WATCH,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val stop = PendingIntent.getService(this, WATCH, Intent(this, PassengerRideService::class.java), PendingIntent.FLAG_IMMUTABLE)
        return NotificationCompat.Builder(this, if (alert) "pickup_alerts" else "pickup_watch")
            .setSmallIcon(R.drawable.ic_steadlane).setContentTitle(title).setContentText(detail)
            .setContentIntent(open).setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setOngoing(!alert).setOnlyAlertOnce(!alert).setAutoCancel(alert)
            .apply {
                if (!alert) {
                    setRequestPromotedOngoing(true)
                    if (!shortText.isNullOrBlank()) setShortCriticalText(shortText)
                    if (progress != null) {
                        setStyle(
                            NotificationCompat.ProgressStyle()
                                .setProgress(progress.coerceIn(0, 100))
                                .setStyledByProgress(true)
                                .setProgressSegments(
                                    listOf(
                                        NotificationCompat.ProgressStyle.Segment(50),
                                        NotificationCompat.ProgressStyle.Segment(50),
                                    ),
                                ),
                        )
                    }
                    addAction(0, t("Stop alerts", "Detener alertas"), stop)
                } else {
                    setTimeoutAfter(120_000L)
                }
            }
            .build()
    }

    override fun onTimeout(startId: Int, fgsType: Int) { stopSelf() }
    override fun onDestroy() {
        scope.cancel()
        active.value = null
        if (!completionAlertShown) manager.cancel(ALERT)
        stopForeground(STOP_FOREGROUND_REMOVE)
        super.onDestroy()
    }

    companion object {
        private const val WATCH = 2910
        private const val ALERT = 2911
        val active = MutableStateFlow<String?>(null)
        fun ensureChannels(context: Context) {
            val nm = context.getSystemService(NotificationManager::class.java) ?: return
            val language = AppLanguageStore.load(context)
            nm.createNotificationChannel(
                NotificationChannel(
                    "pickup_watch",
                    translate(language, "Live ride updates", "Novedades del viaje en vivo"),
                    NotificationManager.IMPORTANCE_LOW,
                ),
            )
            nm.createNotificationChannel(
                NotificationChannel(
                    "pickup_alerts",
                    translate(language, "Driver on the way, arrival & trip alerts", "Alertas de conductor en camino, llegada y viaje"),
                    NotificationManager.IMPORTANCE_HIGH,
                ),
            )
        }
        fun start(context: Context, ride: String) {
            check(context.getSystemService(NotificationManager::class.java).areNotificationsEnabled())
            ContextCompat.startForegroundService(context, Intent(context, PassengerRideService::class.java).putExtra("ride", ride))
        }
        fun stop(context: Context) { context.stopService(Intent(context, PassengerRideService::class.java)) }
    }
}
