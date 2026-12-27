package now.steadlane.app.ui.components

import android.graphics.BitmapFactory
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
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
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.foundation.layout.widthIn
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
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
private const val MAX_TILES = 16
private const val MAX_MERCATOR_LATITUDE = 85.05112878

private data class ProjectedPoint(val x: Double, val y: Double)
private data class MapTile(val zoom: Int, val x: Int, val y: Int, val leftDp: Double, val topDp: Double)
private data class TilePlan(
    val zoom: Int,
    val widthDp: Double,
    val heightDp: Double,
    val leftWorld: Double,
    val topWorld: Double,
    val tiles: List<MapTile>,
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
    overlay: (@Composable BoxScope.() -> Unit)? = null,
) {
    val language = LocalAppLanguage.current
    var size by remember { mutableStateOf(IntSize.Zero) }
    val displayDensity = LocalDensity.current
    val colorScheme = MaterialTheme.colorScheme
    val widthDp = with(displayDensity) { size.width.toDp().value.toDouble() }
    val heightDpValue = with(displayDensity) { size.height.toDp().value.toDouble() }
    val plan = remember(geometry, stops, driverLocation?.latitude, driverLocation?.longitude, widthDp, heightDpValue) {
        if (widthDp > 0 && heightDpValue > 0) makePlan(geometry, stops, driverLocation, widthDp, heightDpValue) else null
    }
    var tiles by remember { mutableStateOf<Map<Triple<Int, Int, Int>, androidx.compose.ui.graphics.ImageBitmap>>(emptyMap()) }
    var mapFailed by remember(plan) { mutableStateOf(false) }
    var loadedCount by remember(plan) { mutableStateOf(0) }
    var mapLoading by remember(plan) { mutableStateOf(false) }

    val viewport = plan?.let {
        val scale = (1 shl it.zoom) * TILE_SIZE_DP
        val lng = (it.leftWorld + it.widthDp / 2) / scale * 360 - 180
        val lat = Math.toDegrees(kotlin.math.atan(kotlin.math.sinh(Math.PI * (1 - 2 * (it.topWorld + it.heightDp / 2) / scale))))
        "lat=$lat&lng=$lng&zoom=${it.zoom}&width=${it.widthDp.roundToInt()}&height=${it.heightDp.roundToInt()}"
    }
    var backgroundMap by remember(viewport) { mutableStateOf<androidx.compose.ui.graphics.ImageBitmap?>(null) }
    var legacy by remember(viewport) { mutableStateOf(false) }
    LaunchedEffect(viewport) {
        val currentPlan = plan ?: return@LaunchedEffect
        if (viewport == null) return@LaunchedEffect
        mapLoading = true
        try {
            val bytes = graph.api.loadMapImage(viewport)
            if (bytes != null) {
                backgroundMap = withContext(Dispatchers.Default) {
                    requireNotNull(BitmapFactory.decodeByteArray(bytes, 0, bytes.size)).asImageBitmap()
                }
                return@LaunchedEffect
            }
            legacy = true
        } catch (cancelled: kotlinx.coroutines.CancellationException) {
            throw cancelled
        } catch (_: Exception) {
            mapFailed = true
            return@LaunchedEffect
        } finally {
            mapLoading = false
        }
        val missing = currentPlan.tiles.filter { !tiles.containsKey(Triple(it.zoom, it.x, it.y)) }
        if (missing.isEmpty()) {
            loadedCount = currentPlan.tiles.size
            mapFailed = false
            mapLoading = false
            return@LaunchedEffect
        }
        mapFailed = false
        mapLoading = tiles.isEmpty()
        val updated = tiles.toMutableMap()
        coroutineScope {
            val results = missing.map { tile ->
                async(Dispatchers.IO) {
                    runCatching {
                        val bytes = graph.api.loadMapTile(tile.zoom, tile.x, tile.y)
                        BitmapFactory.decodeByteArray(bytes, 0, bytes.size)?.asImageBitmap()
                            ?: throw IllegalStateException("Invalid map tile")
                    }.map { image -> tile to image }
                }
            }.awaitAll()
            results.forEach { result ->
                result.getOrNull()?.let { (tile, image) ->
                    updated[Triple(tile.zoom, tile.x, tile.y)] = image
                }
            }
            // Keep the cache bounded while retaining tiles across smooth live updates.
            tiles = if (updated.size > 64) updated.entries.toList().takeLast(48).associate { it.toPair() } else updated
            loadedCount = currentPlan.tiles.count { tiles.containsKey(Triple(it.zoom, it.x, it.y)) }
            mapFailed = loadedCount == 0 || results.any { it.isFailure }
            mapLoading = false
        }
    }

    Box(
        modifier = modifier
            .widthIn(max = 640.dp)
            .fillMaxWidth()
            .height(heightDp.dp)
            .semantics {
                contentDescription = "$mapDescription " + translate(language, "Pickup is marked with a circle; the destination is marked with a square.", "La recogida está marcada con un círculo; el destino está marcado con un cuadrado.")
            },
    ) {
        Canvas(
            modifier = Modifier
                .fillMaxWidth()
                .height(heightDp.dp)
                .onSizeChanged { size = it },
        ) {
            drawRect(colorScheme.surfaceVariant)
            val currentPlan = plan ?: return@Canvas
            backgroundMap?.let { drawImage(image = it, dstSize = IntSize(this.size.width.roundToInt(), this.size.height.roundToInt())) }
            if (legacy) currentPlan.tiles.forEach { tile ->
                val image = tiles[Triple(tile.zoom, tile.x, tile.y)] ?: return@forEach
                val left = (tile.leftDp * displayDensity.density).roundToInt()
                val top = (tile.topDp * displayDensity.density).roundToInt()
                val tilePx = (TILE_SIZE_DP * displayDensity.density).roundToInt()
                drawImage(
                    image = image,
                    dstOffset = IntOffset(left, top),
                    dstSize = IntSize(tilePx, tilePx),
                )
            }

            val worldPixels = (1 shl currentPlan.zoom) * TILE_SIZE_DP
            fun toScreen(point: ProjectedPoint): Offset = Offset(
                x = ((point.x * worldPixels - currentPlan.leftWorld) * displayDensity.density).toFloat(),
                y = ((point.y * worldPixels - currentPlan.topWorld) * displayDensity.density).toFloat(),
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

            val first = toScreen(currentPlan.route.first())
            val last = toScreen(currentPlan.route.last())
            drawCircle(Color.White, 9.dp.toPx(), first)
            drawCircle(colorScheme.primary, 6.dp.toPx(), first)
            val destinationSize = 18.dp.toPx()
            val destinationInset = destinationSize / 2f
            drawRoundRect(
                color = Color.White,
                topLeft = Offset(last.x - destinationInset, last.y - destinationInset),
                size = androidx.compose.ui.geometry.Size(destinationSize, destinationSize),
                cornerRadius = androidx.compose.ui.geometry.CornerRadius(4.dp.toPx()),
            )
            val destinationInnerSize = 12.dp.toPx()
            val destinationInnerInset = destinationInnerSize / 2f
            drawRoundRect(
                color = colorScheme.primary,
                topLeft = Offset(last.x - destinationInnerInset, last.y - destinationInnerInset),
                size = androidx.compose.ui.geometry.Size(destinationInnerSize, destinationInnerSize),
                cornerRadius = androidx.compose.ui.geometry.CornerRadius(2.dp.toPx()),
            )
            currentPlan.stops.forEachIndexed { index, point ->
                val position = toScreen(point)
                drawCircle(Color.White, 8.dp.toPx(), position)
                drawCircle(colorScheme.primary, 6.dp.toPx(), position)
            }

            driverLocation?.let { location ->
                project(location.longitude, location.latitude)?.let { position ->
                    var adjustedX = position.x
                    val center = currentPlan.route.map(ProjectedPoint::x).average()
                    while (adjustedX - center > 0.5) adjustedX -= 1.0
                    while (adjustedX - center < -0.5) adjustedX += 1.0
                    val screen = toScreen(ProjectedPoint(adjustedX, position.y))
                    drawCircle(Color.White, 11.dp.toPx(), screen)
                    drawCircle(colorScheme.tertiary, 7.dp.toPx(), screen)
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
                    loadedCount == 0 && mapFailed -> translate(language, "Map unavailable · route shown", "Mapa no disponible · ruta mostrada")
                    mapFailed -> translate(language, "Some map tiles unavailable", "Algunos mosaicos del mapa no están disponibles")
                    else -> translate(language, "Driving route", "Ruta en auto")
                },
                modifier = Modifier.padding(horizontal = 11.dp, vertical = 7.dp),
                style = MaterialTheme.typography.labelMedium,
            )
        }

        overlay?.invoke(this)

        if (legacy) Surface(
            modifier = Modifier.align(androidx.compose.ui.Alignment.BottomEnd).padding(8.dp),
            color = colorScheme.surface.copy(alpha = 0.9f),
            shape = RoundedCornerShape(8.dp),
            shadowElevation = 0.dp,
        ) {
            Text(
                "Geoapify · OpenMapTiles · OpenStreetMap contributors",
                modifier = Modifier.padding(horizontal = 7.dp, vertical = 4.dp),
                style = MaterialTheme.typography.labelMedium,
                color = colorScheme.onSurface,
            )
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
): TilePlan? {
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
    val fitScale = min(availableWidth / (spanX * TILE_SIZE_DP), availableHeight / (spanY * TILE_SIZE_DP))
    var zoom = floor(ln(max(1.0, fitScale)) / ln(2.0)).toInt().coerceIn(2, 20)

    fun tileCoordinates(level: Int): List<Triple<Int, Int, Pair<Double, Double>>> {
        val scale = (1 shl level) * TILE_SIZE_DP
        val centerX = ((minX + maxX) / 2) * scale
        val centerY = ((minY + maxY) / 2) * scale
        val leftWorld = centerX - widthDp / 2
        val topWorld = centerY - heightDp / 2
        val firstX = floor(leftWorld / TILE_SIZE_DP).toInt()
        val lastX = floor((centerX + widthDp / 2) / TILE_SIZE_DP).toInt()
        val firstY = floor(topWorld / TILE_SIZE_DP).toInt().coerceAtLeast(0)
        val lastY = floor((centerY + heightDp / 2) / TILE_SIZE_DP).toInt().coerceAtMost((1 shl level) - 1)
        val rows = (firstY..lastY).toList()
        val columns = (firstX..lastX).toList()
        return rows.flatMap { tileY -> columns.map { tileX ->
            Triple(tileX, tileY, Pair(tileX * TILE_SIZE_DP - leftWorld, tileY * TILE_SIZE_DP - topWorld))
        } }
    }

    var coords = tileCoordinates(zoom)
    while (coords.size > MAX_TILES && zoom > 2) {
        zoom -= 1
        coords = tileCoordinates(zoom)
    }
    val scale = (1 shl zoom) * TILE_SIZE_DP
    val centerX = ((minX + maxX) / 2) * scale
    val centerY = ((minY + maxY) / 2) * scale
    val leftWorld = centerX - widthDp / 2
    val topWorld = centerY - heightDp / 2
    val tileCount = 1 shl zoom
    val tiles = coords.take(MAX_TILES).map { (tileX, tileY, offset) ->
        val wrappedX = ((tileX % tileCount) + tileCount) % tileCount
        MapTile(zoom, wrappedX, tileY, offset.first, offset.second)
    }
    return TilePlan(zoom, widthDp, heightDp, leftWorld, topWorld, tiles, projectedRoute, projectedStops)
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
