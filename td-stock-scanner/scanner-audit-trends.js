(function(root){
 "use strict";
 function analyze(history){
  const rows=Array.isArray(history)?history.slice(0,20):[];
  if(!rows.length)return {available:false,auditCount:0,issueFrequency:[],areaFrequency:[],recurringIssues:[],findingDelta:null};
  const issues={},areas={};
  rows.forEach(row=>{
   const seenCodes=new Set(Array.isArray(row.codes)?row.codes:[]);
   const seenAreas=new Set(Array.isArray(row.areas)?row.areas:[]);
   seenCodes.forEach(code=>{const key=String(code||"UNKNOWN").slice(0,64);issues[key]=(issues[key]||0)+1;});
   seenAreas.forEach(area=>{const key=String(area||"unknown").slice(0,48);areas[key]=(areas[key]||0)+1;});
  });
  const sort=map=>Object.keys(map).map(name=>({name,count:map[name]})).sort((a,b)=>b.count-a.count||a.name.localeCompare(b.name));
  const newest=Number(rows[0].total)||0,oldest=Number(rows[rows.length-1].total)||0;
  return {available:true,auditCount:rows.length,issueFrequency:sort(issues),areaFrequency:sort(areas),recurringIssues:sort(issues).filter(x=>x.count>=2),findingDelta:rows.length>1?newest-oldest:null};
 }
 root.TDScannerAuditTrends={analyze};
})(typeof window!=="undefined"?window:globalThis);
