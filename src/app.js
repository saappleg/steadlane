import { travelTime, elapsedLabel } from "./travel-time.js?v=32";
import { createAuthClient } from "./auth.js?v=32";
import { getLocale, quickMessageText as localizedQuickMessageText, t } from "./i18n.js";
import { createBookingApi } from "./booking-api.js?v=36";
import { createRouteMap } from "./map.js?v=35";

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

const appShell = $("#app-shell");
const authView = $("#auth-view");
const passengerView = $("#passenger-view");
const driverView = $("#driver-view");
const siteNav = $("#site-nav");
const accountLabel = $("#account-label");
const driverNavButton = $("#nav-driver");
const customerModeButton = $("#nav-mode-customer");
const driverModeButton = $("#nav-mode-driver");
const portalModeButtons = [customerModeButton, driverModeButton];
const passengerNavButtons = [$("#nav-booking"), $("#nav-history")];
const authMessage = $("#auth-message");
const offlineNotice = $("#offline-notice");
const loginEmailInput = $("#login-email");
const passwordRecoveryPanel = $("#password-recovery-panel");
const signInButton = $("#nav-signin");
const signOutButton = $("#sign-out-button");
const ownerAccountManager = $("#owner-account-manager");
const ownerAccountSearchForm = $("#owner-account-search-form");
const ownerAccountSearchInput = $("#owner-account-search");
const ownerAccountList = $("#owner-account-list");
const ownerAccountRowTemplate = $("#owner-account-row-template");
const ownerDriverAccessManager = $("#owner-driver-access-manager");
const ownerDriverAccessSearchForm = $("#owner-driver-access-search-form");
const ownerDriverAccessSearchInput = $("#owner-driver-access-search");
const ownerDriverAccessStatusFilter = $("#owner-driver-access-status-filter");
const ownerDriverAccessList = $("#owner-driver-access-list");
const ownerDriverAccessRowTemplate = $("#owner-driver-access-row-template");
const ownerSupportManager = $("#owner-support-manager");
const ownerOperationsManager = $("#owner-operations-manager");
const ownerCashAppManager = $("#owner-cash-app-manager");
const ownerLoyaltyManager = $("#owner-loyalty-manager");
const accountPrivacyManager = $("#account-privacy-manager");
const driverAccessNavButton = $("#nav-driver-access");
const rewardsNavButton = $("#nav-rewards");

const pickupInput = $("#pickup");
const destinationInput = $("#destination");
const pickupTimeInput = $("#pickup-time");
const passengersInput = $("#passengers");
const paymentMethodSelect = $("#payment-method");
const cardPaymentOption = $("#payment-method-card");
const paymentMethodOptions = Object.freeze({
  cash: $("#payment-method-cash"),
  wallet: $("#payment-method-wallet"),
  paypal: $("#payment-method-paypal"),
  venmo: $("#payment-method-venmo"),
  venmo_manual: $("#payment-method-venmo-manual"),
  cash_app: $("#payment-method-cash-app"),
  zelle: $("#payment-method-zelle"),
});
const rideForm = $("#ride-form");
const rideFormError = $("#ride-form-error");
const routeStatus = $("#route-status");
const routeLoading = $("#route-loading");
const routeError = $("#route-error");
const routeResult = $("#route-result");
const quoteEmpty = $("#quote-empty");
const quoteHeading = $("#quote-heading");
const pickupFieldError = $("#pickup-error");
const destinationFieldError = $("#destination-error");
const recentPlacesSection = $("#recent-places");
const recentPlacesList = $("#recent-places-list");
const savedPlacesList = $("#saved-places-list");
const savedPlacesEmpty = $("#saved-places-empty");
const savedPlacesForm = $("#saved-places-form");
const savedPlacesAddButton = $("#saved-places-add");
const savedPlacesStatus = $("#saved-places-status");
const savedPlaceShortcuts = $("#saved-place-shortcuts");
const savedPlaceShortcutsList = $("#saved-place-shortcuts-list");
const quickPickupTimes = $("#quick-pickup-times");
const cvgPickupHint = $("#cvg-pickup-hint");
const shareTripButton = $("#share-trip-button");
const useMyLocationButton = $("#use-my-location-button");
const useMyLocationStatus = $("#use-my-location-status");
const navMoreButton = $("#nav-more-button");
const navMoreMenu = $("#nav-more-menu");
const headerMenuMedia = window.matchMedia("(max-width: 560px)");
const quoteLoading = $("#quote-loading");
const quoteError = $("#quote-error");
const quoteExpired = $("#quote-expired");
const quoteDetails = $("#quote-details");
const TERMS_VERSION = "2026-12-28";
const requestRideButton = $("#request-ride-button");
const termsAgreeCheckbox = $("#terms-agree");
const bookingStatus = $("#booking-status");
const bookingStatusMessage = $("#booking-status-message");
const cancelRideButton = $("#cancel-ride-button");
const payForRideButton = $("#pay-for-ride-button");
const payForPendingRideButton = $("#pay-for-pending-ride-button");
const routeMapElement = $("#route-map");
const mapLoading = $("#map-loading");
const mapError = $("#map-error");

const stopIndexes = [1, 2, 3];
const addressKinds = ["pickup", ...stopIndexes.map((index) => `stop-${index}`), "destination"];
const selectedPlaces = Object.fromEntries(addressKinds.map((kind) => [kind, null]));
const autocomplete = Object.fromEntries(addressKinds.map((kind) => [kind, {
  timer: null,
  controller: null,
  suggestions: [],
  activeIndex: -1,
  fullAddressAvailable: false,
  fullAddressSearching: false,
}]));

const currencyFormatters = new Map();
const stripeRedirectParams = new URLSearchParams(window.location.search);
const hasStripeRedirectParameters = ["payment_intent", "payment_intent_client_secret", "redirect_status"]
  .some((key) => stripeRedirectParams.has(key));
if (hasStripeRedirectParameters) {
  stripeRedirectParams.delete("payment_intent");
  stripeRedirectParams.delete("payment_intent_client_secret");
  stripeRedirectParams.delete("redirect_status");
  const cleanUrl = new URL(window.location.href);
  cleanUrl.search = stripeRedirectParams.toString();
  window.history.replaceState(null, "", `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`);
}
let pendingOwnerSupportConversationId = null;
const supportReviewParams = new URLSearchParams(window.location.search);
const supportReviewIds = supportReviewParams.getAll("supportReview");
if (supportReviewIds.length === 1 && isUuidValue(supportReviewIds[0])) {
  pendingOwnerSupportConversationId = supportReviewIds[0];
}
if (supportReviewParams.has("supportReview")) {
  supportReviewParams.delete("supportReview");
  const cleanUrl = new URL(window.location.href);
  cleanUrl.search = supportReviewParams.toString();
  window.history.replaceState(null, "", `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`);
}
let pendingDirectReturn = null;
const directReturnParams = new URLSearchParams(window.location.search);
const directReturnRide = directReturnParams.get("ride");
const directReturnOutcome = directReturnParams.get("direct");
if (isUuidValue(directReturnRide) && ["return", "cancel"].includes(directReturnOutcome)) {
  pendingDirectReturn = { bookingId: directReturnRide, outcome: directReturnOutcome };
  directReturnParams.delete("ride");
  directReturnParams.delete("direct");
  const cleanUrl = new URL(window.location.href);
  cleanUrl.search = directReturnParams.toString();
  window.history.replaceState(null, "", `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`);
}
const historyBookings = new Map();
const checkoutConfirmationPending = new Set();
const activeRideStatuses = new Set(["accepted", "assigned", "driver_en_route", "arrived", "in_progress"]);
const QUICK_MESSAGE_TEMPLATE_KEYS = Object.freeze([
  "at_pickup", "coming_out", "two_minutes", "on_my_way", "rideshare_zone", "at_door", "running_late", "waiting",
]);
const QUICK_MESSAGE_TEMPLATE_SET = new Set(QUICK_MESSAGE_TEMPLATE_KEYS);
const driverLocationMinimumIntervalMs = 5_500;
const nextRideStatuses = Object.freeze({
  accepted: "driver_en_route",
  assigned: "driver_en_route",
  driver_en_route: "arrived",
  arrived: "in_progress",
  in_progress: "completed",
});
let authClient = null;
let bookingApi = null;
let routeMap = null;
let trackingRouteMap = null;
let currentQuote = null;
let rebookSource = null;
let currentTrip = null;
let currentBooking = null;
let bookingIdempotencyKey = null;
let quoteRequestSequence = 0;
let sessionSequence = 0;
let authSubscription = null;
let isPasswordRecovery = false;
let quoteExpiryTimer = null;
let isRequestingBooking = false;
let isCancellingBooking = false;
let isLoadingHistory = false;
let isLoadingDriverQueue = false;
let isLoadingAvailability = false;
let driverAvailabilityLoaded = false;
let isSavingAvailability = false;
let signedInRole = null;
let activePortalMode = null;
let activePassengerPanel = "booking";
let sessionUserId = null;
let authSetupError = "";
let accountConfigurationUnavailable = false;
let bookingRequestsEnabled = false;
let stripePaymentsEnabled = false;
let stripeTestMode = false;
let stripePublishableKey = "";
let supabaseProjectUrl = "";
let rideLifecycleEnabled = false;
let driverTrackingEnabled = false;
let driverEarningsEnabled = false;
let supportTicketsEnabled = false;
let driverProfilesEnabled = false;
let driverRouteEstimatesEnabled = false;
let driverFeedbackEnabled = false;
let driverTipsEnabled = false;
let supportAssistantEnabled = false;
let rideMessagesEnabled = false;
let webPushPublicKey = null;
let webPushSyncPromise = null;
let webPushSavedSignature = null;
let weeklyBookingsEnabled = false;
let currentRecurringSeries = null;
let activeCheckoutBookingId = null;
let stripeJsPromise = null;
let activeStripePayment = null;
let walletEnabled = false;
let cashRidesEnabled = false;
let loyaltyEnabled = false;
let directPaymentsEnabled = false;
let paypalEnabled = false;
let venmoEnabled = false;
let venmoManualEnabled = false;
let cashAppEnabled = false;
let zelleEnabled = false;
const savedCardSelections = new Map();
let paymentPreferenceUserId = null;
let cashAppCashtag = "";
let cashAppPaymentLink = "";
let walletState = null;
let backupMethods = [];
let walletLoadSequence = 0;
let loyaltyState = null;
let loyaltyLoadSequence = 0;
let loyaltyPreview = null;
let loyaltyPreviewSequence = 0;
let isApplyingLoyalty = false;
let ownerLoyaltyData = null;
let isLoadingOwnerLoyalty = false;
let ownerLoyaltyRequestSequence = 0;
let ownerLoyaltyAction = null;
let selectedLoyaltyRiderId = null;
let ownerLoyaltySearchResults = [];
let ownerLoyaltySearchRequestSequence = 0;
let isLoadingOwnerLoyaltySearch = false;
let activeBackupSetup = null;
let activeExternalPayment = null;
let activeAssignedDriverBookingId = null;
let assignedDriverRequestSequence = 0;
let selectedTrackingBookingId = null;
let trackingRequestSequence = 0;
let trackingBookingInFlight = null;
let isLoadingDriverEarnings = false;
let isSubmittingSupport = false;
let driverLocationSession = null;
let supportRequestSequence = 0;
const cachedTrackingByBooking = new Map();
const RIDE_ALERTS_STORAGE_KEY = "steadlane.rideAlerts";
const RECENT_PLACES_STORAGE_KEY = "steadlane.recentPlaces.v1";
const RECENT_PLACES_LIMIT = 5;
const SAVED_PLACES_STORAGE_KEY = "steadlane.savedPlaces.v1";
const SAVED_PLACES_LIMIT = 6;
const SAVED_PLACES_LABEL_MAX_LENGTH = 30;
const LOYALTY_COUPON_CODE_PATTERN = /^[A-Z0-9][A-Z0-9_-]{3,23}$/;
const PINNED_FAVORITE_NAMES = Object.freeze(["home", "work"]);
const SUPPORT_INTRO_COPY = t("Send a message about your account or a ride. Ask Steadlane gives an automated reply and can send your message to the Steadlane owner. Contact Steadlane sends a support request directly to the Steadlane team.", "Envía un mensaje sobre tu cuenta o un viaje. Ask Steadlane da una respuesta automatizada y puede enviar tu mensaje al propietario de Steadlane. Contact Steadlane envía una solicitud de soporte directamente al equipo de Steadlane.");
const SUPPORT_CLOSED_INTRO_COPY = t("In-app support is not open yet. Email Steadlane from the address on your account. If someone is in immediate danger, call 911.", "El soporte en la app aún no está abierto. Escribe a Steadlane desde la dirección de tu cuenta. Si alguien está en peligro inmediato, llama al 911.");
let recentPlaces = [];
let savedPlaces = [];
let historyPlaceSave = null;
let historyPlaceSaveBusy = false;
const riderRatingStates = new Map();
const passengerSafetyByBooking = new Map();
const passengerSafetyRequests = new Set();
let driverOnline = null;
let driverOnlineBusy = false;
let driverOnlineTimer = null;
let driverOnlineGeneration = 0;
const quickMessagesByBooking = new Map();
const quickMessageRequests = new Set();
const quickMessageSending = new Set();
let isLoadingOwnerOperations = false;
let isRetryingOwnerOperation = false;
let ownerCashAppPayments = [];
let isLoadingOwnerCashAppPayments = false;
let ownerCashAppAction = null;
let ownerCashAppRequestSequence = 0;
let isExportingAccount = false;
const trackedQuoteKeys = new Set();
const trackedCompletedBookingIds = new Set();
let supportOpenedTracked = false;
const CLIENT_FUNNEL_EVENTS = new Set(["sign_in_started", "quote_shown", "ride_requested", "ride_completed", "support_opened"]);
const clientEventQueue = [];
const clientErrorKeys = new Set();
let clientEventTimer = null;
let clientEventFlushInFlight = false;
let pendingInstallPrompt = null;
let pendingInitialNavigation = readNavigationFromUrl();
const rideAlertStatusByBooking = new Map();
const rideAlertPickupFeeByBooking = new Map();
const cachedSupportBySelection = new Map();
let cachedDriverEarnings = null;
let preferredDriverId = null;
let customerDrivers = [];
let customerFavoriteIds = [];
let customerPreferenceRequestSequence = 0;
let isSavingCustomerFavorites = false;
let selectedCustomerProfileId = null;
let driverDirectoryLoaded = false;
let isLoadingDriverDirectory = false;
let isSavingDriverDirectory = false;
let isUploadingDriverPhoto = false;
let driverProfilePhotoAvailable = false;
let driverDirectoryRequestSequence = 0;
let driverDistanceFix = null;
let driverDistanceExpiryTimer = null;
let driverRouteRequestSequence = 0;
const driverRouteEstimates = new Map();
const driverRouteEstimateRequests = new Set();
const driverOfferRouteMaps = new Map();
const DRIVER_TAB_IDS = Object.freeze(["home", "earnings", "schedule", "settings"]);
const DRIVER_IDLE_MAP_VIEW = Object.freeze({ latitude: 39.1031, longitude: -84.5120, zoom: 11 });
let driverHomeMapController = null;
let activeDriverTab = "home";
const driverFeedbackItems = [];
let isLoadingDriverFeedback = false;
let driverFeedbackCursor = null;
let driverFeedbackRequestSequence = 0;
let supportConversationId = null;
let supportConversationStatus = "open";
let supportConversationMessages = [];
let pendingSupportAssistantMessage = null;
let pendingSupportAssistantDeliveryStatus = null;
let supportConversationRequestSequence = 0;
let isSubmittingAssistantMessage = false;
let isLoadingAssistantConversation = false;
let ownerSupportConversations = [];
let ownerSupportNextCursor = null;
let ownerSupportRequestSequence = 0;
let ownerSupportConversationSequence = 0;
let isLoadingOwnerSupport = false;
let activeOwnerSupportConversationId = null;
let isLoadingOwnerSupportConversation = false;
let isSubmittingOwnerSupportReply = false;
const tipStatusByBooking = new Map();
const tipRequestInFlight = new Set();
let currentDriverBookings = [];
let hasDriverQueueBaseline = false;
let previousPendingDriverOfferIds = new Set();
let driverOfferDialogReturnFocus = null;
let driverQueueRequestSequence = 0;
let pricingAdmin = false;
let isSavingOwnerRates = false;
let currentRateSchedule = null;
let isLoadingOwnerAccounts = false;
let ownerAccountsLoaded = false;
let ownerAccountSearch = "";
let ownerAccountNextCursor = null;
let ownerAccountRequestSequence = 0;
let currentDriverAccessApplication = null;
let isLoadingDriverAccessApplication = false;
let isSubmittingDriverAccessApplication = false;
let driverAccessApplicationRequestSequence = 0;
let isLoadingOwnerDriverAccessApplications = false;
let isReviewingOwnerDriverAccessApplication = false;
let ownerDriverAccessApplicationsLoaded = false;
let ownerDriverAccessApplicationStatus = "pending";
let ownerDriverAccessApplicationSearch = "";
let ownerDriverAccessApplicationNextCursor = null;
let ownerDriverAccessApplicationRequestSequence = 0;

function text(selector, value) {
  const element = $(selector);
  if (element) element.textContent = value;
}

function appLocale() {
  return getLocale() === "es" ? "es-US" : "en-US";
}

function hidden(selector, isHidden) {
  const element = $(selector);
  if (element) element.hidden = isHidden;
}

function setAuthMessage(message, kind = "info") {
  authMessage.textContent = message;
  authMessage.dataset.kind = kind;
}

function setFormError(element, message) {
  element.textContent = message;
  element.hidden = !message;
}

function errorMessage(error, fallback) {
  if (error instanceof Error && error.message.trim()) return error.message;
  if (typeof error === "string" && error.trim()) return error;
  return fallback;
}

function sanitizeClientEventText(value, maxLength = 200) {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\b(?:https?|wss?):\/\/[^\s]+/gi, "[redacted-url]")
    .replace(/[^\s@]+@[^\s@]+\.[^\s@]+/g, "[redacted-email]")
    .replace(/[A-Za-z0-9_-]{24,}/g, "[redacted]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function clientEventPath(value) {
  try {
    const url = new URL(value, window.location.origin);
    return url.origin === window.location.origin ? url.pathname.slice(0, 160) : "";
  } catch {
    return "";
  }
}

function scheduleClientEventFlush() {
  if (clientEventTimer !== null) return;
  clientEventTimer = window.setTimeout(() => {
    clientEventTimer = null;
    void flushClientEvents();
  }, 700);
}

function enqueueClientEvent(event) {
  if (!event || typeof event !== "object" || clientEventQueue.length >= 30) return;
  clientEventQueue.push(event);
  scheduleClientEventFlush();
}

function trackFunnelEvent(name) {
  if (!CLIENT_FUNNEL_EVENTS.has(name)) return;
  enqueueClientEvent({
    type: "funnel",
    name,
    path: window.location.pathname.slice(0, 160),
    at: new Date().toISOString(),
  });
}

function trackClientError(message, source = "") {
  const safeMessage = sanitizeClientEventText(message, 200);
  if (!safeMessage) return;
  const safeSource = clientEventPath(source);
  const key = `${safeMessage}|${safeSource}`;
  if (clientErrorKeys.has(key)) return;
  clientErrorKeys.add(key);
  enqueueClientEvent({
    type: "error",
    name: "client_error",
    message: safeMessage,
    source: safeSource || "client",
    path: window.location.pathname.slice(0, 160),
    at: new Date().toISOString(),
  });
}

async function flushClientEvents() {
  if (clientEventFlushInFlight || !navigator.onLine || !clientEventQueue.length) return;
  clientEventFlushInFlight = true;
  const batch = clientEventQueue.splice(0, 10);
  let networkFailure = false;
  try {
    await fetch("/api/client-events", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ events: batch }),
      credentials: "same-origin",
      cache: "no-store",
      keepalive: true,
    });
  } catch {
    networkFailure = true;
    if (clientEventQueue.length + batch.length <= 30) clientEventQueue.unshift(...batch);
  } finally {
    clientEventFlushInFlight = false;
    if (clientEventQueue.length && !networkFailure) scheduleClientEventFlush();
  }
}

function trackQuoteShown(quote) {
  const key = quote?.id || `${quote?.expiresAt || ""}:${quote?.route?.distanceMiles ?? ""}:${quote?.fare?.total ?? ""}`;
  if (!key || trackedQuoteKeys.has(key)) return;
  trackedQuoteKeys.add(key);
  trackFunnelEvent("quote_shown");
}

function resetOwnerAccountManager() {
  ownerAccountRequestSequence += 1;
  isLoadingOwnerAccounts = false;
  ownerAccountsLoaded = false;
  ownerAccountSearch = "";
  ownerAccountNextCursor = null;
  resetOwnerDriverAccessManager();
  if (!ownerAccountManager) return;
  ownerAccountManager.open = false;
  ownerAccountSearchInput.value = "";
  ownerAccountList.replaceChildren();
  ownerAccountList.hidden = true;
  ownerAccountList.setAttribute("aria-busy", "false");
  hidden("#owner-account-loading", true);
  hidden("#owner-account-empty", true);
  hidden("#owner-account-error", true);
  hidden("#owner-account-status", true);
  hidden("#owner-account-load-more", true);
  text("#owner-account-status", "");
  text("#owner-account-error", "");
  updateOwnerAccountControls();
}

function resetOwnerDriverAccessManager() {
  ownerDriverAccessApplicationRequestSequence += 1;
  isLoadingOwnerDriverAccessApplications = false;
  isReviewingOwnerDriverAccessApplication = false;
  ownerDriverAccessApplicationsLoaded = false;
  ownerDriverAccessApplicationStatus = "pending";
  ownerDriverAccessApplicationSearch = "";
  ownerDriverAccessApplicationNextCursor = null;
  if (!ownerDriverAccessManager) return;
  ownerDriverAccessManager.open = false;
  ownerDriverAccessSearchInput.value = "";
  ownerDriverAccessStatusFilter.value = "pending";
  ownerDriverAccessList.replaceChildren();
  ownerDriverAccessList.hidden = true;
  ownerDriverAccessList.setAttribute("aria-busy", "false");
  hidden("#owner-driver-access-loading", true);
  hidden("#owner-driver-access-empty", true);
  hidden("#owner-driver-access-error", true);
  hidden("#owner-driver-access-queue-status", true);
  hidden("#owner-driver-access-refresh", true);
  hidden("#owner-driver-access-retry", true);
  hidden("#owner-driver-access-load-more", true);
  text("#owner-driver-access-error", "");
  text("#owner-driver-access-queue-status", "");
  updateOwnerDriverAccessControls();
}

function resetDriverAccessApplicationState() {
  driverAccessApplicationRequestSequence += 1;
  isLoadingDriverAccessApplication = false;
  isSubmittingDriverAccessApplication = false;
  currentDriverAccessApplication = null;
  text("#driver-access-request-state", "");
  text("#driver-access-application-error", "");
  text("#driver-access-application-submit-error", "");
  text("#driver-access-application-submit-status", "");
  $("#driver-access-history-list").replaceChildren();
  $("#driver-access-history-list").hidden = true;
  for (const selector of [
    "#driver-access-application-loading",
    "#driver-access-application-error",
    "#driver-access-application-retry",
    "#driver-access-request-state",
    "#driver-access-history-empty",
    "#driver-access-history-more",
    "#driver-access-application-submit-loading",
    "#driver-access-application-submit-error",
    "#driver-access-application-submit-status",
    "#driver-access-application-submit",
    "#driver-access-refresh-account",
  ]) hidden(selector, true);
  $("#driver-access-application-submit").disabled = false;
  $("#driver-access-refresh-account").disabled = false;
}

function formatter(currencyCode = "USD") {
  if (!currencyFormatters.has(currencyCode)) {
    try {
      currencyFormatters.set(
        currencyCode,
        new Intl.NumberFormat(appLocale(), {
          style: "currency",
          currency: currencyCode,
        }),
      );
    } catch {
      currencyFormatters.set(
        currencyCode,
        new Intl.NumberFormat(appLocale(), {
          style: "currency",
          currency: "USD",
        }),
      );
    }
  }
  return currencyFormatters.get(currencyCode);
}

function formatCurrency(value, currencyCode = "USD") {
  return formatter(currencyCode).format(value);
}

function formatPickupTime(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return t("Time not available", "Hora no disponible");
  return new Intl.DateTimeFormat(appLocale(), {
    timeZone: EASTERN_TIME_ZONE,
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  }).format(date);
}

const EASTERN_TIME_ZONE = "America/New_York";

function easternParts(date) {
  const values = new Intl.DateTimeFormat("en-US", {
    timeZone: EASTERN_TIME_ZONE,
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  return Object.fromEntries(values.filter((part) => part.type !== "literal").map((part) => [part.type, Number(part.value)]));
}

function toEasternDateInput(date) {
  const parts = easternParts(date);
  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

function toEasternDateTimeInput(date) {
  const parts = easternParts(date);
  return `${toEasternDateInput(date)}T${String(parts.hour).padStart(2, "0")}:${String(parts.minute).padStart(2, "0")}`;
}

function setMinimumPickupTime() {
  const now = new Date();
  const minimum = new Date(now.getTime() + 5 * 60 * 1000);
  const defaultPickup = new Date(now.getTime() + 60 * 60 * 1000);
  pickupTimeInput.min = toEasternDateTimeInput(minimum);
  if (!pickupTimeInput.value) pickupTimeInput.value = toEasternDateTimeInput(defaultPickup);
  const startDate = toEasternDateInput(defaultPickup);
  $("#recurrence-start").value ||= startDate;
  $("#recurrence-end").value ||= startDate;
  $("#recurrence-time").value ||= toEasternDateTimeInput(defaultPickup).slice(11, 16);
}

function syncQuickPickupControls() {
  const pinOption = $("#boarding-pin-option");
  if (pinOption) pinOption.hidden = $("#repeat-weekly-toggle")?.checked === true;
  if (pinOption?.hidden) {
    $("#boarding-pin-opt-in").checked = false;
    syncBoardingPinField();
  }
  if (!quickPickupTimes) return;
  const recurring = $("#repeat-weekly-toggle")?.checked === true;
  quickPickupTimes.hidden = !bookingRequestsEnabled || recurring;
}

function syncBoardingPinField() {
  const enabled = $("#boarding-pin-opt-in")?.checked === true;
  const field = $("#boarding-pin-field");
  const input = $("#boarding-pin-value");
  if (!field || !input) return;
  field.hidden = !enabled;
  input.disabled = !enabled;
  input.required = enabled;
  if (!enabled) input.value = "";
}

$("#boarding-pin-opt-in")?.addEventListener("change", syncBoardingPinField);

function syncCvgPickupHint() {
  if (!cvgPickupHint) return;
  const airportPattern = /\bCVG\b|Cincinnati\/Northern Kentucky International Airport/i;
  const show = [selectedPlaces.pickup?.label, selectedPlaces.destination?.label]
    .some((label) => typeof label === "string" && airportPattern.test(label));
  cvgPickupHint.hidden = !show;
  if (show) {
    cvgPickupHint.textContent = t("Flying in? Choose a pickup time at least 20 minutes after landing.", "¿Llegas en avión? Elige una hora de recogida al menos 20 minutos después de aterrizar.");
  }
}

function setQuickPickupTime(offsetMinutes) {
  const now = Date.now();
  const minimum = now + 5 * 60 * 1000;
  const fiveMinutes = 5 * 60 * 1000;
  const target = Math.ceil((now + Math.max(0, offsetMinutes) * 60 * 1000) / fiveMinutes) * fiveMinutes;
  const chosen = Math.max(target, Math.ceil(minimum / fiveMinutes) * fiveMinutes);
  pickupTimeInput.min = toEasternDateTimeInput(new Date(minimum));
  pickupTimeInput.value = toEasternDateTimeInput(new Date(chosen));
  pickupTimeInput.setCustomValidity("");
  invalidateRouteAndQuote(t("Pickup time changed. Get a new route and fare before requesting a ride.", "Cambió la hora de recogida. Obtén una ruta y tarifa nuevas antes de solicitar un viaje."));
  routeStatus.textContent = t(`Pickup time set to ${formatPickupTime(new Date(chosen))}.`, `Hora de recogida establecida en ${formatPickupTime(new Date(chosen))}.`);
}

function showAuthView(message = "") {
  $("#boarding-pin-opt-in").checked = false;
  syncBoardingPinField();
  stopDriverOnline();
  signedInRole = null;
  activePortalMode = null;
  for (const id of ["backup-card-dialog", "external-payment-dialog"]) {
    const dialog = $(`#${id}`);
    if (dialog?.open) dialog.close();
  }
  resetWalletData();
  hidden("#wallet-error", true);
  hidden("#wallet-status", true);
  updatePortalModeControls();
  syncRequiredNotificationsGate();
  authView.hidden = false;
  passengerView.hidden = true;
  driverView.hidden = true;
  siteNav.hidden = true;
  accountLabel.hidden = true;
  signInButton.hidden = true;
  signOutButton.hidden = true;
  hidden("#owner-operations-manager", true);
  hidden("#account-privacy-manager", true);
  appShell.dataset.portalMode = "auth";
  appShell.dataset.authState = "signed-out";
  syncHeaderMenu();
  setAuthMessage(authSetupError || message, authSetupError ? "error" : "info");
}

function isCustomerMode() {
  return signedInRole === "passenger" ||
    (signedInRole === "driver" && activePortalMode === "customer");
}

function updatePortalModeControls() {
  const driverAccount = signedInRole === "driver";
  for (const button of portalModeButtons) {
    const selected = driverAccount && button.dataset.portalMode === activePortalMode;
    button.hidden = !driverAccount;
    button.classList.toggle("is-active", selected);
    button.setAttribute("aria-pressed", String(selected));
  }
  syncHeaderMenu();
  syncDriverAlertsControl();
}

function isUuidValue(value) {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

function supportConversationStorageKey(userId = sessionUserId) {
  return isUuidValue(userId) ? "steadlane:support-conversation:" + userId : null;
}

function clearAssignedDriverProfile() {
  assignedDriverRequestSequence += 1;
  activeAssignedDriverBookingId = null;
  const dialog = $("#assigned-driver-profile-dialog");
  if (dialog?.open) dialog.close();
  const photo = $("#assigned-driver-dialog-photo");
  if (photo) {
    photo.removeAttribute("src");
    photo.hidden = true;
  }
  for (const selector of [
    "#assigned-driver-dialog-name", "#assigned-driver-dialog-vehicle", "#assigned-driver-dialog-plate",
    "#assigned-driver-dialog-hometown", "#assigned-driver-dialog-languages", "#assigned-driver-dialog-story",
    "#assigned-driver-dialog-error",
  ]) text(selector, "");
  hidden("#assigned-driver-dialog-loading", true);
  hidden("#assigned-driver-dialog-content", true);
  hidden("#assigned-driver-dialog-details", true);
  hidden("#assigned-driver-dialog-error", true);
  hidden("#assigned-driver-dialog-retry", true);
}

function clearSupportAssistantState({ clearStored = false } = {}) {
  supportConversationRequestSequence += 1;
  isLoadingAssistantConversation = false;
  isSubmittingAssistantMessage = false;
  pendingSupportAssistantMessage = null;
  if (clearStored) {
    const key = supportConversationStorageKey();
    if (key) {
      try {
        sessionStorage.removeItem(key);
      } catch {
        // Conversation state still clears in memory when session storage is unavailable.
      }
    }
  }
  supportConversationId = null;
  supportConversationStatus = "open";
  supportConversationMessages = [];
  pendingSupportAssistantDeliveryStatus = null;
  $("#support-assistant-messages").replaceChildren();
  $("#support-assistant-messages").hidden = true;
  $("#support-assistant-form").reset();
  $("#support-assistant-send").disabled = false;
  hidden("#support-assistant-loading", true);
  hidden("#support-assistant-error", true);
  hidden("#support-assistant-submit-error", true);
  hidden("#support-assistant-submit-status", true);
  hidden("#support-assistant-escalation", true);
}

function clearOwnerSupportState() {
  ownerSupportRequestSequence += 1;
  ownerSupportConversationSequence += 1;
  isLoadingOwnerSupport = false;
  isLoadingOwnerSupportConversation = false;
  isSubmittingOwnerSupportReply = false;
  ownerSupportConversations = [];
  ownerSupportNextCursor = null;
  activeOwnerSupportConversationId = null;
  $("#owner-support-list").replaceChildren();
  $("#owner-support-list").hidden = true;
  $("#owner-support-list").setAttribute("aria-busy", "false");
  hidden("#owner-support-loading", true);
  hidden("#owner-support-empty", true);
  hidden("#owner-support-error", true);
  const dialog = $("#owner-support-dialog");
  if (dialog?.open) dialog.close();
  $("#owner-support-dialog-messages").replaceChildren();
  $("#owner-support-dialog-messages").hidden = true;
  $("#owner-support-reply-form").reset();
  hidden("#owner-support-dialog-loading", true);
  hidden("#owner-support-dialog-error", true);
  hidden("#owner-support-dialog-retry", true);
  hidden("#owner-support-dialog-status", true);
  hidden("#owner-support-reply-form", true);
  hidden("#owner-support-reply-error", true);
  hidden("#owner-support-reply-status", true);
}

function setAddressFieldError(kind, message) {
  if (kind === "pickup") setFormError(pickupFieldError, message);
  else if (kind === "destination") setFormError(destinationFieldError, message);
}

function panelHeadingSelector(panelName) {
  if (panelName === "history") return "#history-heading";
  if (panelName === "rewards") return "#rewards-heading";
  if (panelName === "support") return "#support-heading";
  if (panelName === "driver-access") return "#driver-access-heading";
  return "#booking-heading";
}

function focusPanelHeading(selector) {
  const heading = $(selector);
  if (!heading) return;
  if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
  heading.scrollIntoView({ block: "start" });
  heading.focus({ preventScroll: true });
}

function revealQuoteEstimate() {
  if (!quoteHeading || !window.matchMedia("(max-width: 800px)").matches) return;
  if (!quoteHeading.hasAttribute("tabindex")) quoteHeading.setAttribute("tabindex", "-1");
  quoteHeading.scrollIntoView({ block: "start" });
  quoteHeading.focus({ preventScroll: true });
}

function readNavigationFromUrl() {
  const params = new URLSearchParams(window.location.search);
  const view = params.get("view");
  return {
    view: view === "driver" || view === "customer" ? view : null,
    panel: ["history", "support", "rewards", "driver-access"].includes(params.get("panel")) ? params.get("panel") : "booking",
  };
}

function navigationUrlFor({ view, panel, clearHash = false }) {
  const url = new URL(window.location.href);
  url.searchParams.delete("view");
  url.searchParams.delete("panel");
  if (view === "driver") url.searchParams.set("view", "driver");
  else if (signedInRole && panel && panel !== "booking") url.searchParams.set("panel", panel);
  if (clearHash) url.hash = "";
  return `${url.pathname}${url.search}${url.hash}`;
}

function syncNavigationUrl({ push = false, clearHash = false } = {}) {
  const view = signedInRole === "driver" && activePortalMode === "driver" ? "driver" : "customer";
  const next = navigationUrlFor({ view, panel: activePassengerPanel, clearHash });
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  if (next === current) return;
  if (push) window.history.pushState({ view, panel: activePassengerPanel }, "", next);
  else window.history.replaceState({ view, panel: activePassengerPanel }, "", next);
}

function handleNavigationPopState() {
  if (!signedInRole) return;
  if (notificationDeepLinkTarget()) {
    applyNotificationDeepLink();
    return;
  }
  const navigation = readNavigationFromUrl();
  if (signedInRole === "driver" && navigation.view === "driver") {
    showDriverView();
    focusPanelHeading("#driver-heading");
    return;
  }
  const panelName = navigation.panel === "driver-access" && signedInRole !== "passenger" ? "booking" : navigation.panel;
  activePassengerPanel = panelName;
  if (!isCustomerMode()) showCustomerView();
  else showPassengerPanel(panelName);
  focusPanelHeading(panelHeadingSelector(panelName));
  syncNavigationUrl({ push: false, clearHash: false });
}

function closeHeaderMenu({ returnFocus = false } = {}) {
  if (!navMoreButton || !navMoreMenu) return;
  if (!headerMenuCompactMode()) {
    navMoreButton.setAttribute("aria-expanded", "false");
    return;
  }
  if (navMoreMenu.hidden) return;
  navMoreMenu.hidden = true;
  navMoreButton.setAttribute("aria-expanded", "false");
  if (returnFocus && !navMoreButton.hidden) navMoreButton.focus();
}

function headerMenuCompactMode() {
  return headerMenuMedia.matches || (signedInRole === "driver" && activePortalMode === "driver");
}

function syncHeaderMenu() {
  if (!navMoreButton || !navMoreMenu) return;
  const secondaryItems = [customerModeButton, driverModeButton, signOutButton].filter(Boolean);
  const hasVisibleItems = secondaryItems.some((item) => !item.hidden);
  const isCompact = headerMenuCompactMode();
  const wasCompact = navMoreButton.dataset.compact === "true";
  navMoreButton.dataset.compact = String(isCompact);
  if (!isCompact) {
    navMoreButton.hidden = true;
    navMoreButton.setAttribute("aria-expanded", "false");
    navMoreMenu.hidden = false;
    return;
  }
  if (!wasCompact) {
    navMoreMenu.hidden = true;
    navMoreButton.setAttribute("aria-expanded", "false");
  }
  navMoreButton.hidden = !hasVisibleItems;
  if (!hasVisibleItems) closeHeaderMenu({ returnFocus: false });
}

function normalizeRecentPlaces(value) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  const output = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const placeId = typeof item.placeId === "string" ? item.placeId.trim() : "";
    const label = typeof item.label === "string" ? item.label.trim() : "";
    if (!placeId || placeId.startsWith("saved:") || placeId.length > 320 || !label || label.length > 160) continue;
    if (seen.has(placeId)) continue;
    seen.add(placeId);
    output.push({ placeId, label });
    if (output.length >= RECENT_PLACES_LIMIT) break;
  }
  return output;
}

function loadRecentPlaces() {
  try {
    recentPlaces = normalizeRecentPlaces(JSON.parse(window.localStorage.getItem(RECENT_PLACES_STORAGE_KEY) || "[]"));
  } catch {
    recentPlaces = [];
  }
  renderRecentPlaces();
}

function persistRecentPlaces() {
  try {
    window.localStorage.setItem(RECENT_PLACES_STORAGE_KEY, JSON.stringify(recentPlaces));
  } catch {
    // Recent places stay in memory when device storage is unavailable.
  }
  renderRecentPlaces();
}

function rememberRecentPlace(place) {
  const [entry] = normalizeRecentPlaces([place]);
  if (!entry) return;
  recentPlaces = [entry, ...recentPlaces.filter((item) => item.placeId !== entry.placeId)].slice(0, RECENT_PLACES_LIMIT);
  persistRecentPlaces();
}

function clearRecentPlaces() {
  recentPlaces = [];
  try {
    window.localStorage.removeItem(RECENT_PLACES_STORAGE_KEY);
  } catch {
    // Nothing to remove when device storage is unavailable.
  }
  renderRecentPlaces();
}

function renderRecentPlaces() {
  if (!recentPlacesSection || !recentPlacesList) return;
  recentPlacesSection.hidden = recentPlaces.length === 0;
  recentPlacesList.replaceChildren();
  recentPlaces.forEach((place, index) => {
    const item = document.createElement("li");
    item.className = "recent-place";
    const label = document.createElement("span");
    label.className = "recent-place__label";
    label.textContent = place.label;
    const actions = document.createElement("span");
    actions.className = "recent-place__actions";
    for (const [kind, caption, buttonText] of [["pickup", t("Use as pickup", "Usar como recogida"), t("Pickup", "Recogida")], ["destination", t("Use as destination", "Usar como destino"), t("Destination", "Destino")]]) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button button--quiet recent-place__button";
      button.textContent = buttonText;
      button.dataset.recentPlaceKind = kind;
      button.dataset.recentPlaceIndex = String(index);
      button.setAttribute("aria-label", `${caption}: ${place.label}`);
      actions.append(button);
    }
    item.append(label, actions);
    recentPlacesList.append(item);
  });
}

function applyRecentPlace(kind, index) {
  const place = recentPlaces[index];
  if (!place || (kind !== "pickup" && kind !== "destination")) return;
  const input = addressInput(kind);
  if (!input) return;
  selectedPlaces[kind] = { placeId: place.placeId, label: place.label };
  clearRebookSource();
  input.value = place.label;
  input.setCustomValidity("");
  input.removeAttribute("aria-invalid");
  clearAutocomplete(kind);
  setAddressFieldError(kind, "");
  const label = kind === "pickup" ? t("Pickup", "Recogida") : t("Destination", "Destino");
  routeStatus.textContent = t(`${label} selected.`, `Seleccionado: ${label}.`);
  invalidateRouteAndQuote(t("Trip details changed. Get a new route and fare before requesting a ride.", "Cambiaron los datos del viaje. Obtén una ruta y tarifa nuevas antes de solicitar un viaje."));
  rememberRecentPlace(place);
  syncCvgPickupHint();
}

function normalizeSavedPlaces(value) {
  if (!Array.isArray(value)) return [];
  const seenNames = new Set();
  const seenPlaceIds = new Set();
  const output = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const placeId = typeof item.placeId === "string" ? item.placeId.trim() : "";
    const label = typeof item.label === "string" ? item.label.trim() : "";
    const rawName = typeof item.name === "string" ? item.name.trim() : "";
    const name = rawName || label.slice(0, SAVED_PLACES_LABEL_MAX_LENGTH);
    if (!placeId || placeId.startsWith("saved:") || placeId.length > 320) continue;
    if (!label || label.length > 160 || /[\u0000-\u001f\u007f]/.test(label)) continue;
    if (!name || name.length > SAVED_PLACES_LABEL_MAX_LENGTH || /[\u0000-\u001f\u007f]/.test(name)) continue;
    const nameKey = name.toLowerCase();
    if (seenNames.has(nameKey) || seenPlaceIds.has(placeId)) continue;
    seenNames.add(nameKey);
    seenPlaceIds.add(placeId);
    output.push({ placeId, label, name });
    if (output.length >= SAVED_PLACES_LIMIT) break;
  }
  return output;
}

function loadSavedPlaces() {
  try {
    savedPlaces = normalizeSavedPlaces(JSON.parse(window.localStorage.getItem(SAVED_PLACES_STORAGE_KEY) || "[]"));
  } catch {
    savedPlaces = [];
  }
  renderSavedPlaces();
}

function persistSavedPlaces() {
  try {
    if (savedPlaces.length) window.localStorage.setItem(SAVED_PLACES_STORAGE_KEY, JSON.stringify(savedPlaces));
    else window.localStorage.removeItem(SAVED_PLACES_STORAGE_KEY);
  } catch {
    // Saved places stay in memory when device storage is unavailable.
  }
  renderSavedPlaces();
}

function clearSavedPlaces() {
  savedPlaces = [];
  try {
    window.localStorage.removeItem(SAVED_PLACES_STORAGE_KEY);
  } catch {
    // Nothing to remove when device storage is unavailable.
  }
  closeSavedPlaceForm();
  setSavedPlacesStatus("");
  renderSavedPlaces();
}

function setSavedPlacesStatus(message = "") {
  if (!savedPlacesStatus) return;
  savedPlacesStatus.hidden = !message;
  savedPlacesStatus.textContent = message;
}

function favoriteRank(name) {
  const key = String(name || "").trim().toLowerCase();
  const index = PINNED_FAVORITE_NAMES.indexOf(key);
  return index >= 0 ? index : PINNED_FAVORITE_NAMES.length;
}

function isPinnedFavorite(name) {
  return favoriteRank(name) < PINNED_FAVORITE_NAMES.length;
}

function sortedSavedPlaces() {
  return savedPlaces
    .map((place, index) => ({ place, index }))
    .sort((left, right) => favoriteRank(left.place.name) - favoriteRank(right.place.name) || left.index - right.index);
}

function favoriteDisplayLabel(name) {
  const key = String(name || "").trim().toLowerCase();
  if (key === "home") return t("Home", "Casa");
  if (key === "work") return t("Work", "Trabajo");
  return name;
}

function renderSavedPlaces() {
  if (!savedPlacesList || !savedPlacesEmpty) return;
  savedPlacesList.replaceChildren();
  savedPlacesEmpty.hidden = savedPlaces.length > 0;
  savedPlacesList.hidden = savedPlaces.length === 0;
  for (const { place, index } of sortedSavedPlaces()) {
    const pinned = isPinnedFavorite(place.name);
    const item = document.createElement("li");
    item.className = pinned ? "recent-place saved-place saved-place--pinned" : "recent-place saved-place";
    const label = document.createElement("span");
    label.className = "recent-place__label saved-place__label";
    const heading = document.createElement("span");
    heading.className = "saved-place__heading";
    const name = document.createElement("span");
    name.className = "saved-place__name";
    name.textContent = favoriteDisplayLabel(place.name);
    heading.append(name);
    if (pinned) {
      const pin = document.createElement("span");
      pin.className = "saved-place__pin";
      pin.textContent = t("Pinned", "Fijado");
      heading.append(pin);
    }
    const address = document.createElement("span");
    address.className = "saved-place__address";
    address.textContent = place.label;
    label.append(heading, address);
    const actions = document.createElement("span");
    actions.className = "recent-place__actions";
    for (const [kind, caption, buttonText] of [["pickup", t("Use favorite as pickup", "Usar favorito como recogida"), t("Pickup", "Recogida")], ["destination", t("Use favorite as destination", "Usar favorito como destino"), t("Destination", "Destino")]]) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button button--quiet recent-place__button";
      button.textContent = buttonText;
      button.dataset.savedPlaceAction = kind;
      button.dataset.savedPlaceIndex = String(index);
      button.setAttribute("aria-label", `${caption}: ${place.name}, ${place.label}`);
      actions.append(button);
    }
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "button button--quiet recent-place__button";
    remove.textContent = t("Remove", "Quitar");
    remove.dataset.savedPlaceAction = "remove";
    remove.dataset.savedPlaceIndex = String(index);
    remove.setAttribute("aria-label", t(`Remove favorite: ${place.name}, ${place.label}`, `Quitar favorito: ${place.name}, ${place.label}`));
    actions.append(remove);
    item.append(label, actions);
    savedPlacesList.append(item);
  }
  if (savedPlaceShortcuts && savedPlaceShortcutsList) {
    savedPlaceShortcuts.hidden = false;
    savedPlaceShortcutsList.replaceChildren();
    const sorted = sortedSavedPlaces();
    const shortcutTargets = [];
    for (const [key, label] of [["home", "Home"], ["work", "Work"]]) {
      const match = sorted.find(({ place }) => place.name.trim().toLowerCase() === key);
      if (match) shortcutTargets.push({ place: match.place, index: match.index, pinned: true });
      else shortcutTargets.push({ addLabel: label, key });
    }
    for (const entry of sorted) {
      if (!isPinnedFavorite(entry.place.name)) shortcutTargets.push({ ...entry, pinned: false });
    }
    for (const target of shortcutTargets) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button button--quiet saved-place-shortcut";
      if (target.addLabel) {
        button.classList.add("saved-place-shortcut--add");
        button.textContent = t(`Add ${target.addLabel}`, `Añadir ${target.addLabel === "Home" ? "Casa" : "Trabajo"}`);
        button.dataset.savedPlaceAdd = target.key;
        button.setAttribute("aria-label", t(`Add a ${target.addLabel} favorite`, `Añadir favorito ${target.addLabel === "Home" ? "Casa" : "Trabajo"}`));
      } else {
        button.textContent = favoriteDisplayLabel(target.place.name);
        if (target.pinned) button.dataset.pinned = "true";
        button.title = target.place.label;
        button.dataset.savedPlaceShortcut = String(target.index);
        button.setAttribute("aria-label", t(`Use favorite as destination: ${target.place.name}, ${target.place.label}`, `Usar favorito como destino: ${target.place.name}, ${target.place.label}`));
      }
      savedPlaceShortcutsList.append(button);
    }
  }
}

function closeSavedPlaceForm() {
  if (savedPlacesForm) savedPlacesForm.hidden = true;
  if (savedPlacesAddButton) savedPlacesAddButton.setAttribute("aria-expanded", "false");
  hidden("#saved-places-form-error", true);
}

function openSavedPlaceForm({ prefillLabel = "" } = {}) {
  if (!savedPlacesForm || !savedPlacesAddButton) return;
  const kindSelect = $("#saved-place-kind");
  const labelInput = $("#saved-place-label");
  const pickup = selectedPlaces.pickup;
  const destination = selectedPlaces.destination;
  const prefill = typeof prefillLabel === "string"
    ? prefillLabel.trim().slice(0, SAVED_PLACES_LABEL_MAX_LENGTH)
    : "";
  if (!pickup && !destination) {
    setSavedPlacesStatus(prefill
      ? t(`Choose a pickup or destination from the suggestions first, then add ${prefill}.`, `Elige primero una recogida o un destino de las sugerencias y luego añade ${favoriteDisplayLabel(prefill)}.`)
      : t("Choose a pickup or destination from the suggestions first, then save it.", "Elige primero una recogida o un destino de las sugerencias y luego guárdalo."));
    destinationInput?.focus();
    return;
  }
  const editingExisting = Boolean(prefill) && savedPlaces.some((item) => item.name.trim().toLowerCase() === prefill.toLowerCase());
  if (!editingExisting && savedPlaces.length >= SAVED_PLACES_LIMIT) {
    setSavedPlacesStatus(t(`You can save up to ${SAVED_PLACES_LIMIT} places. Remove one first.`, `Puedes guardar hasta ${SAVED_PLACES_LIMIT} lugares. Quita uno primero.`));
    return;
  }
  setSavedPlacesStatus("");
  kindSelect.replaceChildren();
  if (pickup) kindSelect.add(new Option(t("Pickup address", "Dirección de recogida"), "pickup"));
  if (destination) kindSelect.add(new Option(t("Destination address", "Dirección de destino"), "destination"));
  kindSelect.value = destination ? "destination" : "pickup";
  savedPlacesForm.hidden = false;
  savedPlacesAddButton.setAttribute("aria-expanded", "true");
  hidden("#saved-places-form-error", true);
  labelInput.value = prefill;
  labelInput.focus();
  if (prefill) labelInput.select();
}

function validateSavedPlaceLabel(label) {
  if (!label || label.length > SAVED_PLACES_LABEL_MAX_LENGTH || /[\u0000-\u001f\u007f]/.test(label)) {
    return t(`Enter a label from 1 to ${SAVED_PLACES_LABEL_MAX_LENGTH} characters.`, `Escribe una etiqueta de 1 a ${SAVED_PLACES_LABEL_MAX_LENGTH} caracteres.`);
  }
  return "";
}

function saveNamedSavedPlace(place, rawLabel) {
  const label = String(rawLabel || "").trim();
  const labelError = validateSavedPlaceLabel(label);
  if (labelError) return { error: labelError, focusLabel: true };
  const normalized = normalizeSavedPlaces([{ placeId: place?.placeId, label: place?.label, name: label }])[0];
  if (!normalized) {
    return { error: t("That place cannot be saved. Choose another address.", "Ese lugar no se puede guardar. Elige otra dirección.") };
  }
  const existingIndex = savedPlaces.findIndex((item) => item.name.toLowerCase() === label.toLowerCase());
  const otherNameIndex = savedPlaces.findIndex((item) => item.placeId === normalized.placeId && item.name.toLowerCase() !== label.toLowerCase());
  if (existingIndex < 0 && otherNameIndex >= 0) {
    return {
      error: t(`That address is already saved as “${savedPlaces[otherNameIndex].name}”. Use that label or remove it first.`, `Esa dirección ya está guardada como “${savedPlaces[otherNameIndex].name}”. Usa esa etiqueta o quítala primero.`),
      focusLabel: true,
    };
  }
  if (existingIndex < 0 && savedPlaces.length >= SAVED_PLACES_LIMIT) {
    return { error: t(`You can save up to ${SAVED_PLACES_LIMIT} places. Remove one first.`, `Puedes guardar hasta ${SAVED_PLACES_LIMIT} lugares. Quita uno primero.`) };
  }
  if (existingIndex >= 0) {
    savedPlaces[existingIndex] = normalized;
  } else {
    savedPlaces = [...savedPlaces, normalized];
  }
  persistSavedPlaces();
  return { place: normalized, updated: existingIndex >= 0 };
}

function savePlaceFromForm(event) {
  event.preventDefault();
  if (!savedPlacesForm) return;
  const kind = $("#saved-place-kind").value;
  const labelInput = $("#saved-place-label");
  const label = labelInput.value.trim();
  const errorEl = $("#saved-places-form-error");
  setFormError(errorEl, "");
  if (!["pickup", "destination"].includes(kind) || !selectedPlaces[kind]?.placeId) {
    setFormError(errorEl, t("Choose a pickup or destination from the suggestions first.", "Elige primero una recogida o un destino de las sugerencias."));
    return;
  }
  const result = saveNamedSavedPlace(selectedPlaces[kind], label);
  if (result.error) {
    setFormError(errorEl, result.error);
    if (result.focusLabel) labelInput.focus();
    return;
  }
  closeSavedPlaceForm();
  setSavedPlacesStatus(result.updated
    ? t(`Updated favorite “${result.place.name}”.`, `Se actualizó el favorito “${result.place.name}”.`)
    : t(`Saved “${result.place.name}”.`, `Se guardó “${result.place.name}”.`));
}

function applySavedPlace(kind, index) {
  const place = savedPlaces[index];
  if (!place) return;
  if (kind === "remove") {
    savedPlaces.splice(index, 1);
    persistSavedPlaces();
    setSavedPlacesStatus(t(`Removed favorite “${place.name}”.`, `Se quitó el favorito “${place.name}”.`));
    return;
  }
  if (kind !== "pickup" && kind !== "destination") return;
  const input = addressInput(kind);
  if (!input) return;
  selectedPlaces[kind] = { placeId: place.placeId, label: place.label };
  clearRebookSource();
  input.value = place.label;
  input.setCustomValidity("");
  input.removeAttribute("aria-invalid");
  clearAutocomplete(kind);
  setAddressFieldError(kind, "");
  routeStatus.textContent = t(`${kind === "pickup" ? "Pickup" : "Destination"} selected from favorite places.`, `Favorito aplicado: ${kind === "pickup" ? t("Pickup", "Recogida") : t("Destination", "Destino")}.`);
  invalidateRouteAndQuote(t("Trip details changed. Get a new route and fare before requesting a ride.", "Cambiaron los datos del viaje. Obtén una ruta y tarifa nuevas antes de solicitar un viaje."));
  rememberRecentPlace({ placeId: place.placeId, label: place.label });
  syncCvgPickupHint();
  setSavedPlacesStatus(t(`Used “${place.name}” as ${kind}.`, `Se usó “${place.name}” como ${kind === "pickup" ? t("pickup", "recogida") : t("destination", "destino")}.`));
}

function setLocationLookupStatus(message) {
  if (useMyLocationStatus) useMyLocationStatus.textContent = message;
}

async function useMyLocationForPickup() {
  if (!useMyLocationButton) return;
  if (!navigator.geolocation) {
    setLocationLookupStatus(t("This browser cannot share your location. Search for the pickup address instead.", "Este navegador no puede compartir tu ubicación. Busca la dirección de recogida en su lugar."));
    return;
  }
  if (!bookingApi) {
    setLocationLookupStatus(t("Location lookup is not ready yet. Try again in a moment.", "La búsqueda de ubicación aún no está lista. Inténtalo en un momento."));
    return;
  }
  useMyLocationButton.disabled = true;
  useMyLocationButton.setAttribute("aria-busy", "true");
  setLocationLookupStatus(t("Finding your location…", "Buscando tu ubicación…"));
  try {
    const position = await new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(resolve, reject, {
        enableHighAccuracy: false,
        timeout: 10000,
        maximumAge: 60000,
      });
    });
    const place = await bookingApi.lookupCoordinates(position.coords.latitude, position.coords.longitude);
    selectedPlaces.pickup = place;
    clearRebookSource();
    pickupInput.value = place.label;
    pickupInput.setCustomValidity("");
    pickupInput.removeAttribute("aria-invalid");
    clearAutocomplete("pickup");
    setAddressFieldError("pickup", "");
    setFormError(rideFormError, "");
    rememberRecentPlace(place);
    invalidateRouteAndQuote(t("Trip details changed. Get a new route and fare before requesting a ride.", "Cambiaron los datos del viaje. Obtén una ruta y tarifa nuevas antes de solicitar un viaje."));
    routeStatus.textContent = t("Pickup selected from your location.", "Recogida seleccionada desde tu ubicación.");
    setLocationLookupStatus(t("Pickup set to your current location.", "Recogida establecida en tu ubicación actual."));
    syncCvgPickupHint();
  } catch (error) {
    if (error?.code === 1) {
      setLocationLookupStatus(t("Location permission was blocked. Allow location access or search for the pickup address instead.", "Se bloqueó el permiso de ubicación. Permite el acceso a la ubicación o busca la dirección de recogida."));
    } else if (error?.code === 3) {
      setLocationLookupStatus(t("Your location took too long to find. Try again or search for the pickup address.", "Tu ubicación tardó demasiado en encontrarse. Inténtalo de nuevo o busca la dirección de recogida."));
    } else {
      setLocationLookupStatus(errorMessage(error, t("We couldn’t find an address for your location. Search for the pickup address instead.", "No pudimos encontrar una dirección para tu ubicación. Busca la dirección de recogida en su lugar.")));
    }
  } finally {
    useMyLocationButton.disabled = false;
    useMyLocationButton.removeAttribute("aria-busy");
  }
}

function showUpdateAvailableNotice() {
  const notice = $("#pwa-update-notice");
  if (notice) notice.hidden = false;
}

function setupInstallPrompt() {
  const button = $("#install-app-button");
  if (!button) return;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    pendingInstallPrompt = event;
    button.hidden = false;
  });
  window.addEventListener("appinstalled", () => {
    pendingInstallPrompt = null;
    button.hidden = true;
  });
  button.addEventListener("click", async () => {
    const prompt = pendingInstallPrompt;
    if (!prompt) return;
    pendingInstallPrompt = null;
    button.hidden = true;
    try {
      prompt.prompt();
      await prompt.userChoice;
    } catch {
      // The browser declined to show the install prompt; the menu stays available.
    }
  });
}

function showPublicPlanner(message = "") {
  $("#boarding-pin-opt-in").checked = false;
  syncBoardingPinField();
  stopDriverOnline();
  if (driverLocationSession) void stopDriverLocationSharing({ clearRemote: true, message: t("Location sharing stopped because you signed out.", "Se detuvo el uso compartido de ubicación porque cerraste sesión.") });
  clearDriverDistanceFix(t("Location has not been requested.", "No se ha solicitado la ubicación."));
  signedInRole = null;
  activePortalMode = null;
  pricingAdmin = false;
  hidden("#owner-account-manager", true);
  hidden("#owner-driver-access-manager", true);
  hidden("#owner-operations-manager", true);
  hidden("#owner-cash-app-manager", true);
  hidden("#owner-loyalty-manager", true);
  hidden("#account-privacy-manager", true);
  resetOwnerAccountManager();
  resetOwnerOperations();
  resetOwnerCashAppManager();
  resetOwnerLoyaltyManager();
  resetLoyaltyState();
  if (rewardsNavButton) rewardsNavButton.hidden = true;
  hidden("#passenger-rewards-panel", true);
  hidden("#owner-rate-form", true);
  activePassengerPanel = "booking";
  resetDriverAccessApplicationState();
  updatePortalModeControls();
  driverAccessNavButton.hidden = true;
  authView.hidden = true;
  passengerView.hidden = false;
  driverView.hidden = true;
  siteNav.hidden = false;
  accountLabel.hidden = true;
  signInButton.hidden = false;
  signInButton.disabled = Boolean(authSetupError) || !authClient;
  signOutButton.hidden = true;
  appShell.dataset.authState = "signed-out";
  appShell.dataset.portalMode = "planner";
  appShell.dataset.owner = "false";
  appShell.dataset.passengerPanel = "booking";
  hidden("#account-setup-notice", !accountConfigurationUnavailable);
  $("#nav-booking").hidden = false;
  $("#nav-booking").classList.add("is-active");
  $("#nav-booking").setAttribute("aria-pressed", "true");
  $("#nav-history").hidden = true;
  driverNavButton.hidden = true;
  $(".local-nav").hidden = true;
  $("#passenger-booking-panel").hidden = false;
  $("#passenger-history-panel").hidden = true;
  $("#passenger-support-panel").hidden = true;
  $("#passenger-driver-access-panel").hidden = true;
  syncRequiredNotificationsGate();
  if (!currentQuote) {
    quoteEmpty.hidden = false;
    text("#quote-empty", t("Enter your pickup and destination to get a route and fare estimate.", "Escribe tu recogida y tu destino para obtener un estimado de ruta y tarifa."));
  }
  if (message) text("#route-status", message);
  syncHeaderMenu();
}

function clearPassengerSessionState() {
  clearAssignedDriverProfile();
  clearSupportAssistantState({ clearStored: true });
  clearOwnerSupportState();
  clearRebookSource();
  clearSavedRebookPlaces();
  currentBooking = null;
  historyBookings.clear();
  checkoutConfirmationPending.clear();
  cachedTrackingByBooking.clear();
  riderRatingStates.clear();
  passengerSafetyByBooking.clear();
  passengerSafetyRequests.clear();
  quickMessagesByBooking.clear();
  quickMessageRequests.clear();
  quickMessageSending.clear();
  rideAlertStatusByBooking.clear();
  rideAlertPickupFeeByBooking.clear();
  cachedSupportBySelection.clear();
  cachedDriverEarnings = null;
  trackedQuoteKeys.clear();
  trackedCompletedBookingIds.clear();
  supportOpenedTracked = false;
  preferredDriverId = null;
  customerDrivers = [];
  customerFavoriteIds = [];
  customerPreferenceRequestSequence += 1;
  isSavingCustomerFavorites = false;
  driverDirectoryLoaded = false;
  isLoadingDriverDirectory = false;
  isSavingDriverDirectory = false;
  isUploadingDriverPhoto = false;
  driverProfilePhotoAvailable = false;
  driverDirectoryRequestSequence += 1;
  for (const map of driverOfferRouteMaps.values()) map.destroy();
  driverOfferRouteMaps.clear();
  destroyDriverHomeMap();
  driverRouteEstimates.clear();
  driverRouteEstimateRequests.clear();
  driverFeedbackItems.length = 0;
  isLoadingDriverFeedback = false;
  driverFeedbackCursor = null;
  driverFeedbackRequestSequence += 1;
  tipStatusByBooking.clear();
  tipRequestInFlight.clear();
  if (driverDistanceExpiryTimer !== null) window.clearTimeout(driverDistanceExpiryTimer);
  driverDistanceExpiryTimer = null;
  driverDistanceFix = null;
  text("#driver-distance-status", t("Location has not been requested.", "No se ha solicitado la ubicación."));
  $("#driver-distance-button").disabled = false;
  currentDriverBookings = [];
  isLoadingDriverQueue = false;
  driverQueueRequestSequence += 1;
  hasDriverQueueBaseline = false;
  previousPendingDriverOfferIds = new Set();
  pricingAdmin = false;
  isSavingOwnerRates = false;
  resetOwnerAccountManager();
  resetOwnerOperations();
  resetOwnerCashAppManager();
  resetOwnerLoyaltyManager();
  resetLoyaltyState();
  resetDriverAccessApplicationState();
  driverOfferDialogReturnFocus = null;
  if ($("#driver-offer-dialog")?.open) $("#driver-offer-dialog").close();
  $("#customer-driver-list").replaceChildren();
  $("#customer-favorites-list").replaceChildren();
  $("#customer-driver-options").hidden = true;
  $("#customer-driver-preferences").hidden = true;
  $("#driver-directory-visible").checked = false;
  for (const selector of [
    "#driver-directory-name", "#driver-hometown", "#driver-languages", "#driver-vehicle-make",
    "#driver-vehicle-model", "#driver-vehicle-color", "#driver-license-plate", "#driver-story",
  ]) $(selector).value = "";
  $("#driver-profile-photo").value = "";
  $("#driver-directory-form").hidden = true;
  $("#driver-directory-visible").disabled = true;
  $("#driver-directory-save").disabled = true;
  $("#driver-directory-form").removeAttribute("aria-busy");
  hidden("#driver-profile-photo-existing", true);
  hidden("#driver-profile-photo-remove", true);
  hidden("#driver-profile-photo-status", true);
  hidden("#driver-profile-photo-error", true);
  clearEmbeddedPayment({ force: true });
  if ($("#payment-dialog")?.open) $("#payment-dialog").close();
  $("#owner-rate-form").removeAttribute("aria-busy");
  hidden("#owner-rate-form", true);
  selectedTrackingBookingId = null;
  trackingRequestSequence += 1;
  supportRequestSequence += 1;
  $("#history-list").replaceChildren();
  $("#history-list").hidden = true;
  $("#ride-activity-list").replaceChildren();
  $("#ride-activity-list").hidden = true;
  const rideMessagesSection = $("#ride-messages-section");
  if (rideMessagesSection) {
    rideMessagesSection.hidden = true;
    rideMessagesSection.dataset.bookingId = "";
  }
  $("#support-history-list").replaceChildren();
  $("#support-history-list").hidden = true;
  $("#driver-list").replaceChildren();
  $("#driver-list").hidden = true;
  updateDriverQueueSummary();
  $("#driver-earnings-activity-list").replaceChildren();
  $("#driver-earnings-activity-list").hidden = true;
  $("#driver-earnings-summary").hidden = true;
  hidden("#driver-earnings-download", true);
  hidden("#driver-earnings-tips-row", true);
  hidden("#driver-earnings-tips-note", true);
  hidden("#account-export-status", true);
  hidden("#account-export-error", true);
  hidden("#ride-tracking-safety", true);
  hidden("#share-trip-status", true);
  if (shareTripButton) shareTripButton.hidden = true;
  $("#ride-tracking-content").hidden = true;
  $("#ride-tracking-status").textContent = "";
  $("#ride-tracking-route").textContent = "";
  $("#ride-tracking-distance").textContent = "";
  $("#ride-tracking-eta").textContent = "";
  $("#ride-tracking-driver").textContent = "";
  $("#driver-earnings-take-home").textContent = "";
  $("#driver-earnings-gross").textContent = "";
  $("#driver-earnings-period").textContent = "";
  $("#driver-earnings-completed-ride-count").textContent = "";
  $("#support-form").reset();
  for (const selector of [
    "#history-loading", "#history-empty", "#history-error", "#history-retry-button",
    "#driver-loading", "#driver-empty", "#driver-error", "#driver-retry-button",
    "#pickup-error", "#destination-error",
    "#ride-tracking-loading", "#ride-tracking-empty", "#ride-tracking-disabled", "#ride-tracking-stale", "#ride-tracking-error",
    "#ride-activity-loading", "#ride-activity-empty", "#ride-activity-stale", "#ride-activity-error",
    "#support-history-selection-prompt", "#support-history-loading", "#support-history-empty", "#support-history-disabled", "#support-history-stale", "#support-history-error",
    "#support-disabled", "#support-submit-loading", "#support-submit-error", "#support-submit-status",
    "#driver-earnings-loading", "#driver-earnings-empty", "#driver-earnings-disabled", "#driver-earnings-stale", "#driver-earnings-error",
    "#driver-earnings-activity-loading", "#driver-earnings-activity-empty", "#driver-earnings-activity-stale", "#driver-earnings-activity-error",
    "#customer-drivers-loading", "#customer-drivers-empty", "#customer-drivers-error", "#customer-drivers-retry",
    "#customer-favorites-empty", "#customer-favorites-error", "#customer-favorites-status",
    "#driver-directory-loading", "#driver-directory-error", "#driver-directory-retry", "#driver-directory-save-error", "#driver-directory-status",
    "#owner-rate-error", "#owner-rate-status", "#portal-mode-status",
  ]) hidden(selector, true);
  trackingRouteMap?.clearRoute();
  trackingRouteMap?.clearDriverLocation();
  activeCheckoutBookingId = null;
  bookingStatus.hidden = true;
  bookingStatusMessage.textContent = "";
  payForRideButton.hidden = true;
}

function showPassengerPanel(name) {
  const previousPanel = activePassengerPanel;
  const requestedPanel = ["history", "support", "rewards", "driver-access"].includes(name) ? name : "booking";
  const panelName = requestedPanel === "driver-access" && signedInRole !== "passenger"
    ? "booking"
    : requestedPanel === "rewards" && (!loyaltyEnabled || !isCustomerMode())
      ? "booking"
      : requestedPanel;
  activePassengerPanel = panelName;
  appShell.dataset.passengerPanel = panelName;
  for (const panel of $$("[data-passenger-panel]").filter((item) => item.closest("#passenger-view"))) {
    panel.hidden = panel.dataset.passengerPanel !== panelName;
  }
  for (const button of passengerNavButtons) {
    const active = button.dataset.passengerPanelTarget === panelName;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  }
  for (const button of $$(".local-nav__button")) {
    const active = button.dataset.passengerPanelTarget === panelName;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-pressed", String(active));
  }
  if (previousPanel !== panelName && isCustomerMode()) window.scrollTo({ top: 0, left: 0, behavior: "auto" });
  if (panelName === "history") void loadHistory();
  if (panelName === "support") {
    syncSupportContactFallback();
    if (!supportOpenedTracked) {
      supportOpenedTracked = true;
      trackFunnelEvent("support_opened");
    }
    void loadHistory({ quiet: true }).finally(() => loadSupportHistory());
    void loadSupportAssistantConversation();
  }
  if (panelName === "rewards") void loadLoyalty({ quiet: Boolean(loyaltyState) });
  if (panelName === "driver-access") void loadDriverAccessApplication();
}

function showDriverView() {
  if (signedInRole !== "driver") return;
  activePortalMode = "driver";
  updatePortalModeControls();
  authView.hidden = true;
  passengerView.hidden = true;
  driverView.hidden = false;
  appShell.dataset.portalMode = "driver";
  passengerNavButtons.forEach((button) => {
    button.hidden = true;
    button.classList.remove("is-active");
    button.setAttribute("aria-pressed", "false");
  });
  driverNavButton.hidden = false;
  driverNavButton.classList.add("is-active");
  driverNavButton.setAttribute("aria-pressed", "true");
  hidden("#portal-mode-status", true);
  setDriverTab("home", { focus: false });
  if (!driverRouteEstimatesEnabled) {
    text("#driver-distance-status", t("Pickup route estimates are not available in this preview.", "Las estimaciones de ruta hasta la recogida no están disponibles en esta vista previa."));
  } else if (!validDriverDistanceFix()) {
    text("#driver-distance-status", t("Location is not requested yet.", "Aún no se solicitó la ubicación."));
  }
  updateNetworkState();
  void loadDriverOnline();
  void loadDriverDirectoryProfile();
  void loadDriverQueue();
  void loadDriverAvailability();
  void loadDriverEarnings();
  void loadDriverFeedback();
}

function showCustomerView() {
  if (signedInRole !== "passenger" && signedInRole !== "driver") return;
  stopDriverOnline();
  const hadLocationSession = Boolean(driverLocationSession);
  clearDriverFeedbackState();
  clearDriverDistanceFix(t("Location has not been requested.", "No se ha solicitado la ubicación."));
  if (hadLocationSession) {
    hidden("#portal-mode-status", false);
    text("#portal-mode-status", t("Stopping location sharing on this page and clearing the last reported point…", "Deteniendo el uso compartido de ubicación en esta página y borrando el último punto reportado…"));
    void stopDriverLocationSharing({
      clearRemote: true,
      message: t("Location sharing stopped because you switched to Customer mode.", "Se detuvo el uso compartido de ubicación porque cambiaste al modo pasajero."),
    }).then((cleared) => {
      if (!isCustomerMode()) return;
      text("#portal-mode-status", cleared
        ? t("Location sharing stopped and the last reported point was cleared.", "Se detuvo el uso compartido de ubicación y se borró el último punto reportado.")
        : t("Location sharing stopped on this page. The last reported point could not be cleared yet; return to Driver mode and reconnect to retry.", "Se detuvo el uso compartido de ubicación en esta página. Aún no se pudo borrar el último punto reportado; vuelve al modo conductor y reconéctate para reintentar."));
    });
  }
  if ($("#driver-offer-dialog")?.open) {
    driverOfferDialogReturnFocus = null;
    $("#driver-offer-dialog").close();
  }
  destroyDriverHomeMap();
  activePortalMode = "customer";
  updatePortalModeControls();
  authView.hidden = true;
  passengerView.hidden = false;
  driverView.hidden = true;
  appShell.dataset.portalMode = "customer";
  if (loyaltyEnabled && !loyaltyState) void loadLoyalty({ quiet: true });
  passengerNavButtons.forEach((button) => {
    button.hidden = false;
  });
  driverAccessNavButton.hidden = signedInRole !== "passenger";
  if (rewardsNavButton) rewardsNavButton.hidden = !loyaltyEnabled;
  driverNavButton.hidden = true;
  driverNavButton.classList.remove("is-active");
  driverNavButton.setAttribute("aria-pressed", "false");
  $(".local-nav").hidden = false;
  showPassengerPanel(activePassengerPanel);
  void loadHistory({ quiet: true });
  if (currentQuote && currentTrip) {
    void loadCustomerDriverPreferences(currentTrip.pickupAt);
  }
  if (currentQuote && !currentQuote.id && selectedPlaces.pickup && selectedPlaces.destination) {
    void requestRouteAndFare({ preventDefault() {} });
  }
}

function switchPortalMode(mode) {
  if (signedInRole !== "driver") return;
  if (mode === "driver") showDriverView();
  else {
    showCustomerView();
    if (pendingDirectReturn) void completePendingDirectReturn();
  }
}

function showRoleView(profile, email) {
  const role = profile?.role;
  if (role !== "passenger" && role !== "driver") {
    throw new Error(t("This account does not have Steadlane beta access.", "Esta cuenta no tiene acceso a la beta de Steadlane."));
  }

  authView.hidden = true;
  siteNav.hidden = false;
  accountLabel.hidden = false;
  accountLabel.textContent = profile.fullName || email || t("Steadlane account", "Cuenta de Steadlane");
  signInButton.hidden = true;
  signOutButton.hidden = false;
  appShell.dataset.authState = "signed-in";
  signedInRole = role;
  pricingAdmin = profile?.pricingAdmin === true;
  appShell.dataset.owner = pricingAdmin ? "true" : "false";
  hidden("#owner-account-manager", !pricingAdmin);
  hidden("#owner-driver-access-manager", !pricingAdmin);
  hidden("#owner-support-manager", !pricingAdmin || !supportTicketsEnabled);
  hidden("#owner-operations-manager", !pricingAdmin);
  hidden("#owner-cash-app-manager", !pricingAdmin);
  hidden("#owner-loyalty-manager", !pricingAdmin || !loyaltyEnabled);
  hidden("#account-privacy-manager", false);
  if (!pricingAdmin) resetOwnerAccountManager();
  if (!pricingAdmin) resetOwnerOperations();
  if (!pricingAdmin) resetOwnerCashAppManager();
  if (!pricingAdmin || !loyaltyEnabled) resetOwnerLoyaltyManager();
  if (!pricingAdmin || !supportTicketsEnabled) clearOwnerSupportState();
  hidden("#account-export-status", true);
  hidden("#account-export-error", true);
  syncQuickPickupControls();
  syncSupportContactFallback();
  hidden("#owner-rate-form", !pricingAdmin);
  if (pricingAdmin && currentRateSchedule) renderPricingSchedule(currentRateSchedule);

  if (role === "driver") {
    text("#driver-account-label", profile.fullName || email || t("Driver account", "Cuenta de conductor"));
  }
  const initialNavigation = pendingInitialNavigation;
  pendingInitialNavigation = null;
  if (!notificationDeepLinkTarget() && initialNavigation) {
    if (role === "driver" && initialNavigation.view === "driver") activePortalMode = "driver";
    if (role === "driver" && initialNavigation.view === "customer") activePortalMode = "customer";
    if (initialNavigation.view !== "driver") {
      activePassengerPanel = initialNavigation.panel === "driver-access" && role !== "passenger"
        ? "booking"
        : initialNavigation.panel;
    }
  }
  if (role === "driver") {
    if (activePortalMode === "customer") showCustomerView();
    else showDriverView();
  } else {
    showCustomerView();
  }
  syncHeaderMenu();
  syncNavigationUrl({ push: false, clearHash: false });
  syncRequiredNotificationsGate();
  updatePaymentMethodCopy();
  void loadWalletData({ quiet: true });
  if (loyaltyEnabled) void loadLoyalty({ quiet: true });
  else resetLoyaltyState();
  applyNotificationDeepLink();
}

function notificationDeepLinkTarget() {
  const hash = window.location.hash;
  if (hash === "#driver-panel") return "driver";
  if (hash === "#ride-tracking-section" || hash === "#passenger-history-panel") return "history";
  return null;
}

function revealDeepLinkSection(sectionSelector, headingSelector) {
  const section = $(sectionSelector);
  const heading = $(headingSelector);
  section?.scrollIntoView({ block: "start" });
  if (!heading) return;
  if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
  heading.focus({ preventScroll: true });
}

function applyNotificationDeepLink() {
  if (!signedInRole) return;
  const deepLink = notificationDeepLinkTarget();
  if (!deepLink) return;
  if (deepLink === "driver") {
    if (signedInRole !== "driver") return;
    showDriverView();
    syncNavigationUrl({ push: false, clearHash: false });
    revealDeepLinkSection("#driver-queue-heading", "#driver-queue-heading");
    return;
  }
  if (activePortalMode === "driver") {
    activePassengerPanel = "history";
    showCustomerView();
  } else {
    if (!isCustomerMode()) return;
    showPassengerPanel("history");
  }
  syncNavigationUrl({ push: false, clearHash: false });
  revealDeepLinkSection("#ride-tracking-section", "#ride-tracking-heading");
}

function setAuthFormBusy(form, isBusy) {
  form.setAttribute("aria-busy", String(isBusy));
  for (const button of form.querySelectorAll("button[type='submit']")) {
    button.disabled = isBusy;
  }
}

function showAuthTab(mode) {
  const selectedMode = mode === "signup" ? "signup" : "login";
  isPasswordRecovery = false;
  passwordRecoveryPanel.hidden = true;
  $("#login-form").hidden = false;
  $("#forgot-password-button").hidden = false;
  $("#forgot-password-help").hidden = false;
  $("#password-reset-feedback").hidden = false;
  $("#login-status").hidden = false;
  for (const button of $$("[data-auth-mode]")) {
    const active = button.dataset.authMode === selectedMode;
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-selected", String(active));
    button.tabIndex = active ? 0 : -1;
  }
  for (const panel of $$("[data-auth-panel]")) {
    panel.hidden = panel.dataset.authPanel !== selectedMode;
  }
  setAuthMessage(authSetupError, authSetupError ? "error" : "info");
}

function showPasswordRecoveryPanel({ focus = false } = {}) {
  showAuthView();
  for (const button of $$("[data-auth-mode]")) {
    const active = button.dataset.authMode === "login";
    button.classList.toggle("is-active", active);
    button.setAttribute("aria-selected", String(active));
    button.tabIndex = active ? 0 : -1;
  }
  for (const panel of $$("[data-auth-panel]")) {
    panel.hidden = panel.dataset.authPanel !== "login";
  }
  $("#login-form").hidden = true;
  $("#forgot-password-button").hidden = true;
  $("#forgot-password-help").hidden = true;
  $("#password-reset-feedback").hidden = true;
  $("#login-status").hidden = true;
  passwordRecoveryPanel.hidden = false;
  if (focus) $("#password-recovery-heading").focus();
}

function hidePasswordRecoveryPanel({ focus = false } = {}) {
  isPasswordRecovery = false;
  passwordRecoveryPanel.hidden = true;
  $("#login-form").hidden = false;
  $("#forgot-password-button").hidden = false;
  $("#forgot-password-help").hidden = false;
  $("#password-reset-feedback").hidden = false;
  $("#login-status").hidden = false;
  if (focus) loginEmailInput.focus();
}

function addressInput(kind) {
  return $(`#${kind}`);
}

function addressList(kind) {
  return $(`#${kind}-options`);
}

function addressFullSearch(kind) {
  return $(`#${kind}-full-search`);
}

function setAddressStatus(kind, message) {
  text(`#${kind}-search-status`, message);
}

function updateAddressFullSearch(kind) {
  const state = autocomplete[kind];
  const button = addressFullSearch(kind);
  const shown = state.fullAddressAvailable || state.fullAddressSearching;
  // Hand keyboard users back to the combobox when their fallback finishes.
  if (!shown && !button.hidden && document.activeElement === button) {
    addressInput(kind).focus({ preventScroll: true });
  }
  button.hidden = !shown;
  button.setAttribute("aria-disabled", String(state.fullAddressSearching));
  button.textContent = state.fullAddressSearching ? t("Searching…", "Buscando…") : t("Search full address", "Buscar dirección completa");
}

function clearAutocomplete(kind) {
  const input = addressInput(kind);
  const list = addressList(kind);
  const state = autocomplete[kind];
  state.controller?.abort();
  state.controller = null;
  state.suggestions = [];
  state.activeIndex = -1;
  state.fullAddressAvailable = false;
  state.fullAddressSearching = false;
  setAddressStatus(kind, "");
  updateAddressFullSearch(kind);
  list.replaceChildren();
  list.hidden = true;
  input.setAttribute("aria-expanded", "false");
  input.removeAttribute("aria-activedescendant");
}

function closeAutocomplete(kind) {
  const input = addressInput(kind);
  const list = addressList(kind);
  autocomplete[kind].activeIndex = -1;
  list.hidden = true;
  input.setAttribute("aria-expanded", "false");
  input.removeAttribute("aria-activedescendant");
}

function setActiveSuggestion(kind, index) {
  const input = addressInput(kind);
  const list = addressList(kind);
  const state = autocomplete[kind];
  if (!state.suggestions.length) return;
  const lastIndex = state.suggestions.length - 1;
  state.activeIndex = Math.max(0, Math.min(index, lastIndex));
  const options = [...list.querySelectorAll("[role='option']")];
  options.forEach((option, optionIndex) => {
    const active = optionIndex === state.activeIndex;
    option.setAttribute("aria-selected", String(active));
    if (active) {
      input.setAttribute("aria-activedescendant", option.id);
      option.scrollIntoView({ block: "nearest" });
    }
  });
}

function renderSuggestions(kind, suggestions) {
  const input = addressInput(kind);
  const list = addressList(kind);
  const state = autocomplete[kind];
  state.suggestions = suggestions;
  state.activeIndex = -1;
  state.fullAddressAvailable = false;
  list.replaceChildren();

  suggestions.forEach((suggestion, index) => {
    const option = document.createElement("li");
    option.id = `${kind}-option-${index}`;
    option.setAttribute("role", "option");
    option.setAttribute("aria-selected", "false");
    option.dataset.suggestionIndex = String(index);
    option.textContent = suggestion.label;
    list.append(option);
  });

  if (suggestions[0]?.placeId?.startsWith("gp_")) {
    const credit = document.createElement("li");
    credit.setAttribute("role", "presentation");
    credit.textContent = "Google Maps";
    list.append(credit);
  }
  list.hidden = suggestions.length === 0;
  input.setAttribute("aria-expanded", String(suggestions.length > 0));
  input.removeAttribute("aria-activedescendant");
  if (suggestions.length) {
    setAddressStatus(kind, suggestions.length === 1
      ? t("One address found. Choose it below.", "Se encontró una dirección. Elígela abajo.")
      : t(`${suggestions.length} addresses found. Choose a match below.`, `Se encontraron ${suggestions.length} direcciones. Elige una coincidencia abajo.`));
  }
  updateAddressFullSearch(kind);
}

function selectSuggestion(kind, index) {
  const state = autocomplete[kind];
  const suggestion = state.suggestions[index];
  const input = addressInput(kind);
  if (!suggestion) return;

  selectedPlaces[kind] = suggestion;
  clearRebookSource();
  input.value = suggestion.label;
  input.setCustomValidity("");
  input.removeAttribute("aria-invalid");
  clearAutocomplete(kind);
  setAddressFieldError(kind, "");
  rememberRecentPlace(suggestion);
  const label = kind === "pickup" ? t("Pickup", "Recogida") : kind === "destination" ? t("Destination", "Destino") : t(`Stop ${kind.slice(-1)}`, `Parada ${kind.slice(-1)}`);
  routeStatus.textContent = t(`${label} selected.`, `Seleccionado: ${label}.`);
  invalidateRouteAndQuote(t("Trip details changed. Get a new route and fare before requesting a ride.", "Cambiaron los datos del viaje. Obtén una ruta y tarifa nuevas antes de solicitar un viaje."));
  syncCvgPickupHint();
}

function queueAddressSearch(kind) {
  const input = addressInput(kind);
  const state = autocomplete[kind];
  const query = input.value.trim();
  clearTimeout(state.timer);
  state.controller?.abort();
  state.controller = null;
  selectedPlaces[kind] = null;
  clearRebookSource();
  if (kind === "pickup" || kind === "destination") syncCvgPickupHint();
  input.setCustomValidity("");
  input.removeAttribute("aria-invalid");
  setAddressFieldError(kind, "");
  clearAutocomplete(kind);
  invalidateRouteAndQuote(t("Trip details changed. Get a new route and fare before requesting a ride.", "Cambiaron los datos del viaje. Obtén una ruta y tarifa nuevas antes de solicitar un viaje."));

  if (!query) {
    return;
  }
  if (!bookingApi) {
    setAddressStatus(kind, t("Address search is not configured yet. Try again later.", "La búsqueda de direcciones aún no está configurada. Inténtalo más tarde."));
    return;
  }
  if (query.length < 3) {
    setAddressStatus(kind, t("Enter at least three characters to search for an address.", "Escribe al menos tres caracteres para buscar una dirección."));
    return;
  }

  setAddressStatus(kind, t("Searching for addresses…", "Buscando direcciones…"));
  state.timer = window.setTimeout(async () => {
    const controller = new AbortController();
    state.controller = controller;
    try {
      const result = await bookingApi.searchAddresses(query, { signal: controller.signal });
      if (controller.signal.aborted || input.value.trim() !== query) return;
      const suggestions = Array.isArray(result?.suggestions)
        ? result.suggestions.filter((item) =>
            typeof item?.label === "string" &&
            typeof item?.placeId === "string" &&
            item.placeId.trim().length > 0,
          )
        : [];
      renderSuggestions(kind, suggestions);
      if (!suggestions.length) {
        state.fullAddressAvailable = true;
        setAddressStatus(kind, t("No quick matches. Try searching the full address.", "No hay coincidencias rápidas. Intenta buscar la dirección completa."));
        updateAddressFullSearch(kind);
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      setAddressStatus(kind, errorMessage(error, t("Address search is unavailable. Try again.", "La búsqueda de direcciones no está disponible. Inténtalo de nuevo.")));
      closeAutocomplete(kind);
    }
  }, 300);
}

async function searchFullAddress(kind) {
  const input = addressInput(kind);
  const state = autocomplete[kind];
  const query = input.value.trim();
  if (!state.fullAddressAvailable || state.fullAddressSearching || query.length < 3 || !bookingApi) return;

  state.fullAddressAvailable = false;
  state.fullAddressSearching = true;
  state.controller?.abort();
  const controller = new AbortController();
  state.controller = controller;
  updateAddressFullSearch(kind);
  setAddressStatus(kind, t("Searching the full address…", "Buscando la dirección completa…"));

  try {
    const result = await bookingApi.searchAddresses(query, {
      signal: controller.signal,
      fullAddress: true,
    });
    if (controller.signal.aborted || input.value.trim() !== query) return;
    const suggestions = Array.isArray(result?.suggestions)
      ? result.suggestions.filter((item) =>
          typeof item?.label === "string" &&
          typeof item?.placeId === "string" &&
          item.placeId.trim().length > 0,
        )
      : [];
    renderSuggestions(kind, suggestions);
    if (!suggestions.length) {
      setAddressStatus(kind, t("No matching addresses. Add the city, state, or ZIP code and try again.", "No hay direcciones coincidentes. Agrega la ciudad, el estado o el código postal e inténtalo de nuevo."));
    }
  } catch (error) {
    if (controller.signal.aborted) return;
    state.fullAddressAvailable = true;
    setAddressStatus(kind, errorMessage(error, t("Full address search is unavailable. Try again.", "La búsqueda de dirección completa no está disponible. Inténtalo de nuevo.")));
    closeAutocomplete(kind);
  } finally {
    if (state.controller === controller) {
      state.controller = null;
      state.fullAddressSearching = false;
      updateAddressFullSearch(kind);
    }
  }
}

function setupAutocomplete(kind) {
  const input = addressInput(kind);
  const list = addressList(kind);

  input.addEventListener("input", () => queueAddressSearch(kind));
  addressFullSearch(kind).addEventListener("click", () => { void searchFullAddress(kind); });
  input.addEventListener("keydown", (event) => {
    // Enter may be committing text through a mobile or non-Latin keyboard.
    if (event.isComposing || event.keyCode === 229) return;
    const state = autocomplete[kind];
    if ((event.key === "ArrowDown" || event.key === "ArrowUp") && state.suggestions.length) {
      event.preventDefault();
      if (list.hidden) {
        list.hidden = false;
        input.setAttribute("aria-expanded", "true");
      }
      const next = event.key === "ArrowDown" ? state.activeIndex + 1 : Math.max(0, state.activeIndex - 1);
      setActiveSuggestion(kind, next);
    } else if (event.key === "Enter" && state.activeIndex >= 0 && !list.hidden) {
      event.preventDefault();
      selectSuggestion(kind, state.activeIndex);
    } else if (event.key === "Enter" && (state.fullAddressAvailable || state.fullAddressSearching)) {
      event.preventDefault();
      if (!state.fullAddressSearching) void searchFullAddress(kind);
    } else if (event.key === "Escape" && !list.hidden) {
      event.preventDefault();
      closeAutocomplete(kind);
    }
  });
  input.addEventListener("blur", () => {
    if (!list.hidden) closeAutocomplete(kind);
  });
  list.addEventListener("pointerdown", (event) => {
    if (event.target.closest("[role='option']")) event.preventDefault();
  });
  list.addEventListener("click", (event) => {
    const option = event.target.closest("[role='option']");
    if (!option) return;
    selectSuggestion(kind, Number(option.dataset.suggestionIndex));
  });
}

function activeStops() {
  return stopIndexes.flatMap((index) => {
    const kind = `stop-${index}`;
    const input = addressInput(kind);
    const place = selectedPlaces[kind];
    if (!input.value.trim() && !place) return [];
    return [{ kind, input, place }];
  });
}

function easternWallTimeCandidates(dateTime) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(dateTime || "");
  if (!match) return [];
  const [year, month, day, hour, minute] = match.slice(1).map(Number);
  const wallUtc = Date.UTC(year, month - 1, day, hour, minute);
  if (
    new Date(wallUtc).getUTCFullYear() !== year ||
    new Date(wallUtc).getUTCMonth() + 1 !== month ||
    new Date(wallUtc).getUTCDate() !== day ||
    hour > 23 || minute > 59
  ) return [];

  const offsets = new Set();
  for (let hours = -36; hours <= 36; hours += 6) {
    const probe = new Date(wallUtc + hours * 60 * 60 * 1000);
    const parts = easternParts(probe);
    const representedUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
    offsets.add(Math.round((representedUtc - probe.getTime()) / 60_000));
  }

  return [...offsets]
    .map((offset) => new Date(wallUtc - offset * 60_000))
    .filter((candidate) => {
      const parts = easternParts(candidate);
      return parts.year === year && parts.month === month && parts.day === day && parts.hour === hour && parts.minute === minute;
    })
    .sort((left, right) => left - right);
}

function dateOnlyUtc(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value || "");
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() + 1 === month && date.getUTCDate() === day
    ? date
    : null;
}

function isoWeekday(date) {
  return date.getUTCDay() === 0 ? 7 : date.getUTCDay();
}

function validateRecurringPlan() {
  const weekdays = $$('input[name="weekdays"]:checked').map((input) => Number(input.value)).sort((a, b) => a - b);
  const startValue = $("#recurrence-start").value;
  const endValue = $("#recurrence-end").value;
  const time = $("#recurrence-time").value;
  const start = dateOnlyUtc(startValue);
  const end = dateOnlyUtc(endValue);
  if (!weekdays.length) return { error: t("Choose at least one weekday for weekly rides.", "Elige al menos un día de la semana para los viajes semanales.") };
  if (!start || !end || !time) return { error: t("Choose a first date, last date, and pickup time for weekly rides.", "Elige una fecha de inicio, una fecha de fin y una hora de recogida para los viajes semanales.") };
  if (end < start) return { error: t("The last date must be on or after the first date.", "La fecha de fin debe ser igual o posterior a la fecha de inicio.") };
  const dateSpan = (end.getTime() - start.getTime()) / 86_400_000;
  if (dateSpan > 89) return { error: t("Weekly rides can cover at most 90 calendar days, including the first and last date.", "Los viajes semanales pueden cubrir como máximo 90 días calendario, incluida la primera y la última fecha.") };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { error: t("Choose a valid Eastern pickup time.", "Elige una hora de recogida válida en la hora del Este.") };

  const occurrences = [];
  for (let cursor = new Date(start); cursor <= end; cursor = new Date(cursor.getTime() + 86_400_000)) {
    if (!weekdays.includes(isoWeekday(cursor))) continue;
    const dateValue = cursor.toISOString().slice(0, 10);
    const candidates = easternWallTimeCandidates(`${dateValue}T${time}`);
    if (candidates.length !== 1) {
      return {
        error: candidates.length === 0
          ? t(`${dateValue} ${time} does not exist in Eastern Time because of the daylight-saving clock change. Choose another pickup time.`, `${dateValue} ${time} no existe en la hora del Este por el cambio al horario de verano. Elige otra hora de recogida.`)
          : t(`${dateValue} ${time} is ambiguous in Eastern Time because clocks change that day. Choose another pickup time.`, `${dateValue} ${time} es ambigua en la hora del Este porque los relojes cambian ese día. Elige otra hora de recogida.`),
      };
    }
    occurrences.push({ date: dateValue, at: candidates[0] });
  }
  if (!occurrences.length) return { error: t("No selected weekday falls between the first and last dates.", "Ningún día de la semana seleccionado está entre la primera y la última fecha.") };
  if (occurrences[0].at.getTime() < Date.now() + 5 * 60 * 1000) {
    return { error: t("The first selected pickup must be at least five minutes in the future.", "La primera recogida seleccionada debe ser al menos cinco minutos en el futuro.") };
  }
  return { weekdays, startDate: startValue, endDate: endValue, pickupTime: time, occurrences };
}

function clearBookingStatus() {
  currentBooking = null;
  bookingStatus.hidden = true;
  bookingStatusMessage.textContent = "";
  cancelRideButton.hidden = true;
  payForRideButton.hidden = true;
  text("#booking-accepted-payment-status", "");
  text("#checkout-feedback", "");
  hidden("#checkout-error", true);
  $("#recurring-booking-state").hidden = true;
  for (const state of ["requested", "accepted", "declined", "cancelled"]) {
    hidden(`#booking-${state}`, true);
  }
}

function invalidateRouteAndQuote(message) {
  quoteRequestSequence += 1;
  clearTimeout(quoteExpiryTimer);
  currentQuote = null;
  currentTrip = null;
  currentRecurringSeries = null;
  resetCustomerDriverPreferences();
  bookingIdempotencyKey = null;
  if (termsAgreeCheckbox) termsAgreeCheckbox.checked = false;
  hidden("#terms-agree-error", true);
  rideForm.removeAttribute("aria-busy");
  for (const button of rideForm.querySelectorAll("button")) button.disabled = !navigator.onLine;
  requestRideButton.disabled = true;
  requestRideButton.hidden = true;
  $("#request-recurring-button").hidden = true;
  $("#signin-to-request-button").hidden = true;
  hidden("#stop-warning", true);
  quoteDetails.hidden = true;
  quoteLoading.hidden = true;
  quoteError.hidden = true;
  quoteExpired.hidden = true;
  quoteEmpty.hidden = false;
  routeLoading.hidden = true;
  routeError.hidden = true;
  routeResult.hidden = true;
  mapLoading.hidden = true;
  mapError.hidden = true;
  text("#quote-empty", message || t("Enter your pickup and destination to get a route and fare estimate.", "Escribe tu recogida y tu destino para obtener un estimado de ruta y tarifa."));
  text("#route-distance", "—");
  text("#route-duration", "—");
  routeStatus.textContent = message || "";
  routeMap?.clearRoute();
  resetLoyaltyPreview();
  renderLoyaltyBookingPanel();
  clearBookingStatus();
}

function setRouteBusy(isBusy) {
  rideForm.setAttribute("aria-busy", String(isBusy));
  for (const button of rideForm.querySelectorAll("button")) button.disabled = isBusy || !navigator.onLine;
  routeLoading.hidden = !isBusy;
  quoteLoading.hidden = !isBusy;
  if (isBusy) {
    quoteEmpty.hidden = true;
    routeError.hidden = true;
    quoteError.hidden = true;
  }
}

function isValidQuote(quote) {
  const hasValidExpiry = quote?.expiresAt == null
    ? quote?.id === null
    : Number.isFinite(new Date(quote.expiresAt).getTime());
  return Boolean(
    quote &&
      (quote.id === null || typeof quote.id === "string") &&
      hasValidExpiry &&
      quote.route &&
      Number.isFinite(quote.route.distanceMiles) &&
      Number.isFinite(quote.route.durationMinutes) &&
      quote.fare &&
      Number.isFinite(quote.fare.knownSubtotal) &&
      (quote.fare.total === null || Number.isFinite(quote.fare.total)) &&
      (typeof quote.bookingAllowed === "boolean" || typeof quote.bookingEligible === "boolean" || typeof quote.fare.bookable === "boolean"),
  );
}

function quoteAllowsBooking(quote) {
  if (typeof quote?.bookingAllowed === "boolean") return quote.bookingAllowed;
  if (typeof quote?.bookingEligible === "boolean") return quote.bookingEligible;
  return quote?.fare?.bookable === true;
}

function stripePaymentsOpen() {
  return stripePaymentsEnabled && stripePublishableKey.startsWith(stripeTestMode ? "pk_test_" : "pk_live_") &&
    /^pk_(test|live)_[A-Za-z0-9_]{20,}$/.test(stripePublishableKey);
}

function hasUnpricedStops(quote) {
  const stopCount = Number(quote?.fare?.stopCount ?? quote?.stopCount ?? activeStops().length);
  return stopCount > 0 && quote?.fare?.stopCharge === null;
}

function resetWalletData() {
  walletLoadSequence += 1;
  walletState = null;
  backupMethods = [];
  savedCardSelections.clear();
  renderWalletPanel();
}

function renderWalletTopupProviders() {
  const select = $("#wallet-topup-provider");
  if (!select) return;
  const enabled = {
    stripe: stripePaymentsOpen(),
    paypal: directPaymentsEnabled && paypalEnabled,
    venmo: directPaymentsEnabled && venmoEnabled,
    cash_app: directPaymentsEnabled && cashAppEnabled,
  };
  for (const option of select.options) {
    option.hidden = enabled[option.value] !== true;
    option.disabled = enabled[option.value] !== true;
  }
  if (enabled[select.value] !== true) {
    select.value = ["stripe", "paypal", "venmo", "cash_app"].find((method) => enabled[method]) || "stripe";
  }
}

function renderBackupMethods() {
  const list = $("#backup-methods-list");
  if (!list) return;
  list.replaceChildren();
  for (const method of backupMethods) {
    const item = document.createElement("li");
    const label = document.createElement("span");
    const expiry = `${String(method.expMonth).padStart(2, "0")}/${method.expYear}`;
    label.textContent = `${method.brand.toUpperCase()} •••• ${method.last4} · ${t("expires", "vence")} ${expiry}${method.isDefault ? t(" · default", " · predeterminada") : ""}${method.funding === "prepaid" ? t(" · prepaid", " · prepagada") : ""}`;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "button button--quiet";
    remove.textContent = t("Remove", "Quitar");
    remove.dataset.removeBackupMethod = method.id;
    remove.disabled = !navigator.onLine;
    item.append(label, remove);
    list.append(item);
  }
  hidden("#backup-methods-empty", backupMethods.length > 0);
  const addButton = $("#add-backup-card-button");
  addButton.hidden = !stripePaymentsOpen();
  addButton.disabled = !navigator.onLine;
  const select = $("#saved-card-select");
  if (select) {
    const previous = select.value;
    select.replaceChildren(new Option(t("Enter a new card", "Ingresar una tarjeta nueva"), ""));
    for (const method of backupMethods) {
      const expiry = `${String(method.expMonth).padStart(2, "0")}/${method.expYear}`;
      select.add(new Option(`${method.brand.toUpperCase()} •••• ${method.last4} · ${expiry}`, method.id));
    }
    if (backupMethods.some((method) => method.id === previous)) select.value = previous;
  }
}

function renderWalletPanel() {
  const visible = bookingRequestsEnabled && !accountConfigurationUnavailable && Boolean(signedInRole) &&
    (walletEnabled || cashRidesEnabled || stripePaymentsOpen());
  hidden("#wallet-panel", !visible);
  if (!visible) return;
  const balance = $("#wallet-balance");
  if (!walletEnabled) {
    balance.textContent = t("Steadlane Wallet is not available. You can still save cards below.", "La Cartera Steadlane no está disponible. Aún puedes guardar tarjetas abajo.");
  } else if (walletState) {
    const available = formatCurrency(walletState.wallet.availableCents / 100, "USD");
    const total = formatCurrency(walletState.wallet.balanceCents / 100, "USD");
    const held = formatCurrency(walletState.wallet.heldCents / 100, "USD");
    balance.textContent = walletState.wallet.heldCents > 0
      ? t(`Available ${available} · Balance ${total} · Held ${held}`, `Disponible ${available} · Saldo ${total} · Retenido ${held}`)
      : t(`Available ${available} · Balance ${total}`, `Disponible ${available} · Saldo ${total}`);
  } else {
    balance.textContent = t("Wallet balance is loading or unavailable.", "El saldo de la cartera se está cargando o no está disponible.");
  }
  const topupControls = $("#wallet-topup-provider")?.closest(".wallet-topup-controls");
  if (topupControls) topupControls.hidden = !walletEnabled;
  balance.hidden = !walletEnabled;
  renderWalletTopupProviders();
  renderBackupMethods();
}

async function loadWalletData({ quiet = false } = {}) {
  if (!bookingApi || !signedInRole || !navigator.onLine) return;
  if (!walletEnabled && !cashRidesEnabled && !stripePaymentsOpen()) return;
  const sequence = ++walletLoadSequence;
  if (!quiet) {
    hidden("#wallet-error", true);
    hidden("#wallet-status", false);
    text("#wallet-status", t("Loading wallet…", "Cargando cartera…"));
  }
  try {
    const [walletResult, methodsResult] = await Promise.all([
      walletEnabled ? bookingApi.getWallet() : Promise.resolve(null),
      (walletEnabled || cashRidesEnabled || stripePaymentsOpen()) ? bookingApi.listPaymentMethods() : Promise.resolve(null),
    ]);
    if (sequence !== walletLoadSequence) return;
    if (walletResult) walletState = walletResult;
    if (methodsResult) backupMethods = methodsResult.methods;
    hidden("#wallet-error", true);
    if (!quiet) hidden("#wallet-status", true);
  } catch (error) {
    if (sequence !== walletLoadSequence) return;
    hidden("#wallet-status", true);
    hidden("#wallet-error", false);
    text("#wallet-error", errorMessage(error, t("Wallet details are unavailable right now.", "Los datos de la cartera no están disponibles ahora.")));
  } finally {
    if (sequence === walletLoadSequence) {
      renderWalletPanel();
      if (paymentMethodSelect.value === "cash") updatePaymentMethodCopy();
    }
  }
}

async function startWalletTopup() {
  const button = $("#wallet-topup-button");
  if (!walletEnabled || !bookingApi || !isCustomerMode() || button.disabled || !navigator.onLine) return;
  const amountCents = Number($("#wallet-topup-amount").value);
  const provider = $("#wallet-topup-provider").value;
  button.disabled = true;
  hidden("#wallet-error", true);
  hidden("#wallet-status", false);
  text("#wallet-status", t("Starting your top-up…", "Iniciando tu recarga…"));
  try {
    const result = await bookingApi.createWalletTopup({ amountCents, provider });
    if (provider === "stripe") {
      if (!result.payment) throw new Error(t("The card top-up payment is unavailable.", "El pago de recarga con tarjeta no está disponible."));
      await mountEmbeddedPayment({
        payment: result.payment, bookingId: null, purpose: "wallet", button, feedback: $("#wallet-status"),
        expectedAmountCents: amountCents, topupId: result.topup.topupId,
      });
    } else {
      hidden("#wallet-status", true);
      openExternalPaymentDialog({
        kind: "topup", topupId: result.topup.topupId, provider, amountCents, payment: result.topup,
      });
    }
  } catch (error) {
    hidden("#wallet-status", true);
    hidden("#wallet-error", false);
    text("#wallet-error", errorMessage(error, t("The wallet top-up could not start. Try again.", "La recarga no pudo iniciarse. Inténtalo de nuevo.")));
  } finally {
    button.disabled = !navigator.onLine;
  }
}

function clearBackupSetup({ force = false } = {}) {
  const setup = activeBackupSetup;
  if (!setup) return;
  if (setup.submitting && !force) return;
  activeBackupSetup = null;
  if (setup.mounted) setup.element.unmount();
  $("#backup-card-element").replaceChildren();
  $("#backup-card-submit").disabled = true;
  hidden("#backup-card-status", true);
  hidden("#backup-card-error", true);
}

async function startBackupCardSetup() {
  if (!bookingApi || !isCustomerMode() || !stripePaymentsOpen() || !navigator.onLine || activeBackupSetup) return;
  hidden("#wallet-error", true);
  hidden("#wallet-status", false);
  text("#wallet-status", t("Preparing secure backup card form…", "Preparando formulario seguro de tarjeta de respaldo…"));
  try {
    const { setup } = await bookingApi.createPaymentMethodSetupIntent();
    if (setup.publishableKey !== stripePublishableKey || setup.testMode !== stripeTestMode) {
      throw new Error(t("The backup card setup does not match this app. No card form was opened.", "La configuración de tarjeta no coincide con esta app. No se abrió el formulario."));
    }
    const Stripe = await loadStripeJs();
    const stripe = Stripe(setup.publishableKey);
    if (!stripe || typeof stripe.elements !== "function" || typeof stripe.confirmSetup !== "function") {
      throw new Error(t("Stripe’s secure card form is unavailable right now.", "El formulario seguro de tarjeta de Stripe no está disponible en este momento."));
    }
    const elements = stripe.elements({ clientSecret: setup.clientSecret });
    const element = elements.create("payment");
    const dialog = $("#backup-card-dialog");
    const context = {
      stripe, elements, element, setupIntentId: setup.setupIntentId, button: $("#add-backup-card-button"),
      mounted: false, submitting: false,
    };
    activeBackupSetup = context;
    hidden("#backup-card-error", true);
    hidden("#backup-card-status", false);
    text("#backup-card-status", t("Loading Stripe’s secure card form…", "Cargando el formulario seguro de tarjeta de Stripe…"));
    if (!dialog.open) dialog.showModal();
    element.mount("#backup-card-element");
    context.mounted = true;
    element.on("ready", () => {
      if (activeBackupSetup !== context) return;
      $("#backup-card-submit").disabled = !navigator.onLine;
      hidden("#backup-card-status", true);
    });
    element.on("change", (event) => {
      if (activeBackupSetup !== context) return;
      hidden("#backup-card-error", !event.error);
      text("#backup-card-error", event.error?.message || "");
    });
    if (context.button) context.button.disabled = true;
    hidden("#wallet-status", true);
  } catch (error) {
    hidden("#wallet-status", true);
    hidden("#wallet-error", false);
    text("#wallet-error", errorMessage(error, t("The backup card form could not open. Try again.", "El formulario de tarjeta de respaldo no pudo abrirse. Inténtalo de nuevo.")));
  }
}

async function submitBackupCardSetup(event) {
  event.preventDefault();
  const context = activeBackupSetup;
  if (!context || context.submitting || !navigator.onLine) return;
  context.submitting = true;
  $("#backup-card-submit").disabled = true;
  $("#backup-card-cancel").disabled = true;
  hidden("#backup-card-error", true);
  hidden("#backup-card-status", false);
  text("#backup-card-status", t("Saving your backup card with Stripe…", "Guardando tu tarjeta de respaldo con Stripe…"));
  try {
    const result = await context.stripe.confirmSetup({
      elements: context.elements,
      confirmParams: { return_url: window.location.origin + window.location.pathname },
      redirect: "if_required",
    });
    if (activeBackupSetup !== context || !activeBackupSetup) return;
    if (result?.error) throw new Error(result.error.message || t("Stripe could not save this backup card.", "Stripe no pudo guardar esta tarjeta de respaldo."));
    const setupIntent = result?.setupIntent;
    if (!setupIntent || setupIntent.id !== context.setupIntentId || setupIntent.status !== "succeeded") {
      throw new Error(t("Stripe did not confirm the backup card. Try again.", "Stripe no confirmó la tarjeta de respaldo. Inténtalo de nuevo."));
    }
    await bookingApi.savePaymentMethod({ setupIntentId: setupIntent.id });
    if ($("#backup-card-dialog").open) $("#backup-card-dialog").close();
    hidden("#wallet-error", true);
    hidden("#wallet-status", false);
    text("#wallet-status", t("Backup card saved. Cash rides are now available.", "Tarjeta de respaldo guardada. Los viajes en efectivo ya están disponibles."));
    await loadWalletData({ quiet: true });
    if (currentQuote) updateQuoteActions(currentQuote);
  } catch (error) {
    if (activeBackupSetup !== context) return;
    hidden("#backup-card-status", true);
    hidden("#backup-card-error", false);
    text("#backup-card-error", errorMessage(error, t("The backup card could not be saved. Try again.", "La tarjeta de respaldo no pudo guardarse. Inténtalo de nuevo.")));
  } finally {
    if (activeBackupSetup === context) {
      context.submitting = false;
      $("#backup-card-cancel").disabled = false;
      $("#backup-card-submit").disabled = !navigator.onLine || !context.mounted;
    }
  }
}

async function removeBackupMethod(methodId) {
  if (!bookingApi || !isCustomerMode() || !navigator.onLine) return;
  hidden("#backup-methods-error", true);
  try {
    await bookingApi.removePaymentMethod({ methodId });
    await loadWalletData({ quiet: true });
    if (paymentMethodSelect.value === "cash" && backupMethods.length === 0) {
      updatePaymentMethodCopy();
      if (currentQuote) updateQuoteActions(currentQuote);
    }
  } catch (error) {
    hidden("#backup-methods-error", false);
    text("#backup-methods-error", errorMessage(error, t("The backup card could not be removed. Try again.", "La tarjeta de respaldo no pudo quitarse. Inténtalo de nuevo.")));
  }
}

function updateQuoteActions(quote) {
  const signedInPassenger = isCustomerMode();
  const methods = availablePaymentMethods();
  const canRequestRide = bookingRequestsEnabled && methods.length > 0;
  const recurring = $("#repeat-weekly-toggle").checked;
  const paymentMethod = updatePaymentMethodCopy();
  const validPaymentMethod = paymentMethodEnabled(paymentMethod) && !recurring;
  const validFare = Boolean(
    quoteAllowsBooking(quote) &&
      quote.id &&
      Number.isFinite(quote.fare?.total) &&
      !hasUnpricedStops(quote) &&
      new Date(quote.expiresAt).getTime() > Date.now(),
  );
  const incompleteFare = quote?.fare?.total === null || hasUnpricedStops(quote);
  const hasSubmittedRide = Boolean(currentBooking || currentRecurringSeries);
  $("#signin-to-request-button").hidden = signedInPassenger || !canRequestRide;
  $("#signin-to-request-button").disabled = Boolean(authSetupError) || !authClient || !navigator.onLine;
  requestRideButton.hidden = !signedInPassenger || recurring || !canRequestRide;
  requestRideButton.textContent = paymentMethod === "card" && stripePaymentsOpen()
    ? t("Review card and request ride", "Revisar tarjeta y solicitar viaje")
    : t("Request this ride", "Solicitar este viaje");
  requestRideButton.disabled = !canRequestRide || !signedInPassenger || !validFare || !validPaymentMethod || !navigator.onLine || hasSubmittedRide || termsAgreeCheckbox?.checked !== true;
  const weeklyButton = $("#request-recurring-button");
  weeklyButton.hidden = !weeklyBookingsEnabled || !signedInPassenger || !recurring || !canRequestRide || hasSubmittedRide;
  weeklyButton.disabled = weeklyButton.hidden || !validFare || paymentMethod !== "card" || !stripePaymentsOpen() || !navigator.onLine || isRequestingBooking || !currentTrip?.recurrence;
  const quoteNote = $(".quote-note");
  if (quoteNote) {
    quoteNote.textContent = !canRequestRide
      ? t("Ride requests are closed right now. You can still review this route and estimate.", "Las solicitudes de viaje están cerradas en este momento. Aún puedes revisar esta ruta y el estimado.")
      : paymentMethod !== "card" && !recurring
        ? t("Review the fare before continuing to payment. The driver must accept before the ride is confirmed.", "Revisa la tarifa antes de continuar al pago. El conductor debe aceptar para confirmar el viaje.")
      : !stripeTestMode ? t("Review the fare before authorizing your card. The driver must accept before the ride is confirmed.", "Revisa la tarifa antes de autorizar tu tarjeta. El conductor debe aceptar para confirmar el viaje.")
      : quote.provisional
        ? t("This provisional beta estimate uses sample rates. It is not a confirmed fare; the ride is confirmed only after a driver accepts.", "Este estimado provisional de beta usa tarifas de muestra. No es una tarifa confirmada; el viaje se confirma solo después de que un conductor acepte.")
        : t("This estimate uses the returned route and fare. The ride is confirmed only after a driver accepts.", "Este estimado usa la ruta y la tarifa devueltas. El viaje se confirma solo después de que un conductor acepte.");
  }
  hidden("#unpriced-stop-note", !incompleteFare);
  hidden("#fare-known-subtotal-row", !incompleteFare);
  hidden("#fare-total-row", !Number.isFinite(quote?.fare?.total));
  hidden("#stop-warning", !hasUnpricedStops(quote));
  renderLoyaltyBookingPanel();
}

function renderFare(quote) {
  const currencyCode = quote.currency || "USD";
  const fare = quote.fare;
  const needsSubtotalLabel = fare.total === null || hasUnpricedStops(quote);
  text("#estimate-total-label", needsSubtotalLabel ? t("Known subtotal", "Subtotal conocido") : t("Estimated fare", "Tarifa estimada"));
  $("#estimate-total").setAttribute("aria-label", needsSubtotalLabel ? t("Known fare subtotal", "Subtotal de tarifa conocido") : t("Estimated fare", "Tarifa estimada"));
  text("#estimate-total", Number.isFinite(fare.total) ? formatCurrency(fare.total, currencyCode) : formatCurrency(fare.knownSubtotal, currencyCode));
  text("#fare-base", formatCurrency(fare.baseFare, currencyCode));
  text(
    "#fare-distance",
    `${quote.route.distanceMiles.toFixed(1)} mi · ${formatCurrency(fare.distanceCharge, currencyCode)}`,
  );
  text(
    "#fare-duration",
    `${Math.round(quote.route.durationMinutes)} min · ${formatCurrency(fare.durationCharge, currencyCode)}`,
  );
  hidden("#minimum-adjustment-row", !(fare.minimumAdjustment > 0));
  text("#fare-minimum-adjustment", formatCurrency(fare.minimumAdjustment || 0, currencyCode));
  text("#fare-booking-fee", formatCurrency(fare.bookingFee, currencyCode));
  text("#fare-stop-charge", Number.isFinite(fare.stopCharge) ? formatCurrency(fare.stopCharge, currencyCode) : t("Not priced", "Sin precio"));
  hidden("#fare-stop-row", activeStops().length === 0);
  text("#fare-known-subtotal", formatCurrency(fare.knownSubtotal, currencyCode));
  text("#fare-total", Number.isFinite(fare.total) ? formatCurrency(fare.total, currencyCode) : t("Not available", "No disponible"));
  renderTripReview(currentTrip);
  const hasStops = activeStops().length > 0;
  const stopStatus = hasStops && fare.stopCharge === null
    ? t(" Stop charge is not priced; the amount shown is a subtotal.", " El cargo por parada no tiene precio; el monto mostrado es un subtotal.")
    : hasStops
      ? t(` Includes ${formatCurrency(fare.stopCharge, currencyCode)} for stops.`, ` Incluye ${formatCurrency(fare.stopCharge, currencyCode)} por paradas.`)
      : "";
  text(
    "#unpriced-stop-note",
    hasUnpricedStops(quote)
      ? t("Stop pricing is incomplete. This subtotal is for planning only, and this route cannot be requested yet.", "El precio de las paradas está incompleto. Este subtotal es solo para planificar y esta ruta aún no se puede solicitar.")
      : t("A complete fare is not available for this route. This known subtotal is for planning only.", "No hay una tarifa completa disponible para esta ruta. Este subtotal conocido es solo para planificar."),
  );
  const expiryTime = quote.expiresAt
    ? new Intl.DateTimeFormat(appLocale(), { timeZone: EASTERN_TIME_ZONE, hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(new Date(quote.expiresAt))
    : t("sign in to refresh before requesting", "inicia sesión para actualizar antes de solicitar");
  text("#quote-validity", `${quote.provisional && !bookingRequestsEnabled ? t("Provisional beta estimate · ", "Estimado provisional de beta · ") : "Estimate · "}${quote.expiresAt ? t(`valid until ${expiryTime}`, `válido hasta ${expiryTime}`) : expiryTime}${stopStatus}`);
  quoteDetails.hidden = false;
  quoteEmpty.hidden = true;
  quoteError.hidden = true;
  quoteExpired.hidden = true;
  syncLoyaltyPreviewWithQuote(quote);
  updateQuoteActions(quote);
}

function renderTripReview(trip) {
  if (!trip) return;
  syncCvgPickupHint();
  text("#review-pickup", selectedPlaces.pickup?.label || t("Pickup unavailable", "Recogida no disponible"));
  text("#review-destination", selectedPlaces.destination?.label || t("Destination unavailable", "Destino no disponible"));
  const stopLabels = activeStops().map((stop) => selectedPlaces[stop.kind]?.label).filter(Boolean);
  hidden("#review-stops-row", stopLabels.length === 0);
  text("#review-stops", stopLabels.join(" · "));
  text("#review-passengers", `${trip.passengerCount} ${trip.passengerCount === 1 ? t("passenger", "pasajero") : t("passengers", "pasajeros")}`);
  if (trip.recurrence) {
    const names = trip.recurrence.weekdays.map((day) => new Intl.DateTimeFormat(appLocale(), { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, day - 1))));
    text("#review-schedule", t(`${names.join(", ")} · ${trip.recurrence.pickupTime} ET · ${trip.recurrence.startDate} to ${trip.recurrence.endDate}`, `${names.join(", ")} · ${trip.recurrence.pickupTime} ET · ${trip.recurrence.startDate} a ${trip.recurrence.endDate}`));
  } else {
    text("#review-schedule", new Intl.DateTimeFormat(appLocale(), {
      timeZone: EASTERN_TIME_ZONE,
      weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short",
    }).format(new Date(trip.pickupAt)));
  }
}

function setQuoteExpired() {
  if (!currentQuote?.expiresAt || new Date(currentQuote.expiresAt).getTime() > Date.now()) return;
  quoteExpired.hidden = false;
  requestRideButton.disabled = true;
  $("#request-recurring-button").disabled = true;
  resetLoyaltyPreview();
  text("#quote-validity", t("This provisional fare estimate has expired.", "Este estimado provisional de tarifa venció."));
}

function scheduleQuoteExpiry(quote) {
  clearTimeout(quoteExpiryTimer);
  if (!quote.expiresAt) return;
  const remaining = new Date(quote.expiresAt).getTime() - Date.now();
  if (!Number.isFinite(remaining) || remaining <= 0) {
    setQuoteExpired();
    return;
  }
  quoteExpiryTimer = window.setTimeout(setQuoteExpired, remaining + 25);
}

function selectedAddress(kind) {
  const input = addressInput(kind);
  const place = selectedPlaces[kind];
  if (!place || input.value.trim() !== place.label) {
    input.setCustomValidity(t("Choose an address from the suggestions.", "Elige una dirección de las sugerencias."));
    input.setAttribute("aria-invalid", "true");
    return null;
  }
  if (place.savedRebook === true && rebookSource) {
    return { placeId: `saved:${kind}` };
  }
  if (typeof place.placeId !== "string" || !place.placeId.trim()) {
    input.setCustomValidity(t("Choose a valid address from the suggestions.", "Elige una dirección válida de las sugerencias."));
    input.setAttribute("aria-invalid", "true");
    return null;
  }
  return { placeId: place.placeId };
}

function validateTrip() {
  setFormError(rideFormError, "");
  setAddressFieldError("pickup", "");
  setAddressFieldError("destination", "");
  for (const kind of addressKinds) {
    addressInput(kind).setCustomValidity("");
    addressInput(kind).removeAttribute("aria-invalid");
  }
  pickupTimeInput.setCustomValidity("");
  $("#recurrence-start").setCustomValidity("");
  $("#recurrence-end").setCustomValidity("");

  const pickup = selectedAddress("pickup");
  const destination = selectedAddress("destination");
  if (!pickup || !destination) {
    if (!pickup) setAddressFieldError("pickup", t("Choose a pickup address from the suggestions.", "Elige una dirección de recogida de las sugerencias."));
    if (!destination) setAddressFieldError("destination", t("Choose a destination address from the suggestions.", "Elige una dirección de destino de las sugerencias."));
    rideForm.reportValidity();
    setFormError(rideFormError, t("Choose a pickup and destination from the address suggestions.", "Elige una recogida y un destino de las sugerencias de direcciones."));
    (!pickup ? pickupInput : destinationInput).focus();
    return null;
  }
  if (!rideForm.checkValidity()) {
    rideForm.reportValidity();
    setFormError(rideFormError, t("Check the highlighted trip details.", "Revisa los datos del viaje resaltados."));
    return null;
  }
  const stops = [];
  for (const stop of activeStops()) {
    const selected = selectedAddress(stop.kind);
    if (!selected) {
      stop.input.focus();
      setFormError(rideFormError, t(`Choose Stop ${stop.kind.slice(-1)} from its address suggestions, or remove it.`, `Elige la parada ${stop.kind.slice(-1)} de sus sugerencias de direcciones o elimínala.`));
      return null;
    }
    stops.push(selected);
  }
  const places = [
    { kind: "pickup", input: pickupInput, place: selectedPlaces.pickup, selection: pickup },
    ...activeStops().map((stop, index) => ({ ...stop, selection: stops[index] })),
    { kind: "destination", input: destinationInput, place: selectedPlaces.destination, selection: destination },
  ];
  const seenPlaceIds = new Set();
  const seenLabels = new Set();
  for (const item of places) {
    const normalizedLabel = item.input.value.trim().toLocaleLowerCase();
    if (seenPlaceIds.has(item.selection.placeId) || seenLabels.has(normalizedLabel)) {
      item.input.setCustomValidity(t("Each stop must be at a different location.", "Cada parada debe estar en una ubicación diferente."));
      item.input.setAttribute("aria-invalid", "true");
      if (item.kind === "pickup" || item.kind === "destination") {
        setAddressFieldError(item.kind, t("Choose a different location from the other places in this trip.", "Elige una ubicación diferente a los otros lugares de este viaje."));
      }
      item.input.focus();
      setFormError(rideFormError, t("Pickup, stops, and destination must all be different locations.", "La recogida, las paradas y el destino deben ser ubicaciones diferentes."));
      return null;
    }
    seenPlaceIds.add(item.selection.placeId);
    seenLabels.add(normalizedLabel);
  }

  const recurring = $("#repeat-weekly-toggle").checked;
  if (recurring && rebookSource) {
    setFormError(rideFormError, t("Weekly rides need addresses chosen from the suggestions. Turn off weekly repeat to book this ride again.", "Los viajes semanales necesitan direcciones elegidas de las sugerencias. Desactiva la repetición semanal para reservar este viaje de nuevo."));
    return null;
  }
  let pickupAt;
  let recurrence = null;
  if (recurring) {
    recurrence = validateRecurringPlan();
    if (recurrence.error) {
      setFormError(rideFormError, recurrence.error);
      return null;
    }
    pickupAt = recurrence.occurrences[0].at;
  } else {
    const candidates = easternWallTimeCandidates(pickupTimeInput.value);
    if (candidates.length !== 1) {
      const message = candidates.length === 0
        ? t("That pickup time does not exist in Eastern Time because of the daylight-saving clock change. Choose another time.", "Esa hora de recogida no existe en la hora del Este por el cambio al horario de verano. Elige otra hora.")
        : t("That pickup time is ambiguous during the Eastern Time daylight-saving change. Choose another time.", "Esa hora de recogida es ambigua durante el cambio al horario de verano de la hora del Este. Elige otra hora.");
      pickupTimeInput.setCustomValidity(message);
      pickupTimeInput.focus();
      setFormError(rideFormError, message);
      return null;
    }
    pickupAt = candidates[0];
    if (pickupAt.getTime() <= Date.now() + 5 * 60 * 1000) {
      pickupTimeInput.setCustomValidity(t("Choose a pickup time at least five minutes in the future.", "Elige una hora de recogida al menos cinco minutos en el futuro."));
      pickupTimeInput.focus();
      setFormError(rideFormError, t("Choose a pickup time at least five minutes in the future.", "Elige una hora de recogida al menos cinco minutos en el futuro."));
      return null;
    }
  }

  const passengerCount = Number(passengersInput.value);
  if (!Number.isInteger(passengerCount) || passengerCount < 1 || passengerCount > 6) {
    passengersInput.setCustomValidity(t("Choose between one and six passengers.", "Elige entre uno y seis pasajeros."));
    rideForm.reportValidity();
    setFormError(rideFormError, t("Choose between one and six passengers.", "Elige entre uno y seis pasajeros."));
    return null;
  }

  return {
    pickup,
    stops,
    destination,
    pickupAt: pickupAt.toISOString(),
    passengerCount,
    recurrence,
  };
}

async function requestRouteAndFare(event) {
  event.preventDefault();
  if (!bookingApi) {
    setFormError(rideFormError, t("Route estimates are not configured yet. Try again later.", "Los estimados de ruta aún no están configurados. Inténtalo más tarde."));
    return;
  }
  if (!navigator.onLine) {
    setFormError(rideFormError, t("Connect to the internet to calculate a route and fare.", "Conéctate a internet para calcular una ruta y una tarifa."));
    return;
  }
  const trip = validateTrip();
  if (!trip) return;

  clearBookingStatus();
  routeResult.hidden = true;
  quoteDetails.hidden = true;
  quoteEmpty.hidden = true;
  quoteExpired.hidden = true;
  quoteError.hidden = true;
  routeError.hidden = true;
  routeStatus.textContent = t("Finding the driving route and fare…", "Buscando la ruta en auto y la tarifa…");
  mapError.hidden = true;
  mapLoading.hidden = true;
  routeMap?.clearRoute();
  setRouteBusy(true);
  const sequence = ++quoteRequestSequence;
  currentTrip = trip;
  resetCustomerDriverPreferences();

  try {
    const quoteOptions = {
      isCurrent: () => sequence === quoteRequestSequence,
      onRetry: () => { routeStatus.textContent = t("Checking the route again…", "Revisando la ruta de nuevo…"); },
    };
    const result = rebookSource
      ? await bookingApi.createRebookQuote(rebookSource.bookingId, {
          extraTimePolicy: "v1",
          pickupAt: trip.pickupAt,
          passengerCount: trip.passengerCount,
        }, quoteOptions)
      : await bookingApi.createRouteQuote({
          extraTimePolicy: "v1",
          pickup: trip.pickup,
          stops: trip.stops,
          destination: trip.destination,
          pickupAt: trip.pickupAt,
          passengerCount: trip.passengerCount,
        }, quoteOptions);
    if (sequence !== quoteRequestSequence) return;
    const quote = result?.quote ?? result;
    if (!isValidQuote(quote)) throw new Error(t("The routing service returned an incomplete estimate. Please try again.", "El servicio de rutas devolvió un estimado incompleto. Inténtalo de nuevo."));

    currentQuote = quote;
    renderFare(quote);
    trackQuoteShown(quote);
    if (isCustomerMode()) void loadCustomerDriverPreferences(trip.pickupAt);
    routeResult.hidden = false;
    text("#route-distance", `${quote.route.distanceMiles.toFixed(1)} mi`);
    text("#route-duration", `${Math.round(quote.route.durationMinutes)} min`);
    routeStatus.textContent = t("Route and fare estimate ready.", "Estimado de ruta y tarifa listo.");
    scheduleQuoteExpiry(quote);
    revealQuoteEstimate();

    if (routeMap) {
      mapLoading.hidden = false;
      try {
        await routeMap.setRoute({ ...quote.route, stops: quote.route.stops || quote.stops || [] });
        mapError.hidden = true;
      } catch {
        mapError.hidden = false;
      } finally {
        mapLoading.hidden = true;
      }
    } else {
      mapError.hidden = false;
    }
  } catch (error) {
    if (sequence !== quoteRequestSequence) return;
    currentQuote = null;
    routeError.hidden = false;
    quoteError.hidden = false;
    quoteEmpty.hidden = true;
    const errorText = errorMessage(error, t("We couldn’t find a route or calculate the fare. Please try again.", "No pudimos encontrar una ruta ni calcular la tarifa. Inténtalo de nuevo."));
    const message = $("#repeat-weekly-toggle").checked && /ambiguous|nonexistent|daylight.?saving|dst/i.test(errorText)
      ? t("A selected weekly pickup time falls in an Eastern daylight-saving clock change and cannot be repeated. Choose another time.", "Una hora de recogida semanal seleccionada coincide con el cambio al horario de verano de la hora del Este y no se puede repetir. Elige otra hora.")
      : errorText;
    const rebookRecovery = rebookSource && /could not be found/i.test(errorText)
      ? t(" Search for the pickup and destination again.", " Busca de nuevo la recogida y el destino.")
      : "";
    if (rebookRecovery) clearRebookSource();
    const displayMessage = `${message}${rebookRecovery}`;
    routeError.textContent = displayMessage;
    quoteError.textContent = displayMessage;
    routeStatus.textContent = "";
  } finally {
    if (sequence === quoteRequestSequence) setRouteBusy(false);
  }
}

function bookingStatusCopy(status) {
  const normalized = String(status || "").toLowerCase();
  if (["accepted", "assigned", "driver_en_route", "arrived", "in_progress", "completed"].includes(normalized)) return "accepted";
  if (normalized === "declined") return "declined";
  if (normalized === "cancelled" || normalized === "canceled") return "cancelled";
  return "requested";
}

const paymentMethodLabels = Object.freeze({
  card: t("Card", "Tarjeta"),
  cash: t("Cash", "Efectivo"),
  wallet: t("Steadlane Wallet", "Cartera Steadlane"),
  paypal: "PayPal",
  venmo: "Venmo",
  venmo_manual: "Venmo",
  cash_app: t("Cash App", "Cash App"),
  zelle: "Zelle",
});

function paymentMethodEnabled(method) {
  if (method === "card") return stripePaymentsOpen();
  if (method === "cash") return cashRidesEnabled;
  if (method === "wallet") return walletEnabled;
  if (method === "paypal") return directPaymentsEnabled && paypalEnabled;
  if (method === "venmo") return directPaymentsEnabled && venmoEnabled;
  if (method === "venmo_manual") return directPaymentsEnabled && venmoManualEnabled;
  if (method === "cash_app") return directPaymentsEnabled && cashAppEnabled;
  if (method === "zelle") return directPaymentsEnabled && zelleEnabled;
  return false;
}

function availablePaymentMethods() {
  return ["card", "cash", "wallet", "paypal", "venmo", "venmo_manual", "cash_app", "zelle"].filter(paymentMethodEnabled);
}

function restorePaymentPreference(methods) {
  if (!sessionUserId || !signedInRole || !bookingRequestsEnabled || paymentPreferenceUserId === sessionUserId) return;
  paymentPreferenceUserId = sessionUserId;
  try {
    const preference = localStorage.getItem(`steadlane.payment-preference.${sessionUserId}`);
    if (methods.includes(preference)) paymentMethodSelect.value = preference;
  } catch { /* Storage may be disabled. */ }
}

function savePaymentPreference() {
  if (!sessionUserId || !signedInRole || !paymentMethodEnabled(paymentMethodSelect.value)) return;
  try {
    localStorage.setItem(`steadlane.payment-preference.${sessionUserId}`, paymentMethodSelect.value);
  } catch { /* Storage may be disabled. */ }
}

function formatLoyaltyPercent(bps) {
  const value = Number(bps) / 100;
  return Number.isInteger(value) ? String(value) : String(Math.round(value * 100) / 100);
}

function loyaltyKindLabel(kind) {
  const labels = {
    owner_grant: t("Reward from Steadlane", "Recompensa de Steadlane"),
    owner_adjustment: t("Balance adjustment", "Ajuste de saldo"),
    ride_reward: t("Earned on a ride", "Ganado en un viaje"),
    ride_redemption: t("Used on a ride", "Usado en un viaje"),
    redemption_refund: t("Returned after cancellation", "Devuelto tras una cancelación"),
  };
  return labels[kind] || t("Steadlane Bucks activity", "Movimiento de Steadlane Bucks");
}

function loyaltyCouponDetails(coupon) {
  const parts = [t(`${coupon.percentOff}% off`, `${coupon.percentOff}% de descuento`)];
  if (Number.isSafeInteger(coupon.maxDiscountCents) && coupon.maxDiscountCents > 0) {
    parts.push(t(`up to ${formatCurrency(coupon.maxDiscountCents / 100, "USD")}`, `hasta ${formatCurrency(coupon.maxDiscountCents / 100, "USD")}`));
  }
  if (Number.isSafeInteger(coupon.minFareCents) && coupon.minFareCents > 0) {
    parts.push(t(`fare ${formatCurrency(coupon.minFareCents / 100, "USD")} or more`, `tarifa de ${formatCurrency(coupon.minFareCents / 100, "USD")} o más`));
  }
  if (coupon.expiresAt) {
    parts.push(t(`expires ${formatOwnerOperationsTime(coupon.expiresAt)}`, `vence ${formatOwnerOperationsTime(coupon.expiresAt)}`));
  }
  return parts.join(" · ");
}

function loyaltyDateLabel(value) {
  const date = new Date(value || "");
  if (!Number.isFinite(date.getTime())) return t("Date unavailable", "Fecha no disponible");
  return new Intl.DateTimeFormat(appLocale(), { month: "short", day: "numeric", year: "numeric" }).format(date);
}

function resetLoyaltyPreview({ message = "" } = {}) {
  loyaltyPreviewSequence += 1;
  loyaltyPreview = null;
  isApplyingLoyalty = false;
  hidden("#loyalty-booking-error", !message);
  if (message) text("#loyalty-booking-error", message);
  renderLoyaltyPreviewUI();
}

function resetLoyaltyState() {
  loyaltyLoadSequence += 1;
  loyaltyState = null;
  resetLoyaltyPreview();
  hidden("#passenger-rewards-panel", true);
  renderRewardsPanel();
  hidden("#rewards-content", true);
  hidden("#rewards-loading", true);
  hidden("#rewards-error", true);
  hidden("#rewards-retry", true);
  renderLoyaltyBookingPanel();
}

function currentLoyaltyApplication() {
  if (!loyaltyPreview || !currentQuote || !isCustomerMode()) return null;
  if (!currentQuote.expiresAt || new Date(currentQuote.expiresAt).getTime() <= Date.now()) return null;
  const fareCents = Math.round(Number(currentQuote.fare?.total) * 100);
  if (loyaltyPreview.quoteId !== currentQuote.id || loyaltyPreview.fareCents !== fareCents) return null;
  return loyaltyPreview;
}

function syncLoyaltyPreviewWithQuote(quote) {
  if (!loyaltyPreview) {
    renderLoyaltyPreviewUI(quote);
    return;
  }
  const fareCents = Math.round(Number(quote?.fare?.total) * 100);
  if (loyaltyPreview.quoteId !== quote?.id || loyaltyPreview.fareCents !== fareCents) resetLoyaltyPreview();
  else renderLoyaltyPreviewUI(quote);
}

function updateLoyaltyBookingControls() {
  const panel = $("#loyalty-booking-panel");
  if (!panel) return;
  const applyButton = $("#loyalty-apply-button");
  const removeButton = $("#loyalty-remove-button");
  const canUse = Boolean(currentQuote && currentQuote.id && quoteAllowsBooking(currentQuote) &&
    !hasUnpricedStops(currentQuote) && Number.isFinite(currentQuote.fare?.total));
  const hasSelection = $("#loyalty-use-bucks")?.checked === true || ($("#loyalty-coupon-code")?.value.trim().length || 0) > 0;
  if (applyButton) {
    applyButton.textContent = isApplyingLoyalty ? t("Applying rewards…", "Aplicando recompensas…") : t("Apply rewards", "Aplicar recompensas");
    applyButton.disabled = !bookingApi || !navigator.onLine || isApplyingLoyalty || !canUse || !hasSelection || !loyaltyState || panel.hidden;
  }
  if (removeButton) removeButton.disabled = isApplyingLoyalty || !loyaltyPreview;
  const useBucks = $("#loyalty-use-bucks");
  if (useBucks) useBucks.disabled = isApplyingLoyalty || !loyaltyState || loyaltyState.bucksBalanceCents < 1;
  const couponInput = $("#loyalty-coupon-code");
  if (couponInput) couponInput.disabled = isApplyingLoyalty;
  for (const button of $$("#loyalty-coupon-chips [data-loyalty-coupon-code]")) button.disabled = isApplyingLoyalty;
}

function renderLoyaltyPreviewUI(quote = currentQuote) {
  const applied = currentLoyaltyApplication();
  const preview = applied?.preview || null;
  const currencyCode = quote?.currency || "USD";
  hidden("#fare-rewards-row", !preview);
  hidden("#fare-due-row", !preview);
  if (preview) {
    text("#fare-rewards-discount", `−${formatCurrency(preview.discountCents / 100, currencyCode)}`);
    text("#fare-due", formatCurrency(preview.amountDueCents / 100, currencyCode));
  }
  const summary = $("#loyalty-booking-summary");
  if (summary) {
    summary.hidden = !preview;
    if (preview) {
      const parts = [];
      if (preview.coupon) {
        parts.push(t(`Coupon ${preview.coupon.code} (${preview.couponPercent}% off): −${formatCurrency(preview.couponDiscountCents / 100, currencyCode)}`, `Cupón ${preview.coupon.code} (${preview.couponPercent}% de descuento): −${formatCurrency(preview.couponDiscountCents / 100, currencyCode)}`));
      }
      if (preview.bucksAppliedCents > 0) {
        parts.push(t(`Steadlane Bucks: −${formatCurrency(preview.bucksAppliedCents / 100, currencyCode)}`, `Steadlane Bucks: −${formatCurrency(preview.bucksAppliedCents / 100, currencyCode)}`));
      }
      parts.push(t(`Due now: ${formatCurrency(preview.amountDueCents / 100, currencyCode)}`, `A pagar ahora: ${formatCurrency(preview.amountDueCents / 100, currencyCode)}`));
      let line = parts.join(" · ");
      if (preview.amountDueCents === preview.minimumDueCents) {
        line += ` ${t("At least $1.00 must stay on your payment method.", "Al menos $1.00 debe quedar en tu método de pago.")}`;
      }
      summary.textContent = line;
    }
  }
  const removeButton = $("#loyalty-remove-button");
  if (removeButton) removeButton.hidden = !preview;
  updateLoyaltyBookingControls();
}

function renderLoyaltyBookingPanel() {
  const panel = $("#loyalty-booking-panel");
  if (!panel) return;
  const recurring = $("#repeat-weekly-toggle")?.checked === true;
  const visible = loyaltyEnabled && isCustomerMode() && Boolean(loyaltyState) && Boolean(currentQuote) &&
    quoteDetails?.hidden === false && !recurring && Boolean(currentQuote?.id) && quoteAllowsBooking(currentQuote) &&
    !hasUnpricedStops(currentQuote) && Number.isFinite(currentQuote?.fare?.total);
  panel.hidden = !visible;
  if (!visible) return;
  const balanceCents = loyaltyState.bucksBalanceCents;
  text("#loyalty-booking-balance", balanceCents > 0
    ? t(`Available: ${formatCurrency(balanceCents / 100, "USD")} in Steadlane Bucks`, `Disponible: ${formatCurrency(balanceCents / 100, "USD")} en Steadlane Bucks`)
    : t("No Steadlane Bucks yet. Complete a ride to earn more.", "Aún no tienes Steadlane Bucks. Completa un viaje para ganar más."));
  const useBucks = $("#loyalty-use-bucks");
  if (useBucks && balanceCents < 1) useBucks.checked = false;
  const suggestions = $("#loyalty-coupon-suggestions");
  if (suggestions) {
    suggestions.replaceChildren();
    for (const coupon of loyaltyState.coupons) {
      const option = document.createElement("option");
      option.value = coupon.code;
      option.label = `${coupon.title} (${coupon.percentOff}% off)`;
      suggestions.append(option);
    }
  }
  const chips = $("#loyalty-coupon-chips");
  if (chips) {
    chips.replaceChildren();
    for (const coupon of loyaltyState.coupons) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button button--quiet loyalty-coupon-chip";
      button.dataset.loyaltyCouponCode = coupon.code;
      button.textContent = `${coupon.code} · ${coupon.percentOff}%`;
      button.setAttribute("aria-label", t(`Use coupon ${coupon.code}: ${coupon.title}`, `Usar cupón ${coupon.code}: ${coupon.title}`));
      chips.append(button);
    }
    chips.hidden = loyaltyState.coupons.length === 0;
  }
  renderLoyaltyPreviewUI(currentQuote);
  updateLoyaltyBookingControls();
}

function renderRewardsPanel() {
  const panel = $("#passenger-rewards-panel");
  if (!panel) return;
  if (!loyaltyEnabled || !isCustomerMode()) {
    panel.hidden = true;
    return;
  }
  if (!loyaltyState) return;
  text("#rewards-balance", formatCurrency(loyaltyState.bucksBalanceCents / 100, "USD"));
  text("#rewards-lifetime", t(`Lifetime earned ${formatCurrency(loyaltyState.lifetimeEarnedCents / 100, "USD")} · Lifetime used ${formatCurrency(loyaltyState.lifetimeRedeemedCents / 100, "USD")}`, `Ganado en total ${formatCurrency(loyaltyState.lifetimeEarnedCents / 100, "USD")} · Usado en total ${formatCurrency(loyaltyState.lifetimeRedeemedCents / 100, "USD")}`));
  const percent = formatLoyaltyPercent(loyaltyState.earnRateBps);
  text("#rewards-earn-rate", loyaltyState.earnRateBps > 0
    ? t(`Earn ${percent}% back in Steadlane Bucks on every completed ride.`, `Gana ${percent}% de vuelta en Steadlane Bucks en cada viaje completado.`)
    : t("Automatic ride rewards are paused right now. Steadlane can still give Steadlane Bucks and coupons.", "Las recompensas automáticas están en pausa ahora. Steadlane aún puede dar Steadlane Bucks y cupones."));
  const couponList = $("#rewards-coupons-list");
  if (couponList) {
    couponList.replaceChildren();
    for (const coupon of loyaltyState.coupons) {
      const item = document.createElement("li");
      item.className = "rewards-coupon";
      const info = document.createElement("div");
      const heading = document.createElement("p");
      heading.className = "rewards-coupon__code";
      heading.textContent = coupon.code;
      const title = document.createElement("p");
      title.className = "rewards-coupon__title";
      title.textContent = coupon.title;
      const details = document.createElement("p");
      details.className = "input-hint";
      details.textContent = loyaltyCouponDetails(coupon);
      info.append(heading, title, details);
      const use = document.createElement("button");
      use.type = "button";
      use.className = "button button--quiet";
      use.dataset.rewardsUseCoupon = coupon.code;
      use.textContent = t("Use on a ride", "Usar en un viaje");
      use.setAttribute("aria-label", t(`Use coupon ${coupon.code} on a ride`, `Usar el cupón ${coupon.code} en un viaje`));
      item.append(info, use);
      couponList.append(item);
    }
    couponList.hidden = loyaltyState.coupons.length === 0;
    hidden("#rewards-coupons-empty", loyaltyState.coupons.length > 0);
  }
  const ledgerList = $("#rewards-ledger-list");
  if (ledgerList) {
    ledgerList.replaceChildren();
    for (const entry of loyaltyState.ledger) {
      const item = document.createElement("li");
      item.className = "rewards-ledger-item";
      const head = document.createElement("p");
      head.className = "rewards-ledger-item__heading";
      const signed = entry.amountCents > 0
        ? `+${formatCurrency(entry.amountCents / 100, "USD")}`
        : `−${formatCurrency(Math.abs(entry.amountCents) / 100, "USD")}`;
      head.textContent = t(`${loyaltyKindLabel(entry.kind)} · ${signed} · Balance ${formatCurrency(entry.balanceAfterCents / 100, "USD")}`, `${loyaltyKindLabel(entry.kind)} · ${signed} · Saldo ${formatCurrency(entry.balanceAfterCents / 100, "USD")}`);
      const meta = document.createElement("p");
      meta.className = "input-hint";
      meta.textContent = `${loyaltyDateLabel(entry.createdAt)}${entry.note ? ` · ${entry.note}` : ""}`;
      item.append(head, meta);
      ledgerList.append(item);
    }
    ledgerList.hidden = loyaltyState.ledger.length === 0;
    hidden("#rewards-ledger-empty", loyaltyState.ledger.length > 0);
  }
}

async function loadLoyalty({ quiet = false } = {}) {
  if (!loyaltyEnabled || !bookingApi || !signedInRole || !isCustomerMode() || !navigator.onLine) {
    if (!loyaltyEnabled) resetLoyaltyState();
    return;
  }
  const sequence = ++loyaltyLoadSequence;
  const session = sessionSequence;
  const panel = $("#passenger-rewards-panel");
  const showing = Boolean(panel && !panel.hidden);
  if (showing && !quiet) {
    hidden("#rewards-loading", false);
    hidden("#rewards-error", true);
    hidden("#rewards-retry", true);
    hidden("#rewards-content", true);
  }
  try {
    const result = await bookingApi.getLoyalty();
    if (sequence !== loyaltyLoadSequence || session !== sessionSequence) return;
    loyaltyState = result.loyalty;
    hidden("#rewards-loading", true);
    hidden("#rewards-error", true);
    hidden("#rewards-retry", true);
    hidden("#rewards-content", false);
    renderRewardsPanel();
    renderLoyaltyBookingPanel();
    if (currentQuote) renderLoyaltyPreviewUI(currentQuote);
  } catch (error) {
    if (sequence !== loyaltyLoadSequence || session !== sessionSequence) return;
    hidden("#rewards-loading", true);
    if (showing) {
      hidden("#rewards-content", true);
      hidden("#rewards-error", false);
      hidden("#rewards-retry", false);
      text("#rewards-error", errorMessage(error, t("Steadlane Rewards are unavailable right now.", "Steadlane Rewards no está disponible ahora.")));
    }
    renderLoyaltyBookingPanel();
  }
}

function showLoyaltyBookingMessage(kind, message) {
  if (kind === "error") {
    hidden("#loyalty-booking-status", true);
    hidden("#loyalty-booking-error", false);
    text("#loyalty-booking-error", message);
  } else {
    hidden("#loyalty-booking-error", true);
    hidden("#loyalty-booking-status", false);
    text("#loyalty-booking-status", message);
  }
}

async function applyLoyaltyRewards() {
  if (!loyaltyEnabled || !bookingApi || !loyaltyState || isApplyingLoyalty || !currentQuote) return;
  const quote = currentQuote;
  const fareCents = Math.round(Number(quote.fare?.total) * 100);
  if (!Number.isSafeInteger(fareCents) || fareCents < 100) {
    showLoyaltyBookingMessage("error", t("Get a complete fare before applying rewards.", "Obtén una tarifa completa antes de aplicar recompensas."));
    return;
  }
  const useBucks = $("#loyalty-use-bucks")?.checked === true;
  const rawCode = ($("#loyalty-coupon-code")?.value || "").trim().toUpperCase();
  if (!useBucks && !rawCode) {
    showLoyaltyBookingMessage("error", t("Choose Steadlane Bucks or enter a coupon code before applying rewards.", "Elige Steadlane Bucks o escribe un código de cupón antes de aplicar recompensas."));
    return;
  }
  let code = null;
  if (rawCode) {
    if (!LOYALTY_COUPON_CODE_PATTERN.test(rawCode)) {
      showLoyaltyBookingMessage("error", t("Use 4 to 24 letters, numbers, dashes, or underscores for the coupon code.", "Usa de 4 a 24 letras, números, guiones o guiones bajos para el código del cupón."));
      $("#loyalty-coupon-code")?.focus();
      return;
    }
    code = rawCode;
  }
  const bucksCents = useBucks ? loyaltyState.bucksBalanceCents : 0;
  const sequence = ++loyaltyPreviewSequence;
  isApplyingLoyalty = true;
  hidden("#loyalty-booking-error", true);
  hidden("#loyalty-booking-status", false);
  text("#loyalty-booking-status", t("Checking your rewards…", "Revisando tus recompensas…"));
  updateLoyaltyBookingControls();
  try {
    const result = await bookingApi.previewLoyalty({ fareCents, bucksCents, couponCode: code });
    if (sequence !== loyaltyPreviewSequence) return;
    if (!currentQuote || currentQuote.id !== quote.id || Math.round(Number(currentQuote.fare?.total) * 100) !== fareCents) return;
    const preview = result.preview;
    loyaltyPreview = { quoteId: quote.id, fareCents, requestCode: code, requestBucks: bucksCents, preview };
    hidden("#loyalty-booking-status", true);
    hidden("#loyalty-booking-error", true);
    renderLoyaltyPreviewUI(quote);
    if (preview.discountCents === 0) {
      showLoyaltyBookingMessage("info", t("No discount applied. Check the coupon or add Steadlane Bucks.", "No se aplicó ningún descuento. Revisa el cupón o agrega Steadlane Bucks."));
    }
  } catch (error) {
    if (sequence !== loyaltyPreviewSequence) return;
    loyaltyPreview = null;
    renderLoyaltyPreviewUI(quote);
    showLoyaltyBookingMessage("error", errorMessage(error, t("Rewards could not be applied. Check the code and try again.", "No se pudieron aplicar las recompensas. Revisa el código e inténtalo de nuevo.")));
  } finally {
    if (sequence === loyaltyPreviewSequence) {
      isApplyingLoyalty = false;
      updateLoyaltyBookingControls();
    }
  }
}

function handleLoyaltySelectionChange() {
  const applied = currentLoyaltyApplication();
  if (applied) {
    const useBucks = $("#loyalty-use-bucks")?.checked === true;
    const code = ($("#loyalty-coupon-code")?.value || "").trim().toUpperCase();
    const sameBucks = useBucks === (applied.requestBucks > 0);
    const sameCode = code === (applied.requestCode || "");
    if (!sameBucks || !sameCode) {
      resetLoyaltyPreview();
      hidden("#loyalty-booking-error", true);
      showLoyaltyBookingMessage("info", t("Selections changed. Apply rewards to update the discount.", "Cambiaron las selecciones. Aplica las recompensas para actualizar el descuento."));
    }
  }
  updateLoyaltyBookingControls();
}

function useRewardsCoupon(code) {
  const normalized = String(code || "").trim().toUpperCase();
  if (!LOYALTY_COUPON_CODE_PATTERN.test(normalized)) return;
  const input = $("#loyalty-coupon-code");
  if (input) input.value = normalized;
  showPassengerPanel("booking");
  resetLoyaltyPreview();
  hidden("#loyalty-booking-error", true);
  hidden("#loyalty-booking-status", true);
  if (currentQuote && $("#loyalty-booking-panel") && !$("#loyalty-booking-panel").hidden) {
    void applyLoyaltyRewards();
  } else {
    input?.focus();
  }
}

function updatePaymentMethodCopy() {
  const methods = availablePaymentMethods();
  restorePaymentPreference(methods);
  $("#payment-method-note")?.classList.remove("payment-method-note--warning");
  cardPaymentOption.disabled = !stripePaymentsOpen();
  for (const [method, option] of Object.entries(paymentMethodOptions)) {
    option.hidden = !paymentMethodEnabled(method);
    option.disabled = !paymentMethodEnabled(method);
  }
  if (!methods.includes(paymentMethodSelect.value)) {
    paymentMethodSelect.value = methods.includes("card") ? "card" : (methods[0] || "card");
  }
  const method = paymentMethodSelect.value;
  paymentMethodSelect.disabled = !bookingRequestsEnabled || methods.length === 0;
  hidden("#wallet-panel", !bookingRequestsEnabled || (!walletEnabled && !cashRidesEnabled && !stripePaymentsOpen()) || !signedInRole);
  hidden("#saved-card-field", method !== "card" || !signedInRole || !stripePaymentsOpen());
  if (!weeklyBookingsEnabled) $("#repeat-weekly-toggle").checked = false;
  $("#weekly-bookings-disabled").hidden = weeklyBookingsEnabled;
  $("#repeat-weekly-toggle").disabled = !weeklyBookingsEnabled;
  $("#recurrence-options").hidden = !$("#repeat-weekly-toggle").checked;
  if (!bookingRequestsEnabled || methods.length === 0) {
    text("#payment-method-note", t("Card payments and ride requests are closed in this preview. No booking or payment will be placed.", "Los pagos con tarjeta y las solicitudes de viaje están cerrados en esta vista previa. No se hará ninguna reserva ni pago."));
    text("#request-ride-note", t("Ride requests are unavailable while the launch checks are incomplete.", "Las solicitudes de viaje no están disponibles mientras faltan controles de lanzamiento."));
  } else if ($("#repeat-weekly-toggle").checked) {
    text("#payment-method-note", t("Authorize each ride separately in your ride history. Each hold is charged only after a driver accepts.", "Autoriza cada viaje por separado en tu historial de viajes. Cada retención se cobra solo después de que un conductor acepte."));
    text("#request-ride-note", t("Saving a schedule places no holds. Drivers only see rides you authorize.", "Guardar un horario no hace retenciones. Los conductores solo ven los viajes que autorizas."));
  } else if (method === "cash") {
    const backup = backupMethods[0];
    if (signedInRole && !backup) {
      $("#payment-method-note")?.classList.add("payment-method-note--warning");
      text("#payment-method-note", t("Cash rides need a verified backup card for late cancellation fees. Add a backup card below before you request the ride.", "Los viajes en efectivo necesitan una tarjeta de respaldo verificada para cargos por cancelación tardía. Agrega una tarjeta de respaldo abajo antes de solicitar el viaje."));
      text("#request-ride-note", t("Add a backup card below to request a cash ride. Saving a card does not charge you.", "Agrega una tarjeta de respaldo abajo para solicitar un viaje en efectivo. Guardar una tarjeta no te cobra."));
    } else if (signedInRole && backup) {
      text("#payment-method-note", t(`Pay the driver in cash when the ride ends. Late cancellation fees use your backup card ending in ${backup.last4}.`, `Paga al conductor en efectivo al terminar el viaje. Los cargos por cancelación tardía usan tu tarjeta de respaldo terminada en ${backup.last4}.`));
      text("#request-ride-note", t("Request the ride now. The driver collects the fare in cash at the end of the trip.", "Solicita el viaje ahora. El conductor cobra la tarifa en efectivo al final del recorrido."));
    } else {
      text("#payment-method-note", t("Pay the driver in cash when the ride ends. A verified backup card is required for late cancellation fees.", "Paga al conductor en efectivo al terminar el viaje. Se requiere una tarjeta de respaldo verificada para cargos por cancelación tardía."));
      text("#request-ride-note", t("Request the ride now. The driver collects the fare in cash at the end of the trip.", "Solicita el viaje ahora. El conductor cobra la tarifa en efectivo al final del recorrido."));
    }
  } else if (method === "wallet") {
    text("#payment-method-note", t("Ride credit is held when you request the ride and charged when the trip finishes.", "El crédito de viaje se retiene al solicitar el viaje y se cobra al finalizar el recorrido."));
    text("#request-ride-note", t("Your wallet must cover the fare. Add funds below if your balance is low.", "Tu cartera debe cubrir la tarifa. Agrega fondos abajo si tu saldo es bajo."));
  } else if (method === "paypal" || method === "venmo") {
    text("#payment-method-note", t("Approve the fare in PayPal or Venmo. The payment goes to Steadlane and is captured when the trip finishes.", "Aprueba la tarifa en PayPal o Venmo. El pago va a Steadlane y se cobra al finalizar el recorrido."));
    text("#request-ride-note", t("Send the ride request, then approve the payment to make it visible to drivers.", "Envía la solicitud de viaje y luego aprueba el pago para que los conductores la vean."));
  } else if (["cash_app", "zelle", "venmo_manual"].includes(method)) {
    const provider = paymentMethodLabels[method];
    text("#payment-method-note", t(`Send the fare to Steadlane on ${provider} and submit the payment reference for verification.`, `Envía la tarifa a Steadlane por ${provider} y envía tu referencia para verificación.`));
    text("#request-ride-note", t("Drivers see the request after Steadlane verifies the payment.", "Los conductores ven la solicitud después de que Steadlane verifica el pago."));
  } else {
    text("#payment-method-note", t("Card authorization uses Stripe’s secure in-app form. The card is held at request time and charged only after a driver accepts.", "La autorización de tarjeta usa el formulario seguro de Stripe dentro de la app. La tarjeta se retiene al solicitar y se cobra solo después de que un conductor acepte."));
    text("#request-ride-note", t("Review the trip and confirm a card authorization in the next step. The driver sees the request after the hold is in place.", "Revisa el viaje y confirma la autorización de tarjeta en el siguiente paso. El conductor ve la solicitud cuando la retención está aplicada."));
  }
  renderWalletPanel();
  return method;
}

function isPendingCashAppVerification(booking) {
  return ["cash_app", "zelle", "venmo_manual"].includes(booking?.paymentMethod) && booking?.directPaymentStatus === "pending_verification";
}

function cashAppPaymentRejected(booking) {
  return ["cash_app", "zelle", "venmo_manual"].includes(booking?.paymentMethod) &&
    ["authorization_failed", "payment_failed"].includes(String(booking?.paymentStatus || "").toLowerCase()) &&
    booking?.directPaymentStatus !== "pending_verification";
}

function cashAppVerificationCopy() {
  return t("Payment is waiting for Steadlane to verify the receipt reference.", "El pago espera que Steadlane verifique la referencia del recibo.");
}

function cashAppRejectedCopy() {
  return t("Cash App did not approve this payment. Cancel this request and book a new ride to pay with Cash App.", "Cash App no aprobó este pago. Cancela esta solicitud y reserva un viaje nuevo para pagar con Cash App.");
}

function paymentStatusCopy(status, method = "card", bookingStatus = "", directPaymentStatus = null) {
  const normalized = String(status || "").toLowerCase();
  const acceptedRide = ["accepted", "assigned"].includes(String(bookingStatus || "").toLowerCase());
  if (normalized === "reconciliation_required") {
    return method === "card"
      ? t("A Stripe payment needs review. Do not pay again; contact Steadlane before sending another payment.", "Un pago de Stripe necesita revisión. No pagues de nuevo; contacta a Steadlane antes de enviar otro pago.")
      : t("This payment needs review. Do not pay again; contact Steadlane before sending another payment.", "Este pago necesita revisión. No pagues de nuevo; contacta a Steadlane antes de enviar otro pago.");
  }
  if (acceptedRide && normalized === "authorization_failed") {
    return t("The original card hold could not be charged. Continue Checkout to authorize the accepted ride again.", "No se pudo cobrar la retención original de la tarjeta. Continúa a Checkout para autorizar de nuevo el viaje aceptado.");
  }
  if (acceptedRide && normalized === "authorization_expired") {
    return t("The card hold expired before capture. Continue Checkout to authorize the accepted ride again.", "La retención de tarjeta venció antes del cobro. Continúa a Checkout para autorizar de nuevo el viaje aceptado.");
  }
  if (normalized === "cancelled") return t("The ride was cancelled. No further payment is due.", "El viaje fue cancelado. No se debe ningún pago adicional.");
  if (["cash_app", "zelle", "venmo_manual"].includes(method) && directPaymentStatus === "pending_verification") return cashAppVerificationCopy();
  if (method === "cash_app" && ["authorization_failed", "payment_failed"].includes(normalized)) return cashAppRejectedCopy();
  if (["zelle", "venmo_manual"].includes(method) && ["authorization_failed", "payment_failed"].includes(normalized)) return t("Steadlane could not verify this payment. Cancel this request before booking again.", "Steadlane no pudo verificar este pago. Cancela esta solicitud antes de reservar de nuevo.");
  if (method !== "card") {
    const labels = {
      method_required: t("Choose a payment method for this ride.", "Elige un método de pago para este viaje."),
      authorization_pending: method === "cash_app"
        ? t("Send the fare on Cash App and submit the payment reference, or start the payment to continue.", "Envía la tarifa por Cash App y envía la referencia de pago, o inicia el pago para continuar.")
        : t("Complete the direct payment to send the ride to drivers.", "Completa el pago directo para enviar el viaje a los conductores."),
      payment_pending: t("Complete the payment to send the ride to drivers.", "Completa el pago para enviar el viaje a los conductores."),
      pending_verification: cashAppVerificationCopy(),
      authorized: method === "wallet"
        ? t("Ride credit is held for this trip. The final fare is deducted at completion.", "El crédito de viaje está retenido para este recorrido. La tarifa final se deduce al completar.")
        : method === "cash"
          ? t("Payment is due in cash to the driver at the end of the ride.", "El pago se debe en efectivo al conductor al finalizar el viaje.")
          : t("Payment is authorized. It is captured when the trip finishes.", "El pago está autorizado. Se cobra al finalizar el recorrido."),
      due_on_arrival: t("Pay the driver in cash when the ride ends.", "Paga al conductor en efectivo al terminar el viaje."),
      received: t("The driver recorded the cash fare as collected.", "El conductor registró la tarifa en efectivo como cobrada."),
      paid: method === "cash_app" ? t("Payment confirmed. Thank you.", "Pago confirmado. Gracias.") : t("Payment received.", "Pago recibido."),
      authorization_failed: t("The payment did not complete. Continue the payment or cancel this ride request.", "El pago no se completó. Continúa el pago o cancela esta solicitud."),
      payment_failed: t("The payment did not complete. Continue the payment or cancel this ride request.", "El pago no se completó. Continúa el pago o cancela esta solicitud."),
      refunded: t("This payment was refunded.", "Este pago fue reembolsado."),
      partially_refunded: t("Part of this payment was refunded.", "Parte de este pago fue reembolsado."),
      reconciliation_required: t("This payment needs review. Do not pay again; contact Steadlane before sending another payment.", "Este pago necesita revisión. No pagues de nuevo; contacta a Steadlane antes de enviar otro pago."),
    };
    return labels[normalized] || (normalized ? t("Payment status is unavailable.", "El estado del pago no está disponible.") : t("Payment status is being checked.", "Se está revisando el estado del pago."));
  }
  if (!stripePaymentsOpen() && method === "card") return t("Card authorization is not set up in this preview.", "La autorización de tarjeta no está configurada en esta vista previa.");
  const labels = {
    method_required: t("Choose a payment method for this ride.", "Elige un método de pago para este viaje."),
    authorization_pending: t("Stripe is setting up a temporary card hold. The card has not been charged.", "Stripe está preparando una retención temporal de tarjeta. No se ha cobrado la tarjeta."),
    authorized: t("A temporary card hold is in place. The card has not been charged.", "Hay una retención temporal de tarjeta aplicada. No se ha cobrado la tarjeta."),
    capture_pending: t("The driver accepted. Stripe is charging the held amount.", "El conductor aceptó. Stripe está cobrando el monto retenido."),
    capture_failed: t("The driver accepted, but Stripe could not complete the charge. Retry the card payment; Checkout will ask for a new hold if needed.", "El conductor aceptó, pero Stripe no pudo completar el cobro. Reintenta el pago con tarjeta; Checkout pedirá una nueva retención si es necesario."),
    authorization_failed: t("Stripe could not place the card hold. Retry the in-app card authorization, or cancel this pending request.", "Stripe no pudo aplicar la retención de tarjeta. Reintenta la autorización de tarjeta en la app o cancela esta solicitud pendiente."),
    authorization_expired: t("The card hold expired before acceptance. Retry the in-app card authorization, or cancel this pending request.", "La retención de tarjeta venció antes de la aceptación. Reintenta la autorización de tarjeta en la app o cancela esta solicitud pendiente."),
    paid: t("Stripe confirmed the charge for this ride.", "Stripe confirmó el cobro de este viaje."),
    partially_refunded: t("Part of this payment was refunded.", "Parte de este pago fue reembolsada."),
    refunded: t("This payment was refunded.", "Este pago fue reembolsado."),
    cancelled: t("The ride was cancelled; the card authorization was released.", "El viaje fue cancelado; se liberó la autorización de tarjeta."),
  };
  return labels[normalized] || (normalized ? t("Payment status is unavailable.", "El estado del pago no está disponible.") : t("Payment status is being checked.", "Se está revisando el estado del pago."));
}

function canStartCheckout(booking) {
  const paymentStatus = String(booking?.paymentStatus || "").toLowerCase();
  const bookingStatus = bookingStatusCopy(booking?.status);
  const method = booking?.paymentMethod;
  if (["paypal", "venmo", "venmo_manual", "cash_app", "zelle"].includes(method)) {
    return isCustomerMode() && paymentMethodEnabled(method) && bookingStatus === "requested" &&
      ["authorization_pending", "payment_pending", "authorization_failed", "payment_failed"].includes(paymentStatus) &&
      booking?.directPaymentStatus !== "pending_verification" &&
      !cashAppPaymentRejected(booking) &&
      !checkoutConfirmationPending.has(booking?.id);
  }
  return stripePaymentsOpen() &&
    isCustomerMode() &&
    method === "card" &&
    ((bookingStatus === "requested" && ["authorization_pending", "authorization_failed", "authorization_expired"].includes(paymentStatus)) ||
      (bookingStatus === "accepted" && ["authorization_pending", "authorization_failed", "authorization_expired", "authorized", "capture_pending", "capture_failed"].includes(paymentStatus))) &&
    !checkoutConfirmationPending.has(booking?.id);
}

function checkoutButtonLabel(paymentStatus, paymentMethod = "card") {
  const normalized = String(paymentStatus || "unpaid").toLowerCase();
  if (paymentMethod !== "card") {
    return paymentMethod === "cash_app"
      ? t("Continue Cash App payment", "Continuar pago con Cash App")
      : t(`Continue ${paymentMethodLabels[paymentMethod] || "direct"} payment`, `Continuar pago con ${paymentMethodLabels[paymentMethod] || "directo"}`);
  }
  if (["authorized", "capture_pending", "capture_failed"].includes(normalized)) return t("Retry card charge", "Reintentar cobro a la tarjeta");
  if (["authorization_failed", "authorization_expired"].includes(normalized)) return t("Retry card authorization", "Reintentar autorización de tarjeta");
  if (normalized === "capture_failed") return t("Retry card payment", "Reintentar pago con tarjeta");
  return t("Continue card authorization", "Continuar autorización de tarjeta");
}

function setCheckoutButton(button, booking, { opening = false } = {}) {
  if (!button) return;
  button.hidden = !canStartCheckout(booking);
  button.textContent = opening
    ? (booking?.paymentMethod && booking.paymentMethod !== "card"
      ? t("Opening payment…", "Abriendo pago…")
      : t("Opening secure card form…", "Abriendo formulario seguro de tarjeta…"))
    : checkoutButtonLabel(booking?.paymentStatus, booking?.paymentMethod || "card");
  button.disabled = opening || !navigator.onLine || activeCheckoutBookingId === booking?.id;
}

function customerDispatchCopy(booking) {
  if (booking?.dispatchStatus === "cancelled_no_drivers") {
    return t("No eligible listed driver could take this ride. Your request was cancelled. Please check other rideshare apps for another ride.", "Ningún conductor elegible de la lista pudo tomar este viaje. Tu solicitud fue cancelada. Revisa otras apps de viaje compartido para conseguir otro viaje.");
  }
  if (typeof booking?.dispatchMessage === "string" && booking.dispatchMessage.trim()) return booking.dispatchMessage;
  if (booking?.dispatchStatus === "waiting") {
    return t("Steadlane is checking the first preferred or eligible listed driver for this request.", "Steadlane está revisando al primer conductor preferido o elegible de la lista para esta solicitud.");
  }
  if (booking?.dispatchStatus === "fallback") {
    return t("A driver declined or became unavailable. Steadlane is checking the next eligible listed driver.", "Un conductor rechazó o dejó de estar disponible. Steadlane está revisando al siguiente conductor elegible de la lista.");
  }
  return "";
}

function displayTravelTime(element, ride, passenger = true) {
  if (!element) return;
  const state = travelTime(ride);
  element.hidden = !state;
  element.replaceChildren();
  if (!state) { element.updateClock = null; return; }
  element.setAttribute("aria-live", "off");
  const heading = document.createElement("strong");
  const line = document.createElement("p");
  const detail = document.createElement("small");
  const money = cents => formatCurrency(cents / 100, "USD");
  const original = Number.isSafeInteger(ride.amountDueCents) ? ride.amountDueCents : Math.round(ride.fareTotal * 100);
  const render = () => {
    const travel = travelTime(ride);
    heading.textContent = ride.paymentStatus === "paid"
      ? t("Charged so far ", "Cobrado hasta ahora ") + money(original + travel.paid) : t("Quoted fare ", "Tarifa cotizada ") + money(original);
    const timer = travel.remaining > 300 ? t("Estimated time left ", "Tiempo estimado restante ") + elapsedLabel(travel.remaining - 300)
      : travel.remaining > 0 ? t("Free time left ", "Tiempo gratis restante ") + elapsedLabel(travel.remaining)
      : t("Extra time ", "Tiempo extra ") + elapsedLabel(travel.extra);
    line.textContent = travel.done ? t("Extra travel ", "Recorrido extra ") + elapsedLabel(travel.extra) + " · " + money(travel.fee)
      : (travel.paused ? t("Paused for stop · ", "En pausa por parada · ") : "") + timer;
    if (travel.done) {
      detail.textContent = ride.extraRefund ? t("Extra payment refunded ", "Pago extra reembolsado ") + money(ride.extraRefund)
        : ride.extraPaidAt ? t("Extra time paid separately", "Tiempo extra pagado por separado")
        : ride.extraFailed && travel.due ? t("Payment failed. Pay ", "No se pudo procesar el pago. Paga ") + money(travel.due) + t(" to request new rides.", " para solicitar nuevos viajes.")
        : travel.due ? t("Balance due ", "Saldo pendiente ") + money(travel.due) + t(" · Fare with extra time ", " · Tarifa con tiempo extra ") + money(original + travel.fee)
        : travel.fee ? t("Extra time payment unavailable · check original payment", "Pago de tiempo extra no disponible · revisa el pago original")
        : travel.accrued ? t("Under $0.50 · waived", "Menos de $0.50 · exento") : t("No extra travel charge", "Sin cargo por recorrido extra");
    } else {
      detail.textContent = t("Additional ", "Adicional ") + money(travel.accrued) + " · " +
        (travel.accrued > 0 && travel.accrued < 50 ? t("Waived if under $0.50 at finish", "Se exime si es menos de $0.50 al finalizar") :
        t("Estimated fare with extra time ", "Tarifa estimada con tiempo extra ") + money(original + travel.fee)) +
        t(" · Five minutes free, then $0.30/min. Separate payment after the ride.", " · Cinco minutos gratis y luego $0.30/min. Pago separado después del viaje.");
    }
  };
  render();
  element.append(heading, line, detail);
  if (!state.done) element.updateClock = render;
  else element.updateClock = null;
  if (passenger && state.due > 0 && stripePaymentsOpen()) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "button button--primary";
    button.textContent = t("Pay extra time ", "Pagar tiempo extra ") + money(state.due);
    const feedback = document.createElement("p");
    feedback.setAttribute("role", "status");
    button.addEventListener("click", async () => {
      if (activeStripePayment || button.disabled) return;
      button.disabled = true;
      try {
        const payment = await bookingApi.extraTimePayment(ride.id);
        await mountEmbeddedPayment({ payment, bookingId: ride.id, purpose: "travel", button, feedback, expectedAmountCents: state.due });
      } catch (error) {
        feedback.textContent = errorMessage(error, t("Refresh the ride to check the balance.", "Actualiza el viaje para revisar el saldo."));
        button.disabled = false;
      }
    });
    element.append(button, feedback);
  }
}

window.setInterval(() => {
  if (!document.hidden) for (const meter of $$("[data-travel-meter]:not([hidden])")) meter.updateClock?.();
}, 1000);

function renderBookingStatus(booking, { focus = false } = {}) {
  currentBooking = booking;
  displayTravelTime($("#booking-meter"), booking);
  const status = bookingStatusCopy(booking?.status);
  bookingStatus.hidden = false;
  for (const name of ["requested", "accepted", "declined", "cancelled"]) {
    hidden(`#booking-${name}`, name !== status);
  }
  cancelRideButton.hidden = status !== "requested" && !cancellationTerms(booking);
  cancelRideButton.disabled = isCancellingBooking || !navigator.onLine;
  const paymentMessage = paymentStatusCopy(booking?.paymentStatus, booking?.paymentMethod, booking?.status, booking?.directPaymentStatus);
  const pendingCardAuthorization = status === "requested" && booking?.paymentMethod === "card" &&
    ["authorization_pending", "authorization_failed", "authorization_expired"].includes(String(booking?.paymentStatus || "").toLowerCase());
  const pendingDirectVerification = status === "requested" && isPendingCashAppVerification(booking);
  const rejectedCashAppPayment = status === "requested" && cashAppPaymentRejected(booking);
  const pendingDirectPayment = !pendingDirectVerification && !rejectedCashAppPayment && status === "requested" && ["paypal", "venmo", "venmo_manual", "cash_app", "zelle"].includes(booking?.paymentMethod) &&
    ["authorization_pending", "authorization_failed", "payment_pending", "payment_failed"].includes(String(booking?.paymentStatus || "").toLowerCase());
  text("#booking-requested-step-label", pendingCardAuthorization ? t("Card authorization", "Autorización de tarjeta") : (pendingDirectPayment || pendingDirectVerification || rejectedCashAppPayment) ? t("Payment", "Pago") : t("Request sent", "Solicitud enviada"));
  text("#booking-requested-heading", pendingCardAuthorization ? t("Complete card authorization", "Completar autorización de tarjeta") : pendingDirectVerification ? t("Verification pending", "Verificación pendiente") : rejectedCashAppPayment ? t(`${paymentMethodLabels[booking.paymentMethod]} payment not approved`, `Pago de ${paymentMethodLabels[booking.paymentMethod]} no aprobado`) : pendingDirectPayment ? t("Complete your payment", "Completa tu pago") : t("Waiting for a driver", "Esperando a un conductor"));
  text("#booking-requested-description", pendingCardAuthorization
    ? t(`${paymentMessage} The driver will see the request after the hold is in place.`, `${paymentMessage} El conductor verá la solicitud cuando la retención esté aplicada.`)
    : pendingDirectVerification
      ? t(`${paymentMessage} The driver will see the request after Steadlane verifies it.`, `${paymentMessage} El conductor verá la solicitud después de que Steadlane la verifique.`)
    : rejectedCashAppPayment
      ? t(`${paymentMessage} No driver will see this request.`, `${paymentMessage} Ningún conductor verá esta solicitud.`)
    : pendingDirectPayment
      ? t(`${paymentMessage} The driver will see the request after payment is confirmed.`, `${paymentMessage} El conductor verá la solicitud cuando se confirme el pago.`)
      : t("Your request is waiting for a driver to accept.", "Tu solicitud espera que un conductor la acepte."));
  const dispatchCopy = customerDispatchCopy(booking);
  hidden("#booking-dispatch-message", !dispatchCopy);
  text("#booking-dispatch-message", dispatchCopy);
  text("#booking-accepted-payment-status", status === "accepted" ? paymentMessage : "");
  setCheckoutButton(payForRideButton, status === "accepted" ? booking : null, { opening: activeCheckoutBookingId === booking?.id });
  setCheckoutButton(payForPendingRideButton, status === "requested" ? booking : null, { opening: activeCheckoutBookingId === booking?.id });
  hidden("#checkout-error", true);
  hidden("#pending-checkout-error", true);
  text("#checkout-feedback", "");
  text("#pending-checkout-feedback", "");
  requestRideButton.hidden = true;
  $("#request-recurring-button").hidden = true;
  $("#signin-to-request-button").hidden = true;
  bookingStatusMessage.textContent =
    status === "accepted"
      ? t(`A driver accepted this ride request. ${paymentMessage}`, `Un conductor aceptó esta solicitud de viaje. ${paymentMessage}`)
      : status === "declined"
        ? t("No driver accepted this ride request.", "Ningún conductor aceptó esta solicitud de viaje.")
        : status === "cancelled"
          ? t("This ride request was cancelled.", "Esta solicitud de viaje fue cancelada.")
          : (pendingDirectPayment || pendingDirectVerification || rejectedCashAppPayment)
            ? paymentMessage
          : pendingCardAuthorization
            ? t(`Finish the card authorization before a driver can see the request. ${paymentMessage}`, `Completa la autorización de tarjeta para que un conductor pueda ver la solicitud. ${paymentMessage}`)
            : t(`Your ride request is waiting for a driver. ${paymentMessage}`, `Tu solicitud de viaje está esperando un conductor. ${paymentMessage}`);
  if (dispatchCopy) bookingStatusMessage.textContent = `${bookingStatusMessage.textContent} ${dispatchCopy}`;
  const rewardsCents = Number.isSafeInteger(booking?.loyaltyDiscountCents) ? booking.loyaltyDiscountCents : 0;
  if (rewardsCents > 0) {
    const dueCents = Number.isSafeInteger(booking?.amountDueCents) ? booking.amountDueCents : Math.max(0, Math.round(Number(booking.fareTotal) * 100) - rewardsCents);
    bookingStatusMessage.textContent = `${bookingStatusMessage.textContent} ${t(`Rewards saved ${formatCurrency(rewardsCents / 100, booking.currency || "USD")}; amount due ${formatCurrency(dueCents / 100, booking.currency || "USD")}.`, `Las recompensas ahorraron ${formatCurrency(rewardsCents / 100, booking.currency || "USD")}; monto a pagar ${formatCurrency(dueCents / 100, booking.currency || "USD")}.`)}`;
  }
  const phone = booking.passengerPhone;
  const driverDetails = $("#booking-driver-details");
  if (driverDetails && status === "accepted") {
    driverDetails.textContent = phone
      ? t(`The driver can reach you at ${phone}.`, `El conductor puede comunicarse contigo al ${phone}.`)
      : t("Your ride is confirmed. Check your account email for follow-up.", "Tu viaje está confirmado. Revisa el correo de tu cuenta para más detalles.");
  }
  if (focus) {
    bookingStatus.setAttribute("tabindex", "-1");
    bookingStatus.focus();
  }
}

function clearEmbeddedPayment({ force = false } = {}) {
  const payment = activeStripePayment;
  if (payment?.submitting && !force) return;
  activeStripePayment = null;
  if (payment?.mounted && payment.element) payment.element.unmount();
  $("#payment-element").replaceChildren();
  activeCheckoutBookingId = null;
  $("#payment-submit").disabled = true;
  $("#payment-cancel").disabled = false;
  hidden("#payment-status", true);
  hidden("#payment-error", true);
  text("#payment-status", "");
  text("#payment-error", "");
  if (payment?.feedback && payment.purpose === "tip") {
    payment.feedback.hidden = false;
    if (!payment.confirmed) {
      payment.feedback.textContent = t("The card form closed. Check tip status before trying again.", "Se cerró el formulario de tarjeta. Revisa el estado de la propina antes de intentarlo de nuevo.");
    }
  }
  if (payment?.button && payment.purpose === "travel" && !payment.confirmed) {
    payment.button.disabled = false;
    payment.feedback.textContent = t("Payment form closed. You can review the extra balance here.", "Se cerró el formulario de pago. Puedes revisar el saldo extra aquí.");
  }
  if (payment?.button && payment.purpose === "tip") {
    payment.button.disabled = !navigator.onLine;
  }
  if (payment?.purpose === "wallet") {
    const topupButton = $("#wallet-topup-button");
    if (topupButton) topupButton.disabled = !navigator.onLine;
    hidden("#wallet-status", true);
  }
  if (payment?.purpose === "ride" && !payment.confirmed) {
    // Closing the card form without authorizing must restore the ride's payment
    // button and status copy instead of leaving it disabled as "Opening…".
    // Only re-render the panel when it belongs to this ride; a history-row
    // payment must not replace the current ride panel.
    const ride = currentBooking?.id === payment.bookingId ? currentBooking : historyBookings.get(payment.bookingId);
    if (currentBooking?.id === payment.bookingId && ride) {
      renderBookingStatus(ride);
    } else {
      const panelButton = payment.button === payForRideButton || payment.button === payForPendingRideButton;
      if (ride && payment.button && !panelButton) setCheckoutButton(payment.button, ride);
      if (currentBooking) renderBookingStatus(currentBooking);
    }
  }
  for (const button of $$("#history-list [data-history-pay]")) {
    const booking = historyBookings.get(button.dataset.bookingId);
    button.disabled = !navigator.onLine || !canStartCheckout(booking);
  }
}

async function loadStripeJs() {
  if (typeof window.Stripe === "function") return window.Stripe;
  if (!stripeJsPromise) {
    stripeJsPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "https://js.stripe.com/v3/";
      script.async = true;
      script.dataset.steadlaneStripe = "true";
      script.onload = () => typeof window.Stripe === "function"
        ? resolve(window.Stripe)
        : reject(new Error(t("Stripe’s secure card form could not be loaded.", "No se pudo cargar el formulario seguro de tarjeta de Stripe.")));
      script.onerror = () => reject(new Error(t("Stripe’s secure card form could not be loaded. Check the connection and try again.", "No se pudo cargar el formulario seguro de tarjeta de Stripe. Revisa la conexión e inténtalo de nuevo.")));
      document.head.append(script);
    });
  }
  try {
    return await stripeJsPromise;
  } catch (error) {
    stripeJsPromise = null;
    throw error;
  }
}

function validateCardPayment(payment, expectedAmountCents = null) {
  return Boolean(
    payment && typeof payment === "object" &&
    stripePaymentsOpen() && payment.testMode === stripeTestMode &&
    typeof payment.publishableKey === "string" &&
    payment.publishableKey === stripePublishableKey &&
    typeof payment.clientSecret === "string" && payment.clientSecret.length >= 24 && payment.clientSecret.length <= 512 &&
    typeof payment.paymentIntentId === "string" && payment.paymentIntentId.length <= 128 &&
    Number.isSafeInteger(payment.amountCents) && payment.amountCents > 0 &&
    payment.currency === "usd" &&
    (expectedAmountCents === null || payment.amountCents === expectedAmountCents)
  );
}

async function mountEmbeddedPayment({ payment, bookingId, purpose, button, feedback, tipId = null, topupId = null, expectedAmountCents = null }) {
  if (!validateCardPayment(payment, expectedAmountCents)) {
    throw new Error(t("The card authorization does not match this ride. No card form was opened.", "La autorización de tarjeta no coincide con este viaje. No se abrió ningún formulario de tarjeta."));
  }
  const Stripe = await loadStripeJs();
  const stripe = Stripe(payment.publishableKey);
  if (payment.savedPaymentMethodSelected && purpose === "ride") {
    if (!stripe || typeof stripe.confirmCardPayment !== "function" || typeof stripe.retrievePaymentIntent !== "function") {
      throw new Error(t("Stripe’s secure card confirmation is unavailable.", "La confirmación segura de tarjeta de Stripe no está disponible."));
    }
    const dialog = $("#payment-dialog");
    const amount = formatCurrency(payment.amountCents / 100, "USD");
    text("#payment-submit", t("Continue with saved card", "Continuar con tarjeta guardada"));
    text("#stripe-mode-label", t("Stripe card authorization", "Autorización de tarjeta de Stripe"));
    text("#payment-heading", t("Authorize your saved card", "Autoriza tu tarjeta guardada"));
    text("#payment-amount", t(`${amount} · card hold`, `${amount} · retención de tarjeta`));
    text("#payment-description", t("Stripe may ask you to authenticate. Your card is charged after the driver accepts.", "Stripe puede pedirte autenticación. La tarjeta se cobra después de que el conductor acepte."));
    hidden("#payment-status", true);
    hidden("#payment-error", true);
    activeStripePayment = { stripe, savedStatus: payment.status, clientSecret: payment.clientSecret, bookingId, purpose,
      paymentIntentId: payment.paymentIntentId, amountCents: payment.amountCents, button, feedback, mounted: true, submitting: false, confirmed: false };
    if (!dialog.open) dialog.showModal();
    $("#payment-submit").disabled = !navigator.onLine;
    if (button) button.disabled = true;
    return;
  }
  if (!stripe || typeof stripe.elements !== "function" || typeof stripe.confirmPayment !== "function") {
    throw new Error(t("Stripe’s secure card form is unavailable right now.", "El formulario seguro de tarjeta de Stripe no está disponible en este momento."));
  }
  const elements = stripe.elements({ clientSecret: payment.clientSecret });
  const element = elements.create("payment");
  const dialog = $("#payment-dialog");
  const amount = formatCurrency(payment.amountCents / 100, payment.currency.toUpperCase());
  text("#payment-submit", stripeTestMode ? t("Confirm test payment", "Confirmar pago de prueba") : t(`Authorize ${amount}`, `Autorizar ${amount}`));
  text("#stripe-mode-label", stripeTestMode ? t("Stripe test payment", "Pago de prueba de Stripe") : t("Stripe card authorization", "Autorización de tarjeta de Stripe"));
  text("#payment-heading", purpose === "tip" ? t("Send an optional tip", "Enviar una propina opcional") : t("Authorize your card", "Autoriza tu tarjeta"));
  text("#payment-amount", purpose === "tip" ? t(`${amount} · separate optional tip · test mode`, `${amount} · propina opcional separada · modo de prueba`) : t(`${amount} · card hold${stripeTestMode ? " · test mode" : " · charged when accepted"}`, `${amount} · retención de tarjeta${stripeTestMode ? t(" · test mode", " · modo de prueba") : t(" · charged when accepted", " · se cobra al aceptar")}`));
  text("#payment-description", purpose === "tip"
    ? t("This optional tip is separate from the ride fare. The full tip amount goes to your driver; the tip is processed only in Stripe test mode.", "Esta propina opcional es aparte de la tarifa del viaje. El monto completo va a tu conductor; la propina se procesa solo en el modo de prueba de Stripe.")
    : t("Your card details go directly to Stripe. This creates a temporary authorization, not a charge. Steadlane does not receive your full card number.", "Los datos de tu tarjeta van directamente a Stripe. Esto crea una autorización temporal, no un cargo. Steadlane no recibe el número completo de tu tarjeta."));
  if (purpose === "travel") {
    text("#payment-submit", t("Pay ", "Pagar ") + amount);
    text("#stripe-mode-label", stripeTestMode ? t("Test payment", "Pago de prueba") : t("Extra travel time", "Tiempo de viaje adicional"));
    text("#payment-heading", t("Pay for extra travel time", "Pagar tiempo de recorrido extra"));
    text("#payment-amount", amount);
    text("#payment-description", t("This payment covers only the time beyond your estimate and five free minutes. Your original fare will not be charged again.", "Este pago cubre solo el tiempo que excede tu estimado y los cinco minutos gratis. No se volverá a cobrar la tarifa original."));
  }
  if (purpose === "wallet") {
    text("#payment-submit", stripeTestMode ? t("Confirm test top-up", "Confirmar recarga de prueba") : t(`Add ${amount}`, `Agregar ${amount}`));
    text("#stripe-mode-label", stripeTestMode ? t("Stripe test top-up", "Recarga de prueba de Stripe") : t("Wallet top-up", "Recarga de cartera"));
    text("#payment-heading", t("Add funds to Steadlane Wallet", "Agregar fondos a la Cartera Steadlane"));
    text("#payment-amount", t(`${amount} · wallet credit${stripeTestMode ? " · test mode" : ""}`, `${amount} · crédito de cartera${stripeTestMode ? " · modo de prueba" : ""}`));
    text("#payment-description", t("Your card details go directly to Stripe. The credit is added to your Steadlane Wallet after payment.", "Los datos de tu tarjeta van directamente a Stripe. El crédito se agrega a tu Cartera Steadlane después del pago."));
  }
  hidden("#payment-status", false);
  text("#payment-status", t("Loading Stripe’s secure card form…", "Cargando el formulario seguro de tarjeta de Stripe…"));
  hidden("#payment-error", true);
  const paymentContext = {
    stripe,
    elements,
    element,
    bookingId,
    purpose,
    tipId,
    topupId,
    paymentIntentId: payment.paymentIntentId,
    amountCents: payment.amountCents,
    button,
    feedback,
    mounted: false,
    submitting: false,
    confirmed: false,
  };
  activeStripePayment = paymentContext;
  if (!dialog.open) dialog.showModal();
  element.mount("#payment-element");
  paymentContext.mounted = true;
  element.on("ready", () => {
    if (activeStripePayment !== paymentContext) return;
    $("#payment-submit").disabled = !navigator.onLine;
    hidden("#payment-status", true);
  });
  element.on("change", (event) => {
    if (activeStripePayment !== paymentContext) return;
    const errorOutput = $("#payment-error");
    errorOutput.textContent = event.error?.message || "";
    errorOutput.hidden = !event.error;
  });
  if (feedback) {
    feedback.hidden = false;
    feedback.textContent = purpose === "tip" ? t("Secure tip form opened in test mode.", "Formulario seguro de propina abierto en modo de prueba.") : stripeTestMode ? t("Secure card form opened in test mode.", "Formulario seguro de tarjeta abierto en modo de prueba.") : t("Secure card form opened.", "Formulario seguro de tarjeta abierto.");
  }
  if (button) button.disabled = true;
}

async function submitEmbeddedPayment(event) {
  event.preventDefault();
  const payment = activeStripePayment;
  if (!payment || payment.submitting || !navigator.onLine) return;
  if (
    !stripePaymentsOpen() ||
    (payment.purpose === "travel" && !isCustomerMode()) ||
    (payment.purpose === "ride" && (!bookingRequestsEnabled || !isCustomerMode())) ||
    (payment.purpose === "wallet" && (!walletEnabled || !isCustomerMode() || typeof payment.topupId !== "string")) ||
    (payment.purpose === "tip" && (!driverTipsEnabled || !isCustomerMode()))
  ) {
    hidden("#payment-error", false);
    text("#payment-error", t("This payment is no longer available. Close the form and refresh your ride history.", "Este pago ya no está disponible. Cierra el formulario y actualiza tu historial de viajes."));
    return;
  }

  payment.submitting = true;
  $("#payment-submit").disabled = true;
  $("#payment-cancel").disabled = true;
  hidden("#payment-error", true);
  hidden("#payment-status", false);
  text("#payment-status", stripeTestMode ? t("Confirming with Stripe in test mode…", "Confirmando con Stripe en modo de prueba…") : t("Confirming with Stripe…", "Confirmando con Stripe…"));
  try {
    const result = payment.savedStatus
      ? payment.savedStatus === "requires_action"
        ? await payment.stripe.confirmCardPayment(payment.clientSecret)
        : await payment.stripe.retrievePaymentIntent(payment.clientSecret)
      : await payment.stripe.confirmPayment({
      elements: payment.elements,
      confirmParams: { return_url: window.location.origin + window.location.pathname },
      redirect: "if_required",
    });
    if (activeStripePayment !== payment) return;
    if (result?.error) throw new Error(result.error.message || t("Stripe could not confirm this payment.", "Stripe no pudo confirmar este pago."));
    const intent = result?.paymentIntent;
    if (
      !intent || intent.livemode !== !stripeTestMode || intent.id !== payment.paymentIntentId ||
      intent.currency !== "usd" || intent.amount !== payment.amountCents
    ) throw new Error(t("Stripe returned a payment that does not match this ride. Refresh before trying again.", "Stripe devolvió un pago que no coincide con este viaje. Actualiza antes de intentarlo de nuevo."));

    let confirmationCopy = "";
    if (payment.purpose === "travel") {
      if (!["succeeded", "processing"].includes(intent.status)) throw new Error(t("Check your extra time payment before trying again.", "Revisa tu pago de tiempo extra antes de intentarlo de nuevo."));
      confirmationCopy = t("Extra time payment submitted. Refreshing your ride…", "Pago de tiempo extra enviado. Actualizando tu viaje…");
    } else if (payment.purpose === "ride") {
      if (intent.status === "requires_capture") {
        confirmationCopy = t("Card authorization confirmed. The card is on hold and has not been charged.", "Autorización de tarjeta confirmada. La tarjeta está retenida y no se ha cobrado.");
        checkoutConfirmationPending.add(payment.bookingId);
      } else if (intent.status === "processing") {
        confirmationCopy = t("Stripe is still processing the card authorization. Refresh ride history before trying again.", "Stripe todavía está procesando la autorización de tarjeta. Actualiza el historial de viajes antes de intentarlo de nuevo.");
        checkoutConfirmationPending.add(payment.bookingId);
      } else if (intent.status === "succeeded") {
        confirmationCopy = t("Stripe reports this ride payment as complete. Refreshing the ride record now.", "Stripe reporta el pago de este viaje como completo. Actualizando el registro del viaje ahora.");
        checkoutConfirmationPending.add(payment.bookingId);
      } else {
        throw new Error(t("Stripe returned status “", "Stripe devolvió el estado “") + String(intent.status || "unknown") + t("”. Refresh ride history before trying again.", "”. Actualiza el historial de viajes antes de intentarlo de nuevo."));
      }
    } else if (payment.purpose === "wallet") {
      if (intent.status === "succeeded") {
        confirmationCopy = t("Card payment confirmed. Adding funds to your Steadlane Wallet…", "Pago con tarjeta confirmado. Agregando fondos a tu Cartera Steadlane…");
      } else if (intent.status === "processing") {
        confirmationCopy = t("Stripe is still processing the card top-up. Refresh your wallet before trying again.", "Stripe todavía está procesando la recarga. Actualiza tu cartera antes de intentarlo de nuevo.");
      } else {
        throw new Error(t("Stripe returned status “", "Stripe devolvió el estado “") + String(intent.status || "unknown") + t("”. Refresh your wallet before trying again.", "”. Actualiza tu cartera antes de intentarlo de nuevo."));
      }
    } else {
      if (intent.status === "succeeded") {
        confirmationCopy = t("Stripe confirmed your optional tip. Refreshing its status now.", "Stripe confirmó tu propina opcional. Actualizando su estado ahora.");
        tipStatusByBooking.set(payment.bookingId, {
          amountCents: payment.amountCents,
          status: "transfer_pending",
          createdAt: new Date().toISOString(),
        });
      } else if (intent.status === "processing") {
        confirmationCopy = t("Stripe is still processing your optional tip. Refresh its status before trying again.", "Stripe todavía está procesando tu propina opcional. Actualiza su estado antes de intentarlo de nuevo.");
        tipStatusByBooking.set(payment.bookingId, {
          amountCents: payment.amountCents,
          status: "pending",
          createdAt: new Date().toISOString(),
        });
      } else {
        throw new Error(t("Stripe returned status “", "Stripe devolvió el estado “") + String(intent.status || "unknown") + t("”. Check the tip status before trying again.", "”. Revisa el estado de la propina antes de intentarlo de nuevo."));
      }
    }
    payment.confirmed = true;
    if (payment.feedback) {
      payment.feedback.hidden = false;
      payment.feedback.textContent = confirmationCopy;
    }
    hidden("#payment-status", false);
    text("#payment-status", confirmationCopy);
    if (payment.purpose === "wallet") {
      await bookingApi.confirmWalletTopup({ topupId: payment.topupId });
      await loadWalletData({ quiet: true });
      hidden("#wallet-error", true);
      hidden("#wallet-status", false);
      text("#wallet-status", t("Wallet top-up complete. Your new balance is ready.", "Recarga completa. Tu nuevo saldo está listo."));
    }
    await loadHistory({ quiet: true });
    if (payment.purpose === "travel") {
      // Allow the signed webhook to arrive after Stripe's browser callback.
      for (const delay of [2000, 5000, 12000]) window.setTimeout(() => {
        const ride = historyBookings.get(payment.bookingId);
        if (ride && !ride.extraPaidAt && isCustomerMode()) void loadHistory({ quiet: true });
      }, delay);
    }
    if (payment.purpose === "tip") await refreshRideTip(payment.bookingId, { quiet: true });
    if (activeStripePayment === payment && $("#payment-dialog").open) $("#payment-dialog").close();
  } catch (error) {
    if (activeStripePayment !== payment) return;
    hidden("#payment-status", true);
    hidden("#payment-error", false);
    text("#payment-error", errorMessage(error, t("The payment could not be confirmed. Check the ride status before trying again.", "No se pudo confirmar el pago. Revisa el estado del viaje antes de intentarlo de nuevo.")));
  } finally {
    if (activeStripePayment === payment) {
      payment.submitting = false;
      $("#payment-cancel").disabled = false;
      $("#payment-submit").disabled = !navigator.onLine || !payment.mounted;
    }
  }
}

async function startCheckout({ bookingId, button, feedback }) {
  const booking = currentBooking?.id === bookingId ? currentBooking : historyBookings.get(bookingId);
  if (
    !bookingApi ||
    !bookingId ||
    !navigator.onLine ||
    activeCheckoutBookingId ||
    !bookingRequestsEnabled ||
    !canStartCheckout(booking)
  ) return;

  if (booking.paymentMethod !== "card") {
    activeCheckoutBookingId = bookingId;
    setCheckoutButton(button, booking, { opening: true });
    hidden("#checkout-error", true);
    hidden("#pending-checkout-error", true);
    if (feedback) {
      feedback.hidden = false;
      feedback.textContent = t("Opening the payment step…", "Abriendo el paso de pago…");
    }
    bookingStatusMessage.textContent = t("Opening the direct payment step…", "Abriendo el paso de pago directo…");
    try {
      await continueRideDirectPayment(bookingId, booking.paymentMethod);
    } catch (error) {
      activeCheckoutBookingId = null;
      const message = errorMessage(error, t("We couldn’t open the payment step. Please try again.", "No pudimos abrir el paso de pago. Inténtalo de nuevo."));
      if (feedback) feedback.textContent = message;
      const errorOutput = button === payForPendingRideButton ? $("#pending-checkout-error") : $("#checkout-error");
      if (errorOutput && (button === payForRideButton || button === payForPendingRideButton)) {
        errorOutput.textContent = message;
        errorOutput.hidden = false;
      }
      bookingStatusMessage.textContent = message;
      setCheckoutButton(button, booking);
    }
    return;
  }

  activeCheckoutBookingId = bookingId;
  setCheckoutButton(button, booking, { opening: true });
  hidden("#checkout-error", true);
  hidden("#pending-checkout-error", true);
  if (feedback) {
    feedback.hidden = false;
    feedback.textContent = t("Opening the secure card form…", "Abriendo el formulario seguro de tarjeta…");
  }
  bookingStatusMessage.textContent = t("Opening the secure Stripe card form…", "Abriendo el formulario seguro de tarjeta de Stripe…");

  try {
    const result = await bookingApi.createBookingPaymentIntent({ bookingId, savedPaymentMethodId: savedCardSelections.get(bookingId) || null });
    const expectedAmountCents = Number.isSafeInteger(booking.amountDueCents)
      ? booking.amountDueCents
      : Math.round(Number(booking.fareTotal) * 100);
    await mountEmbeddedPayment({
      payment: result?.payment,
      bookingId,
      purpose: "ride",
      button,
      feedback,
      expectedAmountCents,
    });
  } catch (error) {
    const message = errorMessage(error, t("We couldn’t open the secure card form. Please try again.", "No pudimos abrir el formulario seguro de tarjeta. Inténtalo de nuevo."));
    if (feedback) feedback.textContent = message;
    const errorOutput = button === payForPendingRideButton ? $("#pending-checkout-error") : $("#checkout-error");
    if (errorOutput && (button === payForRideButton || button === payForPendingRideButton)) {
      errorOutput.textContent = message;
      errorOutput.hidden = false;
      if (feedback) feedback.textContent = "";
    }
    bookingStatusMessage.textContent = message;
  } finally {
    if (!$("#payment-dialog").open) {
      activeCheckoutBookingId = null;
      const latestBooking = currentBooking?.id === bookingId ? currentBooking : historyBookings.get(bookingId);
      const buttonBooking = button === payForRideButton
        ? bookingStatusCopy(latestBooking?.status) === "accepted" ? latestBooking : null
        : button === payForPendingRideButton
          ? bookingStatusCopy(latestBooking?.status) === "requested" ? latestBooking : null
          : latestBooking;
      setCheckoutButton(button, buttonBooking);
    }
  }
}

function cashAppCashtagLabel(value) {
  const raw = typeof value === "string" ? value.trim() : "";
  if (!raw) return "";
  const tag = raw.startsWith("$") ? raw : `$${raw}`;
  return /^\$[A-Za-z][A-Za-z0-9_-]{1,20}$/.test(tag) ? tag : "";
}

function openExternalPaymentDialog(context) {
  const dialog = $("#external-payment-dialog");
  const provider = context.provider;
  const label = paymentMethodLabels[provider] || provider;
  const amount = formatCurrency(context.amountCents / 100, "USD");
  const payment = context.payment || {};
  const receipt = typeof payment.receiptCode === "string" ? payment.receiptCode : "";
  const cashtag = cashAppCashtagLabel(payment.cashtag) || cashAppCashtagLabel(cashAppCashtag);
  const link = provider === "venmo_manual"
    ? (/^[A-Za-z0-9_-]{1,30}$/.test(payment.venmoRecipient || "") ? `https://venmo.com/u/${payment.venmoRecipient}` : "")
    : payment.approvalUrl || payment.paymentLink ||
    (provider === "cash_app" ? (cashAppPaymentLink || (cashtag ? `https://cash.app/${cashtag}` : "")) : "");
  const isCashApp = provider === "cash_app";
  const isManualVenmo = provider === "venmo_manual";
  const isManual = isCashApp || provider === "zelle" || isManualVenmo;
  if (provider === "zelle" && !payment.zelleRecipient) {
    throw new Error(t("Zelle payment instructions are unavailable. Contact Steadlane support.", "Las instrucciones de pago por Zelle no están disponibles. Contacta a soporte de Steadlane."));
  }
  if (isCashApp && !cashtag && !link) {
    throw new Error(t("Cash App payment instructions are unavailable. Contact Steadlane support.", "Las instrucciones de pago por Cash App no están disponibles. Contacta a soporte de Steadlane."));
  }
  const done = context.done === true || ["authorized", "captured", "pending_verification", "paid", "voided", "failed"].includes(payment.status);
  const isTopup = context.kind === "topup";
  text("#external-payment-label", isTopup ? t("Wallet top-up", "Recarga de cartera") : t("Ride payment", "Pago del viaje"));
  text("#external-payment-heading", isTopup ? t(`Add ${amount} to Steadlane Wallet`, `Agregar ${amount} a la Cartera Steadlane`) : t(`Pay ${amount} with ${label}`, `Pagar ${amount} con ${label}`));
  text("#external-payment-description", isManualVenmo
    ? t("Send the fare directly in Venmo, then submit the receipt reference for Steadlane to verify.", "Envía la tarifa directamente por Venmo y envía la referencia del recibo para que Steadlane la verifique.")
    : provider === "zelle"
    ? t("Send the payment through your bank’s Zelle service, then submit the reference for Steadlane to verify.", "Envía el pago por Zelle desde tu banco y envía la referencia para que Steadlane la verifique.") : isCashApp
    ? t("Send the payment in Cash App, then submit the payment reference from your receipt so Steadlane can verify it.", "Envía el pago por Cash App y luego envía la referencia de pago de tu recibo para que Steadlane lo verifique.")
    : isTopup
      ? t("Approve the top-up in the payment app, then return here to confirm it. Your wallet credit is added after confirmation.", "Aprueba la recarga en la app de pago y luego regresa aquí para confirmarla. El crédito se agrega después de la confirmación.")
      : t("Approve the ride payment in the payment app, then return here to confirm it. Drivers see the ride after approval.", "Aprueba el pago del viaje en la app de pago y luego regresa aquí para confirmarlo. Los conductores ven el viaje después de la aprobación."));
  text("#external-payment-amount", isTopup ? t(`${amount} · wallet credit`, `${amount} · crédito de cartera`) : isManual ? t(`${amount} · send this amount`, `${amount} · envía este monto`) : t(`${amount} · held until trip completion`, `${amount} · retenido hasta completar el viaje`));
  hidden("#external-payment-receipt", !receipt);
  text("#external-payment-receipt", receipt ? t(`Receipt code: ${receipt}`, `Código de recibo: ${receipt}`) : "");
  const linkButton = $("#external-payment-link");
  if (link && link.startsWith("https://")) {
    linkButton.href = link;
    linkButton.hidden = false;
    linkButton.textContent = isCashApp ? t("Open Cash App", "Abrir Cash App") : t(`Open ${label}`, `Abrir ${label}`);
  } else {
    linkButton.hidden = true;
    linkButton.removeAttribute("href");
  }
  hidden("#external-payment-instructions", !isManual && Boolean(link));
  text("#external-payment-instructions", isManualVenmo
    ? t(`Send ${amount} to @${payment.venmoRecipient || "the configured recipient"}. Verify the recipient and mark it as a purchase if using a personal profile. Add receipt code ${receipt} as the note, then enter the Venmo transaction reference. Do not include ride details in the note.`, `Envía ${amount} a @${payment.venmoRecipient || "el destinatario configurado"}. Verifica el destinatario y marca la compra si usas un perfil personal. Agrega el código ${receipt} en la nota e ingresa la referencia de Venmo. No incluyas detalles del viaje en la nota.`)
    : provider === "zelle"
    ? t(`Send ${amount} to ${payment.zelleRecipient || "the configured Zelle recipient"}. Add receipt code ${receipt} in the memo, then enter the bank’s confirmation reference.`, `Envía ${amount} a ${payment.zelleRecipient || "el destinatario Zelle configurado"}. Agrega el código ${receipt} en la nota e ingresa la referencia del banco.`) : isCashApp
    ? t(`Send ${amount} to ${cashtag || "the Steadlane Cash App link"}.${receipt ? ` Add receipt code ${receipt} in the note.` : ""} Then enter the payment reference from your Cash App receipt.`, `Envía ${amount} a ${cashtag || "el enlace de Cash App de Steadlane"}.${receipt ? ` Agrega el código de recibo ${receipt} en la nota.` : ""} Luego ingresa la referencia de pago de tu recibo de Cash App.`)
    : t(`Approve the payment in ${label}. After approval, return here and select the confirmation button below.`, `Aprueba el pago en ${label}. Después de aprobarlo, regresa aquí y selecciona el botón de confirmación.`));
  hidden("#external-reference-field", !isManual || done);
  const referenceInput = $("#external-payment-reference");
  referenceInput.disabled = done;
  referenceInput.value = "";
  referenceInput.setCustomValidity("");
  hidden("#external-payment-status", !context.statusMessage);
  text("#external-payment-status", context.statusMessage || "");
  hidden("#external-payment-error", true);
  text("#external-payment-error", "");
  const confirmButton = $("#external-payment-confirm");
  confirmButton.disabled = false;
  confirmButton.textContent = done
    ? t("Close", "Cerrar")
    : isManual ? t(`Submit ${label} reference`, `Enviar referencia de ${label}`) : t("I completed the payment", "Completé el pago");
  $("#external-payment-close").disabled = false;
  activeExternalPayment = { ...context, payment, done, submitting: false, amountCents: context.amountCents, provider };
  if (!dialog.open) dialog.showModal();
}

async function continueRideDirectPayment(bookingId, provider) {
  const { payment } = await bookingApi.startDirectPayment({ bookingId, provider });
  const latest = currentBooking?.id === bookingId ? currentBooking : historyBookings.get(bookingId);
  const amountCents = payment.amountCents || Math.round(Number(latest?.fareTotal || 0) * 100);
  activeCheckoutBookingId = bookingId;
  const statusMessage = payment.status === "pending_verification"
    ? cashAppVerificationCopy()
    : ["authorized", "captured"].includes(payment.status)
      ? t("Payment is approved. Your ride is now with drivers.", "El pago está aprobado. Tu viaje ya está disponible para los conductores.")
      : "";
  openExternalPaymentDialog({ kind: "ride", bookingId, provider, amountCents, payment, statusMessage });
  if (payment.status === "pending_verification") {
    await loadHistory({ quiet: true });
    const latestBooking = historyBookings.get(bookingId);
    if (latestBooking && currentBooking?.id === bookingId) renderBookingStatus(latestBooking);
  }
}

async function completePendingDirectReturn() {
  if (!pendingDirectReturn || !bookingApi || !signedInRole || !isCustomerMode()) return;
  const { bookingId, outcome } = pendingDirectReturn;
  pendingDirectReturn = null;
  let message = "";
  if (outcome === "return") {
    try {
      if (!navigator.onLine) throw new Error(t("Connect to the internet to confirm this payment.", "Conéctate a internet para confirmar este pago."));
      let payment = (await bookingApi.getDirectPayment({ bookingId }))?.payment || null;
      if (payment && ["paypal", "venmo"].includes(payment.provider) && payment.status === "pending") {
        payment = (await bookingApi.confirmDirectPayment({ bookingId }))?.payment || payment;
      }
      if (payment && ["authorized", "captured"].includes(payment.status)) {
        message = t("Payment approved. Your ride is now with drivers.", "El pago está aprobado. Tu viaje ya está disponible para los conductores.");
      } else if (payment?.status === "pending_verification") {
        message = cashAppVerificationCopy();
      } else if (payment) {
        const label = payment.provider === "paypal" ? "PayPal" : payment.provider === "venmo" ? "Venmo" : "Cash App";
        message = t(`The ${label} payment was not approved. Continue payment from ride history.`, `El pago con ${label} no fue aprobado. Continúa el pago desde el historial de viajes.`);
      } else {
        message = t("No direct payment was started for this ride. Continue payment from ride history.", "No se inició ningún pago directo para este viaje. Continúa el pago desde el historial de viajes.");
      }
    } catch (error) {
      message = errorMessage(error, t("The payment could not be confirmed. Continue from ride history.", "No se pudo confirmar el pago. Continúa desde el historial de viajes."));
    }
  } else {
    message = t("The direct payment was not completed. Your ride is saved; continue payment from ride history.", "No se completó el pago directo. Tu viaje está guardado; continúa el pago desde el historial de viajes.");
  }
  if (!signedInRole || !isCustomerMode()) return;
  await loadHistory({ quiet: true });
  let booking = historyBookings.get(bookingId) || null;
  if (!booking && navigator.onLine) {
    const list = await bookingApi.listBookings().catch(() => []);
    booking = normalizeBookings(list).find((item) => item.id === bookingId) || null;
  }
  showPassengerPanel("booking");
  if (booking) renderBookingStatus(booking);
  bookingStatusMessage.textContent = message;
}

async function submitExternalPayment(event) {
  event.preventDefault();
  const context = activeExternalPayment;
  if (!context || context.submitting) return;
  if (context.done) {
    if ($("#external-payment-dialog").open) $("#external-payment-dialog").close();
    return;
  }
  if (!navigator.onLine) {
    hidden("#external-payment-error", false);
    text("#external-payment-error", t("Reconnect before confirming this payment.", "Vuelve a conectarte antes de confirmar este pago."));
    return;
  }
  const isManual = ["cash_app", "zelle", "venmo_manual"].includes(context.provider);
  let reference = null;
  if (isManual) {
    reference = $("#external-payment-reference").value.trim();
    if (!/^[A-Za-z0-9._-]{4,80}$/.test(reference)) {
      hidden("#external-payment-error", false);
      text("#external-payment-error", t("Enter the payment reference from your receipt.", "Ingresa la referencia de pago de tu recibo."));
      $("#external-payment-reference").focus();
      return;
    }
  }
  context.submitting = true;
  $("#external-payment-confirm").disabled = true;
  $("#external-payment-close").disabled = true;
  if (isManual) $("#external-payment-reference").disabled = true;
  hidden("#external-payment-error", true);
  hidden("#external-payment-status", false);
  text("#external-payment-status", t("Confirming your payment…", "Confirmando tu pago…"));
  try {
    if (context.kind === "ride") {
      const { payment } = await bookingApi.confirmDirectPayment({ bookingId: context.bookingId, reference });
      if (activeExternalPayment !== context) return;
      context.payment = { ...context.payment, ...payment };
      if (payment.receiptCode) {
        hidden("#external-payment-receipt", false);
        text("#external-payment-receipt", t(`Receipt code: ${payment.receiptCode}`, `Código de recibo: ${payment.receiptCode}`));
      }
      const message = payment.status === "pending_verification"
        ? t(`${paymentMethodLabels[context.provider]} reference saved. Steadlane will verify the payment before drivers see the ride.`, `Referencia de ${paymentMethodLabels[context.provider]} guardada. Steadlane verificará el pago antes de que los conductores vean el viaje.`)
        : t("Payment approved. Your ride is now with drivers.", "El pago está aprobado. Tu viaje ya está disponible para los conductores.");
      context.done = true;
      hidden("#external-payment-status", false);
      text("#external-payment-status", message);
      const confirmButton = $("#external-payment-confirm");
      confirmButton.textContent = t("Close", "Cerrar");
      confirmButton.disabled = false;
      $("#external-payment-close").disabled = false;
      await loadHistory({ quiet: true });
      const latest = historyBookings.get(context.bookingId);
      if (latest && currentBooking?.id === context.bookingId) renderBookingStatus(latest);
    } else if (context.provider === "cash_app") {
      const { topup } = await bookingApi.submitWalletTopupReference({ topupId: context.topupId, reference });
      if (activeExternalPayment !== context) return;
      await loadWalletData({ quiet: true });
      hidden("#wallet-error", true);
      hidden("#wallet-status", false);
      text("#wallet-status", t("Cash App reference saved. Your wallet credit is added after Steadlane verifies the payment.", "Referencia de Cash App guardada. El crédito se agrega a tu cartera después de que Steadlane verifique el pago."));
      if (topup.status === "pending_verification" && $("#external-payment-dialog").open) $("#external-payment-dialog").close();
    } else {
      await bookingApi.confirmWalletTopup({ topupId: context.topupId });
      if (activeExternalPayment !== context) return;
      await loadWalletData({ quiet: true });
      hidden("#wallet-error", true);
      hidden("#wallet-status", false);
      text("#wallet-status", t("Wallet top-up complete. Your new balance is ready.", "Recarga completa. Tu nuevo saldo está listo."));
      if ($("#external-payment-dialog").open) $("#external-payment-dialog").close();
    }
  } catch (error) {
    if (activeExternalPayment !== context) return;
    hidden("#external-payment-status", true);
    hidden("#external-payment-error", false);
    text("#external-payment-error", errorMessage(error, t("The payment could not be confirmed. Try again.", "No se pudo confirmar el pago. Inténtalo de nuevo.")));
  } finally {
    if (activeExternalPayment === context) {
      context.submitting = false;
      $("#external-payment-confirm").disabled = context.done ? false : !navigator.onLine;
      $("#external-payment-close").disabled = false;
      if (isManual) $("#external-payment-reference").disabled = context.done === true;
    }
  }
}

function resetCustomerDriverPreferences() {
  customerPreferenceRequestSequence += 1;
  preferredDriverId = null;
  customerDrivers = [];
  customerFavoriteIds = [];
  $("#customer-driver-list").replaceChildren();
  $("#customer-favorites-list").replaceChildren();
  $("#customer-driver-options").hidden = true;
  hidden("#customer-driver-preferences", true);
  hidden("#customer-driver-directory-disabled", true);
  hidden("#customer-drivers-loading", true);
  hidden("#customer-drivers-empty", true);
  hidden("#customer-drivers-error", true);
  hidden("#customer-drivers-retry", true);
  hidden("#customer-favorites-empty", true);
  hidden("#customer-favorites-error", true);
  hidden("#customer-favorites-status", true);
  const profileDialog = $("#customer-driver-profile-dialog");
  if (profileDialog?.open) profileDialog.close();
  selectedCustomerProfileId = null;
}

function customerDriverAvailabilityCopy(available) {
  if (currentTrip?.recurrence) {
    if (available === true) return t("Available at the first pickup time. Each weekly ride is checked separately.", "Disponible a la primera hora de recogida. Cada viaje semanal se revisa por separado.");
    if (available === false) return t("Unavailable at the first pickup time. Other weekly dates are checked separately.", "No disponible a la primera hora de recogida. Las demás fechas semanales se revisan por separado.");
    return t("Availability for the first pickup time is unconfirmed. Each weekly ride is checked separately.", "La disponibilidad para la primera hora de recogida no está confirmada. Cada viaje semanal se revisa por separado.");
  }
  if (available === true) return t("Available for this pickup time.", "Disponible para esta hora de recogida.");
  if (available === false) return t("Unavailable for this pickup time.", "No disponible para esta hora de recogida.");
  return t("Availability has not been confirmed for this pickup time.", "No se ha confirmado la disponibilidad para esta hora de recogida.");
}

function updateCustomerDriverFavoriteMetadata() {
  const positions = new Map(customerFavoriteIds.map((id, index) => [id, index + 1]));
  customerDrivers = customerDrivers.map((driver) => ({
    ...driver,
    isFavorite: positions.has(driver.id),
    favoritePosition: positions.get(driver.id) ?? null,
  }));
}

function renderCustomerDriverPreferences() {
  const list = $("#customer-driver-list");
  const favoriteList = $("#customer-favorites-list");
  const options = $("#customer-driver-options");
  list.replaceChildren();
  favoriteList.replaceChildren();
  const noPreference = options.querySelector('input[name="requestedDriverId"][value=""]');
  if (noPreference) noPreference.checked = !preferredDriverId;

  for (const driver of customerDrivers) {
    const item = document.createElement("li");
    item.className = "customer-driver-card";
    const label = document.createElement("label");
    label.className = "customer-driver-option";
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "requestedDriverId";
    radio.value = driver.id;
    radio.disabled = driver.available === false && !currentTrip?.recurrence;
    radio.checked = preferredDriverId === driver.id;
    const copy = document.createElement("span");
    copy.className = "customer-driver-option__copy";
    const name = document.createElement("span");
    name.className = "customer-driver-option__name";
    name.textContent = driver.displayName;
    const availability = document.createElement("small");
    availability.textContent = customerDriverAvailabilityCopy(driver.available);
    const vehicle = [driver.vehicle?.color, driver.vehicle?.make, driver.vehicle?.model]
      .filter((part) => typeof part === "string" && part.trim())
      .join(" ");
    const details = document.createElement("small");
    details.className = "customer-driver-option__details";
    details.textContent = [driver.hometown, vehicle].filter((part) => typeof part === "string" && part.trim()).join(" · ") || t("Profile details available", "Datos del perfil disponibles");
    const rating = document.createElement("small");
    rating.className = "customer-driver-option__rating";
    rating.textContent = driver.rating?.count > 0 && Number.isFinite(driver.rating.average)
      ? t(`${driver.rating.average.toFixed(1)} out of 5 · ${driver.rating.count} ${driver.rating.count === 1 ? t("rating", "calificación") : t("ratings", "calificaciones")}`, `${driver.rating.average.toFixed(1)} de 5 · ${driver.rating.count} ${driver.rating.count === 1 ? t("rating", "calificación") : t("ratings", "calificaciones")}`)
      : t("No passenger ratings yet", "Aún no hay calificaciones de pasajeros");
    copy.append(name, details, rating, availability);
    label.append(radio, copy);

    const actions = document.createElement("div");
    actions.className = "customer-driver-card__actions";
    const profileButton = document.createElement("button");
    profileButton.type = "button";
    profileButton.className = "button button--quiet";
    profileButton.dataset.driverProfile = driver.id;
    profileButton.textContent = t("View profile", "Ver perfil");
    profileButton.setAttribute("aria-label", t(`View ${driver.displayName}’s driver profile`, `Ver el perfil de conductor de ${driver.displayName}`));

    const favoriteButton = document.createElement("button");
    favoriteButton.type = "button";
    favoriteButton.className = "button button--quiet";
    favoriteButton.dataset.driverFavorite = driver.isFavorite ? "remove" : "add";
    favoriteButton.dataset.driverId = driver.id;
    favoriteButton.textContent = driver.isFavorite ? t("Remove favorite", "Quitar de favoritos") : t("Add favorite", "Agregar a favoritos");
    favoriteButton.setAttribute("aria-label", driver.isFavorite
      ? t(`Remove ${driver.displayName} from favorites`, `Quitar a ${driver.displayName} de favoritos`)
      : t(`Add ${driver.displayName} to favorites`, `Agregar a ${driver.displayName} a favoritos`));
    favoriteButton.disabled = isSavingCustomerFavorites || !navigator.onLine || (!driver.isFavorite && customerFavoriteIds.length >= 20);
    actions.append(profileButton, favoriteButton);
    item.append(label, actions);
    list.append(item);
  }

  options.hidden = customerDrivers.length === 0;
  hidden("#customer-drivers-empty", customerDrivers.length > 0);
  if (customerDrivers.length === 0) text("#customer-drivers-empty", currentTrip?.recurrence
    ? t("No drivers have opted into the directory for the first pickup time.", "Ningún conductor se ha inscrito en el directorio para la primera hora de recogida.")
    : t("No drivers have opted into the directory for this pickup time.", "No hay conductores inscritos en el directorio para esta hora de recogida."));

  customerFavoriteIds.forEach((driverId, index) => {
    const driver = customerDrivers.find((item) => item.id === driverId);
    const item = document.createElement("li");
    item.dataset.driverId = driverId;
    const copy = document.createElement("span");
    copy.className = "customer-favorite__copy";
    const name = document.createElement("span");
    name.textContent = driver?.displayName || t("Profile not in current directory results", "Perfil fuera de los resultados actuales del directorio");
    copy.append(name);
    if (!driver) {
      const note = document.createElement("small");
      note.textContent = t("You can keep this favorite or remove it.", "Puedes conservar este favorito o quitarlo.");
      copy.append(note);
    }
    const actions = document.createElement("div");
    actions.className = "customer-favorite-actions";
    for (const [action, labelText, disabled] of [
      ["up", t("Move up", "Mover arriba"), index === 0],
      ["down", t("Move down", "Mover abajo"), index === customerFavoriteIds.length - 1],
      ["remove", t("Remove", "Quitar"), false],
    ]) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button button--quiet";
      button.dataset.favoriteAction = action;
      button.dataset.driverId = driverId;
      button.textContent = labelText;
      button.setAttribute("aria-label", action === "remove"
        ? t(`Remove ${driver?.displayName || "this driver profile"} from favorites`, `Quitar a ${driver?.displayName || t("this driver profile", "este perfil de conductor")} de favoritos`)
        : t(`${labelText} ${driver?.displayName || "this driver profile"} in favorites`, `${labelText} ${driver?.displayName || t("this driver profile", "este perfil de conductor")} en favoritos`));
      button.disabled = isSavingCustomerFavorites || !navigator.onLine || disabled;
      actions.append(button);
    }
    item.append(copy, actions);
    favoriteList.append(item);
  });
  hidden("#customer-favorites-empty", customerFavoriteIds.length > 0);
  updateCustomerDriverProfileDialog();
}

function openCustomerDriverProfile(driverId) {
  const driver = customerDrivers.find((item) => item.id === driverId);
  const dialog = $("#customer-driver-profile-dialog");
  if (!driver || !dialog || !isCustomerMode()) return;
  selectedCustomerProfileId = driver.id;
  $("#customer-driver-profile-heading").textContent = driver.displayName;
  const rating = driver.rating?.count > 0 && Number.isFinite(driver.rating.average)
    ? t(`${driver.rating.average.toFixed(1)} out of 5 from ${driver.rating.count} ${driver.rating.count === 1 ? t("rating", "calificación") : t("ratings", "calificaciones")}`, `${driver.rating.average.toFixed(1)} de 5 de parte de ${driver.rating.count} ${driver.rating.count === 1 ? t("rating", "calificación") : t("ratings", "calificaciones")}`)
    : t("No passenger ratings yet", "Aún no hay calificaciones de pasajeros");
  text("#customer-driver-profile-rating", rating);
  const vehicle = [driver.vehicle?.color, driver.vehicle?.make, driver.vehicle?.model]
    .filter((part) => typeof part === "string" && part.trim())
    .join(" ");
  text("#customer-driver-profile-vehicle", vehicle || t("Vehicle details not provided", "Datos del vehículo no proporcionados"));
  text("#customer-driver-profile-hometown", driver.hometown || t("Not provided", "No proporcionado"));
  text("#customer-driver-profile-languages", Array.isArray(driver.languages) && driver.languages.length
    ? driver.languages.join(", ")
    : t("Not provided", "No proporcionado"));
  text("#customer-driver-profile-story", driver.drivingStory || t("No driving story shared.", "No se compartió una historia de conducción."));
  hidden("#customer-driver-profile-photo-note", driver.hasPhoto !== true);
  updateCustomerDriverProfileDialog();
  if (!dialog.open) dialog.showModal();
}

function updateCustomerDriverProfileDialog() {
  const dialog = $("#customer-driver-profile-dialog");
  const driver = customerDrivers.find((item) => item.id === selectedCustomerProfileId);
  if (!dialog || !driver) return;
  const selectButton = $("#customer-driver-profile-select");
  const favoriteButton = $("#customer-driver-profile-favorite");
  selectButton.disabled = !isCustomerMode() || !navigator.onLine || driver.available === false;
  selectButton.textContent = preferredDriverId === driver.id
    ? t("Requested first for this ride", "Solicitado primero para este viaje")
    : driver.available === false ? t("Unavailable for this pickup", "No disponible para esta recogida") : t("Request this driver first", "Solicitar primero a este conductor");
  selectButton.setAttribute("aria-pressed", String(preferredDriverId === driver.id));
  favoriteButton.disabled = isSavingCustomerFavorites || !navigator.onLine ||
    (!driver.isFavorite && customerFavoriteIds.length >= 20);
  favoriteButton.textContent = driver.isFavorite ? t("Remove from favorites", "Quitar de favoritos") : t("Add to favorites", "Añadir a favoritos");
  text("#customer-driver-profile-selection-note", preferredDriverId === driver.id
    ? t("This driver is selected to receive your request first. If they cannot accept, dispatch continues through your ordered favorites and other eligible drivers.", "Este conductor está seleccionado para recibir primero tu solicitud. Si no puede aceptar, el despacho continúa con tus favoritos en orden y otros conductores elegibles.")
    : t("A selected driver receives your request first. Dispatch continues through your ordered favorites and other eligible drivers if needed.", "Un conductor seleccionado recibe primero tu solicitud. El despacho continúa con tus favoritos en orden y otros conductores elegibles si es necesario."));
  hidden("#customer-driver-profile-selection-note", false);
}

async function saveCustomerFavoriteIds(nextIds) {
  if (!bookingApi || !isCustomerMode() || isSavingCustomerFavorites) return;
  const sequence = sessionSequence;
  const userId = sessionUserId;
  isSavingCustomerFavorites = true;
  hidden("#customer-favorites-error", true);
  hidden("#customer-favorites-status", false);
  text("#customer-favorites-status", t("Saving favorites…", "Guardando favoritos…"));
  renderCustomerDriverPreferences();
  try {
    const saved = await bookingApi.updateCustomerFavorites({ driverIds: nextIds });
    if (sequence !== sessionSequence || userId !== sessionUserId) return;
    customerFavoriteIds = saved.driverIds;
    updateCustomerDriverFavoriteMetadata();
    renderCustomerDriverPreferences();
    text("#customer-favorites-status", t("Favorites saved.", "Favoritos guardados."));
  } catch (error) {
    if (sequence !== sessionSequence || userId !== sessionUserId) return;
    hidden("#customer-favorites-error", false);
    text("#customer-favorites-error", errorMessage(error, t("We couldn’t save your favorites. Try again.", "No pudimos guardar tus favoritos. Inténtalo de nuevo.")));
  } finally {
    if (sequence === sessionSequence && userId === sessionUserId) {
      isSavingCustomerFavorites = false;
      renderCustomerDriverPreferences();
    }
  }
}

function changeCustomerFavorite(driverId, action) {
  const index = customerFavoriteIds.indexOf(driverId);
  if (action === "add") {
    if (index >= 0) return;
    if (customerFavoriteIds.length >= 20) {
      hidden("#customer-favorites-error", false);
      text("#customer-favorites-error", t("You can save up to 20 favorite drivers.", "Puedes guardar hasta 20 conductores favoritos."));
      return;
    }
    void saveCustomerFavoriteIds([...customerFavoriteIds, driverId]);
    return;
  }
  if (index < 0) return;
  const next = [...customerFavoriteIds];
  if (action === "remove") next.splice(index, 1);
  else if (action === "up" && index > 0) [next[index - 1], next[index]] = [next[index], next[index - 1]];
  else if (action === "down" && index < next.length - 1) [next[index], next[index + 1]] = [next[index + 1], next[index]];
  void saveCustomerFavoriteIds(next);
}

async function loadCustomerDriverPreferences(pickupAt) {
  if (!bookingApi || !isCustomerMode() || !currentQuote || !pickupAt) {
    hidden("#customer-driver-preferences", true);
    return;
  }
  const sequence = ++customerPreferenceRequestSequence;
  hidden("#customer-driver-preferences", false);
  if (!driverProfilesEnabled) {
    hidden("#customer-driver-directory-disabled", false);
    hidden("#customer-drivers-loading", true);
    hidden("#customer-drivers-empty", true);
    hidden("#customer-drivers-error", true);
    hidden("#customer-drivers-retry", true);
    hidden("#customer-driver-options", true);
    return;
  }
  hidden("#customer-driver-directory-disabled", true);
  hidden("#customer-drivers-loading", false);
  hidden("#customer-drivers-empty", true);
  hidden("#customer-drivers-error", true);
  hidden("#customer-drivers-retry", true);
  hidden("#customer-favorites-error", true);
  hidden("#customer-favorites-status", true);
  text(".customer-driver-preferences > .input-hint", currentTrip?.recurrence
    ? t("A selected driver is first, followed by your favorites in order, then other eligible drivers. Availability is checked for each pickup.", "Un conductor seleccionado va primero, luego tus favoritos en orden y después otros conductores elegibles. La disponibilidad se revisa para cada recogida.")
    : t("Choose a driver to receive your request first. If they cannot accept, dispatch tries your favorites in order, then other eligible drivers. Selection is not a guarantee.", "Elige un conductor para que reciba primero tu solicitud. Si no puede aceptar, el despacho intenta con tus favoritos en orden y luego con otros conductores elegibles. La selección no es una garantía."));
  $("#customer-driver-options").hidden = true;
  try {
    const [directory, favorites] = await Promise.all([
      bookingApi.listCustomerDrivers({ pickupAt }),
      bookingApi.getCustomerFavorites(),
    ]);
    if (sequence !== customerPreferenceRequestSequence || !isCustomerMode() || currentTrip?.pickupAt !== pickupAt) return;
    customerDrivers = directory.drivers;
    customerFavoriteIds = favorites.driverIds;
    preferredDriverId = null;
    updateCustomerDriverFavoriteMetadata();
    renderCustomerDriverPreferences();
  } catch (error) {
    if (sequence !== customerPreferenceRequestSequence) return;
    hidden("#customer-drivers-error", false);
    text("#customer-drivers-error", errorMessage(error, t("Driver preferences are unavailable. You can still request this ride without a preference.", "Las preferencias de conductor no están disponibles. Aún puedes solicitar este viaje sin preferencia.")));
    hidden("#customer-drivers-retry", false);
  } finally {
    if (sequence === customerPreferenceRequestSequence) hidden("#customer-drivers-loading", true);
  }
}

function createIdempotencyKey() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0"));
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10).join("")}`;
}

async function requestRide() {
  if (!isCustomerMode()) {
    if (signedInRole === "driver") {
      setFormError(rideFormError, t("Switch to Customer mode before requesting a ride.", "Cambia al modo pasajero antes de solicitar un viaje."));
      return;
    }
    showAuthView(t("Sign in to request this ride.", "Inicia sesión para solicitar este viaje."));
    showAuthTab("login");
    return;
  }
  if (rideAlertsSupported() && Notification.permission !== "granted") {
    syncRequiredNotificationsGate();
    const accepted = await requestRequiredNotifications();
    if (!accepted) {
      setFormError(rideFormError, t("Enable notifications to request a ride and receive pickup fee approvals and driver updates.", "Activa las notificaciones para solicitar un viaje y recibir aprobaciones de cargos de recogida y novedades del conductor."));
      $("#notifications-required-button")?.focus();
      return;
    }
  }
  if (!currentQuote || !isValidQuote(currentQuote) || new Date(currentQuote.expiresAt).getTime() <= Date.now()) {
    setQuoteExpired();
    return;
  }
  if (!currentQuote.id || !quoteAllowsBooking(currentQuote) || !Number.isFinite(currentQuote.fare?.total) || hasUnpricedStops(currentQuote)) {
    setFormError(rideFormError, t("Get an authenticated, fully priced estimate before requesting this ride.", "Obtén un estimado autenticado y con precio completo antes de solicitar este viaje."));
    return;
  }
  const paymentMethod = updatePaymentMethodCopy();
  if (!bookingRequestsEnabled || availablePaymentMethods().length === 0) {
    setFormError(rideFormError, t("Ride requests and payments are closed while launch checks are incomplete.", "Las solicitudes de viaje y los pagos están cerrados mientras faltan controles de lanzamiento."));
    return;
  }
  if ($("#repeat-weekly-toggle").checked || !paymentMethodEnabled(paymentMethod)) {
    setFormError(rideFormError, t("Weekly rides require in-app card authorization. Choose a single ride for other payment methods.", "Los viajes semanales requieren autorización de tarjeta dentro de la app. Elige un viaje individual para otros métodos de pago."));
    paymentMethodSelect.focus();
    return;
  }
  if (paymentMethod === "cash" && backupMethods.length === 0) {
    await loadWalletData({ quiet: true });
    if (backupMethods.length === 0) {
      setFormError(rideFormError, t("Add a verified backup card before requesting a cash ride.", "Agrega una tarjeta de respaldo verificada antes de solicitar un viaje en efectivo."));
      $("#wallet-panel")?.scrollIntoView({ block: "nearest" });
      $("#add-backup-card-button")?.focus();
      return;
    }
  }
  if (!termsAgreeCheckbox?.checked) {
    hidden("#terms-agree-error", false);
    text("#terms-agree-error", t("Agree to the Service terms before requesting this ride.", "Acepta los Términos del servicio antes de solicitar este viaje."));
    termsAgreeCheckbox?.focus();
    return;
  }
  hidden("#terms-agree-error", true);
  const boardingPinRequired = $("#boarding-pin-opt-in")?.checked === true;
  const boardingPinInput = $("#boarding-pin-value");
  if (boardingPinRequired && !boardingPinInput.reportValidity()) return;
  const appliedRewards = currentLoyaltyApplication();
  const fareDueCents = appliedRewards
    ? appliedRewards.preview.amountDueCents
    : Math.round(Number(currentQuote.fare.total) * 100);
  if (paymentMethod === "wallet") {
    if (!walletState) await loadWalletData({ quiet: true });
    if (walletState && walletState.wallet.availableCents < fareDueCents) {
      setFormError(rideFormError, t("Your Steadlane Wallet balance is too low. Add funds before requesting this ride.", "El saldo de tu Cartera Steadlane es demasiado bajo. Agrega fondos antes de solicitar este viaje."));
      $("#wallet-panel")?.scrollIntoView({ block: "nearest" });
      $("#wallet-topup-button")?.focus();
      return;
    }
  }
  if (preferredDriverId) {
    const selectedDriver = customerDrivers.find((driver) => driver.id === preferredDriverId);
    if (!selectedDriver || selectedDriver.available === false) {
      setFormError(rideFormError, t("Refresh the driver list or clear the preferred driver before requesting this ride.", "Actualiza la lista de conductores o borra el conductor preferido antes de solicitar este viaje."));
      $("#customer-driver-options input[name='requestedDriverId']:not(:disabled)")?.focus();
      return;
    }
  }
  if (!navigator.onLine || isRequestingBooking) return;

  isRequestingBooking = true;
  const savedCardId = paymentMethod === "card" ? $("#saved-card-select").value : "";
  requestRideButton.disabled = true;
  requestRideButton.textContent = paymentMethod === "card" ? t("Preparing card authorization…", "Preparando autorización de tarjeta…") : t("Sending request…", "Enviando solicitud…");
  bookingStatusMessage.textContent = t("Sending your ride request…", "Enviando tu solicitud de viaje…");
  bookingIdempotencyKey ||= createIdempotencyKey();

  try {
    const result = await bookingApi.createBooking({
      quoteId: currentQuote.id,
      idempotencyKey: bookingIdempotencyKey,
      paymentMethod,
      boardingPinRequired,
      ...(boardingPinRequired ? { boardingPin: boardingPinInput.value } : {}),
      termsAccepted: true,
      termsVersion: TERMS_VERSION,
      requestedDriverId: preferredDriverId,
      ...(appliedRewards ? {
        loyaltyBucksCents: appliedRewards.preview.bucksAppliedCents,
        couponCode: appliedRewards.preview.coupon?.code || null,
      } : {}),
    });
    const booking = result?.booking ?? result;
    if (!booking?.id) throw new Error(t("The ride request could not be confirmed. Please try again.", "No se pudo confirmar la solicitud de viaje. Inténtalo de nuevo."));
    if (savedCardId && backupMethods.some((method) => method.id === savedCardId)) savedCardSelections.set(booking.id, savedCardId);
    bookingIdempotencyKey = null;
    if (termsAgreeCheckbox) termsAgreeCheckbox.checked = false;
    $("#boarding-pin-opt-in").checked = false;
    syncBoardingPinField();
    hidden("#terms-agree-error", true);
    resetLoyaltyPreview();
    if (loyaltyEnabled) void loadLoyalty({ quiet: true });
    renderBookingStatus(booking, { focus: true });
    trackFunnelEvent("ride_requested");
    await loadHistory({ quiet: true });
    if (paymentMethod === "card") {
      await startCheckout({ bookingId: booking.id, button: payForPendingRideButton, feedback: $("#pending-checkout-feedback") });
    } else if (["paypal", "venmo", "venmo_manual", "cash_app", "zelle"].includes(paymentMethod)) {
      try {
        await continueRideDirectPayment(booking.id, paymentMethod);
      } catch (error) {
        bookingStatusMessage.textContent = errorMessage(error, t("The ride request was saved, but the payment could not start. Continue the payment from ride history.", "La solicitud de viaje se guardó, pero el pago no pudo iniciarse. Continúa el pago desde el historial de viajes."));
        await loadHistory({ quiet: true });
      }
    } else if (paymentMethod === "wallet") {
      await loadWalletData({ quiet: true });
    }
  } catch (error) {
    const message = errorMessage(error, t("We couldn’t send your request. Please try again.", "No pudimos enviar tu solicitud. Inténtalo de nuevo."));
    bookingStatusMessage.textContent = message;
    if (loyaltyEnabled && isCustomerMode() && [
      "coupon_invalid", "coupon_already_used", "coupon_expired", "coupon_min_fare",
      "coupon_code_taken", "loyalty_balance_low", "loyalty_fare_too_low", "invalid_coupon_code", "invalid_loyalty",
    ].includes(error?.code)) {
      resetLoyaltyPreview();
      hidden("#loyalty-booking-error", false);
      text("#loyalty-booking-error", message);
      setFormError(rideFormError, message);
      void loadLoyalty({ quiet: true });
    }
    requestRideButton.disabled = false;
  } finally {
    isRequestingBooking = false;
    if (currentQuote) updateQuoteActions(currentQuote);
  }
}

async function requestRecurringRides() {
  const button = $("#request-recurring-button");
  const plan = currentTrip?.recurrence;
  if (!weeklyBookingsEnabled || !plan || button.disabled || button.hidden || isRequestingBooking || !navigator.onLine) return;
  if (!currentQuote?.id || Date.parse(currentQuote.expiresAt) <= Date.now()) return setQuoteExpired();
  const count = plan.occurrences.length;
  if (!window.confirm(t(`Save ${count} pickup(s) at ${plan.pickupTime} Eastern for ${formatCurrency(currentQuote.fare.total)} each? Authorize each ride separately in ride history.`, `¿Guardar ${count} recogida(s) a las ${plan.pickupTime} (hora del Este) por ${formatCurrency(currentQuote.fare.total)} cada una? Autoriza cada viaje por separado en el historial de viajes.`))) return;
  const quote = currentQuote;
  bookingIdempotencyKey ||= createIdempotencyKey();
  isRequestingBooking = true;
  button.disabled = true;
  try {
    const { series, bookings } = await bookingApi.createRecurringBooking({
      quoteId: quote.id, idempotencyKey: bookingIdempotencyKey, paymentMethod: "card",
      requestedDriverId: preferredDriverId, weekdays: plan.weekdays, startDate: plan.startDate,
      endDate: plan.endDate, pickupTime: plan.pickupTime,
    });
    if (currentQuote === quote) {
      currentRecurringSeries = series;
      bookingIdempotencyKey = null;
      bookingStatus.hidden = false;
      hidden("#recurring-booking-state", false);
      text("#recurring-booking-message", t(`${bookings.length} pickup(s) saved. Open ride history to authorize each ride before a driver can accept it.`, `${bookings.length} recogida(s) guardada(s). Abre el historial de viajes para autorizar cada viaje antes de que un conductor lo acepte.`));
      bookingStatus.focus();
    }
    await loadHistory({ quiet: true });
  } catch (error) {
    if (currentQuote === quote) setFormError(rideFormError, errorMessage(error, t("Check ride history before retrying.", "Revisa el historial de viajes antes de reintentar.")));
  } finally {
    isRequestingBooking = false;
    if (currentQuote) updateQuoteActions(currentQuote);
  }
}

function cancellationTerms(booking, driver = false) {
  const status = booking?.status === "accepted" ? "assigned" : booking?.status;
  if (!["assigned", "driver_en_route", "arrived", "in_progress"].includes(status)) return null;
  const method = booking?.paymentMethod;
  const cancellablePayment = method === "card"
    ? booking?.paymentStatus === "paid"
    : ["wallet", "paypal", "venmo", "venmo_manual", "cash_app", "zelle"].includes(method)
      ? booking?.paymentStatus === "authorized"
      : method === "cash" && ["due_on_arrival", "received"].includes(booking?.paymentStatus);
  if (!cancellablePayment) return null;
  const cents = Number.isSafeInteger(booking.amountDueCents)
    ? booking.amountDueCents
    : Number.isFinite(booking.fareTotal) && booking.fareTotal > 0 ? Math.round(100 * booking.fareTotal) : null;
  if (!cents || cents <= 0) return null;
  const feeCents = driver || status === "assigned" ? 0 : status === "driver_en_route" ? Math.floor(cents / 2) : cents;
  const refundCents = ["card", "wallet"].includes(method) ? cents - feeCents : 0;
  const fee = formatCurrency(feeCents / 100, "USD");
  const refund = formatCurrency(refundCents / 100, "USD");
  const forfeitedNote = !driver && booking.loyaltyDiscountCents > 0
    ? t(" Applied Steadlane Bucks and any coupon will not be returned.", " Los Steadlane Bucks y cualquier cupón aplicados no se devolverán.")
    : "";
  let message;
  if (driver) {
    message = method === "card" || method === "wallet"
      ? t(`Cancel this ride and refund the passenger ${refund}?`, `¿Cancelar este viaje y reembolsar ${refund} al pasajero?`)
      : method === "paypal" || method === "venmo"
        ? t("Cancel this ride for the passenger? The payment authorization will be released.", "¿Cancelar este viaje para el pasajero? Se liberará la autorización de pago.")
        : t("Cancel this ride for the passenger? No cancellation fee will be charged.", "¿Cancelar este viaje para el pasajero? No se cobrará ningún cargo de cancelación.");
  } else if (method === "card" || method === "wallet") {
    message = feeCents === 0
      ? booking.driverOnOtherRideAt
        ? t(`Your driver is currently finishing another ride. Cancel for free? Your refund will be ${refund}.`, `Tu conductor está terminando otro viaje. ¿Cancelar sin costo? Tu reembolso será ${refund}.`)
        : t(`Cancel for free? Your refund will be ${refund}.`, `¿Cancelar sin costo? Tu reembolso será ${refund}.`)
      : refundCents > 0
        ? t(`Your driver has left for pickup. Cancel for a 50% fee of ${fee}? Your refund will be ${refund}.`, `Tu conductor salió a la recogida. ¿Cancelar con un cargo del 50% de ${fee}? Tu reembolso será ${refund}.`)
        : t(`Your driver has already arrived. Cancelling now charges the full fare (${fee}) with no refund. Cancel anyway?`, `Tu conductor ya llegó. Cancelar ahora cobra la tarifa completa (${fee}) sin reembolso. ¿Cancelar de todos modos?`);
  } else if (method === "cash") {
    message = feeCents === 0
      ? t("Cancel for free? No cancellation fee will be charged.", "¿Cancelar sin costo? No se cobrará ningún cargo de cancelación.")
      : status === "driver_en_route"
        ? t(`Your driver has left for pickup. Cancel for a 50% fee of ${fee}? The fee will be charged to your backup card.`, `Tu conductor salió a la recogida. ¿Cancelar con un cargo del 50% de ${fee}? El cargo se cobrará a tu tarjeta de respaldo.`)
        : t(`Your driver has already arrived. Cancelling now charges the full fare (${fee}) to your backup card with no refund. Cancel anyway?`, `Tu conductor ya llegó. Cancelar ahora cobra la tarifa completa (${fee}) a tu tarjeta de respaldo sin reembolso. ¿Cancelar de todos modos?`);
  } else if (method === "paypal" || method === "venmo") {
    const provider = method === "paypal" ? "PayPal" : "Venmo";
    message = feeCents === 0
      ? t("Cancel for free? Your payment authorization will be released.", "¿Cancelar sin costo? Se liberará tu autorización de pago.")
      : status === "driver_en_route"
        ? t(`Your driver has left for pickup. Cancel for a 50% fee of ${fee}? The rest of your ${provider} authorization will be released.`, `Tu conductor salió a la recogida. ¿Cancelar con un cargo del 50% de ${fee}? El resto de tu autorización de ${provider} se liberará.`)
        : t(`Your driver has already arrived. Cancelling now charges the full fare (${fee}) with no refund. Cancel anyway?`, `Tu conductor ya llegó. Cancelar ahora cobra la tarifa completa (${fee}) sin reembolso. ¿Cancelar de todos modos?`);
  } else {
    message = feeCents === 0
      ? t(`Cancel for free? Steadlane will review your ${paymentMethodLabels[method]} payment for a refund.`, `¿Cancelar sin costo? Steadlane revisará tu pago de ${paymentMethodLabels[method]} para un reembolso.`)
      : status === "driver_en_route"
        ? t(`Your driver has left for pickup. Cancel for a 50% fee of ${fee}? Steadlane will review any remaining balance for a ${paymentMethodLabels[method]} refund.`, `Tu conductor salió a la recogida. ¿Cancelar con un cargo del 50% de ${fee}? Steadlane revisará cualquier saldo restante para un reembolso por ${paymentMethodLabels[method]}.`)
        : t(`Your driver has already arrived. Cancelling now charges the full fare (${fee}) with no refund. Cancel anyway?`, `Tu conductor ya llegó. Cancelar ahora cobra la tarifa completa (${fee}) sin reembolso. ¿Cancelar de todos modos?`);
  }
  return { message: `${message}${forfeitedNote}`, expectedStatus: status, feeCents, refundCents, paymentMethod: method };
}

function acceptedCancellationResultCopy(terms, driver) {
  const method = terms.paymentMethod;
  if (driver) {
    if (terms.refundCents > 0) return t("Ride cancelled. The passenger’s refund was requested.", "Viaje cancelado. Se solicitó el reembolso al pasajero.");
    if (method === "paypal" || method === "venmo") return t("Ride cancelled. The passenger’s payment authorization was released.", "Viaje cancelado. Se liberó la autorización de pago del pasajero.");
    if (["cash_app", "zelle", "venmo_manual"].includes(method)) return t(`Ride cancelled. Steadlane will review the passenger’s ${paymentMethodLabels[method]} payment for a refund.`, `Viaje cancelado. Steadlane revisará el pago de ${paymentMethodLabels[method]} del pasajero para un reembolso.`);
    return t("Ride cancelled. No cancellation fee was charged to the passenger.", "Viaje cancelado. No se cobró ningún cargo de cancelación al pasajero.");
  }
  if (terms.refundCents > 0) {
    return method === "wallet"
      ? t("Ride cancelled. The unused ride credit is back in your Steadlane Wallet.", "Viaje cancelado. El crédito no usado del viaje volvió a tu Cartera Steadlane.")
      : t("Ride cancelled. Refund requested. Your bank may take time to post it.", "Viaje cancelado. Reembolso solicitado. Tu banco puede tardar en reflejarlo.");
  }
  if (method === "paypal" || method === "venmo") {
    return terms.feeCents === 0
      ? t("Ride cancelled. The payment authorization was released.", "Viaje cancelado. Se liberó la autorización de pago.")
      : t("Ride cancelled. The cancellation fee will be charged to your authorized payment.", "Viaje cancelado. El cargo por cancelación se cobrará a tu pago autorizado.");
  }
  if (["cash_app", "zelle", "venmo_manual"].includes(method)) {
    return terms.feeCents === 0
      ? t(`Ride cancelled. Steadlane will review your ${paymentMethodLabels[method]} payment for a refund.`, `Viaje cancelado. Steadlane revisará tu pago de ${paymentMethodLabels[method]} para un reembolso.`)
      : t(`Ride cancelled. Steadlane will review any remaining ${paymentMethodLabels[method]} balance for a refund.`, `Viaje cancelado. Steadlane revisará cualquier saldo restante de ${paymentMethodLabels[method]} para un reembolso.`);
  }
  if (terms.feeCents === 0) return t("Ride cancelled. No cancellation fee was charged.", "Viaje cancelado. No se cobró ningún cargo de cancelación.");
  if (method === "cash") return t("Ride cancelled. The cancellation fee will be charged to your backup card.", "Viaje cancelado. El cargo por cancelación se cobrará a tu tarjeta de respaldo.");
  return t("Ride cancelled. Full fare charged because the driver had already arrived.", "Viaje cancelado. Se cobró la tarifa completa porque el conductor ya había llegado.");
}

async function cancelAcceptedRide(booking, driver, button) {
  const terms = cancellationTerms(booking, driver);
  if (!terms || button.disabled || !navigator.onLine || !window.confirm(terms.message)) return;
  button.disabled = true;
  const output = driver ? $("#driver-action-status") : bookingStatusMessage;
  try {
    const result = await bookingApi.cancelBooking({ bookingId: booking.id, expectedStatus: terms.expectedStatus, feeCents: terms.feeCents });
    if (driver) {
      if (driverLocationSession?.bookingId === booking.id) await stopDriverLocationSharing({ clearRemote: false });
      await loadDriverQueue({ quiet: true });
    } else {
      if (currentBooking?.id === booking.id) renderBookingStatus(result.booking);
      await loadHistory({ quiet: true });
    }
    output.textContent = acceptedCancellationResultCopy(terms, driver);
  } catch (error) {
    output.textContent = errorMessage(error, t("Review the latest ride status before trying again.", "Revisa el estado más reciente del viaje antes de intentarlo de nuevo."));
    button.disabled = false;
  }
}

async function cancelRide() {
  if (currentBooking && cancellationTerms(currentBooking)) return cancelAcceptedRide(currentBooking, false, cancelRideButton);
  if (!currentBooking?.id || isCancellingBooking || !navigator.onLine) return;
  isCancellingBooking = true;
  cancelRideButton.disabled = true;
  bookingStatusMessage.textContent = t("Cancelling the ride request…", "Cancelando la solicitud de viaje…");
  try {
    const result = await bookingApi.cancelBooking({ bookingId: currentBooking.id });
    const booking = result?.booking ?? result;
    renderBookingStatus(booking, { focus: true });
    await loadHistory({ quiet: true });
  } catch (error) {
    bookingStatusMessage.textContent = errorMessage(error, t("We couldn’t cancel this request. Refresh its status and try again.", "No pudimos cancelar esta solicitud. Actualiza su estado e inténtalo de nuevo."));
    cancelRideButton.disabled = false;
  } finally {
    isCancellingBooking = false;
    if (bookingStatusCopy(currentBooking?.status) === "requested") {
      cancelRideButton.disabled = !navigator.onLine;
    }
  }
}

function normalizeBookings(result) {
  if (Array.isArray(result)) return result;
  if (Array.isArray(result?.bookings)) return result.bookings;
  if (Array.isArray(result?.pending) || Array.isArray(result?.assigned)) {
    return [...(result.pending || []), ...(result.assigned || [])];
  }
  return [];
}

function hasPendingHistoryRide() {
  return [...historyBookings.values()].some((booking) => String(booking.status || "").toLowerCase() === "pending");
}

function historyStatus(status, driverOnOtherRideAt = null) {
  const normalized = String(status || "").toLowerCase();
  if (normalized === "assigned" && driverOnOtherRideAt) return t("Driver finishing another ride", "El conductor termina otro viaje");
  const labels = {
    pending: t("Waiting for a driver", "Esperando a un conductor"),
    accepted: t("Accepted", "Aceptado"),
    assigned: t("Driver assigned", "Conductor asignado"),
    driver_en_route: t("Driver on the way", "Conductor en camino"),
    arrived: t("Driver has arrived", "El conductor llegó"),
    in_progress: t("Ride in progress", "Viaje en curso"),
    completed: t("Ride completed", "Viaje completado"),
    declined: t("Not accepted", "No aceptado"),
    cancelled: t("Cancelled", "Cancelado"),
  };
  return labels[normalized] || t("Request status unavailable", "Estado de la solicitud no disponible");
}

function historyPaymentCopy(booking) {
  const method = booking?.paymentMethod;
  const status = String(booking?.paymentStatus || "").toLowerCase();
  if (!method) return t("Payment method unavailable", "Método de pago no disponible");
  if (method === "card" && !stripePaymentsEnabled) return t("Card authorization is not set up in this preview", "La autorización de tarjeta no está configurada en esta vista previa");
  if (!paymentMethodLabels[method]) return t("Payment method unavailable", "Método de pago no disponible");
  const base = `${paymentMethodLabels[method] || t("Payment", "Pago")} · ${paymentStatusCopy(status, method, booking?.status, booking?.directPaymentStatus)}`;
  const rewardsCents = Number.isSafeInteger(booking?.loyaltyDiscountCents) ? booking.loyaltyDiscountCents : 0;
  return rewardsCents > 0
    ? `${base} · ${t(`Rewards −${formatCurrency(rewardsCents / 100, booking.currency || "USD")}`, `Recompensas −${formatCurrency(rewardsCents / 100, booking.currency || "USD")}`)}`
    : base;
}

function lifecycleStatusLabel(status, driverOnOtherRideAt = null) {
  const normalized = String(status || "").toLowerCase();
  if (normalized === "assigned" && driverOnOtherRideAt) return t("Driver is finishing another ride", "El conductor está terminando otro viaje");
  const labels = {
    pending: t("Waiting for a driver", "Esperando a un conductor"),
    assigned: t("Driver assigned", "Conductor asignado"),
    accepted: t("Driver assigned", "Conductor asignado"),
    driver_en_route: t("Driver is on the way", "El conductor va en camino"),
    arrived: t("Driver has arrived", "El conductor llegó"),
    in_progress: t("Ride in progress", "Viaje en curso"),
    completed: t("Ride completed", "Viaje completado"),
    cancelled: t("Ride cancelled", "Viaje cancelado"),
    declined: t("No driver accepted this ride", "Ningún conductor aceptó este viaje"),
  };
  return labels[normalized] || t("Ride status unavailable", "Estado del viaje no disponible");
}

function isActiveRide(booking) {
  return activeRideStatuses.has(String(booking?.status || "").toLowerCase());
}

function formatTrackingDistance(value) {
  if (!Number.isFinite(value) || value < 0) return t("Waiting for the driver’s first location.", "Esperando la primera ubicación del conductor.");
  const miles = value / 1609.344;
  return miles < 0.1 ? t("Less than 0.1 mi", "Menos de 0.1 mi") : `${miles.toFixed(1)} mi`;
}

function formatTrackingEta(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return t("Waiting for an updated arrival estimate.", "Esperando un estimado de llegada actualizado.");
  if (seconds < 30) return t("Arriving now", "Llegando ahora");
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  const arrival = new Date(Date.now() + seconds * 1000);
  const clock = new Intl.DateTimeFormat(appLocale(), {
    hour: "numeric",
    minute: "2-digit",
  }).format(arrival);
  return t(`About ${minutes} min · around ${clock}`, `Aproximadamente ${minutes} min · alrededor de ${clock}`);
}

function setTrackingState(state, message = "") {
  for (const name of ["loading", "empty", "disabled", "stale", "error"]) {
    hidden(`#ride-tracking-${name}`, name !== state);
  }
  if (message && state) text(`#ride-tracking-${state}`, message);
}

function renderRideActivity(items, bookingId) {
  const list = $("#ride-activity-list");
  const template = $("#ride-activity-item-template");
  if (!list || !template) return;
  list.replaceChildren();
  const activity = Array.isArray(items) ? items : [];
  const titles = {
    pending: t("Ride request sent", "Solicitud de viaje enviada"),
    assigned: t("Driver assigned", "Conductor asignado"),
    accepted: t("Driver assigned", "Conductor asignado"),
    driver_en_route: t("Driver is on the way", "El conductor va en camino"),
    arrived: t("Driver arrived", "El conductor llegó"),
    in_progress: t("Ride started", "Viaje iniciado"),
    completed: t("Ride completed", "Viaje completado"),
    cancelled: t("Ride cancelled", "Viaje cancelado"),
    declined: t("Ride was not accepted", "El viaje no fue aceptado"),
  };
  const typeTitles = {
    ride_requested: t("Ride request sent", "Solicitud de viaje enviada"),
    driver_assigned: t("Driver assigned", "Conductor asignado"),
    status_changed: t("Ride status updated", "Estado del viaje actualizado"),
    dispatch_updated: t("Dispatch update", "Actualización del despacho"),
    support_created: t("Support request received", "Solicitud de soporte recibida"),
  };
  for (const item of activity) {
    if (!item || typeof item !== "object") continue;
    const status = String(item.status || "").toLowerCase();
    const type = String(item.type || "").toLowerCase();
    const fragment = template.content.cloneNode(true);
    const row = fragment.querySelector("li");
    row.dataset.bookingId = bookingId;
    fragment.querySelector("[data-ride-activity-title]").textContent =
      typeTitles[type] || titles[status] || t("Ride update", "Actualización del viaje");
    fragment.querySelector("[data-ride-activity-description]").textContent =
      type === "dispatch_updated" && typeof item.message === "string"
        ? item.message
        : status ? lifecycleStatusLabel(status) : t("Your ride activity was updated.", "Tu actividad de viajes se actualizó.");
    const time = fragment.querySelector("[data-ride-activity-time]");
    const date = new Date(item.createdAt);
    time.dateTime = Number.isFinite(date.getTime()) ? date.toISOString() : "";
    time.textContent = Number.isFinite(date.getTime())
      ? new Intl.DateTimeFormat(appLocale(), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date)
      : t("Time unavailable", "Hora no disponible");
    list.append(fragment);
  }
  const hasActivity = list.childElementCount > 0;
  list.hidden = !hasActivity;
  hidden("#ride-activity-empty", hasActivity);
  if (!hasActivity) text("#ride-activity-empty", t("No ride updates yet.", "Aún no hay novedades del viaje."));
  hidden("#ride-activity-error", true);
  hidden("#ride-activity-loading", true);
}

function renderTrackingMap(booking, tracking) {
  const mapLoading = $("#ride-tracking-map-loading");
  const mapStatus = $("#ride-tracking-map-status");
  if (!mapLoading || !mapStatus) return;
  mapLoading.hidden = false;
  mapStatus.hidden = true;
  if (!trackingRouteMap) {
    mapStatus.textContent = t("Map unavailable. Ride status and estimated arrival are still shown below.", "Mapa no disponible. El estado del viaje y la llegada estimada se muestran abajo.");
    mapStatus.hidden = false;
    mapLoading.hidden = true;
    return;
  }
  try {
    let geometry = booking?.routeGeometry;
    if (typeof geometry === "string") {
      try {
        geometry = JSON.parse(geometry);
      } catch {
        geometry = null;
      }
    }
    if (!geometry || typeof geometry !== "object") {
      trackingRouteMap.clearRoute();
      mapStatus.textContent = t("A route map is not available for this ride. Status and estimated arrival remain available.", "No hay un mapa de ruta disponible para este viaje. El estado y la llegada estimada siguen disponibles.");
      mapStatus.hidden = false;
      return;
    }
    trackingRouteMap.setRoute({ geometry, stops: booking.stops });
    const location = tracking?.location;
    if (
      location && Number.isFinite(location.latitude) && Number.isFinite(location.longitude) &&
      location.latitude >= -90 && location.latitude <= 90 &&
      location.longitude >= -180 && location.longitude <= 180
    ) {
      trackingRouteMap.setDriverLocation(location);
      mapStatus.hidden = true;
    } else {
      trackingRouteMap.clearDriverLocation();
      mapStatus.textContent = t("The route is shown. Waiting for the driver’s first location update.", "La ruta está visible. Esperando la primera actualización de ubicación del conductor.");
      mapStatus.hidden = false;
    }
  } catch {
    trackingRouteMap.clearRoute();
    mapStatus.textContent = t("Map unavailable. Ride status and estimated arrival are still shown below.", "Mapa no disponible. El estado del viaje y la llegada estimada se muestran abajo.");
    mapStatus.hidden = false;
  } finally {
    mapLoading.hidden = true;
  }
}

function renderRideTracking(tracking, booking) {
  const status = String(tracking?.status || booking?.status || "").toLowerCase();
  const location = tracking?.location;
  const recordedAt = location?.recordedAt || tracking?.etaUpdatedAt || "";
  const recordedDate = new Date(recordedAt);
  const hasRecordedDate = Number.isFinite(recordedDate.getTime());
  const updated = $("#ride-tracking-content-updated");
  updated.dateTime = hasRecordedDate ? recordedDate.toISOString() : "";
  updated.textContent = hasRecordedDate
    ? new Intl.DateTimeFormat(appLocale(), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(recordedDate)
    : t("No driver location yet", "Aún no hay ubicación del conductor");
  text("#ride-tracking-status", lifecycleStatusLabel(status, booking.driverOnOtherRideAt));
  displayTravelTime($("#tracking-meter"), booking);
  renderTrackingPickupFee(booking);
  maybeNotifyPickupFee(booking);
  text("#ride-tracking-route", `${booking.pickupLabel || t("Pickup", "Recogida")} → ${booking.destinationLabel || t("Destination", "Destino")}`);
  const pickupTime = $("#ride-tracking-pickup-time");
  const pickupDate = new Date(tracking?.pickupAt || booking.pickupAt || "");
  pickupTime.dateTime = Number.isFinite(pickupDate.getTime()) ? pickupDate.toISOString() : "";
  pickupTime.textContent = Number.isFinite(pickupDate.getTime()) ? formatPickupTime(pickupDate) : t("Pickup time unavailable", "Hora de recogida no disponible");
  text("#ride-tracking-distance", formatTrackingDistance(tracking?.distanceMeters));
  text("#ride-tracking-eta", formatTrackingEta(tracking?.etaSeconds));
  text("#ride-tracking-driver", tracking?.driverName || (booking.driverId ? t("Assigned driver", "Conductor asignado") : t("Not assigned", "Sin asignar")));
  $("#ride-tracking-content").dataset.bookingId = booking.id;
  $("#ride-tracking-content").hidden = false;
  const routeLabel = $("#ride-tracking-selected-route");
  routeLabel.textContent = `${booking.pickupLabel || t("Pickup", "Recogida")} → ${booking.destinationLabel || t("Destination", "Destino")}`;
  renderTrackingMap(booking, tracking);
  renderRideActivity(tracking?.activity, booking.id);
  renderPassengerRideSafety(booking.id, status);
  renderPassengerQuickMessages(booking.id, status);
  if (activeRideStatuses.has(status)) void loadQuickMessages(booking.id);
  const stale = hasRecordedDate && Date.now() - recordedDate.getTime() > 90_000;
  hidden("#ride-tracking-stale", !stale);
  if (stale) {
    const staleTime = $("#ride-tracking-last-updated");
    staleTime.dateTime = recordedDate.toISOString();
    staleTime.textContent = updated.textContent;
  }
}

function renderPassengerRideSafety(bookingId, statusOverride = "") {
  const section = $("#ride-tracking-safety");
  if (!section) return;
  const booking = historyBookings.get(bookingId);
  const trackingStatus = cachedTrackingByBooking.get(bookingId)?.tracking?.status;
  const status = String(statusOverride || trackingStatus || booking?.status || "").toLowerCase();
  const active = activeRideStatuses.has(status);
  section.hidden = !active;
  if (!active) {
    if (shareTripButton) shareTripButton.hidden = true;
    hidden("#share-trip-status", true);
    return;
  }
  const cached = passengerSafetyByBooking.get(bookingId);
  const codeEl = $("#ride-boarding-code");
  codeEl.hidden = false;
  const helpEl = $("#ride-boarding-code-help");
  if (cached?.safety) {
    codeEl.hidden = !cached.safety.boardingCode;
    codeEl.textContent = cached.safety.boardingCode || "";
    helpEl.textContent = cached.safety.boardingCode ? t("Show this code to your driver before boarding.", "Muestra este código a tu conductor antes de subir.") : t("Share your trip with someone you trust.", "Comparte tu viaje con alguien de confianza.");
    shareTripButton.hidden = false;
    shareTripButton.disabled = !navigator.onLine;
  } else if (cached?.error) {
    codeEl.textContent = "—";
    helpEl.textContent = t("Boarding code unavailable. Refresh status to try again.", "Código de abordaje no disponible. Actualiza el estado para intentarlo de nuevo.");
    shareTripButton.hidden = true;
  } else if (!navigator.onLine) {
    codeEl.textContent = "—";
    helpEl.textContent = t("Connect to the internet to load the boarding code.", "Conéctate a internet para cargar el código de abordaje.");
    shareTripButton.hidden = true;
  } else {
    codeEl.textContent = "••••";
    helpEl.textContent = t("Loading boarding code…", "Cargando código de abordaje…");
    shareTripButton.hidden = true;
  }
  hidden("#ride-safety-error", true);
}

async function loadPassengerRideSafety(bookingId, { force = false } = {}) {
  if (!bookingApi || !bookingId || passengerSafetyRequests.has(bookingId) || !navigator.onLine) return;
  const cached = passengerSafetyByBooking.get(bookingId);
  if (cached?.safety && !force && Date.parse(cached.safety.shareExpiresAt) > Date.now() + 60_000) {
    renderPassengerRideSafety(bookingId);
    return;
  }
  if (cached?.error && !force && Date.now() - cached.failedAt < 10_000) return;
  passengerSafetyRequests.add(bookingId);
  try {
    const result = await bookingApi.getBookingSafety({ bookingId });
    passengerSafetyByBooking.set(bookingId, { safety: result.safety, fetchedAt: Date.now() });
  } catch (error) {
    if (!cached?.safety) {
      passengerSafetyByBooking.set(bookingId, {
        error: errorMessage(error, t("Boarding code unavailable. Refresh status to try again.", "Código de abordaje no disponible. Actualiza el estado para intentarlo de nuevo.")),
        failedAt: Date.now(),
      });
    }
  } finally {
    passengerSafetyRequests.delete(bookingId);
    if (selectedTrackingBookingId === bookingId) renderPassengerRideSafety(bookingId);
  }
}

async function shareCurrentTrip() {
  const bookingId = selectedTrackingBookingId;
  const cached = passengerSafetyByBooking.get(bookingId);
  if (!cached?.safety) return;
  const statusEl = $("#share-trip-status");
  statusEl.hidden = true;
  statusEl.textContent = "";
  const setStatus = (message) => {
    statusEl.textContent = message;
    statusEl.hidden = !message;
  };
  try {
    if (typeof navigator.share === "function") {
      await navigator.share({
        title: t("Follow my Steadlane ride", "Sigue mi viaje de Steadlane"),
        text: t("Follow my Steadlane ride with this private link.", "Sigue mi viaje de Steadlane con este enlace privado."),
        url: cached.safety.shareUrl,
      });
      setStatus(t("Trip link shared.", "Enlace del viaje compartido."));
    } else if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(cached.safety.shareUrl);
      setStatus(t("Trip link copied. Send it to someone you trust.", "Enlace del viaje copiado. Envíalo a alguien de confianza."));
    } else {
      const opened = window.open(cached.safety.shareUrl, "_blank", "noopener");
      setStatus(opened ? t("Trip link opened in a new tab.", "Enlace del viaje abierto en una pestaña nueva.") : t("We couldn’t share the trip link. Copy the link from the browser.", "No pudimos compartir el enlace del viaje. Copia el enlace desde el navegador."));
    }
  } catch (error) {
    if (error?.name === "AbortError") return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(cached.safety.shareUrl);
        setStatus(t("Trip link copied. Send it to someone you trust.", "Enlace del viaje copiado. Envíalo a alguien de confianza."));
        return;
      }
    } catch {
      // Show the original share error below.
    }
    setStatus(errorMessage(error, t("We couldn’t share the trip link. Try again.", "No pudimos compartir el enlace del viaje. Inténtalo de nuevo.")));
  }
}

function renderDriverRideSafety(bookingId, status = "") {
  const row = document.querySelector(`#driver-list [data-driver-request][data-booking-id="${bookingId}"]`);
  const section = row?.querySelector("[data-driver-safety]");
  if (!section) return;
  const booking = currentDriverBookings.find((item) => item.id === bookingId);
  section.hidden = String(status).toLowerCase() !== "arrived" || !booking?.boardingPinRequired;
}

function renderDriverOnline() {
  const button = $("#driver-online-button");
  const status = $("#driver-online-status");
  if (!button || !status) return;
  button.disabled = driverOnlineBusy || !navigator.onLine;
  button.setAttribute("aria-pressed", String(driverOnline === true));
  button.textContent = driverOnline === null ? t("Check availability", "Consultar disponibilidad") : driverOnline === true ? t("Go offline", "Desconectarse") : t("Go online", "Conectarse");
  status.textContent = driverOnlineBusy ? t("Updating ride availability…", "Actualizando disponibilidad para viajes…")
    : driverOnline === true ? t("Online for new ride requests while this page stays visible.", "En línea para nuevas solicitudes mientras esta página siga visible.")
      : driverOnline === false ? t("Offline for new ride requests.", "Desconectado para nuevas solicitudes de viaje.")
        : t("Ride availability could not be confirmed. Refresh to try again.", "No se pudo confirmar la disponibilidad. Actualiza para intentarlo de nuevo.");
}

function clearDriverOnlineTimer() {
  if (driverOnlineTimer !== null) window.clearInterval(driverOnlineTimer);
  driverOnlineTimer = null;
}

function startDriverOnlineTimer() {
  clearDriverOnlineTimer();
  if (driverOnline !== true || document.hidden) return;
  driverOnlineTimer = window.setInterval(() => {
    if (signedInRole !== "driver" || activePortalMode !== "driver" || document.hidden) {
      stopDriverOnline();
      return;
    }
    if (driverOnlineBusy) return;
    void setDriverOnline(true);
  }, 60_000);
}

async function loadDriverOnline() {
  if (!bookingApi || signedInRole !== "driver" || activePortalMode !== "driver") return;
  const generation = ++driverOnlineGeneration;
  driverOnlineBusy = true;
  renderDriverOnline();
  try {
    const result = await bookingApi.getDriverOnline();
    if (generation !== driverOnlineGeneration) return;
    driverOnline = result.online;
    if (document.hidden && driverOnline) {
      stopDriverOnline();
      return;
    }
    startDriverOnlineTimer();
  } catch {
    if (generation === driverOnlineGeneration) {
      driverOnline = null;
      clearDriverOnlineTimer();
    }
  } finally {
    if (generation === driverOnlineGeneration) {
      driverOnlineBusy = false;
      renderDriverOnline();
    }
  }
}

async function setDriverOnline(online) {
  if (!bookingApi) return;
  const generation = ++driverOnlineGeneration;
  driverOnlineBusy = true;
  renderDriverOnline();
  try {
    const result = await bookingApi.setDriverOnline({ online });
    if (generation !== driverOnlineGeneration) return;
    driverOnline = result.online;
    startDriverOnlineTimer();
  } catch {
    if (generation === driverOnlineGeneration) {
      driverOnline = null;
      clearDriverOnlineTimer();
    }
  } finally {
    if (generation === driverOnlineGeneration) {
      driverOnlineBusy = false;
      renderDriverOnline();
    }
  }
}

function stopDriverOnline() {
  const shouldStop = driverOnline === true || driverOnlineBusy;
  ++driverOnlineGeneration;
  clearDriverOnlineTimer();
  driverOnline = null;
  driverOnlineBusy = false;
  if (shouldStop && bookingApi && signedInRole === "driver" && navigator.onLine) {
    void bookingApi.setDriverOnline({ online: false }).catch(() => false);
  }
}

$("#driver-online-button")?.addEventListener("click", () => {
  if (driverOnlineBusy || !navigator.onLine) return;
  if (driverOnline === null) void loadDriverOnline();
  else void setDriverOnline(!driverOnline);
});

function quickMessageState(bookingId) {
  let state = quickMessagesByBooking.get(bookingId);
  if (!state) {
    state = {
      messages: [],
      loaded: false,
      loading: false,
      loadError: "",
      sendError: "",
      status: "",
      lastAttemptAt: 0,
      unavailable: false,
    };
    quickMessagesByBooking.set(bookingId, state);
  }
  return state;
}

function mergeQuickMessages(existing, incoming) {
  const byId = new Map();
  for (const message of [...(existing || []), ...(incoming || [])]) {
    if (!message || typeof message.id !== "string") continue;
    byId.set(message.id, message);
  }
  return [...byId.values()]
    .sort((left, right) => {
      const timeDifference = Date.parse(left.createdAt) - Date.parse(right.createdAt);
      return timeDifference !== 0 ? timeDifference : String(left.id).localeCompare(String(right.id));
    })
    .slice(-50);
}

function quickMessageSenderLabel(senderRole, viewerRole) {
  if (senderRole === viewerRole) return t("You", "Tú");
  return viewerRole === "passenger" ? t("Driver", "Conductor") : t("Rider", "Pasajero");
}

function formatQuickMessageTime(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "";
  return new Intl.DateTimeFormat(appLocale(), { hour: "numeric", minute: "2-digit" }).format(date);
}

function renderQuickMessageItems(list, messages, viewerRole) {
  const signature = `${viewerRole}|${messages.map((message) => `${message.id}:${message.templateKey}:${message.senderRole}:${message.createdAt}`).join("|")}`;
  list.hidden = messages.length === 0;
  if (list.dataset.messageSignature === signature) return;
  const previousTop = list.scrollTop;
  const previousHeight = list.scrollHeight;
  const nearBottom = previousHeight === 0 || previousHeight - previousTop - list.clientHeight < 32;
  list.dataset.messageSignature = signature;
  list.replaceChildren();
  for (const message of messages) {
    const item = document.createElement("li");
    item.className = "quick-message-item";
    if (message.senderRole === viewerRole) item.classList.add("quick-message-item--own");
    item.dataset.messageId = message.id;
    const meta = document.createElement("p");
    meta.className = "quick-message-item__meta";
    const sender = document.createElement("span");
    sender.textContent = quickMessageSenderLabel(message.senderRole, viewerRole);
    const time = document.createElement("time");
    time.dateTime = message.createdAt;
    time.textContent = formatQuickMessageTime(message.createdAt);
    meta.append(sender, time);
    const body = document.createElement("p");
    body.className = "quick-message-item__text";
    body.textContent = localizedQuickMessageText(message.templateKey);
    item.append(meta, body);
    list.append(item);
  }
  if (messages.length) list.scrollTop = nearBottom ? list.scrollHeight : previousTop;
}

function quickMessageErrorText(state) {
  if (state.sendError) return state.sendError;
  if (state.loadError) return state.loadError;
  if (!navigator.onLine) {
    return state.loaded
      ? t("You’re offline. Messages may be out of date.", "Estás sin conexión. Los mensajes pueden estar desactualizados.")
      : t("Connect to the internet to load quick messages.", "Conéctate a internet para cargar los mensajes rápidos.");
  }
  return "";
}

function renderPassengerQuickMessages(bookingId, statusOverride = "") {
  const section = $("#ride-messages-section");
  if (!section) return;
  const booking = historyBookings.get(bookingId);
  const status = String(
    statusOverride || cachedTrackingByBooking.get(bookingId)?.tracking?.status || booking?.status || "",
  ).toLowerCase();
  const visible = rideMessagesEnabled && isCustomerMode() && activeRideStatuses.has(status) &&
    selectedTrackingBookingId === bookingId;
  section.hidden = !visible;
  if (!visible) return;
  const state = quickMessageState(bookingId);
  if (state.unavailable) {
    section.hidden = true;
    return;
  }
  section.dataset.bookingId = bookingId;
  const errorText = quickMessageErrorText(state);
  const loading = !state.loaded && !errorText;
  const retry = $("#ride-messages-retry");
  const empty = $("#ride-messages-empty");
  const list = $("#ride-messages-list");
  const statusEl = $("#ride-messages-status");
  hidden("#ride-messages-loading", !loading);
  hidden("#ride-messages-error", !errorText);
  if (errorText) text("#ride-messages-error", errorText);
  if (retry) {
    retry.hidden = !state.loadError || !navigator.onLine || state.loading;
    retry.disabled = state.loading || !navigator.onLine;
  }
  if (empty) empty.hidden = !(state.loaded && state.messages.length === 0 && !loading && !errorText);
  if (list) renderQuickMessageItems(list, state.messages, "passenger");
  if (statusEl) {
    statusEl.textContent = state.status || "";
    statusEl.hidden = !statusEl.textContent;
  }
  const sending = quickMessageSending.has(bookingId);
  for (const button of section.querySelectorAll("[data-quick-message]")) {
    button.disabled = sending || !navigator.onLine;
  }
}

function renderDriverQuickMessages(bookingId, statusOverride = "") {
  const row = document.querySelector(`#driver-list [data-driver-request][data-booking-id="${bookingId}"]`);
  if (!row) return;
  const section = row.querySelector("[data-driver-messages]");
  if (!section) return;
  const booking = currentDriverBookings.find((item) => item.id === bookingId);
  const status = String(statusOverride || row.dataset.bookingStatus || booking?.status || "").toLowerCase();
  const visible = rideMessagesEnabled && signedInRole === "driver" && activeRideStatuses.has(status);
  section.hidden = !visible;
  if (!visible) return;
  const state = quickMessageState(bookingId);
  if (state.unavailable) {
    section.hidden = true;
    return;
  }
  const errorText = quickMessageErrorText(state);
  const loading = !state.loaded && !errorText;
  const errorEl = section.querySelector("[data-driver-messages-error]");
  const retryEl = section.querySelector("[data-driver-messages-retry]");
  const list = section.querySelector("[data-driver-messages-list]");
  const empty = section.querySelector("[data-driver-messages-empty]");
  const statusEl = section.querySelector("[data-driver-messages-status]");
  if (errorEl) {
    errorEl.textContent = errorText;
    errorEl.hidden = !errorText;
  }
  if (retryEl) {
    retryEl.hidden = !state.loadError || !navigator.onLine || state.loading;
    retryEl.disabled = state.loading || !navigator.onLine;
  }
  if (empty) empty.hidden = !(state.loaded && state.messages.length === 0 && !loading && !errorText);
  if (list) renderQuickMessageItems(list, state.messages, "driver");
  if (statusEl) {
    statusEl.textContent = loading ? t("Loading messages…", "Cargando mensajes…") : state.status || "";
    statusEl.hidden = !statusEl.textContent;
  }
  const sending = quickMessageSending.has(bookingId);
  for (const button of section.querySelectorAll("[data-quick-message]")) {
    button.disabled = sending || !navigator.onLine;
  }
}

function renderQuickMessagesForBooking(bookingId) {
  if (!bookingId) return;
  renderPassengerQuickMessages(bookingId);
  renderDriverQuickMessages(bookingId);
}

async function loadQuickMessages(bookingId, { force = false } = {}) {
  if (!rideMessagesEnabled || !bookingApi || !bookingId) return;
  const state = quickMessageState(bookingId);
  if (state.unavailable || quickMessageRequests.has(bookingId)) return;
  if (!navigator.onLine) {
    if (force) renderQuickMessagesForBooking(bookingId);
    return;
  }
  if (!force && state.lastAttemptAt && Date.now() - state.lastAttemptAt < 4_500) return;
  quickMessageRequests.add(bookingId);
  state.loading = true;
  state.lastAttemptAt = Date.now();
  if (force) {
    state.loadError = "";
    state.status = "";
  }
  renderQuickMessagesForBooking(bookingId);
  try {
    const result = await bookingApi.getQuickMessages({ bookingId });
    state.messages = mergeQuickMessages(state.messages, result.messages);
    state.loaded = true;
    state.loadError = "";
  } catch (error) {
    if (error?.code === "booking_access_denied" || error?.code === "booking_not_found") {
      state.unavailable = true;
      state.loadError = "";
      state.loaded = true;
    } else {
      state.loadError = error?.code === "ride_messages_not_enabled"
        ? t("Quick messages are not available right now.", "Los mensajes rápidos no están disponibles en este momento.")
        : errorMessage(error, t("We couldn’t load messages. Try again.", "No pudimos cargar los mensajes. Inténtalo de nuevo."));
    }
  } finally {
    state.loading = false;
    quickMessageRequests.delete(bookingId);
    renderQuickMessagesForBooking(bookingId);
  }
}

async function sendQuickMessage(bookingId, templateKey) {
  if (
    !rideMessagesEnabled || !bookingApi || !bookingId || !QUICK_MESSAGE_TEMPLATE_SET.has(templateKey) ||
    quickMessageSending.has(bookingId) || !navigator.onLine
  ) return;
  const state = quickMessageState(bookingId);
  if (state.unavailable) return;
  quickMessageSending.add(bookingId);
  state.sendError = "";
  state.status = t("Sending message…", "Enviando mensaje…");
  renderQuickMessagesForBooking(bookingId);
  try {
    const result = await bookingApi.sendQuickMessage({
      bookingId,
      templateKey,
      clientMessageId: createIdempotencyKey(),
    });
    if (!result?.message || typeof result.message.id !== "string") {
      throw new Error(t("The quick message could not be confirmed.", "No se pudo confirmar el mensaje rápido."));
    }
    state.messages = mergeQuickMessages(state.messages, [result.message]);
    state.loaded = true;
    state.loadError = "";
    state.status = t("Message sent.", "Mensaje enviado.");
  } catch (error) {
    state.sendError = error?.code === "message_rate_limited"
      ? t("You’re sending messages too quickly. Wait a minute and try again.", "Estás enviando mensajes demasiado rápido. Espera un minuto e inténtalo de nuevo.")
      : error?.code === "quick_message_unavailable"
        ? t("Quick messages are available only while the ride is active.", "Los mensajes rápidos solo están disponibles mientras el viaje está activo.")
        : error?.code === "ride_messages_not_enabled"
          ? t("Quick messages are not available right now.", "Los mensajes rápidos no están disponibles en este momento.")
          : errorMessage(error, t("We couldn’t send your message. Try again.", "No pudimos enviar tu mensaje. Inténtalo de nuevo."));
    state.status = "";
  } finally {
    quickMessageSending.delete(bookingId);
    renderQuickMessagesForBooking(bookingId);
  }
}

function refreshVisibleQuickMessages({ load = true } = {}) {
  if (!rideMessagesEnabled) return;
  const canLoad = load && navigator.onLine && !document.hidden && Boolean(bookingApi);
  if (!passengerView.hidden && isCustomerMode() && selectedTrackingBookingId) {
    const bookingId = selectedTrackingBookingId;
    const booking = historyBookings.get(bookingId);
    const status = String(
      cachedTrackingByBooking.get(bookingId)?.tracking?.status || booking?.status || "",
    ).toLowerCase();
    if (activeRideStatuses.has(status)) {
      renderPassengerQuickMessages(bookingId, status);
      if (canLoad && !$("#passenger-history-panel").hidden) void loadQuickMessages(bookingId);
    } else {
      const section = $("#ride-messages-section");
      if (section) section.hidden = true;
    }
  }
  if (!driverView.hidden && signedInRole === "driver") {
    for (const booking of currentDriverBookings) {
      const status = String(booking?.status || "").toLowerCase();
      if (!activeRideStatuses.has(status)) continue;
      renderDriverQuickMessages(booking.id, status);
      if (canLoad) void loadQuickMessages(booking.id);
    }
  }
}

function syncActiveRideSelection(bookings) {
  const activeBookings = bookings.filter(isActiveRide);
  const select = $("#ride-tracking-booking");
  const selector = $("#ride-tracking-ride-selector");
  const selectedRoute = $("#ride-tracking-selected-route");
  if (select) {
    const previousSelection = selectedTrackingBookingId;
    select.replaceChildren(new Option(t("Choose an active ride", "Elige un viaje activo"), ""));
    for (const booking of activeBookings) {
      const label = `${booking.pickupLabel || t("Pickup", "Recogida")} → ${booking.destinationLabel || t("Destination", "Destino")}`;
      select.add(new Option(label, booking.id));
    }
    const stillActive = activeBookings.some((booking) => booking.id === previousSelection);
    selectedTrackingBookingId = stillActive ? previousSelection : activeBookings[0]?.id || null;
    select.value = selectedTrackingBookingId || "";
    if (selector) selector.hidden = activeBookings.length < 2;
    if (selectedRoute) selectedRoute.hidden = activeBookings.length !== 1;
  }
  if (!activeBookings.length) {
    selectedTrackingBookingId = null;
    if (selectedRoute) selectedRoute.hidden = true;
    $("#ride-tracking-content").hidden = true;
    $("#ride-activity-list").hidden = true;
    if (trackingRouteMap) {
      trackingRouteMap.clearRoute();
      trackingRouteMap.clearDriverLocation();
    }
    setTrackingState("empty");
    hidden("#ride-activity-empty", true);
    hidden("#ride-activity-loading", true);
    hidden("#ride-activity-error", true);
    const rideMessagesSection = $("#ride-messages-section");
    if (rideMessagesSection) rideMessagesSection.hidden = true;
    return;
  }
  const booking = activeBookings.find((item) => item.id === selectedTrackingBookingId);
  if (booking && selectedRoute && activeBookings.length === 1) {
    selectedRoute.textContent = `${booking.pickupLabel || t("Pickup", "Recogida")} → ${booking.destinationLabel || t("Destination", "Destino")}`;
    selectedRoute.hidden = false;
  }
  if (driverTrackingEnabled && booking && !passengerView.hidden && !$("#passenger-history-panel").hidden) {
    void loadSelectedRideTracking();
  } else if (!driverTrackingEnabled) {
    setTrackingState("disabled", t("Live ride tracking is disabled until its launch gates pass.", "El seguimiento del viaje en vivo está desactivado hasta que se cumplan los requisitos de lanzamiento."));
  }
}

function rideAlertsSupported() {
  return typeof window !== "undefined" && "Notification" in window;
}

function areRideAlertsEnabled() {
  if (!rideAlertsSupported() || Notification.permission !== "granted") return false;
  try {
    return localStorage.getItem(RIDE_ALERTS_STORAGE_KEY) === "on";
  } catch {
    return false;
  }
}

function setRideAlertsPreference(enabled) {
  try {
    if (enabled) {
      localStorage.setItem(RIDE_ALERTS_STORAGE_KEY, "on");
    } else {
      localStorage.removeItem(RIDE_ALERTS_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted browsing modes.
  }
}

function syncRideAlertsControl() {
  const button = $("#ride-tracking-alerts");
  const statusEl = $("#ride-tracking-alerts-status");
  if (!button || !statusEl) return;
  const show = driverTrackingEnabled && rideAlertsSupported();
  button.hidden = !show;
  if (!show) {
    statusEl.hidden = true;
    return;
  }
  const enabled = areRideAlertsEnabled();
  button.setAttribute("aria-pressed", String(enabled));
  if (Notification.permission === "denied") {
    button.textContent = t("Ride alerts blocked", "Alertas bloqueadas");
    button.disabled = true;
    statusEl.textContent = t("Allow notifications in your browser settings to get on-the-way and arrival alerts.", "Permite las notificaciones en la configuración del navegador para recibir alertas cuando el conductor vaya en camino y llegue.");
    statusEl.hidden = false;
  } else if (enabled) {
    button.textContent = t("Ride alerts on", "Alertas de viaje activadas");
    button.disabled = false;
    statusEl.textContent = t("You’ll be notified when your driver is on the way and when they arrive.", "Recibirás notificaciones cuando tu conductor vaya en camino y cuando llegue.");
    statusEl.hidden = false;
  } else {
    button.textContent = t("Turn on ride alerts", "Activar alertas de viaje");
    button.disabled = false;
    statusEl.hidden = true;
  }
}

async function toggleRideAlerts() {
  if (!rideAlertsSupported()) return;
  if (areRideAlertsEnabled()) {
    setRideAlertsPreference(false);
    syncRideAlertsControl();
    syncDriverAlertsControl();
    return;
  }
  if (Notification.permission === "denied") {
    syncRideAlertsControl();
    syncDriverAlertsControl();
    return;
  }
  const permission = Notification.permission === "granted"
    ? "granted"
    : await Notification.requestPermission();
  setRideAlertsPreference(permission === "granted");
  syncRideAlertsControl();
  syncDriverAlertsControl();
}

function syncDriverAlertsControl() {
  const button = $("#driver-alerts-button");
  const statusEl = $("#driver-alerts-status");
  if (!button || !statusEl) return;
  const visible = signedInRole === "driver" && activePortalMode === "driver" && rideAlertsSupported();
  if (!visible) {
    button.hidden = true;
    statusEl.hidden = true;
    statusEl.textContent = "";
    return;
  }
  if (isIosNonStandalone()) {
    button.hidden = true;
    button.disabled = false;
    button.setAttribute("aria-pressed", "false");
    statusEl.textContent = t("On iPhone, tap Share → Add to Home Screen, then open Steadlane from your Home Screen to enable ride alerts.", "En iPhone, toca Compartir → Agregar a pantalla de inicio y luego abre Steadlane desde tu pantalla de inicio para activar las alertas de viaje.");
    statusEl.hidden = false;
    return;
  }
  button.hidden = false;
  if (Notification.permission === "denied") {
    button.disabled = true;
    button.setAttribute("aria-pressed", "false");
    button.textContent = t("Ride alerts blocked", "Alertas bloqueadas");
    statusEl.textContent = t("Allow notifications in your browser settings and reload the page to get new ride requests.", "Permite las notificaciones en la configuración del navegador y recarga la página para recibir solicitudes nuevas.");
    statusEl.hidden = false;
    return;
  }
  const enabled = areRideAlertsEnabled();
  button.disabled = false;
  button.setAttribute("aria-pressed", String(enabled));
  button.textContent = enabled
    ? t("New-ride alerts on", "Alertas activadas")
    : t("Turn on new-ride alerts", "Activar alertas");
  statusEl.hidden = true;
  statusEl.textContent = "";
}

async function toggleDriverAlerts() {
  if (!rideAlertsSupported()) return;
  if (areRideAlertsEnabled()) {
    setRideAlertsPreference(false);
    syncRequiredNotificationsGate();
    syncRideAlertsControl();
    return;
  }
  await requestRequiredNotifications();
}

function maybeNotifyRideStatus(bookingId, tracking) {
  const status = String(tracking?.status || "").toLowerCase();
  if (!bookingId || !["driver_en_route", "arrived"].includes(status)) return;
  const previous = rideAlertStatusByBooking.get(bookingId);
  rideAlertStatusByBooking.set(bookingId, status);
  if (previous === status || !areRideAlertsEnabled()) return;

  const title = status === "arrived" ? t("Your driver has arrived", "Tu conductor llegó") : t("Your driver is on the way", "Tu conductor va en camino");
  const etaMinutes = Number.isFinite(tracking?.etaSeconds) && tracking.etaSeconds > 0
    ? Math.ceil(tracking.etaSeconds / 60)
    : null;
  const body = status === "arrived"
    ? t("Meet your driver at the pickup point.", "Encuentra a tu conductor en el punto de recogida.")
    : etaMinutes
      ? t(`About ${etaMinutes} min to pickup.`, `Aproximadamente ${etaMinutes} min hasta la recogida.`)
      : t("Open Steadlane for the live map.", "Abre Steadlane para ver el mapa en vivo.");
  const options = {
    body,
    tag: `steadlane-ride-${bookingId}`,
    renotify: true,
    icon: "/assets/steadlane-icon.svg",
    badge: "/assets/steadlane-icon.svg",
    data: { url: "/#ride-tracking-section" },
  };
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.ready
      .then((registration) => registration.showNotification(title, options))
      .catch(() => {
        try {
          new Notification(title, { body, tag: options.tag, icon: options.icon });
        } catch {
          // Ignore notification errors.
        }
      });
    return;
  }
  try {
    new Notification(title, { body, tag: options.tag, icon: options.icon });
  } catch {
    // Ignore notification errors.
  }
}

function sendRideNotification(title, body, tag, url = "/#ride-tracking-section") {
  const options = {
    body,
    tag,
    renotify: true,
    icon: "/assets/steadlane-icon.svg",
    badge: "/assets/steadlane-icon.svg",
    data: { url },
  };
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.ready
      .then((registration) => registration.showNotification(title, options))
      .catch(() => {
        try {
          new Notification(title, { body, tag: options.tag, icon: options.icon });
        } catch {
          // Ignore notification errors.
        }
      });
    return;
  }
  try {
    new Notification(title, { body, tag: options.tag, icon: options.icon });
  } catch {
    // Ignore notification errors.
  }
}

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function isIosNonStandalone() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent || "";
  const isIos = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const standalone = window.navigator?.standalone === true || window.matchMedia?.("(display-mode: standalone)").matches === true;
  return isIos && !standalone;
}

async function ensureWebPushSubscription() {
  if (!webPushPublicKey || !bookingApi || !signedInRole) return false;
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return false;
  if (!rideAlertsSupported() || Notification.permission !== "granted") return false;
  if (webPushSyncPromise) return webPushSyncPromise;
  webPushSyncPromise = (async () => {
    try {
      const registration = await navigator.serviceWorker.ready;
      let subscription = await registration.pushManager.getSubscription();
      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(webPushPublicKey),
        });
      }
      const json = subscription.toJSON();
      if (json?.endpoint && json?.keys?.p256dh && json?.keys?.auth) {
        const signature = `${sessionUserId || ""}|${json.endpoint}|${json.keys.p256dh}|${json.keys.auth}`;
        if (signature === webPushSavedSignature) return true;
        await bookingApi.savePushSubscription({
          endpoint: json.endpoint,
          p256dh: json.keys.p256dh,
          auth: json.keys.auth,
          platform: "web_push",
        });
        webPushSavedSignature = signature;
        return true;
      }
    } catch {
      // Ignore push registration errors on unsupported devices.
    }
    return false;
  })().finally(() => {
    webPushSyncPromise = null;
  });
  return webPushSyncPromise;
}

function syncRequiredNotificationsGate() {
  syncDriverAlertsControl();
  const banner = $("#notifications-required-banner");
  const button = $("#notifications-required-button");
  const statusEl = $("#notifications-required-status");
  if (!banner || !button || !statusEl) return;
  if (!signedInRole) {
    // Guests cannot receive ride updates, so do not ask them for notification access.
    banner.hidden = true;
    button.hidden = false;
    button.disabled = false;
    button.textContent = t("Enable notifications", "Activar notificaciones");
    statusEl.hidden = true;
    statusEl.textContent = "";
    return;
  }
  if (isIosNonStandalone()) {
    banner.hidden = false;
    button.hidden = true;
    statusEl.textContent = t("On iPhone, tap Share → Add to Home Screen, then open Steadlane from your Home Screen to enable ride notifications.", "En iPhone, toca Compartir → Agregar a pantalla de inicio y luego abre Steadlane desde tu pantalla de inicio para activar las notificaciones de viaje.");
    statusEl.hidden = false;
    return;
  }
  button.hidden = false;
  if (!rideAlertsSupported() || Notification.permission === "granted") {
    banner.hidden = true;
    statusEl.hidden = true;
    if (rideAlertsSupported() && Notification.permission === "granted") {
      void ensureWebPushSubscription();
    }
    return;
  }
  banner.hidden = false;
  if (Notification.permission === "denied") {
    button.textContent = t("Notifications blocked", "Notificaciones bloqueadas");
    button.disabled = true;
    statusEl.textContent = t("Allow notifications in your browser settings and reload the page to continue.", "Permite las notificaciones en la configuración del navegador y recarga la página para continuar.");
    statusEl.hidden = false;
  } else {
    button.textContent = t("Enable notifications", "Activar notificaciones");
    button.disabled = false;
    statusEl.hidden = true;
  }
}

async function requestRequiredNotifications() {
  if (!rideAlertsSupported()) return true;
  if (Notification.permission === "granted") {
    setRideAlertsPreference(true);
    void ensureWebPushSubscription();
    syncRequiredNotificationsGate();
    syncRideAlertsControl();
    return true;
  }
  if (Notification.permission === "denied") {
    syncRequiredNotificationsGate();
    syncRideAlertsControl();
    return false;
  }
  const permission = await Notification.requestPermission();
  const granted = permission === "granted";
  setRideAlertsPreference(granted);
  if (granted) void ensureWebPushSubscription();
  syncRequiredNotificationsGate();
  syncRideAlertsControl();
  return granted;
}

function renderTrackingPickupFee(booking) {
  const box = $("#ride-tracking-pickup-fee");
  const copy = $("#ride-tracking-pickup-fee-copy");
  const button = $("#ride-tracking-pickup-fee-approve");
  if (!box || !copy || !button) return;
  const miles = Number(booking?.pickupDistanceMiles);
  if (!Number.isFinite(miles) || miles <= 0) {
    box.hidden = true;
    return;
  }
  const rate = Number.isFinite(Number(booking?.pickupRatePerMile)) ? Number(booking.pickupRatePerMile) : 0.25;
  const status = String(booking?.status || "").toLowerCase();
  const approved = Boolean(booking?.pickupFeeApprovedAt);
  const feeCents = status === "completed"
    ? Number(booking.pickupFeeCents || 0)
    : Math.min(100_000, Math.max(0, Math.round(miles * rate * 100)));
  const feeLabel = formatCurrency(feeCents / 100, booking.currency || "USD");
  const milesLabel = miles.toFixed(2);
  const rateLabel = formatCurrency(rate, booking.currency || "USD");
  box.hidden = false;
  if (status === "completed") {
    copy.textContent = t(`Pickup distance fee: ${feeLabel} (${milesLabel} mi at ${rateLabel}/mi).`, `Cargo por distancia de recogida: ${feeLabel} (${milesLabel} mi a ${rateLabel}/mi).`);
    button.hidden = true;
  } else if (approved) {
    copy.textContent = t(`Pickup distance fee approved: ${feeLabel} (${milesLabel} mi at ${rateLabel}/mi), added if the ride is completed.`, `Cargo por distancia de recogida aprobado: ${feeLabel} (${milesLabel} mi a ${rateLabel}/mi), se agrega si el viaje se completa.`);
    button.hidden = true;
  } else {
    copy.textContent = t(`Approve the ${feeLabel} pickup distance fee (${milesLabel} mi at ${rateLabel}/mi) before your ride begins. It is only added if the ride is completed.`, `Aprueba el cargo de distancia de recogida de ${feeLabel} (${milesLabel} mi a ${rateLabel}/mi) antes de que empiece tu viaje. Solo se agrega si el viaje se completa.`);
    button.hidden = !["assigned", "driver_en_route", "arrived"].includes(status);
    button.disabled = !navigator.onLine;
    button.dataset.bookingId = booking.id;
    button.textContent = t(`Approve pickup fee (${feeLabel})`, `Aprobar cargo de recogida (${feeLabel})`);
  }
}

function maybeNotifyPickupFee(booking) {
  const miles = Number(booking?.pickupDistanceMiles);
  const status = String(booking?.status || "").toLowerCase();
  if (!booking?.id || !Number.isFinite(miles) || miles <= 0 || booking.pickupFeeApprovedAt) return;
  if (!["assigned", "driver_en_route", "arrived"].includes(status)) return;
  const key = `${miles.toFixed(2)}:${booking.pickupRatePerMile ?? 0.25}`;
  if (rideAlertPickupFeeByBooking.get(booking.id) === key) return;
  rideAlertPickupFeeByBooking.set(booking.id, key);
  if (!areRideAlertsEnabled()) return;
  const rate = Number.isFinite(Number(booking?.pickupRatePerMile)) ? Number(booking.pickupRatePerMile) : 0.25;
  const feeCents = Math.min(100_000, Math.max(0, Math.round(miles * rate * 100)));
  const feeLabel = formatCurrency(feeCents / 100, booking.currency || "USD");
  const rateLabel = formatCurrency(rate, booking.currency || "USD");
  sendRideNotification(
    t("Pickup distance fee approval needed", "Se necesita aprobar el cargo por distancia de recogida"),
    t(`Approve the ${feeLabel} (${miles.toFixed(2)} mi at ${rateLabel}/mi) pickup distance fee before your ride starts.`, `Aprueba el cargo de distancia de recogida de ${feeLabel} (${miles.toFixed(2)} mi a ${rateLabel}/mi) antes de que empiece tu viaje.`),
    `steadlane-pickup-fee-${booking.id}`,
  );
}

async function approveTrackingPickupFee(button) {
  const bookingId = button?.dataset.bookingId;
  if (!bookingId || !bookingApi || button.disabled || !navigator.onLine) return;
  button.disabled = true;
  try {
    const result = await bookingApi.approvePickupFee({ bookingId });
    if (result?.booking) {
      historyBookings.set(bookingId, { ...historyBookings.get(bookingId), ...result.booking });
      renderTrackingPickupFee(historyBookings.get(bookingId));
    }
    await loadSelectedRideTracking({ quiet: true });
    await loadHistory({ quiet: true });
  } catch (error) {
    text("#ride-tracking-pickup-fee-copy", errorMessage(error, t("Could not approve the pickup fee. Refresh and try again.", "No se pudo aprobar el cargo de recogida. Actualiza e inténtalo de nuevo.")));
    button.disabled = false;
  }
}

async function loadSelectedRideTracking({ quiet = false } = {}) {
  const bookingId = selectedTrackingBookingId;
  const booking = historyBookings.get(bookingId);
  if (!bookingId || !booking || !isCustomerMode() || !driverTrackingEnabled || !bookingApi) return;
  if (trackingBookingInFlight === bookingId) return;
  const sequence = ++trackingRequestSequence;
  const hasCached = cachedTrackingByBooking.has(bookingId);
  trackingBookingInFlight = bookingId;
  if (!quiet && !hasCached) {
    setTrackingState("loading");
    hidden("#ride-tracking-content", true);
    hidden("#ride-activity-loading", false);
    hidden("#ride-activity-empty", true);
    hidden("#ride-activity-error", true);
    $("#ride-activity-list").hidden = true;
  }
  try {
    const result = await bookingApi.getBookingTracking({ bookingId });
    if (sequence !== trackingRequestSequence || selectedTrackingBookingId !== bookingId) return;
    const tracking = result?.tracking;
    if (!tracking || tracking.bookingId !== bookingId) throw new Error(t("The ride status response did not match the selected ride.", "La respuesta del estado del viaje no coincidió con el viaje seleccionado."));
    cachedTrackingByBooking.set(bookingId, { tracking, fetchedAt: Date.now() });
    setTrackingState("");
    renderRideTracking(tracking, booking);
    void loadPassengerRideSafety(bookingId, { force: !quiet });
    maybeNotifyRideStatus(bookingId, tracking);
  } catch (error) {
    if (sequence !== trackingRequestSequence || selectedTrackingBookingId !== bookingId) return;
    const cached = cachedTrackingByBooking.get(bookingId);
    if (cached) {
      renderRideTracking(cached.tracking, booking);
      setTrackingState("stale");
      const lastUpdatedValue = cached.tracking.location?.recordedAt || cached.tracking.etaUpdatedAt || "";
      const lastUpdated = $("#ride-tracking-last-updated");
      const date = new Date(lastUpdatedValue);
      lastUpdated.dateTime = Number.isFinite(date.getTime()) ? date.toISOString() : "";
      lastUpdated.textContent = Number.isFinite(date.getTime())
        ? new Intl.DateTimeFormat(appLocale(), { hour: "numeric", minute: "2-digit" }).format(date)
        : t("a previous update", "una actualización anterior");
    } else {
      setTrackingState("error", errorMessage(error, t("We couldn’t load your ride status. Try again.", "No pudimos cargar el estado de tu viaje. Inténtalo de nuevo.")));
      hidden("#ride-activity-loading", true);
      hidden("#ride-activity-empty", true);
      hidden("#ride-activity-error", false);
      text("#ride-activity-error", errorMessage(error, t("We couldn’t load ride activity. Try again.", "No pudimos cargar la actividad del viaje. Inténtalo de nuevo.")));
    }
  } finally {
    if (trackingBookingInFlight === bookingId) {
      trackingBookingInFlight = null;
    }
  }
}

function syncSupportRideOptions(bookings) {
  const select = $("#support-ride");
  if (!select) return;
  const previous = select.value;
  select.replaceChildren(new Option(t("All account messages", "Todos los mensajes de la cuenta"), ""));
  for (const booking of bookings) {
    const date = new Date(booking.pickupAt || "");
    const time = Number.isFinite(date.getTime()) ? formatPickupTime(date) : t("Time unavailable", "Hora no disponible");
    select.add(new Option(`${booking.pickupLabel || t("Pickup", "Recogida")} → ${booking.destinationLabel || t("Destination", "Destino")} · ${time}`, booking.id));
  }
  select.value = bookings.some((booking) => booking.id === previous) ? previous : "";
}

function supportStatusLabel(status) {
  const labels = {
    new: t("Received", "Recibido"),
    in_review: t("Under review", "En revisión"),
    resolved: t("Resolved", "Resuelto"),
  };
  return labels[String(status || "").toLowerCase()] || t("Status unavailable", "Estado no disponible");
}

function renderSupportHistoryTickets(tickets, bookingId) {
  const list = $("#support-history-list");
  const template = $("#support-history-item-template");
  list.replaceChildren();
  for (const ticket of tickets) {
    if (!ticket || typeof ticket !== "object") continue;
    const fragment = template.content.cloneNode(true);
    const row = fragment.querySelector("li");
    row.dataset.bookingId = ticket.bookingId || "";
    const category = String(ticket.category || "other");
    const label = { safety: t("Safety", "Seguridad"), ride: t("Ride", "Viaje"), payment: t("Payment", "Pago"), account: t("Account", "Cuenta"), other: t("Other", "Otro") }[category] || t("Support", "Soporte");
    const message = typeof ticket.message === "string" ? ticket.message.trim() : "";
    fragment.querySelector("[data-support-history-subject]").textContent = message
      ? `${label}: ${message.slice(0, 160)}${message.length > 160 ? "…" : ""}`
      : t(`${label} support request`, `Solicitud de soporte: ${label}`);
    fragment.querySelector("[data-support-history-status]").textContent = supportStatusLabel(ticket.status);
    const time = fragment.querySelector("[data-support-history-time]");
    const date = new Date(ticket.createdAt);
    time.dateTime = Number.isFinite(date.getTime()) ? date.toISOString() : "";
    time.textContent = Number.isFinite(date.getTime())
      ? new Intl.DateTimeFormat(appLocale(), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date)
      : t("Time unavailable", "Hora no disponible");
    list.append(fragment);
  }
  const hasTickets = list.childElementCount > 0;
  list.hidden = !hasTickets;
  hidden("#support-history-empty", hasTickets);
  if (!hasTickets) text("#support-history-empty", t("No support messages for this selection.", "No hay mensajes de soporte para esta selección."));
  hidden("#support-history-selection-prompt", false);
  text("#support-history-selection-prompt", bookingId
    ? t("Support messages for this ride.", "Mensajes de soporte de este viaje.")
    : t("Support messages for your account and all rides.", "Mensajes de soporte de tu cuenta y todos los viajes."));
  hidden("#support-history-loading", true);
  hidden("#support-history-error", true);
  return hasTickets;
}

async function loadSupportHistory({ quiet = false } = {}) {
  if (!isCustomerMode()) return;
  const bookingId = $("#support-ride").value || null;
  const cacheKey = bookingId || "account";
  const sequence = ++supportRequestSequence;
  if (!supportTicketsEnabled) {
    hidden("#support-history-loading", true);
    hidden("#support-history-empty", true);
    hidden("#support-history-error", true);
    hidden("#support-history-stale", true);
    hidden("#support-history-list", true);
    hidden("#support-history-retry-button", true);
    hidden("#support-history-selection-prompt", true);
    hidden("#support-disabled", true);
    syncSupportContactFallback();
    return;
  }
  if (!bookingApi || !navigator.onLine) {
    const cached = cachedSupportBySelection.get(cacheKey);
    hidden("#support-disabled", true);
    hidden("#support-history-loading", true);
    hidden("#support-history-retry-button", false);
    if (cached) {
      renderSupportHistoryTickets(cached.tickets, bookingId);
      hidden("#support-history-stale", false);
      const time = $("#support-history-last-updated");
      const date = new Date(cached.fetchedAt);
      time.dateTime = date.toISOString();
      time.textContent = new Intl.DateTimeFormat(appLocale(), { hour: "numeric", minute: "2-digit" }).format(date);
      hidden("#support-history-error", true);
    } else {
      $("#support-history-list").replaceChildren();
      hidden("#support-history-list", true);
      hidden("#support-history-empty", true);
      hidden("#support-history-stale", true);
      hidden("#support-history-error", false);
      text("#support-history-error", !navigator.onLine
        ? t("Connect to the internet to load support activity.", "Conéctate a internet para cargar la actividad de soporte.")
        : t("Support activity is not configured yet.", "La actividad de soporte aún no está configurada."));
    }
    hidden("#support-history-selection-prompt", false);
    text("#support-history-selection-prompt", bookingId
      ? t("Support messages for this ride.", "Mensajes de soporte de este viaje.")
      : t("Support messages for your account and all rides.", "Mensajes de soporte de tu cuenta y todos los viajes."));
    hidden("#support-history-retry-button", navigator.onLine && !bookingApi);
    return;
  }
  const hasCached = cachedSupportBySelection.has(cacheKey);
  hidden("#support-disabled", true);
  hidden("#support-history-retry-button", true);
  hidden("#support-history-selection-prompt", true);
  if (hasCached) {
    const cached = cachedSupportBySelection.get(cacheKey);
    renderSupportHistoryTickets(cached.tickets, bookingId);
    const time = $("#support-history-last-updated");
    const date = new Date(cached.fetchedAt);
    time.dateTime = date.toISOString();
    time.textContent = new Intl.DateTimeFormat(appLocale(), { hour: "numeric", minute: "2-digit" }).format(date);
    hidden("#support-history-stale", !quiet);
  } else if (!quiet) {
    hidden("#support-history-loading", false);
    hidden("#support-history-empty", true);
    hidden("#support-history-error", true);
    $("#support-history-list").hidden = true;
  }
  try {
    const result = await bookingApi.listSupportTickets({ bookingId: bookingId || undefined });
    if (sequence !== supportRequestSequence || cacheKey !== (($("#support-ride").value || null) || "account")) return;
    const tickets = Array.isArray(result?.tickets) ? result.tickets : Array.isArray(result) ? result : null;
    if (!tickets) throw new Error(t("The service returned an invalid support history.", "El servicio devolvió un historial de soporte no válido."));
    cachedSupportBySelection.set(cacheKey, { tickets, fetchedAt: Date.now() });
    renderSupportHistoryTickets(tickets, bookingId);
    hidden("#support-history-error", true);
    hidden("#support-history-stale", true);
    hidden("#support-history-retry-button", true);
  } catch (error) {
    if (sequence !== supportRequestSequence) return;
    const cached = cachedSupportBySelection.get(cacheKey);
    if (cached) {
      renderSupportHistoryTickets(cached.tickets, bookingId);
      hidden("#support-history-stale", false);
      const time = $("#support-history-last-updated");
      const date = new Date(cached.fetchedAt);
      time.dateTime = date.toISOString();
      time.textContent = new Intl.DateTimeFormat(appLocale(), { hour: "numeric", minute: "2-digit" }).format(date);
    } else {
      hidden("#support-history-error", false);
      text("#support-history-error", errorMessage(error, t("We couldn’t load support activity. Try again.", "No pudimos cargar la actividad de soporte. Inténtalo de nuevo.")));
    }
    hidden("#support-history-retry-button", false);
  } finally {
    if (sequence === supportRequestSequence) {
      hidden("#support-history-loading", true);
    }
  }
}

async function submitSupportRequest() {
  const form = $("#support-form");
  if (!form || !isCustomerMode() || !bookingApi || !supportAssistantOpen() || isSubmittingSupport || !navigator.onLine) return;
  const messageInput = $("#support-message");
  const category = $("#support-category").value;
  const message = messageInput.value.trim();
  if (!message) {
    messageInput.setCustomValidity(t("Enter a support message.", "Escribe un mensaje de soporte."));
    form.reportValidity();
    return;
  }
  messageInput.setCustomValidity("");
  if (!form.reportValidity()) return;
  const routedMessage = category === "safety" ? t(`Safety concern: ${message}`, `Motivo de seguridad: ${message}`) : message;
  if (routedMessage.length > 2000) {
    setFormError($("#support-submit-error"), t("Keep your message to 2,000 characters or fewer, including the safety label.", "Usa un mensaje de 2,000 caracteres o menos, incluida la etiqueta de seguridad."));
    return;
  }
  isSubmittingSupport = true;
  const button = $("#support-submit-button");
  button.disabled = true;
  hidden("#support-submit-error", true);
  hidden("#support-submit-status", true);
  hidden("#support-submit-loading", false);
  try {
    const assistantInput = $("#support-assistant-message");
    assistantInput.value = routedMessage;
    const result = await submitSupportAssistantMessage({ preventDefault() {} });
    if (!result?.conversationId) {
      const assistantError = $("#support-assistant-submit-error").textContent;
      throw new Error(assistantError || t("The support message was not confirmed.", "No se confirmó el mensaje de soporte."));
    }
    const selectedRide = $("#support-ride").value;
    form.reset();
    $("#support-ride").value = selectedRide;
    cachedSupportBySelection.delete(selectedRide || "account");
    hidden("#support-submit-status", false);
    text("#support-submit-status", supportAlertStatusMessage(result.alertDeliveryStatus));
    await loadSupportHistory({ quiet: true });
  } catch (error) {
    setFormError($("#support-submit-error"), errorMessage(error, t("We couldn’t send your support request. Try again.", "No pudimos enviar tu solicitud de soporte. Inténtalo de nuevo.")));
  } finally {
    hidden("#support-submit-loading", true);
    isSubmittingSupport = false;
    button.disabled = !navigator.onLine || !supportTicketsEnabled;
  }
}

function supportAssistantOpen() {
  return supportTicketsEnabled && supportAssistantEnabled && isCustomerMode();
}

function syncSupportContactFallback() {
  const showFallback = isCustomerMode() && !supportTicketsEnabled;
  hidden("#support-contact-fallback", !showFallback);
  const intro = $("#support-intro-copy");
  if (intro) intro.textContent = showFallback ? SUPPORT_CLOSED_INTRO_COPY : SUPPORT_INTRO_COPY;
  for (const selector of [".support-assistant", "#support-history-section", ".support-form-section"]) {
    const section = document.querySelector(selector);
    if (section) section.hidden = showFallback;
  }
  if (showFallback) {
    hidden("#support-assistant-form", true);
    hidden("#support-assistant-new", true);
    hidden("#support-history-loading", true);
    hidden("#support-history-error", true);
  }
}

function setSupportAssistantGateState() {
  const open = supportAssistantOpen();
  syncSupportContactFallback();
  hidden("#support-assistant-disabled", open);
  hidden("#support-assistant-form", !open || supportConversationStatus === "resolved");
  hidden("#support-assistant-new", !open || supportConversationStatus !== "resolved");
  const legacySupportSection = document.querySelector(".support-form-section");
  if (legacySupportSection) legacySupportSection.hidden = !open;
  const message = $("#support-assistant-message").value.trim();
  const canRetryAlert = pendingSupportAssistantMessage?.message === message &&
    ["pending", "not_configured", "failed", "unknown"].includes(pendingSupportAssistantDeliveryStatus);
  $("#support-assistant-send").textContent = canRetryAlert ? t("Retry owner alert", "Reintentar alerta al propietario") : t("Send message", "Enviar mensaje");
  $("#support-assistant-send").disabled = !open || !navigator.onLine || isSubmittingAssistantMessage;
}

function supportAlertStatusMessage(status) {
  const messages = {
    accepted: t("Your message was saved. Resend accepted the owner alert email for sending; delivery is not confirmed.", "Tu mensaje se guardó. Resend aceptó el correo de alerta al propietario para enviarlo; la entrega no está confirmada."),
    already_accepted: t("Your message was saved. Resend had already accepted the owner alert email for sending; delivery is not confirmed.", "Tu mensaje se guardó. Resend ya había aceptado el correo de alerta al propietario para enviarlo; la entrega no está confirmada."),
    pending: t("Your message was saved. Its owner alert is queued for sending; email acceptance is not confirmed yet. Retry the same message to check again.", "Tu mensaje se guardó. Su alerta al propietario está en cola para enviarse; la aceptación del correo aún no se confirma. Reintenta el mismo mensaje para revisar de nuevo."),
    not_configured: t("Your message was saved, but owner alert email is not configured. You can retry the same message later; do not assume the owner has seen it.", "Tu mensaje se guardó, pero el correo de alerta al propietario no está configurado. Puedes reintentar el mismo mensaje más tarde; no supongas que el propietario lo vio."),
    failed: t("Your message was saved, but email acceptance could not be confirmed. Retry the same message; do not assume the owner has seen it.", "Tu mensaje se guardó, pero no se pudo confirmar la aceptación del correo. Reintenta el mismo mensaje; no supongas que el propietario lo vio."),
    unknown: t("Your message was saved, but email acceptance could not be confirmed. Retry the same message; do not assume the owner has seen it.", "Tu mensaje se guardó, pero no se pudo confirmar la aceptación del correo. Reintenta el mismo mensaje; no supongas que el propietario lo vio."),
    not_required: t("Your message was saved. No owner alert was needed for this reply.", "Tu mensaje se guardó. No se necesitó alerta al propietario para esta respuesta."),
  };
  return messages[status] || t("Your message was saved, but owner email acceptance could not be confirmed.", "Tu mensaje se guardó, pero no se pudo confirmar la aceptación del correo al propietario.");
}

function renderSupportAssistantMessages(messages = supportConversationMessages) {
  const list = $("#support-assistant-messages");
  list.replaceChildren();
  for (const message of messages) {
    if (
      !message || !["user", "assistant", "owner"].includes(message.sender) ||
      typeof message.message !== "string" || !message.message.trim()
    ) continue;
    const item = document.createElement("li");
    item.className = "support-assistant__message support-assistant__message--" + message.sender;
    const sender = document.createElement("strong");
    sender.textContent = message.sender === "user" ? t("You", "Tú") : message.sender === "owner" ? t("Steadlane owner", "Propietario de Steadlane") : "Steadlane";
    const content = document.createElement("p");
    content.textContent = message.message;
    item.append(sender, content);
    if (typeof message.createdAt === "string" && Number.isFinite(Date.parse(message.createdAt))) {
      const time = document.createElement("time");
      time.dateTime = new Date(message.createdAt).toISOString();
      time.textContent = new Intl.DateTimeFormat(appLocale(), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
        .format(new Date(message.createdAt));
      item.append(time);
    }
    list.append(item);
  }
  list.hidden = list.childElementCount === 0;
  if (!list.hidden) list.lastElementChild?.scrollIntoView({ block: "nearest" });
}

function saveSupportConversationId(conversationId) {
  if (!isUuidValue(conversationId)) return false;
  supportConversationId = conversationId;
  const key = supportConversationStorageKey();
  if (key) {
    try {
      sessionStorage.setItem(key, conversationId);
    } catch {
      // Conversation stays usable for this page session if storage is unavailable.
    }
  }
  return true;
}

function readSupportConversationId() {
  if (supportConversationId || !sessionUserId) return supportConversationId;
  const key = supportConversationStorageKey();
  if (!key) return null;
  try {
    const stored = sessionStorage.getItem(key);
    return isUuidValue(stored) ? (supportConversationId = stored) : null;
  } catch {
    return null;
  }
}

async function loadSupportAssistantConversation({ quiet = false } = {}) {
  if (!supportAssistantOpen()) {
    setSupportAssistantGateState();
    hidden("#support-assistant-loading", true);
    return;
  }
  setSupportAssistantGateState();
  hidden("#support-assistant-error", true);
  hidden("#support-assistant-retry", true);
  const conversationId = readSupportConversationId();
  if (!conversationId) {
    supportConversationMessages = [];
    supportConversationStatus = "open";
    renderSupportAssistantMessages();
    setSupportAssistantGateState();
    hidden("#support-assistant-loading", true);
    return;
  }
  if (!bookingApi || !navigator.onLine || isLoadingAssistantConversation) {
    if (!navigator.onLine && !quiet) {
      hidden("#support-assistant-error", false);
      text("#support-assistant-error", t("Connect to the internet to load your support conversation.", "Conéctate a internet para cargar tu conversación de soporte."));
      hidden("#support-assistant-retry", false);
    }
    return;
  }
  const sequence = ++supportConversationRequestSequence;
  isLoadingAssistantConversation = true;
  hidden("#support-assistant-loading", false);
  try {
    const result = await bookingApi.getSupportConversation({ conversationId });
    if (sequence !== supportConversationRequestSequence || !isCustomerMode()) return;
    const conversation = result?.conversation;
    if (!conversation || conversation.id !== conversationId || !Array.isArray(conversation.messages)) {
      throw new Error(t("The support conversation returned incomplete details.", "La conversación de soporte devolvió datos incompletos."));
    }
    supportConversationStatus = ["open", "escalated", "resolved"].includes(conversation.status)
      ? conversation.status
      : "open";
    supportConversationMessages = conversation.messages;
    renderSupportAssistantMessages();
    const requiresHumanReview = conversation.escalated === true || supportConversationStatus === "escalated";
    hidden("#support-assistant-escalation", !requiresHumanReview);
    if (requiresHumanReview) {
      text("#support-assistant-escalation", t("This conversation is waiting for human review. Email acceptance is not shown in this history.", "Esta conversación espera revisión humana. La aceptación del correo no se muestra en este historial."));
    }
    setSupportAssistantGateState();
  } catch (error) {
    if (sequence !== supportConversationRequestSequence) return;
    hidden("#support-assistant-error", false);
    text("#support-assistant-error", errorMessage(error, t("We couldn’t load your support conversation. Try again.", "No pudimos cargar tu conversación de soporte. Inténtalo de nuevo.")));
    hidden("#support-assistant-retry", false);
  } finally {
    if (sequence === supportConversationRequestSequence) {
      isLoadingAssistantConversation = false;
      hidden("#support-assistant-loading", true);
    }
  }
}

async function submitSupportAssistantMessage(event) {
  event?.preventDefault?.();
  const form = $("#support-assistant-form");
  const input = $("#support-assistant-message");
  const message = input.value.trim();
  if (
    !supportAssistantOpen() || !bookingApi || !navigator.onLine ||
    isSubmittingAssistantMessage
  ) return;
  if (!message || message.length > 2000 || !form.reportValidity()) {
    if (!message) {
      input.setCustomValidity(t("Enter a support message.", "Escribe un mensaje de soporte."));
      form.reportValidity();
    }
    return;
  }
  input.setCustomValidity("");
  isSubmittingAssistantMessage = true;
  setSupportAssistantGateState();
  hidden("#support-assistant-submit-error", true);
  hidden("#support-assistant-submit-status", false);
  text("#support-assistant-submit-status", t("Sending your private support message…", "Enviando tu mensaje privado de soporte…"));
  const submit = $("#support-assistant-send");
  submit.disabled = true;
  if (!pendingSupportAssistantMessage || pendingSupportAssistantMessage.message !== message) {
    pendingSupportAssistantMessage = { id: createIdempotencyKey(), message };
  }
  const messageId = pendingSupportAssistantMessage.id;
  const bookingId = $("#support-ride").value || undefined;
  try {
    const result = await bookingApi.askSupportAssistant({
      conversationId: readSupportConversationId() || undefined,
      bookingId,
      message,
      messageId,
    });
    if (!isUuidValue(result?.conversationId)) {
      throw new Error(t("The support message was not confirmed. Try again.", "No se confirmó el mensaje de soporte. Inténtalo de nuevo."));
    }
    saveSupportConversationId(result.conversationId);
    const now = new Date().toISOString();
    supportConversationMessages.push({ id: messageId, sender: "user", message, createdAt: now });
    const assistantReply = typeof result.reply === "string"
      ? result.reply
      : typeof result.reply?.message === "string"
        ? result.reply.message
        : typeof result.reply?.content === "string"
          ? result.reply.content
          : "";
    if (assistantReply) {
      supportConversationMessages.push({
        id: typeof result.reply?.id === "string" ? result.reply.id : createIdempotencyKey(),
        sender: "assistant",
        message: assistantReply,
        createdAt: typeof result.reply?.createdAt === "string" ? result.reply.createdAt : now,
      });
    }
    if (result.escalated === true) supportConversationStatus = "escalated";
    if (result.emergency === true) {
      hidden("#support-assistant-escalation", false);
      text("#support-assistant-escalation", t("This may involve immediate danger. Call 911 now. Support messages are not an emergency service.", "Esto puede implicar peligro inmediato. Llama al 911 ahora. Los mensajes de soporte no son un servicio de emergencias."));
    } else {
      hidden("#support-assistant-escalation", result.escalated !== true);
      if (result.escalated === true) {
        text("#support-assistant-escalation", t("This conversation is waiting for human review. Check the message status below for owner email acceptance.", "Esta conversación espera revisión humana. Revisa el estado del mensaje abajo para ver si se aceptó el correo al propietario."));
      }
    }
    renderSupportAssistantMessages();
    pendingSupportAssistantDeliveryStatus = result.alertDeliveryStatus;
    const retryableAlert = ["pending", "not_configured", "failed", "unknown"].includes(result.alertDeliveryStatus);
    if (!retryableAlert) {
      input.value = "";
      pendingSupportAssistantMessage = null;
      pendingSupportAssistantDeliveryStatus = null;
    }
    hidden("#support-assistant-submit-status", false);
    text("#support-assistant-submit-status", supportAlertStatusMessage(result.alertDeliveryStatus));
    hidden("#support-assistant-error", true);
    await loadSupportAssistantConversation({ quiet: true });
    return result;
  } catch (error) {
    hidden("#support-assistant-submit-error", false);
    text("#support-assistant-submit-error", errorMessage(error, t("We couldn’t send your message. Try again.", "No pudimos enviar tu mensaje. Inténtalo de nuevo.")));
    hidden("#support-assistant-submit-status", true);
    return null;
  } finally {
    isSubmittingAssistantMessage = false;
    setSupportAssistantGateState();
  }
}

function startNewSupportAssistantConversation() {
  if (!supportAssistantOpen()) return;
  clearSupportAssistantState({ clearStored: true });
  setSupportAssistantGateState();
  inputFocus("#support-assistant-message");
}

function inputFocus(selector) {
  $(selector)?.focus();
}

function supportMessageLabel(status) {
  return status === "resolved" ? t("Resolved", "Resuelto") : status === "escalated" ? t("Escalated", "Escalado") : t("Open", "Abierto");
}

function renderOwnerSupportMessages(messages) {
  const list = $("#owner-support-dialog-messages");
  list.replaceChildren();
  for (const message of messages) {
    if (
      !message || !["user", "assistant", "owner"].includes(message.sender) ||
      typeof message.message !== "string" || !message.message.trim()
    ) continue;
    const item = document.createElement("li");
    item.className = "support-assistant__message support-assistant__message--" + message.sender;
    const sender = document.createElement("strong");
    sender.textContent = message.sender === "user" ? t("Rider", "Pasajero") : message.sender === "owner" ? t("Steadlane owner", "Propietario de Steadlane") : "Steadlane";
    const content = document.createElement("p");
    content.textContent = message.message;
    item.append(sender, content);
    const date = new Date(message.createdAt || "");
    if (Number.isFinite(date.getTime())) {
      const time = document.createElement("time");
      time.dateTime = date.toISOString();
      time.textContent = new Intl.DateTimeFormat(appLocale(), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
      item.append(time);
    }
    list.append(item);
  }
  list.hidden = list.childElementCount === 0;
  if (!list.hidden) list.lastElementChild?.scrollIntoView({ block: "nearest" });
}

function renderOwnerSupportQueue(conversations, { append = false } = {}) {
  const list = $("#owner-support-list");
  const template = $("#owner-support-row-template");
  if (!append) list.replaceChildren();
  const knownIds = new Set([...list.children].map((row) => row.dataset.conversationId));
  for (const conversation of conversations) {
    if (
      !conversation || !isUuidValue(conversation.id) ||
      typeof conversation.createdAt !== "string" || !Number.isFinite(Date.parse(conversation.createdAt)) ||
      knownIds.has(conversation.id)
    ) continue;
    const fragment = template.content.cloneNode(true);
    const row = fragment.querySelector("li");
    row.dataset.conversationId = conversation.id;
    fragment.querySelector("[data-owner-support-name]").textContent = conversation.user?.fullName || t("Rider", "Pasajero");
    fragment.querySelector("[data-owner-support-email]").textContent = conversation.user?.email || t("Email unavailable", "Correo no disponible");
    fragment.querySelector("[data-owner-support-state]").textContent =
      conversation.status === "escalated" ? t("Escalated for owner review", "Escalado para revisión del propietario") : t("Open", "Abierto");
    const updated = new Date(conversation.lastActivityAt || conversation.updatedAt || conversation.createdAt);
    const time = fragment.querySelector("[data-owner-support-updated]");
    time.textContent = t("Last message ", "Último mensaje ") + (Number.isFinite(updated.getTime())
      ? new Intl.DateTimeFormat(appLocale(), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(updated)
      : t("time unavailable", "hora no disponible"));
    const openButton = fragment.querySelector("[data-owner-support-open]");
    openButton.dataset.conversationId = conversation.id;
    list.append(fragment);
    knownIds.add(conversation.id);
  }
  const hasRows = list.childElementCount > 0;
  list.hidden = !hasRows;
  hidden("#owner-support-empty", hasRows);
  hidden("#owner-support-load-more", !ownerSupportNextCursor);
}

async function loadOwnerSupportQueue({ append = false } = {}) {
  if (!pricingAdmin || !supportTicketsEnabled || isLoadingOwnerSupport) return;
  if (!bookingApi || !navigator.onLine) {
    hidden("#owner-support-loading", true);
    hidden("#owner-support-empty", true);
    hidden("#owner-support-error", false);
    text("#owner-support-error", !navigator.onLine
      ? t("Connect to the internet to load support conversations.", "Conéctate a internet para cargar las conversaciones de soporte.")
      : t("The support service is unavailable. Try again later.", "El servicio de soporte no está disponible. Inténtalo más tarde."));
    return;
  }
  const sequence = ++ownerSupportRequestSequence;
  isLoadingOwnerSupport = true;
  $("#owner-support-list").setAttribute("aria-busy", "true");
  hidden("#owner-support-error", true);
  hidden("#owner-support-empty", true);
  hidden("#owner-support-load-more", true);
  if (!append) hidden("#owner-support-loading", false);
  try {
    const result = await bookingApi.listAdminSupportConversations({
      status: "all",
      before: append ? ownerSupportNextCursor : null,
    });
    if (sequence !== ownerSupportRequestSequence || !pricingAdmin) return;
    const conversations = Array.isArray(result?.conversations) ? result.conversations : null;
    if (!conversations) throw new Error(t("The support queue returned an invalid response.", "La cola de soporte devolvió una respuesta no válida."));
    ownerSupportNextCursor = result.nextCursor || null;
    const unresolved = conversations.filter((conversation) => conversation.status !== "resolved");
    ownerSupportConversations = append ? [...ownerSupportConversations, ...unresolved] : unresolved;
    renderOwnerSupportQueue(unresolved, { append });
    hidden("#owner-support-empty", ownerSupportConversations.length > 0);
    hidden("#owner-support-load-more", !ownerSupportNextCursor);
  } catch (error) {
    if (sequence !== ownerSupportRequestSequence) return;
    hidden("#owner-support-error", false);
    text("#owner-support-error", errorMessage(error, t("We couldn’t load the support queue. Try again.", "No pudimos cargar la cola de soporte. Inténtalo de nuevo.")));
    hidden("#owner-support-load-more", append ? !ownerSupportNextCursor : true);
  } finally {
    if (sequence === ownerSupportRequestSequence) {
      isLoadingOwnerSupport = false;
      $("#owner-support-list").setAttribute("aria-busy", "false");
      hidden("#owner-support-loading", true);
    }
  }
}

async function loadOwnerSupportConversation(conversationId) {
  if (!pricingAdmin || !supportTicketsEnabled || !isUuidValue(conversationId)) return;
  activeOwnerSupportConversationId = conversationId;
  if (!bookingApi || !navigator.onLine) {
    hidden("#owner-support-dialog-loading", true);
    hidden("#owner-support-dialog-error", false);
    text("#owner-support-dialog-error", !navigator.onLine
      ? t("Connect to the internet to load this support conversation.", "Conéctate a internet para cargar esta conversación de soporte.")
      : t("The support service is unavailable. Try again later.", "El servicio de soporte no está disponible. Inténtalo más tarde."));
    hidden("#owner-support-dialog-retry", false);
    if (!$("#owner-support-dialog").open) $("#owner-support-dialog").showModal();
    return;
  }
  const sequence = ++ownerSupportConversationSequence;
  isLoadingOwnerSupportConversation = true;
  hidden("#owner-support-dialog-error", true);
  hidden("#owner-support-dialog-retry", true);
  hidden("#owner-support-dialog-status", true);
  hidden("#owner-support-dialog-loading", false);
  hidden("#owner-support-dialog-messages", true);
  hidden("#owner-support-reply-form", true);
  if (!$("#owner-support-dialog").open) $("#owner-support-dialog").showModal();
  try {
    const result = await bookingApi.getAdminSupportConversation({ conversationId });
    if (sequence !== ownerSupportConversationSequence || activeOwnerSupportConversationId !== conversationId || !pricingAdmin) return;
    const conversation = result?.conversation;
    if (!conversation || conversation.id !== conversationId || !Array.isArray(conversation.messages)) {
      throw new Error(t("The support conversation returned incomplete details.", "La conversación de soporte devolvió datos incompletos."));
    }
    const user = conversation.user || {};
    text("#owner-support-dialog-user", [user.fullName, user.email].filter(Boolean).join(" · ") || t("Rider details unavailable", "Datos del pasajero no disponibles"));
    renderOwnerSupportMessages(conversation.messages);
    hidden("#owner-support-dialog-error", true);
    hidden("#owner-support-dialog-retry", true);
    const resolved = conversation.status === "resolved";
    $("#owner-support-reply-form").hidden = resolved;
    $("#owner-support-resolve").hidden = resolved;
    if (resolved) {
      hidden("#owner-support-dialog-status", false);
      text("#owner-support-dialog-status", t("This conversation is resolved.", "Esta conversación está resuelta."));
    }
  } catch (error) {
    if (sequence !== ownerSupportConversationSequence || activeOwnerSupportConversationId !== conversationId) return;
    hidden("#owner-support-dialog-error", false);
    text("#owner-support-dialog-error", errorMessage(error, t("We couldn’t load this support conversation.", "No pudimos cargar esta conversación de soporte.")));
    hidden("#owner-support-dialog-retry", false);
  } finally {
    if (sequence === ownerSupportConversationSequence) {
      isLoadingOwnerSupportConversation = false;
      hidden("#owner-support-dialog-loading", true);
    }
  }
}

async function replyToOwnerSupportConversation(event) {
  event.preventDefault();
  const conversationId = activeOwnerSupportConversationId;
  const message = $("#owner-support-reply").value.trim();
  const form = $("#owner-support-reply-form");
  if (!pricingAdmin || !supportTicketsEnabled || !bookingApi || !navigator.onLine || !conversationId || isSubmittingOwnerSupportReply) return;
  if (!message || message.length > 2000 || !form.reportValidity()) return;
  isSubmittingOwnerSupportReply = true;
  $("#owner-support-send-reply").disabled = true;
  hidden("#owner-support-reply-error", true);
  hidden("#owner-support-reply-status", false);
  text("#owner-support-reply-status", t("Sending reply…", "Enviando respuesta…"));
  try {
    await bookingApi.replyAdminSupportConversation({ conversationId, message });
    form.reset();
    await loadOwnerSupportConversation(conversationId);
    hidden("#owner-support-reply-status", false);
    text("#owner-support-reply-status", t("Reply sent.", "Respuesta enviada."));
    ownerSupportNextCursor = null;
    await loadOwnerSupportQueue();
  } catch (error) {
    hidden("#owner-support-reply-error", false);
    text("#owner-support-reply-error", errorMessage(error, t("We couldn’t send the reply. Try again.", "No pudimos enviar la respuesta. Inténtalo de nuevo.")));
  } finally {
    isSubmittingOwnerSupportReply = false;
    $("#owner-support-send-reply").disabled = !navigator.onLine;
  }
}

async function resolveOwnerSupportConversation() {
  const conversationId = activeOwnerSupportConversationId;
  if (!pricingAdmin || !supportTicketsEnabled || !bookingApi || !navigator.onLine || !isUuidValue(conversationId)) return;
  $("#owner-support-resolve").disabled = true;
  hidden("#owner-support-dialog-error", true);
  try {
    await bookingApi.setAdminSupportConversationStatus({ conversationId, status: "resolved" });
    hidden("#owner-support-dialog-status", false);
    text("#owner-support-dialog-status", t("Conversation resolved.", "Conversación resuelta."));
    $("#owner-support-reply-form").hidden = true;
    $("#owner-support-resolve").hidden = true;
    ownerSupportConversations = ownerSupportConversations.filter((item) => item.id !== conversationId);
    ownerSupportNextCursor = null;
    await loadOwnerSupportQueue();
  } catch (error) {
    hidden("#owner-support-dialog-error", false);
    text("#owner-support-dialog-error", errorMessage(error, t("We couldn’t resolve the conversation.", "No pudimos resolver la conversación.")));
  } finally {
    $("#owner-support-resolve").disabled = !navigator.onLine;
  }
}

function renderDriverFeedback(items, { append = false } = {}) {
  const list = $("#driver-feedback-list");
  const template = $("#driver-feedback-item-template");
  if (!append) list.replaceChildren();
  const existing = new Set([...list.children].map((row) => row.dataset.bookingId));
  for (const item of items) {
    if (
      !item || !isUuidValue(item.bookingId) ||
      !Number.isInteger(item.stars) || item.stars < 1 || item.stars > 5 ||
      typeof item.comment !== "string" ||
      typeof item.createdAt !== "string" || !Number.isFinite(Date.parse(item.createdAt)) ||
      existing.has(item.bookingId)
    ) continue;
    const fragment = template.content.cloneNode(true);
    const row = fragment.querySelector("li");
    row.dataset.bookingId = item.bookingId;
    fragment.querySelector("[data-driver-feedback-rating]").textContent = item.stars + t(" out of 5 stars", " de 5 estrellas");
    fragment.querySelector("[data-driver-feedback-comment]").textContent = item.comment || t("No written comment.", "Sin comentario escrito.");
    const time = fragment.querySelector("[data-driver-feedback-time]");
    const date = new Date(item.createdAt);
    time.dateTime = date.toISOString();
    time.textContent = new Intl.DateTimeFormat(appLocale(), { month: "short", day: "numeric", year: "numeric" }).format(date);
    list.append(fragment);
    existing.add(item.bookingId);
  }
  const hasItems = list.childElementCount > 0;
  list.hidden = !hasItems;
  hidden("#driver-feedback-empty", hasItems);
  hidden("#driver-feedback-load-more", !driverFeedbackCursor);
  text("#driver-feedback-summary", hasItems
    ? t("Passenger comments are private to you. Ratings also contribute to the public driver average.", "Los comentarios de pasajeros son privados para ti. Las calificaciones también suman al promedio público del conductor.")
    : t("Passenger comments are private to you. Ratings also contribute to the public driver average.", "Los comentarios de pasajeros son privados para ti. Las calificaciones también suman al promedio público del conductor."));
}

async function loadDriverFeedback({ append = false } = {}) {
  if (signedInRole !== "driver") return;
  if (!driverFeedbackEnabled) {
    driverFeedbackItems.length = 0;
    driverFeedbackCursor = null;
    $("#driver-feedback-list").replaceChildren();
    hidden("#driver-feedback-list", true);
    hidden("#driver-feedback-disabled", false);
    hidden("#driver-feedback-loading", true);
    hidden("#driver-feedback-empty", true);
    hidden("#driver-feedback-error", true);
    hidden("#driver-feedback-refresh", true);
    hidden("#driver-feedback-load-more", true);
    return;
  }
  if (!bookingApi || !navigator.onLine || isLoadingDriverFeedback) return;
  const sequence = ++driverFeedbackRequestSequence;
  isLoadingDriverFeedback = true;
  hidden("#driver-feedback-refresh", false);
  hidden("#driver-feedback-disabled", true);
  hidden("#driver-feedback-error", true);
  hidden("#driver-feedback-load-more", true);
  if (!append && driverFeedbackItems.length === 0) {
    hidden("#driver-feedback-loading", false);
    hidden("#driver-feedback-empty", true);
  }
  try {
    const result = await bookingApi.getDriverFeedback({ cursor: append ? driverFeedbackCursor : null });
    if (sequence !== driverFeedbackRequestSequence || signedInRole !== "driver" || driverView.hidden) return;
    if (!Array.isArray(result?.feedback)) throw new Error(t("The feedback service returned an invalid list.", "El servicio de comentarios devolvió una lista no válida."));
    if (!append) driverFeedbackItems.length = 0;
    const known = new Set(driverFeedbackItems.map((entry) => entry.bookingId));
    for (const item of result.feedback) {
      if (!known.has(item.bookingId)) {
        driverFeedbackItems.push(item);
        known.add(item.bookingId);
      }
    }
    driverFeedbackCursor = result.nextCursor || null;
    renderDriverFeedback(result.feedback, { append });
    hidden("#driver-feedback-error", true);
  } catch (error) {
    if (sequence !== driverFeedbackRequestSequence) return;
    hidden("#driver-feedback-error", false);
    text("#driver-feedback-error", errorMessage(error, t("We couldn’t load passenger feedback. Try again.", "No pudimos cargar los comentarios de pasajeros. Inténtalo de nuevo.")));
  } finally {
    if (sequence === driverFeedbackRequestSequence) {
      isLoadingDriverFeedback = false;
      hidden("#driver-feedback-loading", true);
    }
  }
}

function clearDriverFeedbackState() {
  driverFeedbackRequestSequence += 1;
  isLoadingDriverFeedback = false;
  driverFeedbackItems.length = 0;
  driverFeedbackCursor = null;
  $("#driver-feedback-list").replaceChildren();
  hidden("#driver-feedback-list", true);
  hidden("#driver-feedback-loading", true);
  hidden("#driver-feedback-empty", true);
  hidden("#driver-feedback-error", true);
  hidden("#driver-feedback-load-more", true);
}

function driverEarningsPaymentLabel(status) {
  const labels = {
    method_required: t("Payment method needed", "Se necesita un método de pago"),
    paid: t("Stripe payment confirmed", "Pago de Stripe confirmado"),
    received: t("Legacy off-app payment recorded", "Pago anterior fuera de la app registrado"),
    due_on_arrival: t("Legacy payment state needs review", "El estado del pago anterior necesita revisión"),
    authorization_pending: t("Card authorization pending", "Autorización de tarjeta pendiente"),
    authorized: t("Card hold; not charged", "Retención de tarjeta; sin cobro"),
    capture_pending: t("Card charge processing", "Cobro a la tarjeta en proceso"),
    capture_failed: t("Card charge failed", "Falló el cobro a la tarjeta"),
    authorization_failed: t("Card authorization failed", "Falló la autorización de tarjeta"),
    authorization_expired: t("Card authorization expired", "Autorización de tarjeta vencida"),
    reconciliation_required: t("Payment needs review", "El pago necesita revisión"),
    cancelled: t("Payment cancelled", "Pago cancelado"),
    partially_refunded: t("Partially refunded", "Reembolsado parcialmente"),
    refunded: t("Refunded", "Reembolsado"),
  };
  return labels[String(status || "").toLowerCase()] || t("Payment status unavailable", "Estado del pago no disponible");
}

function renderDriverEarnings(result, fetchedAt = Date.now()) {
  const summary = result?.summary;
  const rows = result?.activity;
  if (
    !summary || !Array.isArray(rows) ||
    summary.provisional !== true ||
    !Number.isSafeInteger(summary.grossCompletedFareCents) || summary.grossCompletedFareCents < 0 ||
    !Number.isSafeInteger(summary.takeHomePayCents) || summary.takeHomePayCents < 0 ||
    !Number.isSafeInteger(summary.estimatedStripeFeeCount) || summary.estimatedStripeFeeCount < 0 ||
    summary.estimatedStripeFeeCount > summary.completedRideCount ||
    !Number.isSafeInteger(summary.completedRideCount) || summary.completedRideCount < 0 ||
    typeof summary.takeHomeDescription !== "string"
  ) throw new Error(t("The earnings response is incomplete.", "La respuesta de ganancias está incompleta."));
  const currency = /^[A-Z]{3}$/.test(summary.currency) ? summary.currency : "USD";
  text("#driver-earnings-description", summary.takeHomeDescription || t("Take-home pay after booking fees and Stripe fees. Rides without a recorded Stripe fee use an estimate. Not a payout.", "Pago neto después de cargos de reserva y comisiones de Stripe. Los viajes sin una comisión de Stripe registrada usan una estimación. No es un pago."));
  text("#driver-earnings-take-home", formatCurrency(summary.takeHomePayCents / 100, currency));
  text("#driver-earnings-gross", formatCurrency(summary.grossCompletedFareCents / 100, currency));
  text("#driver-earnings-period", t("All completed rides", "Todos los viajes completados"));
  text("#driver-earnings-completed-ride-count", String(summary.completedRideCount));
  const tips = result.transferredTips;
  if (tips?.summary) {
    hidden("#driver-earnings-tips-row", false);
    text("#driver-earnings-tips", formatCurrency(tips.summary.transferredTipCents / 100, tips.summary.currency));
    hidden("#driver-earnings-tips-note", false);
    text("#driver-earnings-tips-note", t(`${tips.summary.tipCount} confirmed Stripe tip ${tips.summary.tipCount === 1 ? t("transfer", "transferencia") : t("transfers", "transferencias")} sent to your connected payout account. Bank payout timing is separate.`, `${tips.summary.tipCount} propina confirmada de Stripe por ${tips.summary.tipCount === 1 ? t("transfer", "transferencia") : t("transfers", "transferencias")} enviada a tu cuenta de depósito conectada. El tiempo de depósito bancario es aparte.`));
  } else {
    hidden("#driver-earnings-tips-row", true);
    hidden("#driver-earnings-tips-note", true);
  }
  hidden("#driver-earnings-summary", false);
  const downloadButton = $("#driver-earnings-download");
  if (downloadButton) {
    downloadButton.hidden = false;
    downloadButton.disabled = !navigator.onLine || !driverEarningsHasStatementData(result);
  }
  const list = $("#driver-earnings-activity-list");
  const template = $("#driver-earnings-activity-item-template");
  list.replaceChildren();
  for (const row of rows) {
    if (
      !row || row.provisional !== true || typeof row.bookingId !== "string" ||
      !Number.isSafeInteger(row.grossFareCents) || row.grossFareCents < 0 ||
      !Number.isSafeInteger(row.bookingFeeCents) || row.bookingFeeCents < 0 ||
      !Number.isSafeInteger(row.stripeFeeCents) || row.stripeFeeCents < 0 ||
      typeof row.stripeFeeEstimated !== "boolean" ||
      !Number.isSafeInteger(row.pickupFeeCents) || row.pickupFeeCents < 0 ||
      !Number.isSafeInteger(row.takeHomePayCents) || row.takeHomePayCents < 0 ||
      row.takeHomePayCents !== Math.max(0, row.grossFareCents - row.bookingFeeCents - row.stripeFeeCents) + row.pickupFeeCents
    ) continue;
    const fragment = template.content.cloneNode(true);
    fragment.querySelector("li").dataset.bookingId = row.bookingId;
    fragment.querySelector("[data-driver-earnings-route]").textContent = `${row.pickupLabel || t("Pickup", "Recogida")} → ${row.destinationLabel || t("Destination", "Destino")}`;
    const time = fragment.querySelector("[data-driver-earnings-time]");
    const date = new Date(row.completedAt);
    time.dateTime = Number.isFinite(date.getTime()) ? date.toISOString() : "";
    time.textContent = Number.isFinite(date.getTime()) ? formatPickupTime(date) : t("Completion time unavailable", "Hora de finalización no disponible");
    const rowCurrency = /^[A-Z]{3}$/.test(row.currency) ? row.currency : currency;
    const money = (cents) => formatCurrency(cents / 100, rowCurrency);
    const feesCents = row.bookingFeeCents + row.stripeFeeCents;
    const pickupNote = row.pickupFeeCents > 0
      ? t(` Includes the ${money(row.pickupFeeCents)} approved pickup fee.`, ` Incluye el cargo de recogida aprobado de ${money(row.pickupFeeCents)}.`)
      : "";
    fragment.querySelector("[data-driver-earnings-take-home-label]").textContent = row.stripeFeeEstimated
      ? t("Est. take-home", "Pago neto est.")
      : t("Take-home", "Pago neto");
    fragment.querySelector("[data-driver-earnings-take-home]").textContent = money(row.takeHomePayCents);
    fragment.querySelector("[data-driver-earnings-fees]").textContent = row.stripeFeeEstimated
      ? t(
        `Passenger fare ${money(row.grossFareCents)}. Est. after ${money(feesCents)} fees: ${money(row.bookingFeeCents)} booking fee + ${money(row.stripeFeeCents)} Stripe fee.${pickupNote} Stripe fee is estimated until the card payment settles.`,
        `Tarifa del pasajero ${money(row.grossFareCents)}. Est. después de ${money(feesCents)} en cargos: ${money(row.bookingFeeCents)} de cargo de reserva + ${money(row.stripeFeeCents)} de comisión de Stripe.${pickupNote} La comisión de Stripe es una estimación hasta que se liquide el pago con tarjeta.`,
      )
      : t(
        `Passenger fare ${money(row.grossFareCents)}. After ${money(feesCents)} fees: ${money(row.bookingFeeCents)} booking fee + ${money(row.stripeFeeCents)} Stripe fee.${pickupNote}`,
        `Tarifa del pasajero ${money(row.grossFareCents)}. Después de ${money(feesCents)} en cargos: ${money(row.bookingFeeCents)} de cargo de reserva + ${money(row.stripeFeeCents)} de comisión de Stripe.${pickupNote}`,
      );
    fragment.querySelector("[data-driver-earnings-payment-status]").textContent = driverEarningsPaymentLabel(row.paymentStatus);
    list.append(fragment);
  }
  const hasRows = list.childElementCount > 0;
  list.hidden = !hasRows;
  hidden("#driver-earnings-loading", true);
  hidden("#driver-earnings-error", true);
  hidden("#driver-earnings-empty", summary.completedRideCount > 0 || hasRows);
  hidden("#driver-earnings-activity-loading", true);
  hidden("#driver-earnings-activity-empty", hasRows);
  hidden("#driver-earnings-activity-error", true);
  if (!hasRows) {
    text("#driver-earnings-activity-empty", summary.completedRideCount > 0
      ? t("Completed fare total is available, but ride details were not returned.", "El total de tarifas completadas está disponible, pero no se devolvieron los detalles de los viajes.")
      : t("No completed rides in this period.", "No hay viajes completados en este período."));
  }
  const updated = $("#driver-earnings-last-updated");
  const date = new Date(fetchedAt);
  updated.dateTime = Number.isFinite(date.getTime()) ? date.toISOString() : "";
  updated.textContent = Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(appLocale(), { hour: "numeric", minute: "2-digit" }).format(date)
    : t("Time unavailable", "Hora no disponible");
}

async function loadDriverEarnings({ quiet = false } = {}) {
  if (signedInRole !== "driver") return;
  if (!driverEarningsEnabled) {
    hidden("#driver-earnings-loading", true);
    hidden("#driver-earnings-empty", true);
    hidden("#driver-earnings-error", true);
    hidden("#driver-earnings-stale", true);
    hidden("#driver-earnings-activity-stale", true);
    hidden("#driver-earnings-disabled", false);
    hidden("#driver-earnings-summary", true);
    hidden("#driver-earnings-activity-list", true);
    hidden("#driver-earnings-download", true);
    hidden("#driver-earnings-tips-row", true);
    hidden("#driver-earnings-tips-note", true);
    return;
  }
  if (!bookingApi || isLoadingDriverEarnings || !navigator.onLine) return;
  const hasCached = Boolean(cachedDriverEarnings);
  isLoadingDriverEarnings = true;
  const downloadButton = $("#driver-earnings-download");
  if (downloadButton) downloadButton.disabled = true;
  hidden("#driver-earnings-disabled", true);
  hidden("#driver-earnings-stale", true);
  hidden("#driver-earnings-activity-stale", true);
  if (!quiet && !hasCached) {
    hidden("#driver-earnings-loading", false);
    hidden("#driver-earnings-empty", true);
    hidden("#driver-earnings-error", true);
    hidden("#driver-earnings-summary", true);
    hidden("#driver-earnings-activity-list", true);
  }
  try {
    const result = await bookingApi.getDriverEarnings();
    renderDriverEarnings(result);
    cachedDriverEarnings = { result, fetchedAt: Date.now() };
  } catch (error) {
    if (cachedDriverEarnings) {
      renderDriverEarnings(cachedDriverEarnings.result, cachedDriverEarnings.fetchedAt);
      const date = new Date(cachedDriverEarnings.fetchedAt);
      const staleTime = $("#driver-earnings-last-updated");
      staleTime.dateTime = date.toISOString();
      staleTime.textContent = new Intl.DateTimeFormat(appLocale(), { hour: "numeric", minute: "2-digit" }).format(date);
      const activityTime = $("#driver-earnings-activity-last-updated");
      activityTime.dateTime = date.toISOString();
      activityTime.textContent = staleTime.textContent;
      hidden("#driver-earnings-stale", false);
      hidden("#driver-earnings-activity-stale", false);
    } else {
      hidden("#driver-earnings-loading", true);
      hidden("#driver-earnings-error", false);
      text("#driver-earnings-error", errorMessage(error, t("We couldn’t load take-home pay. Try again.", "No pudimos cargar el pago neto. Inténtalo de nuevo.")));
    }
  } finally {
    hidden("#driver-earnings-loading", true);
    isLoadingDriverEarnings = false;
  }
}

function downloadTextFile(filename, content, mimeType) {
  if (typeof URL.createObjectURL !== "function") throw new Error(t("This browser cannot download files.", "Este navegador no puede descargar archivos."));
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function csvCell(value) {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function csvRow(values) {
  return values.map((value) => (value && typeof value === "object" && "raw" in value ? value.raw : csvCell(value))).join(",");
}

function driverEarningsHasStatementData(result) {
  return Boolean(result?.summary && (
    (result.activity?.length || 0) > 0 ||
    result.summary.completedRideCount > 0 ||
    (result.transferredTips?.summary?.tipCount || 0) > 0
  ));
}

function downloadDriverEarningsCsv() {
  const result = cachedDriverEarnings?.result;
  const summary = result?.summary;
  const rows = result?.activity;
  if (!summary || !Array.isArray(rows)) return;
  const raw = (value) => ({ raw: value });
  const lines = [
    csvRow([
      t("Record", "Registro"), t("Booking ID", "ID de reserva"), t("Completed at", "Completado el"),
      t("Pickup", "Recogida"), t("Destination", "Destino"), t("Take-home pay (USD)", "Pago neto (USD)"),
      t("Passenger fare (USD)", "Tarifa del pasajero (USD)"), t("Booking fee (USD)", "Cargo de reserva (USD)"),
      t("Stripe fee (USD)", "Comisión de Stripe (USD)"), t("Stripe fee source", "Origen de la comisión de Stripe"),
      t("Payment status", "Estado del pago"),
    ]),
    csvRow([
      t("Summary", "Resumen"), "", "", t(`Completed rides: ${summary.completedRideCount}`, `Viajes completados: ${summary.completedRideCount}`), "",
      raw((summary.takeHomePayCents / 100).toFixed(2)), raw((summary.grossCompletedFareCents / 100).toFixed(2)), "", "",
      t(`Estimated Stripe fee rides: ${summary.estimatedStripeFeeCount}`, `Viajes con comisión de Stripe estimada: ${summary.estimatedStripeFeeCount}`),
      summary.takeHomeDescription || t("Take-home pay after fees.", "Pago neto después de cargos."),
    ]),
  ];
  for (const row of rows) {
    if (
      !row || typeof row.bookingId !== "string" || !Number.isSafeInteger(row.grossFareCents) ||
      !Number.isSafeInteger(row.takeHomePayCents) || !Number.isSafeInteger(row.bookingFeeCents) ||
      !Number.isSafeInteger(row.stripeFeeCents)
    ) continue;
    lines.push(csvRow([
      t("Completed ride", "Viaje completado"),
      row.bookingId,
      row.completedAt || "",
      row.pickupLabel || "",
      row.destinationLabel || "",
      raw((row.takeHomePayCents / 100).toFixed(2)),
      raw((row.grossFareCents / 100).toFixed(2)),
      raw((row.bookingFeeCents / 100).toFixed(2)),
      raw((row.stripeFeeCents / 100).toFixed(2)),
      row.stripeFeeEstimated ? t("Estimated", "Estimada") : t("Stripe reported", "Reportada por Stripe"),
      driverEarningsPaymentLabel(row.paymentStatus),
    ]));
  }
  const tips = result.transferredTips;
  if (tips?.summary) {
    lines.push(csvRow([
      t("Tip summary", "Resumen de propinas"), "", "", t(`Confirmed tip transfers: ${tips.summary.tipCount}`, `Transferencias de propinas confirmadas: ${tips.summary.tipCount}`), "",
      raw((tips.summary.transferredTipCents / 100).toFixed(2)), t("Confirmed Stripe transfers to your connected payout account.", "Transferencias confirmadas de Stripe a tu cuenta de depósito conectada."),
    ]));
    for (const tip of tips.activity || []) {
      if (!tip || typeof tip.bookingId !== "string" || !Number.isSafeInteger(tip.amountCents)) continue;
      lines.push(csvRow([
        t("Tip transfer", "Transferencia de propina"), tip.bookingId, tip.transferredAt || "", "", "",
        raw((tip.amountCents / 100).toFixed(2)), t("Transferred", "Transferido"),
      ]));
    }
  }
  downloadTextFile(
    `steadlane-driver-statement-${toEasternDateInput(new Date())}.csv`,
    `\uFEFF${lines.join("\r\n")}\r\n`,
    "text/csv;charset=utf-8",
  );
}

function formatOwnerOperationsTime(value) {
  const date = new Date(value || "");
  if (!Number.isFinite(date.getTime())) return t("Time unavailable", "Hora no disponible");
  return new Intl.DateTimeFormat(appLocale(), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
}

function formatOwnerOperationsAmount(row) {
  if (!Number.isSafeInteger(row?.amountCents)) return t("Amount unavailable", "Monto no disponible");
  return formatCurrency(row.amountCents / 100, row.currency || "USD");
}

function renderOwnerOperationsList(listSelector, emptySelector, rows, describe) {
  const list = $(listSelector);
  const empty = $(emptySelector);
  if (!list) return;
  list.replaceChildren();
  for (const row of rows) {
    const item = document.createElement("li");
    item.className = "owner-operations__item";
    const line = document.createElement("p");
    line.textContent = describe(row);
    item.append(line);
    list.append(item);
  }
  list.hidden = rows.length === 0;
  if (empty) empty.hidden = rows.length > 0;
}

function updateOwnerOperationsControls() {
  const busy = isLoadingOwnerOperations || isRetryingOwnerOperation;
  const refresh = $("#owner-operations-refresh");
  if (refresh) refresh.disabled = !pricingAdmin || !navigator.onLine || busy;
  for (const button of $$("[data-owner-ops-retry]")) {
    button.disabled = !pricingAdmin || !navigator.onLine || busy;
  }
}

function renderOwnerOperations(operations) {
  const counts = operations.counts;
  text("#owner-ops-count-active-rides", String(counts.activeRides));
  text("#owner-ops-count-pending-requests", String(counts.pendingRequests));
  text("#owner-ops-count-payment-review", String(counts.paymentReview));
  text("#owner-ops-count-failed-extra-time", String(counts.failedExtraTime));
  text("#owner-ops-count-tip-reconciliations", String(counts.tipReconciliations));
  text("#owner-ops-count-payment-risk", String(counts.paymentRiskEvents ?? 0));
  const generated = $("#owner-operations-generated");
  if (generated) {
    const date = new Date(operations.generatedAt);
    generated.dateTime = Number.isFinite(date.getTime()) ? date.toISOString() : "";
    generated.textContent = formatOwnerOperationsTime(operations.generatedAt);
  }
  renderOwnerOperationsList("#owner-ops-active-list", "#owner-ops-active-empty", operations.activeRides, (row) =>
    t(`${row.pickupLabel || "Pickup"} → ${row.destinationLabel || "Destination"} · ${row.status || "status unavailable"} · ${formatOwnerOperationsTime(row.pickupAt)} · Payment: ${row.paymentStatus || t("unavailable", "no disponible")}${row.paymentMethod ? ` (${row.paymentMethod})` : ""}`, `${row.pickupLabel || t("Pickup", "Recogida")} → ${row.destinationLabel || t("Destination", "Destino")} · ${row.status || t("status unavailable", "estado no disponible")} · ${formatOwnerOperationsTime(row.pickupAt)} · Pago: ${row.paymentStatus || t("unavailable", "no disponible")}${row.paymentMethod ? ` (${row.paymentMethod})` : ""}`));
  renderOwnerOperationsList("#owner-ops-pending-list", "#owner-ops-pending-empty", operations.pendingRequests, (row) =>
    t(`${row.pickupLabel || "Pickup"} → ${row.destinationLabel || "Destination"} · ${formatOwnerOperationsTime(row.pickupAt)} · Payment: ${row.paymentStatus || t("unavailable", "no disponible")} · Dispatch: ${row.dispatchStatus || t("unavailable", "no disponible")}`, `${row.pickupLabel || t("Pickup", "Recogida")} → ${row.destinationLabel || t("Destination", "Destino")} · ${formatOwnerOperationsTime(row.pickupAt)} · Pago: ${row.paymentStatus || t("unavailable", "no disponible")} · Despacho: ${row.dispatchStatus || t("unavailable", "no disponible")}`));
  renderOwnerOperationsList("#owner-ops-payment-review-list", "#owner-ops-payment-review-empty", operations.paymentReview, (row) =>
    t(`${row.label || row.kind || "Payment review"} · ${row.kind || t("review", "revisión")} · ${formatOwnerOperationsAmount(row)} · Booking ${row.bookingId} · ${formatOwnerOperationsTime(row.createdAt)}`, `${row.label || row.kind || t("Payment review", "Revisión de pagos")} · ${row.kind || t("review", "revisión")} · ${formatOwnerOperationsAmount(row)} · Reserva ${row.bookingId} · ${formatOwnerOperationsTime(row.createdAt)}`));
  renderOwnerOperationsList("#owner-ops-failed-extra-list", "#owner-ops-failed-extra-empty", operations.failedExtraTime, (row) =>
    t(`${row.label || "Failed extra-time charge"} · ${formatOwnerOperationsAmount(row)} · Booking ${row.bookingId} · ${formatOwnerOperationsTime(row.createdAt)}`, `${row.label || t("Failed extra-time charge", "Cargo de tiempo extra fallido")} · ${formatOwnerOperationsAmount(row)} · Reserva ${row.bookingId} · ${formatOwnerOperationsTime(row.createdAt)}`));
  renderOwnerOperationsList("#owner-ops-tip-list", "#owner-ops-tip-empty", operations.tipReconciliations, (row) =>
    t(`${formatOwnerOperationsAmount(row)} · ${row.status || "status unavailable"} · Booking ${row.bookingId} · ${formatOwnerOperationsTime(row.createdAt)}`, `${formatOwnerOperationsAmount(row)} · ${row.status || t("status unavailable", "estado no disponible")} · Reserva ${row.bookingId} · ${formatOwnerOperationsTime(row.createdAt)}`));
  renderOwnerOperationsList("#owner-ops-risk-list", "#owner-ops-risk-empty", operations.paymentRiskEvents || [], (row) =>
    t(`${row.kind === "early_fraud_warning" ? "Early fraud warning" : "Dispute"} · ${row.id} · ${row.status || t("status unavailable", "estado no disponible")}${row.reason ? ` · ${row.reason}` : ""} · ${formatOwnerOperationsAmount(row)}${row.evidenceDueBy ? ` · Evidence due ${formatOwnerOperationsTime(row.evidenceDueBy)}` : ""}${row.bookingId ? ` · Booking ${row.bookingId}` : ""}`, `${row.kind === "early_fraud_warning" ? t("Early fraud warning", "Alerta de fraude anticipada") : t("Dispute", "Disputa")} · ${row.id} · ${row.status || t("status unavailable", "estado no disponible")}${row.reason ? ` · ${row.reason}` : ""} · ${formatOwnerOperationsAmount(row)}${row.evidenceDueBy ? ` · Evidencia vence ${formatOwnerOperationsTime(row.evidenceDueBy)}` : ""}${row.bookingId ? ` · Reserva ${row.bookingId}` : ""}`));
  const total = Object.values(counts).reduce((sum, value) => sum + value, 0);
  hidden("#owner-operations-empty", total > 0);
}

function resetOwnerOperations() {
  isLoadingOwnerOperations = false;
  isRetryingOwnerOperation = false;
  if (ownerOperationsManager) ownerOperationsManager.open = false;
  for (const listSelector of ["#owner-ops-active-list", "#owner-ops-pending-list", "#owner-ops-payment-review-list", "#owner-ops-failed-extra-list", "#owner-ops-tip-list", "#owner-ops-risk-list"]) {
    $(listSelector)?.replaceChildren();
  }
  for (const selector of [
    "#owner-operations-loading", "#owner-operations-error", "#owner-operations-status", "#owner-operations-empty",
    "#owner-operations-retry-error", "#owner-operations-retry-status",
  ]) hidden(selector, true);
  for (const selector of [
    "#owner-ops-active-empty", "#owner-ops-pending-empty", "#owner-ops-payment-review-empty",
    "#owner-ops-failed-extra-empty", "#owner-ops-tip-empty", "#owner-ops-risk-empty",
  ]) hidden(selector, true);
  text("#owner-operations-generated", t("not yet", "aún no"));
  for (const selector of [
    "#owner-ops-count-active-rides", "#owner-ops-count-pending-requests", "#owner-ops-count-payment-review",
    "#owner-ops-count-failed-extra-time", "#owner-ops-count-tip-reconciliations", "#owner-ops-count-payment-risk",
  ]) text(selector, "0");
  updateOwnerOperationsControls();
}

async function loadOwnerOperations({ quiet = false } = {}) {
  if (!pricingAdmin || !bookingApi || !navigator.onLine || isLoadingOwnerOperations) return;
  isLoadingOwnerOperations = true;
  updateOwnerOperationsControls();
  if (!quiet) {
    hidden("#owner-operations-loading", false);
    hidden("#owner-operations-error", true);
  }
  try {
    const result = await bookingApi.getAdminOperations();
    if (!pricingAdmin) return;
    renderOwnerOperations(result.operations);
    hidden("#owner-operations-error", true);
  } catch (error) {
    hidden("#owner-operations-error", false);
    text("#owner-operations-error", errorMessage(error, t("We couldn’t load the operations overview. Try again.", "No pudimos cargar el resumen de operaciones. Inténtalo de nuevo.")));
  } finally {
    isLoadingOwnerOperations = false;
    hidden("#owner-operations-loading", true);
    updateOwnerOperationsControls();
  }
}

async function retryOwnerOperation(button) {
  const job = button?.dataset.ownerOpsRetry;
  if (!["card_releases", "tip_transfers", "refunds"].includes(job) || !pricingAdmin || !bookingApi || !navigator.onLine || isRetryingOwnerOperation) return;
  const labels = { card_releases: t("Card hold release retry", "Reintento de liberación de retención de tarjeta"), tip_transfers: t("Tip transfer retry", "Reintento de transferencia de propina"), refunds: t("Refund retry", "Reintento de reembolso") };
  isRetryingOwnerOperation = true;
  updateOwnerOperationsControls();
  hidden("#owner-operations-retry-error", true);
  hidden("#owner-operations-retry-status", false);
  text("#owner-operations-retry-status", t(`Running ${labels[job].toLowerCase()}…`, `Ejecutando ${labels[job].toLowerCase()}…`));
  try {
    await bookingApi.retryAdminOperation({ job });
    text("#owner-operations-retry-status", t(`${labels[job]} finished. The overview is refreshing.`, `${labels[job]} terminó. El resumen se está actualizando.`));
    await loadOwnerOperations({ quiet: true });
  } catch (error) {
    hidden("#owner-operations-retry-status", true);
    hidden("#owner-operations-retry-error", false);
    text("#owner-operations-retry-error", errorMessage(error, t("The retry job could not run. Try again.", "La tarea de reintento no se pudo ejecutar. Inténtalo de nuevo.")));
  } finally {
    isRetryingOwnerOperation = false;
    updateOwnerOperationsControls();
  }
}

function updateOwnerCashAppControls() {
  const busy = isLoadingOwnerCashAppPayments || Boolean(ownerCashAppAction);
  const refresh = $("#owner-cash-app-refresh");
  if (refresh) refresh.disabled = !pricingAdmin || !navigator.onLine || busy;
  for (const button of $$("#owner-cash-app-list [data-owner-cash-app-action]")) {
    button.disabled = !pricingAdmin || !navigator.onLine || busy;
  }
}

function renderOwnerCashAppPayments(payments) {
  const list = $("#owner-cash-app-list");
  if (!list) return;
  list.replaceChildren();
  for (const row of payments) {
    const provider = row.provider === "zelle" ? "Zelle" : row.provider === "venmo_manual" ? "Venmo" : "Cash App";
    const item = document.createElement("li");
    item.className = "owner-operations__item owner-cash-app__item";
    const details = document.createElement("div");
    details.className = "owner-cash-app__details";
    const kindLabel = row.kind === "wallet_topup" ? t("Wallet top-up", "Recarga de cartera") : t("Ride payment", "Pago del viaje");
    const heading = document.createElement("p");
    heading.className = "owner-cash-app__reference";
    heading.textContent = t(`${provider} · ${kindLabel} · ${formatOwnerOperationsAmount(row)} · Reference: ${row.reference}`, `${provider} · ${kindLabel} · ${formatOwnerOperationsAmount(row)} · Referencia: ${row.reference}`);
    const receipt = document.createElement("p");
    receipt.textContent = t(`Receipt code: ${row.receiptCode}`, `Código de recibo: ${row.receiptCode}`);
    const meta = document.createElement("p");
    meta.className = "owner-cash-app__meta";
    const target = row.kind === "ride"
      ? t(`Booking ${row.bookingId}`, `Reserva ${row.bookingId}`)
      : t(`Top-up ${row.topupId}`, `Recarga ${row.topupId}`);
    meta.textContent = t(`${target} · Submitted ${formatOwnerOperationsTime(row.createdAt)}`, `${target} · Enviado ${formatOwnerOperationsTime(row.createdAt)}`);
    details.append(heading, receipt, meta);
    const actions = document.createElement("div");
    actions.className = "owner-cash-app__actions";
    const key = `${row.kind}:${row.id}`;
    const busyKey = ownerCashAppAction?.key === key;
    const kindForAria = row.kind === "wallet_topup" ? t("wallet top-up", "recarga de cartera") : t("ride payment", "pago de viaje");
    for (const [action, label, ariaLabel, className] of [
      ["approve", t("Approve", "Aprobar"), t(`Approve ${kindForAria} from ${row.reference}`, `Aprobar ${kindForAria} de ${row.reference}`), "button button--primary"],
      ["reject", t("Reject", "Rechazar"), t(`Reject ${kindForAria} from ${row.reference}`, `Rechazar ${kindForAria} de ${row.reference}`), "button button--quiet"],
    ]) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = className;
      button.dataset.ownerCashAppAction = action;
      button.dataset.ownerCashAppKind = row.kind;
      button.dataset.ownerCashAppId = row.id;
      button.disabled = !pricingAdmin || !navigator.onLine || Boolean(ownerCashAppAction);
      button.setAttribute("aria-label", ariaLabel);
      button.textContent = busyKey && ownerCashAppAction.action === action ? t("Working…", "Procesando…") : label;
      actions.append(button);
    }
    item.append(details, actions);
    list.append(item);
  }
  list.hidden = payments.length === 0;
  hidden("#owner-cash-app-empty", payments.length > 0);
}

function resetOwnerCashAppManager() {
  ownerCashAppRequestSequence += 1;
  ownerCashAppPayments = [];
  isLoadingOwnerCashAppPayments = false;
  ownerCashAppAction = null;
  if (ownerCashAppManager) ownerCashAppManager.open = false;
  const list = $("#owner-cash-app-list");
  if (list) {
    list.replaceChildren();
    list.hidden = true;
    list.setAttribute("aria-busy", "false");
  }
  for (const selector of [
    "#owner-cash-app-loading", "#owner-cash-app-empty", "#owner-cash-app-error", "#owner-cash-app-status",
  ]) hidden(selector, true);
  text("#owner-cash-app-error", "");
  text("#owner-cash-app-status", "");
  text("#owner-cash-app-generated", t("not yet", "aún no"));
  updateOwnerCashAppControls();
}

async function loadOwnerCashAppPayments({ quiet = false } = {}) {
  if (!pricingAdmin || !bookingApi || !navigator.onLine || isLoadingOwnerCashAppPayments) return;
  const sequence = ++ownerCashAppRequestSequence;
  isLoadingOwnerCashAppPayments = true;
  updateOwnerCashAppControls();
  const list = $("#owner-cash-app-list");
  if (!quiet) {
    hidden("#owner-cash-app-loading", false);
    hidden("#owner-cash-app-empty", true);
    hidden("#owner-cash-app-error", true);
    if (list) list.hidden = true;
  }
  if (list) list.setAttribute("aria-busy", "true");
  try {
    const result = await bookingApi.getAdminDirectPayments();
    if (sequence !== ownerCashAppRequestSequence || !pricingAdmin) return;
    ownerCashAppPayments = result.verifications;
    renderOwnerCashAppPayments(ownerCashAppPayments);
    text("#owner-cash-app-generated", formatOwnerOperationsTime(new Date().toISOString()));
    hidden("#owner-cash-app-error", true);
  } catch (error) {
    if (sequence !== ownerCashAppRequestSequence || !pricingAdmin) return;
    hidden("#owner-cash-app-error", false);
    text("#owner-cash-app-error", errorMessage(error, t("We couldn’t load pending Cash App payments. Try again.", "No pudimos cargar los pagos pendientes de Cash App. Inténtalo de nuevo.")));
  } finally {
    if (sequence === ownerCashAppRequestSequence) {
      isLoadingOwnerCashAppPayments = false;
      hidden("#owner-cash-app-loading", true);
      if (list) list.setAttribute("aria-busy", "false");
      updateOwnerCashAppControls();
    }
  }
}

function parseMoneyInputCents(raw, { allowNegative = false, allowEmpty = false } = {}) {
  const value = String(raw ?? "").trim();
  if (!value) return allowEmpty ? { valid: true, cents: null } : { valid: false, cents: null };
  const pattern = allowNegative ? /^-?\d{1,5}(?:\.\d{1,2})?$/ : /^\d{1,5}(?:\.\d{1,2})?$/;
  if (!pattern.test(value)) return { valid: false, cents: null };
  const amount = Number(value);
  if (!Number.isFinite(amount)) return { valid: false, cents: null };
  const cents = Math.round(amount * 100);
  if (!Number.isSafeInteger(cents)) return { valid: false, cents: null };
  return { valid: true, cents };
}

function ownerLoyaltyFormState(statusSelector, errorSelector, status = "", error = "") {
  if (statusSelector) {
    hidden(statusSelector, !status);
    if (status) text(statusSelector, status);
  }
  if (errorSelector) {
    hidden(errorSelector, !error);
    if (error) text(errorSelector, error);
  }
}

function ownerLoyaltyLedgerItem(entry) {
  const item = document.createElement("li");
  item.className = "owner-loyalty__ledger-item";
  const signed = entry.amountCents > 0
    ? `+${formatCurrency(entry.amountCents / 100, "USD")}`
    : `−${formatCurrency(Math.abs(entry.amountCents) / 100, "USD")}`;
  const head = document.createElement("p");
  head.textContent = t(`${loyaltyKindLabel(entry.kind)} · ${signed} · Balance ${formatCurrency(entry.balanceAfterCents / 100, "USD")}`, `${loyaltyKindLabel(entry.kind)} · ${signed} · Saldo ${formatCurrency(entry.balanceAfterCents / 100, "USD")}`);
  const meta = document.createElement("p");
  meta.className = "input-hint";
  meta.textContent = `${formatOwnerOperationsTime(entry.createdAt)}${entry.note ? ` · ${entry.note}` : ""}`;
  item.append(head, meta);
  return item;
}

function updateOwnerLoyaltyControls() {
  if (!ownerLoyaltyManager) return;
  const available = pricingAdmin && loyaltyEnabled;
  const busy = isLoadingOwnerLoyalty || Boolean(ownerLoyaltyAction) || isLoadingOwnerLoyaltySearch;
  const refresh = $("#owner-loyalty-refresh");
  if (refresh) refresh.disabled = !available || !navigator.onLine || busy;
  for (const selector of ["#owner-loyalty-settings-save", "#owner-loyalty-bucks-submit", "#owner-loyalty-coupon-submit", "#owner-loyalty-search-button"]) {
    const button = $(selector);
    if (button) button.disabled = !available || !navigator.onLine || busy;
  }
  const assign = $("#owner-loyalty-coupon-assign");
  if (assign) {
    if (!selectedLoyaltyRiderId) assign.checked = false;
    assign.disabled = !available || !navigator.onLine || !selectedLoyaltyRiderId || busy;
  }
  for (const button of $$("#owner-loyalty-manager [data-owner-loyalty-select]")) {
    button.disabled = !available || !navigator.onLine || busy;
  }
  for (const button of $$("#owner-loyalty-coupons-list [data-owner-loyalty-revoke]")) {
    button.disabled = !available || !navigator.onLine || busy;
  }
}

function renderOwnerLoyaltyRider() {
  const rider = ownerLoyaltyData?.rider || null;
  if (isLoadingOwnerLoyalty && selectedLoyaltyRiderId) {
    hidden("#owner-loyalty-rider", true);
    hidden("#owner-loyalty-rider-none", true);
    return;
  }
  const matchesSelected = Boolean(rider && (!selectedLoyaltyRiderId || rider.userId === selectedLoyaltyRiderId));
  hidden("#owner-loyalty-rider", !matchesSelected);
  hidden("#owner-loyalty-rider-none", Boolean(rider) || Boolean(selectedLoyaltyRiderId));
  if (!matchesSelected) return;
  text("#owner-loyalty-rider-name", rider.displayName);
  text("#owner-loyalty-rider-email", rider.email || t("Email not available", "Correo no disponible"));
  text("#owner-loyalty-rider-balance", t(`Steadlane Bucks balance: ${formatCurrency(rider.bucksBalanceCents / 100, "USD")}`, `Saldo de Steadlane Bucks: ${formatCurrency(rider.bucksBalanceCents / 100, "USD")}`));
  text("#owner-loyalty-rider-lifetime", t(`Lifetime earned ${formatCurrency(rider.lifetimeEarnedCents / 100, "USD")} · Lifetime used ${formatCurrency(rider.lifetimeRedeemedCents / 100, "USD")}`, `Ganado en total ${formatCurrency(rider.lifetimeEarnedCents / 100, "USD")} · Usado en total ${formatCurrency(rider.lifetimeRedeemedCents / 100, "USD")}`));
  const ledger = $("#owner-loyalty-rider-ledger");
  if (ledger) {
    ledger.replaceChildren();
    for (const entry of rider.ledger) ledger.append(ownerLoyaltyLedgerItem(entry));
    ledger.hidden = rider.ledger.length === 0;
  }
  hidden("#owner-loyalty-rider-empty", rider.ledger.length > 0);
}

function renderOwnerLoyaltyAccounts(listSelector, emptySelector, accounts, emptyText) {
  const list = $(listSelector);
  if (!list) return;
  list.replaceChildren();
  for (const account of accounts) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "button button--quiet owner-loyalty__account-button";
    button.dataset.ownerLoyaltySelect = account.userId;
    if (account.userId === selectedLoyaltyRiderId) button.classList.add("is-selected");
    const summary = `${account.displayName} · ${account.email || t("Email not available", "Correo no disponible")} · ${formatCurrency(account.bucksBalanceCents / 100, "USD")}`;
    button.textContent = summary;
    button.setAttribute("aria-label", t(`Select ${account.displayName}`, `Seleccionar a ${account.displayName}`));
    item.append(button);
    list.append(item);
  }
  list.hidden = accounts.length === 0;
  if (emptySelector) {
    hidden(emptySelector, accounts.length > 0);
    if (emptySelector && emptyText && accounts.length === 0) text(emptySelector, emptyText);
  }
}

function renderOwnerLoyaltySearchResults() {
  const list = $("#owner-loyalty-search-results");
  if (!list) return;
  list.replaceChildren();
  for (const account of ownerLoyaltySearchResults) {
    const item = document.createElement("li");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "button button--quiet owner-loyalty__account-button";
    button.dataset.ownerLoyaltySelect = account.id;
    if (account.id === selectedLoyaltyRiderId) button.classList.add("is-selected");
    const displayName = account.fullName || account.email || t("Unnamed account", "Cuenta sin nombre");
    button.textContent = `${displayName} · ${account.email || t("Email not available", "Correo no disponible")}`;
    button.setAttribute("aria-label", t(`Select rider ${displayName}`, `Seleccionar pasajero ${displayName}`));
    item.append(button);
    list.append(item);
  }
  list.hidden = ownerLoyaltySearchResults.length === 0;
  updateOwnerLoyaltyControls();
}

function renderOwnerLoyaltyCoupons() {
  const list = $("#owner-loyalty-coupons-list");
  if (!list) return;
  const coupons = ownerLoyaltyData?.coupons || [];
  list.replaceChildren();
  for (const coupon of coupons) {
    const item = document.createElement("li");
    item.className = "owner-loyalty__coupon";
    const info = document.createElement("div");
    const heading = document.createElement("p");
    heading.className = "owner-loyalty__coupon-code";
    heading.textContent = `${coupon.code} · ${coupon.title}`;
    const details = document.createElement("p");
    details.className = "input-hint";
    const parts = [loyaltyCouponDetails(coupon)];
    parts.push(coupon.riderId
      ? t(`Assigned to ${coupon.riderName || "a rider"}`, `Asignado a ${coupon.riderName || "un pasajero"}`)
      : t("Public promo code", "Código promocional público"));
    details.textContent = parts.join(" · ");
    const meta = document.createElement("p");
    meta.className = "input-hint";
    meta.textContent = t(`Created ${formatOwnerOperationsTime(coupon.createdAt)} · Used ${coupon.redemptionCount} · ${coupon.status === "active" ? "Active" : "Revoked"}`, `Creado ${formatOwnerOperationsTime(coupon.createdAt)} · Usado ${coupon.redemptionCount} · ${coupon.status === "active" ? "Activo" : "Revocado"}`);
    info.append(heading, details, meta);
    item.append(info);
    if (coupon.status === "active") {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button button--quiet";
      button.dataset.ownerLoyaltyRevoke = coupon.id;
      button.textContent = ownerLoyaltyAction === `revoke:${coupon.id}` ? t("Revoking…", "Revocando…") : t("Revoke coupon", "Revocar cupón");
      button.setAttribute("aria-label", t(`Revoke coupon ${coupon.code}`, `Revocar cupón ${coupon.code}`));
      item.append(button);
    }
    list.append(item);
  }
  list.hidden = coupons.length === 0;
  hidden("#owner-loyalty-coupons-empty", coupons.length > 0);
  updateOwnerLoyaltyControls();
}

function renderOwnerLoyalty() {
  if (!ownerLoyaltyData) return;
  text("#owner-loyalty-generated", formatOwnerOperationsTime(new Date().toISOString()));
  const rateInput = $("#owner-loyalty-earn-rate");
  if (rateInput) rateInput.value = String(ownerLoyaltyData.earnRateBps / 100);
  renderOwnerLoyaltyAccounts("#owner-loyalty-accounts-list", "#owner-loyalty-accounts-empty", ownerLoyaltyData.accounts, t("No riders have Steadlane Bucks activity yet.", "Ningún pasajero tiene actividad de Steadlane Bucks aún."));
  renderOwnerLoyaltySearchResults();
  renderOwnerLoyaltyCoupons();
  renderOwnerLoyaltyRider();
  updateOwnerLoyaltyControls();
}

function resetOwnerLoyaltyManager() {
  ownerLoyaltyRequestSequence += 1;
  ownerLoyaltySearchRequestSequence += 1;
  ownerLoyaltyData = null;
  isLoadingOwnerLoyalty = false;
  ownerLoyaltyAction = null;
  selectedLoyaltyRiderId = null;
  ownerLoyaltySearchResults = [];
  isLoadingOwnerLoyaltySearch = false;
  if (ownerLoyaltyManager) ownerLoyaltyManager.open = false;
  for (const selector of ["#owner-loyalty-accounts-list", "#owner-loyalty-search-results", "#owner-loyalty-coupons-list", "#owner-loyalty-rider-ledger"]) {
    const list = $(selector);
    if (!list) continue;
    list.replaceChildren();
    list.hidden = true;
  }
  for (const selector of ["#owner-loyalty-settings-form", "#owner-loyalty-bucks-form", "#owner-loyalty-coupon-form", "#owner-loyalty-search-form"]) {
    $(selector)?.reset();
  }
  hidden("#owner-loyalty-rider", true);
  hidden("#owner-loyalty-rider-empty", true);
  hidden("#owner-loyalty-rider-none", false);
  hidden("#owner-loyalty-accounts-empty", true);
  hidden("#owner-loyalty-coupons-empty", true);
  hidden("#owner-loyalty-search-status", true);
  for (const selector of [
    "#owner-loyalty-loading", "#owner-loyalty-error", "#owner-loyalty-status",
    "#owner-loyalty-settings-status", "#owner-loyalty-settings-error",
    "#owner-loyalty-bucks-status", "#owner-loyalty-bucks-error",
    "#owner-loyalty-coupon-status", "#owner-loyalty-coupon-error",
  ]) hidden(selector, true);
  text("#owner-loyalty-generated", t("not yet", "aún no"));
  updateOwnerLoyaltyControls();
}

async function loadOwnerLoyalty({ quiet = false, userId = selectedLoyaltyRiderId } = {}) {
  if (!pricingAdmin || !loyaltyEnabled || !bookingApi || !navigator.onLine || isLoadingOwnerLoyalty) return;
  const sequence = ++ownerLoyaltyRequestSequence;
  isLoadingOwnerLoyalty = true;
  updateOwnerLoyaltyControls();
  if (!quiet) {
    hidden("#owner-loyalty-loading", false);
    hidden("#owner-loyalty-error", true);
  }
  if (userId) renderOwnerLoyaltyRider();
  try {
    const result = await bookingApi.adminGetLoyalty({ userId: userId || null });
    if (sequence !== ownerLoyaltyRequestSequence || !pricingAdmin) return;
    ownerLoyaltyData = result.loyalty;
    hidden("#owner-loyalty-error", true);
    renderOwnerLoyalty();
  } catch (error) {
    if (sequence !== ownerLoyaltyRequestSequence || !pricingAdmin) return;
    hidden("#owner-loyalty-error", false);
    text("#owner-loyalty-error", errorMessage(error, t("We couldn’t load Steadlane Rewards. Try again.", "No pudimos cargar Steadlane Rewards. Inténtalo de nuevo.")));
  } finally {
    if (sequence === ownerLoyaltyRequestSequence) {
      isLoadingOwnerLoyalty = false;
      hidden("#owner-loyalty-loading", true);
      renderOwnerLoyaltyRider();
      updateOwnerLoyaltyControls();
    }
  }
}

async function searchOwnerLoyaltyRiders(event) {
  event?.preventDefault();
  if (!pricingAdmin || !loyaltyEnabled || !bookingApi || !navigator.onLine || isLoadingOwnerLoyaltySearch) return;
  const input = $("#owner-loyalty-search");
  const search = input?.value.trim() || "";
  if (search.length > 120) {
    hidden("#owner-loyalty-search-status", false);
    text("#owner-loyalty-search-status", t("Search terms must be 120 characters or fewer.", "Los términos de búsqueda deben tener 120 caracteres o menos."));
    return;
  }
  const sequence = ++ownerLoyaltySearchRequestSequence;
  isLoadingOwnerLoyaltySearch = true;
  hidden("#owner-loyalty-search-status", false);
  text("#owner-loyalty-search-status", t("Searching riders…", "Buscando pasajeros…"));
  updateOwnerLoyaltyControls();
  try {
    const result = await bookingApi.listAdminAccounts({ search });
    if (sequence !== ownerLoyaltySearchRequestSequence || !pricingAdmin) return;
    ownerLoyaltySearchResults = result.accounts;
    renderOwnerLoyaltySearchResults();
    const count = result.accounts.length;
    text("#owner-loyalty-search-status", count
      ? t(`${count} ${count === 1 ? "rider" : "riders"} found. Select one to manage rewards.`, `${count} ${count === 1 ? "pasajero encontrado" : "pasajeros encontrados"}. Selecciona uno para gestionar recompensas.`)
      : t("No riders match this name or email.", "Ningún pasajero coincide con este nombre o correo."));
  } catch (error) {
    if (sequence !== ownerLoyaltySearchRequestSequence || !pricingAdmin) return;
    ownerLoyaltySearchResults = [];
    renderOwnerLoyaltySearchResults();
    text("#owner-loyalty-search-status", errorMessage(error, t("We couldn’t search riders. Try again.", "No pudimos buscar pasajeros. Inténtalo de nuevo.")));
  } finally {
    if (sequence === ownerLoyaltySearchRequestSequence) {
      isLoadingOwnerLoyaltySearch = false;
      updateOwnerLoyaltyControls();
    }
  }
}

function selectOwnerLoyaltyRider(userId) {
  if (!pricingAdmin || !loyaltyEnabled || typeof userId !== "string" || !userId) return;
  selectedLoyaltyRiderId = userId;
  const assign = $("#owner-loyalty-coupon-assign");
  if (assign) assign.disabled = false;
  hidden("#owner-loyalty-rider-none", true);
  if (ownerLoyaltyData) {
    renderOwnerLoyaltyAccounts("#owner-loyalty-accounts-list", "#owner-loyalty-accounts-empty", ownerLoyaltyData.accounts, "");
  }
  renderOwnerLoyaltySearchResults();
  renderOwnerLoyaltyRider();
  void loadOwnerLoyalty({ userId });
}

async function saveOwnerLoyaltySettings(event) {
  event.preventDefault();
  if (!pricingAdmin || !loyaltyEnabled || !bookingApi || !navigator.onLine || ownerLoyaltyAction) return;
  const raw = Number($("#owner-loyalty-earn-rate").value);
  if (!Number.isFinite(raw) || raw < 0 || raw > 25) {
    ownerLoyaltyFormState("#owner-loyalty-settings-status", "#owner-loyalty-settings-error", "", t("Choose an earn rate from 0% to 25%.", "Elige una tasa de ganancia de 0% a 25%."));
    $("#owner-loyalty-earn-rate")?.focus();
    return;
  }
  const earnRateBps = Math.round(raw * 100);
  ownerLoyaltyAction = "settings";
  updateOwnerLoyaltyControls();
  ownerLoyaltyFormState("#owner-loyalty-settings-status", "#owner-loyalty-settings-error", t("Saving earn rate…", "Guardando tasa de ganancia…"), "");
  try {
    const result = await bookingApi.adminUpdateLoyaltySettings({ earnRateBps });
    if (ownerLoyaltyData) ownerLoyaltyData.earnRateBps = result.earnRateBps;
    ownerLoyaltyFormState("#owner-loyalty-settings-status", "#owner-loyalty-settings-error", t(`Earn rate saved at ${formatLoyaltyPercent(result.earnRateBps)}%.`, `Tasa de ganancia guardada en ${formatLoyaltyPercent(result.earnRateBps)}%.`), "");
  } catch (error) {
    ownerLoyaltyFormState("#owner-loyalty-settings-status", "#owner-loyalty-settings-error", "", errorMessage(error, t("We couldn’t save the earn rate. Try again.", "No pudimos guardar la tasa de ganancia. Inténtalo de nuevo.")));
  } finally {
    ownerLoyaltyAction = null;
    updateOwnerLoyaltyControls();
  }
}

async function saveOwnerLoyaltyBucks(event) {
  event.preventDefault();
  if (!pricingAdmin || !loyaltyEnabled || !bookingApi || !navigator.onLine || ownerLoyaltyAction) return;
  if (!selectedLoyaltyRiderId) {
    ownerLoyaltyFormState("#owner-loyalty-bucks-status", "#owner-loyalty-bucks-error", "", t("Select a rider before giving Steadlane Bucks.", "Selecciona un pasajero antes de dar Steadlane Bucks."));
    return;
  }
  const amount = parseMoneyInputCents($("#owner-loyalty-bucks-amount").value, { allowNegative: true });
  if (!amount.valid || amount.cents === null || amount.cents === 0 || Math.abs(amount.cents) < 100 || Math.abs(amount.cents) > 100000) {
    ownerLoyaltyFormState("#owner-loyalty-bucks-status", "#owner-loyalty-bucks-error", "", t("Choose an amount from -$1,000 to $1,000. The smallest change is $1.00.", "Elige un monto de -$1,000 a $1,000. El cambio más pequeño es $1.00."));
    $("#owner-loyalty-bucks-amount")?.focus();
    return;
  }
  const note = $("#owner-loyalty-bucks-note").value.trim();
  if (note.length < 2 || note.length > 140) {
    ownerLoyaltyFormState("#owner-loyalty-bucks-status", "#owner-loyalty-bucks-error", "", t("Enter a note of 2 to 140 characters.", "Escribe una nota de 2 a 140 caracteres."));
    $("#owner-loyalty-bucks-note")?.focus();
    return;
  }
  ownerLoyaltyAction = "bucks";
  updateOwnerLoyaltyControls();
  ownerLoyaltyFormState("#owner-loyalty-bucks-status", "#owner-loyalty-bucks-error", t("Saving Steadlane Bucks…", "Guardando Steadlane Bucks…"), "");
  try {
    const result = await bookingApi.adminGrantLoyaltyBucks({ userId: selectedLoyaltyRiderId, amountCents: amount.cents, note });
    hidden("#owner-loyalty-bucks-status", true);
    hidden("#owner-loyalty-error", true);
    hidden("#owner-loyalty-status", false);
    text("#owner-loyalty-status", t(`Steadlane Bucks saved. New balance: ${formatCurrency(result.account.bucksBalanceCents / 100, "USD")}.`, `Steadlane Bucks guardados. Nuevo saldo: ${formatCurrency(result.account.bucksBalanceCents / 100, "USD")}.`));
    $("#owner-loyalty-bucks-form")?.reset();
    await loadOwnerLoyalty({ quiet: true, userId: selectedLoyaltyRiderId });
  } catch (error) {
    ownerLoyaltyFormState("#owner-loyalty-bucks-status", "#owner-loyalty-bucks-error", "", errorMessage(error, t("We couldn’t save Steadlane Bucks. Try again.", "No pudimos guardar los Steadlane Bucks. Inténtalo de nuevo.")));
  } finally {
    ownerLoyaltyAction = null;
    updateOwnerLoyaltyControls();
  }
}

async function saveOwnerLoyaltyCoupon(event) {
  event.preventDefault();
  if (!pricingAdmin || !loyaltyEnabled || !bookingApi || !navigator.onLine || ownerLoyaltyAction) return;
  const title = $("#owner-loyalty-coupon-title").value.trim();
  if (title.length < 2 || title.length > 80) {
    ownerLoyaltyFormState("#owner-loyalty-coupon-status", "#owner-loyalty-coupon-error", "", t("Enter a coupon title of 2 to 80 characters.", "Escribe un título de cupón de 2 a 80 caracteres."));
    $("#owner-loyalty-coupon-title")?.focus();
    return;
  }
  const percentText = $("#owner-loyalty-coupon-percent").value.trim();
  const percentOff = Number(percentText);
  if (!/^\d{1,3}$/.test(percentText) || !Number.isInteger(percentOff) || percentOff < 1 || percentOff > 100) {
    ownerLoyaltyFormState("#owner-loyalty-coupon-status", "#owner-loyalty-coupon-error", "", t("Enter a whole percent from 1 to 100.", "Escribe un porcentaje entero de 1 a 100."));
    $("#owner-loyalty-coupon-percent")?.focus();
    return;
  }
  const max = parseMoneyInputCents($("#owner-loyalty-coupon-max").value, { allowEmpty: true });
  if (!max.valid || (max.cents !== null && (max.cents < 50 || max.cents > 500000))) {
    ownerLoyaltyFormState("#owner-loyalty-coupon-status", "#owner-loyalty-coupon-error", "", t("Enter a maximum discount from $0.50 to $5,000.00, or leave it blank.", "Escribe un descuento máximo de $0.50 a $5,000.00, o déjalo en blanco."));
    $("#owner-loyalty-coupon-max")?.focus();
    return;
  }
  const min = parseMoneyInputCents($("#owner-loyalty-coupon-min").value, { allowEmpty: true });
  if (!min.valid || (min.cents !== null && min.cents > 500000)) {
    ownerLoyaltyFormState("#owner-loyalty-coupon-status", "#owner-loyalty-coupon-error", "", t("Enter a minimum fare from $0.00 to $5,000.00, or leave it blank.", "Escribe una tarifa mínima de $0.00 a $5,000.00, o déjala en blanco."));
    $("#owner-loyalty-coupon-min")?.focus();
    return;
  }
  const expiryRaw = $("#owner-loyalty-coupon-expiry").value;
  let expiresAt = null;
  if (expiryRaw) {
    const date = new Date(expiryRaw);
    if (!Number.isFinite(date.getTime()) || date.getTime() <= Date.now()) {
      ownerLoyaltyFormState("#owner-loyalty-coupon-status", "#owner-loyalty-coupon-error", "", t("Choose a future expiry date for this coupon.", "Elige una fecha de vencimiento futura para este cupón."));
      $("#owner-loyalty-coupon-expiry")?.focus();
      return;
    }
    expiresAt = date.toISOString();
  }
  const codeRaw = $("#owner-loyalty-coupon-code-input").value.trim().toUpperCase();
  if (codeRaw && !LOYALTY_COUPON_CODE_PATTERN.test(codeRaw)) {
    ownerLoyaltyFormState("#owner-loyalty-coupon-status", "#owner-loyalty-coupon-error", "", t("Use 4 to 24 letters, numbers, dashes, or underscores for the coupon code.", "Usa de 4 a 24 letras, números, guiones o guiones bajos para el código del cupón."));
    $("#owner-loyalty-coupon-code-input")?.focus();
    return;
  }
  const assign = $("#owner-loyalty-coupon-assign")?.checked === true && selectedLoyaltyRiderId ? selectedLoyaltyRiderId : null;
  ownerLoyaltyAction = "coupon";
  updateOwnerLoyaltyControls();
  ownerLoyaltyFormState("#owner-loyalty-coupon-status", "#owner-loyalty-coupon-error", t("Creating coupon…", "Creando cupón…"), "");
  try {
    const result = await bookingApi.adminCreateLoyaltyCoupon({
      riderId: assign,
      title,
      percentOff,
      maxDiscountCents: max.cents,
      minFareCents: min.cents ?? 0,
      expiresAt,
      code: codeRaw || null,
    });
    hidden("#owner-loyalty-error", true);
    hidden("#owner-loyalty-status", false);
    const audience = result.coupon.riderId
      ? t(`Assigned to ${result.coupon.riderName || "the selected rider"}`, `Asignado a ${result.coupon.riderName || "el pasajero seleccionado"}`)
      : t("Public promo code", "Código promocional público");
    text("#owner-loyalty-status", t(`Coupon ${result.coupon.code} created. ${audience}.`, `Cupón ${result.coupon.code} creado. ${audience}.`));
    ownerLoyaltyFormState("#owner-loyalty-coupon-status", "#owner-loyalty-coupon-error", t(`Coupon ${result.coupon.code} created.`, `Cupón ${result.coupon.code} creado.`), "");
    $("#owner-loyalty-coupon-form")?.reset();
    await loadOwnerLoyalty({ quiet: true, userId: selectedLoyaltyRiderId });
  } catch (error) {
    ownerLoyaltyFormState("#owner-loyalty-coupon-status", "#owner-loyalty-coupon-error", "", errorMessage(error, t("We couldn’t create the coupon. Check the details and try again.", "No pudimos crear el cupón. Revisa los datos e inténtalo de nuevo.")));
  } finally {
    ownerLoyaltyAction = null;
    updateOwnerLoyaltyControls();
  }
}

async function revokeOwnerLoyaltyCoupon(button) {
  const couponId = button?.dataset.ownerLoyaltyRevoke;
  if (!couponId || !pricingAdmin || !loyaltyEnabled || !bookingApi || !navigator.onLine || ownerLoyaltyAction) return;
  ownerLoyaltyAction = `revoke:${couponId}`;
  updateOwnerLoyaltyControls();
  renderOwnerLoyaltyCoupons();
  hidden("#owner-loyalty-error", true);
  hidden("#owner-loyalty-status", false);
  text("#owner-loyalty-status", t("Revoking coupon…", "Revocando cupón…"));
  try {
    await bookingApi.adminRevokeLoyaltyCoupon({ couponId });
    text("#owner-loyalty-status", t("Coupon revoked. It can no longer be applied to a ride.", "Cupón revocado. Ya no se puede aplicar a un viaje."));
    await loadOwnerLoyalty({ quiet: true, userId: selectedLoyaltyRiderId });
  } catch (error) {
    hidden("#owner-loyalty-status", true);
    hidden("#owner-loyalty-error", false);
    text("#owner-loyalty-error", errorMessage(error, t("We couldn’t revoke this coupon. Try again.", "No pudimos revocar este cupón. Inténtalo de nuevo.")));
  } finally {
    ownerLoyaltyAction = null;
    updateOwnerLoyaltyControls();
    renderOwnerLoyaltyCoupons();
  }
}

async function reviewOwnerCashAppPayment(button) {
  const action = button?.dataset.ownerCashAppAction;
  const kind = button?.dataset.ownerCashAppKind;
  const id = button?.dataset.ownerCashAppId;
  if (!button || button.disabled || ownerCashAppAction || !pricingAdmin || !bookingApi || !navigator.onLine) return;
  if (!["approve", "reject"].includes(action) || !["ride", "wallet_topup"].includes(kind) || !id) return;
  const row = ownerCashAppPayments.find((item) => item.id === id && item.kind === kind);
  if (!row) return;
  const approve = action === "approve";
  const provider = row.provider === "zelle" ? "Zelle" : row.provider === "venmo_manual" ? "Venmo" : "Cash App";
  const kindEn = kind === "wallet_topup" ? `${provider} wallet top-up` : `${provider} ride payment`;
  const kindEs = kind === "wallet_topup" ? `recarga de cartera por ${provider}` : `pago de viaje por ${provider}`;
  const amount = formatOwnerOperationsAmount(row);
  const confirmMessage = approve
    ? t(`Approve this ${kindEn} for ${amount} with reference ${row.reference}? This cannot be undone.`, `¿Aprobar este ${kindEs} por ${amount} con referencia ${row.reference}? Esta acción no se puede deshacer.`)
    : t(`Reject this ${kindEn} for ${amount} with reference ${row.reference}? The payment will be marked failed. This cannot be undone.`, `¿Rechazar este ${kindEs} por ${amount} con referencia ${row.reference}? El pago se marcará como fallido. Esta acción no se puede deshacer.`);
  if (!window.confirm(confirmMessage)) return;
  const sequence = ownerCashAppRequestSequence;
  ownerCashAppAction = { key: `${kind}:${id}`, action };
  hidden("#owner-cash-app-error", true);
  hidden("#owner-cash-app-status", false);
  text("#owner-cash-app-status", approve ? t(`Approving ${provider} payment…`, `Aprobando pago de ${provider}…`) : t(`Rejecting ${provider} payment…`, `Rechazando pago de ${provider}…`));
  updateOwnerCashAppControls();
  try {
    const result = await bookingApi.verifyAdminDirectPayment({ id, kind, approve });
    if (sequence !== ownerCashAppRequestSequence || !pricingAdmin) return;
    const verification = result.verification;
    text("#owner-cash-app-status", verification.approved
      ? verification.kind === "wallet_topup"
        ? t(`${provider} wallet top-up approved. The wallet was credited.`, `Recarga de cartera por ${provider} aprobada. La cartera recibió el crédito.`)
        : t(`${provider} ride payment approved. The ride is now with drivers.`, `Pago de viaje por ${provider} aprobado. El viaje ya está con los conductores.`)
      : t(`${provider} payment rejected.`, `Pago de ${provider} rechazado.`));
  } catch (error) {
    if (sequence !== ownerCashAppRequestSequence || !pricingAdmin) return;
    hidden("#owner-cash-app-status", true);
    hidden("#owner-cash-app-error", false);
    text("#owner-cash-app-error", errorMessage(error, t("The Cash App payment decision could not be saved. Try again.", "No se pudo guardar la decisión del pago de Cash App. Inténtalo de nuevo.")));
  } finally {
    if (sequence === ownerCashAppRequestSequence) {
      ownerCashAppAction = null;
      updateOwnerCashAppControls();
    }
  }
  if (sequence === ownerCashAppRequestSequence && pricingAdmin && navigator.onLine) {
    await loadOwnerCashAppPayments({ quiet: true });
  }
}

async function downloadAccountData() {
  if (isExportingAccount || !bookingApi || !navigator.onLine) return;
  const button = $("#account-export-button");
  isExportingAccount = true;
  if (button) button.disabled = true;
  hidden("#account-export-error", true);
  hidden("#account-export-status", false);
  text("#account-export-status", t("Preparing your data download…", "Preparando la descarga de tus datos…"));
  try {
    const data = await bookingApi.getAccountExport();
    downloadTextFile("steadlane-data-export.json", JSON.stringify(data, null, 2), "application/json");
    text("#account-export-status", t("Your data download is ready. Check your browser downloads.", "La descarga de tus datos está lista. Revisa las descargas de tu navegador."));
  } catch (error) {
    hidden("#account-export-status", true);
    hidden("#account-export-error", false);
    text("#account-export-error", errorMessage(error, t("We couldn’t prepare your data download. Try again.", "No pudimos preparar la descarga de tus datos. Inténtalo de nuevo.")));
  } finally {
    isExportingAccount = false;
    if (button) button.disabled = !navigator.onLine;
  }
}

async function loadHistory({ quiet = false } = {}) {
  if (!bookingApi || isLoadingHistory || !navigator.onLine) {
    if (!navigator.onLine && !quiet) {
      hidden("#history-loading", true);
      hidden("#history-empty", false);
      text("#history-empty", t("Connect to the internet to load your ride history.", "Conéctate a internet para cargar tu historial de viajes."));
    }
    return;
  }
  isLoadingHistory = true;
  const list = $("#history-list");
  if (!quiet) {
    hidden("#history-loading", false);
    hidden("#history-empty", true);
    hidden("#history-error", true);
    hidden("#history-retry-button", true);
    list.hidden = true;
  }

  try {
    const result = await bookingApi.listBookings();
    const bookings = normalizeBookings(result)
      .filter((booking) => signedInRole !== "driver" || booking.isOwnRequest)
      .sort(
      (left, right) => new Date(right.createdAt || right.pickupAt).getTime() - new Date(left.createdAt || left.pickupAt).getTime(),
      );
    historyBookings.clear();
    for (const booking of bookings) {
      if (typeof booking.id !== "string" || !booking.id) continue;
      historyBookings.set(booking.id, booking);
      if (!["authorization_pending", "capture_pending"].includes(booking.paymentStatus)) checkoutConfirmationPending.delete(booking.id);
    }
    const selectedSupportRide = $("#support-ride").value;
    syncSupportRideOptions(bookings);
    syncActiveRideSelection(bookings);
    if (currentBooking?.id) {
      const latestBooking = bookings.find((booking) => booking.id === currentBooking.id);
      if (latestBooking && (
        latestBooking.status !== currentBooking.status ||
        latestBooking.paymentStatus !== currentBooking.paymentStatus ||
        latestBooking.directPaymentStatus !== currentBooking.directPaymentStatus ||
        latestBooking.dispatchStatus !== currentBooking.dispatchStatus ||
        latestBooking.dispatchMessage !== currentBooking.dispatchMessage ||
        latestBooking.cancellationReason !== currentBooking.cancellationReason
      )) renderBookingStatus(latestBooking);
    }
    list.replaceChildren();
    const cancellableSeries = new Set();
    for (const booking of bookings) {
      const template = $("#ride-history-template");
      const fragment = template.content.cloneNode(true);
      fragment.querySelector("[data-history-pickup]").textContent = booking.pickupLabel || t("Pickup unavailable", "Recogida no disponible");
      fragment.querySelector("[data-history-destination]").textContent = booking.destinationLabel || t("Destination unavailable", "Destino no disponible");
      const time = fragment.querySelector("[data-history-time]");
      time.dateTime = booking.pickupAt || "";
      time.textContent = formatPickupTime(booking.pickupAt);
      fragment.querySelector("[data-history-passengers]").textContent = `${booking.passengerCount} ${booking.passengerCount === 1 ? t("passenger", "pasajero") : t("passengers", "pasajeros")}`;
      fragment.querySelector("[data-history-status]").textContent = historyStatus(booking.status, booking.driverOnOtherRideAt);
      displayTravelTime(fragment.querySelector("[data-travel-meter]"), booking);
      if (currentBooking?.id === booking.id) displayTravelTime($("#booking-meter"), booking);
      const historyTotal = fragment.querySelector("[data-history-total]");
      const historyDueCents = Number.isFinite(booking.amountDueCents) ? booking.amountDueCents : null;
      if (historyDueCents !== null && booking.loyaltyDiscountCents > 0) {
        historyTotal.textContent = t(`${formatCurrency(historyDueCents / 100, booking.currency)} after rewards (fare ${formatCurrency(booking.fareTotal, booking.currency)})`, `${formatCurrency(historyDueCents / 100, booking.currency)} después de recompensas (tarifa ${formatCurrency(booking.fareTotal, booking.currency)})`);
      } else if (historyDueCents !== null) {
        historyTotal.textContent = formatCurrency(historyDueCents / 100, booking.currency);
      } else {
        historyTotal.textContent = formatCurrency(booking.fareTotal, booking.currency);
      }
      fragment.querySelector("[data-history-payment]").textContent = historyPaymentCopy(booking);
      const historyItem = fragment.querySelector("li");
      historyItem.dataset.bookingId = booking.id;
      const normalizedStatus = String(booking.status || "").toLowerCase();
      const completed = normalizedStatus === "completed";
      const assigned = ["accepted", "assigned", "driver_en_route", "arrived", "in_progress", "completed"].includes(normalizedStatus);
      const bookAgainButton = fragment.querySelector("[data-history-book-again]");
      if (bookAgainButton) {
        const canBookAgain = ["completed", "cancelled", "declined"].includes(normalizedStatus) &&
          typeof booking.id === "string" && booking.id.length > 0 &&
          typeof booking.pickupLabel === "string" && booking.pickupLabel.trim().length > 0 &&
          typeof booking.destinationLabel === "string" && booking.destinationLabel.trim().length > 0;
        bookAgainButton.hidden = !canBookAgain;
        bookAgainButton.onclick = canBookAgain ? () => bookAgainFromHistory(booking) : null;
        bookAgainButton.setAttribute("aria-label", t(`Book again from ${booking.pickupLabel || "pickup"} to ${booking.destinationLabel || "destination"}`, `Reservar de nuevo de ${booking.pickupLabel || t("Pickup", "Recogida")} a ${booking.destinationLabel || t("Destination", "Destino")}`));
      }
      const receiptButton = fragment.querySelector("[data-history-receipt]");
      const receiptStatus = fragment.querySelector("[data-history-receipt-status]");
      if (receiptButton) {
        receiptButton.hidden = !completed;
        receiptButton.onclick = completed ? () => void copyRideReceipt(booking, receiptStatus) : null;
      }
      const emailReceiptButton = fragment.querySelector("[data-history-email-receipt]");
      if (emailReceiptButton) {
        emailReceiptButton.hidden = !completed;
        emailReceiptButton.onclick = completed ? () => void emailRideReceipt(booking, receiptStatus, emailReceiptButton) : null;
      }
      const savePickupButton = fragment.querySelector("[data-history-save-pickup]");
      if (savePickupButton) {
        savePickupButton.hidden = !completed;
        savePickupButton.dataset.bookingId = booking.id;
        savePickupButton.setAttribute("aria-label", t(`Save pickup: ${booking.pickupLabel || "pickup"}`, `Guardar recogida: ${booking.pickupLabel || t("Pickup", "Recogida")}`));
      }
      const saveDestinationButton = fragment.querySelector("[data-history-save-destination]");
      if (saveDestinationButton) {
        saveDestinationButton.hidden = !completed;
        saveDestinationButton.dataset.bookingId = booking.id;
        saveDestinationButton.setAttribute("aria-label", t(`Save destination: ${booking.destinationLabel || "destination"}`, `Guardar destino: ${booking.destinationLabel || t("Destination", "Destino")}`));
      }
      if (completed && !trackedCompletedBookingIds.has(booking.id)) {
        trackedCompletedBookingIds.add(booking.id);
        trackFunnelEvent("ride_completed");
      }
      const driverDetailsButton = fragment.querySelector("[data-history-driver-details]");
      driverDetailsButton.dataset.bookingId = booking.id;
      driverDetailsButton.hidden = !driverProfilesEnabled || !assigned;
      fragment.querySelector("[data-block-participant]").hidden = !completed || !booking.driverName;
      const ratingSection = fragment.querySelector("[data-ride-feedback]");
      const ratingForm = fragment.querySelector("[data-rating-form]");
      ratingSection.hidden = !driverFeedbackEnabled || !completed;
      ratingForm.hidden = booking.hasRated === true;
      const ratingStatus = fragment.querySelector("[data-rating-status]");
      if (booking.hasRated === true) {
        ratingStatus.hidden = false;
        ratingStatus.textContent = Number.isInteger(booking.myRatingStars)
          ? t(`You rated this ride ${booking.myRatingStars} out of 5 stars. Your comment is visible only to your assigned driver.`, `Calificaste este viaje con ${booking.myRatingStars} de 5 estrellas. Tu comentario solo lo ve tu conductor asignado.`)
          : t("Your rating was sent. Your comment is visible only to your assigned driver.", "Tu calificación se envió. Tu comentario solo lo ve tu conductor asignado.");
      }
      const tipSection = fragment.querySelector("[data-ride-tip]");
      tipSection.hidden = !driverTipsEnabled || !stripePaymentsOpen() || !completed;
      const tipButton = fragment.querySelector("[data-tip-open]");
      tipButton.dataset.bookingId = booking.id;
      const dispatch = fragment.querySelector("[data-history-dispatch]");
      const dispatchCopy = customerDispatchCopy(booking);
      dispatch.textContent = dispatchCopy;
      dispatch.hidden = !dispatchCopy;
      const payButton = fragment.querySelector("[data-history-pay]");
      payButton.hidden = !canStartCheckout(booking);
      payButton.disabled = !navigator.onLine || activeCheckoutBookingId === booking.id;
      payButton.textContent = checkoutButtonLabel(booking.paymentStatus, booking.paymentMethod);
      payButton.dataset.bookingId = booking.id;
      payButton.setAttribute("aria-label", t(`${checkoutButtonLabel(booking.paymentStatus, booking.paymentMethod)} for ride to ${booking.destinationLabel || "your destination"}`, `${checkoutButtonLabel(booking.paymentStatus, booking.paymentMethod)} para el viaje a ${booking.destinationLabel || t("your destination", "tu destino")}`));
      if (cancellationTerms(booking)) {
        const cancel = document.createElement("button");
        cancel.type = "button";
        cancel.className = "button button--quiet";
        cancel.textContent = t("Review cancellation", "Revisar cancelación");
        cancel.addEventListener("click", () => cancelAcceptedRide(booking, false, cancel));
        fragment.querySelector("[data-history-cancel-series]").after(cancel);
      }
      const cancelSeriesButton = fragment.querySelector("[data-history-cancel-series]");
      if (booking.recurringSeriesId && String(booking.status).toLowerCase() === "pending" && !cancellableSeries.has(booking.recurringSeriesId)) {
        cancellableSeries.add(booking.recurringSeriesId);
        cancelSeriesButton.dataset.seriesId = booking.recurringSeriesId;
        cancelSeriesButton.hidden = false;
      }
      list.append(fragment);
      if (tipStatusByBooking.has(booking.id)) {
        renderRideTipState(booking.id, tipStatusByBooking.get(booking.id));
      }
    }
    hidden("#history-loading", true);
    hidden("#history-error", true);
    hidden("#history-retry-button", true);
    list.hidden = bookings.length === 0;
    hidden("#history-empty", bookings.length > 0);
    if (!bookings.length) text("#history-empty", t("You don’t have any rides yet.", "Aún no tienes viajes."));
    if (!$("#passenger-support-panel").hidden && selectedSupportRide !== $("#support-ride").value) {
      void loadSupportHistory({ quiet: true });
    }
  } catch (error) {
    hidden("#history-loading", true);
    hidden("#history-empty", true);
    hidden("#history-error", false);
    hidden("#history-retry-button", false);
    text("#history-error", errorMessage(error, t("We couldn’t load your rides. Try again.", "No pudimos cargar tus viajes. Inténtalo de nuevo.")));
  } finally {
    isLoadingHistory = false;
  }
}

function rideReceiptText(booking) {
  return [
    t("Steadlane Ride Receipt", "Recibo de viaje de Steadlane"),
    t(`Ride ID: ${booking.id}`, `ID de viaje: ${booking.id}`),
    t(`Date: ${formatPickupTime(booking.pickupAt)}`, `Fecha: ${formatPickupTime(booking.pickupAt)}`),
    t(`From: ${booking.pickupLabel || "Pickup"}`, `Desde: ${booking.pickupLabel || t("Pickup", "Recogida")}`),
    t(`To: ${booking.destinationLabel || "Destination"}`, `Hasta: ${booking.destinationLabel || t("Destination", "Destino")}`),
    t(`Passengers: ${booking.passengerCount}`, `Pasajeros: ${booking.passengerCount}`),
    booking.driverName ? t(`Driver: ${booking.driverName}`, `Conductor: ${booking.driverName}`) : null,
    t(`Original fare: ${formatCurrency(booking.fareTotal, booking.currency)}`, `Tarifa original: ${formatCurrency(booking.fareTotal, booking.currency)}`),
    ...(Number.isSafeInteger(booking.loyaltyDiscountCents) && booking.loyaltyDiscountCents > 0 ? [
      t(`Rewards discount: −${formatCurrency(booking.loyaltyDiscountCents / 100, booking.currency)}`, `Descuento de recompensas: −${formatCurrency(booking.loyaltyDiscountCents / 100, booking.currency)}`),
      t(`Amount due with rewards: ${formatCurrency((Number.isSafeInteger(booking.amountDueCents) ? booking.amountDueCents : Math.max(0, Math.round(Number(booking.fareTotal) * 100) - booking.loyaltyDiscountCents)) / 100, booking.currency)}`, `Monto a pagar con recompensas: ${formatCurrency((Number.isSafeInteger(booking.amountDueCents) ? booking.amountDueCents : Math.max(0, Math.round(Number(booking.fareTotal) * 100) - booking.loyaltyDiscountCents)) / 100, booking.currency)}`),
    ] : []),
    ...(booking.extraTime && booking.status === "completed" ? [
      t(`Extra travel after grace: ${elapsedLabel(booking.extraSeconds)} at $0.30/min · ${formatCurrency(booking.extraCents / 100, booking.currency)}`, `Recorrido extra después de la cortesía: ${elapsedLabel(booking.extraSeconds)} a $0.30/min · ${formatCurrency(booking.extraCents / 100, booking.currency)}`),
      t(`Fare with extra time: ${formatCurrency(booking.fareTotal + booking.extraCents / 100, booking.currency)}`, `Tarifa con tiempo extra: ${formatCurrency(booking.fareTotal + booking.extraCents / 100, booking.currency)}`),
      t(`Extra payment: ${booking.extraRefund ? "Refunded " + formatCurrency(booking.extraRefund / 100, booking.currency) : booking.extraPaidAt ? "Paid" : booking.extraCents ? "Outstanding" : "None"}`, `Pago extra: ${booking.extraRefund ? t("Refunded ", "Reembolsado ") + formatCurrency(booking.extraRefund / 100, booking.currency) : booking.extraPaidAt ? t("Paid", "Pagado") : booking.extraCents ? t("Outstanding", "Pendiente") : t("None", "Ninguno")}`),
    ] : []),
    t(`Payment: ${historyPaymentCopy(booking)}`, `Pago: ${historyPaymentCopy(booking)}`),
  ].filter(Boolean).join("\n");
}

async function copyRideReceipt(booking, statusEl) {
  const textReceipt = rideReceiptText(booking);
  try {
    await navigator.clipboard.writeText(textReceipt);
    if (statusEl) {
      statusEl.hidden = false;
      statusEl.textContent = t("Receipt copied.", "Recibo copiado.");
    }
  } catch {
    const opened = openReceiptFallback(textReceipt);
    if (statusEl) {
      statusEl.hidden = false;
      statusEl.textContent = opened
        ? t("Copy failed. Copy the receipt text from the receipt window.", "No se pudo copiar. Copia el texto del recibo desde la ventana del recibo.")
        : t("Copy failed. Your browser could not open the receipt window.", "No se pudo copiar. Tu navegador no pudo abrir la ventana del recibo.");
    }
  }
}

async function emailRideReceipt(booking, statusEl, button) {
  if (!booking?.id || !bookingApi || button?.disabled || !navigator.onLine) return;
  if (button) button.disabled = true;
  if (statusEl) {
    statusEl.hidden = false;
    statusEl.textContent = t("Sending your receipt by email…", "Enviando tu recibo por correo…");
  }
  try {
    await bookingApi.emailBookingReceipt({ bookingId: booking.id });
    if (statusEl) {
      statusEl.hidden = false;
      statusEl.textContent = t("Receipt sent to the email address on your account.", "Recibo enviado a la dirección de correo de tu cuenta.");
    }
  } catch (error) {
    if (error?.code === "email_not_configured" || error?.status === 503) {
      const opened = openReceiptFallback(rideReceiptText(booking));
      if (statusEl) {
        statusEl.hidden = false;
        statusEl.textContent = opened
          ? t("Email is not set up yet. Copy or save your receipt from this window.", "El correo aún no está configurado. Copia o guarda tu recibo desde esta ventana.")
          : t("Email is not set up yet. Use Copy receipt instead.", "El correo aún no está configurado. Usa Copiar recibo en su lugar.");
      }
    } else if (statusEl) {
      statusEl.hidden = false;
      statusEl.textContent = errorMessage(error, t("We couldn’t email your receipt. Try Copy receipt instead.", "No pudimos enviar tu recibo por correo. Prueba Copiar recibo en su lugar."));
    }
  } finally {
    if (button) button.disabled = !navigator.onLine;
  }
}

function openReceiptFallback(textReceipt) {
  const dialog = $("#receipt-dialog");
  const field = $("#receipt-dialog-text");
  if (!dialog || !field) return false;
  field.value = textReceipt;
  if (!dialog.open) {
    try {
      dialog.showModal();
    } catch {
      return false;
    }
  }
  field.focus();
  field.select();
  return true;
}

function applySavedPlaceToField(kind, stop) {
  const input = addressInput(kind);
  if (!input || !stop || typeof stop !== "object") return;
  const label = typeof stop.label === "string" ? stop.label.trim() : "";
  const lat = Number(stop.latitude);
  const lon = Number(stop.longitude);
  const hasCoords = Number.isFinite(lat) && Number.isFinite(lon) && lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180;
  input.value = label;
  input.setCustomValidity("");
  input.removeAttribute("aria-invalid");
  clearAutocomplete(kind);
  selectedPlaces[kind] = hasCoords && label
    ? { placeId: typeof stop.placeId === "string" ? stop.placeId : null, label, latitude: lat, longitude: lon }
    : null;
}

function clearRebookSource() {
  rebookSource = null;
}

function clearSavedRebookPlaces() {
  for (const kind of addressKinds) {
    if (selectedPlaces[kind]?.savedRebook === true) selectedPlaces[kind] = null;
  }
}

function applyRebookPlace(kind, label) {
  const input = addressInput(kind);
  const cleanLabel = typeof label === "string" ? label.trim() : "";
  if (!input || !cleanLabel) return false;
  input.value = cleanLabel;
  input.setCustomValidity("");
  input.removeAttribute("aria-invalid");
  clearAutocomplete(kind);
  selectedPlaces[kind] = { placeId: null, label: cleanLabel, latitude: null, longitude: null, savedRebook: true };
  syncCvgPickupHint();
  return true;
}

function bookAgainFromHistory(booking) {
  if (!booking?.id) return;
  const pickupLabel = typeof booking.pickupLabel === "string" ? booking.pickupLabel.trim() : "";
  const destinationLabel = typeof booking.destinationLabel === "string" ? booking.destinationLabel.trim() : "";
  if (!pickupLabel || !destinationLabel) {
    showPassengerPanel("booking");
    syncNavigationUrl({ push: true, clearHash: true });
    routeStatus.textContent = t("This ride has no saved pickup or destination. Enter the addresses above.", "Este viaje no tiene recogida ni destino guardados. Escribe las direcciones arriba.");
    pickupInput.focus();
    return;
  }
  const stops = Array.isArray(booking.stops) ? booking.stops.slice(0, stopIndexes.length) : [];
  for (const index of stopIndexes) {
    const field = $(`#stop-field-${index}`);
    if (field) field.hidden = true;
    selectedPlaces[`stop-${index}`] = null;
    const input = addressInput(`stop-${index}`);
    if (input) input.value = "";
    clearAutocomplete(`stop-${index}`);
  }
  applyRebookPlace("pickup", pickupLabel);
  applyRebookPlace("destination", destinationLabel);
  let loadedStops = 0;
  stops.forEach((stop, i) => {
    const idx = stopIndexes[i];
    const label = typeof stop?.label === "string" ? stop.label.trim() : "";
    const lat = Number(stop?.latitude);
    const lon = Number(stop?.longitude);
    if (!label || !Number.isFinite(lat) || !Number.isFinite(lon)) return;
    const field = $(`#stop-field-${idx}`);
    if (field) field.hidden = false;
    applySavedPlaceToField(`stop-${idx}`, stop);
    loadedStops += 1;
  });
  $("#add-stop-button").hidden = stopIndexes.every((index) => !$(`#stop-field-${index}`).hidden);
  rebookSource = { bookingId: booking.id, pickupLabel, destinationLabel, stopCount: loadedStops };
  if (Number.isInteger(booking.passengerCount)) {
    passengersInput.value = String(Math.max(1, Math.min(6, booking.passengerCount)));
  }
  invalidateRouteAndQuote(t("Route pre-filled from a past ride. Choose a pickup time and get a fresh fare estimate.", "Ruta completada desde un viaje anterior. Elige una hora de recogida y obtén un estimado de tarifa nuevo."));
  showPassengerPanel("booking");
  syncNavigationUrl({ push: true, clearHash: true });
  pickupTimeInput.focus();
  routeStatus.textContent = t("Past ride loaded. Choose a pickup time and check the updated fare estimate.", "Viaje anterior cargado. Elige una hora de recogida y revisa el estimado de tarifa actualizado.");
}

async function handleCancelSeries(event) {
  const button = event.target.closest("[data-history-cancel-series]");
  const seriesId = button?.dataset.seriesId;
  if (!button || !seriesId || button.disabled || !navigator.onLine || !bookingApi) return;
  button.disabled = true;
  const feedback = button.parentElement.querySelector("[data-history-series-feedback]");
  if (feedback) {
    feedback.hidden = false;
    feedback.textContent = t("Cancelling remaining weekly requests…", "Cancelando las solicitudes semanales restantes…");
  }
  try {
    await bookingApi.cancelRecurringBooking({ seriesId });
    if (feedback) feedback.textContent = t("Remaining weekly requests cancelled.", "Se cancelaron las solicitudes semanales restantes.");
    await loadHistory({ quiet: true });
  } catch (error) {
    if (feedback) feedback.textContent = errorMessage(error, t("We couldn’t cancel the remaining weekly requests. Refresh and try again.", "No pudimos cancelar las solicitudes semanales restantes. Actualiza e inténtalo de nuevo."));
    button.disabled = false;
  }
}

async function handleHistoryPay(event) {
  const button = event.target.closest("[data-history-pay]");
  const bookingId = button?.dataset.bookingId;
  if (!button || !bookingId || button.disabled) return;
  const feedback = button.parentElement.querySelector("[data-history-payment-feedback]");
  await startCheckout({ bookingId, button, feedback });
}

function assignedDriverProfileAllowed(booking) {
  return driverProfilesEnabled && isCustomerMode() &&
    ["accepted", "assigned", "driver_en_route", "arrived", "in_progress", "completed"].includes(
      String(booking?.status || "").toLowerCase(),
    );
}

async function loadAssignedDriverProfile(bookingId) {
  const booking = historyBookings.get(bookingId);
  if (!bookingId || !bookingApi || !navigator.onLine || !assignedDriverProfileAllowed(booking)) return;
  const dialog = $("#assigned-driver-profile-dialog");
  const sequence = ++assignedDriverRequestSequence;
  activeAssignedDriverBookingId = bookingId;
  for (const selector of [
    "#assigned-driver-dialog-name", "#assigned-driver-dialog-vehicle", "#assigned-driver-dialog-plate",
    "#assigned-driver-dialog-hometown", "#assigned-driver-dialog-languages", "#assigned-driver-dialog-story",
    "#assigned-driver-dialog-error",
  ]) text(selector, "");
  $("#assigned-driver-dialog-photo").removeAttribute("src");
  hidden("#assigned-driver-dialog-photo", true);
  hidden("#assigned-driver-dialog-content", true);
  hidden("#assigned-driver-dialog-details", true);
  hidden("#assigned-driver-dialog-error", true);
  hidden("#assigned-driver-dialog-retry", true);
  hidden("#assigned-driver-dialog-loading", false);
  if (!dialog.open) dialog.showModal();
  $("#assigned-driver-dialog-retry").dataset.bookingId = bookingId;
  try {
    const result = await bookingApi.getAssignedDriverProfile({ bookingId });
    if (
      sequence !== assignedDriverRequestSequence ||
      activeAssignedDriverBookingId !== bookingId ||
      !isCustomerMode()
    ) return;
    const profile = result?.profile;
    const vehicle = profile?.vehicle;
    if (
      !profile || typeof profile !== "object" ||
      typeof profile.displayName !== "string" ||
      !vehicle || typeof vehicle !== "object"
    ) throw new Error(t("Assigned driver details are incomplete.", "Los datos del conductor asignado están incompletos."));
    text("#assigned-driver-dialog-name", profile.displayName);
    text("#assigned-driver-dialog-vehicle", [vehicle.color, vehicle.make, vehicle.model]
      .filter((part) => typeof part === "string" && part.trim())
      .join(" ") || t("Vehicle details unavailable", "Datos del vehículo no disponibles"));
    text("#assigned-driver-dialog-plate", typeof profile.licensePlate === "string" && profile.licensePlate.trim()
      ? t("License plate: ", "Placa: ") + profile.licensePlate
      : t("License plate unavailable", "Placa no disponible"));
    text("#assigned-driver-dialog-hometown", profile.hometown || t("Not provided", "No proporcionado"));
    text("#assigned-driver-dialog-languages", Array.isArray(profile.languages) && profile.languages.length
      ? profile.languages.join(", ")
      : t("Not provided", "No proporcionado"));
    text("#assigned-driver-dialog-story", profile.drivingStory || t("No driving story shared.", "No se compartió una historia de conducción."));
    if (typeof profile.photoUrl === "string" && supabaseProjectUrl) {
      let photoUrl;
      try {
        photoUrl = new URL(profile.photoUrl);
      } catch {
        photoUrl = null;
      }
      if (photoUrl?.protocol === "https:" && photoUrl.origin === new URL(supabaseProjectUrl).origin) {
        const photo = $("#assigned-driver-dialog-photo");
        photo.src = photoUrl.href;
        photo.alt = t("Photo of ", "Foto de ") + profile.displayName;
        photo.hidden = false;
      }
    }
    hidden("#assigned-driver-dialog-loading", true);
    hidden("#assigned-driver-dialog-content", false);
    hidden("#assigned-driver-dialog-details", false);
  } catch (error) {
    if (sequence !== assignedDriverRequestSequence || activeAssignedDriverBookingId !== bookingId) return;
    hidden("#assigned-driver-dialog-loading", true);
    hidden("#assigned-driver-dialog-error", false);
    text("#assigned-driver-dialog-error", errorMessage(error, t("We couldn’t load the assigned driver details.", "No pudimos cargar los datos del conductor asignado.")));
    hidden("#assigned-driver-dialog-retry", false);
  }
}

async function blockRideParticipant(button) {
  const row = button.closest("[data-booking-id]");
  const bookingId = row?.dataset.bookingId;
  const status = row?.querySelector("[data-block-status]");
  if (!bookingId || !status || !bookingApi || !navigator.onLine) return;
  if (!window.confirm(t("Block this person from future rides?", "¿Bloquear a esta persona para viajes futuros?"))) return;
  button.disabled = true;
  status.hidden = false;
  try {
    await bookingApi.blockParticipant({ bookingId });
    status.textContent = t("Participant blocked.", "Participante bloqueado.");
  } catch (error) {
    status.textContent = errorMessage(error, t("Could not block this participant.", "No se pudo bloquear a este participante."));
    button.disabled = false;
  }
}

async function submitRiderRatingForm(event) {
  event.preventDefault();
  const form = event.target;
  const row = form.closest("[data-booking-id]");
  const bookingId = row?.dataset.bookingId;
  const status = row?.querySelector("[data-block-status]");
  const button = form.querySelector("button[type=submit]");
  if (!bookingId || !status || !bookingApi || !navigator.onLine || !form.reportValidity()) return;
  button.disabled = true;
  status.hidden = false;
  try {
    await bookingApi.submitRiderRating({ bookingId, rating: Number(form.elements.rating.value), comment: form.elements.comment.value });
    riderRatingStates.set(bookingId, { rated: true });
    form.hidden = true;
    status.textContent = t("Rider rating sent.", "Calificación del pasajero enviada.");
  } catch (error) {
    status.textContent = errorMessage(error, t("Could not send the rider rating.", "No se pudo enviar la calificación del pasajero."));
    button.disabled = false;
  }
}

async function submitRideRatingForm(event) {
  const form = event.target.closest("[data-rating-form]");
  if (!form) return;
  event.preventDefault();
  const historyItem = form.closest(".history-item");
  const bookingId = historyItem?.dataset.bookingId;
  const booking = historyBookings.get(bookingId);
  if (
    !bookingId || !booking || !bookingApi || !navigator.onLine ||
    !driverFeedbackEnabled || !isCustomerMode() ||
    String(booking.status).toLowerCase() !== "completed" ||
    booking.hasRated === true
  ) return;
  const starsInput = form.querySelector("input[name='stars']:checked");
  const commentInput = form.querySelector("textarea[name='comment']");
  const error = form.querySelector("[data-rating-error]");
  const status = form.querySelector("[data-rating-status]");
  if (!starsInput || !Number.isInteger(Number(starsInput.value)) || Number(starsInput.value) < 1 || Number(starsInput.value) > 5) {
    error.hidden = false;
    error.textContent = t("Choose a rating from one to five stars.", "Elige una calificación de una a cinco estrellas.");
    form.querySelector("input[name='stars']")?.focus();
    return;
  }
  const comment = commentInput.value.trim();
  if (comment.length > 1000) {
    error.hidden = false;
    error.textContent = t("Keep your private comment to 1,000 characters or fewer.", "Usa un comentario privado de 1,000 caracteres o menos.");
    commentInput.focus();
    return;
  }
  const submit = form.querySelector("[data-rating-submit]");
  submit.disabled = true;
  error.hidden = true;
  status.hidden = false;
  status.textContent = t("Sending your private rating…", "Enviando tu calificación privada…");
  try {
    const result = await bookingApi.submitRideRating({
      bookingId,
      stars: Number(starsInput.value),
      comment,
    });
    if (!result?.rating || !Number.isInteger(result.rating.stars)) {
      throw new Error(t("The rating could not be confirmed.", "No se pudo confirmar la calificación."));
    }
    booking.hasRated = true;
    booking.myRatingStars = result.rating.stars;
    status.textContent = t("Rating sent. Your score contributes to the public average; only your assigned driver can see your comment.", "Calificación enviada. Tu puntaje suma al promedio público; solo tu conductor asignado puede ver tu comentario.");
    form.hidden = true;
    await loadHistory({ quiet: true });
  } catch (requestError) {
    error.hidden = false;
    error.textContent = errorMessage(requestError, t("We couldn’t send your rating. Try again.", "No pudimos enviar tu calificación. Inténtalo de nuevo."));
    status.hidden = true;
    submit.disabled = false;
  }
}

function rideTipCopy(tip) {
  const status = String(tip?.status || "").toLowerCase();
  if (status === "transferred") {
    const amountCopy = Number.isSafeInteger(tip.amountCents) && tip.amountCents >= 0
      ? t("Tip of ", "Propina de ") + formatCurrency(tip.amountCents / 100) + t(" was transferred. ", " fue transferida. ")
      : t("Your tip was transferred. ", "Tu propina fue transferida. ");
    return amountCopy + t("The full tip amount goes to your driver.", "El monto completo de la propina va a tu conductor.");
  }
  if (status === "transfer_pending") {
    return t("Stripe confirmed the tip. The full amount is being transferred to your driver.", "Stripe confirmó la propina. El monto completo se está transfiriendo a tu conductor.");
  }
  if (status === "pending") {
    return t("This tip payment is still pending. Continue with the same card form or refresh its status.", "Este pago de propina sigue pendiente. Continúa con el mismo formulario de tarjeta o actualiza su estado.");
  }
  if (status === "failed") {
    return t("Stripe did not complete the previous tip. You can try a new tip amount.", "Stripe no completó la propina anterior. Puedes intentar con un monto de propina nuevo.");
  }
  if (status === "refunded") {
    return t("This tip was refunded. No additional tip was submitted.", "Esta propina fue reembolsada. No se envió una propina adicional.");
  }
  if (status === "reconciliation_required") {
    return t("This tip needs review. Do not pay again; contact Steadlane support.", "Esta propina necesita revisión. No pagues de nuevo; contacta al soporte de Steadlane.");
  }
  return t("Tip status is unavailable. Refresh before trying another payment.", "El estado de la propina no está disponible. Actualiza antes de intentar otro pago.");
}

function renderRideTipState(bookingId, tip) {
  const item = [...$("#history-list").children].find((row) => row.dataset.bookingId === bookingId);
  if (!item) return;
  const section = item.querySelector("[data-ride-tip]");
  const openButton = section.querySelector("[data-tip-open]");
  const form = section.querySelector("[data-tip-form]");
  const status = section.querySelector("[data-tip-status]");
  const error = section.querySelector("[data-tip-error]");
  const tipState = tip?.tip ?? tip ?? null;
  if (!tipState) {
    openButton.hidden = true;
    form.hidden = false;
    status.hidden = true;
    error.hidden = true;
    form.querySelector("[data-tip-submit]").disabled = !navigator.onLine;
    return;
  }
  const normalized = String(tipState.status || "").toLowerCase();
  status.hidden = false;
  status.textContent = rideTipCopy(tipState);
  form.hidden = true;
  error.hidden = true;
  const canRetry = normalized === "failed";
  const canResume = normalized === "pending";
  const canRefresh = ["transfer_pending", "refunded", "reconciliation_required"].includes(normalized);
  openButton.hidden = !canRetry && !canResume && !canRefresh;
  openButton.textContent = canRetry ? t("Try another tip", "Intentar con otra propina")
    : canResume ? t("Continue tip payment", "Continuar pago de propina")
      : t("Refresh tip status", "Actualizar estado de la propina");
  openButton.dataset.tipRefreshOnly = String(canRefresh);
}

async function refreshRideTip(bookingId, { quiet = false } = {}) {
  const booking = historyBookings.get(bookingId);
  if (
    !booking || !bookingApi || !navigator.onLine || !driverTipsEnabled ||
    !stripePaymentsOpen() || !isCustomerMode() || String(booking.status).toLowerCase() !== "completed"
  ) return null;
  try {
    const result = await bookingApi.getBookingTip({ bookingId });
    const serverTip = result?.tip ?? null;
    const localTip = tipStatusByBooking.get(bookingId);
    const tip = localTip?.status === "transfer_pending" && serverTip?.status === "pending"
      ? localTip
      : serverTip;
    tipStatusByBooking.set(bookingId, tip);
    renderRideTipState(bookingId, tip);
    return tip;
  } catch (error) {
    const item = [...$("#history-list").children].find((row) => row.dataset.bookingId === bookingId);
    if (item && !quiet) {
      const output = item.querySelector("[data-tip-error]");
      output.hidden = false;
      output.textContent = errorMessage(error, t("We couldn’t check tip status. Refresh and try again.", "No pudimos revisar el estado de la propina. Actualiza e inténtalo de nuevo."));
    }
    return null;
  }
}

async function openRideTip(button) {
  const bookingId = button?.dataset.bookingId;
  const booking = historyBookings.get(bookingId);
  if (
    !bookingId || !booking || !driverTipsEnabled || !isCustomerMode() ||
    !stripePaymentsOpen() || String(booking.status).toLowerCase() !== "completed" || !bookingApi || !navigator.onLine ||
    tipRequestInFlight.has(bookingId)
  ) return;
  const item = button.closest(".history-item");
  const status = item.querySelector("[data-tip-status]");
  const error = item.querySelector("[data-tip-error]");
  const form = item.querySelector("[data-tip-form]");
  if (button.dataset.tipRefreshOnly === "true") {
    button.disabled = true;
    await refreshRideTip(bookingId);
    button.disabled = false;
    return;
  }
  const knownTip = tipStatusByBooking.get(bookingId);
  if (knownTip?.status === "failed") {
    button.hidden = true;
    form.hidden = false;
    status.hidden = true;
    error.hidden = true;
    form.querySelector("input[name='amount']").focus();
    return;
  }
  if (knownTip?.status === "pending" && Number.isSafeInteger(knownTip.amountCents)) {
    const submit = form.querySelector("[data-tip-submit]");
    tipRequestInFlight.add(bookingId);
    button.disabled = true;
    error.hidden = true;
    status.hidden = false;
    status.textContent = t("Opening the same pending Stripe test payment…", "Abriendo el mismo pago de prueba pendiente de Stripe…");
    submit.disabled = true;
    try {
      await openTipCardForm({ bookingId, amountCents: knownTip.amountCents, submit, status, error });
    } catch (requestError) {
      activeCheckoutBookingId = null;
      error.hidden = false;
      error.textContent = errorMessage(requestError, t("We couldn’t reopen the pending tip form. Refresh tip status before trying again.", "No pudimos reabrir el formulario de propina pendiente. Actualiza el estado de la propina antes de intentarlo de nuevo."));
      status.hidden = true;
      submit.disabled = false;
    } finally {
      tipRequestInFlight.delete(bookingId);
      button.disabled = false;
    }
    return;
  }
  button.disabled = true;
  tipRequestInFlight.add(bookingId);
  error.hidden = true;
  status.hidden = false;
  status.textContent = t("Checking whether a tip was already sent…", "Revisando si ya se envió una propina…");
  try {
    const existing = await bookingApi.getBookingTip({ bookingId });
    tipStatusByBooking.set(bookingId, existing?.tip ?? null);
    if (existing?.tip) {
      renderRideTipState(bookingId, existing.tip);
      if (existing.tip.status === "pending") {
        const submit = form.querySelector("[data-tip-submit]");
        await openTipCardForm({ bookingId, amountCents: existing.tip.amountCents, submit, status, error });
      }
      return;
    }
    button.hidden = true;
    form.hidden = false;
    status.hidden = true;
    form.querySelector("input[name='amount']").focus();
  } catch (requestError) {
    status.hidden = true;
    error.hidden = false;
    error.textContent = errorMessage(requestError, t("We couldn’t check tip status. Try again.", "No pudimos revisar el estado de la propina. Inténtalo de nuevo."));
  } finally {
    tipRequestInFlight.delete(bookingId);
    button.disabled = false;
  }
}

async function openTipCardForm({ bookingId, amountCents, submit, status, error }) {
  if (!stripePaymentsOpen() || !driverTipsEnabled || !isCustomerMode()) {
    throw new Error(t("Tips are not available until test-mode card payments are configured.", "Las propinas no están disponibles hasta que se configuren los pagos con tarjeta en modo de prueba."));
  }
  const result = await bookingApi.createTipPaymentIntent({ bookingId, amountCents });
  const payment = result?.payment;
  if (!validateCardPayment(payment, amountCents) || !isUuidValue(payment.tipId)) {
    throw new Error(t("This tip is not confirmed to be a Stripe test payment. No card form was opened.", "No se confirma que esta propina sea un pago de prueba de Stripe. No se abrió ningún formulario de tarjeta."));
  }
  activeCheckoutBookingId = bookingId;
  await mountEmbeddedPayment({
    payment,
    bookingId,
    purpose: "tip",
    button: submit,
    feedback: status,
    tipId: payment.tipId,
    expectedAmountCents: amountCents,
  });
}

async function submitRideTipForm(event) {
  const form = event.target.closest("[data-tip-form]");
  if (!form) return;
  event.preventDefault();
  const bookingId = form.closest(".history-item")?.dataset.bookingId;
  const booking = historyBookings.get(bookingId);
  if (
    !bookingId || !booking || !bookingApi || !navigator.onLine ||
    !driverTipsEnabled || !stripePaymentsOpen() || !isCustomerMode() ||
    String(booking.status).toLowerCase() !== "completed" ||
    tipRequestInFlight.has(bookingId)
  ) return;
  const input = form.querySelector("input[name='amount']");
  const amountCents = Math.round(Number(input.value) * 100);
  const error = form.closest("[data-ride-tip]").querySelector("[data-tip-error]");
  const status = form.closest("[data-ride-tip]").querySelector("[data-tip-status]");
  if (
    !Number.isFinite(Number(input.value)) ||
    !input.checkValidity() ||
    !Number.isSafeInteger(amountCents) || amountCents < 50 || amountCents > 10_000
  ) {
    input.reportValidity();
    return;
  }
  tipRequestInFlight.add(bookingId);
  const submit = form.querySelector("[data-tip-submit]");
  submit.disabled = true;
  error.hidden = true;
  status.hidden = false;
  status.textContent = t("Opening Stripe’s test card form…", "Abriendo el formulario de tarjeta de prueba de Stripe…");
  try {
    await openTipCardForm({ bookingId, amountCents, submit, status, error });
  } catch (requestError) {
    activeCheckoutBookingId = null;
    error.hidden = false;
    error.textContent = errorMessage(requestError, t("We couldn’t open the secure tip form. Check tip status before trying again.", "No pudimos abrir el formulario seguro de propina. Revisa el estado de la propina antes de intentarlo de nuevo."));
    status.hidden = true;
    submit.disabled = false;
  } finally {
    tipRequestInFlight.delete(bookingId);
  }
}

function bookingRouteEndpoints(booking) {
  let geometry = booking?.routeGeometry;
  if (typeof geometry === "string") {
    try {
      geometry = JSON.parse(geometry);
    } catch {
      geometry = null;
    }
  }
  const coordinates = geometry?.type === "LineString" ? geometry.coordinates : null;
  if (!Array.isArray(coordinates) || coordinates.length < 2) return null;
  const readPoint = (coordinate) => {
    if (!Array.isArray(coordinate) || coordinate.length < 2) return null;
    const longitude = Number(coordinate[0]);
    const latitude = Number(coordinate[1]);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) return null;
    return { latitude, longitude };
  };
  const pickup = readPoint(coordinates[0]);
  const destination = readPoint(coordinates[coordinates.length - 1]);
  return pickup && destination ? { pickup, destination } : null;
}

function openHistoryPlaceDialog(button) {
  const dialog = $("#save-history-place-dialog");
  if (!dialog) return;
  const bookingId = button.dataset.bookingId || button.closest(".history-item")?.dataset.bookingId;
  const booking = historyBookings.get(bookingId);
  if (!booking || String(booking.status || "").toLowerCase() !== "completed") return;
  const kind = button.hasAttribute("data-history-save-pickup") ? "pickup" : "destination";
  const endpoints = bookingRouteEndpoints(booking);
  const address = (kind === "pickup" ? booking.pickupLabel : booking.destinationLabel) || "";
  historyPlaceSave = { bookingId, kind, point: endpoints ? endpoints[kind] : null, returnFocus: button };
  historyPlaceSaveBusy = false;
  const addressEl = $("#save-history-place-address");
  addressEl.textContent = t(
    `${kind === "pickup" ? "Pickup" : "Destination"}: ${address || "Address unavailable"}`,
    `${kind === "pickup" ? "Recogida" : "Destino"}: ${address || "Dirección no disponible"}`,
  );
  const labelInput = $("#save-history-place-label");
  const errorEl = $("#save-history-place-error");
  const statusEl = $("#save-history-place-status");
  const saveButton = $("#save-history-place-save");
  const cancelButton = $("#save-history-place-cancel");
  labelInput.value = "";
  labelInput.disabled = false;
  saveButton.disabled = false;
  cancelButton.disabled = false;
  setFormError(errorEl, "");
  statusEl.hidden = true;
  if (!dialog.open) {
    try {
      dialog.showModal();
    } catch {
      historyPlaceSave = null;
      return;
    }
  }
  labelInput.focus();
}

function closeHistoryPlaceDialog() {
  const dialog = $("#save-history-place-dialog");
  if (dialog?.open) dialog.close();
}

async function saveHistoryPlace() {
  const dialog = $("#save-history-place-dialog");
  const request = historyPlaceSave;
  if (!dialog?.open || !request || historyPlaceSaveBusy) return;
  const labelInput = $("#save-history-place-label");
  const errorEl = $("#save-history-place-error");
  const statusEl = $("#save-history-place-status");
  const saveButton = $("#save-history-place-save");
  const label = labelInput.value.trim();
  setFormError(errorEl, "");
  statusEl.hidden = true;
  const labelError = validateSavedPlaceLabel(label);
  if (labelError) {
    setFormError(errorEl, labelError);
    labelInput.focus();
    return;
  }
  if (!request.point) {
    setFormError(errorEl, t("This ride does not have saved route details. Search for the address instead.", "Este viaje no tiene detalles de ruta guardados. Busca la dirección en su lugar."));
    labelInput.focus();
    return;
  }
  if (!navigator.onLine) {
    setFormError(errorEl, t("Connect to the internet to save this place.", "Conéctate a internet para guardar este lugar."));
    return;
  }
  if (!bookingApi) {
    setFormError(errorEl, t("Favorite places are not ready yet. Try again in a moment.", "Los lugares favoritos aún no están listos. Inténtalo en un momento."));
    return;
  }
  historyPlaceSaveBusy = true;
  labelInput.disabled = true;
  saveButton.disabled = true;
  statusEl.hidden = false;
  statusEl.textContent = t("Looking up this address…", "Buscando esta dirección…");
  try {
    const resolved = await bookingApi.lookupCoordinates(request.point.latitude, request.point.longitude);
    if (historyPlaceSave !== request || !dialog.open) return;
    const result = saveNamedSavedPlace({ placeId: resolved.placeId, label: resolved.label }, label);
    if (result.error) {
      setFormError(errorEl, result.error);
      statusEl.hidden = true;
      labelInput.disabled = false;
      saveButton.disabled = false;
      if (result.focusLabel) labelInput.focus();
      return;
    }
    setSavedPlacesStatus(result.updated
      ? t(`Updated favorite “${result.place.name}”.`, `Se actualizó el favorito “${result.place.name}”.`)
      : t(`Saved “${result.place.name}”.`, `Se guardó “${result.place.name}”.`));
    const row = [...$$("#history-list .history-item")].find((item) => item.dataset.bookingId === request.bookingId);
    const rowStatus = row?.querySelector("[data-history-place-status]");
    if (rowStatus) {
      const kindLabel = request.kind === "pickup" ? t("pickup", "recogida") : t("destination", "destino");
      rowStatus.hidden = false;
      rowStatus.textContent = result.updated
        ? t(`Updated “${result.place.name}” as a ${kindLabel}.`, `Se actualizó “${result.place.name}” como ${kindLabel}.`)
        : t(`Saved “${result.place.name}” as a ${kindLabel}.`, `Se guardó “${result.place.name}” como ${kindLabel}.`);
    }
    dialog.close();
  } catch (error) {
    if (historyPlaceSave !== request) return;
    statusEl.hidden = true;
    labelInput.disabled = false;
    saveButton.disabled = false;
    setFormError(errorEl, errorMessage(error, t("We couldn’t look up this address. Check your connection and try again.", "No pudimos buscar esta dirección. Revisa tu conexión e inténtalo de nuevo.")));
  } finally {
    if (historyPlaceSave === request) {
      historyPlaceSaveBusy = false;
      if (dialog.open) {
        labelInput.disabled = false;
        saveButton.disabled = false;
        statusEl.hidden = true;
      }
    }
  }
}

async function handleHistoryAction(event) {
  const savePlaceButton = event.target.closest("[data-history-save-pickup], [data-history-save-destination]");
  if (savePlaceButton && !savePlaceButton.hidden) {
    openHistoryPlaceDialog(savePlaceButton);
    return;
  }
  const driverButton = event.target.closest("[data-history-driver-details]");
  if (driverButton && !driverButton.hidden) {
    const status = driverButton.parentElement.querySelector("[data-history-driver-details-status]");
    status.hidden = false;
    status.textContent = t("Loading assigned driver details…", "Cargando datos del conductor asignado…");
    driverButton.disabled = true;
    await loadAssignedDriverProfile(driverButton.dataset.bookingId);
    driverButton.disabled = false;
    if (!$("#assigned-driver-dialog-error").hidden) {
      status.textContent = $("#assigned-driver-dialog-error").textContent;
    } else {
      status.hidden = true;
    }
    return;
  }
  const tipButton = event.target.closest("[data-tip-open]");
  if (tipButton && !tipButton.disabled) {
    await openRideTip(tipButton);
    return;
  }
  if (event.target.closest("[data-history-pay]")) {
    await handleHistoryPay(event);
    return;
  }
  await handleCancelSeries(event);
}

function nextLifecycleLabel(status) {
  return {
    driver_en_route: t("Mark driver on the way", "Marcar conductor en camino"),
    arrived: t("Mark arrived", "Marcar llegada"),
    in_progress: t("Start ride", "Iniciar viaje"),
    completed: t("Complete ride", "Completar viaje"),
  }[status] || t("Update ride status", "Actualizar estado del viaje");
}

function updateDriverLocationRow(bookingId, message, error = "") {
  if (driverLocationSession?.bookingId === bookingId) {
    driverLocationSession.displayStatus = message;
    driverLocationSession.displayError = error;
  }
  const request = [...$("#driver-list").querySelectorAll("[data-driver-request]")]
    .find((item) => item.dataset.bookingId === bookingId);
  if (!request) return;
  const status = request.querySelector("[data-driver-location-status]");
  const errorOutput = request.querySelector("[data-driver-location-error]");
  if (status && message) status.textContent = message;
  if (errorOutput) {
    errorOutput.textContent = error;
    errorOutput.hidden = !error;
  }
  const start = request.querySelector('[data-driver-location="start"]');
  const stop = request.querySelector('[data-driver-location="stop"]');
  if (start && stop) {
    const sharing = driverLocationSession?.bookingId === bookingId;
    start.hidden = sharing || !driverTrackingEnabled;
    stop.hidden = !sharing;
    start.disabled = !navigator.onLine || !driverTrackingEnabled;
    stop.disabled = !sharing;
  }
}

async function sendDriverLocation(session) {
  if (
    !session || driverLocationSession !== session || session.sending ||
    !session.latest || !bookingApi || !driverTrackingEnabled || signedInRole !== "driver"
  ) return;
  if (!navigator.onLine) {
    updateDriverLocationRow(session.bookingId, t("Location sharing is paused while you’re offline. No updates are queued on this device.", "Compartir la ubicación está en pausa mientras estás sin conexión. No se acumulan actualizaciones en este dispositivo."));
    return;
  }
  const age = Date.now() - session.latest.capturedAt;
  if (age > 30_000) {
    updateDriverLocationRow(session.bookingId, t("Waiting for a fresh location fix.", "Esperando una lectura de ubicación nueva."));
    return;
  }
  const now = Date.now();
  if (
    (session.lastSentAt && now - session.lastSentAt < driverLocationMinimumIntervalMs) ||
    (session.lastSentCapturedAt && session.latest.capturedAt <= session.lastSentCapturedAt)
  ) return;
  session.sending = true;
  session.lastSentCapturedAt = session.latest.capturedAt;
  try {
    await bookingApi.updateDriverLocation({
      bookingId: session.bookingId,
      latitude: session.latest.latitude,
      longitude: session.latest.longitude,
      recordedAt: new Date(session.latest.capturedAt).toISOString(),
    });
    session.lastSentAt = Date.now();
    if (driverLocationSession === session) {
      const time = new Intl.DateTimeFormat(appLocale(), { hour: "numeric", minute: "2-digit", second: "2-digit" }).format(new Date());
      updateDriverLocationRow(session.bookingId, t(`Location shared at ${time}. Updates are sent about every 5 seconds while this page stays open.`, `Ubicación compartida a las ${time}. Se envían actualizaciones cada 5 segundos mientras esta página siga abierta.`));
    }
  } catch (error) {
    if (driverLocationSession === session) {
      updateDriverLocationRow(
        session.bookingId,
        t("The latest location could not be shared. The next fresh point will be tried automatically.", "No se pudo compartir la ubicación más reciente. El siguiente punto nuevo se intentará automáticamente."),
        errorMessage(error, t("We couldn’t share your location. Check the connection and try again.", "No pudimos compartir tu ubicación. Revisa la conexión e inténtalo de nuevo.")),
      );
    }
  } finally {
    session.sending = false;
  }
}

async function clearDriverLocationForRide(bookingId) {
  if (!bookingId || !bookingApi || !driverTrackingEnabled || !navigator.onLine) {
    updateDriverLocationRow(bookingId, t("Sharing stopped on this device. The last shared point could not be cleared while offline.", "Se detuvo el uso compartido en este dispositivo. No se pudo borrar el último punto compartido sin conexión."), t("Reconnect to clear the last location from the ride.", "Vuelve a conectarte para borrar la última ubicación del viaje."));
    return false;
  }
  try {
    await bookingApi.clearDriverLocation({ bookingId });
    updateDriverLocationRow(bookingId, t("Location sharing stopped. The last shared point was cleared.", "Se detuvo el uso compartido de ubicación. Se borró el último punto compartido."));
    return true;
  } catch (error) {
    updateDriverLocationRow(
      bookingId,
      t("Sharing stopped on this device. The last shared point could not be cleared yet.", "Se detuvo el uso compartido en este dispositivo. Aún no se pudo borrar el último punto compartido."),
      errorMessage(error, t("Reconnect and stop sharing again to clear the last location.", "Vuelve a conectarte y detén el uso compartido otra vez para borrar la última ubicación.")),
    );
    return false;
  }
}

async function stopDriverLocationSharing({ clearRemote = true, message = t("Location sharing stopped.", "Se detuvo el uso compartido de ubicación.") } = {}) {
  const session = driverLocationSession;
  if (!session) return true;
  driverLocationSession = null;
  clearInterval(session.timer);
  if (session.watchId !== null) navigator.geolocation?.clearWatch(session.watchId);
  updateDriverLocationRow(session.bookingId, message);
  return clearRemote ? clearDriverLocationForRide(session.bookingId) : true;
}

async function startDriverLocationSharing(bookingId, request) {
  if (
    !bookingId || !request || signedInRole !== "driver" ||
    !driverTrackingEnabled || !isActiveRide({ status: request.dataset.bookingStatus })
  ) return;
  if (!navigator.onLine) {
    updateDriverLocationRow(bookingId, t("Connect to the internet before sharing location.", "Conéctate a internet antes de compartir tu ubicación."));
    return;
  }
  if (!navigator.geolocation) {
    updateDriverLocationRow(bookingId, t("This browser cannot share location.", "Este navegador no puede compartir la ubicación."), t("Open Steadlane in a browser with location support.", "Abre Steadlane en un navegador compatible con ubicación."));
    return;
  }
  if (driverLocationSession?.bookingId === bookingId) return;
  if (driverLocationSession) await stopDriverLocationSharing({ clearRemote: true, message: t("Location sharing moved to another active ride.", "Compartir la ubicación pasó a otro viaje activo.") });
  const session = {
    bookingId,
    watchId: null,
    timer: null,
    latest: null,
    sending: false,
    lastSentAt: 0,
    lastSentCapturedAt: 0,
  };
  driverLocationSession = session;
  updateDriverLocationRow(bookingId, t("Requesting location permission…", "Solicitando permiso de ubicación…"));
  try {
    session.watchId = navigator.geolocation.watchPosition(
      (position) => {
        if (driverLocationSession !== session) return;
        const capturedAt = Number.isFinite(position.timestamp) ? position.timestamp : Date.now();
        session.latest = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          capturedAt,
        };
        void sendDriverLocation(session);
      },
      (error) => {
        if (driverLocationSession !== session) return;
        const copy = error.code === error.PERMISSION_DENIED
          ? t("Allow location access in browser settings to share the driver’s approach.", "Permite el acceso a la ubicación en la configuración del navegador para compartir la llegada del conductor.")
          : error.code === error.POSITION_UNAVAILABLE
            ? t("The device could not determine its location. Try again outside or check location services.", "El dispositivo no pudo determinar su ubicación. Inténtalo al aire libre o revisa los servicios de ubicación.")
            : t("The location request timed out. Try again.", "La solicitud de ubicación agotó el tiempo de espera. Inténtalo de nuevo.");
        void stopDriverLocationSharing({ clearRemote: true, message: t("Location sharing stopped.", "Se detuvo el uso compartido de ubicación.") }).finally(() => {
          updateDriverLocationRow(bookingId, t("Location sharing stopped.", "Se detuvo el uso compartido de ubicación."), copy);
        });
      },
      { enableHighAccuracy: true, maximumAge: 2_000, timeout: 15_000 },
    );
    session.timer = window.setInterval(() => void sendDriverLocation(session), 5_000);
  } catch {
    driverLocationSession = null;
    updateDriverLocationRow(bookingId, t("Location sharing stopped.", "Se detuvo el uso compartido de ubicación."), t("The browser could not start location updates. Check site permissions and try again.", "El navegador no pudo iniciar las actualizaciones de ubicación. Revisa los permisos del sitio e inténtalo de nuevo."));
  }
}

async function handleDriverLifecycle(event) {
  const button = event.target.closest("[data-driver-lifecycle]");
  const request = button?.closest("[data-driver-request]");
  const bookingId = button?.dataset.bookingId;
  const currentStatus = String(request?.dataset.bookingStatus || "").toLowerCase();
  const status = nextRideStatuses[currentStatus];
  if (!button || !request || !bookingId || !status || button.disabled || !navigator.onLine || !rideLifecycleEnabled || !bookingApi) return;
  const loading = request.querySelector("[data-driver-lifecycle-loading]");
  const feedback = request.querySelector("[data-driver-lifecycle-feedback]");
  const errorOutput = request.querySelector("[data-driver-lifecycle-error]");
  button.disabled = true;
  loading.hidden = false;
  feedback.hidden = true;
  errorOutput.hidden = true;
  try {
    const booking = currentDriverBookings.find((item) => item.id === bookingId);
    const pinInput = request.querySelector("[data-driver-boarding-pin]");
    if (status === "in_progress" && booking?.boardingPinRequired && !pinInput.reportValidity()) {
      button.disabled = false;
      return;
    }
    const result = await bookingApi.updateBookingLifecycle({
      bookingId, status, pin: status === "in_progress" && booking?.boardingPinRequired ? pinInput.value : null,
    });
    if (status === "in_progress") pinInput.value = "";
    const updatedBooking = result?.booking;
    if (!updatedBooking || updatedBooking.id !== bookingId) throw new Error(t("The ride status change could not be confirmed.", "No se pudo confirmar el cambio de estado del viaje."));
    const finalStatus = String(updatedBooking.status || status).toLowerCase();
    feedback.textContent = t(`Ride status updated: ${lifecycleStatusLabel(finalStatus)}.`, `Estado del viaje actualizado: ${lifecycleStatusLabel(finalStatus)}.`);
    feedback.hidden = false;
    request.dataset.bookingStatus = finalStatus;
    if (finalStatus === "completed" && driverLocationSession?.bookingId === bookingId) {
      await stopDriverLocationSharing({ clearRemote: false, message: t("Ride completed. Location sharing stopped and the last point was cleared.", "Viaje completado. Se detuvo el uso compartido de ubicación y se borró el último punto.") });
    }
    await loadDriverQueue({ quiet: true });
    if (finalStatus === "completed") void loadDriverEarnings({ quiet: true });
  } catch (error) {
    errorOutput.textContent = errorMessage(error, t("We couldn’t update the ride status. Refresh and try again.", "No pudimos actualizar el estado del viaje. Actualiza e inténtalo de nuevo."));
    errorOutput.hidden = false;
    button.disabled = false;
  } finally {
    loading.hidden = true;
  }
}

async function handleDriverLocationAction(event) {
  const button = event.target.closest("[data-driver-location]");
  const request = button?.closest("[data-driver-request]");
  const bookingId = button?.dataset.bookingId;
  if (!button || !request || !bookingId || button.disabled) return;
  if (button.dataset.driverLocation === "start") {
    await startDriverLocationSharing(bookingId, request);
  } else if (button.dataset.driverLocation === "stop") {
    await stopDriverLocationSharing({ clearRemote: true });
  }
}

function driverStatus(status) {
  const labels = {
    pending: t("New request", "Nueva solicitud"),
    accepted: t("Accepted by you", "Aceptado por ti"),
    assigned: t("Accepted by you", "Aceptado por ti"),
    driver_en_route: t("On the way", "En camino"),
    arrived: t("Arrived at pickup", "Llegó a la recogida"),
    in_progress: t("Ride in progress", "Viaje en curso"),
    completed: t("Ride completed", "Viaje completado"),
    declined: t("Declined", "Rechazada"),
    cancelled: t("Cancelled", "Cancelado"),
  };
  return labels[String(status || "").toLowerCase()] || t("Status unavailable", "Estado no disponible");
}

function driverPassengerDueCents(booking) {
  if (Number.isFinite(booking?.amountDueCents)) return booking.amountDueCents;
  const fare = Number(booking?.fareTotal);
  return Number.isFinite(fare) ? Math.round(fare * 100) : null;
}

function driverPaymentCopy(booking) {
  const method = booking?.paymentMethod;
  const status = booking?.paymentStatus;
  const dueCents = driverPassengerDueCents(booking);
  const dueLabel = dueCents === null ? "" : formatCurrency(dueCents / 100, booking?.currency || "USD");
  if (status === "reconciliation_required") {
    return method === "card"
      ? t("A Stripe payment needs review. Do not collect another payment; contact Steadlane.", "Un pago de Stripe necesita revisión. No cobres otro pago; contacta a Steadlane.")
      : t("A payment needs review. Do not collect another payment; contact Steadlane.", "Un pago necesita revisión. No cobres otro pago; contacta a Steadlane.");
  }
  if (method === "card") {
    if (status === "authorized") return t("Card hold confirmed. Accepting this ride starts the charge.", "Retención de tarjeta confirmada. Aceptar este viaje inicia el cobro.");
    if (status === "authorization_pending") return t("Complete card authorization so the accepted ride can be charged.", "Completa la autorización de tarjeta para que se pueda cobrar el viaje aceptado.");
    if (["authorization_failed", "authorization_expired"].includes(status)) return t("The accepted ride needs a fresh card authorization from the passenger.", "El viaje aceptado necesita una nueva autorización de tarjeta del pasajero.");
    if (status === "capture_pending") return t("Card charge is processing after acceptance.", "El cobro a la tarjeta se está procesando después de la aceptación.");
    if (status === "capture_failed") return t("Card charge needs a retry.", "El cobro a la tarjeta necesita reintentarse.");
    if (status === "paid") return t("Stripe confirmed the card charge.", "Stripe confirmó el cobro a la tarjeta.");
    return t("Card payment status is being checked.", "Se está revisando el estado del pago con tarjeta.");
  }
  if (method === "cash") {
    if (status === "received") return t("Cash payment received.", "Pago en efectivo recibido.");
    if (status === "cancelled") return t("This cash ride was cancelled. Any late cancellation fee is charged to the passenger’s backup card.", "Este viaje en efectivo fue cancelado. Cualquier cargo por cancelación tardía se cobra a la tarjeta de respaldo del pasajero.");
    return t(`Collect ${dueLabel} in cash from the passenger on arrival. A verified backup card is on file for late cancellation fees.`, `Cobra ${dueLabel} en efectivo al pasajero al llegar. Hay una tarjeta de respaldo verificada registrada para cargos por cancelación tardía.`);
  }
  if (method === "wallet") return t("Paid from the passenger’s Steadlane Wallet. Do not collect a separate payment.", "Pagado con la Steadlane Wallet del pasajero. No cobres un pago separado.");
  if (method === "paypal" || method === "venmo") {
    const provider = method === "paypal" ? "PayPal" : "Venmo";
    return t(`Paid through ${provider}. Do not collect a separate payment.`, `Pagado por ${provider}. No cobres un pago separado.`);
  }
  if (["cash_app", "zelle", "venmo_manual"].includes(method)) return t(`Paid through ${paymentMethodLabels[method]} and verified by Steadlane. Do not collect a separate payment.`, `Pagado por ${paymentMethodLabels[method]} y verificado por Steadlane. No cobres un pago separado.`);
  return t("This ride has an unsupported payment method. Do not collect a separate payment; contact Steadlane.", "Este viaje tiene un método de pago no admitido. No cobres un pago separado; contacta a Steadlane.");
}

function driverActionAllowed(action, request) {
  return (action === "accept" || action === "decline") && request?.dataset.bookingStatus === "pending";
}

function driverPayHourlyLabel(cents, currency) {
  return `${formatCurrency(cents / 100, currency)}/${t("hr", "h")}`;
}

function driverPayPerMileLabel(cents, currency) {
  return `${formatCurrency(cents / 100, currency)}/mi`;
}

function driverOfferTotalCopy(offer) {
  const money = (cents) => formatCurrency(cents / 100, offer.currency);
  const feeNote = t(
    `After ${money(offer.feesCents)} fees: ${money(offer.bookingFeeCents)} booking fee + ${money(offer.stripeFeeCents)} est. Stripe fee.`,
    `Después de ${money(offer.feesCents)} en cargos: ${money(offer.bookingFeeCents)} de cargo de reserva + ${money(offer.stripeFeeCents)} de comisión est. de Stripe.`,
  );
  const pickupFeeNote = offer.pickupFeeCents > 0 && !offer.pickupFeeApproved
    ? t(
      ` Includes the ${money(offer.pickupFeeCents)} pickup fee if the passenger approves it.`,
      ` Incluye el cargo de recogida de ${money(offer.pickupFeeCents)} si el pasajero lo aprueba.`,
    )
    : "";
  return {
    total: money(offer.total.payCents),
    totalNote: `${feeNote}${pickupFeeNote}`,
  };
}

function driverOfferPayCopy(offer) {
  const { total, totalNote } = driverOfferTotalCopy(offer);
  const hourly = offer.total.payPerHourCents == null
    ? t("Unavailable", "No disponible")
    : driverPayHourlyLabel(offer.total.payPerHourCents, offer.currency);
  const minutes = Math.max(1, Math.round(offer.total.durationMinutes));
  const hourlyNote = t(
    `${minutes} min: pickup drive + trip. Before tips.`,
    `${minutes} min: ida a la recogida + viaje. Antes de propinas.`,
  );
  const perMile = (cents) => cents == null ? t("Unavailable", "No disponible") : driverPayPerMileLabel(cents, offer.currency);
  const mile = offer.total.payPerMileCents == null
    ? t("Unavailable", "No disponible")
    : t(
      `${perMile(offer.total.payPerMileCents)} total · ${perMile(offer.pickup.payPerMileCents)} to pickup · ${perMile(offer.trip.payPerMileCents)} trip`,
      `${perMile(offer.total.payPerMileCents)} total · ${perMile(offer.pickup.payPerMileCents)} a la recogida · ${perMile(offer.trip.payPerMileCents)} viaje`,
    );
  const mileNote = offer.pickupFeeCents > 0 && !offer.pickupFeeApproved
    ? t(
      `Trip and total are after fees. Includes the ${formatCurrency(offer.pickupFeeCents / 100, offer.currency)} pickup fee if the passenger approves it.`,
      `Viaje y total después de cargos. Incluye el cargo de recogida de ${formatCurrency(offer.pickupFeeCents / 100, offer.currency)} si el pasajero lo aprueba.`,
    )
    : t("Trip and total are after fees. Before tips.", "Viaje y total después de cargos. Antes de propinas.");
  return { total, totalNote, hourly, hourlyNote, mile, mileNote };
}

function driverTabButtons() {
  return $$("#driver-view [data-driver-tab-target]");
}

function driverTabPanels() {
  return $$("#driver-view [data-driver-panel]");
}

function syncDriverTabLabels() {
  const labels = {
    home: t("Home", "Inicio"),
    earnings: t("Earnings", "Ganancias"),
    schedule: t("Schedule", "Horario"),
    settings: t("Settings", "Ajustes"),
  };
  for (const button of driverTabButtons()) {
    const label = button.querySelector("[data-driver-tab-label]");
    const value = labels[button.dataset.driverTabTarget];
    if (label && value) label.textContent = value;
  }
}

function setDriverTab(name, { focus = false } = {}) {
  const nextTab = DRIVER_TAB_IDS.includes(name) ? name : "home";
  activeDriverTab = nextTab;
  if (driverView) driverView.dataset.driverTab = nextTab;
  for (const button of driverTabButtons()) {
    const selected = button.dataset.driverTabTarget === nextTab;
    button.setAttribute("aria-selected", String(selected));
    button.tabIndex = selected ? 0 : -1;
    if (selected && focus) button.focus();
  }
  for (const panel of driverTabPanels()) {
    panel.hidden = panel.dataset.driverPanel !== nextTab;
  }
  if (nextTab === "home") syncDriverHomeMap(driverPrimaryBooking(currentDriverBookings));
}

function driverPrimaryBooking(bookings = currentDriverBookings) {
  if (!Array.isArray(bookings) || !bookings.length) return null;
  const active = [];
  const offers = [];
  for (const booking of bookings) {
    if (activeRideStatuses.has(String(booking.status || "").toLowerCase())) active.push(booking);
    else offers.push(booking);
  }
  return active[0] || offers[0] || null;
}

function driverBookingRouteGeometry(booking) {
  if (!booking) return null;
  const estimate = driverRouteEstimates.get(booking.id);
  const geometry = estimate?.route?.geometry || booking.routeGeometry;
  return geometry?.type === "LineString" && Array.isArray(geometry.coordinates) && geometry.coordinates.length >= 2
    ? geometry
    : null;
}

function validDriverDistanceFix() {
  if (!driverDistanceFix) return null;
  if (Date.now() - driverDistanceFix.capturedAt > 5 * 60_000) return null;
  return driverDistanceFix;
}

function driverHomeMapLabels() {
  return {
    mapLabel: t("Ride route map. Pickup is a circle and destination is a square.", "Mapa de la ruta del viaje. La recogida es un círculo y el destino es un cuadrado."),
    mapControls: t("Map controls", "Controles del mapa"),
    readyStatus: "",
    waitingStatus: "",
    mapErrorStatus: t("Map unavailable. Route still shown.", "Mapa no disponible. La ruta aún se muestra."),
    zoomIn: t("Zoom in", "Acercar"),
    zoomOut: t("Zoom out", "Alejar"),
    fitRoute: t("Fit route", "Ajustar ruta"),
    fitShort: t("Fit", "Ajustar"),
    centerOnDriver: t("Center on driver", "Centrar en el conductor"),
    centerShort: t("Center", "Centrar"),
    expandMap: t("Expand map", "Ampliar mapa"),
    expandShort: t("Expand", "Ampliar"),
    closeExpandedMap: t("Close expanded map", "Cerrar mapa ampliado"),
    closeShort: t("Close", "Cerrar"),
  };
}

function setDriverIdleMap() {
  const image = $("#driver-home-map-idle");
  if (!image) return;
  let latitude = DRIVER_IDLE_MAP_VIEW.latitude;
  let longitude = DRIVER_IDLE_MAP_VIEW.longitude;
  let zoom = DRIVER_IDLE_MAP_VIEW.zoom;
  const fix = validDriverDistanceFix();
  if (fix && fix.latitude >= 35 && fix.latitude <= 43 && fix.longitude >= -90 && fix.longitude <= -79) {
    latitude = fix.latitude;
    longitude = fix.longitude;
    zoom = 12;
  }
  const nextSrc = "/api/map/static?" + new URLSearchParams({
    lat: latitude.toFixed(6), lng: longitude.toFixed(6), zoom: String(zoom), width: "640", height: "480",
  });
  const fallback = $("#driver-home-map-fallback");
  if (image.dataset.src !== nextSrc) {
    image.dataset.src = nextSrc;
    image.dataset.failed = "";
    image.hidden = false;
    if (fallback) fallback.hidden = true;
    image.src = nextSrc;
    return;
  }
  if (image.dataset.failed === "true") {
    image.hidden = true;
    if (fallback) fallback.hidden = false;
    return;
  }
  image.hidden = false;
  if (fallback) fallback.hidden = true;
}

function syncDriverMapFrame() {
  const map = $("#driver-home-map");
  const sheet = $("#driver-view .driver-app__sheet");
  if (!map || !sheet) return;
  const dockedLeft = window.matchMedia("(min-width: 960px)").matches;
  const sheetHeight = dockedLeft || sheet.hidden ? 0 : Math.ceil(sheet.getBoundingClientRect().height);
  map.style.bottom = `${sheetHeight}px`;
}

function syncDriverHomeMap(primaryBooking = driverPrimaryBooking(currentDriverBookings)) {
  if (!driverView || driverView.hidden || activeDriverTab !== "home") return;
  syncDriverMapFrame();
  const container = $("#driver-home-map");
  const idle = $("#driver-home-map-idle");
  const fallback = $("#driver-home-map-fallback");
  if (!container || !idle) return;
  const geometry = driverBookingRouteGeometry(primaryBooking);
  if (!geometry) {
    if (driverHomeMapController) driverHomeMapController.clearRoute();
    container.hidden = true;
    setDriverIdleMap();
    return;
  }
  if (!driverHomeMapController) {
    try {
      driverHomeMapController = createRouteMap(container, {
        controls: true,
        fullscreen: true,
        fill: true,
        fitPadding: 60,
        labels: driverHomeMapLabels(),
      });
    } catch {
      driverHomeMapController = null;
    }
  }
  if (!driverHomeMapController) {
    container.hidden = true;
    setDriverIdleMap();
    return;
  }
  container.hidden = false;
  idle.hidden = true;
  if (fallback) fallback.hidden = true;
  try {
    driverHomeMapController.setRoute({ geometry });
  } catch {
    driverHomeMapController.clearRoute();
    container.hidden = true;
    setDriverIdleMap();
  }
}

function destroyDriverHomeMap() {
  if (driverHomeMapController) {
    driverHomeMapController.destroy();
    driverHomeMapController = null;
  }
  const container = $("#driver-home-map");
  if (container) container.hidden = true;
  const idle = $("#driver-home-map-idle");
  if (idle) idle.hidden = true;
  const fallback = $("#driver-home-map-fallback");
  if (fallback) fallback.hidden = true;
}

function updateDriverQueueSummary(bookings = null) {
  const offers = $("#driver-summary-offers");
  const active = $("#driver-summary-active");
  if (!offers || !active) return;
  if (!Array.isArray(bookings)) {
    offers.textContent = "—";
    active.textContent = "—";
    return;
  }
  const pending = bookings.filter((booking) => String(booking.status || "").toLowerCase() === "pending").length;
  offers.textContent = String(pending);
  active.textContent = String(bookings.length - pending);
}

function renderDriverBookings(bookings) {
  const orderedBookings = [...bookings].sort((first, second) => {
    const firstActive = activeRideStatuses.has(String(first.status || "").toLowerCase());
    const secondActive = activeRideStatuses.has(String(second.status || "").toLowerCase());
    return Number(secondActive) - Number(firstActive);
  });
  currentDriverBookings = orderedBookings;
  updateDriverQueueSummary(orderedBookings);
  for (const map of driverOfferRouteMaps.values()) map.destroy();
  driverOfferRouteMaps.clear();
  const list = $("#driver-list");
  const pendingPins = new Map([...list.querySelectorAll("[data-driver-request]")].map((row) => [
    row.dataset.bookingId, row.querySelector("[data-driver-boarding-pin]")?.value || "",
  ]));
  const template = $("#driver-request-template");
  list.replaceChildren();

  for (const booking of orderedBookings) {
    const fragment = template.content.cloneNode(true);
    const request = fragment.querySelector("[data-driver-request]");
    request.dataset.bookingId = booking.id;
    request.dataset.bookingStatus = String(booking.status || "").toLowerCase();
    request.dataset.paymentMethod = String(booking.paymentMethod || "").toLowerCase();
    request.dataset.paymentStatus = String(booking.paymentStatus || "").toLowerCase();
    fragment.querySelector("[data-request-heading]").textContent =
      `${booking.pickupLabel || t("Pickup", "Recogida")} → ${booking.destinationLabel || t("Destination", "Destino")}`;
    fragment.querySelector("[data-request-status]").textContent = driverStatus(booking.status);
    fragment.querySelector("[data-request-pickup]").textContent = booking.pickupLabel || t("Pickup unavailable", "Recogida no disponible");
    fragment.querySelector("[data-request-destination]").textContent = booking.destinationLabel || t("Destination unavailable", "Destino no disponible");
    fragment.querySelector("[data-request-time]").textContent = formatPickupTime(booking.pickupAt);
    fragment.querySelector("[data-request-passengers]").textContent = `${booking.passengerCount} ${booking.passengerCount === 1 ? t("passenger", "pasajero") : t("passengers", "pasajeros")}`;
    fragment.querySelector("[data-request-route]").textContent =
      t(`${Number(booking.distanceMiles).toFixed(1)} mi · ${Math.round(Number(booking.durationMinutes))} min`, `${Number(booking.distanceMiles).toFixed(1)} mi · ${Math.round(Number(booking.durationMinutes))} min`);
    const routeStatusValue = String(booking.status || "").toLowerCase();
    if (["accepted", "assigned", "driver_en_route", "arrived", "in_progress"].includes(routeStatusValue)) {
      const pickup = !["arrived", "in_progress"].includes(routeStatusValue);
      const destination = pickup ? booking.pickupLabel : booking.destinationLabel;
      if (destination) {
        const link = document.createElement("a");
        const params = new URLSearchParams({ api: "1", destination, travelmode: "driving", dir_action: "navigate" });
        const stops = !pickup && Array.isArray(booking.stops) ? booking.stops.map(stop => stop.label).filter(Boolean) : [];
        if (stops.length) params.set("waypoints", stops.join("|"));
        link.href = "https://www.google.com/maps/dir/?" + params;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = pickup ? t("Navigate to pickup in Google Maps", "Ir a la recogida en Google Maps") : t("Navigate trip in Google Maps", "Ir al viaje en Google Maps");
        const navigationSlot = fragment.querySelector("[data-request-navigation]");
        if (navigationSlot) navigationSlot.append(link);
        else request.append(link);
      }
    }
    const canEstimateRoute = ["pending", "driver_en_route"].includes(routeStatusValue);
    if (!canEstimateRoute) driverRouteEstimates.delete(booking.id);
    const roadDistance = fragment.querySelector("[data-driver-direct-distance]");
    const roadEta = fragment.querySelector("[data-driver-pickup-eta]");
    const estimateButton = fragment.querySelector("[data-driver-route-estimate]");
    const estimateStatus = fragment.querySelector("[data-driver-route-status]");
    const estimate = driverRouteEstimates.get(booking.id);
    roadDistance.textContent = driverRouteEstimatesEnabled && canEstimateRoute
      ? driverRouteEstimateCopy(booking.id, "distance")
      : t("Road estimate unavailable while this feature is off.", "El estimado por carretera no está disponible mientras esta función esté desactivada.");
    roadEta.textContent = driverRouteEstimatesEnabled && canEstimateRoute
      ? driverRouteEstimateCopy(booking.id, "eta")
      : t("Road estimate unavailable while this feature is off.", "El estimado por carretera no está disponible mientras esta función esté desactivada.");
    estimateButton.hidden = !driverRouteEstimatesEnabled || !canEstimateRoute;
    estimateButton.dataset.bookingId = booking.id;
    estimateButton.disabled = !driverRouteEstimatesEnabled || !canEstimateRoute ||
      !navigator.onLine || !driverDistanceFix || driverRouteEstimateRequests.has(booking.id);
    estimateButton.textContent = estimate?.route ? t("Refresh road estimate", "Actualizar estimado por carretera") : t("Estimate road distance + ETA", "Estimar distancia por carretera + hora de llegada");
    estimateStatus.hidden = !driverRouteEstimatesEnabled || !canEstimateRoute ||
      (!driverRouteEstimateRequests.has(booking.id) && !estimate?.error && !estimate?.mapError);
    estimateStatus.textContent = estimate?.error ||
      (estimate?.mapError ? t("Road distance and ETA are ready, but the map could not load.", "La distancia y el tiempo por carretera están listos, pero el mapa no se pudo cargar.") :
        driverRouteEstimateRequests.has(booking.id) ? t("Finding road distance and ETA…", "Buscando la distancia y el tiempo por carretera…") :
          estimate?.route ? t("Origin sent once through Steadlane to the routing provider. It is not stored as ride tracking.", "Origen enviado una vez a través de Steadlane al proveedor de rutas. No se guarda como seguimiento del viaje.") : "");
    const offerPay = estimate?.offer || null;
    const totalPay = offerPay || booking.offerBase || null;
    const offerTotal = fragment.querySelector("[data-driver-offer-total]");
    const takeHomeDetail = offerTotal.closest(".request-detail--take-home");
    const offerTotalNote = fragment.querySelector("[data-driver-offer-total-note]");
    if (totalPay) {
      if (takeHomeDetail) takeHomeDetail.dataset.payState = "ready";
      const totalCopy = driverOfferTotalCopy(totalPay);
      offerTotal.textContent = totalCopy.total;
      offerTotalNote.textContent = totalCopy.totalNote;
      offerTotalNote.hidden = false;
    } else {
      if (takeHomeDetail) takeHomeDetail.dataset.payState = "empty";
      offerTotal.textContent = canEstimateRoute && driverRouteEstimatesEnabled
        ? t("Estimate the road route to see take-home pay.", "Estima la ruta por carretera para ver el pago neto.")
        : t("Not available for this ride.", "No disponible para este viaje.");
      offerTotalNote.hidden = true;
    }
    const offerHourly = fragment.querySelector("[data-driver-offer-hourly]");
    const offerHourlyNote = fragment.querySelector("[data-driver-offer-hourly-note]");
    const offerMile = fragment.querySelector("[data-driver-offer-mile]");
    const offerMileNote = fragment.querySelector("[data-driver-offer-mile-note]");
    const rateRow = fragment.querySelector("[data-driver-rate-row]");
    const rateHourly = fragment.querySelector("[data-driver-offer-rate-hourly]");
    const rateMile = fragment.querySelector("[data-driver-offer-rate-mile]");
    if (offerPay) {
      const copy = driverOfferPayCopy(offerPay);
      offerHourly.textContent = copy.hourly;
      offerHourlyNote.textContent = copy.hourlyNote;
      offerHourlyNote.hidden = false;
      offerMile.textContent = copy.mile;
      offerMileNote.textContent = copy.mileNote;
      offerMileNote.hidden = false;
      if (rateRow) {
        rateRow.hidden = false;
        rateHourly.textContent = copy.hourly;
        const perMileCents = offerPay.total?.payPerMileCents;
        rateMile.textContent = perMileCents == null
          ? t("Unavailable", "No disponible")
          : driverPayPerMileLabel(perMileCents, offerPay.currency);
      }
    } else if (canEstimateRoute && driverRouteEstimatesEnabled) {
      if (rateRow) rateRow.hidden = true;
      offerHourly.textContent = t("Estimate the road route to see take-home pay per hour.", "Estima la ruta por carretera para ver el pago neto por hora.");
      offerHourlyNote.hidden = true;
      offerMile.textContent = t("Estimate the road route to see take-home pay per mile for the pickup leg and the trip.", "Estima la ruta por carretera para ver el pago neto por milla de la ida a la recogida y del viaje.");
      offerMileNote.hidden = true;
    } else {
      offerHourly.textContent = t("Not available for this ride.", "No disponible para este viaje.");
      offerHourlyNote.hidden = true;
      offerMile.textContent = t("Not available for this ride.", "No disponible para este viaje.");
      offerMileNote.hidden = true;
      if (rateRow) rateRow.hidden = true;
    }
    const mapShell = fragment.querySelector("[data-driver-request-map-shell]");
    if (mapShell) mapShell.hidden = true;
    displayTravelTime(fragment.querySelector("[data-travel-meter]"), booking, false);
    const requestDueCents = driverPassengerDueCents(booking);
    fragment.querySelector("[data-request-total]").textContent = requestDueCents === null
      ? formatCurrency(booking.fareTotal, booking.currency)
      : `${formatCurrency(requestDueCents / 100, booking.currency)}${booking.loyaltyDiscountCents > 0 ? t(` (was ${formatCurrency(booking.fareTotal, booking.currency)})`, ` (antes ${formatCurrency(booking.fareTotal, booking.currency)})`) : ""}`;
    fragment.querySelector("[data-request-payment]").textContent = driverPaymentCopy(booking);

    const feedback = fragment.querySelector("[data-request-feedback]");
    if (booking.passengerName || booking.passengerPhone) {
      const contact = [booking.passengerName, booking.passengerPhone].filter(Boolean).join(" · ");
      feedback.textContent = t(`Passenger contact: ${contact}`, `Contacto del pasajero: ${contact}`);
      feedback.hidden = false;
    }

    const isPending = String(booking.status).toLowerCase() === "pending";
    for (const button of fragment.querySelectorAll("[data-action='accept'], [data-action='decline']")) {
      button.hidden = !isPending;
    }
    if (cancellationTerms(booking, true)) {
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "button button--quiet";
      cancel.textContent = t("Cancel and refund passenger", "Cancelar y reembolsar al pasajero");
      cancel.addEventListener("click", () => cancelAcceptedRide(booking, true, cancel));
      fragment.querySelector("[data-driver-lifecycle]").after(cancel);
    }
    const lifecycleButton = fragment.querySelector("[data-driver-lifecycle]");
    const bookingStatusValue = String(booking.status || "").toLowerCase();
    const nextStatus = nextRideStatuses[bookingStatusValue];
    const isOnOtherRide = bookingStatusValue === "assigned" && Boolean(booking.driverOnOtherRideAt);
    lifecycleButton.dataset.bookingId = booking.id;
    lifecycleButton.textContent = nextStatus
      ? nextStatus === "driver_en_route"
        ? isOnOtherRide ? t("Done with ride — I’m on the way", "Terminé el viaje — voy en camino") : t("I’m on the way", "Voy en camino")
        : nextLifecycleLabel(nextStatus)
      : t("Update ride status", "Actualizar estado del viaje");
    lifecycleButton.hidden = !rideLifecycleEnabled || !nextStatus;
    lifecycleButton.disabled = !navigator.onLine || !rideLifecycleEnabled || !nextStatus;
    if (rideLifecycleEnabled && bookingStatusValue === "assigned") {
      if (isOnOtherRide) {
        const lifecycleFeedback = fragment.querySelector("[data-driver-lifecycle-feedback]");
        lifecycleFeedback.textContent = t("Marked as currently on another ride. The customer was notified and can cancel for free until you tap that you’re on the way.", "Marcado como actualmente en otro viaje. Se notificó al cliente y puede cancelar sin costo hasta que toques que vas en camino.");
        lifecycleFeedback.hidden = false;
      } else {
        const busyButton = document.createElement("button");
        busyButton.type = "button";
        busyButton.className = "button button--quiet";
        busyButton.dataset.bookingId = booking.id;
        busyButton.textContent = t("Currently on a ride", "Actualmente en un viaje");
        busyButton.disabled = !navigator.onLine || !rideLifecycleEnabled;
        busyButton.addEventListener("click", async () => {
          if (busyButton.disabled || !navigator.onLine || !bookingApi) return;
          busyButton.disabled = true;
          const errorOutput = busyButton.closest("[data-driver-request]")?.querySelector("[data-driver-lifecycle-error]");
          try {
            await bookingApi.setDriverOnOtherRide({ bookingId: booking.id, onOtherRide: true });
            await loadDriverQueue({ quiet: true });
          } catch (error) {
            if (errorOutput) {
              errorOutput.textContent = errorMessage(error, t("We couldn’t update your ride status. Refresh and try again.", "No pudimos actualizar el estado de tu viaje. Actualiza e inténtalo de nuevo."));
              errorOutput.hidden = false;
            }
            busyButton.disabled = false;
          }
        });
        lifecycleButton.after(busyButton);
      }
    }
    if (!rideLifecycleEnabled && isActiveRide(booking)) {
      const lifecycleFeedback = fragment.querySelector("[data-driver-lifecycle-feedback]");
      lifecycleFeedback.textContent = t("Ride status updates are disabled until their launch gates pass.", "Las actualizaciones del estado del viaje están desactivadas hasta que se cumplan los requisitos de lanzamiento.");
      lifecycleFeedback.hidden = false;
    }

    const locationPanel = fragment.querySelector("[data-driver-location-panel]");
    const locationStatus = fragment.querySelector("[data-driver-location-status]");
    const locationStart = fragment.querySelector('[data-driver-location="start"]');
    const locationStop = fragment.querySelector('[data-driver-location="stop"]');
    const sharing = driverLocationSession?.bookingId === booking.id;
    locationPanel.hidden = !isActiveRide(booking);
    locationStart.dataset.bookingId = booking.id;
    locationStop.dataset.bookingId = booking.id;
    locationStart.hidden = sharing || !driverTrackingEnabled;
    locationStop.hidden = !sharing;
    locationStart.disabled = !driverTrackingEnabled || !navigator.onLine;
    locationStop.disabled = !sharing;
    locationStatus.textContent = sharing
      ? driverLocationSession.displayStatus || t("Location sharing is active while this page stays open.", "La ubicación se comparte mientras esta página siga abierta.")
      : driverTrackingEnabled
        ? t("Location is not being shared.", "No se está compartiendo la ubicación.")
        : t("Location sharing is disabled until its launch gates pass.", "Compartir la ubicación está desactivado hasta que se cumplan los requisitos de lanzamiento.");
    const locationError = fragment.querySelector("[data-driver-location-error]");
    locationError.textContent = sharing ? driverLocationSession.displayError || "" : "";
    locationError.hidden = !sharing || !driverLocationSession.displayError;
    fragment.querySelector("[data-rider-feedback]").hidden = routeStatusValue !== "completed";
    if (routeStatusValue === "completed") {
      const form = fragment.querySelector("[data-rider-rating-form]");
      form.hidden = riderRatingStates.get(booking.id)?.rated === true;
      if (!riderRatingStates.has(booking.id) && bookingApi && navigator.onLine) {
        riderRatingStates.set(booking.id, { loading: true });
        void bookingApi.getRiderRating({ bookingId: booking.id }).then((result) => {
          riderRatingStates.set(booking.id, { rated: Boolean(result.rating) });
          const row = [...$("#driver-list").querySelectorAll("[data-driver-request]")].find((item) => item.dataset.bookingId === booking.id);
          if (row) row.querySelector("[data-rider-rating-form]").hidden = Boolean(result.rating);
        }).catch(() => { riderRatingStates.delete(booking.id); });
      }
    }
    const pinInput = fragment.querySelector("[data-driver-boarding-pin]");
    if (pinInput && routeStatusValue === "arrived") pinInput.value = pendingPins.get(booking.id) || "";
    list.append(fragment);
    renderDriverRideSafety(booking.id, routeStatusValue);
    renderDriverQuickMessages(booking.id, routeStatusValue);
    if (activeRideStatuses.has(routeStatusValue)) void loadQuickMessages(booking.id);
  }

  list.hidden = orderedBookings.length === 0;
  hidden("#driver-empty", orderedBookings.length > 0);
  syncDriverHomeMap(orderedBookings[0] || null);
}

function clearDriverDistanceFix(message = t("Location has not been requested.", "No se ha solicitado la ubicación.")) {
  if (driverDistanceExpiryTimer !== null) window.clearTimeout(driverDistanceExpiryTimer);
  driverDistanceExpiryTimer = null;
  driverDistanceFix = null;
  driverRouteRequestSequence += 1;
  driverRouteEstimates.clear();
  driverRouteEstimateRequests.clear();
  for (const map of driverOfferRouteMaps.values()) map.destroy();
  driverOfferRouteMaps.clear();
  text("#driver-distance-status", message);
  const locationButton = $("#driver-distance-button");
  locationButton.disabled = !driverRouteEstimatesEnabled || !navigator.onLine;
  locationButton.textContent = t("Use my location", "Usar mi ubicación");
  if (!driverView.hidden) {
    if (currentDriverBookings.length) renderDriverBookings(currentDriverBookings);
    else syncDriverHomeMap(null);
  }
}

function requestDriverDistanceFix() {
  if (
    signedInRole !== "driver" || driverView.hidden || !driverRouteEstimatesEnabled ||
    !bookingApi || !navigator.onLine
  ) return;
  const button = $("#driver-distance-button");
  const status = $("#driver-distance-status");
  if (!navigator.geolocation) {
    status.textContent = t("This browser does not support a location check.", "Este navegador no admite la comprobación de ubicación.");
    return;
  }
  clearDriverDistanceFix(t("Requesting one current location fix. It stays on this page until you ask for an estimate.", "Solicitando una lectura de ubicación actual. Permanece en esta página hasta que pidas un estimado."));
  button.disabled = true;
  status.textContent = t("Requesting one location fix. No coordinates are sent yet.", "Solicitando una lectura de ubicación. Aún no se envían coordenadas.");
  try {
    navigator.geolocation.getCurrentPosition((position) => {
    button.disabled = false;
    if (driverView.hidden || document.hidden || signedInRole !== "driver") {
      clearDriverDistanceFix(t("Location fix discarded because the Driver page is no longer open.", "Se descartó la ubicación porque la página de conductor ya no está abierta."));
      return;
    }
    const latitude = position.coords.latitude;
    const longitude = position.coords.longitude;
    if (
      !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180
    ) {
      status.textContent = t("The browser returned an invalid location. Try again.", "El navegador devolvió una ubicación no válida. Inténtalo de nuevo.");
      return;
    }
    if (driverDistanceExpiryTimer !== null) window.clearTimeout(driverDistanceExpiryTimer);
    const capturedAt = Date.now();
    driverDistanceFix = { latitude, longitude, capturedAt };
    const time = new Intl.DateTimeFormat(appLocale(), { hour: "numeric", minute: "2-digit" }).format(new Date(capturedAt));
    status.textContent = t("Location captured at ", "Ubicación capturada a las ") + time + t(" · Valid for 5 minutes.", " · Válida por 5 minutos.");
    button.textContent = t("Refresh location", "Actualizar ubicación");
    if (currentDriverBookings.length) renderDriverBookings(currentDriverBookings);
    else syncDriverHomeMap(null);
    driverDistanceExpiryTimer = window.setTimeout(() => {
      if (driverDistanceFix?.capturedAt === capturedAt) {
        clearDriverDistanceFix(t("Location expired. Refresh it for a new estimate.", "La ubicación venció. Actualízala para obtener un nuevo estimado."));
      }
    }, 5 * 60_000);
  }, (error) => {
    button.disabled = false;
    status.textContent = error.code === error.PERMISSION_DENIED
      ? t("Location access was denied. Allow it in browser settings, then try again.", "Se denegó el acceso a la ubicación. Permítelo en la configuración del navegador e inténtalo de nuevo.")
      : error.code === error.POSITION_UNAVAILABLE
        ? t("The device could not determine its location. Try again outside or check location services.", "El dispositivo no pudo determinar su ubicación. Inténtalo al aire libre o revisa los servicios de ubicación.")
        : t("The location request timed out. Try again.", "La solicitud de ubicación agotó el tiempo de espera. Inténtalo de nuevo.");
    }, { enableHighAccuracy: false, maximumAge: 0, timeout: 15_000 });
  } catch {
    button.disabled = false;
    status.textContent = t("The browser could not start a location check. Use a secure page and allow location access, then try again.", "El navegador no pudo iniciar una comprobación de ubicación. Usa una página segura, permite el acceso a la ubicación e inténtalo de nuevo.");
  }
}

function driverRouteEstimateCopy(bookingId, field) {
  if (!driverDistanceFix || Date.now() - driverDistanceFix.capturedAt > 5 * 60_000) {
    return t("Allow one-time location to request a road estimate.", "Permite la ubicación por única vez para solicitar un estimado por carretera.");
  }
  const estimate = driverRouteEstimates.get(bookingId);
  if (driverRouteEstimateRequests.has(bookingId)) return t("Finding road distance and ETA…", "Buscando la distancia y el tiempo por carretera…");
  if (estimate?.error) return estimate.error;
  if (!estimate?.route) return t("Choose Estimate road distance + ETA to request this route.", "Elige Estimar distancia y tiempo por carretera para solicitar esta ruta.");
  const route = estimate.route;
  if (field === "distance") return (route.distanceMeters / 1609.344).toFixed(1) + t(" mi by road", " mi por carretera");
  return Math.max(1, Math.round(route.durationSeconds / 60)) + t(" min by road · estimate", " min por carretera · estimado");
}

async function requestDriverRouteEstimate(button) {
  const request = button?.closest("[data-driver-request]");
  const bookingId = request?.dataset.bookingId;
  const booking = currentDriverBookings.find((item) => item.id === bookingId);
  const status = request?.querySelector("[data-driver-route-status]");
  if (
    !bookingId || !booking || !status || !bookingApi || !driverRouteEstimatesEnabled ||
    signedInRole !== "driver" || driverView.hidden || !navigator.onLine ||
    !["pending", "driver_en_route"].includes(String(booking.status || "").toLowerCase()) ||
    driverRouteEstimateRequests.has(bookingId)
  ) return;
  if (!driverDistanceFix || Date.now() - driverDistanceFix.capturedAt > 5 * 60_000) {
    text("#driver-distance-status", t("Allow one-time location before requesting a pickup estimate.", "Permite la ubicación por única vez antes de solicitar un estimado de recogida."));
    $("#driver-distance-button").focus();
    return;
  }
  const sequence = driverRouteRequestSequence;
  const capturedAt = driverDistanceFix.capturedAt;
  driverRouteEstimateRequests.add(bookingId);
  driverRouteEstimates.set(bookingId, null);
  status.hidden = false;
  status.textContent = t("Sending one-time origin to Steadlane and the routing provider for a road route…", "Enviando el origen por única vez a Steadlane y al proveedor de rutas para calcular una ruta por carretera…");
  renderDriverBookings(currentDriverBookings);
  try {
    const result = await bookingApi.getDriverRouteEstimate({
      bookingId,
      origin: { latitude: driverDistanceFix.latitude, longitude: driverDistanceFix.longitude },
    });
    const route = result?.route;
    if (
      sequence !== driverRouteRequestSequence ||
      driverDistanceFix?.capturedAt !== capturedAt ||
      driverView.hidden || signedInRole !== "driver" ||
      !route || !Number.isSafeInteger(route.distanceMeters) || route.distanceMeters < 0 ||
      !Number.isSafeInteger(route.durationSeconds) || route.durationSeconds < 0 ||
      route.geometry?.type !== "LineString" || !Array.isArray(route.geometry.coordinates) ||
      route.geometry.coordinates.length < 2 || route.geometry.coordinates.length > 10_000 ||
      route.geometry.coordinates.some((point) =>
        !Array.isArray(point) || point.length < 2 ||
        !Number.isFinite(point[0]) || !Number.isFinite(point[1]) ||
        point[0] < -180 || point[0] > 180 || point[1] < -90 || point[1] > 90
      )
    ) throw new Error(t("The route service returned an invalid road estimate.", "El servicio de rutas devolvió un estimado por carretera no válido."));
    driverRouteEstimates.set(bookingId, { route, offer: result?.offer ?? null, fetchedAt: Date.now() });
  } catch (error) {
    if (sequence !== driverRouteRequestSequence) return;
    driverRouteEstimates.set(bookingId, { error: errorMessage(error, t("We couldn’t calculate the road estimate. Try again.", "No pudimos calcular el estimado por carretera. Inténtalo de nuevo.")) });
  } finally {
    driverRouteEstimateRequests.delete(bookingId);
    if (sequence === driverRouteRequestSequence) renderDriverBookings(currentDriverBookings);
  }
}

function showDriverOfferDialog(bookings) {
  const dialog = $("#driver-offer-dialog");
  if (!dialog || driverView.hidden || document.hidden || !bookings.length) return;
  const list = $("#driver-offer-list");
  const existingIds = new Set([...list.children].map((item) => item.dataset.bookingId));
  for (const booking of bookings) {
    if (existingIds.has(booking.id)) continue;
    const item = document.createElement("li");
    item.dataset.bookingId = booking.id;
    const route = document.createElement("strong");
    route.textContent = `${booking.pickupLabel || t("Pickup", "Recogida")} → ${booking.destinationLabel || t("Destination", "Destino")}`;
    const time = document.createElement("span");
    time.textContent = ` · ${formatPickupTime(booking.pickupAt)}`;
    item.append(route, time);
    const meta = document.createElement("span");
    meta.className = "driver-offer-list__meta";
    const tripMiles = Number(booking.distanceMiles);
    const tripMinutes = Number(booking.durationMinutes);
    const tripCopy = Number.isFinite(tripMiles) && Number.isFinite(tripMinutes)
      ? t(`${tripMiles.toFixed(1)} mi · ${Math.round(tripMinutes)} min trip`, `${tripMiles.toFixed(1)} mi · ${Math.round(tripMinutes)} min de viaje`)
      : t("Trip distance unavailable", "Distancia del viaje no disponible");
    const dialogDueCents = driverPassengerDueCents(booking);
    const dialogFareLabel = dialogDueCents === null ? formatCurrency(booking.fareTotal, booking.currency) : formatCurrency(dialogDueCents / 100, booking.currency);
    meta.textContent = ` · ${dialogFareLabel} ${t("passenger fare", "tarifa del pasajero")}${booking.loyaltyDiscountCents > 0 ? t(" after rewards", " después de recompensas") : ""} · ${tripCopy}`;
    item.append(meta);
    const estimatePay = driverRouteEstimates.get(booking.id)?.offer;
    const offerPay = estimatePay || booking.offerBase || null;
    if (offerPay) {
      const totalCopy = driverOfferTotalCopy(offerPay);
      const pay = document.createElement("span");
      pay.className = "driver-offer-list__pay";
      const line = document.createElement("span");
      line.textContent = `${t("Est. take-home", "Pago neto est.")} ${totalCopy.total}`;
      if (estimatePay) {
        const copy = driverOfferPayCopy(estimatePay);
        const perMile = (cents) => cents == null ? t("Unavailable", "No disponible") : driverPayPerMileLabel(cents, offerPay.currency);
        line.textContent += ` · ${copy.hourly} · ${perMile(estimatePay.total.payPerMileCents)} ${t("total", "total")} · ${perMile(estimatePay.pickup.payPerMileCents)} ${t("to pickup", "a la recogida")} · ${perMile(estimatePay.trip.payPerMileCents)} ${t("trip", "viaje")}`;
      }
      pay.append(line);
      item.append(pay);
      const note = document.createElement("span");
      note.className = "driver-offer-list__meta";
      note.textContent = ` · ${totalCopy.totalNote}`;
      item.append(note);
      if (!estimatePay) {
        const hint = document.createElement("span");
        hint.className = "driver-offer-list__meta";
        hint.textContent = ` · ${t("Estimate the road route in the request to see take-home pay per hour and per mile.", "Estima la ruta por carretera en la solicitud para ver el pago neto por hora y por milla.")}`;
        item.append(hint);
      }
    } else {
      const hint = document.createElement("span");
      hint.className = "driver-offer-list__meta";
      hint.textContent = ` · ${t("Estimate the road route in the request to see take-home pay.", "Estima la ruta por carretera en la solicitud para ver el pago neto.")}`;
      item.append(hint);
    }
    list.append(item);
    existingIds.add(booking.id);
  }
  if (dialog.open) return;
  driverOfferDialogReturnFocus = activeDriverTab === "home"
    ? $("#driver-queue-heading")
    : $(`#driver-tab-${activeDriverTab}`);
  try {
    dialog.showModal();
    $("#driver-offer-review").focus();
  } catch {
    driverOfferDialogReturnFocus?.focus();
  }
}

async function loadDriverQueue({ quiet = false } = {}) {
  if (!bookingApi || isLoadingDriverQueue || !navigator.onLine) {
    if (!navigator.onLine && !quiet) {
      hidden("#driver-loading", true);
      hidden("#driver-empty", false);
      if (!currentDriverBookings.length) updateDriverQueueSummary();
      text("#driver-empty", t("Connect to the internet to load ride requests.", "Conéctate a internet para cargar las solicitudes de viaje."));
    }
    return;
  }
  isLoadingDriverQueue = true;
  const requestSequence = ++driverQueueRequestSequence;
  if (!quiet) {
    hidden("#driver-loading", false);
    hidden("#driver-empty", true);
    hidden("#driver-error", true);
    hidden("#driver-retry-button", true);
    $("#driver-list").hidden = true;
    updateDriverQueueSummary();
  }

  try {
    const result = await bookingApi.listBookings();
    if (requestSequence !== driverQueueRequestSequence) return;
    if (driverView.hidden || activePortalMode !== "driver" || signedInRole !== "driver") return;
    const bookings = normalizeBookings(result).filter((booking) =>
      !booking.isOwnRequest &&
      ["pending", "accepted", "assigned", "driver_en_route", "arrived", "in_progress", "completed"].includes(String(booking.status || "").toLowerCase()),
    );
    const pendingBookings = bookings.filter((booking) => String(booking.status || "").toLowerCase() === "pending");
    const pendingIds = new Set(pendingBookings.map((booking) => booking.id));
    if (hasDriverQueueBaseline) {
      const newOffers = pendingBookings.filter((booking) => !previousPendingDriverOfferIds.has(booking.id));
      if (newOffers.length) {
        showDriverOfferDialog(newOffers);
        if (areRideAlertsEnabled()) {
          const first = newOffers[0];
          const basePay = first.offerBase || null;
          const totalCopy = basePay ? driverOfferTotalCopy(basePay) : null;
          const trip = `${Number(first.distanceMiles).toFixed(1)} mi · ${Math.round(Number(first.durationMinutes))} min`;
          const title = newOffers.length === 1
            ? totalCopy
              ? t(`New ride request · ${totalCopy.total}`, `Nueva solicitud de viaje · ${totalCopy.total}`)
              : t("New ride request", "Nueva solicitud de viaje")
            : t(`${newOffers.length} new ride requests`, `${newOffers.length} solicitudes de viaje nuevas`);
          const body = newOffers.length === 1
            ? totalCopy
              ? t(`Est. take-home ${totalCopy.total}. ${totalCopy.totalNote} ${trip} trip · Pickup at ${first.pickupLabel || "the pickup point"}. Open Steadlane to review and respond.`, `Pago neto est. ${totalCopy.total}. ${totalCopy.totalNote} Viaje de ${trip} · Recogida en ${first.pickupLabel || "el punto de recogida"}. Abre Steadlane para revisar y responder.`)
              : t(`Passenger fare ${formatCurrency((driverPassengerDueCents(first) ?? Math.round(Number(first.fareTotal) * 100)) / 100, first.currency)}${first.loyaltyDiscountCents > 0 ? " after rewards" : ""} · ${trip} trip · Pickup at ${first.pickupLabel || "the pickup point"}. Open Steadlane to review and respond.`, `Tarifa del pasajero ${formatCurrency((driverPassengerDueCents(first) ?? Math.round(Number(first.fareTotal) * 100)) / 100, first.currency)}${first.loyaltyDiscountCents > 0 ? " después de recompensas" : ""} · viaje de ${trip} · Recogida en ${first.pickupLabel || "el punto de recogida"}. Abre Steadlane para revisar y responder.`)
            : t(`${newOffers.length} new ride requests. Open Steadlane to review and respond.`, `${newOffers.length} solicitudes de viaje nuevas. Abre Steadlane para revisar y responder.`);
          sendRideNotification(title, body, `steadlane-offer-${first.id}`, "/#driver-panel");
        }
      }
    }
    previousPendingDriverOfferIds = pendingIds;
    hasDriverQueueBaseline = true;
    renderDriverBookings(bookings);
    const locationSession = driverLocationSession;
    if (
      locationSession &&
      driverLocationSession === locationSession &&
      !bookings.some((booking) => booking.id === locationSession.bookingId && isActiveRide(booking))
    ) {
      await stopDriverLocationSharing({
        clearRemote: false,
        message: t("Location sharing stopped because this ride is no longer active.", "Se detuvo el uso compartido de ubicación porque este viaje ya no está activo."),
      });
    }
    hidden("#driver-loading", true);
    hidden("#driver-error", true);
    hidden("#driver-retry-button", true);
  } catch (error) {
    hidden("#driver-loading", true);
    hidden("#driver-empty", true);
    hidden("#driver-error", false);
    hidden("#driver-retry-button", false);
    if (!currentDriverBookings.length) updateDriverQueueSummary();
    text("#driver-error", errorMessage(error, t("We couldn’t load requests. Try again.", "No pudimos cargar las solicitudes. Inténtalo de nuevo.")));
  } finally {
    if (requestSequence === driverQueueRequestSequence) isLoadingDriverQueue = false;
  }
}

function updateDriverAvailabilityControls() {
  const canEditAvailability = driverAvailabilityLoaded && !isLoadingAvailability;
  for (const row of $$(".availability-day")) {
    const checkbox = row.querySelector('input[name="availability-day"]');
    checkbox.disabled = !canEditAvailability;
    for (const input of row.querySelectorAll('input[type="time"]')) {
      input.disabled = !canEditAvailability || !checkbox.checked;
      input.required = canEditAvailability && checkbox.checked;
    }
  }
  $("#save-availability-button").disabled =
    !canEditAvailability || !navigator.onLine || isSavingAvailability;
}

async function loadDriverAvailability() {
  if (!bookingApi || isLoadingAvailability || !navigator.onLine || signedInRole !== "driver") return;
  isLoadingAvailability = true;
  driverAvailabilityLoaded = false;
  hidden("#availability-loading", false);
  hidden("#availability-error", true);
  hidden("#availability-retry-button", true);
  updateDriverAvailabilityControls();
  const form = $("#availability-form");
  for (const input of form.querySelectorAll("input, button")) input.disabled = true;
  try {
    const result = await bookingApi.getDriverAvailability();
    const availability = Array.isArray(result) ? result : result?.availability;
    if (!Array.isArray(availability)) throw new Error(t("The availability schedule could not be read.", "No se pudo leer el horario de disponibilidad."));
    const byDay = new Map(availability.map((item) => [Number(item.dayOfWeek), item]));
    for (let day = 1; day <= 7; day += 1) {
      const row = $(`[data-availability-day="${day}"]`);
      const enabled = byDay.has(day);
      const checkbox = row.querySelector('input[name="availability-day"]');
      const start = row.querySelector('input[name="availability-start"]');
      const end = row.querySelector('input[name="availability-end"]');
      checkbox.checked = enabled;
      start.disabled = !enabled;
      end.disabled = !enabled;
      start.required = enabled;
      end.required = enabled;
      start.value = enabled ? String(byDay.get(day).startTime || "").slice(0, 5) : "";
      end.value = enabled ? byDay.get(day).endTime === "24:00" ? "00:00" : String(byDay.get(day).endTime || "").slice(0, 5) : "";
    }
    driverAvailabilityLoaded = true;
    hidden("#availability-empty", availability.length > 0);
  } catch (error) {
    hidden("#availability-error", false);
    hidden("#availability-retry-button", false);
    text("#availability-error", errorMessage(error, t("We couldn’t load your availability. Try again.", "No pudimos cargar tu disponibilidad. Inténtalo de nuevo.")));
  } finally {
    hidden("#availability-loading", true);
    isLoadingAvailability = false;
    updateDriverAvailabilityControls();
  }
}

async function saveDriverAvailability(event) {
  event.preventDefault();
  if (signedInRole !== "driver" || !bookingApi || !navigator.onLine || isSavingAvailability) return;
  if (!driverAvailabilityLoaded) {
    setFormError($("#availability-form-error"), t("Load your saved weekly availability before saving changes.", "Carga tu disponibilidad semanal guardada antes de guardar los cambios."));
    return;
  }
  const rows = $$(".availability-day");
  const availability = [];
  setFormError($("#availability-form-error"), "");
  for (const row of rows) {
    const day = Number(row.dataset.availabilityDay);
    const checkbox = row.querySelector('input[name="availability-day"]');
    const start = row.querySelector('input[name="availability-start"]');
    const end = row.querySelector('input[name="availability-end"]');
    start.setCustomValidity("");
    end.setCustomValidity("");
    if (!checkbox.checked) continue;
    if (!start.value || !end.value) {
      (start.value ? end : start).setCustomValidity(t("Choose both a start and end time.", "Elige una hora de inicio y una de fin."));
      (start.value ? end : start).focus();
      setFormError($("#availability-form-error"), t(`${row.querySelector("span").textContent} needs a start and end time.`, `${row.querySelector("span").textContent} necesita una hora de inicio y una de fin.`));
      return;
    }
    if (end.value !== "00:00" && end.value <= start.value) {
      end.setCustomValidity(t("End time must be later than start time. Overnight availability is not supported.", "La hora de fin debe ser posterior a la hora de inicio. No se admite disponibilidad nocturna."));
      end.focus();
      setFormError($("#availability-form-error"), t(`${row.querySelector("span").textContent} must end later than it starts. Overnight windows aren’t supported.`, `${row.querySelector("span").textContent} debe terminar después de empezar. No se admiten horarios nocturnos.`));
      return;
    }
    availability.push({ dayOfWeek: day, startTime: start.value, endTime: end.value === "00:00" ? "24:00" : end.value });
  }

  isSavingAvailability = true;
  $("#save-availability-button").disabled = true;
  text("#availability-save-status", t("Saving your weekly availability…", "Guardando tu disponibilidad semanal…"));
  try {
    const result = await bookingApi.saveDriverAvailability({ availability });
    const saved = Array.isArray(result) ? result : result?.availability;
    if (!Array.isArray(saved)) throw new Error(t("The service did not confirm the availability schedule.", "El servicio no confirmó el horario de disponibilidad."));
    text("#availability-save-status", t("Availability saved.", "Disponibilidad guardada."));
    hidden("#availability-empty", saved.length > 0);
    hidden("#availability-error", true);
  } catch (error) {
    setFormError($("#availability-form-error"), errorMessage(error, t("We couldn’t save your availability. Try again.", "No pudimos guardar tu disponibilidad. Inténtalo de nuevo.")));
    text("#availability-save-status", "");
  } finally {
    isSavingAvailability = false;
    updateDriverAvailabilityControls();
  }
}

async function handleDriverAction(event) {
  const messagesRetry = event.target.closest("[data-driver-messages-retry]");
  if (messagesRetry) {
    const request = messagesRetry.closest("[data-driver-request]");
    if (request?.dataset.bookingId) void loadQuickMessages(request.dataset.bookingId, { force: true });
    return;
  }
  const quickMessageButton = event.target.closest("[data-quick-message]");
  if (quickMessageButton) {
    if (quickMessageButton.disabled) return;
    const request = quickMessageButton.closest("[data-driver-request]");
    if (request?.dataset.bookingId) void sendQuickMessage(request.dataset.bookingId, quickMessageButton.dataset.quickMessage);
    return;
  }
  const estimateButton = event.target.closest("[data-driver-route-estimate]");
  if (estimateButton) {
    await requestDriverRouteEstimate(estimateButton);
    return;
  }
  if (event.target.closest("[data-driver-lifecycle]")) {
    await handleDriverLifecycle(event);
    return;
  }
  if (event.target.closest("[data-driver-location]")) {
    await handleDriverLocationAction(event);
    return;
  }
  const button = event.target.closest("[data-action='accept'], [data-action='decline']");
  const request = button?.closest("[data-driver-request]");
  const bookingId = request?.dataset.bookingId;
  if (!button || !bookingId || button.disabled || !navigator.onLine) return;
  const action = button.dataset.action;
  if (!driverActionAllowed(action, request)) return;
  const feedback = request.querySelector("[data-request-feedback]");
  const buttons = [...request.querySelectorAll("[data-action]")];
  buttons.forEach((item) => (item.disabled = true));
  feedback.hidden = false;
  feedback.textContent = action === "accept" ? t("Accepting request…", "Aceptando solicitud…") : t("Declining request…", "Rechazando solicitud…");

  try {
    await bookingApi.respondToBooking({ bookingId, decision: action });
    text("#driver-action-status", action === "accept" ? t("Ride accepted.", "Viaje aceptado.") : t("Ride declined.", "Viaje rechazado."));
    await loadDriverQueue({ quiet: true });
  } catch (error) {
    feedback.textContent = errorMessage(error, t("We couldn’t update this request. Refresh the list and try again.", "No pudimos actualizar esta solicitud. Actualiza la lista e inténtalo de nuevo."));
    buttons.forEach((item) => {
      item.disabled = !navigator.onLine || !driverActionAllowed(item.dataset.action, request);
    });
  }
}

async function synchronizeSession(session) {
  if (isPasswordRecovery) {
    showPasswordRecoveryPanel();
    return;
  }
  const sequence = ++sessionSequence;
  if (!session?.access_token) {
    paymentPreferenceUserId = null;
    paymentMethodSelect.value = "card";
    if (driverLocationSession) void stopDriverLocationSharing({ clearRemote: true, message: t("Location sharing stopped because you signed out.", "Se detuvo el uso compartido de ubicación porque cerraste sesión.") });
    clearPassengerSessionState();
    sessionUserId = null;
    if (currentQuote?.id) invalidateRouteAndQuote(t("You’re signed out. Get a new public estimate or sign in to request a ride.", "Cerraste sesión. Obtén un estimado público nuevo o inicia sesión para solicitar un viaje."));
    showPublicPlanner();
    return;
  }

  const nextUserId = session.user?.id || null;
  if (sessionUserId && nextUserId && sessionUserId !== nextUserId) {
    if (driverLocationSession) void stopDriverLocationSharing({ clearRemote: true, message: t("Location sharing stopped because the account changed.", "Se detuvo el uso compartido de ubicación porque cambió la cuenta.") });
    clearPassengerSessionState();
    clearSavedPlaces();
  }
  sessionUserId = nextUserId;

  appShell.dataset.authState = "checking-account";
  try {
    const result = await bookingApi.getProfile();
    if (sequence !== sessionSequence) return;
    const profile = result?.profile ?? result;
    showRoleView(profile, session.user?.email);
    if (pendingOwnerSupportConversationId && profile?.pricingAdmin === true && supportTicketsEnabled) {
      const conversationId = pendingOwnerSupportConversationId;
      pendingOwnerSupportConversationId = null;
      ownerSupportManager.open = true;
      void loadOwnerSupportConversation(conversationId);
    }
    if (isCustomerMode()) {
      if (pendingDirectReturn) void completePendingDirectReturn();
      else void loadHistory({ quiet: true });
    }
  } catch (error) {
    if (sequence !== sessionSequence) return;
    const message = errorMessage(error, t("We couldn’t verify this account.", "No pudimos verificar esta cuenta."));
    await authClient.auth.signOut();
    showAuthView(message);
  }
}

async function loadPublicPricing() {
  hidden("#pricing-loading", false);
  hidden("#pricing-error", true);
  hidden("#pricing-retry-button", true);
  try {
    const result = await bookingApi.getPricing();
    const rates = result?.rates;
    if (
      result?.currency !== "USD" ||
      result?.provisional !== true ||
      !rates ||
      ![rates.baseFare, rates.perMile, rates.perMinute, rates.minimumFare, rates.bookingFee].every(Number.isFinite) ||
      !(rates.stopFeePerStop === null || Number.isFinite(rates.stopFeePerStop))
    ) throw new Error(t("The rate schedule is incomplete.", "El esquema de tarifas está incompleto."));
    renderPricingSchedule(result);
  } catch (error) {
    hidden("#pricing-list", true);
    hidden("#pricing-error", false);
    hidden("#pricing-retry-button", false);
    text("#pricing-error", errorMessage(error, t("Sample rates are unavailable right now.", "Las tarifas de muestra no están disponibles en este momento.")));
  } finally {
    hidden("#pricing-loading", true);
  }
}

function renderPricingSchedule(result) {
  currentRateSchedule = result;
  const { rates, currency } = result;
  text("#rate-base", formatCurrency(rates.baseFare, currency));
  text("#rate-mile", t(`${formatCurrency(rates.perMile, currency)} / mile`, `${formatCurrency(rates.perMile, currency)} / milla`));
  text("#rate-minute", t(`${formatCurrency(rates.perMinute, currency)} / minute`, `${formatCurrency(rates.perMinute, currency)} / minuto`));
  text("#rate-minimum", formatCurrency(rates.minimumFare, currency));
  text("#rate-booking", formatCurrency(rates.bookingFee, currency));
  hidden("#rate-stop-row", false);
  text("#rate-stop", rates.stopFeePerStop === null ? t("Not set", "Sin definir") : formatCurrency(rates.stopFeePerStop, currency));
  hidden("#pricing-list", false);
  const form = $("#owner-rate-form");
  form.hidden = !pricingAdmin;
  if (pricingAdmin) {
    $("#owner-rate-base").value = String(rates.baseFare);
    $("#owner-rate-mile").value = String(rates.perMile);
    $("#owner-rate-minute").value = String(rates.perMinute);
    $("#owner-rate-minimum").value = String(rates.minimumFare);
    $("#owner-rate-booking").value = String(rates.bookingFee);
    $("#owner-rate-stop").value = rates.stopFeePerStop === null ? "" : String(rates.stopFeePerStop);
  }
}

function setDriverDirectoryBusy(busy) {
  const form = $("#driver-directory-form");
  form.setAttribute("aria-busy", String(busy));
  const disabled = busy || !driverProfilesEnabled || !driverDirectoryLoaded || !navigator.onLine;
  for (const control of form.querySelectorAll("input, textarea")) control.disabled = disabled;
  $("#driver-directory-save").disabled = disabled;
  $("#driver-profile-photo-remove").disabled = disabled || !driverProfilePhotoAvailable;
}

function applyDriverDirectoryProfile(profile) {
  if (!profile || typeof profile !== "object") throw new Error(t("The driver profile response was incomplete.", "La respuesta del perfil del conductor estaba incompleta."));
  const vehicle = profile.vehicle && typeof profile.vehicle === "object" ? profile.vehicle : {};
  $("#driver-directory-visible").checked = profile.visible === true;
  $("#driver-directory-name").value = profile.displayName || "";
  $("#driver-hometown").value = profile.hometown || "";
  $("#driver-languages").value = Array.isArray(profile.languages) ? profile.languages.join(", ") : "";
  $("#driver-vehicle-make").value = vehicle.make || "";
  $("#driver-vehicle-model").value = vehicle.model || "";
  $("#driver-vehicle-color").value = vehicle.color || "";
  $("#driver-license-plate").value = profile.licensePlate || "";
  $("#driver-story").value = profile.drivingStory || "";
  driverProfilePhotoAvailable = profile.photoAvailable === true;
  hidden("#driver-profile-photo-existing", !driverProfilePhotoAvailable);
  text("#driver-profile-photo-existing", driverProfilePhotoAvailable
    ? t("A private profile photo is saved. It is shown only to the passenger assigned to your ride.", "Hay una foto de perfil privada guardada. Solo la ve el pasajero asignado a tu viaje.")
    : t("No profile photo is saved.", "No hay una foto de perfil guardada."));
  hidden("#driver-profile-photo-remove", !driverProfilePhotoAvailable);
  updateDriverProfileRequiredState();
}

function updateDriverProfileRequiredState() {
  const visible = $("#driver-directory-visible").checked;
  const requirements = [
    ["#driver-directory-name", t("Enter the name customers will see.", "Escribe el nombre que verán los clientes.")],
    ["#driver-hometown", t("Enter a hometown, not a street address.", "Escribe una ciudad natal, no una dirección postal.")],
    ["#driver-vehicle-make", t("Enter your vehicle make.", "Escribe la marca de tu vehículo.")],
    ["#driver-vehicle-model", t("Enter your vehicle model.", "Escribe el modelo de tu vehículo.")],
    ["#driver-vehicle-color", t("Enter your vehicle color.", "Escribe el color de tu vehículo.")],
    ["#driver-license-plate", t("Enter the plate customers need to identify your assigned pickup.", "Escribe la placa que los clientes necesitan para identificar tu recogida asignada.")],
  ];
  for (const [selector, message] of requirements) {
    const input = $(selector);
    input.required = visible;
    input.setCustomValidity(visible && !input.value.trim() ? message : "");
  }
  const languages = $("#driver-languages");
  languages.required = visible;
  const parsedLanguages = languages.value.split(",").map((item) => item.trim()).filter(Boolean);
  const uniqueLanguages = new Set(parsedLanguages.map((item) => item.toLowerCase()));
  languages.setCustomValidity(visible && parsedLanguages.length === 0
    ? t("Enter at least one language customers can speak with you.", "Escribe al menos un idioma en el que los clientes puedan hablar contigo.")
    : parsedLanguages.length > 10
      ? t("Enter up to 10 languages, separated by commas.", "Escribe hasta 10 idiomas, separados por comas.")
    : parsedLanguages.some((item) => item.length > 40)
      ? t("Keep each language name to 40 characters or fewer.", "Usa nombres de idioma de 40 caracteres o menos.")
      : uniqueLanguages.size !== parsedLanguages.length
        ? t("Remove duplicate language names.", "Quita los nombres de idioma duplicados.")
        : "");
}

async function loadDriverDirectoryProfile({ force = false } = {}) {
  if (signedInRole !== "driver" || driverView.hidden) return;
  if (!driverProfilesEnabled) {
    $("#driver-directory-form").hidden = true;
    hidden("#driver-profile-disabled", false);
    hidden("#driver-directory-loading", true);
    hidden("#driver-directory-error", true);
    hidden("#driver-directory-retry", true);
    return;
  }
  hidden("#driver-profile-disabled", true);
  $("#driver-directory-form").hidden = false;
  if (signedInRole !== "driver" || driverView.hidden || !bookingApi || isLoadingDriverDirectory || (driverDirectoryLoaded && !force)) return;
  const sequence = ++driverDirectoryRequestSequence;
  isLoadingDriverDirectory = true;
  setDriverDirectoryBusy(true);
  hidden("#driver-directory-loading", false);
  hidden("#driver-directory-error", true);
  hidden("#driver-directory-retry", true);
  try {
    const result = await bookingApi.getDriverDirectoryProfile();
    if (sequence !== driverDirectoryRequestSequence || signedInRole !== "driver") return;
    applyDriverDirectoryProfile(result?.profile);
    setDriverDirectoryBusy(false);
    driverDirectoryLoaded = true;
  } catch (error) {
    if (sequence !== driverDirectoryRequestSequence) return;
    hidden("#driver-directory-error", false);
    text("#driver-directory-error", errorMessage(error, t("We couldn’t load your directory profile.", "No pudimos cargar tu perfil del directorio.")));
    hidden("#driver-directory-retry", false);
  } finally {
    if (sequence === driverDirectoryRequestSequence) {
      hidden("#driver-directory-loading", true);
      isLoadingDriverDirectory = false;
      setDriverDirectoryBusy(false);
    }
  }
}

async function canvasBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error(t("The photo could not be prepared. Choose another image.", "No se pudo preparar la foto. Elige otra imagen."))), type, quality);
  });
}

async function preparePrivateDriverPhoto(file) {
  const acceptedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
  if (!file || !acceptedTypes.has(file.type)) throw new Error(t("Choose a JPEG, PNG, or WebP photo.", "Elige una foto JPEG, PNG o WebP."));
  if (file.size <= 0 || file.size > 20 * 1024 * 1024) {
    throw new Error(t("Choose a photo smaller than 20 MB before processing.", "Elige una foto de menos de 20 MB antes de procesarla."));
  }

  let source;
  let objectUrl = "";
  let bitmap = null;
  try {
    if (typeof createImageBitmap === "function") {
      // The browser applies the source image's EXIF orientation; canvas re-encoding strips metadata.
      bitmap = await createImageBitmap(file);
      source = bitmap;
    } else {
      objectUrl = URL.createObjectURL(file);
      const image = new Image();
      image.src = objectUrl;
      await image.decode();
      source = image;
    }

    const sourceWidth = source.width || source.naturalWidth;
    const sourceHeight = source.height || source.naturalHeight;
    if (
      !Number.isSafeInteger(sourceWidth) || !Number.isSafeInteger(sourceHeight) ||
      sourceWidth < 1 || sourceHeight < 1 || sourceWidth > 20_000 || sourceHeight > 20_000 ||
      sourceWidth * sourceHeight > 40_000_000
    ) throw new Error(t("This image is too large to process safely. Choose a smaller photo.", "Esta imagen es demasiado grande para procesarla de forma segura. Elige una foto más pequeña."));

    let scale = Math.min(1, 1600 / Math.max(sourceWidth, sourceHeight));
    let prepared = null;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(sourceWidth * scale));
      canvas.height = Math.max(1, Math.round(sourceHeight * scale));
      const context = canvas.getContext("2d", { alpha: true });
      if (!context) throw new Error(t("This browser cannot prepare the selected photo.", "Este navegador no puede preparar la foto seleccionada."));
      context.drawImage(source, 0, 0, canvas.width, canvas.height);
      const qualities = [0.86, 0.78, 0.7];
      for (const quality of qualities) {
        const blob = await canvasBlob(canvas, "image/webp", quality);
        if (!["image/webp", "image/png"].includes(blob.type)) continue;
        if (blob.size <= 2 * 1024 * 1024) {
          prepared = blob;
          break;
        }
      }
      if (prepared) break;
      scale *= 0.78;
    }
    if (!prepared) throw new Error(t("The processed photo is still larger than 2 MB. Choose a simpler or smaller image.", "La foto procesada sigue pesando más de 2 MB. Elige una imagen más sencilla o más pequeña."));
    return prepared;
  } finally {
    bitmap?.close();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

async function uploadPrivateDriverPhoto(file, sequence) {
  isUploadingDriverPhoto = true;
  $("#driver-profile-photo").disabled = true;
  $("#driver-profile-photo-remove").disabled = true;
  hidden("#driver-profile-photo-error", true);
  hidden("#driver-profile-photo-status", false);
  text("#driver-profile-photo-status", t("Preparing photo and removing image metadata…", "Preparando la foto y quitando los metadatos de la imagen…"));
  try {
    const blob = await preparePrivateDriverPhoto(file);
    if (sequence !== driverDirectoryRequestSequence || signedInRole !== "driver") return;
    if (!supabaseProjectUrl) throw new Error(t("Private photo storage is not configured.", "El almacenamiento privado de fotos no está configurado."));
    const allowedOrigin = new URL(supabaseProjectUrl).origin;
    const { upload } = await bookingApi.createDriverPhotoUploadUrl({
      contentType: blob.type,
      byteLength: blob.size,
    });
    const uploadUrl = new URL(upload?.url || "");
    if (
      upload?.method !== "PUT" || uploadUrl.protocol !== "https:" || uploadUrl.origin !== allowedOrigin ||
      upload.contentType !== blob.type || upload.headers?.["x-upsert"] !== "true" ||
      !Number.isFinite(Date.parse(upload.expiresAt)) || Date.parse(upload.expiresAt) <= Date.now()
    ) throw new Error(t("The private photo upload link is invalid or expired. Try again.", "El enlace privado para subir la foto no es válido o venció. Inténtalo de nuevo."));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    await bookingApi.uploadDriverProfilePhoto({
      url: uploadUrl.href,
      contentType: blob.type,
      headers: upload.headers,
      bytes,
    });
    const finalized = await bookingApi.finalizeDriverPhotoUpload({ photoId: upload.photoId });
    if (sequence !== driverDirectoryRequestSequence || signedInRole !== "driver") return;
    applyDriverDirectoryProfile(finalized?.profile);
    $("#driver-profile-photo").value = "";
    hidden("#driver-profile-photo-status", false);
    text("#driver-profile-photo-status", t("Private driver photo uploaded. Customers can see it only after you’re assigned to their ride.", "Foto privada del conductor subida. Los clientes solo pueden verla después de que te asignen a su viaje."));
  } catch (error) {
    if (sequence !== driverDirectoryRequestSequence) return;
    hidden("#driver-profile-photo-error", false);
    text("#driver-profile-photo-error", errorMessage(error, t("We couldn’t upload the photo. Try again.", "No pudimos subir la foto. Inténtalo de nuevo.")));
    hidden("#driver-profile-photo-status", true);
  } finally {
    isUploadingDriverPhoto = false;
    setDriverDirectoryBusy(isSavingDriverDirectory || isLoadingDriverDirectory);
  }
}

async function saveDriverDirectoryProfile(event) {
  event.preventDefault();
  if (
    signedInRole !== "driver" || !bookingApi || !navigator.onLine ||
    isSavingDriverDirectory
  ) return;
  const form = $("#driver-directory-form");
  const visible = $("#driver-directory-visible").checked;
  updateDriverProfileRequiredState();
  if (!form.reportValidity()) return;
  const languages = [...new Map($("#driver-languages").value.split(",")
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => [item.toLowerCase(), item])).values()];
  const profile = {
    visible,
    displayName: $("#driver-directory-name").value.trim(),
    hometown: $("#driver-hometown").value.trim(),
    languages,
    vehicle: {
      make: $("#driver-vehicle-make").value.trim(),
      model: $("#driver-vehicle-model").value.trim(),
      color: $("#driver-vehicle-color").value.trim(),
    },
    licensePlate: $("#driver-license-plate").value.trim(),
    drivingStory: $("#driver-story").value.trim(),
  };
  const photo = $("#driver-profile-photo").files?.[0] || null;
  isSavingDriverDirectory = true;
  setDriverDirectoryBusy(true);
  hidden("#driver-directory-save-error", true);
  hidden("#driver-directory-status", false);
  text("#driver-directory-status", t("Saving your directory profile…", "Guardando tu perfil del directorio…"));
  const sequence = driverDirectoryRequestSequence;
  try {
    const result = await bookingApi.updateDriverDirectoryProfile(profile);
    if (sequence !== driverDirectoryRequestSequence || signedInRole !== "driver") return;
    applyDriverDirectoryProfile(result?.profile);
    text("#driver-directory-status", result.profile.visible
      ? t("Your profile is listed for customer requests. Your request goes to a selected driver first, then favorites in order, then other eligible drivers.", "Tu perfil aparece para solicitudes de clientes. Tu solicitud va primero a un conductor seleccionado, luego a tus favoritos en orden y después a otros conductores elegibles.")
      : t("Your profile is saved but not listed in the customer directory.", "Tu perfil está guardado pero no aparece en el directorio de clientes."));
    driverDirectoryLoaded = true;
    if (photo) await uploadPrivateDriverPhoto(photo, sequence);
  } catch (error) {
    if (sequence !== driverDirectoryRequestSequence) return;
    hidden("#driver-directory-save-error", false);
    text("#driver-directory-save-error", errorMessage(error, t("We couldn’t save your directory profile. Try again.", "No pudimos guardar tu perfil del directorio. Inténtalo de nuevo.")));
    hidden("#driver-directory-status", true);
  } finally {
    if (sequence === driverDirectoryRequestSequence) {
      isSavingDriverDirectory = false;
      setDriverDirectoryBusy(false);
    }
  }
}

async function removeDriverDirectoryPhoto() {
  if (!driverProfilesEnabled || signedInRole !== "driver" || !driverProfilePhotoAvailable || !bookingApi || !navigator.onLine) return;
  $("#driver-profile-photo-remove").disabled = true;
  hidden("#driver-profile-photo-error", true);
  hidden("#driver-profile-photo-status", false);
  text("#driver-profile-photo-status", t("Removing your private profile photo…", "Quitando tu foto de perfil privada…"));
  try {
    const result = await bookingApi.deleteDriverPhoto();
    applyDriverDirectoryProfile(result?.profile);
    hidden("#driver-profile-photo-status", false);
    text("#driver-profile-photo-status", t("Your private profile photo was removed.", "Se quitó tu foto de perfil privada."));
  } catch (error) {
    hidden("#driver-profile-photo-error", false);
    text("#driver-profile-photo-error", errorMessage(error, t("We couldn’t remove the photo. Try again.", "No pudimos quitar la foto. Inténtalo de nuevo.")));
    setDriverDirectoryBusy(false);
  }
}

function validAdminAccount(account) {
  const uuid = typeof account?.id === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(account.id);
  const validTimestamp = (value) => typeof value === "string" && Number.isFinite(new Date(value).getTime());
  return Boolean(
    uuid &&
    (account.role === "passenger" || account.role === "driver") &&
    (account.email === null || (typeof account.email === "string" && account.email.length <= 254)) &&
    (account.fullName === null || (typeof account.fullName === "string" && account.fullName.length <= 120)) &&
    (account.emailConfirmedAt === null || validTimestamp(account.emailConfirmedAt)) &&
    validTimestamp(account.createdAt),
  );
}

function validAdminAccountCursor(cursor) {
  return cursor === null || Boolean(
    cursor &&
    typeof cursor === "object" &&
    typeof cursor.id === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(cursor.id) &&
    typeof cursor.createdAt === "string" &&
    Number.isFinite(new Date(cursor.createdAt).getTime()),
  );
}

function updateOwnerAccountRowControls(row) {
  const roleSelect = row.querySelector("[data-owner-account-role]");
  const saveButton = row.querySelector("[data-owner-account-save]");
  const attestation = row.querySelector("[data-owner-account-attestation]");
  const attestationCheckbox = row.querySelector("[data-owner-account-checks-attested]");
  const confirmed = row.dataset.emailConfirmed === "true";
  const saving = row.dataset.saving === "true";
  const requiresAttestation = roleSelect.value === "driver" && row.dataset.currentRole !== "driver";
  roleSelect.disabled = !pricingAdmin || !confirmed || saving;
  attestation.hidden = !requiresAttestation;
  attestationCheckbox.disabled = !pricingAdmin || !confirmed || saving || !navigator.onLine || !requiresAttestation;
  if (!requiresAttestation) attestationCheckbox.checked = false;
  saveButton.disabled = !pricingAdmin || !confirmed || saving || !navigator.onLine ||
    roleSelect.value === row.dataset.currentRole || (requiresAttestation && !attestationCheckbox.checked);
}

function updateOwnerAccountControls() {
  if (!ownerAccountManager) return;
  $("#owner-account-search-button").disabled = !pricingAdmin || !navigator.onLine || isLoadingOwnerAccounts;
  $("#owner-account-load-more").disabled = !pricingAdmin || !navigator.onLine || isLoadingOwnerAccounts || !ownerAccountNextCursor;
  for (const row of $$("#owner-account-list .owner-account-row")) updateOwnerAccountRowControls(row);
}

function renderOwnerAccountRow(account) {
  const fragment = ownerAccountRowTemplate.content.cloneNode(true);
  const row = fragment.querySelector(".owner-account-row");
  const name = typeof account.fullName === "string" ? account.fullName.trim() : "";
  const email = typeof account.email === "string" ? account.email : "";
  const displayName = name || email || t("Unnamed account", "Cuenta sin nombre");
  const roleSelect = row.querySelector("[data-owner-account-role]");
  const roleLabel = row.querySelector("[data-owner-account-role-label]");
  const attestationCheckbox = row.querySelector("[data-owner-account-checks-attested]");
  const saveButton = row.querySelector("[data-owner-account-save]");
  row.dataset.accountId = account.id;
  row.dataset.currentRole = account.role;
  row.dataset.emailConfirmed = String(Boolean(account.emailConfirmedAt));
  row.dataset.saving = "false";
  row.querySelector("[data-owner-account-name]").textContent = name || t("Name not provided", "Nombre no proporcionado");
  row.querySelector("[data-owner-account-email]").textContent = email || t("Email not available", "Correo no disponible");
  row.querySelector("[data-owner-account-verification]").textContent = account.emailConfirmedAt
    ? t("Email confirmed", "Correo confirmado")
    : t("Email not confirmed. Access changes are locked until the address is confirmed.", "Correo no confirmado. Los cambios de acceso están bloqueados hasta que se confirme la dirección.");
  roleSelect.id = `owner-account-role-${account.id}`;
  roleLabel.htmlFor = roleSelect.id;
  attestationCheckbox.id = `owner-account-checks-attested-${account.id}`;
  roleSelect.setAttribute("aria-label", t(`Account access for ${displayName}`, `Acceso de cuenta para ${displayName}`));
  roleSelect.value = account.role;
  saveButton.setAttribute("aria-label", t(`Save access for ${displayName}`, `Guardar acceso para ${displayName}`));
  updateOwnerAccountRowControls(row);
  return fragment;
}

function validAdminAccountResult(result) {
  return Boolean(
    result &&
    Array.isArray(result.accounts) &&
    result.accounts.every(validAdminAccount) &&
    validAdminAccountCursor(result.nextCursor),
  );
}

async function loadOwnerAccounts({ append = false } = {}) {
  if (!pricingAdmin || !bookingApi || isLoadingOwnerAccounts) return;
  if (!navigator.onLine) {
    hidden("#owner-account-error", false);
    text("#owner-account-error", t("Connect to the internet to search accounts.", "Conéctate a internet para buscar cuentas."));
    return;
  }
  const search = append ? ownerAccountSearch : ownerAccountSearchInput.value.trim();
  if (search.length > 120) {
    hidden("#owner-account-error", false);
    text("#owner-account-error", t("Search terms must be 120 characters or fewer.", "Los términos de búsqueda deben tener 120 caracteres o menos."));
    return;
  }
  const cursor = append ? ownerAccountNextCursor : null;
  if (append && !cursor) return;
  ownerAccountSearch = search;
  const requestSequence = ++ownerAccountRequestSequence;
  const ownerSessionSequence = sessionSequence;
  const ownerUserId = sessionUserId;
  isLoadingOwnerAccounts = true;
  hidden("#owner-account-error", true);
  hidden("#owner-account-status", true);
  hidden("#owner-account-empty", true);
  hidden("#owner-account-load-more", true);
  if (!append) {
    ownerAccountNextCursor = null;
    ownerAccountList.replaceChildren();
    ownerAccountList.hidden = true;
  }
  ownerAccountList.setAttribute("aria-busy", "true");
  text("#owner-account-loading", append ? t("Loading more accounts…", "Cargando más cuentas…") : t("Searching accounts…", "Buscando cuentas…"));
  hidden("#owner-account-loading", false);
  updateOwnerAccountControls();

  try {
    const result = await bookingApi.listAdminAccounts({ search, ...(cursor ? { cursor } : {}) });
    if (
      requestSequence !== ownerAccountRequestSequence ||
      ownerSessionSequence !== sessionSequence ||
      ownerUserId !== sessionUserId ||
      !pricingAdmin
    ) return;
    if (!validAdminAccountResult(result)) throw new Error(t("The account service returned an invalid list.", "El servicio de cuentas devolvió una lista no válida."));
    const existingIds = new Set([...ownerAccountList.children].map((row) => row.dataset.accountId));
    for (const account of result.accounts) {
      if (!existingIds.has(account.id)) {
        ownerAccountList.append(renderOwnerAccountRow(account));
        existingIds.add(account.id);
      }
    }
    ownerAccountNextCursor = result.nextCursor;
    ownerAccountsLoaded = true;
    const hasAccounts = ownerAccountList.childElementCount > 0;
    ownerAccountList.hidden = !hasAccounts;
    hidden("#owner-account-empty", hasAccounts);
    hidden("#owner-account-status", !hasAccounts);
    if (!hasAccounts) {
      text("#owner-account-empty", search ? t("No accounts match this name or email.", "Ninguna cuenta coincide con este nombre o correo.") : t("No accounts were found.", "No se encontraron cuentas."));
    } else {
      const count = ownerAccountList.childElementCount;
      text("#owner-account-status", t(`${count} ${count === 1 ? t("account", "cuenta") : t("accounts", "cuentas")} shown${ownerAccountNextCursor ? ". More accounts are available." : "."}`, `${count} ${count === 1 ? t("account", "cuenta") : t("accounts", "cuentas")} en la lista${ownerAccountNextCursor ? t(". More accounts are available.", ". Hay más cuentas disponibles.") : "."}`));
    }
    hidden("#owner-account-load-more", !ownerAccountNextCursor);
  } catch (error) {
    if (
      requestSequence !== ownerAccountRequestSequence ||
      ownerSessionSequence !== sessionSequence ||
      ownerUserId !== sessionUserId
    ) return;
    hidden("#owner-account-error", false);
    text("#owner-account-error", errorMessage(error, t("We couldn’t load accounts. Try again.", "No pudimos cargar las cuentas. Inténtalo de nuevo.")));
  } finally {
    if (requestSequence === ownerAccountRequestSequence) {
      isLoadingOwnerAccounts = false;
      ownerAccountList.setAttribute("aria-busy", "false");
      hidden("#owner-account-loading", true);
      updateOwnerAccountControls();
    }
  }
}

async function saveOwnerAccountRole(button) {
  const row = button.closest(".owner-account-row");
  const accountId = row?.dataset.accountId;
  const roleSelect = row?.querySelector("[data-owner-account-role]");
  const errorOutput = row?.querySelector("[data-owner-account-row-error]");
  const statusOutput = row?.querySelector("[data-owner-account-row-status]");
  const checksAttestedInput = row?.querySelector("[data-owner-account-checks-attested]");
  const role = roleSelect?.value;
  const previousRole = row?.dataset.currentRole;
  if (
    !row || !accountId || !roleSelect || !errorOutput || !statusOutput || !checksAttestedInput ||
    !pricingAdmin || !bookingApi || !navigator.onLine || row.dataset.saving === "true" ||
    !["passenger", "driver"].includes(role) || role === previousRole ||
    row.dataset.emailConfirmed !== "true"
  ) return;

  if (role === "driver" && previousRole !== "driver" && !checksAttestedInput.checked) {
    errorOutput.hidden = false;
    errorOutput.textContent = t("Confirm that the off-app license, insurance, and background checks are complete before granting driver access.", "Confirma que la licencia, el seguro y la verificación de antecedentes hechos fuera de la app estén completos antes de otorgar acceso de conductor.");
    checksAttestedInput.focus();
    return;
  }

  const ownerSessionSequence = sessionSequence;
  const ownerUserId = sessionUserId;
  row.dataset.saving = "true";
  row.setAttribute("aria-busy", "true");
  errorOutput.hidden = true;
  statusOutput.hidden = false;
  statusOutput.textContent = t("Saving account access…", "Guardando acceso de cuenta…");
  updateOwnerAccountRowControls(row);
  try {
    const result = await bookingApi.updateAdminAccountRole({ accountId, role, checksAttested: role === "driver" });
    if (ownerSessionSequence !== sessionSequence || ownerUserId !== sessionUserId || !pricingAdmin) return;
    const savedAccount = result?.account;
    if (savedAccount?.id !== accountId || savedAccount.role !== role) {
      throw new Error(t("The account access change could not be confirmed.", "No se pudo confirmar el cambio de acceso de la cuenta."));
    }
    row.dataset.currentRole = role;
    roleSelect.value = role;
    statusOutput.textContent = t(`Saved: ${role === "driver" ? "Driver + passenger" : "Passenger only"}.`, `Guardado: ${role === "driver" ? t("Driver + passenger", "Conductor + pasajero") : t("Passenger only", "Solo pasajero")}.`);
    if (accountId === ownerUserId && authClient) {
      try {
        const { data, error } = await authClient.auth.getSession();
        if (error) throw error;
        if (data?.session) await synchronizeSession(data.session);
      } catch {
        statusOutput.textContent = t("Access saved. Sign out and back in to refresh your current mode.", "Acceso guardado. Cierra sesión y vuelve a entrar para actualizar tu modo actual.");
      }
    }
  } catch (error) {
    if (ownerSessionSequence !== sessionSequence || ownerUserId !== sessionUserId) return;
    roleSelect.value = previousRole;
    errorOutput.hidden = false;
    errorOutput.textContent = errorMessage(error, t("We couldn’t update this account. Try again.", "No pudimos actualizar esta cuenta. Inténtalo de nuevo."));
    statusOutput.hidden = true;
  } finally {
    if (row.isConnected) {
      row.dataset.saving = "false";
      row.removeAttribute("aria-busy");
      updateOwnerAccountRowControls(row);
    }
  }
}

function validDriverAccessApplication(application) {
  const validUuid = (value) => typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
  const validTimestamp = (value) => typeof value === "string" && Number.isFinite(Date.parse(value));
  return Boolean(
    application && typeof application === "object" && !Array.isArray(application) &&
    validUuid(application.id) && validUuid(application.accountId) &&
    (application.email === null || (typeof application.email === "string" && application.email.length <= 320)) &&
    (application.fullName === null || (typeof application.fullName === "string" && application.fullName.length <= 120)) &&
    ["pending", "approved", "declined"].includes(application.status) &&
    validTimestamp(application.submittedAt) &&
    (application.reviewedAt === null || validTimestamp(application.reviewedAt)) &&
    (application.emailConfirmedAt === null || validTimestamp(application.emailConfirmedAt)) &&
    validTimestamp(application.createdAt) &&
    typeof application.checksAttested === "boolean" &&
    (application.attestedAt === null || validTimestamp(application.attestedAt)) &&
    (application.attestedBy === null || validUuid(application.attestedBy)) &&
    application.checksAttested === (application.status === "approved") &&
    application.checksAttested === (application.attestedAt !== null) &&
    application.checksAttested === (application.attestedBy !== null)
  );
}

function validApplicantDriverAccessApplication(application) {
  const validUuid = (value) => typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
  const validTimestamp = (value) => typeof value === "string" && Number.isFinite(Date.parse(value));
  if (
    !application || typeof application !== "object" || Array.isArray(application) ||
    !validUuid(application.id) || !["pending", "approved", "declined"].includes(application.status) ||
    !validTimestamp(application.submittedAt) ||
    !(application.reviewedAt === null || validTimestamp(application.reviewedAt)) ||
    !Number.isInteger(application.submissionCount) || application.submissionCount < 1 ||
    typeof application.checksAttested !== "boolean" ||
    !(application.attestedAt === null || validTimestamp(application.attestedAt)) ||
    !Array.isArray(application.history) || application.history.length > 40 ||
    typeof application.historyHasMore !== "boolean" ||
    application.checksAttested !== (application.status === "approved") ||
    application.checksAttested !== (application.attestedAt !== null)
  ) return false;
  return application.history.every((event) =>
    event && typeof event === "object" && !Array.isArray(event) &&
    ["submitted", "approved", "declined"].includes(event.status) &&
    Number.isInteger(event.submissionNumber) && event.submissionNumber >= 1 &&
    event.submissionNumber <= application.submissionCount && validTimestamp(event.createdAt) &&
    typeof event.checksAttested === "boolean" &&
    (event.attestedAt === null || validTimestamp(event.attestedAt)) &&
    event.checksAttested === (event.status === "approved") &&
    event.checksAttested === (event.attestedAt !== null)
  );
}

function validDriverAccessApplicationPage(result) {
  const validCursor = (cursor) => cursor === null || Boolean(
    cursor && typeof cursor === "object" && !Array.isArray(cursor) &&
    typeof cursor.submittedAt === "string" && Number.isFinite(Date.parse(cursor.submittedAt)) &&
    typeof cursor.id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(cursor.id),
  );
  return Boolean(
    result && Array.isArray(result.applications) && result.applications.length <= 25 &&
    result.applications.every(validDriverAccessApplication) &&
    new Set(result.applications.map(({ id }) => id)).size === result.applications.length &&
    validCursor(result.nextCursor),
  );
}

function formatDriverAccessTimestamp(value) {
  if (typeof value !== "string") return t("Date unavailable", "Fecha no disponible");
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return t("Date unavailable", "Fecha no disponible");
  return new Intl.DateTimeFormat(appLocale(), { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function driverAccessStatusLabel(status) {
  if (status === "approved") return t("Approved", "Aprobada");
  if (status === "declined") return t("Declined", "Rechazada");
  return t("Pending review", "Pendiente de revisión");
}

function updateOwnerDriverAccessRowControls(row) {
  const pending = row.dataset.status === "pending";
  const confirmed = row.dataset.emailConfirmed === "true";
  const saving = row.dataset.saving === "true";
  const attestation = row.querySelector("[data-driver-access-attestation]");
  const checkbox = row.querySelector("[data-driver-access-checks-attested]");
  const approveButton = row.querySelector('[data-driver-access-decision="approved"]');
  const declineButton = row.querySelector('[data-driver-access-decision="declined"]');
  row.querySelector("[data-driver-access-actions]").hidden = !pending;
  attestation.hidden = !pending;
  checkbox.disabled = !pricingAdmin || !navigator.onLine || saving || isReviewingOwnerDriverAccessApplication;
  approveButton.disabled = !pricingAdmin || !navigator.onLine || saving || isReviewingOwnerDriverAccessApplication ||
    !confirmed || !checkbox.checked;
  declineButton.disabled = !pricingAdmin || !navigator.onLine || saving || isReviewingOwnerDriverAccessApplication;
}

function updateOwnerDriverAccessControls() {
  if (!ownerDriverAccessManager) return;
  const busy = isLoadingOwnerDriverAccessApplications || isReviewingOwnerDriverAccessApplication;
  $("#owner-driver-access-search-button").disabled = !pricingAdmin || !navigator.onLine || busy;
  ownerDriverAccessSearchInput.disabled = !pricingAdmin || busy;
  ownerDriverAccessStatusFilter.disabled = !pricingAdmin || busy;
  $("#owner-driver-access-retry").disabled = !pricingAdmin || !navigator.onLine || busy;
  $("#owner-driver-access-refresh").disabled = !pricingAdmin || !navigator.onLine || busy;
  $("#owner-driver-access-load-more").disabled = !pricingAdmin || !navigator.onLine || busy || !ownerDriverAccessApplicationNextCursor;
  for (const row of $$("#owner-driver-access-list .owner-driver-access-row")) {
    updateOwnerDriverAccessRowControls(row);
  }
}

function renderOwnerDriverAccessApplication(application) {
  const fragment = ownerDriverAccessRowTemplate.content.cloneNode(true);
  const row = fragment.querySelector(".owner-driver-access-row");
  const name = typeof application.fullName === "string" ? application.fullName.trim() : "";
  const email = typeof application.email === "string" ? application.email : "";
  const displayName = name || email || t("Unnamed account", "Cuenta sin nombre");
  row.dataset.applicationId = application.id;
  row.dataset.accountId = application.accountId;
  row.dataset.status = application.status;
  row.dataset.emailConfirmed = String(Boolean(application.emailConfirmedAt));
  row.dataset.saving = "false";
  row.querySelector("[data-driver-access-name]").textContent = name || t("Name not provided", "Nombre no proporcionado");
  row.querySelector("[data-driver-access-email]").textContent = email || t("Email not available", "Correo no disponible");
  row.querySelector("[data-driver-access-verification]").textContent = application.emailConfirmedAt
    ? t("Email confirmed", "Correo confirmado")
    : t("Email not confirmed. Approval is locked until the address is confirmed.", "Correo no confirmado. La aprobación está bloqueada hasta que se confirme la dirección.");
  const submittedTime = row.querySelector("[data-driver-access-submitted]");
  submittedTime.dateTime = application.submittedAt;
  submittedTime.textContent = formatDriverAccessTimestamp(application.submittedAt);
  row.querySelector("[data-driver-access-row-state]").textContent = driverAccessStatusLabel(application.status);
  const approveButton = row.querySelector('[data-driver-access-decision="approved"]');
  const declineButton = row.querySelector('[data-driver-access-decision="declined"]');
  approveButton.setAttribute("aria-label", t(`Approve driver access for ${displayName}`, `Aprobar acceso de conductor para ${displayName}`));
  declineButton.setAttribute("aria-label", t(`Decline driver access for ${displayName}`, `Rechazar acceso de conductor para ${displayName}`));
  updateOwnerDriverAccessRowControls(row);
  return fragment;
}

async function loadOwnerDriverAccessApplications({ append = false } = {}) {
  if (!pricingAdmin || !bookingApi || isLoadingOwnerDriverAccessApplications || isReviewingOwnerDriverAccessApplication) return;
  if (!navigator.onLine) {
    hidden("#owner-driver-access-error", false);
    text("#owner-driver-access-error", t("Connect to the internet to load driver access requests.", "Conéctate a internet para cargar las solicitudes de acceso de conductor."));
    hidden("#owner-driver-access-refresh", true);
    hidden("#owner-driver-access-retry", false);
    updateOwnerDriverAccessControls();
    return;
  }
  const search = append ? ownerDriverAccessApplicationSearch : ownerDriverAccessSearchInput.value.trim();
  const status = append ? ownerDriverAccessApplicationStatus : ownerDriverAccessStatusFilter.value;
  if (search.length > 120 || !["pending", "approved", "declined", "all"].includes(status)) {
    hidden("#owner-driver-access-error", false);
    text("#owner-driver-access-error", t("Check the search text and request status, then try again.", "Revisa el texto de búsqueda y el estado de la solicitud, y vuelve a intentarlo."));
    updateOwnerDriverAccessControls();
    return;
  }
  const cursor = append ? ownerDriverAccessApplicationNextCursor : null;
  if (append && !cursor) return;
  ownerDriverAccessApplicationSearch = search;
  ownerDriverAccessApplicationStatus = status;
  const requestSequence = ++ownerDriverAccessApplicationRequestSequence;
  const ownerSessionSequence = sessionSequence;
  const ownerUserId = sessionUserId;
  isLoadingOwnerDriverAccessApplications = true;
  hidden("#owner-driver-access-error", true);
  hidden("#owner-driver-access-empty", true);
  hidden("#owner-driver-access-queue-status", true);
  hidden("#owner-driver-access-refresh", true);
  hidden("#owner-driver-access-retry", true);
  hidden("#owner-driver-access-load-more", true);
  if (!append) {
    ownerDriverAccessApplicationNextCursor = null;
    ownerDriverAccessList.replaceChildren();
    ownerDriverAccessList.hidden = true;
  }
  ownerDriverAccessList.setAttribute("aria-busy", "true");
  text("#owner-driver-access-loading", append ? t("Loading more requests…", "Cargando más solicitudes…") : t("Loading driver access requests…", "Cargando solicitudes de acceso de conductor…"));
  hidden("#owner-driver-access-loading", false);
  updateOwnerDriverAccessControls();

  try {
    const result = await bookingApi.listAdminDriverAccessApplications({ status, search, ...(cursor ? { cursor } : {}) });
    if (
      requestSequence !== ownerDriverAccessApplicationRequestSequence ||
      ownerSessionSequence !== sessionSequence || ownerUserId !== sessionUserId || !pricingAdmin
    ) return;
    if (!validDriverAccessApplicationPage(result)) throw new Error(t("The driver access service returned an invalid list.", "El servicio de acceso de conductor devolvió una lista no válida."));
    const existingIds = new Set([...ownerDriverAccessList.children].map((row) => row.dataset.applicationId));
    for (const application of result.applications) {
      if (!existingIds.has(application.id)) {
        ownerDriverAccessList.append(renderOwnerDriverAccessApplication(application));
        existingIds.add(application.id);
      }
    }
    ownerDriverAccessApplicationNextCursor = result.nextCursor;
    ownerDriverAccessApplicationsLoaded = true;
    hidden("#owner-driver-access-refresh", false);
    const hasApplications = ownerDriverAccessList.childElementCount > 0;
    ownerDriverAccessList.hidden = !hasApplications;
    hidden("#owner-driver-access-empty", hasApplications);
    hidden("#owner-driver-access-load-more", !ownerDriverAccessApplicationNextCursor);
    if (!hasApplications) {
      const label = ownerDriverAccessApplicationStatus === "pending"
        ? "pending "
        : ownerDriverAccessApplicationStatus === "all" ? "" : `${ownerDriverAccessApplicationStatus} `;
      text("#owner-driver-access-empty", t(`No ${label}driver access requests match this search.`, `Ninguna solicitud de acceso de conductor ${label} coincide con esta búsqueda.`));
    }
  } catch (error) {
    if (
      requestSequence !== ownerDriverAccessApplicationRequestSequence ||
      ownerSessionSequence !== sessionSequence || ownerUserId !== sessionUserId
    ) return;
    hidden("#owner-driver-access-error", false);
    text("#owner-driver-access-error", errorMessage(error, t("We couldn’t load driver access requests. Try again.", "No pudimos cargar las solicitudes de acceso de conductor. Inténtalo de nuevo.")));
    hidden("#owner-driver-access-retry", false);
  } finally {
    if (requestSequence === ownerDriverAccessApplicationRequestSequence) {
      isLoadingOwnerDriverAccessApplications = false;
      ownerDriverAccessList.setAttribute("aria-busy", "false");
      hidden("#owner-driver-access-loading", true);
      updateOwnerDriverAccessControls();
    }
  }
}

async function reviewOwnerDriverAccessApplication(button) {
  const row = button.closest(".owner-driver-access-row");
  const applicationId = row?.dataset.applicationId;
  const decision = button.dataset.driverAccessDecision;
  const checkbox = row?.querySelector("[data-driver-access-checks-attested]");
  const errorOutput = row?.querySelector("[data-driver-access-row-error]");
  const statusOutput = row?.querySelector("[data-driver-access-row-status]");
  if (
    !row || !applicationId || !checkbox || !errorOutput || !statusOutput || row.dataset.status !== "pending" ||
    !["approved", "declined"].includes(decision) || !pricingAdmin || !bookingApi || !navigator.onLine ||
    isReviewingOwnerDriverAccessApplication
  ) return;
  if (decision === "approved" && !checkbox.checked) {
    errorOutput.hidden = false;
    errorOutput.textContent = t("Confirm that the applicant’s off-app license, insurance, and background checks are complete before approval.", "Confirma que la licencia, el seguro y la verificación de antecedentes del solicitante, hechos fuera de la app, estén completos antes de aprobar.");
    checkbox.focus();
    return;
  }

  const ownerSessionSequence = sessionSequence;
  const ownerUserId = sessionUserId;
  const displayName = row.querySelector("[data-driver-access-name]").textContent;
  isReviewingOwnerDriverAccessApplication = true;
  row.dataset.saving = "true";
  row.setAttribute("aria-busy", "true");
  errorOutput.hidden = true;
  statusOutput.hidden = false;
  statusOutput.textContent = decision === "approved" ? t("Granting driver access…", "Otorgando acceso de conductor…") : t("Declining request…", "Rechazando solicitud…");
  updateOwnerDriverAccessControls();
  try {
    const result = await bookingApi.reviewAdminDriverAccessApplication({
      applicationId,
      decision,
      checksAttested: decision === "approved" && checkbox.checked,
    });
    if (ownerSessionSequence !== sessionSequence || ownerUserId !== sessionUserId || !pricingAdmin) return;
    const application = result?.application;
    if (!validDriverAccessApplication(application) || application.id !== applicationId || application.status !== decision) {
      throw new Error(t("The driver access decision could not be confirmed.", "No se pudo confirmar la decisión de acceso de conductor."));
    }
    isReviewingOwnerDriverAccessApplication = false;
    row.dataset.saving = "false";
    row.removeAttribute("aria-busy");
    ownerDriverAccessApplicationsLoaded = false;
    await loadOwnerDriverAccessApplications();
    hidden("#owner-driver-access-queue-status", false);
    text("#owner-driver-access-queue-status", decision === "approved"
      ? t(`Driver access approved for ${displayName}. Directory listing remains the driver’s separate choice.`, `Acceso de conductor aprobado para ${displayName}. Aparecer en el directorio sigue siendo una elección separada del conductor.`)
      : t(`Driver access request declined for ${displayName}.`, `Solicitud de acceso de conductor rechazada para ${displayName}.`));
    if (decision === "approved" && application.accountId === ownerUserId && authClient) {
      const { data, error } = await authClient.auth.getSession();
      if (!error && data?.session) await synchronizeSession(data.session);
    }
  } catch (error) {
    if (ownerSessionSequence !== sessionSequence || ownerUserId !== sessionUserId) return;
    errorOutput.hidden = false;
    errorOutput.textContent = errorMessage(error, t("We couldn’t review this request. Try again.", "No pudimos revisar esta solicitud. Inténtalo de nuevo."));
    statusOutput.hidden = true;
  } finally {
    isReviewingOwnerDriverAccessApplication = false;
    if (row.isConnected) {
      row.dataset.saving = "false";
      row.removeAttribute("aria-busy");
    }
    updateOwnerDriverAccessControls();
  }
}

function renderDriverAccessApplication(application) {
  currentDriverAccessApplication = application;
  const requestState = $("#driver-access-request-state");
  const submitButton = $("#driver-access-application-submit");
  const refreshButton = $("#driver-access-refresh-account");
  const historyList = $("#driver-access-history-list");
  const submittedOn = application ? formatDriverAccessTimestamp(application.submittedAt) : "";
  requestState.hidden = false;
  if (!application) {
    requestState.textContent = t("No driver access request has been submitted from this account.", "No se ha enviado ninguna solicitud de acceso de conductor desde esta cuenta.");
  } else if (application.status === "pending") {
    requestState.textContent = t(`Request submitted ${submittedOn}. It is waiting for owner review.`, `Solicitud enviada ${submittedOn}. Está esperando la revisión del propietario.`);
  } else if (application.status === "approved") {
    requestState.textContent = t(`Driver access approved ${formatDriverAccessTimestamp(application.reviewedAt)}. This grants app access only; it does not certify qualifications. Directory listing remains a separate opt-in.`, `Acceso de conductor aprobado ${formatDriverAccessTimestamp(application.reviewedAt)}. Esto solo otorga acceso a la app; no certifica credenciales. Aparecer en el directorio sigue siendo una opción separada.`);
  } else {
    requestState.textContent = t(`Request declined ${formatDriverAccessTimestamp(application.reviewedAt)}. You can submit another request using the account details already on file.`, `Solicitud rechazada ${formatDriverAccessTimestamp(application.reviewedAt)}. Puedes enviar otra solicitud con los datos de cuenta ya registrados.`);
  }

  historyList.replaceChildren();
  for (const event of application?.history ?? []) {
    const item = document.createElement("li");
    const description = document.createElement("p");
    const time = document.createElement("time");
    description.textContent = t(`${driverAccessStatusLabel(event.status)} · request ${event.submissionNumber}`, `${driverAccessStatusLabel(event.status)} · solicitud ${event.submissionNumber}`);
    time.dateTime = event.createdAt;
    time.textContent = formatDriverAccessTimestamp(event.createdAt);
    item.append(description, time);
    historyList.append(item);
  }
  historyList.hidden = historyList.childElementCount === 0;
  hidden("#driver-access-history-empty", historyList.childElementCount > 0);
  hidden("#driver-access-history-more", Boolean(application?.historyHasMore));
  submitButton.hidden = Boolean(application && application.status !== "declined");
  refreshButton.hidden = application?.status !== "approved";
  updateDriverAccessApplicationControls();
}

function updateDriverAccessApplicationControls() {
  const canSubmit = !currentDriverAccessApplication || currentDriverAccessApplication.status === "declined";
  $("#driver-access-application-submit").disabled = !navigator.onLine || signedInRole !== "passenger" ||
    isLoadingDriverAccessApplication || isSubmittingDriverAccessApplication || !canSubmit;
  $("#driver-access-application-retry").disabled = !navigator.onLine || isLoadingDriverAccessApplication;
  $("#driver-access-refresh-account").disabled = !navigator.onLine || signedInRole !== "passenger" || isLoadingDriverAccessApplication;
}

async function loadDriverAccessApplication() {
  if (!bookingApi || signedInRole !== "passenger" || isLoadingDriverAccessApplication || !navigator.onLine) {
    if (signedInRole === "passenger" && !navigator.onLine) {
      hidden("#driver-access-application-error", false);
      text("#driver-access-application-error", t("Connect to the internet to load your driver access request.", "Conéctate a internet para cargar tu solicitud de acceso de conductor."));
      hidden("#driver-access-application-retry", false);
      updateDriverAccessApplicationControls();
    }
    return;
  }
  const requestSequence = ++driverAccessApplicationRequestSequence;
  const applicantSessionSequence = sessionSequence;
  const applicantUserId = sessionUserId;
  isLoadingDriverAccessApplication = true;
  hidden("#driver-access-application-error", true);
  hidden("#driver-access-application-retry", true);
  hidden("#driver-access-request-state", true);
  hidden("#driver-access-application-submit", true);
  hidden("#driver-access-refresh-account", true);
  hidden("#driver-access-application-loading", false);
  updateDriverAccessApplicationControls();
  try {
    const result = await bookingApi.getMyDriverAccessApplication();
    if (
      requestSequence !== driverAccessApplicationRequestSequence || applicantSessionSequence !== sessionSequence ||
      applicantUserId !== sessionUserId || signedInRole !== "passenger"
    ) return;
    if (result?.application !== null && !validApplicantDriverAccessApplication(result.application)) {
      throw new Error(t("The driver access service returned invalid request details.", "El servicio de acceso de conductor devolvió datos de solicitud no válidos."));
    }
    renderDriverAccessApplication(result.application);
  } catch (error) {
    if (
      requestSequence !== driverAccessApplicationRequestSequence || applicantSessionSequence !== sessionSequence ||
      applicantUserId !== sessionUserId
    ) return;
    hidden("#driver-access-application-error", false);
    text("#driver-access-application-error", errorMessage(error, t("We couldn’t load your driver access request. Try again.", "No pudimos cargar tu solicitud de acceso de conductor. Inténtalo de nuevo.")));
    hidden("#driver-access-application-retry", false);
  } finally {
    if (requestSequence === driverAccessApplicationRequestSequence) {
      isLoadingDriverAccessApplication = false;
      hidden("#driver-access-application-loading", true);
      updateDriverAccessApplicationControls();
    }
  }
}

async function submitDriverAccessApplication() {
  if (
    !bookingApi || signedInRole !== "passenger" || !navigator.onLine || isLoadingDriverAccessApplication ||
    isSubmittingDriverAccessApplication || (currentDriverAccessApplication && currentDriverAccessApplication.status !== "declined")
  ) return;
  const applicantSessionSequence = sessionSequence;
  const applicantUserId = sessionUserId;
  isSubmittingDriverAccessApplication = true;
  hidden("#driver-access-application-submit-error", true);
  hidden("#driver-access-application-submit-status", true);
  hidden("#driver-access-application-submit-loading", false);
  updateDriverAccessApplicationControls();
  try {
    const result = await bookingApi.submitDriverAccessApplication();
    if (applicantSessionSequence !== sessionSequence || applicantUserId !== sessionUserId || signedInRole !== "passenger") return;
    if (!validApplicantDriverAccessApplication(result?.application)) {
      throw new Error(t("The driver access request could not be confirmed.", "No se pudo confirmar la solicitud de acceso de conductor."));
    }
    renderDriverAccessApplication(result.application);
    hidden("#driver-access-application-submit-status", false);
    text("#driver-access-application-submit-status", t("Your driver access request was sent to the Steadlane owner for review.", "Tu solicitud de acceso de conductor se envió al propietario de Steadlane para revisión."));
  } catch (error) {
    if (applicantSessionSequence !== sessionSequence || applicantUserId !== sessionUserId) return;
    hidden("#driver-access-application-submit-error", false);
    text("#driver-access-application-submit-error", errorMessage(error, t("We couldn’t send your driver access request. Try again.", "No pudimos enviar tu solicitud de acceso de conductor. Inténtalo de nuevo.")));
  } finally {
    if (applicantSessionSequence === sessionSequence) {
      isSubmittingDriverAccessApplication = false;
      hidden("#driver-access-application-submit-loading", true);
      updateDriverAccessApplicationControls();
    }
  }
}

async function refreshApprovedDriverAccess() {
  if (!authClient || signedInRole !== "passenger" || !navigator.onLine || isLoadingDriverAccessApplication) return;
  const button = $("#driver-access-refresh-account");
  button.disabled = true;
  hidden("#driver-access-application-submit-error", true);
  try {
    const { data, error } = await authClient.auth.getSession();
    if (error) throw error;
    if (!data?.session) throw new Error(t("Sign in again to refresh driver access.", "Inicia sesión de nuevo para actualizar el acceso de conductor."));
    await synchronizeSession(data.session);
    if (signedInRole !== "driver") {
      throw new Error(t("Driver access was approved, but the account view has not refreshed yet. Sign out and sign in again, then retry.", "El acceso de conductor se aprobó, pero la vista de la cuenta aún no se actualizó. Cierra sesión, vuelve a entrar y reinténtalo."));
    }
  } catch (error) {
    hidden("#driver-access-application-submit-error", false);
    text("#driver-access-application-submit-error", errorMessage(error, t("We couldn’t refresh account access. Try again.", "No pudimos actualizar el acceso de la cuenta. Inténtalo de nuevo.")));
  } finally {
    if (button.isConnected) button.disabled = !navigator.onLine || signedInRole !== "passenger";
  }
}

async function saveOwnerRates(event) {
  event.preventDefault();
  const form = $("#owner-rate-form");
  if (!pricingAdmin || !bookingApi || isSavingOwnerRates) return;
  if (!navigator.onLine) {
    hidden("#owner-rate-error", false);
    text("#owner-rate-error", t("Connect to the internet before saving rates.", "Conéctate a internet antes de guardar las tarifas."));
    return;
  }
  if (!form.reportValidity()) return;
  const rates = {
    baseFare: $("#owner-rate-base").valueAsNumber,
    perMile: $("#owner-rate-mile").valueAsNumber,
    perMinute: $("#owner-rate-minute").valueAsNumber,
    minimumFare: $("#owner-rate-minimum").valueAsNumber,
    bookingFee: $("#owner-rate-booking").valueAsNumber,
    stopFeePerStop: $("#owner-rate-stop").value.trim() === "" ? null : $("#owner-rate-stop").valueAsNumber,
  };
  if (Object.values(rates).some((value) => value !== null && (!Number.isFinite(value) || value < 0))) {
    hidden("#owner-rate-error", false);
    text("#owner-rate-error", t("Enter non-negative amounts for every rate, or leave the per-stop rate unset.", "Escribe montos no negativos para cada tarifa o deja sin definir la tarifa por parada."));
    return;
  }
  isSavingOwnerRates = true;
  form.setAttribute("aria-busy", "true");
  $("#owner-rate-save").disabled = true;
  hidden("#owner-rate-error", true);
  hidden("#owner-rate-status", false);
  text("#owner-rate-status", t("Saving provisional rates for future quotes…", "Guardando tarifas provisionales para futuras cotizaciones…"));
  const ownerSessionSequence = sessionSequence;
  const ownerUserId = sessionUserId;
  try {
    const result = await bookingApi.updateAdminRates({ rates });
    if (ownerSessionSequence !== sessionSequence || ownerUserId !== sessionUserId || !pricingAdmin) return;
    renderPricingSchedule(result);
    hidden("#owner-rate-status", false);
    text("#owner-rate-status", t("Saved. New quotes will use these provisional rates; existing quotes are unchanged.", "Guardado. Las nuevas cotizaciones usarán estas tarifas provisionales; las cotizaciones existentes no cambian."));
  } catch (error) {
    if (ownerSessionSequence !== sessionSequence || ownerUserId !== sessionUserId) return;
    hidden("#owner-rate-error", false);
    text("#owner-rate-error", errorMessage(error, t("We couldn’t save the rate schedule. Review the amounts and try again.", "No pudimos guardar el esquema de tarifas. Revisa los montos e inténtalo de nuevo.")));
    hidden("#owner-rate-status", true);
  } finally {
    if (ownerSessionSequence === sessionSequence && ownerUserId === sessionUserId) {
      isSavingOwnerRates = false;
      form.removeAttribute("aria-busy");
      $("#owner-rate-save").disabled = !pricingAdmin || !navigator.onLine;
    }
  }
}

async function initializeApplication() {
  updateDriverAvailabilityControls();
  setMinimumPickupTime();
  showAuthTab("login");
  syncScheduleMode();
  loadRecentPlaces();
  loadSavedPlaces();
  showPublicPlanner();
  for (const kind of addressKinds) setupAutocomplete(kind);
  try {
    bookingApi = createBookingApi(null);
    void loadPublicPricing();
  } catch (error) {
    bookingApi = null;
    authSetupError = errorMessage(error, t("Steadlane’s public route service is not ready yet.", "El servicio público de rutas de Steadlane aún no está listo."));
    text("#pricing-error", authSetupError);
    hidden("#pricing-error", false);
    hidden("#pricing-retry-button", false);
    signInButton.disabled = true;
  }
  const mapLabels = {
    mapLabel: t("Driving route map. Pickup is a circle, destination is a square, and the driver is a car.", "Mapa de la ruta de conducción. La recogida es un círculo, el destino es un cuadrado y el conductor es un coche."),
    mapControls: t("Map controls", "Controles del mapa"),
    readyStatus: t("Driving route map", "Mapa de la ruta de conducción"),
    waitingStatus: t("Add a route to see the map.", "Añade una ruta para ver el mapa."),
    mapErrorStatus: t("Map unavailable. Route still shown.", "Mapa no disponible. La ruta aún se muestra."),
    zoomIn: t("Zoom in", "Acercar"),
    zoomOut: t("Zoom out", "Alejar"),
    fitRoute: t("Fit route", "Ajustar ruta"),
    fitShort: t("Fit", "Ajustar"),
    centerOnDriver: t("Center on driver", "Centrar en el conductor"),
    centerShort: t("Center", "Centrar"),
    expandMap: t("Expand map", "Ampliar mapa"),
    expandShort: t("Expand", "Ampliar"),
    closeExpandedMap: t("Close expanded map", "Cerrar mapa ampliado"),
    closeShort: t("Close", "Cerrar"),
  };
  try {
    routeMap = routeMapElement ? createRouteMap(routeMapElement, { controls: true, fullscreen: true, labels: mapLabels }) : null;
  } catch {
    routeMap = null;
  }
  try {
    const trackingMapElement = $("#ride-tracking-map");
    trackingRouteMap = trackingMapElement ? createRouteMap(trackingMapElement, { controls: true, fullscreen: true, labels: mapLabels }) : null;
  } catch {
    trackingRouteMap = null;
  }
  if ("serviceWorker" in navigator) {
    const hadServiceWorkerController = Boolean(navigator.serviceWorker.controller);
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (hadServiceWorkerController) showUpdateAvailableNotice();
    });
    navigator.serviceWorker.register("/service-worker.js", { scope: "/" }).catch(() => {
      // The online booking experience still works when offline installation is unavailable.
    });
  }
  setupInstallPrompt();
  window.addEventListener("online", updateNetworkState);
  window.addEventListener("offline", updateNetworkState);
  updateNetworkState();

  try {
    const response = await fetch("/api/config", { cache: "no-store" });
    let configuration;
    try {
      configuration = await response.json();
    } catch {
      configuration = null;
    }
    if (!response.ok || !configuration?.supabaseUrl || !configuration?.supabasePublishableKey) {
      throw new Error(configuration?.error?.message || t("Steadlane account setup is not complete yet.", "La configuración de la cuenta de Steadlane aún no está completa."));
    }
    accountConfigurationUnavailable = false;
    supabaseProjectUrl = configuration.supabaseUrl;
    bookingRequestsEnabled = configuration.bookingRequestsEnabled === true;
    stripePaymentsEnabled = configuration.stripePaymentsEnabled === true && typeof configuration.stripeTestMode === "boolean";
    stripeTestMode = configuration.stripeTestMode === true;
    stripePublishableKey = typeof configuration.stripePublishableKey === "string"
      ? configuration.stripePublishableKey
      : "";
    rideLifecycleEnabled = configuration.rideLifecycleEnabled === true;
    driverTrackingEnabled = configuration.driverTrackingEnabled === true;
    driverEarningsEnabled = configuration.driverEarningsEnabled === true;
    supportTicketsEnabled = configuration.supportTicketsEnabled === true;
    driverProfilesEnabled = configuration.driverProfilesEnabled === true;
    driverRouteEstimatesEnabled = configuration.driverRouteEstimatesEnabled === true;
    driverFeedbackEnabled = configuration.driverFeedbackEnabled === true;
    driverTipsEnabled = configuration.driverTipsEnabled === true;
    rideMessagesEnabled = configuration.rideMessagesEnabled === true;
    supportAssistantEnabled = configuration.supportAssistantEnabled === true;
    webPushPublicKey = typeof configuration.webPushPublicKey === "string" && configuration.webPushPublicKey.trim()
      ? configuration.webPushPublicKey.trim()
      : null;
    void ensureWebPushSubscription();
    updatePaymentMethodCopy();
    syncQuickPickupControls();
    syncSupportContactFallback();
    updateOwnerOperationsControls();
    updateOwnerCashAppControls();
    if (currentQuote) updateQuoteActions(currentQuote);
    authClient = createAuthClient(configuration);
    if (bookingRequestsEnabled && stripePaymentsOpen() && !stripeTestMode) {
      text("#pricing-heading", t("Current rates", "Tarifas actuales"));
      text("#header-beta-note", t("Ohio, Kentucky and Indiana", "Ohio, Kentucky e Indiana"));
    }
    weeklyBookingsEnabled = configuration.weeklyBookingsEnabled === true && bookingRequestsEnabled && stripePaymentsOpen();
    walletEnabled = configuration.walletEnabled === true;
    cashRidesEnabled = configuration.cashRidesEnabled === true;
    loyaltyEnabled = configuration.loyaltyEnabled === true;
    directPaymentsEnabled = configuration.directPaymentsEnabled === true;
    paypalEnabled = configuration.paypalEnabled === true;
    venmoEnabled = configuration.venmoEnabled === true;
    venmoManualEnabled = configuration.venmoManualEnabled === true;
    cashAppEnabled = configuration.cashAppEnabled === true;
    zelleEnabled = configuration.zelleEnabled === true;
    cashAppCashtag = cashAppCashtagLabel(configuration.cashAppCashtag);
    cashAppPaymentLink = typeof configuration.cashAppPaymentLink === "string" &&
      /^https:\/\/[^\s]{6,480}$/.test(configuration.cashAppPaymentLink) ? configuration.cashAppPaymentLink : "";
    bookingApi = createBookingApi(authClient, { weeklyBookingsEnabled, live: stripePaymentsOpen() && !stripeTestMode });
    if (signedInRole) {
      updatePaymentMethodCopy();
      void loadWalletData({ quiet: true });
    }
    syncScheduleMode();
  } catch (error) {
    authClient = null;
    accountConfigurationUnavailable = true;
    walletEnabled = false;
    cashRidesEnabled = false;
    loyaltyEnabled = false;
    directPaymentsEnabled = false;
    paypalEnabled = false;
    venmoEnabled = false;
    venmoManualEnabled = false;
    cashAppEnabled = false;
    zelleEnabled = false;
    cashAppCashtag = "";
    cashAppPaymentLink = "";
    resetWalletData();
    hidden("#account-setup-notice", false);
    try {
      bookingApi = createBookingApi(null);
    } catch {
      bookingApi = null;
    }
    const message = errorMessage(error, t("Steadlane account setup is not complete yet.", "La configuración de la cuenta de Steadlane aún no está completa."));
    authSetupError = t(`${message} Ask the Steadlane team to finish account setup.`, `${message} Pide al equipo de Steadlane que termine de configurar la cuenta.`);
    setAuthMessage(authSetupError, "error");
    signInButton.disabled = true;
    for (const form of [$("#login-form"), $("#signup-form")]) {
      for (const input of form.querySelectorAll("input, button")) input.disabled = true;
    }
    $("#forgot-password-button").disabled = true;
    for (const input of $("#password-recovery-form").querySelectorAll("input, button")) input.disabled = true;
  }

  updateNetworkState();

  if (!authClient) {
    showPublicPlanner();
    return;
  }

  const { data } = authClient.auth.onAuthStateChange((_event, session) => {
    queueMicrotask(() => {
      if (_event === "PASSWORD_RECOVERY") {
        isPasswordRecovery = true;
        showPasswordRecoveryPanel({ focus: true });
        return;
      }
      void synchronizeSession(session);
    });
  });
  authSubscription = data.subscription;
  try {
    const { data: sessionData, error: sessionError } = await authClient.auth.getSession();
    if (sessionError) throw sessionError;
    await synchronizeSession(sessionData.session);
  } catch (error) {
    showPublicPlanner(errorMessage(error, t("We couldn’t restore your sign-in. Please sign in again.", "No pudimos restaurar tu sesión. Inicia sesión de nuevo.")));
  }
}

function updateNetworkState() {
  offlineNotice.hidden = navigator.onLine;
  if (currentQuote && !currentBooking && !currentRecurringSeries) {
    updateQuoteActions(currentQuote);
  }
  const routeSubmit = rideForm.querySelector("button[type='submit']");
  routeSubmit.disabled = !navigator.onLine || rideForm.getAttribute("aria-busy") === "true";
  cancelRideButton.disabled = !navigator.onLine || isCancellingBooking;
  const currentBookingStatus = bookingStatusCopy(currentBooking?.status);
  setCheckoutButton(payForRideButton, currentBookingStatus === "accepted" ? currentBooking : null, { opening: activeCheckoutBookingId === currentBooking?.id });
  setCheckoutButton(payForPendingRideButton, currentBookingStatus === "requested" ? currentBooking : null, { opening: activeCheckoutBookingId === currentBooking?.id });
  signInButton.disabled = !navigator.onLine || Boolean(authSetupError) || !authClient;
  for (const selector of ["#history-retry-button", "#driver-retry-button"]) {
    const button = $(selector);
    if (button) button.disabled = !navigator.onLine;
  }
  updateDriverAvailabilityControls();
  setDriverDirectoryBusy(isSavingDriverDirectory || isLoadingDriverDirectory);
  $("#driver-directory-retry").disabled = !navigator.onLine;
  $("#driver-distance-button").disabled = !navigator.onLine || signedInRole !== "driver" ||
    driverView.hidden || !driverRouteEstimatesEnabled;
  for (const button of $$("#driver-list [data-driver-route-estimate]")) {
    const bookingId = button.dataset.bookingId;
    button.disabled = !navigator.onLine || !driverRouteEstimatesEnabled ||
      !driverDistanceFix || Date.now() - driverDistanceFix.capturedAt > 5 * 60_000 ||
      driverRouteEstimateRequests.has(bookingId);
  }
  $("#customer-drivers-retry").disabled = !navigator.onLine;
  updateCustomerDriverProfileDialog();
  $("#owner-rate-save").disabled = !navigator.onLine || !pricingAdmin || isSavingOwnerRates;
  updateOwnerAccountControls();
  updateOwnerOperationsControls();
  updateOwnerCashAppControls();
  updateOwnerLoyaltyControls();
  updateLoyaltyBookingControls();
  const accountExportButton = $("#account-export-button");
  if (accountExportButton) accountExportButton.disabled = !navigator.onLine || isExportingAccount;
  if (shareTripButton && !shareTripButton.hidden) shareTripButton.disabled = !navigator.onLine;
  const earningsDownload = $("#driver-earnings-download");
  if (earningsDownload) earningsDownload.disabled = !navigator.onLine || !driverEarningsHasStatementData(cachedDriverEarnings?.result);
  updateOwnerDriverAccessControls();
  updateDriverAccessApplicationControls();
  const favoriteRows = [...$("#customer-favorites-list").children];
  for (const button of $$("#customer-favorites-list [data-favorite-action]")) {
    const index = favoriteRows.indexOf(button.closest("li"));
    const edgeDisabled = button.dataset.favoriteAction === "up" && index === 0 ||
      button.dataset.favoriteAction === "down" && index === favoriteRows.length - 1;
    button.disabled = !navigator.onLine || isSavingCustomerFavorites || edgeDisabled;
  }
  for (const button of $$("#customer-driver-list [data-driver-favorite]")) {
    button.disabled = !navigator.onLine || isSavingCustomerFavorites ||
      (button.dataset.driverFavorite === "add" && customerFavoriteIds.length >= 20);
  }
  for (const button of $$("#driver-list [data-action]")) {
    const request = button.closest("[data-driver-request]");
    button.disabled = !navigator.onLine || !driverActionAllowed(button.dataset.action, request);
  }
  for (const button of $$("#history-list [data-history-cancel-series]")) {
    button.disabled = !navigator.onLine;
  }
  for (const button of $$("#history-list [data-history-pay]")) {
    button.disabled = !navigator.onLine || activeCheckoutBookingId === button.dataset.bookingId;
  }
  for (const button of $$("#driver-list [data-driver-lifecycle]")) {
    const request = button.closest("[data-driver-request]");
    button.disabled = !navigator.onLine || !rideLifecycleEnabled || !nextRideStatuses[String(request?.dataset.bookingStatus || "").toLowerCase()];
  }
  for (const button of $$("#driver-list [data-driver-location='start']")) {
    button.disabled = !navigator.onLine || !driverTrackingEnabled;
  }
  $("#ride-tracking-refresh").disabled = !navigator.onLine || !driverTrackingEnabled || !selectedTrackingBookingId || Boolean(trackingBookingInFlight);
  syncRideAlertsControl();
  $("#driver-earnings-refresh").disabled = !navigator.onLine || !driverEarningsEnabled || isLoadingDriverEarnings;
  $("#driver-feedback-refresh").disabled = !navigator.onLine || !driverFeedbackEnabled || isLoadingDriverFeedback;
  $("#driver-feedback-load-more").disabled = !navigator.onLine || isLoadingDriverFeedback || !driverFeedbackCursor;
  $("#support-submit-button").disabled = !navigator.onLine || !supportTicketsEnabled || isSubmittingSupport;
  $("#support-history-retry-button").disabled = !navigator.onLine || !supportTicketsEnabled;
  $("#support-assistant-send").disabled = !navigator.onLine || !supportAssistantOpen() || isSubmittingAssistantMessage;
  $("#support-assistant-retry").disabled = !navigator.onLine || isLoadingAssistantConversation;
  $("#owner-support-refresh").disabled = !navigator.onLine || !pricingAdmin || isLoadingOwnerSupport;
  $("#owner-support-load-more").disabled = !navigator.onLine || isLoadingOwnerSupport || !ownerSupportNextCursor;
  $("#owner-support-send-reply").disabled = !navigator.onLine || isSubmittingOwnerSupportReply;
  $("#owner-support-resolve").disabled = !navigator.onLine || !activeOwnerSupportConversationId;
  if (navigator.onLine) {
    if (!passengerView.hidden && (!$("#passenger-history-panel").hidden || currentBooking)) {
      void loadHistory({ quiet: true });
    }
    if (!driverView.hidden) void loadDriverQueue({ quiet: true });
    if (!driverView.hidden) void loadDriverAvailability();
    if (!driverView.hidden) void loadDriverEarnings({ quiet: true });
    if (!driverView.hidden) void loadDriverFeedback();
    if (!passengerView.hidden && !$("#passenger-history-panel").hidden) void loadSelectedRideTracking({ quiet: true });
    if (!passengerView.hidden && !$("#passenger-support-panel").hidden) void loadSupportHistory({ quiet: true });
    if (!passengerView.hidden && !$("#passenger-support-panel").hidden) void loadSupportAssistantConversation({ quiet: true });
    if (!ownerSupportManager.hidden && ownerSupportManager.open) void loadOwnerSupportQueue({ append: false });
    if (driverLocationSession) void sendDriverLocation(driverLocationSession);
  }
  refreshVisibleQuickMessages({ load: navigator.onLine });
}

for (const button of $$("[data-auth-mode]")) {
  button.addEventListener("click", () => showAuthTab(button.dataset.authMode));
  button.addEventListener("keydown", (event) => {
    const tabs = $$("[data-auth-mode]");
    const currentIndex = tabs.indexOf(button);
    let nextIndex = currentIndex;
    if (event.key === "ArrowRight") nextIndex = (currentIndex + 1) % tabs.length;
    else if (event.key === "ArrowLeft") nextIndex = (currentIndex - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = tabs.length - 1;
    else return;
    event.preventDefault();
    const nextTab = tabs[nextIndex];
    showAuthTab(nextTab.dataset.authMode);
    nextTab.focus();
  });
}

function syncScheduleMode() {
  const recurring = $("#repeat-weekly-toggle").checked;
  $("#pickup-time-field").hidden = recurring;
  pickupTimeInput.required = !recurring;
  $("#recurrence-options").hidden = !recurring;
  updatePaymentMethodCopy();
  syncQuickPickupControls();
  if (currentQuote) updateQuoteActions(currentQuote);
}

for (const button of $$('[data-action="signin"]')) {
  button.addEventListener("click", () => {
    if (button.disabled || !authClient) return;
    showAuthView(t("Your trip plan is saved on this page. Sign in to refresh the estimate and request it.", "Tu plan de viaje está guardado en esta página. Inicia sesión para actualizar el estimado y solicitarlo."));
    showAuthTab("login");
    loginEmailInput.focus();
  });
}

paymentMethodSelect.addEventListener("change", () => {
  savePaymentPreference();
  updatePaymentMethodCopy();
  if (currentQuote) updateQuoteActions(currentQuote);
  setFormError(rideFormError, "");
  if (paymentMethodSelect.value === "cash" && signedInRole && navigator.onLine) {
    void loadWalletData({ quiet: true }).then(() => {
      updatePaymentMethodCopy();
      if (currentQuote) updateQuoteActions(currentQuote);
    });
  }
});
$("#loyalty-use-bucks")?.addEventListener("change", handleLoyaltySelectionChange);
$("#loyalty-coupon-code")?.addEventListener("input", handleLoyaltySelectionChange);
$("#loyalty-apply-button")?.addEventListener("click", () => void applyLoyaltyRewards());
$("#loyalty-remove-button")?.addEventListener("click", () => {
  const useBucks = $("#loyalty-use-bucks");
  if (useBucks) useBucks.checked = false;
  const couponInput = $("#loyalty-coupon-code");
  if (couponInput) couponInput.value = "";
  resetLoyaltyPreview();
  const summary = $("#loyalty-booking-summary");
  if (summary) {
    summary.hidden = true;
    summary.textContent = "";
  }
  hidden("#loyalty-booking-error", true);
  hidden("#loyalty-booking-status", true);
  updateLoyaltyBookingControls();
});
$("#loyalty-coupon-chips")?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-loyalty-coupon-code]");
  if (!button || button.disabled) return;
  const input = $("#loyalty-coupon-code");
  if (input) input.value = button.dataset.loyaltyCouponCode;
  resetLoyaltyPreview();
  hidden("#loyalty-booking-error", true);
  hidden("#loyalty-booking-status", true);
  void applyLoyaltyRewards();
});
$("#rewards-coupons-list")?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-rewards-use-coupon]");
  if (button && !button.disabled) useRewardsCoupon(button.dataset.rewardsUseCoupon);
});
$("#rewards-refresh")?.addEventListener("click", () => void loadLoyalty());
$("#rewards-retry")?.addEventListener("click", () => void loadLoyalty());
$("#wallet-topup-button").addEventListener("click", () => void startWalletTopup());
$("#add-backup-card-button").addEventListener("click", () => void startBackupCardSetup());
$("#backup-card-form").addEventListener("submit", (event) => void submitBackupCardSetup(event));
$("#backup-card-cancel").addEventListener("click", () => {
  if (!activeBackupSetup?.submitting && $("#backup-card-dialog").open) $("#backup-card-dialog").close();
});
$("#backup-card-dialog").addEventListener("cancel", (event) => {
  if (activeBackupSetup?.submitting) event.preventDefault();
});
$("#backup-card-dialog").addEventListener("close", () => {
  clearBackupSetup();
  const button = $("#add-backup-card-button");
  if (button) button.disabled = !navigator.onLine;
});
$("#backup-methods-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-remove-backup-method]");
  if (button) void removeBackupMethod(button.dataset.removeBackupMethod);
});
$("#external-payment-form").addEventListener("submit", (event) => void submitExternalPayment(event));
$("#external-payment-close").addEventListener("click", () => {
  if (!activeExternalPayment?.submitting && $("#external-payment-dialog").open) $("#external-payment-dialog").close();
});
$("#external-payment-dialog").addEventListener("cancel", (event) => {
  if (activeExternalPayment?.submitting) event.preventDefault();
});
$("#external-payment-dialog").addEventListener("close", () => {
  const context = activeExternalPayment;
  activeExternalPayment = null;
  activeCheckoutBookingId = null;
  hidden("#external-payment-error", true);
  hidden("#external-payment-status", true);
  if (context?.kind === "ride") {
    void loadHistory({ quiet: true });
    const latest = historyBookings.get(context.bookingId);
    if (latest && currentBooking?.id === context.bookingId) renderBookingStatus(latest);
  }
  if (currentQuote) updateQuoteActions(currentQuote);
});

$("#auth-back-to-planner").addEventListener("click", () => {
  showPublicPlanner();
  pickupInput.focus();
});

$("#pricing-retry-button").addEventListener("click", () => {
  if (bookingApi) void loadPublicPricing();
});

$("#add-stop-button").addEventListener("click", () => {
  const next = stopIndexes.find((index) => $(`#stop-field-${index}`).hidden);
  if (!next) return;
  $(`#stop-field-${next}`).hidden = false;
  $("#add-stop-button").hidden = stopIndexes.every((index) => !$(`#stop-field-${index}`).hidden);
  clearRebookSource();
  addressInput(`stop-${next}`).focus();
});

for (const index of stopIndexes) {
  $(`[data-remove-stop="${index}"]`).addEventListener("click", () => {
    const kind = `stop-${index}`;
    addressInput(kind).value = "";
    selectedPlaces[kind] = null;
    clearRebookSource();
    clearAutocomplete(kind);
    $(`#stop-field-${index}`).hidden = true;
    $("#add-stop-button").hidden = false;
    invalidateRouteAndQuote(t("Trip details changed. Get a new route and fare before requesting a ride.", "Cambiaron los datos del viaje. Obtén una ruta y tarifa nuevas antes de solicitar un viaje."));
  });
}

$("#repeat-weekly-toggle").addEventListener("change", () => {
  if ($("#repeat-weekly-toggle").checked && stripePaymentsOpen()) paymentMethodSelect.value = "card";
  updatePaymentMethodCopy();
  syncScheduleMode();
  invalidateRouteAndQuote(t("Schedule changed. Get a new route and fare before requesting a ride.", "Cambió el horario. Obtén una ruta y tarifa nuevas antes de solicitar un viaje."));
  setFormError(rideFormError, "");
});

$("#forgot-password-button").addEventListener("click", async () => {
  const button = $("#forgot-password-button");
  const loading = $("#password-reset-loading");
  const errorOutput = $("#password-reset-error");
  const successOutput = $("#password-reset-success");
  setFormError(errorOutput, "");
  successOutput.hidden = true;
  if (!loginEmailInput.reportValidity()) return;

  button.disabled = true;
  loading.hidden = false;
  try {
    const { error } = await authClient.auth.resetPasswordForEmail(
      loginEmailInput.value.trim(),
      { redirectTo: `${window.location.origin}/` },
    );
    if (error) throw error;
    successOutput.hidden = false;
  } catch (error) {
    setFormError(errorOutput, t("We couldn’t send a reset link. Try again.", "No pudimos enviar un enlace de restablecimiento. Inténtalo de nuevo."));
  } finally {
    loading.hidden = true;
    button.disabled = false;
  }
});

$("#password-recovery-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const passwordInput = $("#recovery-password");
  const confirmInput = $("#recovery-password-confirm");
  const errorOutput = $("#password-recovery-error");
  const successOutput = $("#password-recovery-success");
  const loading = $("#password-recovery-loading");
  setFormError(errorOutput, "");
  successOutput.hidden = true;
  confirmInput.setCustomValidity(
    passwordInput.value === confirmInput.value ? "" : t("Enter the same password in both fields.", "Escribe la misma contraseña en ambos campos."),
  );
  if (!form.reportValidity()) return;

  setAuthFormBusy(form, true);
  loading.hidden = false;
  try {
    const { error } = await authClient.auth.updatePassword(passwordInput.value);
    if (error) throw error;
    isPasswordRecovery = true;
    successOutput.hidden = false;
    passwordInput.value = "";
    confirmInput.value = "";
    for (const input of [passwordInput, confirmInput]) input.disabled = true;
    $("#password-recovery-submit").hidden = true;
    setAuthMessage(t("Password updated. Use Back to sign in with your new password.", "Contraseña actualizada. Usa Volver para iniciar sesión con tu nueva contraseña."), "success");
  } catch (error) {
    setFormError(errorOutput, errorMessage(error, t("We couldn’t update your password. Request a new reset link and try again.", "No pudimos actualizar tu contraseña. Solicita un nuevo enlace de restablecimiento e inténtalo de nuevo.")));
  } finally {
    loading.hidden = true;
    form.setAttribute("aria-busy", "false");
  }
});

$("#password-recovery-back").addEventListener("click", () => {
  const form = $("#password-recovery-form");
  form.reset();
  for (const input of form.querySelectorAll("input")) input.disabled = false;
  $("#password-recovery-submit").hidden = false;
  setFormError($("#password-recovery-error"), "");
  $("#password-recovery-success").hidden = true;
  setAuthMessage("");
  hidePasswordRecoveryPanel({ focus: true });
});

$("#login-form").addEventListener("submit", async (event) => {
  const form = event.currentTarget;
  event.preventDefault();
  setFormError($("#login-error"), "");
  if (!form.reportValidity()) return;
  setAuthFormBusy(form, true);
  text("#login-status", t("Signing in…", "Iniciando sesión…"));
  trackFunnelEvent("sign_in_started");
  try {
    const formData = new FormData(form);
    const { error } = await authClient.auth.signInWithPassword({
      email: String(formData.get("email")).trim(),
      password: String(formData.get("password")),
    });
    if (error) throw error;
    form.reset();
    text("#login-status", t("Signed in. Loading your Steadlane account…", "Sesión iniciada. Cargando tu cuenta de Steadlane…"));
  } catch (error) {
    setFormError($("#login-error"), errorMessage(error, t("We couldn’t sign you in. Check your email and password.", "No pudimos iniciar tu sesión. Revisa tu correo y contraseña.")));
    text("#login-status", "");
  } finally {
    setAuthFormBusy(form, false);
  }
});

$("#signup-form").addEventListener("submit", async (event) => {
  const form = event.currentTarget;
  event.preventDefault();
  setFormError($("#signup-error"), "");
  if (!form.reportValidity()) return;
  setAuthFormBusy(form, true);
  text("#signup-status", t("Creating your passenger account…", "Creando tu cuenta de pasajero…"));
  try {
    const formData = new FormData(form);
    const fullName = String(formData.get("fullName") || "").trim();
    const phone = String(formData.get("phone") || "").trim();
    const { data, error } = await authClient.auth.signUp({
      email: String(formData.get("email")).trim(),
      password: String(formData.get("password")),
      options: {
        data: { full_name: fullName, ...(phone ? { phone } : {}) },
        emailRedirectTo: `${window.location.origin}/`,
      },
    });
    if (error) throw error;
    form.reset();
    text(
      "#signup-status",
      data.session
        ? t("Your account is ready. Loading your ride dashboard…", "Tu cuenta está lista. Cargando tu panel de viajes…")
        : t("Check your email for a confirmation link. If it doesn’t arrive after a few minutes, check your spam folder or verify the address.", "Revisa tu correo para encontrar el enlace de confirmación. Si no llega en unos minutos, revisa la carpeta de spam o verifica la dirección."),
    );
  } catch (error) {
    setFormError($("#signup-error"), errorMessage(error, t("We couldn’t create your account. Please try again.", "No pudimos crear tu cuenta. Inténtalo de nuevo.")));
    text("#signup-status", "");
  } finally {
    setAuthFormBusy(form, false);
  }
});

$("#sign-out-button").addEventListener("click", async () => {
  if (!authClient) return;
  const button = $("#sign-out-button");
  button.disabled = true;
  try {
    if (driverLocationSession) await stopDriverLocationSharing({ clearRemote: true, message: t("Location sharing stopped because you signed out.", "Se detuvo el uso compartido de ubicación porque cerraste sesión.") });
    const { error } = await authClient.auth.signOut();
    if (error) throw error;
    showPublicPlanner(t("You are signed out. Your trip plan is still here.", "Cerraste sesión. Tu plan de viaje sigue aquí."));
    closeHeaderMenu({ returnFocus: false });
    clearRecentPlaces();
    clearSavedPlaces();
    syncNavigationUrl({ push: false, clearHash: Boolean(notificationDeepLinkTarget()) });
  } catch (error) {
    setAuthMessage(errorMessage(error, t("We couldn’t sign you out. Try again.", "No pudimos cerrar tu sesión. Inténtalo de nuevo.")), "error");
  } finally {
    button.disabled = false;
  }
});

for (const button of $$("[data-passenger-panel-target]")) {
  button?.addEventListener("click", () => {
    showPassengerPanel(button.dataset.passengerPanelTarget);
    syncNavigationUrl({ push: true, clearHash: true });
    focusPanelHeading(panelHeadingSelector(activePassengerPanel));
    closeHeaderMenu({ returnFocus: false });
  });
}

$("#nav-driver").addEventListener("click", () => {
  if (driverNavButton.hidden) return;
  showDriverView();
  syncNavigationUrl({ push: true, clearHash: true });
  focusPanelHeading("#driver-heading");
});

function handlePortalModeSelection(mode) {
  if (signedInRole !== "driver") return;
  switchPortalMode(mode);
  syncNavigationUrl({ push: true, clearHash: true });
  focusPanelHeading(mode === "driver" ? "#driver-heading" : panelHeadingSelector(activePassengerPanel));
  closeHeaderMenu({ returnFocus: false });
}

customerModeButton.addEventListener("click", () => handlePortalModeSelection("customer"));
driverModeButton.addEventListener("click", () => handlePortalModeSelection("driver"));

rideForm.addEventListener("submit", requestRouteAndFare);
rideForm.addEventListener("input", (event) => {
  if (addressKinds.some((kind) => event.target === addressInput(kind))) return;
  invalidateRouteAndQuote(t("Trip details changed. Get a new route and fare before requesting a ride.", "Cambiaron los datos del viaje. Obtén una ruta y tarifa nuevas antes de solicitar un viaje."));
  setFormError(rideFormError, "");
});
rideForm.addEventListener("change", (event) => {
  event.target.setCustomValidity?.("");
  if (addressKinds.some((kind) => event.target === addressInput(kind))) return;
  if (event.target === paymentMethodSelect) return;
  invalidateRouteAndQuote(t("Trip details changed. Get a new route and fare before requesting a ride.", "Cambiaron los datos del viaje. Obtén una ruta y tarifa nuevas antes de solicitar un viaje."));
  setFormError(rideFormError, "");
});
rideForm.addEventListener("reset", () => {
  window.setTimeout(() => {
    clearRebookSource();
    selectedPlaces.pickup = null;
    selectedPlaces.destination = null;
    for (const kind of addressKinds) {
      selectedPlaces[kind] = null;
      clearAutocomplete(kind);
    }
    for (const index of stopIndexes) $(`#stop-field-${index}`).hidden = true;
    $("#add-stop-button").hidden = false;
    setAddressFieldError("pickup", "");
    setAddressFieldError("destination", "");
    setLocationLookupStatus("");
    syncScheduleMode();
    invalidateRouteAndQuote(t("Enter your pickup and destination to get a route and fare estimate.", "Escribe tu recogida y tu destino para obtener un estimado de ruta y tarifa."));
    setMinimumPickupTime();
  }, 0);
});

requestRideButton.addEventListener("click", () => void requestRide());
termsAgreeCheckbox?.addEventListener("change", () => {
  if (termsAgreeCheckbox.checked) hidden("#terms-agree-error", true);
  if (currentQuote) updateQuoteActions(currentQuote);
});
$("#request-recurring-button").addEventListener("click", () => void requestRecurringRides());
cancelRideButton.addEventListener("click", () => void cancelRide());
payForRideButton.addEventListener("click", () => void startCheckout({
  bookingId: currentBooking?.id,
  button: payForRideButton,
  feedback: $("#checkout-feedback"),
}));
payForPendingRideButton.addEventListener("click", () => void startCheckout({
  bookingId: currentBooking?.id,
  button: payForPendingRideButton,
  feedback: $("#pending-checkout-feedback"),
}));
$("#driver-list").addEventListener("click", (event) => void handleDriverAction(event));
$("#customer-driver-options").addEventListener("change", (event) => {
  const radio = event.target.closest('input[name="requestedDriverId"]');
  if (!radio || !radio.checked) return;
  if (radio.value) {
    const driver = customerDrivers.find((item) => item.id === radio.value);
    if (!driver || (driver.available === false && !currentTrip?.recurrence)) return;
  }
  preferredDriverId = radio.value || null;
  setFormError(rideFormError, "");
});
$("#customer-driver-list").addEventListener("click", (event) => {
  const profileButton = event.target.closest("[data-driver-profile]");
  if (profileButton) {
    openCustomerDriverProfile(profileButton.dataset.driverProfile);
    return;
  }
  const button = event.target.closest("[data-driver-favorite]");
  if (!button || button.disabled) return;
  changeCustomerFavorite(button.dataset.driverId, button.dataset.driverFavorite);
});
$("#customer-driver-profile-close").addEventListener("click", () => {
  $("#customer-driver-profile-dialog").close();
});
$("#customer-driver-profile-select").addEventListener("click", () => {
  const driver = customerDrivers.find((item) => item.id === selectedCustomerProfileId);
  if (!driver || !isCustomerMode() || driver.available === false || !navigator.onLine) return;
  const radio = [...$$("#customer-driver-options input[name='requestedDriverId']")]
    .find((input) => input.value === driver.id);
  if (!radio) return;
  radio.checked = true;
  preferredDriverId = driver.id;
  setFormError(rideFormError, "");
  updateCustomerDriverProfileDialog();
  $("#customer-driver-profile-dialog").close();
  radio.focus();
});
$("#customer-driver-profile-favorite").addEventListener("click", () => {
  const driver = customerDrivers.find((item) => item.id === selectedCustomerProfileId);
  if (!driver || isSavingCustomerFavorites || !navigator.onLine) return;
  changeCustomerFavorite(driver.id, driver.isFavorite ? "remove" : "add");
});
$("#customer-favorites-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-favorite-action]");
  if (!button || button.disabled) return;
  changeCustomerFavorite(button.dataset.driverId, button.dataset.favoriteAction);
});
$("#customer-drivers-retry").addEventListener("click", () => {
  if (currentTrip) void loadCustomerDriverPreferences(currentTrip.pickupAt);
});
document.addEventListener("click", (event) => {
  const button = event.target.closest("[data-block-participant]");
  if (button && !button.disabled) void blockRideParticipant(button);
});
$("#driver-list").addEventListener("submit", (event) => {
  if (event.target.matches("[data-rider-rating-form]")) void submitRiderRatingForm(event);
});
$("#history-list").addEventListener("click", (event) => void handleHistoryAction(event));
$("#history-list").addEventListener("submit", (event) => {
  if (event.target.matches("[data-rating-form]")) void submitRideRatingForm(event);
  else if (event.target.matches("[data-tip-form]")) void submitRideTipForm(event);
});
$("#ride-tracking-booking").addEventListener("change", () => {
  selectedTrackingBookingId = $("#ride-tracking-booking").value || null;
  if (selectedTrackingBookingId) void loadSelectedRideTracking();
});
$("#ride-tracking-refresh").addEventListener("click", () => void loadSelectedRideTracking());
$("#ride-messages-section")?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-quick-message]");
  if (!button || button.disabled) return;
  const bookingId = $("#ride-messages-section")?.dataset.bookingId;
  if (bookingId) void sendQuickMessage(bookingId, button.dataset.quickMessage);
});
$("#ride-messages-retry")?.addEventListener("click", () => {
  const bookingId = $("#ride-messages-section")?.dataset.bookingId;
  if (bookingId) void loadQuickMessages(bookingId, { force: true });
});
$("#ride-tracking-alerts")?.addEventListener("click", () => void toggleRideAlerts());
$("#notifications-required-button")?.addEventListener("click", () => void requestRequiredNotifications());
$("#driver-alerts-button")?.addEventListener("click", () => void toggleDriverAlerts());
$("#ride-tracking-pickup-fee-approve")?.addEventListener("click", (event) => void approveTrackingPickupFee(event.currentTarget));
syncRequiredNotificationsGate();
$("#driver-earnings-refresh").addEventListener("click", () => void loadDriverEarnings());
$("#driver-feedback-refresh").addEventListener("click", () => void loadDriverFeedback());
$("#driver-feedback-load-more").addEventListener("click", () => void loadDriverFeedback({ append: true }));
$("#support-ride").addEventListener("change", () => void loadSupportHistory());
$("#support-history-retry-button").addEventListener("click", () => void loadSupportHistory());
$("#support-form").addEventListener("submit", (event) => {
  event.preventDefault();
  void submitSupportRequest();
});
$("#support-assistant-form").addEventListener("submit", (event) => void submitSupportAssistantMessage(event));
$("#support-assistant-message").addEventListener("input", () => {
  $("#support-assistant-message").setCustomValidity("");
  hidden("#support-assistant-submit-error", true);
  hidden("#support-assistant-submit-status", true);
  if (pendingSupportAssistantMessage?.message !== $("#support-assistant-message").value.trim()) {
    pendingSupportAssistantDeliveryStatus = null;
  }
  setSupportAssistantGateState();
});
$("#support-assistant-retry").addEventListener("click", () => void loadSupportAssistantConversation());
$("#support-assistant-new").addEventListener("click", startNewSupportAssistantConversation);
$("#support-message").addEventListener("input", () => {
  hidden("#support-submit-error", true);
  hidden("#support-submit-status", true);
  $("#support-message").setCustomValidity("");
});
$("#availability-form").addEventListener("submit", (event) => void saveDriverAvailability(event));
$("#driver-directory-form").addEventListener("submit", (event) => void saveDriverDirectoryProfile(event));
$("#driver-directory-visible").addEventListener("change", () => {
  updateDriverProfileRequiredState();
  setDriverDirectoryBusy(false);
  hidden("#driver-directory-save-error", true);
  hidden("#driver-directory-status", true);
});
$("#driver-directory-form").addEventListener("input", (event) => {
  if (event.target.matches("input[type='text'], textarea")) {
    event.target.setCustomValidity("");
    updateDriverProfileRequiredState();
  }
  hidden("#driver-directory-save-error", true);
  hidden("#driver-directory-status", true);
});
$("#driver-profile-photo").addEventListener("change", () => {
  hidden("#driver-profile-photo-error", true);
  hidden("#driver-profile-photo-status", true);
});
$("#driver-profile-photo-remove").addEventListener("click", () => void removeDriverDirectoryPhoto());
$("#driver-directory-retry").addEventListener("click", () => void loadDriverDirectoryProfile({ force: true }));
$("#driver-distance-button").addEventListener("click", requestDriverDistanceFix);
$("#assigned-driver-dialog-close").addEventListener("click", () => clearAssignedDriverProfile());
$("#assigned-driver-dialog-retry").addEventListener("click", () => {
  const bookingId = $("#assigned-driver-dialog-retry").dataset.bookingId;
  if (bookingId) void loadAssignedDriverProfile(bookingId);
});
$("#assigned-driver-profile-dialog").addEventListener("close", () => clearAssignedDriverProfile());
$("#payment-form").addEventListener("submit", (event) => void submitEmbeddedPayment(event));
$("#payment-cancel").addEventListener("click", () => {
  if (!activeStripePayment?.submitting && $("#payment-dialog").open) $("#payment-dialog").close();
});
$("#payment-dialog").addEventListener("cancel", (event) => {
  if (activeStripePayment?.submitting) event.preventDefault();
});
$("#payment-dialog").addEventListener("close", () => clearEmbeddedPayment());
$("#owner-rate-form").addEventListener("submit", (event) => void saveOwnerRates(event));
ownerAccountManager.addEventListener("toggle", () => {
  if (ownerAccountManager.open && !ownerAccountsLoaded) void loadOwnerAccounts();
});
ownerDriverAccessManager.addEventListener("toggle", () => {
  if (ownerDriverAccessManager.open && !ownerDriverAccessApplicationsLoaded) {
    void loadOwnerDriverAccessApplications();
  }
});
ownerAccountSearchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  void loadOwnerAccounts();
});
ownerDriverAccessSearchForm.addEventListener("submit", (event) => {
  event.preventDefault();
  void loadOwnerDriverAccessApplications();
});
ownerDriverAccessStatusFilter.addEventListener("change", () => {
  void loadOwnerDriverAccessApplications();
});
$("#owner-account-load-more").addEventListener("click", () => void loadOwnerAccounts({ append: true }));
$("#owner-driver-access-retry").addEventListener("click", () => {
  ownerDriverAccessApplicationsLoaded = false;
  void loadOwnerDriverAccessApplications();
});
$("#owner-driver-access-refresh").addEventListener("click", () => {
  ownerDriverAccessApplicationsLoaded = false;
  void loadOwnerDriverAccessApplications();
});
$("#owner-driver-access-load-more").addEventListener("click", () => void loadOwnerDriverAccessApplications({ append: true }));
ownerSupportManager.addEventListener("toggle", () => {
  if (ownerSupportManager.open && pricingAdmin && supportTicketsEnabled) void loadOwnerSupportQueue();
});
$("#owner-support-refresh").addEventListener("click", () => void loadOwnerSupportQueue());
$("#owner-support-load-more").addEventListener("click", () => void loadOwnerSupportQueue({ append: true }));
$("#owner-support-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-owner-support-open]");
  if (button && !button.disabled) void loadOwnerSupportConversation(button.dataset.conversationId);
});
$("#owner-support-reply-form").addEventListener("submit", (event) => void replyToOwnerSupportConversation(event));
$("#owner-support-resolve").addEventListener("click", () => void resolveOwnerSupportConversation());
$("#owner-support-dialog-close").addEventListener("click", () => {
  if ($("#owner-support-dialog").open) $("#owner-support-dialog").close();
});
$("#owner-support-dialog").addEventListener("close", () => {
  ownerSupportConversationSequence += 1;
  activeOwnerSupportConversationId = null;
  $("#owner-support-dialog-messages").replaceChildren();
  $("#owner-support-dialog-messages").hidden = true;
  text("#owner-support-dialog-user", "");
  $("#owner-support-reply-form").reset();
  hidden("#owner-support-reply-form", true);
});
ownerAccountList.addEventListener("change", (event) => {
  const roleSelect = event.target.closest("[data-owner-account-role]");
  const attestationCheckbox = event.target.closest("[data-owner-account-checks-attested]");
  const row = (roleSelect || attestationCheckbox)?.closest(".owner-account-row");
  if ((!roleSelect && !attestationCheckbox) || !row) return;
  row.querySelector("[data-owner-account-row-error]").hidden = true;
  row.querySelector("[data-owner-account-row-status]").hidden = true;
  updateOwnerAccountRowControls(row);
});
ownerAccountList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-owner-account-save]");
  if (!button || button.disabled) return;
  void saveOwnerAccountRole(button);
});
ownerDriverAccessList.addEventListener("change", (event) => {
  const checkbox = event.target.closest("[data-driver-access-checks-attested]");
  const row = checkbox?.closest(".owner-driver-access-row");
  if (!checkbox || !row) return;
  checkbox.setCustomValidity("");
  row.querySelector("[data-driver-access-row-error]").hidden = true;
  row.querySelector("[data-driver-access-row-status]").hidden = true;
  updateOwnerDriverAccessRowControls(row);
});
ownerDriverAccessList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-driver-access-decision]");
  if (!button || button.disabled) return;
  void reviewOwnerDriverAccessApplication(button);
});
$("#driver-access-application-retry").addEventListener("click", () => void loadDriverAccessApplication());
$("#driver-access-application-submit").addEventListener("click", () => void submitDriverAccessApplication());
$("#driver-access-refresh-account").addEventListener("click", () => void refreshApprovedDriverAccess());
for (const input of $$("#owner-rate-form input")) {
  input.addEventListener("input", () => {
    hidden("#owner-rate-error", true);
    hidden("#owner-rate-status", true);
  });
}
const driverTabList = driverTabButtons();
syncDriverTabLabels();
for (const button of driverTabList) {
  button.addEventListener("click", () => setDriverTab(button.dataset.driverTabTarget));
  button.addEventListener("keydown", (event) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const index = driverTabList.indexOf(button);
    let nextIndex = index;
    if (event.key === "ArrowLeft") nextIndex = (index - 1 + driverTabList.length) % driverTabList.length;
    else if (event.key === "ArrowRight") nextIndex = (index + 1) % driverTabList.length;
    else if (event.key === "Home") nextIndex = 0;
    else nextIndex = driverTabList.length - 1;
    setDriverTab(driverTabList[nextIndex].dataset.driverTabTarget, { focus: true });
  });
}

const driverIdleMapImage = $("#driver-home-map-idle");
driverIdleMapImage?.addEventListener("load", () => {
  driverIdleMapImage.dataset.failed = "false";
  const routeMap = $("#driver-home-map");
  if (routeMap && !routeMap.hidden) return;
  driverIdleMapImage.hidden = false;
  const fallback = $("#driver-home-map-fallback");
  if (fallback) fallback.hidden = true;
});
driverIdleMapImage?.addEventListener("error", () => {
  if (!driverIdleMapImage.getAttribute("src")) return;
  const routeMap = $("#driver-home-map");
  if (routeMap && !routeMap.hidden) return;
  driverIdleMapImage.dataset.failed = "true";
  driverIdleMapImage.hidden = true;
  const fallback = $("#driver-home-map-fallback");
  if (fallback) fallback.hidden = false;
});

const driverSheetElement = $("#driver-view .driver-app__sheet");
if (driverSheetElement && typeof ResizeObserver === "function") {
  const driverSheetObserver = new ResizeObserver(() => {
    if (driverView.hidden || activeDriverTab !== "home") return;
    syncDriverMapFrame();
  });
  driverSheetObserver.observe(driverSheetElement);
}
window.addEventListener("resize", syncDriverMapFrame);

$("#driver-offer-review").addEventListener("click", () => {
  const dialog = $("#driver-offer-dialog");
  if (dialog.open) dialog.close();
  setDriverTab("home");
  const heading = $("#driver-queue-heading");
  heading.focus();
  const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  $("#driver-list").scrollIntoView({ block: "nearest", behavior: reduceMotion ? "auto" : "smooth" });
});
$("#driver-offer-close").addEventListener("click", () => {
  if ($("#driver-offer-dialog").open) $("#driver-offer-dialog").close();
});
$("#driver-offer-dialog").addEventListener("close", () => {
  const target = driverOfferDialogReturnFocus;
  driverOfferDialogReturnFocus = null;
  if (target?.isConnected && !driverView.hidden && !document.hidden) target.focus();
});
$("#availability-retry-button").addEventListener("click", () => void loadDriverAvailability());
for (const checkbox of $$(".availability-day input[name='availability-day']")) {
  checkbox.addEventListener("change", () => {
    const row = checkbox.closest(".availability-day");
    for (const input of row.querySelectorAll("input[type='time']")) {
      input.disabled = !checkbox.checked;
      input.required = checkbox.checked;
      if (!checkbox.checked) input.value = "";
    }
  });
}

$("#history-retry-button").addEventListener("click", () => void loadHistory());
$("#driver-retry-button").addEventListener("click", () => void loadDriverQueue());
$("#quote-refresh-button").addEventListener("click", () => void requestRouteAndFare({ preventDefault() {} }));
$("#receipt-dialog-select").addEventListener("click", () => {
  const field = $("#receipt-dialog-text");
  if (!field) return;
  field.focus();
  field.select();
});
$("#receipt-dialog-close").addEventListener("click", () => {
  const dialog = $("#receipt-dialog");
  if (dialog?.open) dialog.close();
});
$("#save-history-place-save")?.addEventListener("click", () => void saveHistoryPlace());
$("#save-history-place-cancel")?.addEventListener("click", closeHistoryPlaceDialog);
$("#save-history-place-label")?.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.isComposing) {
    event.preventDefault();
    void saveHistoryPlace();
  }
});
$("#save-history-place-dialog")?.addEventListener("click", (event) => {
  if (event.target === event.currentTarget) closeHistoryPlaceDialog();
});
$("#save-history-place-dialog")?.addEventListener("close", () => {
  const returnFocus = historyPlaceSave?.returnFocus;
  historyPlaceSave = null;
  historyPlaceSaveBusy = false;
  const labelInput = $("#save-history-place-label");
  const saveButton = $("#save-history-place-save");
  const statusEl = $("#save-history-place-status");
  if (labelInput) labelInput.disabled = false;
  if (saveButton) saveButton.disabled = false;
  if (statusEl) statusEl.hidden = true;
  if (returnFocus?.isConnected) returnFocus.focus();
});
$("#pwa-update-button").addEventListener("click", () => window.location.reload());
$("#recent-places-list").addEventListener("click", (event) => {
  const button = event.target.closest("[data-recent-place-kind]");
  if (!button) return;
  applyRecentPlace(button.dataset.recentPlaceKind, Number(button.dataset.recentPlaceIndex));
});
$("#recent-places-clear").addEventListener("click", () => {
  clearRecentPlaces();
  setAddressFieldError("pickup", "");
  setAddressFieldError("destination", "");
});
savedPlacesAddButton?.addEventListener("click", () => {
  if (savedPlacesForm?.hidden === false) {
    closeSavedPlaceForm();
    savedPlacesAddButton.focus();
  } else {
    openSavedPlaceForm();
  }
});
savedPlacesForm?.addEventListener("click", (event) => {
  if (event.target.closest("#saved-places-save")) savePlaceFromForm(event);
});
$("#saved-place-label")?.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.isComposing && savedPlacesForm?.hidden === false) {
    event.preventDefault();
    savePlaceFromForm(event);
  }
});
$("#saved-places-cancel")?.addEventListener("click", () => {
  closeSavedPlaceForm();
  savedPlacesAddButton?.focus();
});
savedPlacesList?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-saved-place-action]");
  if (!button) return;
  applySavedPlace(button.dataset.savedPlaceAction, Number(button.dataset.savedPlaceIndex));
});
savedPlaceShortcutsList?.addEventListener("click", (event) => {
  const addButton = event.target.closest("[data-saved-place-add]");
  if (addButton) {
    openSavedPlaceForm({ prefillLabel: addButton.dataset.savedPlaceAdd === "home" ? "Home" : "Work" });
    return;
  }
  const button = event.target.closest("[data-saved-place-shortcut]");
  if (!button) return;
  applySavedPlace("destination", Number(button.dataset.savedPlaceShortcut));
});
for (const button of $$("[data-quick-pickup]")) {
  button.addEventListener("click", () => {
    const value = button.dataset.quickPickup === "soonest" ? 5 : Number(button.dataset.quickPickup);
    setQuickPickupTime(Number.isFinite(value) ? value : 30);
  });
}
shareTripButton?.addEventListener("click", () => void shareCurrentTrip());
$("#driver-earnings-download").addEventListener("click", () => {
  try {
    downloadDriverEarningsCsv();
  } catch (error) {
    hidden("#driver-earnings-error", false);
    text("#driver-earnings-error", errorMessage(error, t("We couldn’t create the statement file.", "No pudimos crear el archivo del estado de cuenta.")));
  }
});
$("#account-export-button")?.addEventListener("click", () => void downloadAccountData());
ownerOperationsManager?.addEventListener("toggle", () => {
  if (ownerOperationsManager.open && pricingAdmin) void loadOwnerOperations();
});
$("#owner-operations-refresh")?.addEventListener("click", () => void loadOwnerOperations());
$("#owner-operations-manager")?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-owner-ops-retry]");
  if (button && !button.disabled) void retryOwnerOperation(button);
});
ownerCashAppManager?.addEventListener("toggle", () => {
  if (ownerCashAppManager.open && pricingAdmin) void loadOwnerCashAppPayments();
});
$("#owner-cash-app-refresh")?.addEventListener("click", () => void loadOwnerCashAppPayments());
$("#owner-cash-app-list")?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-owner-cash-app-action]");
  if (button && !button.disabled) void reviewOwnerCashAppPayment(button);
});
ownerLoyaltyManager?.addEventListener("toggle", () => {
  if (ownerLoyaltyManager.open && pricingAdmin && loyaltyEnabled) void loadOwnerLoyalty();
});
$("#owner-loyalty-refresh")?.addEventListener("click", () => void loadOwnerLoyalty({ userId: selectedLoyaltyRiderId }));
$("#owner-loyalty-settings-form")?.addEventListener("submit", (event) => void saveOwnerLoyaltySettings(event));
$("#owner-loyalty-search-form")?.addEventListener("submit", (event) => void searchOwnerLoyaltyRiders(event));
for (const selector of ["#owner-loyalty-search-results", "#owner-loyalty-accounts-list"]) {
  $(selector)?.addEventListener("click", (event) => {
    const button = event.target.closest("[data-owner-loyalty-select]");
    if (button && !button.disabled) selectOwnerLoyaltyRider(button.dataset.ownerLoyaltySelect);
  });
}
$("#owner-loyalty-bucks-form")?.addEventListener("submit", (event) => void saveOwnerLoyaltyBucks(event));
$("#owner-loyalty-coupon-form")?.addEventListener("submit", (event) => void saveOwnerLoyaltyCoupon(event));
$("#owner-loyalty-coupons-list")?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-owner-loyalty-revoke]");
  if (button && !button.disabled) void revokeOwnerLoyaltyCoupon(button);
});
window.addEventListener("error", (event) => {
  if (event?.message) trackClientError(event.message, event.filename || "");
});
window.addEventListener("unhandledrejection", (event) => {
  const reason = event?.reason;
  const message = reason instanceof Error ? reason.message : typeof reason === "string" ? reason : "";
  trackClientError(message || t("Unhandled promise rejection", "Rechazo de promesa no controlado"), "");
});
window.addEventListener("online", () => void flushClientEvents());
useMyLocationButton?.addEventListener("click", () => void useMyLocationForPickup());
if (navMoreButton && navMoreMenu) {
  navMoreButton.addEventListener("click", () => {
    const opening = navMoreMenu.hidden;
    if (opening) {
      navMoreMenu.hidden = false;
      navMoreButton.setAttribute("aria-expanded", "true");
    } else {
      closeHeaderMenu({ returnFocus: false });
    }
  });
  document.addEventListener("click", (event) => {
    if (navMoreMenu.hidden) return;
    if (event.target.closest?.("#nav-more")) return;
    closeHeaderMenu({ returnFocus: false });
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || navMoreMenu.hidden || !headerMenuCompactMode()) return;
    const focusInside = navMoreMenu.contains(document.activeElement) || document.activeElement === navMoreButton;
    event.preventDefault();
    closeHeaderMenu({ returnFocus: focusInside });
  });
  headerMenuMedia.addEventListener?.("change", syncHeaderMenu);
}

window.addEventListener("popstate", handleNavigationPopState);
window.addEventListener("hashchange", applyNotificationDeepLink);

window.addEventListener("focus", () => {
  syncRequiredNotificationsGate();
  if (!document.hidden && !passengerView.hidden && (
    !$("#passenger-history-panel").hidden || currentBooking || (isCustomerMode() && hasPendingHistoryRide())
  )) {
    void loadHistory({ quiet: true });
  }
  if (!driverView.hidden) void loadDriverQueue({ quiet: true });
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    stopDriverOnline();
    clearDriverDistanceFix(t("One-time location fix discarded when the page left the foreground.", "Se descartó la ubicación única cuando la página pasó a segundo plano."));
    if (driverLocationSession) {
      void stopDriverLocationSharing({ clearRemote: true, message: t("Location sharing stopped because this page is no longer visible.", "Se detuvo el uso compartido de ubicación porque esta página ya no está visible.") });
    }
    void flushClientEvents();
    return;
  }
  syncRequiredNotificationsGate();
  if (!passengerView.hidden && (
    !$("#passenger-history-panel").hidden || currentBooking || (isCustomerMode() && hasPendingHistoryRide())
  )) {
    void loadHistory({ quiet: true });
  }
  if (!driverView.hidden) {
    void loadDriverOnline();
    void loadDriverQueue({ quiet: true });
    void loadDriverEarnings({ quiet: true });
  }
  refreshVisibleQuickMessages();
});

window.setInterval(() => {
  if (!navigator.onLine) return;
  if (!document.hidden && !passengerView.hidden) {
    const currentBookingNeedsRefresh = currentBooking && (
      bookingStatusCopy(currentBooking.status) === "requested" ||
      (bookingStatusCopy(currentBooking.status) === "accepted" && !["paid", "partially_refunded", "refunded"].includes(currentBooking.paymentStatus))
    );
    const customerHasPendingHistoryRide = isCustomerMode() && hasPendingHistoryRide();
    if (currentBookingNeedsRefresh || customerHasPendingHistoryRide) {
      void loadHistory({ quiet: true });
    }
  }
  if (!document.hidden && !driverView.hidden) void loadDriverQueue({ quiet: true });
}, 5_000);

window.setInterval(() => {
  if (document.hidden || !navigator.onLine || passengerView.hidden || !isCustomerMode()) return;
  if ([...historyBookings.values(), currentBooking].some(b => b?.extraTime && ["accepted","assigned","driver_en_route","arrived","in_progress"].includes(b.status))) void loadHistory({ quiet: true });
}, 10000);

window.setInterval(() => {
  if (document.hidden || !navigator.onLine || passengerView.hidden || !driverTrackingEnabled || !selectedTrackingBookingId) return;
  if ($("#passenger-history-panel").hidden) return;
  void loadSelectedRideTracking({ quiet: true });
}, 5_000);

window.setInterval(() => {
  if (!navigator.onLine || passengerView.hidden || !driverTrackingEnabled || !selectedTrackingBookingId) return;
  if (!$("#passenger-history-panel").hidden || !areRideAlertsEnabled()) return;
  void loadSelectedRideTracking({ quiet: true });
}, 15_000);

window.setInterval(() => refreshVisibleQuickMessages(), 5_000);

window.addEventListener("beforeunload", () => {
  clearDriverDistanceFix(t("Location has not been requested.", "No se ha solicitado la ubicación."));
  if (driverLocationSession) void stopDriverLocationSharing({ clearRemote: true, message: t("Location sharing stopped because you left the page.", "Se detuvo el uso compartido de ubicación porque saliste de la página.") });
  void flushClientEvents();
  authSubscription?.unsubscribe();
  routeMap?.destroy();
  trackingRouteMap?.destroy();
  clearTimeout(quoteExpiryTimer);
  for (const state of Object.values(autocomplete)) {
    clearTimeout(state.timer);
    state.controller?.abort();
  }
});

void initializeApplication();
