(function(root){
 "use strict";
 const n=v=>v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v))?Number(v):null;
 const avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
 const BANKS=new Set(["HDFCBANK","ICICIBANK","SBIN","AXISBANK","KOTAKBANK","BANKBARODA","CANBK","PNB","IDFCFIRSTB","INDUSINDBK"]);
 const NBFCS=new Set(["BAJFINANCE","SHRIRAMFIN","CHOLAFIN","MUTHOOTFIN","MANAPPURAM","LTF","BAJAJFINSV","POONAWALLA"]);
 function classify(symbol){const s=String(symbol||"").toUpperCase();return BANKS.has(s)?"BANK":NBFCS.has(s)?"NBFC":null;}
 function analyze(input){
  input=input||{};const symbol=String(input.symbol||"").toUpperCase(),type=classify(symbol),m=input.metrics||{},candles=(input.candles||[]).filter(x=>x&&x.completed!==false&&n(x.close)!==null&&n(x.high)!==null&&n(x.low)!==null&&n(x.volume)!==null).slice(-260);
  if(!type)return {status:"NOT_IN_UNIVERSE",complete:false,eligible:false,score:null,grade:"—",missing:["classification"]};
  const required=type==="BANK"?["nim","gnpa","nnpa","crar","roa"]:["nim","gnpa","nnpa","roa"];
  const missing=required.filter(k=>n(m[k])===null);if(candles.length<50)missing.push("daily_candles");
  const close=candles.length?n(candles.at(-1).close):null,closes=candles.map(x=>n(x.close)),sma20=closes.length>=20?avg(closes.slice(-20)):null,sma50=closes.length>=50?avg(closes.slice(-50)):null;
  const trend=close!==null&&sma20!==null&&sma50!==null&&close>sma20&&sma20>sma50,liquidity=n(input.averageTurnoverCr);
  const checks=[["NIM / spread",m.nim,v=>v>=2.5,10],["Gross NPA",m.gnpa,v=>v<=3,10],["Net NPA",m.nnpa,v=>v<=1,10],["Capital adequacy",m.crar,v=>v>=12,type==="BANK"?10:0],["ROA",m.roa,v=>v>=0.8,10],["Credit growth",m.credit_growth,v=>v>=8,5]].filter(x=>x[3]>0);
  const available=checks.filter(x=>n(x[1])!==null),fundamentalScore=available.reduce((s,x)=>s+(x[2](n(x[1]))?x[3]:0),0),complete=missing.length===0;
  const score=complete?Math.min(100,fundamentalScore+(trend?25:0)+(liquidity!==null&&liquidity>=5?10:0)+(type==="NBFC"?10:0)):null;
  const grade=!complete?"—":score>=80?"A":score>=65?"B":score>=50?"C":"D",hardReject=[];
  if(n(m.gnpa)!==null&&n(m.gnpa)>8)hardReject.push("GNPA above 8%");
  if(n(m.nnpa)!==null&&n(m.nnpa)>4)hardReject.push("NNPA above 4%");
  if(type==="BANK"&&n(m.crar)!==null&&n(m.crar)<9)hardReject.push("Capital adequacy below 9%");
  return {symbol,type,status:!complete?"INCOMPLETE":hardReject.length?"REJECTED":"COMPLETE",complete,eligible:complete&&!hardReject.length&&score>=50,score,grade,missing,hardReject,trend,close,sma20,sma50,liquidity,checks:checks.map(x=>({name:x[0],value:n(x[1]),pass:n(x[1])===null?null:x[2](n(x[1]))}))};
 }
 root.TDBankingEngine=Object.freeze({analyze,classify});
})(typeof window!=="undefined"?window:globalThis);
