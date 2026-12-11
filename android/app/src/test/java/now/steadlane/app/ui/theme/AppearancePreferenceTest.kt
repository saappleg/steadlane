package now.steadlane.app.ui.theme

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AppearancePreferenceTest {
    @Test
    fun invalidOrMissingPreferenceDefaultsToDeviceSetting() {
        assertEquals(AppearancePreference.SYSTEM, AppearancePreference.fromStored(null))
        assertEquals(AppearancePreference.SYSTEM, AppearancePreference.fromStored("old-value"))
        AppearancePreference.entries.forEach {
            assertEquals(it, AppearancePreference.fromStored(it.name))
        }
    }

    @Test
    fun deviceThemeIsUsedOnlyInSystemMode() {
        assertFalse(AppearancePreference.SYSTEM.isDark(false))
        assertTrue(AppearancePreference.SYSTEM.isDark(true))
        assertFalse(AppearancePreference.LIGHT.isDark(true))
        assertTrue(AppearancePreference.DARK.isDark(false))
    }

    @Test
    fun motionIsOffIfEitherDeviceOrAppDisablesIt() {
        assertTrue(navigationMotionAllowed(systemAllows = true, reduceMotion = false))
        assertFalse(navigationMotionAllowed(systemAllows = true, reduceMotion = true))
        assertFalse(navigationMotionAllowed(systemAllows = false, reduceMotion = true))
        assertFalse(navigationMotionAllowed(systemAllows = false, reduceMotion = false))
    }
}
