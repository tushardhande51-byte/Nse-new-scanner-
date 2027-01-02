"use strict";

const { authorizeOwner } = require("./authorize");

module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store, max-age=0");
  res.setHeader("Pragma", "no-cache");
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ ok: false, authorized: false, error: "METHOD_NOT_ALLOWED" });
  }
  const result = await authorizeOwner(req, process.env);
  if (!result.ok) {
    return res.status(result.status).json({ ok: false, authorized: false, error: result.error });
  }
  return res.status(200).json({ ok: true, authorized: true });
};
