package now.steadlane.app.data

import io.github.jan.supabase.SupabaseClient
import io.github.jan.supabase.auth.auth
import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.put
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
import kotlinx.coroutines.withTimeoutOrNull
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
import java.util.UUID
import now.steadlane.app.WORKER_ORIGIN

private val apiJson = Json {
    ignoreUnknownKeys = true
    encodeDefaults = true
    explicitNulls = false
}
private val supportAlertDeliveryStatuses = setOf(
    "not_required", "accepted", "already_accepted", "pending", "not_configured", "failed", "unknown",
)
private val tipReconciliationErrorCodes = setOf(
    "stripe_unavailable", "transfer_invalid_response", "storage_unavailable",
    "late_success_after_closed", "max_attempts", "retry_window_expired", "refund_requires_review",
)

class ApiException(val code: String?, message: String) : IllegalStateException(message)

internal fun isTrustedManualVenmoLink(value: String, recipient: String?): Boolean {
    if (recipient == null || !recipient.matches(Regex("[A-Za-z0-9_-]{1,30}"))) return false
    val uri = runCatching { URI(value) }.getOrNull() ?: return false
    return uri.scheme == "https" && uri.host?.lowercase() == "venmo.com" &&
        uri.userInfo == null && uri.port in listOf(-1, 443) && uri.query == null && uri.fragment == null &&
        uri.path.equals("/u/$recipient", ignoreCase = true)
}

private fun validTripShareUrl(value: String): Boolean {
    if (value.length > 2_048) return false
    val uri = runCatching { URI(value) }.getOrNull() ?: return false
    val host = uri.host?.lowercase().orEmpty()
    val trustedHost = host == "steadlane.now" || host == "sapplegater.workers.dev" || host.endsWith(".sapplegater.workers.dev")
    return uri.scheme == "https" && uri.userInfo == null && uri.fragment == null && uri.port in listOf(-1, 443) &&
        trustedHost &&
        uri.path.orEmpty().startsWith("/api/trip-share/") && uri.path.orEmpty().length > "/api/trip-share/".length
}

class SteadlaneApi internal constructor(
    private val http: HttpClient,
    private val supabase: SupabaseClient,
    private val supabaseUrl: String,
    private val paymentConfig: WorkerConfig = WorkerConfig(),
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
            .map { element ->
                val item = element.objectOrNull()
                    ?: throw IllegalStateException("Steadlane returned an invalid driver profile.")
                val id = item.stringOrNull("id")?.takeIf(::isUuid)
                    ?: throw IllegalStateException("Steadlane returned an invalid driver profile.")
                val displayName = item.stringOrNull("displayName", "display_name")
                    ?.trim()?.takeIf { it.length in 2..120 }
                    ?: throw IllegalStateException("Steadlane returned an invalid driver profile.")
                val hometown = item.stringOrNull("hometown")?.trim()?.takeIf { it.length in 2..100 }
                    ?: throw IllegalStateException("Steadlane returned an invalid driver hometown.")
                val languages = stringList(item["languages"], 10, 50)
                    ?: throw IllegalStateException("Steadlane returned invalid driver languages.")
                val vehicle = item.objOrNull("vehicle")?.let(::driverVehicle)
                    ?: throw IllegalStateException("Steadlane returned incomplete vehicle details.")
                val story = item.stringOrNull("drivingStory", "driving_story")
                    ?.takeIf { it.length <= MAX_DRIVER_STORY_LENGTH }
                    ?: throw IllegalStateException("Steadlane returned an invalid driver profile.")
                val rating = item.objOrNull("rating")
                    ?: throw IllegalStateException("Steadlane returned incomplete driver ratings.")
                val averageRating = rating.doubleOrNull("average")
                    ?.takeIf { it.isFinite() && it in 0.0..5.0 }
                    ?: throw IllegalStateException("Steadlane returned an invalid driver rating.")
                val ratingCount = rating.intOrNull("count")
                    ?.takeIf { it in 0..MAX_SAFE_COUNT }
                    ?: throw IllegalStateException("Steadlane returned an invalid driver rating count.")
                CustomerDriver(
                    id = id,
                    displayName = displayName,
                    available = item.booleanOrNull("available"),
                    isFavorite = item.boolean("isFavorite", "is_favorite"),
                    favoritePosition = item.intOrNull("favoritePosition", "favorite_position")
                        ?.takeIf { it in 1..20 },
                    hometown = hometown,
                    languages = languages,
                    vehicle = vehicle,
                    drivingStory = story,
                    averageRating = averageRating,
                    ratingCount = ratingCount,
                    hasPhoto = item.boolean("hasPhoto", "has_photo"),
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
        return driverDirectoryProfile(profile)
    }

    suspend fun saveDriverDirectoryProfile(profile: DriverDirectoryProfile): DriverDirectoryProfile {
        val trimmedName = profile.displayName.trim()
        val hometown = profile.hometown.trim()
        val languages = normalizeLanguages(profile.languages)
        val vehicle = profile.vehicle.copy(
            make = profile.vehicle.make.trim(),
            model = profile.vehicle.model.trim(),
            color = profile.vehicle.color.trim(),
        )
        val story = profile.drivingStory.trim()
        val licensePlate = profile.licensePlate.trim().uppercase()
        require(!profile.visible || trimmedName.length in 2..120) {
            "A public display name must be 2–120 characters when your profile is listed."
        }
        require(!profile.visible || hometown.length in 2..100) { "Add a hometown before listing your profile." }
        require(!profile.visible || languages.isNotEmpty()) { "Add at least one language before listing your profile." }
        require(!profile.visible || validVehicle(vehicle)) { "Add your vehicle make, model, and color before listing your profile." }
        require(!profile.visible || licensePlate.length in 1..16) { "Add your license plate before listing your profile." }
        require(story.length <= MAX_DRIVER_STORY_LENGTH) { "Your driving story can contain up to 500 characters." }
        val payload = request(
            "/api/driver/directory-profile",
            buildJsonObject {
                put("visible", profile.visible)
                put("displayName", trimmedName)
                put("hometown", hometown)
                put("languages", JsonArray(languages.map(::JsonPrimitive)))
                put("vehicle", buildJsonObject {
                    put("make", vehicle.make)
                    put("model", vehicle.model)
                    put("color", vehicle.color)
                })
                put("drivingStory", story)
                put("licensePlate", licensePlate)
            },
            Method.PATCH,
        )
        val profile = requiredObject(payload, "profile")
        return driverDirectoryProfile(profile)
    }

    suspend fun getDriverRouteEstimate(bookingId: String, origin: MapLocation): DriverRouteEstimate {
        requireUuid(bookingId)
        require(origin.latitude.isFinite() && origin.latitude in -90.0..90.0)
        require(origin.longitude.isFinite() && origin.longitude in -180.0..180.0)
        val payload = request(
            "/api/driver/route-estimate",
            buildJsonObject {
                put("bookingId", bookingId)
                put("origin", buildJsonObject {
                    put("latitude", origin.latitude)
                    put("longitude", origin.longitude)
                })
            },
        )
        val route = requiredObject(payload, "route")
        val distance = route.doubleOrNull("distanceMeters")
            ?.takeIf { it.isFinite() && it in 0.0..4_100_000.0 }
            ?: throw IllegalStateException("The road distance is unavailable.")
        val duration = route.longOrNull("durationSeconds")
            ?.takeIf { it in 0L..86_400L }
            ?: throw IllegalStateException("The travel-time estimate is unavailable.")
        val geometryObject = route.objOrNull("geometry")
        val geometry = geometryObject?.let(::routeGeometryOrNull)
            ?: throw IllegalStateException("The route estimate did not include a map route.")
        val offerElement = payload["offer"]
        val offer = if (offerElement == null || offerElement is JsonNull) null else {
            val offerObject = offerElement as? JsonObject
                ?: throw IllegalStateException("The offer pay estimate is unavailable.")
            driverOfferPayOrNull(offerObject)
                ?: throw IllegalStateException("The offer pay estimate is unavailable.")
        }
        return DriverRouteEstimate(distance, duration, geometry, offer)
    }

    suspend fun getAssignedDriverProfile(bookingId: String): DriverDirectoryProfile {
        requireUuid(bookingId)
        val payload = request("/api/bookings/$bookingId/driver-profile")
        return driverDirectoryProfile(requiredObject(payload, "profile"), assignedRideProfile = true)
    }

    suspend fun uploadDriverPhoto(contentType: String, bytes: ByteArray): DriverDirectoryProfile {
        require(contentType in DRIVER_PHOTO_CONTENT_TYPES) { "Choose a JPEG, PNG, or WebP driver photo." }
        require(bytes.size in MIN_DRIVER_PHOTO_BYTES..MAX_DRIVER_PHOTO_BYTES) {
            "The driver photo must be 2 MB or smaller."
        }
        val payload = request(
            "/api/driver/directory-profile/photo-upload-url",
            buildJsonObject {
                put("contentType", contentType)
                put("byteLength", bytes.size)
            },
        )
        val upload = requiredObject(payload, "upload")
        val photoId = upload.stringOrNull("photoId")?.takeIf(::isUuid)
            ?: throw IllegalStateException("Steadlane returned an invalid photo upload request.")
        val url = upload.string("url")
        validateSignedDriverPhotoUrl(url, upload = true)
        if (upload.stringOrNull("method") != "PUT" || upload.stringOrNull("contentType") != contentType) {
            throw IllegalStateException("Steadlane returned an invalid photo upload request.")
        }
        val expiresAt = upload.stringOrNull("expiresAt")
            ?: throw IllegalStateException("Steadlane returned an invalid photo upload request.")
        if (runCatching { Instant.parse(expiresAt) }.getOrNull()?.isAfter(Instant.now()) != true) {
            throw IllegalStateException("The photo upload request has expired. Try again.")
        }
        val headers = upload.objOrNull("headers")?.entries?.associate { (key, value) ->
            key.lowercase() to (value.jsonPrimitive.contentOrNull ?: "")
        }.orEmpty()
        if (headers.keys != setOf("x-upsert") || headers["x-upsert"] != "true") {
            throw IllegalStateException("Steadlane returned an invalid photo upload request.")
        }
        val response = http.put(url) {
            contentType(ContentType.parse(contentType))
            header(HttpHeaders.CacheControl, "no-store")
            headers.forEach { (key, value) -> header(key, value) }
            setBody(bytes)
        }
        if (!response.status.isSuccess()) {
            throw IllegalStateException("The driver photo could not be uploaded. Try again.")
        }
        request(
            "/api/driver/directory-profile/photo",
            buildJsonObject { put("photoId", photoId) },
        )
        return getDriverDirectoryProfile()
    }

    suspend fun loadAssignedDriverPhoto(photoUrl: String): ByteArray {
        validateSignedDriverPhotoUrl(photoUrl, upload = false)
        val response = http.get(photoUrl) {
            header(HttpHeaders.Accept, "image/jpeg, image/png, image/webp")
            header(HttpHeaders.CacheControl, "no-store")
        }
        if (!response.status.isSuccess()) throw IllegalStateException("The driver photo is unavailable.")
        val contentLength = response.headers[HttpHeaders.ContentLength]?.toLongOrNull()
        if (contentLength != null && contentLength !in 1L..MAX_DRIVER_PHOTO_BYTES.toLong()) {
            throw IllegalStateException("The driver photo is too large to display.")
        }
        val bytes = response.body<ByteArray>()
        if (bytes.size !in 1..MAX_DRIVER_PHOTO_BYTES) {
            throw IllegalStateException("The driver photo could not be read.")
        }
        return bytes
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
                    put("stopWaitPerMinute", rates.stopWaitPerMinute)
                })
            },
            Method.PATCH,
        )
        return rateSchedule(payload)
    }

    suspend fun updateWaitTimer(
        bookingId: String,
        action: String,
        seconds: Int? = null,
    ): WaitTimerState {
        require(action in setOf("start", "stop", "adjust")) { "Invalid wait timer action." }
        if (action == "adjust") require(seconds != null && seconds in 0..86_400) { "Wait time must be between 0 and 86,400 seconds." }
        val payload = request(
            "/api/bookings/$bookingId/wait-timer",
            buildJsonObject {
                put("action", action)
                if (action == "adjust" && seconds != null) put("seconds", seconds)
            },
            Method.POST,
        )
        val item = requiredObject(payload, "waitTimer")
        return WaitTimerState(
            bookingId = item.string("bookingId"),
            waitStartedAt = item.stringOrNull("waitStartedAt"),
            waitSeconds = item.intOrNull("waitSeconds") ?: 0,
            waitRatePerMinute = item.doubleOrNull("waitRatePerMinute") ?: 0.30,
            waitFeeCents = item.intOrNull("waitFeeCents") ?: 0,
        )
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

    suspend fun updateAdminAccountRole(
        accountId: String,
        role: String,
        checksAttested: Boolean = false,
    ): AdminAccount {
        require(isUuid(accountId)) { "The account ID is invalid." }
        require(role == "passenger" || role == "driver") { "Choose passenger or driver access." }
        require((role == "driver") == checksAttested) {
            "Confirm the required off-app driver checks before granting driver access."
        }
        val payload = request(
            "/api/admin/accounts/$accountId/role",
            buildJsonObject {
                put("role", role)
                if (role == "driver") put("checksAttested", true)
            },
            Method.PATCH,
        )
        val account = adminAccount(payload["account"])
            ?: throw IllegalStateException("Steadlane returned an incomplete account update.")
        if (account.role != role || account.emailConfirmedAt.isNullOrBlank()) {
            throw IllegalStateException("Steadlane could not confirm the account access update.")
        }
        return account
    }

    suspend fun getMyDriverAccessApplication(): MyDriverAccessApplication? {
        val payload = request("/api/driver-access-application")
        if (!payload.containsKey("application")) {
            throw IllegalStateException("The driver access request returned invalid details.")
        }
        val value = payload["application"]
        if (value == null || value == JsonNull) return null
        return driverAccessApplication(value)
            ?: throw IllegalStateException("Steadlane returned an invalid driver access request.")
    }

    suspend fun submitDriverAccessApplication(): MyDriverAccessApplication {
        val payload = request(
            "/api/driver-access-application",
            buildJsonObject { },
        )
        if (!payload.containsKey("application")) {
            throw IllegalStateException("Steadlane did not confirm the driver access request.")
        }
        val application = driverAccessApplication(payload["application"])
            ?: throw IllegalStateException("Steadlane did not confirm the driver access request.")
        if (application.status != "pending") {
            throw IllegalStateException("Steadlane returned an unexpected driver access request status.")
        }
        return application
    }

    suspend fun listAdminDriverAccessApplications(
        status: String = "pending",
        search: String = "",
        cursor: DriverAccessApplicationCursor? = null,
    ): AdminDriverAccessApplicationsPage {
        require(status in DRIVER_ACCESS_STATUSES) { "Choose a valid application status." }
        val safeSearch = search.trim()
        require(safeSearch.length <= 120 && safeSearch.none { it.code < 0x20 || it.code == 0x7f }) {
            "Search with up to 120 characters."
        }
        cursor?.let {
            require(isUuid(it.id) && runCatching { Instant.parse(it.submittedAt) }.isSuccess) {
                "The application list position is invalid. Search again."
            }
        }
        val query = buildList {
            add("status=${status.encodeURLParameter()}")
            if (safeSearch.isNotEmpty()) add("search=${safeSearch.encodeURLParameter()}")
            cursor?.let {
                add("afterSubmittedAt=${it.submittedAt.encodeURLParameter()}")
                add("afterId=${it.id.encodeURLParameter()}")
            }
        }.joinToString("&")
        val payload = request("/api/admin/driver-access-applications?$query")
        val rows = payload["applications"] as? JsonArray
            ?: throw IllegalStateException("Steadlane returned an invalid driver access list.")
        if (rows.size > DRIVER_ACCESS_PAGE_SIZE) {
            throw IllegalStateException("Steadlane returned too many driver access requests.")
        }
        val applications = rows.map { value ->
            adminDriverAccessApplication(value)
                ?: throw IllegalStateException("Steadlane returned an invalid driver access request.")
        }
        if (applications.map(AdminDriverAccessApplication::id).distinct().size != applications.size) {
            throw IllegalStateException("Steadlane returned duplicate driver access requests.")
        }
        if (!payload.containsKey("nextCursor")) {
            throw IllegalStateException("Steadlane returned an invalid application list position.")
        }
        val cursorValue = payload["nextCursor"]
        val nextCursor = if (cursorValue == JsonNull) {
            null
        } else {
            val item = cursorValue.objectOrNull()
                ?: throw IllegalStateException("Steadlane returned an invalid application list position.")
            val submittedAt = item.stringOrNull("submittedAt")
                ?: throw IllegalStateException("Steadlane returned an invalid application list position.")
            val id = item.stringOrNull("id")?.takeIf(::isUuid)
                ?: throw IllegalStateException("Steadlane returned an invalid application list position.")
            if (runCatching { Instant.parse(submittedAt) }.isFailure) {
                throw IllegalStateException("Steadlane returned an invalid application list position.")
            }
            DriverAccessApplicationCursor(submittedAt, id)
        }
        return AdminDriverAccessApplicationsPage(applications, nextCursor)
    }

    suspend fun reviewAdminDriverAccessApplication(
        applicationId: String,
        decision: String,
        checksAttested: Boolean = false,
    ): AdminDriverAccessApplication {
        require(isUuid(applicationId)) { "The application ID is invalid." }
        require(decision == "approved" || decision == "declined") { "Choose approve or decline." }
        require(decision != "approved" || checksAttested) {
            "Confirm the required off-app driver checks before approving this request."
        }
        val payload = request(
            "/api/admin/driver-access-applications/$applicationId",
            buildJsonObject {
                put("decision", decision)
                if (decision == "approved") put("checksAttested", true)
            },
            Method.PATCH,
        )
        if (!payload.containsKey("application")) {
            throw IllegalStateException("Steadlane returned an invalid application decision.")
        }
        val application = adminDriverAccessApplication(payload["application"])
            ?: throw IllegalStateException("Steadlane returned an invalid application decision.")
        if (
            application.status != decision ||
            application.checksAttested != (decision == "approved") ||
            (decision == "approved" && application.emailConfirmedAt == null)
        ) {
            throw IllegalStateException("Steadlane could not confirm the driver access decision.")
        }
        return application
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
                // Predictions contain only an ID. Quotes resolve it server-side.
                val latitude = item.doubleOrNull("lat", "latitude") ?: if (placeId.startsWith("gp_")) Double.NaN else return@mapNotNull null
                val longitude = item.doubleOrNull("lon", "longitude") ?: if (placeId.startsWith("gp_")) Double.NaN else return@mapNotNull null
                PlaceSuggestion(placeId, label, latitude, longitude)
            }
    }

    suspend fun lookupCoordinates(latitude: Double, longitude: Double): PlaceSuggestion {
        require(latitude.isFinite() && longitude.isFinite() && latitude in -90.0..90.0 && longitude in -180.0..180.0) {
            "A valid location is required."
        }
        val path = "/api/address/reverse?lat=${latitude.toString().encodeURLParameter()}&lon=${longitude.toString().encodeURLParameter()}"
        val place = requiredObject(request(path, authRequired = false), "place")
        val placeId = place.stringOrNull("placeId")?.trim()
            ?.takeIf { it.isNotEmpty() && it.length <= 240 }
            ?: throw IllegalStateException("Steadlane returned an invalid place.")
        val label = place.stringOrNull("label")?.trim()
            ?.takeIf { it.isNotEmpty() && it.length <= 320 && it.none { ch -> ch.isISOControl() } }
            ?: throw IllegalStateException("Steadlane returned an invalid place.")
        val resolvedLatitude = place.doubleOrNull("latitude")
            ?.takeIf { it.isFinite() && it in -90.0..90.0 }
            ?: throw IllegalStateException("Steadlane returned an invalid place.")
        val resolvedLongitude = place.doubleOrNull("longitude")
            ?.takeIf { it.isFinite() && it in -180.0..180.0 }
            ?: throw IllegalStateException("Steadlane returned an invalid place.")
        return PlaceSuggestion(placeId, label, resolvedLatitude, resolvedLongitude)
    }

    suspend fun createRouteQuote(
        pickup: PlaceSuggestion,
        destination: PlaceSuggestion,
        pickupAt: String,
        passengerCount: Int,
    ): RouteQuote {
        val body = buildJsonObject {
            put("extraTimePolicy", "v1")
            put("pickup", buildJsonObject { put("placeId", pickup.placeId) })
            put("stops", JsonArray(emptyList()))
            put("destination", buildJsonObject { put("placeId", destination.placeId) })
            put("pickupAt", pickupAt)
            put("passengerCount", passengerCount)
        }
        val quote = requiredObject(request("/api/route-quote", body, authRequired = false), "quote")
        return parseRouteQuote(quote)
    }

    suspend fun createRebookQuote(bookingId: String, pickupAt: String, passengerCount: Int): RouteQuote {
        requireUuid(bookingId)
        val body = buildJsonObject {
            put("extraTimePolicy", "v1")
            put("pickupAt", pickupAt)
            put("passengerCount", passengerCount)
        }
        val quote = requiredObject(request("/api/bookings/$bookingId/rebook-quote", body), "quote")
        return parseRouteQuote(quote)
    }

    private fun parseRouteQuote(quote: JsonObject): RouteQuote {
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
        termsAccepted: Boolean,
        termsVersion: String,
        boardingPinRequired: Boolean = false,
        boardingPin: String? = null,
    ): Booking {
        requireUuid(quoteId)
        requireUuid(idempotencyKey)
        require(paymentMethod in PAYMENT_METHODS) { "Choose a supported payment method." }
        require(termsAccepted && TERMS_VERSION_PATTERN.matches(termsVersion)) {
            "Agree to the Service terms before requesting this ride."
        }
        require(if (boardingPinRequired) boardingPin?.matches(Regex("[0-9]{6}")) == true else boardingPin == null) {
            "Enter a six-digit boarding PIN only when boarding PIN is enabled."
        }
        requestedDriverId?.let(::requireUuid)
        val payload = request(
            "/api/bookings",
            buildJsonObject {
                put("quoteId", quoteId)
                put("idempotencyKey", idempotencyKey)
                put("paymentMethod", paymentMethod)
                put("requestedDriverId", requestedDriverId?.let { JsonPrimitive(it) } ?: JsonNull)
                put("termsAccepted", true)
                put("termsVersion", termsVersion)
                if (boardingPinRequired) put("boardingPinRequired", true)
                if (boardingPinRequired && boardingPin != null) put("boardingPin", boardingPin)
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

    suspend fun extraTimePayment(bookingId: String, expected: Int): PaymentIntentDetails {
        requireUuid(bookingId)
        val payload = request("/api/bookings/$bookingId/extra-time-payment", buildJsonObject { })
        return paymentIntent(requiredObject(payload, "payment"), expectedTip = false).also {
            require(it.amountCents.toLong() == expected.toLong() && expected >= 50) { "Refresh your ride to verify the balance." }
        }
    }

    suspend fun createBookingPaymentIntent(bookingId: String, savedCardId: String? = null): PaymentIntentDetails {
        requireUuid(bookingId)
        savedCardId?.let(::requireUuid)
        val payload = request("/api/bookings/$bookingId/payment-intent", buildJsonObject {
            if (savedCardId != null) put("savedPaymentMethodId", savedCardId)
        })
        return paymentIntent(requiredObject(payload, "payment"), expectedTip = false)
    }

    suspend fun listSavedCards(): List<SavedCard> {
        val rows = request("/api/payment-methods")["methods"] as? JsonArray
            ?: error("Saved cards could not be loaded.")
        require(rows.size <= 20) { "Too many saved cards." }
        return rows.map { value ->
            val item = value.objectOrNull() ?: error("Invalid saved card.")
            val id = item.stringOrNull("id")?.takeIf(::isUuid) ?: error("Invalid saved card.")
            val brand = item.stringOrNull("brand")?.takeIf { it.length in 1..30 } ?: error("Invalid card brand.")
            val last4 = item.stringOrNull("last4")?.takeIf { it.matches(Regex("[0-9]{4}")) } ?: error("Invalid card number suffix.")
            val month = item.intOrNull("expMonth")?.takeIf { it in 1..12 } ?: error("Invalid card expiry.")
            val year = item.intOrNull("expYear")?.takeIf { it in 2024..2100 } ?: error("Invalid card expiry.")
            SavedCard(id, brand, last4, month, year, item.boolean("isDefault"))
        }
    }

    suspend fun createCardSetup(): CardSetupDetails {
        val item = requiredObject(request("/api/payment-methods/setup-intent", buildJsonObject { }), "setup")
        val id = item.stringOrNull("setupIntentId")?.takeIf { it.matches(Regex("seti_[A-Za-z0-9]+")) }
            ?: error("Invalid card setup.")
        val secret = item.stringOrNull("clientSecret")?.takeIf { it.startsWith("${id}_secret_") }
            ?: error("Invalid card setup.")
        val test = item.booleanOrNull("testMode") ?: error("Invalid card setup mode.")
        val key = item.stringOrNull("publishableKey")?.takeIf {
            it == paymentConfig.stripePublishableKey && test == paymentConfig.stripeTestMode &&
                it.startsWith(if (test) "pk_test_" else "pk_live_")
        } ?: error("Payment configuration changed. Reopen Steadlane.")
        return CardSetupDetails(id, secret, key, test)
    }

    suspend fun saveCard(setupId: String) {
        require(setupId.matches(Regex("seti_[A-Za-z0-9]+")))
        requiredObject(request("/api/payment-methods", buildJsonObject { put("setupIntentId", setupId) }), "method")
    }

    suspend fun removeCard(cardId: String) {
        requireUuid(cardId)
        val result = request("/api/payment-methods/$cardId", method = Method.DELETE)
        require(result.boolean("removed")) { "The saved card could not be removed." }
    }

    suspend fun startDirectRidePayment(bookingId: String, provider: String): DirectRidePayment {
        requireUuid(bookingId)
        require(provider in setOf("paypal", "venmo", "venmo_manual", "cash_app", "zelle"))
        val item = requiredObject(request("/api/bookings/$bookingId/direct-payment", buildJsonObject {
            put("provider", provider)
        }), "payment")
        return directRidePayment(item, provider)
    }

    suspend fun confirmDirectRidePayment(bookingId: String, provider: String, reference: String? = null): DirectRidePayment {
        requireUuid(bookingId)
        require(provider in setOf("paypal", "venmo", "venmo_manual", "cash_app", "zelle"))
        if (provider in setOf("venmo_manual", "cash_app", "zelle")) require(reference?.matches(Regex("[A-Za-z0-9._-]{4,80}")) == true) {
            "Enter the payment reference from your receipt."
        }
        val item = requiredObject(request("/api/bookings/$bookingId/direct-payment/confirm", buildJsonObject {
            if (reference != null) put("reference", reference)
        }), "payment")
        return directRidePayment(item, provider)
    }

    private fun directRidePayment(item: JsonObject, provider: String): DirectRidePayment {
        require(item.stringOrNull("provider") == provider) { "Invalid payment provider." }
        val status = item.stringOrNull("status")?.takeIf {
            it in setOf("pending", "pending_verification", "authorized", "captured", "failed", "rejected", "voided")
        } ?: error("Invalid payment status.")
        val recipient = item.stringOrNull("venmoRecipient", "zelleRecipient", "cashtag")
        val link = item.stringOrNull("paymentLink")?.takeIf { value ->
            if (provider == "venmo_manual") return@takeIf isTrustedManualVenmoLink(value, recipient)
            val uri = runCatching { URI(value) }.getOrNull()
            val host = uri?.host?.lowercase().orEmpty()
            uri?.scheme == "https" && uri.userInfo == null && uri.port in listOf(-1, 443) &&
                ((provider in setOf("paypal", "venmo") && (host == "paypal.com" || host.endsWith(".paypal.com"))) ||
                    (provider == "cash_app" && host == "cash.app"))
        }
        val amount = item.intOrNull("amountCents")?.takeIf { it in 1..50_000_000 } ?: error("Invalid payment amount.")
        val receiptCode = item.stringOrNull("receiptCode")?.takeIf { it.matches(Regex("[A-Za-z0-9-]{1,40}")) }
        return DirectRidePayment(provider, status, link, recipient, amount, receiptCode)
    }

    suspend fun createTipPaymentIntent(bookingId: String, amountCents: Int): PaymentIntentDetails {
        requireUuid(bookingId)
        require(amountCents in 50..10_000) { "Choose a tip between $0.50 and $100.00." }
        val payload = request(
            "/api/bookings/$bookingId/tip-payment-intent",
            buildJsonObject { put("amountCents", amountCents) },
        )
        return paymentIntent(requiredObject(payload, "payment"), expectedTip = true)
    }

    suspend fun getBookingTip(bookingId: String): RideTip? {
        requireUuid(bookingId)
        val payload = request("/api/bookings/$bookingId/tip")
        if (!payload.containsKey("tip")) throw IllegalStateException("Steadlane returned an invalid tip status.")
        val value = payload["tip"]
        if (value == null || value == JsonNull) return null
        val item = value.objectOrNull() ?: throw IllegalStateException("Steadlane returned an invalid tip status.")
        val amount = item.intOrNull("amountCents")?.takeIf { it in 50..10_000 }
            ?: throw IllegalStateException("Steadlane returned an invalid tip amount.")
        return RideTip(
            id = item.stringOrNull("id", "tipId")?.takeIf(::isUuid),
            status = item.stringOrNull("status")?.takeIf { it in TIP_STATUSES }
                ?: throw IllegalStateException("Steadlane returned an invalid tip status."),
            amountCents = amount,
            currency = item.stringOrNull("currency")?.uppercase() ?: "USD",
        )
    }

    suspend fun getRiderRating(bookingId: String): RideRating? {
        requireUuid(bookingId)
        val payload = request("/api/bookings/$bookingId/rider-rating")
        if (payload["rating"] is JsonNull) return null
        return parseRiderRating(requiredObject(payload, "rating"))
    }

    suspend fun submitRiderRating(bookingId: String, stars: Int, comment: String?): RideRating {
        requireUuid(bookingId)
        require(stars in 1..5) { "Choose a rating from one to five stars." }
        val safeComment = comment?.replace("\r\n", "\n")?.replace('\r', '\n')?.trim()?.takeIf(String::isNotEmpty)
        require(safeComment == null || (safeComment.length <= 1_000 &&
            safeComment.none { (it.code < 0x20 && it != '\n' && it != '\t') || it.code == 0x7f })) {
            "Comments can contain up to 1,000 characters."
        }
        val payload = request("/api/bookings/$bookingId/rider-rating", buildJsonObject {
            put("rating", stars)
            if (safeComment != null) put("comment", safeComment)
        })
        return parseRiderRating(requiredObject(payload, "rating"))
    }

    private fun parseRiderRating(rating: JsonObject): RideRating {
        val stars = rating.intOrNull("stars")?.takeIf { it in 1..5 }
            ?: throw IllegalStateException("Steadlane did not confirm the rider rating.")
        val createdAt = rating.stringOrNull("createdAt")
            ?: throw IllegalStateException("Steadlane did not confirm the rider rating.")
        if (runCatching { Instant.parse(createdAt) }.isFailure) {
            throw IllegalStateException("Steadlane returned an invalid rating time.")
        }
        return RideRating(stars, null, createdAt)
    }

    suspend fun blockRideParticipant(bookingId: String) {
        requireUuid(bookingId)
        val payload = request("/api/bookings/$bookingId/block", buildJsonObject {})
        if (payload["blocked"]?.jsonPrimitive?.booleanOrNull != true) {
            throw IllegalStateException("Steadlane did not confirm the block.")
        }
    }

    suspend fun submitRideRating(bookingId: String, stars: Int, comment: String?): RideRating {
        requireUuid(bookingId)
        require(stars in 1..5) { "Choose a rating from one to five stars." }
        val safeComment = comment?.replace("\r\n", "\n")?.replace('\r', '\n')?.trim()?.takeIf(String::isNotEmpty)
        require(safeComment == null || (
            safeComment.length <= 1_000 &&
                safeComment.none { (it.code < 0x20 && it != '\n' && it != '\t') || it.code == 0x7f }
            )) {
            "Comments can contain up to 1,000 characters."
        }
        val payload = request(
            "/api/bookings/$bookingId/rating",
            buildJsonObject {
                put("stars", stars)
                if (safeComment != null) put("comment", safeComment)
            },
        )
        val rating = requiredObject(payload, "rating")
        val savedStars = rating.intOrNull("stars")?.takeIf { it in 1..5 }
            ?: throw IllegalStateException("Steadlane did not confirm the ride rating.")
        val createdAt = rating.stringOrNull("createdAt")
            ?: throw IllegalStateException("Steadlane did not confirm the ride rating.")
        if (runCatching { Instant.parse(createdAt) }.isFailure) {
            throw IllegalStateException("Steadlane returned an invalid rating time.")
        }
        return RideRating(savedStars, safeComment, createdAt)
    }

    suspend fun getDriverFeedback(cursor: String? = null): DriverFeedbackSummary {
        val cursorParts = cursor?.split('|')
        require(cursor == null || (
            cursor.length <= 128 && cursorParts != null && cursorParts.size == 2 &&
                cursorParts[0].length <= 64 && runCatching { Instant.parse(cursorParts[0]) }.isSuccess &&
                isUuid(cursorParts[1])
            )) { "The feedback list position is invalid." }
        val path = cursorParts?.let {
            "/api/driver/feedback?cursorCreatedAt=${it[0].encodeURLParameter()}&cursorBookingId=${it[1].encodeURLParameter()}"
        } ?: "/api/driver/feedback"
        val payload = request(path)
        val feedback = payload.array("feedback").take(100).mapNotNull { value ->
            val item = value.objectOrNull() ?: return@mapNotNull null
            val bookingId = item.stringOrNull("bookingId")?.takeIf(::isUuid) ?: return@mapNotNull null
            val stars = item.intOrNull("stars")?.takeIf { it in 1..5 } ?: return@mapNotNull null
            val comment = item.stringOrNull("comment")?.trim()?.takeIf { it.isNotEmpty() && it.length <= 1_000 }
            val createdAt = item.stringOrNull("createdAt") ?: return@mapNotNull null
            if (runCatching { Instant.parse(createdAt) }.isFailure) return@mapNotNull null
            DriverFeedback(bookingId, stars, comment, createdAt, null, null)
        }
        if (!payload.containsKey("nextCursor")) {
            throw IllegalStateException("Steadlane returned an invalid feedback list position.")
        }
        val cursorValue = payload["nextCursor"]
        val nextCursor = if (cursorValue == JsonNull) {
            null
        } else {
            val item = cursorValue.objectOrNull()
                ?: throw IllegalStateException("Steadlane returned an invalid feedback list position.")
            val createdAt = item.stringOrNull("createdAt")
                ?: throw IllegalStateException("Steadlane returned an invalid feedback list position.")
            val bookingId = item.stringOrNull("bookingId")?.takeIf(::isUuid)
                ?: throw IllegalStateException("Steadlane returned an invalid feedback list position.")
            if (createdAt.length > 64 || runCatching { Instant.parse(createdAt) }.isFailure) {
                throw IllegalStateException("Steadlane returned an invalid feedback list position.")
            }
            "$createdAt|$bookingId"
        }
        return DriverFeedbackSummary(feedback, nextCursor)
    }

    suspend fun askSupportAssistant(
        message: String,
        conversationId: String? = null,
        bookingId: String? = null,
        messageId: String = UUID.randomUUID().toString(),
    ): SupportAssistantReply {
        val safeMessage = message.trim()
        require(safeMessage.length in 1..2_000) { "Write a message from 1 to 2,000 characters." }
        conversationId?.let(::requireUuid)
        bookingId?.let(::requireUuid)
        requireUuid(messageId)
        val payload = request(
            "/api/support/assistant",
            buildJsonObject {
                if (conversationId != null) put("conversationId", conversationId)
                if (bookingId != null) put("bookingId", bookingId)
                put("messageId", messageId)
                put("message", safeMessage)
            },
        )
        val id = payload.stringOrNull("conversationId")?.takeIf(::isUuid)
            ?: throw IllegalStateException("The support message was not saved.")
        val reply = payload.stringOrNull("reply")?.take(4_000)
            ?: throw IllegalStateException("Support could not return a reply.")
        val alertDeliveryStatus = payload.stringOrNull("alertDeliveryStatus")
            ?.takeIf { it in supportAlertDeliveryStatuses }
            ?: throw IllegalStateException("Steadlane returned an invalid owner alert status.")
        return SupportAssistantReply(
            conversationId = id,
            reply = reply,
            escalated = payload.boolean("escalated"),
            ticketId = payload.stringOrNull("ticketId")?.takeIf(::isUuid),
            emergency = payload.boolean("emergency"),
            alertDeliveryStatus = alertDeliveryStatus,
        )
    }

    suspend fun getSupportConversation(conversationId: String): SupportConversation {
        requireUuid(conversationId)
        val payload = requiredObject(request("/api/support/conversations/$conversationId"), "conversation")
        return supportConversation(payload)
            ?: throw IllegalStateException("Steadlane returned an invalid support conversation.")
    }

    suspend fun listAdminSupportConversations(status: String = "open"): List<AdminSupportConversationSummary> {
        require(status in SUPPORT_STATUSES || status == "all") { "Choose a valid support status." }
        val payload = request("/api/admin/support/conversations?status=${status.encodeURLParameter()}")
        return payload.array("conversations").take(50).mapNotNull { value ->
            val item = value.objectOrNull() ?: return@mapNotNull null
            val id = item.stringOrNull("id")?.takeIf(::isUuid) ?: return@mapNotNull null
            val rowStatus = item.stringOrNull("status")?.takeIf { it in SUPPORT_STATUSES } ?: return@mapNotNull null
            val createdAt = item.stringOrNull("createdAt") ?: return@mapNotNull null
            val updatedAt = item.stringOrNull("updatedAt") ?: return@mapNotNull null
            val lastActivityAt = item.stringOrNull("lastActivityAt") ?: return@mapNotNull null
            if (listOf(createdAt, updatedAt, lastActivityAt).any { runCatching { Instant.parse(it) }.isFailure }) return@mapNotNull null
            val user = item.objOrNull("user") ?: return@mapNotNull null
            val bookingId = item.stringOrNull("bookingId")?.takeIf(::isUuid)
            AdminSupportConversationSummary(
                id = id,
                status = rowStatus,
                bookingId = bookingId,
                fullName = user.stringOrNull("fullName")?.trim()?.takeIf { it.length in 2..120 },
                email = user.stringOrNull("email")?.trim()?.takeIf { it.length in 1..320 },
                createdAt = createdAt,
                updatedAt = updatedAt,
                lastActivityAt = lastActivityAt,
            )
        }
    }

    suspend fun listAdminTipReconciliations(): List<AdminTipReconciliation> {
        val payload = request("/api/admin/tip-reconciliations")
        return payload.array("items").take(50).map { element ->
            val item = element.objectOrNull()
                ?: throw IllegalStateException("Steadlane returned an invalid tip review record.")
            val bookingId = item.stringOrNull("bookingId")?.takeIf(::isUuid)
                ?: throw IllegalStateException("Steadlane returned an invalid tip review record.")
            val paymentAttemptId = item.stringOrNull("paymentAttemptId")?.takeIf(::isUuid)
                ?: throw IllegalStateException("Steadlane returned an invalid tip review record.")
            val paymentIntentId = item.stringOrNull("paymentIntentId")?.also {
                if (!it.matches(Regex("^pi_[A-Za-z0-9]+$"))) throw IllegalStateException("Steadlane returned an invalid payment reference.")
            }
            val transferId = item.stringOrNull("transferId")?.also {
                if (!it.matches(Regex("^tr_[A-Za-z0-9]+$"))) throw IllegalStateException("Steadlane returned an invalid transfer reference.")
            }
            val amount = item.longOrNull("amountCents")?.takeIf { it in 50L..10_000L }
                ?: throw IllegalStateException("Steadlane returned an invalid tip amount.")
            val status = item.stringOrNull("status")?.takeIf { it == "reconciliation_required" }
                ?: throw IllegalStateException("Steadlane returned an invalid tip status.")
            val lastError = item.stringOrNull("lastError")?.also {
                if (it !in tipReconciliationErrorCodes) throw IllegalStateException("Steadlane returned an invalid review reason.")
            }
            val updatedAt = item.stringOrNull("updatedAt")
                ?: throw IllegalStateException("Steadlane returned an invalid review date.")
            if (runCatching { Instant.parse(updatedAt) }.isFailure) {
                throw IllegalStateException("Steadlane returned an invalid review date.")
            }
            AdminTipReconciliation(
                bookingId = bookingId,
                paymentAttemptId = paymentAttemptId,
                paymentIntentId = paymentIntentId,
                transferId = transferId,
                amountCents = amount,
                status = status,
                lastError = lastError,
                updatedAt = updatedAt,
            )
        }
    }

    suspend fun getAdminSupportConversation(conversationId: String): SupportConversation {
        requireUuid(conversationId)
        val payload = request("/api/admin/support/conversations/$conversationId")
        return supportConversation(requiredObject(payload, "conversation"))
            ?: throw IllegalStateException("Steadlane returned an invalid support conversation.")
    }

    suspend fun replyToAdminSupportConversation(conversationId: String, message: String): SupportConversationMessage {
        requireUuid(conversationId)
        val safeMessage = message.trim()
        require(safeMessage.length in 1..2_000) { "Write a reply from 1 to 2,000 characters." }
        val payload = request(
            "/api/admin/support/conversations/$conversationId/reply",
            buildJsonObject { put("message", safeMessage) },
        )
        val reply = requiredObject(payload, "message")
        val id = reply.stringOrNull("id")?.takeIf(::isUuid)
            ?: throw IllegalStateException("Steadlane did not confirm the owner reply.")
        val role = reply.stringOrNull("sender")?.takeIf { it == "owner" }
            ?: throw IllegalStateException("Steadlane did not confirm the owner reply.")
        val content = reply.stringOrNull("message")?.takeIf { it.length <= 4_000 }
            ?: throw IllegalStateException("Steadlane did not confirm the owner reply.")
        val createdAt = reply.stringOrNull("createdAt")
            ?: throw IllegalStateException("Steadlane did not confirm the owner reply.")
        return SupportConversationMessage(id, role, content, createdAt)
    }

    suspend fun updateAdminSupportConversationStatus(conversationId: String, status: String): SupportConversation {
        requireUuid(conversationId)
        require(status in setOf("open", "resolved")) { "Choose open or resolved." }
        val payload = request(
            "/api/admin/support/conversations/$conversationId",
            buildJsonObject { put("status", status) },
            Method.PATCH,
        )
        val updated = requiredObject(payload, "conversation")
        if (updated.stringOrNull("id") != conversationId || updated.stringOrNull("status") != status) {
            throw IllegalStateException("Steadlane did not confirm the support status update.")
        }
        return getAdminSupportConversation(conversationId)
    }

    suspend fun getDriverOnline(): Boolean {
        val payload = request("/api/driver/online")
        return payload.booleanOrNull("online") ?: error("Driver availability could not be verified.")
    }

    suspend fun setDriverOnline(online: Boolean): Boolean {
        val payload = request("/api/driver/online", buildJsonObject { put("online", online) }, Method.PUT)
        return payload.booleanOrNull("online") ?: error("Driver availability could not be verified.")
    }

    suspend fun updateLifecycle(bookingId: String, status: String, pin: String? = null): Booking {
        requireUuid(bookingId)
        require(status in LIFECYCLE_STATUSES)
        require(pin == null || (status == "in_progress" && pin.matches(Regex("[0-9]{6}")))) { "Enter a valid six-digit boarding PIN." }
        val payload = request(
            "/api/bookings/$bookingId/lifecycle",
            buildJsonObject { put("status", status); if (pin != null) put("pin", pin) },
        )
        return booking(requiredObject(payload, "booking"))
            ?: throw IllegalStateException("The service returned an incomplete ride update.")
    }

    suspend fun setDriverOnOtherRide(bookingId: String, onOtherRide: Boolean = true): Booking {
        requireUuid(bookingId)
        val payload = request(
            "/api/bookings/$bookingId/driver-busy",
            buildJsonObject { put("onOtherRide", onOtherRide) },
        )
        return booking(requiredObject(payload, "booking"))
            ?: throw IllegalStateException("The service returned an incomplete ride update.")
    }

    suspend fun cancelBooking(
        bookingId: String,
        expectedStatus: String? = null,
        feeCents: Int? = null,
    ): Booking {
        requireUuid(bookingId)
        val body = buildJsonObject {
            if (expectedStatus != null && feeCents != null) {
                put("expectedStatus", expectedStatus)
                put("feeCents", feeCents)
            }
        }
        val payload = request("/api/bookings/$bookingId/cancel", body)
        return booking(requiredObject(payload, "booking"))
            ?: throw IllegalStateException("The service returned an incomplete cancellation update.")
    }

    suspend fun recordPickupDistance(bookingId: String, distanceMiles: Double): Booking {
        requireUuid(bookingId)
        require(distanceMiles.isFinite() && distanceMiles in 0.0..500.0)
        val payload = request(
            "/api/bookings/$bookingId/pickup-distance",
            buildJsonObject { put("distanceMiles", distanceMiles) },
        )
        return booking(requiredObject(payload, "booking"))
            ?: throw IllegalStateException("The service returned an incomplete ride update.")
    }

    suspend fun approvePickupFee(bookingId: String): Booking {
        requireUuid(bookingId)
        val payload = request("/api/bookings/$bookingId/approve-pickup-fee", buildJsonObject {})
        return booking(requiredObject(payload, "booking"))
            ?: throw IllegalStateException("The service returned an incomplete ride update.")
    }

    suspend fun registerPushToken(token: String) {
        request(
            "/api/push/subscribe",
            buildJsonObject {
                put("endpoint", token.trim())
                put("platform", "android_fcm")
            },
        )
    }

    suspend fun getLatestAndroidRelease(): AndroidReleaseInfo? = runCatching {
        val payload = request("/api/app/android/latest")
        val tagName = payload.stringOrNull("tagName") ?: return@runCatching null
        val versionName = payload.stringOrNull("versionName") ?: tagName.removePrefix("v")
        val downloadUrl = payload.stringOrNull("downloadUrl") ?: return@runCatching null
        val releaseUrl = payload.stringOrNull("releaseUrl") ?: downloadUrl
        AndroidReleaseInfo(
            tagName = tagName,
            versionName = versionName,
            downloadUrl = downloadUrl,
            releaseUrl = releaseUrl,
        )
    }.getOrNull()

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

    suspend fun getBookingSafety(bookingId: String): BookingSafety {
        requireUuid(bookingId)
        val safety = requiredObject(request("/api/bookings/$bookingId/safety"), "safety")
        val boardingCode = safety.stringOrNull("boardingCode")?.trim()?.also {
            require(it.matches(Regex("^[0-9]{6}$"))) { "Steadlane returned an invalid boarding code." }
        }
        val shareUrl = safety.stringOrNull("shareUrl")?.trim()?.takeIf(::validTripShareUrl)
            ?: throw IllegalStateException("Steadlane returned an invalid trip link.")
        val expiresAt = safety.stringOrNull("shareExpiresAt")?.takeIf { runCatching { Instant.parse(it) }.isSuccess }
        return BookingSafety(boardingCode = boardingCode, shareUrl = shareUrl, shareExpiresAt = expiresAt)
    }

    suspend fun getQuickMessages(bookingId: String): List<QuickMessage> {
        requireUuid(bookingId)
        val payload = request("/api/bookings/$bookingId/messages")
        val raw = payload["messages"]
        if (raw !is JsonArray) throw IllegalStateException("Steadlane returned invalid ride messages.")
        if (raw.size > 50) throw IllegalStateException("Steadlane returned too many ride messages.")
        val parsed = raw.map { element ->
            val item = element.objectOrNull()
                ?: throw IllegalStateException("Steadlane returned an invalid ride message.")
            parseQuickMessage(item)
                ?: throw IllegalStateException("Steadlane returned an invalid ride message.")
        }
        if (parsed.map { it.id }.toSet().size != parsed.size) {
            throw IllegalStateException("Steadlane returned duplicate ride messages.")
        }
        return parsed.sortedWith(
            compareBy<QuickMessage>(
                { runCatching { Instant.parse(it.createdAt) }.getOrNull() ?: Instant.EPOCH },
                { it.id },
            ),
        )
    }

    suspend fun sendQuickMessage(bookingId: String, templateKey: String, clientMessageId: String): QuickMessage {
        requireUuid(bookingId)
        require(isQuickMessageTemplateKey(templateKey)) { "Choose a preset quick message." }
        require(isUuid(clientMessageId)) { "The message ID is invalid." }
        val payload = request(
            "/api/bookings/$bookingId/messages",
            buildJsonObject {
                put("templateKey", templateKey)
                put("clientMessageId", clientMessageId)
            },
        )
        val item = requiredObject(payload, "message")
        return parseQuickMessage(item)
            ?: throw IllegalStateException("Steadlane returned an invalid ride message.")
    }

    private fun parseQuickMessage(item: JsonObject): QuickMessage? {
        val id = item.stringOrNull("id")?.takeIf(::isUuid) ?: return null
        val templateKey = item.stringOrNull("templateKey")?.takeIf(::isQuickMessageTemplateKey) ?: return null
        val senderRole = item.stringOrNull("senderRole")?.takeIf(::isQuickMessageRole) ?: return null
        val createdAt = item.stringOrNull("createdAt")?.takeIf { runCatching { Instant.parse(it) }.isSuccess } ?: return null
        return QuickMessage(id = id, templateKey = templateKey, senderRole = senderRole, createdAt = createdAt)
    }

    suspend fun sendBookingReceipt(bookingId: String) {
        requireUuid(bookingId)
        val payload = request("/api/bookings/$bookingId/receipt", buildJsonObject { })
        val receipt = requiredObject(payload, "receipt")
        if (!receipt.boolean("sent")) throw IllegalStateException("Steadlane did not confirm the receipt email.")
    }

    suspend fun getAccountExportJson(): String {
        val response = rawRequest("/api/account/export", Method.GET)
        val text = response.bodyAsText()
        if (!response.status.isSuccess()) {
            val payload = runCatching { apiJson.parseToJsonElement(text).jsonObject }.getOrNull()
            val errorObject = payload?.get("error").objectOrNull()
            val message = errorObject?.stringOrNull("message") ?: "Your data export could not be prepared. Try again."
            throw ApiException(errorObject?.stringOrNull("code"), message.take(300))
        }
        if (runCatching { apiJson.parseToJsonElement(text).jsonObject }.isFailure) {
            throw IllegalStateException("Steadlane returned an unreadable data export.")
        }
        return text
    }

    suspend fun reportClientEvent(
        type: String,
        name: String,
        message: String? = null,
        source: String = "android",
    ) {
        if (type != "error" && type != "funnel") return
        val safeName = name.trim().take(80).takeIf(String::isNotEmpty) ?: return
        val event = buildJsonObject {
            put("type", type)
            put("name", safeName)
            put("source", source.trim().take(40).ifEmpty { "android" })
            message?.replace(Regex("[\\r\\n\\t]+"), " ")
                ?.replace(Regex("\\b(?:https?|wss?)://\\S+", RegexOption.IGNORE_CASE), "[redacted-url]")
                ?.replace(Regex("[^\\s@]+@[^\\s@]+\\.[^\\s@]+"), "[redacted-email]")
                ?.replace(Regex("[A-Za-z0-9_-]{24,}"), "[redacted]")
                ?.trim()?.take(300)?.takeIf(String::isNotEmpty)?.let { put("message", it) }
        }
        runCatching {
            withTimeoutOrNull(3_000) {
                rawRequest(
                    "/api/client-events",
                    Method.POST,
                    buildJsonObject { put("events", JsonArray(listOf(event))) }.toString(),
                    authRequired = false,
                )
            }
        }
    }

    suspend fun getDriverEarnings(): DriverEarnings {
        val payload = request("/api/driver/earnings")
        val summary = requiredObject(payload, "summary")
        val transferredTips = payload.objOrNull("transferredTips")?.let { tips ->
            val tipSummary = requiredObject(tips, "summary")
            TransferredTipEarnings(
                summary = TransferredTipSummary(
                    currency = tipSummary.stringOrNull("currency") ?: "USD",
                    tipCount = tipSummary.intOrNull("tipCount") ?: 0,
                    transferredTipCents = tipSummary.longOrNull("transferredTipCents") ?: 0L,
                ),
                activity = tips.array("activity").mapNotNull { element ->
                    val item = element.objectOrNull() ?: return@mapNotNull null
                    val bookingId = item.stringOrNull("bookingId")?.takeIf(::isUuid) ?: return@mapNotNull null
                    val amount = item.longOrNull("amountCents")?.takeIf { it in 50L..10_000L } ?: return@mapNotNull null
                    val transferredAt = item.stringOrNull("transferredAt") ?: return@mapNotNull null
                    TransferredTipRow(
                        bookingId = bookingId,
                        amountCents = amount,
                        currency = item.stringOrNull("currency") ?: "USD",
                        transferredAt = transferredAt,
                    )
                },
            )
        }
        val grossCompletedFareCents = summary.longOrNull("grossCompletedFareCents") ?: 0L
        return DriverEarnings(
            summary = EarningsSummary(
                currency = summary.stringOrNull("currency") ?: "USD",
                completedRideCount = summary.intOrNull("completedRideCount") ?: 0,
                grossCompletedFareCents = grossCompletedFareCents,
                description = summary.stringOrNull("description")
                    ?: "Gross completed fares; not take-home pay or a payout.",
                provisional = summary.boolean("provisional"),
                takeHomePayCents = summary.longOrNull("takeHomePayCents") ?: grossCompletedFareCents,
                estimatedStripeFeeCount = summary.intOrNull("estimatedStripeFeeCount") ?: 0,
                takeHomeDescription = summary.stringOrNull("takeHomeDescription")
                    ?: "Take-home pay after booking fees and Stripe fees. Rides without a recorded Stripe fee use an estimate. Not a payout.",
            ),
            transferredTips = transferredTips,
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
                    bookingFeeCents = item.longOrNull("bookingFeeCents") ?: 0L,
                    stripeFeeCents = item.longOrNull("stripeFeeCents") ?: 0L,
                    stripeFeeEstimated = item.booleanOrNull("stripeFeeEstimated") ?: true,
                    pickupFeeCents = item.longOrNull("pickupFeeCents") ?: 0L,
                    takeHomePayCents = item.longOrNull("takeHomePayCents") ?: amount,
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

    suspend fun resolveHomeBase(place: PlaceSuggestion): PlaceSuggestion {
        if (!place.placeId.startsWith("gp_")) return place
        val details = request("/api/address/details?id=${place.placeId.encodeURLParameter()}", authRequired = false)
        return PlaceSuggestion(place.placeId, details.stringOrNull("label") ?: place.label,
            requireNotNull(details.doubleOrNull("latitude")), requireNotNull(details.doubleOrNull("longitude")))
    }

    suspend fun loadMapImage(viewport: String): ByteArray? {
        val response = rawRequest("/api/map/static?$viewport", Method.GET, authRequired = false)
        if (response.status.value == 204) return null
        check(response.status.isSuccess())
        return response.body<ByteArray>()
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
            throw ApiException(errorObject?.stringOrNull("code") ?: payload?.stringOrNull("code"), message.take(300))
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
            boardingPinRequired = item.boolean("boardingPinRequired", "boarding_pin_required"),
            requestedDriverName = item.stringOrNull("requestedDriverName", "requested_driver_name")
                ?.trim()?.takeIf(String::isNotEmpty),
            driverName = item.stringOrNull("driverName", "driver_name")?.trim()?.takeIf(String::isNotEmpty),
            dispatchStatus = item.stringOrNull("dispatchStatus", "dispatch_status")?.trim()?.takeIf(String::isNotEmpty),
            dispatchMessage = item.stringOrNull("dispatchMessage", "dispatch_message")?.trim()?.takeIf(String::isNotEmpty),
            cancellationReason = item.stringOrNull("cancellationReason", "cancellation_reason")?.trim()?.takeIf(String::isNotEmpty),
            distanceMiles = item.doubleOrNull("distanceMiles", "distance_miles")
                ?.takeIf { it.isFinite() && it in 0.0..4_000.0 },
            durationMinutes = item.doubleOrNull("durationMinutes", "duration_minutes")
                ?.takeIf { it.isFinite() && it in 0.0..86_400.0 },
            hasRated = item.boolean("hasRated", "has_rated"),
            myRatingStars = item.intOrNull("myRatingStars", "my_rating_stars")?.takeIf { it in 1..5 },
            waitStartedAt = item.stringOrNull("wait_started_at", "waitStartedAt"),
            waitSeconds = (item.intOrNull("wait_seconds", "waitSeconds") ?: 0).coerceIn(0, 86_400),
            waitRatePerMinute = item.doubleOrNull("wait_rate_per_minute", "waitRatePerMinute"),
            waitFeeCents = (item.intOrNull("wait_fee_cents", "waitFeeCents") ?: 0).coerceIn(0, 100_000),
            driverOnOtherRideAt = item.stringOrNull("driver_on_other_ride_at", "driverOnOtherRideAt"),
            pickupDistanceMiles = item.doubleOrNull("pickup_distance_miles", "pickupDistanceMiles"),
            pickupRatePerMile = item.doubleOrNull("pickup_rate_per_mile", "pickupRatePerMile") ?: 0.25,
            pickupFeeCents = (item.intOrNull("pickup_fee_cents", "pickupFeeCents") ?: 0).coerceIn(0, 100_000),
            pickupFeeApprovedAt = item.stringOrNull("pickup_fee_approved_at", "pickupFeeApprovedAt"),
            extraTime = item.boolean("extra_time_v1"),
            rideStartedAt = item.stringOrNull("in_progress_at"),
            pauseSeconds = item.intOrNull("travel_pause_seconds") ?: 0,
            extraSeconds = item.intOrNull("extra_travel_seconds") ?: 0,
            extraCents = item.intOrNull("extra_time_cents") ?: 0,
            extraPaidAt = item.stringOrNull("extra_time_paid_at"),
            extraFailed = item.boolean("extra_time_failed"),
            extraRefund = item.intOrNull("extra_time_refunded_cents") ?: 0,
            serverClockOffset = item.longOrNull("serverTimeMs")?.minus(System.currentTimeMillis()) ?: 0L,
            offerBase = item.objOrNull("offerBase")?.let(::driverOfferPayOrNull),
        )
    }

    private fun paymentIntent(item: JsonObject, expectedTip: Boolean): PaymentIntentDetails {
        val id = item.stringOrNull("paymentIntentId")?.takeIf { it.length in 8..100 }
            ?: throw IllegalStateException("Stripe did not return a valid payment request.")
        val clientSecret = item.stringOrNull("clientSecret")?.takeIf {
            it.length in 30..512 && it.startsWith("pi_") && "_secret_" in it
        } ?: throw IllegalStateException("Stripe did not return a valid payment request.")
        val test = item.booleanOrNull("testMode") ?: error("Missing payment environment.")
        val publishableKey = item.stringOrNull("publishableKey") ?: error("Missing payment key.")
        require(paymentConfig.stripePaymentsEnabled && test == paymentConfig.stripeTestMode &&
            publishableKey == paymentConfig.stripePublishableKey && publishableKey.length in 28..255 &&
            publishableKey.startsWith(if (test) "pk_test_" else "pk_live_") &&
            clientSecret.startsWith(id + "_secret_") && (!expectedTip || test)) { "Payment configuration changed. Reopen Steadlane." }
        val amountCents = item.intOrNull("amountCents")?.takeIf { it in 1..100_000_000 }
            ?: throw IllegalStateException("Stripe returned an invalid payment amount.")
        if (expectedTip && amountCents !in 50..10_000) {
            throw IllegalStateException("Stripe returned a tip outside the allowed range.")
        }
        val currency = item.stringOrNull("currency")?.lowercase()?.takeIf { it == "usd" }
            ?: throw IllegalStateException("Stripe returned an unsupported payment currency.")
        val tipId = item.stringOrNull("tipId")?.takeIf(::isUuid)
        if (expectedTip && tipId == null) throw IllegalStateException("Stripe did not return a valid tip payment.")
        if (!expectedTip && tipId != null) throw IllegalStateException("Stripe returned an invalid ride payment.")
        val savedStatus = if (item.boolean("savedPaymentMethodSelected")) {
            item.stringOrNull("status")?.takeIf { it in setOf("requires_action", "requires_capture", "succeeded") }
                ?: error("Invalid saved card status.")
        } else null
        return PaymentIntentDetails(id, clientSecret, publishableKey, amountCents, currency, test, tipId, savedStatus)
    }

    private fun supportConversation(item: JsonObject): SupportConversation? {
        val id = item.stringOrNull("id")?.takeIf(::isUuid) ?: return null
        val status = item.stringOrNull("status")?.takeIf { it in SUPPORT_STATUSES } ?: return null
        val updatedAt = item.stringOrNull("updatedAt") ?: return null
        if (runCatching { Instant.parse(updatedAt) }.isFailure) return null
        val bookingId = item.stringOrNull("bookingId")?.takeIf(::isUuid)
        val messages = item.array("messages").take(200).mapNotNull { value ->
            val message = value.objectOrNull() ?: return@mapNotNull null
            val messageId = message.stringOrNull("id")?.takeIf(::isUuid) ?: return@mapNotNull null
            val role = message.stringOrNull("role")?.takeIf { it in SUPPORT_MESSAGE_ROLES } ?: return@mapNotNull null
            val content = message.stringOrNull("content")?.takeIf { it.length <= 4_000 } ?: return@mapNotNull null
            val createdAt = message.stringOrNull("createdAt") ?: return@mapNotNull null
            if (runCatching { Instant.parse(createdAt) }.isFailure) return@mapNotNull null
            SupportConversationMessage(messageId, role, content, createdAt)
        }
        return SupportConversation(id, status, bookingId, updatedAt, status == "escalated", messages)
    }

    private fun driverDirectoryProfile(item: JsonObject, assignedRideProfile: Boolean = false): DriverDirectoryProfile {
        val visible = item.boolean("visible")
        val displayName = item.stringOrNull("displayName", "display_name")?.trim()?.takeIf { it.length in 2..120 }
            ?: ""
        val hometown = item.stringOrNull("hometown")?.trim()?.takeIf { it.length <= 100 }.orEmpty()
        val languages = stringList(item["languages"], 10, 50).orEmpty()
        val vehicle = item.objOrNull("vehicle")?.let(::driverVehicle) ?: DriverVehicle("", "", "")
        val story = item.stringOrNull("drivingStory", "driving_story")?.takeIf { it.length <= MAX_DRIVER_STORY_LENGTH }.orEmpty()
        val plate = item.stringOrNull("licensePlate", "license_plate")?.trim()?.takeIf { it.length <= 16 }.orEmpty()
        val photoAvailable = item.boolean("photoAvailable", "photo_available")
        val photoUrl = if (assignedRideProfile) {
            item.stringOrNull("photoUrl", "photo_url")?.let { url ->
                validateSignedDriverPhotoUrl(url, upload = false)
                url
            }
        } else null
        return DriverDirectoryProfile(visible, displayName, hometown, languages, vehicle, story, plate, photoAvailable, photoUrl)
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
            stopWaitPerMinute = item.doubleOrNull("stopWaitPerMinute") ?: 0.30,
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
            rates.stopWaitPerMinute,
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

    private fun driverAccessApplication(value: JsonElement?): MyDriverAccessApplication? {
        val item = value.objectOrNull() ?: return null
        val id = item.stringOrNull("id")?.takeIf(::isUuid) ?: return null
        val status = item.stringOrNull("status")?.takeIf { it in DRIVER_ACCESS_ROW_STATUSES } ?: return null
        val submittedAt = item.stringOrNull("submittedAt") ?: return null
        if (runCatching { Instant.parse(submittedAt) }.isFailure) return null
        if (!item.containsKey("reviewedAt") || !item.containsKey("attestedAt")) return null
        val reviewedAt = item.stringOrNull("reviewedAt")
        if (reviewedAt != null && runCatching { Instant.parse(reviewedAt) }.isFailure) return null
        val submissionCount = item.intOrNull("submissionCount")?.takeIf { it in 1..1_000_000 } ?: return null
        val checksAttested = item.booleanOrNull("checksAttested") ?: return null
        val attestedAt = item.stringOrNull("attestedAt")
        if (attestedAt != null && runCatching { Instant.parse(attestedAt) }.isFailure) return null
        if (checksAttested != (status == "approved") || checksAttested != (attestedAt != null)) return null
        val historyRows = item["history"] as? JsonArray ?: return null
        if (historyRows.size > DRIVER_ACCESS_HISTORY_LIMIT) return null
        val history = historyRows.map { event ->
            driverAccessApplicationEvent(event, submissionCount)
                ?: return null
        }
        val historyHasMore = item.booleanOrNull("historyHasMore") ?: return null
        return MyDriverAccessApplication(
            id = id,
            status = status,
            submittedAt = submittedAt,
            reviewedAt = reviewedAt,
            submissionCount = submissionCount,
            checksAttested = checksAttested,
            attestedAt = attestedAt,
            history = history,
            historyHasMore = historyHasMore,
        )
    }

    private fun driverAccessApplicationEvent(
        value: JsonElement?,
        submissionCount: Int,
    ): DriverAccessApplicationEvent? {
        val item = value.objectOrNull() ?: return null
        val status = item.stringOrNull("status")?.takeIf { it in DRIVER_ACCESS_EVENT_STATUSES } ?: return null
        val submissionNumber = item.intOrNull("submissionNumber")
            ?.takeIf { it in 1..submissionCount } ?: return null
        val createdAt = item.stringOrNull("createdAt") ?: return null
        if (runCatching { Instant.parse(createdAt) }.isFailure) return null
        if (!item.containsKey("attestedAt")) return null
        val checksAttested = item.booleanOrNull("checksAttested") ?: return null
        val attestedAt = item.stringOrNull("attestedAt")
        if (attestedAt != null && runCatching { Instant.parse(attestedAt) }.isFailure) return null
        if (checksAttested != (status == "approved") || checksAttested != (attestedAt != null)) return null
        return DriverAccessApplicationEvent(status, submissionNumber, createdAt, checksAttested, attestedAt)
    }

    private fun adminDriverAccessApplication(value: JsonElement?): AdminDriverAccessApplication? {
        val item = value.objectOrNull() ?: return null
        val id = item.stringOrNull("id")?.takeIf(::isUuid) ?: return null
        val accountId = item.stringOrNull("accountId")?.takeIf(::isUuid) ?: return null
        val status = item.stringOrNull("status")?.takeIf { it in DRIVER_ACCESS_ROW_STATUSES } ?: return null
        val submittedAt = item.stringOrNull("submittedAt") ?: return null
        val createdAt = item.stringOrNull("createdAt") ?: return null
        if (runCatching { Instant.parse(submittedAt) }.isFailure || runCatching { Instant.parse(createdAt) }.isFailure) return null
        if (
            listOf("reviewedAt", "emailConfirmedAt", "attestedAt", "attestedBy", "email", "fullName")
                .any { !item.containsKey(it) }
        ) return null
        val reviewedAt = item.stringOrNull("reviewedAt")
        val emailConfirmedAt = item.stringOrNull("emailConfirmedAt")
        val attestedAt = item.stringOrNull("attestedAt")
        if (listOfNotNull(reviewedAt, emailConfirmedAt, attestedAt).any { runCatching { Instant.parse(it) }.isFailure }) return null
        val checksAttested = item.booleanOrNull("checksAttested") ?: return null
        val attestedBy = item.stringOrNull("attestedBy")
        if (attestedBy != null && !isUuid(attestedBy)) return null
        if (
            checksAttested != (status == "approved") ||
            checksAttested != (attestedAt != null) ||
            checksAttested != (attestedBy != null)
        ) return null
        val email = item.stringOrNull("email")
        val fullName = item.stringOrNull("fullName")
        if (email != null && email.length !in 1..320) return null
        if (fullName != null && fullName.length !in 2..120) return null
        return AdminDriverAccessApplication(
            id = id,
            accountId = accountId,
            email = email,
            fullName = fullName,
            status = status,
            submittedAt = submittedAt,
            reviewedAt = reviewedAt,
            emailConfirmedAt = emailConfirmedAt,
            createdAt = createdAt,
            checksAttested = checksAttested,
            attestedAt = attestedAt,
            attestedBy = attestedBy,
        )
    }

    private fun requiredObject(parent: JsonObject, key: String): JsonObject = parent.objOrNull(key)
        ?: throw IllegalStateException("Steadlane returned an incomplete response.")

    private fun validateSignedDriverPhotoUrl(value: String, upload: Boolean) {
        val expectedHost = runCatching { URI(supabaseUrl).host }.getOrNull()
            ?: throw IllegalStateException("Steadlane returned an invalid private photo link.")
        validateSignedDriverPhotoUrl(value, upload, expectedHost)
    }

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
        private val PAYMENT_METHODS = setOf("card", "cash", "paypal", "venmo", "venmo_manual", "cash_app", "zelle")
        const val BOOKING_TERMS_VERSION = "2026-12-28"
        private val TERMS_VERSION_PATTERN = Regex("^[0-9]{4}-[0-9]{2}-[0-9]{2}$")
        private val TIP_STATUSES = setOf("pending", "transfer_pending", "transferred", "failed", "refunded", "reconciliation_required")
        private val SUPPORT_STATUSES = setOf("open", "escalated", "resolved")
        private val SUPPORT_MESSAGE_ROLES = setOf("user", "assistant", "owner")
        private val DRIVER_ACCESS_STATUSES = setOf("pending", "approved", "declined", "all")
        private val DRIVER_ACCESS_ROW_STATUSES = setOf("pending", "approved", "declined")
        private val DRIVER_ACCESS_EVENT_STATUSES = DRIVER_ACCESS_ROW_STATUSES + "submitted"
        private const val DRIVER_ACCESS_PAGE_SIZE = 25
        private const val DRIVER_ACCESS_HISTORY_LIMIT = 40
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

private const val MAX_DRIVER_STORY_LENGTH = 500
private const val MAX_SAFE_COUNT = 10_000_000
private const val MIN_DRIVER_PHOTO_BYTES = 1
private const val MAX_DRIVER_PHOTO_BYTES = 2 * 1024 * 1024
private val DRIVER_PHOTO_CONTENT_TYPES = setOf("image/jpeg", "image/png", "image/webp")

private fun driverOfferPayOrNull(item: JsonObject): DriverOfferPay? {
    val currency = item.stringOrNull("currency")?.uppercase()?.takeIf { it.matches(Regex("^[A-Z]{3}$")) }
        ?: return null
    fun leg(key: String, maxMiles: Double): DriverOfferLeg? {
        val source = item.objOrNull(key) ?: return null
        val distanceMiles = source.doubleOrNull("distanceMiles")
            ?.takeIf { it.isFinite() && it in 0.0..maxMiles } ?: return null
        val durationMinutes = source.doubleOrNull("durationMinutes")
            ?.takeIf { it.isFinite() && it in 0.0..100_000.0 } ?: return null
        val payCents = (source["payCents"] as? JsonPrimitive)?.longOrNull
            ?.takeIf { it in 0L..100_000_000L } ?: return null
        fun optionalRate(name: String): Long? {
            val element = source[name]
            if (element == null || element is JsonNull) return null
            val value = (element as? JsonPrimitive)?.longOrNull ?: throw IllegalArgumentException()
            return value.takeIf { it in 0L..100_000_000L } ?: throw IllegalArgumentException()
        }
        val perMile = try {
            optionalRate("payPerMileCents")
        } catch (_: IllegalArgumentException) {
            return null
        }
        val perHour = try {
            optionalRate("payPerHourCents")
        } catch (_: IllegalArgumentException) {
            return null
        }
        return DriverOfferLeg(distanceMiles, durationMinutes, payCents, perMile, perHour)
    }
    fun cents(key: String): Long? = (item[key] as? JsonPrimitive)?.longOrNull
        ?.takeIf { it in 0L..100_000_000L }
    val fareCents = cents("fareCents") ?: return null
    val bookingFeeCents = cents("bookingFeeCents") ?: return null
    val stripeFeeCents = cents("stripeFeeCents") ?: return null
    val feesCents = cents("feesCents") ?: return null
    val pickupFeeCents = cents("pickupFeeCents") ?: return null
    val pickupFeeApproved = (item["pickupFeeApproved"] as? JsonPrimitive)?.booleanOrNull
        ?: return null
    val pickup = leg("pickup", 5_000.0) ?: return null
    val trip = leg("trip", 5_000.0) ?: return null
    val total = leg("total", 10_000.0) ?: return null
    return DriverOfferPay(
        currency = currency,
        fareCents = fareCents,
        bookingFeeCents = bookingFeeCents,
        stripeFeeCents = stripeFeeCents,
        feesCents = feesCents,
        pickupFeeCents = pickupFeeCents,
        pickupFeeApproved = pickupFeeApproved,
        pickup = pickup,
        trip = trip,
        total = total,
    )
}

private fun driverVehicle(item: JsonObject): DriverVehicle {
    fun field(vararg keys: String): String = item.stringOrNull(*keys)?.trim()?.takeIf { it.length <= 80 }.orEmpty()
    return DriverVehicle(field("make"), field("model"), field("color"))
}

private fun validVehicle(vehicle: DriverVehicle): Boolean =
    vehicle.make.length in 1..80 && vehicle.model.length in 1..80 && vehicle.color.length in 1..80 &&
        listOf(vehicle.make, vehicle.model, vehicle.color).none { it.any(Char::isISOControl) }

private fun normalizeLanguages(values: List<String>): List<String> = values.asSequence()
    .map(String::trim)
    .filter { it.length in 2..50 && it.none(Char::isISOControl) }
    .distinctBy(String::lowercase)
    .take(10)
    .toList()

private fun stringList(value: JsonElement?, maxItems: Int, maxLength: Int): List<String>? {
    val array = value as? JsonArray ?: return null
    if (array.size > maxItems) return null
    val values = array.map { element ->
        element.jsonPrimitive.contentOrNull?.trim()?.takeIf { it.length in 2..maxLength && it.none(Char::isISOControl) }
            ?: return null
    }
    return normalizeLanguages(values)
}

private fun validateSignedDriverPhotoUrl(value: String, upload: Boolean, expectedHost: String) {
    val uri = runCatching { URI(value) }.getOrNull()
        ?: throw IllegalStateException("Steadlane returned an invalid private photo link.")
    val host = uri.host?.lowercase().orEmpty()
    val expectedPath = if (upload) "/storage/v1/object/upload/sign/" else "/storage/v1/object/sign/"
    require(
        uri.scheme == "https" && host == expectedHost.lowercase() && host.matches(Regex("^[a-z0-9-]+\\.supabase\\.co$")) &&
            uri.port in listOf(-1, 443) && uri.userInfo == null && uri.fragment == null &&
            uri.path.startsWith(expectedPath) && uri.rawQuery?.contains("token=") == true && value.length <= 4_096,
    ) { "Steadlane returned an invalid private photo link." }
}
