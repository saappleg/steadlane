package now.steadlane.app.data

import kotlinx.serialization.Serializable

@Serializable
data class WorkerConfig(
    val supabaseUrl: String = "",
    val supabasePublishableKey: String = "",
    val bookingRequestsEnabled: Boolean = false,
    val stripePaymentsEnabled: Boolean = false,
    val rideLifecycleEnabled: Boolean = false,
    val driverTrackingEnabled: Boolean = false,
    val driverEarningsEnabled: Boolean = false,
    val supportTicketsEnabled: Boolean = false,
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
)

data class CustomerDriver(
    val id: String,
    val displayName: String,
    val available: Boolean?,
    val isFavorite: Boolean,
    val favoritePosition: Int?,
)

data class DriverDirectoryProfile(
    val visible: Boolean,
    val displayName: String,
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

data class RateSchedule(
    val currency: String,
    val provisional: Boolean,
    val baseFare: Double,
    val perMile: Double,
    val perMinute: Double,
    val minimumFare: Double,
    val bookingFee: Double,
    val stopFeePerStop: Double?,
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

data class EarningsSummary(
    val currency: String,
    val completedRideCount: Int,
    val grossCompletedFareCents: Long,
    val description: String,
    val provisional: Boolean,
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
)

data class DriverEarnings(
    val summary: EarningsSummary,
    val activity: List<EarningsRow>,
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
