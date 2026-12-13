const test = require("node:test");
const assert = require("node:assert/strict");
require("../scanner-engine.js");
const E = globalThis.TDScannerEngine;
const candle=(time,open,high,low,close,volume=1000)=>({time,open,high,low,close,volume,completed:true});

test("trend flip needs completed candles and retains state",()=>{
  assert.equal(E.trendDirection([candle("a",10,11,9,10.5)]).direction,"NEUTRAL");
  const rows=[candle("1",10,11,9,9.5),candle("2",9,12,9,11),candle("3",11,12,10,11.5)];
  assert.equal(E.trendDirection(rows).direction,"BULLISH");
});
test("breakout confirms only on a later completed close",()=>{
  const times=["09:15","09:20","09:25","09:30","09:35","09:40","09:45","09:50","09:55"];
  const rows=times.map(t=>candle(t,100,102,99,101));
  rows.push(candle("10:00",101,104,100,103));
  assert.equal(E.evaluateBreakout(rows).status,"BULLISH_CONFIRMED");
  rows[9]=candle("10:00",101,104,100,101);
  assert.equal(E.evaluateBreakout(rows).status,"NO_CLOSE_CONFIRMATION");
});
test("fundamental missing inputs never pass",()=>{
  const r=E.evaluateFundamentals({});
  assert.equal(r.eligible,false);
  assert.ok(r.missing_inputs.length>0);
});
test("MTF estimate accounts for funding and charges",()=>{
  const r=E.calculateMtf({quantity:10,entryPrice:100,exitPrice:110,ownCapital:500,fundingRatePct:12,holdingDays:30,otherCharges:20});
  assert.equal(r.valid,true);
  assert.equal(r.borrowed_amount,500);
  assert.ok(r.estimated_net_pnl<80);
});
test("MTF rejects invalid inputs",()=>{
  assert.equal(E.calculateMtf({quantity:0,entryPrice:100,exitPrice:110,ownCapital:0,fundingRatePct:0,holdingDays:1,otherCharges:0}).valid,false);
});
test("positional scanner requires mandatory weekly and daily trend",()=>{
  const r=E.evaluatePositional({dailyCandles:[],weeklyCandles:[],atr14:2});
  assert.equal(r.eligible,false);
  assert.equal(r.mandatory_trend_pass,false);
});
test("swing scanner cannot pass without real completed candle data",()=>{
  const r=E.evaluateSwing({timeframes:{},dailyCandles:[]});
  assert.equal(r.eligible,false);
  assert.ok(r.missing_inputs.length>0);
});

const fs = require("node:fs");
const path = require("node:path");
test("app inline JavaScript parses without syntax errors",()=>{
  const html=fs.readFileSync(path.join(__dirname,"..","index.html"),"utf8");
  const scripts=[...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)].map(m=>m[1]).filter(x=>x.trim());
  assert.ok(scripts.length>0,"expected inline app script");
  for(const source of scripts)assert.doesNotThrow(()=>new Function(source));
});

test("6/6 scanner passes only when all trend, opening, latest and volume rules pass",()=>{
  const trend=[candle("1",100,101,98,99,500000),candle("2",99,103,99,102,500000),candle("3",102,104,101,103,500000)];
  const daily=Array.from({length:20},(_,i)=>candle(String(i),100+i,102+i,99+i,101+i,500000));
  const result=E.evaluateSixOfSix({
    timeframes:{monthly:trend,weekly:trend,daily:trend,hourly:trend},
    opening15m:[candle("09:15",100,102,99,101),candle("09:30",101,103,100,102),candle("09:45",102,104,101,103)],
    latest15m:[candle("10:00",103,105,102,104)],
    dailyCandles:daily,previousSessionClose:99,sessionRvol:1.6,latest15mRvol:0.9,dayMovePct:5
  });
  assert.equal(result.score,6);
  assert.equal(result.eligible,true);
});
test("fundamental scanner can pass only with all eleven verified inputs",()=>{
  const result=E.evaluateFundamentals({
    sales_growth_3y:20,profit_growth_3y:20,eps_growth_3y:20,roce:20,roe:20,
    debt_to_equity:0.2,operating_margin:15,free_cash_flow_3y:[1,2,3],
    promoter_holding:50,pledge:0,pe:20,industry_pe:25
  });
  assert.equal(result.passed,11);
  assert.equal(result.eligible,true);
});


test("bank fundamental metric parser reads numeric values and labelled MCapital rows",()=>{
  const html=fs.readFileSync(path.join(__dirname,"..","index.html"),"utf8");
  const start=html.indexOf("function bankMetric(");
  const end=html.indexOf("function bankFundamentalCheck(",start);
  assert.ok(start>=0&&end>start,"bankMetric parser must exist");
  const bankMetric=new Function(html.slice(start,end)+"; return bankMetric;")();
  const rows=[
    {metric:"Net Interest Margin",value:"3.12%"},
    {metric:"Gross NPA",value:"2.45"},
    {metric:"Net NPA",value:"0.62%"},
    {metric:"Capital Adequacy Ratio",value:"14.80%"},
    {metric:"Return on Assets",value:"1.25%"},
    {metric:"Credit Growth YoY",value:"12.40%"}
  ];
  const sources=[{data:{bankingMetrics:rows}}];
  assert.equal(bankMetric(sources,["nim","netInterestMargin","netInterestMarginPct"]),3.12);
  assert.equal(bankMetric(sources,["gnpa","grossNpa","grossNpaPct"]),2.45);
  assert.equal(bankMetric(sources,["nnpa","netNpa","netNpaPct"]),0.62);
  assert.equal(bankMetric(sources,["crar","capitalAdequacyRatio"]),14.8);
  assert.equal(bankMetric(sources,["roa","returnOnAssets"]),1.25);
  assert.equal(bankMetric(sources,["creditGrowth","creditGrowthYoY"]),12.4);
});
