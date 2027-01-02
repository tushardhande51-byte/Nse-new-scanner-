(function(root){
 "use strict";
 const VERSION="1.0.0";
 const SEVERITY={critical:4,high:3,medium:2,low:1,info:0};
 function finding(code,severity,title,detail,area){
  return {code,severity,title,detail,area:area||"scanner",status:"open",autoFixAllowed:false};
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
