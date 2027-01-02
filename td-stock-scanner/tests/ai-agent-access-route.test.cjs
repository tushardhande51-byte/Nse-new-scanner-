"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const handler=require("../../api/ai-agent/access");

function response(){
 const headers={};let code=200;let body=null;let ended=false;
 return {
  headers,get statusCode(){return code;},get body(){return body;},get ended(){return ended;},
  setHeader(k,v){headers[k]=v;},getHeader(k){return headers[k];},
  status(v){code=v;return this;},json(v){body=v;return this;},end(){ended=true;return this;}
 };
}

test("owner access route loads its server-side authorization module",()=>{
 assert.equal(typeof handler,"function");
});

test("mobile Capacitor preflight is accepted without authenticating",async()=>{
 const res=response();
 await handler({method:"OPTIONS",headers:{origin:"capacitor://localhost"}},res);
 assert.equal(res.statusCode,204);
 assert.equal(res.ended,true);
 assert.equal(res.getHeader("Access-Control-Allow-Origin"),"capacitor://localhost");
 assert.match(res.getHeader("Access-Control-Allow-Headers"),/Authorization/);
});

test("production web origin is allowed and cache is disabled",async()=>{
 const res=response();
 await handler({method:"OPTIONS",headers:{origin:"https://td-stock-scanner.vercel.app"}},res);
 assert.equal(res.statusCode,204);
 assert.equal(res.getHeader("Access-Control-Allow-Origin"),"https://td-stock-scanner.vercel.app");
 assert.equal(res.getHeader("Cache-Control"),"no-store, max-age=0");
});

test("unknown browser origins are rejected during preflight",async()=>{
 const res=response();
 await handler({method:"OPTIONS",headers:{origin:"https://attacker.example"}},res);
 assert.equal(res.statusCode,403);
 assert.equal(res.body.error,"ORIGIN_NOT_ALLOWED");
 assert.equal(res.getHeader("Access-Control-Allow-Origin"),undefined);
});

test("access route rejects methods other than GET and OPTIONS",async()=>{
 const res=response();
 await handler({method:"POST",headers:{}},res);
 assert.equal(res.statusCode,405);
 assert.equal(res.body.error,"METHOD_NOT_ALLOWED");
});
