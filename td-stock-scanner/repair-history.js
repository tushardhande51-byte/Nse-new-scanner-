(function(root){
 "use strict";
 const KEY="tdss_ai_repair_history_v1",LIMIT=50;
 function text(value,max){return String(value==null?"":value).replace(/[\r\n\t]/g," ").slice(0,max);}
 function safeEntry(entry){
  const x=entry&&typeof entry==="object"?entry:{};
  const files=Array.isArray(x.files)?x.files.slice(0,10).map(f=>text(f,240)).filter(Boolean):[];
  const tests=Array.isArray(x.tests)?x.tests.slice(0,20).map(t=>({name:text(t&&t.name,120),status:text(t&&t.status,24)})): [];
  return {
   id:text(x.id,80)||("repair-"+Date.now()),
   at:text(x.at,40)||new Date().toISOString(),
   type:text(x.type,32)||"action",
   title:text(x.title,160)||"Untitled AI action",
   reason:text(x.reason,500),
   decision:text(x.decision,32)||"RECORDED",
   status:text(x.status,32)||"RECORDED",
   files,tests,
   branch:text(x.branch,120),
   commit:text(x.commit,64),
   build:text(x.build,32),
   report:text(x.report,800)
  };
 }
 function read(storage){
  try{const rows=JSON.parse(storage.getItem(KEY)||"[]");return Array.isArray(rows)?rows.slice(0,LIMIT):[];}catch(e){return [];}
 }
 function record(entry,storage){
  const target=storage||root.localStorage,row=safeEntry(entry),rows=read(target);
  if(rows.some(x=>x.id===row.id))return rows;
  rows.unshift(row);const bounded=rows.slice(0,LIMIT);
  try{target.setItem(KEY,JSON.stringify(bounded));}catch(e){}
  return bounded;
 }
 function clear(storage){try{(storage||root.localStorage).removeItem(KEY);return true;}catch(e){return false;}}
 root.TDRepairHistory={key:KEY,limit:LIMIT,safeEntry,read,record,clear};
})(typeof window!=="undefined"?window:globalThis);
