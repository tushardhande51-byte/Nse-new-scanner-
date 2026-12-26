(function(root){
 "use strict";
 const finite=v=>v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v))?Number(v):null;
 function stats(trades){
  if(!trades.length)return {trades:0,winRatePct:null,avgReturnPct:null,medianReturnPct:null,netReturnPct:null,maxDrawdownPct:null,bestPct:null,worstPct:null};
  const returns=trades.map(t=>t.netReturnPct),sorted=returns.slice().sort((a,b)=>a-b);
  let equity=1,peak=1,maxDrawdown=0;
  for(const r of returns){equity*=1+r/100;peak=Math.max(peak,equity);maxDrawdown=Math.max(maxDrawdown,(peak-equity)/peak*100);}
  return {trades:trades.length,winRatePct:returns.filter(x=>x>0).length/returns.length*100,avgReturnPct:returns.reduce((a,b)=>a+b,0)/returns.length,medianReturnPct:sorted.length%2?sorted[(sorted.length-1)/2]:(sorted[sorted.length/2-1]+sorted[sorted.length/2])/2,netReturnPct:(equity-1)*100,maxDrawdownPct:maxDrawdown,bestPct:Math.max(...returns),worstPct:Math.min(...returns)};
 }
 function backtest(candles,options){
  options=options||{};
  const costBps=finite(options.roundTripCostBps)??30;
  if(costBps<0||costBps>500)throw new Error("Round-trip cost must be between 0 and 500 basis points.");
  const rows=(Array.isArray(candles)?candles:[]).filter(c=>c&&[ "open","high","low","close","volume"].every(k=>finite(c[k])!==null));
  if(rows.length<60)return {status:"INSUFFICIENT_DATA",candles:rows.length,reason:"At least 60 valid daily candles are required.",horizons:{}};
  const horizons={};
  for(const days of [5,10,20]){
   const trades=[];let nextEntryAllowed=0;
   for(let i=20;i<rows.length-days;i++){
    if(i<nextEntryAllowed)continue;
    const prior=rows.slice(i-20,i),priorHigh=Math.max(...prior.map(x=>Number(x.high)));
    const avgVolume=prior.reduce((sum,x)=>sum+Number(x.volume),0)/20;
    const volumeRatio=avgVolume>0?Number(rows[i].volume)/avgVolume:null;
    const signal=Number(rows[i].close)>priorHigh&&volumeRatio!==null&&volumeRatio>=1.5;
    if(!signal)continue;
    const entry=rows[i+1],exit=rows[i+days];
    const entryPrice=finite(entry.open),exitPrice=finite(exit.close);
    if(entryPrice===null||exitPrice===null||entryPrice<=0||exitPrice<=0)continue;
    const gross=(exitPrice/entryPrice-1)*100,net=gross-costBps/100;
    trades.push({signalDate:rows[i].date||null,entryDate:entry.date||null,exitDate:exit.date||null,entryPrice,exitPrice,volumeRatio, grossReturnPct:gross,netReturnPct:net,holdingDays:days});
    nextEntryAllowed=i+days;
   }
   horizons[days]={...stats(trades),trades};
  }
  return {status:"COMPLETE",candles:rows.length,from:rows[0].date||null,to:rows[rows.length-1].date||null,roundTripCostBps:costBps,signalRule:"Daily close above prior 20-session high with volume at least 1.5x prior 20-session average; entry next session open.",executionRule:"Exit at close after 5, 10 or 20 trading sessions. One open trade per symbol at a time.",horizons};
 }
 function runUniverse(candlesBySymbol,options){
  const symbols=Object.keys(candlesBySymbol||{}),perSymbol={},combined={5:[],10:[],20:[]},excluded=[];
  for(const symbol of symbols){
   const result=backtest(candlesBySymbol[symbol],options);
   if(result.status!=="COMPLETE"){excluded.push({symbol,reason:result.reason||"Insufficient data",candles:result.candles||0});continue;}
   perSymbol[symbol]=result;
   for(const h of [5,10,20])combined[h].push(...result.horizons[h].trades.map(t=>({...t,symbol})));
  }
  const horizons={};for(const h of [5,10,20])horizons[h]={...stats(combined[h]),trades:combined[h]};
  return {status:"COMPLETE",symbolsRequested:symbols.length,symbolsTested:Object.keys(perSymbol).length,excluded,perSymbol,horizons,roundTripCostBps:finite(options&&options.roundTripCostBps)??30,methodology:"Technical-only historical simulation. It does not apply today's MCapital fundamentals or today's Global Alpha score to past dates."};
 }
 root.TDGlobalAlphaBacktest=Object.freeze({backtest,runUniverse});
})(typeof window!=="undefined"?window:globalThis);
