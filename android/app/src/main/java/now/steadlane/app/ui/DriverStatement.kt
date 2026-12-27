package now.steadlane.app.ui

import now.steadlane.app.data.DriverEarnings
import java.time.Instant
import java.util.Locale

internal fun csvCell(value: String): String {
    // Prevent spreadsheet formula execution in exported cells.
    val guarded = if (value.isNotEmpty() && value.first() in "=+-@\t\r") "'$value" else value
    return if (guarded.any { it == ',' || it == '"' || it == '\n' || it == '\r' }) {
        "\"" + guarded.replace("\"", "\"\"") + "\""
    } else {
        guarded
    }
}

private fun plainMoney(cents: Long): String = String.format(Locale.US, "%.2f", cents / 100.0)

internal fun buildDriverStatementCsv(earnings: DriverEarnings, generatedAt: Instant = Instant.now()): String {
    val rows = ArrayList<List<String>>()
    rows.add(listOf("Steadlane driver statement"))
    rows.add(listOf("Generated", generatedAt.toString()))
    rows.add(listOf("Completed rides", earnings.summary.completedRideCount.toString()))
    rows.add(
        listOf(
            "Gross completed fares",
            plainMoney(earnings.summary.grossCompletedFareCents),
            earnings.summary.currency,
            "Not net earnings or a payout.",
        ),
    )
    earnings.transferredTips?.let { tips ->
        rows.add(
            listOf(
                "Confirmed tips transferred",
                tips.summary.tipCount.toString(),
                plainMoney(tips.summary.transferredTipCents),
                tips.summary.currency,
                "Sent to your connected payout account. Bank payout timing is separate.",
            ),
        )
    }
    rows.add(emptyList())
    rows.add(listOf("Type", "Date", "Booking ID", "Pickup", "Destination", "Payment status", "Amount", "Currency", "Note"))
    earnings.activity.forEach { row ->
        rows.add(
            listOf(
                "Ride",
                row.completedAt,
                row.bookingId,
                row.pickupLabel,
                row.destinationLabel,
                row.paymentStatus.orEmpty(),
                plainMoney(row.grossFareCents),
                row.currency,
                if (row.provisional) "Provisional gross fare" else "Gross fare",
            ),
        )
    }
    earnings.transferredTips?.activity?.forEach { tip ->
        rows.add(
            listOf(
                "Tip",
                tip.transferredAt,
                tip.bookingId,
                "",
                "",
                "",
                plainMoney(tip.amountCents),
                tip.currency,
                "Confirmed Stripe transfer",
            ),
        )
    }
    return rows.joinToString("\r\n") { row -> row.joinToString(",") { csvCell(it) } }
}
