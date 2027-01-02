const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const source=fs.readFileSync(require("node:path").join(__dirname,"..","repair-queue.js"),"utf8");
function create(){const data=new Map();const storage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v)};const window={localStorage:storage};vm.runInNewContext(source,{window,String,Date,Array,Set,Number,Error});return {api:window.TDRepairQueue,storage};}
test("proposal is staged without modifying source and is idempotent",()=>{const {api}=create();const p=api.propose({id:"p1",title:"Fix null guard",category:"null_guard",paths:["a.js"],requiredTests:["node --test"],decision:"AUTO_ELIGIBLE"});assert.equal(p.state,"PENDING");assert.match(p.result,/no source code/);assert.equal(api.propose({id:"p1",title:"duplicate"}).title,"Fix null guard");});
test("approval is recorded but execution remains blocked without secure executor",()=>{const {api}=create();api.propose({id:"p2"});const p=api.approve("p2");assert.equal(p.state,"APPROVED");assert.equal(p.executionState,"BLOCKED_NO_SECURE_EXECUTOR");assert.match(p.result,/server-side authenticated/);});
test("rejected proposal cannot be executed",()=>{const {api}=create();api.propose({id:"p3"});api.reject("p3");assert.throws(()=>api.markExecution("p3","RUNNING","go"),/approval/);});
test("approved proposal accepts only controlled execution states",()=>{const {api}=create();api.propose({id:"p4"});api.approve("p4");assert.throws(()=>api.markExecution("p4","DEPLOYED","x"),/Invalid execution status/);assert.equal(api.markExecution("p4","FAILED","Test failed").executionState,"FAILED");});
test("queue retains at most 20 proposals",()=>{const {api}=create();for(let i=0;i<24;i++)api.propose({id:"p"+i});assert.equal(api.read().length,20);});
