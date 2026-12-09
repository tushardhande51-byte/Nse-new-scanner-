module.exports = async function handler(req, res) {
  const origin = String(req.headers.origin || "");
  if (origin === "https://localhost" || origin === "capacitor://localhost") {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "X-TD-Fyers-Session");
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  }
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const { symbol, resolution, range_from, range_to } = req.query;
  const allowed = new Set(["1","2","3","5","10","15","20","30","60","120","240","D","1D","1W","1M"]);
  if (!symbol || !/^(NSE|BSE):[A-Z0-9&_-]+-EQ$/.test(String(symbol)) ||
      !allowed.has(String(resolution)) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(String(range_from)) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(String(range_to))) {
    return res.status(400).json({ error: "Required: symbol=NSE:SBIN-EQ, resolution=5|15|60|D|1W|1M, range_from and range_to as YYYY-MM-DD" });
  }
  const start = Date.parse(String(range_from) + "T00:00:00Z");
  const end = Date.parse(String(range_to) + "T00:00:00Z");
  const maxDays = ["D","1D","1W","1M"].includes(String(resolution)) ? 366 : 100;
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || (end-start)/86400000 > maxDays) {
    return res.status(400).json({ error: `Date range must be valid and no longer than ${maxDays} days per request` });
  }
  const appId = process.env.FYERS_APP_ID;
  const redisUrl = process.env.KV_REST_API_URL;
  const redisToken = process.env.KV_REST_API_TOKEN;
  if (!appId || !redisUrl || !redisToken) return res.status(503).json({ error: "Market data is not configured" });
  try {
    const cookies = Object.fromEntries(String(req.headers.cookie || "").split(";").map(part => {
      const at = part.indexOf("=");
      return at < 0 ? [part.trim(), ""] : [part.slice(0, at).trim(), decodeURIComponent(part.slice(at + 1).trim())];
    }).filter(([key]) => key));
    const appSession = String(req.headers["x-td-fyers-session"] || "");
    let sessionId = cookies.td_fyers_session || "";
    if (/^[a-f0-9]{64}$/.test(appSession)) {
      const appStored = await fetch(redisUrl, {
        method: "POST",
        headers: { Authorization: `Bearer ${redisToken}`, "Content-Type": "application/json" },
        body: JSON.stringify(["GET", `td:fyers:app_session:${appSession}`])
      });
      const appJson = await appStored.json();
      sessionId = appJson.result || "";
    }
    if (!/^[a-f0-9]{64}$/.test(sessionId)) return res.status(401).json({ error: "Connect FYERS from TD Stock Scanner first." });
    const stored = await fetch(redisUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${redisToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(["GET", `td:fyers:session:${sessionId}`])
    });
    const storedJson = await stored.json();
    const accessToken = storedJson.result;
    if (!stored.ok || !accessToken) return res.status(401).json({ error: "FYERS session expired. Login again." });
    const url = new URL("https://api-t1.fyers.in/data/history");
    for (const [key, value] of Object.entries({ symbol, resolution, date_format: "1", range_from, range_to })) {
      url.searchParams.set(key, String(value));
    }
    const response = await fetch(url, { headers: { Authorization: `${appId}:${accessToken}` } });
    const data = await response.json();
    res.setHeader("Cache-Control", "no-store");
    return res.status(response.status).json(data);
  } catch (e) {
    return res.status(502).json({ error: "Unable to retrieve FYERS historical data" });
  }
};