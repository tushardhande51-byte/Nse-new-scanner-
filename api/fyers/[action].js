"use strict";

// One Vercel Function dispatches all /api/fyers/:action routes.
// Handler modules live outside /api so they are not counted as separate Functions.
const HANDLERS = Object.freeze({
  "app-session": require("../../lib/fyers/app-session"),
  callback: require("../../lib/fyers/callback"),
  history: require("../../lib/fyers/history"),
  login: require("../../lib/fyers/login"),
  logout: require("../../lib/fyers/logout"),
  "option-chain": require("../../lib/fyers/option-chain"),
  quotes: require("../../lib/fyers/quotes"),
  search: require("../../lib/fyers/search"),
  "socket-token": require("../../lib/fyers/socket-token"),
  universe: require("../../lib/fyers/universe")
});

module.exports = async function handler(req, res) {
  const action = String((req.query && req.query.action) || "").toLowerCase();
  const selected = HANDLERS[action];
  if (!selected) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(404).json({ error: "Unknown FYERS API action" });
  }
  return selected(req, res);
};
