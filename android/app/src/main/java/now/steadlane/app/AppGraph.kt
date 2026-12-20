package now.steadlane.app

import android.content.Context
import io.github.jan.supabase.auth.Auth
import io.github.jan.supabase.auth.FlowType
import io.github.jan.supabase.auth.auth
import io.github.jan.supabase.createSupabaseClient
import io.ktor.client.HttpClient
import io.ktor.client.engine.android.Android
import io.ktor.client.plugins.HttpTimeout
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import now.steadlane.app.data.AndroidKeyStoreSessionManager
import now.steadlane.app.data.SteadlaneApi
import now.steadlane.app.data.WorkerConfig

class AppGraph private constructor(
    val config: WorkerConfig,
    val api: SteadlaneApi,
    val supabase: io.github.jan.supabase.SupabaseClient,
    private val httpClient: HttpClient,
) {
    fun close() = httpClient.close()

    companion object {
        suspend fun create(context: Context): AppGraph = withContext(Dispatchers.IO) {
            val client = HttpClient(Android) {
                expectSuccess = false
                install(HttpTimeout) {
                    connectTimeoutMillis = 10_000
                    requestTimeoutMillis = 25_000
                    socketTimeoutMillis = 25_000
                }
            }
            try {
                val config = SteadlaneApi.fetchConfig(client)
                validateConfig(config)
                val supabase = createSupabaseClient(
                    supabaseUrl = config.supabaseUrl,
                    supabaseKey = config.supabasePublishableKey,
                ) {
                    install(Auth) {
                        flowType = FlowType.IMPLICIT
                        sessionManager = AndroidKeyStoreSessionManager(context.applicationContext)
                        alwaysAutoRefresh = true
                        autoLoadFromStorage = true
                        autoSaveToStorage = true
                    }
                }
                supabase.auth.awaitInitialization()
                AppGraph(config, SteadlaneApi(client, supabase, config.supabaseUrl, config), supabase, client)
            } catch (error: Throwable) {
                client.close()
                throw error
            }
        }

        private fun validateConfig(config: WorkerConfig) {
            val url = runCatching { java.net.URI(config.supabaseUrl) }.getOrNull()
                ?: throw IllegalStateException("Steadlane sign-in is not configured yet.")
            if (
                url.scheme != "https" ||
                !url.host.orEmpty().endsWith(".supabase.co") ||
                url.path !in listOf("", "/") ||
                url.userInfo != null ||
                url.query != null ||
                url.fragment != null ||
                !config.supabasePublishableKey.startsWith("sb_publishable_")
            ) {
                throw IllegalStateException("Steadlane sign-in returned invalid public configuration.")
            }
        }
    }
}
