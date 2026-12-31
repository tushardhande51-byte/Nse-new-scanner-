const test=require("node:test");
const assert=require("node:assert/strict");

const session="a".repeat(64);
const store=new Map([["tdss_upstox_app_session_v1",session]]);
global.window={
  document:{readyState:"loading",addEventListener:()=>{}},
  location:{hostname:"localhost",protocol:"http:"},
  localStorage:{
    getItem:key=>store.has(key)?store.get(key):null,
    setItem:(key,value)=>store.set(key,String(value))
  },
  fetch:async url=>{
    assert.match(String(url),/action=quotes/);
    return {ok:true,status:200,json:async()=>({
      status:"success",
      data:{
        "NSE_EQ:COFORGE":{
          last_price:8123.45,
          instrument_token:"NSE_EQ|INE591G01025",
          cp:8000
        },
        "NSE_EQ:EICHERMOT":{
          last_price:6240.5,
          instrument_token:"NSE_EQ|INE066A01021",
          cp:6200
        }
      }
    })};
  }
};
require("../upstox-data.js");

// Floating-point percentage checks use tolerance to avoid binary representation noise.
test("Upstox V3 quote data joins exchange:symbol keys using instrument_token",async()=>{
  const result=await global.window.TDUpstoxData.quotes([
    "NSE_EQ|INE591G01025",
    "NSE_EQ|INE066A01021",
    "NSE_EQ|INE999Z01099"
  ]);
  assert.equal(result.data["NSE_EQ|INE591G01025"].lp,8123.45);
  assert.ok(Math.abs(result.data["NSE_EQ|INE591G01025"].chp-1.543125)<1e-10);
  assert.equal(result.data["NSE_EQ|INE066A01021"].ltp,6240.5);
  assert.equal(result.data["NSE_EQ|INE999Z01099"].lp,null);
});
