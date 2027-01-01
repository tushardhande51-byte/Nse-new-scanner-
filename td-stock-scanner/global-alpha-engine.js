(function(root){
 "use strict";
 const num=v=>v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v))?Number(v):null;
 const validCandle=c=>!!(c&&c.completed!==false&&["open","high","low","close","volume"].every(k=>num(c[k])!==null)&&num(c.open)>0&&num(c.high)>0&&num(c.low)>0&&num(c.close)>0&&num(c.volume)>=0&&num(c.high)>=Math.max(num(c.open),num(c.close),num(c.low))&&num(c.low)<=Math.min(num(c.open),num(c.close),num(c.high)));
 const avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
 const sma=(a,n)=>a.length>=n?avg(a.slice(-n).map(x=>Number(x.close))):null;
 function analyze(input){
  input=input||{};
  const rows=(Array.isArray(input.candles)?input.candles:[]).filter(validCandle).slice(-260);
  if(rows.length<253)return {status:"INCOMPLETE",eligible:false,complete:false,score:null,grade:null,reason:"Need at least 253 completed daily candles",missing:["daily_candles"]};
  const last=rows[rows.length-1],close=num(last.close),s20=sma(rows,20),s50=sma(rows,50),s200=sma(rows,200);
  const s20prev=sma(rows.slice(0,-5),20),s50prev=sma(rows.slice(0,-5),50),s200prev=sma(rows.slice(0,-5),200);
  const prior=rows.slice(0,-1),high52=Math.max(...prior.slice(-252).map(x=>Number(x.high)));
  const prior20=Math.max(...prior.slice(-20).map(x=>Number(x.high)));
  const base=prior.slice(-20),baseRange=(Math.max(...base.map(x=>Number(x.high)))-Math.min(...base.map(x=>Number(x.low))))/close*100;
  const avgVol=avg(prior.slice(-20).map(x=>Number(x.volume))),volumeRatio=avgVol>0?Number(last.volume)/avgVol:null;
  const trs=[];for(let i=1;i<rows.length;i++){const c=rows[i],p=rows[i-1];trs.push(Math.max(c.high-c.low,Math.abs(c.high-p.close),Math.abs(c.low-p.close)));}
  const atrPct=avg(trs.slice(-14))/close*100,distHigh=(close/high52-1)*100;
  const rising=s20>s20prev&&s50>s50prev&&s200>s200prev;
  const trend=close>s20&&s20>s50&&s50>s200&&rising;
  const breakout=close>high52||(close>prior20&&volumeRatio!==null&&volumeRatio>=1.5);
  const retest=!breakout&&input.retestConfirmed===true&&distHigh>=-3&&distHigh<=1&&close>s20&&baseRange<=12;
  const preBreakout=!breakout&&!retest&&distHigh>=-5&&distHigh<=0&&baseRange<=8&&close>s20;
  const f=input.fundamentals||{},rs=input.relativeStrength||{},market=input.marketRegime||{},liq=num(input.averageTurnoverCr);
  const missing=[];
  const addMissing=(key,ok)=>{if(!ok)missing.push(key);};
  addMissing("relative_strength",num(rs.stock3m)!==null&&num(rs.benchmark3m)!==null&&num(rs.sector3m)!==null&&num(rs.stock6m)!==null&&num(rs.benchmark6m)!==null&&num(rs.sector6m)!==null&&num(rs.stock12m)!==null&&num(rs.benchmark12m)!==null&&num(rs.sector12m)!==null);
  addMissing("fundamentals",["salesGrowth3y","profitGrowth3y","roce","roe","debtToEquity","fcfPositiveYears"].every(k=>num(f[k])!==null));
  addMissing("market_regime",["niftyTrend","breadthPct"].every(k=>market[k]!==undefined&&market[k]!==null));
  addMissing("liquidity",liq!==null);
  const factors=[];
  function factor(name,points,pass,available=true,detail=""){factors.push({name,points:available&&pass?points:0,possible:points,pass:available?!!pass:null,available,detail});}
  const excess=(period)=>num(rs["stock"+period])!==null&&num(rs["benchmark"+period])!==null&&num(rs["sector"+period])!==null?Math.min(num(rs["stock"+period])-num(rs["benchmark"+period]),num(rs["stock"+period])-num(rs["sector"+period])):null;
  const e3=excess("3m"),e6=excess("6m"),e12=excess("12m");
  const rsAvail=e3!==null&&e6!==null&&e12!==null;
  factor("Relative strength vs benchmark and sector",20,rsAvail&&e3>0&&e6>0&&e12>0,rsAvail,"3m/6m/12m excess returns");
  factor("Trend quality",15,trend&&atrPct<=6,true,"20/50/200 DMA alignment and rising averages");
  const breakoutQuality=breakout&&close>prior20&&volumeRatio!==null&&volumeRatio>=1.5&&close>=Number(last.open);
  factor("Breakout quality",12,breakoutQuality,true,"Confirmed daily close and volume");
  const fAvail=["salesGrowth3y","profitGrowth3y","roce","roe","debtToEquity","fcfPositiveYears"].every(k=>num(f[k])!==null);
  const fChecks=fAvail?[num(f.salesGrowth3y)>=10,num(f.profitGrowth3y)>=10,num(f.roce)>=15,num(f.roe)>=15,num(f.debtToEquity)<1,num(f.fcfPositiveYears)>=2]:[];
  factor("Fundamental quality",15,fAvail&&fChecks.filter(Boolean).length>=4,fAvail,"Growth, returns, leverage and cash flow");
  factor("Base / consolidation",10,baseRange<=10&&close>s20,true,"20-session base range "+baseRange.toFixed(2)+"%");
  factor("Volume confirmation",8,volumeRatio!==null&&volumeRatio>=1.5,true,"Relative volume "+(volumeRatio===null?"N/A":volumeRatio.toFixed(2)+"x"));
  const riskPass=atrPct<=5&&distHigh<=8&&close>s50;
  factor("Risk and overextension",10,riskPass,true,"ATR "+atrPct.toFixed(2)+"%; distance from 52W high "+distHigh.toFixed(2)+"%");
  const marketAvail=market.niftyTrend!==undefined&&market.niftyTrend!==null&&num(market.breadthPct)!==null;
  factor("Market regime",5,marketAvail&&String(market.niftyTrend).toUpperCase()==="BULLISH"&&num(market.breadthPct)>=45,marketAvail,"Nifty trend and market breadth");
  factor("Liquidity",5,liq!==null&&liq>=5,liq!==null,"Average turnover ₹"+(liq===null?"N/A":liq.toFixed(2))+" crore");
  const score=factors.reduce((s,x)=>s+x.points,0);
  const hardReject=[];
  if(atrPct>8)hardReject.push("ATR above 8%");
  if(fAvail&&num(f.debtToEquity)>2)hardReject.push("Debt/equity above 2");
  if(liq!==null&&liq<1)hardReject.push("Average turnover below ₹1 crore");
  if(!trend&&!breakout&&!preBreakout&&!retest)hardReject.push("No confirmed trend or breakout");
  const complete=missing.length===0;
  const grade=!complete||hardReject.length?"—":score>=90?"S":score>=80?"A":score>=70?"B":"C";
  const setup=breakout?"FRESH_BREAKOUT":retest?"BREAKOUT_RETEST":preBreakout?"PRE_BREAKOUT_WATCHLIST":trend?"STRONG_TREND":"NO_SETUP";
  return {status:hardReject.length?"REJECTED":complete?"COMPLETE":"INCOMPLETE",eligible:complete&&!hardReject.length&&score>=70&&setup!=="PRE_BREAKOUT_WATCHLIST",complete,score,grade,setup,missing,hardReject,close,high52,distHigh,volumeRatio,atrPct,baseRange,trend,breakout,factors,relativeStrength:{excess3m:e3,excess6m:e6,excess12m:e12},fundamentalChecks:fChecks};
 }
 function selectPortfolioCandidates(rows,options){
  options=options||{};
  const maxPositions=Math.max(1,Math.min(5,Math.floor(Number(options.maxPositions)||5)));
  const maxPerSector=Math.max(1,Math.min(5,Math.floor(Number(options.maxPerSector)||2)));
  const source=Array.isArray(rows)?rows:[];
  const strengthConfirmed=x=>{
   const rs=x&&x.relativeStrength||{};
   return [rs.excess3m,rs.excess6m,rs.excess12m].every(v=>num(v)!==null&&Number(v)>0);
  };
  const quality=x=>!!(x&&x.complete===true&&!Array.isArray(x.missing)||x&&x.complete===true&&Array.isArray(x.missing)&&x.missing.length===0);
  const qualified=source.filter(x=>quality(x)&&!((x.hardReject||[]).length)&&Number(x.score)>=70&&strengthConfirmed(x));
  const rank=(a,b)=>Number(b.score||0)-Number(a.score||0)||String(a.symbol||"").localeCompare(String(b.symbol||""));
  const sectorOf=x=>String(x.sectorIndex||x.sector||"UNKNOWN").trim().toUpperCase();
  const watchCandidates=qualified.filter(x=>x.setup!=="BREAKOUT_RETEST").sort(rank).slice(0,10).map((x,i)=>({...x,watchRank:i+1}));
  const entryCandidates=[];
  const sectorCounts=new Map();
  qualified.filter(x=>x.setup==="BREAKOUT_RETEST"&&x.eligible===true).sort(rank).forEach(x=>{
   if(entryCandidates.length>=maxPositions)return;
   const sector=sectorOf(x),count=sectorCounts.get(sector)||0;
   if(count>=maxPerSector)return;
   sectorCounts.set(sector,count+1);
   entryCandidates.push({...x,portfolioRank:entryCandidates.length+1});
  });
  return {entryCandidates,watchCandidates,qualifiedCount:qualified.length,unfilledSlots:Math.max(0,maxPositions-entryCandidates.length),selectionRule:"Score ≥70; complete data; positive 3M/6M/12M relative strength; confirmed breakout retest only; maximum "+maxPerSector+" per sector."};
 }
 root.TDGlobalAlpha=Object.freeze({analyze,selectPortfolioCandidates});
})(typeof window!=="undefined"?window:globalThis);
