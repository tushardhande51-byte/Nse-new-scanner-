"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

const handler = require("../../api/fyers/[action].js");

test("FYERS consolidated route loads all allowlisted handler modules", () => {
  assert.equal(typeof handler, "function");
});

test("unknown FYERS actions return 404 without invoking a handler", async () => {
  const headers = {};
  const response = {
    statusCode: 200,
    setHeader(name, value) { headers[name] = value; return this; },
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.payload = payload; return this; }
  };
  await handler({ method: "GET", query: { action: "../login" }, headers: {} }, response);
  assert.equal(response.statusCode, 404);
  assert.equal(response.payload.error, "Unknown FYERS API action");
  assert.equal(headers["Cache-Control"], "no-store");
});
