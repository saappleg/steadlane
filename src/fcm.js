const textEncoder = new TextEncoder();

function base64UrlEncode(bytes) {
  let binary = "";
  const view = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  for (let i = 0; i < view.length; i++) binary += String.fromCharCode(view[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function pemToArrayBuffer(pem) {
  const cleaned = String(pem || "")
    .replace(/-----BEGIN PRIVATE KEY-----/g, "")
    .replace(/-----END PRIVATE KEY-----/g, "")
    .replace(/\s+/g, "");
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function parseServiceAccount(env) {
  const raw = env?.FCM_SERVICE_ACCOUNT_JSON;
  if (typeof raw !== "string" || raw.trim().length < 20) return null;
  try {
    const parsed = JSON.parse(raw);
    if (
      typeof parsed?.project_id === "string" &&
      typeof parsed?.client_email === "string" &&
      typeof parsed?.private_key === "string" &&
      parsed.private_key.includes("PRIVATE KEY")
    ) {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

export function fcmConfigured(env) {
  return Boolean(parseServiceAccount(env));
}

const accessTokenCache = new Map();

async function getAccessToken(account) {
  const cacheKey = `${account.client_email}|${account.project_id}`;
  const cached = accessTokenCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now() + 60_000) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(textEncoder.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claim = base64UrlEncode(
    textEncoder.encode(
      JSON.stringify({
        iss: account.client_email,
        scope: "https://www.googleapis.com/auth/firebase.messaging",
        aud: "https://oauth2.googleapis.com/token",
        iat: now,
        exp: now + 3600,
      }),
    ),
  );
  const signingInput = `${header}.${claim}`;
  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    pemToArrayBuffer(account.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign("RSASSA-PKCS1-v1_5", cryptoKey, textEncoder.encode(signingInput)),
  );
  const assertion = `${signingInput}.${base64UrlEncode(signature)}`;

  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
      assertion,
    }),
  });
  if (!response.ok) return null;
  const data = await response.json().catch(() => null);
  const token = typeof data?.access_token === "string" && data.access_token ? data.access_token : null;
  if (!token) return null;
  const expiresIn = Number(data?.expires_in);
  const lifetimeSeconds = Number.isFinite(expiresIn) && expiresIn > 60 ? expiresIn : 3600;
  accessTokenCache.set(cacheKey, { token, expiresAt: Date.now() + (lifetimeSeconds - 300) * 1000 });
  return token;
}

export async function sendFcmMessage(env, token, payload) {
  const account = parseServiceAccount(env);
  if (!account || typeof token !== "string" || token.trim().length < 12) {
    return { ok: false, status: 0, stale: false };
  }
  const accessToken = await getAccessToken(account);
  if (!accessToken) return { ok: false, status: 0, stale: false };

  const title = typeof payload?.title === "string" ? payload.title : "Steadlane ride update";
  const body = typeof payload?.body === "string" ? payload.body : "Open Steadlane to check your ride.";
  const tag = typeof payload?.tag === "string" ? payload.tag : "steadlane-ride-status";
  const url = typeof payload?.url === "string" ? payload.url : "/#ride-tracking-section";
  const bookingId = typeof payload?.bookingId === "string" && payload.bookingId ? payload.bookingId : "";
  const data = { title, body, tag, url, ...(bookingId ? { bookingId } : {}) };

  const response = await fetch(
    `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(account.project_id)}/messages:send`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        message: {
          token: token.trim(),
          notification: { title, body },
          data,
          android: {
            priority: "HIGH",
            notification: {
              channel_id: "steadlane_ride_updates",
              tag,
            },
          },
        },
      }),
    },
  );
  const stale = response.status === 404 || response.status === 410;
  let errorCode = "";
  if (!response.ok && !stale) {
    try {
      const errBody = await response.json();
      errorCode = JSON.stringify(errBody);
    } catch {
      errorCode = "";
    }
  }
  return {
    ok: response.ok,
    status: response.status,
    stale: stale || errorCode.includes("UNREGISTERED"),
  };
}
