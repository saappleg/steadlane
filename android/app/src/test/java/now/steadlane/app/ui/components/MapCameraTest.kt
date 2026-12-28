package now.steadlane.app.ui.components

import androidx.compose.ui.geometry.Offset
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MapCameraTest {
    @Test
    fun projectMapPointRejectsInvalidCoordinates() {
        assertNull(projectMapPoint(Double.NaN, 39.1))
        assertNull(projectMapPoint(-84.5, 91.0))
        assertNull(projectMapPoint(181.0, 39.1))
        assertNotNull(projectMapPoint(-84.512, 39.1031))
    }

    @Test
    fun fitMapCameraReturnsNullWithoutPointsOrViewport() {
        assertNull(fitMapCamera(emptyList(), 360.0, 240.0))
        assertNull(fitMapCamera(listOf(ProjectedPoint(0.2, 0.3)), 0.0, 240.0))
        assertNull(fitMapCamera(listOf(ProjectedPoint(0.2, 0.3)), 360.0, -1.0))
    }

    @Test
    fun fitMapCameraCentersRouteAndStaysWithinZoomRange() {
        val start = projectMapPoint(-84.65, 39.20)!!
        val end = projectMapPoint(-84.40, 38.95)!!
        val camera = fitMapCamera(listOf(start, end), 360.0, 240.0)
        assertNotNull(camera)
        camera!!
        assertTrue(camera.zoom in 2..20)
        assertEquals((start.x + end.x) / 2, camera.centerX, 1e-6)
        assertEquals((start.y + end.y) / 2, camera.centerY, 1e-6)
    }

    @Test
    fun clampMapCameraWrapsLongitudeAndClampsZoomAndLatitude() {
        val high = clampMapCamera(MapCamera(zoom = 40, centerX = 1.25, centerY = -5.0))
        assertEquals(20, high.zoom)
        assertEquals(0.25, high.centerX, 1e-9)
        assertTrue(high.centerY in 0.0..1.0)

        val low = clampMapCamera(MapCamera(zoom = 0, centerX = -0.25, centerY = 5.0))
        assertEquals(2, low.zoom)
        assertEquals(0.75, low.centerX, 1e-9)
        assertTrue(low.centerY in 0.0..1.0)
    }

    @Test
    fun composeMapGestureTransformScalesAroundCentroidAndAddsPan() {
        val zoomed = composeMapGestureTransform(
            current = MapGestureTransform(),
            centroidPx = Offset(100f, 50f),
            panPx = Offset(10f, -5f),
            zoomChange = 2f,
        )
        assertEquals(2f, zoomed.scale, 1e-6f)
        assertEquals(-90f, zoomed.translateX, 1e-4f)
        assertEquals(-55f, zoomed.translateY, 1e-4f)
        assertEquals(zoomed, composeMapGestureTransform(zoomed, Offset.Zero, Offset.Zero, 0f))
        assertEquals(zoomed, composeMapGestureTransform(zoomed, Offset.Zero, Offset.Zero, Float.NaN))
    }

    @Test
    fun cameraAfterGesturePansAndZoomsWithoutDriftAtCenter() {
        val camera = MapCamera(zoom = 11, centerX = 0.265, centerY = 0.373)
        val identity = cameraAfterGesture(camera, 360.0, 240.0, MapGestureTransform(), 1f)
        assertEquals(camera, identity)

        val panned = cameraAfterGesture(
            camera,
            widthDp = 360.0,
            heightDp = 240.0,
            transform = MapGestureTransform(translateX = 50f, translateY = 0f),
            density = 1f,
        )
        assertEquals(11, panned.zoom)
        assertTrue(panned.centerX < camera.centerX)
        assertEquals(camera.centerY, panned.centerY, 1e-3)

        val pinch = composeMapGestureTransform(
            current = MapGestureTransform(),
            centroidPx = Offset(180f, 120f),
            panPx = Offset.Zero,
            zoomChange = 2f,
        )
        val zoomed = cameraAfterGesture(camera, 360.0, 240.0, pinch, 1f)
        assertEquals(12, zoomed.zoom)
        assertEquals(camera.centerX, zoomed.centerX, 1e-3)
        assertEquals(camera.centerY, zoomed.centerY, 1e-3)
        assertEquals(camera, cameraAfterGesture(camera, 0.0, 240.0, pinch, 1f))
    }

    @Test
    fun cameraZoomedAroundMovesTowardAnchorAndClampsZoom() {
        val base = MapCamera(zoom = 11, centerX = 0.265, centerY = 0.373)
        val zoomed = cameraZoomedAround(base, zoomDelta = 2, anchorXDp = 0.0, anchorYDp = 0.0, widthDp = 360.0, heightDp = 240.0)
        assertEquals(13, zoomed.zoom)
        assertTrue(zoomed.centerX < base.centerX)
        assertTrue(zoomed.centerY < base.centerY)
        assertEquals(base, cameraZoomedAround(base, zoomDelta = 0, anchorXDp = 10.0, anchorYDp = 10.0, widthDp = 360.0, heightDp = 240.0))
        assertEquals(20, cameraZoomedAround(base, zoomDelta = 50, anchorXDp = 100.0, anchorYDp = 100.0, widthDp = 360.0, heightDp = 240.0).zoom)
        assertEquals(2, cameraZoomedAround(base, zoomDelta = -50, anchorXDp = 100.0, anchorYDp = 100.0, widthDp = 360.0, heightDp = 240.0).zoom)
    }

    @Test
    fun mapPreviewTransformHidesShrinkAndKeepsZoomIn() {
        val zoomOut = MapGestureTransform(scale = 0.7f, translateX = 20f, translateY = 10f)
        assertEquals(MapGestureTransform(), mapPreviewTransform(zoomOut))
        val zoomIn = MapGestureTransform(scale = 1.6f, translateX = -12f, translateY = 8f)
        assertEquals(zoomIn, mapPreviewTransform(zoomIn))
        assertEquals(MapGestureTransform(), mapPreviewTransform(MapGestureTransform(scale = 0f)))
        assertEquals(MapGestureTransform(), mapPreviewTransform(MapGestureTransform(scale = Float.NaN)))
        assertEquals(
            MapGestureTransform(),
            mapPreviewTransform(MapGestureTransform(scale = 2f, translateX = Float.POSITIVE_INFINITY)),
        )
        assertEquals(
            MapGestureTransform(scale = 1f, translateX = 15f, translateY = -7f),
            mapPreviewTransform(MapGestureTransform(scale = 0.98f, translateX = 40f, translateY = -12f), Offset(15f, -7f)),
        )
    }

    @Test
    fun shouldCommitZoomOutStepTriggersAtThreshold() {
        assertTrue(shouldCommitZoomOutStep(MapGestureTransform(scale = 0.84f)))
        assertTrue(shouldCommitZoomOutStep(MapGestureTransform(scale = 0.5f)))
        assertFalse(shouldCommitZoomOutStep(MapGestureTransform(scale = 0.85f)))
        assertFalse(shouldCommitZoomOutStep(MapGestureTransform(scale = 1f)))
        assertFalse(shouldCommitZoomOutStep(MapGestureTransform(scale = 1.5f)))
        assertFalse(shouldCommitZoomOutStep(MapGestureTransform(scale = Float.NaN)))
        assertFalse(shouldCommitZoomOutStep(MapGestureTransform(scale = 0.6f), stepsCommitted = 1))
        assertTrue(shouldCommitZoomOutStep(MapGestureTransform(scale = 0.5f), stepsCommitted = 1))
    }

    @Test
    fun shouldCommitZoomInStepAtDoubleScale() {
        assertFalse(shouldCommitZoomInStep(MapGestureTransform(scale = 1.9f)))
        assertTrue(shouldCommitZoomInStep(MapGestureTransform(scale = 2f)))
        assertTrue(shouldCommitZoomInStep(MapGestureTransform(scale = 2.5f)))
        assertFalse(shouldCommitZoomInStep(MapGestureTransform(scale = Float.NaN)))
    }

    @Test
    fun zoomDeltaForGestureScaleRespondsToSmallPinches() {
        assertEquals(0, zoomDeltaForGestureScale(1f))
        assertEquals(0, zoomDeltaForGestureScale(1.1f))
        assertEquals(1, zoomDeltaForGestureScale(1.2f))
        assertEquals(1, zoomDeltaForGestureScale(1.6f))
        assertEquals(2, zoomDeltaForGestureScale(3.2f))
        assertEquals(0, zoomDeltaForGestureScale(0.9f))
        assertEquals(-1, zoomDeltaForGestureScale(0.8f))
        assertEquals(-2, zoomDeltaForGestureScale(0.24f))
        assertEquals(0, zoomDeltaForGestureScale(0f))
        assertEquals(0, zoomDeltaForGestureScale(Float.NaN))
    }

    @Test
    fun zoomDeltaAfterEarlyZoomOutStepWaitsForNextHalving() {
        assertEquals(0, zoomDeltaAfterGesture(0.9f, zoomOutSteps = 1))
        assertEquals(0, zoomDeltaAfterGesture(0.7f, zoomOutSteps = 1))
        assertEquals(-1, zoomDeltaAfterGesture(0.5f, zoomOutSteps = 1))
        assertEquals(-2, zoomDeltaAfterGesture(0.24f, zoomOutSteps = 1))
        assertEquals(-1, zoomDeltaAfterGesture(0.8f, zoomOutSteps = 0))
        assertEquals(1, zoomDeltaAfterGesture(1.3f, zoomOutSteps = 0))
    }

    @Test
    fun cameraAfterGestureHonorsEarlyZoomOutStepResidual() {
        val camera = MapCamera(zoom = 11, centerX = 0.25, centerY = 0.3)
        val residual = MapGestureTransform(scale = 0.7f)
        assertEquals(10, cameraAfterGesture(camera, 360.0, 240.0, residual, 1f).zoom)
        assertEquals(11, cameraAfterGesture(camera, 360.0, 240.0, residual, 1f, zoomOutSteps = 1).zoom)
        assertEquals(10, cameraAfterGesture(camera, 360.0, 240.0, MapGestureTransform(scale = 0.45f), 1f, zoomOutSteps = 1).zoom)
    }

    @Test
    fun backgroundImageTransformTracksPanAndZoomButNotZoomOut() {
        val camera = MapCamera(zoom = 11, centerX = 0.25, centerY = 0.3)
        assertEquals(MapGestureTransform(), backgroundImageTransform(camera, camera, 360.0, 240.0, 1f))

        val panned = cameraAfterGesture(camera, 360.0, 240.0, MapGestureTransform(translateX = 50f), 1f)
        val panBase = backgroundImageTransform(camera, panned, 360.0, 240.0, 1f)
        assertEquals(1f, panBase.scale, 1e-6f)
        assertEquals(50f, panBase.translateX, 1e-2f)
        assertEquals(0f, panBase.translateY, 1e-2f)

        val pinch = composeMapGestureTransform(MapGestureTransform(), Offset(180f, 120f), Offset.Zero, 2f)
        val zoomed = cameraAfterGesture(camera, 360.0, 240.0, pinch, 1f)
        val zoomBase = backgroundImageTransform(camera, zoomed, 360.0, 240.0, 1f)
        assertEquals(2f, zoomBase.scale, 1e-6f)
        assertEquals(-180f, zoomBase.translateX, 1e-2f)
        assertEquals(-120f, zoomBase.translateY, 1e-2f)

        val zoomedOut = MapCamera(zoom = 10, centerX = camera.centerX, centerY = camera.centerY)
        assertEquals(MapGestureTransform(), backgroundImageTransform(camera, zoomedOut, 360.0, 240.0, 1f))
    }

    @Test
    fun staticMapViewportDescribesCameraAndRejectsEmptyViewport() {
        val cincinnati = projectMapPoint(-84.512, 39.1031)!!
        val viewport = staticMapViewport(MapCamera(zoom = 12, centerX = cincinnati.x, centerY = cincinnati.y), 360.0, 240.0)
        assertNotNull(viewport)
        viewport!!
        assertTrue(viewport.contains("lat=39.10"))
        assertTrue(viewport.contains("lng=-84.51"))
        assertTrue(viewport.contains("zoom=12"))
        assertTrue(viewport.contains("width=360"))
        assertTrue(viewport.contains("height=240"))
        assertNull(staticMapViewport(MapCamera(12, 0.265, 0.373), 0.0, 240.0))
    }
}
