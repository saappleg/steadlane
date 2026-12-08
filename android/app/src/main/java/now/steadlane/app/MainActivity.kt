package now.steadlane.app

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import now.steadlane.app.ui.SteadlaneApp
import now.steadlane.app.ui.theme.SteadlaneTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            SteadlaneTheme {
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
                        )
                    }
                }
            }
        }
    }
}
