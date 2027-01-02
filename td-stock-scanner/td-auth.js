(function(root){
"use strict";
const SUPABASE_URL="https://yyhyjhnqvguqajexodzu.supabase.co";
const SUPABASE_PUBLISHABLE_KEY="sb_publishable_VnPtIgs7JUa7YbWeWjNVtg_JUvj35nY";
const TD_API_BASE_URL="https://td-stock-scanner.vercel.app";
const DEMO_KEY="tdss_demo_mode_v1";
let client=null;
let agentVisibilityRequest=0;
function $(id){return document.getElementById(id);}
function status(message,isError){
 const el=$("tdAuthMessage");if(!el)return;
 el.textContent=message||"";
 el.style.color=isError?"#ff8c8c":"#8bd9bd";
}
function showGate(show){
 const gate=$("tdAuthGate");if(gate)gate.classList.toggle("hidden",!show);
 document.body.classList.toggle("td-auth-locked",!!show);
}
function setBusy(busy){
 ["tdAuthLogin","tdAuthSignup"].forEach(id=>{const b=$(id);if(b)b.disabled=!!busy;});
}
function showAccount(label){
 const bar=$("tdAuthAccount");if(bar){bar.classList.remove("hidden");const name=$("tdAuthAccountLabel");if(name)name.textContent=label||"Signed in";}
}
function hideAccount(){const bar=$("tdAuthAccount");if(bar)bar.classList.add("hidden");}
function hideAgentEntry(){
 agentVisibilityRequest++;
 const entry=$("tdOpenAiControl")?.closest(".td-ai-entry");
 if(entry)entry.classList.add("hidden");
}
async function syncAgentVisibility(session){
 const requestId=++agentVisibilityRequest;
 const entry=$("tdOpenAiControl")?.closest(".td-ai-entry");
 if(!entry)return;
 entry.classList.add("hidden");
 const token=session&&session.access_token;
 if(!token)return;
 try{
  const response=await root.fetch(TD_API_BASE_URL+"/api/ai-agent/access",{method:"GET",cache:"no-store",headers:{Authorization:"Bearer "+token}});
  const payload=await response.json().catch(()=>({}));
  if(requestId===agentVisibilityRequest&&response.ok&&payload.authorized===true)entry.classList.remove("hidden");
 }catch(_){}
}
function enterDemo(){
 hideAgentEntry();
 try{sessionStorage.setItem(DEMO_KEY,"1");}catch(_){}
 hideAccount();showGate(false);status("");
}
async function refreshSession(){
 if(!client)return;
 const {data,error}=await client.auth.getSession();
 if(error)throw error;
 const session=data&&data.session;
 if(session){try{sessionStorage.removeItem(DEMO_KEY);}catch(_){}showGate(false);showAccount(session.user&&session.user.email||"Account");syncAgentVisibility(session);}
 else{
  hideAgentEntry();
  let demo=false;try{demo=sessionStorage.getItem(DEMO_KEY)==="1";}catch(_){}
  if(demo){showGate(false);showAccount("Demo Mode");}
  else{hideAccount();showGate(true);}
 }
}
async function submit(mode){
 if(!client){status("Secure login service is not available. Check internet and reload.",true);return;}
 const email=String($("tdAuthEmail")?.value||"").trim().toLowerCase();
 const password=String($("tdAuthPassword")?.value||"");
 if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){status("Please enter a valid email address.",true);return;}
 if(password.length<8){status("Password must be at least 8 characters.",true);return;}
 setBusy(true);status(mode==="signup"?"Creating account…":"Signing in…");
 try{
  let result;
  if(mode==="signup")result=await client.auth.signUp({email,password,options:{emailRedirectTo:"https://td-stock-scanner.vercel.app/"}});
  else result=await client.auth.signInWithPassword({email,password});
  if(result.error)throw result.error;
  if(mode==="signup"&&!result.data.session){
   status("Account created. Check your email to confirm, then sign in.");
   return;
  }
  try{sessionStorage.removeItem(DEMO_KEY);}catch(_){}
  await refreshSession();
  status("Signed in successfully.");
 }catch(error){status(error&&error.message?error.message:"Authentication failed.",true);}
 finally{setBusy(false);}
}
function init(){
 const gate=$("tdAuthGate");if(!gate)return;
 if(!root.supabase||typeof root.supabase.createClient!=="function"){
  showGate(true);status("Login library failed to load. Check internet and reload.",true);return;
 }
 try{
  client=root.supabase.createClient(SUPABASE_URL,SUPABASE_PUBLISHABLE_KEY,{
   auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true,storageKey:"tdss_supabase_auth_v1"}
  });
  root.TDSupabaseClient=client;
  root.tdSupabaseClient=client;
 }catch(error){showGate(true);status("Could not initialize secure login.",true);return;}
 $("tdAuthLogin")?.addEventListener("click",()=>submit("login"));
 $("tdAuthSignup")?.addEventListener("click",()=>submit("signup"));
 $("tdAuthDemo")?.addEventListener("click",enterDemo);
 $("tdAuthPassword")?.addEventListener("keydown",event=>{if(event.key==="Enter")submit("login");});
 $("tdAuthSignOut")?.addEventListener("click",async()=>{
  try{await client.auth.signOut();hideAgentEntry();try{sessionStorage.removeItem(DEMO_KEY);}catch(_){}hideAccount();showGate(true);status("You have signed out.");}
  catch(error){status(error.message||"Could not sign out.",true);}
 });
 client.auth.onAuthStateChange((_event,session)=>{
  if(session){try{sessionStorage.removeItem(DEMO_KEY);}catch(_){}showGate(false);showAccount(session.user&&session.user.email||"Account");syncAgentVisibility(session);}
  else{
   hideAgentEntry();
   let demo=false;try{demo=sessionStorage.getItem(DEMO_KEY)==="1";}catch(_){}
   if(!demo){hideAccount();showGate(true);}
  }
 });
 refreshSession().catch(()=>{hideAgentEntry();showGate(true);status("Could not verify your login session. Please sign in again.",true);});
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
})(window);
