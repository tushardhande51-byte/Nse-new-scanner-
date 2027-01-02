"use strict";

const { getExecutorReadiness } = require("./contract");
const { authorizeOwner } = require("./authorize");

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ ok: false, error: "METHOD_NOT_ALLOWED" });
  }
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");

  const owner = await authorizeOwner(req, process.env);
  if (!owner.ok) {
    return res.status(owner.status).json({ ok: false, error: owner.error, executionAvailable: false });
  }

  const readiness = getExecutorReadiness(process.env);
  return res.status(200).json({
    ok: true,
    authorized: true,
    executorConfigured: readiness.configured,
    executionAvailable: false,
    missingConfiguration: readiness.missing,
    blocker: "SECURE_EXECUTOR_NOT_READY"
  });
};
