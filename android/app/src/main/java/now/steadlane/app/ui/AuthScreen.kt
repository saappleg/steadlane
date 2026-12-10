package now.steadlane.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.Alignment
import androidx.compose.ui.unit.dp
import io.github.jan.supabase.auth.providers.builtin.Email
import io.github.jan.supabase.auth.auth
import kotlinx.coroutines.launch
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import now.steadlane.app.AUTH_REDIRECT_URL
import now.steadlane.app.AppGraph
import now.steadlane.app.ui.components.BrandLockup
import now.steadlane.app.ui.components.SolidPanel

@Composable
internal fun AuthenticationScreen(
    graph: AppGraph,
    modifier: Modifier = Modifier,
    onPlanRoute: () -> Unit = {},
) {
    var creatingAccount by rememberSaveable { mutableStateOf(false) }
    var fullName by rememberSaveable { mutableStateOf("") }
    var email by rememberSaveable { mutableStateOf("") }
    var password by rememberSaveable { mutableStateOf("") }
    var busy by remember { mutableStateOf(false) }
    var error by remember { mutableStateOf<String?>(null) }
    var message by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()

    Column(
        modifier = modifier
            .fillMaxSize()
            .imePadding()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 24.dp, vertical = 20.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.Start,
    ) {
        SolidPanel(
            modifier = Modifier.fillMaxWidth().widthIn(max = 480.dp).align(Alignment.CenterHorizontally),
        ) {
            BrandLockup(markSize = 42.dp)
            Spacer(Modifier.height(18.dp))
            Text(
                text = if (creatingAccount) "Create your account" else "Sign in",
                style = MaterialTheme.typography.displaySmall,
                color = MaterialTheme.colorScheme.onBackground,
            )
            Spacer(Modifier.height(8.dp))
            Text(
                text = "Sign in to follow rides, manage your driver profile, and save favorite drivers.",
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.height(20.dp))

            OutlinedButton(
                onClick = onPlanRoute,
                modifier = Modifier.fillMaxWidth().height(48.dp),
                enabled = !busy,
            ) {
                Text("Plan a route without signing in")
            }
            Spacer(Modifier.height(20.dp))

            if (creatingAccount) {
                OutlinedTextField(
                    value = fullName,
                    onValueChange = { fullName = it.take(120); error = null; message = null },
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text("Full name") },
                    singleLine = true,
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Next),
                    enabled = !busy,
                )
                Spacer(Modifier.height(12.dp))
            }
            OutlinedTextField(
                value = email,
                onValueChange = { email = it.take(254); error = null; message = null },
                modifier = Modifier.fillMaxWidth(),
                label = { Text("Email address") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(
                    keyboardType = KeyboardType.Email,
                    imeAction = ImeAction.Next,
                ),
                enabled = !busy,
            )
            Spacer(Modifier.height(12.dp))
            OutlinedTextField(
                value = password,
                onValueChange = { password = it.take(256); error = null; message = null },
                modifier = Modifier.fillMaxWidth(),
                label = { Text("Password") },
                singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(
                    keyboardType = KeyboardType.Password,
                    imeAction = ImeAction.Done,
                ),
                enabled = !busy,
            )

            error?.let { text ->
                Spacer(Modifier.height(12.dp))
                Text(
                    text = text,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.error,
                )
            }
            message?.let { text ->
                Spacer(Modifier.height(12.dp))
                Text(
                    text = text,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.primary,
                )
            }
            Spacer(Modifier.height(20.dp))

            Button(
                onClick = {
                    error = null
                    message = null
                    val normalizedEmail = email.trim().lowercase()
                    if (normalizedEmail.length !in 3..254 || '@' !in normalizedEmail) {
                        error = "Enter a valid email address."
                    } else if (password.length !in 8..256) {
                        error = "Use a password between 8 and 256 characters."
                    } else if (creatingAccount && fullName.trim().length !in 2..120) {
                        error = "Enter a name between 2 and 120 characters."
                    } else {
                        busy = true
                        val normalizedPassword = password
                        val normalizedName = fullName.trim()
                        scope.launch {
                            try {
                                if (creatingAccount) {
                                    graph.supabase.auth.signUpWith(
                                        provider = Email,
                                        redirectUrl = AUTH_REDIRECT_URL,
                                    ) {
                                        this.email = normalizedEmail
                                        this.password = normalizedPassword
                                        data = buildJsonObject { put("full_name", normalizedName) }
                                    }
                                    if (graph.supabase.auth.currentAccessTokenOrNull() == null) {
                                        message = "Check your email and confirm in your browser. Then return to this app and sign in."
                                    }
                                } else {
                                    graph.supabase.auth.signInWith(Email) {
                                        this.email = normalizedEmail
                                        this.password = normalizedPassword
                                    }
                                }
                            } catch (cause: Exception) {
                                error = cause.message?.takeIf(String::isNotBlank)?.take(240)
                                    ?: "Sign-in could not be completed. Try again."
                            } finally {
                                busy = false
                            }
                        }
                    }
                },
                modifier = Modifier.fillMaxWidth().height(52.dp),
                enabled = !busy,
            ) {
                if (busy) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(20.dp),
                        color = MaterialTheme.colorScheme.onPrimary,
                        strokeWidth = 2.dp,
                    )
                } else {
                    Text(if (creatingAccount) "Create account" else "Sign in")
                }
            }
            if (!creatingAccount) {
                TextButton(
                    onClick = {
                        error = null
                        message = null
                        val normalizedEmail = email.trim().lowercase()
                        if (normalizedEmail.length !in 3..254 || '@' !in normalizedEmail) {
                            error = "Enter your email address first."
                        } else {
                            busy = true
                            scope.launch {
                                try {
                                    graph.supabase.auth.resetPasswordForEmail(
                                        email = normalizedEmail,
                                        redirectUrl = AUTH_REDIRECT_URL,
                                    )
                                    message = "If that account can receive a reset link, it will arrive by email. Open it in your browser, set a new password, then return here and sign in."
                                } catch (cause: Exception) {
                                    error = cause.message?.takeIf(String::isNotBlank)?.take(240)
                                        ?: "The reset email could not be sent. Try again."
                                } finally {
                                    busy = false
                                }
                            }
                        }
                    },
                    enabled = !busy,
                    modifier = Modifier.height(48.dp),
                ) {
                    Text("Reset password")
                }
            }
            Spacer(Modifier.height(8.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    text = if (creatingAccount) "Already have an account?" else "New to Steadlane?",
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                TextButton(
                    onClick = {
                        creatingAccount = !creatingAccount
                        error = null
                        message = null
                    },
                    enabled = !busy,
                ) {
                    Text(if (creatingAccount) "Sign in" else "Create account")
                }
            }
        }
    }
}
