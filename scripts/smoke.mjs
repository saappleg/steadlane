#!/usr/bin/env node
// Read-only HTTP smoke check for Steadlane. Defaults to production.
// Usage: node scripts/smoke.mjs [baseUrl] [--write] [--help]
// --write (or SMOKE_INCLUDE_POST=1) also sends one invalid POST /api/client-events
// and expects a 4xx. It is enabled automatically for localhost/127.0.0.1 targets.

const args = process.argv.slice(2);
if (args.includes("--help") || args.includes("-h")) {
  console.log("Usage: node scripts/smoke.mjs [baseUrl] [--write]");
  console.log("Checks GET /api/config, /api/rates, /api/address?q=CVG, /, and unauthenticated API guards.");
  console.log("--write adds one invalid POST /api/client-events check (auto-enabled for localhost).");
  process.exit(0);
}

let baseArg = args.find((arg) => !arg.startsWith("--"));
if (!baseArg) baseArg = process.env.SMOKE_BASE_URL || "https://steadlane.now";
let baseUrl;
try {
  baseUrl = new URL(baseArg);
} catch {
  console.error(`Invalid base URL: ${baseArg}`);
  process.exit(2);
}
if (!["http:", "https:"].includes(baseUrl.protocol)) {
  console.error("Base URL must use http or https.");
  process.exit(2);
}
baseUrl.pathname = baseUrl.pathname.replace(/\/+$/, "");
baseUrl.search = "";
baseUrl.hash = "";

const isLocal = ["127.0.0.1", "localhost", "[::1]"].includes(baseUrl.hostname);
const includePost = args.includes("--write") || process.env.SMOKE_INCLUDE_POST === "1" || isLocal;
const timeoutMs = 15_000;
const results = [];
let skipped = 0;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

async function request(path, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(new URL(path, `${baseUrl.origin}/`), {
      redirect: "follow",
      ...options,
      headers: { accept: "application/json, text/html;q=0.9", ...(options.headers || {}) },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function check(name, fn) {
  try {
    const detail = await fn();
    results.push({ ok: true, name });
    console.log(`PASS  ${name}${detail ? ` — ${detail}` : ""}`);
  } catch (error) {
    const message = error?.name === "AbortError" ? `timed out after ${timeoutMs}ms` : (error?.message || String(error));
    results.push({ ok: false, name, error: message });
    console.error(`FAIL  ${name} — ${message}`);
  }
}

async function readJson(response) {
  const text = await response.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`expected JSON, got ${response.status} (${text.slice(0, 80).replace(/\s+/g, " ")})`);
  }
}

console.log(`Steadlane smoke check: ${baseUrl.origin}`);
console.log(`Mode: ${includePost ? "read + one invalid POST" : "read-only"}`);
console.log("");

await check("GET /api/config returns public configuration", async () => {
  const response = await request("/api/config");
  assert(response.status === 200, `status ${response.status}`);
  const config = await readJson(response);
  assert(typeof config.supabaseUrl === "string" && config.supabaseUrl.startsWith("https://"), "supabaseUrl missing or not HTTPS");
  assert(typeof config.supabasePublishableKey === "string" && config.supabasePublishableKey.startsWith("sb_publishable_"), "publishable key missing");
  for (const key of [
    "bookingRequestsEnabled", "stripePaymentsEnabled", "rideLifecycleEnabled", "driverTrackingEnabled",
    "driverEarningsEnabled", "supportTicketsEnabled", "weeklyBookingsEnabled",
  ]) {
    assert(typeof config[key] === "boolean", `${key} is not a boolean`);
  }
  assert(!Object.keys(config).some((key) => /secret|private/i.test(key)), "config exposes a secret-looking field");
  return `booking=${config.bookingRequestsEnabled}, payments=${config.stripePaymentsEnabled}, support=${config.supportTicketsEnabled}, weekly=${config.weeklyBookingsEnabled}`;
});

await check("GET /api/rates returns the fare schedule", async () => {
  const response = await request("/api/rates");
  assert(response.status === 200, `status ${response.status}`);
  const payload = await readJson(response);
  assert(payload.currency === "USD", "currency is not USD");
  assert(payload.rates && typeof payload.rates === "object", "rates missing");
  for (const key of ["baseFare", "perMile", "perMinute", "minimumFare", "bookingFee"]) {
    assert(Number.isFinite(payload.rates[key]), `rates.${key} missing`);
  }
  return `provisional=${payload.provisional === true}`;
});

await check("GET /api/address?q=CVG finds the airport", async () => {
  const response = await request("/api/address?q=CVG");
  assert(response.status === 200, `status ${response.status}`);
  const payload = await readJson(response);
  assert(Array.isArray(payload.suggestions) && payload.suggestions.length > 0, "no suggestions returned");
  const first = payload.suggestions[0];
  assert(first && typeof first.label === "string" && /CVG|airport/i.test(first.label), "first suggestion is not the airport");
  return `${payload.suggestions.length} suggestion(s)`;
});

await check("Google static map proxy returns a private PNG", async () => {
  const response = await request("/api/map/static?lat=39.1&lng=-84.5&zoom=13&width=400&height=240", {
    headers: { accept: "image/png" },
  });
  const contentType = response.headers.get("content-type") || "";
  const cacheControl = response.headers.get("cache-control") || "";
  const bytes = response.status === 200 ? (await response.arrayBuffer()).byteLength : 0;
  await response.body?.cancel();
  assert(response.status === 200, `status ${response.status}`);
  assert(/^image\//.test(contentType), `content-type ${contentType || "missing"}`);
  assert(bytes > 1000, `image size ${bytes}`);
  assert(/no-store/.test(cacheControl), `cache-control ${cacheControl || "missing"}`);
  return `${contentType}, ${bytes} bytes`;
});

await check("Google reverse lookup returns a gp place", async () => {
  const response = await request("/api/address/reverse?lat=39.1&lon=-84.5");
  assert(response.status === 200, `status ${response.status}`);
  const payload = await readJson(response);
  assert(
    typeof payload.place?.placeId === "string" && payload.place.placeId.startsWith("gp_"),
    "placeId is not Google-prefixed",
  );
  assert(typeof payload.place?.label === "string" && payload.place.label.length > 0, "label missing");
  return payload.place.label;
});

await check("GET / sends security headers", async () => {
  const response = await request("/", { headers: { accept: "text/html" } });
  assert(response.status === 200, `status ${response.status}`);
  for (const header of ["content-security-policy", "x-content-type-options", "referrer-policy", "x-frame-options"]) {
    assert(response.headers.get(header), `missing ${header}`);
  }
  assert(/default-src/.test(response.headers.get("content-security-policy") || ""), "CSP has no default-src");
  await response.body?.cancel?.();
  return "CSP, nosniff, referrer, frame headers present";
});

await check("app shell assets load", async () => {
  const swResponse = await request("/service-worker.js");
  assert(swResponse.status === 200, `service worker status ${swResponse.status}`);
  const swSource = await swResponse.text();
  const shellBlock = swSource.match(/const APP_SHELL = \[([\s\S]*?)\];/);
  assert(shellBlock, "APP_SHELL list missing from service worker");
  const paths = [...shellBlock[1].matchAll(/"(\/[^"]*)"/g)].map((match) => match[1]);
  assert(paths.length >= 10, "APP_SHELL list is too small");
  const failures = [];
  for (const path of paths) {
    const response = await request(path);
    await response.body?.cancel?.();
    if (response.status !== 200) failures.push(`${path}=${response.status}`);
  }
  assert(failures.length === 0, failures.join(", "));
  return `${paths.length} entries`;
});

await check("Android update check and download link work", async () => {
  const latest = await request("/api/app/android/latest");
  assert(latest.status === 200, `latest status ${latest.status}`);
  const payload = await readJson(latest);
  assert(/^v\d+\.\d+\.\d+/.test(payload.tagName || ""), "tagName missing");
  assert(
    /^https:\/\/github\.com\/saappleg\/steadlane\/releases\/download\//.test(payload.downloadUrl || ""),
    "downloadUrl missing",
  );
  const download = await request("/download/android", { redirect: "manual" });
  await download.body?.cancel?.();
  assert([301, 302, 307, 308].includes(download.status), `download status ${download.status}`);
  const location = download.headers.get("location") || "";
  assert(location.includes(payload.tagName), "download redirect does not match the latest release");
  return `${payload.tagName}`;
});

await check("GET /api/bookings/{id}/safety rejects anonymous callers", async () => {
  const response = await request("/api/bookings/00000000-0000-0000-0000-000000000000/safety");
  await response.body?.cancel?.();
  assert(response.status === 401, `expected 401, got ${response.status}`);
  return "401";
});

await check("Quick message endpoint guard matches public config", async () => {
  const configResponse = await request("/api/config");
  assert(configResponse.status === 200, `config status ${configResponse.status}`);
  const config = await readJson(configResponse);
  const response = await request("/api/bookings/00000000-0000-0000-0000-000000000000/messages");
  await response.body?.cancel();
  if (config.rideMessagesEnabled) {
    assert(response.status === 401, `expected 401 for anonymous quick messages, got ${response.status}`);
    return "enabled, anonymous 401";
  }
  assert(response.status === 503, `expected 503 while quick messages are off, got ${response.status}`);
  return "disabled, 503";
});

await check("GET /api/trip-share/bad rejects a bad token", async () => {
  const response = await request("/api/trip-share/bad", { headers: { accept: "text/html, application/json" } });
  await response.body?.cancel?.();
  assert([404, 410].includes(response.status), `expected 404/410, got ${response.status}`);
  return `${response.status}`;
});

await check("GET /api/admin/operations rejects anonymous callers", async () => {
  const response = await request("/api/admin/operations");
  await response.body?.cancel?.();
  assert([401, 403].includes(response.status), `expected 401/403, got ${response.status}`);
  return `${response.status}`;
});

await check("GET /api/account/export rejects anonymous callers", async () => {
  const response = await request("/api/account/export");
  await response.body?.cancel?.();
  assert([401, 403].includes(response.status), `expected 401/403, got ${response.status}`);
  return `${response.status}`;
});

if (includePost) {
  await check("POST /api/client-events rejects an empty body without 5xx", async () => {
    const response = await request("/api/client-events", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        origin: baseUrl.origin,
      },
      body: "{}",
    });
    await response.body?.cancel?.();
    assert(response.status >= 400 && response.status < 500, `expected 4xx, got ${response.status}`);
    return `${response.status}`;
  });
} else {
  skipped += 1;
  console.log("SKIP  POST /api/client-events — use --write or a local base URL to send one invalid request");
}

const failed = results.filter((entry) => !entry.ok);
console.log("");
console.log(`Summary: ${results.length - failed.length} passed, ${failed.length} failed, ${skipped} skipped`);
if (failed.length) {
  for (const entry of failed) console.error(`  - ${entry.name}: ${entry.error}`);
  process.exitCode = 1;
}
