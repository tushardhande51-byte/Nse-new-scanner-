module.exports = async function handler(req, res) {
  const origin = String(req.headers.origin || "");
  if (origin === "https://localhost" || origin === "http://localhost" || origin === "capacitor://localhost") {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "X-TD-Fyers-Session, X-TD-Upstox-Key, X-TD-Upstox-Session, Authorization");
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  }
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }
  if (String(req.query.provider || "").toLowerCase() === "upstox") {
    const {getUser,redis}=require("../../lib/td-auth");
    const appSession=String(req.headers["x-td-upstox-session"]||"");
    if(!/^[a-f0-9]{64}$/.test(appSession))return res.status(401).json({error:"Connect Upstox securely first."});
    try{
      const user=await getUser(req);if(!user)return res.status(401).json({error:"TD login required."});
      const raw=await redis(["GET","td:upstox:app_session:"+appSession]);if(!raw)return res.status(401).json({error:"Upstox app session expired. Connect again."});
      const record=JSON.parse(raw);if(record.userKey!==user.userKey)return res.status(403).json({error:"This Upstox session belongs to another TD account."});
      const upstoxToken=await redis(["GET","td:upstox:session:"+record.sessionId]);if(!upstoxToken)return res.status(401).json({error:"Upstox access token expired. Login again."});
      const keys=String(req.query.instrument_key||"").split(",").map(x=>x.trim()).filter(Boolean);
      if(!keys.length||keys.length>500||keys.some(x=>!/^(?:NSE_EQ\|[A-Z0-9]+|NSE_INDEX\|[A-Za-z0-9 .&_-]+|BSE_INDEX\|[A-Za-z0-9 .&_-]+)$/.test(x)))return res.status(400).json({error:"Provide 1-500 valid Upstox NSE equity or NSE/BSE index instrument keys."});
      const url="https://api.upstox.com/v3/market-quote/ltp?instrument_key="+encodeURIComponent(keys.join(","));
      const response=await fetch(url,{headers:{Accept:"application/json",Authorization:"Bearer "+upstoxToken},signal:AbortSignal.timeout(20000)});
      res.setHeader("Cache-Control","no-store");return res.status(response.status).json(await response.json());
    }catch(error){return res.status(502).json({error:"Unable to retrieve Upstox quotes or verify session."});}
  }
  const symbols = String(req.query.symbols || "").split(",").map(s => s.trim()).filter(Boolean);
  if (!symbols.length || symbols.length > 50 || symbols.some(s => !/^(NSE|BSE):[A-Z0-9&_-]+-(?:EQ|INDEX)$/.test(s))) {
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