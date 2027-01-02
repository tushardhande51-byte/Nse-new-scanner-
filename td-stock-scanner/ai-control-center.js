(function(root){
 "use strict";
 const $=id=>document.getElementById(id);
 const KEY_MAP=[
  {name:"52-Week High",keys:["tdss_52week_results_v1","tdss_52week_scan_state_v1"]},
  {name:"Positional",keys:["tdss_positional_fyers_v1","tdss_positional_fyers_checkpoint_v2"]},
  {name:"Intraday",keys:["tdss_intraday_verify_checkpoint_v3","tdss_opening_trend_upstox_v1","tdss_opening_trend_fyers_v1"]},
  {name:"Global Alpha",keys:["tdss_global_alpha_results_v1"]},
  {name:"Fundamental",keys:["tdss_fundamental_rows_v1"]}
 ];
 let runtimeErrors=[];
 root.addEventListener("error",e=>{runtimeErrors.push({message:e.message||"JavaScript runtime error",source:e.filename||"app"});if(runtimeErrors.length>30)runtimeErrors.shift();});
 function read(key){try{const raw=root.localStorage.getItem(key);return raw?JSON.parse(raw):null;}catch(e){return null;}}
 function collect(){
  const telemetry=root.__TDScannerTelemetry&&root.__TDScannerTelemetry.snapshot?root.__TDScannerTelemetry.snapshot():{apiFailures:[],runtimeErrors:[],storageWrites:[]};
  const scanners=[];
  KEY_MAP.forEach(def=>{
   let key=null,data=null;
   for(const candidate of def.keys){const v=read(candidate);if(v!==null){key=candidate;data=v;break;}}
   if(data===null){scanners.push({name:def.name,status:"unknown",detail:"No saved scan snapshot found. Run this screener to report its health."});return;}
   const rows=Array.isArray(data)?data:(Array.isArray(data.rows)?data.rows:(Array.isArray(data.stocks)?data.stocks:(Array.isArray(data.diagnostics)?data.diagnostics:null)));
   const expected=Number(data.total||data.expected||data.scanned_count||data.shortlist_count||data.scanned||(key==="tdss_intraday_verify_checkpoint_v3"&&rows?rows.length:0));
   const completed=Number(data.completedCount||data.scanned||data.completed||(key==="tdss_intraday_verify_checkpoint_v3"&&rows?rows.filter(Boolean).length:0));
   const state=String(data.status||"").toLowerCase();
   const isIncomplete=data.in_progress===true||data.completed===false||["incomplete","running","pending"].includes(state);
   const status=isIncomplete?"incomplete":(data.error||data.errorMessage?"error":"ok");
   const incompleteRows=rows?rows.filter(x=>x&&(x.status==="INCOMPLETE"||x.complete===false||x.grade==="INCOMPLETE")).length:0;
   const activity=telemetry.storageWrites.find(x=>x.key===key);
   const activityText=activity?" · saved "+Math.max(0,Math.round((Date.now()-activity.at)/1000))+"s ago":"";
   scanners.push({name:def.name,status,detail:"Snapshot: "+key+(incompleteRows?" · "+incompleteRows+" incomplete rows":"")+activityText,expectedCount:expected||undefined,completedCount:expected?completed:undefined,dataComplete:incompleteRows>0?false:undefined,missingData:incompleteRows?incompleteRows+" rows lack required data":undefined,lastSuccessAt:data.updated_at||data.updatedAt||data.completed_at||undefined});
  });
  const apiChecks=[];
  const failuresByPath={};
  telemetry.apiFailures.forEach(f=>{const key=f.path||"unknown";failuresByPath[key]=(failuresByPath[key]||0)+1;});
  Object.keys(failuresByPath).forEach(path=>apiChecks.push({name:"API "+path,ok:false,detail:failuresByPath[path]+" failed request(s) in the last 15 minutes"}));
  const capturedRuntime=telemetry.runtimeErrors.map(e=>({message:e.message,source:e.source}));
  return {scanners,apiChecks,runtimeErrors:runtimeErrors.concat(capturedRuntime).slice(-50)};
 }
 function escapeHtml(value){return String(value==null?"":value).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
 function render(report){
  const summary=$("tdAiAuditSummary"),list=$("tdAiAuditFindings"),stamp=$("tdAiAuditStamp");
  if(!summary||!list)return;
  const s=report.summary||{};
  summary.innerHTML='<div class="td-ai-metric"><b>'+s.total+'</b><small>FINDINGS</small></div><div class="td-ai-metric"><b>'+s.high+'</b><small>HIGH</small></div><div class="td-ai-metric"><b>'+s.medium+'</b><small>MEDIUM</small></div><div class="td-ai-metric"><b>'+s.low+'</b><small>LOW</small></div>';
  if(!report.findings.length){list.innerHTML='<div class="td-ai-empty">No issues detected in the available snapshots. This is not a guarantee that every scanner is error-free.</div>';}
  else list.innerHTML=report.findings.map(f=>'<article class="td-ai-finding"><div><b>'+escapeHtml(f.title)+'</b><span class="td-ai-severity '+escapeHtml(f.severity)+'">'+escapeHtml(f.severity.toUpperCase())+'</span></div><p>'+escapeHtml(f.detail)+'</p><small>'+escapeHtml(f.area)+' · '+escapeHtml(f.code)+'</small></article>').join("");
  if(stamp)stamp.textContent="Last audit: "+new Date(report.generatedAt).toLocaleString("en-IN")+" · Read-only diagnostics";
 }
 function run(){
  const button=$("tdAiRunAudit");if(button){button.disabled=true;button.textContent="Auditing…";}
  try{
   if(!root.TDScannerAudit||typeof root.TDScannerAudit.auditSnapshot!=="function")throw new Error("Audit engine did not load.");
   const report=root.TDScannerAudit.auditSnapshot(collect());
   render(report);
   try{root.localStorage.setItem("tdss_ai_audit_report_v1",JSON.stringify(report));}catch(e){}
  }catch(e){const list=$("tdAiAuditFindings");if(list)list.textContent="Audit could not run: "+(e.message||String(e));}
  finally{if(button){button.disabled=false;button.textContent="↻ Run Audit";}}
 }
 function open(){
  $("tdAiControlCenter")?.classList.remove("hidden");
  $("dashboard")?.classList.add("hidden");
  $("tdIpoWorkspace")?.classList.add("hidden");
  $("module")?.classList.add("hidden");
  document.querySelectorAll("nav [data-page]").forEach(x=>x.classList.remove("active"));
  history.pushState({tdPage:"ai-control"},"","#ai-control");
  run();
 }
 function close(){
  $("tdAiControlCenter")?.classList.add("hidden");
  $("dashboard")?.classList.remove("hidden");
  document.querySelector('nav [data-page="dashboard"]')?.classList.add("active");
  history.pushState({tdPage:"dashboard"},"",location.pathname+location.search);
 }
 function init(){
  $("tdOpenAiControl")?.addEventListener("click",open);
  $("tdAiControlBack")?.addEventListener("click",close);
  $("tdAiRunAudit")?.addEventListener("click",run);
  const saved=read("tdss_ai_audit_report_v1");if(saved&&saved.findings)render(saved);
 }
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();
 root.TDAIControlCenter={runAudit:run,collectSnapshot:collect};
})(window);
