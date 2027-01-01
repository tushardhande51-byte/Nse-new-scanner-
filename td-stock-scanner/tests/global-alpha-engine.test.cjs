const test=require("node:test");
const assert=require("node:assert/strict");
require("../global-alpha-engine.js");
const E=globalThis.TDGlobalAlpha;
function sample(){
 const candles=Array.from({length:260},(_,i)=>({date:"D"+i,open:100+i*.25,high:101+i*.25,low:99+i*.25,close:100.5+i*.25,volume:100000,completed:true}));
 const last=candles[candles.length-1];
 last.open=165;last.high=170;last.low=164;last.close=169;last.volume=250000;last.completed=true;
 return {candles,relativeStrength:{stock3m:18,benchmark3m:7,sector3m:10,stock6m:32,benchmark6m:12,sector6m:17,stock12m:55,benchmark12m:20,sector12m:25},fundamentals:{salesGrowth3y:18,profitGrowth3y:22,roce:20,roe:19,debtToEquity:.3,fcfPositiveYears:3},marketRegime:{niftyTrend:"BULLISH",breadthPct:60},averageTurnoverCr:20};
}
test("Global Alpha produces a complete 100-point result only with every data domain",()=>{
 const r=E.analyze(sample());
 assert.equal(r.status,"COMPLETE");
 assert.equal(r.complete,true);
 assert.equal(r.score,100,JSON.stringify(r.factors));
 assert.equal(r.grade,"S");
 assert.equal(r.setup,"FRESH_BREAKOUT");
 assert.equal(r.eligible,true);
 assert.equal(r.factors.reduce((s,x)=>s+x.possible,0),100);
});
test("missing benchmark, sector, fundamental or market data never receives a complete grade",()=>{
 const input=sample();delete input.relativeStrength;delete input.fundamentals;delete input.marketRegime;delete input.averageTurnoverCr;
 const r=E.analyze(input);
 assert.equal(r.complete,false);
 assert.equal(r.grade,"—");
 assert.equal(r.eligible,false);
 assert.ok(r.missing.includes("relative_strength"));
 assert.ok(r.missing.includes("fundamentals"));
 assert.ok(r.missing.includes("market_regime"));
 assert.ok(r.missing.includes("liquidity"));
});
test("high leverage triggers a hard rejection even when a numerical score exists",()=>{
 const input=sample();input.fundamentals.debtToEquity=2.5;
 const r=E.analyze(input);
 assert.equal(r.status,"REJECTED");
 assert.ok(r.hardReject.includes("Debt/equity above 2"));
 assert.equal(r.eligible,false);
});
test("insufficient daily history is incomplete, not a failed stock",()=>{
 const input=sample();input.candles=input.candles.slice(-100);
 const r=E.analyze(input);
 assert.equal(r.status,"INCOMPLETE");
 assert.equal(r.score,null);
 assert.equal(r.eligible,false);
});
test("pre-breakout setup is watchlist-only and not treated as a buy signal",()=>{
 const input=sample();
 input.candles=input.candles.map((c,i)=>({...c,close:100+i*.1,open:100+i*.1,high:100.5+i*.1,low:99.5+i*.1,volume:100000}));
 const last=input.candles.at(-1);last.close=125;last.open=124.9;last.high=125.2;last.low=124.8;last.volume=100000;
 const r=E.analyze(input);
 assert.equal(r.setup,"PRE_BREAKOUT_WATCHLIST",JSON.stringify({distHigh:r.distHigh,baseRange:r.baseRange,trend:r.trend,breakout:r.breakout,score:r.score}));
 assert.equal(r.eligible,false);
});

test("Daily CNC selector enforces score, complete data, positive 3M/6M/12M RS, retest and sector caps",()=>{
 const row=(symbol,sector,setup,score=82,eligible=true)=>({symbol,sector,setup,score,eligible,complete:true,missing:[],hardReject:[],relativeStrength:{excess3m:2,excess6m:4,excess12m:6}});
 const rows=[
  row("AAA","BANK","BREAKOUT_RETEST"),
  row("AAB","BANK","BREAKOUT_RETEST"),
  row("AAC","BANK","BREAKOUT_RETEST"),
  row("BBB","IT","BREAKOUT_RETEST"),
  row("CCC","AUTO","FRESH_BREAKOUT"),
  {...row("DDD","IT","BREAKOUT_RETEST"),score:69},
  {...row("EEE","IT","BREAKOUT_RETEST"),relativeStrength:{excess3m:2,excess6m:0,excess12m:6}},
  {...row("FFF","IT","BREAKOUT_RETEST"),complete:false,missing:["fundamentals"]}
 ];
 const selected=E.selectPortfolioCandidates(rows,{maxPositions:5,maxPerSector:2});
 assert.deepEqual(selected.entryCandidates.map(x=>x.symbol),["AAA","AAB","BBB"]);
 assert.equal(selected.qualifiedCount,5);
 assert.equal(selected.unfilledSlots,2);
 assert.deepEqual(selected.watchCandidates.map(x=>x.symbol),["CCC"]);
});

test("Global Alpha rejects missing numeric candle fields instead of treating null as zero",()=>{
 const input=sample();
 for(let i=0;i<8;i++)input.candles[i]={...input.candles[i],volume:null};
 const result=E.analyze(input);
 assert.equal(result.status,"INCOMPLETE");
 assert.equal(result.complete,false);
 assert.ok(result.missing.includes("daily_candles"));
});
test("Global Alpha rejects malformed OHLC candle ranges",()=>{
 const input=sample();
 for(let i=0;i<8;i++)input.candles[i]={...input.candles[i],high:1};
 const result=E.analyze(input);
 assert.equal(result.status,"INCOMPLETE");
 assert.equal(result.complete,false);
});
