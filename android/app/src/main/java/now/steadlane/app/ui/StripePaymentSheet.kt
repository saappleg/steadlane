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
import com.stripe.android.paymentsheet.PaymentSheet
import com.stripe.android.paymentsheet.PaymentSheetResult
import now.steadlane.app.data.PaymentIntentDetails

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
