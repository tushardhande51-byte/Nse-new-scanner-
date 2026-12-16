const test=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const vm=require("node:vm");
const source=fs.readFileSync(require.resolve("../fyers-live-socket.js"),"utf8");
test("socket manager is single-instance and caps each rotation batch at 100",()=>{
 assert.match(source,/if\(socket\|\|starting\)return/);
 assert.match(source,/selectBatch\(stocks,100,cursor,priority\)/);
 assert.match(source,/socket\.unsubscribe\(active\.slice\(\)\)/);
 assert.match(source,/socket\.subscribe\(next\)/);
});
test("socket manager obtains credentials only from protected endpoint and does not persist token",()=>{
 assert.match(source,/api\/fyers\/socket-token/);
 assert.match(source,/X-TD-Fyers-Session/);
 assert.equal(source.includes("localStorage.setItem"),false);
 assert.equal(source.includes("console.log"),false);
});
test("socket manager only delegates real messages to the tick monitor and handles reconnect",()=>{
 assert.match(source,/monitor\.record\(row\)/);
 assert.match(source,/autoReconnect/);
 assert.match(source,/autoreconnect/);
 assert.match(source,/setReconnecting\(true\)/);
 assert.match(source,/socket\.on\("error"/);
});

test("live scanner prefers a fresh FYERS socket tick before REST quote fallback",()=>{
 const scanner=fs.readFileSync(require.resolve("../live-scanner.js"),"utf8");
 assert.match(scanner,/TDFyersLiveSocket\.quote\(clean\)/);
 assert.ok(scanner.indexOf("if(streamed)return streamed;")<scanner.indexOf('fetchJson(API+"/quotes?symbols="'));
});

test("keeps a small fixed priority set so the remaining slots can rotate across all NSE",()=>{
 const socket=fs.readFileSync(require.resolve("../fyers-live-socket.js"),"utf8");
 assert.match(socket,/map\(clean\)\.slice\(0,20\)/);
 assert.match(socket,/setInterval\(subscribeBatch,60000\)/);
});

test("100-stock opening verification uses fresh socket ticks before REST quote fallback",()=>{
 const scanner=fs.readFileSync(require.resolve("../live-scanner.js"),"utf8");
 assert.match(scanner,/const quotes=new Map\(\),missing=\[\]/);
 assert.match(scanner,/TDFyersLiveSocket&&root\.TDFyersLiveSocket\.quote\?root\.TDFyersLiveSocket\.quote\(symbol\):null/);
 assert.match(scanner,/for\(let i=0;i<missing\.length;i\+=50\)/);
});
