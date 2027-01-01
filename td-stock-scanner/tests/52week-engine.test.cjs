const test=require("node:test");
const assert=require("node:assert/strict");
require("../52week-engine.js");
const E=globalThis.TD52WeekEngine;
const today="2026-12-30";
function snapshot(overrides={}){
 const diagnostics=Array.from({length:500},(_,i)=>({symbol:"S"+i,status:i%10===0?"INCOMPLETE":"NOT_QUALIFIED"}));
 return {provider:"UPSTOX",scan_schema_version:2,in_progress:false,scanned:500,rows:[],diagnostics,updated_at:"2026-12-30T12:00:00.000Z",...overrides};
}
test("completed 500-stock scan is reusable on the same IST day",()=>{
 assert.equal(E.isCompletedScanSnapshot(snapshot(),today),true);
});
test("partial or legacy scan is not treated as completed",()=>{
 assert.equal(E.isCompletedScanSnapshot(snapshot({in_progress:true}),today),false);
 assert.equal(E.isCompletedScanSnapshot(snapshot({scanned:499}),today),false);
 assert.equal(E.isCompletedScanSnapshot(snapshot({diagnostics:[]}),today),false);
 assert.equal(E.isCompletedScanSnapshot(snapshot({scan_schema_version:1}),today),false);
});
test("completed scan from a previous IST day remains reusable until manual rescan",()=>{
 assert.equal(E.isCompletedScanSnapshot(snapshot({updated_at:"2026-12-29T18:00:00.000Z"}),today),true);
});
test("a different provider cannot reuse the Upstox 52W snapshot",()=>{
 assert.equal(E.isCompletedScanSnapshot(snapshot({provider:"FYERS"}),today),false);
});

function validCandles(count=253){
 return Array.from({length:count},(_,i)=>({date:"2026-01-"+String((i%28)+1).padStart(2,"0"),open:100+i*.1,high:102+i*.1,low:99+i*.1,close:101+i*.1,volume:10000,completed:true}));
}
test("52W scanner treats null or empty OHLCV as missing data, not numeric zero",()=>{
 const rows=validCandles();
 rows[10]={...rows[10],volume:null};
 assert.equal(E.analyze(rows).status,"INCOMPLETE");
 const empty=validCandles();
 empty[10]={...empty[10],close:""};
 assert.equal(E.analyze(empty).status,"INCOMPLETE");
});
test("52W scanner rejects malformed OHLC candles",()=>{
 const rows=validCandles();
 rows[10]={...rows[10],high:90};
 assert.equal(E.analyze(rows).status,"INCOMPLETE");
});
