const test=require("node:test");
const assert=require("node:assert/strict");

const store=new Map([["tdss_upstox_app_session_v1","a".repeat(64)]]);
global.window={
  document:{readyState:"loading",addEventListener:()=>{}},
  location:{hostname:"localhost",protocol:"http:"},
  localStorage:{
    getItem:key=>store.has(key)?store.get(key):null,
    setItem:(key,value)=>store.set(key,String(value))
  },
  fetch:async()=>{
    return {ok:true,status:200,json:async()=>({
      ok:true,provider:"UPSTOX",count:1,indexCount:0,
      instruments:[{symbol:"COFORGE",instrument_key:"NSE_EQ|INE591G01025",isin:"INE591G01025"}],
      indexes:[]
    })};
  }
};
require("../upstox-data.js");

test("NIFTY50 resolves to canonical NSE_INDEX key when master has no index rows",async()=>{
  const key=await global.window.TDUpstoxData.indexInstrumentKeyFor("NIFTY50");
  assert.equal(key,"NSE_INDEX|Nifty 50");
});

test("NIFTY index aliases resolve even when instrument master omits index rows",async()=>{
  const key=await global.window.TDUpstoxData.indexInstrumentKeyFor("NIFTYBANK");
  assert.equal(key,"NSE_INDEX|Nifty Bank");
});

test("sector indexes use Upstox canonical instrument names",async()=>{
  const cases={
    NIFTYFINANCIALSERVICES:"NSE_INDEX|Nifty Fin Service",
    NIFTYCONSUMPTION:"NSE_INDEX|Nifty Consumption",
    NIFTYINFRASTRUCTURE:"NSE_INDEX|Nifty Infra",
    NIFTYCOMMODITIES:"NSE_INDEX|Nifty Commodities",
    NIFTYINDIAMANUFACTURING:"NSE_INDEX|NIFTY INDIA MFG",
    NIFTYSERVICES:"NSE_INDEX|Nifty Serv Sector"
  };
  for(const [name,key] of Object.entries(cases))assert.equal(await global.window.TDUpstoxData.indexInstrumentKeyFor(name),key);
});
