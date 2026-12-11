/* TD Stock Scanner market-wide pipeline primitives.
 * Phase 1: rank the complete NSE Cash + F&O underlying universe from verified
 * completed EOD candles. Phase 2: validate live intraday packets for the
 * selected <=100 symbols. This module does not fetch data or place orders.
 */
(function(root){
 "use strict";
 const finite=v=>typeof v==="number"&&Number.isFinite(v);
 const cleanSymbol=v=>String(v||"").trim().toUpperCase().replace(/^NSE:/,"").replace(/-EQ$/,"");
 function trendSide(value){
  const s=String(value??"").trim().toUpperCase();
  if(["UP","BULLISH"].includes(s))return "UP";
  if(["DOWN","BEARISH"].includes(s))return "DOWN";
  return null;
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
   const sides=["monthly","weekly","daily"].map(k=>trendSide(trend[k]));
   const threePass=!!sides[0]&&sides.every(side=>side===sides[0]);
   if(!threePass){rejected.trend++;continue;}
   const turnoverCr=finite(row.avg_traded_value_cr)?row.avg_traded_value_cr:
    (finite(row.avg_traded_value)?row.avg_traded_value/1e7:null);
   if(!finite(turnoverCr)||turnoverCr<2){rejected.liquidity++;continue;}
   eligible.push({...row,symbol,direction:row.direction||sides[0],avg_traded_value_cr:turnoverCr,precheck:"3/3 PASS"});
  }
  eligible.sort((a,b)=>b.avg_traded_value_cr-a.avg_traded_value_cr||a.symbol.localeCompare(b.symbol));
  const selected=eligible.slice(0,limit).map((row,i)=>({...row,rank:i+1}));
  return {universe_count:rows.length,eligible_count:eligible.length,selected_count:selected.length,
   limit,rejected,selected,overflow_count:Math.max(0,eligible.length-selected.length)};
 }
 function evaluateLiveCandidate(input){
  const data=input||{};
  const trend=data.trends||{};
  const sides=["monthly","weekly","daily"].map(k=>trendSide(trend[k]));
  const direction=trendSide(data.direction)||sides[0];
  const threePass=!!direction&&sides.every(side=>side===direction);
  if(!threePass)return {symbol:cleanSymbol(data.symbol),direction:direction||"UNKNOWN",eligible:false,stage:"PREFILTER_FAIL",reasons:["Monthly, Weekly and Daily must all pass in the same direction"]};
  if(!root.TDScannerEngine)throw new Error("TD calculation engine is not loaded");
  const six=root.TDScannerEngine.evaluateSixOfSix(data.intraday||{},direction);
  const breakout=root.TDScannerEngine.evaluateBreakout(data.breakoutCandles||[]);
  const breakoutPass=direction==="UP"?breakout.status==="BULLISH_CONFIRMED":breakout.status==="BEARISH_CONFIRMED";
  const reasons=[...six.reasons];
  if(!breakoutPass)reasons.push("5-minute breakout needs a completed "+(direction==="UP"?"bullish close above":"bearish close below")+" 09:15-09:55 range");
  return {symbol:cleanSymbol(data.symbol),direction,eligible:six.eligible&&breakoutPass,stage:six.eligible&&breakoutPass?"FULL_PASS":"INTRADAY_CHECK",
   score:six.score,checks:six.checks,liquidity:six.liquidity,volume_checks:six.volume_checks,
   breakout,reasons};
 }
 function evaluateOpeningTrend(candidateDirection,previousClose,candles){
  const candidate=String(candidateDirection||"").trim().toUpperCase();
  const expected=["09:15","09:30","09:45"];
  const close=Number(previousClose);
  if(!["UP","DOWN"].includes(candidate)||!finite(close)||close<=0)
   return {candidate_direction:candidate,observed_direction:"DATA UNAVAILABLE",status:"DATA_UNAVAILABLE",eligible:false,previous_close:finite(close)?close:null,opening_closes:[],missing_times:expected};
  const rows=Array.isArray(candles)?candles:[];
  const byTime=new Map(rows.filter(x=>x&&expected.includes(String(x.time))).map(x=>[String(x.time),x]));
  const missing=expected.filter(t=>!byTime.has(t)||!finite(Number(byTime.get(t).close))||byTime.get(t).completed===false);
  if(missing.length)return {candidate_direction:candidate,observed_direction:"DATA UNAVAILABLE",status:"DATA_UNAVAILABLE",eligible:false,previous_close:close,opening_closes:[],missing_times:missing};
  const closes=expected.map(t=>Number(byTime.get(t).close));
  const observed=closes.every(x=>x>close)?"UP":closes.every(x=>x<close)?"DOWN":"MIXED";
  const status=observed==="MIXED"?"NO_CONFIRMATION":observed===candidate?"MATCH":"DIRECTION_MISMATCH";
  return {candidate_direction:candidate,observed_direction:observed,status,eligible:status==="MATCH",previous_close:close,opening_closes:closes,missing_times:[]};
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
 root.TDMarketWideEngine=Object.freeze({prefilterRows,evaluateLiveCandidate,evaluateOpeningTrend,marketPhase,nextFiveMinuteCheck,cleanSymbol});
})(typeof window!=="undefined"?window:globalThis);
