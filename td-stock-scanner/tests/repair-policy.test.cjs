const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const source=fs.readFileSync(require("node:path").join(__dirname,"..","repair-policy.js"),"utf8");
function api(){const window={};vm.runInNewContext(source,{window,String,Number,Array,Set,RegExp});return window.TDRepairPolicy;}
test("allowlisted low-risk null guard with tests is eligible for auto repair",()=>{
 const result=api().assess({category:"null_guard",paths:["td-stock-scanner/ai-control-center.js"],changedLines:20,requiredTests:["node --test"]});
 assert.equal(result.decision,"AUTO_ELIGIBLE");assert.equal(result.requiresApproval,false);
});
test("scanner logic and broker paths always require approval",()=>{
 for(const change of [
  {category:"scanner_logic",paths:["td-stock-scanner/scanner-engine.js"],changedLines:10,requiredTests:["tests"]},
  {category:"null_guard",paths:["td-stock-scanner/api/broker.js"],changedLines:10,requiredTests:["tests"]}
 ]) assert.equal(api().assess(change).requiresApproval,true);
});
test("large or multi-file changes require approval",()=>{
 const result=api().assess({category:"ui_text_guard",paths:["a.js","b.js","c.js","d.js"],changedLines:201,requiredTests:["tests"]});
 assert.equal(result.requiresApproval,true);assert.ok(result.reasons.length>0);
});
test("missing test declaration never qualifies for auto repair",()=>{
 const result=api().assess({category:"test_only",paths:["td-stock-scanner/tests/x.test.cjs"],changedLines:2});
 assert.equal(result.autoApplyAllowed,false);
});
test("unknown change category is approval-gated",()=>{
 const result=api().assess({category:"rewrite_everything",paths:["td-stock-scanner/x.js"],changedLines:1,requiredTests:["tests"]});
 assert.equal(result.decision,"REQUIRES_APPROVAL");
});
