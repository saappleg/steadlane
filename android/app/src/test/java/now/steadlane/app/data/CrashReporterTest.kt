package now.steadlane.app.data

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CrashReporterTest {
    @Test
    fun sanitizesEmailAndLongTokens() {
        val cleaned = CrashReporter.sanitizeCrashMessage(
            "Token abcdefghijklmnopqrstuvwxyz123456 failed for rider@example.com\nsecond line",
        )
        assertFalse(cleaned.contains("rider@example.com"))
        assertFalse(cleaned.contains("abcdefghijklmnopqrstuvwxyz123456"))
        assertTrue(cleaned.contains("[redacted-email]"))
        assertTrue(cleaned.contains("[redacted]"))
        assertFalse(cleaned.contains("\n"))
        assertTrue(cleaned.length <= 140)
        assertEquals("no message", CrashReporter.sanitizeCrashMessage(null))
    }

    @Test
    fun payloadIsValidJsonAndCarriesNoRawMessageDetails() {
        val payload = CrashReporter.crashEventPayload(IllegalStateException("bad \"quote\" for rider@example.com"))
        val event = Json.parseToJsonElement(payload).jsonObject["events"]!!.jsonArray.single().jsonObject
        assertEquals("error", event["type"]!!.jsonPrimitive.content)
        assertEquals("android_crash", event["name"]!!.jsonPrimitive.content)
        assertEquals("android", event["source"]!!.jsonPrimitive.content)
        val message = event["message"]!!.jsonPrimitive.content
        assertTrue(message.startsWith("IllegalStateException: "))
        assertFalse(message.contains("rider@example.com"))
        assertTrue(message.length <= 200)
    }
}
