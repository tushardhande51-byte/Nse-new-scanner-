/* Full NSE equity universe loader; separate from the FYERS Standard 100-symbol live cap. */
(function(root){
 "use strict";
 const CACHE_KEY="tdss_nse_equity_universe_v1", CACHE_MAX_AGE=86400000, API_URL="https://td-stock-scanner.vercel.app/api/fyers/universe", MAX_CONFIGURED_LIVE_LIMIT=500;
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
  const response=await fetch(API_URL,{method:"GET",cache:"no-store",headers:{Accept:"application/json"}});
  const raw=await response.text(),contentType=String(response.headers&&response.headers.get("content-type")||"").toLowerCase();
  let payload;try{payload=JSON.parse(raw);}catch(error){
   const html=/^\s*(?:<!doctype\s+html|<html|<head|<body)/i.test(raw);
   throw new Error("NSE API returned "+(html?"HTML instead of JSON":"invalid JSON")+" (HTTP "+response.status+", "+(contentType||"unknown content type")+"). Check Vercel API deployment /api/fyers/universe.");
  }
  if(!response.ok)throw new Error(payload.error||"NSE universe request failed ("+response.status+")");
  const stocks=normalize(payload),result={stocks,count:stocks.length,source:payload.source||"NSE instrument master",updated_at:payload.updated_at||null,cached:false,cached_at:Date.now()};
  try{root.localStorage.setItem(CACHE_KEY,JSON.stringify({stocks,cached_at:Date.now(),source:result.source}));}catch(e){}
  return result;
 }
 function capFor(limit){return Math.max(1,Math.min(MAX_CONFIGURED_LIVE_LIMIT,Math.floor(Number(limit)||100)));}\n function liveBatch(stocks,limit){const cap=capFor(limit);return normalize(stocks).slice(0,cap).map(x=>({...x,subscription_symbol:x.instrument}));}
 function selectBatch(stocks,limit,cursor,prioritySymbols){
  const all=normalize(stocks),cap=capFor(limit);
  const priority=new Set((Array.isArray(prioritySymbols)?prioritySymbols:[]).map(clean));
  const preferred=all.filter(x=>priority.has(x.symbol)).slice(0,cap);
  const chosen=new Set(preferred.map(x=>x.symbol));
  const rest=all.filter(x=>!chosen.has(x.symbol));
  const start=rest.length?((Math.max(0,Math.floor(Number(cursor)||0)))%rest.length):0;
  const need=cap-preferred.length,rotated=[];
  for(let i=0;i<Math.min(need,rest.length);i++)rotated.push(rest[(start+i)%rest.length]);
  const stocksOut=[...preferred,...rotated];
  const nextCursor=rest.length?(start+rotated.length)%rest.length:0;
  return {stocks:stocksOut.map(x=>({...x,subscription_symbol:x.instrument})),nextCursor,universeTotal:all.length,liveCount:stocksOut.length,rotationRemaining:Math.max(0,all.length-stocksOut.length)};
 }
 function stats(stocks,limit){const total=Array.isArray(stocks)?stocks.length:0,cap=capFor(limit);return {universe_total:total,standard_live_limit:cap,live_batch_count:Math.min(total,cap),rotation_remaining:Math.max(0,total-cap)};}
 root.TDNSEquityUniverse=Object.freeze({load,normalize,liveBatch,selectBatch,stats,CACHE_KEY,STANDARD_LIVE_LIMIT:100,MAX_CONFIGURED_LIVE_LIMIT});
})(typeof window!=="undefined"?window:globalThis);