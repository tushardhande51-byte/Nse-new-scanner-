(function(root){
 "use strict";
 const MAX_EVENTS=50, WINDOW_MS=15*60*1000;
 function safePath(value){
  try{const u=new URL(String(value||""),root.location&&root.location.href||"https://local.invalid");return u.origin==="https://local.invalid"?u.pathname:u.origin+u.pathname;}catch(e){return "unknown";}
 }
 function createTelemetry(options){
  const now=options&&options.now||(()=>Date.now());
  const events=[];
  const writes=Object.create(null);
  function push(event){events.push(event);if(events.length>MAX_EVENTS)events.shift();}
  function recordApiFailure(url,status,error){
   push({type:"api_failure",path:safePath(url),status:Number(status)||0,message:String(error||"HTTP request failed").slice(0,240),at:now()});
  }
  function recordRuntimeError(message,source){
   push({type:"runtime_error",message:String(message||"Runtime error").slice(0,240),source:String(source||"app").slice(0,180),at:now()});
  }
  function recordStorageWrite(key){
   const k=String(key||"");if(!/^tdss_/i.test(k))return;
   writes[k]=now();
  }
  function snapshot(){
   const cutoff=now()-WINDOW_MS;
   return {
    apiFailures:events.filter(x=>x.type==="api_failure"&&x.at>=cutoff).map(x=>({...x})),
    runtimeErrors:events.filter(x=>x.type==="runtime_error"&&x.at>=cutoff).map(x=>({...x})),
    storageWrites:Object.keys(writes).map(key=>({key,at:writes[key]})).sort((a,b)=>b.at-a.at).slice(0,30)
   };
  }
  return {recordApiFailure,recordRuntimeError,recordStorageWrite,snapshot};
 }
 function attach(target){
  if(!target||target.__TDScannerTelemetry)return target&&target.__TDScannerTelemetry;
  const telemetry=createTelemetry();
  target.__TDScannerTelemetry=telemetry;
  try{
   const originalFetch=target.fetch&&target.fetch.bind(target);
   if(originalFetch)target.fetch=function(input,init){
    const url=typeof input==="string"?input:(input&&input.url)||"";
    return originalFetch(input,init).then(response=>{
     if(!response.ok)telemetry.recordApiFailure(url,response.status,"HTTP "+response.status);
     return response;
    }).catch(error=>{telemetry.recordApiFailure(url,0,error&&error.message||"Network request failed");throw error;});
   };
  }catch(e){}
  try{
   const proto=target.Storage&&target.Storage.prototype;
   if(proto&&typeof proto.setItem==="function"&&!proto.setItem.__tdTelemetryWrapped){
    const original=proto.setItem;
    const wrapped=function(key,value){const result=original.call(this,key,value);telemetry.recordStorageWrite(key);return result;};
    wrapped.__tdTelemetryWrapped=true;proto.setItem=wrapped;
   }
  }catch(e){}
  target.addEventListener&&target.addEventListener("error",e=>telemetry.recordRuntimeError(e.message,e.filename));
  target.addEventListener&&target.addEventListener("unhandledrejection",e=>telemetry.recordRuntimeError(e.reason&&e.reason.message||e.reason||"Unhandled promise rejection","promise"));
  return telemetry;
 }
 const api={createTelemetry,attach};
 if(typeof module!=="undefined"&&module.exports)module.exports=api;
 if(root&&root.document)attach(root);
})(typeof window!=="undefined"?window:globalThis);
