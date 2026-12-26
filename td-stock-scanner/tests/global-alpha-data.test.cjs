const test=require("node:test");
const assert=require("node:assert/strict");
require("../global-alpha-data.js");
const D=globalThis.TDGlobalAlphaData;
test("MCapital adapter extracts only reported numeric fields and preserves missing data",()=>{
 const v=D.unwrap({status:"success",data:{company:{name:"Example Ltd",sector:"Pharma"},fundamentals:{growth:{salesCagr3y:18,profitCagr3y:21,roeLatest:17,operatingMargin:14,profitMargin:8},roce:19,annual:[{fcfCr:2},{fcfCr:-1},{fcfCr:3,interestCoverage:4}],debtToEquity:.2},summary:{}}});
 assert.equal(v.company,"Example Ltd");assert.equal(v.sector,"Pharma");
 assert.equal(v.fundamentals.salesGrowth3y,18);assert.equal(v.fundamentals.profitGrowth3y,21);
 assert.equal(v.fundamentals.roce,19);assert.equal(v.fundamentals.roe,17);
 assert.equal(v.fundamentals.debtToEquity,.2);assert.equal(v.fundamentals.fcfPositiveYears,2);\n assert.equal(v.fundamentals.operatingMargin,14);assert.equal(v.fundamentals.profitMargin,8);assert.equal(v.fundamentals.interestCoverage,4);
 assert.deepEqual(v.fundamentalDiagnostics.mappedFields,{salesGrowth3y:true,profitGrowth3y:true,roce:true,roe:true,debtToEquity:true,fcfPositiveYears:true,operatingMargin:true,profitMargin:true,interestCoverage:true});
 assert.ok(v.fundamentalDiagnostics.growthKeys.includes("salesCagr3y"));
});
test("MCapital adapter does not invent unavailable fundamentals",()=>{
 const v=D.unwrap({status:"success",data:{company:{name:"Example"},fundamentals:{growth:{},annual:[{fcfCr:2}]}}});
 assert.equal(v.fundamentals.salesGrowth3y,null);assert.equal(v.fundamentals.profitGrowth3y,null);
 assert.equal(v.fundamentals.roce,null);assert.equal(v.fundamentals.fcfPositiveYears,null);
});
test("relative strength returns use completed close series and require full lookback",()=>{
 const candles=Array.from({length:260},(_,i)=>({close:100+i}));
 assert.ok(D.pctReturn(candles,63)>0);assert.equal(D.pctReturn(candles.slice(0,100),126),null);
});
test("liquidity uses average 20-day traded value in crore",()=>{
 const candles=Array.from({length:20},()=>({close:100,volume:1000000}));
 assert.equal(D.turnoverCr(candles),10);
});
test("sector mapping returns supported index candidates without fabricating unknown sectors",()=>{
 assert.deepEqual(D.sectorCandidates("Pharmaceuticals"),["NIFTYPHARMA"]);
 assert.deepEqual(D.sectorCandidates("Information Technology"),["NIFTYIT"]);
 assert.deepEqual(D.sectorCandidates("IT Services"),["NIFTYIT"]);
 assert.deepEqual(D.sectorCandidates("Real Estate"),["NIFTYREALTY"]);
 assert.deepEqual(D.sectorCandidates("Hospitals & Healthcare"),["NIFTYHEALTHCARE"]);
 assert.deepEqual(D.sectorCandidates("Industrial Products"),["NIFTYINFRA"]);
 assert.deepEqual(D.sectorCandidates("Capital Goods"),["NIFTYINFRA"]);
 assert.deepEqual(D.sectorCandidates("Chemicals"),["NIFTYCOMMODITIES"]);
 assert.deepEqual(D.sectorCandidates("Cement"),["NIFTYCOMMODITIES"]);
 assert.deepEqual(D.sectorCandidates("Defence"),["NIFTYINDIADEFENCE"]);
 assert.deepEqual(D.sectorCandidates("Textiles"),["NIFTYINDIATEXTILES"]);
 assert.deepEqual(D.sectorCandidates("Electrical Equipment"),["NIFTYINFRA"]);
 assert.deepEqual(D.sectorCandidates("Agricultural Food & Other Products"),["NIFTYFMCG"]);
 assert.deepEqual(D.sectorCandidates("Personal Products"),["NIFTYFMCG"]);
 assert.deepEqual(D.sectorCandidates("Industrial Manufacturing"),["NIFTYINDIAMFG"]);
 assert.deepEqual(D.sectorCandidates("Insurance"),["NIFTYFINANCIALSERVICES"]);
 assert.deepEqual(D.sectorCandidates("Leisure Services"),["NIFTYINDIATOURISM"]);
 assert.deepEqual(D.sectorCandidates("Unclassified business"),[]);
 assert.deepEqual(D.sectorCandidates(""),[]);
});

test("NIFTY regime stays unknown when index history is insufficient",()=>{
 const candles=Array.from({length:199},(_,i)=>({close:100+i}));
 assert.deepEqual(D.marketRegimeFromIndex(candles,60),{niftyTrend:null,breadthPct:null});
});
test("NIFTY regime is calculated only with 200 closes and verified breadth",()=>{
 const candles=Array.from({length:200},(_,i)=>({close:100+i}));
 assert.deepEqual(D.marketRegimeFromIndex(candles,60),{niftyTrend:"BULLISH",breadthPct:60});
 assert.deepEqual(D.marketRegimeFromIndex(candles,null),{niftyTrend:null,breadthPct:null});
});


test("turnover excludes candles with missing close or volume instead of treating them as zero-value days",()=>{
 const candles=Array.from({length:20},()=>({close:100,volume:1000000}));
 candles[0]={close:null,volume:1000000};
 candles[1]={close:100,volume:null};
 assert.equal(D.turnoverCr(candles),10);
});

require("../global-alpha-engine.js");
const A=globalThis.TDGlobalAlpha;
test("Global Alpha awards a grade only when all data groups are complete",()=>{
 const candles=Array.from({length:260},(_,i)=>{
  const close=100+i*.2;
  return {date:"2026-01-"+String((i%28)+1).padStart(2,"0"),open:close-.1,high:close+.15,low:close-.15,close,volume:i===259?2000000:1000000,completed:true};
 });
 const result=A.analyze({
  candles,
  relativeStrength:{stock3m:12,benchmark3m:5,sector3m:4,stock6m:25,benchmark6m:10,sector6m:9,stock12m:40,benchmark12m:20,sector12m:18},
  fundamentals:{salesGrowth3y:18,profitGrowth3y:20,roce:19,roe:18,debtToEquity:.3,fcfPositiveYears:3},
  marketRegime:{niftyTrend:"BULLISH",breadthPct:60},
  averageTurnoverCr:12
 });
 assert.equal(result.complete,true);
 assert.ok(["S","A","B","C"].includes(result.grade));
 assert.equal(result.missing.length,0);
});
test("Global Alpha leaves grade blank when sector relative strength is missing",()=>{
 const candles=Array.from({length:260},(_,i)=>{const close=100+i*.2;return {open:close-.1,high:close+.15,low:close-.15,close,volume:1000000,completed:true};});
 const result=A.analyze({candles,relativeStrength:{stock3m:12,benchmark3m:5,stock6m:25,benchmark6m:10,stock12m:40,benchmark12m:20},fundamentals:{salesGrowth3y:18,profitGrowth3y:20,roce:19,roe:18,debtToEquity:.3,fcfPositiveYears:3},marketRegime:{niftyTrend:"BULLISH",breadthPct:60},averageTurnoverCr:12});
 assert.equal(result.complete,false);
 assert.equal(result.grade,"—");
 assert.ok(result.missing.includes("relative_strength"));
});

test("optional MCapital margins and interest coverage remain missing when not reported",()=>{
 const v=D.unwrap({status:"success",data:{company:{name:"Example"},fundamentals:{growth:{},annual:[{fcfCr:2}]}}});
 assert.equal(v.fundamentals.operatingMargin,null);
 assert.equal(v.fundamentals.profitMargin,null);
 assert.equal(v.fundamentals.interestCoverage,null);
 assert.equal(v.fundamentalDiagnostics.mappedFields.operatingMargin,false);
});
