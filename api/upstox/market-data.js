module.exports = async function handler(req, res) {
  const origin = String(req.headers.origin || "");
  if (origin === "https://localhost" || origin === "capacitor://localhost" || origin === "https://td-stock-scanner.vercel.app") {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "X-TD-Fyers-Session");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  }
  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET, OPTIONS");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const appSession = String(req.headers["x-td-fyers-session"] || "");
  if (!/^[a-f0-9]{64}$/.test(appSession)) return res.status(401).json({ error: "Connect your secure TD app session first." });

  const redisUrl = process.env.KV_REST_API_URL;
  const redisToken = process.env.KV_REST_API_TOKEN;
  const upstoxToken = process.env.UPSTOX_ANALYTICS_TOKEN;
  if (!redisUrl || !redisToken) return res.status(503).json({ error: "Secure app-session storage is not configured." });

  try {
    const stored = await fetch(redisUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${redisToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(["GET", `td:fyers:app_session:${appSession}`])
    });
    const storedJson = await stored.json();
    if (!stored.ok || !storedJson.result || !/^[a-f0-9]{64}$/.test(String(storedJson.result))) {
      return res.status(401).json({ error: "Secure TD app session is invalid or expired. Connect FYERS again." });
    }

    const action = String(req.query.action || "status");
    if (action === "status") {
      return res.status(200).json({
        ok: true,
        configured: Boolean(upstoxToken),
        provider: "UPSTOX",
        mode: "HISTORICAL_AND_QUOTE_REST",
        message: upstoxToken ? "Upstox server credential is configured." : "Waiting for UPSTOX_ANALYTICS_TOKEN in secure Vercel environment variables."
      });
    }
    if (!upstoxToken) return res.status(503).json({ error: "Upstox Analytics Token is not configured on the secure server yet." });

    let url;
    if (action === "history") {
      const key = String(req.query.instrument_key || "");
      const from = String(req.query.from_date || "");
      const to = String(req.query.to_date || "");
      const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value + "T00:00:00Z"));
      if (!/^NSE_EQ\|[A-Z0-9]+$/.test(key) || !validDate(from) || !validDate(to) || from < "2000-01-01" || to < from) {
        return res.status(400).json({ error: "Valid NSE_EQ instrument_key, from_date and to_date are required." });
      }
      const span = (Date.parse(to + "T00:00:00Z") - Date.parse(from + "T00:00:00Z")) / 86400000;
      if (span > 3653) return res.status(400).json({ error: "Daily history requests are limited to a maximum 10-year window. Split older history into chunks." });
      url = "https://api.upstox.com/v3/historical-candle/" + encodeURIComponent(key) + "/days/1/" + encodeURIComponent(to) + "/" + encodeURIComponent(from);
    } else if (action === "quotes") {
      const keys = String(req.query.instrument_key || "").split(",").map(x => x.trim()).filter(Boolean);
      if (!keys.length || keys.length > 500 || keys.some(x => !/^NSE_EQ\|[A-Z0-9]+$/.test(x))) {
        return res.status(400).json({ error: "Provide 1-500 valid NSE_EQ instrument keys." });
      }
      url = "https://api.upstox.com/v2/market-quote/ltp?instrument_key=" + encodeURIComponent(keys.join(","));
    } else {
      return res.status(400).json({ error: "Unknown action. Use status, history or quotes." });
    }

    const upstream = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json", Authorization: "Bearer " + upstoxToken },
      signal: AbortSignal.timeout(20000)
    });
    const payload = await upstream.json();
    return res.status(upstream.status).json(payload);
  } catch (error) {
    return res.status(502).json({ error: "Upstox market-data request failed. Check server connectivity and token status." });
  }
};