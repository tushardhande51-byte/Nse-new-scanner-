/* TD Upstox market-data adapter.
 * Upstox uses a separate private access key; no FYERS session is required.
 * Analytics token remains server-side. */
(function(root){
  "use strict";
  const HISTORY_ENDPOINT="/api/fyers/history";
  const QUOTES_ENDPOINT="/api/fyers/quotes";
  const ACCESS_KEY_STORAGE="tdss_upstox_private_access_key_v1";
  function appHeaders(){
    const key=String(root.localStorage.getItem(ACCESS_KEY_STORAGE)||"").trim();
    if(!/^[a-f0-9]{64}$/.test(key)) throw new Error("Enter and save your TD Upstox private access key first.");
    return {"X-TD-Upstox-Key":key};
  }
  async function request(params){
    const endpoint=params.action==="history"||params.action==="status"||params.action==="instruments"?HISTORY_ENDPOINT:QUOTES_ENDPOINT;
    const query={...params,provider:"upstox"};
    const url=endpoint+"?"+new URLSearchParams(query).toString();
    const headers=appHeaders();
    let lastError=null;
    for(let attempt=0;attempt<3;attempt++){
      const controller=new AbortController();
      const timer=setTimeout(()=>controller.abort(),25000);
      try{
        const response=await root.fetch(url,{method:"GET",headers,cache:"no-store",signal:controller.signal});
        let data={};try{data=await response.json();}catch(ignore){}
        if(response.ok)return data;
        const message=data.error||data.message||"Upstox API request failed ("+response.status+")";
        if([429,502,503,504].includes(response.status)&&attempt<2){
          await new Promise(resolve=>setTimeout(resolve,1000*(attempt+1)*2));
          continue;
        }
        throw new Error(message);
      }catch(error){
        lastError=error;
        if(error&&error.name==="AbortError")lastError=new Error("Upstox "+String(params.resolution||params.action||"data")+" request timed out after 25 seconds.");
        if(attempt<2&&lastError&&/timed out|network|fetch/i.test(lastError.message||"")){
          await new Promise(resolve=>setTimeout(resolve,1000*(attempt+1)*2));
          continue;
        }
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
  const MASTER_CACHE_KEY="tdss_upstox_nse_eq_master_v1";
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
    const bySymbol=Object.create(null),byIsin=Object.create(null);
    result.instruments.forEach(item=>{
      const symbol=String(item.symbol||"").trim().toUpperCase();
      if(symbol&&/^NSE_EQ\|[A-Z0-9]+$/.test(String(item.instrument_key||""))) bySymbol[symbol]=item;
      const isin=String(item.isin||"").trim().toUpperCase();if(isin)byIsin[isin]=item;
    });
    const snapshot={ok:true,provider:"UPSTOX",count:result.instruments.length,savedAt:Date.now(),instruments:result.instruments,bySymbol,byIsin};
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
  async function history(instrumentKey,resolution,fromDate,toDate){
    if(!/^NSE_EQ\|[A-Z0-9]+$/.test(String(instrumentKey||""))) throw new Error("Invalid Upstox NSE instrument key.");
    return request({action:"history",instrument_key:instrumentKey,resolution:String(resolution||"D"),from_date:fromDate,to_date:toDate});
  }
  async function dailyHistory(instrumentKey,fromDate,toDate){return history(instrumentKey,"D",fromDate,toDate);}
  async function quotes(instrumentKeys){
    if(!Array.isArray(instrumentKeys)||!instrumentKeys.length||instrumentKeys.length>500) throw new Error("Provide 1-500 Upstox instrument keys.");
    const payload=await request({action:"quotes",instrument_key:instrumentKeys.join(",")});
    const raw=payload&&payload.data&&typeof payload.data==="object"?payload.data:{};
    const normalized={};
    Object.keys(raw).forEach(key=>{
      const q=raw[key]||{},last=Number(q.last_price),previous=Number(q.cp??q.close_price);
      normalized[key]={lp:Number.isFinite(last)?last:null,ltp:Number.isFinite(last)?last:null,
        chp:Number.isFinite(last)&&Number.isFinite(previous)&&previous>0?(last-previous)/previous*100:null,
        prev_close:Number.isFinite(previous)?previous:null,source:"UPSTOX"};
    });
    return {ok:payload&&payload.status==="success",data:normalized,raw:payload};
  }
  function mount(){
    if(root.document.getElementById("tdUpstoxIntegrationCard")) return;
    const main=root.document.querySelector("main");
    if(!main) return;
    const card=root.document.createElement("section");
    card.id="tdUpstoxIntegrationCard";
    card.style.cssText="margin:10px 0 16px;padding:13px 14px;border:1px solid var(--line,#263952);border-radius:14px;background:var(--panel,#101d30);";
    card.innerHTML='<div style="display:flex;align-items:center;justify-content:space-between;gap:8px"><strong style="font-size:13px">Upstox Data Connection</strong><span id="tdUpstoxBadge" style="font-size:10px;padding:4px 8px;border-radius:20px;background:#3b321c;color:#f2d17a">PRIVATE KEY NEEDED</span></div><div id="tdUpstoxMessage" style="font-size:11px;color:var(--muted,#9aabc1);margin:7px 0 10px">Upstox works independently of FYERS. Enter your private TD access key after adding the same key to Vercel.</div><input id="tdUpstoxPrivateKey" type="password" autocomplete="off" placeholder="TD Upstox private access key (64 characters)" style="display:block;width:100%;box-sizing:border-box;margin:8px 0;padding:10px;border:1px solid var(--line,#263952);border-radius:9px;background:var(--bg,#0b1524);color:inherit;font-size:11px"><div style="display:flex;gap:8px;flex-wrap:wrap"><button id="tdUpstoxSaveKey" type="button" style="border:1px solid var(--line,#263952);border-radius:9px;padding:8px 12px;background:transparent;color:inherit;font-size:11px;font-weight:700">Save Private Key</button><button id="tdUpstoxCheck" type="button" style="border:1px solid var(--line,#263952);border-radius:9px;padding:8px 12px;background:transparent;color:inherit;font-size:11px;font-weight:700">Check API Setup</button></div>';
    const selector=root.document.createElement("div");
    selector.style.cssText="display:flex;align-items:center;gap:8px;margin:8px 0";
    selector.innerHTML='<label for="tdDataProvider" style="font-size:11px;font-weight:700">Scanner Data Provider</label><select id="tdDataProvider" style="padding:7px 10px;border:1px solid var(--line,#263952);border-radius:8px;background:var(--bg,#0b1524);color:inherit;font-size:11px"><option value="FYERS">FYERS (default)</option><option value="UPSTOX">Upstox (private use)</option></select>';
    card.appendChild(selector);
    const providerSelect=selector.querySelector("#tdDataProvider");providerSelect.value=getProvider();
    providerSelect.addEventListener("change",async()=>{providerSelect.disabled=true;try{providerSelect.value=await setProvider(providerSelect.value);card.querySelector("#tdUpstoxMessage").textContent="Scanner provider set to "+providerSelect.value+". FYERS live socket remains unchanged.";}catch(error){providerSelect.value=getProvider();card.querySelector("#tdUpstoxMessage").textContent=error.message;}finally{providerSelect.disabled=false;}});
    main.insertBefore(card,main.firstChild);
    const keyInput=card.querySelector("#tdUpstoxPrivateKey");
    const savedKey=String(root.localStorage.getItem(ACCESS_KEY_STORAGE)||"");
    if(savedKey) keyInput.value=savedKey;
    card.querySelector("#tdUpstoxSaveKey").addEventListener("click",()=>{
      const key=String(keyInput.value||"").trim();
      if(!/^[a-f0-9]{64}$/.test(key)){card.querySelector("#tdUpstoxMessage").textContent="Private key must be exactly 64 hexadecimal characters.";return;}
      root.localStorage.setItem(ACCESS_KEY_STORAGE,key);
      card.querySelector("#tdUpstoxMessage").textContent="Private key saved on this device. Now tap Check API Setup.";
    });
    const button=card.querySelector("#tdUpstoxCheck");
    button.addEventListener("click",async()=>{
      button.disabled=true;button.textContent="Checking...";
      const message=card.querySelector("#tdUpstoxMessage"),badge=card.querySelector("#tdUpstoxBadge");
      try{
        const result=await status();
        badge.textContent=result.configured?"SERVER CONFIGURED":"TOKEN PENDING";
        badge.style.background=result.configured?"#173b32":"#3b321c";
        badge.style.color=result.configured?"#82e5bb":"#f2d17a";
        message.textContent=result.message;
        if(result.configured){
          const master=await instrumentMaster();
          message.textContent=result.message+" NSE cash-equity master loaded: "+master.count+" instruments. Symbol mapping is ready for scanner integration.";
        }
      }catch(error){
        badge.textContent="NOT CONNECTED";
        message.textContent=error.message;
      }finally{button.disabled=false;button.textContent="Check API Setup";}
    });
  }
  root.TDUpstoxData=Object.freeze({status,getProvider,setProvider,instrumentMaster,instrumentKeyFor,history,dailyHistory,quotes,mount});
  if(root.document.readyState==="loading")root.document.addEventListener("DOMContentLoaded",mount,{once:true});else mount();
})(typeof window!=="undefined"?window:globalThis);
