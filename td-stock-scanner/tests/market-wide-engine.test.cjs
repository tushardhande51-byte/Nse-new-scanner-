const test=require("node:test");
const assert=require("node:assert/strict");
require("../scanner-engine.js");
require("../market-wide-engine.js");
const M=globalThis.TDMarketWideEngine;
const candle=(time,open,high,low,close,volume=1000)=>({time,open,high,low,close,volume,completed:true});

test("market-wide prefilter keeps only 3/3 bullish with minimum ₹2cr turnover and ranks top 100",()=>{
 const rows=[
  {symbol:"AAA",monthly:"UP",weekly:"UP",daily:"UP",avg_traded_value_cr:5},
  {symbol:"BBB",monthly:"UP",weekly:"UP",daily:"UP",avg_traded_value_cr:12},
  {symbol:"CCC",monthly:"UP",weekly:"DOWN",daily:"UP",avg_traded_value_cr:99},
  {symbol:"DDD",monthly:"UP",weekly:"UP",daily:"UP",avg_traded_value_cr:1},
  {symbol:"BBB",monthly:"UP",weekly:"UP",daily:"UP",avg_traded_value_cr:20}
 ];
 const r=M.prefilterRows(rows,100);
 assert.deepEqual(r.selected.map(x=>x.symbol),["BBB","AAA"]);
 assert.equal(r.selected_count,2);
 assert.equal(r.rejected.trend,1);
 assert.equal(r.rejected.liquidity,1);
 assert.equal(r.rejected.duplicate,1);
});
test("prefilter enforces Standard's maximum 100-symbol monitor set",()=>{
 const rows=Array.from({length:130},(_,i)=>({symbol:"S"+i,monthly:"UP",weekly:"UP",daily:"UP",avg_traded_value_cr:i+2}));
 const r=M.prefilterRows(rows);
 assert.equal(r.selected_count,100);
 assert.equal(r.selected[0].symbol,"S129");
 assert.equal(r.overflow_count,30);
 assert.throws(()=>M.prefilterRows([],101),/1-100/);
});
test("invalid or unknown liquidity is not silently accepted",()=>{
 const r=M.prefilterRows([{symbol:"X",monthly:"UP",weekly:"UP",daily:"UP"},{symbol:"bad symbol",monthly:"UP",weekly:"UP",daily:"UP",avg_traded_value_cr:5}]);
 assert.equal(r.selected_count,0);
 assert.equal(r.rejected.liquidity,1);
 assert.equal(r.rejected.invalid,1);
});
test("live candidate needs all 3 trends, 6/6 checks and confirmed 5m breakout",()=>{
 const trend=[candle("1",10,11,9,9),candle("2",9,12,9,11),candle("3",11,13,10,12)];
 const daily=Array.from({length:20},(_,i)=>candle(String(i),100+i,102+i,99+i,101+i,500000));
 const base=["09:15","09:20","09:25","09:30","09:35","09:40","09:45","09:50","09:55"].map(t=>candle(t,100,102,99,101));
 const breakout=[...base,candle("10:00",101,104,100,103)];
 const intraday={timeframes:{monthly:trend,weekly:trend,daily:trend,hourly:trend},
  opening15m:[candle("09:15",100,102,99,101),candle("09:30",101,103,100,102),candle("09:45",102,104,101,103)],
  latest15m:[candle("10:00",103,105,102,104)],dailyCandles:daily,previousSessionClose:99,
  sessionRvol:1.6,latest15mRvol:0.9,dayMovePct:5};
 const r=M.evaluateLiveCandidate({symbol:"NSE:TEST-EQ",trends:{monthly:"UP",weekly:"UP",daily:"UP"},intraday,breakoutCandles:breakout});
 assert.equal(r.symbol,"TEST");
 assert.equal(r.score,6);
 assert.equal(r.breakout.status,"BULLISH_CONFIRMED");
 assert.equal(r.eligible,true);
});
test("market phase follows India market timings",()=>{
 const at=t=>new Date("2026-12-10T"+t+":00+05:30");
 assert.equal(M.marketPhase(at("09:14")),"PRE_MARKET");
 assert.equal(M.marketPhase(at("09:15")),"INITIAL_FILTER");
 assert.equal(M.marketPhase(at("10:01")),"LIVE_MONITOR");
 assert.equal(M.marketPhase(at("15:30")),"CLOSED");
});

test("opening 15-minute trend verification matches UP and DOWN against previous close",()=>{
 const up=["09:15","09:30","09:45"].map((time,i)=>candle(time,100+i,103+i,99+i,101+i));
 const down=["09:15","09:30","09:45"].map((time,i)=>candle(time,100-i,101-i,96-i,98-i));
 const mixed=[candle("09:15",100,103,99,101),candle("09:30",101,102,98,99),candle("09:45",99,103,98,102)];
 assert.equal(M.evaluateOpeningTrend("UP",100,up).status,"MATCH");
 assert.equal(M.evaluateOpeningTrend("DOWN",100,down).status,"MATCH");
 assert.equal(M.evaluateOpeningTrend("UP",100,down).status,"DIRECTION_MISMATCH");
 assert.equal(M.evaluateOpeningTrend("UP",100,mixed).status,"NO_CONFIRMATION");
 assert.equal(M.evaluateOpeningTrend("UP",100,up.slice(0,2)).status,"DATA_UNAVAILABLE");
});
