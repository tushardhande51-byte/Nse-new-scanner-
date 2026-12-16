/* One FYERS Data Socket instance, Standard-plan 100-symbol cap, and honest tick health. */
(function(root){
 "use strict";
 const API="https://td-stock-scanner.vercel.app/api/fyers/socket-token";
 let socket=null,monitor=null,stocks=[],cursor=0,active=[],rotationTimer=null,uiTimer=null,stopping=false,starting=false,lastMessage="";
 let priority=[];
 const clean=s=>String(s||"").trim().toUpperCase().replace(/^NSE:/,"").replace(/-EQ$/,"");
 function sdk(){return root.fyersDataSocket||(root.FyersWebSDK&&root.FyersWebSDK.fyersDataSocket)||(root.Fyers&&root.Fyers.fyersDataSocket)||null;}
 function paint(){
  if(!monitor)return;
  const s=monitor.snapshot(),status=document.getElementById("nseWsStatus"),speed=document.getElementById("nseWsSpeed"),age=document.getElementById("nseWsLastTick"),count=document.getElementById("nseWsSymbols"),note=document.getElementById("nseWsNote");
  if(status)status.textContent=s.status;
  if(speed)speed.textContent=String(s.ticksPerSecond);
  if(age)age.textContent=s.lastTickAgeMs===null?"—":(s.lastTickAgeMs<1000?s.lastTickAgeMs+" ms":(s.lastTickAgeMs/1000).toFixed(1)+" s");
  if(count)count.textContent=s.subscribedCount+" / 100";
  if(note)note.textContent=s.live?"Real FYERS ticks received. "+s.subscribedCount+" symbols subscribed; remaining NSE symbols rotate in batches.":s.lastError?"Feed error: "+s.lastError:"Only a received FYERS price tick can change status to LIVE. Standard limit is 100 symbols across all connections.";
 }
 function receive(message){
  let row=message;
  if(typeof row==="string"){try{row=JSON.parse(row);}catch(e){return;}}
  if(Array.isArray(row)){row.forEach(receive);return;}
  if(!row||typeof row!=="object")return;
  if(monitor&&monitor.record(row)){const s=monitor.quote(row.symbol||row.n||(row.v&&row.v.symbol));if(s&&typeof root.onTDFyersLiveTick==="function")root.onTDFyersLiveTick(s);paint();}
 }
 function subscribeBatch(){
  if(!socket||!socket.isConnected||!socket.isConnected()||!stocks.length)return false;
  const batch=root.TDNSEquityUniverse.selectBatch(stocks,100,cursor,priority);
  const next=batch.stocks.map(x=>x.subscription_symbol||x.instrument);
  if(active.length){try{socket.unsubscribe(active.slice());}catch(e){monitor.setError(e);paint();return false;}}
  try{
   socket.subscribe(next);
   active=next;
   cursor=batch.nextCursor;
   monitor.setSubscribedSymbols(active);
   paint();
   return true;
  }catch(e){monitor.setError(e);paint();return false;}
 }
 async function start(options){
  if(socket||starting)return {ok:!!socket,alreadyStarted:true};
  starting=true;stopping=false;priority=(options&&Array.isArray(options.prioritySymbols)?options.prioritySymbols:[]).map(clean).slice(0,20);
  monitor=root.TDFyersLiveMonitor.create({staleAfterMs:8000});
  paint();
  try{
   const session=localStorage.getItem("tdss_fyers_app_session_v1")||"";
   if(!/^[a-f0-9]{64}$/.test(session))throw new Error("Connect FYERS first.");
   const lib=sdk();
   if(!lib||typeof lib.getInstance!=="function")throw new Error("FYERS Web SDK load nahi hua. Internet check karke app restart karein.");
   const [response,universe]=await Promise.all([
    fetch(API,{method:"POST",headers:{"X-TD-Fyers-Session":session},cache:"no-store"}),
    root.TDNSEquityUniverse.load()
   ]);
   const auth=await response.json();
   if(!response.ok||!auth.ok||!auth.access_token||!auth.app_id)throw new Error(auth.error||"FYERS socket authorization failed.");
   stocks=universe.stocks;
   const token=auth.app_id+":"+auth.access_token;
   socket=lib.getInstance(token,"");
   socket.on("connect",function(){if(stopping)return;monitor.setConnected(true);subscribeBatch();paint();});
   socket.on("message",receive);
   socket.on("error",function(e){monitor.setError(e);paint();});
   socket.on("close",function(){if(!stopping)monitor.setReconnecting(true);paint();});
   if(typeof socket.autoReconnect==="function")socket.autoReconnect(10);
   else if(typeof socket.autoreconnect==="function")socket.autoreconnect(10);
   socket.connect();
   rotationTimer=setInterval(subscribeBatch,60000);
   uiTimer=setInterval(paint,1000);
   return {ok:true,universeCount:stocks.length};
  }catch(e){if(monitor)monitor.setError(e);paint();return {ok:false,error:e.message||"FYERS socket start failed"};}
  finally{starting=false;}
 }
 function stop(){
  stopping=true;
  if(rotationTimer)clearInterval(rotationTimer);rotationTimer=null;
  if(uiTimer)clearInterval(uiTimer);uiTimer=null;
  if(socket){try{if(typeof socket.close==="function")socket.close();else if(typeof socket.disconnect==="function")socket.disconnect();}catch(e){}}
  socket=null;active=[];if(monitor)monitor.reset();paint();
  return true;
 }
 function quote(symbol){
  if(!monitor)return null;
  const item=monitor.quote(symbol);
  if(!item||Date.now()-item.receivedAt>8000)return null;
  const raw=item.raw||{};
  return {...raw,symbol:raw.symbol||("NSE:"+clean(symbol)+"-EQ"),lp:item.price,ltp:item.price,receivedAt:item.receivedAt};
 }
 function snapshot(){return monitor?monitor.snapshot():{status:"DISCONNECTED",live:false,ticksPerSecond:0,subscribedCount:0,lastTickAgeMs:null};}
 root.TDFyersLiveSocket=Object.freeze({start,stop,snapshot,quote});
})(typeof window!=="undefined"?window:globalThis);
