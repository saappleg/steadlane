package now.steadlane.app.ui

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.platform.LocalContext
import com.stripe.android.PaymentConfiguration
import com.stripe.android.payments.paymentlauncher.PaymentLauncher
import com.stripe.android.payments.paymentlauncher.PaymentResult
import com.stripe.android.paymentsheet.PaymentSheet
import com.stripe.android.paymentsheet.PaymentSheetResult
import now.steadlane.app.data.PaymentIntentDetails
import now.steadlane.app.data.CardSetupDetails

internal sealed interface NativePaymentOutcome {
    data object Completed : NativePaymentOutcome
    data object Cancelled : NativePaymentOutcome
    data object Failed : NativePaymentOutcome
}

@Composable
internal fun StripePaymentSheet(
    payment: PaymentIntentDetails?,
    onResult: (NativePaymentOutcome) -> Unit,
) {
    val context = LocalContext.current
    val activity = remember(context) { context.findActivity() }
    val currentResult = rememberUpdatedState(onResult)
    val paymentSheet = remember(activity) {
        (activity as? ComponentActivity)?.let { host ->
            PaymentSheet.Builder { result -> currentResult.value(result.toNativeOutcome()) }.build(host)
        }
    }

    LaunchedEffect(payment?.paymentIntentId) {
        val details = payment ?: return@LaunchedEffect
        val sheet = paymentSheet
        if (sheet == null) {
            currentResult.value(NativePaymentOutcome.Failed)
            return@LaunchedEffect
        }
        if (!details.publishableKey.startsWith(if (details.testMode) "pk_test_" else "pk_live_")) {
            currentResult.value(NativePaymentOutcome.Failed)
            return@LaunchedEffect
        }
        PaymentConfiguration.init(context.applicationContext, details.publishableKey)
        sheet.presentWithPaymentIntent(
            details.clientSecret,
            PaymentSheet.Configuration.Builder(merchantDisplayName = "Steadlane").build(),
        )
    }
}

@Composable
internal fun StripeCardSetupSheet(setup: CardSetupDetails?, onResult: (NativePaymentOutcome) -> Unit) {
    val context = LocalContext.current
    val activity = remember(context) { context.findActivity() as? ComponentActivity }
    val currentResult = rememberUpdatedState(onResult)
    val sheet = remember(activity) {
        activity?.let { PaymentSheet.Builder { result -> currentResult.value(result.toNativeOutcome()) }.build(it) }
    }
    LaunchedEffect(setup?.setupIntentId) {
        val details = setup ?: return@LaunchedEffect
        if (sheet == null || !details.publishableKey.startsWith(if (details.testMode) "pk_test_" else "pk_live_")) {
            currentResult.value(NativePaymentOutcome.Failed)
            return@LaunchedEffect
        }
        PaymentConfiguration.init(context.applicationContext, details.publishableKey)
        sheet.presentWithSetupIntent(details.clientSecret, PaymentSheet.Configuration.Builder("Steadlane").build())
    }
}

@Composable
internal fun StripeSavedCardAction(payment: PaymentIntentDetails?, onResult: (NativePaymentOutcome) -> Unit) {
    val context = LocalContext.current
    val activity = remember(context) { context.findActivity() as? ComponentActivity }
    val currentResult = rememberUpdatedState(onResult)
    val key = payment?.publishableKey
    val launcher = remember(activity, key) {
        if (activity == null || key == null) null else PaymentLauncher.create(activity, key) { result ->
            currentResult.value(when (result) {
                is PaymentResult.Completed -> NativePaymentOutcome.Completed
                is PaymentResult.Canceled -> NativePaymentOutcome.Cancelled
                is PaymentResult.Failed -> NativePaymentOutcome.Failed
            })
        }
    }
    LaunchedEffect(payment?.paymentIntentId) {
        val details = payment ?: return@LaunchedEffect
        if (launcher == null) currentResult.value(NativePaymentOutcome.Failed)
        else launcher.handleNextActionForPaymentIntent(details.clientSecret)
    }
}

private fun PaymentSheetResult.toNativeOutcome(): NativePaymentOutcome = when (this) {
    is PaymentSheetResult.Completed -> NativePaymentOutcome.Completed
    is PaymentSheetResult.Canceled -> NativePaymentOutcome.Cancelled
    is PaymentSheetResult.Failed -> NativePaymentOutcome.Failed
}

private fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}
