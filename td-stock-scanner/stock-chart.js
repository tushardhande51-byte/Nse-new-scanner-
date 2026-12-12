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
function popup(symbol,direction){
 const old=$("#tdStockPopup");if(old)old.remove();
 const p=document.createElement("div");p.id="tdStockPopup";p.className="td-stock-popup";
 p.innerHTML='<div class="td-stock-popup-card"><button class="td-popup-close" aria-label="Close">✕</button><small>TD STOCK LIVE</small><b>'+esc(symbol)+'</b><span class="'+(direction==="DOWN"?"down":"up")+'">'+esc(direction||"TREND")+' TREND</span><button id="tdViewChart">View Candlestick Chart ↗</button></div>';
 document.body.appendChild(p);
 p.addEventListener("click",e=>{if(e.target===p||e.target.closest(".td-popup-close"))p.remove();if(e.target.closest("#tdViewChart")){p.remove();openChart(symbol,direction);}});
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
})();
