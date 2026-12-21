const crypto=require("node:crypto");
module.exports=async function handler(req,res){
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
