module.exports = async function handler(req, res) {
  const origin = String(req.headers.origin || "");
  if (origin === "https://localhost" || origin === "capacitor://localhost") {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "X-TD-Fyers-Session");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  }
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return res.status(405).json({ error: "Method not allowed" }); }
  const symbol = String(req.query.symbol || "");
  const strikecount = Math.min(50, Math.max(1, Number(req.query.strikecount || 5)));
  if (!/^(NSE|BSE):[A-Z0-9&_-]+-(EQ|INDEX)$/.test(symbol)) return res.status(400).json({ error: "Provide a valid underlying symbol, e.g. NSE:SBIN-EQ" });
  const appId = process.env.FYERS_APP_ID, redisUrl = process.env.KV_REST_API_URL, redisToken = process.env.KV_REST_API_TOKEN;
  if (!appId || !redisUrl || !redisToken) return res.status(503).json({ error: "Market data is not configured" });
  try {
    const appSession = String(req.headers["x-td-fyers-session"] || "");
    if (!/^[a-f0-9]{64}$/.test(appSession)) return res.status(401).json({ error: "Connect FYERS from TD Stock Scanner first." });
    const stored = await fetch(redisUrl, { method: "POST", headers: { Authorization: `Bearer ${redisToken}`, "Content-Type": "application/json" }, body: JSON.stringify(["GET", `td:fyers:app_session:${appSession}`]) });
    const storedJson = await stored.json(), sessionId = storedJson.result || "";
    if (!/^[a-f0-9]{64}$/.test(sessionId)) return res.status(401).json({ error: "FYERS session expired. Login again." });
    const tokenResult = await fetch(redisUrl, { method: "POST", headers: { Authorization: `Bearer ${redisToken}`, "Content-Type": "application/json" }, body: JSON.stringify(["GET", `td:fyers:session:${sessionId}`]) });
    const tokenJson = await tokenResult.json(), accessToken = tokenJson.result;
    if (!tokenResult.ok || !accessToken) return res.status(401).json({ error: "FYERS session expired. Login again." });
    const url = new URL("https://api-t1.fyers.in/data/options-chain-v3");
    url.searchParams.set("symbol", symbol); url.searchParams.set("strikecount", String(strikecount)); url.searchParams.set("greeks", "1");
    if (req.query.timestamp) url.searchParams.set("timestamp", String(req.query.timestamp));
    const response = await fetch(url, { headers: { Authorization: `${appId}:${accessToken}` } });
    const data = await response.json(); res.setHeader("Cache-Control", "no-store");
    return res.status(response.status).json(data);
  } catch (e) { return res.status(502).json({ error: "Unable to retrieve FYERS option chain" }); }
};