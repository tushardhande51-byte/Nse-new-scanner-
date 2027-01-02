(function(root){
 "use strict";
 const KEY="tdss_ai_repair_queue_v1",LIMIT=20;
 function clean(v,n){return String(v==null?"":v).replace(/[\r\n\t]/g," ").slice(0,n);}
 function read(storage){try{const a=JSON.parse((storage||root.localStorage).getItem(KEY)||"[]");return Array.isArray(a)?a.slice(0,LIMIT):[];}catch(e){return [];}}
 function write(rows,storage){try{(storage||root.localStorage).setItem(KEY,JSON.stringify(rows.slice(0,LIMIT)));return true;}catch(e){return false;}}
 function propose(input,storage){
  const x=input&&typeof input==="object"?input:{};
  const id=clean(x.id,80);if(!id)throw new Error("Repair proposal needs a stable ID.");
  const rows=read(storage);if(rows.some(r=>r.id===id))return rows.find(r=>r.id===id);
  const row={id,createdAt:new Date().toISOString(),title:clean(x.title,160)||"Untitled repair proposal",summary:clean(x.summary,700),category:clean(x.category,64),paths:Array.isArray(x.paths)?x.paths.slice(0,5).map(p=>clean(p,240)):[],changedLines:Math.max(0,Number(x.changedLines)||0),requiredTests:Array.isArray(x.requiredTests)?x.requiredTests.slice(0,10).map(t=>clean(t,120)):[],decision:clean(x.decision,32)||"REQUIRES_APPROVAL",state:"PENDING",approvalAt:null,executionState:"NOT_STARTED",result:"Proposal only; no source code has been changed."};
  write([row,...rows].slice(0,LIMIT),storage);return row;
 }
 function transition(id,action,storage){
  const rows=read(storage),index=rows.findIndex(r=>r.id===id);if(index<0)throw new Error("Repair proposal not found.");
  const row={...rows[index]};
  if(row.state!=="PENDING")throw new Error("Only pending proposals can be approved or rejected.");
  if(action==="approve"){row.state="APPROVED";row.approvalAt=new Date().toISOString();row.executionState="BLOCKED_NO_SECURE_EXECUTOR";row.result="Approval recorded. Execution is blocked until a server-side authenticated repair executor is configured.";}
  else if(action==="reject"){row.state="REJECTED";row.result="Rejected by user; no source code was changed.";}
  else throw new Error("Unsupported approval action.");
  rows[index]=row;write(rows,storage);return row;
 }
 function markExecution(id,status,result,storage){
  const allowed=new Set(["RUNNING","TESTING","PASSED","FAILED","ROLLED_BACK"]);
  if(!allowed.has(status))throw new Error("Invalid execution status.");
  const rows=read(storage),index=rows.findIndex(r=>r.id===id);if(index<0)throw new Error("Repair proposal not found.");
  const row={...rows[index]};
  if(row.state!=="APPROVED")throw new Error("Execution requires recorded user approval.");
  row.executionState=status;row.result=clean(result,1000);rows[index]=row;write(rows,storage);return row;
 }
 root.TDRepairQueue={key:KEY,limit:LIMIT,read,propose,approve:(id,s)=>transition(id,"approve",s),reject:(id,s)=>transition(id,"reject",s),markExecution};
})(typeof window!=="undefined"?window:globalThis);
