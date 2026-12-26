(function(root){
 "use strict";
 const CACHE="tdss_global_alpha_fundamental_v3_",TTL=24*60*60*1000;
 const finite=v=>v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v))?Number(v):null;
 const clean=v=>String(v||"").toUpperCase().replace(/[^A-Z0-9]/g,"");
 const avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
 function pctReturn(candles,period){
  if(!Array.isArray(candles)||candles.length<=period)return null;
  const end=finite(candles[candles.length-1].close),start=finite(candles[candles.length-1-period].close);
  return end!==null&&start!==null&&start>0?(end/start-1)*100:null;
 }
 function findFundamentalNode(envelope){
  const roots=[envelope&&envelope.structuredContent,envelope&&envelope.data,envelope&&envelope.raw_content];
  const queue=roots.filter(Boolean).map(value=>({value,depth:0})),seen=new Set();
  while(queue.length){
   const item=queue.shift(),v=item.value;
   if(!v||typeof v!=="object"||seen.has(v)||item.depth>7)continue;
   seen.add(v);
   if(v.fundamentals&&typeof v.fundamentals==="object")return v;
   if(Array.isArray(v)){for(const child of v)queue.push({value:child,depth:item.depth+1});}
   else for(const key of Object.keys(v))if(v[key]&&typeof v[key]==="object")queue.push({value:v[key],depth:item.depth+1});
  }
  return null;
 }
 function unwrap(envelope){
  const d=findFundamentalNode(envelope);
  if(!d){
   const keys=x=>x&&typeof x==="object"?Object.keys(x).slice(0,30).join(","):(Array.isArray(x)?"array":typeof x);
   const content=Array.isArray(envelope&&envelope.raw_content)?envelope.raw_content.map(x=>x&&x.type||typeof x).join(","):"";
   throw new Error("MCapital fundamentals not found in nested response. structuredContent=["+keys(envelope&&envelope.structuredContent)+"]; data=["+keys(envelope&&envelope.data)+"]; raw_content=["+content+"]; status="+String(envelope&&envelope.status||"unknown"));
  }
  const f=d.fundamentals||{},g=f.growth||{},annual=Array.isArray(f.annual)?f.annual:[];
  const summary=d.summary||{},latest=annual[annual.length-1]||{};
  const holding=f.shareholding||d.shareholding||{};
  const fcfs=annual.slice(-3).map(x=>finite(x.fcfCr??x.freeCashFlow??x.freeCashFlowCr));
  const fcfPositiveYears=fcfs.length===3?fcfs.filter(x=>x!==null&&x>0).length:null;
  const sector=d.company?.sector||d.company?.industry||summary.sector||summary.industry||f.sector||f.industry||d.sector||d.industry||null;
  const bankMetrics=envelope&&envelope.bank_metrics&&typeof envelope.bank_metrics==="object"?envelope.bank_metrics:
   d.bank_metrics||d.bankMetrics||d.ratios?.bank||{};
  const normalizedFundamentals={
   salesGrowth3y:finite(g.salesCagr3y??g.salesGrowth3y??summary.salesGrowth3y??f.salesGrowth3y??f.sales_growth_3y),
   profitGrowth3y:finite(g.profitCagr3y??g.profitGrowth3y??summary.profitGrowth3y??f.profitGrowth3y??f.profit_growth_3y),
   roce:finite(summary.roce??summary.ROCE??latest.roce??latest.ROCE??f.roce),
   roe:finite(g.roeLatest??summary.roe??latest.roe??latest.ROE??f.roe),
   debtToEquity:finite(summary.debt_to_equity??summary.debtToEquity??latest.debt_to_equity??latest.debtToEquity??latest.debtEquity??f.debtToEquity),
   fcfPositiveYears,
   operatingMargin:finite(g.operatingMargin??g.operatingMarginLatest??summary.operatingMargin??summary.operating_margin??latest.operatingMargin??latest.operating_margin??f.operatingMargin),
   profitMargin:finite(g.profitMargin??g.netProfitMargin??summary.profitMargin??summary.netProfitMargin??summary.net_profit_margin??latest.profitMargin??latest.netProfitMargin??f.profitMargin),
   interestCoverage:finite(summary.interestCoverage??summary.interest_coverage??latest.interestCoverage??latest.interest_coverage??f.interestCoverage)
  };
  // Keep a compact field-shape diagnostic so provider coverage and adapter
  // mapping gaps can be distinguished without exposing raw financial payloads.
  const fundamentalDiagnostics={
   responseNodeKeys:Object.keys(d).slice(0,40),
   fundamentalsKeys:Object.keys(f).slice(0,40),
   growthKeys:Object.keys(g).slice(0,40),
   summaryKeys:Object.keys(summary).slice(0,40),
   latestAnnualKeys:Object.keys(latest).slice(0,40),
   annualRows:annual.length,
   mappedFields:Object.fromEntries(Object.entries(normalizedFundamentals).map(([key,value])=>[key,value!==null&&value!==undefined])),
   sectorPresent:!!String(sector||"").trim()
  };
  return {
   fundamentals:normalizedFundamentals,
   fundamentalDiagnostics,
   sector:String(sector||"").trim(),
   company:d.company?.name||d.name||null,
   bankMetrics,
   asOf:envelope?.data?.meta?.as_of||d.meta?.as_of||summary.quote?.asOf||f.provenance?.latestFiscalYear?.period||null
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
   [/HEALTHCARE|HOSPITAL|DIAGNOSTIC/,"NIFTYHEALTHCARE"],
   [/INFORMATIONTECH|SOFTWARE|ITSERVICES|TECHNOLOGY/,"NIFTYIT"],
   [/AUTOMOBILE|AUTOANCILLARY|AUTOCOMPONENT|AUTO PART/,"NIFTYAUTO"],
   [/METAL|STEEL|MINING/,"NIFTYMETAL"],
   [/REALTY|REALESTATE/,"NIFTYREALTY"],
   [/FMCG|CONSUMERSTAPLES/,"NIFTYFMCG"],
   [/MEDIA|ENTERTAINMENT/,"NIFTYMEDIA"],
   [/ENERGY|OIL|GAS|POWER/,"NIFTYENERGY"],
   [/PRIVATEBANK/,"NIFTYPRIVATEBANK"],
   [/PSUBANK|PUBLICBANK/,"NIFTYPSUBANK"],
   [/CAPITALMARKET|FINANCIALSERVICES|FINANCE/,"NIFTYFINANCIALSERVICES"],
   [/RETAILING|RETAIL|CONSUMERSERVICES/,"NIFTYCONSUMERDURABLES"],
   [/CONSUMERDURABLES|DURABLES|ELECTRICALAPPLIANCE/,"NIFTYCONSUMERDURABLES"],
   [/CONSTRUCTION|INFRASTRUCTURE|ENGINEERING|CAPITALGOODS|INDUSTRIALPRODUCTS/,"NIFTYINFRA"],
   [/CHEMICAL|FERTILIZER|PETROCHEMICAL/,"NIFTYCOMMODITIES"],
   [/CEMENT|COMMODIT/,"NIFTYCOMMODITIES"],
   [/DEFENCE|AEROSPACE/,"NIFTYINDIADEFENCE"],
   [/TEXTILE|APPAREL/,"NIFTYINDIATEXTILES"],
   [/ELECTRICAL.?EQUIPMENT|ELECTRICAL.?GOODS|INDUSTRIAL.?EQUIPMENT/,"NIFTYINFRA"],
   [/AGRICULTURAL.?FOOD|FOOD.?PRODUCTS|FOOD.?PROCESSING|PERSONAL.?PRODUCTS|FMCG|CONSUMER.?STAPLES/,"NIFTYFMCG"],
   [/INDUSTRIAL.?MANUFACTURING|MANUFACTURING|INDUSTRIAL.?PRODUCTS|CAPITAL.?GOODS|ENGINEERING/,"NIFTYINDIAMFG"],
   [/INSURANCE/,"NIFTYFINANCIALSERVICES"],
   [/LEISURE.?SERVICES|TOURISM|HOTELS|HOSPITALITY/,"NIFTYINDIATOURISM"],
   [/TELECOM/,"NIFTYINFRA"],
   [/BANK/,"NIFTYBANK"]
  ];
  for(const [pattern,index] of map)if(pattern.test(String(sector||"").toUpperCase())||pattern.test(s))return [index];
  return [];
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
  const candidates=sectorCandidates(fund.sector);
  if(!fund.sector)sectorError="MCapital did not supply a company sector; sector-relative strength cannot be verified.";
  else if(!candidates.length)sectorError="No NSE sector-index mapping is defined for MCapital sector: "+fund.sector;
  for(const candidate of candidates){
   try{
    const history=await loadIndexCandles(candidate,fromDate,toDate);
    if(history.length>=253){sectorCandles=history;sectorName=candidate;break;}
    sectorError=candidate+" history has only "+history.length+" completed candles; 253 required for 12M relative strength.";
   }catch(error){sectorError=candidate+": "+(error.message||String(error));}
  }
  const relativeStrength={},relativeStrengthDiagnostics={stockCandles:candles.length,niftyCandles:nifty.length,sectorCandidates:candidates,sectorCandles:sectorCandles?sectorCandles.length:0,sectorIndex:sectorName,sectorError:sectorError||null,periods:{}};
  for(const period of ["3m","6m","12m"]){
   const n=period==="3m"?63:period==="6m"?126:252;
   relativeStrength["stock"+period]=pctReturn(candles,n);
   relativeStrength["benchmark"+period]=pctReturn(nifty,n);
   relativeStrength["sector"+period]=sectorCandles?pctReturn(sectorCandles,n):null;
   relativeStrengthDiagnostics.periods[period]={stock:relativeStrength["stock"+period]!==null,benchmark:relativeStrength["benchmark"+period]!==null,sector:relativeStrength["sector"+period]!==null};
  }
  const result=root.TDGlobalAlpha.analyze({candles,relativeStrength,fundamentals:fund.fundamentals,bankMetrics:fund.bankMetrics,sector:fund.sector,marketRegime:market,averageTurnoverCr:turnoverCr(candles)});
  return {...result,sector:fund.sector||null,sectorIndex:sectorName,company:fund.company||symbol,fundamentalAsOf:fund.asOf||null,fundamentalDiagnostics:fund.fundamentalDiagnostics||null,sectorError:sectorError||null,relativeStrengthDiagnostics};
 }
 root.TDGlobalAlphaData=Object.freeze({getFundamental,analyzeStock,loadIndexCandles,unwrap,pctReturn,turnoverCr,sectorCandidates,marketRegimeFromIndex});
})(typeof window!=="undefined"?window:globalThis);
