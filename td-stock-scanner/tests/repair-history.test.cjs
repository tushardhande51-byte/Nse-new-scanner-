const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const source=fs.readFileSync(require("node:path").join(__dirname,"..","repair-history.js"),"utf8");
function create(){const data=new Map();const localStorage={getItem:k=>data.get(k)||null,setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)};const window={localStorage};vm.runInNewContext(source,{window,String,Date,Array});return {api:window.TDRepairHistory,data};}
test("repair history stores action details and verification report",()=>{
 const {api,data}=create();const rows=api.record({id:"r1",title:"Guard null DOM element",files:["ai-control-center.js"],tests:[{name:"unit",status:"passed"}],report:"All tests passed"});
 assert.equal(rows.length,1);assert.ok(data.get(api.key).includes("All tests passed"));assert.equal(rows[0].tests[0].status,"passed");
});
test("history is capped at 50 and ignores arbitrary private fields",()=>{
 const {api}=create();let rows=[];
 for(let i=0;i<55;i++)rows=api.record({id:"r"+i,title:"Action "+i,privateToken:"must not persist"});
 assert.equal(rows.length,50);assert.equal(JSON.stringify(rows).includes("must not persist"),false);
});
test("duplicate action IDs are not recorded twice",()=>{
 const {api}=create();api.record({id:"same",title:"first"});const rows=api.record({id:"same",title:"second"});
 assert.equal(rows.length,1);assert.equal(rows[0].title,"first");
});
test("storage failures do not crash history reads or writes",()=>{
 const {api}=create();const broken={getItem(){throw Error("blocked")},setItem(){throw Error("blocked")}};
 assert.deepEqual(Array.from(api.read(broken)),[]);assert.doesNotThrow(()=>api.record({id:"x"},broken));
});
