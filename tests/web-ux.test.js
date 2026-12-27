import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = (name) => readFile(new URL(`../${name}`, import.meta.url), "utf8");

test("every precached shell script has one matching version in the service worker and client imports", async () => {
  const [sw, app] = await Promise.all([source("service-worker.js"), source("src/app.js")]);
  const shellEntries = [...sw.matchAll(/"\/src\/([a-z-]+\.js)(?:\?v=(\d+))?"/g)];
  assert.ok(shellEntries.length >= 6);
  for (const [, file, version] of shellEntries) {
    assert.ok(version, `${file} in the app shell has a version query`);
  }
  const expected = {
    "auth.js": "32",
    "booking-api.js": "22",
    "map.js": "32",
    "travel-time.js": "32",
    "pricing.js": "32",
  };
  for (const [file, version] of Object.entries(expected)) {
    assert.ok(sw.includes(`"/src/${file}?v=${version}"`), `cache stores /src/${file}?v=${version}`);
  }
  for (const file of ["auth.js", "map.js", "travel-time.js"]) {
    assert.ok(app.includes(`from "./${file}?v=32"`), `app.js imports versioned ${file}`);
  }
  assert.ok(app.includes('from "./booking-api.js?v=22"'));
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
  assert.match(app, /setAddressFieldError\("pickup", "Choose a pickup address from the suggestions\."\)/);
  assert.match(app, /setAddressFieldError\("destination", "Choose a destination address from the suggestions\."\)/);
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
  assert.match(app, /window\.setInterval\(\(\) => \{[\s\S]*?void loadDriverQueue\(\{ quiet: true \}\);\n\}, 10_000\);/);
});
