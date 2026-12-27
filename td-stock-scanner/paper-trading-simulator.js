(function(root){
 "use strict";
 const KEY="tdss_paper_simulator_v1",CAPITAL=10000,MAX_POS=3,ATR_MULTIPLE=2.5,HOLD_DAYS=20,COST_BPS=30;
 const num=v=>Number.isFinite(Number(v))?Number(v):null;
 const read=()=>{try{const x=JSON.parse(root.localStorage.getItem(KEY)||"null");return x&&x.version===1?x:null;}catch(e){return null;}};
 const blank=()=>({version:1,capital:CAPITAL,cash:CAPITAL,positions:[],pending:[],closed:[],history:[],createdAt:null,lastUpdate:null,queuedDates:[]});
 const save=s=>{root.localStorage.setItem(KEY,JSON.stringify(s));return s;};
 function atr14(rows,index){const tr=[];for(let i=Math.max(1,index-13);i<=index;i++){const c=rows[i],p=rows[i-1];if(!c||!p)continue;tr.push(Math.max(Number(c.high)-Number(c.low),Math.abs(Number(c.high)-Number(p.close)),Math.abs(Number(c.low)-Number(p.close))));}return tr.length===14?tr.reduce((a,b)=>a+b,0)/14:null;}
 function select(snapshot){if(!snapshot||snapshot.strategy!=="52W_QUALIFIED_ONLY"||!Array.isArray(snapshot.rows))throw Error("Pehle Global Alpha scan complete karein.");if(!root.TDGlobalAlpha)throw Error("Global Alpha engine unavailable.");return root.TDGlobalAlpha.selectPortfolioCandidates(snapshot.rows,{maxPositions:3,maxPerSector:2}).entryCandidates.slice(0,3);}
 function queueSnapshot(snapshot){
  const picks=select(snapshot),s=read()||blank();if(!s.createdAt)s.createdAt=new Date().toISOString();
  const date=String(snapshot.updated_at||snapshot.date||"").slice(0,10);if(!date)throw Error("Global Alpha scan date missing.");
  if(s.queuedDates.includes(date))return {state:s,added:0,alreadyQueued:true};
  const existing=new Set([...s.positions,...s.pending].map(x=>x.symbol));
  let added=0;
  for(const p of picks){const symbol=String(p.symbol||"").toUpperCase();if(!symbol||existing.has(symbol))continue;
   s.pending.push({symbol,company:p.company||symbol,score:num(p.score),sector:p.sectorIndex||p.sector||"UNKNOWN",signalDate:date,signalClose:num(p.latestPrice??p.close),atrPct:num(p.atrPct),queuedAt:new Date().toISOString()});existing.add(symbol);added++;
  }
  s.queuedDates.push(date);s.queuedDates=s.queuedDates.slice(-180);save(s);return {state:s,added,alreadyQueued:false};
 }
 function mark(s){let value=s.cash;for(const p of s.positions)value+=p.quantity*(p.lastPrice||p.entryPrice);return value;}
 function process(s,candleMap){
  const symbols=new Set([...s.pending.map(x=>x.symbol),...s.positions.map(x=>x.symbol)]),notes=[];
  for(const symbol of symbols){
   const rows=(Array.isArray(candleMap[symbol])?candleMap[symbol]:[]).filter(x=>x&&x.date&&[x.open,x.high,x.low,x.close].every(v=>num(v)!==null)).slice().sort((a,b)=>String(a.date).localeCompare(String(b.date)));
   if(rows.length<15)continue;
   let pos=s.positions.find(x=>x.symbol===symbol);
   if(!pos){
    const pending=s.pending.find(x=>x.symbol===symbol);if(!pending)continue;
    const entryIndex=rows.findIndex(x=>String(x.date)>pending.signalDate);if(entryIndex<15)continue;
    const entryBar=rows[entryIndex],atr=atr14(rows,entryIndex-1);if(!(atr>0))continue;
    if(s.positions.length>=MAX_POS)continue;
    const slots=Math.max(1,MAX_POS-s.positions.length),budget=Math.min(s.cash,mark(s)/slots),qty=Math.floor(budget/Number(entryBar.open));
    if(qty<1){pending.status="SKIPPED_LOW_CAPITAL";pending.reason="Virtual cash insufficient for one share";s.pending=s.pending.filter(x=>x!==pending);notes.push(symbol+" skipped: insufficient virtual cash");continue;}
    const entryPrice=Number(entryBar.open),entryValue=qty*entryPrice,entryCharge=entryValue*COST_BPS/20000;
    if(entryValue+entryCharge>s.cash)continue;
    pos={symbol,company:pending.company,sector:pending.sector,score:pending.score,signalDate:pending.signalDate,entryDate:String(entryBar.date),entryPrice,quantity:qty,atr14:atr,stopPrice:Math.max(0,entryPrice-ATR_MULTIPLE*atr),holdingSessions:0,lastProcessedDate:String(rows[entryIndex-1].date),lastPrice:entryPrice,entryCharge,entryValue,stopMultiple:ATR_MULTIPLE};
    s.cash-=entryValue+entryCharge;s.positions.push(pos);s.pending=s.pending.filter(x=>x!==pending);notes.push(symbol+" entered at ₹"+entryPrice.toFixed(2));
   }
   const later=rows.filter(x=>String(x.date)>String(pos.lastProcessedDate));
   for(const bar of later){
    pos.holdingSessions++;pos.lastProcessedDate=String(bar.date);pos.lastPrice=Number(bar.close);
    let exitPrice=null,reason="";
    if(Number(bar.open)<=pos.stopPrice){exitPrice=Number(bar.open);reason="GAP_BELOW_ATR_STOP";}
    else if(Number(bar.low)<=pos.stopPrice){exitPrice=pos.stopPrice;reason="ATR_STOP_HIT";}
    else if(pos.holdingSessions>=HOLD_DAYS){exitPrice=Number(bar.close);reason="20_DAY_EXIT";}
    if(exitPrice!==null){
     const gross=(exitPrice-pos.entryPrice)*pos.quantity,sellValue=exitPrice*pos.quantity,sellCharge=sellValue*COST_BPS/20000,charges=pos.entryCharge+sellCharge,net=gross-charges;
     s.cash+=sellValue-sellCharge;
     s.closed.unshift({...pos,exitDate:String(bar.date),exitPrice,exitReason:reason,grossPnl:gross,charges,netPnl:net,netReturnPct:pos.entryValue?net/pos.entryValue*100:0});
     s.positions=s.positions.filter(x=>x!==pos);notes.push(pos.symbol+" exited: "+reason);
     break;
    }
   }
  }
  s.lastUpdate=new Date().toISOString();s.equity=mark(s);s.history.push({at:s.lastUpdate,cash:s.cash,equity:s.equity,open:s.positions.length,closed:s.closed.length});s.history=s.history.slice(-180);save(s);return {state:s,notes};
 }
 function summary(){return read()||blank();}
 function reset(){return save(blank());}
 root.TDPaperSimulator=Object.freeze({queueSnapshot,process,summary,reset,constants:{capital:CAPITAL,maxPositions:MAX_POS,atrMultiple:ATR_MULTIPLE,holdingDays:HOLD_DAYS,costBps:COST_BPS}});
 function money(v){return v==null||!Number.isFinite(Number(v))?"—":"₹"+Number(v).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});}
 function render(){
  const host=root.document&&root.document.getElementById("gaPaperSimulator");if(!host)return;
  const s=summary(),equity=mark(s),pnl=equity-CAPITAL,ret=pnl/CAPITAL*100;
  const open=s.positions.map(p=>'<tr><td><b>'+p.symbol+'</b><small>'+p.company+'</small></td><td>'+money(p.entryPrice)+'</td><td>'+money(p.lastPrice)+'</td><td>'+money(p.stopPrice)+'</td><td>'+p.quantity+'</td><td>'+p.holdingSessions+'/20</td><td>'+money((p.lastPrice-p.entryPrice)*p.quantity)+'</td></tr>').join("");
  const closed=s.closed.slice(0,20).map(p=>'<tr><td>'+p.symbol+'</td><td>'+p.entryDate+'</td><td>'+p.exitDate+'</td><td>'+p.exitReason.replaceAll("_"," ")+'</td><td style="color:'+(p.netPnl>=0?"#22c55e":"#ef4444")+'">'+money(p.netPnl)+'</td></tr>').join("");
  const pending=s.pending.map(p=>'<span class="pill demo">'+p.symbol+' · waiting next session</span>').join(" ");
  host.innerHTML='<details class="ga-clean-accordion ga-paper-accordion"><summary><span class="ga-accordion-icon">▣</span><span><b>Paper Trading Simulator</b><small>₹10,000 virtual delivery account</small></span><em>'+s.positions.length+' / 3 open</em></summary><section class="panel ga-paper-shell"><div class="ga-paper-head"><div><div class="ga-desk-eyebrow"><span class="ga-desk-live-dot"></span> TD VIRTUAL EXECUTION / DELIVERY MODE</div><div class="ga-paper-title">Paper Trading Simulator</div><p class="ga-paper-sub">Global Alpha Top 3 · ₹10,000 virtual capital · No broker orders</p></div><span class="ga-paper-badge">VIRTUAL ONLY</span></div><div class="ga-paper-kpis"><div class="ga-paper-kpi"><span>VIRTUAL EQUITY</span><b>'+money(equity)+'</b></div><div class="ga-paper-kpi pnl"><span>NET P&amp;L</span><b>'+money(pnl)+' ('+ret.toFixed(2)+'%)</b></div><div class="ga-paper-kpi cash"><span>AVAILABLE CASH</span><b>'+money(s.cash)+'</b></div><div class="ga-paper-kpi open"><span>OPEN POSITIONS</span><b>'+s.positions.length+' <small>/ 3</small></b></div></div><div class="ga-paper-actions"><button type="button" class="chip active" id="gaPaperUpdate">↻ &nbsp; Update prices from Upstox candles</button><button type="button" class="chip" id="gaPaperQueue">＋ &nbsp; Queue latest Global Alpha Top 3</button><button type="button" class="chip" id="gaPaperReset">Reset virtual account</button></div><div id="gaPaperStatus">'+(s.createdAt?"Account started "+new Date(s.createdAt).toLocaleDateString():"First run: run Global Alpha scan, then queue eligible candidates.")+'</div><div class="ga-paper-pending">'+pending+'</div><div class="ga-paper-section-title"><h4>Open positions</h4><span>'+s.positions.length+' ACTIVE HOLDINGS</span></div><div class="ga-paper-table-wrap"><table class="ga-paper-table"><thead><tr><th>STOCK</th><th>ENTRY</th><th>LAST</th><th>ATR STOP</th><th>QTY</th><th>HOLD</th><th>OPEN P&amp;L</th></tr></thead><tbody>'+(open||'<tr><td colspan="7"><div class="ga-paper-empty">No open positions. Queue eligible candidates after a completed Global Alpha scan.</div></td></tr>')+'</tbody></table></div><details class="ga-paper-history"><summary>Closed trade history · '+s.closed.length+' trades</summary><div class="ga-paper-table-wrap" style="margin:0 8px 8px"><table class="ga-paper-table"><thead><tr><th>STOCK</th><th>ENTRY DATE</th><th>EXIT DATE</th><th>EXIT REASON</th><th>NET P&amp;L</th></tr></thead><tbody>'+(closed||'<tr><td colspan="5"><div class="ga-paper-empty">No closed trades yet.</div></td></tr>')+'</tbody></table></div></details><div class="ga-paper-note"><b>SIMULATION RULES</b><br>Next available completed daily candle open entry · 2.5× ATR(14) below actual entry · Stop checked before 20-session exit · Maximum 20 trading sessions · Maximum 3 concurrent holdings · Whole shares only · Estimated 30 bps round-trip charges split between entry/exit.<br><br>Daily OHLC cannot reveal intraday stop order; stop fill uses open on gap or stop price on low-touch. EOD candle refresh only, not tick-live. Data stays in this browser/device.</div></section></details>';
  const status=host.querySelector("#gaPaperStatus");
  host.querySelector("#gaPaperQueue").addEventListener("click",()=>{try{const snap=JSON.parse(root.localStorage.getItem("tdss_global_alpha_results_v1")||"null");const r=queueSnapshot(snap);if(status)status.textContent=r.added+" candidate(s) queued; entries wait for the next completed trading-session candle. "+(r.alreadyQueued?"Today's scan was already queued.":"");render();}catch(e){if(status)status.textContent=e.message;}});
  host.querySelector("#gaPaperUpdate").addEventListener("click",async e=>{const btn=e.currentTarget;btn.disabled=true;if(status)status.textContent="Upstox daily candles update ho rahe hain…";try{const snap=JSON.parse(root.localStorage.getItem("tdss_global_alpha_results_v1")||"null");if(snap&&snap.strategy==="52W_QUALIFIED_ONLY")queueSnapshot(snap);const s=summary(),symbols=[...new Set([...s.pending.map(x=>x.symbol),...s.positions.map(x=>x.symbol)])],data={};for(const symbol of symbols){let rows=typeof root.TD52ReadCandleCache==="function"?await root.TD52ReadCandleCache(symbol):[];const adapter=root.TDUpstoxData;try{if(adapter&&typeof adapter.instrumentKeyFor==="function"&&typeof adapter.history==="function"){const now=new Date(),to=now.toISOString().slice(0,10),from=new Date(now.getTime()-60*86400000).toISOString().slice(0,10),today=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(now),key=await adapter.instrumentKeyFor(symbol),response=await adapter.history(key,"D",from,to),raw=response&&response.data&&Array.isArray(response.data.candles)?response.data.candles:[],fresh=raw.map(row=>{if(!Array.isArray(row)||row.length<6)return null;const dt=new Date(row[0]);if(!Number.isFinite(dt.getTime()))return null;const date=new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Kolkata",year:"numeric",month:"2-digit",day:"2-digit"}).format(dt),[open,high,low,close,volume]=row.slice(1,6).map(Number);return date<today&&[open,high,low,close,volume].every(Number.isFinite)?{date,open,high,low,close,volume,completed:true}:null;}).filter(Boolean),byDate=new Map((Array.isArray(rows)?rows:[]).map(x=>[String(x.date),x]));fresh.forEach(x=>byDate.set(String(x.date),x));rows=Array.from(byDate.values()).sort((a,b)=>String(a.date).localeCompare(String(b.date)));}}catch(fetchError){console.warn("Paper simulator Upstox history refresh failed for "+symbol,fetchError);}data[symbol]=Array.isArray(rows)?rows:[];}const result=process(s,data);if(status)status.textContent=(result.notes.join(" • ")||"Prices checked; no new completed daily candle or eligible entry.")+" Updated "+new Date().toLocaleString();}catch(err){if(status)status.textContent="Update error: "+(err.message||String(err));}finally{btn.disabled=false;render();}});
  host.querySelector("#gaPaperReset").addEventListener("click",()=>{if(!root.confirm("Reset virtual ₹10,000 account and clear all paper trades on this device?"))return;reset();render();});
 }
 function mount(){render();const body=root.document&&root.document.getElementById("moduleBody");if(body&&!body.dataset.paperObserver){body.dataset.paperObserver="1";new MutationObserver(records=>{const host=root.document.getElementById("gaPaperSimulator");if(!host)return;const outsideHostChange=records.some(record=>!host.contains(record.target)&&record.target!==host);if(outsideHostChange)render();}).observe(body,{childList:true,subtree:true});}}
 if(root.document){root.document.addEventListener("DOMContentLoaded",mount);root.addEventListener("td:global-alpha-updated",e=>{try{queueSnapshot(e.detail);render();}catch(err){console.warn("Paper simulator could not queue Global Alpha snapshot",err);}});root.addEventListener("td:module-opened",mount);}
})(typeof window!=="undefined"?window:globalThis);
