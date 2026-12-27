package now.steadlane.app.data

import android.content.Context
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import now.steadlane.app.WORKER_ORIGIN
import java.net.HttpURLConnection
import java.net.URL
import java.util.concurrent.atomic.AtomicBoolean

// Best-effort crash reporting. It sends no account data, tokens, addresses, or
// free-form UI text: only the exception type and a shortened, scrubbed message.
internal object CrashReporter {
    private val installed = AtomicBoolean(false)
    private val emailPattern = Regex("[^\\s@]+@[^\\s@]+\\.[^\\s@]+")
    private val longTokenPattern = Regex("[A-Za-z0-9_\\-]{24,}")

    internal fun sanitizeCrashMessage(raw: String?): String {
        val cleaned = raw.orEmpty()
            .replace(Regex("[\\r\\n\\t]+"), " ")
            .replace(emailPattern, "[redacted-email]")
            .replace(longTokenPattern, "[redacted]")
            .replace(Regex("\\s+"), " ")
            .trim()
        return cleaned.take(140).ifEmpty { "no message" }
    }

    internal fun crashEventPayload(throwable: Throwable): String {
        val type = throwable.javaClass.simpleName.take(80).ifBlank { "Throwable" }
        val summary = "$type: ${sanitizeCrashMessage(throwable.message)}"
        val event = buildJsonObject {
            put("type", "error")
            put("name", "android_crash")
            put("source", "android")
            put("message", summary.take(200))
        }
        return buildJsonObject { put("events", JsonArray(listOf(event))) }.toString()
    }

    fun install(context: Context) {
        if (!installed.compareAndSet(false, true)) return
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, error ->
            runCatching {
                val payload = crashEventPayload(error)
                val sender = Thread { runCatching { post(payload) } }.apply {
                    isDaemon = true
                    name = "steadlane-crash-report"
                    start()
                }
                runCatching { sender.join(900) }
            }
            if (previous != null) {
                previous.uncaughtException(thread, error)
            } else {
                runCatching { android.util.Log.e("SteadlaneCrash", "Uncaught exception", error) }
                android.os.Process.killProcess(android.os.Process.myPid())
                Runtime.getRuntime().exit(1)
            }
        }
    }

    private fun post(payload: String) {
        val connection = URL("$WORKER_ORIGIN/api/client-events").openConnection() as HttpURLConnection
        try {
            connection.connectTimeout = 800
            connection.readTimeout = 800
            connection.requestMethod = "POST"
            connection.doOutput = true
            connection.setRequestProperty("Content-Type", "application/json")
            connection.setRequestProperty("Origin", WORKER_ORIGIN)
            connection.outputStream.use { stream -> stream.write(payload.toByteArray(Charsets.UTF_8)) }
            connection.responseCode
        } finally {
            connection.disconnect()
        }
    }
}
