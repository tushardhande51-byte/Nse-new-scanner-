(function(root){
 "use strict";
 const KEYS={
  week52:"tdss_52week_results_v1",
  positional:"tdss_positional_fyers_v1",
  positionalCheckpoint:"tdss_positional_fyers_checkpoint_v2",
  intradayCheckpoint:"tdss_intraday_verify_checkpoint_v3",
  intradayFyers:"tdss_opening_trend_fyers_v1",
  intradayUpstox:"tdss_opening_trend_upstox_v1",
  globalAlpha:"tdss_global_alpha_results_v1",
  fundamentals:"tdss_fundamental_rows_v1"
 };
 function arr(x){return Array.isArray(x)?x:[];}
 function countIncomplete(rows){return rows.filter(x=>x&&(String(x.status||"").toUpperCase()==="INCOMPLETE"||x.complete===false||String(x.grade||"").toUpperCase()==="INCOMPLETE")).length;}
 function inspect(snapshot){
  const s=snapshot||{},out=[];
  function add(name,status,detail,counts){out.push({name,status,detail,...(counts||{})});}
  const w=s.week52;
  if(w&&Array.isArray(w.diagnostics)){
   const rows=w.diagnostics,scanned=Number(w.scanned)||0,total=Number(w.total)||500,inc=countIncomplete(rows);
   const running=w.in_progress===true||w.completed===false;
   add("52-Week High",running?"incomplete":(w.error?"error":(scanned<total?"incomplete":"ok")),
    "Provider "+String(w.provider||"unknown")+" · "+scanned+"/"+total+" scanned · "+inc+" incomplete rows",
    {expectedCount:total,completedCount:scanned,dataComplete:inc===0,missingData:inc?inc+" of "+rows.length+" diagnostics are incomplete":undefined});
  }else add("52-Week High","unknown","No valid 52W diagnostics snapshot found.");
  const p=s.positional;
  const pc=s.positionalCheckpoint;
  if(p&&Array.isArray(p.rows)){
   const rows=p.rows,inc=countIncomplete(rows),total=Number(p.total)||Number(p.scanned)||rows.length,done=Number(p.scanned)||rows.length;
   add("Positional",p.completed===false||done<total?"incomplete":(p.error?"error":"ok"),
    done+"/"+total+" rows · "+inc+" incomplete · provider "+String(p.provider||"unknown"),
    {expectedCount:total,completedCount:done,dataComplete:inc===0,missingData:inc?inc+" incomplete rows":undefined});
  }else if(pc&&Array.isArray(pc.rows)){
   const done=pc.rows.filter(Boolean).length,total=pc.rows.length;
   add("Positional","incomplete","Resume checkpoint · "+done+"/"+total+" rows saved · "+String(pc.universe_key||"universe unknown"),
    {expectedCount:total,completedCount:done});
  }else add("Positional","unknown","No Positional result or resume checkpoint found.");
  const ic=s.intradayCheckpoint;
  const ir=s.intradayUpstox||s.intradayFyers;
  if(ic&&Array.isArray(ic.rows)){
   const done=ic.rows.filter(Boolean).length,total=ic.rows.length;
   add("Intraday","incomplete","Verification checkpoint · "+done+"/"+total+" symbols · session "+String(ic.session_date||"unknown"),
    {expectedCount:total,completedCount:done});
  }else if(ir&&Array.isArray(ir.rows)){
   const rows=ir.rows,inc=countIncomplete(rows);
   add("Intraday",ir.error?"error":"ok","Provider "+String(ir.provider||"unknown")+" · "+rows.length+" results · "+inc+" incomplete",
    {expectedCount:rows.length,completedCount:rows.length,dataComplete:inc===0,missingData:inc?inc+" incomplete rows":undefined});
  }else add("Intraday","unknown","No current Intraday result or verification checkpoint found.");
  const ga=s.globalAlpha;
  if(ga&&Array.isArray(ga.rows)){
   const total=Number(ga.total)||ga.rows.length,done=Number(ga.scanned)||ga.rows.length,inc=countIncomplete(ga.rows);
   add("Global Alpha",ga.error?"error":(ga.completed===false||done<total?"incomplete":"ok"),
    done+"/"+total+" scanned · "+ga.rows.length+" rows · "+inc+" incomplete · source "+String(ga.strategy||"not specified"),
    {expectedCount:total,completedCount:done,dataComplete:inc===0,missingData:inc?inc+" incomplete rows":undefined});
  }else add("Global Alpha","unknown","No Global Alpha result snapshot found.");
  const fr=arr(s.fundamentals);
  if(fr.length){
   const inc=countIncomplete(fr);
   add("Fundamental",inc?"incomplete":"ok",fr.length+" saved rows · "+inc+" explicitly incomplete",
    {expectedCount:fr.length,completedCount:fr.length,dataComplete:inc===0,missingData:inc?inc+" incomplete rows":undefined});
  }else add("Fundamental","unknown","No saved Fundamental rows found.");
  return out;
 }
 const api={keys:KEYS,inspect};
 if(typeof module!=="undefined"&&module.exports)module.exports=api;
 root.TDScannerDeepAudit=api;
})(typeof window!=="undefined"?window:globalThis);
