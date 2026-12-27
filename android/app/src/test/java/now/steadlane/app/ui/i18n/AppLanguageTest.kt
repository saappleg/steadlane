package now.steadlane.app.ui.i18n

import org.junit.Assert.assertEquals
import org.junit.Test

class AppLanguageTest {
    @Test
    fun englishIsTheDefaultAndUnknownCodesFallBack() {
        assertEquals(AppLanguage.EN, AppLanguage.fromCode(null))
        assertEquals(AppLanguage.EN, AppLanguage.fromCode(""))
        assertEquals(AppLanguage.EN, AppLanguage.fromCode("fr"))
        assertEquals(AppLanguage.EN, AppLanguage.fromCode("es-MX"))
        assertEquals(AppLanguage.EN, AppLanguage.EN)
        assertEquals("en", AppLanguage.EN.code)
        assertEquals("es", AppLanguage.ES.code)
    }

    @Test
    fun supportedCodesLoadWithSimpleCaseNormalization() {
        assertEquals(AppLanguage.ES, AppLanguage.fromCode("es"))
        assertEquals(AppLanguage.ES, AppLanguage.fromCode(" ES "))
        assertEquals(AppLanguage.EN, AppLanguage.fromCode(" EN "))
    }

    @Test
    fun translateReturnsEnglishByDefaultAndSpanishWhenSelected() {
        assertEquals("Plan a ride", translate(AppLanguage.EN, "Plan a ride", "Planifica un viaje"))
        assertEquals("Planifica un viaje", translate(AppLanguage.ES, "Plan a ride", "Planifica un viaje"))
        assertEquals("", translate(AppLanguage.ES, "", ""))
    }
}
