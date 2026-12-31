import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = (name) => readFile(new URL(`../${name}`, import.meta.url), "utf8");

test("every precached shell script has one matching version in the service worker and client imports", async () => {
  const [sw, app] = await Promise.all([source("service-worker.js"), source("src/app.js")]);
  const shellEntries = [...sw.matchAll(/"\/src\/([a-z-]+\.js)(?:\?v=(\d+))?"/g)];
  assert.ok(shellEntries.length >= 6);
  const unversionedModules = new Set(["i18n.js", "translations.js", "i18n-page.js"]);
  for (const [, file, version] of shellEntries) {
    if (unversionedModules.has(file)) continue;
    assert.ok(version, `${file} in the app shell has a version query`);
  }
  for (const file of unversionedModules) {
    assert.ok(sw.includes(`"/src/${file}"`), `cache stores /src/${file}`);
  }
  const expected = {
    "auth.js": "32",
    "booking-api.js": "35",
    "map.js": "35",
    "travel-time.js": "32",
    "pricing.js": "33",
  };
  for (const [file, version] of Object.entries(expected)) {
    assert.ok(sw.includes(`"/src/${file}?v=${version}"`), `cache stores /src/${file}?v=${version}`);
  }
  for (const file of ["auth.js", "travel-time.js"]) {
    assert.ok(app.includes(`from "./${file}?v=32"`), `app.js imports versioned ${file}`);
  }
  assert.ok(app.includes('from "./map.js?v=35"'), "app.js imports versioned map.js");
  assert.ok(app.includes('from "./booking-api.js?v=35"'));
  assert.ok(app.includes('from "./i18n.js"'));
  assert.ok(sw.includes('const CACHE_NAME = "steadlane-shell-v54";'));
  assert.ok(sw.includes('"/src/app.js?v=53"'));
  assert.ok(sw.includes('"/src/styles.css?v=36"'));
});

test("the web app and the Worker enforce the same checkout terms version", async () => {
  const [app, worker] = await Promise.all([source("src/app.js"), source("src/worker.js")]);
  const appVersion = /const TERMS_VERSION = "(\d{4}-\d{2}-\d{2})";/.exec(app)?.[1];
  const workerVersion = /const TERMS_VERSION = "(\d{4}-\d{2}-\d{2})";/.exec(worker)?.[1];
  assert.ok(appVersion, "app.js defines TERMS_VERSION");
  assert.equal(workerVersion, appVersion, "worker.js and app.js must use the same TERMS_VERSION");
});

test("driver payment copy covers every payment method and owner tools stay out of Driver mode", async () => {
  const [app, css] = await Promise.all([source("src/app.js"), source("src/styles.css")]);
  for (const method of ["cash", "wallet", "paypal", "venmo", "cash_app"]) {
    assert.match(app, new RegExp(`if \\(method === "${method}"`), `${method} has driver payment copy`);
  }
  assert.match(app, /Collect \$\{dueLabel\} in cash from the passenger on arrival\./);
  assert.match(css, /\.app-shell\[data-portal-mode="driver"\] #main-content > #owner-loyalty-manager/);
  assert.match(css, /\[data-portal-mode="customer"\]\[data-owner="true"\] > #main-content > \.owner-account-manager/);
  assert.match(app, /appShell\.dataset\.owner = pricingAdmin \? "true" : "false"/);
  assert.match(app, /if \(useBucks\) useBucks\.checked = false;\s*const couponInput = \$\("#loyalty-coupon-code"\);\s*if \(couponInput\) couponInput\.value = "";\s*resetLoyaltyPreview\(\);/);
});

test("quote and panel navigation expose visible targets and one live error region", async () => {
  const [html, app] = await Promise.all([source("index.html"), source("src/app.js")]);
  for (const id of ["quote-heading", "booking-heading", "history-heading", "support-heading", "driver-access-heading", "driver-heading"]) {
    assert.match(html, new RegExp(`id="${id}"[^>]*tabindex="-1"`), `${id} can receive focus`);
  }
  assert.match(html, /id="quote-error"[^>]*class="state-message state-message--error" hidden>/);
  assert.doesNotMatch(html, /id="quote-error"[^>]*role="alert"/);
  assert.match(html, /id="route-error"[^>]*role="alert"/);
  assert.doesNotMatch(app, /routeStatus\.textContent = displayMessage/);
  assert.match(app, /routeError\.textContent = displayMessage/);
  assert.match(app, /quoteError\.textContent = displayMessage/);
  assert.match(app, /function revealQuoteEstimate\(\)/);
  assert.match(app, /max-width: 800px/);
  assert.match(app, /function focusPanelHeading\(/);
  assert.match(app, /window\.addEventListener\("popstate", handleNavigationPopState\)/);
  assert.match(app, /window\.history\.pushState/);
});

test("address errors sit with the fields, pickup autofill is off, and the first bad field gets focus", async () => {
  const [html, app] = await Promise.all([source("index.html"), source("src/app.js")]);
  assert.match(html, /id="pickup"[^>]*aria-describedby="pickup-help pickup-error"[^>]*autocomplete="off"/s);
  assert.match(html, /id="pickup-error"[^>]*role="alert"/);
  assert.match(html, /id="destination-error"[^>]*role="alert"/);
  assert.doesNotMatch(html, /autocomplete="street-address"/);
  assert.match(app, /setAddressFieldError\("pickup", t\("Choose a pickup address from the suggestions\.", "Elige una dirección de recogida de las sugerencias\."\)\)/);
  assert.match(app, /setAddressFieldError\("destination", t\("Choose a destination address from the suggestions\.", "Elige una dirección de destino de las sugerencias\."\)\)/);
  assert.match(app, /\(!pickup \? pickupInput : destinationInput\)\.focus\(\)/);
});

test("duplicate empty state is gone and expired quotes and failed lists offer recovery actions", async () => {
  const [html, app] = await Promise.all([source("index.html"), source("src/app.js")]);
  assert.doesNotMatch(html, /id="route-empty"/);
  assert.doesNotMatch(app, /routeEmpty/);
  assert.match(html, /id="quote-refresh-button"[^>]*>Refresh fare<\/button>/);
  assert.match(app, /#quote-refresh-button/);
  assert.match(html, /id="history-retry-button"[^>]*>Retry loading rides<\/button>/);
  assert.match(html, /id="driver-retry-button"[^>]*>Retry loading requests<\/button>/);
  assert.match(app, /#history-retry-button"\)\.addEventListener\("click", \(\) => void loadHistory\(\)\)/);
  assert.match(app, /#driver-retry-button"\)\.addEventListener\("click", \(\) => void loadDriverQueue\(\)\)/);
  assert.match(app, /hidden\("#history-retry-button", false\)/);
  assert.match(app, /hidden\("#driver-retry-button", false\)/);
});

test("failed receipt copy opens a selectable dialog instead of filling the fare column", async () => {
  const [html, app] = await Promise.all([source("index.html"), source("src/app.js")]);
  assert.match(html, /<dialog id="receipt-dialog"/);
  assert.match(html, /id="receipt-dialog-text"/);
  assert.match(html, /id="receipt-dialog-close"/);
  assert.match(app, /function openReceiptFallback\(/);
  assert.match(app, /dialog\.showModal\(\)/);
  assert.doesNotMatch(app, /statusEl\.textContent = textReceipt/);
});

test("recent places stay capped, skip saved-only placeholders, and clear on sign-out", async () => {
  const [html, app] = await Promise.all([source("index.html"), source("src/app.js")]);
  assert.match(html, /id="recent-places"/);
  assert.match(html, /id="recent-places-list"/);
  assert.match(html, /id="recent-places-clear"/);
  assert.match(app, /const RECENT_PLACES_LIMIT = 5;/);
  assert.match(app, /placeId\.startsWith\("saved:"\)/);
  assert.match(app, /function rememberRecentPlace\(/);
  assert.match(app, /function renderRecentPlaces\(/);
  assert.match(app, /function clearRecentPlaces\(/);
  assert.match(app, /rememberRecentPlace\(suggestion\)/);
  assert.match(app, /clearRecentPlaces\(\);/);
});

test("use my location looks up coordinates and reports failures near the pickup field", async () => {
  const [html, app, api] = await Promise.all([
    source("index.html"),
    source("src/app.js"),
    source("src/booking-api.js"),
  ]);
  assert.match(html, /id="use-my-location-button"[^>]*>Use my location<\/button>/);
  assert.match(html, /id="use-my-location-status"[^>]*role="status"/);
  assert.match(app, /function useMyLocationForPickup\(\)/);
  assert.match(app, /bookingApi\.lookupCoordinates\(/);
  assert.match(app, /navigator\.geolocation\.getCurrentPosition/);
  assert.match(app, /useMyLocationButton\?\.addEventListener\("click"/);
  assert.match(api, /async lookupCoordinates\(latitude, longitude\)/);
  assert.match(api, /\/api\/address\/reverse\?\$\{params\}/);
});

test("PWA controls and the compact header menu keep accessible state", async () => {
  const [html, app] = await Promise.all([source("index.html"), source("src/app.js")]);
  assert.match(html, /id="pwa-update-notice"/);
  assert.match(html, /id="pwa-update-button"/);
  assert.match(html, /id="install-app-button"/);
  assert.match(html, /id="nav-more-button"[^>]*aria-expanded="false"[^>]*aria-controls="nav-more-menu"/s);
  assert.match(html, /id="nav-more-menu"/);
  assert.match(app, /addEventListener\("controllerchange"/);
  assert.match(app, /beforeinstallprompt/);
  assert.match(app, /setupInstallPrompt\(\)/);
  assert.match(app, /function syncHeaderMenu\(\)/);
  assert.match(app, /event\.key !== "Escape"/);
  assert.match(app, /closeHeaderMenu\(\{ returnFocus: focusInside \}\)/);
  assert.match(app, /if \(!document\.hidden && !driverView\.hidden\) void loadDriverQueue\(\{ quiet: true \}\);\n\}, 5_000\);/);
});

test("saved places are local-only, labelled, capped, and have no prompt or inline handlers", async () => {
  const [html, app] = await Promise.all([source("index.html"), source("src/app.js")]);
  assert.match(html, /id="saved-places"/);
  assert.match(html, /id="saved-places-list"/);
  assert.match(html, /id="saved-places-empty"/);
  assert.match(html, /id="saved-places-form"/);
  assert.match(html, /id="saved-place-label"[^>]*maxlength="30"/);
  assert.match(html, /<option value="Home"><\/option>\s*<option value="Work"><\/option>/);
  assert.match(html, /id="saved-places-clear"|id="saved-places-add"/);
  assert.match(app, /const SAVED_PLACES_STORAGE_KEY = "steadlane\.savedPlaces\.v1";/);
  assert.match(app, /const SAVED_PLACES_LIMIT = 6;/);
  assert.match(app, /function normalizeSavedPlaces\(/);
  assert.match(app, /function openSavedPlaceForm\(\{ prefillLabel = "" \} = \{\}\)/);
  assert.match(app, /function savePlaceFromForm\(/);
  assert.match(app, /function applySavedPlace\(/);
  assert.match(app, /function clearSavedPlaces\(/);
  assert.match(app, /if \(kind === "remove"\)/);
  assert.doesNotMatch(app, /window\.prompt\(/);
  assert.doesNotMatch(html, /\son[a-z]+="/i);
  assert.doesNotMatch(html, /\sstyle="/i);
});

test("quick pickup time choices honor the minimum and show the CVG hint only when relevant", async () => {
  const [html, app] = await Promise.all([source("index.html"), source("src/app.js")]);
  for (const value of ["soonest", "30", "60"]) {
    assert.match(html, new RegExp(`id="quick-pickup-times"[\\s\\S]*?data-quick-pickup="${value}"`));
  }
  assert.match(html, /id="cvg-pickup-hint"[^>]*hidden>Flying in\? Choose a pickup time at least 20 minutes after landing\.<\/p>/);
  assert.match(app, /function syncQuickPickupControls\(\)/);
  assert.match(app, /quickPickupTimes\.hidden = !bookingRequestsEnabled \|\| recurring;/);
  assert.match(app, /function setQuickPickupTime\(/);
  assert.match(app, /const minimum = now \+ 5 \* 60 \* 1000;/);
  assert.match(app, /Math\.ceil\(\(now \+ Math\.max\(0, offsetMinutes\) \* 60 \* 1000\) \/ fiveMinutes\) \* fiveMinutes/);
  assert.ok((app.match(/syncCvgPickupHint\(\);/g) || []).length >= 5);
  assert.match(app, /function syncCvgPickupHint\(\)/);
  assert.match(app, /Cincinnati\\\/Northern Kentucky International Airport/);
});

test("trip safety supports optional rider PIN and passenger-only sharing", async () => {
  const [html, app, api] = await Promise.all([
    source("index.html"), source("src/app.js"), source("src/booking-api.js"),
  ]);
  assert.match(html, /id="ride-tracking-safety"/);
  assert.match(html, /id="ride-boarding-code"[^>]*class="boarding-code"/);
  assert.match(html, /Show this code to your driver before boarding\./);
  assert.match(html, /id="share-trip-button"/);
  assert.match(html, /data-driver-safety hidden/);
  assert.match(html, /id="boarding-pin-opt-in"[^>]*type="checkbox"/);
  assert.doesNotMatch(html, /id="boarding-pin-opt-in"[^>]*checked/);
  assert.match(html, /data-driver-boarding-pin[^>]*inputmode="numeric"[^>]*pattern="\[0-9\]\{6\}"/);
  assert.match(html, /Ask the rider for their PIN before starting\./);
  assert.match(app, /const boardingPinRequired = \$\("#boarding-pin-opt-in"\)\?\.checked === true/);
  assert.match(html, /id="boarding-pin-value"[^>]*type="password"[^>]*pattern="\[0-9\]\{6\}"/);
  assert.match(app, /boardingPin: boardingPinInput\.value/);
  assert.match(app, /status === "in_progress" && booking\?\.boardingPinRequired/);
  assert.match(app, /async function loadPassengerRideSafety\(/);
  assert.match(app, /function renderDriverRideSafety\(/);
  assert.match(app, /async function shareCurrentTrip\(\)/);
  assert.match(app, /navigator\.share\(/);
  assert.match(app, /navigator\.clipboard\.writeText\(cached\.safety\.shareUrl\)/);
  assert.match(app, /if \(typeof navigator\.share === "function"\)/);
  assert.match(app, /shareTripButton\.hidden = false;/);
  assert.doesNotMatch(app, /data-driver-share-trip/);
  assert.match(api, /async getBookingSafety\(\{ bookingId \}\)/);
  assert.match(api, /\/api\/bookings\/\$\{encodeURIComponent\(bookingId\)\}\/safety/);
  assert.match(api, /function normalizeBookingSafety\(/);
  assert.ok(api.includes("safety.boardingCode !== null"));
});

test("email receipts fall back to the existing receipt dialog and unsupported forms stay hidden", async () => {
  const [html, app, api] = await Promise.all([
    source("index.html"), source("src/app.js"), source("src/booking-api.js"),
  ]);
  assert.match(html, /data-history-email-receipt/);
  assert.match(html, /id="support-contact-fallback"[^>]*hidden>/);
  assert.match(html, /id="support-email-link"[^>]*href="mailto:support@steadlane\.now\?subject=Steadlane%20support%20request"/);
  assert.match(html, /id="support-intro-copy"/);
  assert.match(app, /function rideReceiptText\(booking\)/);
  assert.match(app, /async function emailRideReceipt\(booking, statusEl, button\)/);
  assert.match(app, /emailBookingReceipt\(\{ bookingId: booking\.id \}\)/);
  assert.match(app, /error\?\.code === "email_not_configured" \|\| error\?\.status === 503/);
  assert.match(app, /function syncSupportContactFallback\(\)/);
  assert.match(app, /showFallback = isCustomerMode\(\) && !supportTicketsEnabled/);
  assert.match(app, /for \(const selector of \["\.support-assistant", "#support-history-section", "\.support-form-section"\]\)/);
  assert.match(app, /SUPPORT_CLOSED_INTRO_COPY/);
  assert.match(api, /async emailBookingReceipt\(\{ bookingId \}\)/);
  assert.match(api, /if \(payload\?\.receipt\?\.sent !== true\)/);
});

test("driver earnings can download a safe CSV and show confirmed tip transfers", async () => {
  const [html, app, api] = await Promise.all([
    source("index.html"), source("src/app.js"), source("src/booking-api.js"),
  ]);
  assert.match(html, /id="driver-earnings-download"[^>]*>Download statement \(CSV\)<\/button>/);
  assert.match(html, /id="driver-earnings-tips-row" hidden/);
  assert.match(html, /id="driver-earnings-take-home" aria-label="Take-home pay"/);
  assert.match(html, /data-driver-earnings-take-home-label/);
  assert.match(html, /data-driver-earnings-fees/);
  assert.match(app, /summary\.takeHomePayCents/);
  assert.match(app, /row\.stripeFeeEstimated/);
  assert.match(app, /function downloadDriverEarningsCsv\(\)/);
  assert.match(app, /function driverEarningsHasStatementData\(result\)/);
  assert.match(app, /function csvCell\(value\)/);
  assert.ok(app.includes("text = `'${text}`;"));
  assert.match(app, /if \(\/\^\[=\+\\-@\\t\\r\]\/\.test\(text\)\)/);
  assert.ok(app.includes('text.replace(/"/g, \'""\')'));
  assert.match(app, /!driverEarningsHasStatementData\(result\)/);
  assert.match(app, /result\.transferredTips/);
  assert.match(app, /confirmed Stripe tip/);
  assert.match(app, /downloadTextFile\(\s*`steadlane-driver-statement-\$\{toEasternDateInput\(new Date\(\)\)\}\.csv`/);
  assert.match(api, /if \(payload\.transferredTips !== undefined && payload\.transferredTips !== null\)/);
});

test("owner operations and account privacy panels use safe states and the new API client", async () => {
  const [html, app, api] = await Promise.all([
    source("index.html"), source("src/app.js"), source("src/booking-api.js"),
  ]);
  for (const id of ["owner-operations-manager", "owner-operations-refresh", "owner-operations-loading", "owner-operations-error", "owner-operations-status", "owner-ops-count-active-rides", "owner-ops-active-list", "owner-ops-pending-list", "owner-ops-payment-review-list", "owner-ops-failed-extra-list", "owner-ops-tip-list", "owner-operations-retry-status", "owner-operations-retry-error"]) {
    assert.match(html, new RegExp(`id="${id}"`), `owner operations has ${id}`);
  }
  for (const job of ["card_releases", "tip_transfers", "refunds"]) {
    assert.match(html, new RegExp(`data-owner-ops-retry="${job}"`));
  }
  assert.match(html, /id="account-privacy-manager"[^>]*hidden>/);
  assert.match(html, /id="account-export-button"[^>]*>Download my data<\/button>/);
  assert.match(html, /id="account-deletion-link"[^>]*href="mailto:support@steadlane\.now\?subject=Account%20deletion%20request"/);
  assert.match(app, /async function loadOwnerOperations\(/);
  assert.match(app, /async function retryOwnerOperation\(button\)/);
  assert.match(app, /function renderOwnerOperations\(operations\)/);
  assert.match(app, /async function downloadAccountData\(\)/);
  assert.match(app, /downloadTextFile\("steadlane-data-export\.json"/);
  assert.match(api, /async getAccountExport\(\)/);
  assert.match(api, /async getAdminOperations\(\)/);
  assert.match(api, /async retryAdminOperation\(\{ job \}\)/);
  assert.match(api, /function normalizeAdminOperations\(payload\)/);
  assert.match(api, /if \(!\["card_releases", "tip_transfers", "refunds"\]\.includes\(job\)\)/);
});

test("owner Cash App payment review lists pending payments and offers approve and reject actions", async () => {
  const [html, app, api, css] = await Promise.all([
    source("index.html"), source("src/app.js"), source("src/booking-api.js"), source("src/styles.css"),
  ]);
  assert.match(html, /id="owner-cash-app-manager"[^>]*hidden>/);
  for (const id of ["owner-cash-app-refresh", "owner-cash-app-generated", "owner-cash-app-loading", "owner-cash-app-empty", "owner-cash-app-error", "owner-cash-app-status", "owner-cash-app-list"]) {
    assert.match(html, new RegExp(`id="${id}"`), `owner Cash App review has ${id}`);
  }
  assert.match(html, /id="owner-cash-app-loading"[^>]*role="status"[^>]*hidden>/);
  assert.match(html, /id="owner-cash-app-error"[^>]*role="alert"[^>]*hidden>/);
  assert.match(html, /id="owner-cash-app-status"[^>]*role="status"[^>]*aria-live="polite"[^>]*hidden>/);
  assert.match(app, /async function loadOwnerCashAppPayments\(/);
  assert.match(app, /async function reviewOwnerCashAppPayment\(button\)/);
  assert.match(app, /function renderOwnerCashAppPayments\(payments\)/);
  assert.match(app, /function resetOwnerCashAppManager\(\)/);
  assert.match(app, /bookingApi\.getAdminDirectPayments\(\)/);
  assert.match(app, /bookingApi\.verifyAdminDirectPayment\(\{ id, kind, approve \}\)/);
  assert.match(app, /dataset\.ownerCashAppAction = action/);
  assert.match(app, /\["approve", t\("Approve", "Aprobar"\)/);
  assert.match(app, /\["reject", t\("Reject", "Rechazar"\)/);
  assert.match(app, /hidden\("#owner-cash-app-manager", !pricingAdmin\)/);
  assert.match(api, /async getAdminDirectPayments\(\)/);
  assert.match(api, /async verifyAdminDirectPayment\(\{ id, kind, approve \}\)/);
  assert.match(api, /function normalizeAdminDirectPayments\(payload\)/);
  assert.match(api, /function normalizeAdminDirectVerification\(payload\)/);
  assert.match(css, /\.owner-cash-app__actions \.button \{[^}]*min-height: 44px;/s);
});

test("Cash App cashtag display adds at most one leading dollar sign", async () => {
  const app = await source("src/app.js");
  assert.match(app, /function cashAppCashtagLabel\(value\)/);
  assert.match(app, /const cashtag = cashAppCashtagLabel\(payment\.cashtag\) \|\| cashAppCashtagLabel\(cashAppCashtag\);/);
  assert.doesNotMatch(app, /\$\$\{cashAppCashtag\}/);
  assert.match(app, /cashAppCashtag = cashAppCashtagLabel\(configuration\.cashAppCashtag\);/);
});

test("client error and funnel reporting is first-party, sanitized, batched, and non-blocking", async () => {
  const [app, api] = await Promise.all([source("src/app.js"), source("src/booking-api.js")]);
  assert.match(app, /const CLIENT_FUNNEL_EVENTS = new Set\(\["sign_in_started", "quote_shown", "ride_requested", "ride_completed", "support_opened"\]\);/);
  assert.match(app, /function trackFunnelEvent\(name\)/);
  assert.match(app, /function trackClientError\(message, source = ""\)/);
  assert.match(app, /function sanitizeClientEventText\(value, maxLength = 200\)/);
  assert.match(app, /clientEventQueue\.splice\(0, 10\)/);
  assert.match(app, /fetch\("\/api\/client-events"/);
  assert.match(app, /keepalive: true/);
  assert.match(app, /body: JSON\.stringify\(\{ events: batch \}\)/);
  assert.match(app, /trackQuoteShown\(quote\);/);
  assert.match(app, /trackFunnelEvent\("ride_requested"\);/);
  assert.match(app, /trackFunnelEvent\("sign_in_started"\);/);
  assert.match(app, /trackFunnelEvent\("ride_completed"\);/);
  assert.match(app, /trackFunnelEvent\("support_opened"\);/);
  assert.match(app, /window\.addEventListener\("unhandledrejection"/);
  assert.match(app, /clientErrorKeys\.has\(key\)/);
  assert.doesNotMatch(app, /client-events[\s\S]{0,200}(email|address|token|password)/i);
  assert.match(api, /const code = payload\?\.error\?\.code;/);
});

test("saved places stay outside the ride form and do not block native submit validation", async () => {
  const [html, app] = await Promise.all([source("index.html"), source("src/app.js")]);
  assert.match(html, /<div id="saved-places-form"[^>]*role="group"/);
  assert.doesNotMatch(html, /<form[^>]*id="saved-places-form"/);
  assert.match(html, /id="saved-places-save"[^>]*type="button"/);
  assert.doesNotMatch(html, /id="saved-place-label"[^>]*required/);
  assert.match(app, /savedPlacesForm\?\.addEventListener\("click"/);
  assert.match(app, /clearPassengerSessionState[\s\S]{0,1200}clearSavedPlaces/);
  assert.doesNotMatch(app, /function clearPassengerSessionState[\s\S]{0,900}clearSavedPlaces\(\);/);
});

test("quick messages are preset-only, versioned, and wired for passenger and driver active rides", async () => {
  const [html, app, css, api] = await Promise.all([
    source("index.html"), source("src/app.js"), source("src/styles.css"), source("src/booking-api.js"),
  ]);
  assert.match(html, /<section id="ride-messages-section" class="ride-messages"[^>]*hidden>/);
  assert.match(html, /id="ride-messages-heading">Quick messages<\/h4>/);
  assert.match(html, /Send a preset message to your driver\./);
  assert.match(html, /id="ride-messages-list"[^>]*aria-label="Ride messages"/);
  assert.match(html, /id="ride-messages-empty"[^>]*>No messages yet\.</);
  assert.match(html, /id="ride-messages-retry"[^>]*>Retry loading messages<\/button>/);
  assert.match(html, /<section class="ride-messages driver-messages" data-driver-messages hidden/);
  assert.match(html, /Send a preset message to the rider\./);
  assert.match(html, /data-driver-messages-list/);
  assert.match(html, /data-driver-messages-retry/);
  assert.match(html, /data-driver-messages-empty[^>]*>No messages yet\.</);
  const messageButtons = [...html.matchAll(/data-quick-message="([a-z_]+)"/g)].map((match) => match[1]);
  assert.equal(messageButtons.length, 16);
  assert.deepEqual(messageButtons.slice(0, 8), [
    "at_pickup", "coming_out", "two_minutes", "on_my_way", "rideshare_zone", "at_door", "running_late", "waiting",
  ]);
  assert.deepEqual(messageButtons.slice(8), messageButtons.slice(0, 8));
  const passengerSection = html.slice(html.indexOf('id="ride-messages-section"'), html.indexOf('class="assigned-driver-profile"'));
  const driverSection = html.slice(html.indexOf("data-driver-messages"), html.indexOf('class="driver-location-sharing"', html.indexOf("data-driver-messages")));
  assert.doesNotMatch(passengerSection, /<input|<textarea/);
  assert.doesNotMatch(driverSection, /<input|<textarea/);
  assert.doesNotMatch(html, /\son[a-z]+="/i);
  assert.match(app, /const QUICK_MESSAGE_TEMPLATE_KEYS = Object\.freeze\(\[/);
  assert.match(app, /import \{ getLocale, quickMessageText as localizedQuickMessageText, t \} from "\.\/i18n\.js";/);
  assert.match(app, /body\.textContent = localizedQuickMessageText\(message\.templateKey\);/);
  assert.doesNotMatch(app, /const QUICK_MESSAGE_COPY =/);
  assert.doesNotMatch(app, /function quickMessageText\(templateKey\)/);
  assert.match(app, /rideMessagesEnabled = configuration\.rideMessagesEnabled === true;/);
  assert.match(app, /async function loadQuickMessages\(bookingId, \{ force = false \} = \{\}\)/);
  assert.match(app, /async function sendQuickMessage\(bookingId, templateKey\)/);
  assert.match(app, /clientMessageId: createIdempotencyKey\(\)/);
  assert.match(app, /function refreshVisibleQuickMessages\(\{ load = true \} = \{\}\)/);
  assert.match(app, /Date\.now\(\) - state\.lastAttemptAt < 4_500/);
  assert.match(app, /window\.setInterval\(\(\) => refreshVisibleQuickMessages\(\), 5_000\);/);
  assert.match(app, /if \(!document\.hidden\)|!document\.hidden && Boolean\(bookingApi\)/);
  assert.match(app, /renderPassengerQuickMessages\(booking\.id, status\);/);
  assert.match(app, /if \(activeRideStatuses\.has\(status\)\) void loadQuickMessages\(booking\.id\);/);
  assert.match(app, /renderDriverQuickMessages\(booking\.id, routeStatusValue\);/);
  assert.match(app, /document\.querySelector\(`#driver-list \[data-driver-request\]\[data-booking-id="\$\{bookingId\}"\]`\)/);
  assert.match(app, /error\?\.code === "message_rate_limited"/);
  assert.match(app, /error\?\.code === "quick_message_unavailable"/);
  assert.match(app, /quickMessagesByBooking\.clear\(\);/);
  assert.match(app, /quickMessageRequests\.clear\(\);/);
  assert.match(app, /quickMessageSending\.clear\(\);/);
  assert.match(css, /\.quick-message-chips \{\s*display: flex;\s*flex-wrap: wrap;/);
  assert.match(css, /\.quick-message-chip \{[^}]*min-height: 44px;[^}]*white-space: normal;/s);
  assert.match(css, /\.quick-message-item--own \{[^}]*justify-self: end;/s);
  assert.match(css, /\.quick-message-list \{[^}]*overflow-y: auto;/s);
  assert.match(api, /export const QUICK_MESSAGE_TEMPLATE_KEYS = Object\.freeze\(\[/);
  assert.match(api, /async getQuickMessages\(\{ bookingId \}\)/);
  assert.match(api, /async sendQuickMessage\(\{ bookingId, templateKey, clientMessageId \}\)/);
  assert.match(api, /if \(Object\.keys\(entry\)\.some\(\(key\) => !\["id", "templateKey", "senderRole", "createdAt"\]\.includes\(key\)\)\) return null;/);
});

test("driver mode uses a map-first app shell with bottom tabs and real map states", async () => {
  const [html, app, css, map] = await Promise.all([
    source("index.html"), source("src/app.js"), source("src/styles.css"), source("src/map.js"),
  ]);
  assert.match(html, /<section id="driver-view" class="app-view driver-app" data-view="driver" data-driver-tab="home"/);
  for (const name of ["home", "earnings", "schedule", "settings"]) {
    assert.match(html, new RegExp(`id="driver-tab-${name}"[^>]*role="tab"[^>]*aria-controls="driver-panel-${name}"`), `driver tab ${name} controls its panel`);
    assert.match(html, new RegExp(`id="driver-panel-${name}"[^>]*role="tabpanel"[^>]*aria-labelledby="driver-tab-${name}"[^>]*data-driver-panel="${name}"`), `driver panel ${name} is labelled by its tab`);
  }
  for (const id of ["driver-home-map", "driver-home-map-idle", "driver-home-map-fallback"]) {
    assert.match(html, new RegExp(`id="${id}"`), `driver Home has ${id}`);
  }
  assert.match(app, /const DRIVER_TAB_IDS = Object\.freeze\(\["home", "earnings", "schedule", "settings"\]\);/);
  assert.match(app, /const DRIVER_IDLE_MAP_VIEW = Object\.freeze\(\{ latitude: 39\.1031, longitude: -84\.5120, zoom: 11 \}\);/);
  assert.match(app, /function setDriverTab\(name, \{ focus = false \} = \{\}\)/);
  assert.match(app, /driverHomeMapController = createRouteMap\(container, \{\s*controls: true,\s*fullscreen: true,\s*fill: true,/);
  assert.match(app, /const nextSrc = "\/api\/map\/static\?" \+ new URLSearchParams\(\{/);
  assert.match(map, /const fillContainer = settings\.fill === true;/);
  assert.match(css, /\.app-shell\[data-portal-mode="driver"\] #nav-driver,[\s\S]*?\.app-shell\[data-portal-mode="driver"\] > \.site-footer \{\s*display: none !important;\s*\}/);
  assert.match(css, /\.driver-app__sheet \{[^}]*border-radius: 22px 22px 0 0;[^}]*background: var\(--surface\);/s);
  assert.match(css, /\.driver-tabbar \{/);
  assert.match(css, /\.driver-tab\[aria-selected="true"\] \{/);
});

test("driver mode can enable new-ride browser alerts without switching to Customer mode", async () => {
  const [html, app, css] = await Promise.all([
    source("index.html"), source("src/app.js"), source("src/styles.css"),
  ]);
  assert.match(html, /id="driver-alerts-button"[^>]*aria-pressed="false"[^>]*hidden>Turn on new-ride alerts<\/button>/);
  assert.match(html, /id="driver-alerts-status"[^>]*role="status" aria-live="polite"/);
  assert.match(app, /function syncDriverAlertsControl\(\)/);
  assert.match(app, /async function toggleDriverAlerts\(\)/);
  assert.match(app, /await requestRequiredNotifications\(\);/);
  assert.match(app, /\$\("#driver-alerts-button"\)\?\.addEventListener\("click", \(\) => void toggleDriverAlerts\(\)\);/);
  assert.match(css, /\.driver-alerts-button \{[^}]*min-height: 44px;/s);
});

test("live ride map controls, saved destinations, and history place saving are wired", async () => {
  const [html, app, css, map] = await Promise.all([
    source("index.html"), source("src/app.js"), source("src/styles.css"), source("src/map.js"),
  ]);
  for (const id of [
    "saved-place-shortcuts", "saved-place-shortcuts-list", "save-history-place-dialog",
    "save-history-place-label", "save-history-place-address", "save-history-place-error",
    "save-history-place-status", "save-history-place-save", "save-history-place-cancel",
  ]) {
    assert.match(html, new RegExp(`id="${id}"`), `page has ${id}`);
  }
  assert.match(html, /id="save-history-place-label"[^>]*maxlength="30"/);
  assert.match(html, /<datalist id="save-history-place-label-suggestions">[\s\S]*?value="Home"[\s\S]*?value="Work"/);
  assert.match(html, /data-history-save-pickup/);
  assert.match(html, /data-history-save-destination/);
  assert.match(html, /data-history-place-status/);
  assert.match(html, /id="saved-place-shortcuts"[^>]*>/);
  assert.doesNotMatch(html, /id="saved-place-shortcuts"[^>]*\bhidden\b/);
  assert.match(html, /id="saved-place-shortcuts-heading"[^>]*>Favorite places<\/h3>/);
  assert.match(app, /const PINNED_FAVORITE_NAMES = Object\.freeze\(\["home", "work"\]\);/);
  assert.match(app, /function sortedSavedPlaces\(\)/);
  assert.match(app, /data-saved-place-add/);
  assert.match(app, /function favoriteRank\(/);
  assert.match(css, /\.saved-place__pin \{/);
  const trackingStart = html.indexOf('id="ride-tracking-content"');
  const mapIndex = html.indexOf('id="ride-tracking-map"');
  const meterIndex = html.indexOf('id="tracking-meter"');
  assert.ok(trackingStart >= 0 && mapIndex > trackingStart && mapIndex < meterIndex, "the active ride map appears before ride details and billing");
  const summary = html.slice(html.indexOf('class="ride-tracking-map-summary"'), html.indexOf('</div>', html.indexOf('class="ride-tracking-map-summary"')));
  assert.match(summary, /aria-label="Live ride summary"/);
  assert.match(summary, /id="ride-tracking-status"/);
  assert.match(summary, /id="ride-tracking-eta"/);
  const details = html.slice(html.indexOf('id="ride-tracking-details"'), html.indexOf('</dl>', html.indexOf('id="ride-tracking-details"')));
  assert.doesNotMatch(details, /Estimated arrival/);
  assert.match(html, /Map unavailable\. Ride status and estimated arrival are still shown below\./);

  assert.match(app, /createRouteMap\(routeMapElement, \{ controls: true, fullscreen: true, labels: mapLabels \}\)/);
  assert.match(app, /createRouteMap\(trackingMapElement, \{ controls: true, fullscreen: true, labels: mapLabels \}\)/);
  assert.match(app, /zoomIn: t\("Zoom in", "Acercar"\)/);
  assert.match(app, /centerOnDriver: t\("Center on driver", "Centrar en el conductor"\)/);
  assert.match(app, /expandMap: t\("Expand map", "Ampliar mapa"\)/);
  assert.match(app, /function validateSavedPlaceLabel\(/);
  assert.match(app, /function saveNamedSavedPlace\(/);
  assert.match(app, /function bookingRouteEndpoints\(/);
  assert.match(app, /function openHistoryPlaceDialog\(/);
  assert.match(app, /async function saveHistoryPlace\(/);
  assert.match(app, /data-saved-place-shortcut/);
  assert.match(app, /savedPlaceShortcutsList\?\.addEventListener\("click"/);
  assert.match(app, /bookingApi\.lookupCoordinates\(request\.point\.latitude, request\.point\.longitude\)/);
  assert.match(app, /historyPlaceSave\?\.returnFocus/);
  assert.match(app, /historyPlaceSaveBusy/);
  assert.match(app, /if \(document\.hidden \|\| !navigator\.onLine \|\| passengerView\.hidden \|\| !driverTrackingEnabled \|\| !selectedTrackingBookingId\) return;\s*if \(\$\("#passenger-history-panel"\)\.hidden\) return;\s*void loadSelectedRideTracking\(\{ quiet: true \}\);\s*\}, 5_000\);/);
  assert.match(app, /if \(!\$\("#passenger-history-panel"\)\.hidden \|\| !areRideAlertsEnabled\(\)\) return;\s*void loadSelectedRideTracking\(\{ quiet: true \}\);\s*\}, 15_000\);/);

  assert.match(map, /route-map__controls/);
  assert.match(map, /route-map--expanded/);
  assert.match(map, /pointerType === "touch" && !expanded/);
  assert.match(map, /if \(event\.key === "Escape"\)/);
  assert.match(map, /event\.key !== "Tab" \|\| !controls/);
  assert.match(map, /restoreFocus = true/);
  assert.match(map, /textContent = "A"/);
  assert.match(map, /textContent = "B"/);
  assert.match(map, /carBody/);
  assert.match(map, /addControl\("zoomIn", "route-map__control--symbol", "\+", labels\.zoomIn/);
  assert.match(map, /addControl\("center", "route-map__control--text", labels\.centerShort, labels\.centerOnDriver/);
  assert.match(map, /addControl\("expand", "route-map__control--text", labels\.expandShort, labels\.expandMap/);
  assert.match(map, /if \(!showControls \|\| !route \|\| dragState\) return;/);

  assert.match(css, /\.ride-tracking-controls \{[^}]*z-index: 3;[^}]*\}/s);
  assert.match(css, /\.route-map__controls \{[^}]*z-index: 2;/s);
  assert.match(css, /\.route-map__control \{[^}]*min-width: 44px;[^}]*min-height: 44px;/s);
  assert.match(css, /\.route-map__canvas\.route-map--expanded \{[^}]*position: fixed !important;/s);
  assert.match(css, /body\.map-expanded \{ overflow: hidden; \}/);
  assert.match(css, /\.ride-tracking-map-summary \{/);
  assert.match(css, /\.saved-place-shortcuts__list \{/);
  assert.match(css, /\.history-save-dialog \{/);
});

test("dynamic UI strings are translated through the shared Spanish helpers", async () => {
  const [app, api] = await Promise.all([source("src/app.js"), source("src/booking-api.js")]);
  assert.match(app, /function appLocale\(\) \{\s*return getLocale\(\) === "es" \? "es-US" : "en-US";/);
  assert.doesNotMatch(app, /new Intl\.(?:DateTimeFormat|NumberFormat)\(undefined/);
  assert.match(app, /new Intl\.DateTimeFormat\(appLocale\(\), \{/);
  assert.match(app, /new Intl\.NumberFormat\(appLocale\(\), \{/);
  assert.doesNotMatch(app, /const t = travelTime\(ride\)/);
  assert.match(app, /t\("Quick messages are not available right now\.", "Los mensajes rápidos no están disponibles en este momento\."\)/);
  assert.match(app, /t\("You’re offline\. Messages may be out of date\.", "Estás sin conexión\. Los mensajes pueden estar desactualizados\."\)/);
  assert.match(app, /t\("Driver arrived", "El conductor llegó"\)/);
  assert.match(app, /t\("Ride status updated: ⟦|t\(`Ride status updated: \$\{/);
  assert.match(app, /localizedQuickMessageText\(message\.templateKey\)/);
  assert.match(app, /t\(`You rated this ride \$\{/);
  assert.match(api, /import \{ t \} from "\.\/i18n\.js";/);
  assert.match(api, /t\("Choose a preset quick message\.", "Elige un mensaje rápido predefinido\."\)/);
  assert.match(api, /t\("Please sign in again to continue\.", "Inicia sesión de nuevo para continuar\."\)/);
});

test("loyalty panels, booking rewards, and cash backup guidance are wired", async () => {
  const [html, app, css] = await Promise.all([
    source("index.html"), source("src/app.js"), source("src/styles.css"),
  ]);
  for (const id of [
    "nav-rewards", "passenger-rewards-panel", "rewards-balance", "rewards-coupons-list", "rewards-ledger-list",
    "loyalty-booking-panel", "loyalty-use-bucks", "loyalty-coupon-code", "loyalty-apply-button",
    "loyalty-remove-button", "loyalty-booking-summary", "fare-rewards-row", "fare-due-row",
  ]) {
    assert.match(html, new RegExp(`id="${id}"`), `rewards UI has ${id}`);
  }
  for (const id of [
    "owner-loyalty-manager", "owner-loyalty-refresh", "owner-loyalty-settings-form",
    "owner-loyalty-bucks-form", "owner-loyalty-coupon-form", "owner-loyalty-coupons-list", "owner-loyalty-search-form",
  ]) {
    assert.match(html, new RegExp(`id="${id}"`), `owner loyalty UI has ${id}`);
  }
  assert.match(html, /id="owner-loyalty-manager"[^>]*hidden>/);
  assert.match(html, /id="nav-rewards"[\s\S]*?hidden\s*>Rewards<\/button>/);
  assert.match(app, /loyaltyEnabled = configuration\.loyaltyEnabled === true;/);
  assert.match(app, /async function loadLoyalty\(/);
  assert.match(app, /async function applyLoyaltyRewards\(/);
  assert.match(app, /bookingApi\.previewLoyalty\(/);
  assert.match(app, /async function loadOwnerLoyalty\(/);
  assert.match(app, /bookingApi\.adminGrantLoyaltyBucks\(/);
  assert.match(app, /bookingApi\.adminCreateLoyaltyCoupon\(/);
  assert.match(app, /bookingApi\.adminRevokeLoyaltyCoupon\(/);
  assert.match(app, /loyaltyBucksCents: appliedRewards\.preview\.bucksAppliedCents/);
  assert.match(app, /couponCode: appliedRewards\.preview\.coupon\?\.code \|\| null/);
  assert.match(app, /Cash rides need a verified backup card for late cancellation fees\./);
  assert.match(app, /payment-method-note--warning/);
  assert.match(css, /\.payment-method-note--warning\s*\{/);
  assert.match(css, /\.owner-loyalty__section\s*\{/);
  assert.match(css, /\.rewards-balance\s*\{/);
});

test("driver online control renews only while the driver page is visible", async () => {
  const [html, app, api] = await Promise.all([source("index.html"), source("src/app.js"), source("src/booking-api.js")]);
  assert.match(html, /id="driver-online-status"[^>]*role="status"/);
  assert.match(html, /id="driver-online-button"[^>]*aria-pressed="false"/);
  assert.match(app, /function startDriverOnlineTimer\(/);
  assert.match(app, /void setDriverOnline\(true\);[\s\S]*?60_000/);
  assert.match(app, /if \(document\.hidden\) \{\s*stopDriverOnline\(\);/);
  assert.match(app, /bookingApi\.setDriverOnline\(\{ online: false \}\)/);
  assert.match(api, /async getDriverOnline\(\)/);
  assert.match(api, /async setDriverOnline\(\{ online \}\)/);
});
