package now.steadlane.app.ui

import now.steadlane.app.data.QUICK_MESSAGE_TEMPLATES
import now.steadlane.app.data.quickMessageCopy
import now.steadlane.app.data.quickMessageSpanishCopy
import now.steadlane.app.ui.i18n.AppLanguage
import org.junit.Assert.assertEquals
import org.junit.Test

class RideI18nTest {
    @Test
    fun quickMessageSenderLabelsFollowTheChosenLanguage() {
        assertEquals("Tú", quickMessageSenderLabel("passenger", "passenger", AppLanguage.ES))
        assertEquals("Conductor", quickMessageSenderLabel("driver", "passenger", AppLanguage.ES))
        assertEquals("Pasajero", quickMessageSenderLabel("passenger", "driver", AppLanguage.ES))
        assertEquals("Rider", quickMessageSenderLabel("passenger", "driver", AppLanguage.EN))
    }

    @Test
    fun quickMessageTemplatesHaveSpanishCopyForEveryAllowedKey() {
        assertEquals(QUICK_MESSAGE_TEMPLATES.map { it.first }, now.steadlane.app.data.QUICK_MESSAGE_TEMPLATES_ES.map { it.first })
        assertEquals("Estoy en el punto de recogida.", quickMessageSpanishCopy("at_pickup"))
        assertEquals("Voy en camino.", quickMessageSpanishCopy("on_my_way"))
        assertEquals("Mensaje rápido", quickMessageSpanishCopy("unknown_key"))
        assertEquals("I'm at the pickup spot.", quickMessageCopy("at_pickup"))
    }
}
