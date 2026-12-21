const textEncoder = new TextEncoder();

function base64UrlEncode(bytes) {
  let binary = "";
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < view.length; i++) binary += String.fromCharCode(view[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlDecode(value) {
  const padded = String(value || "").replace(/-/g, "+").replace(/_/g, "/");
  const mod = padded.length % 4;
  const normalized = mod ? padded + "=".repeat(4 - mod) : padded;
  const binary = atob(normalized);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function concatBytes(...arrays) {
  const total = arrays.reduce((sum, arr) => sum + arr.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const arr of arrays) {
    out.set(arr, offset);
    offset += arr.length;
  }
  return out;
}

async function hkdf(salt, ikm, info, length) {
  const key = await crypto.subtle.importKey("raw", ikm, { name: "HKDF" }, false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt, info },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
}

async function encryptWebPushPayload(subscription, payloadString) {
  const clientPublicRaw = base64UrlDecode(subscription.p256dh);
  const authSecret = base64UrlDecode(subscription.auth);
  const clientKey = await crypto.subtle.importKey(
    "raw",
    clientPublicRaw,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    [],
  );

  const serverKeys = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"],
  );
  const serverPublicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", serverKeys.publicKey));
  const sharedSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: clientKey }, serverKeys.privateKey, 256),
  );

  const salt = crypto.getRandomValues(new Uint8Array(16));
  const keyInfo = concatBytes(textEncoder.encode("WebPush: info\0"), clientPublicRaw, serverPublicRaw);
  const ikm = await hkdf(authSecret, sharedSecret, keyInfo, 32);
  const cek = await hkdf(salt, ikm, textEncoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(salt, ikm, textEncoder.encode("Content-Encoding: nonce\0"), 12);

  const plaintext = concatBytes(textEncoder.encode(payloadString), new Uint8Array([0x02]));
  const aesKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aesKey, plaintext),
  );

  const rs = new Uint8Array([0x00, 0x00, 0x10, 0x00]); // 4096 bytes
  const idlen = new Uint8Array([serverPublicRaw.length]);
  return concatBytes(salt, rs, idlen, serverPublicRaw, ciphertext);
}

async function createVapidAuthHeader(endpoint, env) {
  const pub = String(env.VAPID_PUBLIC_KEY || "").trim();
  const privRaw = String(env.VAPID_PRIVATE_KEY || "").trim();
  const subject = String(env.VAPID_SUBJECT || "mailto:support@steadlane.now").trim();
  if (!pub || !privRaw) return null;

  const audience = new URL(endpoint).origin;
  const header = base64UrlEncode(textEncoder.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payload = base64UrlEncode(
    textEncoder.encode(
      JSON.stringify({
        aud: audience,
        exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60,
        sub: subject,
      }),
    ),
  );
  const signingInput = `${header}.${payload}`;
  const jwk = JSON.parse(privRaw);
  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      key,
      textEncoder.encode(signingInput),
    ),
  );
  const jwt = `${signingInput}.${base64UrlEncode(signature)}`;
  return `vapid t=${jwt}, k=${pub}`;
}

export function webPushConfigured(env) {
  return Boolean(
    typeof env?.VAPID_PUBLIC_KEY === "string" &&
      env.VAPID_PUBLIC_KEY.trim().length > 20 &&
      typeof env?.VAPID_PRIVATE_KEY === "string" &&
      env.VAPID_PRIVATE_KEY.trim().length > 20,
  );
}

export async function sendWebPushMessage(env, subscription, payload) {
  if (!subscription?.endpoint || subscription.platform !== "web_push") {
    return { ok: false, status: 0, stale: false };
  }
  const authorization = await createVapidAuthHeader(subscription.endpoint, env);
  if (!authorization) return { ok: false, status: 0, stale: false };
  const body = await encryptWebPushPayload(subscription, JSON.stringify(payload));
  const response = await fetch(subscription.endpoint, {
    method: "POST",
    headers: {
      Authorization: authorization,
      "Content-Type": "application/octet-stream",
      "Content-Encoding": "aes128gcm",
      TTL: "3600",
      Urgency: "high",
    },
    body,
  });
  return {
    ok: response.ok,
    status: response.status,
    stale: response.status === 404 || response.status === 410,
  };
}
