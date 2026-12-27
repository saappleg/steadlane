package now.steadlane.app.location

import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import java.net.URLEncoder
import now.steadlane.app.ui.i18n.trNow

internal data class InstalledNavApp(
    val packageName: String,
    val label: String,
)

internal data class NavigationTarget(
    val label: String,
    val latitude: Double?,
    val longitude: Double?,
    val isPickup: Boolean,
    val waypoints: List<String> = emptyList(),
)

internal object NavigationApps {
    private const val PREFS_NAME = "steadlane_nav_prefs"
    private const val KEY_PREFERRED_PACKAGE = "preferred_nav_package"

    const val GOOGLE_MAPS_PACKAGE = "com.google.android.apps.maps"
    const val WAZE_PACKAGE = "com.waze"

    private val preferredOrder = listOf(
        GOOGLE_MAPS_PACKAGE,
        WAZE_PACKAGE,
        "net.osmand.plus",
        "net.osmand",
        "app.organicmaps",
        "com.here.app.maps",
        "com.sygic.aura",
        "com.generalmagic.magicearth",
    )

    fun getPreferredPackage(context: Context): String? =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString(KEY_PREFERRED_PACKAGE, GOOGLE_MAPS_PACKAGE)
            ?.takeIf(String::isNotBlank)

    fun setPreferredPackage(context: Context, packageName: String?) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .apply {
                if (packageName.isNullOrBlank()) putString(KEY_PREFERRED_PACKAGE, "")
                else putString(KEY_PREFERRED_PACKAGE, packageName)
            }
            .apply()
    }

    fun installedApps(context: Context): List<InstalledNavApp> {
        val pm = context.packageManager
        val probe = Intent(Intent.ACTION_VIEW, Uri.parse("geo:0,0?q=Cincinnati,OH"))
        val resolved = if (Build.VERSION.SDK_INT >= 33) {
            pm.queryIntentActivities(probe, PackageManager.ResolveInfoFlags.of(PackageManager.MATCH_DEFAULT_ONLY.toLong()))
        } else {
            @Suppress("DEPRECATION")
            pm.queryIntentActivities(probe, PackageManager.MATCH_DEFAULT_ONLY)
        }
        val ownPackage = context.packageName
        return resolved
            .asSequence()
            .mapNotNull { info ->
                val pkg = info.activityInfo?.packageName ?: return@mapNotNull null
                if (pkg == ownPackage) return@mapNotNull null
                val label = info.loadLabel(pm).toString().trim().ifEmpty { pkg }
                InstalledNavApp(pkg, label)
            }
            .distinctBy { it.packageName }
            .sortedWith(
                compareBy(
                    { pkg ->
                        val idx = preferredOrder.indexOf(pkg.packageName)
                        if (idx >= 0) idx else Int.MAX_VALUE
                    },
                    { it.label.lowercase() },
                ),
            )
            .toList()
    }

    internal fun buildUriString(
        packageName: String?,
        latitude: Double?,
        longitude: Double?,
        label: String,
    ): String {
        val hasCoords = latitude != null && longitude != null &&
            latitude.isFinite() && longitude.isFinite() &&
            latitude in -90.0..90.0 && longitude in -180.0..180.0
        val cleanLabel = label.trim().ifEmpty { trNow("Destination", "Destino") }
        val encodedLabel = URLEncoder.encode(cleanLabel, "UTF-8")

        return when (packageName) {
            GOOGLE_MAPS_PACKAGE -> if (hasCoords) {
                "google.navigation:q=$latitude,$longitude&mode=d"
            } else {
                "google.navigation:q=$encodedLabel&mode=d"
            }
            WAZE_PACKAGE -> if (hasCoords) {
                "waze://?ll=$latitude,$longitude&navigate=yes"
            } else {
                "waze://?q=$encodedLabel&navigate=yes"
            }
            else -> if (hasCoords) {
                "geo:$latitude,$longitude?q=$latitude,$longitude($encodedLabel)"
            } else {
                "geo:0,0?q=$encodedLabel"
            }
        }
    }

    fun launch(
        context: Context,
        target: NavigationTarget,
        packageName: String? = null,
    ): Boolean {
        if (packageName == GOOGLE_MAPS_PACKAGE) {
            val destination = if (target.latitude != null && target.longitude != null) "${target.latitude},${target.longitude}" else target.label
            val builder = Uri.parse("https://www.google.com/maps/dir/").buildUpon()
                .appendQueryParameter("api", "1").appendQueryParameter("travelmode", "driving")
                .appendQueryParameter("destination", destination).appendQueryParameter("dir_action", "navigate")
            if (target.waypoints.isNotEmpty()) builder.appendQueryParameter("waypoints", target.waypoints.joinToString("|"))
            val intent = Intent(Intent.ACTION_VIEW, builder.build()).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            return runCatching { context.startActivity(intent.setPackage(GOOGLE_MAPS_PACKAGE)) }
                .recoverCatching { context.startActivity(intent.setPackage(null)) }.isSuccess
        }
        val uriString = buildUriString(packageName, target.latitude, target.longitude, target.label)
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(uriString)).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if (!packageName.isNullOrBlank()) setPackage(packageName)
        }
        val launchedPreferred = runCatching {
            context.startActivity(intent)
            true
        }.getOrDefault(false)
        if (launchedPreferred || packageName.isNullOrBlank()) return launchedPreferred

        // Fall back to generic geo: chooser if the specific app URI isn't handled or app was removed.
        val fallbackUri = buildUriString(null, target.latitude, target.longitude, target.label)
        val fallback = Intent(Intent.ACTION_VIEW, Uri.parse(fallbackUri)).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        return runCatching {
            context.startActivity(Intent.createChooser(fallback, trNow("Navigate with", "Navegar con")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            true
        }.getOrDefault(false)
    }
}
