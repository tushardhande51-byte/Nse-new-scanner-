"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {createTelemetry}=require("../scanner-telemetry.js");
test("records API failures without exposing query strings",()=>{
 let now=1000000;
 const t=createTelemetry({now:()=>now});
 t.recordApiFailure("https://api.example.com/v2/scan?access_token=secret",503,"HTTP 503");
 const s=t.snapshot();
 assert.equal(s.apiFailures.length,1);
 assert.equal(s.apiFailures[0].path,"https://api.example.com/v2/scan");
 assert.equal(s.apiFailures[0].status,503);
 assert.equal(JSON.stringify(s).includes("secret"),false);
});
test("keeps runtime errors and ignores non-TD storage keys",()=>{
 let now=2000000;
 const t=createTelemetry({now:()=>now});
 t.recordRuntimeError("TypeError: bad","app.js");
 t.recordStorageWrite("ordinary-key");
 t.recordStorageWrite("tdss_52week_results_v1");
 const s=t.snapshot();
 assert.equal(s.runtimeErrors.length,1);
 assert.deepEqual(s.storageWrites.map(x=>x.key),["tdss_52week_results_v1"]);
});
test("expires events outside the monitoring window and bounds the event ring",()=>{
 let now=3000000;
 const t=createTelemetry({now:()=>now});
 t.recordApiFailure("/api/old",500,"old");
 now+=16*60*1000;
 assert.equal(t.snapshot().apiFailures.length,0);
 for(let i=0;i<70;i++)t.recordRuntimeError("e"+i,"test");
 assert.equal(t.snapshot().runtimeErrors.length,50);
});
