package now.steadlane.app.data

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ManualVenmoLinkTest {
    @Test
    fun acceptsOnlyTheNamedRecipientsVenmoProfile() {
        assertTrue(isTrustedManualVenmoLink("https://venmo.com/u/StevenApplegate", "StevenApplegate"))
        assertTrue(isTrustedManualVenmoLink("https://venmo.com/u/stevenapplegate", "StevenApplegate"))
        assertFalse(isTrustedManualVenmoLink("https://venmo.com/u/other", "StevenApplegate"))
        assertFalse(isTrustedManualVenmoLink("https://venmo.com.evil.example/u/StevenApplegate", "StevenApplegate"))
        assertFalse(isTrustedManualVenmoLink("https://venmo.com@evil.example/u/StevenApplegate", "StevenApplegate"))
        assertFalse(isTrustedManualVenmoLink("http://venmo.com/u/StevenApplegate", "StevenApplegate"))
        assertFalse(isTrustedManualVenmoLink("https://venmo.com/u/StevenApplegate?amount=1", "StevenApplegate"))
        assertFalse(isTrustedManualVenmoLink("https://venmo.com/u/StevenApplegate", null))
    }
}
