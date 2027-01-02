"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const authPath = path.join(__dirname, "..", "td-auth.js");
const htmlPath = path.join(__dirname, "..", "index.html");
const auth = fs.readFileSync(authPath, "utf8");
const html = fs.readFileSync(htmlPath, "utf8");

test("email/password auth uses Supabase signInWithPassword and signUp", () => {
  assert.match(auth, /signInWithPassword/);
  assert.match(auth, /auth\.signUp/);
  assert.match(auth, /TDSupabaseClient=client/);
});

test("password validation rejects passwords shorter than eight characters", () => {
  assert.match(auth, /password\.length<8/);
});

test("Demo Mode is explicit and scoped to the current browser session", () => {
  assert.match(auth, /sessionStorage\.setItem\(DEMO_KEY/);
  assert.match(auth, /Continue in Demo Mode|tdAuthDemo/);
  assert.match(auth, /tdss_demo_mode_v1/);
});

test("AI Agent visibility requires a server-confirmed authenticated session", () => {
  assert.match(auth, /TD_API_BASE_URL\+"\/api\/ai-agent\/access"/);\n  assert.match(auth, /https:\/\/td-stock-scanner\\.vercel\\.app/);
  assert.match(auth, /payload\.authorized===true/);
  assert.match(html, /tdAuthGate/);
  assert.match(html, /td-auth\.js/);
});

test("client contains no service role or secret key", () => {
  assert.doesNotMatch(auth, /service_role|sb_secret_/i);
});


test("AI Agent is hidden in Demo Mode, on sign-out, and when no session exists", () => {
  assert.match(auth, /function hideAgentEntry\(\)/);
  assert.match(auth, /function enterDemo\(\)\{\s*hideAgentEntry\(\)/);
  assert.match(auth, /else\{\s*hideAgentEntry\(\)/);
  assert.match(auth, /client\.auth\.signOut\(\);hideAgentEntry\(\)/);
});

test("stale owner access responses cannot reveal the AI Agent after a session change", () => {
  assert.match(auth, /let agentVisibilityRequest=0/);
  assert.match(auth, /requestId===agentVisibilityRequest&&response\.ok/);
});
