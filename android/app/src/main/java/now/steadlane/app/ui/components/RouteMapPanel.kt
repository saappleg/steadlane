package now.steadlane.app.ui.components

import android.graphics.BitmapFactory
import android.graphics.Paint
import android.graphics.Typeface
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.calculateCentroid
import androidx.compose.foundation.gestures.calculateCentroidSize
import androidx.compose.foundation.gestures.calculatePan
import androidx.compose.foundation.gestures.calculateZoom
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.geometry.isSpecified
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ImageBitmap
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.withContext
import now.steadlane.app.AppGraph
import now.steadlane.app.data.MapLocation
import now.steadlane.app.data.RouteGeometry
import now.steadlane.app.data.RouteStop
import now.steadlane.app.ui.i18n.LocalAppLanguage
import now.steadlane.app.ui.i18n.translate
import java.util.Locale
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.asinh
import kotlin.math.atan
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sinh
import kotlin.math.tan

private const val TILE_SIZE_DP = 256.0
private const val MAX_STATIC_MAP_SIZE = 640
private const val MAX_MERCATOR_LATITUDE = 85.05112878
private const val MIN_MAP_ZOOM = 2
private const val MAX_MAP_ZOOM = 20
private const val MAX_CENTER_LATITUDE = 84.0
private const val MAP_FOLLOW_ZOOM = 16
private const val IDLE_MAP_ZOOM = 11
private const val IDLE_FOLLOW_ZOOM = 14
private const val MAP_ZOOM_GESTURE_THRESHOLD_LEVELS = 0.25
private const val MAP_ZOOM_OUT_FIRST_COMMIT_SCALE = 0.84f
private const val MAP_ZOOM_OUT_NEXT_COMMIT_SCALE = 0.5f
private const val MAP_ZOOM_IN_STEP_SCALE = 2f
private const val MAP_BACKGROUND_MAX_ZOOM_DIFF = 4
private const val MAP_FETCH_DEBOUNCE_MILLIS = 140L
private const val MAP_IMAGE_CACHE_ENTRIES = 8
private const val MAP_IMAGE_CACHE_MAX_BYTES = 24L * 1024L * 1024L
private const val EARTH_CIRCUMFERENCE_METERS = 40_075_016.686
private const val CINCINNATI_LATITUDE = 39.1031
private const val CINCINNATI_LONGITUDE = -84.5120

internal enum class MapRouteStyle { TRIP, PICKUP }

internal data class ProjectedPoint(val x: Double, val y: Double)
internal data class MapCamera(val zoom: Int, val centerX: Double, val centerY: Double)

internal data class MapGestureTransform(
    val scale: Float = 1f,
    val translateX: Float = 0f,
    val translateY: Float = 0f,
) {
    val isIdentity: Boolean get() = scale == 1f && translateX == 0f && translateY == 0f

    fun apply(point: Offset): Offset = Offset(
        x = point.x * scale + translateX,
        y = point.y * scale + translateY,
    )
}

internal fun zoomDeltaForGestureScale(scale: Float): Int {
    if (!scale.isFinite() || scale <= 0f) return 0
    val levels = ln(scale.toDouble()) / ln(2.0)
    if (levels >= MAP_ZOOM_GESTURE_THRESHOLD_LEVELS) return max(1, levels.roundToInt())
    if (levels <= -MAP_ZOOM_GESTURE_THRESHOLD_LEVELS) return min(-1, levels.roundToInt())
    return 0
}

internal fun zoomDeltaAfterGesture(scale: Float, zoomOutSteps: Int = 0): Int {
    if (zoomOutSteps > 0 && scale > MAP_ZOOM_OUT_NEXT_COMMIT_SCALE && scale < 1f) return 0
    return zoomDeltaForGestureScale(scale)
}

internal fun mapPreviewTransform(
    transform: MapGestureTransform,
    panPx: Offset = Offset.Zero,
): MapGestureTransform {
    if (!transform.translateX.isFinite() || !transform.translateY.isFinite()) return MapGestureTransform()
    if (!transform.scale.isFinite() || transform.scale <= 0f) return MapGestureTransform()
    if (transform.scale < 1f) {
        return MapGestureTransform(
            scale = 1f,
            translateX = if (panPx.x.isFinite()) panPx.x else 0f,
            translateY = if (panPx.y.isFinite()) panPx.y else 0f,
        )
    }
    return transform
}

internal fun shouldCommitZoomOutStep(transform: MapGestureTransform, stepsCommitted: Int = 0): Boolean {
    if (!transform.scale.isFinite() || transform.scale <= 0f) return false
    val threshold = if (stepsCommitted == 0) MAP_ZOOM_OUT_FIRST_COMMIT_SCALE else MAP_ZOOM_OUT_NEXT_COMMIT_SCALE
    return transform.scale <= threshold
}

internal fun shouldCommitZoomInStep(transform: MapGestureTransform): Boolean =
    transform.scale.isFinite() && transform.scale >= MAP_ZOOM_IN_STEP_SCALE

internal fun backgroundImageTransform(
    backgroundCamera: MapCamera,
    targetCamera: MapCamera,
    widthDp: Double,
    heightDp: Double,
    density: Float,
): MapGestureTransform {
    if (widthDp <= 0 || heightDp <= 0 || density <= 0f) return MapGestureTransform()
    if (backgroundCamera == targetCamera) return MapGestureTransform()
    val zoomDiff = targetCamera.zoom - backgroundCamera.zoom
    if (zoomDiff < 0 || zoomDiff > MAP_BACKGROUND_MAX_ZOOM_DIFF) return MapGestureTransform()
    val ratio = (1 shl zoomDiff).toFloat()
    val request = staticRequestSize(widthDp, heightDp)
    val newScaleX = zoomWorldScale(targetCamera.zoom, widthDp, request.first)
    val newScaleY = zoomWorldScale(targetCamera.zoom, heightDp, request.second)
    val offsetX = ((backgroundCamera.centerX - targetCamera.centerX) * newScaleX +
        (widthDp / 2.0) * (1.0 - ratio)) * density
    val offsetY = ((backgroundCamera.centerY - targetCamera.centerY) * newScaleY +
        (heightDp / 2.0) * (1.0 - ratio)) * density
    if (!ratio.isFinite() || ratio <= 0f || !offsetX.isFinite() || !offsetY.isFinite()) {
        return MapGestureTransform()
    }
    return MapGestureTransform(
        scale = ratio,
        translateX = offsetX.toFloat(),
        translateY = offsetY.toFloat(),
    )
}

private data class MapScene(
    val route: List<ProjectedPoint>,
    val stops: List<ProjectedPoint>,
    val driver: ProjectedPoint?,
)

private data class StaticMapPlan(
    val widthDp: Double,
    val heightDp: Double,
    val leftWorld: Double,
    val topWorld: Double,
    val worldScaleX: Double,
    val worldScaleY: Double,
    val route: List<ProjectedPoint>,
    val stops: List<ProjectedPoint>,
    val driver: ProjectedPoint?,
)

private val DEFAULT_MAP_CENTER = projectMapPoint(CINCINNATI_LONGITUDE, CINCINNATI_LATITUDE)
    ?: ProjectedPoint(0.265, 0.373)

@Composable
internal fun RouteMapPanel(
    graph: AppGraph,
    geometry: RouteGeometry,
    stops: List<RouteStop> = emptyList(),
    driverLocation: MapLocation? = null,
    driverAccuracyMeters: Float? = null,
    mapDescription: String,
    modifier: Modifier = Modifier,
    heightDp: Int = 236,
    fillHeight: Boolean = false,
    showControls: Boolean = false,
    compactControls: Boolean = false,
    routeStyle: MapRouteStyle = MapRouteStyle.TRIP,
    centerRequestToken: Int = 0,
    overlay: (@Composable BoxScope.() -> Unit)? = null,
) {
    val language = LocalAppLanguage.current
    val scene = remember(geometry, stops, driverLocation?.latitude, driverLocation?.longitude) {
        buildMapScene(geometry, stops, driverLocation)
    }
    val markersDescription = if (routeStyle == MapRouteStyle.PICKUP) {
        translate(
            language,
            "Pickup is marked A in a circle and the driver is shown as a car.",
            "La recogida está marcada con A en un círculo y el conductor se muestra como un auto.",
        )
    } else {
        translate(
            language,
            "Pickup is marked A in a circle, the destination B in a square, stops are numbered, and the driver is shown as a car.",
            "La recogida está marcada con A en un círculo, el destino con B en un cuadrado, las paradas están numeradas y el conductor se muestra como un auto.",
        )
    }
    val containerModifier = if (fillHeight) {
        modifier.fillMaxSize()
    } else {
        modifier.widthIn(max = 640.dp).fillMaxWidth().height(heightDp.dp)
    }
    MapViewportBox(
        graph = graph,
        scene = scene,
        modifier = containerModifier,
        mapDescription = "$mapDescription $markersDescription",
        fitToScene = true,
        defaultCenter = DEFAULT_MAP_CENTER,
        defaultZoom = IDLE_MAP_ZOOM,
        followZoom = MAP_FOLLOW_ZOOM,
        followDriverByDefault = false,
        showFitControl = scene != null,
        showCenterControl = scene?.driver != null,
        showControls = showControls,
        compactControls = compactControls,
        routeStyle = routeStyle,
        driverAccuracyMeters = driverAccuracyMeters,
        centerRequestToken = centerRequestToken,
        readyLabel = translate(language, "Driving route", "Ruta en auto"),
        loadingLabel = translate(language, "Loading route map…", "Cargando mapa de ruta…"),
        failedLabel = translate(language, "Map unavailable · route shown", "Mapa no disponible · ruta mostrada"),
        unavailableLabel = translate(language, "Route unavailable", "Ruta no disponible"),
        overlay = overlay,
    )
}

@Composable
internal fun ServiceAreaMapPanel(
    graph: AppGraph,
    modifier: Modifier = Modifier,
    driverLocation: MapLocation? = null,
    driverAccuracyMeters: Float? = null,
    mapDescription: String,
    showControls: Boolean = true,
    compactControls: Boolean = true,
    centerRequestToken: Int = 0,
    overlay: (@Composable BoxScope.() -> Unit)? = null,
) {
    val language = LocalAppLanguage.current
    val driver = remember(driverLocation?.latitude, driverLocation?.longitude) {
        driverLocation?.let { projectMapPoint(it.longitude, it.latitude) }
    }
    val scene = remember(driver) { MapScene(emptyList(), emptyList(), driver) }
    MapViewportBox(
        graph = graph,
        scene = scene,
        modifier = modifier,
        mapDescription = mapDescription,
        fitToScene = false,
        defaultCenter = DEFAULT_MAP_CENTER,
        defaultZoom = IDLE_MAP_ZOOM,
        followZoom = IDLE_FOLLOW_ZOOM,
        followDriverByDefault = true,
        showFitControl = false,
        showCenterControl = false,
        showControls = showControls,
        compactControls = compactControls,
        routeStyle = MapRouteStyle.TRIP,
        driverAccuracyMeters = driverAccuracyMeters,
        centerRequestToken = centerRequestToken,
        readyLabel = null,
        loadingLabel = translate(language, "Loading map…", "Cargando mapa…"),
        failedLabel = translate(language, "Map unavailable", "Mapa no disponible"),
        unavailableLabel = translate(language, "Map unavailable", "Mapa no disponible"),
        overlay = overlay,
    )
}

@Composable
private fun MapViewportBox(
    graph: AppGraph,
    scene: MapScene?,
    modifier: Modifier,
    mapDescription: String,
    fitToScene: Boolean,
    defaultCenter: ProjectedPoint,
    defaultZoom: Int,
    followZoom: Int,
    followDriverByDefault: Boolean,
    showFitControl: Boolean,
    showCenterControl: Boolean,
    showControls: Boolean,
    compactControls: Boolean,
    routeStyle: MapRouteStyle,
    driverAccuracyMeters: Float?,
    centerRequestToken: Int,
    readyLabel: String?,
    loadingLabel: String,
    failedLabel: String,
    unavailableLabel: String,
    overlay: (@Composable BoxScope.() -> Unit)? = null,
) {
    val language = LocalAppLanguage.current
    var size by remember { mutableStateOf(IntSize.Zero) }
    val displayDensity = LocalDensity.current
    val density = displayDensity.density
    val colorScheme = MaterialTheme.colorScheme
    val widthDp = with(displayDensity) { size.width.toDp().value.toDouble() }
    val heightDpValue = with(displayDensity) { size.height.toDp().value.toDouble() }

    val route = scene?.route.orEmpty()
    val stops = scene?.stops.orEmpty()
    val driverPoint = scene?.driver
    val boundsPoints = remember(scene) {
        scene?.let { it.route + it.stops + listOfNotNull(it.driver) }.orEmpty()
    }
    val fitCamera = remember(boundsPoints, widthDp, heightDpValue, fitToScene) {
        if (fitToScene && widthDp > 0 && heightDpValue > 0) {
            fitMapCamera(boundsPoints, widthDp, heightDpValue)
        } else {
            null
        }
    }
    val fallbackCamera = remember(defaultCenter, defaultZoom) {
        clampMapCamera(MapCamera(defaultZoom, defaultCenter.x, defaultCenter.y))
    }
    var manualCamera by remember(route, stops) { mutableStateOf<MapCamera?>(null) }
    var followDriver by remember(route, stops) { mutableStateOf(followDriverByDefault) }
    var preview by remember(route, stops) { mutableStateOf(MapGestureTransform()) }
    val baseCamera = fitCamera ?: fallbackCamera
    val targetCamera = remember(baseCamera, manualCamera, followDriver, driverPoint, followZoom) {
        when {
            followDriver && driverPoint != null -> clampMapCamera(
                MapCamera(
                    zoom = manualCamera?.zoom ?: max(baseCamera.zoom, followZoom).coerceAtMost(MAX_MAP_ZOOM),
                    centerX = driverPoint.x,
                    centerY = driverPoint.y,
                ),
            )
            manualCamera != null -> clampMapCamera(manualCamera!!)
            else -> clampMapCamera(baseCamera)
        }
    }
    var handledCenterRequest by remember { mutableStateOf(0) }
    LaunchedEffect(centerRequestToken, driverPoint) {
        if (centerRequestToken > handledCenterRequest && driverPoint != null) {
            handledCenterRequest = centerRequestToken
            val zoom = max(targetCamera.zoom, followZoom).coerceAtMost(MAX_MAP_ZOOM)
            manualCamera = clampMapCamera(MapCamera(zoom, driverPoint.x, driverPoint.y))
            followDriver = true
            preview = MapGestureTransform()
        }
    }
    val plan = remember(scene, targetCamera, widthDp, heightDpValue) {
        if (scene != null && widthDp > 0 && heightDpValue > 0) {
            makeStaticMapPlan(scene, targetCamera, widthDp, heightDpValue)
        } else {
            null
        }
    }
    val viewport = if (plan != null) staticMapViewport(targetCamera, widthDp, heightDpValue) else null

    var backgroundMap by remember { mutableStateOf<ImageBitmap?>(null) }
    var backgroundKey by remember { mutableStateOf("") }
    var backgroundCamera by remember { mutableStateOf<MapCamera?>(null) }
    var mapFailed by remember { mutableStateOf(false) }
    var mapLoading by remember { mutableStateOf(false) }
    LaunchedEffect(viewport, graph.api) {
        val requested = viewport
        val requestedCamera = targetCamera
        if (requested == null) {
            backgroundMap = null
            backgroundKey = ""
            backgroundCamera = null
            mapFailed = false
            mapLoading = false
            return@LaunchedEffect
        }
        val cached = StaticMapImageCache.get(requested)
        if (cached != null) {
            backgroundMap = cached
            backgroundKey = requested
            backgroundCamera = requestedCamera
            mapFailed = false
            mapLoading = false
            return@LaunchedEffect
        }
        mapLoading = true
        mapFailed = false
        var failed = false
        try {
            delay(MAP_FETCH_DEBOUNCE_MILLIS)
            val bytes = graph.api.loadMapImage(requested)
            if (bytes == null) {
                failed = true
            } else {
                val decoded = withContext(Dispatchers.Default) {
                    runCatching { BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap() }.getOrNull()
                }
                if (decoded == null) {
                    failed = true
                } else {
                    StaticMapImageCache.put(requested, decoded)
                    backgroundMap = decoded
                    backgroundKey = requested
                    backgroundCamera = requestedCamera
                }
            }
        } catch (cancelled: kotlinx.coroutines.CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            failed = true
        } finally {
            mapLoading = false
            if (failed && backgroundKey != requested) {
                mapFailed = true
                backgroundMap = null
                backgroundKey = ""
                backgroundCamera = null
            } else if (failed) {
                mapFailed = true
            }
        }
    }

    val interactive = showControls && plan != null
    val latestTargetCamera by rememberUpdatedState(targetCamera)
    val gestureModifier = if (interactive) {
        Modifier.pointerInput(
            widthDp,
            heightDpValue,
            route,
            stops,
            density,
        ) {
            var lastTapUpTime = -1L
            var lastTapPosition = Offset.Zero
            awaitEachGesture {
                val down = awaitFirstDown(requireUnconsumed = false)
                var gestureCamera = latestTargetCamera
                var pastSlop = false
                var active = false
                var total = MapGestureTransform()
                var panTotal = Offset.Zero
                var zoomOutSteps = 0
                var lastUptime = down.uptimeMillis
                var lastPosition = down.position
                var pointerCount = 1
                var ended = false
                while (!ended) {
                    val event = awaitPointerEvent()
                    val pressed = event.changes.filter { it.pressed }
                    pointerCount = maxOf(pointerCount, pressed.size)
                    val released = event.changes.firstOrNull { !it.pressed }
                    if (released != null) {
                        lastUptime = released.uptimeMillis
                        lastPosition = released.position
                    } else if (pressed.isNotEmpty()) {
                        lastUptime = pressed.maxOf { it.uptimeMillis }
                        lastPosition = pressed.first().position
                    }
                    val zoomChange = event.calculateZoom()
                    val panChange = event.calculatePan()
                    if (!pastSlop) {
                        val centroidSize = event.calculateCentroidSize(useCurrent = false)
                        val zoomMotion = abs(1f - zoomChange) * centroidSize
                        if (zoomMotion > viewConfiguration.touchSlop || panChange.getDistance() > viewConfiguration.touchSlop) {
                            pastSlop = true
                        }
                    }
                    if (pastSlop) {
                        val centroid = event.calculateCentroid(useCurrent = false)
                        if (centroid.isSpecified && (zoomChange != 1f || panChange != Offset.Zero)) {
                            total = composeMapGestureTransform(total, centroid, panChange, zoomChange)
                            panTotal += panChange
                            val zoomOutReady = shouldCommitZoomOutStep(total, zoomOutSteps)
                            val zoomInReady = shouldCommitZoomInStep(total)
                            if (zoomOutReady || zoomInReady) {
                                val next = cameraAfterGesture(gestureCamera, widthDp, heightDpValue, total, density)
                                if (next != gestureCamera) {
                                    gestureCamera = next
                                    manualCamera = next
                                    followDriver = false
                                }
                                if (zoomOutReady) zoomOutSteps += 1
                                total = MapGestureTransform()
                                panTotal = Offset.Zero
                                preview = MapGestureTransform()
                            } else {
                                preview = mapPreviewTransform(total, panTotal)
                            }
                            active = true
                        }
                        event.changes.forEach { change -> if (change.pressed) change.consume() }
                    }
                    ended = event.changes.none { it.pressed }
                }
                if (active) {
                    val releaseZoomOutSteps = if (total.scale < 1f) zoomOutSteps else 0
                    val releaseTransform = if (
                        total.scale < 1f &&
                        zoomDeltaAfterGesture(total.scale, releaseZoomOutSteps) == 0
                    ) {
                        MapGestureTransform(scale = 1f, translateX = panTotal.x, translateY = panTotal.y)
                    } else {
                        total
                    }
                    val next = cameraAfterGesture(
                        gestureCamera,
                        widthDp,
                        heightDpValue,
                        releaseTransform,
                        density,
                        zoomOutSteps = releaseZoomOutSteps,
                    )
                    val moved = next.zoom != gestureCamera.zoom ||
                        abs(next.centerX - gestureCamera.centerX) > 0.0000001 ||
                        abs(next.centerY - gestureCamera.centerY) > 0.0000001
                    if (moved) {
                        manualCamera = next
                        followDriver = false
                    }
                    lastTapUpTime = -1L
                } else if (!pastSlop && pointerCount == 1) {
                    val heldMillis = lastUptime - down.uptimeMillis
                    val movedBy = (lastPosition - down.position).getDistance()
                    if (heldMillis in 0L..viewConfiguration.longPressTimeoutMillis && movedBy <= viewConfiguration.touchSlop) {
                        val gapMillis = down.uptimeMillis - lastTapUpTime
                        val nearPrevious = (down.position - lastTapPosition).getDistance() <= viewConfiguration.touchSlop * 2f
                        if (
                            lastTapUpTime >= 0L &&
                            gapMillis in 0L..viewConfiguration.doubleTapTimeoutMillis &&
                            nearPrevious
                        ) {
                            val next = cameraZoomedAround(
                                gestureCamera,
                                zoomDelta = 1,
                                anchorXDp = (down.position.x / density).toDouble(),
                                anchorYDp = (down.position.y / density).toDouble(),
                                widthDp = widthDp,
                                heightDp = heightDpValue,
                            )
                            if (next != gestureCamera) {
                                manualCamera = next
                                followDriver = false
                            }
                            lastTapUpTime = -1L
                        } else {
                            lastTapUpTime = lastUptime
                            lastTapPosition = down.position
                        }
                    }
                }
                preview = MapGestureTransform()
            }
        }
    } else {
        Modifier
    }

    val interactionHint = if (showControls) {
        " " + translate(
            language,
            "Drag to move the map and pinch to zoom.",
            "Arrastra para mover el mapa y pellizca para acercar o alejar.",
        )
    } else {
        ""
    }
    Box(
        modifier = modifier.semantics { contentDescription = "$mapDescription$interactionHint" },
    ) {
        Canvas(
            modifier = Modifier
                .fillMaxSize()
                .onSizeChanged { size = it }
                .clipToBounds()
                .then(gestureModifier),
        ) {
            drawRect(colorScheme.surfaceVariant)
            val currentPlan = plan ?: return@Canvas
            val currentPreview = preview
            val currentBackgroundCamera = backgroundCamera
            val baseTransform = if (currentBackgroundCamera != null) {
                backgroundImageTransform(currentBackgroundCamera, targetCamera, widthDp, heightDpValue, density)
            } else {
                MapGestureTransform()
            }
            val imageTransform = if (baseTransform.isIdentity) {
                currentPreview
            } else {
                MapGestureTransform(
                    scale = baseTransform.scale * currentPreview.scale,
                    translateX = currentPreview.scale * baseTransform.translateX + currentPreview.translateX,
                    translateY = currentPreview.scale * baseTransform.translateY + currentPreview.translateY,
                )
            }
            fun rawScreen(point: ProjectedPoint): Offset = Offset(
                x = ((point.x * currentPlan.worldScaleX - currentPlan.leftWorld) * density).toFloat(),
                y = ((point.y * currentPlan.worldScaleY - currentPlan.topWorld) * density).toFloat(),
            )
            fun toScreen(point: ProjectedPoint): Offset = currentPreview.apply(rawScreen(point))

            backgroundMap?.let { image ->
                val scaledWidth = (size.width * imageTransform.scale).roundToInt().coerceAtLeast(1)
                val scaledHeight = (size.height * imageTransform.scale).roundToInt().coerceAtLeast(1)
                drawImage(
                    image = image,
                    srcOffset = IntOffset.Zero,
                    srcSize = IntSize(image.width, image.height),
                    dstOffset = IntOffset(
                        imageTransform.translateX.roundToInt(),
                        imageTransform.translateY.roundToInt(),
                    ),
                    dstSize = IntSize(scaledWidth, scaledHeight),
                )
            }

            val routePoints = currentPlan.route.map(::toScreen)
            if (routePoints.size >= 2) {
                val routePath = Path()
                routePoints.forEachIndexed { index, position ->
                    if (index == 0) routePath.moveTo(position.x, position.y) else routePath.lineTo(position.x, position.y)
                }
                drawPath(
                    routePath,
                    Color.White.copy(alpha = 0.92f),
                    style = Stroke(width = 9.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round),
                )
                drawPath(
                    routePath,
                    colorScheme.primary,
                    style = Stroke(width = 5.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round),
                )
            }

            val labelPaint = Paint().apply {
                textAlign = Paint.Align.CENTER
                isAntiAlias = true
                typeface = Typeface.DEFAULT_BOLD
            }
            fun drawMarkerLabel(text: String, center: Offset, color: Int, sizePx: Float) {
                labelPaint.color = color
                labelPaint.textSize = sizePx
                val baseline = center.y - (labelPaint.ascent() + labelPaint.descent()) / 2f
                drawContext.canvas.nativeCanvas.drawText(text, center.x, baseline, labelPaint)
            }

            val onPrimary = colorScheme.onPrimary.toArgb()
            val primary = colorScheme.primary.toArgb()
            fun drawPickupMarker(center: Offset) {
                drawCircle(Color.White, 12.dp.toPx(), center)
                drawCircle(colorScheme.primary, 9.5.dp.toPx(), center)
                drawMarkerLabel("A", center, onPrimary, 10.dp.toPx())
            }
            fun drawDestinationMarker(center: Offset) {
                val destinationSize = 24.dp.toPx()
                val destinationInset = destinationSize / 2f
                drawRoundRect(
                    color = Color.White,
                    topLeft = Offset(center.x - destinationInset, center.y - destinationInset),
                    size = Size(destinationSize, destinationSize),
                    cornerRadius = CornerRadius(6.dp.toPx()),
                )
                val destinationInnerSize = 19.dp.toPx()
                val destinationInnerInset = destinationInnerSize / 2f
                drawRoundRect(
                    color = colorScheme.primary,
                    topLeft = Offset(center.x - destinationInnerInset, center.y - destinationInnerInset),
                    size = Size(destinationInnerSize, destinationInnerSize),
                    cornerRadius = CornerRadius(4.dp.toPx()),
                )
                drawMarkerLabel("B", center, onPrimary, 10.dp.toPx())
            }
            fun drawStopMarker(center: Offset, index: Int) {
                drawCircle(Color.White, 9.5.dp.toPx(), center)
                drawCircle(colorScheme.primary, 9.5.dp.toPx(), center, style = Stroke(width = 2.dp.toPx()))
                drawMarkerLabel("${index + 1}", center, primary, 9.dp.toPx())
            }
            fun drawDriverMarker(center: Offset, accuracyMeters: Float?, liveLocation: Boolean) {
                if (liveLocation && accuracyMeters != null && accuracyMeters.isFinite() && accuracyMeters > 0f) {
                    val radiusPx = (
                        accuracyMeters.toDouble() / EARTH_CIRCUMFERENCE_METERS *
                            currentPlan.worldScaleX * density * currentPreview.scale
                        ).toFloat()
                    if (radiusPx.isFinite() && radiusPx > 1f) {
                        val cappedRadius = radiusPx.coerceAtMost(kotlin.math.max(size.width, size.height) * 1.5f)
                        drawCircle(colorScheme.primary.copy(alpha = 0.10f), cappedRadius, center)
                        drawCircle(
                            colorScheme.primary.copy(alpha = 0.28f),
                            cappedRadius,
                            center,
                            style = Stroke(width = 1.5.dp.toPx()),
                        )
                    }
                }
                drawCircle(Color.White, 15.dp.toPx(), center)
                drawCircle(colorScheme.primary, 15.dp.toPx(), center, style = Stroke(width = 2.dp.toPx()))
                val carWidth = 9.dp.toPx()
                val carHeight = 16.dp.toPx()
                drawRoundRect(
                    color = colorScheme.tertiary,
                    topLeft = Offset(center.x - carWidth / 2f, center.y - carHeight / 2f),
                    size = Size(carWidth, carHeight),
                    cornerRadius = CornerRadius(3.dp.toPx()),
                )
                val glassWidth = 5.5.dp.toPx()
                val glassHeight = 4.dp.toPx()
                drawRoundRect(
                    color = Color.White,
                    topLeft = Offset(center.x - glassWidth / 2f, center.y - glassHeight / 2f - 1.dp.toPx()),
                    size = Size(glassWidth, glassHeight),
                    cornerRadius = CornerRadius(1.5.dp.toPx()),
                )
            }

            val driverPosition = currentPlan.driver?.let(::toScreen)
            if (currentPlan.route.size >= 2 && routeStyle == MapRouteStyle.PICKUP) {
                val carCenter = driverPosition ?: routePoints.first()
                drawDriverMarker(carCenter, driverAccuracyMeters, liveLocation = currentPlan.driver != null)
                drawPickupMarker(routePoints.last())
            } else if (currentPlan.route.size >= 2) {
                drawPickupMarker(routePoints.first())
                drawDestinationMarker(routePoints.last())
                currentPlan.stops.forEachIndexed { index, point ->
                    drawStopMarker(toScreen(point), index)
                }
                driverPosition?.let { drawDriverMarker(it, driverAccuracyMeters, liveLocation = true) }
            } else {
                driverPosition?.let { drawDriverMarker(it, driverAccuracyMeters, liveLocation = true) }
            }
        }

        val statusText = when {
            plan == null -> unavailableLabel.takeIf(String::isNotBlank)
            mapLoading && backgroundMap == null -> loadingLabel
            mapFailed && backgroundMap == null -> failedLabel
            else -> readyLabel
        }
        if (!statusText.isNullOrBlank()) {
            Surface(
                modifier = Modifier.padding(10.dp),
                color = colorScheme.surface.copy(alpha = 0.88f),
                contentColor = colorScheme.onSurface,
                shape = RoundedCornerShape(12.dp),
                shadowElevation = 0.dp,
            ) {
                Text(
                    text = statusText,
                    modifier = Modifier.padding(horizontal = 11.dp, vertical = 7.dp),
                    style = MaterialTheme.typography.labelMedium,
                )
            }
        }

        if (showControls && plan != null) {
            fun fitRoute() {
                manualCamera = null
                followDriver = false
                preview = MapGestureTransform()
            }
            fun centerOnDriver() {
                val driver = driverPoint ?: return
                val zoom = max(targetCamera.zoom, followZoom).coerceAtMost(MAX_MAP_ZOOM)
                manualCamera = clampMapCamera(MapCamera(zoom, driver.x, driver.y))
                followDriver = true
                preview = MapGestureTransform()
            }
            val fitButton: @Composable () -> Unit = {
                if (showFitControl) {
                    MapControlButton(
                        label = translate(language, "Fit", "Ajustar"),
                        description = translate(language, "Fit route", "Ajustar ruta"),
                        enabled = manualCamera != null || followDriver,
                        onClick = { fitRoute() },
                    )
                }
            }
            val centerButton: @Composable () -> Unit = {
                if (showCenterControl && driverPoint != null) {
                    MapControlButton(
                        label = translate(language, "Center", "Centrar"),
                        description = translate(language, "Center on driver", "Centrar en el conductor"),
                        enabled = true,
                        onClick = { centerOnDriver() },
                    )
                }
            }
            val hasFit = showFitControl
            val hasCenter = showCenterControl && driverPoint != null
            if (hasFit || hasCenter) {
                Column(
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(10.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp),
                    horizontalAlignment = Alignment.End,
                ) {
                    if (compactControls) {
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            fitButton()
                            centerButton()
                        }
                    } else {
                        fitButton()
                        centerButton()
                    }
                }
            }
        }

        overlay?.invoke(this)

        if (backgroundMap != null) {
            Surface(
                modifier = Modifier.align(Alignment.BottomEnd).padding(8.dp),
                color = colorScheme.surface.copy(alpha = 0.9f),
                shape = RoundedCornerShape(8.dp),
                shadowElevation = 0.dp,
            ) {
                Text(
                    translate(language, "Map data © Google", "Datos del mapa © Google"),
                    modifier = Modifier.padding(horizontal = 7.dp, vertical = 4.dp),
                    style = MaterialTheme.typography.labelMedium,
                    color = colorScheme.onSurface,
                )
            }
        }
    }
}

@Composable
internal fun MapLocateButton(
    busy: Boolean,
    active: Boolean,
    description: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val colorScheme = MaterialTheme.colorScheme
    Surface(
        onClick = onClick,
        enabled = !busy,
        modifier = modifier
            .size(48.dp)
            .semantics {
                contentDescription = description
                role = Role.Button
            },
        shape = CircleShape,
        color = colorScheme.surface,
        contentColor = if (active) colorScheme.primary else colorScheme.onSurface,
        border = BorderStroke(1.dp, colorScheme.outlineVariant),
        tonalElevation = 0.dp,
        shadowElevation = 2.dp,
    ) {
        Box(contentAlignment = Alignment.Center) {
            if (busy) {
                CircularProgressIndicator(
                    modifier = Modifier.size(20.dp),
                    strokeWidth = 2.dp,
                    color = colorScheme.primary,
                )
            } else {
                val tint = if (active) colorScheme.primary else colorScheme.onSurface
                Canvas(modifier = Modifier.size(24.dp).clearAndSetSemantics {}) {
                    val centerPoint = center
                    val shortestSide = size.minDimension
                    val ringRadius = shortestSide * 0.25f
                    val stroke = 2.dp.toPx()
                    drawCircle(tint, radius = ringRadius, center = centerPoint, style = Stroke(stroke))
                    drawCircle(tint, radius = ringRadius * 0.32f, center = centerPoint)
                    val tickInner = ringRadius + shortestSide * 0.07f
                    val tickOuter = shortestSide * 0.46f
                    drawLine(tint, Offset(centerPoint.x, centerPoint.y - tickInner), Offset(centerPoint.x, centerPoint.y - tickOuter), strokeWidth = stroke, cap = StrokeCap.Round)
                    drawLine(tint, Offset(centerPoint.x, centerPoint.y + tickInner), Offset(centerPoint.x, centerPoint.y + tickOuter), strokeWidth = stroke, cap = StrokeCap.Round)
                    drawLine(tint, Offset(centerPoint.x - tickInner, centerPoint.y), Offset(centerPoint.x - tickOuter, centerPoint.y), strokeWidth = stroke, cap = StrokeCap.Round)
                    drawLine(tint, Offset(centerPoint.x + tickInner, centerPoint.y), Offset(centerPoint.x + tickOuter, centerPoint.y), strokeWidth = stroke, cap = StrokeCap.Round)
                }
            }
        }
    }
}

@Composable
private fun MapControlButton(
    label: String,
    description: String,
    enabled: Boolean,
    onClick: () -> Unit,
) {
    Surface(
        onClick = onClick,
        enabled = enabled,
        modifier = Modifier
            .height(48.dp)
            .widthIn(min = 48.dp)
            .semantics {
                contentDescription = description
                role = Role.Button
            },
        shape = RoundedCornerShape(10.dp),
        color = MaterialTheme.colorScheme.surface,
        contentColor = MaterialTheme.colorScheme.primary,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
        tonalElevation = 0.dp,
        shadowElevation = 0.dp,
    ) {
        Box(modifier = Modifier.padding(horizontal = 10.dp), contentAlignment = Alignment.Center) {
            Text(label, style = MaterialTheme.typography.labelLarge, modifier = Modifier.clearAndSetSemantics {})
        }
    }
}

@Composable
internal fun RoutePreview(
    geometry: RouteGeometry,
    mapDescription: String,
    modifier: Modifier = Modifier,
    heightDp: Int = 112,
) {
    val language = LocalAppLanguage.current
    val colorScheme = MaterialTheme.colorScheme
    val route = remember(geometry) { makePreviewRoute(geometry) }
    Box(
        modifier = modifier
            .fillMaxWidth()
            .height(heightDp.dp)
            .clip(RoundedCornerShape(16.dp))
            .semantics { contentDescription = mapDescription },
    ) {
        Canvas(Modifier.fillMaxSize()) {
            drawRect(colorScheme.surfaceVariant)
            val points = route ?: return@Canvas
            val minX = points.minOf(ProjectedPoint::x)
            val maxX = points.maxOf(ProjectedPoint::x)
            val minY = points.minOf(ProjectedPoint::y)
            val maxY = points.maxOf(ProjectedPoint::y)
            val spanX = (maxX - minX).coerceAtLeast(0.00002)
            val spanY = (maxY - minY).coerceAtLeast(0.00002)
            val inset = 20.dp.toPx()
            val availableWidth = (size.width - inset * 2).coerceAtLeast(1f)
            val availableHeight = (size.height - inset * 2).coerceAtLeast(1f)
            val scale = min(availableWidth / spanX.toFloat(), availableHeight / spanY.toFloat())
            val renderedWidth = spanX.toFloat() * scale
            val renderedHeight = spanY.toFloat() * scale
            val offsetX = (size.width - renderedWidth) / 2f
            val offsetY = (size.height - renderedHeight) / 2f
            val path = Path()
            points.forEachIndexed { index, point ->
                val position = Offset(
                    x = offsetX + (point.x - minX).toFloat() * scale,
                    y = offsetY + (point.y - minY).toFloat() * scale,
                )
                if (index == 0) path.moveTo(position.x, position.y) else path.lineTo(position.x, position.y)
            }
            drawPath(
                path,
                colorScheme.surface,
                style = Stroke(width = 10.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round),
            )
            drawPath(
                path,
                colorScheme.primary,
                style = Stroke(width = 6.dp.toPx(), cap = StrokeCap.Round, join = StrokeJoin.Round),
            )
            fun toPreviewOffset(point: ProjectedPoint) = Offset(
                x = offsetX + (point.x - minX).toFloat() * scale,
                y = offsetY + (point.y - minY).toFloat() * scale,
            )
            val start = toPreviewOffset(points.first())
            val end = toPreviewOffset(points.last())
            drawCircle(colorScheme.surface, 9.dp.toPx(), start)
            drawCircle(colorScheme.tertiary, 6.dp.toPx(), start)
            val destinationSize = 18.dp.toPx()
            val destinationInset = destinationSize / 2f
            drawRoundRect(
                color = colorScheme.surface,
                topLeft = Offset(end.x - destinationInset, end.y - destinationInset),
                size = Size(destinationSize, destinationSize),
                cornerRadius = CornerRadius(4.dp.toPx()),
            )
            val destinationInnerSize = 12.dp.toPx()
            val destinationInnerInset = destinationInnerSize / 2f
            drawRoundRect(
                color = colorScheme.primary,
                topLeft = Offset(end.x - destinationInnerInset, end.y - destinationInnerInset),
                size = Size(destinationInnerSize, destinationInnerSize),
                cornerRadius = CornerRadius(2.dp.toPx()),
            )
        }
        if (route == null) {
            Surface(
                modifier = Modifier.align(Alignment.Center),
                color = colorScheme.surface.copy(alpha = 0.92f),
                shape = RoundedCornerShape(10.dp),
            ) {
                Text(
                    translate(language, "Route preview unavailable", "Vista previa de ruta no disponible"),
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                    style = MaterialTheme.typography.labelMedium,
                )
            }
        }
    }
}

private fun makePreviewRoute(geometry: RouteGeometry): List<ProjectedPoint>? {
    if (geometry.points.size !in 2..10_000) return null
    val points = geometry.points.map { projectMapPoint(it.longitude, it.latitude) ?: return null }.toMutableList()
    for (index in 1 until points.size) {
        val current = points[index]
        val previous = points[index - 1]
        val delta = current.x - previous.x
        points[index] = current.copy(x = when {
            delta > 0.5 -> current.x - 1.0
            delta < -0.5 -> current.x + 1.0
            else -> current.x
        })
    }
    return points
}

private fun buildMapScene(
    geometry: RouteGeometry,
    stops: List<RouteStop>,
    driverLocation: MapLocation?,
): MapScene? {
    if (geometry.points.size !in 2..10_000) return null
    val projectedRoute = geometry.points.map { point ->
        projectMapPoint(point.longitude, point.latitude) ?: return null
    }.toMutableList()
    for (index in 1 until projectedRoute.size) {
        val current = projectedRoute[index]
        val previous = projectedRoute[index - 1]
        val delta = current.x - previous.x
        projectedRoute[index] = current.copy(x = when {
            delta > 0.5 -> current.x - 1.0
            delta < -0.5 -> current.x + 1.0
            else -> current.x
        })
    }
    val routeCenterX = projectedRoute.map(ProjectedPoint::x).average()
    fun wrapX(point: ProjectedPoint): ProjectedPoint {
        var x = point.x
        while (x - routeCenterX > 0.5) x -= 1.0
        while (x - routeCenterX < -0.5) x += 1.0
        return point.copy(x = x)
    }
    val projectedStops = stops.mapNotNull { stop ->
        projectMapPoint(stop.longitude, stop.latitude)?.let(::wrapX)
    }
    val projectedDriver = driverLocation?.let { location ->
        projectMapPoint(location.longitude, location.latitude)?.let(::wrapX)
    }
    return MapScene(projectedRoute, projectedStops, projectedDriver)
}

internal fun fitMapCamera(
    points: List<ProjectedPoint>,
    widthDp: Double,
    heightDp: Double,
): MapCamera? {
    if (points.isEmpty() || widthDp <= 0 || heightDp <= 0) return null
    if (points.any { !it.x.isFinite() || !it.y.isFinite() }) return null
    val minX = points.minOf(ProjectedPoint::x)
    val maxX = points.maxOf(ProjectedPoint::x)
    val minY = points.minOf(ProjectedPoint::y)
    val maxY = points.maxOf(ProjectedPoint::y)
    val spanX = max(maxX - minX, 0.00002)
    val spanY = max(maxY - minY, 0.00002)
    val padding = min(36.0, min(widthDp, heightDp) * 0.12).coerceAtLeast(18.0)
    val availableWidth = (widthDp - padding * 2).coerceAtLeast(64.0)
    val availableHeight = (heightDp - padding * 2).coerceAtLeast(64.0)
    val request = staticRequestSize(widthDp, heightDp)
    val renderScaleX = widthDp / request.first
    val renderScaleY = heightDp / request.second
    val fitScale = min(
        availableWidth / (spanX * TILE_SIZE_DP * renderScaleX),
        availableHeight / (spanY * TILE_SIZE_DP * renderScaleY),
    )
    val zoom = floor(ln(max(1.0, fitScale)) / ln(2.0)).toInt().coerceIn(MIN_MAP_ZOOM, MAX_MAP_ZOOM)
    return clampMapCamera(MapCamera(zoom, (minX + maxX) / 2, (minY + maxY) / 2))
}

internal fun clampMapCamera(camera: MapCamera): MapCamera {
    var centerX = camera.centerX
    if (!centerX.isFinite()) centerX = 0.5
    centerX -= floor(centerX)
    val minY = mapProjectY(MAX_CENTER_LATITUDE)
    val maxY = mapProjectY(-MAX_CENTER_LATITUDE)
    val centerY = if (camera.centerY.isFinite()) camera.centerY.coerceIn(minY, maxY) else (minY + maxY) / 2
    return MapCamera(
        zoom = camera.zoom.coerceIn(MIN_MAP_ZOOM, MAX_MAP_ZOOM),
        centerX = centerX,
        centerY = centerY,
    )
}

internal fun composeMapGestureTransform(
    current: MapGestureTransform,
    centroidPx: Offset,
    panPx: Offset,
    zoomChange: Float,
): MapGestureTransform {
    if (!zoomChange.isFinite() || zoomChange <= 0f) return current
    return MapGestureTransform(
        scale = current.scale * zoomChange,
        translateX = centroidPx.x * (1f - zoomChange) + zoomChange * current.translateX + panPx.x,
        translateY = centroidPx.y * (1f - zoomChange) + zoomChange * current.translateY + panPx.y,
    )
}

internal fun cameraAfterGesture(
    camera: MapCamera,
    widthDp: Double,
    heightDp: Double,
    transform: MapGestureTransform,
    density: Float,
    zoomOutSteps: Int = 0,
): MapCamera {
    if (widthDp <= 0 || heightDp <= 0 || density <= 0f) return camera
    if (!transform.scale.isFinite() || transform.scale <= 0f) return camera
    if (!transform.translateX.isFinite() || !transform.translateY.isFinite()) return camera
    val request = staticRequestSize(widthDp, heightDp)
    val worldScaleX = zoomWorldScale(camera.zoom, widthDp, request.first)
    val worldScaleY = zoomWorldScale(camera.zoom, heightDp, request.second)
    val leftWorld = camera.centerX * worldScaleX - widthDp / 2
    val topWorld = camera.centerY * worldScaleY - heightDp / 2
    val centerXPx = widthDp * density / 2.0
    val centerYPx = heightDp * density / 2.0
    val contentXDp = (centerXPx - transform.translateX) / transform.scale / density
    val contentYDp = (centerYPx - transform.translateY) / transform.scale / density
    val worldX = (leftWorld + contentXDp) / worldScaleX
    val worldY = (topWorld + contentYDp) / worldScaleY
    val zoom = (camera.zoom + zoomDeltaAfterGesture(transform.scale, zoomOutSteps))
        .coerceIn(MIN_MAP_ZOOM, MAX_MAP_ZOOM)
    return clampMapCamera(MapCamera(zoom, worldX, worldY))
}

internal fun cameraZoomedAround(
    camera: MapCamera,
    zoomDelta: Int,
    anchorXDp: Double,
    anchorYDp: Double,
    widthDp: Double,
    heightDp: Double,
): MapCamera {
    if (widthDp <= 0 || heightDp <= 0 || !anchorXDp.isFinite() || !anchorYDp.isFinite()) return camera
    val targetZoom = (camera.zoom + zoomDelta).coerceIn(MIN_MAP_ZOOM, MAX_MAP_ZOOM)
    if (targetZoom == camera.zoom) return camera
    val request = staticRequestSize(widthDp, heightDp)
    val oldScaleX = zoomWorldScale(camera.zoom, widthDp, request.first)
    val oldScaleY = zoomWorldScale(camera.zoom, heightDp, request.second)
    val anchorWorldX = (camera.centerX * oldScaleX - widthDp / 2 + anchorXDp) / oldScaleX
    val anchorWorldY = (camera.centerY * oldScaleY - heightDp / 2 + anchorYDp) / oldScaleY
    val newScaleX = zoomWorldScale(targetZoom, widthDp, request.first)
    val newScaleY = zoomWorldScale(targetZoom, heightDp, request.second)
    val centerX = anchorWorldX + (widthDp / 2 - anchorXDp) / newScaleX
    val centerY = anchorWorldY + (heightDp / 2 - anchorYDp) / newScaleY
    return clampMapCamera(MapCamera(targetZoom, centerX, centerY))
}

internal fun staticMapViewport(camera: MapCamera, widthDp: Double, heightDp: Double): String? {
    if (widthDp <= 0 || heightDp <= 0) return null
    val request = staticRequestSize(widthDp, heightDp)
    val latitude = Math.toDegrees(atan(sinh(PI * (1 - 2 * camera.centerY))))
    val longitude = camera.centerX * 360 - 180
    return "lat=${"%.6f".format(Locale.US, latitude)}&lng=${"%.6f".format(Locale.US, longitude)}" +
        "&zoom=${camera.zoom}&width=${request.first}&height=${request.second}"
}

internal fun projectMapPoint(longitude: Double, latitude: Double): ProjectedPoint? {
    if (!longitude.isFinite() || !latitude.isFinite() || longitude !in -180.0..180.0 || latitude !in -90.0..90.0) return null
    return ProjectedPoint(
        x = (longitude + 180.0) / 360.0,
        y = mapProjectY(latitude),
    )
}

private fun mapProjectY(latitude: Double): Double {
    val safeLatitude = latitude.coerceIn(-MAX_MERCATOR_LATITUDE, MAX_MERCATOR_LATITUDE)
    val latitudeRadians = safeLatitude * PI / 180.0
    return (1.0 - asinh(tan(latitudeRadians)) / PI) / 2.0
}

private fun staticRequestSize(widthDp: Double, heightDp: Double): Pair<Int, Int> {
    val longest = max(widthDp, heightDp).coerceAtLeast(1.0)
    val scale = min(1.0, MAX_STATIC_MAP_SIZE / longest)
    return Pair(
        (widthDp * scale).roundToInt().coerceIn(1, MAX_STATIC_MAP_SIZE),
        (heightDp * scale).roundToInt().coerceIn(1, MAX_STATIC_MAP_SIZE),
    )
}

private fun zoomWorldScale(zoom: Int, viewportDp: Double, requestSize: Int): Double =
    (1 shl zoom) * TILE_SIZE_DP * (viewportDp / requestSize)

private object StaticMapImageCache {
    private val entries = object : LinkedHashMap<String, ImageBitmap>(MAP_IMAGE_CACHE_ENTRIES + 1, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, ImageBitmap>?): Boolean {
            if (size > MAP_IMAGE_CACHE_ENTRIES) return true
            var totalBytes = 0L
            for (image in values) {
                totalBytes += image.width.toLong() * image.height.toLong() * 4L
            }
            return totalBytes > MAP_IMAGE_CACHE_MAX_BYTES
        }
    }

    @Synchronized
    fun get(key: String): ImageBitmap? = entries[key]

    @Synchronized
    fun put(key: String, image: ImageBitmap) {
        entries[key] = image
    }
}

private fun makeStaticMapPlan(
    scene: MapScene,
    camera: MapCamera,
    widthDp: Double,
    heightDp: Double,
): StaticMapPlan? {
    if (widthDp <= 0 || heightDp <= 0) return null
    val request = staticRequestSize(widthDp, heightDp)
    val worldScaleX = zoomWorldScale(camera.zoom, widthDp, request.first)
    val worldScaleY = zoomWorldScale(camera.zoom, heightDp, request.second)
    return StaticMapPlan(
        widthDp = widthDp,
        heightDp = heightDp,
        leftWorld = camera.centerX * worldScaleX - widthDp / 2,
        topWorld = camera.centerY * worldScaleY - heightDp / 2,
        worldScaleX = worldScaleX,
        worldScaleY = worldScaleY,
        route = scene.route,
        stops = scene.stops,
        driver = scene.driver,
    )
}
