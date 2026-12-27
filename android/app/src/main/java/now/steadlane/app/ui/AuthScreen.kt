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
import now.steadlane.app.ui.i18n.trNow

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
                text = if (creatingAccount) trNow("Create your account", "Crea tu cuenta") else trNow("Sign in", "Iniciar sesión"),
                style = MaterialTheme.typography.displaySmall,
                color = MaterialTheme.colorScheme.onBackground,
            )
            Spacer(Modifier.height(8.dp))
            Text(
                text = trNow(
                    "Sign in to follow rides, manage your driver profile, and save favorite drivers.",
                    "Inicia sesión para seguir tus viajes, gestionar tu perfil de conductor y guardar tus conductores favoritos.",
                ),
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Spacer(Modifier.height(20.dp))

            OutlinedButton(
                onClick = onPlanRoute,
                modifier = Modifier.fillMaxWidth().height(48.dp),
                enabled = !busy,
            ) {
                Text(trNow("Plan a route without signing in", "Planifica una ruta sin iniciar sesión"))
            }
            Spacer(Modifier.height(20.dp))

            if (creatingAccount) {
                OutlinedTextField(
                    value = fullName,
                    onValueChange = { fullName = it.take(120); error = null; message = null },
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text(trNow("Full name", "Nombre completo")) },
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
                label = { Text(trNow("Email address", "Correo electrónico")) },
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
                label = { Text(trNow("Password", "Contraseña")) },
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
                        error = trNow("Enter a valid email address.", "Escribe un correo electrónico válido.")
                    } else if (password.length !in 8..256) {
                        error = trNow(
                            "Use a password between 8 and 256 characters.",
                            "Usa una contraseña de entre 8 y 256 caracteres.",
                        )
                    } else if (creatingAccount && fullName.trim().length !in 2..120) {
                        error = trNow(
                            "Enter a name between 2 and 120 characters.",
                            "Escribe un nombre de entre 2 y 120 caracteres.",
                        )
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
                                        message = trNow(
                                            "Check your email and confirm in your browser. Then return to this app and sign in.",
                                            "Revisa tu correo y confírmalo en el navegador. Luego vuelve a esta app e inicia sesión.",
                                        )
                                    }
                                } else {
                                    graph.supabase.auth.signInWith(Email) {
                                        this.email = normalizedEmail
                                        this.password = normalizedPassword
                                    }
                                }
                            } catch (cause: Exception) {
                                error = cause.message?.takeIf(String::isNotBlank)?.take(240)
                                    ?: trNow("Sign-in could not be completed. Try again.", "No se pudo completar el inicio de sesión. Inténtalo de nuevo.")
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
                    Text(if (creatingAccount) trNow("Create account", "Crear cuenta") else trNow("Sign in", "Iniciar sesión"))
                }
            }
            if (!creatingAccount) {
                TextButton(
                    onClick = {
                        error = null
                        message = null
                        val normalizedEmail = email.trim().lowercase()
                        if (normalizedEmail.length !in 3..254 || '@' !in normalizedEmail) {
                            error = trNow("Enter your email address first.", "Primero escribe tu correo electrónico.")
                        } else {
                            busy = true
                            scope.launch {
                                try {
                                    graph.supabase.auth.resetPasswordForEmail(
                                        email = normalizedEmail,
                                        redirectUrl = AUTH_REDIRECT_URL,
                                    )
                                    message = trNow(
                                        "If that account can receive a reset link, it will arrive by email. Open it in your browser, set a new password, then return here and sign in.",
                                        "Si esa cuenta puede recibir un enlace de restablecimiento, llegará por correo. Ábrelo en el navegador, establece una nueva contraseña y luego vuelve aquí e inicia sesión.",
                                    )
                                } catch (cause: Exception) {
                                    error = cause.message?.takeIf(String::isNotBlank)?.take(240)
                                        ?: trNow("The reset email could not be sent. Try again.", "No se pudo enviar el correo de restablecimiento. Inténtalo de nuevo.")
                                } finally {
                                    busy = false
                                }
                            }
                        }
                    },
                    enabled = !busy,
                    modifier = Modifier.height(48.dp),
                ) {
                    Text(trNow("Reset password", "Restablecer contraseña"))
                }
            }
            Spacer(Modifier.height(8.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text(
                    text = if (creatingAccount) trNow("Already have an account?", "¿Ya tienes una cuenta?") else trNow("New to Steadlane?", "¿Primera vez en Steadlane?"),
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
                    Text(if (creatingAccount) trNow("Sign in", "Iniciar sesión") else trNow("Create account", "Crear cuenta"))
                }
            }
        }
    }
}
