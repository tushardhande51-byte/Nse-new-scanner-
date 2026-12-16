/* Full NSE equity universe loader; separate from the FYERS Standard 100-symbol live cap. */
(function(root){
 "use strict";
 const CACHE_KEY="tdss_nse_equity_universe_v1", CACHE_MAX_AGE=86400000;
 const clean=v=>String(v||"").trim().toUpperCase().replace(/^NSE:/,"").replace(/-EQ$/,"");
 function normalize(payload){
  const rows=Array.isArray(payload)?payload:payload&&payload.stocks;
  if(!Array.isArray(rows))throw new Error("NSE universe response is invalid");
  const seen=new Set(),out=[];
  for(const row of rows){const symbol=clean(row&&row.symbol);if(!/^[A-Z0-9&._-]{1,32}$/.test(symbol)||seen.has(symbol))continue;seen.add(symbol);out.push({symbol,company:String(row.company||symbol),exchange:"NSE",instrument:"NSE:"+symbol+"-EQ"});}
  if(!out.length)throw new Error("No eligible NSE equity symbols returned");
  out.sort((a,b)=>a.symbol.localeCompare(b.symbol));return out;
 }
 function readCache(){try{const v=JSON.parse(root.localStorage.getItem(CACHE_KEY)||"null");if(v&&Array.isArray(v.stocks)&&v.stocks.length&&Date.now()-Number(v.cached_at)<CACHE_MAX_AGE)return {stocks:normalize(v.stocks),cached:true,cached_at:v.cached_at};}catch(e){}return null;}
 async function load(options){
  const opts=options||{},cached=readCache();if(cached&&!opts.force)return {...cached,source:"device cache",count:cached.stocks.length};
  const response=await fetch("/api/fyers/universe",{method:"GET",cache:"no-store",headers:{Accept:"application/json"}});
  const payload=await response.json();if(!response.ok)throw new Error(payload.error||"NSE universe request failed ("+response.status+")");
  const stocks=normalize(payload),result={stocks,count:stocks.length,source:payload.source||"NSE instrument master",updated_at:payload.updated_at||null,cached:false,cached_at:Date.now()};
  try{root.localStorage.setItem(CACHE_KEY,JSON.stringify({stocks,cached_at:Date.now(),source:result.source}));}catch(e){}
  return result;
 }
 function liveBatch(stocks,limit){const cap=Math.max(1,Math.min(100,Number(limit)||100));return normalize(stocks).slice(0,cap).map(x=>({...x,subscription_symbol:x.instrument}));}
 function stats(stocks,limit){const total=Array.isArray(stocks)?stocks.length:0,cap=Math.max(1,Math.min(100,Number(limit)||100));return {universe_total:total,standard_live_limit:cap,live_batch_count:Math.min(total,cap),rotation_remaining:Math.max(0,total-cap)};}
 root.TDNSEquityUniverse=Object.freeze({load,normalize,liveBatch,stats,CACHE_KEY,STANDARD_LIVE_LIMIT:100});
})(typeof window!=="undefined"?window:globalThis);