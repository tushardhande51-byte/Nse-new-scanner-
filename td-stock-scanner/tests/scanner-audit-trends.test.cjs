const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const source=fs.readFileSync(require("node:path").join(__dirname,"..","scanner-audit-trends.js"),"utf8");
function api(){const window={};vm.runInNewContext(source,{window,Array,Number,String,Object});return window.TDScannerAuditTrends;}
test("trend analysis counts distinct issue codes once per audit",()=>{
 const result=api().analyze([{total:3,codes:["A","A","B"],areas:["52W","Positional"]},{total:2,codes:["A","C"],areas:["52W"]}]);
 assert.equal(result.auditCount,2);
 assert.deepEqual(Array.from(result.issueFrequency,x=>[x.name,x.count]),[["A",2],["B",1],["C",1]]);
 assert.deepEqual(Array.from(result.recurringIssues,x=>x.name),["A"]);
 assert.equal(result.findingDelta,1);
});
test("trend analysis ranks scanner areas and handles a single report",()=>{
 const result=api().analyze([{total:1,codes:["X"],areas:["Intraday","Intraday","52W"]}]);
 assert.deepEqual(Array.from(result.areaFrequency,x=>[x.name,x.count]),[["52W",1],["Intraday",1]]);
 assert.equal(result.findingDelta,null);
});
test("empty history returns unavailable without inventing trends",()=>{
 const result=api().analyze([]);
 assert.equal(result.available,false);
 assert.equal(result.findingDelta,null);
 assert.deepEqual(Array.from(result.issueFrequency),[]);
});
