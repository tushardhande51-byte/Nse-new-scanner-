/* TD Stock Scanner live FYERS candle adapter.
 * Runs scans only on the user's saved Watchlist (maximum 5 symbols per run).
 * Uses completed historical candles and the existing pure calculation engine.
 * No order placement and no market-wide claims.
 */
(function(root){
 "use strict";
 const API="https://td-stock-scanner.vercel.app/api/fyers";
 const finite=v=>typeof v==="number"&&Number.isFinite(v);
 const pad=n=>String(n).padStart(2,"0");
 function istParts(date){
  const p=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date);
  const o={};p.forEach(x=>o[x.type]=x.value);return o;
 }
 function dateString(date){const p=istParts(date);return p.year+"-"+p.month+"-"+p.day;}
 function timeString(date){return new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit",hour12:false}).format(date);}
 function dayString(date){return dateString(date);}
 function weekKey(date){
  const d=new Date(date.getTime());d.setUTCHours(0,0,0,0);
  const day=(d.getUTCDay()+6)%7;d.setUTCDate(d.getUTCDate()-day);
  return d.toISOString().slice(0,10);
 }
 function authHeaders(){
  const token=localStorage.getItem("tdss_fyers_app_session_v1")||"";
  if(!/^[a-f0-9]{64}$/.test(token))throw new Error("FYERS app session missing. Connect FYERS again.");
  return {"X-TD-Fyers-Session":token};
 }
 // One shared FIFO gate for every FYERS endpoint (history and quotes).
 // A 429 pauses the whole queue, not just the worker that happened to receive it.
 let lastFyersRequestAt=0,fyersCooldownUntil=0,fyersRequestQueue=Promise.resolve();
 const REQUEST_GAP_MS=1300,MAX_429_RETRIES=3;
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 function retryAfterMs(response){
  const ms=response&&response.headers?response.headers.get("X-Retry-After-Ms"):null;
  if(ms&&Number.isFinite(Number(ms))&&Number(ms)>0)return Math.min(180000,Number(ms));
  const raw=response&&response.headers?response.headers.get("Retry-After"):null;
  if(!raw)return 0;
  const seconds=Number(raw);
  if(Number.isFinite(seconds)&&seconds>0)return Math.min(180000,seconds*1000);
  const date=Date.parse(raw);
  return Number.isFinite(date)?Math.max(0,Math.min(180000,date-Date.now())):0;
 }
 async function fetchJsonNow(url,timeoutMs){
  for(let attempt=0;attempt<MAX_429_RETRIES;attempt++){
   const cooldown=Math.max(0,fyersCooldownUntil-Date.now());
   if(cooldown)await wait(cooldown);
   const pause=Math.max(0,REQUEST_GAP_MS-(Date.now()-lastFyersRequestAt));
   if(pause)await wait(pause);
   lastFyersRequestAt=Date.now();
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),timeoutMs);
   try{
    const r=await fetch(url,{headers:authHeaders(),cache:"no-store",signal:controller.signal});
    let data={};try{data=await r.json();}catch(e){}
    if(r.status===429){
     const fallback=Math.min(30000,5000*Math.pow(2,attempt));
     const delay=Math.max(retryAfterMs(r),fallback);
     fyersCooldownUntil=Math.max(fyersCooldownUntil,Date.now()+delay);
     if(attempt===MAX_429_RETRIES-1)throw new Error("FYERS rate limit (429). Shared request queue 30-120 seconds ke cooldown par hai. Thodi der baad scan resume karein.");
     continue;
    }
    if(!r.ok)throw new Error(data.error||data.message||"FYERS request failed ("+r.status+")");
    return data;
   }catch(e){
    if(e.name==="AbortError")throw new Error("FYERS candle request timed out");
    throw e;
   }finally{clearTimeout(timer);}
  }
  throw new Error("FYERS request failed");
 }
 function fetchJson(url,timeoutMs=25000){
  const task=fyersRequestQueue.then(()=>fetchJsonNow(url,timeoutMs));
  fyersRequestQueue=task.catch(()=>{});
  return task;
 }
 async function history(symbol,resolution,days,fromOverride){
  const to=new Date(),from=fromOverride instanceof Date?fromOverride:new Date(to.getTime()-days*86400000);
  const symbolCode="NSE:"+symbol.replace(/^NSE:/,"").replace(/-EQ$/,"")+"-EQ";
  const start=new Date(dateString(from)+"T00:00:00Z"),finish=new Date(dateString(to)+"T00:00:00Z");
  const rawRows=[];let cursor=new Date(start);
  while(cursor<=finish){
   const segmentEnd=new Date(Math.min(finish.getTime(),cursor.getTime()+366*86400000));
   const params=new URLSearchParams({symbol:symbolCode,resolution,range_from:cursor.toISOString().slice(0,10),range_to:segmentEnd.toISOString().slice(0,10)});
   const data=await fetchJson(API+"/history?"+params.toString());
   if(!Array.isArray(data.candles))throw new Error(data.message||data.code||"No "+resolution+" candle history for "+symbol);
   rawRows.push(...data.candles);
   cursor=new Date(segmentEnd.getTime()+86400000);
  }
  const uniqueRows=[...new Map(rawRows.filter(row=>Array.isArray(row)&&row.length>=6).map(row=>[String(row[0]),row])).values()];
  const now=new Date(),today=dateString(now),todayWeek=weekKey(now),nowTime=timeString(now);
  const marketClosed=nowTime>="15:30";
  const candles=uniqueRows.map(row=>{
   if(!Array.isArray(row)||row.length<6)return null;
   const d=new Date(Number(row[0])*1000);
   if(!Number.isFinite(d.getTime()))return null;
   const date=dayString(d),time=timeString(d);
   const open=Number(row[1]),high=Number(row[2]),low=Number(row[3]),close=Number(row[4]),volume=Number(row[5]);
   if(![open,high,low,close,volume].every(Number.isFinite)||high<Math.max(open,close)||low>Math.min(open,close)||volume<0)return null;
   let completed=true;
   if(resolution==="D"||resolution==="1D")completed=date<today||(date===today&&marketClosed);
   else if(resolution==="1W")completed=weekKey(d)!==todayWeek||(now.getDay()===5&&marketClosed)||now.getDay()===6||now.getDay()===0;
   else if(resolution==="1M"){
    const p=istParts(d),n=istParts(now);
    if(p.year===n.year&&p.month===n.month){
     const last=new Date(now.getFullYear(),now.getMonth()+1,0);
     while(last.getDay()===0||last.getDay()===6)last.setDate(last.getDate()-1);
     completed=now.getDate()>=last.getDate()&&marketClosed;
    }
   }else{
    const mins=Number(resolution);
    const start=d.getTime(),end=start+mins*60000;
    completed=end<=now.getTime();
   }
   return {time:time, date, open,high,low,close,volume,completed};
  }).filter(Boolean).filter(c=>c.completed).sort((a,b)=>(a.date+" "+a.time).localeCompare(b.date+" "+b.time));
  return candles;
 }
 async function quote(symbol){
  const clean=String(symbol||"").toUpperCase().replace(/^NSE:/,"").replace(/-EQ$/,"");
  const streamed=root.TDFyersLiveSocket&&root.TDFyersLiveSocket.quote?root.TDFyersLiveSocket.quote(clean):null;
  if(streamed)return streamed;
  const data=await fetchJson(API+"/quotes?symbols="+encodeURIComponent("NSE:"+clean+"-EQ"));
  if(!Array.isArray(data.d)||!data.d.length||!data.d[0].v)throw new Error("No live quote returned for "+clean);
  return data.d[0].v;
 }
 async function quoteSnapshot(symbols){
  if(!Array.isArray(symbols)||!symbols.length)throw new Error("No symbols supplied for quote snapshot");
  const clean=symbols.map(x=>String(x&&x.symbol||x||"").trim().toUpperCase()).filter(x=>/^(NSE|BSE):[A-Z0-9&._-]{1,32}(?:-EQ|-INDEX)?$/.test(x));
  if(!clean.length)throw new Error("No valid FYERS symbols supplied for quote snapshot");
  const data=await fetchJson(API+"/quotes?symbols="+encodeURIComponent(clean.join(",")));
  if(!Array.isArray(data.d))throw new Error("FYERS returned an invalid quote snapshot");
  return data;
 }
 async function quoteMany(symbols,onBatch){if(!Array.isArray(symbols)||!symbols.length)throw new Error("No symbols supplied for live quote refresh");const clean=symbols.map(x=>String(x&&x.symbol||x||"").toUpperCase().replace(/^NSE:/,"").replace(/-EQ$/,"")).filter(x=>/^[A-Z0-9&._-]{1,32}$/.test(x));const quotes=new Map(),missing=[];for(const symbol of clean){const streamed=root.TDFyersLiveSocket&&root.TDFyersLiveSocket.quote?root.TDFyersLiveSocket.quote(symbol):null;if(streamed)quotes.set(symbol,streamed);else missing.push(symbol);}for(let i=0;i<missing.length;i+=50){const chunk=missing.slice(i,i+50),names=chunk.map(x=>"NSE:"+x+"-EQ"),data=await fetchJson(API+"/quotes?symbols="+encodeURIComponent(names.join(",")));if(!Array.isArray(data.d))throw new Error("FYERS returned an invalid batch quote response");for(const item of data.d){const raw=String(item&&(item.n||item.v&&item.v.symbol)||"").toUpperCase().replace(/^NSE:/,"").replace(/-EQ$/,"");if(item&&item.v&&raw)quotes.set(raw,item.v);}if(typeof onBatch==="function")onBatch(clean.length-missing.length+Math.min(i+chunk.length,missing.length),clean.length);}if(typeof onBatch==="function"&&missing.length===0)onBatch(clean.length,clean.length);return clean.map(symbol=>({symbol,quote:quotes.get(symbol)||null,error:quotes.has(symbol)?null:"No live quote returned"}));}
 async function pool(items,limit,fn){
  const out=new Array(items.length);let next=0;
  async function worker(){while(true){const i=next++;if(i>=items.length)return;try{out[i]=await fn(items[i],i);}catch(e){out[i]={error:e.message||String(e),symbol:items[i].symbol||items[i]};}}}
  await Promise.all(Array.from({length:Math.min(limit,items.length)},worker));return out;
 }
 function atr14(rows){
  const a=rows.filter(x=>x.completed);
  if(a.length<15)return null;
  const tr=[];
  for(let i=1;i<a.length;i++){const c=a[i],p=a[i-1];tr.push(Math.max(c.high-c.low,Math.abs(c.high-p.close),Math.abs(c.low-p.close)));}
  const last=tr.slice(-14);return last.length===14?last.reduce((s,x)=>s+x,0)/14:null;
 }
 function sameDay(rows,today){return rows.filter(c=>c.date===today);}
 function intradayRvol(rows,daily,now){
  const today=dateString(now),session=sameDay(rows,today);
  if(!session.length||daily.length<20)return {session:null,latest:null};
  const avgDaily=daily.slice(-20).reduce((s,c)=>s+c.volume,0)/20;
  const last=session[session.length-1],elapsed=Math.max(15,Math.min(375,((Number(last.time.slice(0,2))*60+Number(last.time.slice(3,5))+15)-(9*60+15))));
  const sessionVolume=session.reduce((s,c)=>s+c.volume,0);
  const sessionRvol=avgDaily>0?sessionVolume/(avgDaily*elapsed/375):null;
  const baseline=rows.filter(c=>c.date!==today&&c.time===last.time).slice(-20);
  const avgSlot=baseline.length?baseline.reduce((s,c)=>s+c.volume,0)/baseline.length:0;
  return {session:finite(sessionRvol)?sessionRvol:null,latest:avgSlot>0?last.volume/avgSlot:null};
 }
 async function loadFor(symbol,mode){
  const need={positional:["D","1W"],swing:["D","1W","1M"],intraday:["D","1W","1M","60","15"],breakout:["5"]}[mode];
  if(!need)throw new Error("Unknown scan mode");
  const days={"D":366,"1W":366,"1M":366,"60":100,"15":35,"5":2};
  const result={};
  await Promise.all(need.map(async r=>{result[r]=await history(symbol,r,days[r]);}));
  return result;
 }
 async function scanOne(item,mode){
  const symbol=String(item.symbol||"").toUpperCase().replace(/^NSE:/,"").replace(/-EQ$/,"");
  if(!/^[A-Z0-9&._-]+$/.test(symbol))throw new Error("Invalid NSE symbol");
  const data=await loadFor(symbol,mode),now=new Date(),daily=data.D||[];
  if(mode==="positional"){
   const result=root.TDScannerEngine.evaluatePositional({dailyCandles:daily,weeklyCandles:data["1W"]||[],atr14:atr14(daily)});
   const close=daily.at(-1)?.close??null;const atr=atr14(daily);const stop=finite(close)&&finite(atr)&&atr>0?close-2*atr:null;return {symbol,company:item.company||symbol,mode,...result,latest_close:close,atr14:atr,stop_loss:stop};
  }
  if(mode==="swing"){
   const result=root.TDScannerEngine.evaluateSwing({timeframes:{daily,weekly:data["1W"]||[],monthly:data["1M"]||[]},dailyCandles:daily});
   return {symbol,company:item.company||symbol,mode,...result,latest_close:daily.at(-1)?.close??null};
  }
  if(mode==="breakout"){
   const rows=sameDay(data["5"]||[],dateString(now));
   const result=root.TDScannerEngine.evaluateBreakout(rows);
   return {symbol,company:item.company||symbol,mode,...result,candles_used:rows.length};
  }
  const intraday=data["15"]||[],todayRows=sameDay(intraday,dateString(now));
  const opening=todayRows.filter(c=>["09:15","09:30","09:45"].includes(c.time));
  const lastDaily=daily.at(-1),marketClosed=timeString(now)>="15:30";const previous=lastDaily&&lastDaily.date===dateString(now)&&marketClosed?(daily.at(-2)?.close??null):(lastDaily?.close??null);
  const rvol=intradayRvol(intraday,daily,now);
  let q={};try{q=await quote(symbol);}catch(e){}
  const dayMove=finite(Number(q.chp))?Number(q.chp):(finite(Number(q.lp))&&finite(previous)&&previous>0?(Number(q.lp)-previous)/previous*100:null);
  const result=root.TDScannerEngine.evaluateSixOfSix({
   timeframes:{monthly:data["1M"]||[],weekly:data["1W"]||[],daily,hourly:data["60"]||[]},
   opening15m:opening,latest15m:todayRows,dailyCandles:daily,previousSessionClose:previous,
   sessionRvol:rvol.session,latest15mRvol:rvol.latest,dayMovePct:dayMove
  });
  return {symbol,company:item.company||symbol,mode,...result,latest_close:daily.at(-1)?.close??null,live_price:finite(Number(q.lp))?Number(q.lp):null};
 }
 async function scan(mode,watchlist){
  if(!Array.isArray(watchlist)||!watchlist.length)throw new Error("Pehle Watchlist mein stocks add karo.");
  if(!localStorage.getItem("tdss_fyers_app_session_v1"))throw new Error("Connect FYERS first.");
  const selected=watchlist.slice(0,5);
  const rows=await pool(selected,2,item=>scanOne(item,mode));
  return {rows,scanned:selected.length,omitted:Math.max(0,watchlist.length-selected.length),updated_at:new Date().toISOString()};
 }
 const OPENING_HISTORY_CACHE_PREFIX="tdss_intraday_history_v1_";
 function openingHistoryCacheValid(entry,resolution,now,provider){
  if(!entry||entry.provider!==(provider||"FYERS")||entry.tradeDate!==dateString(now)||!Array.isArray(entry.candles)||!entry.candles.length)return false;
  const phase=timeString(now)>="15:30"?"closed":"open";
  if(entry.phase!==phase)return false;
  if(["5","15","60"].includes(String(resolution))){
   const last=entry.candles[entry.candles.length-1];
   if(!last||last.date!==dateString(now))return false;
   // Keep today's completed candles even when a newer interval has closed.
   // openingHistory() will fetch only the missing range and merge it.
  }
  return true;
 }
 function readOpeningHistoryCache(symbol,resolution,now,provider){
  try{const entry=JSON.parse(localStorage.getItem(OPENING_HISTORY_CACHE_PREFIX+(provider||"FYERS")+"_"+symbol+"_"+resolution)||"null");return openingHistoryCacheValid(entry,resolution,now,provider)?entry.candles:null;}catch(e){return null;}
 }
 function saveOpeningHistoryCache(symbol,resolution,candles,now,provider){
  if(!Array.isArray(candles)||!candles.length||candles.some(c=>!c||c.completed!==true))return;
  try{localStorage.setItem(OPENING_HISTORY_CACHE_PREFIX+(provider||"FYERS")+"_"+symbol+"_"+resolution,JSON.stringify({provider:provider||"FYERS",tradeDate:dateString(now),phase:timeString(now)>="15:30"?"closed":"open",savedAt:new Date().toISOString(),candles:candles.slice(-500)}));}catch(e){}
 }
 async function historyForProvider(symbol,resolution,days,provider,fromOverride){
  if(provider!=="UPSTOX")return history(symbol,resolution,days,fromOverride);
  const adapter=root.TDUpstoxData;if(!adapter||typeof adapter.instrumentKeyFor!=="function"||typeof adapter.history!=="function")throw new Error("Upstox historical data adapter unavailable.");
  const key=await adapter.instrumentKeyFor(symbol),now=new Date(),from=fromOverride instanceof Date?fromOverride:new Date(now.getTime()-Math.min(days,30)*86400000);
  const payload=await adapter.history(key,String(resolution),dateString(from),dateString(now)),raw=payload&&payload.data&&Array.isArray(payload.data.candles)?payload.data.candles:[];
  const nowMs=now.getTime(),interval=Number(resolution)*60000;
  return raw.map(row=>{if(!Array.isArray(row)||row.length<6)return null;const d=new Date(row[0]);if(!Number.isFinite(d.getTime()))return null;const date=dateString(d),time=timeString(d),v=row.slice(1,6).map(Number),[open,high,low,close,volume]=v;if(!v.every(Number.isFinite)||open<=0||high<=0||low<=0||close<=0||volume<0||high<Math.max(open,close,low)||low>Math.min(open,close,high))return null;return {date,time,open,high,low,close,volume,completed:d.getTime()+interval<=nowMs};}).filter(c=>c&&c.completed).sort((a,b)=>(a.date+" "+a.time).localeCompare(b.date+" "+b.time));
 }
 async function quoteManyUpstox(symbols,onBatch){
  const adapter=root.TDUpstoxData;if(!adapter||typeof adapter.instrumentKeyFor!=="function"||typeof adapter.quotes!=="function")throw new Error("Upstox quote adapter unavailable.");
  const pairs=await Promise.all(symbols.map(async item=>({symbol:String(item.symbol||item||"").toUpperCase().replace(/^NSE:/,"").replace(/-EQ$/,""),key:await adapter.instrumentKeyFor(String(item.symbol||item||""))})));
  const out=[],chunkSize=100;
  for(let i=0;i<pairs.length;i+=chunkSize){const chunk=pairs.slice(i,i+chunkSize),payload=await adapter.quotes(chunk.map(x=>x.key)),data=payload&&payload.data||{};for(const item of chunk)out.push({symbol:item.symbol,quote:data[item.key]||null,error:data[item.key]?null:"No Upstox live quote returned"});if(typeof onBatch==="function")onBatch(Math.min(i+chunk.length,pairs.length),pairs.length);}
  return out;
 }
 async function openingHistory(symbol,resolution,days,now,stats,provider){
  const selectedProvider=provider||"FYERS",cached=readOpeningHistoryCache(symbol,resolution,now,selectedProvider);
  if(cached){stats.hits++;const last=cached[cached.length-1],from=new Date(last.date+"T00:00:00+05:30");const fresh=await historyForProvider(symbol,resolution,selectedProvider==="UPSTOX"?Math.min(days,30):days,selectedProvider,from);const merged=[...new Map([...cached,...fresh].map(c=>[c.date+" "+c.time,c])).values()].sort((a,b)=>(a.date+" "+a.time).localeCompare(b.date+" "+b.time));saveOpeningHistoryCache(symbol,resolution,merged,now,selectedProvider);return merged;}
  stats.misses++;const candles=await historyForProvider(symbol,resolution,selectedProvider==="UPSTOX"?Math.min(days,30):days,selectedProvider);saveOpeningHistoryCache(symbol,resolution,candles,now,selectedProvider);return candles;
 }
 async function scanOpeningTrend(shortlist,onProgress,provider){
  if(!Array.isArray(shortlist)||!shortlist.length)throw new Error("500-stock trend shortlist is not loaded yet.");
  const selectedProvider=String(provider||"FYERS").toUpperCase()==="UPSTOX"?"UPSTOX":"FYERS";
  const sessionKey=selectedProvider==="UPSTOX"?"tdss_upstox_app_session_v1":"tdss_fyers_app_session_v1";
  if(!/^[a-f0-9]{64}$/.test(localStorage.getItem(sessionKey)||""))throw new Error("Connect "+selectedProvider+" first to verify the 500 stocks.");
  const now=new Date();
  if(timeString(now)<"10:01")throw new Error("10:01 AM se pehle full verification nahi ho sakta. 10:01 ke baad try karein.");
  const selected=shortlist.filter(x=>x&&x.symbol).slice(0,500),today=dateString(now),out=new Array(selected.length);
  if(!selected.length)throw new Error("Shortlist has no valid symbols.");
  const universeKey=selectedProvider+":"+selected.map(x=>String(x.symbol).toUpperCase()).join(",");
  const checkpointKey="tdss_intraday_verify_checkpoint_v3";
  let checkpoint=null;
  try{checkpoint=JSON.parse(localStorage.getItem(checkpointKey)||"null");}catch(e){}
  if(!checkpoint||checkpoint.session_date!==today||checkpoint.universe_key!==universeKey||!Array.isArray(checkpoint.rows)){
   checkpoint={session_date:today,universe_key:universeKey,updated_at:new Date().toISOString(),rows:new Array(selected.length).fill(null)};
  }
  for(let i=0;i<selected.length;i++)out[i]=checkpoint.rows[i]||null;
  let done=out.filter(Boolean).length,next=0;
  const historyCacheStats={hits:0,misses:0};
  if(typeof onProgress==="function")onProgress(done,selected.length,null,{stage:"quotes",quoteDone:0,quoteTotal:selected.length,cacheHits:0,cacheMisses:0});
  let quoteRows=[],quoteFetchError=null;
  try{
   quoteRows=await (selectedProvider==="UPSTOX"?quoteManyUpstox(selected,(quoteDone,quoteTotal)=>{if(typeof onProgress==="function")onProgress(done,selected.length,null,{stage:"quotes",quoteDone,quoteTotal,cacheHits:historyCacheStats.hits,cacheMisses:historyCacheStats.misses});}):quoteMany(selected,(quoteDone,quoteTotal)=>{
    if(typeof onProgress==="function")onProgress(done,selected.length,null,{stage:"quotes",quoteDone,quoteTotal,cacheHits:historyCacheStats.hits,cacheMisses:historyCacheStats.misses});
   }));
  }catch(error){
   // A failed quote batch must not abort all 100 candle checks. Continue
   // verifying candles; missing quote means the existing day-move rule fails
   // closed for that symbol, so no incomplete-data stock can qualify.
   quoteFetchError=error&&error.message?error.message:String(error);
   if(typeof onProgress==="function")onProgress(done,selected.length,null,{stage:"quotes_error",quoteDone:0,quoteTotal:selected.length,error:quoteFetchError,cacheHits:historyCacheStats.hits,cacheMisses:historyCacheStats.misses});
  }
  const quoteMap=new Map(quoteRows.filter(x=>x&&x.quote).map(x=>[x.symbol,x.quote]));
  if(typeof onProgress==="function")onProgress(done,selected.length,null,{stage:"candles",quoteDone:selected.length,quoteTotal:selected.length,cacheHits:historyCacheStats.hits,cacheMisses:historyCacheStats.misses});
  const expectedSide=direction=>direction==="UP"?"ABOVE":"BELOW";
  const sideOf=(close,reference)=>!finite(close)||!finite(reference)?"UNKNOWN":close>reference?"ABOVE":close<reference?"BELOW":"EQUAL";
  function volumeStats(rows){
   const todayRows=sameDay(rows,today).sort((a,b)=>a.time.localeCompare(b.time));
   const byDate=new Map();
   for(const c of rows){if(c.date===today)continue;byDate.set(c.date,(byDate.get(c.date)||0)+c.volume);}
   const avgDailyRows=[...byDate.entries()].sort((a,b)=>a[0].localeCompare(b[0])).slice(-20);
   const avgDaily=avgDailyRows.length?avgDailyRows.reduce((sum,x)=>sum+x[1],0)/avgDailyRows.length:0;
   const last=todayRows[todayRows.length-1];
   if(!last||avgDailyRows.length<20||avgDaily<=0)return {session:null,latest:null,todayRows};
   const elapsed=Math.max(15,Math.min(375,((Number(last.time.slice(0,2))*60+Number(last.time.slice(3,5))+15)-(9*60+15))));
   const sessionVolume=todayRows.reduce((sum,c)=>sum+c.volume,0);
   const baseline=rows.filter(c=>c.date!==today&&c.time===last.time).slice(-20);
   const avgSlot=baseline.length?baseline.reduce((sum,c)=>sum+c.volume,0)/baseline.length:0;
   return {session:sessionVolume/(avgDaily*elapsed/375),latest:avgSlot>0?last.volume/avgSlot:null,todayRows};
  }
  async function verify(item){
   const symbol=String(item.symbol||"").toUpperCase().replace(/^NSE:/,"").replace(/-EQ$/,"");
   if(!/^[A-Z0-9&._-]{1,32}$/.test(symbol))throw new Error("Invalid NSE symbol");
   // Monthly/Weekly/Daily alignment and 20-session traded value were already
   // calculated in the pre-market shortlist. Fetch only the live verification
   // inputs: hourly trend, 15m RVOL/opening closes and 5m breakout candles.
   const loaded={};
   await Promise.all([["60",100],["15",35],["5",2]].map(async entry=>{
    loaded[entry[0]]=await openingHistory(symbol,entry[0],selectedProvider==="UPSTOX"?Math.min(entry[1],30):entry[1],now,historyCacheStats,selectedProvider);
   }));
   const direction=String(item.direction||"").toUpperCase();
   const hourly=root.TDScannerEngine.trendDirection(loaded["60"]||[]);
   const hourlyPass=hourly.direction===(direction==="UP"?"BULLISH":"BEARISH");
   const intraday=loaded["15"]||[],today15=sameDay(intraday,today).sort((a,b)=>a.time.localeCompare(b.time));
   const opening=today15.filter(c=>["09:15","09:30","09:45"].includes(c.time));
   const previous=finite(Number(item.close))?Number(item.close):null;
   const openingSides=opening.map(c=>sideOf(c.close,previous));
   const expected=expectedSide(direction);
   const monthlyPass=String(item.monthly||"").toUpperCase()===direction;
   const weeklyPass=String(item.weekly||"").toUpperCase()===direction;
   const dailyPass=String(item.daily||"").toUpperCase()===direction;
   const openingPass=opening.length===3&&["09:15","09:30","09:45"].every((t,i)=>opening[i].time===t)&&openingSides.every(x=>x===expected);
   const latestPass=today15.length>0&&finite(previous)&&today15.every(c=>sideOf(c.close,previous)===expected);
   const checks={monthly:monthlyPass,weekly:weeklyPass,daily:dailyPass,hourly:hourlyPass,opening_15m:openingPass,latest_15m:latestPass};
   const score=Object.values(checks).filter(Boolean).length;
   const tradedValue=Number(item.avg_traded_value_cr);
   const liquidityTier=finite(tradedValue)?(tradedValue>=10?"HIGH":tradedValue>=2?"MEDIUM":"LOW"):"UNKNOWN";
   const vol=volumeStats(intraday);
   const sessionPass=finite(vol.session)&&vol.session>=1.5,latestVolPass=finite(vol.latest)&&vol.latest>=0.8;
   const q=quoteMap.get(symbol)||{};
   const dayMove=finite(Number(q.chp))?Number(q.chp):(finite(Number(q.lp))&&finite(previous)&&previous>0?(Number(q.lp)-previous)/previous*100:null);
   const movePass=finite(dayMove)&&Math.abs(dayMove)<=10;
   const fiveRows=sameDay(loaded["5"]||[],today);
   const breakout=root.TDScannerEngine.evaluateBreakout(fiveRows);
   const breakoutPass=direction==="UP"?breakout.status==="BULLISH_CONFIRMED":direction==="DOWN"?breakout.status==="BEARISH_CONFIRMED":false;
   const reasons=[];
   for(const [name,pass] of Object.entries(checks))if(!pass)reasons.push(name+" confirmation failed or data missing");
   if(liquidityTier==="UNKNOWN"||liquidityTier==="LOW")reasons.push("20-session average traded value below ₹2 crore or unavailable in pre-market shortlist");
   if(!sessionPass)reasons.push("Session RVOL must be at least 1.5x");
   if(!latestVolPass)reasons.push("Latest 15-minute RVOL must be at least 0.8x");
   if(!movePass)reasons.push("Absolute day move must not exceed 10%");
   if(!breakoutPass)reasons.push("5-minute breakout confirmation did not pass in the shortlisted direction");
   const eligible=score===6&&liquidityTier!=="UNKNOWN"&&liquidityTier!=="LOW"&&sessionPass&&latestVolPass&&movePass&&breakoutPass;
   return {symbol,company:item.company||symbol,candidate_direction:direction,observed_direction:eligible?direction:"NOT CONFIRMED",
    status:eligible?"MATCH":breakout.status==="INSUFFICIENT_DATA"?"DATA_UNAVAILABLE":"NO_CONFIRMATION",
    eligible,score,checks,liquidity:{tier:liquidityTier,avg_traded_value_cr:finite(tradedValue)?tradedValue:null,source:"pre-market shortlist 20-session average"},
    volume_checks:{session_rvol:finite(vol.session)?vol.session:null,session_pass:sessionPass,latest_15m_rvol:finite(vol.latest)?vol.latest:null,latest_15m_pass:latestVolPass,day_move_pct:dayMove,move_pass:movePass},
    breakout,reasons,previous_close:previous,opening_closes:opening.map(c=>c.close),live_price:finite(Number(q.lp))?Number(q.lp):null,day_move_pct:dayMove,checked_at:new Date().toISOString()};
  }
  async function worker(){
   while(true){
    const index=next++;if(index>=selected.length)return;
    if(out[index])continue;
    const item=selected[index]||{},symbol=String(item.symbol||"").toUpperCase();
    try{out[index]=await verify(item);}
    catch(error){out[index]={symbol,company:item.company||symbol,candidate_direction:String(item.direction||"").toUpperCase(),observed_direction:"DATA UNAVAILABLE",status:"DATA_ERROR",eligible:false,error:error.message||String(error)};}
    done++;
    const partial={session_date:today,universe_key:universeKey,updated_at:new Date().toISOString(),rows:out};
    try{localStorage.setItem(checkpointKey,JSON.stringify(partial));}catch(e){}
    if(typeof onProgress==="function")onProgress(done,selected.length,out[index],{cacheHits:historyCacheStats.hits,cacheMisses:historyCacheStats.misses,resumed:done-(next>0?Math.min(next,selected.length):0)});
   }
  }
  if(typeof onProgress==="function")onProgress(done,selected.length,null,{cacheHits:0,cacheMisses:0,resumed:done});
  await Promise.all(Array.from({length:4},worker));
  const rows=out.filter(Boolean);
  const result={session_date:today,updated_at:new Date().toISOString(),provider:selectedProvider,source:"Pre-market Monthly/Weekly/Daily shortlist + "+selectedProvider+" completed hourly, 15-minute and 5-minute verification",
   history_cache:historyCacheStats,quote_fetch_error:quoteFetchError,shortlist_count:selected.length,checked_count:rows.length,
   matched_up_count:rows.filter(x=>x.status==="MATCH"&&x.candidate_direction==="UP").length,
   matched_down_count:rows.filter(x=>x.status==="MATCH"&&x.candidate_direction==="DOWN").length,
   mismatch_count:rows.filter(x=>x.status==="DIRECTION_MISMATCH").length,
   no_confirmation_count:rows.filter(x=>x.status==="NO_CONFIRMATION").length,
   data_error_count:rows.filter(x=>x.status==="DATA_ERROR"||x.status==="DATA_UNAVAILABLE").length,rows};
  try{localStorage.removeItem(checkpointKey);}catch(e){}
  return result;
 }

 function savePositionalResult(result){try{localStorage.setItem("tdss_positional_fyers_v1",JSON.stringify(result));return true;}catch(e){return false;}}
 function loadPositionalResult(){try{const v=JSON.parse(localStorage.getItem("tdss_positional_fyers_v1")||"null");return v&&Array.isArray(v.rows)?v:null;}catch(e){return null;}}
 let positionalScanPromise=null;
 const POSITIONAL_CHECKPOINT_KEY="tdss_positional_fyers_checkpoint_v2";
 function readPositionalCheckpoint(){
  try{const v=JSON.parse(localStorage.getItem(POSITIONAL_CHECKPOINT_KEY)||"null");return v&&Array.isArray(v.rows)?v:null;}catch(e){return null;}
 }
 function writePositionalCheckpoint(v){
  try{localStorage.setItem(POSITIONAL_CHECKPOINT_KEY,JSON.stringify(v));return true;}catch(e){return false;}
 }
 function weekKeyFromDate(value){
  const d=new Date(String(value)+"T12:00:00Z");if(!Number.isFinite(d.getTime()))return null;
  const day=(d.getUTCDay()+6)%7;d.setUTCDate(d.getUTCDate()-day);return d.toISOString().slice(0,10);
 }
 function aggregateCompletedWeekly(daily,now){
  const today=dateString(now),currentWeek=weekKeyFromDate(today),closed=timeString(now)>="15:30",groups=new Map();
  for(const c of daily){const key=weekKeyFromDate(c.date);if(!key)continue;let g=groups.get(key);if(!g){g={date:key,open:c.open,high:c.high,low:c.low,close:c.close,volume:0,completed:true};groups.set(key,g);}g.high=Math.max(g.high,c.high);g.low=Math.min(g.low,c.low);g.close=c.close;g.volume+=c.volume;}
  return [...groups.values()].filter(x=>x.date!==currentWeek||(new Date(today+"T12:00:00Z").getUTCDay()===5&&closed)).sort((a,b)=>a.date.localeCompare(b.date));
 }
 async function upstoxPositionalCandles(symbol){
  const adapter=root.TDUpstoxData;if(!adapter||typeof adapter.instrumentKeyFor!=="function"||typeof adapter.history!=="function")throw new Error("Upstox history adapter unavailable.");
  let daily=typeof root.TD52ReadCandleCache==="function"?await root.TD52ReadCandleCache(symbol):null;
  const lastDate=Array.isArray(daily)&&daily.length?Date.parse(daily[daily.length-1].date+"T12:00:00Z"):NaN;
  if(!Array.isArray(daily)||daily.length<50||!Number.isFinite(lastDate)||Date.now()-lastDate>5*86400000){
   const key=await adapter.instrumentKeyFor(symbol),now=new Date(),to=dateString(now),from=dateString(new Date(now.getTime()-390*86400000));
   const payload=await adapter.history(key,"D",from,to),raw=payload&&payload.data&&Array.isArray(payload.data.candles)?payload.data.candles:[];
   const today=dateString(now),closed=timeString(now)>="15:30";
   daily=raw.map(row=>{if(!Array.isArray(row)||row.length<6)return null;const d=new Date(row[0]);if(!Number.isFinite(d.getTime()))return null;const date=dateString(d),v=row.slice(1,6).map(Number),[open,high,low,close,volume]=v;if(!v.every(Number.isFinite)||open<=0||high<=0||low<=0||close<=0||volume<0||high<Math.max(open,close,low)||low>Math.min(open,close,high))return null;return {date,time:"00:00",open,high,low,close,volume,completed:date<today||(date===today&&closed)};}).filter(x=>x&&x.completed).sort((a,b)=>a.date.localeCompare(b.date));
  }
  return {daily,weekly:aggregateCompletedWeekly(daily,new Date())};
 }
 async function scanPositionalUniverse(universe,onProgress,provider){
  if(positionalScanPromise)return positionalScanPromise;
  positionalScanPromise=(async()=>{
   if(!Array.isArray(universe)||!universe.length)throw new Error("NSE shortlist load nahi hui. Internet check karke refresh karein.");
   const selectedProvider=String(provider||"FYERS").toUpperCase()==="UPSTOX"?"UPSTOX":"FYERS";
   const sessionKey=selectedProvider==="UPSTOX"?"tdss_upstox_app_session_v1":"tdss_fyers_app_session_v1";
   if(!/^[a-f0-9]{64}$/.test(localStorage.getItem(sessionKey)||""))throw new Error("Connect "+selectedProvider+" first.");
   const selected=universe.filter(x=>x&&x.symbol).slice(0,500),key=selectedProvider+":"+selected.map(x=>String(x.symbol||"").toUpperCase()).join(",");
   let checkpoint=readPositionalCheckpoint();
   if(!checkpoint||checkpoint.universe_key!==key||checkpoint.status==="complete"){
    checkpoint={source:selectedProvider+" completed Daily + Weekly historical candles",provider:selectedProvider,universe_key:key,updated_at:new Date().toISOString(),shortlist_count:selected.length,scanned:0,data_errors:0,status:"running",rows:new Array(selected.length).fill(null)};
   }else{checkpoint.status="running";}
   const rows=checkpoint.rows.slice(0,selected.length);
   let done=rows.filter(Boolean).length,next=0;
   writePositionalCheckpoint({...checkpoint,rows,scanned:done,status:"running",updated_at:new Date().toISOString()});
   if(typeof onProgress==="function")onProgress(done,selected.length,null);
   async function worker(){
    while(true){
     const i=next++;if(i>=selected.length)return;if(rows[i])continue;
     try{
      if(selectedProvider==="UPSTOX"){
       const data=await upstoxPositionalCandles(selected[i].symbol),atr=atr14(data.daily),result=root.TDScannerEngine.evaluatePositional({dailyCandles:data.daily,weeklyCandles:data.weekly,atr14:atr}),close=data.daily.at(-1)?.close??null;
       rows[i]={symbol:selected[i].symbol,company:selected[i].company||selected[i].symbol,mode:"positional",...result,latest_close:close,atr14:atr,stop_loss:finite(close)&&finite(atr)&&atr>0?close-2*atr:null};
      }else rows[i]=await scanOne(selected[i],"positional");
     }catch(e){rows[i]={symbol:selected[i].symbol,company:selected[i].company,error:e.message||String(e),eligible:false,score:0,checks:{},missing_inputs:[e.message||String(e)]};}
     done++;
     const partial={source:selectedProvider+" completed Daily + Weekly historical candles",provider:selectedProvider,universe_key:key,updated_at:new Date().toISOString(),shortlist_count:selected.length,scanned:done,data_errors:rows.filter(x=>x&&x.error).length,status:"running",rows};
     writePositionalCheckpoint(partial);try{localStorage.setItem("tdss_positional_fyers_v1",JSON.stringify(partial));}catch(e){}
     if(typeof onProgress==="function")onProgress(done,selected.length,rows[i]);
    }
   }
   await Promise.all(Array.from({length:selectedProvider==="UPSTOX"?3:2},worker));
   const result={source:selectedProvider+" completed Daily + Weekly historical candles",provider:selectedProvider,updated_at:new Date().toISOString(),shortlist_count:selected.length,scanned:rows.filter(Boolean).length,data_errors:rows.filter(x=>x&&x.error).length,status:"complete",rows};
   writePositionalCheckpoint({...result,universe_key:key});savePositionalResult(result);return result;
  })();
  try{return await positionalScanPromise;}finally{positionalScanPromise=null;}
 }
 root.TDLiveScanner=Object.freeze({scan,quote,quoteMany,quoteSnapshot,history,scanOpeningTrend,scanPositionalUniverse,savePositionalResult,loadPositionalResult});
})(typeof window!=="undefined"?window:globalThis);
