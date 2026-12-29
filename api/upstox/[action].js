// Vercel root API route: forward /api/upstox/:action to the shared Upstox handler.
module.exports = require("../../td-stock-scanner/api/upstox/[action].js");
