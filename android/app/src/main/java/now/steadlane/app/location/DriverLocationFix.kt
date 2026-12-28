package now.steadlane.app.location

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationListener
import android.location.LocationManager
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.callbackFlow
import kotlinx.coroutines.suspendCancellableCoroutine
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.coroutines.resume

internal const val QUEUE_LOCATION_FRESH_MILLIS = 45_000L
internal const val QUEUE_LOCATION_MAX_ACCURACY_METERS = 1_500f
internal const val QUEUE_LOCATION_GOOD_ACCURACY_METERS = 50f
internal const val QUEUE_LOCATION_ACQUIRE_TIMEOUT_MILLIS = 15_000L
internal const val QUEUE_LOCATION_CACHED_WAIT_MILLIS = 5_000L
internal const val QUEUE_LOCATION_LIVE_INTERVAL_MILLIS = 5_000L
internal const val QUEUE_LOCATION_LIVE_DISTANCE_METERS = 5f
private const val LOCATION_CLOCK_SKEW_MILLIS = 5_000L
private const val CACHED_GOOD_FIX_MAX_AGE_MILLIS = 10_000L

internal data class DriverLocationFix(
    val latitude: Double,
    val longitude: Double,
    val accuracyMeters: Float,
    val capturedAtMillis: Long,
    val provider: String,
    val isCached: Boolean = false,
)

internal sealed interface DriverLocationResult {
    data class Available(val fix: DriverLocationFix) : DriverLocationResult
    data class Imprecise(val bestAccuracyMeters: Float) : DriverLocationResult
    data object PermissionDenied : DriverLocationResult
    data object ServicesOff : DriverLocationResult
    data object ProvidersUnavailable : DriverLocationResult
    data object Timeout : DriverLocationResult
}

internal sealed interface DriverLocationEvent {
    data class Fix(val fix: DriverLocationFix) : DriverLocationEvent
    data class Unavailable(val result: DriverLocationResult) : DriverLocationEvent
}

internal data class DriverLocationProviderAccess(
    val fineGranted: Boolean,
    val coarseGranted: Boolean,
    val gpsExists: Boolean,
    val networkExists: Boolean,
    val gpsEnabled: Boolean,
    val networkEnabled: Boolean,
)

internal sealed interface DriverLocationReadiness {
    data class Ready(val providers: List<String>) : DriverLocationReadiness
    data object PermissionDenied : DriverLocationReadiness
    data object ServicesOff : DriverLocationReadiness
    data object ProvidersUnavailable : DriverLocationReadiness
}

internal fun driverLocationFixOrNull(
    latitude: Double,
    longitude: Double,
    accuracyMeters: Float,
    capturedAtMillis: Long,
    provider: String,
    isCached: Boolean = false,
): DriverLocationFix? {
    if (!latitude.isFinite() || latitude !in -90.0..90.0) return null
    if (!longitude.isFinite() || longitude !in -180.0..180.0) return null
    if (!accuracyMeters.isFinite() || accuracyMeters <= 0f) return null
    if (capturedAtMillis <= 0L) return null
    val cleanProvider = provider.trim().take(64).ifBlank { "unknown" }
    return DriverLocationFix(latitude, longitude, accuracyMeters, capturedAtMillis, cleanProvider, isCached)
}

internal fun hasValidDriverFixCoordinates(fix: DriverLocationFix): Boolean =
    fix.latitude.isFinite() && fix.latitude in -90.0..90.0 &&
        fix.longitude.isFinite() && fix.longitude in -180.0..180.0 &&
        fix.accuracyMeters.isFinite() && fix.accuracyMeters > 0f &&
        fix.capturedAtMillis > 0L

internal fun isFreshDriverFix(
    fix: DriverLocationFix?,
    nowMillis: Long,
    maxAgeMillis: Long = QUEUE_LOCATION_FRESH_MILLIS,
): Boolean {
    if (fix == null) return false
    val ageMillis = nowMillis - fix.capturedAtMillis
    return ageMillis in -LOCATION_CLOCK_SKEW_MILLIS..maxAgeMillis
}

internal fun isUsableDriverFix(fix: DriverLocationFix?, nowMillis: Long): Boolean =
    fix != null &&
        hasValidDriverFixCoordinates(fix) &&
        fix.accuracyMeters <= QUEUE_LOCATION_MAX_ACCURACY_METERS &&
        isFreshDriverFix(fix, nowMillis)

internal fun chooseBestDriverFix(fixes: List<DriverLocationFix>, nowMillis: Long): DriverLocationFix? =
    fixes.asSequence()
        .filter { isUsableDriverFix(it, nowMillis) }
        .sortedWith(compareBy<DriverLocationFix> { it.accuracyMeters }.thenByDescending { it.capturedAtMillis })
        .firstOrNull()

internal fun isNewerDriverFix(candidate: DriverLocationFix, current: DriverLocationFix?): Boolean {
    if (current == null) return true
    if (candidate.capturedAtMillis != current.capturedAtMillis) return candidate.capturedAtMillis > current.capturedAtMillis
    return candidate.accuracyMeters < current.accuracyMeters
}

internal fun driverLocationReadiness(access: DriverLocationProviderAccess): DriverLocationReadiness {
    val providers = buildList {
        if (access.fineGranted && access.gpsExists && access.gpsEnabled) add(LocationManager.GPS_PROVIDER)
        if ((access.fineGranted || access.coarseGranted) && access.networkExists && access.networkEnabled) {
            add(LocationManager.NETWORK_PROVIDER)
        }
    }
    if (providers.isNotEmpty()) return DriverLocationReadiness.Ready(providers)
    if (!access.fineGranted && !access.coarseGranted) return DriverLocationReadiness.PermissionDenied
    val enabledProviderExists = (access.gpsExists && access.gpsEnabled) || (access.networkExists && access.networkEnabled)
    return when {
        enabledProviderExists -> DriverLocationReadiness.PermissionDenied
        access.gpsExists || access.networkExists -> DriverLocationReadiness.ServicesOff
        else -> DriverLocationReadiness.ProvidersUnavailable
    }
}

internal fun hasQueueLocationPermission(context: Context): Boolean =
    hasPreciseQueueLocationPermission(context) ||
        ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED

internal fun hasPreciseQueueLocationPermission(context: Context): Boolean =
    ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED

internal fun isDeviceLocationEnabled(context: Context): Boolean {
    val manager = context.getSystemService(LocationManager::class.java) ?: return false
    return runCatching {
        val gps = manager.allProviders.contains(LocationManager.GPS_PROVIDER) &&
            manager.isProviderEnabled(LocationManager.GPS_PROVIDER)
        val network = manager.allProviders.contains(LocationManager.NETWORK_PROVIDER) &&
            manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER)
        gps || network
    }.getOrDefault(false)
}

@SuppressLint("MissingPermission")
internal suspend fun acquireDriverLocation(
    context: Context,
    timeoutMillis: Long = QUEUE_LOCATION_ACQUIRE_TIMEOUT_MILLIS,
): DriverLocationResult {
    val appContext = context.applicationContext
    val manager = appContext.getSystemService(LocationManager::class.java)
        ?: return DriverLocationResult.ProvidersUnavailable
    val providers = when (val readiness = driverLocationReadiness(readDriverLocationAccess(appContext))) {
        is DriverLocationReadiness.Ready -> readiness.providers
        DriverLocationReadiness.PermissionDenied -> return DriverLocationResult.PermissionDenied
        DriverLocationReadiness.ServicesOff -> return DriverLocationResult.ServicesOff
        DriverLocationReadiness.ProvidersUnavailable -> return DriverLocationResult.ProvidersUnavailable
    }
    val nowMillis = System.currentTimeMillis()
    val cached = bestCachedDriverFix(manager, providers, nowMillis)
    if (
        cached != null &&
        cached.accuracyMeters <= QUEUE_LOCATION_GOOD_ACCURACY_METERS &&
        nowMillis - cached.capturedAtMillis <= CACHED_GOOD_FIX_MAX_AGE_MILLIS
    ) {
        return DriverLocationResult.Available(cached)
    }
    val waitMillis = if (cached != null) {
        minOf(timeoutMillis, QUEUE_LOCATION_CACHED_WAIT_MILLIS)
    } else {
        timeoutMillis
    }
    return suspendCancellableCoroutine { continuation ->
        val handler = Handler(Looper.getMainLooper())
        val finished = AtomicBoolean(false)
        var best: DriverLocationFix? = cached
        var bestImpreciseAccuracy: Float? = null
        lateinit var listener: LocationListener

        fun removeUpdates() {
            runCatching { manager.removeUpdates(listener) }
        }

        fun finish(result: DriverLocationResult) {
            if (!finished.compareAndSet(false, true)) return
            handler.removeCallbacksAndMessages(null)
            removeUpdates()
            if (continuation.isActive) continuation.resume(result)
        }

        fun bestResult(): DriverLocationResult {
            val current = best
            val imprecise = bestImpreciseAccuracy
            return when {
                current != null -> DriverLocationResult.Available(current)
                imprecise != null -> DriverLocationResult.Imprecise(imprecise)
                else -> DriverLocationResult.Timeout
            }
        }

        listener = object : LocationListener {
            override fun onLocationChanged(location: Location) {
                if (finished.get()) return
                val capturedAt = System.currentTimeMillis()
                val fix = location.toDriverFix() ?: return
                if (!isFreshDriverFix(fix, capturedAt)) return
                if (fix.accuracyMeters > QUEUE_LOCATION_MAX_ACCURACY_METERS) {
                    val previous = bestImpreciseAccuracy
                    if (previous == null || fix.accuracyMeters < previous) bestImpreciseAccuracy = fix.accuracyMeters
                    return
                }
                val current = best
                if (
                    current == null ||
                    fix.accuracyMeters < current.accuracyMeters ||
                    (fix.accuracyMeters == current.accuracyMeters && fix.capturedAtMillis > current.capturedAtMillis)
                ) {
                    best = fix
                }
                if (fix.accuracyMeters <= QUEUE_LOCATION_GOOD_ACCURACY_METERS) {
                    finish(DriverLocationResult.Available(fix))
                }
            }

            override fun onProviderDisabled(provider: String) {
                if (finished.get()) return
                if (driverLocationReadiness(readDriverLocationAccess(appContext)) !is DriverLocationReadiness.Ready) {
                    val current = best
                    finish(if (current != null) DriverLocationResult.Available(current) else DriverLocationResult.ServicesOff)
                }
            }
        }

        continuation.invokeOnCancellation {
            finished.set(true)
            handler.removeCallbacksAndMessages(null)
            runCatching { manager.removeUpdates(listener) }
        }

        var registered = false
        providers.forEach { provider ->
            try {
                manager.requestLocationUpdates(provider, 0L, 0f, listener, Looper.getMainLooper())
                registered = true
            } catch (_: SecurityException) {
            } catch (_: IllegalArgumentException) {
            }
        }
        if (!registered) {
            finish(DriverLocationResult.ProvidersUnavailable)
            return@suspendCancellableCoroutine
        }
        handler.postDelayed({ finish(bestResult()) }, waitMillis.coerceAtLeast(1L))
    }
}

@SuppressLint("MissingPermission")
internal fun driverLocationUpdates(context: Context): Flow<DriverLocationEvent> = callbackFlow {
    val appContext = context.applicationContext
    val manager = appContext.getSystemService(LocationManager::class.java)
    if (manager == null) {
        trySend(DriverLocationEvent.Unavailable(DriverLocationResult.ProvidersUnavailable))
        close()
        return@callbackFlow
    }
    val providers = when (val readiness = driverLocationReadiness(readDriverLocationAccess(appContext))) {
        is DriverLocationReadiness.Ready -> readiness.providers
        DriverLocationReadiness.PermissionDenied -> {
            trySend(DriverLocationEvent.Unavailable(DriverLocationResult.PermissionDenied))
            close()
            return@callbackFlow
        }
        DriverLocationReadiness.ServicesOff -> {
            trySend(DriverLocationEvent.Unavailable(DriverLocationResult.ServicesOff))
            close()
            return@callbackFlow
        }
        DriverLocationReadiness.ProvidersUnavailable -> {
            trySend(DriverLocationEvent.Unavailable(DriverLocationResult.ProvidersUnavailable))
            close()
            return@callbackFlow
        }
    }
    bestCachedDriverFix(manager, providers, System.currentTimeMillis())?.let { cached ->
        trySend(DriverLocationEvent.Fix(cached))
    }
    val listener = object : LocationListener {
        override fun onLocationChanged(location: Location) {
            val nowMillis = System.currentTimeMillis()
            val fix = location.toDriverFix() ?: return
            if (!isFreshDriverFix(fix, nowMillis) || fix.accuracyMeters > QUEUE_LOCATION_MAX_ACCURACY_METERS) return
            trySend(DriverLocationEvent.Fix(fix))
        }

        override fun onProviderDisabled(provider: String) {
            if (driverLocationReadiness(readDriverLocationAccess(appContext)) !is DriverLocationReadiness.Ready) {
                trySend(DriverLocationEvent.Unavailable(DriverLocationResult.ServicesOff))
            }
        }

        override fun onProviderEnabled(provider: String) = Unit
    }
    var registered = false
    try {
        providers.forEach { provider ->
            manager.requestLocationUpdates(
                provider,
                QUEUE_LOCATION_LIVE_INTERVAL_MILLIS,
                QUEUE_LOCATION_LIVE_DISTANCE_METERS,
                listener,
                Looper.getMainLooper(),
            )
            registered = true
        }
    } catch (_: SecurityException) {
    } catch (_: IllegalArgumentException) {
    }
    if (!registered) {
        trySend(DriverLocationEvent.Unavailable(DriverLocationResult.ProvidersUnavailable))
        close()
        return@callbackFlow
    }
    awaitClose { runCatching { manager.removeUpdates(listener) } }
}

private fun readDriverLocationAccess(context: Context): DriverLocationProviderAccess {
    val manager = context.getSystemService(LocationManager::class.java)
    val fine = hasPreciseQueueLocationPermission(context)
    val coarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
    if (manager == null) {
        return DriverLocationProviderAccess(fine, coarse, false, false, false, false)
    }
    val providers = runCatching { manager.allProviders }.getOrDefault(emptyList())
    return DriverLocationProviderAccess(
        fineGranted = fine,
        coarseGranted = coarse,
        gpsExists = providers.contains(LocationManager.GPS_PROVIDER),
        networkExists = providers.contains(LocationManager.NETWORK_PROVIDER),
        gpsEnabled = runCatching { manager.isProviderEnabled(LocationManager.GPS_PROVIDER) }.getOrDefault(false),
        networkEnabled = runCatching { manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER) }.getOrDefault(false),
    )
}

@SuppressLint("MissingPermission")
private fun bestCachedDriverFix(
    manager: LocationManager,
    providers: List<String>,
    nowMillis: Long,
): DriverLocationFix? {
    val candidates = buildList {
        providers.forEach { provider ->
            val location = runCatching { manager.getLastKnownLocation(provider) }.getOrNull() ?: return@forEach
            location.toDriverFix()?.copy(isCached = true)?.let(::add)
        }
    }
    return chooseBestDriverFix(candidates, nowMillis)
}

private fun Location.toDriverFix(): DriverLocationFix? = driverLocationFixOrNull(
    latitude = latitude,
    longitude = longitude,
    accuracyMeters = if (hasAccuracy()) accuracy else 0f,
    capturedAtMillis = time,
    provider = provider.orEmpty(),
)
