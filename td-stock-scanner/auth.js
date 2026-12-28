(function(){
"use strict";
const TOKEN_KEY="tdss_auth_token_v1",EMAIL_KEY="tdss_auth_email_v1";
const host=String(location.hostname||"").toLowerCase();
const remote=!!(/^https?:$/.test(location.protocol)&&host!=="localhost"&&host!=="127.0.0.1");
const API_BASE=remote?location.origin:"https://td-stock-scanner.vercel.app";
const API=API_BASE+"/api/upstox/auth?task=";
const el=(tag,attrs,content)=>{const n=document.createElement(tag);Object.entries(attrs||{}).forEach(([k,v])=>n.setAttribute(k,v));if(content!=null)n.textContent=content;return n;};
function clearOtherUserData(previous,next){if(!previous||previous===next)return;Object.keys(localStorage).filter(k=>k.startsWith("tdss_")&&k!==TOKEN_KEY&&k!==EMAIL_KEY).forEach(k=>localStorage.removeItem(k));}
function ui(){
 const style=el("style",{});
 style.textContent=[
 "html.td-auth-pending body>header,html.td-auth-pending body>main,html.td-auth-pending body>footer,html.td-auth-pending body>nav{visibility:hidden!important}",
 "#tdAuthGate{position:fixed;inset:0;z-index:99999;display:grid;place-items:center;padding:20px;background:#08111f;color:#f4f7fb;font-family:Inter,Arial,sans-serif}",
 "#tdAuthGate .auth-card{width:min(100%,390px);padding:25px;border:1px solid #29415f;border-radius:20px;background:#101d30;box-shadow:0 18px 55px #0005}",
 "#tdAuthGate h2{font-size:22px;margin:0 0 7px}#tdAuthGate p{font-size:13px;line-height:1.5;color:#a9bad0}",
 "#tdAuthGate input{width:100%;box-sizing:border-box;padding:14px;margin:8px 0;border:1px solid #38516e;border-radius:11px;background:#0b1727;color:#fff;font-size:16px}",
 "#tdAuthGate button{width:100%;padding:14px;border:0;border-radius:11px;background:#2878d0;color:#fff;font-weight:800;font-size:14px;margin-top:8px}",
 "#tdAuthGate button:disabled{opacity:.55}#tdAuthGate .auth-msg{min-height:34px;color:#f1cb78;font-size:12px;margin-top:12px}#tdAuthGate .auth-mark{color:#72b5ff;font-size:11px;font-weight:800;letter-spacing:1.5px;margin-bottom:14px}",
 "#tdAuthGate .auth-switch{background:#1b2c43;border:1px solid #38516e;color:#cbd9e9}"
 ].join("");
 document.head.appendChild(style);
 const gate=el("section",{id:"tdAuthGate",role:"dialog","aria-modal":"true"}),card=el("div",{class:"auth-card"});
 card.append(el("div",{class:"auth-mark"},"TD STOCK SCANNER"),el("h2",{id:"tdAuthTitle"},"Login karein"),el("p",{},"Apne TD account se login karein. Har user ka Upstox connection alag rahega."));
 const email=el("input",{type:"email",autocomplete:"email",placeholder:"Email address",id:"tdAuthEmail"});
 const password=el("input",{type:"password",autocomplete:"current-password",placeholder:"Password (minimum 8 characters)",id:"tdAuthPassword"});
 const confirm=el("input",{type:"password",autocomplete:"new-password",placeholder:"Confirm password",id:"tdAuthConfirm",hidden:"hidden"});
 const submit=el("button",{type:"button",id:"tdAuthSubmit"},"Login");
 const toggle=el("button",{type:"button",id:"tdAuthToggle",class:"auth-switch"},"Naya account banayein");
 const msg=el("div",{class:"auth-msg",id:"tdAuthMessage","aria-live":"polite"});
 card.append(email,password,confirm,submit,toggle,msg);gate.append(card);document.body.append(gate);return{gate,email,password,confirm,submit,toggle,msg,title:card.querySelector("#tdAuthTitle")};
}
async function request(path,payload,token){const headers={"Content-Type":"application/json"};if(token)headers.Authorization="Bearer "+token;const method=path==="me"?"GET":"POST";const response=await fetch(API+path,{method,headers,body:method==="GET"?undefined:JSON.stringify(payload||{}),cache:"no-store"});const data=await response.json().catch(()=>({}));if(!response.ok)throw new Error(data.error||"Request failed");return data;}
function start(){
 document.documentElement.classList.add("td-auth-pending");const x=ui(),oldToken=localStorage.getItem(TOKEN_KEY)||"",oldEmail=localStorage.getItem(EMAIL_KEY)||"";let mode="login";
 const message=t=>x.msg.textContent=t;
 const unlock=(token,email)=>{clearOtherUserData(oldEmail,email);localStorage.setItem(TOKEN_KEY,token);localStorage.setItem(EMAIL_KEY,email);window.TDAuth={email,token,headers(extra){return Object.assign({},extra||{},{Authorization:"Bearer "+token});},async logout(){try{await request("logout",{},token);}catch(_){}localStorage.removeItem(TOKEN_KEY);localStorage.removeItem(EMAIL_KEY);Object.keys(localStorage).filter(k=>k.startsWith("tdss_")).forEach(k=>localStorage.removeItem(k));location.reload();}};if(!window.__tdAuthFetchWrapped){const originalFetch=window.fetch.bind(window);window.fetch=function(input,init){try{const raw=typeof input==="string"?input:(input&&input.url)||"";const url=new URL(raw,location.href);if(url.origin===location.origin&&url.pathname.startsWith("/api/")&&!url.pathname.startsWith("/api/auth/")){const headers=new Headers((init&&init.headers)||(input instanceof Request?input.headers:undefined));headers.set("Authorization","Bearer "+token);init=Object.assign({},init||{},{headers});}}catch(_){}return originalFetch(input,init);};window.__tdAuthFetchWrapped=true;}const header=document.querySelector(".app-header,header");if(header&&!document.getElementById("tdAuthSignOut")){const out=el("button",{id:"tdAuthSignOut",type:"button"},"Sign out");out.style.cssText="position:absolute;right:14px;top:12px;z-index:20;padding:7px 10px;border:1px solid #38516e;border-radius:9px;background:#14243a;color:#dbe8f7;font-size:11px;font-weight:700";out.addEventListener("click",()=>window.TDAuth.logout());header.style.position="relative";header.append(out);}x.gate.remove();document.documentElement.classList.remove("td-auth-pending");document.dispatchEvent(new CustomEvent("td-auth-ready",{detail:{email}}));};
 if(oldToken){request("me",null,oldToken).then(d=>unlock(oldToken,d.email)).catch(()=>{localStorage.removeItem(TOKEN_KEY);localStorage.removeItem(EMAIL_KEY);message("Session expire ho gaya. Email aur password se dobara Login karein.");});}
 const setMode=next=>{mode=next;x.title.textContent=mode==="signup"?"Create Account":"Login karein";x.submit.textContent=mode==="signup"?"Create Account":"Login";x.confirm.hidden=mode!=="signup";x.password.autocomplete=mode==="signup"?"new-password":"current-password";x.toggle.textContent=mode==="signup"?"Pehle se account hai? Login karein":"Naya account banayein";message(mode==="signup"?"Password kam se kam 8 characters ka rakhein.":"Apna registered email aur password enter karein.");};
 x.toggle.addEventListener("click",()=>setMode(mode==="login"?"signup":"login"));
 x.submit.addEventListener("click",async()=>{const email=x.email.value.trim().toLowerCase(),password=x.password.value;if(!email)return message("Pehle email address enter karein.");if(!password)return message("Password enter karein.");if(mode==="signup"&&password!==x.confirm.value)return message("Dono password match nahi kar rahe.");x.submit.disabled=true;message(mode==="signup"?"Account create ho raha hai…":"Login ho raha hai…");try{const d=await request(mode==="signup"?"create-account":"login-password",{email,password});if(d.verification_required){mode="login";x.title.textContent="Email verify karein";x.submit.textContent="Login";x.confirm.hidden=true;x.password.autocomplete="current-password";x.toggle.textContent="Naya account banayein";message(d.message||"Verification link email par bhej diya hai. Email verify karke Login karein.");return;}unlock(d.token,d.email);}catch(e){message(e.message);}finally{x.submit.disabled=false;}});
}
if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start,{once:true});else start();
})();