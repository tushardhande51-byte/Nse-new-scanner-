module.exports = async function handler(req, res) {
  const origin = String(req.headers.origin || "");
  if (origin === "https://localhost" || origin === "capacitor://localhost") {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "X-TD-Fyers-Session, X-TD-Upstox-Key, X-TD-Upstox-Session");
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  }
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (String(req.query.provider || "").toLowerCase() === "upstox") {
    const appSession = String(req.headers["x-td-upstox-session"] || "");
    const redisUrl = process.env.KV_REST_API_URL, redisToken = process.env.KV_REST_API_TOKEN;
    if (!/^[a-f0-9]{64}$/.test(appSession)) return res.status(401).json({ error: "Connect Upstox from TD Stock Scanner first." });
    if (!redisUrl || !redisToken) return res.status(503).json({ error: "Secure Upstox session storage is not configured." });
    try {
      const command = async parts => {
        const r = await fetch(redisUrl, { method: "POST", headers: { Authorization: "Bearer " + redisToken, "Content-Type": "application/json" }, body: JSON.stringify(parts) });
        const j = await r.json(); if (!r.ok || j.error) throw new Error("Session lookup failed"); return j.result;
      };
      const sid = await command(["GET", "td:upstox:app_session:" + appSession]);
      if (!sid || !/^[a-f0-9]{64}$/.test(String(sid))) return res.status(401).json({ error: "Upstox app session expired. Connect again." });
      const upstoxToken = await command(["GET", "td:upstox:session:" + sid]);
      if (!upstoxToken) return res.status(401).json({ error: "Upstox access token expired. Login again." });
      if (String(req.query.action || "") === "instruments") {
        const masterResponse = await fetch("https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz", { signal: AbortSignal.timeout(30000) });
        if (!masterResponse.ok) return res.status(502).json({ error: "Unable to download the official Upstox NSE instrument master." });
        const compressed = Buffer.from(await masterResponse.arrayBuffer()), zlib = require("zlib");
        let masterText; try { masterText = zlib.gunzipSync(compressed).toString("utf8"); } catch (e) { masterText = compressed.toString("utf8"); }
        const rows = JSON.parse(masterText);
        if (!Array.isArray(rows)) return res.status(502).json({ error: "Upstox instrument master format was unexpected." });
        const instruments = rows.filter(x => x && x.segment === "NSE_EQ" && x.instrument_type === "EQ" && x.exchange === "NSE" && /^[A-Z0-9]+$/.test(String(x.trading_symbol || "")) && /^NSE_EQ\|[A-Z0-9]+$/.test(String(x.instrument_key || ""))).map(x => ({ symbol: x.trading_symbol, instrument_key: x.instrument_key, isin: x.isin || "", name: x.name || x.short_name || x.trading_symbol }));
        const indexes = rows.filter(x => {
          if (!x) return false;
          const key = String(x.instrument_key || "");
          const segment = String(x.segment || "").toUpperCase();
          return /^NSE_INDEX\|.+$/i.test(key) || segment === "NSE_INDEX";
        }).map(x => {
          const rawKey = String(x.instrument_key || "");
          const label = x.trading_symbol || x.short_name || x.name || rawKey.split("|").slice(1).join("|");
          const instrument_key = /^NSE_INDEX\|.+$/i.test(rawKey) ? rawKey : (label ? "NSE_INDEX|" + String(label).trim() : "");
          return { symbol: x.trading_symbol || x.short_name || x.name || label, name: x.name || x.short_name || x.trading_symbol || label, instrument_key };
        }).filter(x => /^NSE_INDEX\|.+$/i.test(x.instrument_key));
        if (!instruments.length) return res.status(502).json({ error: "No NSE cash-equity instruments found in Upstox master." });
        res.setHeader("Cache-Control", "private, max-age=3600");
        return res.status(200).json({ ok: true, provider: "UPSTOX", count: instruments.length, indexCount: indexes.length, instruments, indexes });
      }
      if (String(req.query.action || "") === "status") return res.status(200).json({ ok: true, configured: true, provider: "UPSTOX", message: "Upstox secure user session verified." });
      const key=String(req.query.instrument_key||""), from=String(req.query.from_date||""), to=String(req.query.to_date||"");
      const resolution=String(req.query.resolution||"D").toUpperCase();
      const validDate=v=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v+"T00:00:00Z"));
      if(!/^(?:NSE_EQ\|[A-Z0-9]+|NSE_INDEX\|[A-Za-z0-9 .&_-]+)$/.test(key)||!validDate(from)||!validDate(to)||from<"2000-01-01"||to<from) return res.status(400).json({error:"Valid NSE_EQ or NSE_INDEX instrument_key and YYYY-MM-DD from_date/to_date are required."});
      const configs={"5":{unit:"minutes",interval:"5",maxDays:31},"15":{unit:"minutes",interval:"15",maxDays:31},"60":{unit:"hours",interval:"1",maxDays:92},"D":{unit:"days",interval:"1",maxDays:3653},"1D":{unit:"days",interval:"1",maxDays:3653},"1W":{unit:"weeks",interval:"1",maxDays:36500},"1M":{unit:"months",interval:"1",maxDays:36500}};
      const cfg=configs[resolution]; if(!cfg)return res.status(400).json({error:"Unsupported Upstox candle resolution."});
      const span=(Date.parse(to+"T00:00:00Z")-Date.parse(from+"T00:00:00Z"))/86400000;
      if(span>cfg.maxDays)return res.status(400).json({error:"Requested Upstox "+resolution+" candle range is too large. Split it into smaller date windows."});
      const url="https://api.upstox.com/v3/historical-candle/"+encodeURIComponent(key)+"/"+cfg.unit+"/"+cfg.interval+"/"+encodeURIComponent(to)+"/"+encodeURIComponent(from);
      const response=await fetch(url,{headers:{Accept:"application/json",Authorization:"Bearer "+upstoxToken},signal:AbortSignal.timeout(20000)});
      res.setHeader("Cache-Control","no-store"); return res.status(response.status).json(await response.json());
    } catch(error) { return res.status(502).json({error:"Unable to retrieve Upstox historical data."}); }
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