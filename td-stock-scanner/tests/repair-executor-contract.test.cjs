"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { validateRepairRequest, getExecutorReadiness } = require("../../lib/ai-repair/contract");

const valid = {
  id: "repair-null-guard-001",
  category: "null_guard",
  paths: ["td-stock-scanner/ai-control-center.js"],
  changedLines: 12,
  requiredTests: ["node --test td-stock-scanner/tests/*.test.cjs"]
};

test("accepts a bounded low-risk repair request", () => {
  assert.equal(validateRepairRequest(valid).ok, true);
});

test("rejects strategy and broker categories", () => {
  const result = validateRepairRequest({ ...valid, category: "trading_strategy" });
  assert.equal(result.ok, false);
  assert.ok(result.errors.includes("CATEGORY_NOT_ALLOWLISTED"));
});

test("rejects paths outside the application source allowlist", () => {
  const result = validateRepairRequest({ ...valid, paths: ["api/fyers/login.js"] });
  assert.equal(result.ok, false);
  assert.ok(result.errors.includes("PATH_NOT_ALLOWLISTED"));
});

test("rejects traversal paths and excessive scope", () => {
  assert.equal(validateRepairRequest({ ...valid, paths: ["td-stock-scanner/../api/fyers/login.js"] }).ok, false);
  assert.equal(validateRepairRequest({ ...valid, changedLines: 201 }).ok, false);
  assert.equal(validateRepairRequest({ ...valid, paths: [
    "td-stock-scanner/a.js", "td-stock-scanner/b.js", "td-stock-scanner/c.js", "td-stock-scanner/d.js"
  ] }).ok, false);
});

test("executor remains unavailable until server configuration and identity integration exist", () => {
  const readiness = getExecutorReadiness({
    TD_REPAIR_EXECUTOR_ENABLED: "true",
    TD_REPAIR_EXECUTOR_SECRET: "present",
    GITHUB_APP_ID: "present",
    GITHUB_APP_PRIVATE_KEY: "present",
    GITHUB_APP_INSTALLATION_ID: "present",
    TD_REPAIR_ALLOWED_REPO: "owner/repo"
  });
  assert.equal(readiness.configured, true);
  assert.equal(readiness.executionAvailable, false);
  assert.equal(readiness.blocker, "USER_AUTH_NOT_INTEGRATED");
});

test("missing server configuration is reported by name only", () => {
  const readiness = getExecutorReadiness({});
  assert.equal(readiness.configured, false);
  assert.ok(readiness.missing.includes("GITHUB_APP_PRIVATE_KEY"));
  assert.equal(JSON.stringify(readiness).includes("PRIVATE KEY"), false);
});
