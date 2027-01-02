"use strict";

const { getExecutorReadiness, validateRepairRequest } = require("./contract");

module.exports = function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, error: "METHOD_NOT_ALLOWED" });
  }

  const readiness = getExecutorReadiness(process.env);
  if (!readiness.configured) {
    return res.status(503).json({
      ok: false,
      error: "REPAIR_EXECUTOR_NOT_CONFIGURED",
      missingConfiguration: readiness.missing,
      sourceChangesApplied: false
    });
  }

  const validation = validateRepairRequest(req.body);
  if (!validation.ok) {
    return res.status(400).json({
      ok: false,
      error: "REPAIR_REQUEST_REJECTED",
      reasons: validation.errors,
      sourceChangesApplied: false
    });
  }

  // Deliberately fail closed: this repository does not yet have a verified
  // per-user identity/session provider. A shared browser secret is not safe.
  return res.status(501).json({
    ok: false,
    error: "USER_AUTH_NOT_INTEGRATED",
    message: "No source changes were made. Connect a verified per-user authentication provider before enabling execution.",
    sourceChangesApplied: false
  });
};
