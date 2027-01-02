"use strict";

function getBearerToken(req) {
  const header = req && req.headers && (req.headers.authorization || req.headers.Authorization);
  const match = typeof header === "string" ? header.match(/^Bearer\\s+([^\\s]+)$/i) : null;
  return match ? match[1] : "";
}

/**
 * Verify the access token against Supabase Auth (never decode/trust a JWT locally)
 * and compare the verified auth user UUID with the server-only owner allowlist.
 */
async function authorizeOwner(req, env, fetchImpl) {
  const source = env || process.env;
  const supabaseUrl = String(source.SUPABASE_URL || "").replace(/\\/$/, "");
  const anonKey = source.SUPABASE_PUBLISHABLE_KEY || source.SUPABASE_ANON_KEY || "";
  const ownerId = String(source.TD_AI_AGENT_OWNER_USER_ID || "").trim();
  const enabled = source.TD_AI_AGENT_ENABLED === "true";

  if (!enabled || !supabaseUrl || !anonKey || !ownerId) {
    return { ok: false, status: 503, error: "OWNER_GATE_NOT_CONFIGURED" };
  }

  const token = getBearerToken(req);
  if (!token) return { ok: false, status: 401, error: "OWNER_AUTH_REQUIRED" };

  const doFetch = fetchImpl || (typeof fetch === "function" ? fetch : null);
  if (!doFetch) return { ok: false, status: 503, error: "AUTH_VERIFICATION_UNAVAILABLE" };

  try {
    const response = await doFetch(supabaseUrl + "/auth/v1/user", {
      method: "GET",
      headers: { apikey: anonKey, Authorization: "Bearer " + token, Accept: "application/json" }
    });
    if (!response || !response.ok) {
      return { ok: false, status: 401, error: "INVALID_OR_EXPIRED_SESSION" };
    }
    const user = await response.json();
    if (!user || typeof user.id !== "string") {
      return { ok: false, status: 401, error: "INVALID_OR_EXPIRED_SESSION" };
    }
    if (user.id !== ownerId) {
      return { ok: false, status: 403, error: "AI_AGENT_OWNER_ONLY" };
    }
    return { ok: true, userId: user.id };
  } catch (_) {
    return { ok: false, status: 503, error: "AUTH_VERIFICATION_UNAVAILABLE" };
  }
}

module.exports = { authorizeOwner, getBearerToken };
