/* FYERS Data Socket controller: one connection, entitlement-gated 100/500 symbol cap, 60s NSE rotation. */
(function(root){
 "use strict";
 const API="https://td-stock-scanner.vercel.app/api/fyers/socket-token";
 let socket=null,monitor=null,stocks=[],cursor=0,active=[],rotationTimer=null,uiTimer=null,stopping=false,starting=false,priority=[],liveLimit=100,planName="STANDARD";
 const clean=s=>String(s||"").trim().toUpperCase().replace(/^NSE:/,"").replace(/-EQ$/,"");
 function sdk(){return root.fyersDataSocket||(root.FyersWebSDK&&root.FyersWebSDK.fyersDataSocket)||(root.Fyers&&root.Fyers.fyersDataSocket)||null;}
 function paint(){
  if(!monitor)return;const s=monitor.snapshot();
  try{if(root.TDServiceBridge&&typeof root.TDServiceBridge.onSocketStatus==="function")root.TDServiceBridge.onSocketStatus(s.status,Number(s.ticksPerSecond)||0,Number(s.subscribedCount)||0);}catch(ignore){}
  const status=root.document.getElementById("nseWsStatus"),speed=root.document.getElementById("nseWsSpeed"),age=root.document.getElementById("nseWsLastTick"),count=root.document.getElementById("nseWsSymbols"),note=root.document.getElementById("nseWsNote"),queue=root.document.getElementById("nseRotationCount"),plan=root.document.getElementById("nseWsPlan");
  if(status)status.textContent=s.status;if(speed)speed.textContent=String(s.ticksPerSecond);
  if(age)age.textContent=s.lastTickAgeMs===null?"—":(s.lastTickAgeMs<1000?s.lastTickAgeMs+" ms":(s.lastTickAgeMs/1000).toFixed(1)+" s");
  if(count)count.textContent=s.subscribedCount+" / "+liveLimit;if(queue)queue.textContent=Math.max(0,stocks.length-s.subscribedCount).toLocaleString("en-IN");if(plan)plan.textContent="FYERS "+planName;
  if(note){const e=String(s.lastError||"");note.textContent=/token|auth|401|403|expired/i.test(e)?"FYERS token expired/rejected. Disconnect and Connect FYERS again. Tokens expire daily around 6:30 AM.":s.live?"Actual FYERS ticks received • "+s.subscribedCount+" symbols active • rotation every 60 seconds.":s.lastError?"Feed error: "+s.lastError:"Waiting for actual FYERS ticks. Standard limit: 100 symbols across all connections; other NSE symbols rotate every 60 seconds.";}
 }
 function receive(message){
  let row=message;if(typeof row==="string"){try{row=JSON.parse(row);}catch(e){return;}}
  if(row instanceof ArrayBuffer){try{row=JSON.parse(new TextDecoder().decode(row));}catch(e){return;}}
  if(Array.isArray(row)){row.forEach(receive);return;}if(!row||typeof row!=="object")return;
  if(monitor&&monitor.record(row)){const item=monitor.quote(row.symbol||row.n||(row.v&&row.v.symbol));if(item&&typeof root.onTDFyersLiveTick==="function")root.onTDFyersLiveTick(item);paint();}
 }
 function subscribeBatch(){
  if(!socket||typeof socket.isConnected!=="function"||!socket.isConnected()||!stocks.length||stopping)return false;
  const batch=root.TDNSEquityUniverse.selectBatch(stocks,liveLimit,cursor,priority),next=batch.stocks.map(x=>x.subscription_symbol||x.instrument);
  try{if(active.length)socket.unsubscribe(active.slice());socket.subscribe(next);active=next;cursor=batch.nextCursor;monitor.setSubscribedSymbols(active);paint();return true;}
  catch(e){monitor.setError(e);paint();return false;}
 }
 function clearTimers(){if(rotationTimer)root.clearInterval(rotationTimer);if(uiTimer)root.clearInterval(uiTimer);rotationTimer=null;uiTimer=null;}
 async function start(options){
  if(socket||starting)return {ok:!!socket,alreadyStarted:true};starting=true;stopping=false;
  priority=(options&&Array.isArray(options.prioritySymbols)?options.prioritySymbols:[]).map(clean).slice(0,20);
  monitor=root.TDFyersLiveMonitor.create({staleAfterMs:8000});paint();
  try{
   const session=root.localStorage.getItem("tdss_fyers_app_session_v1")||"";if(!/^[a-f0-9]{64}$/.test(session))throw new Error("Connect FYERS first.");
   const lib=sdk();if(!lib||typeof lib.getInstance!=="function")throw new Error("Official FYERS Web SDK unavailable. Internet check karke app reopen karein.");
   const [response,universe]=await Promise.all([root.fetch(API,{method:"POST",headers:{"X-TD-Fyers-Session":session},cache:"no-store"}),root.TDNSEquityUniverse.load()]);
   const auth=await response.json();if(!response.ok||!auth.ok||!auth.access_token||!auth.app_id)throw new Error(auth.error||"FYERS socket authorization failed. Connect FYERS again.");
   const claimedPlan=String(auth.plan||auth.subscription_plan||auth.fyers_plan||"").trim().toUpperCase();\n   const claimedLimit=Number(auth.live_symbol_limit??auth.max_symbols??auth.subscription_limit)||0;\n   const verifiedPrime=auth.entitlement_verified===true&&(claimedPlan==="PRIME"||claimedPlan==="FYERS PRIME")&&claimedLimit>=500;\n   liveLimit=verifiedPrime?500:100;planName=verifiedPrime?"PRIME":"STANDARD";\n   monitor=root.TDFyersLiveMonitor.create({staleAfterMs:8000,maxSubscriptions:liveLimit});\n   stocks=universe.stocks;cursor=0;const token=auth.app_id+":"+auth.access_token;
   const candidate=lib.getInstance(token,"",true);
   if(!candidate||typeof candidate.on!=="function"||typeof candidate.connect!=="function"||typeof candidate.subscribe!=="function")throw new Error("FYERS SDK socket interface incomplete.");
   socket=candidate;
   socket.on("connect",()=>{if(stopping)return;monitor.setConnected(true);subscribeBatch();paint();});
   socket.on("message",receive);socket.on("error",e=>{monitor.setError(e);paint();});socket.on("close",()=>{if(!stopping)monitor.setReconnecting(true);paint();});
   if(typeof socket.autoReconnect==="function")socket.autoReconnect(50);else if(typeof socket.autoreconnect==="function")socket.autoreconnect(50);
   socket.connect();rotationTimer=root.setInterval(subscribeBatch,60000);uiTimer=root.setInterval(paint,1000);
   return {ok:true,universeCount:stocks.length,liveLimit,plan:planName,rotationMs:60000};
  }catch(e){const failed=socket;socket=null;clearTimers();if(failed){try{failed.close&&failed.close();}catch(ignore){}try{failed.disconnect&&failed.disconnect();}catch(ignore){}}if(monitor)monitor.setError(e);paint();return {ok:false,error:e.message||"FYERS socket start failed"};}
  finally{starting=false;}
 }
 function stop(){stopping=true;clearTimers();const old=socket;socket=null;active=[];if(monitor)monitor.reset();if(old){try{if(typeof old.close==="function")old.close();else if(typeof old.disconnect==="function")old.disconnect();}catch(e){}}paint();return true;}
 function quote(symbol){if(!monitor)return null;const item=monitor.quote(symbol);if(!item||Date.now()-item.receivedAt>8000)return null;const raw=item.raw||{};return {...raw,symbol:raw.symbol||("NSE:"+clean(symbol)+"-EQ"),lp:item.price,ltp:item.price,source:"WEBSOCKET",receivedAt:item.receivedAt};}
 function snapshot(){return monitor?monitor.snapshot():{status:"DISCONNECTED",live:false,ticksPerSecond:0,subscribedCount:0,lastTickAgeMs:null};}
 root.TDFyersLiveSocket=Object.freeze({start,stop,snapshot,quote,getLiveLimit:()=>liveLimit,getPlan:()=>planName});
})(typeof window!=="undefined"?window:globalThis);
