const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const source=fs.readFileSync(require.resolve("../nse-live-universe.js"),"utf8");
function api(){const c={Date,Set,Math,fetch:async()=>({ok:true,json:async()=>({source:"test",stocks:[{symbol:"SBIN"},{symbol:"RELIANCE"},{symbol:"SBIN"}]})}),localStorage:{getItem(){return null},setItem(){}}};c.window=c;vm.runInNewContext(source,c);return c.TDNSEquityUniverse;}
test("normalizes and deduplicates NSE symbols",()=>{assert.deepEqual(api().normalize([{symbol:"sbin"},{symbol:"NSE:TCS-EQ"},{symbol:"SBIN"}]).map(x=>x.symbol),["SBIN","TCS"]);});
test("Standard live batch never exceeds 100",()=>{assert.equal(api().liveBatch(Array.from({length:150},(_,i)=>({symbol:"S"+i})),500).length,100);});
test("reports remaining rotation queue",()=>{assert.deepEqual(api().stats(Array.from({length:150},(_,i)=>({symbol:"S"+i})),100),{universe_total:150,standard_live_limit:100,live_batch_count:100,rotation_remaining:50});});
test("loads full universe from backend",async()=>{const r=await api().load({force:true});assert.equal(r.count,2);});
