(function(root){
 "use strict";
 const KEY="tdss_ai_audit_history_v1";
 const LIMIT=20;
 function safeReport(report){
  const findings=Array.isArray(report&&report.findings)?report.findings:[];
  const codes=Array.from(new Set(findings.map(f=>String(f&&f.code||"UNKNOWN").slice(0,64))));
  const areas=Array.from(new Set(findings.map(f=>String(f&&f.area||"unknown").slice(0,48))));
  const summary=report&&report.summary||{};
  return {generatedAt:String(report&&report.generatedAt||new Date().toISOString()),total:Number(summary.total)||findings.length,critical:Number(summary.critical)||0,high:Number(summary.high)||0,medium:Number(summary.medium)||0,low:Number(summary.low)||0,codes,areas};
 }
 function read(storage){
  try{const raw=storage.getItem(KEY);const rows=raw?JSON.parse(raw):[];return Array.isArray(rows)?rows.slice(0,LIMIT):[];}catch(e){return [];}
 }
 function record(report,storage){
  const target=storage||root.localStorage;
  const row=safeReport(report);
  const rows=read(target);
  if(rows.length&&rows[0].generatedAt===row.generatedAt)return rows;
  rows.unshift(row);
  const bounded=rows.slice(0,LIMIT);
  try{target.setItem(KEY,JSON.stringify(bounded));}catch(e){}
  return bounded;
 }
 function compare(history){
  const rows=Array.isArray(history)?history:[];
  if(rows.length<2)return {available:false,message:"Run at least two audits to compare scanner health.",newIssues:[],resolvedIssues:[],persistentIssues:[],findingDelta:0};
  const current=rows[0],previous=rows[1];
  const now=new Set(current.codes||[]),before=new Set(previous.codes||[]);
  return {available:true,newIssues:Array.from(now).filter(x=>!before.has(x)),resolvedIssues:Array.from(before).filter(x=>!now.has(x)),persistentIssues:Array.from(now).filter(x=>before.has(x)),findingDelta:(Number(current.total)||0)-(Number(previous.total)||0),currentAt:current.generatedAt,previousAt:previous.generatedAt};
 }
 root.TDScannerAuditHistory={key:KEY,limit:LIMIT,read,record,compare,safeReport};
})(typeof window!=="undefined"?window:globalThis);
