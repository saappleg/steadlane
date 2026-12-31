package now.steadlane.app.data

import kotlinx.serialization.Serializable

@Serializable
data class WorkerConfig(
    val supabaseUrl: String = "",
    val supabasePublishableKey: String = "",
    val bookingRequestsEnabled: Boolean = false,
    val stripeTestMode: Boolean? = null,
    val stripePublishableKey: String? = null,
    val stripePaymentsEnabled: Boolean = false,
    val cashRidesEnabled: Boolean = false,
    val paypalEnabled: Boolean = false,
    val venmoEnabled: Boolean = false,
    val venmoManualEnabled: Boolean = false,
    val venmoRecipient: String? = null,
    val cashAppEnabled: Boolean = false,
    val zelleEnabled: Boolean = false,
    val rideLifecycleEnabled: Boolean = false,
    val driverTrackingEnabled: Boolean = false,
    val driverEarningsEnabled: Boolean = false,
    val supportTicketsEnabled: Boolean = false,
    val driverProfilesEnabled: Boolean = false,
    val driverRouteEstimatesEnabled: Boolean = false,
    val driverFeedbackEnabled: Boolean = false,
    val driverTipsEnabled: Boolean = false,
    val weeklyBookingsEnabled: Boolean = false,
    val supportAssistantEnabled: Boolean = false,
    val rideMessagesEnabled: Boolean = false,
)

data class Profile(
    val id: String,
    val email: String?,
    val role: String,
    val fullName: String?,
    val pricingAdmin: Boolean = false,
)

data class PlaceSuggestion(
    val placeId: String,
    val label: String,
    val latitude: Double,
    val longitude: Double,
)

data class RoutePoint(val longitude: Double, val latitude: Double)

data class RouteStop(
    val placeId: String?,
    val label: String,
    val latitude: Double,
    val longitude: Double,
)

data class RouteGeometry(val points: List<RoutePoint>)

data class Fare(
    val baseFare: Double?,
    val distanceCharge: Double?,
    val durationCharge: Double?,
    val minimumAdjustment: Double?,
    val bookingFee: Double?,
    val stopCharge: Double?,
    val knownSubtotal: Double?,
    val total: Double?,
    val currency: String,
    val provisional: Boolean,
)

data class RouteQuote(
    val id: String?,
    val expiresAt: String?,
    val bookingEligible: Boolean,
    val distanceMiles: Double,
    val durationMinutes: Double,
    val geometry: RouteGeometry,
    val stops: List<RouteStop>,
    val fare: Fare,
)

data class Booking(
    val id: String,
    val pickupLabel: String,
    val destinationLabel: String,
    val pickupAt: String?,
    val passengerCount: Int,
    val status: String,
    val fareTotalCents: Long?,
    val currency: String,
    val paymentMethod: String?,
    val paymentStatus: String?,
    val driverId: String?,
    val routeGeometry: RouteGeometry?,
    val stops: List<RouteStop>,
    val isOwnRequest: Boolean? = null,
    val requestedDriverName: String? = null,
    val driverName: String? = null,
    val dispatchStatus: String? = null,
    val dispatchMessage: String? = null,
    val cancellationReason: String? = null,
    val distanceMiles: Double? = null,
    val durationMinutes: Double? = null,
    val hasRated: Boolean = false,
    val myRatingStars: Int? = null,
    val waitStartedAt: String? = null,
    val waitSeconds: Int = 0,
    val waitRatePerMinute: Double? = null,
    val waitFeeCents: Int = 0,
    val driverOnOtherRideAt: String? = null,
    val pickupDistanceMiles: Double? = null,
    val pickupRatePerMile: Double = 0.25,
    val pickupFeeCents: Int = 0,
    val pickupFeeApprovedAt: String? = null,
    val extraTime: Boolean = false,
    val rideStartedAt: String? = null,
    val pauseSeconds: Int = 0,
    val extraSeconds: Int = 0,
    val extraCents: Int = 0,
    val extraPaidAt: String? = null,
    val extraFailed: Boolean = false,
    val extraRefund: Int = 0,
    val serverClockOffset: Long = 0L,
    val offerBase: DriverOfferPay? = null,
    val boardingPinRequired: Boolean = false,
)

data class AndroidReleaseInfo(
    val tagName: String,
    val versionName: String,
    val downloadUrl: String,
    val releaseUrl: String,
)

data class WaitTimerState(
    val bookingId: String,
    val waitStartedAt: String?,
    val waitSeconds: Int,
    val waitRatePerMinute: Double,
    val waitFeeCents: Int,
)

data class DriverVehicle(
    val make: String,
    val model: String,
    val color: String,
)

data class CustomerDriver(
    val id: String,
    val displayName: String,
    val available: Boolean?,
    val isFavorite: Boolean,
    val favoritePosition: Int?,
    val hometown: String,
    val languages: List<String>,
    val vehicle: DriverVehicle,
    val drivingStory: String,
    val averageRating: Double,
    val ratingCount: Int,
    val hasPhoto: Boolean,
)

data class DriverDirectoryProfile(
    val visible: Boolean,
    val displayName: String,
    val hometown: String,
    val languages: List<String>,
    val vehicle: DriverVehicle,
    val drivingStory: String,
    val licensePlate: String,
    val photoAvailable: Boolean,
    val photoUrl: String? = null,
)

data class DriverPhotoUpload(
    val photoId: String,
    val url: String,
    val contentType: String,
    val headers: Map<String, String>,
    val expiresAt: String,
)

data class DriverOfferLeg(
    val distanceMiles: Double,
    val durationMinutes: Double,
    val payCents: Long,
    val payPerMileCents: Long? = null,
    val payPerHourCents: Long? = null,
)

data class DriverOfferPay(
    val currency: String,
    val fareCents: Long,
    val bookingFeeCents: Long,
    val stripeFeeCents: Long,
    val feesCents: Long,
    val pickupFeeCents: Long,
    val pickupFeeApproved: Boolean,
    val pickup: DriverOfferLeg,
    val trip: DriverOfferLeg,
    val total: DriverOfferLeg,
)

data class DriverRouteEstimate(
    val distanceMeters: Double,
    val durationSeconds: Long,
    val geometry: RouteGeometry?,
    val offer: DriverOfferPay? = null,
)

data class DriverFeedback(
    val bookingId: String,
    val stars: Int,
    val comment: String?,
    val createdAt: String,
    val pickupLabel: String?,
    val destinationLabel: String?,
)

data class DriverFeedbackSummary(
    val feedback: List<DriverFeedback>,
    val nextCursor: String?,
)

data class RideRating(
    val stars: Int,
    val comment: String?,
    val createdAt: String,
)

data class RideTip(
    val id: String?,
    val status: String,
    val amountCents: Int?,
    val currency: String,
)

data class PaymentIntentDetails(
    val paymentIntentId: String,
    val clientSecret: String,
    val publishableKey: String,
    val amountCents: Int,
    val currency: String,
    val testMode: Boolean,
    val tipId: String? = null,
    val savedCardStatus: String? = null,
)

data class SavedCard(
    val id: String,
    val brand: String,
    val last4: String,
    val expMonth: Int,
    val expYear: Int,
    val isDefault: Boolean,
)

data class CardSetupDetails(
    val setupIntentId: String,
    val clientSecret: String,
    val publishableKey: String,
    val testMode: Boolean,
)

data class DirectRidePayment(
    val provider: String,
    val status: String,
    val paymentLink: String?,
    val recipient: String?,
    val amountCents: Int,
    val receiptCode: String? = null,
)

data class SupportAssistantReply(
    val conversationId: String,
    val reply: String,
    val escalated: Boolean,
    val ticketId: String?,
    val emergency: Boolean,
    val alertDeliveryStatus: String,
)

data class SupportConversationMessage(
    val id: String,
    val sender: String,
    val message: String,
    val createdAt: String,
)

data class SupportConversation(
    val id: String,
    val status: String,
    val bookingId: String?,
    val updatedAt: String,
    val escalated: Boolean,
    val messages: List<SupportConversationMessage>,
)

data class AdminSupportConversationSummary(
    val id: String,
    val status: String,
    val bookingId: String?,
    val fullName: String?,
    val email: String?,
    val createdAt: String,
    val updatedAt: String,
    val lastActivityAt: String,
)

data class AdminTipReconciliation(
    val bookingId: String,
    val paymentAttemptId: String,
    val paymentIntentId: String?,
    val transferId: String?,
    val amountCents: Long,
    val status: String,
    val lastError: String?,
    val updatedAt: String,
)

data class AdminAccount(
    val id: String,
    val email: String?,
    val fullName: String?,
    val role: String,
    val emailConfirmedAt: String?,
    val createdAt: String,
)

data class AdminAccountCursor(
    val createdAt: String,
    val id: String,
)

data class AdminAccountsPage(
    val accounts: List<AdminAccount>,
    val nextCursor: AdminAccountCursor?,
)

data class DriverAccessApplicationEvent(
    val status: String,
    val submissionNumber: Int,
    val createdAt: String,
    val checksAttested: Boolean,
    val attestedAt: String?,
)

data class MyDriverAccessApplication(
    val id: String,
    val status: String,
    val submittedAt: String,
    val reviewedAt: String?,
    val submissionCount: Int,
    val checksAttested: Boolean,
    val attestedAt: String?,
    val history: List<DriverAccessApplicationEvent>,
    val historyHasMore: Boolean,
)

data class DriverAccessApplicationCursor(
    val submittedAt: String,
    val id: String,
)

data class AdminDriverAccessApplication(
    val id: String,
    val accountId: String,
    val email: String?,
    val fullName: String?,
    val status: String,
    val submittedAt: String,
    val reviewedAt: String?,
    val emailConfirmedAt: String?,
    val createdAt: String,
    val checksAttested: Boolean,
    val attestedAt: String?,
    val attestedBy: String?,
)

data class AdminDriverAccessApplicationsPage(
    val applications: List<AdminDriverAccessApplication>,
    val nextCursor: DriverAccessApplicationCursor?,
)

data class RateSchedule(
    val currency: String,
    val provisional: Boolean,
    val baseFare: Double,
    val perMile: Double,
    val perMinute: Double,
    val minimumFare: Double,
    val bookingFee: Double,
    val stopFeePerStop: Double?,
    val stopWaitPerMinute: Double = 0.30,
)

data class AvailabilityWindow(
    val dayOfWeek: Int,
    val startTime: String,
    val endTime: String,
)

data class RideLocation(
    val latitude: Double,
    val longitude: Double,
    val recordedAt: String,
)

data class RideActivity(
    val id: String,
    val type: String,
    val status: String,
    val createdAt: String,
    val paymentStatus: String?,
)

data class RideTracking(
    val bookingId: String,
    val status: String,
    val pickupAt: String?,
    val driverName: String?,
    val location: RideLocation?,
    val distanceMeters: Double?,
    val etaSeconds: Long?,
    val etaUpdatedAt: String?,
    val activity: List<RideActivity>,
)

data class BookingSafety(
    val boardingCode: String?,
    val shareUrl: String,
    val shareExpiresAt: String?,
)

data class QuickMessage(
    val id: String,
    val templateKey: String,
    val senderRole: String,
    val createdAt: String,
)

internal val QUICK_MESSAGE_TEMPLATES: List<Pair<String, String>> = listOf(
    "at_pickup" to "I'm at the pickup spot.",
    "coming_out" to "I'm coming out now.",
    "two_minutes" to "I'll be there in 2 minutes.",
    "on_my_way" to "I'm on my way.",
    "rideshare_zone" to "I'm at the rideshare zone.",
    "at_door" to "I'm at the door.",
    "running_late" to "I'm running a little late.",
    "waiting" to "I'm waiting here.",
)

internal val QUICK_MESSAGE_TEMPLATES_ES: List<Pair<String, String>> = listOf(
    "at_pickup" to "Estoy en el punto de recogida.",
    "coming_out" to "Ya estoy saliendo.",
    "two_minutes" to "Llegaré en 2 minutos.",
    "on_my_way" to "Voy en camino.",
    "rideshare_zone" to "Estoy en la zona de pasajeros.",
    "at_door" to "Estoy en la puerta.",
    "running_late" to "Voy un poco tarde.",
    "waiting" to "Estoy esperando aquí.",
)

internal val QUICK_MESSAGE_TEMPLATE_KEYS: Set<String> = QUICK_MESSAGE_TEMPLATES.map { it.first }.toSet()

internal fun isQuickMessageTemplateKey(templateKey: String): Boolean = templateKey in QUICK_MESSAGE_TEMPLATE_KEYS

internal fun isQuickMessageRole(role: String): Boolean = role == "passenger" || role == "driver"

internal fun quickMessageCopy(templateKey: String): String =
    QUICK_MESSAGE_TEMPLATES.firstOrNull { it.first == templateKey }?.second ?: "Quick message"

internal fun quickMessageSpanishCopy(templateKey: String): String =
    QUICK_MESSAGE_TEMPLATES_ES.firstOrNull { it.first == templateKey }?.second ?: "Mensaje rápido"

data class EarningsSummary(
    val currency: String,
    val completedRideCount: Int,
    val grossCompletedFareCents: Long,
    val description: String,
    val provisional: Boolean,
    val takeHomePayCents: Long = grossCompletedFareCents,
    val estimatedStripeFeeCount: Int = 0,
    val takeHomeDescription: String = description,
)

data class EarningsRow(
    val bookingId: String,
    val completedAt: String,
    val grossFareCents: Long,
    val currency: String,
    val pickupLabel: String,
    val destinationLabel: String,
    val paymentStatus: String?,
    val provisional: Boolean,
    val bookingFeeCents: Long = 0,
    val stripeFeeCents: Long = 0,
    val stripeFeeEstimated: Boolean = true,
    val pickupFeeCents: Long = 0,
    val takeHomePayCents: Long = grossFareCents,
)

data class DriverEarnings(
    val summary: EarningsSummary,
    val activity: List<EarningsRow>,
    val transferredTips: TransferredTipEarnings? = null,
)

data class TransferredTipEarnings(
    val summary: TransferredTipSummary,
    val activity: List<TransferredTipRow>,
)

data class TransferredTipSummary(
    val currency: String,
    val tipCount: Int,
    val transferredTipCents: Long,
)

data class TransferredTipRow(
    val bookingId: String,
    val amountCents: Long,
    val currency: String,
    val transferredAt: String,
)

data class SupportTicket(
    val id: String,
    val bookingId: String?,
    val category: String,
    val message: String,
    val status: String,
    val createdAt: String,
)

data class MapLocation(
    val latitude: Double,
    val longitude: Double,
)
