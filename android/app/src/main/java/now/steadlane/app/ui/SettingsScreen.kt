package now.steadlane.app.ui

import android.Manifest
import android.app.NotificationManager
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.provider.Settings
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.Canvas
import androidx.core.content.ContextCompat
import androidx.compose.material3.OutlinedButton
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp
import now.steadlane.app.location.NavigationApps
import now.steadlane.app.ui.components.SolidPanel
import now.steadlane.app.ui.i18n.AppLanguage
import now.steadlane.app.ui.i18n.LocalAppLanguage
import now.steadlane.app.ui.i18n.LocalSetAppLanguage
import now.steadlane.app.ui.i18n.tr
import now.steadlane.app.ui.i18n.trNow
import now.steadlane.app.ui.theme.AppearancePreference
import now.steadlane.app.ui.theme.LocalAppearanceSettings

internal enum class SettingsSection {
    APPEARANCE,
    ACCOUNT,
    DRIVER,
    FARES,
    OWNER;

    val label: String
        get() = when (this) {
            APPEARANCE -> trNow("Appearance & accessibility", "Apariencia y accesibilidad")
            ACCOUNT -> trNow("Account", "Cuenta")
            DRIVER -> trNow("Driver access", "Acceso de conductor")
            FARES -> trNow("Fares & fees", "Tarifas y cargos")
            OWNER -> trNow("Owner tools", "Herramientas del propietario")
        }

    val description: String
        get() = when (this) {
            APPEARANCE -> trNow("Color theme, navigation app and motion", "Tema de color, app de navegación y movimiento")
            ACCOUNT -> trNow("Sign-in details and session", "Datos de inicio de sesión y sesión")
            DRIVER -> trNow("Driver profile, listing and access request", "Perfil de conductor, listado y solicitud de acceso")
            FARES -> trNow("Base fare, mileage, driving, wait and stop fees", "Tarifa base, kilometraje, conducción, espera y paradas")
            OWNER -> trNow("Roles, applications and support", "Roles, solicitudes y soporte")
        }
}

@Composable
internal fun SettingsSectionHeading(title: String, detail: String) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(
            title,
            style = MaterialTheme.typography.headlineMedium,
            modifier = Modifier.semantics { heading() },
        )
        Text(detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
internal fun SettingsTile(section: SettingsSection, onClick: () -> Unit) {
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = MaterialTheme.shapes.medium,
        color = MaterialTheme.colorScheme.surface,
        border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
    ) {
        Row(
            Modifier
                .fillMaxWidth()
                .heightIn(min = 68.dp)
                .clickable(role = Role.Button, onClick = onClick)
                .padding(horizontal = 14.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Surface(shape = CircleShape, color = MaterialTheme.colorScheme.primaryContainer) {
                SettingsGlyph(section, Modifier.padding(8.dp).size(22.dp))
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(section.label, style = MaterialTheme.typography.titleMedium)
                Text(section.description, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            val color = MaterialTheme.colorScheme.onSurfaceVariant
            Canvas(Modifier.size(16.dp)) {
                val startX = if (layoutDirection == androidx.compose.ui.unit.LayoutDirection.Ltr) 0.36f else 0.64f
                val endX = 1f - startX
                val mid = Offset(size.width * endX, size.height * 0.5f)
                val stroke = 1.75.dp.toPx()
                drawLine(color, Offset(size.width * startX, size.height * 0.25f), mid, stroke, StrokeCap.Round)
                drawLine(color, mid, Offset(size.width * startX, size.height * 0.75f), stroke, StrokeCap.Round)
            }
        }
    }
}

@Composable
private fun SettingsGlyph(section: SettingsSection, modifier: Modifier) {
    val color = MaterialTheme.colorScheme.onPrimaryContainer
    Canvas(modifier) {
        val width = size.width
        val height = size.height
        val line = 1.8.dp.toPx()
        when (section) {
            SettingsSection.APPEARANCE -> {
                drawCircle(color, width * 0.22f, style = Stroke(line))
                repeat(8) { i ->
                    val radians = i * Math.PI / 4
                    val dx = kotlin.math.cos(radians).toFloat() * width
                    val dy = kotlin.math.sin(radians).toFloat() * height
                    drawLine(color, center + Offset(dx * 0.32f, dy * 0.32f), center + Offset(dx * 0.43f, dy * 0.43f), line, StrokeCap.Round)
                }
            }
            SettingsSection.ACCOUNT -> {
                drawCircle(color, width * 0.15f, Offset(width * 0.5f, height * 0.33f), style = Stroke(line))
                drawArc(color, 185f, 170f, false, Offset(width * 0.18f, height * 0.46f), Size(width * 0.64f, height * 0.50f), style = Stroke(line, cap = StrokeCap.Round))
            }
            SettingsSection.DRIVER -> {
                drawCircle(color, width * 0.38f, style = Stroke(line))
                drawCircle(color, width * 0.08f)
                drawLine(color, center, Offset(width * 0.14f, height * 0.37f), line, StrokeCap.Round)
                drawLine(color, center, Offset(width * 0.86f, height * 0.37f), line, StrokeCap.Round)
                drawLine(color, center, Offset(width * 0.50f, height * 0.86f), line, StrokeCap.Round)
            }
            SettingsSection.FARES -> {
                drawCircle(color, width * 0.36f, style = Stroke(line))
                drawLine(color, Offset(width * 0.5f, height * 0.24f), Offset(width * 0.5f, height * 0.76f), line, StrokeCap.Round)
                drawLine(color, Offset(width * 0.38f, height * 0.38f), Offset(width * 0.62f, height * 0.38f), line, StrokeCap.Round)
                drawLine(color, Offset(width * 0.38f, height * 0.62f), Offset(width * 0.62f, height * 0.62f), line, StrokeCap.Round)
            }
            SettingsSection.OWNER -> {
                drawRoundRect(color, Offset(width * 0.14f, height * 0.25f), Size(width * 0.72f, height * 0.55f), CornerRadius(width * 0.09f), style = Stroke(line))
                drawLine(color, Offset(width * 0.14f, height * 0.48f), Offset(width * 0.86f, height * 0.48f), line)
                drawLine(color, Offset(width * 0.43f, height * 0.14f), Offset(width * 0.57f, height * 0.14f), line, StrokeCap.Round)
            }
        }
    }
}

@Composable
internal fun AppearanceSettingsPanel() {
    val appearance = LocalAppearanceSettings.current
    SolidPanel {
        Text(tr("Color theme", "Tema de color"), style = MaterialTheme.typography.titleLarge, modifier = Modifier.semantics { heading() })
        Column(Modifier.fillMaxWidth().selectableGroup()) {
            AppearancePreference.entries.forEach { choice ->
                val selected = appearance.theme == choice
                Row(
                    Modifier.fillMaxWidth()
                        .heightIn(min = 60.dp)
                        .selectable(selected = selected, role = Role.RadioButton, onClick = { appearance.setTheme(choice) })
                        .padding(vertical = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    RadioButton(selected = selected, onClick = null)
                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                        Text(choice.label, style = MaterialTheme.typography.titleMedium)
                        Text(choice.detail, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }
        }
    }
    val language = LocalAppLanguage.current
    val setLanguage = LocalSetAppLanguage.current
    SolidPanel {
        Text(tr("Language", "Idioma"), style = MaterialTheme.typography.titleLarge, modifier = Modifier.semantics { heading() })
        Text(
            tr("Applies to menus and ride screens.", "Se aplica a los menús y las pantallas de viaje."),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Column(Modifier.fillMaxWidth().selectableGroup()) {
            listOf(AppLanguage.EN to "English", AppLanguage.ES to "Español").forEach { (choice, label) ->
                val selected = language == choice
                Row(
                    Modifier.fillMaxWidth()
                        .heightIn(min = 56.dp)
                        .selectable(selected = selected, role = Role.RadioButton, onClick = { setLanguage(choice) })
                        .padding(vertical = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    RadioButton(selected = selected, onClick = null)
                    Text(label, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                }
            }
        }
    }
    SolidPanel {
        Text(tr("Navigation motion", "Movimiento de navegación"), style = MaterialTheme.typography.titleLarge, modifier = Modifier.semantics { heading() })
        Row(
            Modifier.fillMaxWidth()
                .heightIn(min = 64.dp)
                .toggleable(value = appearance.reduceMotion, role = Role.Switch, onValueChange = appearance.setReduceMotion)
                .padding(vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Text(tr("Reduce motion", "Reducir movimiento"), style = MaterialTheme.typography.titleMedium)
                Text(
                    tr(
                        "Skip transitions when switching screens. If Android animations are off, they stay off here.",
                        "Omite las transiciones al cambiar de pantalla. Si las animaciones de Android están desactivadas, seguirán desactivadas aquí.",
                    ),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
            Switch(checked = appearance.reduceMotion, onCheckedChange = null)
        }
    }
    NavigationAppSettingsPanel()
    NotificationSettingsPanel()
    Text(
        tr("These preferences apply only to Steadlane on this device.", "Estas preferencias se aplican solo a Steadlane en este dispositivo."),
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

@Composable
private fun NotificationSettingsPanel() {
    val context = LocalContext.current
    val manager = remember(context) { context.getSystemService(NotificationManager::class.java) }
    var enabled by remember(context) {
        mutableStateOf(
            (Build.VERSION.SDK_INT < 33 || ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED) &&
                (manager?.areNotificationsEnabled() != false),
        )
    }
    val permissionLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        enabled = granted && (manager?.areNotificationsEnabled() != false)
    }
    SolidPanel {
        Text(tr("Notifications", "Notificaciones"), style = MaterialTheme.typography.titleLarge, modifier = Modifier.semantics { heading() })
        Text(
            if (enabled) tr(
                "Ride notifications are enabled for on-the-way, arrival, trip, and completion alerts.",
                "Las notificaciones de viaje están activadas para avisos de conductor en camino, llegada, viaje y finalización.",
            ) else tr(
                "Allow notifications so you get driver on-the-way, arrival, trip, and live update alerts.",
                "Permite las notificaciones para recibir avisos de conductor en camino, llegada, viaje y actualizaciones en vivo.",
            ),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        OutlinedButton(
            onClick = {
                if (Build.VERSION.SDK_INT >= 33 && ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    permissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                } else {
                    val intent = Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).apply {
                        putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName)
                        addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                    }
                    runCatching { context.startActivity(intent) }
                }
            },
            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp),
        ) { Text(if (enabled) tr("Manage notification settings", "Gestionar ajustes de notificaciones") else tr("Enable notifications", "Activar notificaciones")) }
    }
}

@Composable
private fun NavigationAppSettingsPanel() {
    val context = LocalContext.current
    val installed = remember(context) { NavigationApps.installedApps(context) }
    var preferred by remember(context) { mutableStateOf(NavigationApps.getPreferredPackage(context)) }
    SolidPanel {
        Text(tr("Navigation app", "App de navegación"), style = MaterialTheme.typography.titleLarge, modifier = Modifier.semantics { heading() })
        Text(
            tr(
                "Choose which installed map app opens for driver pickup and drop-off directions.",
                "Elige qué app de mapas instalada se abre para las indicaciones de recogida y destino del conductor.",
            ),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        Column(Modifier.fillMaxWidth().selectableGroup()) {
            val askSelected = preferred == null || installed.none { it.packageName == preferred }
            Row(
                Modifier.fillMaxWidth()
                    .heightIn(min = 56.dp)
                    .selectable(
                        selected = askSelected,
                        role = Role.RadioButton,
                        onClick = {
                            preferred = null
                            NavigationApps.setPreferredPackage(context, null)
                        },
                    )
                    .padding(vertical = 8.dp),
                horizontalArrangement = Arrangement.spacedBy(12.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                RadioButton(selected = askSelected, onClick = null)
                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                    Text(tr("Ask every time", "Preguntar cada vez"), style = MaterialTheme.typography.titleMedium)
                    Text(
                        tr("Pick from installed navigation apps when you tap Navigate.", "Elige entre las apps de navegación instaladas cuando toques Navegar."),
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            installed.forEach { app ->
                val selected = preferred == app.packageName
                Row(
                    Modifier.fillMaxWidth()
                        .heightIn(min = 56.dp)
                        .selectable(
                            selected = selected,
                            role = Role.RadioButton,
                            onClick = {
                                preferred = app.packageName
                                NavigationApps.setPreferredPackage(context, app.packageName)
                            },
                        )
                        .padding(vertical = 8.dp),
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    RadioButton(selected = selected, onClick = null)
                    Text(app.label, style = MaterialTheme.typography.titleMedium, modifier = Modifier.weight(1f))
                }
            }
            if (installed.isEmpty()) {
                Text(
                    tr(
                        "No compatible navigation apps were detected on this phone yet. Install Google Maps, Waze, or another map app to enable directions.",
                        "Aún no se detectaron apps de navegación compatibles en este teléfono. Instala Google Maps, Waze u otra app de mapas para activar las indicaciones.",
                    ),
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            }
        }
    }
}
