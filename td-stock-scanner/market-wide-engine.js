/* TD Stock Scanner market-wide pipeline primitives.
 * Phase 1: rank the complete NSE Cash + F&O underlying universe from verified
 * completed EOD candles. Phase 2: validate live intraday packets for the
 * selected <=100 symbols. This module does not fetch data or place orders.
 */
(function(root){
 "use strict";
 const finite=v=>typeof v==="number"&&Number.isFinite(v);
 const cleanSymbol=v=>String(v||"").trim().toUpperCase().replace(/^NSE:/,"").replace(/-EQ$/,"");
 function directionPass(value){
  const s=String(value??"").trim().toUpperCase();
  return ["UP","BULLISH","PASS","TRUE","1"].includes(s);
 }
 function prefilterRows(rows,limit=100){
  if(!Array.isArray(rows))throw new TypeError("Universe rows must be an array");
  if(!Number.isInteger(limit)||limit<1||limit>100)throw new RangeError("FYERS Standard monitor limit must be 1-100");
  const seen=new Set(), eligible=[], rejected={invalid:0,duplicate:0,trend:0,liquidity:0};
  for(const row of rows){
   const symbol=cleanSymbol(row&&row.symbol);
   if(!/^[A-Z0-9&._-]{1,32}$/.test(symbol)){rejected.invalid++;continue;}
   if(seen.has(symbol)){rejected.duplicate++;continue;} seen.add(symbol);
   const trend=row.trends||row;
   const threePass=["monthly","weekly","daily"].every(k=>directionPass(trend[k]));
   if(!threePass){rejected.trend++;continue;}
   const turnoverCr=finite(row.avg_traded_value_cr)?row.avg_traded_value_cr:
    (finite(row.avg_traded_value)?row.avg_traded_value/1e7:null);
   if(!finite(turnoverCr)||turnoverCr<2){rejected.liquidity++;continue;}
   eligible.push({...row,symbol,avg_traded_value_cr:turnoverCr,precheck:"3/3 PASS"});
  }
  eligible.sort((a,b)=>b.avg_traded_value_cr-a.avg_traded_value_cr||a.symbol.localeCompare(b.symbol));
  const selected=eligible.slice(0,limit).map((row,i)=>({...row,rank:i+1}));
  return {universe_count:rows.length,eligible_count:eligible.length,selected_count:selected.length,
   limit,rejected,selected,overflow_count:Math.max(0,eligible.length-selected.length)};
 }
 function evaluateLiveCandidate(input){
  const data=input||{};
  const trend=data.trends||{};
  const threePass=["monthly","weekly","daily"].every(k=>directionPass(trend[k]));
  if(!threePass)return {symbol:cleanSymbol(data.symbol),eligible:false,stage:"PREFILTER_FAIL",reasons:["Monthly, Weekly and Daily must all pass"]};
  if(!root.TDScannerEngine)throw new Error("TD calculation engine is not loaded");
  const six=root.TDScannerEngine.evaluateSixOfSix(data.intraday||{});
  const breakout=root.TDScannerEngine.evaluateBreakout(data.breakoutCandles||[]);
  const breakoutPass=breakout.status==="BULLISH_CONFIRMED";
  const reasons=[...six.reasons];
  if(!breakoutPass)reasons.push("5-minute breakout needs a completed bullish close above 09:15-09:55 range");
  return {symbol:cleanSymbol(data.symbol),eligible:six.eligible&&breakoutPass,stage:six.eligible&&breakoutPass?"FULL_PASS":"INTRADAY_CHECK",
   score:six.score,checks:six.checks,liquidity:six.liquidity,volume_checks:six.volume_checks,
   breakout,reasons};
 }
 function istClock(date){
  return new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit",hour12:false}).format(date||new Date());
 }
 function marketPhase(date){
  const t=istClock(date);
  if(t<"09:15")return "PRE_MARKET";
  if(t<"10:01")return "INITIAL_FILTER";
  if(t<"15:30")return "LIVE_MONITOR";
  return "CLOSED";
 }
 function nextFiveMinuteCheck(date){
  const d=date?new Date(date):new Date();
  const p=new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Kolkata",hour:"2-digit",minute:"2-digit",second:"2-digit",hour12:false}).formatToParts(d);
  const v={};p.forEach(x=>v[x.type]=x.value);
  const mins=Number(v.hour)*60+Number(v.minute),next=(Math.floor(mins/5)+1)*5;
  const target=Math.min(next,15*60+30);
  const hh=String(Math.floor(target/60)).padStart(2,"0"),mm=String(target%60).padStart(2,"0");
  return hh+":"+mm;
 }
 root.TDMarketWideEngine=Object.freeze({prefilterRows,evaluateLiveCandidate,marketPhase,nextFiveMinuteCheck,cleanSymbol});
})(typeof window!=="undefined"?window:globalThis);
