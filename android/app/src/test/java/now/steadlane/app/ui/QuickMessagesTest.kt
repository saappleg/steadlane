package now.steadlane.app.ui

import java.time.Instant
import now.steadlane.app.data.QUICK_MESSAGE_TEMPLATES
import now.steadlane.app.data.QuickMessage
import now.steadlane.app.data.WorkerConfig
import now.steadlane.app.data.isQuickMessageRole
import now.steadlane.app.data.isQuickMessageTemplateKey
import now.steadlane.app.data.quickMessageCopy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class QuickMessagesTest {
    private fun message(
        id: String,
        seconds: Long,
        key: String = "at_pickup",
        role: String = "passenger",
    ): QuickMessage = QuickMessage(
        id = id,
        templateKey = key,
        senderRole = role,
        createdAt = Instant.ofEpochSecond(1_800_000_000L + seconds).toString(),
    )

    @Test
    fun templateListMatchesTheAllowedKeysAndCopy() {
        assertEquals(
            listOf(
                "at_pickup",
                "coming_out",
                "two_minutes",
                "on_my_way",
                "rideshare_zone",
                "at_door",
                "running_late",
                "waiting",
            ),
            QUICK_MESSAGE_TEMPLATES.map { it.first },
        )
        assertEquals("I'm at the pickup spot.", quickMessageCopy("at_pickup"))
        assertEquals("I'm at the rideshare zone.", quickMessageCopy("rideshare_zone"))
        assertEquals("Quick message", quickMessageCopy("unknown_key"))

        assertTrue(isQuickMessageTemplateKey("coming_out"))
        assertFalse(isQuickMessageTemplateKey("free text"))
        assertFalse(isQuickMessageTemplateKey(""))
    }

    @Test
    fun rolesAndSenderLabelsFollowTheViewer() {
        assertTrue(isQuickMessageRole("passenger"))
        assertTrue(isQuickMessageRole("driver"))
        assertFalse(isQuickMessageRole("owner"))

        assertTrue(quickMessageOwn("passenger", "passenger"))
        assertFalse(quickMessageOwn("driver", "passenger"))
        assertTrue(quickMessageOwn("driver", "driver"))

        assertEquals("You", quickMessageSenderLabel("passenger", "passenger"))
        assertEquals("Driver", quickMessageSenderLabel("driver", "passenger"))
        assertEquals("You", quickMessageSenderLabel("driver", "driver"))
        assertEquals("Rider", quickMessageSenderLabel("passenger", "driver"))
    }

    @Test
    fun mergeDeduplicatesSortsAndKeepsTheNewestFifty() {
        val first = message("11111111-1111-4111-8111-111111111111", 20, role = "driver")
        val older = message("22222222-2222-4222-8222-222222222222", 10, key = "coming_out")
        val merged = mergeQuickMessages(listOf(first), listOf(older, first))
        assertEquals(listOf(older.id, first.id), merged.map { it.id })

        val many = (1..60).map { index ->
            message(
                id = "%08d-1111-4111-8111-111111111111".format(index),
                seconds = index.toLong(),
                key = if (index % 2 == 0) "waiting" else "on_my_way",
                role = if (index % 2 == 0) "driver" else "passenger",
            )
        }
        val capped = mergeQuickMessages(emptyList(), many)
        assertEquals(50, capped.size)
        assertEquals(many.last().id, capped.last().id)
        assertEquals(many.drop(10).map { it.id }, capped.map { it.id })
    }

    @Test
    fun rideMessagesAreClosedByDefaultInTheClientConfig() {
        assertFalse(WorkerConfig().rideMessagesEnabled)
    }
}
