package now.steadlane.app.ui

import now.steadlane.app.data.Booking
import now.steadlane.app.ui.i18n.AppLanguage
import now.steadlane.app.ui.i18n.currentAppLanguage
import now.steadlane.app.ui.i18n.trNow

internal fun buildRideReceiptText(ride: Booking): String = buildList {
    val spanish = currentAppLanguage == AppLanguage.ES
    add(trNow("Steadlane Ride Receipt", "Recibo de viaje de Steadlane"))
    add(trNow("Ride ID: ${ride.id}", "ID del viaje: ${ride.id}"))
    ride.pickupAt?.let { add(trNow("Date: ${formatRideTime(it)}", "Fecha: ${formatRideTime(it)}")) }
    add(trNow("From: ${ride.pickupLabel}", "Desde: ${ride.pickupLabel}"))
    add(trNow("To: ${ride.destinationLabel}", "Hasta: ${ride.destinationLabel}"))
    add(trNow("Passengers: ${ride.passengerCount}", "Pasajeros: ${ride.passengerCount}"))
    ride.driverName?.takeIf(String::isNotBlank)?.let { add(trNow("Driver: $it", "Conductor: $it")) }
    ride.fareTotalCents?.let {
        add(trNow("Fare total: ${formatMoneyCents(it, ride.currency)}", "Total de tarifa: ${formatMoneyCents(it, ride.currency)}"))
    }
    if (ride.waitSeconds > 0) {
        val waitClock = formatWaitClock(ride.waitSeconds)
        val waitFee = formatMoneyCents(ride.waitFeeCents.toLong(), ride.currency)
        add(trNow("Recorded stop wait: $waitClock ($waitFee)", "Espera registrada: $waitClock ($waitFee)"))
    }
    val paymentStatus = ride.paymentStatus?.let { status -> if (spanish) paymentStatusLabel(status) else status.replace('_', ' ') } ?: trNow("Unavailable", "No disponible")
    add(trNow("Payment status: $paymentStatus", "Estado de pago: $paymentStatus"))
}.joinToString("\n")
