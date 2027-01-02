const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const source=fs.readFileSync(require("node:path").join(__dirname,"..","scanner-audit.js"),"utf8");
function audit(){const window={};vm.runInNewContext(source,{window,Date,Number,String,Array,Math});return window.TDScannerAudit;}
test("audit reports failed scanners and API checks with severity",()=>{
 const result=audit().auditSnapshot({scanners:[{name:"Positional",status:"failed",detail:"checkpoint error"}],apiChecks:[{name:"Upstox",ok:false}]});
 assert.equal(result.summary.total,2);
 assert.equal(result.summary.high,2);
 assert.equal(result.findings[0].code,"SCANNER_FAILED");
});
test("audit detects incomplete counts and missing data without proposing auto-fixes",()=>{
 const result=audit().auditSnapshot({scanners:[{name:"52W",status:"running",expectedCount:500,completedCount:101,dataComplete:false}]});
 assert.equal(result.summary.medium,2);
 assert.ok(result.findings.every(x=>x.autoFixAllowed===false));
});
test("audit flags stale scan results and captures runtime errors",()=>{
 const old=new Date(Date.now()-48*60*60*1000).toISOString();
 const result=audit().auditSnapshot({scanners:[{name:"Intraday",status:"ready",lastSuccessAt:old}],runtimeErrors:[{message:"Cannot read property x"}]});
 assert.equal(result.summary.high,1);
 assert.equal(result.summary.low,1);
});
test("audit returns a safe informational finding when no scanner telemetry exists",()=>{
 const result=audit().auditSnapshot({});
 assert.equal(result.findings[0].code,"SCANNERS_NOT_REPORTED");
 assert.equal(result.findings[0].autoFixAllowed,false);
});

test("diagnosis includes evidence, likely cause and approval-gated next step",()=>{ const item=audit().auditSnapshot({scanners:[{name:"Positional",status:"failed",detail:"checkpoint write failed"}]}).findings[0]; assert.equal(item.evidence,"checkpoint write failed"); assert.match(item.likelyCause,/Runtime exception/); assert.match(item.suggestedAction,/checkpoint/); assert.equal(item.autoFixAllowed,false); assert.equal(item.requiresApproval,true); });
test("unknown scanner telemetry is not described as a confirmed failure",()=>{ const item=audit().auditSnapshot({}).findings[0]; assert.match(item.likelyCause,/does not mean scanner failure/); });
