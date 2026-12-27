const test=require("node:test");
const assert=require("node:assert/strict");
require("../global-alpha-backtest.js");
const B=globalThis.TDGlobalAlphaBacktest;
function candles(n=150){
 const rows=[];
 for(let i=0;i<n;i++){const close=100+i*.15;rows.push({date:new Date(Date.UTC(2025,0,1+i)).toISOString().slice(0,10),open:close-.1,high:close+.2,low:close-.2,close,volume:100000});}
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

test("portfolio simulation respects starting capital, whole shares and position capacity",()=>{
 const rows=Array.from({length:5},(_,i)=>({date:"2025-02-0"+(i+1),open:100,high:102,low:99,close:100,volume:1000}));
 const trades=[
  {symbol:"AAA",entryDate:"2025-02-01",exitDate:"2025-02-03",entryPrice:100,exitPrice:110,grossReturnPct:10,netReturnPct:9.7},
  {symbol:"BBB",entryDate:"2025-02-01",exitDate:"2025-02-03",entryPrice:100,exitPrice:110,grossReturnPct:10,netReturnPct:9.7}
 ];
 const p=B.simulatePortfolio({AAA:rows,BBB:rows},trades,{startingCapital:1000,maxPositions:1,roundTripCostBps:30});
 assert.equal(p.executedTrades,1);
 assert.equal(p.skippedTrades,1);
 assert.equal(p.skippedCapacity,1);
 assert.ok(p.endingEquity<=1100);
 assert.ok(p.endingEquity>=1000);
});
test("portfolio releases a slot on exit before accepting a same-day entry",()=>{
 const rows=Array.from({length:5},(_,i)=>({date:"2025-03-0"+(i+1),open:100,high:102,low:99,close:100,volume:1000}));
 const trades=[
  {symbol:"AAA",entryDate:"2025-03-01",exitDate:"2025-03-03",entryPrice:100,exitPrice:105,grossReturnPct:5,netReturnPct:4.7},
  {symbol:"BBB",entryDate:"2025-03-03",exitDate:"2025-03-05",entryPrice:100,exitPrice:105,grossReturnPct:5,netReturnPct:4.7}
 ];
 const p=B.simulatePortfolio({AAA:rows,BBB:rows},trades,{startingCapital:10000,maxPositions:1,roundTripCostBps:30});
 assert.equal(p.executedTrades,2);
 assert.equal(p.skippedTrades,0);
 assert.equal(p.openPositions,0);
});
test("portfolio benchmark return uses actual supplied Nifty daily candles",()=>{
 const p=B.benchmarkStats([{date:"2025-01-01",open:100,high:101,low:99,close:100,volume:1},{date:"2025-01-02",open:110,high:111,low:109,close:110,volume:1}]);
 assert.equal(p.status,"AVAILABLE");
 assert.ok(Math.abs(p.returnPct-10)<1e-9);
});

test("robustness matrix evaluates all nine cost and position combinations",()=>{
 const r=B.robustnessMatrix({AAA:candles()},{startingCapital:100000});
 assert.equal(r.rows.length,9);
 assert.deepEqual(r.rows.map(x=>x.costBps).filter((x,i,a)=>a.indexOf(x)===i),[30,50,75]);
 assert.deepEqual(r.rows.map(x=>x.maxPositions).filter((x,i,a)=>a.indexOf(x)===i),[3,5,8]);
 assert.ok(r.rows.every(x=>x.horizons[20]&&Number.isFinite(x.horizons[20].totalReturnPct)));
});

test("ranked selection gives the position slot to the higher historical technical score",()=>{
 const rows=Array.from({length:5},(_,i)=>({date:"2025-04-0"+(i+1),open:100,high:102,low:99,close:100,volume:1000}));
 const trades=[
  {symbol:"AAA",entryDate:"2025-04-01",exitDate:"2025-04-03",entryPrice:100,exitPrice:105,historicalRankScore:42},
  {symbol:"BBB",entryDate:"2025-04-01",exitDate:"2025-04-03",entryPrice:100,exitPrice:105,historicalRankScore:91}
 ];
 const p=B.simulatePortfolio({AAA:rows,BBB:rows},trades,{startingCapital:1000,maxPositions:1,roundTripCostBps:30,selectionMode:"RANKED"});
 assert.equal(p.closedTrades.length,1);
 assert.equal(p.closedTrades[0].symbol,"BBB");
});
test("historical technical rank is calculated for signals with sufficient past candles only",()=>{
 const r=B.backtest(candles(),{roundTripCostBps:30});
 const trade=r.horizons[5].trades[0];
 assert.equal(typeof trade.historicalRankScore,"number");
 assert.ok(trade.historicalRankScore>=0&&trade.historicalRankScore<=100);
});
test("selection comparison evaluates both methods across costs and exit horizons",()=>{
 const r=B.selectionComparison({AAA:candles(),BBB:candles()},{startingCapital:100000,maxPositions:5});
 assert.equal(r.rows.length,9);
 assert.ok(r.rows.every(x=>x.baseline&&x.ranked&&x.days&&x.costBps));
 assert.ok(r.rows.some(x=>x.scoredSignals>0));
});

test("ATR stop exits on a stop touch using signal-date ATR",()=>{
 const rows=candles(150);rows[71]={...rows[71],low:rows[71].open-20};
 const r=B.backtest(rows,{roundTripCostBps:30}),trade={...r.horizons[20].trades[0],symbol:"AAA"};
 const p=B.simulatePortfolio({AAA:rows},[trade],{startingCapital:100000,maxPositions:1,roundTripCostBps:30,stopAtrMultiple:1.5});
 assert.equal(p.executedTrades,1);assert.equal(p.stopHits,1);assert.equal(p.closedTrades[0].exitReason,"ATR_TRAILING_STOP");assert.equal(p.closedTrades[0].exitDate,trade.entryDate);
});
test("risk management comparison evaluates no stop, 2.5x and 3x ATR at all costs",()=>{
 const r=B.riskManagementComparison({AAA:candles(),BBB:candles()},{startingCapital:100000,maxPositions:5});
 assert.equal(r.rows.length,9);assert.deepEqual(r.rows.map(x=>x.costBps).filter((x,i,a)=>a.indexOf(x)===i),[30,50,75]);
 assert.deepEqual(r.rows.map(x=>x.stopAtrMultiple).filter((x,i,a)=>a.indexOf(x)===i),[null,2.5,3]);assert.ok(r.rows.every(x=>Number.isFinite(x.portfolio.totalReturnPct)));
});

test("chronological holdout validation uses only post-split signals and tests all cost/stop variants",()=>{
 const rows=candles(200);
 const i=160,priorHigh=Math.max(...rows.slice(i-20,i).map(x=>x.high));
 rows[i]={...rows[i],open:priorHigh+.1,high:priorHigh+2,close:priorHigh+1,volume:200000};
 rows[i+1]={...rows[i+1],open:priorHigh+1.2,high:priorHigh+2,low:priorHigh+1,close:priorHigh+1.8};
 const r=B.outOfSampleValidation({AAA:rows},{startingCapital:100000,maxPositions:5});
 assert.equal(r.status,"COMPLETE");
 assert.equal(r.splitRatio,"70/30");
 assert.equal(r.rows.length,9);
 assert.deepEqual(r.rows.map(x=>x.stopAtrMultiple).filter((x,i,a)=>a.indexOf(x)===i),[null,2.5,3]);
 assert.ok(r.splitDate>rows[70].date);
 assert.ok(r.signals>=1);
 assert.ok(r.rows.every(x=>Number.isFinite(x.portfolio.totalReturnPct)));
 assert.ok(r.rows.every(x=>x.portfolio.equityCurve.length>0&&x.portfolio.equityCurve[0].date>=r.splitDate));
});
test("chronological holdout refuses too little history",()=>{
 const r=B.outOfSampleValidation({AAA:candles(100)});
 assert.equal(r.status,"INSUFFICIENT_DATA");
 assert.equal(r.rows.length,0);
});


test("walk-forward validation creates three chronological non-overlapping test windows and cost/stop variants",()=>{
 const rows=candles(240);
 const r=B.walkForwardValidation({AAA:rows,BBB:candles(240)},{startingCapital:100000,maxPositions:5,costLevels:[30,50,75],stopLevels:[null,2.5]});
 assert.equal(r.status,"COMPLETE");
 assert.equal(r.windows.length,3);
 assert.equal(r.rows.length,18);
 assert.ok(r.windows[0].from<r.windows[0].to);
 assert.ok(r.windows[0].to<r.windows[1].from);
 assert.ok(r.windows[1].to<r.windows[2].from);
 assert.ok(r.rows.every(x=>x.portfolio.equityCurve.every(p=>p.date>=x.from&&p.date<=x.to)));
 assert.ok(r.rows.every(x=>Number.isFinite(x.portfolio.totalReturnPct)));
});
test("walk-forward validation rejects history too short for three 20-session test windows",()=>{
 const r=B.walkForwardValidation({AAA:candles(120)});
 assert.equal(r.status,"INSUFFICIENT_DATA");
 assert.equal(r.rows.length,0);
});

test("portfolio capacity comparison reuses three walk-forward windows across 3/5/8/10 positions",()=>{
 const r=B.portfolioCapacityComparison({AAA:candles(240),BBB:candles(240)},{startingCapital:100000,costLevels:[30,50,75],positionLevels:[3,5,8,10],stopLevels:[null,2.5]});
 assert.equal(r.status,"COMPLETE");
 assert.equal(r.windows.length,3);
 assert.equal(r.rows.length,72);
 assert.deepEqual(r.positionLevels,[3,5,8,10]);
 for(const w of [1,2,3]){
  const rows=r.rows.filter(x=>x.window===w);
  assert.equal(rows.length,24);
  assert.equal(new Set(rows.map(x=>x.signals)).size,1);
  assert.equal(new Set(rows.map(x=>x.eligibleSymbols)).size,1);
 }
 assert.ok(r.rows.every(x=>Number.isFinite(x.portfolio.totalReturnPct)));
 assert.ok(r.rows.every(x=>x.portfolio.equityCurve.every(p=>p.date>=x.from&&p.date<=x.to)));
});
test("portfolio capacity comparison rejects insufficient chronological history",()=>{
 const r=B.portfolioCapacityComparison({AAA:candles(120)});
 assert.equal(r.status,"INSUFFICIENT_DATA");
 assert.equal(r.rows.length,0);
});

test("Entry A/B comparison enforces only No Stop, 2.5x ATR and 3x ATR even when passed legacy stop levels",()=>{
 const r=B.entryStopCapacityComparison({AAA:candles(240)},{startingCapital:10000,positionLevels:[5],costLevels:[30],stopLevels:[null,1.5,2,2.5]});
 assert.equal(r.status,"COMPLETE");
 assert.deepEqual(r.stopLevels,[null,2.5,3]);
 assert.deepEqual([...new Set(r.rows.map(x=>x.stopAtrMultiple))].sort((a,b)=>(a??0)-(b??0)),[null,2.5,3]);
 assert.equal(r.rows.length,18);
});
