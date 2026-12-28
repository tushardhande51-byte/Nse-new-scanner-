const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

test("Upstox V3 quote response maps exchange-symbol key back to requested NSE instrument key", async () => {
  const source = fs.readFileSync(require("node:path").join(__dirname, "..", "upstox-data.js"), "utf8");
  const instrumentKey = "NSE_EQ|INE848E01016";
  const window = {
    location: { protocol: "https:", hostname: "scanner.example" },
    localStorage: {
      getItem(key) { return key === "tdss_upstox_app_session_v1" ? "a".repeat(64) : null; },
      setItem() {}
    },
    document: { readyState: "loading", addEventListener() {} },
    fetch: async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        status: "success",
        data: {
          "NSE_EQ:ASTRAMICRO": {
            last_price: 1892.5,
            instrument_token: instrumentKey,
            cp: 1860
          }
        }
      })
    }),
    addEventListener() {},
    dispatchEvent() {}
  };
  const context = {
    window, URLSearchParams, AbortController, setTimeout, clearTimeout,
    Date, Promise, Error, Number, Object, String, Array, Math, JSON,
    CustomEvent: function CustomEvent() {}
  };
  vm.runInNewContext(source, context, { filename: "upstox-data.js" });
  const result = await window.TDUpstoxData.quotes([instrumentKey]);
  assert.equal(result.ok, true);
  assert.equal(result.data[instrumentKey].ltp, 1892.5);
  assert.equal(result.data["NSE_EQ:ASTRAMICRO"].ltp, 1892.5);
  assert.equal(result.data[instrumentKey].prev_close, 1860);
});
