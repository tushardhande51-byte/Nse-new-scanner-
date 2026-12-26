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
 function withAtrStop(rows,trade,multiple){
  if(!(multiple>0))return {...trade,exitReason:"TIME_EXIT"};
  const signalIndex=rows.findIndex(r=>String(r.date)===String(trade.signalDate)),entryIndex=rows.findIndex(r=>String(r.date)===String(trade.entryDate)),plannedExitIndex=rows.findIndex(r=>String(r.date)===String(trade.exitDate)),atr=signalIndex>=0?atrAtSignal(rows,signalIndex):null;
  if(atr===null||entryIndex<0||plannedExitIndex<entryIndex||!(Number(trade.entryPrice)>0))return {...trade,exitReason:"TIME_EXIT",stopUnavailable:true};
  const stop=Number(trade.entryPrice)-atr*multiple;if(!(stop>0))return {...trade,exitReason:"TIME_EXIT",stopUnavailable:true};
  for(let i=entryIndex;i<=plannedExitIndex;i++){const row=rows[i],open=Number(row.open),low=Number(row.low);if(open<=stop||low<=stop){const fill=open<=stop?open:stop;return {...trade,plannedExitDate:trade.exitDate,plannedExitPrice:trade.exitPrice,exitDate:row.date,exitPrice:fill,exitReason:"ATR_STOP",stopLossPrice:stop,atrAtSignal:atr,stopAtrMultiple:multiple};}}
  return {...trade,exitReason:"TIME_EXIT",stopLossPrice:stop,atrAtSignal:atr,stopAtrMultiple:multiple};
 }
 function simulatePortfolio(candlesBySymbol,trades,options){
  options=options||{};
  const startingCapital=finite(options.startingCapital)??100000;
  const maxPositions=Math.floor(finite(options.maxPositions)??5);
  const costBps=finite(options.roundTripCostBps)??30;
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
  let cash=startingCapital,peak=startingCapital,maxDrawdown=0,skipped=0,skippedCapacity=0,skippedCapital=0;
  const open=new Map(),closed=[],equityCurve=[];
  for(const day of orderedDates){
   // Exit positions before processing today's entries so released capital can be reused.
   for(const [symbol,pos] of Array.from(open.entries())){
    if(pos.trade.exitDate!==day)continue;
    const exitPrice=finite(pos.trade.exitPrice);
    if(exitPrice===null||exitPrice<=0)continue;
    const grossPnl=pos.quantity*(exitPrice-pos.entryPrice),cost=pos.notional*costRate;
    const netPnl=grossPnl-cost;
    cash+=pos.notional+netPnl;
    closed.push({...pos.trade,quantity:pos.quantity,allocatedCapital:pos.notional,netPnl,netReturnPct:pos.notional?netPnl/pos.notional*100:0});
    open.delete(symbol);
   }
   for(const trade of entryEvents.get(day)||[]){
    const symbol=String(trade.symbol||"");
    if(!symbol||open.has(symbol))continue;
    if(open.size>=maxPositions){skipped++;skippedCapacity++;continue;}
    const currentEquity=cash+Array.from(open.entries()).reduce((sum,[s,p])=>sum+p.quantity*(priceMaps[s].get(day)||p.lastPrice)-p.notional*costRate,0);
    const targetAllocation=currentEquity/maxPositions;
    const allocation=Math.min(cash,targetAllocation);
    const entryPrice=finite(trade.entryPrice);
    const quantity=entryPrice>0?Math.floor(allocation/entryPrice):0;
    if(quantity<1){skipped++;skippedCapital++;continue;}
    const notional=quantity*entryPrice;
    cash-=notional;
    const position={trade,entryPrice,quantity,notional,lastPrice:entryPrice};open.set(symbol,position);
    if(trade.exitDate===day){const exitPrice=finite(trade.exitPrice);if(exitPrice!==null&&exitPrice>0){const grossPnl=quantity*(exitPrice-entryPrice),cost=notional*costRate,netPnl=grossPnl-cost;cash+=notional+netPnl;closed.push({...trade,quantity,allocatedCapital:notional,netPnl,netReturnPct:notional?netPnl/notional*100:0});open.delete(symbol);}}
   }
   let equity=cash;
   for(const [symbol,pos] of open.entries()){
    const close=priceMaps[symbol].get(day);
    if(Number.isFinite(close)&&close>0)pos.lastPrice=close;
    equity+=pos.quantity*pos.lastPrice-pos.notional*costRate;
   }
   peak=Math.max(peak,equity);
   maxDrawdown=Math.max(maxDrawdown,peak>0?(peak-equity)/peak*100:0);
   equityCurve.push({date:day,equity});
  }
  // Any unclosed position indicates missing exit-date data; value it at its last available close and report it as open.
  let endingEquity=cash;
  for(const [symbol,pos] of open.entries())endingEquity+=pos.quantity*pos.lastPrice-pos.notional*costRate;
  const returns=closed.map(t=>t.netReturnPct),totalReturnPct=(endingEquity/startingCapital-1)*100;
  const firstDate=orderedDates[0],lastDate=orderedDates[orderedDates.length-1];
  const spanDays=firstDate&&lastDate?Math.max(1,(Date.parse(lastDate+"T00:00:00Z")-Date.parse(firstDate+"T00:00:00Z"))/86400000):0;
  const cagrPct=spanDays>0&&endingEquity>0?(Math.pow(endingEquity/startingCapital,365.25/spanDays)-1)*100:null;
  return {startingCapital,endingEquity,totalReturnPct,cagrPct,maxDrawdownPct:maxDrawdown,stopAtrMultiple:stopMultiple,stopHits:closed.filter(t=>t.exitReason==="ATR_STOP").length,stopUnavailable:allTrades.filter(t=>t.stopUnavailable).length,executedTrades:closed.length,skippedTrades:skipped,skippedCapacity,skippedCapital,openPositions:open.size,winRatePct:returns.length?returns.filter(x=>x>0).length/returns.length*100:null,avgTradeReturnPct:returns.length?returns.reduce((a,b)=>a+b,0)/returns.length:null,bestTradePct:returns.length?Math.max(...returns):null,worstTradePct:returns.length?Math.min(...returns):null,equityCurve,closedTrades:closed};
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
 function riskManagementComparison(candlesBySymbol,options){
  options=options||{};const costs=Array.isArray(options.costLevels)?options.costLevels:[30,50,75],maxPositions=Math.floor(finite(options.maxPositions)??5),startingCapital=finite(options.startingCapital)??100000,stopLevels=Array.isArray(options.stopLevels)?options.stopLevels:[null,1.5,2,2.5];
  const universe=runUniverse(candlesBySymbol,{roundTripCostBps:30,startingCapital,maxPositions}),trades=universe.horizons[20].trades,rows=[];
  for(const costBps of costs)for(const stopAtrMultiple of stopLevels){const portfolio=simulatePortfolio(candlesBySymbol,trades,{roundTripCostBps:costBps,startingCapital,maxPositions,selectionMode:"RANKED",...(stopAtrMultiple?{stopAtrMultiple}:{})});rows.push({costBps,days:20,maxPositions,stopAtrMultiple,portfolio});}
  return {startingCapital,maxPositions,costLevels:costs,stopLevels,signals:trades.length,rows,methodology:"Method B historical technical ranking; 20-session planned exit. ATR(14) is simple average true range through signal date only. Stop is entry open minus 1.5x/2x/2.5x ATR. If session open gaps below stop, fill at open; otherwise if session low touches stop, fill at stop. Stop checked from entry session onward. Technical-only proxy, not full Global Alpha or live recommendation."};
 }
 function outOfSampleValidation(candlesBySymbol,options){
  options=options||{};
  const costs=Array.isArray(options.costLevels)?options.costLevels:[30,50,75];
  const stopLevels=Array.isArray(options.stopLevels)?options.stopLevels:[null,1.5,2,2.5];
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
  const stopLevels=Array.isArray(options.stopLevels)?options.stopLevels:[null,2.5];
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
    if(result.status==="COMPLETE")trades.push(...result.horizons[20].trades.map(t=>({...t,symbol})));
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
  const positions=Array.isArray(options.positionLevels)?options.positionLevels:[3,5,8,10];
  const stopLevels=Array.isArray(options.stopLevels)?options.stopLevels:[null,2.5];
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
    const portfolio=simulatePortfolio(eligible,trades,{roundTripCostBps:costBps,startingCapital,maxPositions,selectionMode:"RANKED",startDate:win.from,endDate:win.to,...(stopAtrMultiple?{stopAtrMultiple}:{})});
    rows.push({window:win.id,from:win.from,to:win.to,trainingSessions:win.trainingSessions,testSessions:win.testSessions,maxPositions,costBps,stopAtrMultiple,signals:trades.length,eligibleSymbols:Object.keys(eligible).length,excludedSymbols:excluded.length,portfolio});
   }
  }
  return {status:"COMPLETE",method:"EXPANDING_40_60_THREE_WINDOWS",sessions:dates.length,windows,rows,positionLevels:positions,costLevels:costs,stopLevels,startingCapital,methodology:"Capacity comparison reuses the same three chronological test windows and the same Method B ranked 20-session signal set within each window for every configuration. Only max positions, transaction cost and stop rule change. Capital resets to startingCapital per window and per configuration. No current/future fundamentals are used. Retrospective research, not a pristine independent test or live recommendation."};
 }

 function mtfOrderCharges(notional,isBuy){
  const value=Math.max(0,Number(notional)||0),brokerage=Math.min(20,value*.003),exchange=value*.0000307, sebi=value*.000001;
  const stt=value*.001,stamp=isBuy?value*.00015:0,gst=(brokerage+exchange+sebi)*.18;
  return {brokerage,exchange,sebi,stt,stamp,gst,total:brokerage+exchange+sebi+stt+stamp+gst};
 }
 function mtfPortfolioComparison(candlesBySymbol,options){
  options=options||{};
  const startingCapital=finite(options.startingCapital)??30000;
  const positions=Array.isArray(options.positionLevels)?options.positionLevels:[3,8];
  const marginPct=finite(options.marginPct)??50;
  const stopMultiple=finite(options.stopAtrMultiple)??2.5;
  const interestDaily=finite(options.interestDailyPct)??.04;
  const symbols=Object.keys(candlesBySymbol||{}),dateSet=new Set();
  for(const symbol of symbols)validRows(candlesBySymbol[symbol]).forEach(row=>dateSet.add(String(row.date)));
  const dates=Array.from(dateSet).sort();
  if(dates.length<60)return {status:"INSUFFICIENT_DATA",reason:"At least 60 distinct daily sessions are required for the MTF 20-session test.",rows:[],sessions:dates.length};
  if(startingCapital<1000||marginPct<10||marginPct>90||interestDaily<0||interestDaily>.2)return {status:"INVALID_OPTIONS",reason:"Check capital, MTF margin contribution (10–90%) and daily interest assumptions.",rows:[]};
  const firstTestIndex=Math.floor(dates.length*.40),remaining=dates.length-firstTestIndex,windowSize=Math.floor(remaining/3);
  const windows=[];
  if(windowSize>=21){for(let w=0;w<3;w++){const a=firstTestIndex+w*windowSize,b=w===2?dates.length-1:firstTestIndex+(w+1)*windowSize-1;windows.push({id:w+1,from:dates[a],to:dates[b],testSessions:b-a+1});}}
  else windows.push({id:1,from:dates[0],to:dates[dates.length-1],testSessions:dates.length});
  const rows=[];
  for(const win of windows){
   const eligible={},trades=[],excluded=[];
   for(const symbol of symbols){
    const candles=validRows(candlesBySymbol[symbol]),bars=candles.filter(r=>String(r.date)>=win.from&&String(r.date)<=win.to).length;
    if(candles.filter(r=>String(r.date)<win.from).length<40||bars<21){excluded.push(symbol);continue;}
    eligible[symbol]=candles;
    const result=backtest(candles,{roundTripCostBps:0,signalStartDate:win.from,signalEndDate:win.to});
    if(result.status==="COMPLETE")trades.push(...result.horizons[20].trades.map(t=>({...t,symbol})));
   }
   for(const maxPositions of positions){
    const events=new Map(),priceMaps={},rowsBySymbol={};
    Object.keys(eligible).forEach(symbol=>{rowsBySymbol[symbol]=validRows(eligible[symbol]);priceMaps[symbol]=new Map(rowsBySymbol[symbol].map(r=>[String(r.date),r]));});
    const adjusted=trades.map(t=>stopMultiple>0?withAtrStop(rowsBySymbol[t.symbol]||[],t,stopMultiple):{...t,exitReason:"TIME_EXIT"});
    adjusted.sort((a,b)=>String(a.entryDate).localeCompare(String(b.entryDate))||(finite(b.historicalRankScore)??-1)-(finite(a.historicalRankScore)??-1)||String(a.symbol).localeCompare(String(b.symbol)));
    adjusted.forEach(t=>{if(!events.has(t.entryDate))events.set(t.entryDate,[]);events.get(t.entryDate).push(t);});
    let cash=startingCapital,peak=startingCapital,maxDD=0,skipped=0,executed=0,totalInterest=0,totalCharges=0,totalBrokerage=0,totalPledge=0,totalStatutory=0;
    const open=new Map(),closed=[],curve=[];
    const windowDates=dates.filter(d=>d>=win.from&&d<=win.to);
    for(const day of windowDates){
     for(const [symbol,p] of Array.from(open.entries())){
      if(p.trade.exitDate!==day)continue;
      const exit=finite(p.trade.exitPrice);if(!(exit>0))continue;
      const sellValue=p.quantity*exit,days=Math.max(0,Math.round((Date.parse(day+"T00:00:00Z")-Date.parse(p.trade.entryDate+"T00:00:00Z"))/86400000));
      const interest=p.funded*interestDaily/100*days,sellFees=mtfOrderCharges(sellValue,false),unpledge=15*1.18,exitFees=sellFees.total+unpledge+interest;
      const fees=p.entryCharges+exitFees,netPnl=sellValue-p.notional-fees;
      cash+=p.margin+(sellValue-p.notional)-exitFees;
      totalInterest+=interest;totalCharges+=exitFees;totalBrokerage+=sellFees.brokerage;totalPledge+=unpledge;totalStatutory+=sellFees.stt+sellFees.stamp+sellFees.exchange+sellFees.sebi+sellFees.gst;
      closed.push({...p.trade,quantity:p.quantity,notional:p.notional,marginUsed:p.margin,fundedAmount:p.funded,interestDays:days,interestCost:interest,charges:fees,netPnl,netReturnOnMarginPct:p.margin?netPnl/p.margin*100:0});
      open.delete(symbol);executed++;
     }
     for(const trade of events.get(day)||[]){
      const symbol=trade.symbol;if(open.has(symbol)||open.size>=maxPositions) {skipped++;continue;}
      const entry=finite(trade.entryPrice);if(!(entry>0))continue;
      const equity=cash+Array.from(open.values()).reduce((sum,p)=>{const row=priceMaps[p.trade.symbol].get(day),mark=row?Number(row.close):p.lastPrice;const accrued=p.funded*interestDaily/100*Math.max(0,Math.round((Date.parse(day+"T00:00:00Z")-Date.parse(p.trade.entryDate+"T00:00:00Z"))/86400000));return sum+p.quantity*mark-p.funded-accrued;},0);
      const targetMargin=equity/maxPositions,desiredNotional=targetMargin/(marginPct/100),qty=Math.floor(desiredNotional/entry);
      if(qty<1){skipped++;continue;}
      const notional=qty*entry,margin=notional*marginPct/100,funded=notional-margin,buyFees=mtfOrderCharges(notional,true),pledge=15*1.18,entryCharges=buyFees.total+pledge;
      if(margin+entryCharges>cash){skipped++;continue;}
      cash-=margin+entryCharges;totalCharges+=entryCharges;totalBrokerage+=buyFees.brokerage;totalPledge+=pledge;totalStatutory+=buyFees.stt+buyFees.stamp+buyFees.exchange+buyFees.sebi+buyFees.gst;
      open.set(symbol,{trade,quantity:qty,notional,margin,funded,lastPrice:entry,entryCharges});
     }
     let equity=cash;
     for(const p of open.values()){const row=priceMaps[p.trade.symbol].get(day);if(row)p.lastPrice=Number(row.close);const days=Math.max(0,Math.round((Date.parse(day+"T00:00:00Z")-Date.parse(p.trade.entryDate+"T00:00:00Z"))/86400000));const accrued=p.funded*interestDaily/100*days;equity+=p.quantity*p.lastPrice-p.funded-accrued;}
     peak=Math.max(peak,equity);maxDD=Math.max(maxDD,peak>0?(peak-equity)/peak*100:0);curve.push({date:day,equity});
    }
    let ending=cash;
    for(const p of open.values()){const days=Math.max(0,Math.round((Date.parse(win.to+"T00:00:00Z")-Date.parse(p.trade.entryDate+"T00:00:00Z"))/86400000));ending+=p.quantity*p.lastPrice-p.funded-p.funded*interestDaily/100*days;}
    const totalReturnPct=(ending/startingCapital-1)*100;
    rows.push({window:win.id,from:win.from,to:win.to,testSessions:win.testSessions,maxPositions,marginPct,interestDailyPct:interestDaily,stopAtrMultiple:stopMultiple,signals:trades.length,eligibleSymbols:Object.keys(eligible).length,excludedSymbols:excluded.length,executedTrades:executed,skippedTrades:skipped,openPositions:open.size,startingCapital,endingEquity:ending,totalReturnPct,maxDrawdownPct:maxDD,totalInterest,totalCharges,totalBrokerage,totalPledge,totalStatutory,winRatePct:closed.length?closed.filter(t=>t.netPnl>0).length/closed.length*100:null,closedTrades:closed,equityCurve:curve});
   }
  }
  return {status:"COMPLETE",method:"MTF_20_SESSION_METHOD_B",startingCapital,marginPct,interestDailyPct:interestDaily,stopAtrMultiple:stopMultiple,positionLevels:positions,windows,rows,assumptions:{marginPct:"Scenario input: investor contribution percentage, not a live Zerodha symbol-specific margin quote.",eligibility:"Historical universe symbols are assumed MTF-eligible for this simulation; verify each symbol in Kite before any order.",interest:"0.04% per calendar day on funded amount, counted from T+1 through sale date using calendar-day difference.",brokerage:"₹20 or 0.3% per executed order, whichever is lower.",pledge:"₹15 + GST per ISIN on entry and exit, one purchase lot per symbol in this model.",statutory:"Illustrative NSE equity STT, stamp duty, transaction, SEBI and GST rates; verify contract note for exact current charges.",execution:"20-session planned exit or 2.5× ATR stop; entry next session open; no leverage beyond the marginPct assumption; no forced square-off charge modelled."}};
 }
 root.TDGlobalAlphaBacktest=Object.freeze({backtest,runUniverse,simulatePortfolio,benchmarkStats,robustnessMatrix,selectionComparison,riskManagementComparison,outOfSampleValidation,walkForwardValidation,portfolioCapacityComparison,mtfPortfolioComparison});
})(typeof window!=="undefined"?window:globalThis);
