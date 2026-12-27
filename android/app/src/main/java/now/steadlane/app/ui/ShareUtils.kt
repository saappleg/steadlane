package now.steadlane.app.ui

import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import now.steadlane.app.ui.i18n.AppLanguageStore
import now.steadlane.app.ui.i18n.translate

internal fun shareText(context: Context, title: String, text: String, mimeType: String = "text/plain"): Boolean {
    val send = Intent(Intent.ACTION_SEND).apply {
        type = mimeType
        putExtra(Intent.EXTRA_SUBJECT, title)
        putExtra(Intent.EXTRA_TEXT, text)
    }
    return launchChooser(context, title, send)
}

internal fun shareFile(context: Context, uri: Uri, title: String, mimeType: String): Boolean {
    val send = Intent(Intent.ACTION_SEND).apply {
        type = mimeType
        putExtra(Intent.EXTRA_STREAM, uri)
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }
    return launchChooser(context, title, send)
}

private fun launchChooser(context: Context, title: String, send: Intent): Boolean {
    val chooser = Intent.createChooser(send, title).apply {
        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        if (context !is Activity) addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    return runCatching {
        context.startActivity(chooser)
        true
    }.getOrDefault(false)
}

internal fun copyText(context: Context, label: String, text: String) {
    val manager = context.getSystemService(ClipboardManager::class.java) ?: return
    runCatching { manager.setPrimaryClip(ClipData.newPlainText(label, text)) }
}

internal fun openSupportEmail(context: Context, subject: String? = null): Boolean {
    val localizedSubject = subject ?: translate(AppLanguageStore.load(context), "Steadlane support request", "Solicitud de soporte de Steadlane")
    val uri = Uri.parse("mailto:support@steadlane.now?subject=" + Uri.encode(localizedSubject))
    return openExternal(context, Intent(Intent.ACTION_SENDTO, uri))
}

internal fun dialPhone(context: Context, number: String): Boolean =
    openExternal(context, Intent(Intent.ACTION_DIAL, Uri.parse("tel:$number")))

private fun openExternal(context: Context, intent: Intent): Boolean {
    if (context !is Activity) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    return runCatching {
        context.startActivity(intent)
        true
    }.getOrDefault(false)
}
