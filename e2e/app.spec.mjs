import { test, expect } from "@playwright/test";
import { readFile } from "node:fs/promises";

const SESSION_KEY = "steadlane.auth.v1.test.supabase.co";
const OWNER_ID = "11111111-1111-4111-8111-111111111111";
const ACTIVE_BOOKING_ID = "22222222-2222-4222-8222-222222222222";
const DRIVER_REQUEST_BOOKING_ID = "99999999-9999-4999-8999-999999999999";
const CASH_APP_RIDE_ID = "a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1";
const CASH_APP_TOPUP_ID = "b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2";

async function seedSession(page) {
  await page.addInitScript(({ key, session }) => {
    sessionStorage.setItem(key, JSON.stringify(session));
  }, {
    key: SESSION_KEY,
    session: {
      access_token: "mock-access-token",
      refresh_token: "mock-refresh-token",
      token_type: "bearer",
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: OWNER_ID, email: "owner@example.test" },
    },
  });
}

function collectErrors(page) {
  const errors = [];
  page.on("pageerror", (error) => errors.push(`pageerror: ${error.message}`));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(`console: ${message.text()}`);
  });
  return errors;
}

async function expectNoHorizontalOverflow(page) {
  const metrics = await page.evaluate(() => ({
    innerWidth: window.innerWidth,
    docWidth: document.documentElement.scrollWidth,
    bodyWidth: document.body.scrollWidth,
  }));
  expect(metrics.docWidth, `document width ${metrics.docWidth} vs viewport ${metrics.innerWidth}`).toBeLessThanOrEqual(metrics.innerWidth + 1);
  expect(metrics.bodyWidth, `body width ${metrics.bodyWidth} vs viewport ${metrics.innerWidth}`).toBeLessThanOrEqual(metrics.innerWidth + 1);
}

test.describe("guest planner", () => {
  for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
    test(`loads at ${viewport.width}x${viewport.height} with no console errors or overflow`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const errors = collectErrors(page);
      await page.goto("/");
      await expect(page.locator("#pricing-list")).toBeVisible();
      await expect(page.locator("#pickup")).toBeVisible();
      await expect(page.locator("#saved-places")).toBeVisible();
      await expect(page.locator("#quick-pickup-times")).toBeVisible();
      await expectNoHorizontalOverflow(page);
      expect(errors).toEqual([]);
    });
  }

  test("selects addresses and renders a route fare", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const errors = collectErrors(page);
    await page.goto("/");
    await expect(page.locator("#pricing-list")).toBeVisible();

    await page.locator("#pickup").fill("Union Terminal");
    const pickupOption = page.locator("#pickup-options [role='option']").first();
    await expect(pickupOption).toBeVisible();
    const pickupLabel = (await pickupOption.textContent()).trim();
    await pickupOption.click();
    await expect(page.locator("#pickup")).toHaveValue(pickupLabel);

    await page.locator("#destination").fill("CVG Airport");
    const destinationOption = page.locator("#destination-options [role='option']").first();
    await expect(destinationOption).toBeVisible();
    const destinationLabel = (await destinationOption.textContent()).trim();
    await destinationOption.click();
    await expect(page.locator("#destination")).toHaveValue(destinationLabel);
    await expect(page.locator("#cvg-pickup-hint")).toBeVisible();

    await page.locator("[data-quick-pickup='30']").click();
    await expect(page.locator("#pickup-time")).not.toHaveValue("");

    const quoteResponse = page.waitForResponse(
      (response) => response.url().endsWith("/api/route-quote") && response.request().method() === "POST",
    );
    const quoteRequest = page.waitForRequest(
      (request) => request.url().endsWith("/api/route-quote") && request.method() === "POST",
    );
    await page.getByRole("button", { name: "Get route and fare" }).click();
    expect((await quoteResponse).status()).toBe(200);
    expect((await quoteRequest).postDataJSON()).toMatchObject({
      pickup: { placeId: "gp_e2e_union" },
      destination: { placeId: "gp_e2e_airport" },
    });

    await expect(page.locator("#quote-details")).toBeVisible();
    await expect(page.locator("#route-map .route-map__controls")).toBeVisible();
    await expect(page.locator('#route-map button[aria-label="Zoom in"]')).toBeVisible();
    await expect(page.locator('#route-map button[aria-label="Zoom out"]')).toBeVisible();
    await expect(page.locator('#route-map button[aria-label="Fit route"]')).toBeVisible();
    await expect(page.locator('#route-map button[aria-label="Expand map"]')).toBeVisible();
    await expect(page.locator("#estimate-total")).toHaveText("$19.90");
    await expect(page.locator("#route-distance")).toHaveText("13.9 mi");
    await expect(page.locator("#route-duration")).toHaveText("20 min");
    await expect(page.locator("#quote-error")).toBeHidden();
    await expectNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
  });

  test("saves a place, applies it, and keeps it after reload", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const errors = collectErrors(page);
    await page.goto("/");
    await expect(page.locator("#pricing-list")).toBeVisible();
    await expect(page.locator("#saved-places-empty")).toBeVisible();

    await page.locator("#pickup").fill("Union Terminal");
    const option = page.locator("#pickup-options [role='option']").first();
    await expect(option).toBeVisible();
    const pickupLabel = (await option.textContent()).trim();
    await option.click();

    await page.locator("#saved-places-add").click();
    await expect(page.locator("#saved-places-form")).toBeVisible();
    await page.locator("#saved-place-kind").selectOption("pickup");
    await page.locator("#saved-place-label").fill("Home");
    await page.getByRole("button", { name: "Save place" }).click();

    await expect(page.locator("#saved-places-list")).toBeVisible();
    const savedItem = page.locator("#saved-places-list .saved-place").filter({ hasText: "Home" });
    await expect(savedItem).toBeVisible();
    await expect(savedItem).toContainText("Cincinnati Union Terminal");

    await expect(page.locator("#saved-place-shortcuts")).toBeVisible();
    const quickChip = page.locator("#saved-place-shortcuts-list .saved-place-shortcut").filter({ hasText: "Home" });
    await expect(quickChip).toHaveAttribute("aria-label", /Use saved place as destination: Home/);
    await quickChip.click();
    await expect(page.locator("#destination")).toHaveValue(pickupLabel);

    await savedItem.locator("[data-saved-place-action='destination']").click();
    await expect(page.locator("#destination")).toHaveValue(pickupLabel);
    await expect(page.locator("#saved-places-status")).toContainText("Used “Home” as destination");

    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("steadlane.savedPlaces.v1") || "[]"));
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({ name: "Home", placeId: "gp_e2e_union" });

    await page.reload();
    await expect(page.locator("#pricing-list")).toBeVisible();
    await expect(page.locator("#saved-places-list .saved-place").filter({ hasText: "Home" })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test("quick pickup time chips set the pickup field", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    const errors = collectErrors(page);
    await page.goto("/");
    await expect(page.locator("#pricing-list")).toBeVisible();
    await expect(page.locator("#quick-pickup-times")).toBeVisible();

    const field = page.locator("#pickup-time");
    await page.locator("[data-quick-pickup='60']").click();
    const oneHourValue = await field.inputValue();
    expect(oneHourValue).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);

    await page.locator("[data-quick-pickup='soonest']").click();
    const soonestValue = await field.inputValue();
    expect(soonestValue).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    expect(soonestValue).not.toBe(oneHourValue);
    expect(new Date(soonestValue).getTime()).toBeLessThan(new Date(oneHourValue).getTime());
    await expect(page.locator("#route-status")).toContainText("Pickup time set to");
    expect(errors).toEqual([]);
  });
});

test.describe("signed-in passenger and owner", () => {
  test("shows boarding code, shares trip, handles receipt fallback, operations, and export", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.addInitScript(() => {
      Object.defineProperty(navigator, "share", {
        configurable: true,
        value: async (data) => {
          window.__lastSharedTrip = data;
        },
      });
    });
    await seedSession(page);
    const errors = collectErrors(page);
    await page.goto("/");
    await expect(page.locator("#app-shell")).toHaveAttribute("data-auth-state", "signed-in");
    await expect(page.locator("#account-label")).toHaveText("Owner Example");

    await page.locator("#nav-history").click();
    await expect(page.locator("#history-list .history-item")).toHaveCount(2);

    await expect(page.locator("#ride-boarding-code")).toHaveText("4821");
    await expect(page.locator("#ride-boarding-code-help")).toContainText("Show this code to your driver before boarding.");
    await expect(page.locator("#share-trip-button")).toBeVisible();
    await page.locator("#share-trip-button").click();
    await expect(page.locator("#share-trip-status")).toContainText("Trip link shared.");
    const shared = await page.evaluate(() => window.__lastSharedTrip);
    expect(shared?.url).toContain("/api/trip-share/");

    await expect(page.locator("#ride-messages-section")).toBeVisible();
    await expect(page.locator("#ride-messages-list")).toContainText("I'm on my way.");
    await expect(page.locator("#ride-messages-list .quick-message-item").first()).toContainText("Driver");
    const pickupChip = page.locator("#ride-messages-section [data-quick-message='at_pickup']");
    await expect(pickupChip).toBeEnabled();
    const [messageRequest] = await Promise.all([
      page.waitForRequest((request) => request.url().endsWith(`/api/bookings/${ACTIVE_BOOKING_ID}/messages`) && request.method() === "POST"),
      pickupChip.click(),
    ]);
    expect(messageRequest.postDataJSON()).toMatchObject({ templateKey: "at_pickup" });
    expect(messageRequest.postDataJSON().clientMessageId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    await expect(page.locator("#ride-messages-list .quick-message-item--own").last()).toContainText("I'm at the pickup spot.");
    await expect(page.locator("#ride-messages-status")).toContainText("Message sent.");
    await expectNoHorizontalOverflow(page);

    const completedItem = page.locator("#history-list .history-item").filter({ hasText: "Ride completed" });
    await expect(completedItem).toHaveCount(1);
    const emailReceiptButton = completedItem.locator("[data-history-email-receipt]");
    await expect(emailReceiptButton).toBeVisible();
    await emailReceiptButton.click();
    await expect(page.locator("#receipt-dialog")).toBeVisible();
    await expect(page.locator("#receipt-dialog-text")).toHaveValue(/Cincinnati Union Terminal/);
    await expect(page.locator("#receipt-dialog-text")).toHaveValue(/\$25\.90/);
    await expect(completedItem.locator("[data-history-receipt-status]")).toContainText("Email is not set up yet");
    await page.locator("#receipt-dialog-close").click();
    await expect(page.locator("#receipt-dialog")).toBeHidden();

    await page.locator("#nav-support").click();
    await expect(page.locator("#support-contact-fallback")).toBeVisible();
    await expect(page.locator("#support-email-link")).toHaveAttribute("href", /^mailto:support@steadlane\.now/);
    await expect(page.locator("#support-email-link")).toContainText("Email support");

    await page.locator("#owner-operations-manager summary").click();
    await expect(page.locator("#owner-operations-manager")).toHaveAttribute("open", "");
    await expect(page.locator("#owner-ops-count-active-rides")).toHaveText("1");
    await expect(page.locator("#owner-ops-count-pending-requests")).toHaveText("1");
    await expect(page.locator("#owner-ops-count-payment-review")).toHaveText("1");
    await expect(page.locator("#owner-ops-count-failed-extra-time")).toHaveText("1");
    await expect(page.locator("#owner-ops-count-tip-reconciliations")).toHaveText("1");
    await expect(page.locator("#owner-ops-active-list")).toContainText("Cincinnati Union Terminal");
    await expect(page.locator("#owner-ops-payment-review-list")).toContainText("Card charge needs review");
    await expect(page.locator("#owner-ops-tip-list")).toContainText("reconciliation_required");
    await expect(page.locator("#owner-operations-generated")).not.toHaveText("not yet");

    const retryButton = page.locator("[data-owner-ops-retry='card_releases']");
    const [retryRequest, refreshResponse] = await Promise.all([
      page.waitForRequest((request) => request.url().endsWith("/api/admin/operations/retry") && request.method() === "POST"),
      page.waitForResponse((response) => response.url().endsWith("/api/admin/operations") && response.request().method() === "GET"),
      retryButton.click(),
    ]);
    expect(retryRequest.postDataJSON()).toEqual({ job: "card_releases" });
    expect(refreshResponse.status()).toBe(200);
    await expect(page.locator("#owner-operations-retry-status")).toContainText("Card hold release retry finished.");

    await page.locator("#account-privacy-manager summary").click();
    const exportButton = page.locator("#account-export-button");
    await expect(exportButton).toBeEnabled();
    const [download, exportRequest] = await Promise.all([
      page.waitForEvent("download"),
      page.waitForRequest((request) => request.url().endsWith("/api/account/export") && request.method() === "GET"),
      exportButton.click(),
    ]);
    expect(exportRequest.method()).toBe("GET");
    expect(download.suggestedFilename()).toBe("steadlane-data-export.json");
    const downloadPath = await download.path();
    const exported = JSON.parse(await readFile(downloadPath, "utf8"));
    expect(exported.account.email).toBe("owner@example.test");
    expect(exported.bookings).toHaveLength(2);
    await expect(page.locator("#account-export-status")).toContainText("Your data download is ready");
    await expect(page.locator("#account-deletion-link")).toHaveAttribute("href", /^mailto:support@steadlane\.now\?subject=Account%20deletion%20request/);

    const unexpectedErrors = errors.filter((message) => !/Failed to load resource.*503/.test(message));
    expect(unexpectedErrors).toEqual([]);
  });

  test("shows live ride map controls, expands the map, and saves a completed ride destination", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page);
    const errors = collectErrors(page);
    await page.goto("/");
    await expect(page.locator("#app-shell")).toHaveAttribute("data-auth-state", "signed-in");
    await page.locator("#nav-history").click();
    await expect(page.locator("#history-list .history-item")).toHaveCount(2);
    await expect(page.locator("#ride-tracking-content")).toBeVisible();
    await expect(page.locator(".ride-tracking-map-summary #ride-tracking-eta")).toBeVisible();

    const map = page.locator("#ride-tracking-map");
    await expect(map.locator(".route-map__controls")).toBeVisible();
    await expect(map.locator('button[aria-label="Zoom in"]')).toBeVisible();
    await expect(map.locator('button[aria-label="Zoom out"]')).toBeVisible();
    await expect(map.locator('button[aria-label="Fit route"]')).toBeVisible();
    await expect(map.locator('button[aria-label="Center on driver"]')).toBeVisible();
    await map.locator('button[aria-label="Zoom in"]').click();
    await map.locator('button[aria-label="Zoom out"]').click();
    await map.locator('button[aria-label="Center on driver"]').click();
    await map.locator('button[aria-label="Fit route"]').click();

    const expandButton = map.locator('button[aria-label="Expand map"]');
    await expandButton.click();
    const expandedCanvas = map.locator(".route-map__canvas");
    await expect(expandedCanvas).toHaveClass(/route-map--expanded/);
    await expect(page.locator("body")).toHaveClass(/map-expanded/);
    const expandedBox = await expandedCanvas.boundingBox();
    expect(expandedBox?.width).toBeGreaterThan(1000);
    const closeExpanded = map.locator('button[aria-label="Close expanded map"]');
    await expect(closeExpanded).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(map.locator('button[aria-label="Zoom in"]')).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(closeExpanded).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(expandedCanvas).not.toHaveClass(/route-map--expanded/);
    await expect(page.locator("body")).not.toHaveClass(/map-expanded/);
    await expect(map.locator('button[aria-label="Expand map"]')).toBeFocused();

    const completedItem = page.locator("#history-list .history-item").filter({ hasText: "Ride completed" });
    await expect(completedItem.locator("[data-history-save-pickup]")).toBeVisible();
    const saveDestination = completedItem.locator("[data-history-save-destination]");
    await expect(saveDestination).toBeVisible();
    await saveDestination.click();
    const dialog = page.locator("#save-history-place-dialog");
    await expect(dialog).toBeVisible();
    await expect(page.locator("#save-history-place-address")).toContainText("Destination: Cincinnati/Northern Kentucky International Airport");
    await page.locator("#save-history-place-label").fill("Work");
    await page.locator("#save-history-place-save").click();
    await expect(dialog).toBeHidden();
    await expect(completedItem.locator("[data-history-place-status]")).toContainText("Saved “Work” as a destination.");

    await completedItem.locator("[data-history-save-pickup]").click();
    await expect(dialog).toBeVisible();
    await expect(page.locator("#save-history-place-address")).toContainText("Pickup: Cincinnati Union Terminal");
    await page.locator("#save-history-place-label").fill("Home");
    await page.locator("#save-history-place-save").click();
    await expect(dialog).toBeHidden();
    await expect(completedItem.locator("[data-history-place-status]")).toContainText("Saved “Home” as a pickup.");

    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("steadlane.savedPlaces.v1") || "[]"));
    expect(stored).toEqual([
      expect.objectContaining({ name: "Work", placeId: "gp_e2e_cvg" }),
      expect.objectContaining({ name: "Home", placeId: "gp_e2e_union" }),
    ]);

    await page.locator("#nav-booking").click();
    await expect(page.locator("#saved-place-shortcuts")).toBeVisible();
    const workChip = page.locator("#saved-place-shortcuts-list .saved-place-shortcut").filter({ hasText: "Work" });
    await workChip.click();
    await expect(page.locator("#destination")).toHaveValue("Cincinnati/Northern Kentucky International Airport (CVG), 2939 Terminal Dr, Hebron, KY 41048, USA");
    await expectNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
  });

  test("driver sees quick messages for an assigned ride and can reply", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page);
    await page.route("**/api/me", async (route) => {
      const response = await route.fetch();
      const data = await response.json();
      if (data?.profile) data.profile.role = "driver";
      await route.fulfill({ response, json: data });
    });
    await page.route(/\/api\/bookings\?limit=50$/, async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const response = await route.fetch();
      const data = await response.json();
      const base = data.bookings.find((booking) => booking.status === "driver_en_route");
      data.bookings.push({
        ...base,
        id: DRIVER_REQUEST_BOOKING_ID,
        isOwnRequest: false,
        assigned_driver_id: OWNER_ID,
        pickup_label: "Driver Request Pickup",
        destination_label: "Driver Request Destination",
        status: "assigned",
        created_at: new Date().toISOString(),
      });
      await route.fulfill({ response, json: data });
    });
    await page.goto("/");
    await expect(page.locator("#app-shell")).toHaveAttribute("data-auth-state", "signed-in");
    await expect(page.locator("#driver-view")).toBeVisible();
    await expect(page.locator("#driver-tab-home")).toHaveAttribute("aria-selected", "true");
    const request = page.locator("#driver-list [data-driver-request]").filter({ hasText: "Driver Request Pickup" });
    await expect(request).toHaveCount(1);
    const messages = request.locator("[data-driver-messages]");
    await expect(messages).toBeVisible();
    await expect(messages.locator("[data-driver-messages-list]")).toContainText("I'm coming out now.");
    await expect(messages.locator("[data-driver-messages-list] .quick-message-item").first()).toContainText("Rider");
    const chip = request.locator("[data-quick-message='at_door']");
    await expect(chip).toBeEnabled();
    const [messageRequest] = await Promise.all([
      page.waitForRequest((request) => request.url().endsWith(`/api/bookings/${DRIVER_REQUEST_BOOKING_ID}/messages`) && request.method() === "POST"),
      chip.click(),
    ]);
    expect(messageRequest.postDataJSON()).toMatchObject({ templateKey: "at_door" });
    await expect(messages.locator("[data-driver-messages-list] .quick-message-item--own")).toContainText("I'm at the door.");
    await expectNoHorizontalOverflow(page);
  });

  test("driver offer shows pay per hour and per mile after the road estimate", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      Object.defineProperty(Notification, "permission", { configurable: true, get: () => "granted" });
      Notification.requestPermission = async () => "granted";
    });
    await page.context().grantPermissions(["geolocation"]);
    await page.context().setGeolocation({ latitude: 39.1, longitude: -84.5 });
    await seedSession(page);
    const errors = collectErrors(page);
    await page.route("**/api/me", async (route) => {
      const response = await route.fetch();
      const data = await response.json();
      if (data?.profile) data.profile.role = "driver";
      await route.fulfill({ response, json: data });
    });
    await page.route(/\/api\/bookings\?limit=50$/, async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const response = await route.fetch();
      const data = await response.json();
      const base = data.bookings.find((booking) => booking.status === "driver_en_route");
      data.bookings.push({
        ...base,
        id: DRIVER_REQUEST_BOOKING_ID,
        isOwnRequest: false,
        assigned_driver_id: null,
        pickup_label: "Driver Offer Pickup",
        destination_label: "Driver Offer Destination",
        status: "pending",
        payment_method: "card",
        payment_status: "authorized",
        fare_total_cents: 1990,
        offerBase: {
          currency: "USD", fareCents: 1990, bookingFeeCents: 100, stripeFeeCents: 88, feesCents: 188,
          pickupFeeCents: 0, pickupFeeApproved: false,
          pickup: { distanceMiles: 0, durationMinutes: 0, payCents: 0, payPerMileCents: null, payPerHourCents: null },
          trip: { distanceMiles: 13.9, durationMinutes: 20, payCents: 1802, payPerMileCents: 130, payPerHourCents: 5406 },
          total: { distanceMiles: 13.9, durationMinutes: 20, payCents: 1802, payPerMileCents: 130, payPerHourCents: 5406 },
        },
        distance_miles: 13.9,
        duration_minutes: 20,
        pickup_distance_miles: null,
        pickup_rate_per_mile: 0.25,
        pickup_fee_cents: 0,
        pickup_fee_approved_at: null,
        created_at: new Date().toISOString(),
      });
      await route.fulfill({ response, json: data });
    });
    await page.goto("/");
    await expect(page.locator("#app-shell")).toHaveAttribute("data-auth-state", "signed-in");
    await expect(page.locator("#driver-view")).toBeVisible();
    await expect(page.locator("#driver-tab-home")).toHaveAttribute("aria-selected", "true");
    await expect(page.locator("#driver-summary-offers")).toHaveText("1");
    await expect(page.locator("#driver-summary-active")).toHaveText("0");
    const alertsButton = page.locator("#driver-alerts-button");
    await expect(alertsButton).toBeVisible();
    await expect(alertsButton).toHaveText("Turn on new-ride alerts");
    await alertsButton.click();
    await expect(alertsButton).toHaveText("New-ride alerts on");
    await expect(alertsButton).toHaveAttribute("aria-pressed", "true");
    const request = page.locator("#driver-list [data-driver-request]").filter({ hasText: "Driver Offer Pickup" });
    await expect(request).toHaveCount(1);
    await expect(request.locator("[data-driver-offer-total]")).toHaveText("$18.02");
    await expect(request.locator("[data-driver-offer-total-note]")).toHaveText("After $1.88 fees: $1.00 booking fee + $0.88 est. Stripe fee.");
    await expect(request.locator("[data-driver-offer-hourly]")).toContainText("Estimate the road route to see take-home pay per hour.");
    await page.locator("#driver-distance-button").click();
    const estimateButton = request.locator("[data-driver-route-estimate]");
    await expect(estimateButton).toBeEnabled();
    const [estimateResponse] = await Promise.all([
      page.waitForResponse((response) => response.url().endsWith("/api/driver/route-estimate") && response.request().method() === "POST"),
      estimateButton.click(),
    ]);
    expect(estimateResponse.status()).toBe(200);
    await expect(request.locator("[data-driver-offer-total]")).toHaveText("$18.77");
    await expect(request.locator("[data-driver-offer-total-note]")).toHaveText("After $1.88 fees: $1.00 booking fee + $0.88 est. Stripe fee. Includes the $0.75 pickup fee if the passenger approves it.");
    await expect(request.locator("[data-driver-offer-hourly]")).toHaveText("$41.71/hr");
    await expect(request.locator("[data-driver-offer-hourly-note]")).toHaveText("27 min: pickup drive + trip. Before tips.");
    await expect(request.locator("[data-driver-offer-mile]")).toHaveText("$1.11/mi total · $0.25/mi to pickup · $1.30/mi trip");
    await expect(request.locator("[data-driver-offer-mile-note]")).toHaveText("Trip and total are after fees. Includes the $0.75 pickup fee if the passenger approves it.");
    await expect(request.locator("[data-driver-pickup-eta]")).toContainText("7 min by road");
    await expectNoHorizontalOverflow(page);
    expect(errors.filter((message) => !/Failed to load resource.*404/.test(message))).toEqual([]);
  });

  test("driver mode uses map-first Home and bottom tabs at mobile width", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedSession(page);
    const errors = collectErrors(page);
    await page.route("**/api/me", async (route) => {
      const response = await route.fetch();
      const data = await response.json();
      if (data?.profile) data.profile.role = "driver";
      await route.fulfill({ response, json: data });
    });
    await page.goto("/");
    await expect(page.locator("#app-shell")).toHaveAttribute("data-auth-state", "signed-in");
    await expect(page.locator("#driver-view")).toBeVisible();
    await expect(page.locator("#driver-panel-home")).toBeVisible();
    await expect(page.locator(".driver-app__stage")).toBeVisible();
    await expect(page.locator("#nav-more-button")).toBeVisible();
    await expect(page.locator(".site-footer")).toBeHidden();
    await expect(page.locator("#nav-driver")).toBeHidden();
    for (const [tab, panel] of [["earnings", "#driver-panel-earnings"], ["schedule", "#driver-panel-schedule"], ["settings", "#driver-panel-settings"]]) {
      await page.locator(`#driver-tab-${tab}`).click();
      await expect(page.locator(`#driver-tab-${tab}`)).toHaveAttribute("aria-selected", "true");
      await expect(page.locator(panel)).toBeVisible();
      await expect(page.locator("#driver-panel-home")).toBeHidden();
      await expectNoHorizontalOverflow(page);
    }
    await expect(page.locator("#driver-directory-heading")).toBeVisible();
    await page.locator("#driver-tab-home").click();
    await expect(page.locator("#driver-panel-home")).toBeVisible();
    const mapVisible = await page.evaluate(() =>
      ["#driver-home-map", "#driver-home-map-idle", "#driver-home-map-fallback"].some((selector) => {
        const element = document.querySelector(selector);
        return Boolean(element && !element.hidden && getComputedStyle(element).display !== "none");
      }),
    );
    expect(mapVisible).toBe(true);
    await expectNoHorizontalOverflow(page);
    expect(errors.filter((message) => !/Failed to load resource.*404/.test(message))).toEqual([]);
  });

  test("mobile More menu opens and panels stay inside the viewport", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedSession(page);
    const errors = collectErrors(page);
    await page.goto("/");
    await expect(page.locator("#app-shell")).toHaveAttribute("data-auth-state", "signed-in");
    await expectNoHorizontalOverflow(page);

    const moreButton = page.locator("#nav-more-button");
    await expect(moreButton).toBeVisible();
    await moreButton.click();
    await expect(moreButton).toHaveAttribute("aria-expanded", "true");
    await expect(page.locator("#nav-more-menu")).toBeVisible();
    await expect(page.locator("#sign-out-button")).toBeVisible();
    await expectNoHorizontalOverflow(page);

    await page.keyboard.press("Escape");
    await expect(moreButton).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator("#nav-more-menu")).toBeHidden();

    await page.locator("#nav-support").click();
    await expect(page.locator("#passenger-support-panel")).toBeVisible();
    await expect(page.locator("#support-heading")).toBeVisible();
    await expectNoHorizontalOverflow(page);

    await page.locator(".local-nav [data-passenger-panel-target='history']").click();
    await expect(page.locator("#passenger-history-panel")).toBeVisible();
    await expect(page.locator("#ride-boarding-code")).toHaveText("4821");
    await expectNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
  });
});

test.describe("owner Cash App payments", () => {
  test("lists pending payments and lets the owner reject or approve them", async ({ page, request }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page);
    const errors = collectErrors(page);
    const dialogs = [];
    page.on("dialog", async (dialog) => {
      dialogs.push(dialog.message());
      await dialog.accept();
    });
    const reset = await request.post("/api/e2e/reset");
    expect(reset.ok()).toBe(true);
    await page.goto("/");
    await expect(page.locator("#app-shell")).toHaveAttribute("data-auth-state", "signed-in");

    const manager = page.locator("#owner-cash-app-manager");
    await manager.locator("summary").click();
    await expect(manager).toHaveAttribute("open", "");
    const list = page.locator("#owner-cash-app-list");
    await expect(list.locator(".owner-cash-app__item")).toHaveCount(2);
    await expect(list).toContainText("Ride payment · $20.00 · Reference: CA-REF-1234");
    await expect(list).toContainText("Receipt code: SL-ABCDEFGHIJ");
    await expect(list).toContainText("Wallet top-up · $25.00 · Reference: CA-TOPUP-1");
    await expect(list).toContainText("Receipt code: SLW-ABCDEFGHIJ");
    await expect(page.locator("#owner-cash-app-generated")).not.toHaveText("not yet");
    await expect(page.locator("#owner-cash-app-error")).toBeHidden();

    const rejectButton = list.locator(`[data-owner-cash-app-action="reject"][data-owner-cash-app-id="${CASH_APP_RIDE_ID}"]`);
    const [rejectRequest] = await Promise.all([
      page.waitForRequest((request) => request.url().endsWith(`/api/admin/direct-payments/${CASH_APP_RIDE_ID}/verify`) && request.method() === "POST"),
      rejectButton.click(),
    ]);
    expect(rejectRequest.postDataJSON()).toEqual({ kind: "ride", approve: false });
    await expect(page.locator("#owner-cash-app-status")).toHaveText("Cash App payment rejected.");
    await expect(list.locator(".owner-cash-app__item")).toHaveCount(1);

    const approveButton = list.locator(`[data-owner-cash-app-action="approve"][data-owner-cash-app-id="${CASH_APP_TOPUP_ID}"]`);
    const [approveRequest] = await Promise.all([
      page.waitForRequest((request) => request.url().endsWith(`/api/admin/direct-payments/${CASH_APP_TOPUP_ID}/verify`) && request.method() === "POST"),
      approveButton.click(),
    ]);
    expect(approveRequest.postDataJSON()).toEqual({ kind: "wallet_topup", approve: true });
    await expect(page.locator("#owner-cash-app-status")).toHaveText("Cash App wallet top-up approved. The wallet was credited.");
    await expect(list).toBeHidden();
    await expect(page.locator("#owner-cash-app-empty")).toBeVisible();
    await expect(page.locator("#owner-cash-app-empty")).toHaveText("No pending Cash App payments need review.");
    expect(dialogs).toHaveLength(2);
    expect(dialogs[0]).toContain("CA-REF-1234");
    expect(dialogs[1]).toContain("CA-TOPUP-1");
    await expectNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
  });

  test("Cash App dialog shows a single dollar sign in the cashtag and link", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await seedSession(page);
    const errors = collectErrors(page);
    await page.goto("/");
    await expect(page.locator("#app-shell")).toHaveAttribute("data-auth-state", "signed-in");

    await page.locator("#pickup").fill("Union Terminal");
    await page.locator("#pickup-options [role='option']").first().click();
    await page.locator("#destination").fill("CVG Airport");
    await page.locator("#destination-options [role='option']").first().click();
    await page.locator("[data-quick-pickup='30']").click();
    await page.getByRole("button", { name: "Get route and fare" }).click();
    await expect(page.locator("#quote-details")).toBeVisible();
    await expect(page.locator("#wallet-panel")).toBeVisible();
    await page.locator("#wallet-topup-provider").selectOption("cash_app");
    const [topupRequest] = await Promise.all([
      page.waitForRequest((request) => request.url().endsWith("/api/wallet/topups") && request.method() === "POST"),
      page.locator("#wallet-topup-button").click(),
    ]);
    expect(topupRequest.postDataJSON()).toEqual({ amountCents: 2500, provider: "cash_app" });

    const dialog = page.locator("#external-payment-dialog");
    await expect(dialog).toBeVisible();
    const instructions = page.locator("#external-payment-instructions");
    await expect(instructions).toBeVisible();
    await expect(instructions).toContainText("Send $25.00 to $steadlane.");
    await expect(instructions).toContainText("Add receipt code SLW-ABCDEFGHIJ in the note.");
    expect(await instructions.textContent()).not.toMatch(/\$\$/);
    await expect(page.locator("#external-payment-receipt")).toHaveText("Receipt code: SLW-ABCDEFGHIJ");
    await expect(page.locator("#external-payment-link")).toBeVisible();
    await expect(page.locator("#external-payment-link")).toHaveAttribute("href", "https://cash.app/$steadlane");
    await page.locator("#external-payment-close").click();
    await expect(dialog).toBeHidden();
    await expectNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
  });
});

test.describe("Spanish language", () => {
  test("switches language, keeps English as the default, and translates dynamic planner text", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const errors = collectErrors(page);
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator("#nav-booking")).toHaveText("Book a ride");
    await expect(page.locator("#language-select")).toHaveValue("en");

    await page.locator("#language-select").selectOption("es");
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    await expect(page.locator("#nav-booking")).toHaveText("Reservar un viaje");
    await expect(page.locator("#header-beta-note")).toHaveText("Beta para pasajeros y conductores");
    await expect(page.locator("#quick-pickup-times [data-quick-pickup='60']")).toHaveText("En 1 hora");
    await expect(page.locator("#language-select")).toHaveValue("es");
    expect(await page.evaluate(() => localStorage.getItem("steadlane.locale.v1"))).toBe("es");

    await page.locator("[data-quick-pickup='60']").click();
    await expect(page.locator("#route-status")).toContainText("Hora de recogida establecida en");

    await page.locator("#pickup").fill("Union Terminal");
    const option = page.locator("#pickup-options [role='option']").first();
    await expect(option).toBeVisible();
    await option.click();
    await page.locator("#saved-places-add").click();
    await expect(page.locator("#saved-places-form")).toBeVisible();
    await page.locator("#saved-place-kind").selectOption("pickup");
    await page.locator("#saved-place-label").fill("Casa");
    await page.locator("#saved-places-save").click();
    await expect(page.locator("#saved-places-status")).toContainText("Se guardó “Casa”.");
    const savedItem = page.locator("#saved-places-list .saved-place").filter({ hasText: "Casa" });
    await savedItem.locator("[data-saved-place-action='destination']").click();
    await expect(page.locator("#saved-places-status")).toContainText("Se usó “Casa” como destino.");
    await expectNoHorizontalOverflow(page);

    await page.reload();
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    await expect(page.locator("#nav-history")).toHaveText("Historial de viajes");
    await expect(page.locator("#language-select")).toHaveValue("es");

    await page.locator("#language-select").selectOption("en");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator("#nav-booking")).toHaveText("Book a ride");
    expect(await page.evaluate(() => localStorage.getItem("steadlane.locale.v1"))).toBe("en");
    expect(errors).toEqual([]);
  });

  test("shows Spanish quick messages and translated ride details for a signed-in passenger", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.addInitScript(() => {
      localStorage.setItem("steadlane.locale.v1", "es");
    });
    await seedSession(page);
    const errors = collectErrors(page);
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("lang", "es");
    await expect(page.locator("#app-shell")).toHaveAttribute("data-auth-state", "signed-in");
    await page.locator("#nav-history").click();
    await expect(page.locator("#history-list .history-item")).toHaveCount(2);
    await expect(page.locator("#ride-boarding-code-help")).toContainText("Muestra este código a tu conductor antes de subir.");
    await expect(page.locator("#ride-messages-heading")).toHaveText("Mensajes rápidos");
    await expect(page.locator("#ride-messages-section")).toBeVisible();
    await expect(page.locator("#ride-messages-list")).toContainText("Voy en camino.");
    await expect(page.locator("#ride-messages-list .quick-message-item").first()).toContainText("Conductor");
    const chip = page.locator("#ride-messages-section [data-quick-message='at_pickup']");
    await expect(chip).toHaveText("Estoy en el punto de recogida.");
    await chip.click();
    await expect(page.locator("#ride-messages-list .quick-message-item--own").last()).toContainText("Estoy en el punto de recogida.");
    await expect(page.locator("#ride-messages-status")).toContainText("Mensaje enviado.");
    await expectNoHorizontalOverflow(page);

    const completedItem = page.locator("#history-list .history-item").filter({ hasText: "Viaje completado" });
    await expect(completedItem).toHaveCount(1);
    await page.locator("#owner-operations-manager summary").click();
    await expect(page.locator("#owner-ops-active-list")).toContainText("Pago:");
    await expect(page.locator("#owner-ops-pending-list")).toContainText("Despacho:");
    await expectNoHorizontalOverflow(page);
    expect(errors).toEqual([]);
  });
});
