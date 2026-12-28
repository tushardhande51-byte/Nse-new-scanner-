const crypto=require("node:crypto");
function digest(value){return crypto.createHash("sha256").update(value).digest("hex");}
async function redis(parts){const url=process.env.KV_REST_API_URL,token=process.env.KV_REST_API_TOKEN;if(!url||!token)throw new Error("Secure storage unavailable");const r=await fetch(url,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(parts),signal:AbortSignal.timeout(8000)});const j=await r.json();if(!r.ok||j.error)throw new Error("Secure storage error");return j.result;}
async function getUser(req){
 const match=String(req.headers.authorization||"").match(/^Bearer ([a-f0-9]{64})$/i);if(!match)return null;
 const tokenHash=digest(match[1].toLowerCase()),raw=await redis(["GET","td:auth:session:"+tokenHash]);if(!raw)return null;
 const user=JSON.parse(raw);if(!user||typeof user.email!=="string")return null;
 return {email:user.email,userKey:digest(user.email.trim().toLowerCase())};
}
module.exports={getUser,redis,digest};
