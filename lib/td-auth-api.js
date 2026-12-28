const crypto = require("node:crypto");
const OTP_TTL=300, SESSION_TTL=30*24*60*60;
function cfg(){const url=process.env.KV_REST_API_URL,token=process.env.KV_REST_API_TOKEN;if(!url||!token)throw new Error("Storage unavailable");return{url,token};}
async function redis(parts){const c=cfg(),r=await fetch(c.url,{method:"POST",headers:{Authorization:"Bearer "+c.token,"Content-Type":"application/json"},body:JSON.stringify(parts),signal:AbortSignal.timeout(8000)}),j=await r.json();if(!r.ok||j.error)throw new Error("Storage error");return j.result;}
const hash=s=>crypto.createHash("sha256").update(s).digest("hex");
function otpDigest(email,otp){return crypto.createHmac("sha256",process.env.KV_REST_API_TOKEN||process.env.RESEND_API_KEY||"td-auth").update(email+":"+otp).digest();}
function bearer(req){const m=String(req.headers.authorization||"").match(/^Bearer ([a-f0-9]{64})$/i);return m?m[1].toLowerCase():"";}
async function limit(key,max,ttl){const n=Number(await redis(["INCR",key]));if(n===1)await redis(["EXPIRE",key,ttl]);return n<=max;}
async function sendOtp(req,res){
 if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"Method not allowed"});}
 const body=typeof req.body==="string"?JSON.parse(req.body):(req.body||{}),email=String(body.email||"").trim().toLowerCase();
 if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return res.status(400).json({error:"Valid email address enter karein."});
 if(!process.env.RESEND_API_KEY)return res.status(503).json({error:"Email service is not configured on this Preview deployment."});
 const ip=String(req.headers["x-forwarded-for"]||"unknown").split(",")[0].trim().slice(0,64),id=hash(email);
 try{
  if(!(await limit("td:auth:send:email:"+id,5,3600))||!(await limit("td:auth:send:ip:"+hash(ip),20,3600))||!(await limit("td:auth:cooldown:"+id,1,60)))return res.status(429).json({error:"OTP limit reached. 1 minute baad dobara try karein."});
  const otp=String(crypto.randomInt(0,1000000)).padStart(6,"0");
  await redis(["SET","td:auth:otp:"+id,otpDigest(email,otp).toString("hex"),"EX",OTP_TTL]);
  const from=process.env.RESEND_FROM_EMAIL||"TD Stock Scanner <onboarding@resend.dev>";
  const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+process.env.RESEND_API_KEY,"Content-Type":"application/json"},body:JSON.stringify({from,to:[email],subject:"Your TD Stock Scanner login code",text:"Your TD Stock Scanner verification code is "+otp+". It expires in 5 minutes. Do not share this code with anyone.",html:"<div><h2>TD Stock Scanner</h2><p>Your login verification code: <strong>"+otp+"</strong></p><p>This code expires in 5 minutes. Do not share it with anyone.</p></div>"}),signal:AbortSignal.timeout(8000)});
  const result=await response.json().catch(()=>({}));if(!response.ok){await redis(["DEL","td:auth:otp:"+id]);return res.status(502).json({error:result.message||"OTP email send nahi hua. Resend sender/domain settings check karein."});}
  return res.status(200).json({ok:true,message:"OTP email bhej diya gaya. 5 minutes mein verify karein."});
 }catch(e){return res.status(503).json({error:"OTP service abhi available nahi hai. Please retry karein."});}
}
async function verifyOtp(req,res){
 if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"Method not allowed"});}
 const body=typeof req.body==="string"?JSON.parse(req.body):(req.body||{}),email=String(body.email||"").trim().toLowerCase(),otp=String(body.otp||"").trim();
 if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!/^\d{6}$/.test(otp))return res.status(400).json({error:"Email aur 6-digit OTP sahi enter karein."});
 try{
  const id=hash(email),attemptKey="td:auth:attempts:"+id,n=Number(await redis(["INCR",attemptKey]));if(n===1)await redis(["EXPIRE",attemptKey,OTP_TTL]);if(n>5)return res.status(429).json({error:"Too many incorrect attempts. Naya OTP mangwayein."});
  const stored=await redis(["GET","td:auth:otp:"+id]);if(!stored)return res.status(400).json({error:"OTP expire ho gaya. Naya OTP mangwayein."});
  const expected=Buffer.from(String(stored),"hex"),actual=otpDigest(email,otp);if(expected.length!==actual.length||!crypto.timingSafeEqual(expected,actual))return res.status(400).json({error:"OTP galat hai. Dobara check karein."});
  await redis(["DEL","td:auth:otp:"+id]);await redis(["DEL",attemptKey]);const token=crypto.randomBytes(32).toString("hex"),key=hash(token);
  await redis(["SET","td:auth:session:"+key,JSON.stringify({email,created_at:Date.now()}),"EX",SESSION_TTL]);
  return res.status(200).json({ok:true,token,email,expires_in:SESSION_TTL});
 }catch(e){return res.status(503).json({error:"Login verify nahi ho saka. Please retry karein."});}
}
async function me(req,res){if(req.method!=="GET"){res.setHeader("Allow","GET");return res.status(405).json({error:"Method not allowed"});}const token=bearer(req);if(!token)return res.status(401).json({error:"Login required"});try{const user=await redis(["GET","td:auth:session:"+hash(token)]);if(!user)return res.status(401).json({error:"Session expired. Login again."});return res.status(200).json({ok:true,email:JSON.parse(user).email,expires_in:SESSION_TTL});}catch(e){return res.status(503).json({error:"Could not verify login session"});}}
async function logout(req,res){if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"Method not allowed"});}const token=bearer(req);if(!token)return res.status(200).json({ok:true});try{await redis(["DEL","td:auth:session:"+hash(token)]);return res.status(200).json({ok:true});}catch(e){return res.status(503).json({error:"Could not end login session securely"});}}
function cors(req,res){const origin=String(req.headers.origin||"");if(["capacitor://localhost","https://localhost","http://localhost"].includes(origin)){res.setHeader("Access-Control-Allow-Origin",origin);res.setHeader("Vary","Origin");res.setHeader("Access-Control-Allow-Headers","Content-Type, Authorization");res.setHeader("Access-Control-Allow-Methods","GET, POST, OPTIONS");}}
module.exports=async function(req,res){cors(req,res);if(req.method==="OPTIONS")return res.status(204).end();res.setHeader("Cache-Control","no-store, no-cache, must-revalidate, private");res.setHeader("Pragma","no-cache");res.setHeader("X-Content-Type-Options","nosniff");const action=String(req.query.task||req.query.action||"").toLowerCase();if(action==="send-otp")return sendOtp(req,res);if(action==="verify-otp")return verifyOtp(req,res);if(action==="me")return me(req,res);if(action==="logout")return logout(req,res);return res.status(404).json({error:"Unknown auth action"});};
