const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "..", "index.html"), "utf8");

test("Positional background task stores only compact metadata", () => {
  const match = source.match(/TDBackgroundTasks\?\.begin\("positional-"[^;]+;/);
  assert.ok(match, "Positional task begin call exists");
  assert.match(match[0], /universeSize:universe\.length/);
  assert.doesNotMatch(match[0], /universe:/, "500-stock universe must not be duplicated in localStorage task registry");
});

test("Background dispatcher rebuilds Positional universe from durable checkpoint", () => {
  assert.match(source, /if\(scanner==="positional"\)return true/);
  assert.match(source, /tdss_positional_fyers_checkpoint_v2/);
  assert.match(source, /saved\?\.universe_key/);
  assert.match(source, /key\.startsWith\(provider\+":"/);
  assert.match(source, /scanPositionalUniverse\(positionalUniverse,onProgress,provider\)/);
});
