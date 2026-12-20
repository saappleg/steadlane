package now.steadlane.app.location

import org.junit.Assert.assertEquals
import org.junit.Test

class NavigationAppsTest {
    @Test
    fun buildsGoogleMapsTurnByTurnUriWithCoords() {
        val uri = NavigationApps.buildUriString(
            NavigationApps.GOOGLE_MAPS_PACKAGE,
            39.1031,
            -84.512,
            "Pickup spot",
        )
        assertEquals("google.navigation:q=39.1031,-84.512&mode=d", uri)
    }

    @Test
    fun buildsWazeUriWithCoordsAndLabelFallback() {
        val withCoords = NavigationApps.buildUriString(
            NavigationApps.WAZE_PACKAGE,
            39.1031,
            -84.512,
            "Downtown",
        )
        assertEquals("waze://?ll=39.1031,-84.512&navigate=yes", withCoords)

        val labelOnly = NavigationApps.buildUriString(
            NavigationApps.WAZE_PACKAGE,
            null,
            null,
            "123 Main St, Cincinnati OH",
        )
        assertEquals("waze://?q=123+Main+St%2C+Cincinnati+OH&navigate=yes", labelOnly)
    }

    @Test
    fun buildsGenericGeoUriForOtherApps() {
        val uri = NavigationApps.buildUriString(
            "net.osmand.plus",
            39.1031,
            -84.512,
            "Airport Gate",
        )
        assertEquals("geo:39.1031,-84.512?q=39.1031,-84.512(Airport+Gate)", uri)
    }
}
