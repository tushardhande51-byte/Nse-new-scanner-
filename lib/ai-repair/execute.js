"use strict";

const { getExecutorReadiness, validateRepairRequest } = require("./contract");
const { authorizeOwner } = require("./authorize");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");

  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ ok: false, error: "METHOD_NOT_ALLOWED", sourceChangesApplied: false });
  }

  // Enforce owner identity before revealing executor state or validating a proposal.
  const owner = await authorizeOwner(req, process.env);
  if (!owner.ok) {
    return res.status(owner.status).json({ ok: false, error: owner.error, sourceChangesApplied: false });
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

  // Owner authentication is now verified, but source execution remains disabled
  // until the isolated GitHub App executor and explicit approval workflow are wired.
  return res.status(501).json({
    ok: false,
    error: "SECURE_EXECUTOR_NOT_READY",
    message: "Owner verified. No source changes were made; secure isolated execution is not enabled yet.",
    sourceChangesApplied: false
  });
};
