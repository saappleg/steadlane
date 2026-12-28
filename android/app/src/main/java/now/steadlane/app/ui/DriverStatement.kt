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
            "Take-home pay",
            plainMoney(earnings.summary.takeHomePayCents),
            earnings.summary.currency,
            earnings.summary.takeHomeDescription,
        ),
    )
    rows.add(
        listOf(
            "Gross passenger fares",
            plainMoney(earnings.summary.grossCompletedFareCents),
            earnings.summary.currency,
            "Before booking fees and Stripe fees.",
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
    rows.add(
        listOf(
            "Type", "Date", "Booking ID", "Pickup", "Destination", "Payment status", "Take-home (USD)",
            "Passenger fare (USD)", "Booking fee (USD)", "Stripe fee (USD)", "Stripe fee source", "Currency", "Note",
        ),
    )
    earnings.activity.forEach { row ->
        rows.add(
            listOf(
                "Ride",
                row.completedAt,
                row.bookingId,
                row.pickupLabel,
                row.destinationLabel,
                row.paymentStatus.orEmpty(),
                plainMoney(row.takeHomePayCents),
                plainMoney(row.grossFareCents),
                plainMoney(row.bookingFeeCents),
                plainMoney(row.stripeFeeCents),
                if (row.stripeFeeEstimated) "Estimated" else "Stripe reported",
                row.currency,
                if (row.provisional) "Provisional take-home pay" else "Take-home pay",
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
