(function(root){
 "use strict";
 const finite=v=>v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v))?Number(v):null;
 const DAYS=[5,10,20];
 function stats(trades){
  if(!trades.length)return {trades:0,winRatePct:null,avgReturnPct:null,medianReturnPct:null,netReturnPct:null,maxDrawdownPct:null,bestPct:null,worstPct:null};
  const returns=trades.map(t=>t.netReturnPct),sorted=returns.slice().sort((a,b)=>a-b);
  let equity=1,peak=1,maxDrawdown=0;
  for(const r of returns){equity*=1+r/100;peak=Math.max(peak,equity);maxDrawdown=Math.max(maxDrawdown,(peak-equity)/peak*100);}
  return {trades:trades.length,winRatePct:returns.filter(x=>x>0).length/returns.length*100,avgReturnPct:returns.reduce((a,b)=>a+b,0)/returns.length,medianReturnPct:sorted.length%2?sorted[(sorted.length-1)/2]:(sorted[sorted.length/2-1]+sorted[sorted.length/2])/2,netReturnPct:(equity-1)*100,maxDrawdownPct:maxDrawdown,bestPct:Math.max(...returns),worstPct:Math.min(...returns)};
 }
 function validRows(candles){
  return (Array.isArray(candles)?candles:[]).filter(c=>c&&c.date&&["open","high","low","close","volume"].every(k=>finite(c[k])!==null)).slice().sort((a,b)=>String(a.date).localeCompare(String(b.date)));
 }
 function clamp(value,min=0,max=100){return Math.max(min,Math.min(max,value));}
 function historicalTechnicalRank(rows,index,volumeRatio){
  // Uses only candles through the signal date. No present-day fundamentals or future prices.
  if(index<49)return null;
  const close=Number(rows[index].close),prior50=rows.slice(index-49,index+1);
  const sma50=prior50.reduce((sum,r)=>sum+Number(r.close),0)/prior50.length;
  const momentum20=close/Number(rows[index-20].close)-1;
  const momentum50=close/Number(rows[index-49].close)-1;
  const priorHigh=Math.max(...rows.slice(index-20,index).map(r=>Number(r.high)));
  const breakoutPct=priorHigh>0?(close/priorHigh-1)*100:0;
  const ranges=rows.slice(index-13,index+1).map(r=>(Number(r.high)-Number(r.low))/Number(r.close)*100);
  const atrPct=ranges.reduce((a,b)=>a+b,0)/ranges.length;
  const trend=clamp(50+(close/sma50-1)*500);
  const momentum=clamp(50+((momentum20*100)*1.5)+((momentum50*100)*0.5));
  const breakout=clamp(50+breakoutPct*25);
  const volume=clamp((Number(volumeRatio)||0)/3*100);
  const risk=clamp(100-atrPct*12);
  return Math.round((trend*.25+momentum*.25+breakout*.20+volume*.20+risk*.10)*100)/100;
 }
 function backtest(candles,options){
  options=options||{};
  const costBps=finite(options.roundTripCostBps)??30;
  if(costBps<0||costBps>500)throw new Error("Round-trip cost must be between 0 and 500 basis points.");
  const rows=validRows(candles);
  if(rows.length<60)return {status:"INSUFFICIENT_DATA",candles:rows.length,reason:"At least 60 valid daily candles are required.",horizons:{}};
  const horizons={};
  for(const days of DAYS){
   const trades=[];let nextEntryAllowed=0;
   const requestedStart=options.signalStartDate?rows.findIndex(r=>String(r.date)>=String(options.signalStartDate)):20;
   const firstSignalIndex=Math.max(20,requestedStart<0?rows.length:requestedStart);
   const requestedEnd=options.signalEndDate?rows.findIndex(r=>String(r.date)>String(options.signalEndDate)):rows.length;
   const signalEndIndex=requestedEnd<0?rows.length:requestedEnd;
   for(let i=firstSignalIndex;i<Math.min(rows.length-days,signalEndIndex);i++){
    if(options.signalEndDate&&String(rows[i+days].date)>String(options.signalEndDate))continue;
    if(i<nextEntryAllowed)continue;
    const prior=rows.slice(i-20,i),priorHigh=Math.max(...prior.map(x=>Number(x.high)));
    const avgVolume=prior.reduce((sum,x)=>sum+Number(x.volume),0)/20;
    const volumeRatio=avgVolume>0?Number(rows[i].volume)/avgVolume:null;
    if(!(Number(rows[i].close)>priorHigh&&volumeRatio!==null&&volumeRatio>=1.5))continue;
    const entry=rows[i+1],exit=rows[i+days],entryPrice=finite(entry.open),exitPrice=finite(exit.close);
    if(entryPrice===null||exitPrice===null||entryPrice<=0||exitPrice<=0)continue;
    const gross=(exitPrice/entryPrice-1)*100,net=gross-costBps/100;
    trades.push({signalDate:rows[i].date,entryDate:entry.date,exitDate:exit.date,entryPrice,exitPrice,volumeRatio,historicalRankScore:historicalTechnicalRank(rows,i,volumeRatio),grossReturnPct:gross,netReturnPct:net,holdingDays:days});
    nextEntryAllowed=i+days;
   }
   horizons[days]={...stats(trades),trades};
  }
  return {status:"COMPLETE",candles:rows.length,from:rows[0].date,to:rows[rows.length-1].date,roundTripCostBps:costBps,signalRule:"Daily close above prior 20-session high with volume at least 1.5x prior 20-session average; entry next session open.",executionRule:"Exit at close after 5, 10 or 20 trading sessions. One open trade per symbol at a time.",horizons};
 }
 function benchmarkStats(candles){
  const rows=validRows(candles);
  if(rows.length<2)return {status:"UNAVAILABLE",reason:"Nifty 50 daily history unavailable."};
  const first=Number(rows[0].close),last=Number(rows[rows.length-1].close);
  return {status:"AVAILABLE",from:rows[0].date,to:rows[rows.length-1].date,returnPct:(last/first-1)*100};
 }
 function atrAtSignal(rows,index){
  if(index<14)return null;const ranges=[];
  for(let i=index-13;i<=index;i++){const high=Number(rows[i].high),low=Number(rows[i].low),prev=Number(rows[i-1].close);ranges.push(Math.max(high-low,Math.abs(high-prev),Math.abs(low-prev)));}
  return ranges.every(Number.isFinite)?ranges.reduce((a,b)=>a+b,0)/ranges.length:null;
 }
 function tradeExcursionMetrics(rows,trade,exitDate,exitPrice,stopPrice){
  const entryIndex=rows.findIndex(r=>String(r.date)===String(trade.entryDate));
  const endIndex=rows.findIndex(r=>String(r.date)===String(exitDate));
  if(entryIndex<0||endIndex<entryIndex)return {maxAdverseExcursionPct:null,maxFavorableExcursionPct:null,gapThroughStop:false,gapThroughStopLossPct:null,stopGapSlipPerShare:null};
  const entry=Number(trade.entryPrice);let worstLow=entry,bestHigh=entry;
  for(let i=entryIndex;i<=endIndex;i++){const row=rows[i];if(Number.isFinite(Number(row.low)))worstLow=Math.min(worstLow,Number(row.low));if(Number.isFinite(Number(row.high)))bestHigh=Math.max(bestHigh,Number(row.high));}
  const exitRow=rows[endIndex],gapThroughStop=Number.isFinite(Number(stopPrice))&&Number(exitRow.open)<=Number(stopPrice)&&String(exitDate)!==String(trade.entryDate);
  return {maxAdverseExcursionPct:entry>0?(entry-worstLow)/entry*100:null,maxFavorableExcursionPct:entry>0?(bestHigh-entry)/entry*100:null,gapThroughStop,gapThroughStopLossPct:gapThroughStop&&entry>0?(entry-Number(exitPrice))/entry*100:null,stopGapSlipPerShare:gapThroughStop?Math.max(0,Number(stopPrice)-Number(exitPrice)):0};
 }
 function withAtrStop(rows,trade,multiple){
  if(!(multiple>0)){const base={...trade,exitReason:"TIME_EXIT"};return {...base,...tradeExcursionMetrics(rows,trade,base.exitDate,base.exitPrice,null)};}
  const signalIndex=rows.findIndex(r=>String(r.date)===String(trade.signalDate)),entryIndex=rows.findIndex(r=>String(r.date)===String(trade.entryDate)),plannedExitIndex=rows.findIndex(r=>String(r.date)===String(trade.exitDate)),entryAtr=signalIndex>=0?atrAtSignal(rows,signalIndex):null;
  if(entryAtr===null||entryIndex<0||plannedExitIndex<entryIndex||!(Number(trade.entryPrice)>0)){
   const base={...trade,exitReason:"TIME_EXIT",stopUnavailable:true};
   return {...base,...tradeExcursionMetrics(rows,trade,base.exitDate,base.exitPrice,null)};
  }
  let stop=Number(trade.entryPrice)-entryAtr*multiple,highestClose=Number(trade.entryPrice),lastStop=stop;
  if(!(stop>0)){
   const base={...trade,exitReason:"TIME_EXIT",stopUnavailable:true};
   return {...base,...tradeExcursionMetrics(rows,trade,base.exitDate,base.exitPrice,null)};
  }
  for(let i=entryIndex;i<=plannedExitIndex;i++){
   const row=rows[i],open=Number(row.open),low=Number(row.low);
   // Apply the stop known before this session; today's close only ratchets the stop for the next session.
   if(open<=stop||low<=stop){
    const fill=open<=stop?open:stop,base={...trade,plannedExitDate:trade.exitDate,plannedExitPrice:trade.exitPrice,exitDate:row.date,exitPrice:fill,exitReason:"ATR_TRAILING_STOP",stopLossPrice:stop,atrAtSignal:entryAtr,stopAtrMultiple:multiple,highestCloseSinceEntry:highestClose};
    return {...base,...tradeExcursionMetrics(rows,trade,base.exitDate,base.exitPrice,stop)};
   }
   const close=Number(row.close);if(Number.isFinite(close))highestClose=Math.max(highestClose,close);
   if(i<plannedExitIndex){
    const currentAtr=atrAtSignal(rows,i);
    if(currentAtr!==null){const candidate=highestClose-currentAtr*multiple;if(candidate>lastStop)lastStop=candidate;}
    stop=lastStop;
   }
  }
  const base={...trade,exitReason:"TIME_EXIT",stopLossPrice:stop,atrAtSignal:entryAtr,stopAtrMultiple:multiple,highestCloseSinceEntry:highestClose};
  return {...base,...tradeExcursionMetrics(rows,trade,base.exitDate,base.exitPrice,stop)};
 }
 function zerodhaDeliveryOrderCharges(notional,side){
  const value=Math.max(0,finite(notional)??0),isBuy=side==="BUY";
  const brokerage=0,stt=Math.round(value*.001),exchange=value*.0000307,sebi=value*.0000001;
  const ipft=value*.000000001,stamp=isBuy?value*.00015:0,dp=isBuy?0:15.34;
  const gst=(brokerage+exchange+sebi+ipft)*.18;
  return {brokerage,stt,exchange,sebi,ipft,stamp,gst,dp,total:brokerage+stt+exchange+sebi+ipft+stamp+gst+dp};
 }
 function simulatePortfolio(candlesBySymbol,trades,options){
  options=options||{};
  const startingCapital=finite(options.startingCapital)??10000;
  const maxPositions=Math.floor(finite(options.maxPositions)??5);
  const costBps=finite(options.roundTripCostBps)??30;
  const zerodhaDelivery=options.costModel==="ZERODHA_DELIVERY";
  if(startingCapital<=0)throw new Error("Starting capital must be greater than zero.");
  if(maxPositions<1||maxPositions>50)throw new Error("Maximum open positions must be between 1 and 50.");
  if(costBps<0||costBps>500)throw new Error("Round-trip cost must be between 0 and 500 basis points.");
  const rowsBySymbol={},dates=new Set(),entryEvents=new Map(),rawTrades=Array.isArray(trades)?trades.slice():[];
  Object.keys(candlesBySymbol||{}).forEach(symbol=>{
   rowsBySymbol[symbol]=validRows(candlesBySymbol[symbol]);
   rowsBySymbol[symbol].forEach(row=>{if(!options.startDate||String(row.date)>=String(options.startDate))dates.add(String(row.date));});
  });
  const stopMultiple=finite(options.stopAtrMultiple);
  const allTrades=rawTrades.map(t=>stopMultiple>0?withAtrStop(rowsBySymbol[String(t.symbol||"")]||[],t,stopMultiple):{...t,exitReason:"TIME_EXIT"});
  allTrades.sort((a,b)=>String(a.entryDate).localeCompare(String(b.entryDate))||(options.selectionMode==="RANKED"?(finite(b.historicalRankScore)??-1)-(finite(a.historicalRankScore)??-1):0)||String(a.symbol).localeCompare(String(b.symbol)));
  allTrades.forEach(t=>{const d=String(t.entryDate||"");if(!d)return;if(!entryEvents.has(d))entryEvents.set(d,[]);entryEvents.get(d).push(t);});
  const priceMaps={};
  Object.keys(rowsBySymbol).forEach(symbol=>{priceMaps[symbol]=new Map(rowsBySymbol[symbol].map(r=>[String(r.date),Number(r.close)]));});
  const orderedDates=Array.from(dates).sort().filter(d=>!options.endDate||d<=String(options.endDate)),costRate=costBps/10000;
  const maxPerSector=Math.floor(finite(options.maxPerSector)??0),stopClusterPauseDays=Math.max(0,Math.floor(finite(options.stopClusterPauseDays)??0));
  let cash=startingCapital,peak=startingCapital,maxDrawdown=0,skipped=0,skippedCapacity=0,skippedCapital=0,skippedSector=0,skippedPaused=0,totalCharges=0,totalBuyCharges=0,totalSellCharges=0,currentDayIndex=-1,pauseUntilIndex=-1,stopClusterPauses=0,lastClusterTriggerIndex=-1;
  const stopExitDayIndices=[];
  const open=new Map(),closed=[],equityCurve=[];let maxSectorExposurePct=0,maxSectorName="—",sectorExposureSum=0,sectorExposureDays=0;
  const liquidationCost=(pos,mark)=>zerodhaDelivery?zerodhaDeliveryOrderCharges(pos.quantity*mark,"SELL").total:pos.notional*costRate;
  function closePosition(symbol,pos,day,exitPrice){
   const sellValue=pos.quantity*exitPrice,grossPnl=pos.quantity*(exitPrice-pos.entryPrice);
   const sellFees=zerodhaDelivery?zerodhaDeliveryOrderCharges(sellValue,"SELL"):{total:0};
   const cost=zerodhaDelivery?pos.entryCharges+sellFees.total:pos.notional*costRate;
   const netPnl=grossPnl-cost;
   if(zerodhaDelivery){cash+=sellValue-sellFees.total;totalCharges+=sellFees.total;totalSellCharges+=sellFees.total;}
   else{cash+=pos.notional+netPnl;totalCharges+=cost;totalSellCharges+=cost;}
   const denominator=zerodhaDelivery?pos.notional+pos.entryCharges:pos.notional;
   closed.push({...pos.trade,quantity:pos.quantity,allocatedCapital:pos.notional,cashInvested:pos.notional+pos.entryCharges,grossPnl,entryCharges:pos.entryCharges,exitCharges:sellFees.total,charges:cost,netPnl,netReturnPct:denominator?netPnl/denominator*100:0,closedDate:day});
   if(stopClusterPauseDays>0&&pos.trade.exitReason==="ATR_TRAILING_STOP"){
    stopExitDayIndices.push(currentDayIndex);
    while(stopExitDayIndices.length&&currentDayIndex-stopExitDayIndices[0]>2)stopExitDayIndices.shift();
    if(stopExitDayIndices.length>=2&&lastClusterTriggerIndex!==currentDayIndex){pauseUntilIndex=Math.max(pauseUntilIndex,currentDayIndex+stopClusterPauseDays+1);stopClusterPauses++;lastClusterTriggerIndex=currentDayIndex;}
   }
   open.delete(symbol);
  }
  for(const day of orderedDates){
   currentDayIndex++;
   for(const [symbol,pos] of Array.from(open.entries())){
    if(pos.trade.exitDate!==day)continue;
    const exitPrice=finite(pos.trade.exitPrice);
    if(exitPrice===null||exitPrice<=0)continue;
    closePosition(symbol,pos,day,exitPrice);
   }
   for(const trade of entryEvents.get(day)||[]){
    const symbol=String(trade.symbol||"");
    if(!symbol||open.has(symbol))continue;
    if(stopClusterPauseDays>0&&currentDayIndex<pauseUntilIndex){skipped++;skippedPaused++;continue;}
    const sector=String(trade.sector||"").trim()||"UNKNOWN:"+symbol;
    if(maxPerSector>0){const sectorOpen=Array.from(open.entries()).filter(([s,p])=>(String(p.trade.sector||"").trim()||"UNKNOWN:"+s)===sector).length;if(sectorOpen>=maxPerSector){skipped++;skippedSector++;continue;}}
    if(open.size>=maxPositions){skipped++;skippedCapacity++;continue;}
    const currentEquity=cash+Array.from(open.entries()).reduce((sum,[s,p])=>{
     const mark=priceMaps[s].get(day)||p.lastPrice;
     return sum+p.quantity*mark-liquidationCost(p,mark);
    },0);
    const targetAllocation=currentEquity/maxPositions,allocation=Math.min(cash,targetAllocation);
    const entryPrice=finite(trade.entryPrice);
    let quantity=entryPrice>0?Math.floor(allocation/entryPrice):0;
    let notional=quantity*entryPrice;
    let buyFees=zerodhaDelivery?zerodhaDeliveryOrderCharges(notional,"BUY"):{total:0};
    while(quantity>0&&notional+buyFees.total>allocation+1e-8){
     quantity--;notional=quantity*entryPrice;
     buyFees=zerodhaDelivery?zerodhaDeliveryOrderCharges(notional,"BUY"):{total:0};
    }
    if(quantity<1){skipped++;skippedCapital++;continue;}
    const entryCharges=buyFees.total;
    cash-=notional+entryCharges;totalCharges+=entryCharges;totalBuyCharges+=entryCharges;
    const position={trade,entryPrice,quantity,notional,lastPrice:entryPrice,entryCharges};
    open.set(symbol,position);
    if(trade.exitDate===day){
     const exitPrice=finite(trade.exitPrice);
     if(exitPrice!==null&&exitPrice>0)closePosition(symbol,position,day,exitPrice);
    }
   }
   let equity=cash;
   for(const [symbol,pos] of open.entries()){
    const close=priceMaps[symbol].get(day);
    if(Number.isFinite(close)&&close>0)pos.lastPrice=close;
    equity+=pos.quantity*pos.lastPrice-liquidationCost(pos,pos.lastPrice);
   }
   const sectorValues={};let investedValue=0;
   for(const [symbol,pos] of open.entries()){const value=pos.quantity*pos.lastPrice,sector=String(pos.trade.sector||"").trim()||"UNKNOWN:"+symbol;sectorValues[sector]=(sectorValues[sector]||0)+value;investedValue+=value;}
   if(investedValue>0){const topSector=Object.entries(sectorValues).sort((a,b)=>b[1]-a[1])[0];const concentration=topSector?topSector[1]/investedValue*100:0;sectorExposureSum+=concentration;sectorExposureDays++;if(concentration>maxSectorExposurePct){maxSectorExposurePct=concentration;maxSectorName=topSector[0];}}
   peak=Math.max(peak,equity);
   maxDrawdown=Math.max(maxDrawdown,peak>0?(peak-equity)/peak*100:0);
   equityCurve.push({date:day,equity});
  }
  let endingEquity=cash;
  for(const [symbol,pos] of open.entries())endingEquity+=pos.quantity*pos.lastPrice-liquidationCost(pos,pos.lastPrice);
  const returns=closed.map(t=>t.netReturnPct),totalReturnPct=(endingEquity/startingCapital-1)*100,realizedNetPnl=closed.reduce((sum,t)=>sum+(finite(t.netPnl)??0),0),unrealizedNetPnl=Array.from(open.entries()).reduce((sum,[symbol,pos])=>sum+pos.quantity*(pos.lastPrice-pos.entryPrice)-pos.entryCharges-liquidationCost(pos,pos.lastPrice),0),ledgerReconciliationError=endingEquity-(startingCapital+realizedNetPnl+unrealizedNetPnl),grossRealizedPnl=closed.reduce((sum,t)=>sum+(finite(t.grossPnl)??0),0),ledgerCharges=closed.reduce((sum,t)=>sum+(finite(t.charges)??0),0),gapStopTrades=closed.filter(t=>t.exitReason==="ATR_TRAILING_STOP"&&t.gapThroughStop),maeValues=closed.map(t=>t.maxAdverseExcursionPct).filter(Number.isFinite),mfeValues=closed.map(t=>t.maxFavorableExcursionPct).filter(Number.isFinite),gapLossValues=gapStopTrades.map(t=>t.gapThroughStopLossPct).filter(Number.isFinite);
  const firstDate=orderedDates[0],lastDate=orderedDates[orderedDates.length-1];
  const spanDays=firstDate&&lastDate?Math.max(1,(Date.parse(lastDate+"T00:00:00Z")-Date.parse(firstDate+"T00:00:00Z"))/86400000):0;
  const cagrPct=spanDays>0&&endingEquity>0?(Math.pow(endingEquity/startingCapital,365.25/spanDays)-1)*100:null;
  return {startingCapital,endingEquity,totalReturnPct,cagrPct,maxDrawdownPct:maxDrawdown,stopAtrMultiple:stopMultiple,stopHits:closed.filter(t=>t.exitReason==="ATR_TRAILING_STOP").length,stopUnavailable:allTrades.filter(t=>t.stopUnavailable).length,executedTrades:closed.length,skippedTrades:skipped,skippedCapacity,skippedCapital,skippedSector,skippedPaused,stopClusterPauses,maxPerSector:maxPerSector||null,stopClusterPauseDays:stopClusterPauseDays||null,openPositions:open.size,winRatePct:returns.length?returns.filter(x=>x>0).length/returns.length*100:null,avgTradeReturnPct:returns.length?returns.reduce((a,b)=>a+b,0)/returns.length:null,bestTradePct:returns.length?Math.max(...returns):null,worstTradePct:returns.length?Math.min(...returns):null,totalCharges,totalBuyCharges,totalSellCharges,grossRealizedPnl,realizedNetPnl,unrealizedNetPnl,ledgerCharges,ledgerReconciliationError,accountingReconciled:Math.abs(ledgerReconciliationError)<0.02,gapStopExits:gapStopTrades.length,avgGapThroughStopLossPct:gapLossValues.length?gapLossValues.reduce((a,b)=>a+b,0)/gapLossValues.length:null,worstGapThroughStopLossPct:gapLossValues.length?Math.max(...gapLossValues):null,avgMaePct:maeValues.length?maeValues.reduce((a,b)=>a+b,0)/maeValues.length:null,worstMaePct:maeValues.length?Math.max(...maeValues):null,avgMfePct:mfeValues.length?mfeValues.reduce((a,b)=>a+b,0)/mfeValues.length:null,worstMfePct:mfeValues.length?Math.max(...mfeValues):null,maxSectorExposurePct,maxSectorName,avgTopSectorExposurePct:sectorExposureDays?sectorExposureSum/sectorExposureDays:null,sectorTradeBreakdown:Object.values(closed.reduce((acc,t)=>{const sector=String(t.sector||"Unknown"),item=acc[sector]||(acc[sector]={sector,trades:0,netPnl:0,stopExits:0});item.trades++;item.netPnl+=finite(t.netPnl)??0;if(t.exitReason==="ATR_TRAILING_STOP")item.stopExits++;return acc;},{})).sort((a,b)=>b.netPnl-a.netPnl),costModel:zerodhaDelivery?"ZERODHA_DELIVERY_ESTIMATE":"ROUND_TRIP_BPS_ESTIMATE",equityCurve,closedTrades:closed};
 }
 function runUniverse(candlesBySymbol,options){
  options=options||{};
  const symbols=Object.keys(candlesBySymbol||{}),perSymbol={},combined={5:[],10:[],20:[]},excluded=[];
  for(const symbol of symbols){
   const result=backtest(candlesBySymbol[symbol],options);
   if(result.status!=="COMPLETE"){excluded.push({symbol,reason:result.reason||"Insufficient data",candles:result.candles||0});continue;}
   perSymbol[symbol]=result;
   for(const h of DAYS)combined[h].push(...result.horizons[h].trades.map(t=>({...t,symbol})));
  }
  const horizons={};
  for(const h of DAYS){
   const pooled=combined[h];
   horizons[h]={...stats(pooled),trades:pooled,pooledTrades:pooled,portfolio:simulatePortfolio(candlesBySymbol,pooled,{...options,roundTripCostBps:finite(options.roundTripCostBps)??30})};
  }
  return {status:"COMPLETE",symbolsRequested:symbols.length,symbolsTested:Object.keys(perSymbol).length,excluded,perSymbol,horizons,roundTripCostBps:finite(options.roundTripCostBps)??30,portfolioAssumptions:{startingCapital:finite(options.startingCapital)??100000,maxPositions:Math.floor(finite(options.maxPositions)??5),allocationRule:"Equal target allocation: current portfolio equity divided by maximum open positions; whole shares only; no leverage; exits processed before same-day entries.",costRule:"Estimated all-in round-trip cost deducted from invested notional at exit."},methodology:"Technical-only historical simulation. It does not apply today's MCapital fundamentals or today's Global Alpha score to past dates. Pooled trade statistics are research diagnostics only; portfolio results use chronological entries/exits, finite cash, equal target allocations and daily mark-to-market drawdown."};
 }

 function selectionComparison(candlesBySymbol,options){
  options=options||{};
  const costs=Array.isArray(options.costLevels)?options.costLevels:[30,50,75];
  const maxPositions=Math.floor(finite(options.maxPositions)??5);
  const startingCapital=finite(options.startingCapital)??100000;
  const rows=[];
  for(const costBps of costs){
   const universe=runUniverse(candlesBySymbol,{roundTripCostBps:costBps,startingCapital,maxPositions});
   for(const days of DAYS){
    const trades=universe.horizons[days].trades;
    const baseline=simulatePortfolio(candlesBySymbol,trades,{roundTripCostBps:costBps,startingCapital,maxPositions,selectionMode:"SIGNAL_FIRST"});
    const ranked=simulatePortfolio(candlesBySymbol,trades,{roundTripCostBps:costBps,startingCapital,maxPositions,selectionMode:"RANKED"});
    const scored=trades.filter(t=>finite(t.historicalRankScore)!==null).length;
    rows.push({costBps,days,maxPositions,baseline,ranked,signals:trades.length,scoredSignals:scored,unscoredSignals:trades.length-scored});
   }
  }
  return {startingCapital,maxPositions,costLevels:costs,rows,methodology:"Method A processes same-day signals by NSE symbol order (signal timestamps are unavailable). Method B ranks same-day candidates by a historical technical score calculated only from candles available through each signal date: 50-session trend, 20/50-session momentum, breakout strength, volume confirmation and 14-session range risk. It is not the full Global Alpha score and uses no current fundamentals."};
 }
 function robustnessMatrix(candlesBySymbol,options){
  options=options||{};
  const costs=Array.isArray(options.costLevels)?options.costLevels:[30,50,75];
  const positions=Array.isArray(options.positionLevels)?options.positionLevels:[3,5,8];
  const startingCapital=finite(options.startingCapital)??100000;
  const rows=[];
  for(const cost of costs){for(const maxPositions of positions){
   const result=runUniverse(candlesBySymbol,{roundTripCostBps:cost,startingCapital,maxPositions});
   rows.push({costBps:cost,maxPositions,symbolsTested:result.symbolsTested,symbolsRequested:result.symbolsRequested,horizons:Object.fromEntries(DAYS.map(h=>[h,{...result.horizons[h].portfolio}]))});
  }}
  return {startingCapital,costLevels:costs,positionLevels:positions,rows};
 }

 function entryStopCapacityComparison(candlesBySymbol,options){
  options=options||{};const costs=Array.isArray(options.costLevels)?options.costLevels:[30,50,75],positions=Array.isArray(options.positionLevels)?options.positionLevels:[5,8],stops=[null,2.5,3],startingCapital=finite(options.startingCapital)??10000;
  const symbols=Object.keys(candlesBySymbol||{}),set=new Set();for(const s of symbols)validRows(candlesBySymbol[s]).forEach(r=>set.add(String(r.date)));
  const dates=Array.from(set).sort();if(dates.length<150)return {status:"INSUFFICIENT_DATA",reason:"At least 150 sessions required.",rows:[]};
  const first=Math.floor(dates.length*.4),size=Math.floor((dates.length-first)/3);if(size<22)return {status:"INSUFFICIENT_DATA",reason:"Each window needs 22 sessions.",rows:[]};
  const windows=[],rows=[];for(let w=0;w<3;w++){const a=first+w*size,b=w===2?dates.length-1:first+(w+1)*size-1;windows.push({window:w+1,from:dates[a],to:dates[b],trainingSessions:a,testSessions:b-a+1});}
  for(const win of windows){
   const eligible={},sets={A:[],B:[]},excluded=[];
   for(const symbol of symbols){
    const c=validRows(candlesBySymbol[symbol]),train=c.filter(r=>r.date<win.from).length,test=c.filter(r=>r.date>=win.from&&r.date<=win.to).length;if(train<60||test<22){excluded.push(symbol);continue;}eligible[symbol]=c;
    const base=backtest(c,{roundTripCostBps:30,signalStartDate:win.from,signalEndDate:win.to});if(base.status!=="COMPLETE")continue;
    sets.A.push(...base.horizons[20].trades.map(t=>{const ei=c.findIndex(r=>String(r.date)===String(t.entryDate)),xi=ei+20;if(ei<0||xi>=c.length||String(c[xi].date)>win.to)return null;return {...t,symbol,sector:String(options.sectorBySymbol&&options.sectorBySymbol[symbol]||"UNKNOWN:"+symbol),exitDate:c[xi].date,exitPrice:Number(c[xi].close)};}).filter(Boolean));
    let nextAllowed=0;for(let i=Math.max(49,c.findIndex(r=>r.date>=win.from));i<c.length-21&&c[i].date<=win.to;i++){
     if(i<nextAllowed)continue;const prior=c.slice(i-20,i),level=Math.max(...prior.map(r=>Number(r.high))),avg=prior.reduce((a,r)=>a+Number(r.volume),0)/20,vr=avg?Number(c[i].volume)/avg:null;if(!(Number(c[i].close)>level&&vr>=1.5))continue;
     let confirm=-1;for(let j=i+1;j<=Math.min(i+5,c.length-22);j++){const lo=Number(c[j].low),cl=Number(c[j].close);if(lo>=level*.99&&lo<=level*1.01&&cl>level){confirm=j;break;}}
     if(confirm<0)continue;const ei=confirm+1,xi=ei+20;if(xi>=c.length||c[xi].date>win.to)continue;const ep=finite(c[ei].open),xp=finite(c[xi].close);if(!(ep>0&&xp>0))continue;
     sets.B.push({symbol,sector:String(options.sectorBySymbol&&options.sectorBySymbol[symbol]||"UNKNOWN:"+symbol),signalDate:c[confirm].date,breakoutDate:c[i].date,entryDate:c[ei].date,exitDate:c[xi].date,entryPrice:ep,exitPrice:xp,volumeRatio:vr,historicalRankScore:historicalTechnicalRank(c,i,vr),grossReturnPct:(xp/ep-1)*100,netReturnPct:(xp/ep-1)*100-.3,holdingDays:20});nextAllowed=xi;
    }
   }
   for(const method of ["A","B"])for(const maxPositions of positions)for(const costBps of costs)for(const stopAtrMultiple of stops){
    const opts={startingCapital,maxPositions,maxPerSector:Math.floor(finite(options.maxPerSector)??2),stopClusterPauseDays:Math.floor(finite(options.stopClusterPauseDays)??3),selectionMode:"RANKED",startDate:win.from,endDate:win.to,...(stopAtrMultiple?{stopAtrMultiple}:{})},trades=sets[method];
    const portfolio=simulatePortfolio(eligible,trades,{...opts,roundTripCostBps:costBps}),delivery=costBps===30?simulatePortfolio(eligible,trades,{...opts,costModel:"ZERODHA_DELIVERY"}):null;
    rows.push({window:win.window,from:win.from,to:win.to,entryMethod:method==="A"?"Breakout → next open":"Breakout → 5D retest → next open",maxPositions,costBps,stopAtrMultiple,signals:trades.length,excludedSymbols:excluded.length,portfolio,zerodhaDeliveryPortfolio:delivery});
   }
  }
  return {status:"COMPLETE",startingCapital,windows,rows,positionLevels:positions,costLevels:costs,stopLevels:stops,methodology:"Entry A: 20-session high breakout close with volume >=1.5x prior 20-session average; enter next open. Entry B: after that breakout, within five sessions require low within +/-1% of breakout level and close above it; enter following open. Maximum two concurrent stocks per sector. If two ATR stop exits occur within any three trading sessions, pause new entries for the next three trading sessions; existing holdings continue under their own exits. Initial stop uses ATR(14) through signal date. Thereafter, at each close, trail upward to highest close since entry minus 2.5x/3x current ATR(14); stop never moves down. Updated stop applies from the next session. Gap fills at open, low-touch at stop. Exit after 20 sessions. CNC delivery only; capital resets per chronological window. Technical-only proxy, not full Global Alpha."};
 }
 function riskManagementComparison(candlesBySymbol,options){
  options=options||{};const costs=Array.isArray(options.costLevels)?options.costLevels:[30,50,75],maxPositions=Math.floor(finite(options.maxPositions)??5),startingCapital=finite(options.startingCapital)??100000,stopLevels=Array.isArray(options.stopLevels)?options.stopLevels:[null,2.5,3];
  const universe=runUniverse(candlesBySymbol,{roundTripCostBps:30,startingCapital,maxPositions}),trades=universe.horizons[20].trades,rows=[];
  for(const costBps of costs)for(const stopAtrMultiple of stopLevels){const portfolio=simulatePortfolio(candlesBySymbol,trades,{roundTripCostBps:costBps,startingCapital,maxPositions,selectionMode:"RANKED",...(stopAtrMultiple?{stopAtrMultiple}:{})});rows.push({costBps,days:20,maxPositions,stopAtrMultiple,portfolio});}
  return {startingCapital,maxPositions,costLevels:costs,stopLevels,signals:trades.length,rows,methodology:"Method B historical technical ranking; 20-session planned exit. Initial ATR(14) is the simple average true range through signal date; trailing updates use ATR(14) available at the prior session close. Initial stop is entry open minus signal-date ATR multiple; thereafter the stop trails upward to highest close since entry minus current ATR(14) multiple and never moves down. Updated stop applies next session. If session open gaps below stop, fill at open; otherwise if session low touches stop, fill at stop. Stop checked from entry session onward. Technical-only proxy, not full Global Alpha or live recommendation."};
 }
 function outOfSampleValidation(candlesBySymbol,options){
  options=options||{};
  const costs=Array.isArray(options.costLevels)?options.costLevels:[30,50,75];
  const stopLevels=Array.isArray(options.stopLevels)?options.stopLevels:[null,2.5,3];
  const maxPositions=Math.floor(finite(options.maxPositions)??5);
  const startingCapital=finite(options.startingCapital)??100000;
  const symbols=Object.keys(candlesBySymbol||{}),dateSet=new Set();
  for(const symbol of symbols)validRows(candlesBySymbol[symbol]).forEach(row=>dateSet.add(String(row.date)));
  const dates=Array.from(dateSet).sort();
  if(dates.length<120)return {status:"INSUFFICIENT_DATA",reason:"At least 120 distinct trading sessions are required for a 70/30 chronological holdout.",sessions:dates.length,rows:[],excluded:[]};
  const splitIndex=Math.floor(dates.length*.70),splitDate=dates[splitIndex],testSessions=dates.length-splitIndex;
  const eligible={},excluded=[],trades=[];
  for(const symbol of symbols){
   const rows=validRows(candlesBySymbol[symbol]);
   const trainingBars=rows.filter(row=>String(row.date)<splitDate).length;
   const testBars=rows.filter(row=>String(row.date)>=splitDate).length;
   if(trainingBars<60||testBars<21){excluded.push({symbol,trainingBars,testBars,reason:trainingBars<60?"Fewer than 60 pre-split warm-up candles":"Fewer than 21 holdout candles"});continue;}
   eligible[symbol]=rows;
   const result=backtest(rows,{roundTripCostBps:30,signalStartDate:splitDate});
   if(result.status==="COMPLETE")trades.push(...result.horizons[20].trades.map(trade=>({...trade,symbol})));
  }
  const rows=[];
  for(const costBps of costs)for(const stopAtrMultiple of stopLevels){
   const portfolio=simulatePortfolio(eligible,trades,{roundTripCostBps:costBps,startingCapital,maxPositions,selectionMode:"RANKED",startDate:splitDate,...(stopAtrMultiple?{stopAtrMultiple}:{})});
   rows.push({costBps,stopAtrMultiple,portfolio});
  }
  let benchmark=null;
  if(Array.isArray(options.benchmarkCandles)){
   const b=validRows(options.benchmarkCandles).filter(row=>String(row.date)>=splitDate);
   if(b.length>=2)benchmark={status:"AVAILABLE",from:b[0].date,to:b[b.length-1].date,returnPct:(Number(b[b.length-1].close)/Number(b[0].close)-1)*100};
   else benchmark={status:"UNAVAILABLE",reason:"Not enough Nifty 50 candles in the holdout period."};
  }
  return {status:"COMPLETE",splitRatio:"70/30",splitDate,from:splitDate,to:dates[dates.length-1],totalSessions:dates.length,trainingSessions:splitIndex,testSessions,symbolsRequested:symbols.length,symbolsEligible:Object.keys(eligible).length,excluded,signals:trades.length,scoredSignals:trades.filter(t=>finite(t.historicalRankScore)!==null).length,startingCapital,maxPositions,costLevels:costs,stopLevels,benchmark,rows,methodology:"Chronological 70/30 holdout. The earliest 70% of distinct trading dates provide historical warm-up; only breakout signals on or after the final 30% split date are eligible. Each symbol requires at least 60 pre-split candles and 21 holdout candles. Method B ranking uses only candles through each signal date. Portfolio drawdown and CAGR begin at the split date. Retrospective holdout only: earlier full-period results were already reviewed, so this is not a pristine independent test. Technical-only proxy, not full Global Alpha or live advice."};
 }

 function walkForwardValidation(candlesBySymbol,options){
  options=options||{};
  const costs=Array.isArray(options.costLevels)?options.costLevels:[30,50,75];
  const stopLevels=Array.isArray(options.stopLevels)?options.stopLevels:[null,2.5,3];
  const maxPositions=Math.floor(finite(options.maxPositions)??5);
  const startingCapital=finite(options.startingCapital)??100000;
  const symbols=Object.keys(candlesBySymbol||{}),dateSet=new Set();
  for(const symbol of symbols)validRows(candlesBySymbol[symbol]).forEach(row=>dateSet.add(String(row.date)));
  const dates=Array.from(dateSet).sort();
  if(dates.length<150)return {status:"INSUFFICIENT_DATA",reason:"At least 150 distinct sessions are required for expanding-window walk-forward validation.",sessions:dates.length,windows:[],rows:[]};
  const firstTestIndex=Math.floor(dates.length*.40),remaining=dates.length-firstTestIndex,windowSize=Math.floor(remaining/3);
  if(windowSize<21)return {status:"INSUFFICIENT_DATA",reason:"Each of the three test windows needs at least 21 sessions so a 20-session exit can complete.",sessions:dates.length,windows:[],rows:[]};
  const windows=[];
  for(let w=0;w<3;w++){
   const startIndex=firstTestIndex+w*windowSize;
   const endIndex=w===2?dates.length-1:firstTestIndex+(w+1)*windowSize-1;
   windows.push({id:w+1,from:dates[startIndex],to:dates[endIndex],trainingSessions:startIndex,testSessions:endIndex-startIndex+1});
  }
  const rows=[],windowSummaries=[];
  for(const win of windows){
   const eligible={},excluded=[],trades=[];
   for(const symbol of symbols){
    const candles=validRows(candlesBySymbol[symbol]);
    const trainingBars=candles.filter(r=>String(r.date)<win.from).length;
    const testBars=candles.filter(r=>String(r.date)>=win.from&&String(r.date)<=win.to).length;
    if(trainingBars<60||testBars<21){excluded.push({symbol,trainingBars,testBars});continue;}
    eligible[symbol]=candles;
    const result=backtest(candles,{roundTripCostBps:30,signalStartDate:win.from,signalEndDate:win.to});
    if(result.status==="COMPLETE")trades.push(...result.horizons[20].trades.map(t=>({...t,symbol,sector:String(options.sectorBySymbol&&options.sectorBySymbol[symbol]||"Unknown")})));
   }
   let benchmark=null;
   if(Array.isArray(options.benchmarkCandles)){
    const b=validRows(options.benchmarkCandles).filter(r=>String(r.date)>=win.from&&String(r.date)<=win.to);
    benchmark=b.length>=2?{status:"AVAILABLE",from:b[0].date,to:b[b.length-1].date,returnPct:(Number(b[b.length-1].close)/Number(b[0].close)-1)*100}:{status:"UNAVAILABLE"};
   }
   const windowRows=[];
   for(const costBps of costs)for(const stopAtrMultiple of stopLevels){
    const portfolio=simulatePortfolio(eligible,trades,{roundTripCostBps:costBps,startingCapital,maxPositions,selectionMode:"RANKED",startDate:win.from,endDate:win.to,...(stopAtrMultiple?{stopAtrMultiple}:{})});
    const row={window:win.id,from:win.from,to:win.to,trainingSessions:win.trainingSessions,testSessions:win.testSessions,costBps,stopAtrMultiple,signals:trades.length,eligibleSymbols:Object.keys(eligible).length,excludedSymbols:excluded.length,benchmark,portfolio};
    rows.push(row);windowRows.push(row);
   }
   windowSummaries.push({ ...win,signals:trades.length,eligibleSymbols:Object.keys(eligible).length,excludedSymbols:excluded.length,benchmark,configurations:windowRows.length});
  }
  return {status:"COMPLETE",method:"EXPANDING_40_60_THREE_WINDOWS",sessions:dates.length,firstTestDate:windows[0].from,lastTestDate:windows[2].to,windows:windowSummaries,rows,startingCapital,maxPositions,costLevels:costs,stopLevels,methodology:"Expanding-window walk-forward: first 40% of chronological sessions are initial warm-up; remaining 60% is split into three consecutive test windows. Each window uses all prior candles for indicator warm-up and historical ranking, but only signals whose full 20-session exit fits inside that window are admitted. No current/future Global Alpha fundamentals are used. Capital resets to the stated starting capital at each window; window returns are not a single continuously compounded portfolio. Retrospective research because earlier full-period and holdout results were already reviewed."};
 }
 function portfolioCapacityComparison(candlesBySymbol,options){
  options=options||{};
  const costs=Array.isArray(options.costLevels)?options.costLevels:[30,50,75];
  const positions=Array.isArray(options.positionLevels)?options.positionLevels:[3,5,8];
  const stopLevels=Array.isArray(options.stopLevels)?options.stopLevels:[null,2.5,3];
  const startingCapital=finite(options.startingCapital)??100000;
  const symbols=Object.keys(candlesBySymbol||{}),dateSet=new Set();
  for(const symbol of symbols)validRows(candlesBySymbol[symbol]).forEach(row=>dateSet.add(String(row.date)));
  const dates=Array.from(dateSet).sort();
  if(dates.length<150)return {status:"INSUFFICIENT_DATA",reason:"At least 150 distinct sessions are required for three capacity test windows.",sessions:dates.length,windows:[],rows:[]};
  const firstTestIndex=Math.floor(dates.length*.40),remaining=dates.length-firstTestIndex,windowSize=Math.floor(remaining/3);
  if(windowSize<21)return {status:"INSUFFICIENT_DATA",reason:"Each capacity test window needs at least 21 sessions for a complete 20-session exit.",sessions:dates.length,windows:[],rows:[]};
  const windows=[];
  for(let w=0;w<3;w++){const startIndex=firstTestIndex+w*windowSize,endIndex=w===2?dates.length-1:firstTestIndex+(w+1)*windowSize-1;windows.push({id:w+1,from:dates[startIndex],to:dates[endIndex],trainingSessions:startIndex,testSessions:endIndex-startIndex+1});}
  const rows=[];
  for(const win of windows){
   const eligible={},trades=[],excluded=[];
   for(const symbol of symbols){
    const candles=validRows(candlesBySymbol[symbol]),trainingBars=candles.filter(r=>String(r.date)<win.from).length,testBars=candles.filter(r=>String(r.date)>=win.from&&String(r.date)<=win.to).length;
    if(trainingBars<60||testBars<21){excluded.push({symbol,trainingBars,testBars});continue;}
    eligible[symbol]=candles;
    const result=backtest(candles,{roundTripCostBps:30,signalStartDate:win.from,signalEndDate:win.to});
    if(result.status==="COMPLETE")trades.push(...result.horizons[20].trades.map(t=>({...t,symbol})));
   }
   for(const maxPositions of positions)for(const costBps of costs)for(const stopAtrMultiple of stopLevels){
    const simulationOptions={startingCapital,maxPositions,selectionMode:"RANKED",startDate:win.from,endDate:win.to,...(stopAtrMultiple?{stopAtrMultiple}:{})};
    const portfolio=simulatePortfolio(eligible,trades,{...simulationOptions,roundTripCostBps:costBps});
    const zerodhaDeliveryPortfolio=costBps===30?simulatePortfolio(eligible,trades,{...simulationOptions,costModel:"ZERODHA_DELIVERY"}):null;
    rows.push({window:win.id,from:win.from,to:win.to,trainingSessions:win.trainingSessions,testSessions:win.testSessions,maxPositions,costBps,stopAtrMultiple,signals:trades.length,eligibleSymbols:Object.keys(eligible).length,excludedSymbols:excluded.length,portfolio,zerodhaDeliveryPortfolio});
   }
  }
  return {status:"COMPLETE",method:"EXPANDING_40_60_THREE_WINDOWS",sessions:dates.length,windows,rows,positionLevels:positions,costLevels:costs,stopLevels,startingCapital,methodology:"Capacity comparison reuses the same three chronological test windows and the same Method B ranked 20-session signal set within each window for every configuration. Bps sensitivity rows use the selected round-trip cost. For the 30 bps row, a parallel Zerodha retail equity-delivery estimate uses zero brokerage, STT on buy and sell, NSE transaction charges, SEBI/IPFT, GST, buy-side stamp duty and ₹15.34 DP charge per sold scrip. Capital resets to startingCapital per window and configuration. No current/future fundamentals are used; exact contract-note rounding may differ."};
 }

 root.TDGlobalAlphaBacktest=Object.freeze({backtest,runUniverse,simulatePortfolio,benchmarkStats,robustnessMatrix,selectionComparison,riskManagementComparison,outOfSampleValidation,walkForwardValidation,portfolioCapacityComparison,entryStopCapacityComparison});
})(typeof window!=="undefined"?window:globalThis);
