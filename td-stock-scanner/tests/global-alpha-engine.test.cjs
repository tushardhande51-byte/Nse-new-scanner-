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


test("recent confirmed breakout retest is detected without an external flag",()=>{
 const input=sample(),rows=input.candles;
 const level=Math.max(...rows.slice(-24,-4).map(c=>c.high));
 rows[rows.length-3]={...rows[rows.length-3],open:level+1,high:level+5,low:level,close:level+4,volume:300000};
 rows[rows.length-2]={...rows[rows.length-2],open:level+3,high:level+4,low:level*.99,close:level+1,volume:120000};
 rows[rows.length-1]={...rows[rows.length-1],open:level+1,high:level+4,low:level*.99,close:level+3,volume:130000};
 const r=E.analyze(input);
 assert.equal(r.retest,true,JSON.stringify({setup:r.setup,level:r.recentBreakoutLevel}));
 assert.equal(r.setup,"BREAKOUT_RETEST");
});

test("Global Alpha gives graded partial points instead of binary zero for mixed relative strength",()=>{
 const input=sample();
 input.relativeStrength={stock3m:5,benchmark3m:7,sector3m:6,stock6m:25,benchmark6m:10,sector6m:9,stock12m:55,benchmark12m:20,sector12m:25};
 const r=E.analyze(input);
 const factor=r.factors.find(x=>x.name==="Relative strength vs benchmark and sector");
 assert.ok(factor.points>0&&factor.points<factor.possible,JSON.stringify(factor));
 assert.equal(factor.pass,false);
});
test("Global Alpha recognizes NBFC metrics without requiring bank CRAR",()=>{
 const input=sample();
 input.symbol="BAJFINANCE";input.sector="NBFC";
 input.bankMetrics={nim:4,gnpa:1.5,nnpa:.5,roa:2};
 delete input.fundamentals;
 const r=E.analyze(input);
 assert.equal(r.financialType,"NBFC");
 assert.equal(r.complete,true,JSON.stringify(r.missing));
 assert.equal(r.fundamentalChecks.length,4);
 assert.ok(!r.missing.includes("fundamentals"));
});
test("Global Alpha still requires CRAR for banks",()=>{
 const input=sample();
 input.symbol="HDFCBANK";input.sector="Bank";
 input.bankMetrics={nim:3,gnpa:2,nnpa:.5,roa:1};
 delete input.fundamentals;
 const r=E.analyze(input);
 assert.equal(r.complete,false);
 assert.ok(r.missing.includes("fundamentals"));
});

test("optional reported margins and interest coverage refine fundamental score without blocking completeness",()=>{
 const input=sample();
 const base=E.analyze(input);
 assert.equal(base.complete,true);
 input.fundamentals.operatingMargin=14;
 input.fundamentals.profitMargin=8;
 input.fundamentals.interestCoverage=4;
 const strong=E.analyze(input);
 assert.equal(strong.complete,true);
 assert.equal(strong.fundamentalMetrics.operatingMargin,14);
 assert.equal(strong.fundamentalMetrics.profitMargin,8);
 assert.equal(strong.fundamentalMetrics.interestCoverage,4);
 assert.equal(strong.factors.find(x=>x.name==="Fundamental quality").points,15);
 input.fundamentals.operatingMargin=4;
 input.fundamentals.profitMargin=2;
 input.fundamentals.interestCoverage=1;
 const weak=E.analyze(input);
 assert.equal(weak.complete,true);
 assert.ok(weak.factors.find(x=>x.name==="Fundamental quality").points<15);
});
test("missing optional fundamental fields are not fabricated or treated as missing core data",()=>{
 const input=sample();
 const r=E.analyze(input);
 assert.equal(r.complete,true);
 assert.equal(r.fundamentalMetrics.operatingMargin,null);
 assert.equal(r.fundamentalMetrics.profitMargin,null);
 assert.equal(r.fundamentalMetrics.interestCoverage,null);
});
