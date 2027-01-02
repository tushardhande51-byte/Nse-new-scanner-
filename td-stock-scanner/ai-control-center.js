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
  const stored={
   week52:read("tdss_52week_results_v1"),
   positional:read("tdss_positional_fyers_v1"),
   positionalCheckpoint:read("tdss_positional_fyers_checkpoint_v2"),
   intradayCheckpoint:read("tdss_intraday_verify_checkpoint_v3"),
   intradayFyers:read("tdss_opening_trend_fyers_v1")||read("tdss_opening_trend_v1"),
   intradayUpstox:read("tdss_opening_trend_upstox_v1"),
   globalAlpha:read("tdss_global_alpha_results_v1"),
   fundamentals:read("tdss_fundamental_rows_v1")
  };
  const scanners=root.TDScannerDeepAudit&&typeof root.TDScannerDeepAudit.inspect==="function"
   ?root.TDScannerDeepAudit.inspect(stored)
   :KEY_MAP.map(def=>({name:def.name,status:"unknown",detail:"Deep audit module unavailable; no health conclusion."}));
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
  else list.innerHTML=report.findings.map(f=>'<article class="td-ai-finding"><div><b>'+escapeHtml(f.title)+'</b><span class="td-ai-severity '+escapeHtml(f.severity)+'">'+escapeHtml(f.severity.toUpperCase())+'</span></div><p>'+escapeHtml(f.detail)+'</p><small>'+escapeHtml(f.area)+' · '+escapeHtml(f.code)+'</small><p><b>Evidence:</b> '+escapeHtml(f.evidence||f.detail)+'</p><p><b>Likely cause:</b> '+escapeHtml(f.likelyCause||"Not established from available data.")+'</p><p><b>Suggested next step:</b> '+escapeHtml(f.suggestedAction||"Review evidence and reproduce before changing code.")+'</p><small>Read-only recommendation · approval required for code or strategy changes</small></article>').join("");
  if(stamp)stamp.textContent="Last audit: "+new Date(report.generatedAt).toLocaleString("en-IN")+" · Read-only diagnostics";
 }
 function renderHistory(rows){
  const panel=$("tdAiAuditHistory");if(!panel)return;
  const api=root.TDScannerAuditHistory;
  if(!Array.isArray(rows)||!rows.length){panel.innerHTML='<div class="td-ai-empty">Audit history will appear after the next audit.</div>';return;}
  const trends=root.TDScannerAuditTrends&&root.TDScannerAuditTrends.analyze?root.TDScannerAuditTrends.analyze(rows):null;
  const trendPanel=$("tdAiAuditTrends");
  if(trendPanel){
   if(!trends||!trends.available)trendPanel.innerHTML='<div class="td-ai-empty">Trend analysis will appear after the first audit.</div>';
   else{
    const top=items=>items.length?items.slice(0,5).map(x=>escapeHtml(x.name)+" ("+x.count+"/"+trends.auditCount+")").join(" · "):"None";
    const delta=trends.findingDelta;
    trendPanel.innerHTML='<article class="td-ai-finding"><b>Across '+trends.auditCount+' saved audits</b><p>Finding count change (newest vs oldest): '+(delta===null?"Need 2 audits":(delta>0?"+":"")+delta)+'</p><p><b>Recurring issue codes:</b> '+top(trends.recurringIssues)+'</p><p><b>Most frequent issues:</b> '+top(trends.issueFrequency)+'</p><p><b>Areas appearing most:</b> '+top(trends.areaFrequency)+'</p></article>';
   }
  }
  const comparison=api&&api.compare?api.compare(rows):{available:false};
  let html="";
  if(comparison.available){
   const list=items=>items&&items.length?items.map(escapeHtml).join(", "):"None";
   const delta=comparison.findingDelta;
   html+='<article class="td-ai-finding"><b>Since previous audit</b><p>Finding count: '+(delta>0?"+":"")+delta+'</p><p><b>New:</b> '+list(comparison.newIssues)+'</p><p><b>Resolved:</b> '+list(comparison.resolvedIssues)+'</p><p><b>Still present:</b> '+list(comparison.persistentIssues)+'</p></article>';
  }else{html+='<div class="td-ai-empty">'+escapeHtml(comparison.message||"Run one more audit to compare results.")+'</div>';}
  html+='<div class="td-ai-history-list">';
  rows.slice(0,10).forEach((row,index)=>{
   const date=new Date(row.generatedAt);const when=Number.isNaN(date.getTime())?"Unknown date":date.toLocaleString("en-IN");
   html+='<article class="td-ai-finding"><div><b>'+(index===0?"Latest audit":"Previous audit")+'</b><span class="td-ai-severity">'+Number(row.total||0)+' FINDINGS</span></div><p>'+escapeHtml(when)+'</p><small>High '+Number(row.high||0)+' · Medium '+Number(row.medium||0)+' · Low '+Number(row.low||0)+'</small><p><b>Issue codes:</b> '+escapeHtml((row.codes||[]).join(", ")||"None")+'</p></article>';
  });
  html+='</div><small>Showing up to 10 of '+rows.length+' saved reports. Retention limit: 20.</small>';
  panel.innerHTML=html;
 }
 function run(){
  const button=$("tdAiRunAudit");if(button){button.disabled=true;button.textContent="Auditing…";}
  try{
   if(!root.TDScannerAudit||typeof root.TDScannerAudit.auditSnapshot!=="function")throw new Error("Audit engine did not load.");
   const report=root.TDScannerAudit.auditSnapshot(collect());
   render(report);
   try{root.localStorage.setItem("tdss_ai_audit_report_v1",JSON.stringify(report));}catch(e){}
   if(root.TDScannerAuditHistory){const rows=root.TDScannerAuditHistory.record(report);renderHistory(rows);}
  }catch(e){const list=$("tdAiAuditFindings");if(list)list.textContent="Audit could not run: "+(e.message||String(e));}
  finally{if(button){button.disabled=false;button.textContent="↻ Run Audit";}}
 }
 function open(){
  const workspace=$("tdAiControlCenter"),dashboard=$("dashboard");
  if(!workspace||!dashboard){console.error("TD AI Control Center: required workspace/dashboard element missing");return;}
  workspace.classList.remove("hidden");workspace.style.display="block";workspace.setAttribute("aria-hidden","false");
  dashboard.classList.add("hidden");
  $("tdIpoWorkspace")?.classList.add("hidden");
  $("module")?.classList.add("hidden");
  document.querySelectorAll("nav [data-page]").forEach(x=>x.classList.remove("active"));
  root.__TD_AI_CONTROL_OPEN__=true;
  try{if(location.hash!=="#ai-control")history.pushState({tdPage:"ai-control"},"","#ai-control");}catch(error){console.warn("AI Control Center history update unavailable",error);}
  run();
  workspace.scrollIntoView?.({behavior:"instant",block:"start"});
 }
 function close(){
  const workspace=$("tdAiControlCenter");if(workspace){workspace.classList.add("hidden");workspace.style.display="";workspace.setAttribute("aria-hidden","true");}
  $("dashboard")?.classList.remove("hidden");root.__TD_AI_CONTROL_OPEN__=false;
  document.querySelector('nav [data-page="dashboard"]')?.classList.add("active");
  try{history.pushState({tdPage:"dashboard"},"",location.pathname+location.search);}catch(error){console.warn("AI Control Center history reset unavailable",error);}
 }
 function init(){
  // Capture the tap before parent/dashboard navigation handlers can consume it (Android WebView-safe).
  document.addEventListener("click",event=>{const trigger=event.target&&event.target.closest?event.target.closest("#tdOpenAiControl"):null;if(!trigger)return;event.preventDefault();event.stopPropagation();open();},true);
  $("tdOpenAiControl")?.addEventListener("click",event=>{event.preventDefault();open();});
  $("tdAiControlBack")?.addEventListener("click",event=>{event.preventDefault();close();});
  $("tdAiRunAudit")?.addEventListener("click",run);
  const saved=read("tdss_ai_audit_report_v1");if(saved&&saved.findings)render(saved);
  if(root.TDScannerAuditHistory)renderHistory(root.TDScannerAuditHistory.read(root.localStorage));
 }
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();
 root.TDAIControlCenter={runAudit:run,collectSnapshot:collect};
})(window);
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
