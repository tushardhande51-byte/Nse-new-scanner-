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
  // Prefer whichever MCapital payload actually contains fundamentals.
  // Some MCP responses include a non-empty structuredContent shell while the
  // parsed tool payload (data) contains the usable company fundamentals.
  const structured=envelope&&envelope.structuredContent;
  const payload=envelope&&envelope.data;
  const d=structured&&structured.fundamentals?structured:
          payload&&payload.fundamentals?payload:
          structured||payload;
  if(!d||!d.fundamentals){
   const keys=x=>x&&typeof x==="object"?Object.keys(x).slice(0,24).join(","):(Array.isArray(x)?"array":typeof x);
   const dataKeys=keys(payload),structuredKeys=keys(structured);
   const contentTypes=Array.isArray(envelope&&envelope.raw_content)?envelope.raw_content.map(x=>x&&x.type||typeof x).join(","):"";
   throw new Error("MCapital payload has no fundamentals. structuredContent keys=["+structuredKeys+"]; data keys=["+dataKeys+"]; raw_content types=["+contentTypes+"]; status="+String(envelope&&envelope.status||"unknown"));
  }
  const f=d.fundamentals,g=f.growth||{},annual=Array.isArray(f.annual)?f.annual:[];
  const summary=d.summary||{},latest=annual[annual.length-1]||{};
  const holding=f.shareholding||d.shareholding||{};
  const fcfs=annual.slice(-3).map(x=>finite(x.fcfCr??x.freeCashFlow??x.freeCashFlowCr));
  const fcfPositiveYears=fcfs.length===3?fcfs.filter(x=>x!==null&&x>0).length:null;
  const sector=d.company?.sector||d.company?.industry||summary.sector||summary.industry||f.sector||f.industry||null;
  return {
   fundamentals:{
    salesGrowth3y:finite(g.salesCagr3y??g.salesGrowth3y??summary.salesGrowth3y??f.salesGrowth3y),
    profitGrowth3y:finite(g.profitCagr3y??g.profitGrowth3y??summary.profitGrowth3y??f.profitGrowth3y),
    roce:finite(summary.roce??summary.ROCE??latest.roce??latest.ROCE??f.roce),
    roe:finite(g.roeLatest??summary.roe??latest.roe??latest.ROE??f.roe),
    debtToEquity:finite(summary.debt_to_equity??summary.debtToEquity??latest.debt_to_equity??latest.debtToEquity??latest.debtEquity??f.debtToEquity),
    fcfPositiveYears
   },
   sector:String(sector||"").trim(),
   company:d.company?.name||null,
   bankMetrics:envelope&&envelope.bank_metrics&&typeof envelope.bank_metrics==="object"?envelope.bank_metrics:{},
   asOf:payload?.meta?.as_of||summary.quote?.asOf||f.provenance?.latestFiscalYear?.period||null
  };
 }
 async function getFundamental(symbol,options){
  const force=!!(options&&options.force),key=CACHE+String(symbol).toUpperCase();
  if(!force){try{const saved=JSON.parse(root.localStorage.getItem(key)||"null");if(saved&&saved.value&&Date.now()-saved.savedAt<TTL)return {...saved.value,cached:true};}catch(ignore){}}
  const host=String(root.location&&root.location.hostname||"").toLowerCase();
      const isRemoteWeb=!!(root.location&&/^https?:$/.test(root.location.protocol)&&host!=="localhost"&&host!=="127.0.0.1");
      const apiBase=isRemoteWeb?root.location.origin:(root.TD_API_BASE||"https://td-stock-scanner-git-td-global-alpha-ae2f6d-tushardhande51-byte.vercel.app");
  const url=apiBase+"/api/mcapital/company?symbol="+encodeURIComponent(symbol);
  let response=null,envelope={},lastError=null;
  // MCapital may briefly return network errors or gateway/rate-limit responses.
  // Retry only transient failures; never retry validation/authentication failures.
  for(let attempt=0;attempt<4;attempt++){
   const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),20000);
   try{
    response=await root.fetch(url,{cache:"no-store",signal:controller.signal});
    envelope={};try{envelope=await response.json();}catch(ignore){}
    if(response.ok&&envelope.status==="success")break;
    const status=Number(response.status);
    lastError=new Error(envelope.error||"MCapital HTTP "+status+" for "+symbol);
    if(![408,425,429,500,502,503,504].includes(status)||attempt===3)throw lastError;
   }catch(error){
    lastError=error&&error.name==="AbortError"?new Error("MCapital request timed out for "+symbol):error;
    const status=Number(response&&response.status);
    if(attempt===3|| (response&&![408,425,429,500,502,503,504].includes(status)))throw lastError;
   }finally{clearTimeout(timer);}
   await new Promise(resolve=>setTimeout(resolve,500*Math.pow(2,attempt)));
  }
  if(!response||!response.ok||envelope.status!=="success")throw lastError||new Error("MCapital data unavailable for "+symbol);
  let value;try{value=unwrap(envelope);}catch(error){throw new Error(symbol+": "+(error&&error.message||"MCapital fundamentals unavailable"));}if(!value)throw new Error("MCapital fundamental fields missing for "+symbol);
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
  const s=clean(sector);
  const map=[
   [/PHARMA|PHARMACEUT|DRUG/,"NIFTYPHARMA"],
   [/HEALTHCARE|HOSPITAL/,"NIFTYHEALTHCARE"],
   [/INFORMATIONTECH|SOFTWARE|ITSERVICES|TECHNOLOGY/,"NIFTYIT"],
   [/AUTOMOBILE|AUTOANCILLARY|AUTO COMPONENT/,"NIFTYAUTO"],
   [/METAL|STEEL|MINING/,"NIFTYMETAL"],
   [/REALTY|REALESTATE/,"NIFTYREALTY"],
   [/FMCG|CONSUMER STAPLES/,"NIFTYFMCG"],
   [/MEDIA|ENTERTAINMENT/,"NIFTYMEDIA"],
   [/ENERGY|OIL|GAS|POWER/,"NIFTYENERGY"],
   [/PRIVATE BANK|PRIVATEBANK/,"NIFTYPRIVATEBANK"],
   [/PSU BANK|PUBLIC BANK|PSUBANK/,"NIFTYPSUBANK"],
   [/CAPITALMARKET|FINANCIALSERVICES|FINANCE/,"NIFTYFINANCIALSERVICES"],
   [/RETAILING|RETAIL/,"NIFTYCONSUMERDURABLES"],
   [/CONSUMERDURABLES|DURABLES/,"NIFTYCONSUMERDURABLES"],
   [/CONSTRUCTION|INFRASTRUCTURE/,"NIFTYINFRA"],
   [/BANK/,"NIFTYBANK"]
  ];
  for(const [pattern,index] of map)if(pattern.test(String(sector||"").toUpperCase())||pattern.test(s))return [index];
  return s?[s]:[];
 }
 async function loadIndexCandles(indexName,fromDate,toDate){
  const key="tdss_global_alpha_index_"+clean(indexName)+"_v1";
  try{const cached=JSON.parse(root.localStorage.getItem(key)||"null");if(cached&&Array.isArray(cached.candles)&&cached.candles.length>=253&&Date.now()-cached.savedAt<6*60*60*1000)return cached.candles;}catch(ignore){}
  const instrumentKey=await root.TDUpstoxData.indexInstrumentKeyFor(indexName);
  const payload=await root.TDUpstoxData.history(instrumentKey,"D",fromDate,toDate);
  const raw=payload&&payload.data&&Array.isArray(payload.data.candles)?payload.data.candles:[];
  const candles=raw.map(row=>{if(!Array.isArray(row)||row.length<6)return null;const d=new Date(row[0]);if(!Number.isFinite(d.getTime()))return null;const vals=row.slice(1,6).map(Number);if(!vals.every(Number.isFinite))return null;return {date:d.toISOString().slice(0,10),open:vals[0],high:vals[1],low:vals[2],close:vals[3],volume:vals[4],completed:true};}).filter(Boolean).sort((a,b)=>a.date.localeCompare(b.date));
  if(candles.length>=253)try{root.localStorage.setItem(key,JSON.stringify({savedAt:Date.now(),candles:candles.slice(-260)}));}catch(ignore){}
  return candles;
 }
 async function analyzeStock(symbol,candles,market,options){
  const end=new Date(),start=new Date(end.getTime()-420*86400000),fromDate=start.toISOString().slice(0,10),toDate=end.toISOString().slice(0,10);
  const [fund,nifty]=await Promise.all([getFundamental(symbol,options),loadIndexCandles("NIFTY50",fromDate,toDate)]);
  let sectorCandles=null,sectorName=null,sectorError=null;
  for(const candidate of sectorCandidates(fund.sector)){
   try{sectorCandles=await loadIndexCandles(candidate,fromDate,toDate);if(sectorCandles.length>=253){sectorName=candidate;break;}}catch(error){sectorError=error.message||String(error);}
  }
  const relativeStrength={};
  for(const period of ["3m","6m","12m"]){
   const n=period==="3m"?63:period==="6m"?126:252;
   relativeStrength["stock"+period]=pctReturn(candles,n);
   relativeStrength["benchmark"+period]=pctReturn(nifty,n);
   relativeStrength["sector"+period]=sectorCandles?pctReturn(sectorCandles,n):null;
  }
  const result=root.TDGlobalAlpha.analyze({candles,relativeStrength,fundamentals:fund.fundamentals,marketRegime:market,averageTurnoverCr:turnoverCr(candles)});
  return {...result,sector:fund.sector||null,sectorIndex:sectorName,company:fund.company||symbol,fundamentalAsOf:fund.asOf||null,sectorError:sectorError||null};
 }
 root.TDGlobalAlphaData=Object.freeze({getFundamental,analyzeStock,loadIndexCandles,unwrap,pctReturn,turnoverCr,sectorCandidates,marketRegimeFromIndex});
})(typeof window!=="undefined"?window:globalThis);
