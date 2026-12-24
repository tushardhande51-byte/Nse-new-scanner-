const crypto = require("node:crypto");
async function login(req, res) {
  if (req.method !== "GET") { res.setHeader("Allow","GET"); return res.status(405).send("Method not allowed"); }
  const clientId=process.env.UPSTOX_API_KEY, redirectUri=process.env.UPSTOX_REDIRECT_URI;
  const redisUrl=process.env.KV_REST_API_URL,redisToken=process.env.KV_REST_API_TOKEN;
  if(!clientId||!redirectUri||!redisUrl||!redisToken) return res.status(503).send("Upstox OAuth or secure state storage is not configured on this deployment.");
  const state=crypto.randomBytes(24).toString("hex");
  try{
    const saved=await fetch(redisUrl,{method:"POST",headers:{Authorization:"Bearer "+redisToken,"Content-Type":"application/json"},body:JSON.stringify(["SET","td:upstox:oauth_state:"+state,state,"EX",600])});
    const result=await saved.json();
    if(!saved.ok||result.error)throw new Error("State storage failed");
  }catch(e){return res.status(503).send("Could not start secure Upstox login. Please try again.");}
  res.setHeader("Cache-Control","no-store"); res.setHeader("Referrer-Policy","no-referrer");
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
 const received=String(req.query.state||""),code=String(req.query.code||"");
 res.setHeader("Cache-Control","no-store, no-cache, must-revalidate, private");res.setHeader("Referrer-Policy","no-referrer");res.setHeader("X-Content-Type-Options","nosniff");
 if(!/^[a-f0-9]{48}$/.test(received))return res.status(400).send("Invalid Upstox login state. Start again from TD Stock Screener.");
 let expected="";
 try{
  const stateResponse=await fetch(redisUrl,{method:"POST",headers:{Authorization:"Bearer "+redisToken,"Content-Type":"application/json"},body:JSON.stringify(["GETDEL","td:upstox:oauth_state:"+received])});
  const stateData=await stateResponse.json();
  if(!stateResponse.ok||stateData.error)throw new Error("State lookup failed");
  expected=String(stateData.result||"");
 }catch(e){return res.status(503).send("Could not verify Upstox login securely. Please start again.");}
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
  const appOrigin=new URL(redirectUri).origin;
   const deepLink="tdstockscanner://upstox-connected?code="+handoff+"&api="+encodeURIComponent(appOrigin);
  // Chrome handles an explicit package-targeted intent more reliably than a bare custom scheme.
  const androidIntent="intent://upstox-connected?code="+handoff+"&api="+encodeURIComponent(appOrigin)+"#Intent;scheme=tdstockscanner;package=com.td.stockscanner;end";
  res.setHeader("Content-Type","text/html; charset=utf-8");
  res.setHeader("Content-Security-Policy","default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'");
  return res.status(200).send(`<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Upstox connected</title><body style="font:16px system-ui;background:#08111f;color:#f4f7fb;padding:24px"><h2>Upstox login successful</h2><p>Your secure session is ready.</p><a style="display:block;padding:15px;background:#2878d0;color:white;text-align:center;border-radius:12px;text-decoration:none" href="${androidIntent}">Return to TD Stock Screener</a><p style="color:#aab8ca;font-size:13px">If the app does not open, <a style="color:#8fc4ff" href="${deepLink}">tap the alternate app link</a>. Your Upstox access token stays on the server and expires at 3:30 AM IST.</p></body></html>`);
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


module.exports = async function handler(req,res) {
 const action=String(req.query.action||"").toLowerCase();
 if(action==="login") return login(req,res);
 if(action==="callback") return callback(req,res);
 if(action==="app-session") return appSession(req,res);
 if(action==="logout") return logout(req,res);
 return res.status(404).json({error:"Unknown Upstox action"});
};
