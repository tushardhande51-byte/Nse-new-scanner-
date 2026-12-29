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
function validEmail(email){return email.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);}
async function passwordRecord(password){const salt=crypto.randomBytes(16),derived=await scrypt(password,salt,64);return "scrypt$"+salt.toString("hex")+"$"+derived.toString("hex");}
async function checkPassword(password,record){try{const [scheme,saltHex,hashHex]=String(record).split("$");if(scheme!=="scrypt"||!/^[a-f0-9]{32}$/.test(saltHex)||!/^[a-f0-9]{128}$/.test(hashHex))return false;const actual=await scrypt(password,Buffer.from(saltHex,"hex"),64),expected=Buffer.from(hashHex,"hex");return crypto.timingSafeEqual(actual,expected);}catch(_){return false;}}
function firebaseKey(){const key=process.env.FIREBASE_WEB_API_KEY;if(!key)throw new Error("Firebase Authentication is not configured on this preview.");return key;}
async function firebaseCall(method,body){const response=await fetch("https://identitytoolkit.googleapis.com/v1/"+method+"?key="+encodeURIComponent(firebaseKey()),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});const data=await response.json().catch(()=>({}));if(!response.ok){const code=String(data&&data.error&&data.error.message||"FIREBASE_AUTH_ERROR").split(" : ")[0];const error=new Error(code);error.code=code;throw error;}return data;}
async function firebaseIdentity(email,password){
 let auth;
 try{auth=await firebaseCall("accounts:signUp",{email,password,returnSecureToken:true});}
 catch(e){if(e.code!=="EMAIL_EXISTS")throw e;auth=await firebaseCall("accounts:signInWithPassword",{email,password,returnSecureToken:true});}
 const lookup=await firebaseCall("accounts:lookup",{idToken:auth.idToken});
 const user=lookup&&lookup.users&&lookup.users[0];
 if(!user||cleanEmail(user.email)!==email)throw new Error("Firebase identity check failed");
 return{idToken:auth.idToken,emailVerified:user.emailVerified===true};
}
async function sendVerification(email,idToken){
 if(!(await limit("td:auth:verify:"+hash(email),4,3600)))throw new Error("VERIFY_RATE_LIMIT");
 try{await firebaseCall("accounts:sendOobCode",{requestType:"VERIFY_EMAIL",idToken});console.info("[TD_VERIFY_EMAIL] Firebase accepted verification request");}
 catch(e){const code=String(e.code||e.message||"UNKNOWN_VERIFY_ERROR");console.error("[TD_VERIFY_EMAIL]",code);throw e;}
}
async function createSession(res,email){const token=crypto.randomBytes(32).toString("hex"),key=hash(token);await redis(["SET","td:auth:session:"+key,JSON.stringify({email,created_at:Date.now()}),"EX",SESSION_TTL]);return res.status(200).json({ok:true,token,email,expires_in:SESSION_TTL});}
async function createAccount(req,res){
 if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"Method not allowed"});}
 const body=typeof req.body==="string"?JSON.parse(req.body):(req.body||{}),email=cleanEmail(body.email),password=String(body.password||"");
 if(!validEmail(email))return res.status(400).json({error:"Valid email address enter karein."});
 if(password.length<8||password.length>128)return res.status(400).json({error:"Password kam se kam 8 aur maximum 128 characters ka hona chahiye."});
 try{
  const id=hash(email),existing=await redis(["GET","td:auth:account:"+id]);
  if(existing)return res.status(409).json({error:"Is email ka TD account pehle se bana hua hai. Login karein."});
  const identity=await firebaseIdentity(email,password);
  const record=await passwordRecord(password);
  const saved=await redis(["SET","td:auth:account:"+id,JSON.stringify({email,password:record,created_at:Date.now(),emailVerified:identity.emailVerified}),"NX"]);
  if(saved!=="OK")return res.status(409).json({error:"Is email ka TD account pehle se bana hua hai. Login karein."});
  if(!identity.emailVerified){
   try{await sendVerification(email,identity.idToken);}
   catch(e){return res.status(503).json({error:e.code==="VERIFY_RATE_LIMIT"?"Verification email limit reached. Thodi der baad Login karke dobara try karein.":"Account ban gaya, lekin verification email nahi bhej paaye. Login karke dobara try karein."});}
   return res.status(200).json({ok:true,verification_required:true,message:"Account ban gaya! Apne email inbox mein Firebase ka verification link check karein. Link par click karne ke baad TD Scanner mein Login karein. Spam folder bhi check karein."});
  }
  return createSession(res,email);
 }catch(e){
  const code=String(e.code||e.message||"");
  if(code==="EMAIL_EXISTS"||code==="INVALID_LOGIN_CREDENTIALS"||code==="INVALID_PASSWORD")return res.status(409).json({error:"Is email par Firebase account pehle se hai. TD account ke liye Login karein."});
  return res.status(503).json({error:"Account create nahi ho saka. Firebase settings check karke dobara try karein."});
 }
}
async function loginPassword(req,res){
 if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"Method not allowed"});}
 const body=typeof req.body==="string"?JSON.parse(req.body):(req.body||{}),email=cleanEmail(body.email),password=String(body.password||"");
 if(!validEmail(email)||!password||password.length>128)return res.status(400).json({error:"Email aur password sahi enter karein."});
 try{
  const id=hash(email),ip=String(req.headers["x-forwarded-for"]||"unknown").split(",")[0].trim().slice(0,64);
  if(!(await limit("td:auth:login:email:"+id,10,900))||!(await limit("td:auth:login:ip:"+hash(ip),40,900)))return res.status(429).json({error:"Bahut attempts ho gaye. 15 minutes baad try karein."});
  const raw=await redis(["GET","td:auth:account:"+id]);if(!raw)return res.status(401).json({error:"Email ya password galat hai. Account pehle create karein."});
  const account=JSON.parse(raw);if(!(await checkPassword(password,account.password)))return res.status(401).json({error:"Email ya password galat hai."});
  const identity=await firebaseIdentity(email,password);
  if(!identity.emailVerified){
   try{await sendVerification(email,identity.idToken);}
   catch(e){if(e.code==="VERIFY_RATE_LIMIT")return res.status(429).json({error:"Verification email baar-baar bhejne ki limit ho gayi. Thodi der baad try karein."});throw e;}
   return res.status(403).json({error:"Firebase ne verification email request accept ki hai, lekin email abhi verified nahi hai. Inbox/Spam check karein. Email nahi aaye to humein batayein; hum Firebase delivery diagnose karenge."});
  }
  if(account.emailVerified!==true){account.emailVerified=true;await redis(["SET","td:auth:account:"+id,JSON.stringify(account)]);}
  return createSession(res,email);
 }catch(e){
  const code=String(e.code||e.message||"UNKNOWN_AUTH_ERROR");
  console.error("[TD_AUTH_LOGIN]",code);
  if(code==="INVALID_LOGIN_CREDENTIALS"||code==="INVALID_PASSWORD"||code==="EMAIL_NOT_FOUND"||code==="USER_NOT_FOUND")return res.status(401).json({error:"Email ya password galat hai."});
  if(code==="API_KEY_INVALID"||code==="INVALID_API_KEY")return res.status(503).json({error:"Firebase API key configuration galat hai. Preview settings check karni hongi."});
  if(code==="OPERATION_NOT_ALLOWED")return res.status(503).json({error:"Firebase mein Email/Password sign-in enable nahi hai."});
  if(code==="TOO_MANY_ATTEMPTS_TRY_LATER")return res.status(429).json({error:"Bahut attempts hue hain. Kuch der baad dobara try karein."});
  if(code==="Storage unavailable"||code==="Storage error")return res.status(503).json({error:"TD secure storage connection mein problem hai. Preview storage settings check karni hongi."});
  return res.status(503).json({error:"Login service error ("+code+"). Is code se exact problem identify kar sakte hain."});
 }
}
async function me(req,res){
 if(req.method!=="GET"){res.setHeader("Allow","GET");return res.status(405).json({error:"Method not allowed"});}
 const token=bearer(req);if(!token)return res.status(401).json({error:"Login required"});
 try{
  const user=await redis(["GET","td:auth:session:"+hash(token)]);if(!user)return res.status(401).json({error:"Session expired. Login again."});
  const email=cleanEmail(JSON.parse(user).email),accountRaw=await redis(["GET","td:auth:account:"+hash(email)]);
  if(!accountRaw||JSON.parse(accountRaw).emailVerified!==true)return res.status(403).json({error:"Email verification required. Login karke apna email verify karein."});
  return res.status(200).json({ok:true,email,expires_in:SESSION_TTL});
 }catch(e){return res.status(503).json({error:"Could not verify login session"});}
}
async function logout(req,res){if(req.method!=="POST"){res.setHeader("Allow","POST");return res.status(405).json({error:"Method not allowed"});}const token=bearer(req);if(!token)return res.status(200).json({ok:true});try{await redis(["DEL","td:auth:session:"+hash(token)]);return res.status(200).json({ok:true});}catch(e){return res.status(503).json({error:"Could not end login session securely"});}}
function cors(req,res){const origin=String(req.headers.origin||"");if(["capacitor://localhost","https://localhost","http://localhost"].includes(origin)){res.setHeader("Access-Control-Allow-Origin",origin);res.setHeader("Vary","Origin");res.setHeader("Access-Control-Allow-Headers","Content-Type, Authorization");res.setHeader("Access-Control-Allow-Methods","GET, POST, OPTIONS");}}
module.exports=async function(req,res){cors(req,res);if(req.method==="OPTIONS")return res.status(204).end();res.setHeader("Cache-Control","no-store, no-cache, must-revalidate, private");res.setHeader("Pragma","no-cache");res.setHeader("X-Content-Type-Options","nosniff");const action=String(req.query.task||req.query.action||"").toLowerCase();if(action==="create-account")return createAccount(req,res);if(action==="login-password")return loginPassword(req,res);if(action==="me")return me(req,res);if(action==="logout")return logout(req,res);return res.status(404).json({error:"Unknown auth action"});};
