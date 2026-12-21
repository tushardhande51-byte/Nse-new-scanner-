const crypto=require("node:crypto");
module.exports=async function handler(req,res){
 if(req.method!=="GET"){res.setHeader("Allow","GET");return res.status(405).send("Method not allowed");}
 const clientId=process.env.UPSTOX_API_KEY,secret=process.env.UPSTOX_API_SECRET,redirectUri=process.env.UPSTOX_REDIRECT_URI;
 const redisUrl=process.env.KV_REST_API_URL,redisToken=process.env.KV_REST_API_TOKEN;
 if(!clientId||!secret||!redirectUri||!redisUrl||!redisToken)return res.status(503).send("Upstox OAuth or secure session storage is not configured on Preview.");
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
