"use strict";
// Root Vercel API route for the secure Upstox OAuth handler.
// Keep the implementation in the app source folder, but expose it at /api/upstox/:action.
const handler = require("../../td-stock-scanner/api/upstox/[action].js");
module.exports = async function upstoxRoute(req, res) {
  return handler(req, res);
};
