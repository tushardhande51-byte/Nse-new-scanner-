/* TD FYERS live-feed health monitor. It reports real received ticks only; it does not simulate a feed. */
(function(root){
 "use strict";
 const cleanSymbol=value=>String(value||"").trim().toUpperCase().replace(/^NSE:/,"").replace(/-EQ$/,"");
 function create(options){
  const opts=options||{},staleAfterMs=Math.max(1000,Number(opts.staleAfterMs)||8000),maxSubscriptions=Math.max(1,Math.min(500,Math.floor(Number(opts.maxSubscriptions)||100)));
  let connected=false,reconnecting=false,lastError=null,lastTickAt=null,tickTimes=[],subscribed=[];
  const prices=new Map();
  function record(message,now){
   const at=Number.isFinite(now)?now:Date.now(),row=message&&typeof message==="object"?message:{};
   const raw=row.symbol||row.n||row.v&&row.v.symbol||"";
   const symbol=cleanSymbol(raw),price=Number(row.ltp??row.lp??(row.v&&row.v.lp));
   if(!symbol||!Number.isFinite(price)||price<=0)return false;
   tickTimes.push(at);tickTimes=tickTimes.filter(t=>at-t<1000&&t<=at);
   lastTickAt=at;prices.set(symbol,{symbol,price,receivedAt:at,raw:row});
   lastError=null;return true;
  }
  function setConnected(value){connected=!!value;if(connected)reconnecting=false;}
  function setReconnecting(value){reconnecting=!!value;if(reconnecting)connected=false;}
  function setError(error){lastError=String(error&&error.message||error||"Feed error");connected=false;reconnecting=false;}
  function setSubscribedSymbols(symbols){
   const seen=new Set();subscribed=(Array.isArray(symbols)?symbols:[]).map(cleanSymbol).filter(s=>/^[A-Z0-9&._-]{1,32}$/.test(s)&&!seen.has(s)&&seen.add(s)).slice(0,maxSubscriptions);
   return subscribed.slice();
  }
  function snapshot(now){
   const at=Number.isFinite(now)?now:Date.now(),age=lastTickAt===null?null:Math.max(0,at-lastTickAt);
   tickTimes=tickTimes.filter(t=>at-t<1000&&t<=at);
   const fresh=connected&&age!==null&&age<=staleAfterMs;
   return {connected,reconnecting,status:!connected?(reconnecting?"RECONNECTING":"DISCONNECTED"):age===null?"WAITING FOR FIRST TICK":fresh?"LIVE":"STALE",live:fresh,ticksPerSecond:tickTimes.length,lastTickAgeMs:age,subscribedCount:subscribed.length,subscribedSymbols:subscribed.slice(),lastError};
  }
  function quote(symbol){return prices.get(cleanSymbol(symbol))||null;}
  function reset(){connected=false;reconnecting=false;lastError=null;lastTickAt=null;tickTimes=[];subscribed=[];prices.clear();}
  return Object.freeze({record,setConnected,setReconnecting,setError,setSubscribedSymbols,snapshot,quote,reset,STALE_AFTER_MS:staleAfterMs,MAX_SUBSCRIPTIONS:maxSubscriptions});
 }
 root.TDFyersLiveMonitor=Object.freeze({create,cleanSymbol});
})(typeof window!=="undefined"?window:globalThis);
