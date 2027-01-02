"use strict";

const { getExecutorReadiness } = require("./contract");

module.exports = function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ ok: false, error: "METHOD_NOT_ALLOWED" });
  }
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");
  const readiness = getExecutorReadiness(process.env);
  return res.status(200).json({
    ok: true,
    executorConfigured: readiness.configured,
    executionAvailable: readiness.executionAvailable,
    missingConfiguration: readiness.missing,
    blocker: readiness.blocker
  });
};
