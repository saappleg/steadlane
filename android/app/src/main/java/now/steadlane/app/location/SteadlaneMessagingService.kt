package now.steadlane.app.location

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import androidx.core.app.NotificationCompat
import com.google.firebase.messaging.FirebaseMessaging
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import kotlin.coroutines.resume
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.suspendCancellableCoroutine
import now.steadlane.app.MainActivity
import now.steadlane.app.NotificationLinks
import now.steadlane.app.R
import now.steadlane.app.data.SteadlaneApi

class SteadlaneMessagingService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        super.onNewToken(token)
        savePendingFcmToken(this, token)
    }

    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)
        val title = message.notification?.title ?: message.data["title"] ?: "Steadlane ride update"
        val body = message.notification?.body ?: message.data["body"] ?: "Open Steadlane to check your ride."
        val tag = message.data["tag"] ?: "steadlane-ride-status"

        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                CHANNEL_ID,
                "Ride updates",
                NotificationManager.IMPORTANCE_HIGH,
            )
            manager.createNotificationChannel(channel)
        }
        val intent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
            message.data["url"]?.takeIf { it.isNotBlank() }?.let { putExtra(NotificationLinks.EXTRA_URL, it) }
            putExtra(NotificationLinks.EXTRA_TAG, tag)
        }
        val pendingIntent = PendingIntent.getActivity(
            this,
            tag.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        val notification = NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_steadlane)
            .setContentTitle(title)
            .setContentText(body)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setAutoCancel(true)
            .setContentIntent(pendingIntent)
            .build()
        manager.notify(tag.hashCode(), notification)
    }

    companion object {
        private const val CHANNEL_ID = "steadlane_ride_updates"
        private const val PREFS_NAME = "steadlane_fcm"
        private const val KEY_TOKEN = "token"

        fun savePendingFcmToken(context: Context, token: String) {
            context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putString(KEY_TOKEN, token)
                .apply()
        }

        suspend fun syncTokenIfAvailable(context: Context, api: SteadlaneApi) {
            val fresh = try {
                awaitFcmToken()
            } catch (cancelled: CancellationException) {
                throw cancelled
            } catch (_: Exception) {
                null
            }
                ?.trim()
                ?.takeIf { it.length >= 12 }
            if (fresh != null) savePendingFcmToken(context, fresh)
            val token = fresh ?: context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .getString(KEY_TOKEN, null)
                ?.trim()
                ?.takeIf { it.length >= 12 }
                ?: return
            runCatching { api.registerPushToken(token) }
        }

        private suspend fun awaitFcmToken(): String? = suspendCancellableCoroutine { continuation ->
            FirebaseMessaging.getInstance().token.addOnCompleteListener { task ->
                if (continuation.isActive) {
                    continuation.resume(if (task.isSuccessful) task.result else null)
                }
            }
        }
    }
}
