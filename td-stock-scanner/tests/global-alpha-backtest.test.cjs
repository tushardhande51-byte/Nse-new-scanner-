const test=require("node:test");
const assert=require("node:assert/strict");
require("../global-alpha-backtest.js");
const B=globalThis.TDGlobalAlphaBacktest;
function candles(n=150){
 const rows=[];
 for(let i=0;i<n;i++){const close=100+i*.15;rows.push({date:"2025-01-"+String((i%28)+1).padStart(2,"0"),open:close-.1,high:close+.2,low:close-.2,close,volume:100000});}
 // Add a deterministic breakout with volume confirmation and a next-session entry.
 const i=70,priorHigh=Math.max(...rows.slice(i-20,i).map(x=>x.high));
 rows[i]={...rows[i],open:priorHigh+.1,high:priorHigh+2,close:priorHigh+1,volume:200000};
 rows[i+1]={...rows[i+1],open:priorHigh+1.2,high:priorHigh+2,low:priorHigh+1,close:priorHigh+1.8};
 return rows;
}
test("backtest enters only after a confirmed breakout and calculates all three holding horizons",()=>{
 const r=B.backtest(candles(),{roundTripCostBps:30});
 assert.equal(r.status,"COMPLETE");
 assert.equal(r.horizons[5].trades.length,1);
 assert.equal(r.horizons[10].trades.length,1);
 assert.equal(r.horizons[20].trades.length,1);
 assert.ok(r.horizons[5].trades[0].entryPrice>0);
 assert.equal(r.horizons[5].trades[0].holdingDays,5);
});
test("transaction cost is deducted from gross return",()=>{
 const zero=B.backtest(candles(),{roundTripCostBps:0});
 const charged=B.backtest(candles(),{roundTripCostBps:50});
 assert.ok(charged.horizons[5].trades[0].netReturnPct<zero.horizons[5].trades[0].netReturnPct);
});
test("insufficient history is explicitly rejected",()=>{
 const r=B.backtest(candles(40));
 assert.equal(r.status,"INSUFFICIENT_DATA");
 assert.equal(r.horizons&&Object.keys(r.horizons).length,0);
});
test("universe results aggregate symbols and preserve excluded data reasons",()=>{
 const r=B.runUniverse({AAA:candles(),BBB:candles(40)},{roundTripCostBps:30});
 assert.equal(r.symbolsRequested,2);
 assert.equal(r.symbolsTested,1);
 assert.equal(r.excluded.length,1);
 assert.equal(r.excluded[0].symbol,"BBB");
 assert.equal(r.horizons[5].trades.length,1);
});
test("cost assumptions are validated",()=>{
 assert.throws(()=>B.backtest(candles(),{roundTripCostBps:501}),/between 0 and 500/);
});
