"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const {inspect}=require("../scanner-deep-audit.js");
test("52W audit uses real scanned total and incomplete diagnostics",()=>{
 const rows=[{symbol:"AAA",status:"OK"},{symbol:"BBB",status:"INCOMPLETE"}];
 const x=inspect({week52:{provider:"UPSTOX",scanned:2,total:500,completed:false,diagnostics:rows}})[0];
 assert.equal(x.status,"incomplete");assert.equal(x.expectedCount,500);assert.equal(x.completedCount,2);assert.match(x.detail,/1 incomplete/);
});
test("Positional resume checkpoint is not misreported as a completed scan",()=>{
 const x=inspect({positionalCheckpoint:{universe_key:"UPSTOX:AAA,BBB",rows:[{symbol:"AAA"},null]}})[1];
 assert.equal(x.status,"incomplete");assert.equal(x.completedCount,1);assert.equal(x.expectedCount,2);
});
test("Intraday and Global Alpha report saved progress accurately",()=>{
 const result=inspect({intradayCheckpoint:{session_date:"2027-01-02",rows:[{symbol:"AAA"},null,null]},globalAlpha:{scanned:4,total:10,completed:false,rows:[{symbol:"AAA"}]}});
 assert.equal(result[2].completedCount,1);assert.equal(result[2].expectedCount,3);
 assert.equal(result[3].completedCount,4);assert.equal(result[3].expectedCount,10);
});
test("missing snapshots are unknown, not falsely failed",()=>{
 const result=inspect({});
 assert.ok(result.every(x=>x.status==="unknown"));
});
test("Fundamental incomplete count only uses explicit incomplete markers",()=>{
 const x=inspect({fundamentals:[{symbol:"AAA"},{symbol:"BBB",status:"INCOMPLETE"}]})[4];
 assert.equal(x.status,"incomplete");assert.equal(x.completedCount,2);
});
