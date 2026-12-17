const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const source=fs.readFileSync(require.resolve("../fyers-live-monitor.js"),"utf8");
function monitor(options){const c={Map,Set,Number,String,Math,Object,Date};c.window=c;vm.runInNewContext(source,c);return c.TDFyersLiveMonitor.create({staleAfterMs:5000,...(options||{})});}
test("does not call a connected socket LIVE before a real tick arrives",()=>{const m=monitor();m.setConnected(true);const s=m.snapshot(1000);assert.equal(s.status,"WAITING FOR FIRST TICK");assert.equal(s.live,false);assert.equal(s.ticksPerSecond,0);});
test("counts received ticks per rolling second and stores last prices",()=>{const m=monitor();m.setConnected(true);assert.equal(m.record({symbol:"NSE:SBIN-EQ",ltp:812.5},1000),true);assert.equal(m.record({symbol:"NSE:SBIN-EQ",ltp:812.7},1300),true);const s=m.snapshot(1400);assert.equal(s.status,"LIVE");assert.equal(s.ticksPerSecond,2);assert.equal(m.quote("SBIN").price,812.7);});
test("rejects malformed or non-price messages",()=>{const m=monitor();assert.equal(m.record({type:"cn"},1000),false);assert.equal(m.record({symbol:"SBIN",ltp:0},1000),false);assert.equal(m.record({symbol:"",ltp:100},1000),false);});
test("marks feed stale when no tick arrives within threshold",()=>{const m=monitor();m.setConnected(true);m.record({symbol:"NSE:TCS-EQ",lp:100},1000);assert.equal(m.snapshot(6001).status,"STALE");assert.equal(m.snapshot(6001).live,false);});
test("limits subscription list to 100 unique NSE symbols",()=>{const m=monitor();const symbols=Array.from({length:140},(_,i)=>"NSE:S"+i+"-EQ");const out=m.setSubscribedSymbols([...symbols,"S1"]);assert.equal(out.length,100);assert.equal(new Set(out).size,100);assert.equal(m.snapshot(1).subscribedCount,100);});
test("reconnecting and errors cannot show LIVE",()=>{const m=monitor();m.setConnected(true);m.record({symbol:"SBIN",ltp:500},1000);m.setReconnecting(true);assert.equal(m.snapshot(1100).status,"RECONNECTING");m.setError("socket closed");assert.equal(m.snapshot(1200).status,"DISCONNECTED");assert.equal(m.snapshot(1200).live,false);});

test("verified entitlement monitor can track up to 500 unique symbols",()=>{const m=monitor({maxSubscriptions:500}),symbols=Array.from({length:650},(_,i)=>"NSE:S"+i+"-EQ");const out=m.setSubscribedSymbols(symbols);assert.equal(out.length,500);assert.equal(m.snapshot(1).subscribedCount,500);assert.equal(m.MAX_SUBSCRIPTIONS,500);});
