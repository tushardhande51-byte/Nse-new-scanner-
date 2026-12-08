module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const symbols = String(req.query.symbols || "").split(",").map(s => s.trim()).filter(Boolean);
  if (!symbols.length || symbols.length > 50 || symbols.some(s => !/^(NSE|BSE):[A-Z0-9&_-]+-EQ$/.test(s))) {
    return res.status(400).json({ error: "Provide 1-50 valid equity symbols, e.g. NSE:SBIN-EQ" });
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
    const sessionId = cookies.td_fyers_session || "";
    if (!/^[a-f0-9]{64}$/.test(sessionId)) return res.status(401).json({ error: "Connect FYERS from this browser first." });
    const stored = await fetch(redisUrl, {
      method: "POST",
      headers: { Authorization: `Bearer ${redisToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(["GET", `td:fyers:session:${sessionId}`])
    });
    const storedJson = await stored.json();
    const accessToken = storedJson.result;
    if (!stored.ok || !accessToken) return res.status(401).json({ error: "FYERS session expired. Login again." });
    const url = new URL("https://api-t1.fyers.in/data/quotes");
    url.searchParams.set("symbols", symbols.join(","));
    const response = await fetch(url, { headers: { Authorization: `${appId}:${accessToken}` } });
    const data = await response.json();
    res.setHeader("Cache-Control", "no-store");
    return res.status(response.status).json(data);
  } catch (e) {
    return res.status(502).json({ error: "Unable to retrieve FYERS quotes" });
  }
};