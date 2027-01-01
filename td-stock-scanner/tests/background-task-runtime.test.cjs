const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const source = fs.readFileSync(require("node:path").join(__dirname,"..","background-task-runtime.js"),"utf8");
function runtime(){
 const values=new Map();
 const window={localStorage:{getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,String(value))}};
 vm.runInNewContext(source,{window,Date,JSON,Object,String,Error});
 return window.TDBackgroundTasks;
}
test("background task registry persists task metadata and checkpoint",()=>{
 const tasks=runtime();
 tasks.begin("52week","UPSTOX",{universe:["ABC","XYZ"]});
 tasks.checkpoint("52week",{completed:1,lastSymbol:"ABC"});
 const saved=tasks.get("52week");
 assert.equal(saved.provider,"UPSTOX");
 assert.equal(saved.state,"running");
 assert.equal(saved.checkpoint.completed,1);
 assert.equal(saved.checkpoint.lastSymbol,"ABC");
});
test("background task registry prevents a second owner taking a live lease",()=>{
 const tasks=runtime();
 tasks.begin("positional","FYERS",{});
 assert.ok(tasks.claim("positional","foreground"));
 assert.equal(tasks.claim("positional","background"),null);
 assert.equal(tasks.heartbeat("positional","foreground"),true);
});
test("background task registry exposes pending work and records completion",()=>{
 const tasks=runtime();
 tasks.begin("intraday","UPSTOX",{});
 assert.equal(tasks.pending().length,0);
 tasks.finish("intraday","complete");
 assert.equal(tasks.get("intraday").state,"complete");
 assert.equal(tasks.pending().length,0);
});

test("background task registry evicts completed metadata when storage quota is tight",()=>{
 const values=new Map();
 const window={localStorage:{
  getItem:key=>values.get(key)||null,
  setItem(key,value){if(String(value).length>340)throw new Error("quota exceeded");values.set(key,String(value));}
 }};
 vm.runInNewContext(source,{window,Date,JSON,Object,String,Error});
 const tasks=window.TDBackgroundTasks;
 tasks.begin("old-task","UPSTOX",{notes:"x".repeat(90)});
 tasks.finish("old-task","complete");
 const next=tasks.begin("new-task","UPSTOX",{scanner:"positional"});
 assert.equal(next.state,"running");
 assert.equal(tasks.get("new-task").provider,"UPSTOX");
 assert.equal(tasks.get("old-task"),null);
});
