package now.steadlane.app.ui

import android.animation.ValueAnimator
import android.os.Build
import android.view.View
import android.view.ViewParent
import android.view.Window
import android.view.WindowManager
import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.fadeIn
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.NavigationRail
import androidx.compose.material3.NavigationRailItem
import androidx.compose.material3.NavigationRailItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.TopAppBarDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.window.DialogWindowProvider
import io.github.jan.supabase.auth.auth
import io.github.jan.supabase.auth.status.SessionStatus
import kotlinx.coroutines.launch
import now.steadlane.app.AppGraph
import now.steadlane.app.NotificationDestination
import now.steadlane.app.NotificationTarget
import now.steadlane.app.location.DriverLocationService
import now.steadlane.app.location.DriverReservationMonitorService
import now.steadlane.app.data.Profile
import now.steadlane.app.ui.components.BrandLockup
import now.steadlane.app.ui.i18n.tr
import now.steadlane.app.ui.i18n.trNow
import now.steadlane.app.ui.theme.LocalAppearanceSettings
import now.steadlane.app.ui.theme.navigationMotionAllowed
import java.util.function.Consumer

@Composable
internal fun rememberBackdropBlurEnabled(): Boolean {
    val context = LocalContext.current
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return false

    val windowManager = context.getSystemService(WindowManager::class.java)
    var blurEnabled by remember(windowManager) {
        mutableStateOf(runCatching { windowManager.isCrossWindowBlurEnabled }.getOrDefault(false))
    }
    DisposableEffect(windowManager, context) {
        val listener = Consumer<Boolean> { enabled -> blurEnabled = enabled }
        windowManager.addCrossWindowBlurEnabledListener(context.mainExecutor, listener)
        onDispose { windowManager.removeCrossWindowBlurEnabledListener(listener) }
    }
    return blurEnabled
}

@Composable
internal fun ApplyDialogBackdropBlur(blurEnabled: Boolean) {
    val view = LocalView.current
    val context = LocalContext.current
    val blurRadiusPx = with(LocalDensity.current) { 24.dp.roundToPx() }

    DisposableEffect(view, context, blurEnabled, blurRadiusPx) {
        val window = findDialogWindow(view)
        val apiSupportsBlur = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
        val managerSupportsBlur = apiSupportsBlur && runCatching {
            context.getSystemService(WindowManager::class.java).isCrossWindowBlurEnabled
        }.getOrDefault(false)
        val shouldBlur = window != null && blurEnabled && managerSupportsBlur
        val previousDimAmount = if (shouldBlur) window.attributes.dimAmount else 0f
        val hadBlurBehindFlag = shouldBlur &&
            (window.attributes.flags and WindowManager.LayoutParams.FLAG_BLUR_BEHIND) != 0

        if (shouldBlur) {
            window.addFlags(WindowManager.LayoutParams.FLAG_BLUR_BEHIND)
            window.setBackgroundBlurRadius(blurRadiusPx)
            window.setDimAmount(0.18f)
        }

        onDispose {
            if (shouldBlur) {
                window.setBackgroundBlurRadius(0)
                window.setDimAmount(previousDimAmount)
                if (!hadBlurBehindFlag) window.clearFlags(WindowManager.LayoutParams.FLAG_BLUR_BEHIND)
            }
        }
    }
}

@Composable
internal fun FrostedOverlayPanel(
    blurEnabled: Boolean,
    modifier: Modifier = Modifier,
    content: @Composable ColumnScope.() -> Unit,
) {
    Surface(
        modifier = modifier.fillMaxWidth(),
        color = MaterialTheme.colorScheme.surface.copy(alpha = if (blurEnabled) 0.9f else 1f),
        contentColor = MaterialTheme.colorScheme.onSurface,
        shape = MaterialTheme.shapes.medium,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        shadowElevation = if (blurEnabled) 2.dp else 0.dp,
    ) {
        Column(Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(12.dp), content = content)
    }
}

private fun findDialogWindow(view: View): Window? {
    var parent: ViewParent? = view.parent
    while (parent != null) {
        if (parent is DialogWindowProvider) return parent.window
        parent = (parent as? View)?.parent
    }
    return null
}

object SteadlaneApp {
    @Composable
    fun StartupError(message: String, onRetry: () -> Unit) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 24.dp)
                .widthIn(max = 480.dp),
            verticalArrangement = Arrangement.Center,
            horizontalAlignment = Alignment.Start,
        ) {
            BrandLockup(markSize = 42.dp)
            Text(
                tr("Can’t connect yet", "Aún no se puede conectar"),
                modifier = Modifier.padding(top = 20.dp),
                style = MaterialTheme.typography.headlineLarge,
                color = MaterialTheme.colorScheme.onBackground,
            )
            Text(
                message,
                modifier = Modifier.padding(top = 8.dp, bottom = 24.dp),
                style = MaterialTheme.typography.bodyLarge,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Button(onClick = onRetry, modifier = Modifier.fillMaxWidth().height(48.dp)) {
                Text(tr("Try again", "Intentar de nuevo"))
            }
        }
    }

    @Composable
    fun Root(
        graph: AppGraph,
        modifier: Modifier = Modifier,
        notificationDestination: NotificationDestination? = null,
        onNotificationConsumed: () -> Unit = {},
    ) {
        val sessionStatus by graph.supabase.auth.sessionStatus.collectAsState()
        var showSignIn by rememberSaveable { mutableStateOf(false) }
        var guestPlannerDraft by rememberSaveable(stateSaver = PlannerDraftSaver) {
            mutableStateOf<PlannerDraft?>(null)
        }
        LaunchedEffect(sessionStatus) {
            if (sessionStatus is SessionStatus.Authenticated) showSignIn = false
        }
        if (sessionStatus !is SessionStatus.Authenticated) {
            if (showSignIn) {
                AuthenticationScreen(graph, modifier) { showSignIn = false }
            } else {
                Scaffold(
                    modifier = modifier.fillMaxSize(),
                    contentWindowInsets = WindowInsets.safeDrawing,
                    containerColor = MaterialTheme.colorScheme.background,
                ) { innerPadding ->
                    PassengerPlanScreen(
                        graph = graph,
                        onOpenRide = {},
                        guestMode = true,
                        onSignIn = { showSignIn = true },
                        initialDraft = guestPlannerDraft,
                        onDraftChanged = { guestPlannerDraft = it },
                        modifier = Modifier.fillMaxSize().padding(innerPadding),
                    )
                }
            }
            return
        }

        var profile by remember(graph) { mutableStateOf<Profile?>(null) }
        var profileError by remember(graph) { mutableStateOf<String?>(null) }
        var refreshing by remember(graph) { mutableStateOf(false) }
        val scope = rememberCoroutineScope()

        fun refreshProfile() {
            scope.launch {
                refreshing = true
                profileError = null
                try {
                    profile = graph.api.getProfile()
                } catch (error: Exception) {
                    profileError = error.message ?: trNow("Your account could not be loaded.", "No se pudo cargar tu cuenta.")
                } finally {
                    refreshing = false
                }
            }
        }

        val fcmContext = androidx.compose.ui.platform.LocalContext.current.applicationContext
        var availableUpdate by remember { mutableStateOf<now.steadlane.app.data.AndroidReleaseInfo?>(null) }
        var updatingApp by remember { mutableStateOf(false) }
        var updateError by remember { mutableStateOf<String?>(null) }
        androidx.compose.runtime.LaunchedEffect(Unit) {
            val latest = graph.api.getLatestAndroidRelease() ?: return@LaunchedEffect
            val installed = now.steadlane.app.data.AppUpdater.installedVersionName(fcmContext)
            if (now.steadlane.app.data.AppUpdater.isNewerVersion(installed, latest.versionName)) {
                availableUpdate = latest
            }
        }
        androidx.compose.runtime.LaunchedEffect(sessionStatus) {
            if (sessionStatus is SessionStatus.Authenticated) {
                if (profile == null) refreshProfile()
                now.steadlane.app.location.SteadlaneMessagingService.syncTokenIfAvailable(
                    fcmContext,
                    graph.api,
                )
            }
        }

        if (availableUpdate != null) {
            val release = availableUpdate!!
            androidx.compose.material3.AlertDialog(
                onDismissRequest = { if (!updatingApp) availableUpdate = null },
                title = { Text(tr("Update available (${release.tagName})", "Actualización disponible (${release.tagName})")) },
                text = {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text(tr("A newer version of Steadlane is ready to download and install.", "Hay una versión más reciente de Steadlane lista para descargar e instalar."))
                        if (updateError != null) {
                            Text(
                                updateError!!,
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.error,
                            )
                        }
                    }
                },
                confirmButton = {
                    androidx.compose.material3.TextButton(
                        onClick = {
                            updatingApp = true
                            updateError = null
                            scope.launch {
                                val result = now.steadlane.app.data.AppUpdater.downloadAndInstall(fcmContext, release)
                                updatingApp = false
                                result.onSuccess {
                                    availableUpdate = null
                                }.onFailure { cause ->
                                    updateError = cause.message ?: trNow("Update failed. Try downloading from steadlane.now.", "La actualización falló. Intenta descargarla desde steadlane.now.")
                                }
                            }
                        },
                        enabled = !updatingApp,
                    ) { Text(if (updatingApp) tr("Downloading…", "Descargando…") else tr("Download & install", "Descargar e instalar")) }
                },
                dismissButton = {
                    androidx.compose.material3.TextButton(
                        onClick = { availableUpdate = null },
                        enabled = !updatingApp,
                    ) { Text(tr("Later", "Más tarde")) }
                },
            )
        }

        if (profile == null) {
            Box(modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                if (refreshing || profileError == null) {
                    CircularProgressIndicator(color = MaterialTheme.colorScheme.primary)
                } else {
                    Column(
                        modifier = Modifier.padding(24.dp),
                        horizontalAlignment = Alignment.Start,
                    ) {
                        Text(tr("Account unavailable", "Cuenta no disponible"), style = MaterialTheme.typography.headlineMedium)
                        Text(
                            profileError.orEmpty(),
                            modifier = Modifier.padding(top = 8.dp, bottom = 18.dp),
                            style = MaterialTheme.typography.bodyLarge,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                        )
                        Button(onClick = ::refreshProfile) { Text(tr("Try again", "Intentar de nuevo")) }
                    }
                }
            }
        } else {
            SignedInShell(
                graph = graph,
                profile = profile!!,
                onRefresh = ::refreshProfile,
                refreshing = refreshing,
                initialPlannerDraft = guestPlannerDraft,
                onPlannerDraftConsumed = { guestPlannerDraft = null },
                notificationDestination = notificationDestination,
                onNotificationConsumed = onNotificationConsumed,
            )
        }
    }
}

private enum class AppTab(val glyph: Glyph) {
    PLAN(Glyph.Route),
    RIDES(Glyph.Rides),
    SUPPORT(Glyph.Support),
    QUEUE(Glyph.Queue),
    AVAILABILITY(Glyph.Schedule),
    EARNINGS(Glyph.Fares),
    ACCOUNT(Glyph.Account);

    val label: String
        get() = when (this) {
            PLAN -> trNow("Plan", "Planificar")
            RIDES -> trNow("Rides", "Viajes")
            SUPPORT -> trNow("Support", "Soporte")
            QUEUE -> trNow("Home", "Inicio")
            AVAILABILITY -> trNow("Schedule", "Horario")
            EARNINGS -> trNow("Earnings", "Ganancias")
            ACCOUNT -> trNow("Settings", "Ajustes")
        }
}

private enum class Glyph { Route, Rides, Support, Queue, Schedule, Fares, Account }
private enum class PortalMode(private val englishLabel: String) {
    CUSTOMER("Customer"),
    DRIVER("Driver");

    val label: String
        get() = trNow(englishLabel, if (this == CUSTOMER) "Pasajero" else "Conductor")
}

@Composable
private fun AppScreenTransition(
    visible: Boolean,
    enter: EnterTransition,
    modifier: Modifier = Modifier,
    content: @Composable () -> Unit,
) {
    AnimatedVisibility(
        visible = visible,
        enter = enter,
        exit = ExitTransition.None,
        modifier = modifier,
    ) {
        content()
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SignedInShell(
    graph: AppGraph,
    profile: Profile,
    onRefresh: () -> Unit,
    refreshing: Boolean,
    initialPlannerDraft: PlannerDraft? = null,
    onPlannerDraftConsumed: () -> Unit = {},
    notificationDestination: NotificationDestination? = null,
    onNotificationConsumed: () -> Unit = {},
) {
    val backdropBlurEnabled = rememberBackdropBlurEnabled()
    val chromeSurface = MaterialTheme.colorScheme.surface.copy(
        alpha = if (backdropBlurEnabled) 0.9f else 1f,
    )
    val chromeDivider = MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.78f)
    val isDriverAccount = profile.role == "driver"
    var selectedModeName by rememberSaveable(profile.id, profile.role) {
        mutableStateOf(if (isDriverAccount) PortalMode.DRIVER.name else PortalMode.CUSTOMER.name)
    }
    val mode = if (isDriverAccount && selectedModeName == PortalMode.DRIVER.name) {
        PortalMode.DRIVER
    } else {
        PortalMode.CUSTOMER
    }
    val supportEnabled = graph.config.supportTicketsEnabled || graph.config.supportAssistantEnabled
    val tabs = if (mode == PortalMode.DRIVER) {
        listOf(AppTab.QUEUE, AppTab.EARNINGS, AppTab.AVAILABILITY, AppTab.ACCOUNT)
    } else {
        // The Support tab is hidden while both support features are off, so
        // riders do not land on a tab with only closed notices.
        buildList {
            add(AppTab.PLAN)
            add(AppTab.RIDES)
            if (supportEnabled) add(AppTab.SUPPORT)
            add(AppTab.ACCOUNT)
        }
    }
    var selectedTabName by rememberSaveable(profile.id, mode.name) { mutableStateOf(tabs.first().name) }
    var openBookingId by rememberSaveable(profile.id) { mutableStateOf<String?>(null) }
    var rebookDraft by remember(profile.id) { mutableStateOf<now.steadlane.app.data.Booking?>(null) }
    var pendingPlannerDraft by remember(profile.id) { mutableStateOf(initialPlannerDraft) }
    var plannerDraft by rememberSaveable(profile.id, stateSaver = PlannerDraftSaver) {
        mutableStateOf<PlannerDraft?>(null)
    }
    var pendingNotification by remember(profile.id) { mutableStateOf<NotificationDestination?>(null) }
    var focusDriverBookingId by rememberSaveable(profile.id) { mutableStateOf<String?>(null) }
    var showDriverSettings by rememberSaveable(profile.id, mode.name) { mutableStateOf(false) }
    val selected = tabs.firstOrNull { it.name == selectedTabName } ?: tabs.first()

    LaunchedEffect(profile.id, notificationDestination) {
        val destination = notificationDestination ?: return@LaunchedEffect
        pendingNotification = destination
        onNotificationConsumed()
    }
    LaunchedEffect(profile.id, mode.name, pendingNotification) {
        val destination = pendingNotification ?: return@LaunchedEffect
        if (destination.target == NotificationTarget.DRIVER_PANEL) {
            if (!isDriverAccount) {
                pendingNotification = null
            } else if (mode != PortalMode.DRIVER) {
                selectedModeName = PortalMode.DRIVER.name
            } else {
                selectedTabName = AppTab.QUEUE.name
                openBookingId = null
                focusDriverBookingId = destination.bookingId
                pendingNotification = null
            }
        } else if (mode != PortalMode.CUSTOMER) {
            selectedModeName = PortalMode.CUSTOMER.name
        } else {
            selectedTabName = AppTab.RIDES.name
            openBookingId = if (destination.target == NotificationTarget.RIDE_TRACKING) destination.bookingId else null
            pendingNotification = null
        }
    }

    val screenMotionKey = "${mode.name}:${openBookingId ?: selected.name}"
    val animationsEnabled = navigationMotionAllowed(
        systemAllows = ValueAnimator.areAnimatorsEnabled(),
        reduceMotion = LocalAppearanceSettings.current.reduceMotion,
    )
    var screenVisible by remember(screenMotionKey) { mutableStateOf(!animationsEnabled) }
    LaunchedEffect(screenMotionKey) { screenVisible = true }
    val enterOffsetPx = with(LocalDensity.current) { 4.dp.roundToPx() }
    val screenEnterTransition = if (animationsEnabled) {
        fadeIn(animationSpec = tween(durationMillis = 160)) +
            slideInVertically(
                animationSpec = tween(durationMillis = 160),
                initialOffsetY = { -enterOffsetPx },
            )
    } else {
        EnterTransition.None
    }
    val accountName = profile.fullName?.takeIf(String::isNotBlank)?.substringBefore(' ')
        ?: profile.email?.substringBefore('@')
        ?: if (isDriverAccount) trNow("Driver", "Conductor") else trNow("Customer", "Pasajero")
    val context = LocalContext.current
    val signOutScope = rememberCoroutineScope()
    var modeMenuExpanded by remember { mutableStateOf(false) }

    BackHandler(enabled = openBookingId != null || selected != tabs.first()) {
        if (openBookingId != null) openBookingId = null else selectedTabName = tabs.first().name
    }

    BoxWithConstraints {
        val wide = maxWidth >= 700.dp
        val compactHeader = maxWidth < 520.dp
        val driverMode = mode == PortalMode.DRIVER
        Scaffold(
            modifier = Modifier.fillMaxSize(),
            contentWindowInsets = WindowInsets.safeDrawing,
            containerColor = MaterialTheme.colorScheme.background,
            topBar = {
                TopAppBar(
                    modifier = Modifier.drawWithContent {
                        drawContent()
                        drawLine(
                            color = chromeDivider,
                            start = Offset(0f, size.height),
                            end = Offset(size.width, size.height),
                            strokeWidth = 1.dp.toPx(),
                        )
                    },
                    title = {
                        if (driverMode) {
                            BrandLockup(markSize = 30.dp)
                        } else if (compactHeader) {
                            BrandLockup(markSize = 32.dp)
                        } else Column {
                            BrandLockup(markSize = 32.dp)
                            Text(
                                tr("Customer portal", "Portal de pasajero"),
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    },
                    colors = TopAppBarDefaults.topAppBarColors(
                        containerColor = chromeSurface,
                    ),
                    actions = {
                        if (isDriverAccount) {
                            if (driverMode) {
                                Box {
                                    TextButton(
                                        onClick = { modeMenuExpanded = true },
                                        modifier = Modifier.height(48.dp),
                                    ) {
                                        Text(
                                            "$accountName  ▾",
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.widthIn(max = 150.dp),
                                        )
                                    }
                                    DropdownMenu(
                                        expanded = modeMenuExpanded,
                                        onDismissRequest = { modeMenuExpanded = false },
                                    ) {
                                        listOf(PortalMode.CUSTOMER, PortalMode.DRIVER).forEach { option ->
                                            DropdownMenuItem(
                                                text = { Text(option.label) },
                                                onClick = {
                                                    if (mode != option) {
                                                        selectedModeName = option.name
                                                        openBookingId = null
                                                        showDriverSettings = false
                                                    }
                                                    modeMenuExpanded = false
                                                },
                                            )
                                        }
                                    }
                                }
                            } else if (compactHeader) {
                                Box {
                                    TextButton(
                                        onClick = { modeMenuExpanded = true },
                                        modifier = Modifier.height(48.dp),
                                    ) {
                                        Text("${mode.label}  ▾")
                                    }
                                    DropdownMenu(
                                        expanded = modeMenuExpanded,
                                        onDismissRequest = { modeMenuExpanded = false },
                                    ) {
                                        listOf(PortalMode.CUSTOMER, PortalMode.DRIVER).forEach { option ->
                                            DropdownMenuItem(
                                                text = { Text(option.label) },
                                                onClick = {
                                                    if (mode != option) {
                                                        selectedModeName = option.name
                                                        openBookingId = null
                                                    }
                                                    modeMenuExpanded = false
                                                },
                                            )
                                        }
                                    }
                                }
                            } else {
                                SingleChoiceSegmentedButtonRow(modifier = Modifier.padding(end = 8.dp)) {
                                    listOf(PortalMode.CUSTOMER, PortalMode.DRIVER).forEachIndexed { index, option ->
                                        SegmentedButton(
                                            selected = mode == option,
                                            onClick = {
                                                if (mode != option) {
                                                    selectedModeName = option.name
                                                    openBookingId = null
                                                }
                                            },
                                            shape = SegmentedButtonDefaults.itemShape(
                                                index = index,
                                                count = 2,
                                            ),
                                            label = { Text(option.label) },
                                        )
                                    }
                                }
                            }
                        }
                        if (!compactHeader && !driverMode) {
                            Text(
                                accountName,
                                modifier = Modifier.padding(horizontal = 8.dp),
                                style = MaterialTheme.typography.labelLarge,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                            )
                        }
                    },
                )
            },
            bottomBar = {
                if ((!wide || driverMode) && openBookingId == null) {
                    NavigationBar(
                        modifier = Modifier.drawWithContent {
                            drawContent()
                            drawLine(
                                color = chromeDivider,
                                start = Offset(0f, 0f),
                                end = Offset(size.width, 0f),
                                strokeWidth = 1.dp.toPx(),
                            )
                        },
                        containerColor = chromeSurface,
                    ) {
                        tabs.forEach { tab ->
                            NavigationBarItem(
                                selected = selected == tab,
                                onClick = {
                                    showDriverSettings = false
                                    selectedTabName = tab.name
                                },
                                icon = { NavGlyph(tab.glyph, selected == tab, Modifier.size(22.dp)) },
                                label = { Text(tab.label, maxLines = 1) },
                                colors = NavigationBarItemDefaults.colors(
                                    selectedIconColor = MaterialTheme.colorScheme.primary,
                                    selectedTextColor = MaterialTheme.colorScheme.primary,
                                    indicatorColor = MaterialTheme.colorScheme.primaryContainer,
                                    unselectedIconColor = MaterialTheme.colorScheme.onSurfaceVariant,
                                    unselectedTextColor = MaterialTheme.colorScheme.onSurfaceVariant,
                                ),
                            )
                        }
                    }
                }
            },
        ) { innerPadding ->
            Row(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding),
            ) {
                if (wide && !driverMode && openBookingId == null) {
                    NavigationRail(
                        modifier = Modifier.drawWithContent {
                            drawContent()
                            drawLine(
                                color = chromeDivider,
                                start = Offset(size.width, 0f),
                                end = Offset(size.width, size.height),
                                strokeWidth = 1.dp.toPx(),
                            )
                        },
                        containerColor = chromeSurface,
                    ) {
                        tabs.forEach { tab ->
                            NavigationRailItem(
                                selected = selected == tab,
                                onClick = {
                                    showDriverSettings = false
                                    selectedTabName = tab.name
                                },
                                icon = { NavGlyph(tab.glyph, selected == tab, Modifier.size(22.dp)) },
                                label = { Text(tab.label) },
                                alwaysShowLabel = true,
                                colors = NavigationRailItemDefaults.colors(
                                    selectedIconColor = MaterialTheme.colorScheme.primary,
                                    selectedTextColor = MaterialTheme.colorScheme.primary,
                                    indicatorColor = MaterialTheme.colorScheme.primaryContainer,
                                    unselectedIconColor = MaterialTheme.colorScheme.onSurfaceVariant,
                                    unselectedTextColor = MaterialTheme.colorScheme.onSurfaceVariant,
                                ),
                            )
                        }
                    }
                }
                Box(modifier = Modifier.weight(1f).fillMaxSize()) {
                    AppScreenTransition(
                        visible = screenVisible,
                        enter = screenEnterTransition,
                        modifier = Modifier.fillMaxSize(),
                    ) {
                        if (openBookingId != null) {
                            RideDetailScreen(
                                graph = graph,
                                profile = profile,
                                bookingId = openBookingId!!,
                                driverMode = mode == PortalMode.DRIVER,
                                onBack = { openBookingId = null },
                                onBookAgain = if (mode == PortalMode.CUSTOMER) { ride ->
                                    rebookDraft = ride
                                    openBookingId = null
                                    selectedTabName = AppTab.PLAN.name
                                } else null,
                            )
                        } else {
                            when (selected) {
                                AppTab.PLAN -> PassengerPlanScreen(
                                    graph = graph,
                                    onOpenRide = { bookingId -> openBookingId = bookingId },
                                    initialDraft = pendingPlannerDraft ?: plannerDraft,
                                    onInitialDraftConsumed = {
                                        if (pendingPlannerDraft != null) {
                                            pendingPlannerDraft = null
                                            onPlannerDraftConsumed()
                                        }
                                    },
                                    onDraftChanged = { plannerDraft = it },
                                    rebookBooking = rebookDraft,
                                    onRebookConsumed = { rebookDraft = null },
                                )
                                AppTab.RIDES -> PassengerRidesScreen(
                                    graph = graph,
                                    onOpenRide = { bookingId -> openBookingId = bookingId },
                                    onBookAgain = { ride ->
                                        rebookDraft = ride
                                        selectedTabName = AppTab.PLAN.name
                                    },
                                )
                                AppTab.SUPPORT -> SupportScreen(graph, bookingId = null)
                                AppTab.QUEUE -> key(profile.id) {
                                    DriverQueueScreen(
                                        graph = graph,
                                        profileId = profile.id,
                                        onOpenRide = { bookingId -> openBookingId = bookingId },
                                        onOpenDriverProfile = {
                                            showDriverSettings = true
                                            selectedTabName = AppTab.ACCOUNT.name
                                        },
                                        focusBookingId = focusDriverBookingId,
                                        onFocusConsumed = { focusDriverBookingId = null },
                                    )
                                }
                                AppTab.AVAILABILITY -> DriverAvailabilityScreen(graph)
                                AppTab.EARNINGS -> DriverEarningsScreen(graph)
                                AppTab.ACCOUNT -> AccountScreen(
                                    initialSection = SettingsSection.DRIVER.takeIf { showDriverSettings },
                                    profile = profile,
                                    graph = graph,
                                    onRefresh = onRefresh,
                                    refreshing = refreshing,
                                    onSignOut = {
                                        signOutScope.launch {
                                            DriverReservationMonitorService.stop(context, profile.id)
                                            val cleared = DriverLocationService.stopWithClear(context, graph.api)
                                            if (!cleared) {
                                                Toast.makeText(
                                                    context,
                                                    trNow("Location sharing stopped here, but the last shared point may still be visible.", "El uso compartido de ubicación se detuvo aquí, pero el último punto compartido aún podría ser visible."),
                                                    Toast.LENGTH_LONG,
                                                ).show()
                                            }
                                            now.steadlane.app.location.PassengerRideService.stop(context)
                                            graph.supabase.auth.signOut()
                                        }
                                    },
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun NavGlyph(glyph: Glyph, selected: Boolean, modifier: Modifier = Modifier) {
    val color = if (selected) MaterialTheme.colorScheme.onPrimaryContainer else MaterialTheme.colorScheme.onSurfaceVariant
    Canvas(modifier) {
        val stroke = 1.8.dp.toPx()
        val inset = size.minDimension * 0.2f
        when (glyph) {
            Glyph.Route -> {
                drawLine(color, Offset(inset, size.height * 0.7f), Offset(size.width - inset, size.height * 0.3f), stroke, StrokeCap.Round)
                drawCircle(color, size.minDimension * 0.09f, Offset(inset, size.height * 0.7f))
                drawCircle(color, size.minDimension * 0.09f, Offset(size.width - inset, size.height * 0.3f))
            }
            Glyph.Rides, Glyph.Queue -> {
                for (index in 0..2) {
                    val y = size.height * (0.27f + index * 0.25f)
                    drawCircle(color, size.minDimension * 0.04f, Offset(size.width * 0.25f, y))
                    drawLine(color, Offset(size.width * 0.42f, y), Offset(size.width * 0.78f, y), stroke, StrokeCap.Round)
                }
            }
            Glyph.Support -> {
                drawRoundRect(color, topLeft = Offset(inset, inset), size = androidx.compose.ui.geometry.Size(size.width - inset * 2, size.height - inset * 2), cornerRadius = androidx.compose.ui.geometry.CornerRadius(5.dp.toPx()), style = Stroke(stroke))
                drawLine(color, Offset(size.width * 0.34f, size.height * 0.78f), Offset(size.width * 0.26f, size.height * 0.94f), stroke, StrokeCap.Round)
            }
            Glyph.Schedule -> {
                drawRoundRect(color, topLeft = Offset(inset, inset), size = androidx.compose.ui.geometry.Size(size.width - inset * 2, size.height - inset * 2), cornerRadius = androidx.compose.ui.geometry.CornerRadius(4.dp.toPx()), style = Stroke(stroke))
                drawLine(color, Offset(size.width * 0.22f, size.height * 0.38f), Offset(size.width * 0.78f, size.height * 0.38f), stroke)
                drawLine(color, Offset(size.width * 0.34f, size.height * 0.1f), Offset(size.width * 0.34f, size.height * 0.28f), stroke, StrokeCap.Round)
                drawLine(color, Offset(size.width * 0.66f, size.height * 0.1f), Offset(size.width * 0.66f, size.height * 0.28f), stroke, StrokeCap.Round)
            }
            Glyph.Fares -> {
                drawCircle(color, size.minDimension * 0.34f, style = Stroke(stroke))
                drawLine(color, Offset(size.width * 0.5f, size.height * 0.25f), Offset(size.width * 0.5f, size.height * 0.75f), stroke, StrokeCap.Round)
                drawLine(color, Offset(size.width * 0.34f, size.height * 0.38f), Offset(size.width * 0.64f, size.height * 0.38f), stroke, StrokeCap.Round)
                drawLine(color, Offset(size.width * 0.36f, size.height * 0.62f), Offset(size.width * 0.66f, size.height * 0.62f), stroke, StrokeCap.Round)
            }
            Glyph.Account -> {
                drawCircle(color, size.minDimension * 0.15f, Offset(size.width / 2f, size.height * 0.34f), style = Stroke(stroke))
                drawArc(color, 185f, 170f, false, Offset(size.width * 0.2f, size.height * 0.43f), androidx.compose.ui.geometry.Size(size.width * 0.6f, size.height * 0.44f), style = Stroke(stroke, cap = StrokeCap.Round))
            }
        }
    }
}
