const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const source=fs.readFileSync(require("node:path").join(__dirname,"..","scanner-audit-history.js"),"utf8");
function history(){
 const store=new Map();
 const localStorage={getItem:k=>store.has(k)?store.get(k):null,setItem:(k,v)=>store.set(k,v)};
 const window={localStorage};
 vm.runInNewContext(source,{window,Date,Number,String,Array,Set});
 return {api:window.TDScannerAuditHistory,store};
}
function report(at,codes){
 const findings=codes.map(code=>({code,area:"test",detail:"PRIVATE RAW DETAIL",evidence:"DO NOT STORE"}));
 return {generatedAt:at,summary:{total:codes.length,high:codes.length,medium:0,low:0,critical:0},findings};
}
test("history stores only compact audit summaries and never raw evidence",()=>{
 const {api,store}=history();
 const rows=api.record(report("2027-01-01T00:00:00.000Z",["A","B"]));
 assert.equal(rows.length,1);
 const raw=store.get(api.key);
 assert.ok(!raw.includes("PRIVATE RAW DETAIL"));
 assert.ok(!raw.includes("DO NOT STORE"));
 assert.deepEqual(Array.from(rows[0].codes),["A","B"]);
});
test("comparison reports new, resolved and persistent issue codes",()=>{
 const {api}=history();
 const rows=[api.safeReport(report("2027-01-02T00:00:00.000Z",["A","C"])),api.safeReport(report("2027-01-01T00:00:00.000Z",["A","B"]))];
 const result=api.compare(rows);
 assert.equal(result.available,true);
 assert.deepEqual(Array.from(result.newIssues),["C"]);
 assert.deepEqual(Array.from(result.resolvedIssues),["B"]);
 assert.deepEqual(Array.from(result.persistentIssues),["A"]);
 assert.equal(result.findingDelta,0);
});
test("history is capped at 20 reports",()=>{
 const {api}=history();
 let rows=[];
 for(let i=0;i<25;i++)rows=api.record(report("2027-01-"+String(i+1).padStart(2,"0")+"T00:00:00.000Z",[]));
 assert.equal(rows.length,20);
});
test("one audit does not invent a comparison",()=>{
 const {api}=history();
 const result=api.compare([api.safeReport(report("2027-01-01T00:00:00.000Z",["A"]))]);
 assert.equal(result.available,false);
});
