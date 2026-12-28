import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import test from "node:test";
import { fcmConfigured, sendFcmMessage } from "../src/fcm.js";

function serviceAccountEnv() {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" });
  return {
    FCM_SERVICE_ACCOUNT_JSON: JSON.stringify({
      project_id: "steadlane-test",
      client_email: `fcm-${Date.now()}-${Math.random().toString(16).slice(2)}@steadlane-test.iam.gserviceaccount.com`,
      private_key: pem,
    }),
  };
}

test("FCM access tokens are cached per service account and reused for later messages", async (t) => {
  const env = serviceAccountEnv();
  assert.equal(fcmConfigured(env), true);
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    calls.push(url.href);
    if (url.href === "https://oauth2.googleapis.com/token") {
      assert.match(
        new URLSearchParams(init.body).get("assertion") || "",
        /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/,
      );
      return new Response(JSON.stringify({ access_token: "fcm-access-token", expires_in: 3600 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.hostname === "fcm.googleapis.com") {
      assert.equal(new Headers(init.headers).get("authorization"), "Bearer fcm-access-token");
      assert.equal(JSON.parse(init.body).message.token, "device-token-1234567890");
      assert.equal(JSON.parse(init.body).message.data.bookingId, "22222222-2222-4222-8222-222222222222");
      return new Response(JSON.stringify({ name: "projects/steadlane-test/messages/1" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    assert.fail(`Unexpected fetch: ${url.href}`);
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  const payload = {
    title: "Ride update", body: "Driver arrived", tag: "ride-1", url: "/#ride-tracking-section",
    bookingId: "22222222-2222-4222-8222-222222222222",
  };
  assert.deepEqual(await sendFcmMessage(env, "device-token-1234567890", payload), { ok: true, status: 200, stale: false });
  assert.deepEqual(await sendFcmMessage(env, "device-token-1234567890", payload), { ok: true, status: 200, stale: false });
  assert.equal(calls.filter((value) => value === "https://oauth2.googleapis.com/token").length, 1);
  assert.equal(calls.filter((value) => value.startsWith("https://fcm.googleapis.com/")).length, 2);
});

test("FCM token endpoint failures are not cached and the send fails closed", async (t) => {
  const env = serviceAccountEnv();
  let tokenCalls = 0;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    tokenCalls += 1;
    assert.equal(new URL(input).href, "https://oauth2.googleapis.com/token");
    return new Response("unavailable", { status: 503 });
  };
  t.after(() => { globalThis.fetch = originalFetch; });
  assert.deepEqual(await sendFcmMessage(env, "device-token-1234567890", { title: "x" }), { ok: false, status: 0, stale: false });
  assert.deepEqual(await sendFcmMessage(env, "device-token-1234567890", { title: "x" }), { ok: false, status: 0, stale: false });
  assert.equal(tokenCalls, 2);
});
