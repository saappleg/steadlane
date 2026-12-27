package now.steadlane.app

import android.app.Application
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch

sealed interface StartupState {
    data object Loading : StartupState
    data class Ready(val graph: AppGraph) : StartupState
    data class Failed(val message: String) : StartupState
}

class SteadlaneApplication : Application() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val mutableStartup = MutableStateFlow<StartupState>(StartupState.Loading)
    val startup: StateFlow<StartupState> = mutableStartup.asStateFlow()

    @Volatile
    var graph: AppGraph? = null
        private set

    override fun onCreate() {
        super.onCreate()
        now.steadlane.app.data.CrashReporter.install(this)
        now.steadlane.app.location.PassengerRideService.ensureChannels(this)
        initialize()
    }

    fun retryInitialization() {
        if (mutableStartup.value is StartupState.Loading) return
        initialize()
    }

    private fun initialize() {
        mutableStartup.value = StartupState.Loading
        scope.launch {
            try {
                val readyGraph = AppGraph.create(this@SteadlaneApplication)
                graph = readyGraph
                mutableStartup.value = StartupState.Ready(readyGraph)
            } catch (error: Exception) {
                val message = error.message?.takeIf(String::isNotBlank)
                    ?: "Steadlane could not connect. Check your connection and try again."
                mutableStartup.value = StartupState.Failed(message.take(240))
            }
        }
    }

    override fun onTerminate() {
        graph?.close()
        scope.cancel()
        super.onTerminate()
    }
}
