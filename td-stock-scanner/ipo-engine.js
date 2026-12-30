/* TD IPO Intelligence — verified IPO list and detail adapter.
 * Uses the authenticated Upstox IPO API through the secure server proxy.
 * No tokens leave the server; missing fields remain unavailable. */
(function(root){
 "use strict";
 const $=id=>root.document.getElementById(id);
 const API=(root.location&&/^https?:$/.test(root.location.protocol)&&root.location.hostname!=="localhost")?root.location.origin:"https://td-stock-scanner.vercel.app";
 const SESSION_KEY="tdss_upstox_app_session_v1";
 let category="ALL",status="ALL",rows=[],busy=false,lastFetched=null;
 const fmtDate=v=>{if(!v)return "Not announced";const d=new Date(v+"T00:00:00");return Number.isNaN(d.getTime())?v:d.toLocaleDateString("en-IN",{day:"2-digit",month:"short",year:"numeric"});};
 const money=v=>Number.isFinite(Number(v))&&Number(v)>0?"₹"+Number(v).toLocaleString("en-IN"):"Not announced";
 const esc=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
 function setMessage(title,body,action){
  const host=$("tdIpoList");if(!host)return;
  host.className="td-ipo-empty";
  host.innerHTML='<div class="td-ipo-empty-icon">◈</div><h3>'+esc(title)+'</h3><p>'+esc(body)+'</p>'+(action||"");
 }
 async function request(params){
  const session=String(root.localStorage.getItem(SESSION_KEY)||"");
  if(!/^[a-f0-9]{64}$/.test(session))throw new Error("Connect your Upstox account to load verified IPO data.");
  const url=API+"/api/upstox/ipo?"+new URLSearchParams(params).toString();
  const response=await root.fetch(url,{headers:{"X-TD-Upstox-Session":session},cache:"no-store"});
  const data=await response.json().catch(()=>({}));
  if(!response.ok||!data.ok)throw new Error(data.error||"IPO data request failed.");
  return data;
 }
 function filtered(){
  const q=String($("tdIpoSearch")?.value||"").trim().toLowerCase();
  return rows.filter(x=>(category==="ALL"||(category==="SME"?x.issue_type==="sme":x.issue_type==="regular"))&&(status==="ALL"||String(x.status||"").toLowerCase()===status)&&(!q||String(x.name||"").toLowerCase().includes(q)||String(x.symbol||"").toLowerCase().includes(q)));
 }
 function paint(){
  const list=filtered(),host=$("tdIpoList");if(!host)return;
  host.className="td-ipo-list";
  if(!list.length){setMessage("No IPOs in this filter","Upstox has not returned IPO records for this category/status at the moment.");return;}
  host.innerHTML=list.map(x=>{
   const kind=x.issue_type==="sme"?"SME":"MAINBOARD",band=Number(x.minimum_price)>0?(money(x.minimum_price)+(Number(x.maximum_price)>Number(x.minimum_price)?" – "+money(x.maximum_price):"")):"Price band pending";
   const sub=Number(x.total_subscription)>0?Number(x.total_subscription).toFixed(2)+"× subscribed":"Subscription not published";
   return '<button type="button" class="td-ipo-row" data-ipo-id="'+esc(x.id)+'"><span class="td-ipo-row-top"><b>'+esc(x.name||x.symbol||"IPO")+'</b><i>'+kind+'</i></span><span class="td-ipo-row-meta">'+esc(x.industry||"Industry not published")+' · '+esc(String(x.status||"").toUpperCase())+'</span><span class="td-ipo-row-grid"><span><small>PRICE BAND</small><b>'+esc(band)+'</b></span><span><small>ISSUE SIZE</small><b>'+(Number(x.issue_size)>0?"₹"+Number(x.issue_size).toLocaleString("en-IN")+" Cr":"Not published")+'</b></span><span><small>SUBSCRIPTION</small><b>'+esc(sub)+'</b></span></span><span class="td-ipo-row-dates">Open: '+esc(fmtDate(x.bidding_start_date))+' · Close: '+esc(fmtDate(x.bidding_end_date))+' <strong>VIEW DETAILS ↗</strong></span></button>';
  }).join("");
  host.querySelectorAll("[data-ipo-id]").forEach(b=>b.addEventListener("click",()=>detail(b.dataset.ipoId)));
 }
 function updateStats(){
  const all=rows.filter(x=>category==="ALL"||(category==="SME"?x.issue_type==="sme":x.issue_type==="regular"));
  const count=k=>all.filter(x=>String(x.status||"").toLowerCase()===k).length;
  const upcoming=count("upcoming"),openCount=count("open"),listed=count("listed"),closed=count("closed"),total=all.length;
  if($("tdIpoUpcoming"))$("tdIpoUpcoming").textContent=upcoming;
  if($("tdIpoOpen"))$("tdIpoOpen").textContent=openCount;
  if($("tdIpoListed"))$("tdIpoListed").textContent=listed;
  const put=(id,value)=>{const node=$(id);if(node)node.textContent=value;};
  put("tdIpoTotal",total);put("tdIpoLegendUpcoming",upcoming);put("tdIpoLegendOpen",openCount);put("tdIpoLegendListed",listed);put("tdIpoLegendClosed",closed);
  const pct=n=>total?Math.max(0,n/total*100):0;
  const a=pct(upcoming),b=pct(openCount),c=pct(listed),d=pct(closed);
  const donut=$("tdIpoDonut");
  if(donut)donut.style.background=total
    ? "conic-gradient(#55d6d0 0% "+a+"%,#e8bd70 "+a+"% "+(a+b)+"%,#7896e8 "+(a+b)+"% "+(a+b+c)+"%,#42546a "+(a+b+c)+"% 100%)"
    : "conic-gradient(#42546a 0% 100%)";
  const mainboard=rows.filter(x=>x.issue_type!=="sme").length,sme=rows.filter(x=>x.issue_type==="sme").length,catTotal=mainboard+sme;
  put("tdIpoMainboardCount",mainboard);put("tdIpoSmeCount",sme);
  const mainBar=$("tdIpoMainboardBar"),smeBar=$("tdIpoSmeBar");
  if(mainBar)mainBar.style.width=(catTotal?mainboard/catTotal*100:0)+"%";
  if(smeBar)smeBar.style.width=(catTotal?sme/catTotal*100:0)+"%";
  root.document.querySelectorAll("[data-ipo-status]").forEach(b=>b.classList.toggle("is-active",b.dataset.ipoStatus===status));
 }
 async function load(){
  if(busy)return;busy=true;const refresh=$("tdIpoRefresh");if(refresh){refresh.disabled=true;refresh.textContent="Refreshing…";}
  setMessage("Loading verified IPO data","Fetching current, upcoming, closed and listed Mainboard + SME issues from Upstox.");
  try{
   const states=["upcoming","open","closed","listed"],result=await Promise.all(states.map(s=>request({status:s,page_number:"1",records:"30"})));
   const map=new Map();result.forEach(r=>(Array.isArray(r.data)?r.data:[]).forEach(x=>{if(x&&x.id)map.set(x.id,x);}));
   rows=Array.from(map.values());lastFetched=new Date().toISOString();
   const stamp=$("tdIpoDataStamp");if(stamp)stamp.textContent="Source: Upstox IPO API · Updated "+new Date(lastFetched).toLocaleString("en-IN");
   updateStats();paint();
   if(!rows.length)setMessage("No IPO records returned","The connected source returned an empty IPO list. Try refreshing later.");
  }catch(e){
   const connected=/^[a-f0-9]{64}$/.test(root.localStorage.getItem(SESSION_KEY)||"");
   setMessage(connected?"IPO feed unavailable":"Connect Upstox to load IPO data",e.message||"Could not load IPO records.",connected?'<button type="button" id="tdIpoRetry" class="td-ipo-connect-btn">RETRY</button>':'<button type="button" id="tdIpoConnect" class="td-ipo-connect-btn">CONNECT UPSTOX</button>');
   $("tdIpoRetry")?.addEventListener("click",load);
   $("tdIpoConnect")?.addEventListener("click",()=>{root.document.getElementById("tdBrokerPicker")?.classList.remove("hidden");root.document.getElementById("tdIpoWorkspace")?.classList.add("hidden");});
  }finally{busy=false;if(refresh){refresh.disabled=false;refresh.textContent="↻ Refresh";}}
 }
 async function detail(id){
  const host=$("tdIpoList");if(!host)return;
  setMessage("Loading IPO details","Fetching the current issue details and available prospectus links.");
  try{
   const r=await request({id}),x=r.data||{},t=x.timeline||{},reg=x.registrar_info||{};
   const band=Number(x.minimum_price)>0?(money(x.minimum_price)+(Number(x.maximum_price)>Number(x.minimum_price)?" – "+money(x.maximum_price):"")):"Not announced";
   const subscription=Number(x.total_subscription)>0?Number(x.total_subscription).toFixed(2)+"×":"Not published";
   const issueSize=Number(x.issue_size)>0?"₹"+Number(x.issue_size).toLocaleString("en-IN")+" Cr":"Not published";
   const status=String(x.status||"Details").toUpperCase();
   const metrics=[["PRICE BAND",band,"◈"],["ISSUE SIZE",issueSize,"▣"],["SUBSCRIPTION",subscription,"↗"],["LOT SIZE",x.lot_size||"Not published","▦"]];
   const timeline=[["Bidding opens",fmtDate(x.bidding_start_date)],["Bidding closes",fmtDate(x.bidding_end_date)],["Allotment",fmtDate(t.allotment_date)],["Listing",fmtDate(t.listing_date)]];
   const detailFields=[["Minimum quantity",x.minimum_quantity],["Listing exchange",x.listing_exchange],["Registrar",reg.name],["Listing price",money(x.listing_price)]];
   host.className="td-ipo-detail td-ipo-detail-premium";
   host.innerHTML='<div class="td-ipo-detail-nav"><button id="tdIpoDetailBack" type="button">← All IPOs</button><span class="td-ipo-detail-live">UPSTOX VERIFIED FEED</span></div>'+
    '<section class="td-ipo-detail-hero"><div class="td-ipo-detail-hero-top"><span class="td-ipo-detail-kind">'+(x.issue_type==="sme"?"SME IPO":"MAINBOARD IPO")+'</span><span class="td-ipo-detail-status">'+esc(status)+'</span></div><h2>'+esc(x.name||"IPO details")+'</h2><p>'+esc(x.symbol||"")+(x.symbol&&x.industry?" · ":"")+esc(x.industry||"Industry not published")+'</p><div class="td-ipo-detail-price"><small>IPO PRICE BAND</small><strong>'+esc(band)+'</strong><span>Per equity share</span></div></section>'+
    '<div class="td-ipo-detail-metrics">'+metrics.map(([k,v,ic])=>'<article class="td-ipo-detail-metric"><span>'+ic+'</span><small>'+esc(k)+'</small><b>'+esc(v)+'</b></article>').join("")+'</div>'+
    '<section class="td-ipo-detail-section"><div class="td-ipo-section-heading"><div><small>ISSUE SCHEDULE</small><h3>Important dates</h3></div><span>IPO TIMELINE</span></div><div class="td-ipo-timeline">'+timeline.map(([k,v],i)=>'<div class="td-ipo-timeline-item"><i>'+String(i+1).padStart(2,"0")+'</i><div><small>'+esc(k)+'</small><b>'+esc(v)+'</b></div></div>').join("")+'</div></section>'+
    '<section class="td-ipo-detail-section"><div class="td-ipo-section-heading"><div><small>APPLICATION DETAILS</small><h3>Issue information</h3></div></div><div class="td-ipo-detail-info">'+detailFields.map(([k,v])=>'<div><small>'+esc(k)+'</small><b>'+esc(v===null||v===undefined||v===""?"Not published":v)+'</b></div>').join("")+'</div></section>'+
    '<section class="td-ipo-detail-section td-ipo-research-note"><span>ⓘ</span><div><b>Research data availability</b><p>GMP, financial ratios, category-wise subscription, allotment probability and listing-gain estimates are not supplied by this feed. TD will show these only when a reliable source and calculation are available.</p></div></section>'+
    '<div class="td-ipo-docs">'+(x.rhp_url?'<a href="'+esc(x.rhp_url)+'" target="_blank" rel="noopener">Open RHP Prospectus ↗</a>':"<span>RHP prospectus not published</span>")+(x.drhp_url?' · <a href="'+esc(x.drhp_url)+'" target="_blank" rel="noopener">Open DRHP ↗</a>':"")+'</div>'+
    '<p class="td-ipo-source">Source: Upstox IPO API · Updated '+esc(new Date(r.fetched_at||Date.now()).toLocaleString("en-IN"))+'</p>';
   $("tdIpoDetailBack")?.addEventListener("click",paint);
  }catch(e){setMessage("Could not load details",e.message||"Please retry.",'<button type="button" id="tdIpoRetry" class="td-ipo-connect-btn">RETRY</button>');$("tdIpoRetry")?.addEventListener("click",()=>detail(id));}
 }
 function open(){
  $("tdIpoWorkspace")?.classList.remove("hidden");$("dashboard")?.classList.add("hidden");$("module")?.classList.add("hidden");
  root.document.querySelectorAll("nav [data-page]").forEach(x=>x.classList.toggle("active",x.dataset.page==="dashboard"));
  if(!lastFetched||Date.now()-new Date(lastFetched).getTime()>5*60*1000)load();else{updateStats();paint();}
  $("tdIpoWorkspace")?.scrollIntoView({block:"start"});
 }
 function init(){
  $("tdOpenIpo")?.addEventListener("click",open);
  $("tdIpoBack")?.addEventListener("click",()=>{ $("tdIpoWorkspace")?.classList.add("hidden");$("dashboard")?.classList.remove("hidden");});
  root.document.querySelectorAll("[data-ipo-category]").forEach(b=>b.addEventListener("click",()=>{category=b.dataset.ipoCategory;root.document.querySelectorAll("[data-ipo-category]").forEach(x=>x.classList.toggle("active",x===b));updateStats();paint();}));
  const applyStatus=next=>{status=String(next||"ALL").toLowerCase();if(status==="all")status="ALL";const select=$("tdIpoStatus");if(select)select.value=status;root.document.querySelectorAll("[data-ipo-status]").forEach(x=>x.classList.toggle("is-active",x.dataset.ipoStatus===status));paint();};
  root.document.querySelectorAll("[data-ipo-status]").forEach(b=>b.addEventListener("click",()=>applyStatus(b.dataset.ipoStatus)));
  const allStatus=$("tdIpoStatus");if(allStatus)allStatus.addEventListener("change",e=>applyStatus(e.target.value));
  $("tdIpoSearch")?.addEventListener("input",paint);
  $("tdIpoRefresh")?.addEventListener("click",load);
  root.addEventListener("td-upstox-connected",()=>{if(!$("tdIpoWorkspace")?.classList.contains("hidden"))load();});
 }
 if(root.document.readyState==="loading")root.document.addEventListener("DOMContentLoaded",init,{once:true});else init();
 root.TDIPO=Object.freeze({load,open,detail});
})(window);
