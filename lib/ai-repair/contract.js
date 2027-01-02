"use strict";

const ALLOWED_CATEGORIES = new Set([
  "ui_text_guard",
  "null_guard",
  "safe_selector_guard",
  "error_handling_guard",
  "test_only",
  "diagnostic_logging"
]);

const MAX_FILES = 3;
const MAX_CHANGED_LINES = 200;

function validateRepairRequest(input) {
  const errors = [];
  const value = input && typeof input === "object" ? input : {};
  const id = typeof value.id === "string" ? value.id.trim() : "";
  const category = typeof value.category === "string" ? value.category.trim() : "";
  const paths = Array.isArray(value.paths) ? value.paths : [];
  const requiredTests = Array.isArray(value.requiredTests) ? value.requiredTests : [];
  const changedLines = Number(value.changedLines);

  if (!/^[a-zA-Z0-9][a-zA-Z0-9._:-]{2,79}$/.test(id)) errors.push("INVALID_PROPOSAL_ID");
  if (!ALLOWED_CATEGORIES.has(category)) errors.push("CATEGORY_NOT_ALLOWLISTED");
  if (!paths.length || paths.length > MAX_FILES) errors.push("INVALID_FILE_COUNT");
  for (const path of paths) {
    if (typeof path !== "string" ||
        !/^td-stock-scanner\/[a-zA-Z0-9_./-]+\.(?:js|html|css|cjs)$/.test(path) ||
        path.includes("..") ||
        path.startsWith("/") ||
        /(^|\/)(?:api|android|strategy|trading|auth|broker|migrations)(?:\/|$)/i.test(path)) {
      errors.push("PATH_NOT_ALLOWLISTED");
      break;
    }
  }
  if (!Number.isInteger(changedLines) || changedLines < 1 || changedLines > MAX_CHANGED_LINES) {
    errors.push("CHANGED_LINE_LIMIT");
  }
  if (!requiredTests.length || requiredTests.length > 10 ||
      requiredTests.some(test => typeof test !== "string" || !test.trim() || test.length > 120)) {
    errors.push("REQUIRED_TESTS_MISSING_OR_INVALID");
  }

  return {
    ok: errors.length === 0,
    errors: [...new Set(errors)],
    limits: { maxFiles: MAX_FILES, maxChangedLines: MAX_CHANGED_LINES }
  };
}

function getExecutorReadiness(env) {
  const source = env || {};
  const required = [
    "TD_REPAIR_EXECUTOR_ENABLED",
    "TD_REPAIR_EXECUTOR_SECRET",
    "GITHUB_APP_ID",
    "GITHUB_APP_PRIVATE_KEY",
    "GITHUB_APP_INSTALLATION_ID",
    "TD_REPAIR_ALLOWED_REPO"
  ];
  const missing = required.filter(name => !source[name]);
  if (source.TD_REPAIR_EXECUTOR_ENABLED !== "true" && !missing.includes("TD_REPAIR_EXECUTOR_ENABLED")) {
    missing.push("TD_REPAIR_EXECUTOR_ENABLED");
  }
  return {
    configured: missing.length === 0,
    missing,
    executionAvailable: false,
    blocker: "USER_AUTH_NOT_INTEGRATED"
  };
}

module.exports = { validateRepairRequest, getExecutorReadiness, ALLOWED_CATEGORIES };
