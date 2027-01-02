(function(root){
 "use strict";
 const VERSION="1.0.0";
 const SEVERITY={critical:4,high:3,medium:2,low:1,info:0};
 function finding(code,severity,title,detail,area){
  const guidance={"SCANNER_FAILED":["Runtime exception, API failure, ya saved scan error ho sakta hai.","Exact error/log dekhein; checkpoint aur provider response verify karein."],"SCANNER_INCOMPLETE":["Scan abhi chal raha ho sakta hai, app background mein ruk gaya ho, ya checkpoint resume nahi hua.","Saved checkpoint, last progress aur background-task ownership verify karein."],"SCANNER_STATUS_UNKNOWN":["Required local snapshot missing, expired, ya unsupported format mein ho sakta hai.","Scanner ko run karke confirm karein ki result/checkpoint local storage mein save hua."],"SCAN_COUNT_MISMATCH":["Universe rotation, interrupted scan, ya incomplete checkpoint possible hai.","Expected universe aur checkpoint rows compare karein; resume ke baad counts audit karein."],"DATA_INCOMPLETE":["Broker/API ne partial data diya ho sakta hai ya symbol-level fields missing ho sakte hain.","Missing fields source-wise trace karein; missing data ko zero/positive grade se replace na karein."],"STALE_SCAN_RESULT":["Scanner recently run nahi hua ya latest result persist nahi hua.","Fresh scan chalayein aur timestamp update verify karein."],"API_CHECK_FAILED":["Network, authentication/session expiry, rate limit, ya provider outage ho sakta hai.","Sanitized endpoint path, HTTP status aur broker session check karein; secrets expose na karein."],"RUNTIME_ERROR":["UI event, scanner callback, ya async task mein uncaught exception ho sakta hai.","Error source se failing function isolate karein; fix ko regression test ke saath validate karein."],"SCANNERS_NOT_REPORTED":["Audit data collection/module unavailable ho sakta hai; iska matlab scanner failure nahi hai.","Scanners run hone ke baad audit dobara karein."]}; const g=guidance[code]||["Cause is not established from available telemetry.","Review evidence and reproduce before changing code."]; return {code,severity,title,detail,evidence:detail,likelyCause:g[0],suggestedAction:g[1],area:area||"scanner",status:"open",autoFixAllowed:false,requiresApproval:true};
 }
 function auditSnapshot(snapshot){
  const s=snapshot&&typeof snapshot==="object"?snapshot:{};
  const findings=[];
  const scanners=Array.isArray(s.scanners)?s.scanners:[];
  if(!scanners.length) findings.push(finding("SCANNERS_NOT_REPORTED","high","Scanner status unavailable","No scanner health snapshot was supplied; this is not proof that scanners are broken.","system"));
  scanners.forEach(item=>{
   const name=String(item&&item.name||"Unknown scanner");
   const status=String(item&&item.status||"unknown").toLowerCase();
   if(["error","failed","crashed"].includes(status)) findings.push(finding("SCANNER_FAILED","high",name+" reported an error",String(item.detail||"Scanner status is "+status),name));
   else if(["incomplete","partial","stalled"].includes(status)) findings.push(finding("SCANNER_INCOMPLETE","medium",name+" has incomplete progress",String(item.detail||"Scanner status is "+status),name));
   else if(status==="unknown") findings.push(finding("SCANNER_STATUS_UNKNOWN","low",name+" status is unknown","No reliable status was reported.",name));
   const expected=Number(item.expectedCount),completed=Number(item.completedCount);
   if(Number.isFinite(expected)&&expected>0&&Number.isFinite(completed)&&completed<expected){
    findings.push(finding("SCAN_COUNT_MISMATCH","medium",name+" has unfinished symbols",completed+" of "+expected+" symbols completed.",name));
   }
   if(item.dataComplete===false) findings.push(finding("DATA_INCOMPLETE","medium",name+" data is incomplete",String(item.missingData||"One or more required data fields are missing."),name));
   if(item.lastSuccessAt){
    const age=Date.now()-Date.parse(item.lastSuccessAt);
    if(Number.isFinite(age)&&age>24*60*60*1000) findings.push(finding("STALE_SCAN_RESULT","low",name+" result is older than 24 hours","Last successful scan: "+item.lastSuccessAt,name));
   }
  });
  (Array.isArray(s.apiChecks)?s.apiChecks:[]).forEach(api=>{
   if(api&&api.ok===false) findings.push(finding("API_CHECK_FAILED","high",String(api.name||"API")+" check failed",String(api.detail||"API health check returned a failure."),"api"));
  });
  (Array.isArray(s.runtimeErrors)?s.runtimeErrors:[]).slice(0,50).forEach((err,index)=>{
   findings.push(finding("RUNTIME_ERROR","high","Runtime error detected",String(err&&err.message||err||"Unknown runtime error"),String(err&&err.source||"runtime-"+(index+1))));
  });
  findings.sort((a,b)=>(SEVERITY[b.severity]||0)-(SEVERITY[a.severity]||0));
  return {version:VERSION,generatedAt:new Date().toISOString(),summary:{total:findings.length,critical:findings.filter(x=>x.severity==="critical").length,high:findings.filter(x=>x.severity==="high").length,medium:findings.filter(x=>x.severity==="medium").length,low:findings.filter(x=>x.severity==="low").length},findings};
 }
 root.TDScannerAudit={version:VERSION,auditSnapshot};
})(typeof window!=="undefined"?window:globalThis);
