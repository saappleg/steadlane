package now.steadlane.app.ui.components

import android.graphics.BitmapFactory
import android.graphics.Paint
import android.graphics.Typeface
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.IntSize
import androidx.compose.foundation.layout.widthIn
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import now.steadlane.app.AppGraph
import now.steadlane.app.data.MapLocation
import now.steadlane.app.data.RouteGeometry
import now.steadlane.app.data.RoutePoint
import now.steadlane.app.data.RouteStop
import now.steadlane.app.ui.i18n.LocalAppLanguage
import now.steadlane.app.ui.i18n.translate
import kotlin.math.asinh
import kotlin.math.floor
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.tan
import kotlin.math.PI
import kotlin.math.roundToInt

private const val TILE_SIZE_DP = 256.0
private const val MAX_STATIC_MAP_SIZE = 640
private const val MAX_MERCATOR_LATITUDE = 85.05112878

private data class ProjectedPoint(val x: Double, val y: Double)
private data class StaticMapPlan(
    val zoom: Int,
    val widthDp: Double,
    val heightDp: Double,
    val leftWorld: Double,
    val topWorld: Double,
    val worldScaleX: Double,
    val worldScaleY: Double,
    val route: List<ProjectedPoint>,
    val stops: List<ProjectedPoint>,
)

@Composable
internal fun RouteMapPanel(
    graph: AppGraph,
    geometry: RouteGeometry,
    stops: List<RouteStop> = emptyList(),
    driverLocation: MapLocation? = null,
    mapDescription: String,
    modifier: Modifier = Modifier,
    heightDp: Int = 236,
    fillHeight: Boolean = false,
    showControls: Boolean = false,
    compactControls: Boolean = false,
    overlay: (@Composable BoxScope.() -> Unit)? = null,
) {
    val language = LocalAppLanguage.current
    var size by remember { mutableStateOf(IntSize.Zero) }
    var zoomDelta by remember(geometry, stops) { mutableStateOf(0) }
    var centerOnDriver by remember(geometry, stops) { mutableStateOf(false) }
    val displayDensity = LocalDensity.current
    val colorScheme = MaterialTheme.colorScheme
    val widthDp = with(displayDensity) { size.width.toDp().value.toDouble() }
    val heightDpValue = with(displayDensity) { size.height.toDp().value.toDouble() }
    val plan = remember(geometry, stops, driverLocation?.latitude, driverLocation?.longitude, widthDp, heightDpValue, zoomDelta, centerOnDriver) {
        if (widthDp > 0 && heightDpValue > 0) makePlan(geometry, stops, driverLocation, widthDp, heightDpValue, zoomDelta, centerOnDriver) else null
    }
    val viewport = plan?.let {
        val lng = (it.leftWorld + it.widthDp / 2) / it.worldScaleX * 360 - 180
        val lat = Math.toDegrees(kotlin.math.atan(kotlin.math.sinh(Math.PI * (1 - 2 * (it.topWorld + it.heightDp / 2) / it.worldScaleY))))
        val request = staticRequestSize(it.widthDp, it.heightDp)
        "lat=$lat&lng=$lng&zoom=${it.zoom}&width=${request.first}&height=${request.second}"
    }
    var backgroundMap by remember(viewport) { mutableStateOf<androidx.compose.ui.graphics.ImageBitmap?>(null) }
    var mapFailed by remember(viewport) { mutableStateOf(false) }
    var mapLoading by remember(viewport) { mutableStateOf(plan != null) }
    LaunchedEffect(viewport) {
        val requested = viewport ?: return@LaunchedEffect
        mapLoading = true
        mapFailed = false
        try {
            val bytes = graph.api.loadMapImage(requested)
            if (bytes == null) {
                mapFailed = true
                return@LaunchedEffect
            }
            backgroundMap = withContext(Dispatchers.Default) {
                requireNotNull(BitmapFactory.decodeByteArray(bytes, 0, bytes.size)).asImageBitmap()
            }
        } catch (cancelled: kotlinx.coroutines.CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            mapFailed = true
        } finally {
            mapLoading = false
        }
    }

    val containerModifier = if (fillHeight) {
        modifier.fillMaxSize()
    } else {
        modifier.widthIn(max = 640.dp).fillMaxWidth().height(heightDp.dp)
    }
    Box(
        modifier = containerModifier.semantics {
            contentDescription = "$mapDescription " + translate(
                language,
                "Pickup is marked A in a circle, the destination B in a square, stops are numbered, and the driver is shown as a car.",
                "La recogida está marcada con A en un círculo, el destino con B en un cuadrado, las paradas están numeradas y el conductor se muestra como un auto.",
            )
        },
    ) {
        Canvas(
            modifier = Modifier
                .fillMaxSize()
                .onSizeChanged { size = it },
        ) {
            drawRect(colorScheme.surfaceVariant)
            val currentPlan = plan ?: return@Canvas
            backgroundMap?.let { drawImage(image = it, dstSize = IntSize(this.size.width.roundToInt(), this.size.height.roundToInt())) }

            fun toScreen(point: ProjectedPoint): Offset = Offset(
                x = ((point.x * currentPlan.worldScaleX - currentPlan.leftWorld) * displayDensity.density).toFloat(),
                y = ((point.y * currentPlan.worldScaleY - currentPlan.topWorld) * displayDensity.density).toFloat(),
            )

            val routePath = Path()
            currentPlan.route.forEachIndexed { index, point ->
                val position = toScreen(point)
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

            val first = toScreen(currentPlan.route.first())
            val last = toScreen(currentPlan.route.last())
            val onPrimary = colorScheme.onPrimary.toArgb()
            val primary = colorScheme.primary.toArgb()
            // Pickup: A in a circle.
            drawCircle(Color.White, 12.dp.toPx(), first)
            drawCircle(colorScheme.primary, 9.5.dp.toPx(), first)
            drawMarkerLabel("A", first, onPrimary, 10.dp.toPx())
            // Destination: B in a rounded square.
            val destinationSize = 24.dp.toPx()
            val destinationInset = destinationSize / 2f
            drawRoundRect(
                color = Color.White,
                topLeft = Offset(last.x - destinationInset, last.y - destinationInset),
                size = androidx.compose.ui.geometry.Size(destinationSize, destinationSize),
                cornerRadius = androidx.compose.ui.geometry.CornerRadius(6.dp.toPx()),
            )
            val destinationInnerSize = 19.dp.toPx()
            val destinationInnerInset = destinationInnerSize / 2f
            drawRoundRect(
                color = colorScheme.primary,
                topLeft = Offset(last.x - destinationInnerInset, last.y - destinationInnerInset),
                size = androidx.compose.ui.geometry.Size(destinationInnerSize, destinationInnerSize),
                cornerRadius = androidx.compose.ui.geometry.CornerRadius(4.dp.toPx()),
            )
            drawMarkerLabel("B", last, onPrimary, 10.dp.toPx())
            currentPlan.stops.forEachIndexed { index, point ->
                val position = toScreen(point)
                drawCircle(Color.White, 9.5.dp.toPx(), position)
                drawCircle(colorScheme.primary, 9.5.dp.toPx(), position, style = Stroke(width = 2.dp.toPx()))
                drawMarkerLabel("${index + 1}", position, primary, 9.dp.toPx())
            }

            driverLocation?.let { location ->
                project(location.longitude, location.latitude)?.let { position ->
                    var adjustedX = position.x
                    val center = currentPlan.route.map(ProjectedPoint::x).average()
                    while (adjustedX - center > 0.5) adjustedX -= 1.0
                    while (adjustedX - center < -0.5) adjustedX += 1.0
                    val screen = toScreen(ProjectedPoint(adjustedX, position.y))
                    drawCircle(Color.White, 15.dp.toPx(), screen)
                    drawCircle(colorScheme.primary, 15.dp.toPx(), screen, style = Stroke(width = 2.dp.toPx()))
                    val carWidth = 9.dp.toPx()
                    val carHeight = 16.dp.toPx()
                    drawRoundRect(
                        color = colorScheme.tertiary,
                        topLeft = Offset(screen.x - carWidth / 2f, screen.y - carHeight / 2f),
                        size = androidx.compose.ui.geometry.Size(carWidth, carHeight),
                        cornerRadius = androidx.compose.ui.geometry.CornerRadius(3.dp.toPx()),
                    )
                    val glassWidth = 5.5.dp.toPx()
                    val glassHeight = 4.dp.toPx()
                    drawRoundRect(
                        color = Color.White,
                        topLeft = Offset(screen.x - glassWidth / 2f, screen.y - glassHeight / 2f - 1.dp.toPx()),
                        size = androidx.compose.ui.geometry.Size(glassWidth, glassHeight),
                        cornerRadius = androidx.compose.ui.geometry.CornerRadius(1.5.dp.toPx()),
                    )
                }
            }
        }

        Surface(
            modifier = Modifier.padding(10.dp),
            color = colorScheme.surface.copy(alpha = 0.88f),
            contentColor = colorScheme.onSurface,
            shape = RoundedCornerShape(12.dp),
            shadowElevation = 0.dp,
        ) {
            Text(
                text = when {
                    plan == null -> translate(language, "Route unavailable", "Ruta no disponible")
                    mapLoading -> translate(language, "Loading route map…", "Cargando mapa de ruta…")
                    mapFailed -> translate(language, "Map unavailable · route shown", "Mapa no disponible · ruta mostrada")
                    else -> translate(language, "Driving route", "Ruta en auto")
                },
                modifier = Modifier.padding(horizontal = 11.dp, vertical = 7.dp),
                style = MaterialTheme.typography.labelMedium,
            )
        }

        if (showControls && plan != null) {
            Column(
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .padding(10.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp),
                horizontalAlignment = Alignment.End,
            ) {
                if (compactControls) {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        MapControlButton(
                            label = "+",
                            description = translate(language, "Zoom in", "Acercar"),
                            enabled = zoomDelta < 5,
                            onClick = { zoomDelta = (zoomDelta + 1).coerceAtMost(5) },
                        )
                        MapControlButton(
                            label = "−",
                            description = translate(language, "Zoom out", "Alejar"),
                            enabled = zoomDelta > -4,
                            onClick = { zoomDelta = (zoomDelta - 1).coerceAtLeast(-4) },
                        )
                    }
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        MapControlButton(
                            label = translate(language, "Fit", "Ajustar"),
                            description = translate(language, "Fit route", "Ajustar ruta"),
                            enabled = zoomDelta != 0 || centerOnDriver,
                            onClick = {
                                zoomDelta = 0
                                centerOnDriver = false
                            },
                        )
                        if (driverLocation != null) {
                            MapControlButton(
                                label = translate(language, "Center", "Centrar"),
                                description = translate(language, "Center on driver", "Centrar en el conductor"),
                                enabled = true,
                                onClick = {
                                    centerOnDriver = true
                                    if (zoomDelta < 1) zoomDelta = 1
                                },
                            )
                        }
                    }
                } else {
                    MapControlButton(
                        label = "+",
                        description = translate(language, "Zoom in", "Acercar"),
                        enabled = zoomDelta < 5,
                        onClick = { zoomDelta = (zoomDelta + 1).coerceAtMost(5) },
                    )
                    MapControlButton(
                        label = "−",
                        description = translate(language, "Zoom out", "Alejar"),
                        enabled = zoomDelta > -4,
                        onClick = { zoomDelta = (zoomDelta - 1).coerceAtLeast(-4) },
                    )
                    MapControlButton(
                        label = translate(language, "Fit", "Ajustar"),
                        description = translate(language, "Fit route", "Ajustar ruta"),
                        enabled = zoomDelta != 0 || centerOnDriver,
                        onClick = {
                            zoomDelta = 0
                            centerOnDriver = false
                        },
                    )
                    if (driverLocation != null) {
                        MapControlButton(
                            label = translate(language, "Center", "Centrar"),
                            description = translate(language, "Center on driver", "Centrar en el conductor"),
                            enabled = true,
                            onClick = {
                                centerOnDriver = true
                                if (zoomDelta < 1) zoomDelta = 1
                            },
                        )
                    }
                }
            }
        }

        overlay?.invoke(this)

        if (backgroundMap != null) Surface(
            modifier = Modifier.align(androidx.compose.ui.Alignment.BottomEnd).padding(8.dp),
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
                size = androidx.compose.ui.geometry.Size(destinationSize, destinationSize),
                cornerRadius = androidx.compose.ui.geometry.CornerRadius(4.dp.toPx()),
            )
            val destinationInnerSize = 12.dp.toPx()
            val destinationInnerInset = destinationInnerSize / 2f
            drawRoundRect(
                color = colorScheme.primary,
                topLeft = Offset(end.x - destinationInnerInset, end.y - destinationInnerInset),
                size = androidx.compose.ui.geometry.Size(destinationInnerSize, destinationInnerSize),
                cornerRadius = androidx.compose.ui.geometry.CornerRadius(2.dp.toPx()),
            )
        }
        if (route == null) {
            Surface(
                modifier = Modifier.align(androidx.compose.ui.Alignment.Center),
                color = colorScheme.surface.copy(alpha = 0.92f),
                shape = RoundedCornerShape(10.dp),
            ) {
                Text(translate(language, "Route preview unavailable", "Vista previa de ruta no disponible"), modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp), style = MaterialTheme.typography.labelMedium)
            }
        }
    }
}

private fun makePreviewRoute(geometry: RouteGeometry): List<ProjectedPoint>? {
    if (geometry.points.size !in 2..10_000) return null
    val points = geometry.points.map { project(it.longitude, it.latitude) ?: return null }.toMutableList()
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

private fun makePlan(
    geometry: RouteGeometry,
    stops: List<RouteStop>,
    driverLocation: MapLocation?,
    widthDp: Double,
    heightDp: Double,
    zoomDelta: Int,
    centerOnDriver: Boolean,
): StaticMapPlan? {
    if (geometry.points.size !in 2..10_000) return null
    val projectedRoute = geometry.points.map { project(it.longitude, it.latitude) ?: return null }.toMutableList()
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
    val projectedStops = stops.mapNotNull { stop -> project(stop.longitude, stop.latitude) }
        .map { point ->
            var x = point.x
            while (x - routeCenterX > 0.5) x -= 1.0
            while (x - routeCenterX < -0.5) x += 1.0
            point.copy(x = x)
        }
    val projectedDriver = driverLocation?.let { project(it.longitude, it.latitude) }?.let { point ->
        var x = point.x
        while (x - routeCenterX > 0.5) x -= 1.0
        while (x - routeCenterX < -0.5) x += 1.0
        point.copy(x = x)
    }
    val bounds = projectedRoute + projectedStops + listOfNotNull(projectedDriver)
    val minX = bounds.minOf(ProjectedPoint::x)
    val maxX = bounds.maxOf(ProjectedPoint::x)
    val minY = bounds.minOf(ProjectedPoint::y)
    val maxY = bounds.maxOf(ProjectedPoint::y)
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
    val zoom = (floor(ln(max(1.0, fitScale)) / ln(2.0)).toInt() + zoomDelta).coerceIn(2, 20)
    val fitCenterX = (minX + maxX) / 2
    val fitCenterY = (minY + maxY) / 2
    val centerNormX = if (centerOnDriver && projectedDriver != null) projectedDriver.x else fitCenterX
    val centerNormY = if (centerOnDriver && projectedDriver != null) projectedDriver.y else fitCenterY
    val worldScaleX = (1 shl zoom) * TILE_SIZE_DP * renderScaleX
    val worldScaleY = (1 shl zoom) * TILE_SIZE_DP * renderScaleY
    val leftWorld = centerNormX * worldScaleX - widthDp / 2
    val topWorld = centerNormY * worldScaleY - heightDp / 2
    return StaticMapPlan(zoom, widthDp, heightDp, leftWorld, topWorld, worldScaleX, worldScaleY, projectedRoute, projectedStops)
}

private fun staticRequestSize(widthDp: Double, heightDp: Double): Pair<Int, Int> {
    val longest = max(widthDp, heightDp).coerceAtLeast(1.0)
    val scale = min(1.0, MAX_STATIC_MAP_SIZE / longest)
    return Pair(
        (widthDp * scale).roundToInt().coerceIn(1, MAX_STATIC_MAP_SIZE),
        (heightDp * scale).roundToInt().coerceIn(1, MAX_STATIC_MAP_SIZE),
    )
}

private fun project(longitude: Double, latitude: Double): ProjectedPoint? {
    if (!longitude.isFinite() || !latitude.isFinite() || longitude !in -180.0..180.0 || latitude !in -90.0..90.0) return null
    val safeLatitude = latitude.coerceIn(-MAX_MERCATOR_LATITUDE, MAX_MERCATOR_LATITUDE)
    val latitudeRadians = safeLatitude * PI / 180.0
    return ProjectedPoint(
        x = (longitude + 180.0) / 360.0,
        y = (1.0 - asinh(tan(latitudeRadians)) / PI) / 2.0,
    )
}
