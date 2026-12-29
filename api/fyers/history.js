const crypto = require("node:crypto");
async function login(req, res) {
  if (req.method !== "GET") { res.setHeader("Allow","GET"); return res.status(405).send("Method not allowed"); }
  const clientId=process.env.UPSTOX_API_KEY, redirectUri=process.env.UPSTOX_REDIRECT_URI;
  if(!clientId||!redirectUri) return res.status(503).send("Upstox OAuth is not configured on this deployment.");
  const state=crypto.randomBytes(24).toString("hex");
  res.setHeader("Cache-Control","no-store"); res.setHeader("Referrer-Policy","no-referrer");
  res.setHeader("Set-Cookie",`td_upstox_state=${state}; HttpOnly; Secure; SameSite=Lax; Path=/api/upstox; Max-Age=600`);
  const url=new URL("https://api.upstox.com/v2/login/authorization/dialog");
  url.searchParams.set("client_id",clientId); url.searchParams.set("redirect_uri",redirectUri);
  url.searchParams.set("response_type","code"); url.searchParams.set("state",state);
  return res.redirect(302,url.toString());
};


async function callback(req,res){
 if(req.method!=="GET"){res.setHeader("Allow","GET");return res.status(405).send("Method not allowed");}
 const clientId=process.env.UPSTOX_API_KEY,secret=process.env.UPSTOX_API_SECRET,redirectUri=process.env.UPSTOX_REDIRECT_URI;
 const redisUrl=process.env.KV_REST_API_URL,redisToken=process.env.KV_REST_API_TOKEN;
 if(!clientId||!secret||!redirectUri||!redisUrl||!redisToken)return res.status(503).send("Upstox OAuth or secure session storage is not configured.");
 const cookies=Object.fromEntries(String(req.headers.cookie||"").split(";").map(p=>{const i=p.indexOf("=");return i<0?[p.trim(),""]:[p.slice(0,i).trim(),decodeURIComponent(p.slice(i+1).trim())];}).filter(x=>x[0]));
 const expected=cookies.td_upstox_state||"",received=String(req.query.state||""),code=String(req.query.code||"");
 res.setHeader("Cache-Control","no-store, no-cache, must-revalidate, private");res.setHeader("Referrer-Policy","no-referrer");res.setHeader("X-Content-Type-Options","nosniff");
 res.setHeader("Set-Cookie","td_upstox_state=; HttpOnly; Secure; SameSite=Lax; Path=/api/upstox; Max-Age=0");
 const a=Buffer.from(expected),b=Buffer.from(received);
 if(!expected||a.length!==b.length||!crypto.timingSafeEqual(a,b))return res.status(400).send("Upstox login state verification failed. Start again from TD Stock Screener.");
 if(!code)return res.status(400).send("Upstox did not return an authorization code. Start login again.");
 try{
  const form=new URLSearchParams({code,client_id:clientId,client_secret:secret,redirect_uri:redirectUri,grant_type:"authorization_code"});
  const tokenResponse=await fetch("https://api.upstox.com/v2/login/authorization/token",{method:"POST",headers:{Accept:"application/json","Content-Type":"application/x-www-form-urlencoded"},body:form,signal:AbortSignal.timeout(20000)});
  const tokenData=await tokenResponse.json();
  if(!tokenResponse.ok||!tokenData.access_token)return res.status(502).send("Upstox token exchange failed. Verify Developer App credentials and exact Redirect URL.");
  const command=async parts=>{const r=await fetch(redisUrl,{method:"POST",headers:{Authorization:"Bearer "+redisToken,"Content-Type":"application/json"},body:JSON.stringify(parts)});const j=await r.json();if(!r.ok||j.error)throw new Error("Secure storage failed");return j.result;};
  const sessionId=crypto.randomBytes(32).toString("hex");
  // Standard Upstox access tokens expire at 03:30 IST; 12h is a safe upper bound.
  const now=new Date(),ist=new Date(now.toLocaleString("en-US",{timeZone:"Asia/Kolkata"}));
  const expiry=new Date(ist);expiry.setHours(3,30,0,0);if(ist>=expiry)expiry.setDate(expiry.getDate()+1);
  const ttl=Math.max(60,Math.min(43200,Math.floor((expiry-ist)/1000)));
  await command(["SET","td:upstox:session:"+sessionId,tokenData.access_token,"EX",ttl]);
  const handoff=crypto.randomBytes(32).toString("hex");
  await command(["SET","td:upstox:handoff:"+handoff,sessionId,"EX",300]);
  const deepLink="tdstockscanner://upstox-connected?code="+handoff;
  res.setHeader("Content-Type","text/html; charset=utf-8");
  res.setHeader("Content-Security-Policy","default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'");
  return res.status(200).send(`<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Upstox connected</title><body style="font:16px system-ui;background:#08111f;color:#f4f7fb;padding:24px"><h2>Upstox login successful</h2><p>Your secure session is ready.</p><a style="display:block;padding:15px;background:#2878d0;color:white;text-align:center;border-radius:12px;text-decoration:none" href="${deepLink}">Return to TD Stock Screener</a><p style="color:#aab8ca;font-size:13px">Tap to finish connecting. Your Upstox access token stays on the server and expires at 3:30 AM IST.</p></body></html>`);
 }catch(e){return res.status(502).send("Could not complete Upstox login securely. Please try again.");}
};


async function appSession(req,res){
 const origin=String(req.headers.origin||"");
 if(["https://localhost","http://localhost","capacitor://localhost"].includes(origin)){res.setHeader("Access-Control-Allow-Origin",origin);res.setHeader("Vary","Origin");res.setHeader("Access-Control-Allow-Headers","Content-Type");res.setHeader("Access-Control-Allow-Methods","POST, OPTIONS");}
 res.setHeader("Cache-Control","no-store");
 if(req.method==="OPTIONS")return res.status(204).end();
 if(req.method!=="POST"){res.setHeader("Allow","POST, OPTIONS");return res.status(405).json({error:"Method not allowed"});}
 try{
  const body=typeof req.body==="string"?JSON.parse(req.body):(req.body||{}),code=String(body.code||"");
  if(!/^[a-f0-9]{64}$/.test(code))return res.status(400).json({error:"Invalid or expired Upstox handoff code"});
  const url=process.env.KV_REST_API_URL,token=process.env.KV_REST_API_TOKEN;
  if(!url||!token)return res.status(503).json({error:"Secure session storage is not configured"});
  const command=async parts=>{const r=await fetch(url,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(parts)});const j=await r.json();if(!r.ok||j.error)throw new Error("Storage error");return j.result;};
  const sid=await command(["GETDEL","td:upstox:handoff:"+code]);
  if(!sid||!/^[a-f0-9]{64}$/.test(String(sid)))return res.status(401).json({error:"Upstox handoff expired or already used. Connect again."});
  const access=await command(["GET","td:upstox:session:"+sid]);
  if(!access)return res.status(401).json({error:"Upstox access token expired. Login again."});
  const appSession=crypto.randomBytes(32).toString("hex");
  const ttl=43200;
  await command(["SET","td:upstox:app_session:"+appSession,sid,"EX",ttl]);
  return res.status(200).json({ok:true,session:appSession,expires_in:ttl});
 }catch(e){return res.status(502).json({error:"Could not establish secure Upstox app session"});}
};


async function logout(req,res){
 const origin=String(req.headers.origin||"");
 if(["https://localhost","http://localhost","capacitor://localhost"].includes(origin)){res.setHeader("Access-Control-Allow-Origin",origin);res.setHeader("Vary","Origin");res.setHeader("Access-Control-Allow-Headers","X-TD-Upstox-Session");res.setHeader("Access-Control-Allow-Methods","POST, OPTIONS");}
 res.setHeader("Cache-Control","no-store");if(req.method==="OPTIONS")return res.status(204).end();
 if(req.method!=="POST"){res.setHeader("Allow","POST, OPTIONS");return res.status(405).json({error:"Method not allowed"});}
 const app=String(req.headers["x-td-upstox-session"]||"");
 if(!/^[a-f0-9]{64}$/.test(app))return res.status(400).json({error:"Invalid Upstox app session"});
 const url=process.env.KV_REST_API_URL,token=process.env.KV_REST_API_TOKEN;if(!url||!token)return res.status(503).json({error:"Secure session storage unavailable"});
 try{const r=await fetch(url,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(["DEL","td:upstox:app_session:"+app])});if(!r.ok)return res.status(502).json({error:"Could not clear Upstox app session"});return res.status(200).json({ok:true});}
 catch(e){return res.status(502).json({error:"Could not clear Upstox app session"});}
};



async function handleUpstoxOAuth(req,res,action){
 if(action==="login") return login(req,res);
 if(action==="callback") return callback(req,res);
 if(action==="app-session") return appSession(req,res);
 if(action==="logout") return logout(req,res);
 return res.status(404).json({error:"Unknown Upstox action"});
}

module.exports = async function handler(req, res) {
  const upstoxAction=String(req.query.upstox_action||"").toLowerCase();
  if(upstoxAction) return handleUpstoxOAuth(req,res,upstoxAction);
  const origin = String(req.headers.origin || "");
  if (origin === "https://localhost" || origin === "http://localhost" || origin === "capacitor://localhost") {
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
    const redisUrl=process.env.KV_REST_API_URL, redisToken=process.env.KV_REST_API_TOKEN;
    const appSession=String(req.headers["x-td-upstox-session"]||"");
    if(!redisUrl||!redisToken) return res.status(503).json({error:"Upstox secure session storage is not configured."});
    if(!/^[a-f0-9]{64}$/.test(appSession)) return res.status(401).json({error:"Connect Upstox from TD Stock Screener first."});
    const redisGet=async key=>{const r=await fetch(redisUrl,{method:"POST",headers:{Authorization:"Bearer "+redisToken,"Content-Type":"application/json"},body:JSON.stringify(["GET",key]),signal:AbortSignal.timeout(10000)});const j=await r.json();if(!r.ok||j.error)throw new Error("Secure session lookup failed");return j.result;};
    try {
      const sessionId=await redisGet("td:upstox:app_session:"+appSession);
      if(!/^[a-f0-9]{64}$/.test(String(sessionId||""))) return res.status(401).json({error:"Upstox app session expired. Connect again."});
      const upstoxToken=await redisGet("td:upstox:session:"+sessionId);
      if(!upstoxToken) return res.status(401).json({error:"Upstox access token expired. Login again."});
      if (String(req.query.action || "") === "instruments") {
        const masterResponse = await fetch("https://assets.upstox.com/market-quote/instruments/exchange/NSE.json.gz", { signal: AbortSignal.timeout(30000) });
        if (!masterResponse.ok) return res.status(502).json({ error: "Unable to download the official Upstox NSE instrument master." });
        const compressed = Buffer.from(await masterResponse.arrayBuffer());
        const zlib = require("zlib"); let masterText;
        try { masterText = zlib.gunzipSync(compressed).toString("utf8"); } catch (e) { masterText = compressed.toString("utf8"); }
        const rows = JSON.parse(masterText);
        if (!Array.isArray(rows)) return res.status(502).json({ error: "Upstox instrument master format was unexpected." });
        const instruments = rows.filter(x=>x&&x.segment==="NSE_EQ"&&x.instrument_type==="EQ"&&x.exchange==="NSE"&&/^[A-Z0-9]+$/.test(String(x.trading_symbol||""))&&/^NSE_EQ\\|[A-Z0-9]+$/.test(String(x.instrument_key||""))).map(x=>({symbol:x.trading_symbol,instrument_key:x.instrument_key,isin:x.isin||"",name:x.name||x.short_name||x.trading_symbol}));
        const indexes = rows.filter(x=>x&&x.segment==="NSE_INDEX"&&x.exchange==="NSE"&&/^NSE_INDEX\\|[A-Za-z0-9 .&_-]+$/.test(String(x.instrument_key||""))).map(x=>({symbol:x.trading_symbol||x.name||"",instrument_key:x.instrument_key,name:x.name||x.short_name||""}));
        if(!instruments.length)return res.status(502).json({error:"No NSE cash-equity instruments found in Upstox master."});
        res.setHeader("Cache-Control","private, max-age=3600");
        return res.status(200).json({ok:true,provider:"UPSTOX",count:instruments.length,index_count:indexes.length,instruments,indexes});
      }
      if(String(req.query.action||"")==="status") return res.status(200).json({ok:true,configured:true,provider:"UPSTOX",message:"Upstox OAuth session verified. Secure market-data access is ready."});
      const key=String(req.query.instrument_key||""),from=String(req.query.from_date||""),to=String(req.query.to_date||""),resolution=String(req.query.resolution||"D").toUpperCase();
      const validDate=v=>/^\\d{4}-\\d{2}-\\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v+"T00:00:00Z"));
      if(!/^(?:NSE_EQ\\|[A-Z0-9]+|NSE_INDEX\\|[A-Za-z0-9 .&_-]+)$/.test(key)||!validDate(from)||!validDate(to)||from<"2000-01-01"||to<from)return res.status(400).json({error:"Valid NSE instrument_key and YYYY-MM-DD from_date/to_date are required."});
      const configs={"5":{unit:"minutes",interval:"5",maxDays:31},"15":{unit:"minutes",interval:"15",maxDays:31},"60":{unit:"hours",interval:"1",maxDays:92},"D":{unit:"days",interval:"1",maxDays:3653},"1D":{unit:"days",interval:"1",maxDays:3653},"1W":{unit:"weeks",interval:"1",maxDays:36500},"1M":{unit:"months",interval:"1",maxDays:36500}};
      const cfg=configs[resolution];if(!cfg)return res.status(400).json({error:"Unsupported Upstox candle resolution."});
      const span=(Date.parse(to+"T00:00:00Z")-Date.parse(from+"T00:00:00Z"))/86400000;
      if(span>cfg.maxDays)return res.status(400).json({error:"Requested Upstox "+resolution+" candle range is too large. Split it into smaller date windows."});
      const url="https://api.upstox.com/v3/historical-candle/"+encodeURIComponent(key)+"/"+cfg.unit+"/"+cfg.interval+"/"+encodeURIComponent(to)+"/"+encodeURIComponent(from);
      const response=await fetch(url,{headers:{Accept:"application/json",Authorization:"Bearer "+upstoxToken},signal:AbortSignal.timeout(20000)});
      res.setHeader("Cache-Control","no-store");return res.status(response.status).json(await response.json());
    } catch(error) { return res.status(502).json({error:"Unable to retrieve Upstox historical data or verify session."}); }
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