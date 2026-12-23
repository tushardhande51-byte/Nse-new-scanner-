const test=require("node:test");
const assert=require("node:assert/strict");
require("../global-alpha-data.js");
const D=globalThis.TDGlobalAlphaData;
test("MCapital adapter extracts only reported numeric fields and preserves missing data",()=>{
 const v=D.unwrap({status:"success",data:{company:{name:"Example Ltd",sector:"Pharma"},fundamentals:{growth:{salesCagr3y:18,profitCagr3y:21,roeLatest:17},roce:19,annual:[{fcfCr:2},{fcfCr:-1},{fcfCr:3}],debtToEquity:.2},summary:{}}});
 assert.equal(v.company,"Example Ltd");assert.equal(v.sector,"Pharma");
 assert.equal(v.fundamentals.salesGrowth3y,18);assert.equal(v.fundamentals.profitGrowth3y,21);
 assert.equal(v.fundamentals.roce,19);assert.equal(v.fundamentals.roe,17);
 assert.equal(v.fundamentals.debtToEquity,.2);assert.equal(v.fundamentals.fcfPositiveYears,2);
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
 assert.deepEqual(D.sectorCandidates("Unclassified business"),["UNCLASSIFIEDBUSINESS"]);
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
