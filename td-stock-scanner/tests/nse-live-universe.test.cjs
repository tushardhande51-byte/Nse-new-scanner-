const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const source=fs.readFileSync(require.resolve("../nse-live-universe.js"),"utf8");
function api(){const c={Date,Set,Math,fetch:async()=>({ok:true,status:200,headers:{get:()=>"application/json"},text:async()=>JSON.stringify({source:"test",stocks:[{symbol:"SBIN"},{symbol:"RELIANCE"},{symbol:"SBIN"}]})}),localStorage:{getItem(){return null},setItem(){}}};c.window=c;vm.runInNewContext(source,c);return c.TDNSEquityUniverse;}
test("normalizes and deduplicates NSE symbols",()=>{assert.equal(api().normalize([{symbol:"sbin"},{symbol:"NSE:TCS-EQ"},{symbol:"SBIN"}]).map(x=>x.symbol).join(","),"SBIN,TCS");});
test("live batch supports a configured cap up to 500",()=>{assert.equal(api().liveBatch(Array.from({length:650},(_,i)=>({symbol:"S"+i})),500).length,500);assert.equal(api().liveBatch(Array.from({length:650},(_,i)=>({symbol:"S"+i})),900).length,500);});
test("rotates through all NSE symbols without exceeding 100 slots",()=>{
 const apiRef=api(),all=Array.from({length:250},(_,i)=>({symbol:"S"+String(i).padStart(3,"0")}));
 const a=apiRef.selectBatch(all,100,0,[]),b=apiRef.selectBatch(all,100,a.nextCursor,[]),c=apiRef.selectBatch(all,100,b.nextCursor,[]);
 assert.equal(a.stocks.length,100);assert.equal(b.stocks.length,100);assert.equal(c.stocks.length,100);
 const seen=new Set([...a.stocks,...b.stocks,...c.stocks].map(x=>x.symbol));assert.equal(seen.size,250);
 assert.equal(a.rotationRemaining,150);
});
test("prioritizes requested symbols and respects configured 500 cap",()=>{
 const all=Array.from({length:150},(_,i)=>({symbol:"S"+i}));
 const batch=api().selectBatch(all,500,0,["S149","S148"]);
 assert.equal(batch.stocks.length,150);assert.equal(batch.stocks.slice(0,2).map(x=>x.symbol).join(","),"S148,S149");
});
test("reports remaining rotation queue",()=>{const s=api().stats(Array.from({length:650},(_,i)=>({symbol:"S"+i})),500);assert.equal(s.universe_total,650);assert.equal(s.live_batch_count,500);assert.equal(s.rotation_remaining,150);});
test("loads full universe from backend",async()=>{const r=await api().load({force:true});assert.equal(r.count,2);});

test("reports HTML deployment response instead of leaking JSON parser error",async()=>{
 const context={Date,Set,Math,fetch:async()=>({ok:false,status:404,headers:{get:()=>"text/html"},text:async()=>"<!doctype html><html><body>Not Found</body></html>"}),localStorage:{getItem(){return null},setItem(){}}};
 context.window=context;vm.runInNewContext(source,context);
 await assert.rejects(()=>context.TDNSEquityUniverse.load({force:true}),/HTML instead of JSON.*HTTP 404.*Check Vercel API deployment/);
});
