(function(){
"use strict";
const $=s=>document.querySelector(s);
let chart=null,series=null,activeSymbol="",activeTf="15";
function ensureModal(){
 let m=$("#tdChartModal");if(m)return m;
 m=document.createElement("div");m.id="tdChartModal";m.className="td-chart-modal hidden";
 m.innerHTML='<div class="td-chart-sheet"><div class="td-chart-head"><div><b id="tdChartSymbol">Stock Chart</b><small id="tdChartMeta">FYERS completed candles</small></div><button id="tdChartClose" aria-label="Close chart">✕</button></div><div class="td-chart-tools"><button data-chart-tf="5">5m</button><button class="active" data-chart-tf="15">15m</button><button data-chart-tf="60">1H</button><button data-chart-tf="D">Day</button><button data-chart-tf="1W">Week</button><button data-chart-tf="1M">Month</button></div><div id="tdChartCanvas"></div><div id="tdChartStatus" class="td-chart-status">Select a timeframe to load candles.</div></div>';
 document.body.appendChild(m);
 m.addEventListener("click",e=>{if(e.target===m||e.target.closest("#tdChartClose"))closeChart();const tf=e.target.closest("[data-chart-tf]");if(tf){activeTf=tf.dataset.chartTf;m.querySelectorAll("[data-chart-tf]").forEach(b=>b.classList.toggle("active",b===tf));loadChart();}});
 return m;
}
function closeChart(){const m=$("#tdChartModal");if(m)m.classList.add("hidden");if(chart){try{chart.remove();}catch(e){}chart=null;series=null;}}
function fmt(v,d=2){const n=Number(v);return Number.isFinite(n)&&n>0?n.toLocaleString("en-IN",{minimumFractionDigits:d,maximumFractionDigits:d}):"—";}
function detailValue(q,keys){for(const k of keys){const n=Number(q?.[k]);if(Number.isFinite(n)&&n>0)return n;}return null;}
function showOptionChain(symbol,host,status){
 const old=host.querySelector(".td-option-chain-panel");if(old){old.remove();return;}
 const panel=document.createElement("section");panel.className="td-option-chain-panel";panel.innerHTML='<h3>Live Option Chain • '+esc(symbol)+'</h3><p>Loading FYERS option chain…</p>';
 host.querySelector(".td-detail-scroll")?.prepend(panel);
 const token=localStorage.getItem("tdss_fyers_app_session_v1")||"";
 fetch("https://td-stock-scanner.vercel.app/api/fyers/option-chain?symbol="+encodeURIComponent("NSE:"+symbol+"-EQ")+"&strikecount=5&greeks=1",{headers:{"X-TD-Fyers-Session":token},cache:"no-store"}).then(r=>r.json().then(d=>{if(!r.ok)throw new Error(d.error||"Option chain request failed");return d;})).then(d=>{
  const data=d.data||d;if(!Array.isArray(data.optionsChain))throw new Error(d.message||"No option contracts for this stock.");
  const expiries=data.expiryData||[];const expiry=expiries[0]?.date||"Nearest expiry";
  const rows=data.optionsChain.filter(x=>x.option_type==="CE"||x.option_type==="PE");
  panel.innerHTML='<h3>Live Option Chain • '+esc(symbol)+'</h3><p>Expiry: '+esc(expiry)+' · CE / PE · FYERS snapshot</p><div class="td-option-table"><div>Strike</div><div>CE LTP</div><div>CE OI</div><div>PE LTP</div><div>PE OI</div>'+[...new Set(rows.map(x=>x.strike_price))].sort((a,b)=>a-b).map(k=>{const ce=rows.find(x=>x.strike_price===k&&x.option_type==="CE")||{},pe=rows.find(x=>x.strike_price===k&&x.option_type==="PE")||{};return '<b>'+k+'</b><span>'+fmt(ce.ltp)+'</span><span>'+fmt(ce.oi,0)+'</span><span>'+fmt(pe.ltp)+'</span><span>'+fmt(pe.oi,0)+'</span>';}).join("")+'</div><small>Prices and OI are FYERS API snapshot values, not order execution.</small>';
 }).catch(e=>{panel.innerHTML='<h3>Option Chain</h3><p>'+esc(e.message||"Unable to load option chain")+'</p>';});
}
async function popup(symbol){
 const put=(id,value)=>{const el=$("#"+id);if(el)el.textContent=value==null?"—":String(value);};
 const old=$("#tdStockPopup");if(old)old.remove();
 const key=String(symbol||"").trim().toUpperCase().replace(/^NSE:/,"").replace(/-EQ$/,"");if(!key)return;
 const p=document.createElement("section");p.id="tdStockPopup";p.className="td-stock-popup td-stock-detail-screen";
 p.innerHTML='<div class="td-detail-top"><button class="td-detail-back" aria-label="Back">‹</button><div class="td-detail-title"><b>'+esc(key)+'</b><span>NSE</span><div class="td-detail-quote"><strong id="tdDetailLtp">—</strong><span id="tdDetailChange">Loading quote…</span></div></div></div>'+
 '<div class="td-detail-scroll"><div class="td-detail-order-actions"><button data-detail-action="BUY">BUY</button><button data-detail-action="SELL">SELL</button></div>'+
 '<div class="td-detail-shortcuts"><button data-detail-chart>▥　View chart</button><button data-detail-action="Option chain">☷　Option chain</button></div>'+
 '<div class="td-detail-tools"><button data-detail-action="Set alert">♧　Set alert</button><button data-detail-action="Add notes">▤　Add notes</button></div>'+
 '<div class="td-depth-head"><span>Bid</span><span>Orders</span><span>Qty</span><span>Offer</span><span>Orders</span><span>Qty</span></div><div class="td-depth-grid" id="tdDetailDepth">'+Array.from({length:5},()=>'<span>—</span><span>—</span><span>—</span><span>—</span><span>—</span><span>—</span>').join("")+'</div>'+
 '<div class="td-depth-total"><span>Total</span><b>—</b><span>Total</span><b>—</b></div><button class="td-depth-more" data-detail-action="Market depth">Show 20 depth</button>'+
 '<section class="td-day-range"><h3>Day’s range</h3><div class="td-range-labels"><span>Low <b id="tdDetailLow">—</b></span><span>High <b id="tdDetailHigh">—</b></span></div><div class="td-range-track"><i id="tdDetailRangeMarker"></i></div></section>'+
 '<div class="td-detail-stats"><div><span>Open</span><b id="tdDetailOpen">—</b></div><div><span>Prev. close</span><b id="tdDetailPrev">—</b></div><div><span>Volume</span><b id="tdDetailVolume">—</b></div><div><span>Avg. trade price</span><b id="tdDetailAvg">—</b></div></div><p class="td-detail-status" id="tdDetailStatus">Fetching FYERS quote…</p></div>';
 const style=document.createElement("style");style.textContent=`.td-stock-detail-screen{position:fixed!important;inset:0!important;z-index:99998!important;background:#fff!important;color:#252a34!important;display:flex!important;flex-direction:column!important;padding:calc(12px + env(safe-area-inset-top)) 0 env(safe-area-inset-bottom)!important;overflow:hidden!important;font-family:Roboto,Arial,sans-serif!important}.td-detail-top{display:flex;align-items:flex-start;gap:18px;padding:8px 22px 18px;border-bottom:1px solid #e7e9ed;flex:0 0 auto}.td-detail-back{border:0;background:none;font-size:38px;line-height:1;color:#626b78;padding:0 4px}.td-detail-title{min-width:0}.td-detail-title>b{font-size:21px;font-weight:600;display:block}.td-detail-title>span{font-size:12px;color:#8b929d}.td-detail-quote{display:flex;align-items:center;gap:10px;margin-top:4px}.td-detail-quote strong{font-size:19px;font-weight:600}.td-detail-quote span{font-size:13px;color:#168c55}.td-detail-scroll{overflow:auto;flex:1;padding:18px 20px 28px}.td-detail-order-actions{display:grid;grid-template-columns:1fr 1fr;gap:16px;margin:4px 0 24px}.td-detail-order-actions button{height:58px;border:0;border-radius:6px;color:white;font-size:17px;font-weight:700;background:#4385ed}.td-detail-order-actions button+button{background:#df4d4d}.td-detail-shortcuts,.td-detail-tools{display:flex;justify-content:space-between;gap:8px;border-bottom:1px solid #e6e8ed;padding:0 0 20px;margin-bottom:20px}.td-detail-shortcuts button,.td-detail-tools button{border:0;background:none;color:#5b8fd4;font-size:14px;padding:4px 0;white-space:nowrap}.td-detail-tools{padding-bottom:22px}.td-depth-head,.td-depth-grid{display:grid;grid-template-columns:1fr .7fr .8fr 1fr .7fr .8fr;gap:5px;text-align:right}.td-depth-head{font-size:11px;color:#9a9da5;margin:0 0 12px}.td-depth-grid{font-size:13px;color:#608ec7;row-gap:12px;min-height:170px;align-content:start}.td-depth-grid span:nth-child(n+4){color:#c65c64}.td-depth-total{display:grid;grid-template-columns:1fr .7fr 1fr .7fr;gap:5px;color:#608ec7;font-size:13px;margin-top:12px}.td-depth-total span:nth-child(3),.td-depth-total b:last-child{color:#c65c64}.td-depth-total b{text-align:right}.td-depth-more{display:block;margin:28px auto 56px;border:0;background:none;color:#608fd0;font-size:14px}.td-day-range{border-top:1px solid #e8e9ed;padding:28px 0 24px}.td-day-range h3{font-size:15px;margin:0 0 28px;font-weight:650}.td-range-labels{display:flex;justify-content:space-between;color:#9297a0;font-size:12px}.td-range-labels b{display:block;color:#333943;font-size:14px;font-weight:500;margin-top:6px}.td-range-track{height:6px;background:#d9e0e8;position:relative;margin:22px 4px 0}.td-range-track:before{content:"";position:absolute;inset:0;background:#49ad68}.td-range-track i{position:absolute;top:-5px;left:50%;width:15px;height:15px;border-radius:50%;background:#8e91a0;border:2px solid white;transform:translateX(-50%)}.td-detail-stats{border-top:1px solid #eceef1;margin:0 -20px}.td-detail-stats>div{display:flex;justify-content:space-between;padding:12px 20px;border-bottom:1px solid #f0f1f3;font-size:13px}.td-detail-stats span{color:#969ba5}.td-detail-stats b{font-weight:500;color:#3b4049}.td-option-chain-panel{border:1px solid #e5e8ed;border-radius:8px;padding:12px;margin:8px 0 18px;overflow:auto}.td-option-chain-panel h3{margin:0 0 8px;font-size:15px}.td-option-chain-panel p,.td-option-chain-panel small{font-size:11px;color:#777}.td-option-table{display:grid;grid-template-columns:1fr repeat(4,minmax(54px,1fr));gap:8px;font-size:11px;min-width:310px}.td-option-table>div{font-weight:700;color:#777}.td-detail-status{font-size:11px;color:#8a9099;padding:12px 0}.td-detail-back:active,.td-detail-shortcuts button:active,.td-detail-tools button:active{opacity:.65}@media(prefers-color-scheme:dark){.td-stock-detail-screen{background:#fff!important;color:#252a34!important}}`;
 document.head.appendChild(style);document.body.appendChild(p);
 p.addEventListener("click",e=>{
  if(e.target.closest(".td-detail-back")){p.remove();return;}
  if(e.target.closest("[data-detail-chart]")){p.remove();openChart(key,"STOCK");return;}
  const action=e.target.closest("[data-detail-action]");if(action){const name=action.dataset.detailAction;const status=$("#tdDetailStatus");
   if(name==="Set alert"){
    const raw=prompt("Alert price for "+key+" (₹):");const target=Number(raw);
    if(!raw||!Number.isFinite(target)||target<=0){if(status)status.textContent="Enter a valid alert price.";return;}
    const direction=confirm("OK = alert when price rises to/above target. Cancel = alert when price falls to/below target.")?"above":"below";
    const all=JSON.parse(localStorage.getItem("tdss_price_alerts_v1")||"[]");all.push({id:Date.now(),symbol:key,target,direction,active:true,createdAt:new Date().toISOString()});localStorage.setItem("tdss_price_alerts_v1",JSON.stringify(all));
    if(status)status.textContent="Price alert saved: "+key+" "+direction+" ₹"+target.toFixed(2)+" (monitor while this app is open).";return;
   }
   if(name==="Add notes"){
    const oldNotes=localStorage.getItem("tdss_note_"+key)||"";const note=prompt("Notes for "+key+":",oldNotes);
    if(note===null)return;localStorage.setItem("tdss_note_"+key,note);
    if(status)status.textContent=note.trim()?"Notes saved on this device.":"Notes cleared.";return;
   }
   if(name==="Option chain"){showOptionChain(key,p,status);return;}
   if(name==="BUY"||name==="SELL"){if(status)status.textContent="Order placement is not enabled in TD Stock Scanner.";return;}
   if(name==="Market depth"){if(status)status.textContent="20-level depth is not available from the current FYERS depth feed; 5 levels are supported.";return;}
   return;
  }
  if(e.target===p)p.remove();
 });
 try{
  if(!window.TDLiveScanner||typeof window.TDLiveScanner.quote!=="function")throw Error("FYERS quote service unavailable. Connect FYERS again.");
  const q=await window.TDLiveScanner.quote(key);
  const ltp=detailValue(q,["lp","ltp","last_price","lastPrice"]),prev=detailValue(q,["prev_close_price","prev_close","prevClose","previous_close"]);
  const rawChange=q.chp??q.change_percent??q.changePercent??(ltp&&prev?(ltp-prev)/prev*100:NaN);
  const chg=Number(rawChange);
  const low=detailValue(q,["low_price","low","day_low"]),high=detailValue(q,["high_price","high","day_high"]);
  const open=detailValue(q,["open_price","open","day_open"]),volume=detailValue(q,["volume","vol_traded_today","volume_traded"]),avg=detailValue(q,["avg_trade_price","atp","average_trade_price"]);
  put("tdDetailLtp",ltp?"₹"+fmt(ltp):"—");put("tdDetailChange",Number.isFinite(chg)?((chg>0?"+":"")+chg.toFixed(2)+"%"):"—");
  put("tdDetailOpen",fmt(open));put("tdDetailPrev",fmt(prev));put("tdDetailLow",fmt(low));put("tdDetailHigh",fmt(high));
  put("tdDetailVolume",fmt(volume,0));put("tdDetailAvg",fmt(avg));
  if(!ltp)throw new Error("FYERS quote received, but last traded price is missing. Refresh quote or reconnect FYERS.");
  const marker=$("#tdDetailRangeMarker");if(marker&&low&&high&&ltp&&high>low)marker.style.left=Math.max(0,Math.min(100,(ltp-low)/(high-low)*100))+"%";
  const change=$("#tdDetailChange");if(change&&Number.isFinite(chg))change.style.color=chg>=0?"#168c55":"#d34d59";
  put("tdDetailStatus","FYERS quote snapshot • "+new Date().toLocaleTimeString());
 }catch(err){put("tdDetailLtp","—");put("tdDetailChange","Quote unavailable");put("tdDetailStatus","Quote unavailable: "+(err.message||"Connect FYERS and try again.")+" • Close and reopen this stock after reconnecting.");}
}
function esc(v){return String(v||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));}
function openChart(symbol,direction){
 activeSymbol=String(symbol||"").toUpperCase();activeTf="15";
 const m=ensureModal();m.classList.remove("hidden");
 $("#tdChartSymbol").textContent=activeSymbol+" • "+(direction||"TREND");
 $("#tdChartMeta").textContent="FYERS completed historical candles";
 m.querySelectorAll("[data-chart-tf]").forEach(b=>b.classList.toggle("active",b.dataset.chartTf==="15"));
 loadChart();
}
async function loadChart(){
 const status=$("#tdChartStatus"),host=$("#tdChartCanvas");if(!status||!host)return;
 if(!window.TDLiveScanner||typeof window.TDLiveScanner.history!=="function"){status.textContent="Chart data adapter unavailable. Update the app and reconnect FYERS.";return;}
 status.textContent="Loading "+activeTf+" candles for "+activeSymbol+"…";
 if(chart){try{chart.remove();}catch(e){}chart=null;series=null;}
 try{
  const days=activeTf==="5"?3:activeTf==="15"?10:activeTf==="60"?60:activeTf==="D"?365:activeTf==="1W"?1825:3650;
  const candles=await window.TDLiveScanner.history(activeSymbol,activeTf,days);
  const rows=candles.filter(c=>c.completed&&Number.isFinite(c.open)&&Number.isFinite(c.high)&&Number.isFinite(c.low)&&Number.isFinite(c.close)).map(c=>({time:Math.floor(new Date(c.date+"T"+(c.time||"00:00")+":00+05:30").getTime()/1000),open:c.open,high:c.high,low:c.low,close:c.close})).filter(c=>Number.isFinite(c.time)).sort((a,b)=>a.time-b.time);
  if(!rows.length){status.textContent="No completed "+activeTf+" candles returned by FYERS.";return;}
  if(!window.LightweightCharts){status.textContent="Free chart library did not load. Check internet connection.";return;}
  const L=window.LightweightCharts;
  chart=L.createChart(host,{width:host.clientWidth||320,height:host.clientHeight||Math.round(window.innerHeight*.68),layout:{background:{color:"#10151e"},textColor:"#d7e0ea"},grid:{vertLines:{color:"#202b38"},horzLines:{color:"#202b38"}},rightPriceScale:{borderColor:"#344252"},timeScale:{borderColor:"#344252",timeVisible:activeTf==="5"||activeTf==="15"||activeTf==="60",secondsVisible:false}});
  if(L.CandlestickSeries)series=chart.addSeries(L.CandlestickSeries,{upColor:"#00d68f",downColor:"#ff6577",borderUpColor:"#00d68f",borderDownColor:"#ff6577",wickUpColor:"#00d68f",wickDownColor:"#ff6577"});
  else series=chart.addCandlestickSeries({upColor:"#00d68f",downColor:"#ff6577",borderUpColor:"#00d68f",borderDownColor:"#ff6577",wickUpColor:"#00d68f",wickDownColor:"#ff6577"});
  series.setData(rows);chart.timeScale().fitContent();
  if(typeof ResizeObserver!=="undefined"){const ro=new ResizeObserver(()=>{if(chart)chart.applyOptions({width:host.clientWidth||320,height:host.clientHeight||Math.round(window.innerHeight*.68)});});ro.observe(host);mResizeObserver=ro;}
  status.textContent=rows.length+" completed candles • FYERS • "+new Date().toLocaleTimeString();
 }catch(e){status.textContent="Chart load failed: "+(e.message||"FYERS candle request failed");}
}
let mResizeObserver=null;
document.addEventListener("click",e=>{
 if(e.target.closest("button,a,input,[data-stock-chat],[data-watch-add],[data-watch-remove]"))return;
 const card=e.target.closest("#trendFolderRows article.result, #homeMarketLiveResults article.result, #marketLiveResults article.result, #homeOpeningTrendResults article.result, #openingTrendResults article.result, .td-watch-row");
 if(!card)return;
 const symbol=(card.querySelector(".symbol")||card.querySelector(".result-top b")||card.querySelector(".td-watch-name b"))?.textContent?.trim();if(!symbol)return;
 const badge=card.querySelector(".pill")?.textContent?.toUpperCase()||"TREND";
 const direction=badge.includes("DOWN")?"DOWN":"UP";
 popup(symbol,direction);
});
window.addEventListener("resize",()=>{if(chart){const host=$("#tdChartCanvas");if(host)chart.applyOptions({width:host.clientWidth||320});}});
window.TDStockChart={openChart,popup};
})();
