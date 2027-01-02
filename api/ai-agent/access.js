"use strict";

const { authorizeOwner } = require("../../lib/ai-repair/authorize");

const ALLOWED_ORIGINS = new Set([
  "https://td-stock-scanner.vercel.app",
  "https://localhost",
  "http://localhost",
  "http://localhost:3000",
  "capacitor://localhost"
]);

module.exports = async function handler(req, res) {
  const origin = String((req.headers && req.headers.origin) || "");
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Vary", "Origin");

  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
    res.setHeader("Access-Control-Max-Age", "600");
  }

  if (req.method === "OPTIONS") {
    if (origin && !ALLOWED_ORIGINS.has(origin)) {
      return res.status(403).json({ ok: false, authorized: false, error: "ORIGIN_NOT_ALLOWED" });
    }
    return res.status(204).end();
  }

  if (req.method !== "GET") {
    res.setHeader("Allow", "GET, OPTIONS");
    return res.status(405).json({ ok: false, authorized: false, error: "METHOD_NOT_ALLOWED" });
  }
  const result = await authorizeOwner(req, process.env);
  if (!result.ok) {
    return res.status(result.status).json({ ok: false, authorized: false, error: result.error });
  }
  return res.status(200).json({ ok: true, authorized: true });
};
