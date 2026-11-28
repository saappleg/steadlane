import test from "node:test";
import assert from "node:assert/strict";
import worker from "../worker/index.js";

function env(overrides = {}) {
  return {
    BOOKING_ENABLED: "false",
    ASSETS: { fetch: async () => new Response("asset") },
    DB: { prepare() { throw new Error("D1 should not be reached for this request"); } },
    ...overrides,
  };
}

test("serves non-API paths through the static asset binding", async () => {
  const response = await worker.fetch(new Request("https://steadlane.test/"), env());
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "asset");
});

test("booking API stays disabled by default", async () => {
  const response = await worker.fetch(new Request("https://steadlane.test/api/quote"), env());
  assert.equal(response.status, 503);
  assert.deepEqual(await response.json(), { error: "Booking service not enabled" });
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("enabled API rejects methods other than POST", async () => {
  const response = await worker.fetch(new Request("https://steadlane.test/api/quote"), env({ BOOKING_ENABLED: "true" }));
  assert.equal(response.status, 405);
});

test("enabled API rejects cross-origin requests", async () => {
  const response = await worker.fetch(new Request("https://steadlane.test/api/quote", {
    method: "POST",
    headers: { Origin: "https://attacker.test", "Content-Type": "application/json" },
    body: "{}",
  }), env({ BOOKING_ENABLED: "true" }));
  assert.equal(response.status, 403);
});

test("enabled API requires JSON before processing a request", async () => {
  const response = await worker.fetch(new Request("https://steadlane.test/api/quote", {
    method: "POST",
    headers: { Origin: "https://steadlane.test", "Content-Type": "text/plain" },
    body: "{}",
  }), env({ BOOKING_ENABLED: "true" }));
  assert.equal(response.status, 415);
});

test("enabled API enforces the request byte limit", async () => {
  const body = JSON.stringify({ value: "x".repeat(9000) });
  const response = await worker.fetch(new Request("https://steadlane.test/api/quote", {
    method: "POST",
    headers: { Origin: "https://steadlane.test", "Content-Type": "application/json" },
    body,
  }), env({ BOOKING_ENABLED: "true" }));
  assert.equal(response.status, 413);
});

test("enabled API does not expose unknown API routes", async () => {
  const response = await worker.fetch(new Request("https://steadlane.test/api/private", {
    method: "POST",
    headers: { Origin: "https://steadlane.test", "Content-Type": "application/json" },
    body: "{}",
  }), env({ BOOKING_ENABLED: "true" }));
  assert.equal(response.status, 404);
});
