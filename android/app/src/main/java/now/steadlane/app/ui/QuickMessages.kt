package now.steadlane.app.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import java.time.Instant
import java.util.UUID
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import now.steadlane.app.data.QUICK_MESSAGE_TEMPLATES
import now.steadlane.app.data.QuickMessage
import now.steadlane.app.data.SteadlaneApi
import now.steadlane.app.data.quickMessageCopy
import now.steadlane.app.data.quickMessageSpanishCopy
import now.steadlane.app.ui.components.SolidPanel
import now.steadlane.app.ui.i18n.AppLanguage
import now.steadlane.app.ui.i18n.LocalAppLanguage
import now.steadlane.app.ui.i18n.translate

internal fun quickMessageOwn(senderRole: String, ownRole: String): Boolean = senderRole == ownRole

internal fun quickMessageSenderLabel(senderRole: String, ownRole: String, language: AppLanguage = AppLanguage.EN): String = when {
    senderRole == ownRole -> translate(language, "You", "Tú")
    ownRole == "driver" -> translate(language, "Rider", "Pasajero")
    else -> translate(language, "Driver", "Conductor")
}

internal fun mergeQuickMessages(existing: List<QuickMessage>, incoming: List<QuickMessage>): List<QuickMessage> {
    val byId = LinkedHashMap<String, QuickMessage>()
    for (message in existing + incoming) byId[message.id] = message
    return byId.values.sortedWith(
        compareBy<QuickMessage>(
            { runCatching { Instant.parse(it.createdAt) }.getOrNull() ?: Instant.EPOCH },
            { it.id },
        ),
    ).takeLast(50)
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun QuickMessagesPanel(
    bookingId: String,
    ownRole: String,
    api: SteadlaneApi,
    enabled: Boolean,
    modifier: Modifier = Modifier,
) {
    if (!enabled || (ownRole != "passenger" && ownRole != "driver")) return
    val language = LocalAppLanguage.current
    var messages by remember(bookingId) { mutableStateOf<List<QuickMessage>>(emptyList()) }
    var loading by remember(bookingId) { mutableStateOf(true) }
    var loadError by remember(bookingId) { mutableStateOf<String?>(null) }
    var sendingKey by remember(bookingId) { mutableStateOf<String?>(null) }
    var sendError by remember(bookingId) { mutableStateOf<String?>(null) }
    var refreshKey by remember(bookingId) { mutableStateOf(0) }
    val scope = rememberCoroutineScope()

    LaunchedEffect(bookingId, refreshKey) {
        while (isActive) {
            try {
                val latest = api.getQuickMessages(bookingId)
                messages = mergeQuickMessages(messages, latest)
                loadError = null
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                if (messages.isEmpty()) {
                    loadError = cause.message ?: translate(language, "Messages could not be loaded.", "No se pudieron cargar los mensajes.")
                }
            } finally {
                loading = false
            }
            delay(5_000)
        }
    }

    fun send(templateKey: String) {
        if (sendingKey != null) return
        sendingKey = templateKey
        sendError = null
        scope.launch {
            try {
                val sent = api.sendQuickMessage(bookingId, templateKey, UUID.randomUUID().toString())
                messages = mergeQuickMessages(messages, listOf(sent))
            } catch (cause: CancellationException) {
                throw cause
            } catch (cause: Exception) {
                sendError = cause.message ?: translate(language, "The message could not be sent. Try again.", "No se pudo enviar el mensaje. Inténtalo de nuevo.")
            } finally {
                sendingKey = null
            }
        }
    }

    SolidPanel(modifier = modifier) {
        Text(
            translate(language, "Quick messages", "Mensajes rápidos"),
            style = MaterialTheme.typography.titleMedium,
            modifier = Modifier.semantics { heading() },
        )
        Text(
            translate(language, "Send a preset message about this ride. You cannot type free text.", "Envía un mensaje predefinido sobre este viaje. No puedes escribir texto libre."),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        when {
            loading && messages.isEmpty() -> Text(
                translate(language, "Loading messages…", "Cargando mensajes…"),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            loadError != null && messages.isEmpty() -> {
                Text(
                    loadError ?: translate(language, "Messages could not be loaded.", "No se pudieron cargar los mensajes."),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.error,
                    modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
                )
                TextButton(
                    onClick = {
                        loading = true
                        loadError = null
                        refreshKey += 1
                    },
                    modifier = Modifier.heightIn(min = 48.dp),
                ) { Text(translate(language, "Retry messages", "Reintentar mensajes")) }
            }
            messages.isEmpty() -> Text(
                translate(language, "No messages yet.", "Aún no hay mensajes."),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            else -> Column(
                verticalArrangement = Arrangement.spacedBy(8.dp),
                modifier = Modifier.fillMaxWidth().semantics { liveRegion = LiveRegionMode.Polite },
            ) {
                messages.forEach { message ->
                    val own = quickMessageOwn(message.senderRole, ownRole)
                    Column(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalAlignment = if (own) Alignment.End else Alignment.Start,
                    ) {
                        Surface(
                            color = if (own) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant,
                            contentColor = if (own) MaterialTheme.colorScheme.onPrimaryContainer else MaterialTheme.colorScheme.onSurfaceVariant,
                            shape = MaterialTheme.shapes.small,
                            modifier = Modifier.widthIn(max = 300.dp),
                        ) {
                            Column(
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                                verticalArrangement = Arrangement.spacedBy(2.dp),
                            ) {
                                Text(
                                    "${quickMessageSenderLabel(message.senderRole, ownRole, language)} · ${formatRideTime(message.createdAt)}",
                                    style = MaterialTheme.typography.labelSmall,
                                )
                                Text(
                                    translate(language, quickMessageCopy(message.templateKey), quickMessageSpanishCopy(message.templateKey)),
                                    style = MaterialTheme.typography.bodyMedium,
                                )
                            }
                        }
                    }
                }
            }
        }
        Text(
            translate(language, "Send a quick message", "Enviar un mensaje rápido"),
            style = MaterialTheme.typography.labelLarge,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            modifier = Modifier.fillMaxWidth(),
        ) {
            QUICK_MESSAGE_TEMPLATES.forEach { (key, copy) ->
                OutlinedButton(
                    onClick = { send(key) },
                    enabled = sendingKey == null,
                    modifier = Modifier.heightIn(min = 48.dp),
                ) {
                    Text(
                        if (sendingKey == key) translate(language, "Sending…", "Enviando…")
                        else translate(language, copy, quickMessageSpanishCopy(key)),
                        style = MaterialTheme.typography.bodyMedium,
                    )
                }
            }
        }
        sendError?.let { message ->
            Text(
                message,
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.error,
                modifier = Modifier.semantics { liveRegion = LiveRegionMode.Polite },
            )
        }
    }
}
