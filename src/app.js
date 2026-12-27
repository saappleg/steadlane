import { travelTime, elapsedLabel } from "./travel-time.js?v=32";
import { createAuthClient } from "./auth.js?v=32";
import { createBookingApi } from "./booking-api.js?v=22";
import { createRouteMap } from "./map.js?v=32";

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
const driverAccessNavButton = $("#nav-driver-access");

const pickupInput = $("#pickup");
const destinationInput = $("#destination");
const pickupTimeInput = $("#pickup-time");
const passengersInput = $("#passengers");
const paymentMethodSelect = $("#payment-method");
const cardPaymentOption = $("#payment-method-card");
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
const useMyLocationButton = $("#use-my-location-button");
const useMyLocationStatus = $("#use-my-location-status");
const navMoreButton = $("#nav-more-button");
const navMoreMenu = $("#nav-more-menu");
const headerMenuMedia = window.matchMedia("(max-width: 560px)");
const quoteLoading = $("#quote-loading");
const quoteError = $("#quote-error");
const quoteExpired = $("#quote-expired");
const quoteDetails = $("#quote-details");
const requestRideButton = $("#request-ride-button");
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
const historyBookings = new Map();
const checkoutConfirmationPending = new Set();
const activeRideStatuses = new Set(["accepted", "assigned", "driver_en_route", "arrived", "in_progress"]);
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
let webPushPublicKey = null;
let webPushSyncPromise = null;
let webPushSavedSignature = null;
let weeklyBookingsEnabled = false;
let currentRecurringSeries = null;
let activeCheckoutBookingId = null;
let stripeJsPromise = null;
let activeStripePayment = null;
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
let recentPlaces = [];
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
        new Intl.NumberFormat(undefined, {
          style: "currency",
          currency: currencyCode,
        }),
      );
    } catch {
      currencyFormatters.set(
        currencyCode,
        new Intl.NumberFormat(undefined, {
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
  if (!Number.isFinite(date.getTime())) return "Time not available";
  return new Intl.DateTimeFormat(undefined, {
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

function showAuthView(message = "") {
  signedInRole = null;
  activePortalMode = null;
  updatePortalModeControls();
  syncRequiredNotificationsGate();
  authView.hidden = false;
  passengerView.hidden = true;
  driverView.hidden = true;
  siteNav.hidden = true;
  accountLabel.hidden = true;
  signInButton.hidden = true;
  signOutButton.hidden = true;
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
    panel: ["history", "support", "driver-access"].includes(params.get("panel")) ? params.get("panel") : "booking",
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
  if (!navMoreButton || !navMoreMenu || navMoreMenu.hidden) return;
  navMoreMenu.hidden = true;
  navMoreButton.setAttribute("aria-expanded", "false");
  if (returnFocus && !navMoreButton.hidden) navMoreButton.focus();
}

function syncHeaderMenu() {
  if (!navMoreButton || !navMoreMenu) return;
  const secondaryItems = [customerModeButton, driverModeButton, signOutButton].filter(Boolean);
  const hasVisibleItems = secondaryItems.some((item) => !item.hidden);
  const isCompact = headerMenuMedia.matches;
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
    for (const [kind, caption, buttonText] of [["pickup", "Use as pickup", "Pickup"], ["destination", "Use as destination", "Destination"]]) {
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
  const label = kind === "pickup" ? "Pickup" : "Destination";
  routeStatus.textContent = `${label} selected.`;
  invalidateRouteAndQuote("Trip details changed. Get a new route and fare before requesting a ride.");
  rememberRecentPlace(place);
}

function setLocationLookupStatus(message) {
  if (useMyLocationStatus) useMyLocationStatus.textContent = message;
}

async function useMyLocationForPickup() {
  if (!useMyLocationButton) return;
  if (!navigator.geolocation) {
    setLocationLookupStatus("This browser cannot share your location. Search for the pickup address instead.");
    return;
  }
  if (!bookingApi) {
    setLocationLookupStatus("Location lookup is not ready yet. Try again in a moment.");
    return;
  }
  useMyLocationButton.disabled = true;
  useMyLocationButton.setAttribute("aria-busy", "true");
  setLocationLookupStatus("Finding your location…");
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
    invalidateRouteAndQuote("Trip details changed. Get a new route and fare before requesting a ride.");
    routeStatus.textContent = "Pickup selected from your location.";
    setLocationLookupStatus("Pickup set to your current location.");
  } catch (error) {
    if (error?.code === 1) {
      setLocationLookupStatus("Location permission was blocked. Allow location access or search for the pickup address instead.");
    } else if (error?.code === 3) {
      setLocationLookupStatus("Your location took too long to find. Try again or search for the pickup address.");
    } else {
      setLocationLookupStatus(errorMessage(error, "We couldn’t find an address for your location. Search for the pickup address instead."));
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
  if (driverLocationSession) void stopDriverLocationSharing({ clearRemote: true, message: "Location sharing stopped because you signed out." });
  clearDriverDistanceFix("Location has not been requested.");
  signedInRole = null;
  activePortalMode = null;
  pricingAdmin = false;
  hidden("#owner-account-manager", true);
  hidden("#owner-driver-access-manager", true);
  resetOwnerAccountManager();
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
    text("#quote-empty", "Enter your pickup and destination to get a route and fare estimate.");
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
  rideAlertStatusByBooking.clear();
  rideAlertPickupFeeByBooking.clear();
  cachedSupportBySelection.clear();
  cachedDriverEarnings = null;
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
  text("#driver-distance-status", "Location has not been requested.");
  $("#driver-distance-button").disabled = false;
  currentDriverBookings = [];
  isLoadingDriverQueue = false;
  driverQueueRequestSequence += 1;
  hasDriverQueueBaseline = false;
  previousPendingDriverOfferIds = new Set();
  pricingAdmin = false;
  isSavingOwnerRates = false;
  resetOwnerAccountManager();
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
  $("#support-history-list").replaceChildren();
  $("#support-history-list").hidden = true;
  $("#driver-list").replaceChildren();
  $("#driver-list").hidden = true;
  $("#driver-earnings-activity-list").replaceChildren();
  $("#driver-earnings-activity-list").hidden = true;
  $("#driver-earnings-summary").hidden = true;
  $("#ride-tracking-content").hidden = true;
  $("#ride-tracking-status").textContent = "";
  $("#ride-tracking-route").textContent = "";
  $("#ride-tracking-distance").textContent = "";
  $("#ride-tracking-eta").textContent = "";
  $("#ride-tracking-driver").textContent = "";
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
  const requestedPanel = ["history", "support", "driver-access"].includes(name) ? name : "booking";
  const panelName = requestedPanel === "driver-access" && signedInRole !== "passenger"
    ? "booking"
    : requestedPanel;
  activePassengerPanel = panelName;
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
  if (panelName === "history") void loadHistory();
  if (panelName === "support") {
    void loadHistory({ quiet: true }).finally(() => loadSupportHistory());
    void loadSupportAssistantConversation();
  }
  if (panelName === "driver-access") void loadDriverAccessApplication();
}

function showDriverView() {
  if (signedInRole !== "driver") return;
  activePortalMode = "driver";
  updatePortalModeControls();
  authView.hidden = true;
  passengerView.hidden = true;
  driverView.hidden = false;
  passengerNavButtons.forEach((button) => {
    button.hidden = true;
    button.classList.remove("is-active");
    button.setAttribute("aria-pressed", "false");
  });
  driverNavButton.hidden = false;
  driverNavButton.classList.add("is-active");
  driverNavButton.setAttribute("aria-pressed", "true");
  hidden("#portal-mode-status", true);
  void loadDriverDirectoryProfile();
  void loadDriverQueue();
  void loadDriverAvailability();
  void loadDriverEarnings();
  void loadDriverFeedback();
}

function showCustomerView() {
  if (signedInRole !== "passenger" && signedInRole !== "driver") return;
  const hadLocationSession = Boolean(driverLocationSession);
  clearDriverFeedbackState();
  clearDriverDistanceFix("Location has not been requested.");
  if (hadLocationSession) {
    hidden("#portal-mode-status", false);
    text("#portal-mode-status", "Stopping location sharing on this page and clearing the last reported point…");
    void stopDriverLocationSharing({
      clearRemote: true,
      message: "Location sharing stopped because you switched to Customer mode.",
    }).then((cleared) => {
      if (!isCustomerMode()) return;
      text("#portal-mode-status", cleared
        ? "Location sharing stopped and the last reported point was cleared."
        : "Location sharing stopped on this page. The last reported point could not be cleared yet; return to Driver mode and reconnect to retry.");
    });
  }
  if ($("#driver-offer-dialog")?.open) {
    driverOfferDialogReturnFocus = null;
    $("#driver-offer-dialog").close();
  }
  activePortalMode = "customer";
  updatePortalModeControls();
  authView.hidden = true;
  passengerView.hidden = false;
  driverView.hidden = true;
  passengerNavButtons.forEach((button) => {
    button.hidden = false;
  });
  driverAccessNavButton.hidden = signedInRole !== "passenger";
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
  else showCustomerView();
}

function showRoleView(profile, email) {
  const role = profile?.role;
  if (role !== "passenger" && role !== "driver") {
    throw new Error("This account does not have Steadlane beta access.");
  }

  authView.hidden = true;
  siteNav.hidden = false;
  accountLabel.hidden = false;
  accountLabel.textContent = profile.fullName || email || "Steadlane account";
  signInButton.hidden = true;
  signOutButton.hidden = false;
  appShell.dataset.authState = "signed-in";
  signedInRole = role;
  pricingAdmin = profile?.pricingAdmin === true;
  hidden("#owner-account-manager", !pricingAdmin);
  hidden("#owner-driver-access-manager", !pricingAdmin);
  hidden("#owner-support-manager", !pricingAdmin || !supportTicketsEnabled);
  if (!pricingAdmin) resetOwnerAccountManager();
  if (!pricingAdmin || !supportTicketsEnabled) clearOwnerSupportState();
  hidden("#owner-rate-form", !pricingAdmin);
  if (pricingAdmin && currentRateSchedule) renderPricingSchedule(currentRateSchedule);

  if (role === "driver") {
    text("#driver-account-label", profile.fullName || email || "Driver account");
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
  button.textContent = state.fullAddressSearching ? "Searching…" : "Search full address";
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
      ? "One address found. Choose it below."
      : `${suggestions.length} addresses found. Choose a match below.`);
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
  const label = kind === "pickup" ? "Pickup" : kind === "destination" ? "Destination" : `Stop ${kind.slice(-1)}`;
  routeStatus.textContent = `${label} selected.`;
  invalidateRouteAndQuote("Trip details changed. Get a new route and fare before requesting a ride.");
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
  input.setCustomValidity("");
  input.removeAttribute("aria-invalid");
  setAddressFieldError(kind, "");
  clearAutocomplete(kind);
  invalidateRouteAndQuote("Trip details changed. Get a new route and fare before requesting a ride.");

  if (!query) {
    return;
  }
  if (!bookingApi) {
    setAddressStatus(kind, "Address search is not configured yet. Try again later.");
    return;
  }
  if (query.length < 3) {
    setAddressStatus(kind, "Enter at least three characters to search for an address.");
    return;
  }

  setAddressStatus(kind, "Searching for addresses…");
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
        setAddressStatus(kind, "No quick matches. Try searching the full address.");
        updateAddressFullSearch(kind);
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      setAddressStatus(kind, errorMessage(error, "Address search is unavailable. Try again."));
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
  setAddressStatus(kind, "Searching the full address…");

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
      setAddressStatus(kind, "No matching addresses. Add the city, state, or ZIP code and try again.");
    }
  } catch (error) {
    if (controller.signal.aborted) return;
    state.fullAddressAvailable = true;
    setAddressStatus(kind, errorMessage(error, "Full address search is unavailable. Try again."));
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
  if (!weekdays.length) return { error: "Choose at least one weekday for weekly rides." };
  if (!start || !end || !time) return { error: "Choose a first date, last date, and pickup time for weekly rides." };
  if (end < start) return { error: "The last date must be on or after the first date." };
  const dateSpan = (end.getTime() - start.getTime()) / 86_400_000;
  if (dateSpan > 89) return { error: "Weekly rides can cover at most 90 calendar days, including the first and last date." };
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return { error: "Choose a valid Eastern pickup time." };

  const occurrences = [];
  for (let cursor = new Date(start); cursor <= end; cursor = new Date(cursor.getTime() + 86_400_000)) {
    if (!weekdays.includes(isoWeekday(cursor))) continue;
    const dateValue = cursor.toISOString().slice(0, 10);
    const candidates = easternWallTimeCandidates(`${dateValue}T${time}`);
    if (candidates.length !== 1) {
      return {
        error: candidates.length === 0
          ? `${dateValue} ${time} does not exist in Eastern Time because of the daylight-saving clock change. Choose another pickup time.`
          : `${dateValue} ${time} is ambiguous in Eastern Time because clocks change that day. Choose another pickup time.`,
      };
    }
    occurrences.push({ date: dateValue, at: candidates[0] });
  }
  if (!occurrences.length) return { error: "No selected weekday falls between the first and last dates." };
  if (occurrences[0].at.getTime() < Date.now() + 5 * 60 * 1000) {
    return { error: "The first selected pickup must be at least five minutes in the future." };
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
  text("#quote-empty", message || "Enter your pickup and destination to get a route and fare estimate.");
  text("#route-distance", "—");
  text("#route-duration", "—");
  routeStatus.textContent = message || "";
  routeMap?.clearRoute();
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

function updateQuoteActions(quote) {
  const signedInPassenger = isCustomerMode();
  const canRequestRide = bookingRequestsEnabled && stripePaymentsOpen();
  const recurring = $("#repeat-weekly-toggle").checked;
  const paymentMethod = updatePaymentMethodCopy();
  const validPaymentMethod = paymentMethod === "card" && stripePaymentsOpen() && !recurring;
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
  requestRideButton.textContent = "Review card and request ride";
  requestRideButton.disabled = !canRequestRide || !signedInPassenger || !validFare || !validPaymentMethod || !navigator.onLine || hasSubmittedRide;
  const weeklyButton = $("#request-recurring-button");
  weeklyButton.hidden = !weeklyBookingsEnabled || !signedInPassenger || !recurring || !canRequestRide || hasSubmittedRide;
  weeklyButton.disabled = weeklyButton.hidden || !validFare || paymentMethod !== "card" || !navigator.onLine || isRequestingBooking || !currentTrip?.recurrence;
  const quoteNote = $(".quote-note");
  if (quoteNote) {
    quoteNote.textContent = !canRequestRide
      ? "Ride requests are closed right now. You can still review this route and estimate."
      : !stripeTestMode ? "Review the fare before authorizing your card. The driver must accept before the ride is confirmed."
      : quote.provisional
        ? "This provisional beta estimate uses sample rates. It is not a confirmed fare; the ride is confirmed only after a driver accepts."
        : "This estimate uses the returned route and fare. The ride is confirmed only after a driver accepts.";
  }
  hidden("#unpriced-stop-note", !incompleteFare);
  hidden("#fare-known-subtotal-row", !incompleteFare);
  hidden("#fare-total-row", !Number.isFinite(quote?.fare?.total));
  hidden("#stop-warning", !hasUnpricedStops(quote));
}

function renderFare(quote) {
  const currencyCode = quote.currency || "USD";
  const fare = quote.fare;
  const needsSubtotalLabel = fare.total === null || hasUnpricedStops(quote);
  text("#estimate-total-label", needsSubtotalLabel ? "Known subtotal" : "Estimated fare");
  $("#estimate-total").setAttribute("aria-label", needsSubtotalLabel ? "Known fare subtotal" : "Estimated fare");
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
  text("#fare-stop-charge", Number.isFinite(fare.stopCharge) ? formatCurrency(fare.stopCharge, currencyCode) : "Not priced");
  hidden("#fare-stop-row", activeStops().length === 0);
  text("#fare-known-subtotal", formatCurrency(fare.knownSubtotal, currencyCode));
  text("#fare-total", Number.isFinite(fare.total) ? formatCurrency(fare.total, currencyCode) : "Not available");
  renderTripReview(currentTrip);
  const hasStops = activeStops().length > 0;
  const stopStatus = hasStops && fare.stopCharge === null
    ? " Stop charge is not priced; the amount shown is a subtotal."
    : hasStops
      ? ` Includes ${formatCurrency(fare.stopCharge, currencyCode)} for stops.`
      : "";
  text(
    "#unpriced-stop-note",
    hasUnpricedStops(quote)
      ? "Stop pricing is incomplete. This subtotal is for planning only, and this route cannot be requested yet."
      : "A complete fare is not available for this route. This known subtotal is for planning only.",
  );
  const expiryTime = quote.expiresAt
    ? new Intl.DateTimeFormat(undefined, { timeZone: EASTERN_TIME_ZONE, hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(new Date(quote.expiresAt))
    : "sign in to refresh before requesting";
  text("#quote-validity", `${quote.provisional && !bookingRequestsEnabled ? "Provisional beta estimate · " : "Estimate · "}${quote.expiresAt ? `valid until ${expiryTime}` : expiryTime}${stopStatus}`);
  quoteDetails.hidden = false;
  quoteEmpty.hidden = true;
  quoteError.hidden = true;
  quoteExpired.hidden = true;
  updateQuoteActions(quote);
}

function renderTripReview(trip) {
  if (!trip) return;
  text("#review-pickup", selectedPlaces.pickup?.label || "Pickup unavailable");
  text("#review-destination", selectedPlaces.destination?.label || "Destination unavailable");
  const stopLabels = activeStops().map((stop) => selectedPlaces[stop.kind]?.label).filter(Boolean);
  hidden("#review-stops-row", stopLabels.length === 0);
  text("#review-stops", stopLabels.join(" · "));
  text("#review-passengers", `${trip.passengerCount} ${trip.passengerCount === 1 ? "passenger" : "passengers"}`);
  if (trip.recurrence) {
    const names = trip.recurrence.weekdays.map((day) => new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2024, 0, day - 1))));
    text("#review-schedule", `${names.join(", ")} · ${trip.recurrence.pickupTime} ET · ${trip.recurrence.startDate} to ${trip.recurrence.endDate}`);
  } else {
    text("#review-schedule", new Intl.DateTimeFormat(undefined, {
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
  text("#quote-validity", "This provisional fare estimate has expired.");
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
    input.setCustomValidity("Choose an address from the suggestions.");
    input.setAttribute("aria-invalid", "true");
    return null;
  }
  if (place.savedRebook === true && rebookSource) {
    return { placeId: `saved:${kind}` };
  }
  if (typeof place.placeId !== "string" || !place.placeId.trim()) {
    input.setCustomValidity("Choose a valid address from the suggestions.");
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
    if (!pickup) setAddressFieldError("pickup", "Choose a pickup address from the suggestions.");
    if (!destination) setAddressFieldError("destination", "Choose a destination address from the suggestions.");
    rideForm.reportValidity();
    setFormError(rideFormError, "Choose a pickup and destination from the address suggestions.");
    (!pickup ? pickupInput : destinationInput).focus();
    return null;
  }
  if (!rideForm.checkValidity()) {
    rideForm.reportValidity();
    setFormError(rideFormError, "Check the highlighted trip details.");
    return null;
  }
  const stops = [];
  for (const stop of activeStops()) {
    const selected = selectedAddress(stop.kind);
    if (!selected) {
      stop.input.focus();
      setFormError(rideFormError, `Choose Stop ${stop.kind.slice(-1)} from its address suggestions, or remove it.`);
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
      item.input.setCustomValidity("Each stop must be at a different location.");
      item.input.setAttribute("aria-invalid", "true");
      if (item.kind === "pickup" || item.kind === "destination") {
        setAddressFieldError(item.kind, "Choose a different location from the other places in this trip.");
      }
      item.input.focus();
      setFormError(rideFormError, "Pickup, stops, and destination must all be different locations.");
      return null;
    }
    seenPlaceIds.add(item.selection.placeId);
    seenLabels.add(normalizedLabel);
  }

  const recurring = $("#repeat-weekly-toggle").checked;
  if (recurring && rebookSource) {
    setFormError(rideFormError, "Weekly rides need addresses chosen from the suggestions. Turn off weekly repeat to book this ride again.");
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
        ? "That pickup time does not exist in Eastern Time because of the daylight-saving clock change. Choose another time."
        : "That pickup time is ambiguous during the Eastern Time daylight-saving change. Choose another time.";
      pickupTimeInput.setCustomValidity(message);
      pickupTimeInput.focus();
      setFormError(rideFormError, message);
      return null;
    }
    pickupAt = candidates[0];
    if (pickupAt.getTime() <= Date.now() + 5 * 60 * 1000) {
      pickupTimeInput.setCustomValidity("Choose a pickup time at least five minutes in the future.");
      pickupTimeInput.focus();
      setFormError(rideFormError, "Choose a pickup time at least five minutes in the future.");
      return null;
    }
  }

  const passengerCount = Number(passengersInput.value);
  if (!Number.isInteger(passengerCount) || passengerCount < 1 || passengerCount > 6) {
    passengersInput.setCustomValidity("Choose between one and six passengers.");
    rideForm.reportValidity();
    setFormError(rideFormError, "Choose between one and six passengers.");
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
    setFormError(rideFormError, "Route estimates are not configured yet. Try again later.");
    return;
  }
  if (!navigator.onLine) {
    setFormError(rideFormError, "Connect to the internet to calculate a route and fare.");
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
  routeStatus.textContent = "Finding the driving route and fare…";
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
      onRetry: () => { routeStatus.textContent = "Checking the route again…"; },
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
    if (!isValidQuote(quote)) throw new Error("The routing service returned an incomplete estimate. Please try again.");

    currentQuote = quote;
    renderFare(quote);
    if (isCustomerMode()) void loadCustomerDriverPreferences(trip.pickupAt);
    routeResult.hidden = false;
    text("#route-distance", `${quote.route.distanceMiles.toFixed(1)} mi`);
    text("#route-duration", `${Math.round(quote.route.durationMinutes)} min`);
    routeStatus.textContent = "Route and fare estimate ready.";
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
    const errorText = errorMessage(error, "We couldn’t find a route or calculate the fare. Please try again.");
    const message = $("#repeat-weekly-toggle").checked && /ambiguous|nonexistent|daylight.?saving|dst/i.test(errorText)
      ? "A selected weekly pickup time falls in an Eastern daylight-saving clock change and cannot be repeated. Choose another time."
      : errorText;
    const rebookRecovery = rebookSource && /could not be found/i.test(errorText)
      ? " Search for the pickup and destination again."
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
  card: "Card",
});

function updatePaymentMethodCopy() {
  const method = paymentMethodSelect.value;
  cardPaymentOption.disabled = !stripePaymentsOpen();
  paymentMethodSelect.disabled = !stripePaymentsOpen();
  if (!weeklyBookingsEnabled) $("#repeat-weekly-toggle").checked = false;
  $("#weekly-bookings-disabled").hidden = weeklyBookingsEnabled;
  $("#repeat-weekly-toggle").disabled = !weeklyBookingsEnabled;
  $("#recurrence-options").hidden = !$("#repeat-weekly-toggle").checked;
  if (!stripePaymentsOpen() || !bookingRequestsEnabled) {
    text("#payment-method-note", "Card payments and ride requests are closed in this preview. No booking or payment will be placed.");
    text("#request-ride-note", "Ride requests are unavailable while the launch checks are incomplete.");
  } else if ($("#repeat-weekly-toggle").checked) {
    text("#payment-method-note", "Authorize each ride separately in your ride history. Each hold is charged only after a driver accepts.");
    text("#request-ride-note", "Saving a schedule places no holds. Drivers only see rides you authorize.");
  } else {
    text("#payment-method-note", "Card authorization uses Stripe’s secure in-app form. The card is held at request time and charged only after a driver accepts.");
    text("#request-ride-note", "Review the trip and confirm a card authorization in the next step. The driver sees the request after the hold is in place.");
  }
  return method;
}

function paymentStatusCopy(status, method = "card", bookingStatus = "") {
  const normalized = String(status || "").toLowerCase();
  const acceptedRide = ["accepted", "assigned"].includes(String(bookingStatus || "").toLowerCase());
  if (normalized === "reconciliation_required") {
    return "A Stripe payment needs review. Do not pay again; contact Steadlane before sending another payment.";
  }
  if (acceptedRide && normalized === "authorization_failed") {
    return "The original card hold could not be charged. Continue Checkout to authorize the accepted ride again.";
  }
  if (acceptedRide && normalized === "authorization_expired") {
    return "The card hold expired before capture. Continue Checkout to authorize the accepted ride again.";
  }
  if (normalized === "cancelled") return "The ride was cancelled. No further payment is due.";
  if (method !== "card") return "This ride has an unsupported payment method. Contact Steadlane before paying.";
  if (!stripePaymentsOpen() && method === "card") return "Card authorization is not set up in this preview.";
  const labels = {
    method_required: "Choose a payment method for this ride.",
    authorization_pending: "Stripe is setting up a temporary card hold. The card has not been charged.",
    authorized: "A temporary card hold is in place. The card has not been charged.",
    capture_pending: "The driver accepted. Stripe is charging the held amount.",
    capture_failed: "The driver accepted, but Stripe could not complete the charge. Retry the card payment; Checkout will ask for a new hold if needed.",
    authorization_failed: "Stripe could not place the card hold. Retry the in-app card authorization, or cancel this pending request.",
    authorization_expired: "The card hold expired before acceptance. Retry the in-app card authorization, or cancel this pending request.",
    paid: "Stripe confirmed the charge for this ride.",
    partially_refunded: "Part of this payment was refunded.",
    refunded: "This payment was refunded.",
    cancelled: "The ride was cancelled; the card authorization was released.",
  };
  return labels[normalized] || (normalized ? "Payment status is unavailable." : "Payment status is being checked.");
}

function canStartCheckout(booking) {
  const paymentStatus = String(booking?.paymentStatus || "").toLowerCase();
  const bookingStatus = bookingStatusCopy(booking?.status);
  return stripePaymentsOpen() &&
    isCustomerMode() &&
    booking?.paymentMethod === "card" &&
    ((bookingStatus === "requested" && ["authorization_pending", "authorization_failed", "authorization_expired"].includes(paymentStatus)) ||
      (bookingStatus === "accepted" && ["authorization_pending", "authorization_failed", "authorization_expired", "authorized", "capture_pending", "capture_failed"].includes(paymentStatus))) &&
    !checkoutConfirmationPending.has(booking?.id);
}

function checkoutButtonLabel(paymentStatus) {
  const normalized = String(paymentStatus || "unpaid").toLowerCase();
  if (["authorized", "capture_pending", "capture_failed"].includes(normalized)) return "Retry card charge";
  if (["authorization_failed", "authorization_expired"].includes(normalized)) return "Retry card authorization";
  if (normalized === "capture_failed") return "Retry card payment";
  return "Continue card authorization";
}

function setCheckoutButton(button, booking, { opening = false } = {}) {
  if (!button) return;
  button.hidden = !canStartCheckout(booking);
  button.textContent = opening
    ? "Opening secure card form…"
    : checkoutButtonLabel(booking?.paymentStatus);
  button.disabled = opening || !navigator.onLine || activeCheckoutBookingId === booking?.id;
}

function customerDispatchCopy(booking) {
  if (booking?.dispatchStatus === "cancelled_no_drivers") {
    return "No eligible listed driver could take this ride. Your request was cancelled. Please check other rideshare apps for another ride.";
  }
  if (typeof booking?.dispatchMessage === "string" && booking.dispatchMessage.trim()) return booking.dispatchMessage;
  if (booking?.dispatchStatus === "waiting") {
    return "Steadlane is checking the first preferred or eligible listed driver for this request.";
  }
  if (booking?.dispatchStatus === "fallback") {
    return "A driver declined or became unavailable. Steadlane is checking the next eligible listed driver.";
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
  const original = Math.round(ride.fareTotal * 100);
  const render = () => {
    const t = travelTime(ride);
    heading.textContent = ride.paymentStatus === "paid"
      ? "Charged so far " + money(original + t.paid) : "Quoted fare " + money(original);
    const timer = t.remaining > 300 ? "Estimated time left " + elapsedLabel(t.remaining - 300)
      : t.remaining > 0 ? "Free time left " + elapsedLabel(t.remaining)
      : "Extra time " + elapsedLabel(t.extra);
    line.textContent = t.done ? "Extra travel " + elapsedLabel(t.extra) + " · " + money(t.fee)
      : (t.paused ? "Paused for stop · " : "") + timer;
    if (t.done) {
      detail.textContent = ride.extraRefund ? "Extra payment refunded " + money(ride.extraRefund)
        : ride.extraPaidAt ? "Extra time paid separately"
        : ride.extraFailed && t.due ? "Payment failed. Pay " + money(t.due) + " to request new rides."
        : t.due ? "Balance due " + money(t.due) + " · Fare with extra time " + money(original + t.fee)
        : t.fee ? "Extra time payment unavailable · check original payment"
        : t.accrued ? "Under $0.50 · waived" : "No extra travel charge";
    } else {
      detail.textContent = "Additional " + money(t.accrued) + " · " +
        (t.accrued > 0 && t.accrued < 50 ? "Waived if under $0.50 at finish" :
        "Estimated fare with extra time " + money(original + t.fee)) +
        " · Five minutes free, then $0.30/min. Separate payment after the ride.";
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
    button.textContent = "Pay extra time " + money(state.due);
    const feedback = document.createElement("p");
    feedback.setAttribute("role", "status");
    button.addEventListener("click", async () => {
      if (activeStripePayment || button.disabled) return;
      button.disabled = true;
      try {
        const payment = await bookingApi.extraTimePayment(ride.id);
        await mountEmbeddedPayment({ payment, bookingId: ride.id, purpose: "travel", button, feedback, expectedAmountCents: state.due });
      } catch (error) {
        feedback.textContent = errorMessage(error, "Refresh the ride to check the balance.");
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
  const paymentMessage = paymentStatusCopy(booking?.paymentStatus, booking?.paymentMethod, booking?.status);
  const pendingCardAuthorization = status === "requested" && booking?.paymentMethod === "card" &&
    ["authorization_pending", "authorization_failed", "authorization_expired"].includes(String(booking?.paymentStatus || "").toLowerCase());
  text("#booking-requested-step-label", pendingCardAuthorization ? "Card authorization" : "Request sent");
  text("#booking-requested-heading", pendingCardAuthorization ? "Complete card authorization" : "Waiting for a driver");
  text("#booking-requested-description", pendingCardAuthorization
    ? `${paymentMessage} The driver will see the request after the hold is in place.`
    : "Your request is waiting for a driver to accept.");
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
      ? `A driver accepted this ride request. ${paymentMessage}`
      : status === "declined"
        ? "No driver accepted this ride request."
        : status === "cancelled"
          ? "This ride request was cancelled."
          : pendingCardAuthorization
            ? `Finish the card authorization before a driver can see the request. ${paymentMessage}`
            : `Your ride request is waiting for a driver. ${paymentMessage}`;
  if (dispatchCopy) bookingStatusMessage.textContent = `${bookingStatusMessage.textContent} ${dispatchCopy}`;
  const phone = booking.passengerPhone;
  const driverDetails = $("#booking-driver-details");
  if (driverDetails && status === "accepted") {
    driverDetails.textContent = phone
      ? `The driver can reach you at ${phone}.`
      : "Your ride is confirmed. Check your account email for follow-up.";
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
  if (payment?.mounted) payment.element.unmount();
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
      payment.feedback.textContent = "The card form closed. Check tip status before trying again.";
    }
  }
  if (payment?.button && payment.purpose === "travel" && !payment.confirmed) {
    payment.button.disabled = false;
    payment.feedback.textContent = "Payment form closed. You can review the extra balance here.";
  }
  if (payment?.button && payment.purpose === "tip") {
    payment.button.disabled = !navigator.onLine;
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
        : reject(new Error("Stripe’s secure card form could not be loaded."));
      script.onerror = () => reject(new Error("Stripe’s secure card form could not be loaded. Check the connection and try again."));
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

async function mountEmbeddedPayment({ payment, bookingId, purpose, button, feedback, tipId = null, expectedAmountCents = null }) {
  if (!validateCardPayment(payment, expectedAmountCents)) {
    throw new Error("The card authorization does not match this ride. No card form was opened.");
  }
  const Stripe = await loadStripeJs();
  const stripe = Stripe(payment.publishableKey);
  if (!stripe || typeof stripe.elements !== "function" || typeof stripe.confirmPayment !== "function") {
    throw new Error("Stripe’s secure card form is unavailable right now.");
  }
  const elements = stripe.elements({ clientSecret: payment.clientSecret });
  const element = elements.create("payment");
  const dialog = $("#payment-dialog");
  const amount = formatCurrency(payment.amountCents / 100, payment.currency.toUpperCase());
  text("#payment-submit", stripeTestMode ? "Confirm test payment" : `Authorize ${amount}`);
  text("#stripe-mode-label", stripeTestMode ? "Stripe test payment" : "Stripe card authorization");
  text("#payment-heading", purpose === "tip" ? "Send an optional tip" : "Authorize your card");
  text("#payment-amount", purpose === "tip" ? `${amount} · separate optional tip · test mode` : `${amount} · card hold${stripeTestMode ? " · test mode" : " · charged when accepted"}`);
  text("#payment-description", purpose === "tip"
    ? "This optional tip is separate from the ride fare. The full tip amount goes to your driver; the tip is processed only in Stripe test mode."
    : "Your card details go directly to Stripe. This creates a temporary authorization, not a charge. Steadlane does not receive your full card number.");
  if (purpose === "travel") {
    text("#payment-submit", "Pay " + amount);
    text("#stripe-mode-label", stripeTestMode ? "Test payment" : "Extra travel time");
    text("#payment-heading", "Pay for extra travel time");
    text("#payment-amount", amount);
    text("#payment-description", "This payment covers only the time beyond your estimate and five free minutes. Your original fare will not be charged again.");
  }
  hidden("#payment-status", false);
  text("#payment-status", "Loading Stripe’s secure card form…");
  hidden("#payment-error", true);
  const paymentContext = {
    stripe,
    elements,
    element,
    bookingId,
    purpose,
    tipId,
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
    feedback.textContent = purpose === "tip" ? "Secure tip form opened in test mode." : stripeTestMode ? "Secure card form opened in test mode." : "Secure card form opened.";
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
    (payment.purpose === "tip" && (!driverTipsEnabled || !isCustomerMode()))
  ) {
    hidden("#payment-error", false);
    text("#payment-error", "This payment is no longer available. Close the form and refresh your ride history.");
    return;
  }

  payment.submitting = true;
  $("#payment-submit").disabled = true;
  $("#payment-cancel").disabled = true;
  hidden("#payment-error", true);
  hidden("#payment-status", false);
  text("#payment-status", stripeTestMode ? "Confirming with Stripe in test mode…" : "Confirming with Stripe…");
  try {
    const result = await payment.stripe.confirmPayment({
      elements: payment.elements,
      confirmParams: { return_url: window.location.origin + window.location.pathname },
      redirect: "if_required",
    });
    if (activeStripePayment !== payment) return;
    if (result?.error) throw new Error(result.error.message || "Stripe could not confirm this payment.");
    const intent = result?.paymentIntent;
    if (
      !intent || intent.livemode !== !stripeTestMode || intent.id !== payment.paymentIntentId ||
      intent.currency !== "usd" || intent.amount !== payment.amountCents
    ) throw new Error("Stripe returned a payment that does not match this ride. Refresh before trying again.");

    let confirmationCopy = "";
    if (payment.purpose === "travel") {
      if (!["succeeded", "processing"].includes(intent.status)) throw new Error("Check your extra time payment before trying again.");
      confirmationCopy = "Extra time payment submitted. Refreshing your ride…";
    } else if (payment.purpose === "ride") {
      if (intent.status === "requires_capture") {
        confirmationCopy = "Card authorization confirmed. The card is on hold and has not been charged.";
        checkoutConfirmationPending.add(payment.bookingId);
      } else if (intent.status === "processing") {
        confirmationCopy = "Stripe is still processing the card authorization. Refresh ride history before trying again.";
        checkoutConfirmationPending.add(payment.bookingId);
      } else if (intent.status === "succeeded") {
        confirmationCopy = "Stripe reports this ride payment as complete. Refreshing the ride record now.";
        checkoutConfirmationPending.add(payment.bookingId);
      } else {
        throw new Error("Stripe returned status “" + String(intent.status || "unknown") + "”. Refresh ride history before trying again.");
      }
    } else {
      if (intent.status === "succeeded") {
        confirmationCopy = "Stripe confirmed your optional tip. Refreshing its status now.";
        tipStatusByBooking.set(payment.bookingId, {
          amountCents: payment.amountCents,
          status: "transfer_pending",
          createdAt: new Date().toISOString(),
        });
      } else if (intent.status === "processing") {
        confirmationCopy = "Stripe is still processing your optional tip. Refresh its status before trying again.";
        tipStatusByBooking.set(payment.bookingId, {
          amountCents: payment.amountCents,
          status: "pending",
          createdAt: new Date().toISOString(),
        });
      } else {
        throw new Error("Stripe returned status “" + String(intent.status || "unknown") + "”. Check the tip status before trying again.");
      }
    }
    payment.confirmed = true;
    if (payment.feedback) {
      payment.feedback.hidden = false;
      payment.feedback.textContent = confirmationCopy;
    }
    hidden("#payment-status", false);
    text("#payment-status", confirmationCopy);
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
    text("#payment-error", errorMessage(error, "The payment could not be confirmed. Check the ride status before trying again."));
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

  activeCheckoutBookingId = bookingId;
  setCheckoutButton(button, booking, { opening: true });
  hidden("#checkout-error", true);
  hidden("#pending-checkout-error", true);
  if (feedback) {
    feedback.hidden = false;
    feedback.textContent = "Opening the secure card form…";
  }
  bookingStatusMessage.textContent = "Opening the secure Stripe card form…";

  try {
    const result = await bookingApi.createBookingPaymentIntent({ bookingId });
    const expectedAmountCents = Math.round(Number(booking.fareTotal) * 100);
    await mountEmbeddedPayment({
      payment: result?.payment,
      bookingId,
      purpose: "ride",
      button,
      feedback,
      expectedAmountCents,
    });
  } catch (error) {
    const message = errorMessage(error, "We couldn’t open the secure card form. Please try again.");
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
    if (available === true) return "Available at the first pickup time. Each weekly ride is checked separately.";
    if (available === false) return "Unavailable at the first pickup time. Other weekly dates are checked separately.";
    return "Availability for the first pickup time is unconfirmed. Each weekly ride is checked separately.";
  }
  if (available === true) return "Available for this pickup time.";
  if (available === false) return "Unavailable for this pickup time.";
  return "Availability has not been confirmed for this pickup time.";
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
    details.textContent = [driver.hometown, vehicle].filter((part) => typeof part === "string" && part.trim()).join(" · ") || "Profile details available";
    const rating = document.createElement("small");
    rating.className = "customer-driver-option__rating";
    rating.textContent = driver.rating?.count > 0 && Number.isFinite(driver.rating.average)
      ? `${driver.rating.average.toFixed(1)} out of 5 · ${driver.rating.count} ${driver.rating.count === 1 ? "rating" : "ratings"}`
      : "No passenger ratings yet";
    copy.append(name, details, rating, availability);
    label.append(radio, copy);

    const actions = document.createElement("div");
    actions.className = "customer-driver-card__actions";
    const profileButton = document.createElement("button");
    profileButton.type = "button";
    profileButton.className = "button button--quiet";
    profileButton.dataset.driverProfile = driver.id;
    profileButton.textContent = "View profile";
    profileButton.setAttribute("aria-label", `View ${driver.displayName}’s driver profile`);

    const favoriteButton = document.createElement("button");
    favoriteButton.type = "button";
    favoriteButton.className = "button button--quiet";
    favoriteButton.dataset.driverFavorite = driver.isFavorite ? "remove" : "add";
    favoriteButton.dataset.driverId = driver.id;
    favoriteButton.textContent = driver.isFavorite ? "Remove favorite" : "Add favorite";
    favoriteButton.setAttribute("aria-label", `${driver.isFavorite ? "Remove" : "Add"} ${driver.displayName} ${driver.isFavorite ? "from" : "to"} favorites`);
    favoriteButton.disabled = isSavingCustomerFavorites || !navigator.onLine || (!driver.isFavorite && customerFavoriteIds.length >= 20);
    actions.append(profileButton, favoriteButton);
    item.append(label, actions);
    list.append(item);
  }

  options.hidden = customerDrivers.length === 0;
  hidden("#customer-drivers-empty", customerDrivers.length > 0);
  if (customerDrivers.length === 0) text("#customer-drivers-empty", currentTrip?.recurrence
    ? "No drivers have opted into the directory for the first pickup time."
    : "No drivers have opted into the directory for this pickup time.");

  customerFavoriteIds.forEach((driverId, index) => {
    const driver = customerDrivers.find((item) => item.id === driverId);
    const item = document.createElement("li");
    item.dataset.driverId = driverId;
    const copy = document.createElement("span");
    copy.className = "customer-favorite__copy";
    const name = document.createElement("span");
    name.textContent = driver?.displayName || "Profile not in current directory results";
    copy.append(name);
    if (!driver) {
      const note = document.createElement("small");
      note.textContent = "You can keep this favorite or remove it.";
      copy.append(note);
    }
    const actions = document.createElement("div");
    actions.className = "customer-favorite-actions";
    for (const [action, labelText, disabled] of [
      ["up", "Move up", index === 0],
      ["down", "Move down", index === customerFavoriteIds.length - 1],
      ["remove", "Remove", false],
    ]) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "button button--quiet";
      button.dataset.favoriteAction = action;
      button.dataset.driverId = driverId;
      button.textContent = labelText;
      button.setAttribute("aria-label", action === "remove"
        ? `Remove ${driver?.displayName || "this driver profile"} from favorites`
        : `${labelText} ${driver?.displayName || "this driver profile"} in favorites`);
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
    ? `${driver.rating.average.toFixed(1)} out of 5 from ${driver.rating.count} ${driver.rating.count === 1 ? "rating" : "ratings"}`
    : "No passenger ratings yet";
  text("#customer-driver-profile-rating", rating);
  const vehicle = [driver.vehicle?.color, driver.vehicle?.make, driver.vehicle?.model]
    .filter((part) => typeof part === "string" && part.trim())
    .join(" ");
  text("#customer-driver-profile-vehicle", vehicle || "Vehicle details not provided");
  text("#customer-driver-profile-hometown", driver.hometown || "Not provided");
  text("#customer-driver-profile-languages", Array.isArray(driver.languages) && driver.languages.length
    ? driver.languages.join(", ")
    : "Not provided");
  text("#customer-driver-profile-story", driver.drivingStory || "No driving story shared.");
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
    ? "Requested first for this ride"
    : driver.available === false ? "Unavailable for this pickup" : "Request this driver first";
  selectButton.setAttribute("aria-pressed", String(preferredDriverId === driver.id));
  favoriteButton.disabled = isSavingCustomerFavorites || !navigator.onLine ||
    (!driver.isFavorite && customerFavoriteIds.length >= 20);
  favoriteButton.textContent = driver.isFavorite ? "Remove from favorites" : "Add to favorites";
  text("#customer-driver-profile-selection-note", preferredDriverId === driver.id
    ? "This driver is selected to receive your request first. If they cannot accept, dispatch continues through your ordered favorites and other eligible drivers."
    : "A selected driver receives your request first. Dispatch continues through your ordered favorites and other eligible drivers if needed.");
  hidden("#customer-driver-profile-selection-note", false);
}

async function saveCustomerFavoriteIds(nextIds) {
  if (!bookingApi || !isCustomerMode() || isSavingCustomerFavorites) return;
  const sequence = sessionSequence;
  const userId = sessionUserId;
  isSavingCustomerFavorites = true;
  hidden("#customer-favorites-error", true);
  hidden("#customer-favorites-status", false);
  text("#customer-favorites-status", "Saving favorites…");
  renderCustomerDriverPreferences();
  try {
    const saved = await bookingApi.updateCustomerFavorites({ driverIds: nextIds });
    if (sequence !== sessionSequence || userId !== sessionUserId) return;
    customerFavoriteIds = saved.driverIds;
    updateCustomerDriverFavoriteMetadata();
    renderCustomerDriverPreferences();
    text("#customer-favorites-status", "Favorites saved.");
  } catch (error) {
    if (sequence !== sessionSequence || userId !== sessionUserId) return;
    hidden("#customer-favorites-error", false);
    text("#customer-favorites-error", errorMessage(error, "We couldn’t save your favorites. Try again."));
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
      text("#customer-favorites-error", "You can save up to 20 favorite drivers.");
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
    ? "A selected driver is first, followed by your favorites in order, then other eligible drivers. Availability is checked for each pickup."
    : "Choose a driver to receive your request first. If they cannot accept, dispatch tries your favorites in order, then other eligible drivers. Selection is not a guarantee.");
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
    text("#customer-drivers-error", errorMessage(error, "Driver preferences are unavailable. You can still request this ride without a preference."));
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
      setFormError(rideFormError, "Switch to Customer mode before requesting a ride.");
      return;
    }
    showAuthView("Sign in to request this ride.");
    showAuthTab("login");
    return;
  }
  if (rideAlertsSupported() && Notification.permission !== "granted") {
    syncRequiredNotificationsGate();
    const accepted = await requestRequiredNotifications();
    if (!accepted) {
      setFormError(rideFormError, "Enable notifications to request a ride and receive pickup fee approvals and driver updates.");
      $("#notifications-required-button")?.focus();
      return;
    }
  }
  if (!currentQuote || !isValidQuote(currentQuote) || new Date(currentQuote.expiresAt).getTime() <= Date.now()) {
    setQuoteExpired();
    return;
  }
  if (!currentQuote.id || !quoteAllowsBooking(currentQuote) || !Number.isFinite(currentQuote.fare?.total) || hasUnpricedStops(currentQuote)) {
    setFormError(rideFormError, "Get an authenticated, fully priced estimate before requesting this ride.");
    return;
  }
  if (!bookingRequestsEnabled || !stripePaymentsOpen()) {
    setFormError(rideFormError, "Ride requests and card payments are closed while launch checks are incomplete.");
    return;
  }
  const paymentMethod = updatePaymentMethodCopy();
  if (paymentMethod !== "card" || $("#repeat-weekly-toggle").checked) {
    setFormError(rideFormError, "Only single rides with in-app card authorization are supported.");
    paymentMethodSelect.focus();
    return;
  }
  if (preferredDriverId) {
    const selectedDriver = customerDrivers.find((driver) => driver.id === preferredDriverId);
    if (!selectedDriver || selectedDriver.available === false) {
      setFormError(rideFormError, "Refresh the driver list or clear the preferred driver before requesting this ride.");
      $("#customer-driver-options input[name='requestedDriverId']:not(:disabled)")?.focus();
      return;
    }
  }
  if (!navigator.onLine || isRequestingBooking) return;

  isRequestingBooking = true;
  requestRideButton.disabled = true;
  requestRideButton.textContent = paymentMethod === "card" ? "Preparing card authorization…" : "Sending request…";
  bookingStatusMessage.textContent = "Sending your ride request…";
  bookingIdempotencyKey ||= createIdempotencyKey();

  try {
    const result = await bookingApi.createBooking({
      quoteId: currentQuote.id,
      idempotencyKey: bookingIdempotencyKey,
      paymentMethod,
      requestedDriverId: preferredDriverId,
    });
    const booking = result?.booking ?? result;
    if (!booking?.id) throw new Error("The ride request could not be confirmed. Please try again.");
    bookingIdempotencyKey = null;
    renderBookingStatus(booking, { focus: true });
    await loadHistory({ quiet: true });
    if (paymentMethod === "card") {
      await startCheckout({ bookingId: booking.id, button: payForPendingRideButton, feedback: $("#pending-checkout-feedback") });
    }
  } catch (error) {
    bookingStatusMessage.textContent = errorMessage(error, "We couldn’t send your request. Please try again.");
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
  if (!window.confirm(`Save ${count} pickup(s) at ${plan.pickupTime} Eastern for ${formatCurrency(currentQuote.fare.total)} each? Authorize each ride separately in ride history.`)) return;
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
      text("#recurring-booking-message", `${bookings.length} pickup(s) saved. Open ride history to authorize each ride before a driver can accept it.`);
      bookingStatus.focus();
    }
    await loadHistory({ quiet: true });
  } catch (error) {
    if (currentQuote === quote) setFormError(rideFormError, errorMessage(error, "Check ride history before retrying."));
  } finally {
    isRequestingBooking = false;
    if (currentQuote) updateQuoteActions(currentQuote);
  }
}

function cancellationTerms(booking, driver = false) {
  if (booking?.paymentStatus !== "paid") return null;
  const status = booking.status === "accepted" ? "assigned" : booking.status;
  if (!["assigned", "driver_en_route", "arrived", "in_progress"].includes(status)) return null;
  if (!Number.isFinite(booking.fareTotal) || booking.fareTotal <= 0) return null;
  const cents = Math.round(100 * booking.fareTotal);
  const feeCents = driver || status === "assigned" ? 0 : status === "driver_en_route" ? Math.floor(cents / 2) : cents;
  const refundCents = cents - feeCents;
  const fee = formatCurrency(feeCents / 100, "USD");
  const refund = formatCurrency(refundCents / 100, "USD");
  const message = driver ? `Cancel this ride and refund the passenger ${refund}?`
    : feeCents === 0
      ? booking.driverOnOtherRideAt
        ? `Your driver is currently finishing another ride. Cancel for free? Your refund will be ${refund}.`
        : `Cancel for free? Your refund will be ${refund}.`
      : refundCents > 0
        ? `Your driver has left for pickup. Cancel for a 50% fee of ${fee}? Your refund will be ${refund}.`
        : `Your driver has already arrived. Cancelling now charges the full fare (${fee}) with no refund. Cancel anyway?`;
  return { message, expectedStatus: status, feeCents, refundCents };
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
    output.textContent = terms.refundCents > 0
      ? "Ride cancelled. Refund requested. Your bank may take time to post it."
      : "Ride cancelled. Full fare charged because the driver had already arrived.";
  } catch (error) {
    output.textContent = errorMessage(error, "Review the latest ride status before trying again.");
    button.disabled = false;
  }
}

async function cancelRide() {
  if (currentBooking && cancellationTerms(currentBooking)) return cancelAcceptedRide(currentBooking, false, cancelRideButton);
  if (!currentBooking?.id || isCancellingBooking || !navigator.onLine) return;
  isCancellingBooking = true;
  cancelRideButton.disabled = true;
  bookingStatusMessage.textContent = "Cancelling the ride request…";
  try {
    const result = await bookingApi.cancelBooking({ bookingId: currentBooking.id });
    const booking = result?.booking ?? result;
    renderBookingStatus(booking, { focus: true });
    await loadHistory({ quiet: true });
  } catch (error) {
    bookingStatusMessage.textContent = errorMessage(error, "We couldn’t cancel this request. Refresh its status and try again.");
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
  if (normalized === "assigned" && driverOnOtherRideAt) return "Driver finishing another ride";
  const labels = {
    pending: "Waiting for a driver",
    accepted: "Accepted",
    assigned: "Driver assigned",
    driver_en_route: "Driver on the way",
    arrived: "Driver has arrived",
    in_progress: "Ride in progress",
    completed: "Ride completed",
    declined: "Not accepted",
    cancelled: "Cancelled",
  };
  return labels[normalized] || "Request status unavailable";
}

function historyPaymentCopy(booking) {
  const method = booking?.paymentMethod;
  const status = String(booking?.paymentStatus || "").toLowerCase();
  if (!method) return "Payment method unavailable";
  if (method === "card" && !stripePaymentsEnabled) return "Card authorization is not set up in this preview";
  return `${paymentMethodLabels[method] || "Payment"} · ${paymentStatusCopy(status, method, booking?.status)}`;
}

function lifecycleStatusLabel(status, driverOnOtherRideAt = null) {
  const normalized = String(status || "").toLowerCase();
  if (normalized === "assigned" && driverOnOtherRideAt) return "Driver is finishing another ride";
  const labels = {
    pending: "Waiting for a driver",
    assigned: "Driver assigned",
    accepted: "Driver assigned",
    driver_en_route: "Driver is on the way",
    arrived: "Driver has arrived",
    in_progress: "Ride in progress",
    completed: "Ride completed",
    cancelled: "Ride cancelled",
    declined: "No driver accepted this ride",
  };
  return labels[normalized] || "Ride status unavailable";
}

function isActiveRide(booking) {
  return activeRideStatuses.has(String(booking?.status || "").toLowerCase());
}

function formatTrackingDistance(value) {
  if (!Number.isFinite(value) || value < 0) return "Waiting for the driver’s first location.";
  const miles = value / 1609.344;
  return miles < 0.1 ? "Less than 0.1 mi" : `${miles.toFixed(1)} mi`;
}

function formatTrackingEta(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "Waiting for an updated arrival estimate.";
  if (seconds < 30) return "Arriving now";
  const minutes = Math.max(1, Math.ceil(seconds / 60));
  const arrival = new Date(Date.now() + seconds * 1000);
  const clock = new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
  }).format(arrival);
  return `About ${minutes} min · around ${clock}`;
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
    pending: "Ride request sent",
    assigned: "Driver assigned",
    accepted: "Driver assigned",
    driver_en_route: "Driver is on the way",
    arrived: "Driver arrived",
    in_progress: "Ride started",
    completed: "Ride completed",
    cancelled: "Ride cancelled",
    declined: "Ride was not accepted",
  };
  const typeTitles = {
    ride_requested: "Ride request sent",
    driver_assigned: "Driver assigned",
    status_changed: "Ride status updated",
    dispatch_updated: "Dispatch update",
    support_created: "Support request received",
  };
  for (const item of activity) {
    if (!item || typeof item !== "object") continue;
    const status = String(item.status || "").toLowerCase();
    const type = String(item.type || "").toLowerCase();
    const fragment = template.content.cloneNode(true);
    const row = fragment.querySelector("li");
    row.dataset.bookingId = bookingId;
    fragment.querySelector("[data-ride-activity-title]").textContent =
      typeTitles[type] || titles[status] || "Ride update";
    fragment.querySelector("[data-ride-activity-description]").textContent =
      type === "dispatch_updated" && typeof item.message === "string"
        ? item.message
        : status ? lifecycleStatusLabel(status) : "Your ride activity was updated.";
    const time = fragment.querySelector("[data-ride-activity-time]");
    const date = new Date(item.createdAt);
    time.dateTime = Number.isFinite(date.getTime()) ? date.toISOString() : "";
    time.textContent = Number.isFinite(date.getTime())
      ? new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date)
      : "Time unavailable";
    list.append(fragment);
  }
  const hasActivity = list.childElementCount > 0;
  list.hidden = !hasActivity;
  hidden("#ride-activity-empty", hasActivity);
  if (!hasActivity) text("#ride-activity-empty", "No ride updates yet.");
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
    mapStatus.textContent = "Map unavailable. Ride status and estimated arrival are still shown above.";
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
      mapStatus.textContent = "A route map is not available for this ride. Status and estimated arrival remain available.";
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
      mapStatus.textContent = "The route is shown. Waiting for the driver’s first location update.";
      mapStatus.hidden = false;
    }
  } catch {
    trackingRouteMap.clearRoute();
    mapStatus.textContent = "Map unavailable. Ride status and estimated arrival are still shown above.";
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
    ? new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(recordedDate)
    : "No driver location yet";
  text("#ride-tracking-status", lifecycleStatusLabel(status, booking.driverOnOtherRideAt));
  displayTravelTime($("#tracking-meter"), booking);
  renderTrackingPickupFee(booking);
  maybeNotifyPickupFee(booking);
  text("#ride-tracking-route", `${booking.pickupLabel || "Pickup"} → ${booking.destinationLabel || "Destination"}`);
  const pickupTime = $("#ride-tracking-pickup-time");
  const pickupDate = new Date(tracking?.pickupAt || booking.pickupAt || "");
  pickupTime.dateTime = Number.isFinite(pickupDate.getTime()) ? pickupDate.toISOString() : "";
  pickupTime.textContent = Number.isFinite(pickupDate.getTime()) ? formatPickupTime(pickupDate) : "Pickup time unavailable";
  text("#ride-tracking-distance", formatTrackingDistance(tracking?.distanceMeters));
  text("#ride-tracking-eta", formatTrackingEta(tracking?.etaSeconds));
  text("#ride-tracking-driver", tracking?.driverName || (booking.driverId ? "Assigned driver" : "Not assigned"));
  $("#ride-tracking-content").dataset.bookingId = booking.id;
  $("#ride-tracking-content").hidden = false;
  const routeLabel = $("#ride-tracking-selected-route");
  routeLabel.textContent = `${booking.pickupLabel || "Pickup"} → ${booking.destinationLabel || "Destination"}`;
  renderTrackingMap(booking, tracking);
  renderRideActivity(tracking?.activity, booking.id);
  const stale = hasRecordedDate && Date.now() - recordedDate.getTime() > 90_000;
  hidden("#ride-tracking-stale", !stale);
  if (stale) {
    const staleTime = $("#ride-tracking-last-updated");
    staleTime.dateTime = recordedDate.toISOString();
    staleTime.textContent = updated.textContent;
  }
}

function syncActiveRideSelection(bookings) {
  const activeBookings = bookings.filter(isActiveRide);
  const select = $("#ride-tracking-booking");
  const selector = $("#ride-tracking-ride-selector");
  const selectedRoute = $("#ride-tracking-selected-route");
  if (select) {
    const previousSelection = selectedTrackingBookingId;
    select.replaceChildren(new Option("Choose an active ride", ""));
    for (const booking of activeBookings) {
      const label = `${booking.pickupLabel || "Pickup"} → ${booking.destinationLabel || "Destination"}`;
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
    return;
  }
  const booking = activeBookings.find((item) => item.id === selectedTrackingBookingId);
  if (booking && selectedRoute && activeBookings.length === 1) {
    selectedRoute.textContent = `${booking.pickupLabel || "Pickup"} → ${booking.destinationLabel || "Destination"}`;
    selectedRoute.hidden = false;
  }
  if (driverTrackingEnabled && booking && !passengerView.hidden && !$("#passenger-history-panel").hidden) {
    void loadSelectedRideTracking();
  } else if (!driverTrackingEnabled) {
    setTrackingState("disabled", "Live ride tracking is disabled until its launch gates pass.");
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
    button.textContent = "Ride alerts blocked";
    button.disabled = true;
    statusEl.textContent = "Allow notifications in your browser settings to get on-the-way and arrival alerts.";
    statusEl.hidden = false;
  } else if (enabled) {
    button.textContent = "Ride alerts on";
    button.disabled = false;
    statusEl.textContent = "You’ll be notified when your driver is on the way and when they arrive.";
    statusEl.hidden = false;
  } else {
    button.textContent = "Turn on ride alerts";
    button.disabled = false;
    statusEl.hidden = true;
  }
}

async function toggleRideAlerts() {
  if (!rideAlertsSupported()) return;
  if (areRideAlertsEnabled()) {
    setRideAlertsPreference(false);
    syncRideAlertsControl();
    return;
  }
  if (Notification.permission === "denied") {
    syncRideAlertsControl();
    return;
  }
  const permission = Notification.permission === "granted"
    ? "granted"
    : await Notification.requestPermission();
  setRideAlertsPreference(permission === "granted");
  syncRideAlertsControl();
}

function maybeNotifyRideStatus(bookingId, tracking) {
  const status = String(tracking?.status || "").toLowerCase();
  if (!bookingId || !["driver_en_route", "arrived"].includes(status)) return;
  const previous = rideAlertStatusByBooking.get(bookingId);
  rideAlertStatusByBooking.set(bookingId, status);
  if (previous === status || !areRideAlertsEnabled()) return;

  const title = status === "arrived" ? "Your driver has arrived" : "Your driver is on the way";
  const etaMinutes = Number.isFinite(tracking?.etaSeconds) && tracking.etaSeconds > 0
    ? Math.ceil(tracking.etaSeconds / 60)
    : null;
  const body = status === "arrived"
    ? "Meet your driver at the pickup point."
    : etaMinutes
      ? `About ${etaMinutes} min to pickup.`
      : "Open Steadlane for the live map.";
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

function sendRideNotification(title, body, tag) {
  const options = {
    body,
    tag,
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
  const banner = $("#notifications-required-banner");
  const button = $("#notifications-required-button");
  const statusEl = $("#notifications-required-status");
  if (!banner || !button || !statusEl) return;
  if (!signedInRole) {
    // Guests cannot receive ride updates, so do not ask them for notification access.
    banner.hidden = true;
    button.hidden = false;
    button.disabled = false;
    button.textContent = "Enable notifications";
    statusEl.hidden = true;
    statusEl.textContent = "";
    return;
  }
  if (isIosNonStandalone()) {
    banner.hidden = false;
    button.hidden = true;
    statusEl.textContent = "On iPhone, tap Share → Add to Home Screen, then open Steadlane from your Home Screen to enable ride notifications.";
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
    button.textContent = "Notifications blocked";
    button.disabled = true;
    statusEl.textContent = "Allow notifications in your browser settings and reload the page to continue.";
    statusEl.hidden = false;
  } else {
    button.textContent = "Enable notifications";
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
    copy.textContent = `Pickup distance fee: ${feeLabel} (${milesLabel} mi at ${rateLabel}/mi).`;
    button.hidden = true;
  } else if (approved) {
    copy.textContent = `Pickup distance fee approved: ${feeLabel} (${milesLabel} mi at ${rateLabel}/mi), added if the ride is completed.`;
    button.hidden = true;
  } else {
    copy.textContent = `Approve the ${feeLabel} pickup distance fee (${milesLabel} mi at ${rateLabel}/mi) before your ride begins. It is only added if the ride is completed.`;
    button.hidden = !["assigned", "driver_en_route", "arrived"].includes(status);
    button.disabled = !navigator.onLine;
    button.dataset.bookingId = booking.id;
    button.textContent = `Approve pickup fee (${feeLabel})`;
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
    "Pickup distance fee approval needed",
    `Approve the ${feeLabel} (${miles.toFixed(2)} mi at ${rateLabel}/mi) pickup distance fee before your ride starts.`,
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
    text("#ride-tracking-pickup-fee-copy", errorMessage(error, "Could not approve the pickup fee. Refresh and try again."));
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
    if (!tracking || tracking.bookingId !== bookingId) throw new Error("The ride status response did not match the selected ride.");
    cachedTrackingByBooking.set(bookingId, { tracking, fetchedAt: Date.now() });
    setTrackingState("");
    renderRideTracking(tracking, booking);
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
        ? new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(date)
        : "a previous update";
    } else {
      setTrackingState("error", errorMessage(error, "We couldn’t load your ride status. Try again."));
      hidden("#ride-activity-loading", true);
      hidden("#ride-activity-empty", true);
      hidden("#ride-activity-error", false);
      text("#ride-activity-error", errorMessage(error, "We couldn’t load ride activity. Try again."));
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
  select.replaceChildren(new Option("All account messages", ""));
  for (const booking of bookings) {
    const date = new Date(booking.pickupAt || "");
    const time = Number.isFinite(date.getTime()) ? formatPickupTime(date) : "Time unavailable";
    select.add(new Option(`${booking.pickupLabel || "Pickup"} → ${booking.destinationLabel || "Destination"} · ${time}`, booking.id));
  }
  select.value = bookings.some((booking) => booking.id === previous) ? previous : "";
}

function supportStatusLabel(status) {
  const labels = {
    new: "Received",
    in_review: "Under review",
    resolved: "Resolved",
  };
  return labels[String(status || "").toLowerCase()] || "Status unavailable";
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
    const label = { safety: "Safety", ride: "Ride", payment: "Payment", account: "Account", other: "Other" }[category] || "Support";
    const message = typeof ticket.message === "string" ? ticket.message.trim() : "";
    fragment.querySelector("[data-support-history-subject]").textContent = message
      ? `${label}: ${message.slice(0, 160)}${message.length > 160 ? "…" : ""}`
      : `${label} support request`;
    fragment.querySelector("[data-support-history-status]").textContent = supportStatusLabel(ticket.status);
    const time = fragment.querySelector("[data-support-history-time]");
    const date = new Date(ticket.createdAt);
    time.dateTime = Number.isFinite(date.getTime()) ? date.toISOString() : "";
    time.textContent = Number.isFinite(date.getTime())
      ? new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date)
      : "Time unavailable";
    list.append(fragment);
  }
  const hasTickets = list.childElementCount > 0;
  list.hidden = !hasTickets;
  hidden("#support-history-empty", hasTickets);
  if (!hasTickets) text("#support-history-empty", "No support messages for this selection.");
  hidden("#support-history-selection-prompt", false);
  text("#support-history-selection-prompt", bookingId
    ? "Support messages for this ride."
    : "Support messages for your account and all rides.");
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
    hidden("#support-disabled", false);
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
      time.textContent = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(date);
      hidden("#support-history-error", true);
    } else {
      $("#support-history-list").replaceChildren();
      hidden("#support-history-list", true);
      hidden("#support-history-empty", true);
      hidden("#support-history-stale", true);
      hidden("#support-history-error", false);
      text("#support-history-error", !navigator.onLine
        ? "Connect to the internet to load support activity."
        : "Support activity is not configured yet.");
    }
    hidden("#support-history-selection-prompt", false);
    text("#support-history-selection-prompt", bookingId
      ? "Support messages for this ride."
      : "Support messages for your account and all rides.");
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
    time.textContent = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(date);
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
    if (!tickets) throw new Error("The service returned an invalid support history.");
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
      time.textContent = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(date);
    } else {
      hidden("#support-history-error", false);
      text("#support-history-error", errorMessage(error, "We couldn’t load support activity. Try again."));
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
    messageInput.setCustomValidity("Enter a support message.");
    form.reportValidity();
    return;
  }
  messageInput.setCustomValidity("");
  if (!form.reportValidity()) return;
  const routedMessage = category === "safety" ? `Safety concern: ${message}` : message;
  if (routedMessage.length > 2000) {
    setFormError($("#support-submit-error"), "Keep your message to 2,000 characters or fewer, including the safety label.");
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
      throw new Error(assistantError || "The support message was not confirmed.");
    }
    const selectedRide = $("#support-ride").value;
    form.reset();
    $("#support-ride").value = selectedRide;
    cachedSupportBySelection.delete(selectedRide || "account");
    hidden("#support-submit-status", false);
    text("#support-submit-status", supportAlertStatusMessage(result.alertDeliveryStatus));
    await loadSupportHistory({ quiet: true });
  } catch (error) {
    setFormError($("#support-submit-error"), errorMessage(error, "We couldn’t send your support request. Try again."));
  } finally {
    hidden("#support-submit-loading", true);
    isSubmittingSupport = false;
    button.disabled = !navigator.onLine || !supportTicketsEnabled;
  }
}

function supportAssistantOpen() {
  return supportTicketsEnabled && supportAssistantEnabled && isCustomerMode();
}

function setSupportAssistantGateState() {
  const open = supportAssistantOpen();
  hidden("#support-assistant-disabled", open);
  hidden("#support-assistant-form", !open || supportConversationStatus === "resolved");
  hidden("#support-assistant-new", !open || supportConversationStatus !== "resolved");
  const legacySupportSection = document.querySelector(".support-form-section");
  if (legacySupportSection) legacySupportSection.hidden = !open;
  const message = $("#support-assistant-message").value.trim();
  const canRetryAlert = pendingSupportAssistantMessage?.message === message &&
    ["pending", "not_configured", "failed", "unknown"].includes(pendingSupportAssistantDeliveryStatus);
  $("#support-assistant-send").textContent = canRetryAlert ? "Retry owner alert" : "Send message";
  $("#support-assistant-send").disabled = !open || !navigator.onLine || isSubmittingAssistantMessage;
}

function supportAlertStatusMessage(status) {
  const messages = {
    accepted: "Your message was saved. Resend accepted the owner alert email for sending; delivery is not confirmed.",
    already_accepted: "Your message was saved. Resend had already accepted the owner alert email for sending; delivery is not confirmed.",
    pending: "Your message was saved. Its owner alert is queued for sending; email acceptance is not confirmed yet. Retry the same message to check again.",
    not_configured: "Your message was saved, but owner alert email is not configured. You can retry the same message later; do not assume the owner has seen it.",
    failed: "Your message was saved, but email acceptance could not be confirmed. Retry the same message; do not assume the owner has seen it.",
    unknown: "Your message was saved, but email acceptance could not be confirmed. Retry the same message; do not assume the owner has seen it.",
    not_required: "Your message was saved. No owner alert was needed for this reply.",
  };
  return messages[status] || "Your message was saved, but owner email acceptance could not be confirmed.";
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
    sender.textContent = message.sender === "user" ? "You" : message.sender === "owner" ? "Steadlane owner" : "Steadlane";
    const content = document.createElement("p");
    content.textContent = message.message;
    item.append(sender, content);
    if (typeof message.createdAt === "string" && Number.isFinite(Date.parse(message.createdAt))) {
      const time = document.createElement("time");
      time.dateTime = new Date(message.createdAt).toISOString();
      time.textContent = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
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
      text("#support-assistant-error", "Connect to the internet to load your support conversation.");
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
      throw new Error("The support conversation returned incomplete details.");
    }
    supportConversationStatus = ["open", "escalated", "resolved"].includes(conversation.status)
      ? conversation.status
      : "open";
    supportConversationMessages = conversation.messages;
    renderSupportAssistantMessages();
    const requiresHumanReview = conversation.escalated === true || supportConversationStatus === "escalated";
    hidden("#support-assistant-escalation", !requiresHumanReview);
    if (requiresHumanReview) {
      text("#support-assistant-escalation", "This conversation is waiting for human review. Email acceptance is not shown in this history.");
    }
    setSupportAssistantGateState();
  } catch (error) {
    if (sequence !== supportConversationRequestSequence) return;
    hidden("#support-assistant-error", false);
    text("#support-assistant-error", errorMessage(error, "We couldn’t load your support conversation. Try again."));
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
      input.setCustomValidity("Enter a support message.");
      form.reportValidity();
    }
    return;
  }
  input.setCustomValidity("");
  isSubmittingAssistantMessage = true;
  setSupportAssistantGateState();
  hidden("#support-assistant-submit-error", true);
  hidden("#support-assistant-submit-status", false);
  text("#support-assistant-submit-status", "Sending your private support message…");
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
      throw new Error("The support message was not confirmed. Try again.");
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
      text("#support-assistant-escalation", "This may involve immediate danger. Call 911 now. Support messages are not an emergency service.");
    } else {
      hidden("#support-assistant-escalation", result.escalated !== true);
      if (result.escalated === true) {
        text("#support-assistant-escalation", "This conversation is waiting for human review. Check the message status below for owner email acceptance.");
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
    text("#support-assistant-submit-error", errorMessage(error, "We couldn’t send your message. Try again."));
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
  return status === "resolved" ? "Resolved" : status === "escalated" ? "Escalated" : "Open";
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
    sender.textContent = message.sender === "user" ? "Rider" : message.sender === "owner" ? "Steadlane owner" : "Steadlane";
    const content = document.createElement("p");
    content.textContent = message.message;
    item.append(sender, content);
    const date = new Date(message.createdAt || "");
    if (Number.isFinite(date.getTime())) {
      const time = document.createElement("time");
      time.dateTime = date.toISOString();
      time.textContent = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(date);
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
    fragment.querySelector("[data-owner-support-name]").textContent = conversation.user?.fullName || "Rider";
    fragment.querySelector("[data-owner-support-email]").textContent = conversation.user?.email || "Email unavailable";
    fragment.querySelector("[data-owner-support-state]").textContent =
      conversation.status === "escalated" ? "Escalated for owner review" : "Open";
    const updated = new Date(conversation.lastActivityAt || conversation.updatedAt || conversation.createdAt);
    const time = fragment.querySelector("[data-owner-support-updated]");
    time.textContent = "Last message " + (Number.isFinite(updated.getTime())
      ? new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(updated)
      : "time unavailable");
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
      ? "Connect to the internet to load support conversations."
      : "The support service is unavailable. Try again later.");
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
    if (!conversations) throw new Error("The support queue returned an invalid response.");
    ownerSupportNextCursor = result.nextCursor || null;
    const unresolved = conversations.filter((conversation) => conversation.status !== "resolved");
    ownerSupportConversations = append ? [...ownerSupportConversations, ...unresolved] : unresolved;
    renderOwnerSupportQueue(unresolved, { append });
    hidden("#owner-support-empty", ownerSupportConversations.length > 0);
    hidden("#owner-support-load-more", !ownerSupportNextCursor);
  } catch (error) {
    if (sequence !== ownerSupportRequestSequence) return;
    hidden("#owner-support-error", false);
    text("#owner-support-error", errorMessage(error, "We couldn’t load the support queue. Try again."));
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
      ? "Connect to the internet to load this support conversation."
      : "The support service is unavailable. Try again later.");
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
      throw new Error("The support conversation returned incomplete details.");
    }
    const user = conversation.user || {};
    text("#owner-support-dialog-user", [user.fullName, user.email].filter(Boolean).join(" · ") || "Rider details unavailable");
    renderOwnerSupportMessages(conversation.messages);
    hidden("#owner-support-dialog-error", true);
    hidden("#owner-support-dialog-retry", true);
    const resolved = conversation.status === "resolved";
    $("#owner-support-reply-form").hidden = resolved;
    $("#owner-support-resolve").hidden = resolved;
    if (resolved) {
      hidden("#owner-support-dialog-status", false);
      text("#owner-support-dialog-status", "This conversation is resolved.");
    }
  } catch (error) {
    if (sequence !== ownerSupportConversationSequence || activeOwnerSupportConversationId !== conversationId) return;
    hidden("#owner-support-dialog-error", false);
    text("#owner-support-dialog-error", errorMessage(error, "We couldn’t load this support conversation."));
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
  text("#owner-support-reply-status", "Sending reply…");
  try {
    await bookingApi.replyAdminSupportConversation({ conversationId, message });
    form.reset();
    await loadOwnerSupportConversation(conversationId);
    hidden("#owner-support-reply-status", false);
    text("#owner-support-reply-status", "Reply sent.");
    ownerSupportNextCursor = null;
    await loadOwnerSupportQueue();
  } catch (error) {
    hidden("#owner-support-reply-error", false);
    text("#owner-support-reply-error", errorMessage(error, "We couldn’t send the reply. Try again."));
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
    text("#owner-support-dialog-status", "Conversation resolved.");
    $("#owner-support-reply-form").hidden = true;
    $("#owner-support-resolve").hidden = true;
    ownerSupportConversations = ownerSupportConversations.filter((item) => item.id !== conversationId);
    ownerSupportNextCursor = null;
    await loadOwnerSupportQueue();
  } catch (error) {
    hidden("#owner-support-dialog-error", false);
    text("#owner-support-dialog-error", errorMessage(error, "We couldn’t resolve the conversation."));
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
    fragment.querySelector("[data-driver-feedback-rating]").textContent = item.stars + " out of 5 stars";
    fragment.querySelector("[data-driver-feedback-comment]").textContent = item.comment || "No written comment.";
    const time = fragment.querySelector("[data-driver-feedback-time]");
    const date = new Date(item.createdAt);
    time.dateTime = date.toISOString();
    time.textContent = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" }).format(date);
    list.append(fragment);
    existing.add(item.bookingId);
  }
  const hasItems = list.childElementCount > 0;
  list.hidden = !hasItems;
  hidden("#driver-feedback-empty", hasItems);
  hidden("#driver-feedback-load-more", !driverFeedbackCursor);
  text("#driver-feedback-summary", hasItems
    ? "Passenger comments are private to you. Ratings also contribute to the public driver average."
    : "Passenger comments are private to you. Ratings also contribute to the public driver average.");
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
    if (!Array.isArray(result?.feedback)) throw new Error("The feedback service returned an invalid list.");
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
    text("#driver-feedback-error", errorMessage(error, "We couldn’t load passenger feedback. Try again."));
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
    method_required: "Payment method needed",
    paid: "Stripe payment confirmed",
    received: "Legacy off-app payment recorded",
    due_on_arrival: "Legacy payment state needs review",
    authorization_pending: "Card authorization pending",
    authorized: "Card hold; not charged",
    capture_pending: "Card charge processing",
    capture_failed: "Card charge failed",
    authorization_failed: "Card authorization failed",
    authorization_expired: "Card authorization expired",
    reconciliation_required: "Payment needs review",
    cancelled: "Payment cancelled",
    partially_refunded: "Partially refunded",
    refunded: "Refunded",
  };
  return labels[String(status || "").toLowerCase()] || "Payment status unavailable";
}

function renderDriverEarnings(result, fetchedAt = Date.now()) {
  const summary = result?.summary;
  const rows = result?.activity;
  if (
    !summary || !Array.isArray(rows) ||
    summary.provisional !== true ||
    !Number.isSafeInteger(summary.grossCompletedFareCents) || summary.grossCompletedFareCents < 0 ||
    !Number.isSafeInteger(summary.completedRideCount) || summary.completedRideCount < 0
  ) throw new Error("The earnings response is incomplete.");
  const currency = /^[A-Z]{3}$/.test(summary.currency) ? summary.currency : "USD";
  text("#driver-earnings-description", summary.description || "Amounts are provisional gross fares, not take-home pay or a payout.");
  text("#driver-earnings-gross", formatCurrency(summary.grossCompletedFareCents / 100, currency));
  text("#driver-earnings-period", "All completed rides");
  text("#driver-earnings-completed-ride-count", String(summary.completedRideCount));
  hidden("#driver-earnings-summary", false);
  const list = $("#driver-earnings-activity-list");
  const template = $("#driver-earnings-activity-item-template");
  list.replaceChildren();
  for (const row of rows) {
    if (
      !row || row.provisional !== true || typeof row.bookingId !== "string" ||
      !Number.isSafeInteger(row.grossFareCents) || row.grossFareCents < 0
    ) continue;
    const fragment = template.content.cloneNode(true);
    fragment.querySelector("li").dataset.bookingId = row.bookingId;
    fragment.querySelector("[data-driver-earnings-route]").textContent = `${row.pickupLabel || "Pickup"} → ${row.destinationLabel || "Destination"}`;
    const time = fragment.querySelector("[data-driver-earnings-time]");
    const date = new Date(row.completedAt);
    time.dateTime = Number.isFinite(date.getTime()) ? date.toISOString() : "";
    time.textContent = Number.isFinite(date.getTime()) ? formatPickupTime(date) : "Completion time unavailable";
    const rowCurrency = /^[A-Z]{3}$/.test(row.currency) ? row.currency : currency;
    fragment.querySelector("[data-driver-earnings-gross]").textContent = formatCurrency(row.grossFareCents / 100, rowCurrency);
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
      ? "Completed fare total is available, but ride details were not returned."
      : "No completed rides in this period.");
  }
  const updated = $("#driver-earnings-last-updated");
  const date = new Date(fetchedAt);
  updated.dateTime = Number.isFinite(date.getTime()) ? date.toISOString() : "";
  updated.textContent = Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(date)
    : "Time unavailable";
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
    return;
  }
  if (!bookingApi || isLoadingDriverEarnings || !navigator.onLine) return;
  const hasCached = Boolean(cachedDriverEarnings);
  isLoadingDriverEarnings = true;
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
      staleTime.textContent = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(date);
      const activityTime = $("#driver-earnings-activity-last-updated");
      activityTime.dateTime = date.toISOString();
      activityTime.textContent = staleTime.textContent;
      hidden("#driver-earnings-stale", false);
      hidden("#driver-earnings-activity-stale", false);
    } else {
      hidden("#driver-earnings-loading", true);
      hidden("#driver-earnings-error", false);
      text("#driver-earnings-error", errorMessage(error, "We couldn’t load gross earnings. Try again."));
    }
  } finally {
    hidden("#driver-earnings-loading", true);
    isLoadingDriverEarnings = false;
  }
}

async function loadHistory({ quiet = false } = {}) {
  if (!bookingApi || isLoadingHistory || !navigator.onLine) {
    if (!navigator.onLine && !quiet) {
      hidden("#history-loading", true);
      hidden("#history-empty", false);
      text("#history-empty", "Connect to the internet to load your ride history.");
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
      fragment.querySelector("[data-history-pickup]").textContent = booking.pickupLabel || "Pickup unavailable";
      fragment.querySelector("[data-history-destination]").textContent = booking.destinationLabel || "Destination unavailable";
      const time = fragment.querySelector("[data-history-time]");
      time.dateTime = booking.pickupAt || "";
      time.textContent = formatPickupTime(booking.pickupAt);
      fragment.querySelector("[data-history-passengers]").textContent = `${booking.passengerCount} ${booking.passengerCount === 1 ? "passenger" : "passengers"}`;
      fragment.querySelector("[data-history-status]").textContent = historyStatus(booking.status, booking.driverOnOtherRideAt);
      displayTravelTime(fragment.querySelector("[data-travel-meter]"), booking);
      if (currentBooking?.id === booking.id) displayTravelTime($("#booking-meter"), booking);
      fragment.querySelector("[data-history-total]").textContent = formatCurrency(booking.fareTotal, booking.currency);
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
        bookAgainButton.setAttribute("aria-label", `Book again from ${booking.pickupLabel || "pickup"} to ${booking.destinationLabel || "destination"}`);
      }
      const receiptButton = fragment.querySelector("[data-history-receipt]");
      const receiptStatus = fragment.querySelector("[data-history-receipt-status]");
      if (receiptButton) {
        receiptButton.hidden = !completed;
        receiptButton.onclick = completed ? () => void copyRideReceipt(booking, receiptStatus) : null;
      }
      const driverDetailsButton = fragment.querySelector("[data-history-driver-details]");
      driverDetailsButton.dataset.bookingId = booking.id;
      driverDetailsButton.hidden = !driverProfilesEnabled || !assigned;
      const ratingSection = fragment.querySelector("[data-ride-feedback]");
      const ratingForm = fragment.querySelector("[data-rating-form]");
      ratingSection.hidden = !driverFeedbackEnabled || !completed;
      ratingForm.hidden = booking.hasRated === true;
      const ratingStatus = fragment.querySelector("[data-rating-status]");
      if (booking.hasRated === true) {
        ratingStatus.hidden = false;
        ratingStatus.textContent = Number.isInteger(booking.myRatingStars)
          ? `You rated this ride ${booking.myRatingStars} out of 5 stars. Your comment is visible only to your assigned driver.`
          : "Your rating was sent. Your comment is visible only to your assigned driver.";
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
      payButton.textContent = checkoutButtonLabel(booking.paymentStatus);
      payButton.dataset.bookingId = booking.id;
      payButton.setAttribute("aria-label", `${checkoutButtonLabel(booking.paymentStatus)} for ride to ${booking.destinationLabel || "your destination"}`);
      if (cancellationTerms(booking)) {
        const cancel = document.createElement("button");
        cancel.type = "button";
        cancel.className = "button button--quiet";
        cancel.textContent = "Review cancellation";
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
    if (!bookings.length) text("#history-empty", "You don’t have any rides yet.");
    if (!$("#passenger-support-panel").hidden && selectedSupportRide !== $("#support-ride").value) {
      void loadSupportHistory({ quiet: true });
    }
  } catch (error) {
    hidden("#history-loading", true);
    hidden("#history-empty", true);
    hidden("#history-error", false);
    hidden("#history-retry-button", false);
    text("#history-error", errorMessage(error, "We couldn’t load your rides. Try again."));
  } finally {
    isLoadingHistory = false;
  }
}

async function copyRideReceipt(booking, statusEl) {
  const lines = [
    "Steadlane Ride Receipt",
    `Ride ID: ${booking.id}`,
    `Date: ${formatPickupTime(booking.pickupAt)}`,
    `From: ${booking.pickupLabel || "Pickup"}`,
    `To: ${booking.destinationLabel || "Destination"}`,
    `Passengers: ${booking.passengerCount}`,
    booking.driverName ? `Driver: ${booking.driverName}` : null,
    `Original fare: ${formatCurrency(booking.fareTotal, booking.currency)}`,
    ...(booking.extraTime && booking.status === "completed" ? [
      `Extra travel after grace: ${elapsedLabel(booking.extraSeconds)} at $0.30/min · ${formatCurrency(booking.extraCents / 100, booking.currency)}`,
      `Fare with extra time: ${formatCurrency(booking.fareTotal + booking.extraCents / 100, booking.currency)}`,
      `Extra payment: ${booking.extraRefund ? "Refunded " + formatCurrency(booking.extraRefund / 100, booking.currency) : booking.extraPaidAt ? "Paid" : booking.extraCents ? "Outstanding" : "None"}`,
    ] : []),
    `Payment: ${historyPaymentCopy(booking)}`,
  ].filter(Boolean);
  const textReceipt = lines.join("\n");
  try {
    await navigator.clipboard.writeText(textReceipt);
    if (statusEl) {
      statusEl.hidden = false;
      statusEl.textContent = "Receipt copied.";
    }
  } catch {
    const opened = openReceiptFallback(textReceipt);
    if (statusEl) {
      statusEl.hidden = false;
      statusEl.textContent = opened
        ? "Copy failed. Copy the receipt text from the receipt window."
        : "Copy failed. Your browser could not open the receipt window.";
    }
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
  return true;
}

function bookAgainFromHistory(booking) {
  if (!booking?.id) return;
  const pickupLabel = typeof booking.pickupLabel === "string" ? booking.pickupLabel.trim() : "";
  const destinationLabel = typeof booking.destinationLabel === "string" ? booking.destinationLabel.trim() : "";
  if (!pickupLabel || !destinationLabel) {
    showPassengerPanel("booking");
    syncNavigationUrl({ push: true, clearHash: true });
    routeStatus.textContent = "This ride has no saved pickup or destination. Enter the addresses above.";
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
  invalidateRouteAndQuote("Route pre-filled from a past ride. Choose a pickup time and get a fresh fare estimate.");
  showPassengerPanel("booking");
  syncNavigationUrl({ push: true, clearHash: true });
  pickupTimeInput.focus();
  routeStatus.textContent = "Past ride loaded. Choose a pickup time and check the updated fare estimate.";
}

async function handleCancelSeries(event) {
  const button = event.target.closest("[data-history-cancel-series]");
  const seriesId = button?.dataset.seriesId;
  if (!button || !seriesId || button.disabled || !navigator.onLine || !bookingApi) return;
  button.disabled = true;
  const feedback = button.parentElement.querySelector("[data-history-series-feedback]");
  if (feedback) {
    feedback.hidden = false;
    feedback.textContent = "Cancelling remaining weekly requests…";
  }
  try {
    await bookingApi.cancelRecurringBooking({ seriesId });
    if (feedback) feedback.textContent = "Remaining weekly requests cancelled.";
    await loadHistory({ quiet: true });
  } catch (error) {
    if (feedback) feedback.textContent = errorMessage(error, "We couldn’t cancel the remaining weekly requests. Refresh and try again.");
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
    ) throw new Error("Assigned driver details are incomplete.");
    text("#assigned-driver-dialog-name", profile.displayName);
    text("#assigned-driver-dialog-vehicle", [vehicle.color, vehicle.make, vehicle.model]
      .filter((part) => typeof part === "string" && part.trim())
      .join(" ") || "Vehicle details unavailable");
    text("#assigned-driver-dialog-plate", typeof profile.licensePlate === "string" && profile.licensePlate.trim()
      ? "License plate: " + profile.licensePlate
      : "License plate unavailable");
    text("#assigned-driver-dialog-hometown", profile.hometown || "Not provided");
    text("#assigned-driver-dialog-languages", Array.isArray(profile.languages) && profile.languages.length
      ? profile.languages.join(", ")
      : "Not provided");
    text("#assigned-driver-dialog-story", profile.drivingStory || "No driving story shared.");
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
        photo.alt = "Photo of " + profile.displayName;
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
    text("#assigned-driver-dialog-error", errorMessage(error, "We couldn’t load the assigned driver details."));
    hidden("#assigned-driver-dialog-retry", false);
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
    error.textContent = "Choose a rating from one to five stars.";
    form.querySelector("input[name='stars']")?.focus();
    return;
  }
  const comment = commentInput.value.trim();
  if (comment.length > 1000) {
    error.hidden = false;
    error.textContent = "Keep your private comment to 1,000 characters or fewer.";
    commentInput.focus();
    return;
  }
  const submit = form.querySelector("[data-rating-submit]");
  submit.disabled = true;
  error.hidden = true;
  status.hidden = false;
  status.textContent = "Sending your private rating…";
  try {
    const result = await bookingApi.submitRideRating({
      bookingId,
      stars: Number(starsInput.value),
      comment,
    });
    if (!result?.rating || !Number.isInteger(result.rating.stars)) {
      throw new Error("The rating could not be confirmed.");
    }
    booking.hasRated = true;
    booking.myRatingStars = result.rating.stars;
    status.textContent = "Rating sent. Your score contributes to the public average; only your assigned driver can see your comment.";
    form.hidden = true;
    await loadHistory({ quiet: true });
  } catch (requestError) {
    error.hidden = false;
    error.textContent = errorMessage(requestError, "We couldn’t send your rating. Try again.");
    status.hidden = true;
    submit.disabled = false;
  }
}

function rideTipCopy(tip) {
  const status = String(tip?.status || "").toLowerCase();
  if (status === "transferred") {
    const amountCopy = Number.isSafeInteger(tip.amountCents) && tip.amountCents >= 0
      ? "Tip of " + formatCurrency(tip.amountCents / 100) + " was transferred. "
      : "Your tip was transferred. ";
    return amountCopy + "The full tip amount goes to your driver.";
  }
  if (status === "transfer_pending") {
    return "Stripe confirmed the tip. The full amount is being transferred to your driver.";
  }
  if (status === "pending") {
    return "This tip payment is still pending. Continue with the same card form or refresh its status.";
  }
  if (status === "failed") {
    return "Stripe did not complete the previous tip. You can try a new tip amount.";
  }
  if (status === "refunded") {
    return "This tip was refunded. No additional tip was submitted.";
  }
  if (status === "reconciliation_required") {
    return "This tip needs review. Do not pay again; contact Steadlane support.";
  }
  return "Tip status is unavailable. Refresh before trying another payment.";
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
  openButton.textContent = canRetry ? "Try another tip"
    : canResume ? "Continue tip payment"
      : "Refresh tip status";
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
      output.textContent = errorMessage(error, "We couldn’t check tip status. Refresh and try again.");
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
    status.textContent = "Opening the same pending Stripe test payment…";
    submit.disabled = true;
    try {
      await openTipCardForm({ bookingId, amountCents: knownTip.amountCents, submit, status, error });
    } catch (requestError) {
      activeCheckoutBookingId = null;
      error.hidden = false;
      error.textContent = errorMessage(requestError, "We couldn’t reopen the pending tip form. Refresh tip status before trying again.");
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
  status.textContent = "Checking whether a tip was already sent…";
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
    error.textContent = errorMessage(requestError, "We couldn’t check tip status. Try again.");
  } finally {
    tipRequestInFlight.delete(bookingId);
    button.disabled = false;
  }
}

async function openTipCardForm({ bookingId, amountCents, submit, status, error }) {
  if (!stripePaymentsOpen() || !driverTipsEnabled || !isCustomerMode()) {
    throw new Error("Tips are not available until test-mode card payments are configured.");
  }
  const result = await bookingApi.createTipPaymentIntent({ bookingId, amountCents });
  const payment = result?.payment;
  if (!validateCardPayment(payment, amountCents) || !isUuidValue(payment.tipId)) {
    throw new Error("This tip is not confirmed to be a Stripe test payment. No card form was opened.");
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
  status.textContent = "Opening Stripe’s test card form…";
  try {
    await openTipCardForm({ bookingId, amountCents, submit, status, error });
  } catch (requestError) {
    activeCheckoutBookingId = null;
    error.hidden = false;
    error.textContent = errorMessage(requestError, "We couldn’t open the secure tip form. Check tip status before trying again.");
    status.hidden = true;
    submit.disabled = false;
  } finally {
    tipRequestInFlight.delete(bookingId);
  }
}

async function handleHistoryAction(event) {
  const driverButton = event.target.closest("[data-history-driver-details]");
  if (driverButton && !driverButton.hidden) {
    const status = driverButton.parentElement.querySelector("[data-history-driver-details-status]");
    status.hidden = false;
    status.textContent = "Loading assigned driver details…";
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
    driver_en_route: "Mark driver on the way",
    arrived: "Mark arrived",
    in_progress: "Start ride",
    completed: "Complete ride",
  }[status] || "Update ride status";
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
    updateDriverLocationRow(session.bookingId, "Location sharing is paused while you’re offline. No updates are queued on this device.");
    return;
  }
  const age = Date.now() - session.latest.capturedAt;
  if (age > 30_000) {
    updateDriverLocationRow(session.bookingId, "Waiting for a fresh location fix.");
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
      const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit", second: "2-digit" }).format(new Date());
      updateDriverLocationRow(session.bookingId, `Location shared at ${time}. Updates are sent about every 5 seconds while this page stays open.`);
    }
  } catch (error) {
    if (driverLocationSession === session) {
      updateDriverLocationRow(
        session.bookingId,
        "The latest location could not be shared. The next fresh point will be tried automatically.",
        errorMessage(error, "We couldn’t share your location. Check the connection and try again."),
      );
    }
  } finally {
    session.sending = false;
  }
}

async function clearDriverLocationForRide(bookingId) {
  if (!bookingId || !bookingApi || !driverTrackingEnabled || !navigator.onLine) {
    updateDriverLocationRow(bookingId, "Sharing stopped on this device. The last shared point could not be cleared while offline.", "Reconnect to clear the last location from the ride.");
    return false;
  }
  try {
    await bookingApi.clearDriverLocation({ bookingId });
    updateDriverLocationRow(bookingId, "Location sharing stopped. The last shared point was cleared.");
    return true;
  } catch (error) {
    updateDriverLocationRow(
      bookingId,
      "Sharing stopped on this device. The last shared point could not be cleared yet.",
      errorMessage(error, "Reconnect and stop sharing again to clear the last location."),
    );
    return false;
  }
}

async function stopDriverLocationSharing({ clearRemote = true, message = "Location sharing stopped." } = {}) {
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
    updateDriverLocationRow(bookingId, "Connect to the internet before sharing location.");
    return;
  }
  if (!navigator.geolocation) {
    updateDriverLocationRow(bookingId, "This browser cannot share location.", "Open Steadlane in a browser with location support.");
    return;
  }
  if (driverLocationSession?.bookingId === bookingId) return;
  if (driverLocationSession) await stopDriverLocationSharing({ clearRemote: true, message: "Location sharing moved to another active ride." });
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
  updateDriverLocationRow(bookingId, "Requesting location permission…");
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
          ? "Allow location access in browser settings to share the driver’s approach."
          : error.code === error.POSITION_UNAVAILABLE
            ? "The device could not determine its location. Try again outside or check location services."
            : "The location request timed out. Try again.";
        void stopDriverLocationSharing({ clearRemote: true, message: "Location sharing stopped." }).finally(() => {
          updateDriverLocationRow(bookingId, "Location sharing stopped.", copy);
        });
      },
      { enableHighAccuracy: true, maximumAge: 2_000, timeout: 15_000 },
    );
    session.timer = window.setInterval(() => void sendDriverLocation(session), 5_000);
  } catch {
    driverLocationSession = null;
    updateDriverLocationRow(bookingId, "Location sharing stopped.", "The browser could not start location updates. Check site permissions and try again.");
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
    const result = await bookingApi.updateBookingLifecycle({ bookingId, status });
    const updatedBooking = result?.booking;
    if (!updatedBooking || updatedBooking.id !== bookingId) throw new Error("The ride status change could not be confirmed.");
    const finalStatus = String(updatedBooking.status || status).toLowerCase();
    feedback.textContent = `Ride status updated: ${lifecycleStatusLabel(finalStatus)}.`;
    feedback.hidden = false;
    request.dataset.bookingStatus = finalStatus;
    if (finalStatus === "completed" && driverLocationSession?.bookingId === bookingId) {
      await stopDriverLocationSharing({ clearRemote: false, message: "Ride completed. Location sharing stopped and the last point was cleared." });
    }
    await loadDriverQueue({ quiet: true });
    if (finalStatus === "completed") void loadDriverEarnings({ quiet: true });
  } catch (error) {
    errorOutput.textContent = errorMessage(error, "We couldn’t update the ride status. Refresh and try again.");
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
    pending: "New request",
    accepted: "Accepted by you",
    assigned: "Accepted by you",
    driver_en_route: "On the way",
    arrived: "Arrived at pickup",
    in_progress: "Ride in progress",
    completed: "Ride completed",
    declined: "Declined",
    cancelled: "Cancelled",
  };
  return labels[String(status || "").toLowerCase()] || "Status unavailable";
}

function driverPaymentCopy(booking) {
  const method = booking?.paymentMethod;
  const status = booking?.paymentStatus;
  if (status === "reconciliation_required") return "A Stripe payment needs review. Do not collect another payment; contact Steadlane.";
  if (method === "card") {
    if (status === "authorized") return "Card hold confirmed. Accepting this ride starts the charge.";
    if (status === "authorization_pending") return "Complete card authorization so the accepted ride can be charged.";
    if (["authorization_failed", "authorization_expired"].includes(status)) return "The accepted ride needs a fresh card authorization from the passenger.";
    if (status === "capture_pending") return "Card charge is processing after acceptance.";
    if (status === "capture_failed") return "Card charge needs a retry.";
    if (status === "paid") return "Stripe confirmed the card charge.";
    return "Card payment status is being checked.";
  }
  return "This ride has an unsupported payment method. Do not collect a separate payment; contact Steadlane.";
}

function driverActionAllowed(action, request) {
  return (action === "accept" || action === "decline") && request?.dataset.bookingStatus === "pending";
}

function renderDriverBookings(bookings) {
  currentDriverBookings = bookings;
  for (const map of driverOfferRouteMaps.values()) map.destroy();
  driverOfferRouteMaps.clear();
  const list = $("#driver-list");
  const template = $("#driver-request-template");
  list.replaceChildren();

  for (const booking of bookings) {
    const fragment = template.content.cloneNode(true);
    const request = fragment.querySelector("[data-driver-request]");
    request.dataset.bookingId = booking.id;
    request.dataset.bookingStatus = String(booking.status || "").toLowerCase();
    request.dataset.paymentMethod = String(booking.paymentMethod || "").toLowerCase();
    request.dataset.paymentStatus = String(booking.paymentStatus || "").toLowerCase();
    fragment.querySelector("[data-request-heading]").textContent =
      `${booking.pickupLabel || "Pickup"} → ${booking.destinationLabel || "Destination"}`;
    fragment.querySelector("[data-request-status]").textContent = driverStatus(booking.status);
    fragment.querySelector("[data-request-pickup]").textContent = booking.pickupLabel || "Pickup unavailable";
    fragment.querySelector("[data-request-destination]").textContent = booking.destinationLabel || "Destination unavailable";
    fragment.querySelector("[data-request-time]").textContent = formatPickupTime(booking.pickupAt);
    fragment.querySelector("[data-request-passengers]").textContent = `${booking.passengerCount} ${booking.passengerCount === 1 ? "passenger" : "passengers"}`;
    fragment.querySelector("[data-request-route]").textContent =
      `${Number(booking.distanceMiles).toFixed(1)} mi · ${Math.round(Number(booking.durationMinutes))} min`;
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
        link.textContent = pickup ? "Navigate to pickup in Google Maps" : "Navigate trip in Google Maps";
        request.append(link);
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
      : "Road estimate unavailable while this feature is off.";
    roadEta.textContent = driverRouteEstimatesEnabled && canEstimateRoute
      ? driverRouteEstimateCopy(booking.id, "eta")
      : "Road estimate unavailable while this feature is off.";
    estimateButton.hidden = !driverRouteEstimatesEnabled || !canEstimateRoute;
    estimateButton.dataset.bookingId = booking.id;
    estimateButton.disabled = !driverRouteEstimatesEnabled || !canEstimateRoute ||
      !navigator.onLine || !driverDistanceFix || driverRouteEstimateRequests.has(booking.id);
    estimateButton.textContent = estimate?.route ? "Refresh road estimate" : "Estimate road distance + ETA";
    estimateStatus.hidden = !driverRouteEstimatesEnabled || !canEstimateRoute ||
      (!driverRouteEstimateRequests.has(booking.id) && !estimate?.error && !estimate?.mapError);
    estimateStatus.textContent = estimate?.error ||
      (estimate?.mapError ? "Road distance and ETA are ready, but the map could not load." :
        driverRouteEstimateRequests.has(booking.id) ? "Finding road distance and ETA…" :
          estimate?.route ? "Origin sent once through Steadlane to the routing provider. It is not stored as ride tracking." : "");
    const mapShell = fragment.querySelector("[data-driver-request-map-shell]");
    const mapElement = fragment.querySelector("[data-driver-offer-route-map]");
    mapShell.hidden = !estimate?.route;
    displayTravelTime(fragment.querySelector("[data-travel-meter]"), booking, false);
    fragment.querySelector("[data-request-total]").textContent = formatCurrency(booking.fareTotal, booking.currency);
    fragment.querySelector("[data-request-payment]").textContent = driverPaymentCopy(booking);

    const feedback = fragment.querySelector("[data-request-feedback]");
    if (booking.passengerName || booking.passengerPhone) {
      const contact = [booking.passengerName, booking.passengerPhone].filter(Boolean).join(" · ");
      feedback.textContent = `Passenger contact: ${contact}`;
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
      cancel.textContent = "Cancel and refund passenger";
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
        ? isOnOtherRide ? "Done with ride — I’m on the way" : "I’m on the way"
        : nextLifecycleLabel(nextStatus)
      : "Update ride status";
    lifecycleButton.hidden = !rideLifecycleEnabled || !nextStatus;
    lifecycleButton.disabled = !navigator.onLine || !rideLifecycleEnabled || !nextStatus;
    if (rideLifecycleEnabled && bookingStatusValue === "assigned") {
      if (isOnOtherRide) {
        const lifecycleFeedback = fragment.querySelector("[data-driver-lifecycle-feedback]");
        lifecycleFeedback.textContent = "Marked as currently on another ride. The customer was notified and can cancel for free until you tap that you’re on the way.";
        lifecycleFeedback.hidden = false;
      } else {
        const busyButton = document.createElement("button");
        busyButton.type = "button";
        busyButton.className = "button button--quiet";
        busyButton.dataset.bookingId = booking.id;
        busyButton.textContent = "Currently on a ride";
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
              errorOutput.textContent = errorMessage(error, "We couldn’t update your ride status. Refresh and try again.");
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
      lifecycleFeedback.textContent = "Ride status updates are disabled until their launch gates pass.";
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
      ? driverLocationSession.displayStatus || "Location sharing is active while this page stays open."
      : driverTrackingEnabled
        ? "Location is not being shared."
        : "Location sharing is disabled until its launch gates pass.";
    const locationError = fragment.querySelector("[data-driver-location-error]");
    locationError.textContent = sharing ? driverLocationSession.displayError || "" : "";
    locationError.hidden = !sharing || !driverLocationSession.displayError;
    list.append(fragment);
    if (estimate?.route) {
      try {
        const map = createRouteMap(mapElement);
        driverOfferRouteMaps.set(booking.id, map);
        void map.setRoute({ geometry: estimate.route.geometry }).catch(() => {
          const current = driverRouteEstimates.get(booking.id);
          if (current?.route === estimate.route) {
            driverRouteEstimates.set(booking.id, { ...current, mapError: true });
            estimateStatus.hidden = false;
            estimateStatus.textContent = "Road distance and ETA are ready, but the map could not load.";
          }
        });
      } catch {
        estimateStatus.hidden = false;
        estimateStatus.textContent = "Road distance and ETA are ready, but the map could not load.";
      }
    }
  }

  list.hidden = bookings.length === 0;
  hidden("#driver-empty", bookings.length > 0);
}

function clearDriverDistanceFix(message = "Location has not been requested.") {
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
  locationButton.textContent = "Allow one-time location for route estimates";
  if (!driverView.hidden && currentDriverBookings.length) renderDriverBookings(currentDriverBookings);
}

function requestDriverDistanceFix() {
  if (
    signedInRole !== "driver" || driverView.hidden || !driverRouteEstimatesEnabled ||
    !bookingApi || !navigator.onLine
  ) return;
  const button = $("#driver-distance-button");
  const status = $("#driver-distance-status");
  if (!navigator.geolocation) {
    status.textContent = "This browser does not support a location check.";
    return;
  }
  clearDriverDistanceFix("Requesting one current location fix. It stays on this page until you ask for an estimate.");
  button.disabled = true;
  status.textContent = "Requesting one location fix. No coordinates are sent until you request a pickup estimate.";
  try {
    navigator.geolocation.getCurrentPosition((position) => {
    button.disabled = false;
    if (driverView.hidden || document.hidden || signedInRole !== "driver") {
      clearDriverDistanceFix("Location fix discarded because the Driver page is no longer open.");
      return;
    }
    const latitude = position.coords.latitude;
    const longitude = position.coords.longitude;
    if (
      !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180
    ) {
      status.textContent = "The browser returned an invalid location. Try again.";
      return;
    }
    if (driverDistanceExpiryTimer !== null) window.clearTimeout(driverDistanceExpiryTimer);
    const capturedAt = Date.now();
    driverDistanceFix = { latitude, longitude, capturedAt };
    const time = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(new Date(capturedAt));
    status.textContent = "One-time fix captured at " + time + ". It stays in page memory for up to five minutes. Requesting an estimate sends the origin once through Steadlane to the routing provider; it is not stored as ride tracking.";
    button.textContent = "Refresh one-time location";
    renderDriverBookings(currentDriverBookings);
    driverDistanceExpiryTimer = window.setTimeout(() => {
      if (driverDistanceFix?.capturedAt === capturedAt) {
        clearDriverDistanceFix("The one-time location fix expired. Allow location again for a new estimate.");
      }
    }, 5 * 60_000);
  }, (error) => {
    button.disabled = false;
    status.textContent = error.code === error.PERMISSION_DENIED
      ? "Location access was denied. Allow it in browser settings, then try again."
      : error.code === error.POSITION_UNAVAILABLE
        ? "The device could not determine its location. Try again outside or check location services."
        : "The location request timed out. Try again.";
    }, { enableHighAccuracy: false, maximumAge: 0, timeout: 15_000 });
  } catch {
    button.disabled = false;
    status.textContent = "The browser could not start a location check. Use a secure page and allow location access, then try again.";
  }
}

function driverRouteEstimateCopy(bookingId, field) {
  if (!driverDistanceFix || Date.now() - driverDistanceFix.capturedAt > 5 * 60_000) {
    return "Allow one-time location to request a road estimate.";
  }
  const estimate = driverRouteEstimates.get(bookingId);
  if (driverRouteEstimateRequests.has(bookingId)) return "Finding road distance and ETA…";
  if (estimate?.error) return estimate.error;
  if (!estimate?.route) return "Choose Estimate road distance + ETA to request this route.";
  const route = estimate.route;
  if (field === "distance") return (route.distanceMeters / 1609.344).toFixed(1) + " mi by road";
  return Math.max(1, Math.round(route.durationSeconds / 60)) + " min by road · estimate";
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
    text("#driver-distance-status", "Allow one-time location before requesting a pickup estimate.");
    $("#driver-distance-button").focus();
    return;
  }
  const sequence = driverRouteRequestSequence;
  const capturedAt = driverDistanceFix.capturedAt;
  driverRouteEstimateRequests.add(bookingId);
  driverRouteEstimates.set(bookingId, null);
  status.hidden = false;
  status.textContent = "Sending one-time origin to Steadlane and the routing provider for a road route…";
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
    ) throw new Error("The route service returned an invalid road estimate.");
    driverRouteEstimates.set(bookingId, { route, fetchedAt: Date.now() });
  } catch (error) {
    if (sequence !== driverRouteRequestSequence) return;
    driverRouteEstimates.set(bookingId, { error: errorMessage(error, "We couldn’t calculate the road estimate. Try again.") });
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
    route.textContent = `${booking.pickupLabel || "Pickup"} → ${booking.destinationLabel || "Destination"}`;
    const time = document.createElement("span");
    time.textContent = ` · ${formatPickupTime(booking.pickupAt)}`;
    item.append(route, time);
    list.append(item);
    existingIds.add(booking.id);
  }
  if (dialog.open) return;
  driverOfferDialogReturnFocus = $("#driver-queue-heading");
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
      text("#driver-empty", "Connect to the internet to load ride requests.");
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
  }

  try {
    const result = await bookingApi.listBookings();
    if (requestSequence !== driverQueueRequestSequence) return;
    if (driverView.hidden || activePortalMode !== "driver" || signedInRole !== "driver") return;
    const bookings = normalizeBookings(result).filter((booking) =>
      !booking.isOwnRequest &&
      ["pending", "accepted", "assigned", "driver_en_route", "arrived", "in_progress"].includes(String(booking.status || "").toLowerCase()),
    );
    const pendingBookings = bookings.filter((booking) => String(booking.status || "").toLowerCase() === "pending");
    const pendingIds = new Set(pendingBookings.map((booking) => booking.id));
    if (hasDriverQueueBaseline) {
      const newOffers = pendingBookings.filter((booking) => !previousPendingDriverOfferIds.has(booking.id));
      if (newOffers.length) showDriverOfferDialog(newOffers);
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
        message: "Location sharing stopped because this ride is no longer active.",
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
    text("#driver-error", errorMessage(error, "We couldn’t load requests. Try again."));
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
    if (!Array.isArray(availability)) throw new Error("The availability schedule could not be read.");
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
    text("#availability-error", errorMessage(error, "We couldn’t load your availability. Try again."));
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
    setFormError($("#availability-form-error"), "Load your saved weekly availability before saving changes.");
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
      (start.value ? end : start).setCustomValidity("Choose both a start and end time.");
      (start.value ? end : start).focus();
      setFormError($("#availability-form-error"), `${row.querySelector("span").textContent} needs a start and end time.`);
      return;
    }
    if (end.value !== "00:00" && end.value <= start.value) {
      end.setCustomValidity("End time must be later than start time. Overnight availability is not supported.");
      end.focus();
      setFormError($("#availability-form-error"), `${row.querySelector("span").textContent} must end later than it starts. Overnight windows aren’t supported.`);
      return;
    }
    availability.push({ dayOfWeek: day, startTime: start.value, endTime: end.value === "00:00" ? "24:00" : end.value });
  }

  isSavingAvailability = true;
  $("#save-availability-button").disabled = true;
  text("#availability-save-status", "Saving your weekly availability…");
  try {
    const result = await bookingApi.saveDriverAvailability({ availability });
    const saved = Array.isArray(result) ? result : result?.availability;
    if (!Array.isArray(saved)) throw new Error("The service did not confirm the availability schedule.");
    text("#availability-save-status", "Availability saved.");
    hidden("#availability-empty", saved.length > 0);
    hidden("#availability-error", true);
  } catch (error) {
    setFormError($("#availability-form-error"), errorMessage(error, "We couldn’t save your availability. Try again."));
    text("#availability-save-status", "");
  } finally {
    isSavingAvailability = false;
    updateDriverAvailabilityControls();
  }
}

async function handleDriverAction(event) {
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
  feedback.textContent = action === "accept" ? "Accepting request…" : "Declining request…";

  try {
    await bookingApi.respondToBooking({ bookingId, decision: action });
    text("#driver-action-status", action === "accept" ? "Ride accepted." : "Ride declined.");
    await loadDriverQueue({ quiet: true });
  } catch (error) {
    feedback.textContent = errorMessage(error, "We couldn’t update this request. Refresh the list and try again.");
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
    if (driverLocationSession) void stopDriverLocationSharing({ clearRemote: true, message: "Location sharing stopped because you signed out." });
    clearPassengerSessionState();
    sessionUserId = null;
    if (currentQuote?.id) invalidateRouteAndQuote("You’re signed out. Get a new public estimate or sign in to request a ride.");
    showPublicPlanner();
    return;
  }

  const nextUserId = session.user?.id || null;
  if (sessionUserId && nextUserId && sessionUserId !== nextUserId) {
    if (driverLocationSession) void stopDriverLocationSharing({ clearRemote: true, message: "Location sharing stopped because the account changed." });
    clearPassengerSessionState();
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
    if (isCustomerMode()) void loadHistory({ quiet: true });
  } catch (error) {
    if (sequence !== sessionSequence) return;
    const message = errorMessage(error, "We couldn’t verify this account.");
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
    ) throw new Error("The rate schedule is incomplete.");
    renderPricingSchedule(result);
  } catch (error) {
    hidden("#pricing-list", true);
    hidden("#pricing-error", false);
    hidden("#pricing-retry-button", false);
    text("#pricing-error", errorMessage(error, "Sample rates are unavailable right now."));
  } finally {
    hidden("#pricing-loading", true);
  }
}

function renderPricingSchedule(result) {
  currentRateSchedule = result;
  const { rates, currency } = result;
  text("#rate-base", formatCurrency(rates.baseFare, currency));
  text("#rate-mile", `${formatCurrency(rates.perMile, currency)} / mile`);
  text("#rate-minute", `${formatCurrency(rates.perMinute, currency)} / minute`);
  text("#rate-minimum", formatCurrency(rates.minimumFare, currency));
  text("#rate-booking", formatCurrency(rates.bookingFee, currency));
  hidden("#rate-stop-row", false);
  text("#rate-stop", rates.stopFeePerStop === null ? "Not set" : formatCurrency(rates.stopFeePerStop, currency));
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
  if (!profile || typeof profile !== "object") throw new Error("The driver profile response was incomplete.");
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
    ? "A private profile photo is saved. It is shown only to the passenger assigned to your ride."
    : "No profile photo is saved.");
  hidden("#driver-profile-photo-remove", !driverProfilePhotoAvailable);
  updateDriverProfileRequiredState();
}

function updateDriverProfileRequiredState() {
  const visible = $("#driver-directory-visible").checked;
  const requirements = [
    ["#driver-directory-name", "Enter the name customers will see."],
    ["#driver-hometown", "Enter a hometown, not a street address."],
    ["#driver-vehicle-make", "Enter your vehicle make."],
    ["#driver-vehicle-model", "Enter your vehicle model."],
    ["#driver-vehicle-color", "Enter your vehicle color."],
    ["#driver-license-plate", "Enter the plate customers need to identify your assigned pickup."],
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
    ? "Enter at least one language customers can speak with you."
    : parsedLanguages.length > 10
      ? "Enter up to 10 languages, separated by commas."
    : parsedLanguages.some((item) => item.length > 40)
      ? "Keep each language name to 40 characters or fewer."
      : uniqueLanguages.size !== parsedLanguages.length
        ? "Remove duplicate language names."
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
    text("#driver-directory-error", errorMessage(error, "We couldn’t load your directory profile."));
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
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error("The photo could not be prepared. Choose another image.")), type, quality);
  });
}

async function preparePrivateDriverPhoto(file) {
  const acceptedTypes = new Set(["image/jpeg", "image/png", "image/webp"]);
  if (!file || !acceptedTypes.has(file.type)) throw new Error("Choose a JPEG, PNG, or WebP photo.");
  if (file.size <= 0 || file.size > 20 * 1024 * 1024) {
    throw new Error("Choose a photo smaller than 20 MB before processing.");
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
    ) throw new Error("This image is too large to process safely. Choose a smaller photo.");

    let scale = Math.min(1, 1600 / Math.max(sourceWidth, sourceHeight));
    let prepared = null;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(sourceWidth * scale));
      canvas.height = Math.max(1, Math.round(sourceHeight * scale));
      const context = canvas.getContext("2d", { alpha: true });
      if (!context) throw new Error("This browser cannot prepare the selected photo.");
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
    if (!prepared) throw new Error("The processed photo is still larger than 2 MB. Choose a simpler or smaller image.");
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
  text("#driver-profile-photo-status", "Preparing photo and removing image metadata…");
  try {
    const blob = await preparePrivateDriverPhoto(file);
    if (sequence !== driverDirectoryRequestSequence || signedInRole !== "driver") return;
    if (!supabaseProjectUrl) throw new Error("Private photo storage is not configured.");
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
    ) throw new Error("The private photo upload link is invalid or expired. Try again.");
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
    text("#driver-profile-photo-status", "Private driver photo uploaded. Customers can see it only after you’re assigned to their ride.");
  } catch (error) {
    if (sequence !== driverDirectoryRequestSequence) return;
    hidden("#driver-profile-photo-error", false);
    text("#driver-profile-photo-error", errorMessage(error, "We couldn’t upload the photo. Try again."));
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
  text("#driver-directory-status", "Saving your directory profile…");
  const sequence = driverDirectoryRequestSequence;
  try {
    const result = await bookingApi.updateDriverDirectoryProfile(profile);
    if (sequence !== driverDirectoryRequestSequence || signedInRole !== "driver") return;
    applyDriverDirectoryProfile(result?.profile);
    text("#driver-directory-status", result.profile.visible
      ? "Your profile is listed for customer requests. Your request goes to a selected driver first, then favorites in order, then other eligible drivers."
      : "Your profile is saved but not listed in the customer directory.");
    driverDirectoryLoaded = true;
    if (photo) await uploadPrivateDriverPhoto(photo, sequence);
  } catch (error) {
    if (sequence !== driverDirectoryRequestSequence) return;
    hidden("#driver-directory-save-error", false);
    text("#driver-directory-save-error", errorMessage(error, "We couldn’t save your directory profile. Try again."));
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
  text("#driver-profile-photo-status", "Removing your private profile photo…");
  try {
    const result = await bookingApi.deleteDriverPhoto();
    applyDriverDirectoryProfile(result?.profile);
    hidden("#driver-profile-photo-status", false);
    text("#driver-profile-photo-status", "Your private profile photo was removed.");
  } catch (error) {
    hidden("#driver-profile-photo-error", false);
    text("#driver-profile-photo-error", errorMessage(error, "We couldn’t remove the photo. Try again."));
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
  const displayName = name || email || "Unnamed account";
  const roleSelect = row.querySelector("[data-owner-account-role]");
  const roleLabel = row.querySelector("[data-owner-account-role-label]");
  const attestationCheckbox = row.querySelector("[data-owner-account-checks-attested]");
  const saveButton = row.querySelector("[data-owner-account-save]");
  row.dataset.accountId = account.id;
  row.dataset.currentRole = account.role;
  row.dataset.emailConfirmed = String(Boolean(account.emailConfirmedAt));
  row.dataset.saving = "false";
  row.querySelector("[data-owner-account-name]").textContent = name || "Name not provided";
  row.querySelector("[data-owner-account-email]").textContent = email || "Email not available";
  row.querySelector("[data-owner-account-verification]").textContent = account.emailConfirmedAt
    ? "Email confirmed"
    : "Email not confirmed. Access changes are locked until the address is confirmed.";
  roleSelect.id = `owner-account-role-${account.id}`;
  roleLabel.htmlFor = roleSelect.id;
  attestationCheckbox.id = `owner-account-checks-attested-${account.id}`;
  roleSelect.setAttribute("aria-label", `Account access for ${displayName}`);
  roleSelect.value = account.role;
  saveButton.setAttribute("aria-label", `Save access for ${displayName}`);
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
    text("#owner-account-error", "Connect to the internet to search accounts.");
    return;
  }
  const search = append ? ownerAccountSearch : ownerAccountSearchInput.value.trim();
  if (search.length > 120) {
    hidden("#owner-account-error", false);
    text("#owner-account-error", "Search terms must be 120 characters or fewer.");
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
  text("#owner-account-loading", append ? "Loading more accounts…" : "Searching accounts…");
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
    if (!validAdminAccountResult(result)) throw new Error("The account service returned an invalid list.");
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
      text("#owner-account-empty", search ? "No accounts match this name or email." : "No accounts were found.");
    } else {
      const count = ownerAccountList.childElementCount;
      text("#owner-account-status", `${count} ${count === 1 ? "account" : "accounts"} shown${ownerAccountNextCursor ? ". More accounts are available." : "."}`);
    }
    hidden("#owner-account-load-more", !ownerAccountNextCursor);
  } catch (error) {
    if (
      requestSequence !== ownerAccountRequestSequence ||
      ownerSessionSequence !== sessionSequence ||
      ownerUserId !== sessionUserId
    ) return;
    hidden("#owner-account-error", false);
    text("#owner-account-error", errorMessage(error, "We couldn’t load accounts. Try again."));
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
    errorOutput.textContent = "Confirm that the off-app license, insurance, and background checks are complete before granting driver access.";
    checksAttestedInput.focus();
    return;
  }

  const ownerSessionSequence = sessionSequence;
  const ownerUserId = sessionUserId;
  row.dataset.saving = "true";
  row.setAttribute("aria-busy", "true");
  errorOutput.hidden = true;
  statusOutput.hidden = false;
  statusOutput.textContent = "Saving account access…";
  updateOwnerAccountRowControls(row);
  try {
    const result = await bookingApi.updateAdminAccountRole({ accountId, role, checksAttested: role === "driver" });
    if (ownerSessionSequence !== sessionSequence || ownerUserId !== sessionUserId || !pricingAdmin) return;
    const savedAccount = result?.account;
    if (savedAccount?.id !== accountId || savedAccount.role !== role) {
      throw new Error("The account access change could not be confirmed.");
    }
    row.dataset.currentRole = role;
    roleSelect.value = role;
    statusOutput.textContent = `Saved: ${role === "driver" ? "Driver + passenger" : "Passenger only"}.`;
    if (accountId === ownerUserId && authClient) {
      try {
        const { data, error } = await authClient.auth.getSession();
        if (error) throw error;
        if (data?.session) await synchronizeSession(data.session);
      } catch {
        statusOutput.textContent = "Access saved. Sign out and back in to refresh your current mode.";
      }
    }
  } catch (error) {
    if (ownerSessionSequence !== sessionSequence || ownerUserId !== sessionUserId) return;
    roleSelect.value = previousRole;
    errorOutput.hidden = false;
    errorOutput.textContent = errorMessage(error, "We couldn’t update this account. Try again.");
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
  if (typeof value !== "string") return "Date unavailable";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Date unavailable";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

function driverAccessStatusLabel(status) {
  if (status === "approved") return "Approved";
  if (status === "declined") return "Declined";
  return "Pending review";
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
  const displayName = name || email || "Unnamed account";
  row.dataset.applicationId = application.id;
  row.dataset.accountId = application.accountId;
  row.dataset.status = application.status;
  row.dataset.emailConfirmed = String(Boolean(application.emailConfirmedAt));
  row.dataset.saving = "false";
  row.querySelector("[data-driver-access-name]").textContent = name || "Name not provided";
  row.querySelector("[data-driver-access-email]").textContent = email || "Email not available";
  row.querySelector("[data-driver-access-verification]").textContent = application.emailConfirmedAt
    ? "Email confirmed"
    : "Email not confirmed. Approval is locked until the address is confirmed.";
  const submittedTime = row.querySelector("[data-driver-access-submitted]");
  submittedTime.dateTime = application.submittedAt;
  submittedTime.textContent = formatDriverAccessTimestamp(application.submittedAt);
  row.querySelector("[data-driver-access-row-state]").textContent = driverAccessStatusLabel(application.status);
  const approveButton = row.querySelector('[data-driver-access-decision="approved"]');
  const declineButton = row.querySelector('[data-driver-access-decision="declined"]');
  approveButton.setAttribute("aria-label", `Approve driver access for ${displayName}`);
  declineButton.setAttribute("aria-label", `Decline driver access for ${displayName}`);
  updateOwnerDriverAccessRowControls(row);
  return fragment;
}

async function loadOwnerDriverAccessApplications({ append = false } = {}) {
  if (!pricingAdmin || !bookingApi || isLoadingOwnerDriverAccessApplications || isReviewingOwnerDriverAccessApplication) return;
  if (!navigator.onLine) {
    hidden("#owner-driver-access-error", false);
    text("#owner-driver-access-error", "Connect to the internet to load driver access requests.");
    hidden("#owner-driver-access-refresh", true);
    hidden("#owner-driver-access-retry", false);
    updateOwnerDriverAccessControls();
    return;
  }
  const search = append ? ownerDriverAccessApplicationSearch : ownerDriverAccessSearchInput.value.trim();
  const status = append ? ownerDriverAccessApplicationStatus : ownerDriverAccessStatusFilter.value;
  if (search.length > 120 || !["pending", "approved", "declined", "all"].includes(status)) {
    hidden("#owner-driver-access-error", false);
    text("#owner-driver-access-error", "Check the search text and request status, then try again.");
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
  text("#owner-driver-access-loading", append ? "Loading more requests…" : "Loading driver access requests…");
  hidden("#owner-driver-access-loading", false);
  updateOwnerDriverAccessControls();

  try {
    const result = await bookingApi.listAdminDriverAccessApplications({ status, search, ...(cursor ? { cursor } : {}) });
    if (
      requestSequence !== ownerDriverAccessApplicationRequestSequence ||
      ownerSessionSequence !== sessionSequence || ownerUserId !== sessionUserId || !pricingAdmin
    ) return;
    if (!validDriverAccessApplicationPage(result)) throw new Error("The driver access service returned an invalid list.");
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
      text("#owner-driver-access-empty", `No ${label}driver access requests match this search.`);
    }
  } catch (error) {
    if (
      requestSequence !== ownerDriverAccessApplicationRequestSequence ||
      ownerSessionSequence !== sessionSequence || ownerUserId !== sessionUserId
    ) return;
    hidden("#owner-driver-access-error", false);
    text("#owner-driver-access-error", errorMessage(error, "We couldn’t load driver access requests. Try again."));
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
    errorOutput.textContent = "Confirm that the applicant’s off-app license, insurance, and background checks are complete before approval.";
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
  statusOutput.textContent = decision === "approved" ? "Granting driver access…" : "Declining request…";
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
      throw new Error("The driver access decision could not be confirmed.");
    }
    isReviewingOwnerDriverAccessApplication = false;
    row.dataset.saving = "false";
    row.removeAttribute("aria-busy");
    ownerDriverAccessApplicationsLoaded = false;
    await loadOwnerDriverAccessApplications();
    hidden("#owner-driver-access-queue-status", false);
    text("#owner-driver-access-queue-status", decision === "approved"
      ? `Driver access approved for ${displayName}. Directory listing remains the driver’s separate choice.`
      : `Driver access request declined for ${displayName}.`);
    if (decision === "approved" && application.accountId === ownerUserId && authClient) {
      const { data, error } = await authClient.auth.getSession();
      if (!error && data?.session) await synchronizeSession(data.session);
    }
  } catch (error) {
    if (ownerSessionSequence !== sessionSequence || ownerUserId !== sessionUserId) return;
    errorOutput.hidden = false;
    errorOutput.textContent = errorMessage(error, "We couldn’t review this request. Try again.");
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
    requestState.textContent = "No driver access request has been submitted from this account.";
  } else if (application.status === "pending") {
    requestState.textContent = `Request submitted ${submittedOn}. It is waiting for owner review.`;
  } else if (application.status === "approved") {
    requestState.textContent = `Driver access approved ${formatDriverAccessTimestamp(application.reviewedAt)}. This grants app access only; it does not certify qualifications. Directory listing remains a separate opt-in.`;
  } else {
    requestState.textContent = `Request declined ${formatDriverAccessTimestamp(application.reviewedAt)}. You can submit another request using the account details already on file.`;
  }

  historyList.replaceChildren();
  for (const event of application?.history ?? []) {
    const item = document.createElement("li");
    const description = document.createElement("p");
    const time = document.createElement("time");
    description.textContent = `${driverAccessStatusLabel(event.status)} · request ${event.submissionNumber}`;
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
      text("#driver-access-application-error", "Connect to the internet to load your driver access request.");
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
      throw new Error("The driver access service returned invalid request details.");
    }
    renderDriverAccessApplication(result.application);
  } catch (error) {
    if (
      requestSequence !== driverAccessApplicationRequestSequence || applicantSessionSequence !== sessionSequence ||
      applicantUserId !== sessionUserId
    ) return;
    hidden("#driver-access-application-error", false);
    text("#driver-access-application-error", errorMessage(error, "We couldn’t load your driver access request. Try again."));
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
      throw new Error("The driver access request could not be confirmed.");
    }
    renderDriverAccessApplication(result.application);
    hidden("#driver-access-application-submit-status", false);
    text("#driver-access-application-submit-status", "Your driver access request was sent to the Steadlane owner for review.");
  } catch (error) {
    if (applicantSessionSequence !== sessionSequence || applicantUserId !== sessionUserId) return;
    hidden("#driver-access-application-submit-error", false);
    text("#driver-access-application-submit-error", errorMessage(error, "We couldn’t send your driver access request. Try again."));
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
    if (!data?.session) throw new Error("Sign in again to refresh driver access.");
    await synchronizeSession(data.session);
    if (signedInRole !== "driver") {
      throw new Error("Driver access was approved, but the account view has not refreshed yet. Sign out and sign in again, then retry.");
    }
  } catch (error) {
    hidden("#driver-access-application-submit-error", false);
    text("#driver-access-application-submit-error", errorMessage(error, "We couldn’t refresh account access. Try again."));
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
    text("#owner-rate-error", "Connect to the internet before saving rates.");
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
    text("#owner-rate-error", "Enter non-negative amounts for every rate, or leave the per-stop rate unset.");
    return;
  }
  isSavingOwnerRates = true;
  form.setAttribute("aria-busy", "true");
  $("#owner-rate-save").disabled = true;
  hidden("#owner-rate-error", true);
  hidden("#owner-rate-status", false);
  text("#owner-rate-status", "Saving provisional rates for future quotes…");
  const ownerSessionSequence = sessionSequence;
  const ownerUserId = sessionUserId;
  try {
    const result = await bookingApi.updateAdminRates({ rates });
    if (ownerSessionSequence !== sessionSequence || ownerUserId !== sessionUserId || !pricingAdmin) return;
    renderPricingSchedule(result);
    hidden("#owner-rate-status", false);
    text("#owner-rate-status", "Saved. New quotes will use these provisional rates; existing quotes are unchanged.");
  } catch (error) {
    if (ownerSessionSequence !== sessionSequence || ownerUserId !== sessionUserId) return;
    hidden("#owner-rate-error", false);
    text("#owner-rate-error", errorMessage(error, "We couldn’t save the rate schedule. Review the amounts and try again."));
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
  showPublicPlanner();
  for (const kind of addressKinds) setupAutocomplete(kind);
  try {
    bookingApi = createBookingApi(null);
    void loadPublicPricing();
  } catch (error) {
    bookingApi = null;
    authSetupError = errorMessage(error, "Steadlane’s public route service is not ready yet.");
    text("#pricing-error", authSetupError);
    hidden("#pricing-error", false);
    hidden("#pricing-retry-button", false);
    signInButton.disabled = true;
  }
  try {
    routeMap = routeMapElement ? createRouteMap(routeMapElement) : null;
  } catch {
    routeMap = null;
  }
  try {
    const trackingMapElement = $("#ride-tracking-map");
    trackingRouteMap = trackingMapElement ? createRouteMap(trackingMapElement) : null;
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
      throw new Error(configuration?.error?.message || "Steadlane account setup is not complete yet.");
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
    supportAssistantEnabled = configuration.supportAssistantEnabled === true;
    webPushPublicKey = typeof configuration.webPushPublicKey === "string" && configuration.webPushPublicKey.trim()
      ? configuration.webPushPublicKey.trim()
      : null;
    void ensureWebPushSubscription();
    updatePaymentMethodCopy();
    if (currentQuote) updateQuoteActions(currentQuote);
    authClient = createAuthClient(configuration);
    if (bookingRequestsEnabled && stripePaymentsOpen() && !stripeTestMode) {
      text("#pricing-heading", "Current rates");
      text("#header-beta-note", "Ohio, Kentucky and Indiana");
    }
    weeklyBookingsEnabled = configuration.weeklyBookingsEnabled === true && bookingRequestsEnabled && stripePaymentsOpen();
    bookingApi = createBookingApi(authClient, { weeklyBookingsEnabled, live: stripePaymentsOpen() && !stripeTestMode });
    syncScheduleMode();
  } catch (error) {
    authClient = null;
    accountConfigurationUnavailable = true;
    hidden("#account-setup-notice", false);
    try {
      bookingApi = createBookingApi(null);
    } catch {
      bookingApi = null;
    }
    const message = errorMessage(error, "Steadlane account setup is not complete yet.");
    authSetupError = `${message} Ask the Steadlane team to finish account setup.`;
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
    showPublicPlanner(errorMessage(error, "We couldn’t restore your sign-in. Please sign in again."));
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
  if (currentQuote) updateQuoteActions(currentQuote);
}

for (const button of $$('[data-action="signin"]')) {
  button.addEventListener("click", () => {
    if (button.disabled || !authClient) return;
    showAuthView("Your trip plan is saved on this page. Sign in to refresh the estimate and request it.");
    showAuthTab("login");
    loginEmailInput.focus();
  });
}

paymentMethodSelect.addEventListener("change", () => {
  updatePaymentMethodCopy();
  if (currentQuote) updateQuoteActions(currentQuote);
  setFormError(rideFormError, "");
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
    invalidateRouteAndQuote("Trip details changed. Get a new route and fare before requesting a ride.");
  });
}

$("#repeat-weekly-toggle").addEventListener("change", () => {
  syncScheduleMode();
  invalidateRouteAndQuote("Schedule changed. Get a new route and fare before requesting a ride.");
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
    setFormError(errorOutput, "We couldn’t send a reset link. Try again.");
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
    passwordInput.value === confirmInput.value ? "" : "Enter the same password in both fields.",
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
    setAuthMessage("Password updated. Use Back to sign in with your new password.", "success");
  } catch (error) {
    setFormError(errorOutput, errorMessage(error, "We couldn’t update your password. Request a new reset link and try again."));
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
  text("#login-status", "Signing in…");
  try {
    const formData = new FormData(form);
    const { error } = await authClient.auth.signInWithPassword({
      email: String(formData.get("email")).trim(),
      password: String(formData.get("password")),
    });
    if (error) throw error;
    form.reset();
    text("#login-status", "Signed in. Loading your Steadlane account…");
  } catch (error) {
    setFormError($("#login-error"), errorMessage(error, "We couldn’t sign you in. Check your email and password."));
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
  text("#signup-status", "Creating your passenger account…");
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
        ? "Your account is ready. Loading your ride dashboard…"
        : "Check your email for a confirmation link. If it doesn’t arrive after a few minutes, check your spam folder or verify the address.",
    );
  } catch (error) {
    setFormError($("#signup-error"), errorMessage(error, "We couldn’t create your account. Please try again."));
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
    if (driverLocationSession) await stopDriverLocationSharing({ clearRemote: true, message: "Location sharing stopped because you signed out." });
    const { error } = await authClient.auth.signOut();
    if (error) throw error;
    showPublicPlanner("You are signed out. Your trip plan is still here.");
    closeHeaderMenu({ returnFocus: false });
    clearRecentPlaces();
    syncNavigationUrl({ push: false, clearHash: Boolean(notificationDeepLinkTarget()) });
  } catch (error) {
    setAuthMessage(errorMessage(error, "We couldn’t sign you out. Try again."), "error");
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
  invalidateRouteAndQuote("Trip details changed. Get a new route and fare before requesting a ride.");
  setFormError(rideFormError, "");
});
rideForm.addEventListener("change", (event) => {
  event.target.setCustomValidity?.("");
  if (addressKinds.some((kind) => event.target === addressInput(kind))) return;
  if (event.target === paymentMethodSelect) return;
  invalidateRouteAndQuote("Trip details changed. Get a new route and fare before requesting a ride.");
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
    invalidateRouteAndQuote("Enter your pickup and destination to get a route and fare estimate.");
    setMinimumPickupTime();
  }, 0);
});

requestRideButton.addEventListener("click", () => void requestRide());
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
$("#ride-tracking-alerts")?.addEventListener("click", () => void toggleRideAlerts());
$("#notifications-required-button")?.addEventListener("click", () => void requestRequiredNotifications());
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
$("#driver-offer-review").addEventListener("click", () => {
  const dialog = $("#driver-offer-dialog");
  if (dialog.open) dialog.close();
  const heading = $("#driver-queue-heading");
  heading.focus();
  $("#driver-list").scrollIntoView({ block: "start", behavior: "smooth" });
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
    if (event.key !== "Escape" || navMoreMenu.hidden || !headerMenuMedia.matches) return;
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
    clearDriverDistanceFix("One-time location fix discarded when the page left the foreground.");
    if (driverLocationSession) {
      void stopDriverLocationSharing({ clearRemote: true, message: "Location sharing stopped because this page is no longer visible." });
    }
    return;
  }
  syncRequiredNotificationsGate();
  if (!passengerView.hidden && (
    !$("#passenger-history-panel").hidden || currentBooking || (isCustomerMode() && hasPendingHistoryRide())
  )) {
    void loadHistory({ quiet: true });
  }
  if (!driverView.hidden) {
    void loadDriverQueue({ quiet: true });
    void loadDriverEarnings({ quiet: true });
  }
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
  if (!driverView.hidden) void loadDriverQueue({ quiet: true });
}, 10_000);

window.setInterval(() => {
  if (document.hidden || !navigator.onLine || passengerView.hidden || !isCustomerMode()) return;
  if ([...historyBookings.values(), currentBooking].some(b => b?.extraTime && ["accepted","assigned","driver_en_route","arrived","in_progress"].includes(b.status))) void loadHistory({ quiet: true });
}, 10000);

window.setInterval(() => {
  if (!navigator.onLine || passengerView.hidden || !driverTrackingEnabled || !selectedTrackingBookingId) return;
  if ($("#passenger-history-panel").hidden && !areRideAlertsEnabled()) return;
  void loadSelectedRideTracking({ quiet: true });
}, 15_000);

window.addEventListener("beforeunload", () => {
  clearDriverDistanceFix("Location has not been requested.");
  if (driverLocationSession) void stopDriverLocationSharing({ clearRemote: true, message: "Location sharing stopped because you left the page." });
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
