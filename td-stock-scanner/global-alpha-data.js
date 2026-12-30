(function(root){
 "use strict";
 const CACHE="tdss_global_alpha_fundamental_v1_",TTL=24*60*60*1000;
 const finite=v=>v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v))?Number(v):null;
 const clean=v=>String(v||"").toUpperCase().replace(/[^A-Z0-9]/g,"");
 const avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
 function pctReturn(candles,period){
  if(!Array.isArray(candles)||candles.length<=period)return null;
  const end=finite(candles[candles.length-1].close),start=finite(candles[candles.length-1-period].close);
  return end!==null&&start!==null&&start>0?(end/start-1)*100:null;
 }
 function unwrap(envelope){
  const d=envelope&&(envelope.structuredContent||envelope.data);
  if(!d||!d.fundamentals)return null;
  const f=d.fundamentals,g=f.growth||{},annual=Array.isArray(f.annual)?f.annual:[];
  const summary=d.summary||{},latest=annual[annual.length-1]||{};
  const holding=f.shareholding||d.shareholding||{};
  const fcfs=annual.slice(-3).map(x=>finite(x.fcfCr??x.freeCashFlow??x.freeCashFlowCr));
  const fcfPositiveYears=fcfs.length===3?fcfs.filter(x=>x!==null&&x>0).length:null;
  const sector=d.company?.sector||d.company?.industry||summary.sector||summary.industry||f.sector||f.industry||null;
  const mapped={
   salesGrowth3y:finite(g.salesCagr3y??g.salesGrowth3y??summary.salesGrowth3y??f.salesGrowth3y),
   profitGrowth3y:finite(g.profitCagr3y??g.profitGrowth3y??summary.profitGrowth3y??f.profitGrowth3y),
   roce:finite(summary.roce??summary.ROCE??latest.roce??latest.ROCE??f.roce),
   roe:finite(g.roeLatest??summary.roe??latest.roe??latest.ROE??f.roe),
   debtToEquity:finite(summary.debt_to_equity??summary.debtToEquity??latest.debt_to_equity??latest.debtToEquity??latest.debtEquity??f.debtToEquity),
   fcfPositiveYears
  };
  return {
   fundamentals:mapped,
   sector:String(sector||"").trim(),
   company:d.company?.name||null,
   asOf:envelope.data?.meta?.as_of||summary.quote?.asOf||f.provenance?.latestFiscalYear?.period||null,
   diagnostics:{fundamentalsKeys:Object.keys(f),growthKeys:Object.keys(g),summaryKeys:Object.keys(summary),annualRows:annual.length,latestAnnualKeys:Object.keys(latest),mappedFields:Object.fromEntries(Object.entries(mapped).map(([key,value])=>[key,value!==null]))}
  };
 }
 async function getFundamental(symbol,options){
  const force=!!(options&&options.force),key=CACHE+String(symbol).toUpperCase();
  if(!force){try{const saved=JSON.parse(root.localStorage.getItem(key)||"null");if(saved&&saved.value&&Date.now()-saved.savedAt<TTL)return {...saved.value,cached:true};}catch(ignore){}}
  const host=String(root.location&&root.location.hostname||"").toLowerCase();
      const isRemoteWeb=!!(root.location&&/^https?:$/.test(root.location.protocol)&&host!=="localhost"&&host!=="127.0.0.1");
      const apiBase=isRemoteWeb?root.location.origin:(root.TD_API_BASE||"https://td-stock-scanner-git-td-global-alpha-ae2f6d-tushardhande51-byte.vercel.app");
  const response=await root.fetch(apiBase+"/api/mcapital/company?symbol="+encodeURIComponent(symbol),{cache:"no-store"});
  let envelope={};try{envelope=await response.json();}catch(ignore){}
  if(!response.ok||envelope.status!=="success")throw new Error(envelope.error||"MCapital data unavailable for "+symbol);
  const value=unwrap(envelope);if(!value)throw new Error("MCapital fundamental fields missing for "+symbol);
  try{root.localStorage.setItem(key,JSON.stringify({savedAt:Date.now(),value}));}catch(ignore){}
  return {...value,cached:false};
 }
 function marketRegimeFromIndex(candles,breadthPct){
  const closes=(Array.isArray(candles)?candles:[]).map(x=>finite(x&&x.close)).filter(x=>x!==null);
  const breadth=finite(breadthPct);
  if(closes.length<200||breadth===null)return {niftyTrend:null,breadthPct:null};
  const sma=n=>avg(closes.slice(-n)),s50=sma(50),s200=sma(200),last=closes[closes.length-1];
  if(s50===null||s200===null||last===null)return {niftyTrend:null,breadthPct:null};
  return {niftyTrend:last>s50&&s50>s200?"BULLISH":"BEARISH",breadthPct:breadth};
 }
 function turnoverCr(candles){
  const rows=candles.slice(-20),values=rows.map(x=>{const close=finite(x&&x.close),volume=finite(x&&x.volume);return close!==null&&volume!==null&&close>0&&volume>=0?close*volume:null;}).filter(x=>x!==null);
  const value=avg(values);return value===null?null:value/1e7;
 }
 function sectorCandidates(sector){
  const raw=String(sector||"").toUpperCase(),s=clean(sector);
  // Map MCapital industry labels to real NSE sector-index families. Never
  // pass an arbitrary industry label (e.g. CAPITALMARKETS) as an index name.
  const map=[
   [/PHARMA|PHARMACEUT|DRUG/,"NIFTYPHARMA"],
   [/HEALTHCARE|HOSPITAL/,"NIFTYHEALTHCARE"],
   [/INFORMATIONTECH|SOFTWARE|ITSERVICES|TECHNOLOGY/,"NIFTYIT"],
   [/AUTOMOBILE|AUTOANCILLARY|AUTOCOMPONENT/,"NIFTYAUTO"],
   [/METAL|STEEL|MINING/,"NIFTYMETAL"],
   [/REALTY|REALESTATE/,"NIFTYREALTY"],
   [/FMCG|CONSUMERSTAPLES|PERSONALPRODUCT/,"NIFTYFMCG"],
   [/MEDIA|ENTERTAINMENT/,"NIFTYMEDIA"],
   [/ENERGY|OIL|GAS|POWER/,"NIFTYENERGY"],
   [/PRIVATEBANK/,"NIFTYPRIVATEBANK"],
   [/PSUBANK|PUBLICBANK/,"NIFTYPSUBANK"],
   [/BANK/,"NIFTYBANK"],
   [/CAPITALMARKET|FINANCIALSERVICES|FINANCIAL/,"NIFTYFINANCIALSERVICES"],
   [/RETAIL|CONSUMERDURABLE/,"NIFTYCONSUMPTION"],
   [/ELECTRICALEQUIPMENT|ELECTRICAL/,"NIFTYINFRASTRUCTURE"],
   [/CHEMICAL|PETROCHEMICAL/,"NIFTYCOMMODITIES"],
   [/INDUSTRIALPRODUCT|INDUSTRIALMANUFACTUR/,"NIFTYINDIAMANUFACTURING"],
   [/LEISURESERVICE|TRAVEL|TOURISM/,"NIFTYSERVICES"],
   [/TEXTILE|APPAREL/,"NIFTYINDIAMANUFACTURING"]
  ];
  for(const [pattern,index] of map)if(pattern.test(raw)||pattern.test(s))return [index];
  return s?[s]:[];
 }
 async function loadIndexCandles(indexName,fromDate,toDate){
  const key="tdss_global_alpha_index_"+clean(indexName)+"_v2";
  try{const cached=JSON.parse(root.localStorage.getItem(key)||"null");if(cached&&Array.isArray(cached.candles)&&cached.candles.length>=253&&Date.now()-cached.savedAt<6*60*60*1000)return cached.candles;}catch(ignore){}
  const canonicalIndexKeys={NIFTY50:"NSE_INDEX|Nifty 50",NIFTYBANK:"NSE_INDEX|Nifty Bank",BANKNIFTY:"NSE_INDEX|Nifty Bank",NIFTYIT:"NSE_INDEX|Nifty IT",NIFTYPHARMA:"NSE_INDEX|Nifty Pharma",NIFTYAUTO:"NSE_INDEX|Nifty Auto",NIFTYMETAL:"NSE_INDEX|Nifty Metal",NIFTYFMCG:"NSE_INDEX|Nifty FMCG",NIFTYREALTY:"NSE_INDEX|Nifty Realty",NIFTYMEDIA:"NSE_INDEX|Nifty Media",NIFTYENERGY:"NSE_INDEX|Nifty Energy",NIFTYPSUBANK:"NSE_INDEX|Nifty PSU Bank",NIFTYPRIVATEBANK:"NSE_INDEX|Nifty Private Bank",NIFTYHEALTHCARE:"NSE_INDEX|Nifty Healthcare",NIFTYFINANCIALSERVICES:"NSE_INDEX|Nifty Fin Service",NIFTYCONSUMPTION:"NSE_INDEX|Nifty Consumption",NIFTYINFRASTRUCTURE:"NSE_INDEX|Nifty Infra",NIFTYCOMMODITIES:"NSE_INDEX|Nifty Commodities",NIFTYINDIAMANUFACTURING:"NSE_INDEX|NIFTY INDIA MFG",NIFTYSERVICES:"NSE_INDEX|Nifty Serv Sector"};
  let instrumentKey="";
  try{instrumentKey=await root.TDUpstoxData.indexInstrumentKeyFor(indexName);}catch(error){
   instrumentKey=canonicalIndexKeys[clean(indexName)]||"";
   if(!instrumentKey)throw error;
  }
  const payload=await root.TDUpstoxData.history(instrumentKey,"D",fromDate,toDate);
  const raw=payload&&payload.data&&Array.isArray(payload.data.candles)?payload.data.candles:[];
  const candles=raw.map(row=>{if(!Array.isArray(row)||row.length<6)return null;const d=new Date(row[0]);if(!Number.isFinite(d.getTime()))return null;const vals=row.slice(1,6).map(Number);if(!vals.every(Number.isFinite))return null;return {date:d.toISOString().slice(0,10),open:vals[0],high:vals[1],low:vals[2],close:vals[3],volume:vals[4],completed:true};}).filter(Boolean).sort((a,b)=>a.date.localeCompare(b.date));
  if(candles.length>=253)try{root.localStorage.setItem(key,JSON.stringify({savedAt:Date.now(),candles:candles.slice(-260)}));}catch(ignore){}
  return candles;
 }
 async function analyzeStock(symbol,candles,market,options){
  const end=new Date(),start=new Date(end.getTime()-420*86400000),fromDate=start.toISOString().slice(0,10),toDate=end.toISOString().slice(0,10);
  let fund=null,fundamentalError=null,nifty=[],niftyError=null;
  const tasks=await Promise.allSettled([getFundamental(symbol,options),loadIndexCandles("NIFTY50",fromDate,toDate)]);
  if(tasks[0].status==="fulfilled")fund=tasks[0].value;else fundamentalError=tasks[0].reason?.message||String(tasks[0].reason);
  if(tasks[1].status==="fulfilled")nifty=tasks[1].value;else niftyError=tasks[1].reason?.message||String(tasks[1].reason);
  if(!fund)fund={fundamentals:{salesGrowth3y:null,profitGrowth3y:null,roce:null,roe:null,debtToEquity:null,fcfPositiveYears:null},sector:"",company:symbol,asOf:null,diagnostics:{error:fundamentalError||"MCapital data unavailable",fundamentalsKeys:[],growthKeys:[],summaryKeys:[],annualRows:0,latestAnnualKeys:[],mappedFields:{salesGrowth3y:false,profitGrowth3y:false,roce:false,roe:false,debtToEquity:false,fcfPositiveYears:false}}};
  let sectorCandles=null,sectorName=null,sectorError=null;
  for(const candidate of sectorCandidates(fund.sector)){
   try{const loaded=await loadIndexCandles(candidate,fromDate,toDate);if(loaded.length>=253){sectorCandles=loaded;sectorName=candidate;break;}sectorError=candidate+" returned only "+loaded.length+" candles";}catch(error){sectorError=error.message||String(error);}
  }
  if(!fund.sector&&!sectorError)sectorError="MCapital sector classification unavailable";
  const relativeStrength={};
  const relativeStrengthDiagnostics={stockCandles:Array.isArray(candles)?candles.length:0,niftyCandles:nifty.length,sectorCandles:sectorCandles?sectorCandles.length:0,niftyError,periods:{}};
  for(const period of ["3m","6m","12m"]){
   const n=period==="3m"?63:period==="6m"?126:252;
   relativeStrength["stock"+period]=pctReturn(candles,n);
   relativeStrength["benchmark"+period]=pctReturn(nifty,n);
   relativeStrength["sector"+period]=sectorCandles?pctReturn(sectorCandles,n):null;
   relativeStrengthDiagnostics.periods[period]={stock:relativeStrength["stock"+period]!==null,benchmark:relativeStrength["benchmark"+period]!==null,sector:relativeStrength["sector"+period]!==null};
  }
  const result=root.TDGlobalAlpha.analyze({candles,relativeStrength,fundamentals:fund.fundamentals,marketRegime:market,averageTurnoverCr:turnoverCr(candles)});
  const reason=[fundamentalError&&("MCapital: "+fundamentalError),niftyError&&("NIFTY50: "+niftyError),sectorError&&("Sector: "+sectorError)].filter(Boolean).join(" | ");
  return {...result,sector:fund.sector||null,sectorIndex:sectorName,company:fund.company||symbol,fundamentalAsOf:fund.asOf||null,fundamentalDiagnostics:fund.diagnostics||null,relativeStrengthDiagnostics,sectorError:sectorError||null,reason:reason||null};
 }
 root.TDGlobalAlphaData=Object.freeze({getFundamental,analyzeStock,loadIndexCandles,unwrap,pctReturn,turnoverCr,sectorCandidates,marketRegimeFromIndex});
})(typeof window!=="undefined"?window:globalThis);
