const crypto = require("node:crypto");
const {promisify}=require("node:util");
const scrypt=promisify(crypto.scrypt);
const SESSION_TTL=30*24*60*60;
function cfg(){const url=process.env.KV_REST_API_URL,token=process.env.KV_REST_API_TOKEN;if(!url||!token)throw new Error("Storage unavailable");return{url,token};}
async function redis(parts){const c=cfg(),r=await fetch(c.url,{method:"POST",headers:{Authorization:"Bearer "+c.token,"Content-Type":"application/json"},body:JSON.stringify(parts),signal:AbortSignal.timeout(8000)}),j=await r.json();if(!r.ok||j.error)throw new Error("Storage error");return j.result;}
const hash=s=>crypto.createHash("sha256").update(s).digest("hex");
function bearer(req){const m=String(req.headers.authorization||"").match(/^Bearer ([a-f0-9]{64})$/i);return m?m[1].toLowerCase():"";}
async function limit(key,max,ttl){const n=Number(await redis(["INCR",key]));if(n===1)await redis(["EXPIRE",key,ttl]);return n<=max;}
function cleanEmail(v){return String(v||"").trim().toLowerCase();}
function validEmail(email){return email.length<=254&&/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email);}
async function passwordRecord(password){const salt=crypto.randomBytes(16),derived=await scrypt(password,salt,64);return "scrypt$"+salt.toString("hex")+"$"+derived.toString("hex");}
async function checkPassword(password,record){try{const [scheme,saltHex,hashHex]=String(record).split("$");if(scheme!=="scrypt"||!/^[a-f0-9]{32}$/.test(saltHex)||!/^[a-f0-9]{128}$/.test(hashHex))return false;const actual=await scrypt(password,Buffer.from(saltHex,"hex"),64),expected=Buffer.from(hashHex,"hex");return crypto.timingSafeEqual(actual,expected);}catch(_){return false;}}
async function createSession(res,email){const token=crypto.randomBytes(32).toString("hex"),key=hash(token);await redis(["SET","td:auth:session:"+key,JSON.stringify({email,created_at:Date.now()}),"EX",SESSION_TTL]);return res.status(200).json({ok:true,token,email,expires_in:SESSION_TTL});}
async function createAccount(req,res){
 if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"Method not allowed"});}
 const body=typeof req.body==="string"?JSON.parse(req.body):(req.body||{}),email=cleanEmail(body.email),password=String(body.password||"");
 if(!validEmail(email))return res.status(400).json({error:"Valid email address enter karein."});
 if(password.length<10||password.length>128)return res.status(400).json({error:"Password kam se kam 10 aur maximum 128 characters ka hona chahiye."});
 try{const id=hash(email),record=await passwordRecord(password),result=await redis(["SET","td:auth:account:"+id,JSON.stringify({email,password:record,created_at:Date.now()}),"NX"]);
 if(result!=="OK")return res.status(409).json({error:"Is email ka account pehle se bana hua hai. Login karein."});
 return createSession(res,email);
 }catch(e){return res.status(503).json({error:"Account create nahi ho saka. Please retry karein."});}
}
async function loginPassword(req,res){
 if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"Method not allowed"});}
 const body=typeof req.body==="string"?JSON.parse(req.body):(req.body||{}),email=cleanEmail(body.email),password=String(body.password||"");
 if(!validEmail(email)||!password||password.length>128)return res.status(400).json({error:"Email aur password sahi enter karein."});
 try{const id=hash(email),ip=String(req.headers["x-forwarded-for"]||"unknown").split(",")[0].trim().slice(0,64);
 if(!(await limit("td:auth:login:email:"+id,10,900))||!(await limit("td:auth:login:ip:"+hash(ip),40,900)))return res.status(429).json({error:"Bahut attempts ho gaye. 15 minutes baad try karein."});
 const raw=await redis(["GET","td:auth:account:"+id]);if(!raw)return res.status(401).json({error:"Email ya password galat hai. Account pehle create karein."});
 const account=JSON.parse(raw);if(!(await checkPassword(password,account.password)))return res.status(401).json({error:"Email ya password galat hai."});
 return createSession(res,email);
 }catch(e){return res.status(503).json({error:"Login abhi nahi ho saka. Please retry karein."});}
}
async function me(req,res){if(req.method!=="GET"){res.setHeader("Allow","GET");return res.status(405).json({error:"Method not allowed"});}const token=bearer(req);if(!token)return res.status(401).json({error:"Login required"});try{const user=await redis(["GET","td:auth:session:"+hash(token)]);if(!user)return res.status(401).json({error:"Session expired. Login again."});return res.status(200).json({ok:true,email:JSON.parse(user).email,expires_in:SESSION_TTL});}catch(e){return res.status(503).json({error:"Could not verify login session"});}}
async function logout(req,res){if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"Method not allowed"});}const token=bearer(req);if(!token)return res.status(200).json({ok:true});try{await redis(["DEL","td:auth:session:"+hash(token)]);return res.status(200).json({ok:true});}catch(e){return res.status(503).json({error:"Could not end login session securely"});}}
function cors(req,res){const origin=String(req.headers.origin||"");if(["capacitor://localhost","https://localhost","http://localhost"].includes(origin)){res.setHeader("Access-Control-Allow-Origin",origin);res.setHeader("Vary","Origin");res.setHeader("Access-Control-Allow-Headers","Content-Type, Authorization");res.setHeader("Access-Control-Allow-Methods","GET, POST, OPTIONS");}}
module.exports=async function(req,res){cors(req,res);if(req.method==="OPTIONS")return res.status(204).end();res.setHeader("Cache-Control","no-store, no-cache, must-revalidate, private");res.setHeader("Pragma","no-cache");res.setHeader("X-Content-Type-Options","nosniff");const action=String(req.query.task||req.query.action||"").toLowerCase();if(action==="create-account")return createAccount(req,res);if(action==="login-password")return loginPassword(req,res);if(action==="me")return me(req,res);if(action==="logout")return logout(req,res);return res.status(404).json({error:"Unknown auth action"});};
