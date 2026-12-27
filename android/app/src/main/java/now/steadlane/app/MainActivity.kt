package now.steadlane.app

import android.content.Context
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import now.steadlane.app.location.SteadlaneMessagingService
import now.steadlane.app.ui.SteadlaneApp
import now.steadlane.app.ui.i18n.AppLanguage
import now.steadlane.app.ui.i18n.AppLanguageStore
import now.steadlane.app.ui.i18n.LocalAppLanguage
import now.steadlane.app.ui.i18n.LocalSetAppLanguage
import now.steadlane.app.ui.i18n.setRuntimeLanguage
import now.steadlane.app.ui.theme.AppearancePreference
import now.steadlane.app.ui.theme.AppearanceSettings
import now.steadlane.app.ui.theme.LocalAppearanceSettings
import now.steadlane.app.ui.theme.SteadlaneTheme

class MainActivity : ComponentActivity() {
    private var notificationDestination by mutableStateOf<NotificationDestination?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        SteadlaneMessagingService.ensureNotificationChannel(this)
        if (savedInstanceState == null) handleNotificationIntent(intent)
        val preferences = getSharedPreferences("steadlane_appearance", Context.MODE_PRIVATE)
        val initialLanguage = AppLanguageStore.load(applicationContext)
        setRuntimeLanguage(initialLanguage)
        setContent {
            var language by remember { mutableStateOf(initialLanguage) }
            setRuntimeLanguage(language)
            var theme by remember {
                mutableStateOf(AppearancePreference.fromStored(preferences.getString("theme", null)))
            }
            var reduceMotion by remember { mutableStateOf(preferences.getBoolean("reduce_motion", false)) }
            val appearance = AppearanceSettings(
                theme = theme,
                reduceMotion = reduceMotion,
                setTheme = { selection ->
                    preferences.edit().putString("theme", selection.name).apply()
                    theme = selection
                },
                setReduceMotion = { reduce ->
                    preferences.edit().putBoolean("reduce_motion", reduce).apply()
                    reduceMotion = reduce
                },
            )
            val setLanguage: (AppLanguage) -> Unit = { selected ->
                AppLanguageStore.save(applicationContext, selected)
                setRuntimeLanguage(selected)
                language = selected
            }
            CompositionLocalProvider(
                LocalAppearanceSettings provides appearance,
                LocalAppLanguage provides language,
                LocalSetAppLanguage provides setLanguage,
            ) {
                SteadlaneTheme(darkTheme = theme.isDark(isSystemInDarkTheme())) {
                    val application = application as SteadlaneApplication
                    val startup by application.startup.collectAsState()
                    Surface(color = MaterialTheme.colorScheme.background) {
                        when (val state = startup) {
                            StartupState.Loading -> Box(
                                Modifier.fillMaxSize(),
                                contentAlignment = Alignment.Center,
                            ) {
                                CircularProgressIndicator(
                                    color = MaterialTheme.colorScheme.primary,
                                    strokeWidth = 3.dp,
                                )
                            }
                            is StartupState.Failed -> SteadlaneApp.StartupError(
                                message = state.message,
                                onRetry = application::retryInitialization,
                            )
                            is StartupState.Ready -> SteadlaneApp.Root(
                                graph = state.graph,
                                modifier = Modifier.fillMaxSize(),
                                notificationDestination = notificationDestination,
                                onNotificationConsumed = { notificationDestination = null },
                            )
                        }
                    }
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleNotificationIntent(intent)
    }

    private fun handleNotificationIntent(intent: Intent?) {
        if (intent == null) return
        val destination = NotificationLinks.parseDestination(
            url = intent.getStringExtra(NotificationLinks.EXTRA_URL),
            bookingId = intent.getStringExtra(NotificationLinks.EXTRA_BOOKING_ID),
            tag = intent.getStringExtra(NotificationLinks.EXTRA_TAG),
        ) ?: return
        intent.removeExtra(NotificationLinks.EXTRA_URL)
        intent.removeExtra(NotificationLinks.EXTRA_BOOKING_ID)
        intent.removeExtra(NotificationLinks.EXTRA_TAG)
        notificationDestination = destination
    }
}
