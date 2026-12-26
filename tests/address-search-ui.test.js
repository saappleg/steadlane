import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const source = (name) => readFile(new URL(`../${name}`, import.meta.url), "utf8");

test("every address field has its own hidden full-search button and live status", async () => {
  const html = await source("index.html");
  for (const field of ["pickup", "destination", "stop-1", "stop-2", "stop-3"]) {
    assert.match(html, new RegExp(`<button id="${field}-full-search"[^>]+type="button"[^>]+ hidden>`));
    assert.match(html, new RegExp(`<p id="${field}-search-status"[^>]+role="status"[^>]+aria-atomic="true"`));
  }
});

test("PWA precaches the same address-search assets referenced by the page", async () => {
  const [html, cache] = await Promise.all([source("index.html"), source("service-worker.js")]);
  for (const name of ["app.js", "styles.css"]) {
    const path = html.match(new RegExp(`/src/${name.replace(".", "\\.")}\\?v=\\d+`))?.[0];
    assert.ok(path, `versioned ${name} in app shell`);
    assert.ok(cache.includes(`"${path}"`), `the cache includes ${path}`);
  }
});

test("every public HTML page uses the versioned stylesheet that the offline cache stores", async () => {
  const cache = await source("service-worker.js");
  const cachedVersion = cache.match(/\/src\/styles\.css\?v=(\d+)/)?.[0];
  assert.ok(cachedVersion, "service worker precaches versioned styles.css");
  for (const page of ["index.html", "privacy.html", "terms.html", "404.html"]) {
    const html = await source(page);
    const version = html.match(/\/src\/styles\.css\?v=(\d+)/)?.[1];
    assert.equal(`/src/styles.css?v=${version}`, cachedVersion, `${page} uses the cached stylesheet URL`);
  }
});

test("offline cache stores the same booking API module that app.js imports", async () => {
  const [app, cache] = await Promise.all([source("src/app.js"), source("service-worker.js")]);
  const imported = app.match(/booking-api\.js\?v=\d+/)?.[0];
  assert.ok(imported, "app.js imports a versioned booking API module");
  assert.ok(cache.includes(`"/src/${imported}"`), `the cache includes /src/${imported}`);
});

test("book again uses the server rebook quote instead of guessing endpoints from stops", async () => {
  const [app, api] = await Promise.all([source("src/app.js"), source("src/booking-api.js")]);
  assert.doesNotMatch(app, /booking\.stops\.length >= 2/);
  assert.match(app, /booking\.pickupLabel\.trim\(\)\.length > 0/);
  assert.match(app, /booking\.destinationLabel\.trim\(\)\.length > 0/);
  assert.match(app, /bookingApi\.createRebookQuote\(rebookSource\.bookingId/);
  assert.match(app, /savedRebook === true && rebookSource/);
  assert.match(app, /function clearSavedRebookPlaces\(\)/);
  assert.equal((app.match(/clearSavedRebookPlaces\(\)/g) || []).length >= 2, true, "sign-out clears saved rebook placeholders");
  assert.equal((app.match(/revealDeepLinkSection\("#ride-tracking-section", "#ride-tracking-heading"\)/g) || []).length, 1, "one owner applies the history deep link");
  assert.match(api, /\/api\/bookings\/\$\{encodeURIComponent\(bookingId\)\}\/rebook-quote/);
});

test("support assistant status feedback targets an element that exists", async () => {
  const [html, app] = await Promise.all([source("index.html"), source("src/app.js")]);
  assert.match(html, /id="support-assistant-submit-status"/);
  assert.match(app, /#support-assistant-submit-status/);
  assert.doesNotMatch(html, /id="support-assistant-status"/);
});
