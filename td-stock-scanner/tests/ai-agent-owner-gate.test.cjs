"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { authorizeOwner, getBearerToken } = require("../../lib/ai-repair/authorize");

const env = {
  TD_AI_AGENT_ENABLED: "true",
  TD_AI_AGENT_OWNER_USER_ID: "owner-uuid",
  SUPABASE_URL: "https://project.supabase.co/",
  SUPABASE_PUBLISHABLE_KEY: "sb_publishable_test"
};

function request(token) {
  return { headers: token ? { authorization: "Bearer " + token } : {} };
}

test("extracts bearer token only from Authorization header", () => {
  assert.equal(getBearerToken(request("valid-token")), "valid-token");
  assert.equal(getBearerToken({ headers: { authorization: "Basic abc" } }), "");
  assert.equal(getBearerToken({ headers: {} }), "");
});

test("fails closed when owner gate configuration is incomplete or disabled", async () => {
  const result = await authorizeOwner(request("token"), { ...env, TD_AI_AGENT_ENABLED: "false" }, async () => { throw new Error("must not call"); });
  assert.equal(result.error, "OWNER_GATE_NOT_CONFIGURED");
});

test("requires an authenticated bearer session", async () => {
  const result = await authorizeOwner(request(""), env, async () => { throw new Error("must not call"); });
  assert.equal(result.status, 401);
  assert.equal(result.error, "OWNER_AUTH_REQUIRED");
});

test("verifies the session with Supabase and accepts only the allowlisted owner UUID", async () => {
  let called = false;
  const result = await authorizeOwner(request("valid"), env, async (url, options) => {
    called = true;
    assert.equal(url, "https://project.supabase.co/auth/v1/user");
    assert.equal(options.headers.apikey, "sb_publishable_test");
    assert.equal(options.headers.Authorization, "Bearer valid");
    return { ok: true, json: async () => ({ id: "owner-uuid" }) };
  });
  assert.equal(called, true);
  assert.equal(result.ok, true);
});

test("rejects another authenticated user even when the session is valid", async () => {
  const result = await authorizeOwner(request("valid"), env, async () => ({
    ok: true, json: async () => ({ id: "another-user-uuid" })
  }));
  assert.equal(result.status, 403);
  assert.equal(result.error, "AI_AGENT_OWNER_ONLY");
});

test("rejects invalid and expired Supabase sessions", async () => {
  const result = await authorizeOwner(request("expired"), env, async () => ({ ok: false, json: async () => ({}) }));
  assert.equal(result.status, 401);
  assert.equal(result.error, "INVALID_OR_EXPIRED_SESSION");
});

test("does not leak owner UUID in authorization results", async () => {
  const result = await authorizeOwner(request("valid"), env, async () => ({
    ok: true, json: async () => ({ id: "another-user-uuid" })
  }));
  assert.equal(JSON.stringify(result).includes("owner-uuid"), false);
});


test("uses only a verified Supabase identity and trims the configured project URL", async () => {
  let requestedUrl = "";
  const result = await authorizeOwner(request("valid"), env, async url => {
    requestedUrl = url;
    return { ok: true, json: async () => ({ id: "owner-uuid" }) };
  });
  assert.equal(requestedUrl, "https://project.supabase.co/auth/v1/user");
  assert.equal(result.ok, true);
});

// CI trigger: owner-only access regression suite.
