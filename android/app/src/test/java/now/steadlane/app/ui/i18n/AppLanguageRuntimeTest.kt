package now.steadlane.app.ui.i18n

import now.steadlane.app.ui.QuickPickupOption
import now.steadlane.app.ui.formatDistance
import now.steadlane.app.ui.formatEta
import now.steadlane.app.ui.formatRideTime
import now.steadlane.app.ui.moneyFromDollars
import now.steadlane.app.ui.paymentStatusLabel
import now.steadlane.app.ui.statusLabel
import now.steadlane.app.ui.theme.AppearancePreference
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class AppLanguageRuntimeTest {
    @Before
    fun setUp() {
        setRuntimeLanguage(AppLanguage.EN)
    }

    @After
    fun tearDown() {
        setRuntimeLanguage(AppLanguage.EN)
    }

    @Test
    fun runtimeLanguageDefaultsToEnglishAndSwitchesToSpanish() {
        assertEquals(AppLanguage.EN, currentAppLanguage)
        assertEquals("Plan a ride", trNow("Plan a ride", "Planifica un viaje"))

        setRuntimeLanguage(AppLanguage.ES)
        assertEquals(AppLanguage.ES, currentAppLanguage)
        assertEquals("Planifica un viaje", trNow("Plan a ride", "Planifica un viaje"))
        assertEquals("Plan a ride", translate(AppLanguage.EN, "Plan a ride", "Planifica un viaje"))
    }

    @Test
    fun statusLabelsFollowRuntimeLanguage() {
        assertEquals("Driver arrived", statusLabel("arrived"))
        assertEquals("Paid", paymentStatusLabel("paid"))

        setRuntimeLanguage(AppLanguage.ES)
        assertEquals("Conductor llegó", statusLabel("arrived"))
        assertEquals("Conductor en camino", statusLabel("driver_en_route"))
        assertEquals("Viaje en curso", statusLabel("in_progress"))
        assertEquals("Pagado", paymentStatusLabel("paid"))
        assertEquals("Se necesita método de pago", paymentStatusLabel("method_required"))
        assertEquals("Cancelado", statusLabel("cancelled"))
    }

    @Test
    fun distanceEtaMoneyAndTimeFormattingFollowRuntimeLanguage() {
        assertEquals("328 ft away", formatDistance(100.0))
        assertEquals("About 5 min", formatEta(270))
        assertTrue(moneyFromDollars(12.34).contains("12.34"))

        setRuntimeLanguage(AppLanguage.ES)
        assertEquals("328 pies de distancia", formatDistance(100.0))
        assertEquals("Aprox. 5 min", formatEta(270))
        assertEquals("Tiempo estimado no disponible", formatEta(null))
        assertEquals("Distancia no disponible", formatDistance(null))
        assertEquals("No disponible", moneyFromDollars(null))
        assertEquals("Hora no disponible", formatRideTime(null))
        assertNotEquals("Not available", moneyFromDollars(null))
    }

    @Test
    fun themeAndQuickPickupLabelsFollowRuntimeLanguage() {
        assertEquals("Dark", AppearancePreference.DARK.label)
        assertEquals("Soonest", QuickPickupOption.SOONEST.label)

        setRuntimeLanguage(AppLanguage.ES)
        assertEquals("Oscuro", AppearancePreference.DARK.label)
        assertEquals("Usar ajuste del dispositivo", AppearancePreference.SYSTEM.label)
        assertEquals("En 30 min", QuickPickupOption.IN_THIRTY_MINUTES.label)
        assertEquals("En 1 hora", QuickPickupOption.IN_ONE_HOUR.label)
    }
}
