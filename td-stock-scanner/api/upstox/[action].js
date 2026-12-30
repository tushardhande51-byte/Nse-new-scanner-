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
}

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
  const now=new Date(),ist=new Date(now.toLocaleString("en-US",{timeZone:"Asia/Kolkata"}));
  const expiry=new Date(ist);expiry.setHours(3,30,0,0);if(ist>=expiry)expiry.setDate(expiry.getDate()+1);
  const ttl=Math.max(60,Math.min(43200,Math.floor((expiry-ist)/1000)));
  await command(["SET","td:upstox:session:"+sessionId,tokenData.access_token,"EX",ttl]);
  const handoff=crypto.randomBytes(32).toString("hex");
  await command(["SET","td:upstox:handoff:"+handoff,sessionId,"EX",300]);
  const appOrigin=new URL(redirectUri).origin;
  const deepLink="tdstockscanner://upstox-connected?code="+handoff+"&api="+encodeURIComponent(appOrigin);
  const isPreview=process.env.VERCEL_ENV==="preview";
  const returnUrl=isPreview?appOrigin+"/?upstox_handoff="+handoff:deepLink;
  res.setHeader("Content-Type","text/html; charset=utf-8");
  res.setHeader("Content-Security-Policy","default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'");
  return res.status(200).send(`<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Upstox connected</title><body style="font:16px system-ui;background:#08111f;color:#f4f7fb;padding:24px"><h2>Upstox login successful</h2><p>Your secure session is ready.</p><a style="display:block;padding:15px;background:#2878d0;color:white;text-align:center;border-radius:12px;text-decoration:none" href="${returnUrl}">Return to TD Stock Screener</a><p style="color:#aab8ca;font-size:13px">${isPreview?"Preview testing: you will return to this browser, not the installed app.":"Tap the button to return to the installed TD Stock Screener app."} Your Upstox access token stays on the server and expires at 3:30 AM IST.</p></body></html>`);
 }catch(e){return res.status(502).send("Could not complete Upstox login securely. Please try again.");}
}

function setAppCors(req,res,headers){
 const origin=String(req.headers.origin||"");
 const allowedOrigins=new Set(["https://localhost","http://localhost","capacitor://localhost","https://td-stock-scanner.vercel.app","https://td-stock-scanner-git-td-global-alpha-ae2f6d-tushardhande51-byte.vercel.app"]);
 if(allowedOrigins.has(origin)){res.setHeader("Access-Control-Allow-Origin",origin);res.setHeader("Vary","Origin");res.setHeader("Access-Control-Allow-Headers",headers);res.setHeader("Access-Control-Allow-Methods","POST, OPTIONS");}
}
async function appSession(req,res){
 setAppCors(req,res,"Content-Type");res.setHeader("Cache-Control","no-store");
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
  const appSession=crypto.randomBytes(32).toString("hex"),ttl=43200;
  await command(["SET","td:upstox:app_session:"+appSession,sid,"EX",ttl]);
  return res.status(200).json({ok:true,session:appSession,expires_in:ttl});
 }catch(e){return res.status(502).json({error:"Could not establish secure Upstox app session"});}
}
async function logout(req,res){
 setAppCors(req,res,"X-TD-Upstox-Session");res.setHeader("Cache-Control","no-store");
 if(req.method==="OPTIONS")return res.status(204).end();
 if(req.method!=="POST"){res.setHeader("Allow","POST, OPTIONS");return res.status(405).json({error:"Method not allowed"});}
 const app=String(req.headers["x-td-upstox-session"]||"");
 if(!/^[a-f0-9]{64}$/.test(app))return res.status(400).json({error:"Invalid Upstox app session"});
 const url=process.env.KV_REST_API_URL,token=process.env.KV_REST_API_TOKEN;if(!url||!token)return res.status(503).json({error:"Secure session storage unavailable"});
 try{const r=await fetch(url,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(["DEL","td:upstox:app_session:"+app])});if(!r.ok)return res.status(502).json({error:"Could not clear Upstox app session"});return res.status(200).json({ok:true});}
 catch(e){return res.status(502).json({error:"Could not clear Upstox app session"});}
}

async function ipo(req,res){
 setAppCors(req,res,"Content-Type, X-TD-Upstox-Session");
 res.setHeader("Cache-Control","no-store, no-cache, must-revalidate, private");
 res.setHeader("X-Content-Type-Options","nosniff");
 if(req.method==="OPTIONS")return res.status(204).end();
 if(req.method!=="GET"){res.setHeader("Allow","GET, OPTIONS");return res.status(405).json({error:"Method not allowed"});}
 const app=String(req.headers["x-td-upstox-session"]||"");
 if(!/^[a-f0-9]{64}$/.test(app))return res.status(401).json({error:"Connect Upstox securely to load verified IPO data."});
 const redisUrl=process.env.KV_REST_API_URL,redisToken=process.env.KV_REST_API_TOKEN;
 if(!redisUrl||!redisToken)return res.status(503).json({error:"Secure session storage is unavailable."});
 try{
  const command=async parts=>{const r=await fetch(redisUrl,{method:"POST",headers:{Authorization:"Bearer "+redisToken,"Content-Type":"application/json"},body:JSON.stringify(parts),signal:AbortSignal.timeout(10000)});const j=await r.json();if(!r.ok||j.error)throw new Error("Session lookup failed");return j.result;};
  const sid=await command(["GET","td:upstox:app_session:"+app]);
  if(!sid||!/^[a-f0-9]{64}$/.test(String(sid)))return res.status(401).json({error:"Upstox session expired. Connect again."});
  const access=await command(["GET","td:upstox:session:"+sid]);
  if(!access)return res.status(401).json({error:"Upstox access expired. Connect again."});
  const id=String(req.query.id||"");
  let url;
  if(id){
   if(!/^[a-z0-9][a-z0-9-]{1,119}$/.test(id))return res.status(400).json({error:"Invalid IPO identifier."});
   url="https://api.upstox.com/v2/ipos/"+encodeURIComponent(id);
  }else{
   const status=String(req.query.status||"open").toLowerCase();
   const issueType=String(req.query.issue_type||"").toLowerCase();
   if(!["open","closed","listed","upcoming"].includes(status))return res.status(400).json({error:"Invalid IPO status."});
   if(issueType&&!["regular","sme"].includes(issueType))return res.status(400).json({error:"Invalid IPO type."});
   const page=Math.max(1,Math.min(20,Number(req.query.page_number)||1));
   const records=Math.max(1,Math.min(30,Number(req.query.records)||30));
   const query=new URLSearchParams({status,page_number:String(page),records:String(records)});
   if(issueType)query.set("issue_type",issueType);
   url="https://api.upstox.com/v2/ipos?"+query.toString();
  }
  const upstream=await fetch(url,{headers:{Accept:"application/json",Authorization:"Bearer "+access},signal:AbortSignal.timeout(15000)});
  let payload={};try{payload=await upstream.json();}catch(ignore){}
  if(!upstream.ok)return res.status(upstream.status===401?401:502).json({error:upstream.status===401?"Upstox session expired or IPO API permission unavailable. Reconnect Upstox.":"Upstox IPO data is temporarily unavailable.",upstream_code:payload.errors?.[0]?.errorCode||payload.errorCode||null});
  return res.status(200).json({ok:true,source:"Upstox IPO API",fetched_at:new Date().toISOString(),...payload});
 }catch(e){return res.status(502).json({error:"Could not fetch verified IPO data. Please retry."});}
}

module.exports = async function handler(req,res) {
 const action=String(req.query.action||"").toLowerCase();
 if(action==="login") return login(req,res);
 if(action==="callback") return callback(req,res);
 if(action==="app-session") return appSession(req,res);
 if(action==="logout") return logout(req,res);
 if(action==="ipo") return ipo(req,res);
 return res.status(404).json({error:"Unknown Upstox action"});
};
