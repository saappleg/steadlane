package now.steadlane.app.data

import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.auth.auth
import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.request
import io.ktor.client.request.setBody
import io.ktor.client.statement.HttpResponse
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.HttpMethod as KtorMethod
import io.ktor.http.contentType
import io.ktor.http.encodeURLParameter
import io.ktor.http.isSuccess
import io.ktor.http.takeFrom
import kotlinx.serialization.decodeFromString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put
import java.net.URI
import java.time.Instant
import now.steadlane.app.WORKER_ORIGIN

private val apiJson = Json {
    ignoreUnknownKeys = true
    encodeDefaults = true
    explicitNulls = false
}

class SteadlaneApi internal constructor(
    private val http: HttpClient,
    private val supabase: SupabaseClient,
) {
    suspend fun getProfile(): Profile {
        val profile = requiredObject(request("/api/me"), "profile")
        return Profile(
            id = profile.string("id"),
            email = profile.stringOrNull("email"),
            role = profile.string("role"),
            fullName = profile.stringOrNull("fullName", "full_name"),
            pricingAdmin = profile.boolean("pricingAdmin", "pricing_admin"),
        )
    }

    suspend fun listCustomerDrivers(pickupAt: String): List<CustomerDriver> {
        require(runCatching { Instant.parse(pickupAt) }.isSuccess) { "Choose a valid pickup time." }
        return request("/api/customer/drivers?pickupAt=${pickupAt.encodeURLParameter()}")
            .array("drivers")
            .mapNotNull { element ->
                val item = element.objectOrNull() ?: return@mapNotNull null
                val id = item.stringOrNull("id")?.takeIf(::isUuid) ?: return@mapNotNull null
                val displayName = item.stringOrNull("displayName", "display_name")
                    ?.trim()?.takeIf { it.length in 2..120 } ?: return@mapNotNull null
                CustomerDriver(
                    id = id,
                    displayName = displayName,
                    available = item.booleanOrNull("available"),
                    isFavorite = item.boolean("isFavorite", "is_favorite"),
                    favoritePosition = item.intOrNull("favoritePosition", "favorite_position")
                        ?.takeIf { it in 1..20 },
                )
            }
    }

    suspend fun listCustomerFavoriteIds(): List<String> = request("/api/customer/favorites")
        .array("driverIds")
        .mapNotNull { element -> element.jsonPrimitive.contentOrNull?.takeIf(::isUuid) }
        .distinct()
        .take(20)

    suspend fun saveCustomerFavoriteIds(driverIds: List<String>): List<String> {
        require(driverIds.size <= 20) { "Save up to 20 favorite drivers." }
        require(driverIds.distinct().size == driverIds.size) { "Each favorite driver can appear only once." }
        driverIds.forEach(::requireUuid)
        val payload = request(
            "/api/customer/favorites",
            buildJsonObject { put("driverIds", JsonArray(driverIds.map { JsonPrimitive(it) })) },
            Method.PUT,
        )
        return payload.array("driverIds")
            .mapNotNull { element -> element.jsonPrimitive.contentOrNull?.takeIf(::isUuid) }
            .distinct()
            .take(20)
    }

    suspend fun getDriverDirectoryProfile(): DriverDirectoryProfile {
        val profile = requiredObject(request("/api/driver/directory-profile"), "profile")
        return DriverDirectoryProfile(
            visible = profile.boolean("visible"),
            displayName = profile.stringOrNull("displayName", "display_name")?.trim().orEmpty(),
        )
    }

    suspend fun saveDriverDirectoryProfile(visible: Boolean, displayName: String): DriverDirectoryProfile {
        val trimmed = displayName.trim()
        require(!visible || trimmed.length in 2..120) {
            "A public display name must be 2–120 characters when your profile is listed."
        }
        val payload = request(
            "/api/driver/directory-profile",
            buildJsonObject {
                put("visible", visible)
                put("displayName", trimmed)
            },
            Method.PATCH,
        )
        val profile = requiredObject(payload, "profile")
        return DriverDirectoryProfile(
            visible = profile.boolean("visible"),
            displayName = profile.stringOrNull("displayName", "display_name")?.trim().orEmpty(),
        )
    }

    suspend fun getRates(): RateSchedule = rateSchedule(request("/api/rates", authRequired = false))

    suspend fun saveRates(rates: RateSchedule): RateSchedule {
        validateRates(rates)
        val payload = request(
            "/api/admin/rates",
            buildJsonObject {
                put("rates", buildJsonObject {
                    put("baseFare", rates.baseFare)
                    put("perMile", rates.perMile)
                    put("perMinute", rates.perMinute)
                    put("minimumFare", rates.minimumFare)
                    put("bookingFee", rates.bookingFee)
                    put("stopFeePerStop", rates.stopFeePerStop?.let { JsonPrimitive(it) } ?: JsonNull)
                })
            },
            Method.PATCH,
        )
        return rateSchedule(payload)
    }

    suspend fun listAdminAccounts(
        search: String,
        cursor: AdminAccountCursor? = null,
    ): AdminAccountsPage {
        val safeSearch = search.trim()
        require(safeSearch.length <= 120) { "Search text must be 120 characters or fewer." }
        cursor?.let {
            require(runCatching { Instant.parse(it.createdAt) }.isSuccess && isUuid(it.id)) {
                "The account list position is invalid. Search again."
            }
        }
        val query = buildList {
            add("search=${safeSearch.encodeURLParameter()}")
            cursor?.let {
                add("afterCreatedAt=${it.createdAt.encodeURLParameter()}")
                add("afterId=${it.id.encodeURLParameter()}")
            }
        }.joinToString("&")
        val payload = request("/api/admin/accounts?$query")
        val accounts = payload.array("accounts").mapNotNull(::adminAccount)
        val nextCursorValue = payload["nextCursor"]
        val nextCursor = if (nextCursorValue == null || nextCursorValue == JsonNull) {
            null
        } else {
            val item = nextCursorValue.objectOrNull()
                ?: throw IllegalStateException("Steadlane returned an invalid account list position.")
            val createdAt = item.stringOrNull("createdAt")
                ?: throw IllegalStateException("Steadlane returned an invalid account list position.")
            val id = item.stringOrNull("id")?.takeIf(::isUuid)
                ?: throw IllegalStateException("Steadlane returned an invalid account list position.")
            if (runCatching { Instant.parse(createdAt) }.isFailure) {
                throw IllegalStateException("Steadlane returned an invalid account list position.")
            }
            AdminAccountCursor(createdAt, id)
        }
        return AdminAccountsPage(accounts, nextCursor)
    }

    suspend fun updateAdminAccountRole(accountId: String, role: String): AdminAccount {
        require(isUuid(accountId)) { "The account ID is invalid." }
        require(role == "passenger" || role == "driver") { "Choose passenger or driver access." }
        val payload = request(
            "/api/admin/accounts/$accountId/role",
            buildJsonObject { put("role", role) },
            Method.PATCH,
        )
        return adminAccount(payload["account"])
            ?: throw IllegalStateException("Steadlane returned an incomplete account update.")
    }

    suspend fun searchAddresses(query: String): List<PlaceSuggestion> {
        val safeQuery = query.trim()
        require(safeQuery.length in 2..160) { "Enter at least two characters to search." }
        return request("/api/address?q=${safeQuery.encodeURLParameter()}", authRequired = false)
            .array("suggestions")
            .mapNotNull { element ->
                val item = element.objectOrNull() ?: return@mapNotNull null
                val placeId = item.stringOrNull("placeId") ?: return@mapNotNull null
                val label = item.stringOrNull("label") ?: return@mapNotNull null
                val latitude = item.doubleOrNull("lat", "latitude") ?: return@mapNotNull null
                val longitude = item.doubleOrNull("lon", "longitude") ?: return@mapNotNull null
                PlaceSuggestion(placeId, label, latitude, longitude)
            }
    }

    suspend fun createRouteQuote(
        pickup: PlaceSuggestion,
        destination: PlaceSuggestion,
        pickupAt: String,
        passengerCount: Int,
    ): RouteQuote {
        val body = buildJsonObject {
            put("pickup", buildJsonObject { put("placeId", pickup.placeId) })
            put("stops", JsonArray(emptyList()))
            put("destination", buildJsonObject { put("placeId", destination.placeId) })
            put("pickupAt", pickupAt)
            put("passengerCount", passengerCount)
        }
        val quote = requiredObject(request("/api/route-quote", body, authRequired = false), "quote")
        val route = requiredObject(quote, "route")
        val fare = requiredObject(quote, "fare")
        return RouteQuote(
            id = quote.stringOrNull("id"),
            expiresAt = quote.stringOrNull("expiresAt"),
            bookingEligible = quote.boolean("bookingEligible"),
            distanceMiles = route.double("distanceMiles"),
            durationMinutes = route.double("durationMinutes"),
            geometry = routeGeometry(route.obj("geometry")),
            stops = quote.array("stops").mapNotNull(::routeStop),
            fare = Fare(
                baseFare = fare.doubleOrNull("baseFare"),
                distanceCharge = fare.doubleOrNull("distanceCharge"),
                durationCharge = fare.doubleOrNull("durationCharge"),
                minimumAdjustment = fare.doubleOrNull("minimumAdjustment"),
                bookingFee = fare.doubleOrNull("bookingFee"),
                stopCharge = fare.doubleOrNull("stopCharge"),
                knownSubtotal = fare.doubleOrNull("knownSubtotal"),
                total = fare.doubleOrNull("total"),
                currency = quote.stringOrNull("currency") ?: "USD",
                provisional = quote.boolean("provisional"),
            ),
        )
    }

    suspend fun listBookings(): List<Booking> = request("/api/bookings?limit=50")
        .array("bookings")
        .mapNotNull(::booking)

    suspend fun getDriverAvailability(): List<AvailabilityWindow> = request("/api/driver/availability")
        .array("availability")
        .mapNotNull(::availabilityWindow)

    suspend fun saveDriverAvailability(windows: List<AvailabilityWindow>): List<AvailabilityWindow> {
        val body = buildJsonObject {
            put("availability", JsonArray(windows.map { window ->
                buildJsonObject {
                    put("dayOfWeek", window.dayOfWeek)
                    put("startTime", window.startTime)
                    put("endTime", window.endTime)
                }
            }))
        }
        return request("/api/driver/availability", body, Method.PUT)
            .array("availability")
            .mapNotNull(::availabilityWindow)
    }

    suspend fun respondToBooking(bookingId: String, decision: String): Booking {
        requireUuid(bookingId)
        require(decision == "accept" || decision == "decline")
        val payload = request(
            "/api/driver-response",
            buildJsonObject {
                put("bookingId", bookingId)
                put("decision", decision)
            },
        )
        return booking(requiredObject(payload, "booking"))
            ?: throw IllegalStateException("The service returned an incomplete ride request.")
    }

    suspend fun createBooking(
        quoteId: String,
        idempotencyKey: String,
        paymentMethod: String,
        requestedDriverId: String?,
    ): Booking {
        requireUuid(quoteId)
        requireUuid(idempotencyKey)
        require(paymentMethod in PAYMENT_METHODS) { "Choose a supported payment method." }
        requestedDriverId?.let(::requireUuid)
        val payload = request(
            "/api/bookings",
            buildJsonObject {
                put("quoteId", quoteId)
                put("idempotencyKey", idempotencyKey)
                put("paymentMethod", paymentMethod)
                put("requestedDriverId", requestedDriverId?.let { JsonPrimitive(it) } ?: JsonNull)
            },
        )
        return booking(requiredObject(payload, "booking"))
            ?: throw IllegalStateException("The service did not confirm the ride request.")
    }

    suspend fun createCheckoutSession(bookingId: String): String {
        requireUuid(bookingId)
        val payload = request(
            "/api/bookings/$bookingId/checkout-session",
            buildJsonObject { },
        )
        val target = payload.string("url")
        val uri = runCatching { URI(target) }.getOrNull()
        require(
            uri != null && uri.scheme == "https" && uri.host == "checkout.stripe.com" && uri.port in listOf(-1, 443) &&
                uri.userInfo == null && uri.fragment == null,
        ) { "Stripe returned an invalid checkout link." }
        return target
    }

    suspend fun updateLifecycle(bookingId: String, status: String): Booking {
        requireUuid(bookingId)
        require(status in LIFECYCLE_STATUSES)
        val payload = request(
            "/api/bookings/$bookingId/lifecycle",
            buildJsonObject { put("status", status) },
        )
        return booking(requiredObject(payload, "booking"))
            ?: throw IllegalStateException("The service returned an incomplete ride update.")
    }

    suspend fun uploadDriverLocation(
        bookingId: String,
        latitude: Double,
        longitude: Double,
        recordedAt: String,
    ) {
        requireUuid(bookingId)
        require(latitude.isFinite() && latitude in -90.0..90.0)
        require(longitude.isFinite() && longitude in -180.0..180.0)
        request(
            "/api/bookings/$bookingId/location",
            buildJsonObject {
                put("latitude", latitude)
                put("longitude", longitude)
                put("recordedAt", recordedAt)
            },
            Method.PUT,
        )
    }

    suspend fun clearDriverLocation(bookingId: String) {
        requireUuid(bookingId)
        request("/api/bookings/$bookingId/location", method = Method.DELETE)
    }

    suspend fun getTracking(bookingId: String): RideTracking {
        requireUuid(bookingId)
        val tracking = requiredObject(request("/api/bookings/$bookingId/tracking"), "tracking")
        val location = tracking.objOrNull("location")?.let { item ->
            val latitude = item.doubleOrNull("latitude") ?: return@let null
            val longitude = item.doubleOrNull("longitude") ?: return@let null
            val recordedAt = item.stringOrNull("recordedAt") ?: return@let null
            RideLocation(latitude, longitude, recordedAt)
        }
        return RideTracking(
            bookingId = tracking.stringOrNull("bookingId") ?: bookingId,
            status = tracking.string("status"),
            pickupAt = tracking.stringOrNull("pickupAt"),
            driverName = tracking.stringOrNull("driverName"),
            location = location,
            distanceMeters = tracking.doubleOrNull("distanceMeters"),
            etaSeconds = tracking.longOrNull("etaSeconds"),
            etaUpdatedAt = tracking.stringOrNull("etaUpdatedAt"),
            activity = tracking.array("activity").mapNotNull { element ->
                val item = element.objectOrNull() ?: return@mapNotNull null
                val id = item.stringOrNull("id") ?: return@mapNotNull null
                val type = item.stringOrNull("type") ?: return@mapNotNull null
                val status = item.stringOrNull("status") ?: return@mapNotNull null
                val createdAt = item.stringOrNull("createdAt") ?: return@mapNotNull null
                RideActivity(id, type, status, createdAt, item.stringOrNull("paymentStatus"))
            },
        )
    }

    suspend fun getDriverEarnings(): DriverEarnings {
        val payload = request("/api/driver/earnings")
        val summary = requiredObject(payload, "summary")
        return DriverEarnings(
            summary = EarningsSummary(
                currency = summary.stringOrNull("currency") ?: "USD",
                completedRideCount = summary.intOrNull("completedRideCount") ?: 0,
                grossCompletedFareCents = summary.longOrNull("grossCompletedFareCents") ?: 0L,
                description = summary.stringOrNull("description")
                    ?: "Gross completed fares; not take-home pay or a payout.",
                provisional = summary.boolean("provisional"),
            ),
            activity = payload.array("activity").mapNotNull { element ->
                val item = element.objectOrNull() ?: return@mapNotNull null
                val bookingId = item.stringOrNull("bookingId") ?: return@mapNotNull null
                val completedAt = item.stringOrNull("completedAt") ?: return@mapNotNull null
                val amount = item.longOrNull("grossFareCents") ?: return@mapNotNull null
                EarningsRow(
                    bookingId = bookingId,
                    completedAt = completedAt,
                    grossFareCents = amount,
                    currency = item.stringOrNull("currency") ?: "USD",
                    pickupLabel = item.stringOrNull("pickupLabel") ?: "Pickup unavailable",
                    destinationLabel = item.stringOrNull("destinationLabel") ?: "Destination unavailable",
                    paymentStatus = item.stringOrNull("paymentStatus"),
                    provisional = item.boolean("provisional"),
                )
            },
        )
    }

    suspend fun listSupportTickets(bookingId: String? = null): List<SupportTicket> {
        val path = bookingId?.let { id ->
            requireUuid(id)
            "/api/bookings/$id/support"
        } ?: "/api/support"
        return request(path).array("tickets").mapNotNull(::supportTicket)
    }

    suspend fun submitSupportTicket(
        category: String,
        message: String,
        bookingId: String? = null,
    ): SupportTicket {
        require(category in SUPPORT_CATEGORIES)
        val trimmedMessage = message.trim()
        require(trimmedMessage.length in 1..2_000) { "Write a message from 1 to 2,000 characters." }
        val path = bookingId?.let { id ->
            requireUuid(id)
            "/api/bookings/$id/support"
        } ?: "/api/support"
        val payload = request(
            path,
            buildJsonObject {
                put("category", category)
                put("message", trimmedMessage)
            },
        )
        return supportTicket(payload["ticket"])
            ?: throw IllegalStateException("The service did not confirm the support request.")
    }

    suspend fun loadMapTile(zoom: Int, x: Int, y: Int): ByteArray {
        require(zoom in 0..20)
        val tileCount = 1 shl zoom
        require(x in 0 until tileCount && y in 0 until tileCount)
        val response = rawRequest("/api/map/$zoom/$x/$y.png", Method.GET, authRequired = false)
        if (!response.status.isSuccess()) throw IllegalStateException("Map tiles are unavailable.")
        return response.body()
    }

    private suspend fun request(
        path: String,
        body: JsonObject? = null,
        method: Method = if (body == null) Method.GET else Method.POST,
        authRequired: Boolean = true,
    ): JsonObject {
        val response = rawRequest(path, method, body?.toString(), authRequired)
        val text = response.bodyAsText()
        val payload = runCatching { apiJson.parseToJsonElement(text).jsonObject }.getOrNull()
        if (!response.status.isSuccess()) {
            val errorObject = payload?.get("error").objectOrNull()
            val message = errorObject?.stringOrNull("message")
                ?: payload?.stringOrNull("message")
                ?: when (response.status.value) {
                    401 -> "Sign in again to continue."
                    403 -> "You do not have permission to do that."
                    else -> "Steadlane could not complete that request. Try again."
                }
            throw IllegalStateException(message.take(300))
        }
        return payload ?: throw IllegalStateException("Steadlane returned an unreadable response.")
    }

    private suspend fun rawRequest(
        path: String,
        method: Method,
        body: String? = null,
        authRequired: Boolean = true,
    ): HttpResponse {
        val accessToken = supabase.auth.currentAccessTokenOrNull()
        if (authRequired && accessToken.isNullOrBlank()) {
            throw IllegalStateException("Sign in to continue.")
        }
        return http.request {
            url {
                takeFrom("$WORKER_ORIGIN$path")
            }
            this.method = method.ktorMethod
            header(HttpHeaders.Accept, "application/json, image/png")
            header(HttpHeaders.Origin, WORKER_ORIGIN)
            header(HttpHeaders.CacheControl, "no-store")
            if (accessToken != null) {
                header(HttpHeaders.Authorization, "Bearer $accessToken")
            }
            if (body != null) {
                contentType(ContentType.Application.Json)
                setBody(body)
            }
        }
    }

    private fun booking(value: JsonElement?): Booking? {
        val item = value.objectOrNull() ?: return null
        val id = item.stringOrNull("id") ?: return null
        val rawStatus = item.stringOrNull("status") ?: return null
        val geometry = item.objOrNull("route_geometry", "routeGeometry")?.let(::routeGeometryOrNull)
        val stopRows = item.arrayOrEmpty("stops").mapNotNull(::routeStop)
        return Booking(
            id = id,
            pickupLabel = item.stringOrNull("pickup_label", "pickupLabel") ?: "Pickup unavailable",
            destinationLabel = item.stringOrNull("destination_label", "destinationLabel") ?: "Destination unavailable",
            pickupAt = item.stringOrNull("pickup_at", "pickupAt"),
            passengerCount = item.intOrNull("passenger_count", "passengerCount") ?: 1,
            status = if (rawStatus == "accepted") "assigned" else rawStatus,
            fareTotalCents = item.longOrNull("fare_total_cents", "fareTotalCents")
                ?: item.doubleOrNull("fareTotal")?.let { (it * 100).toLong() },
            currency = item.stringOrNull("currency") ?: "USD",
            paymentMethod = item.stringOrNull("payment_method", "paymentMethod"),
            paymentStatus = item.stringOrNull("payment_status", "paymentStatus"),
            driverId = item.stringOrNull("assigned_driver_id", "driver_id", "driverId"),
            routeGeometry = geometry,
            stops = stopRows,
            isOwnRequest = item.booleanOrNull("isOwnRequest", "is_own_request"),
            requestedDriverName = item.stringOrNull("requestedDriverName", "requested_driver_name")
                ?.trim()?.takeIf(String::isNotEmpty),
            driverName = item.stringOrNull("driverName", "driver_name")?.trim()?.takeIf(String::isNotEmpty),
            dispatchStatus = item.stringOrNull("dispatchStatus", "dispatch_status")?.trim()?.takeIf(String::isNotEmpty),
            dispatchMessage = item.stringOrNull("dispatchMessage", "dispatch_message")?.trim()?.takeIf(String::isNotEmpty),
            cancellationReason = item.stringOrNull("cancellationReason", "cancellation_reason")?.trim()?.takeIf(String::isNotEmpty),
        )
    }

    private fun rateSchedule(payload: JsonObject): RateSchedule {
        val item = requiredObject(payload, "rates")
        return RateSchedule(
            currency = payload.stringOrNull("currency") ?: "USD",
            provisional = payload.boolean("provisional"),
            baseFare = item.double("baseFare"),
            perMile = item.double("perMile"),
            perMinute = item.double("perMinute"),
            minimumFare = item.double("minimumFare"),
            bookingFee = item.double("bookingFee"),
            stopFeePerStop = item.doubleOrNull("stopFeePerStop"),
        ).also(::validateRates)
    }

    private fun validateRates(rates: RateSchedule) {
        require(rates.currency == "USD") { "Only USD fare rates are supported." }
        val values = listOf(
            rates.baseFare,
            rates.perMile,
            rates.perMinute,
            rates.minimumFare,
            rates.bookingFee,
        ) + listOfNotNull(rates.stopFeePerStop)
        require(values.all { it.isFinite() && it >= 0.0 }) { "Rates must be finite, non-negative amounts." }
    }

    private fun availabilityWindow(value: JsonElement?): AvailabilityWindow? {
        val item = value.objectOrNull() ?: return null
        val day = item.intOrNull("dayOfWeek", "day_of_week") ?: return null
        val start = item.stringOrNull("startTime", "start_time") ?: return null
        val end = item.stringOrNull("endTime", "end_time") ?: return null
        return AvailabilityWindow(day, start, end)
    }

    private fun routeGeometry(json: JsonObject): RouteGeometry = routeGeometryOrNull(json)
        ?: throw IllegalStateException("The routing service returned an incomplete map route.")

    private fun routeGeometryOrNull(json: JsonObject): RouteGeometry? {
        if (json.stringOrNull("type") != "LineString") return null
        val points = json.arrayOrEmpty("coordinates").mapNotNull { coordinate ->
            val parts = coordinate.jsonArrayOrEmpty()
            if (parts.size < 2) return@mapNotNull null
            val longitude = parts[0].jsonPrimitive.doubleOrNull ?: return@mapNotNull null
            val latitude = parts[1].jsonPrimitive.doubleOrNull ?: return@mapNotNull null
            if (longitude !in -180.0..180.0 || latitude !in -90.0..90.0) return@mapNotNull null
            RoutePoint(longitude, latitude)
        }
        if (points.size < 2 || points.size > 10_000) return null
        return RouteGeometry(points)
    }

    private fun routeStop(value: JsonElement?): RouteStop? {
        val item = value.objectOrNull() ?: return null
        val label = item.stringOrNull("label") ?: return null
        val latitude = item.doubleOrNull("latitude", "lat") ?: return null
        val longitude = item.doubleOrNull("longitude", "lon") ?: return null
        if (latitude !in -90.0..90.0 || longitude !in -180.0..180.0) return null
        return RouteStop(item.stringOrNull("placeId", "place_id"), label, latitude, longitude)
    }

    private fun supportTicket(value: JsonElement?): SupportTicket? {
        val item = value.objectOrNull() ?: return null
        return SupportTicket(
            id = item.stringOrNull("id") ?: return null,
            bookingId = item.stringOrNull("bookingId", "booking_id"),
            category = item.stringOrNull("category") ?: return null,
            message = item.stringOrNull("message") ?: return null,
            status = item.stringOrNull("status") ?: return null,
            createdAt = item.stringOrNull("createdAt", "created_at") ?: return null,
        )
    }

    private fun adminAccount(value: JsonElement?): AdminAccount? {
        val item = value.objectOrNull() ?: return null
        val id = item.stringOrNull("id")?.takeIf(::isUuid) ?: return null
        val role = item.stringOrNull("role")?.takeIf { it == "passenger" || it == "driver" } ?: return null
        val createdAt = item.stringOrNull("createdAt", "created_at") ?: return null
        if (runCatching { Instant.parse(createdAt) }.isFailure) return null
        return AdminAccount(
            id = id,
            email = item.stringOrNull("email")?.trim()?.takeIf(String::isNotEmpty),
            fullName = item.stringOrNull("fullName", "full_name")?.trim()?.takeIf(String::isNotEmpty),
            role = role,
            emailConfirmedAt = item.stringOrNull("emailConfirmedAt", "email_confirmed_at")
                ?.trim()?.takeIf(String::isNotEmpty),
            createdAt = createdAt,
        )
    }

    private fun requiredObject(parent: JsonObject, key: String): JsonObject = parent.objOrNull(key)
        ?: throw IllegalStateException("Steadlane returned an incomplete response.")

    private enum class Method(val ktorMethod: KtorMethod) {
        GET(KtorMethod.Get),
        POST(KtorMethod.Post),
        PUT(KtorMethod.Put),
        DELETE(KtorMethod.Delete),
        PATCH(KtorMethod.Patch),
    }

    companion object {
        private val LIFECYCLE_STATUSES = setOf("driver_en_route", "arrived", "in_progress", "completed")
        private val SUPPORT_CATEGORIES = setOf("safety", "ride", "payment", "account", "other")
        private val PAYMENT_METHODS = setOf("card", "cash", "cash_app", "venmo", "zelle", "tap_to_pay", "other")
        private val UUID_PATTERN = Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$")

        private fun isUuid(value: String): Boolean = UUID_PATTERN.matches(value)

        private fun requireUuid(value: String) {
            require(UUID_PATTERN.matches(value)) { "The ride request ID is invalid." }
        }

        suspend fun fetchConfig(http: HttpClient): WorkerConfig {
            val response = http.get("$WORKER_ORIGIN/api/config") {
                header(HttpHeaders.Accept, "application/json")
                header(HttpHeaders.Origin, WORKER_ORIGIN)
                header(HttpHeaders.CacheControl, "no-store")
            }
            val text = response.bodyAsText()
            if (!response.status.isSuccess()) {
                val payload = runCatching { apiJson.parseToJsonElement(text).jsonObject }.getOrNull()
                val error = payload?.get("error").objectOrNull()
                throw IllegalStateException(error?.stringOrNull("message") ?: "Steadlane configuration is unavailable.")
            }
            return runCatching { apiJson.decodeFromString<WorkerConfig>(text) }
                .getOrElse { throw IllegalStateException("Steadlane returned invalid public configuration.") }
        }
    }
}

private fun JsonElement?.objectOrNull(): JsonObject? = this as? JsonObject
private fun JsonObject.objOrNull(vararg keys: String): JsonObject? = keys.firstNotNullOfOrNull { this[it].objectOrNull() }
private fun JsonObject.obj(key: String): JsonObject = objOrNull(key)
    ?: throw IllegalStateException("Steadlane returned an incomplete response.")
private fun JsonObject.array(key: String): List<JsonElement> = this[key].jsonArrayOrEmpty()
private fun JsonObject.arrayOrEmpty(key: String): List<JsonElement> = this[key].jsonArrayOrEmpty()
private fun JsonElement?.jsonArrayOrEmpty(): List<JsonElement> = (this as? JsonArray)?.toList().orEmpty()
private fun JsonObject.string(key: String): String = stringOrNull(key)
    ?: throw IllegalStateException("Steadlane returned an incomplete response.")
private fun JsonObject.stringOrNull(vararg keys: String): String? = keys.firstNotNullOfOrNull { key ->
    this[key]?.jsonPrimitive?.contentOrNull
}
private fun JsonObject.boolean(vararg keys: String): Boolean = booleanOrNull(*keys) == true
private fun JsonObject.booleanOrNull(vararg keys: String): Boolean? = keys.firstNotNullOfOrNull { key ->
    this[key]?.jsonPrimitive?.booleanOrNull
}
private fun JsonObject.double(key: String): Double = doubleOrNull(key)
    ?: throw IllegalStateException("Steadlane returned an incomplete response.")
private fun JsonObject.doubleOrNull(vararg keys: String): Double? = keys.firstNotNullOfOrNull { key ->
    this[key]?.jsonPrimitive?.doubleOrNull
}
private fun JsonObject.intOrNull(vararg keys: String): Int? = keys.firstNotNullOfOrNull { key ->
    this[key]?.jsonPrimitive?.intOrNull
}
private fun JsonObject.longOrNull(vararg keys: String): Long? = keys.firstNotNullOfOrNull { key ->
    this[key]?.jsonPrimitive?.longOrNull ?: this[key]?.jsonPrimitive?.doubleOrNull?.toLong()
}
