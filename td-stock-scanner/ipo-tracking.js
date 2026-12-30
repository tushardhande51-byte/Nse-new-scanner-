(function(root){
 "use strict";
 const API=(root.location&&/^https?:$/.test(root.location.protocol)&&root.location.hostname!=="localhost")?root.location.origin:"https://td-stock-scanner.vercel.app";
 const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 const money=v=>Number.isFinite(Number(v))&&Number(v)>0?"₹"+Number(v).toLocaleString("en-IN",{maximumFractionDigits:2}):"—";
 const date=v=>{if(!v)return "—";const d=new Date(v);return Number.isNaN(d.getTime())?String(v):d.toLocaleDateString("en-IN",{day:"2-digit",month:"short",year:"numeric"});};
 const pct=v=>v===null||v===undefined||!Number.isFinite(Number(v))?"—":Number(v).toFixed(1)+"%";
 async function load(){
  const host=document.getElementById("tdIpoTrackingList");
  const stamp=document.getElementById("tdIpoTrackingStamp");
  const summary=document.getElementById("tdIpoAccuracySummary");
  if(!host)return;
  host.innerHTML='<div class="td-ipo-track-empty">Loading saved predictions and listing outcomes…</div>';
  try{
   const response=await fetch(API+"/api/ipo/records",{cache:"no-store"});
   const data=await response.json().catch(()=>({}));
   if(!response.ok||!data.ok)throw new Error(data.error||"Could not load IPO tracking.");
   const rows=Array.isArray(data.predictions)?data.predictions:[];
   const groups=Array.isArray(data.summary)?data.summary:[];
   if(summary){
    summary.innerHTML=["MAINBOARD","SME"].map(type=>{
     const s=groups.find(x=>x.ipo_type===type);
     return '<div class="td-ipo-accuracy-card"><small>'+type+'</small><b>'+(s?pct(s.accuracy_pct):"—")+'</b><span>'+(s?Number(s.correct_count||0)+" / "+Number(s.evaluated_count||0)+" accurate":"No evaluated predictions yet")+'</span></div>';
    }).join("");
   }
   if(!rows.length){
    host.innerHTML='<div class="td-ipo-track-empty"><b>No locked IPO predictions yet</b><span>TD will record a prediction before listing. Accuracy starts only after verified listing prices are added—no backdated or sample predictions.</span></div>';
   }else{
    host.innerHTML=rows.map(p=>{
     const outcome=Array.isArray(p.ipo_outcomes)?p.ipo_outcomes[0]:(p.ipo_outcomes||{});
     const label=({POSITIVE:"Positive",NEUTRAL:"Neutral",NEGATIVE:"Negative",INSUFFICIENT_DATA:"Insufficient data"})[p.outlook]||"Unrated";
     const tone=p.outlook==="POSITIVE"?"positive":p.outlook==="NEGATIVE"?"negative":"neutral";
     return '<article class="td-ipo-track-row"><div class="td-ipo-track-main"><div><b>'+esc(p.ipo_name)+'</b><small>'+esc(p.ipo_type)+' · Listing '+esc(date(p.listing_date))+'</small></div><span class="td-ipo-track-pill '+tone+'">'+label+'</span></div><div class="td-ipo-track-metrics"><span>Issue price<b>'+money(p.issue_price)+'</b></span><span>TD score<b>'+(p.score===null?"—":esc(p.score)+"/100")+'</b></span><span>Confidence<b>'+(p.confidence===null?"—":esc(p.confidence)+"%")+'</b></span><span>Listing close<b>'+money(outcome.listing_close_price)+'</b></span><span>Day 7 close<b>'+money(outcome.day7_close_price)+'</b></span><span>Day 30 close<b>'+money(outcome.day30_close_price)+'</b></span></div><small class="td-ipo-track-foot">Prediction locked '+esc(date(p.locked_at))+' · Model '+esc(p.model_version||"—")+'</small></article>';
    }).join("");
   }
   if(stamp)stamp.textContent="Database sync · "+new Date(data.fetched_at||Date.now()).toLocaleString("en-IN");
  }catch(error){
   host.innerHTML='<div class="td-ipo-track-empty"><b>Tracking data unavailable</b><span>'+esc(error.message||"Please try again.")+'</span><button type="button" id="tdIpoTrackingRetry">Retry</button></div>';
   document.getElementById("tdIpoTrackingRetry")?.addEventListener("click",load);
   if(stamp)stamp.textContent="Database connection needs attention";
  }
 }
 function init(){
  document.getElementById("tdIpoTrackingRefresh")?.addEventListener("click",load);
  const open=document.getElementById("tdOpenIpo");
  open?.addEventListener("click",()=>setTimeout(load,250));
  document.getElementById("tdIpoBack")?.addEventListener("click",()=>{});
 }
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init,{once:true});else init();
 root.TDIPOTRACKING=Object.freeze({load});
})(window);
