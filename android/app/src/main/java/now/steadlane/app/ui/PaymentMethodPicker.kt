package now.steadlane.app.ui

import android.content.Intent
import android.content.Context
import android.net.Uri
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.RadioButton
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.launch
import now.steadlane.app.AppGraph
import now.steadlane.app.data.CardSetupDetails
import now.steadlane.app.data.DirectRidePayment
import now.steadlane.app.data.SavedCard
import now.steadlane.app.ui.i18n.trNow

internal data class PaymentChoice(val method: String = "card", val savedCardId: String? = null)

@Composable
internal fun PaymentMethodPicker(graph: AppGraph, choice: PaymentChoice, onChoice: (PaymentChoice) -> Unit) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val preferences = remember(context) { context.getSharedPreferences("payment_choices", Context.MODE_PRIVATE) }
    var preferenceKey by remember { mutableStateOf<String?>(null) }
    var rememberChoice by remember { mutableStateOf(false) }
    var changedChoice by remember { mutableStateOf(false) }
    var cards by remember { mutableStateOf<List<SavedCard>?>(null) }
    var error by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }
    var setup by remember { mutableStateOf<CardSetupDetails?>(null) }
    var revision by remember { mutableStateOf(0) }
    LaunchedEffect(graph.api, revision) {
        if (graph.config.stripePaymentsEnabled) {
            try {
                cards = graph.api.listSavedCards()
                error = null
            } catch (cause: Exception) {
                cards = emptyList()
                error = cause.message ?: trNow("Saved cards could not be loaded.", "No se pudieron cargar las tarjetas guardadas.")
            }
        }
        if (preferenceKey == null) {
            val account = runCatching { graph.api.getProfile().id }.getOrNull()
            if (account != null) {
                val key = "provider:$account"
                preferenceKey = key
                val saved = preferences.getString(key, null)
                rememberChoice = saved != null
                val available = when (saved) {
                    "card" -> graph.config.stripePaymentsEnabled
                    "cash" -> graph.config.cashRidesEnabled && !cards.isNullOrEmpty()
                    "cash_app" -> graph.config.cashAppEnabled
                    "venmo" -> graph.config.venmoEnabled
                    "venmo_manual" -> graph.config.venmoManualEnabled
                    "paypal" -> graph.config.paypalEnabled
                    "zelle" -> graph.config.zelleEnabled
                    else -> false
                }
                if (!changedChoice && available && saved != null) onChoice(PaymentChoice(saved))
            }
        }
    }
    @Composable
    fun Option(label: String, value: PaymentChoice, enabled: Boolean = true) {
        Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            fun select() {
                changedChoice = true
                onChoice(value)
                preferenceKey?.let { key -> if (rememberChoice) preferences.edit().putString(key, value.method).apply() }
            }
            RadioButton(selected = choice == value, onClick = ::select, enabled = enabled && !busy)
            TextButton(onClick = ::select, enabled = enabled && !busy) { Text(label) }
        }
    }
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        if (graph.config.stripePaymentsEnabled) {
            Option(trNow("New debit or credit card", "Nueva tarjeta de débito o crédito"), PaymentChoice())
            cards.orEmpty().forEach { card ->
                Option("${card.brand.uppercase()} •••• ${card.last4} · ${card.expMonth}/${card.expYear}", PaymentChoice("card", card.id))
                TextButton(enabled = !busy, onClick = {
                    busy = true
                    error = null
                    scope.launch {
                        try {
                            graph.api.removeCard(card.id)
                            if (choice.savedCardId == card.id || (choice.method == "cash" && cards?.size == 1)) onChoice(PaymentChoice())
                            revision++
                        } catch (cause: Exception) { error = cause.message ?: "Card could not be removed." }
                        finally { busy = false }
                    }
                }) { Text(trNow("Remove this card", "Quitar esta tarjeta")) }
            }
            TextButton(enabled = !busy, onClick = {
                busy = true
                error = null
                scope.launch {
                    try { setup = graph.api.createCardSetup() }
                    catch (cause: Exception) { error = cause.message ?: "Card setup could not start." }
                    finally { busy = false }
                }
            }) { Text(trNow("Save a debit or credit card", "Guardar tarjeta de débito o crédito")) }
        }
        if (graph.config.cashRidesEnabled) {
            Option(trNow("Cash · requires a saved backup card", "Efectivo · requiere tarjeta de respaldo guardada"), PaymentChoice("cash"), !cards.isNullOrEmpty())
        }
        if (graph.config.cashAppEnabled) Option("Cash App", PaymentChoice("cash_app"))
        if (graph.config.venmoEnabled) Option(trNow("Venmo via PayPal", "Venmo mediante PayPal"), PaymentChoice("venmo"))
        if (graph.config.venmoManualEnabled) Option(trNow("Venmo · direct transfer", "Venmo · transferencia directa"), PaymentChoice("venmo_manual"))
        if (graph.config.paypalEnabled) Option("PayPal", PaymentChoice("paypal"))
        if (graph.config.zelleEnabled) Option("Zelle", PaymentChoice("zelle"))
        Row(verticalAlignment = Alignment.CenterVertically) {
            Checkbox(checked = rememberChoice, enabled = preferenceKey != null, onCheckedChange = { checked ->
                rememberChoice = checked
                preferenceKey?.let { key ->
                    preferences.edit().also { editor -> if (checked) editor.putString(key, choice.method) else editor.remove(key) }.apply()
                }
            })
            Text(trNow("Remember payment choice on this device", "Recordar método de pago en este dispositivo"))
        }
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
    }
    setup?.let { details ->
        StripeCardSetupSheet(details) { result ->
            setup = null
            if (result == NativePaymentOutcome.Completed) {
                busy = true
                scope.launch {
                    try { graph.api.saveCard(details.setupIntentId); revision++ }
                    catch (cause: Exception) { error = cause.message ?: "Card could not be saved." }
                    finally { busy = false }
                }
            } else if (result == NativePaymentOutcome.Failed) error = trNow("Card setup failed.", "Falló la configuración de la tarjeta.")
        }
    }
}

@Composable
internal fun DirectRideCheckout(graph: AppGraph, bookingId: String, provider: String, onUpdated: () -> Unit) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var payment by remember(bookingId) { mutableStateOf<DirectRidePayment?>(null) }
    var reference by remember(bookingId) { mutableStateOf("") }
    var error by remember(bookingId) { mutableStateOf<String?>(null) }
    var busy by remember(bookingId) { mutableStateOf(false) }
    var revision by remember(bookingId) { mutableStateOf(0) }
    LaunchedEffect(bookingId, provider, revision) {
        busy = true
        try { payment = graph.api.startDirectRidePayment(bookingId, provider); error = null }
        catch (cause: Exception) { error = cause.message ?: "Payment could not be started." }
        finally { busy = false }
    }
    val manual = provider in setOf("cash_app", "zelle", "venmo_manual")
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(trNow("Payment confirmation", "Confirmación del pago"), style = MaterialTheme.typography.titleMedium)
        payment?.let { current ->
            when (current.status) {
                "authorized", "captured" -> Text(trNow("Payment confirmed. Your ride can be offered to a driver.", "Pago confirmado. El viaje se puede ofrecer a un conductor."))
                "pending_verification" -> Text(trNow("Awaiting Steadlane’s review of your transfer. Drivers cannot accept it yet.", "Steadlane revisará tu transferencia. Los conductores aún no pueden aceptarla."))
                "pending" -> {
                    if (provider == "venmo_manual") {
                        current.recipient?.let {
                            Text(trNow("Send ${formatMoneyCents(current.amountCents.toLong())} to @$it in Venmo. Verify the username before paying.", "Envía ${formatMoneyCents(current.amountCents.toLong())} a @$it en Venmo. Verifica el usuario antes de pagar."))
                            Text(trNow("If paying a personal profile, mark the payment as a purchase. Avoid sensitive ride details in the note, then enter your receipt reference.", "Si pagas a un perfil personal, marca el pago como compra. Evita incluir datos sensibles del viaje en la nota y luego ingresa la referencia del recibo."))
                            current.receiptCode?.let { code ->
                                Text(trNow("Use $code as the payment note.", "Usa $code como nota del pago."))
                            }
                        }
                            ?: Text(trNow("Venmo recipient is unavailable. Contact support.", "El destinatario de Venmo no está disponible. Contacta con soporte."))
                    }
                    if (provider == "zelle" || provider == "cash_app") {
                        val name = if (provider == "zelle") "Zelle" else "Cash App"
                        val amount = formatMoneyCents(current.amountCents.toLong())
                        if (current.recipient != null) {
                            Text(trNow("Send $amount to ${current.recipient} using $name. Verify the recipient before paying.", "Envía $amount a ${current.recipient} mediante $name. Verifica el destinatario antes de pagar."))
                        } else if (provider == "cash_app" && current.paymentLink != null) {
                            Text(trNow("Send $amount using the Cash App payment link.", "Envía $amount mediante el enlace de Cash App."))
                        } else {
                            Text(trNow("$name recipient is unavailable. Contact support.", "El destinatario de $name no está disponible. Contacta con soporte."))
                        }
                        current.receiptCode?.let { code ->
                            Text(trNow("Use $code as the payment note.", "Usa $code como nota del pago."))
                        }
                    }
                    current.paymentLink?.let { link ->
                        Text(trNow("Complete the payment in the provider app or browser, then return here to confirm.", "Completa el pago en la app o el navegador del proveedor y vuelve aquí para confirmar."))
                        Button(onClick = {
                            runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(link))) }
                                .onFailure { error = trNow("Could not open the payment provider.", "No se pudo abrir el proveedor de pago.") }
                        }) { Text(trNow("Open payment provider", "Abrir proveedor de pago")) }
                    }
                    if (manual) OutlinedTextField(value = reference, onValueChange = { reference = it.take(80) },
                        label = { Text(trNow("Transfer receipt reference", "Referencia del recibo de transferencia")) }, singleLine = true)
                    val recipientAvailable = when (provider) {
                        "zelle", "venmo_manual" -> !current.recipient.isNullOrBlank()
                        "cash_app" -> !current.recipient.isNullOrBlank() || current.paymentLink != null
                        else -> true
                    }
                    Button(enabled = !busy && recipientAvailable && (!manual || reference.matches(Regex("[A-Za-z0-9._-]{4,80}"))), onClick = {
                        busy = true
                        scope.launch {
                            try {
                                payment = graph.api.confirmDirectRidePayment(bookingId, provider, reference.takeIf { manual })
                                error = null
                                onUpdated()
                            } catch (cause: Exception) { error = cause.message ?: "Payment could not be confirmed." }
                            finally { busy = false }
                        }
                    }) { Text(trNow("Confirm payment", "Confirmar pago")) }
                }
                else -> Text(trNow("Payment was not approved. Contact support or check your ride.", "El pago no fue aprobado. Contacta con soporte o revisa tu viaje."))
            }
        }
        error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
        TextButton(enabled = !busy, onClick = { revision++ }) { Text(trNow("Refresh payment status", "Actualizar estado del pago")) }
    }
}
