/* TD Upstox market-data adapter.
 * Upstox uses a separate private access key; no FYERS session is required.
 * Analytics token remains server-side. */
(function(root){
  "use strict";
  // Native Capacitor builds must call the deployed Preview API, not localhost.
  const host=String(root.location&&root.location.hostname||"").toLowerCase();
  const isRemoteWeb=!!(root.location&&/^https?:$/.test(root.location.protocol)&&host!=="localhost"&&host!=="127.0.0.1");
  const API_BASE=isRemoteWeb?root.location.origin:"https://td-stock-scanner-git-td-global-alpha-ae2f6d-tushardhande51-byte.vercel.app";
  const HISTORY_ENDPOINT=API_BASE+"/api/fyers/history";
  const QUOTES_ENDPOINT=API_BASE+"/api/fyers/quotes";
  const APP_SESSION_STORAGE="tdss_upstox_app_session_v1";
  function appHeaders(){
    const session=String(root.localStorage.getItem(APP_SESSION_STORAGE)||"").trim();
    const auth=String(root.TDAuth&&root.TDAuth.token||root.localStorage.getItem("tdss_auth_token_v1")||"").trim();
    if(!/^[a-f0-9]{64}$/.test(session)) throw new Error("Connect Upstox securely first.");
    if(!/^[a-f0-9]{64}$/.test(auth)) throw new Error("TD email login required. Please login again.");
    return {"X-TD-Upstox-Session":session,"Authorization":"Bearer "+auth};
  }
  async function request(params){
    const endpoint=params.action==="history"||params.action==="status"||params.action==="instruments"?HISTORY_ENDPOINT:QUOTES_ENDPOINT;
    const query={...params,provider:"upstox"};
    const url=endpoint+"?"+new URLSearchParams(query).toString();
    const headers=appHeaders(); let lastError=null;
    for(let attempt=0;attempt<3;attempt++){
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),25000);
      try{
        const response=await root.fetch(url,{method:"GET",headers,cache:"no-store",signal:controller.signal});
        let data={};try{data=await response.json();}catch(ignore){}
        if(response.ok)return data;
        const message=data.error||data.message||"Upstox API request failed ("+response.status+")";
        if([429,502,503,504].includes(response.status)&&attempt<2){await new Promise(resolve=>setTimeout(resolve,1000*(attempt+1)*2));continue;}
        throw new Error(message);
      }catch(error){
        lastError=error;if(error&&error.name==="AbortError")lastError=new Error("Upstox request timed out.");
        if(attempt<2&&/timed out|network|fetch/i.test(lastError.message||"")){await new Promise(resolve=>setTimeout(resolve,1000*(attempt+1)*2));continue;}
        throw lastError;
      }finally{clearTimeout(timer);}
    }
    throw lastError||new Error("Upstox request failed.");
  }
  const PROVIDER_KEY="tdss_market_data_provider_v1";
  function getProvider(){return String(root.localStorage.getItem(PROVIDER_KEY)||"FYERS").toUpperCase()==="UPSTOX"?"UPSTOX":"FYERS";}
  async function setProvider(value){
    const next=String(value||"").toUpperCase();
    if(next!=="FYERS"&&next!=="UPSTOX")throw new Error("Select FYERS or UPSTOX.");
    if(next==="UPSTOX"){const result=await status();if(!result.configured)throw new Error(result.message||"Upstox token is not configured.");await instrumentMaster();}
    root.localStorage.setItem(PROVIDER_KEY,next);return next;
  }
  async function status(){return request({action:"status"});}
  const MASTER_CACHE_KEY="tdss_upstox_nse_eq_master_v4";
  async function instrumentMaster(options){
    const force=!!(options&&options.force);
    if(!force){
      try{
        const cached=JSON.parse(root.localStorage.getItem(MASTER_CACHE_KEY)||"null");
        if(cached&&Array.isArray(cached.instruments)&&cached.instruments.length&&Date.now()-Number(cached.savedAt)<12*60*60*1000) return cached;
      }catch(ignore){}
    }
    const result=await request({action:"instruments"});
    if(!result||!result.ok||!Array.isArray(result.instruments)||!result.instruments.length) throw new Error("Upstox NSE instrument master is empty or invalid.");
    const bySymbol=Object.create(null),byIsin=Object.create(null),byIndex=Object.create(null);
    result.instruments.forEach(item=>{
      const symbol=String(item.symbol||"").trim().toUpperCase();
      if(symbol&&/^NSE_EQ\|[A-Z0-9]+$/.test(String(item.instrument_key||""))) bySymbol[symbol]=item;
      const isin=String(item.isin||"").trim().toUpperCase();if(isin)byIsin[isin]=item;
    });
    const indexes=Array.isArray(result.indexes)?result.indexes:[];
    indexes.forEach(item=>{const key=String(item.instrument_key||"");const names=[item.symbol,item.name].map(v=>String(v||"").toUpperCase().replace(/[^A-Z0-9]/g,"")).filter(Boolean);names.forEach(name=>{byIndex[name]=key;});});
    const snapshot={ok:true,provider:"UPSTOX",count:result.instruments.length,indexCount:indexes.length,savedAt:Date.now(),instruments:result.instruments,indexes,bySymbol,byIsin,byIndex};
    try{root.localStorage.setItem(MASTER_CACHE_KEY,JSON.stringify(snapshot));}catch(ignore){}
    return snapshot;
  }
  async function instrumentKeyFor(symbol){
    const master=await instrumentMaster();
    const clean=String(symbol||"").trim().toUpperCase().replace(/^NSE:/,"").replace(/-EQ$/,"");
    const item=master.bySymbol&&master.bySymbol[clean];
    if(!item) throw new Error("Upstox instrument key not found for "+clean);
    return item.instrument_key;
  }
  async function indexInstrumentKeyFor(name){
    const master=await instrumentMaster();
    const clean=String(name||"").toUpperCase().replace(/[^A-Z0-9]/g,"");
    const aliasMap={
      NIFTY50:["NIFTY50","NIFTY50INDEX"],
      SENSEX:["SENSEX","BSESENSEX","SPBSESENSEX"],
      NIFTYBANK:["NIFTYBANK","BANKNIFTY"],
      NIFTYIT:["NIFTYIT","NIFTYITINDEX"],
      NIFTYFINANCIALSERVICES:["NIFTYFINANCIALSERVICES","NIFTYFINANCIALSERVICE","NIFTYFINSERVICE","NIFTYFINANCIALSERVICES25","NIFTYFINANCIALSERVICES50"],
      NIFTYCONSUMERDURABLES:["NIFTYCONSUMERDURABLES","NIFTYCONSUMERDURABLE"],
      NIFTYINFRA:["NIFTYINFRA","NIFTYINFRASTRUCTURE"],
      NIFTYINDIAMFG:["NIFTYINDIAMFG","NIFTYINDIAMANUFACTURING","NIFTYINDIAMFGINDEX"],
      NIFTYINDIATOURISM:["NIFTYINDIATOURISM","NIFTYINDTOURISM","NIFTYTOURISM"]
    };
    const aliases=aliasMap[clean]||[clean];
    for(const alias of aliases){if(master.byIndex&&master.byIndex[alias])return master.byIndex[alias];}
    // Upstox index master labels vary slightly between API versions.
    const matched=Object.entries(master.byIndex||{}).find(([key])=>aliases.some(alias=>key.startsWith(alias)||alias.startsWith(key)));
    if(matched)return matched[1];
    throw new Error("Upstox NSE index instrument not found for "+name);
  }
  async function history(instrumentKey,resolution,fromDate,toDate){
    if(!/^(?:NSE_EQ\|[A-Z0-9]+|NSE_INDEX\|[A-Za-z0-9 .&_-]+)$/.test(String(instrumentKey||""))) throw new Error("Invalid Upstox NSE instrument key.");
    return request({action:"history",instrument_key:instrumentKey,resolution:String(resolution||"D"),from_date:fromDate,to_date:toDate});
  }
  async function dailyHistory(instrumentKey,fromDate,toDate){return history(instrumentKey,"D",fromDate,toDate);}
  async function quotes(instrumentKeys){
    if(!Array.isArray(instrumentKeys)||!instrumentKeys.length||instrumentKeys.length>500) throw new Error("Provide 1-500 Upstox instrument keys.");
    const requested=instrumentKeys.map(key=>String(key||"").trim()).filter(Boolean);
    const payload=await request({action:"quotes",instrument_key:requested.join(",")});
    const raw=payload&&payload.data&&typeof payload.data==="object"?payload.data:{};
    const normalized={};
    // Resolve exchange-symbol response keys even when Upstox omits instrument_token.
    const master=await instrumentMaster();
    const requestedBySymbol=Object.create(null);
    Object.entries(master.bySymbol||{}).forEach(([symbol,item])=>{
      if(item&&item.instrument_key)requestedBySymbol[symbol]=String(item.instrument_key);
    });
    Object.keys(raw).forEach(key=>{
      const q=raw[key]||{},last=Number(q.last_price??q.ltp??q.lp),previous=Number(q.cp??q.close_price);
      const quote={lp:Number.isFinite(last)&&last>0?last:null,ltp:Number.isFinite(last)&&last>0?last:null,
        chp:Number.isFinite(last)&&Number.isFinite(previous)&&previous>0?(last-previous)/previous*100:null,
        prev_close:Number.isFinite(previous)&&previous>0?previous:null,source:"UPSTOX",
        instrument_token:String(q.instrument_token||q.instrument_key||"")};
      // Upstox V3 keys its data object by exchange trading symbol (for example
      // NSE_EQ:SYMBOL), while the request uses NSE_EQ|ISIN. Bridge both keys
      // using the response's instrument_token so consumers can look up the
      // exact instrument key they requested.
      normalized[key]=quote;
      const token=quote.instrument_token.trim();
      if(token)normalized[token]=quote;
      const responseSymbol=key.includes(":")?key.slice(key.indexOf(":")+1).trim().toUpperCase():"";
      const symbolInstrumentKey=responseSymbol?requestedBySymbol[responseSymbol]:"";
      if(symbolInstrumentKey&&requested.includes(symbolInstrumentKey))normalized[symbolInstrumentKey]=quote;
      requested.forEach(requestedKey=>{
        if(token===requestedKey||key===requestedKey)normalized[requestedKey]=quote;
      });
    });
    return {ok:payload&&payload.status==="success",data:normalized,raw:payload};
  }
  function mount(){
    const host=root.document.getElementById("tdUpstoxSetup");
    if(!host||root.document.getElementById("tdUpstoxIntegrationCard"))return;
    const card=root.document.createElement("section");card.id="tdUpstoxIntegrationCard";
    card.style.cssText="margin:12px 0 0;padding:13px 14px;border:1px solid #30465e;border-radius:14px;background:#0d1929;color:#f4f7fb;";
    card.innerHTML='<div style="display:flex;align-items:center;justify-content:space-between;gap:8px"><strong style="font-size:13px">Upstox Secure Login</strong><span id="tdUpstoxBadge" style="font-size:10px;padding:4px 8px;border-radius:20px;background:#3b321c;color:#f2d17a">NOT CONNECTED</span></div><div id="tdUpstoxMessage" style="font-size:11px;color:#9aabc1;margin:7px 0 10px">Connect with your Upstox account. Your API secret stays on the secure server.</div><button id="tdUpstoxLogin" type="button" style="width:100%;border:1px solid #2868a8;border-radius:9px;padding:11px 12px;background:#1765ad;color:white;font-size:12px;font-weight:750">Connect Upstox</button><button id="tdUpstoxCheck" type="button" style="margin-top:8px;border:1px solid #30465e;border-radius:9px;padding:8px 12px;background:#14243a;color:inherit;font-size:11px;font-weight:700">Check Connection</button><button id="tdUpstoxBack" type="button" style="display:block;margin-top:10px;border:0;background:transparent;color:#9aabc1;padding:5px 0;font-size:11px">← Back to brokers</button>';
    host.appendChild(card);
    const message=card.querySelector("#tdUpstoxMessage"),badge=card.querySelector("#tdUpstoxBadge");
    card.querySelector("#tdUpstoxLogin").addEventListener("click",async()=>{
      const button=card.querySelector("#tdUpstoxLogin");button.disabled=true;button.textContent="Opening Upstox…";
      try{
        const auth=String(root.TDAuth&&root.TDAuth.token||root.localStorage.getItem("tdss_auth_token_v1")||"");
        if(!/^[a-f0-9]{64}$/.test(auth))throw new Error("TD email login required first.");
        const response=await root.fetch(API_BASE+"/api/upstox/login",{method:"POST",headers:{"Content-Type":"application/json","Authorization":"Bearer "+auth},body:"{}",cache:"no-store"});
        const data=await response.json().catch(()=>({}));
        if(!response.ok||!data.ok||!data.authorize_url)throw new Error(data.error||"Could not start Upstox login.");
        root.location.href=data.authorize_url;
      }catch(error){message.textContent=error.message||"Upstox login failed.";button.disabled=false;button.textContent="Connect Upstox";}
    });
    card.querySelector("#tdUpstoxCheck").addEventListener("click",async()=>{
      const button=card.querySelector("#tdUpstoxCheck");button.disabled=true;button.textContent="Checking...";
      try{const result=await status();if(!result.configured)throw new Error(result.message||"Upstox is not connected.");
        const master=await instrumentMaster();await setProvider("UPSTOX");
        badge.textContent="CONNECTED";badge.style.background="#173b32";badge.style.color="#82e5bb";
        message.textContent="Upstox secure session active. NSE cash-equity master: "+master.count+" instruments.";
        root.document.getElementById("tdBrokerPicker")?.classList.add("hidden");
        root.dispatchEvent(new CustomEvent("td-upstox-connected"));
      }catch(error){badge.textContent="NOT CONNECTED";message.textContent=error.message||"Upstox connection check failed.";}
      finally{button.disabled=false;button.textContent="Check Connection";}
    });
    card.querySelector("#tdUpstoxBack").addEventListener("click",()=>host.classList.add("hidden"));
    if(/^[a-f0-9]{64}$/.test(root.localStorage.getItem(APP_SESSION_STORAGE)||"")){
      status().then(r=>{if(r.configured){badge.textContent="SESSION SAVED";badge.style.background="#173b32";badge.style.color="#82e5bb";message.textContent="Secure Upstox session saved on this device. Tap Check Connection.";}}).catch(()=>{});
    }
  }
  root.TDUpstoxData=Object.freeze({status,getProvider,setProvider,instrumentMaster,instrumentKeyFor,indexInstrumentKeyFor,history,dailyHistory,quotes,mount});
  try{root.dispatchEvent(new CustomEvent("td-upstox-data-ready"));}catch(ignore){}
  if(root.document.readyState==="loading")root.document.addEventListener("DOMContentLoaded",mount,{once:true});else mount();
})(typeof window!=="undefined"?window:globalThis);
