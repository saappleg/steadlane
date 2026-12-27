package now.steadlane.app.data

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import now.steadlane.app.ui.i18n.AppLanguageStore
import now.steadlane.app.ui.i18n.translate

object AppUpdater {
    private val betaPattern = Regex("""^(\d+)\.(\d+)\.(\d+)(?:-beta\.(\d+))?$""")

    fun installedVersionName(context: Context): String {
        return runCatching {
            val info = context.packageManager.getPackageInfo(context.packageName, 0)
            (info.versionName ?: "0.0.0").removeSuffix("-debug")
        }.getOrDefault("0.0.0")
    }

    fun isNewerVersion(installed: String, latest: String): Boolean {
        val currentMatch = betaPattern.matchEntire(installed.removePrefix("v").removeSuffix("-debug"))
        val latestMatch = betaPattern.matchEntire(latest.removePrefix("v").removeSuffix("-debug"))
        if (currentMatch == null || latestMatch == null) {
            return latest.isNotBlank() && latest != installed
        }
        val currentParts = (1..3).map { currentMatch.groupValues[it].toIntOrNull() ?: 0 }
        val latestParts = (1..3).map { latestMatch.groupValues[it].toIntOrNull() ?: 0 }
        for (i in 0..2) {
            if (latestParts[i] != currentParts[i]) return latestParts[i] > currentParts[i]
        }
        val currentBeta = currentMatch.groupValues[4].toIntOrNull()
        val latestBeta = latestMatch.groupValues[4].toIntOrNull()
        return when {
            currentBeta != null && latestBeta == null -> true
            currentBeta == null && latestBeta != null -> false
            currentBeta != null && latestBeta != null -> latestBeta > currentBeta
            else -> false
        }
    }

    suspend fun downloadAndInstall(context: Context, release: AndroidReleaseInfo): Result<Unit> = runCatching {
        val language = AppLanguageStore.load(context)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.packageManager.canRequestPackageInstalls()) {
            val settingsIntent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${context.packageName}"),
            ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(settingsIntent)
            throw IllegalStateException(translate(language, "Allow Steadlane to install updates, then tap Download & install again.", "Permite que Steadlane instale actualizaciones y luego toca Descargar e instalar de nuevo."))
        }

        val apkFile = withContext(Dispatchers.IO) {
            val updatesDir = File(context.cacheDir, "updates").apply { mkdirs() }
            val target = File(updatesDir, "steadlane-update.apk")
            var connection: HttpURLConnection? = null
            var currentUrl = release.downloadUrl
            repeat(5) {
                connection = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                    instanceFollowRedirects = true
                    connectTimeout = 15_000
                    readTimeout = 60_000
                    requestMethod = "GET"
                }
                val code = connection!!.responseCode
                if (code in 300..399) {
                    val next = connection!!.getHeaderField("Location")
                        ?: throw IllegalStateException(translate(language, "Update download redirect failed.", "Falló la redirección de descarga de la actualización."))
                    connection!!.disconnect()
                    currentUrl = next
                } else if (code in 200..299) {
                    connection!!.inputStream.use { input ->
                        target.outputStream().use { output -> input.copyTo(output) }
                    }
                    connection!!.disconnect()
                    return@withContext target
                } else {
                    connection!!.disconnect()
                    throw IllegalStateException(translate(language, "Could not download update (HTTP $code).", "No se pudo descargar la actualización (HTTP $code)."))
                }
            }
            throw IllegalStateException(translate(language, "Too many redirects while downloading update.", "Demasiadas redirecciones al descargar la actualización."))
        }

        val apkUri = FileProvider.getUriForFile(
            context,
            "${context.packageName}.fileprovider",
            apkFile,
        )
        val installIntent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(apkUri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        context.startActivity(installIntent)
    }
}
