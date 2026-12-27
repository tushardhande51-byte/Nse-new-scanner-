(function(root){
 "use strict";
 const num=v=>v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v))?Number(v):null;
 const avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
 const sma=(a,n)=>a.length>=n?avg(a.slice(-n).map(x=>Number(x.close))):null;
 function analyze(input){
  input=input||{};
  const rows=(Array.isArray(input.candles)?input.candles:[]).filter(c=>c&&c.completed!==false&&["open","high","low","close","volume"].every(k=>num(c[k])!==null)).slice(-260);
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
  // Detect a recent high-volume breakout, then a pullback that retests its level.
  let recentBreakoutLevel=null,recentBreakoutIndex=-1,retestTouch=false;
  const firstRecent=Math.max(20,rows.length-16);
  for(let i=firstRecent;i<rows.length-1;i++){
   const priorWindow=rows.slice(i-20,i),level=Math.max(...priorWindow.map(x=>Number(x.high)));
   const avgVolume=avg(priorWindow.map(x=>Number(x.volume)));
   const volRatio=avgVolume>0?Number(rows[i].volume)/avgVolume:null;
   if(Number(rows[i].close)>level&&volRatio!==null&&volRatio>=1.5){recentBreakoutLevel=level;recentBreakoutIndex=i;}
  }
  if(recentBreakoutLevel!==null){
   retestTouch=rows.slice(recentBreakoutIndex+1,rows.length-1).some(c=>Number(c.low)>=recentBreakoutLevel*.97&&Number(c.low)<=recentBreakoutLevel*1.03&&Number(c.close)>=recentBreakoutLevel*.97);
  }
  const retest=!breakout&&recentBreakoutLevel!==null&&retestTouch&&close>recentBreakoutLevel&&close>s20&&baseRange<=12;
  const preBreakout=!breakout&&!retest&&distHigh>=-5&&distHigh<=0&&baseRange<=8&&close>s20;
  const f=input.fundamentals||{},bank=input.bankMetrics||{},sector=String(input.sector||"").toUpperCase(),symbol=String(input.symbol||"").toUpperCase();
  const bankSymbols=new Set(["HDFCBANK","ICICIBANK","SBIN","AXISBANK","KOTAKBANK","BANKBARODA","CANBK","PNB","IDFCFIRSTB","INDUSINDBK"]);
  const nbfcSymbols=new Set(["BAJFINANCE","SHRIRAMFIN","CHOLAFIN","MUTHOOTFIN","MANAPPURAM","LTF","BAJAJFINSV","POONAWALLA"]);
  const financialType=bankSymbols.has(symbol)||/BANK/.test(sector)?"BANK":nbfcSymbols.has(symbol)||/NBFC|NON.?BANK/.test(sector)?"NBFC":/FINANC|LENDING/.test(sector)?"FINANCIAL":null;
  const isFinancial=!!financialType,rs=input.relativeStrength||{},market=input.marketRegime||{},liq=num(input.averageTurnoverCr);
  const missing=[];
  const addMissing=(key,ok)=>{if(!ok)missing.push(key);};
  addMissing("relative_strength",num(rs.stock3m)!==null&&num(rs.benchmark3m)!==null&&num(rs.sector3m)!==null&&num(rs.stock6m)!==null&&num(rs.benchmark6m)!==null&&num(rs.sector6m)!==null&&num(rs.stock12m)!==null&&num(rs.benchmark12m)!==null&&num(rs.sector12m)!==null);
  const bankKeys=financialType==="BANK"?["nim","gnpa","nnpa","crar","roa"]:["nim","gnpa","nnpa","roa"];
  const bankAvail=isFinancial&&bankKeys.every(k=>num(bank[k])!==null);
  const genericAvail=["salesGrowth3y","profitGrowth3y","roce","roe","debtToEquity","fcfPositiveYears"].every(k=>num(f[k])!==null);
  const fundamentalAvail=isFinancial?bankAvail:genericAvail;
  addMissing("fundamentals",fundamentalAvail);
  addMissing("market_regime",["niftyTrend","breadthPct"].every(k=>market[k]!==undefined&&market[k]!==null));
  addMissing("liquidity",liq!==null);
  const factors=[];
  const clamp=(value,min=0,max=1)=>Math.max(min,Math.min(max,value));
  function factor(name,points,earned,pass,available=true,detail=""){
   const raw=available?clamp(earned):0,rounded=Math.round(points*raw*100)/100;
   factors.push({name,points:rounded,possible:points,pass:available?!!pass:null,available,detail});
  }
  const excess=(period)=>num(rs["stock"+period])!==null&&num(rs["benchmark"+period])!==null&&num(rs["sector"+period])!==null?Math.min(num(rs["stock"+period])-num(rs["benchmark"+period]),num(rs["stock"+period])-num(rs["sector"+period])):null;
  const e3=excess("3m"),e6=excess("6m"),e12=excess("12m");
  const rsAvail=e3!==null&&e6!==null&&e12!==null;
  const rsParts=[e3,e6,e12].map(v=>v===null?0:clamp((v+5)/13));
  factor("Relative strength vs benchmark and sector",20,avg(rsParts),rsAvail&&e3>0&&e6>0&&e12>0,rsAvail,"3m/6m/12m excess returns; partial credit for improving relative strength");
  const trendParts=[close>s20,s20>s50,s50>s200,s20>s20prev&&s50>s50prev&&s200>s200prev,atrPct<=6].filter(Boolean).length/5;
  factor("Trend quality",15,trendParts,trend&&atrPct<=6,true,"20/50/200 DMA alignment, rising averages and ATR");
  const breakoutQuality=breakout&&close>prior20&&volumeRatio!==null&&volumeRatio>=1.5&&close>=Number(last.open);
  const breakoutParts=[breakout,close>prior20,volumeRatio!==null&&volumeRatio>=1.5,close>=Number(last.open)].filter(Boolean).length/4;
  factor("Breakout quality",12,breakoutParts,breakoutQuality,true,"Confirmed daily close, price structure and volume");
  const fAvail=fundamentalAvail;
  const optionalFundamentalChecks=[
   ["Operating margin",num(f.operatingMargin),v=>v>=10],
   ["Net profit margin",num(f.profitMargin),v=>v>=5],
   ["Interest coverage",num(f.interestCoverage),v=>v>=2]
  ].filter(([,value])=>value!==null).map(([,value,check])=>check(value));
  const fChecks=isFinancial?(bankAvail?(financialType==="BANK"?[num(bank.nim)>=2.5,num(bank.gnpa)<=3,num(bank.nnpa)<=1,num(bank.crar)>=12,num(bank.roa)>=0.8]:[num(bank.nim)>=2.5,num(bank.gnpa)<=3,num(bank.nnpa)<=1,num(bank.roa)>=0.8]):[])
   :(genericAvail?[num(f.salesGrowth3y)>=10,num(f.profitGrowth3y)>=10,num(f.roce)>=15,num(f.roe)>=15,num(f.debtToEquity)<1,num(f.fcfPositiveYears)>=2,...optionalFundamentalChecks]:[]);
  const fundamentalRatio=fAvail&&fChecks.length?fChecks.filter(Boolean).length/fChecks.length:0;
  factor("Fundamental quality",15,fundamentalRatio,fAvail&&fChecks.filter(Boolean).length>=(isFinancial?3:4),fAvail,isFinancial?(financialType==="BANK"?"Bank NIM, asset quality, CRAR and ROA":"NBFC NIM, asset quality and ROA; CRAR not mandatory"):"Growth, returns, leverage and cash flow");
  const baseQuality=baseRange<=5?1:baseRange<=10?.8:baseRange<=15?.5:baseRange<=20?.2:0;
  factor("Base / consolidation",10,baseQuality,baseRange<=10&&close>s20,true,"20-session base range "+baseRange.toFixed(2)+"%");
  factor("Volume confirmation",8,volumeRatio===null?0:clamp(volumeRatio/1.5),volumeRatio!==null&&volumeRatio>=1.5,volumeRatio!==null,"Relative volume "+(volumeRatio===null?"N/A":volumeRatio.toFixed(2)+"x"));
  const riskPass=atrPct<=5&&distHigh<=8&&close>s50;
  const atrQuality=atrPct<=3?1:atrPct<=5?.8:atrPct<=8?.35:0;
  const extensionQuality=distHigh<=8?1:distHigh<=12?.5:0;
  const riskQuality=(atrQuality+extensionQuality+(close>s50?1:0))/3;
  factor("Risk and overextension",10,riskQuality,riskPass,true,"ATR "+atrPct.toFixed(2)+"%; distance from 52W high "+distHigh.toFixed(2)+"%");
  const marketAvail=market.niftyTrend!==undefined&&market.niftyTrend!==null&&num(market.breadthPct)!==null;
  const breadth=num(market.breadthPct),marketQuality=marketAvail?(String(market.niftyTrend).toUpperCase()==="BULLISH"?clamp((breadth-25)/35):.15):0;
  factor("Market regime",5,marketQuality,marketAvail&&String(market.niftyTrend).toUpperCase()==="BULLISH"&&breadth>=45,marketAvail,"Nifty trend and market breadth; weak regimes reduce points without hiding stock quality");
  factor("Liquidity",5,liq===null?0:clamp(liq/5),liq!==null&&liq>=5,liq!==null,"Average turnover ₹"+(liq===null?"N/A":liq.toFixed(2))+" crore");
  const score=factors.reduce((s,x)=>s+x.points,0);
  const hardReject=[];
  if(atrPct>8)hardReject.push("ATR above 8%");
  if(fAvail&&!isFinancial&&num(f.debtToEquity)>2)hardReject.push("Debt/equity above 2");
  if(liq!==null&&liq<1)hardReject.push("Average turnover below ₹1 crore");
  if(!trend&&!breakout&&!preBreakout&&!retest)hardReject.push("No confirmed trend or breakout");
  const complete=missing.length===0;
  const grade=!complete||hardReject.length?"—":score>=90?"S":score>=80?"A":score>=70?"B":"C";
  const setup=breakout?"FRESH_BREAKOUT":retest?"BREAKOUT_RETEST":preBreakout?"PRE_BREAKOUT_WATCHLIST":trend?"STRONG_TREND":"NO_SETUP";
  return {status:hardReject.length?"REJECTED":complete?"COMPLETE":"INCOMPLETE",eligible:complete&&!hardReject.length&&score>=70&&setup!=="PRE_BREAKOUT_WATCHLIST",complete,score,grade,setup,missing,hardReject,reason:missing.length?"Missing data: "+missing.join(", "):null,close,high52,distHigh,volumeRatio,atrPct,baseRange,trend,breakout,retest,recentBreakoutLevel,financialType,fundamentalMetrics:{salesGrowth3y:num(f.salesGrowth3y),profitGrowth3y:num(f.profitGrowth3y),roce:num(f.roce),roe:num(f.roe),debtToEquity:num(f.debtToEquity),fcfPositiveYears:num(f.fcfPositiveYears),operatingMargin:num(f.operatingMargin),profitMargin:num(f.profitMargin),interestCoverage:num(f.interestCoverage)},factors,relativeStrength:{excess3m:e3,excess6m:e6,excess12m:e12},fundamentalChecks:fChecks};
 }

 function selectPortfolioCandidates(rows,options){
  options=options||{};
  const maxPositions=Math.max(1,Math.min(20,Math.floor(num(options.maxPositions)??5)));
  const maxPerSector=Math.max(1,Math.min(maxPositions,Math.floor(num(options.maxPerSector)??2)));
  const candidates=(Array.isArray(rows)?rows:[]).filter(x=>{
   if(!x||x.complete!==true||x.status!=="COMPLETE"||(Array.isArray(x.hardReject)&&x.hardReject.length)||num(x.score)===null||num(x.score)<70)return false;
   const rs=x.relativeStrength||{};
   return ["excess3m","excess6m","excess12m"].every(k=>num(rs[k])!==null&&num(rs[k])>0);
  }).slice().sort((a,b)=>{
   const score=(num(b.score)??-1)-(num(a.score)??-1);
   const rs=x=>{const r=x.relativeStrength||{};return (num(r.excess3m)??-999)+(num(r.excess6m)??-999)+(num(r.excess12m)??-999);};
   return score||(rs(b)-rs(a))||((num(a.atrPct)??999)-(num(b.atrPct)??999))||String(a.symbol||"").localeCompare(String(b.symbol||""));
  });
  const entryPool=candidates.filter(x=>x.eligible===true&&x.setup==="BREAKOUT_RETEST");
  const entryCandidates=[],sectorCounts={};
  for(const stock of entryPool){
   if(entryCandidates.length>=maxPositions)break;
   const sector=String(stock.sectorIndex||stock.sector||"").trim().toUpperCase()||"UNKNOWN:"+String(stock.symbol||"");
   if((sectorCounts[sector]||0)>=maxPerSector)continue;
   sectorCounts[sector]=(sectorCounts[sector]||0)+1;
   entryCandidates.push({...stock,portfolioRank:entryCandidates.length+1,portfolioSector:sector});
  }
  const watchCandidates=candidates.filter(x=>["FRESH_BREAKOUT","STRONG_TREND","PRE_BREAKOUT_WATCHLIST"].includes(x.setup))
   .slice(0,15).map((x,i)=>({...x,watchRank:i+1}));
  return {maxPositions,maxPerSector,entryCandidates,watchCandidates,qualifiedCount:candidates.length,readyCount:entryPool.length,unfilledSlots:maxPositions-entryCandidates.length,selectionRule:"Complete, non-rejected Global Alpha score >=70; positive 3m/6m/12m excess relative strength; confirmed BREAKOUT_RETEST entry only; maximum 2 per sector; score then relative strength then lower ATR ranking."};
 }

 root.TDGlobalAlpha=Object.freeze({analyze,selectPortfolioCandidates});
})(typeof window!=="undefined"?window:globalThis);
