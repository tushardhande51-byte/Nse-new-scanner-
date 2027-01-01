(function(root){
 "use strict";
 const finite=v=>v!==null&&v!==undefined&&v!==""&&Number.isFinite(Number(v));
 const validCandle=c=>!!(c&&c.completed!==false&&[c.open,c.high,c.low,c.close,c.volume].every(finite)&&Number(c.open)>0&&Number(c.high)>0&&Number(c.low)>0&&Number(c.close)>0&&Number(c.volume)>=0&&Number(c.high)>=Math.max(Number(c.open),Number(c.close),Number(c.low))&&Number(c.low)<=Math.min(Number(c.open),Number(c.close),Number(c.high)));
 const avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
 function sma(rows,n,key="close"){const a=rows.slice(-n);return a.length===n?avg(a.map(x=>Number(x[key]))):null;}
 function rsi14(rows){
  const changes=[];for(let i=1;i<rows.length;i++)changes.push(Number(rows[i].close)-Number(rows[i-1].close));
  if(changes.length<14)return null;
  let gains=avg(changes.slice(0,14).map(x=>Math.max(0,x))),losses=avg(changes.slice(0,14).map(x=>Math.max(0,-x)));
  for(let i=14;i<changes.length;i++){gains=(gains*13+Math.max(0,changes[i]))/14;losses=(losses*13+Math.max(0,-changes[i]))/14;}
  if(losses===0)return 100;return 100-(100/(1+gains/losses));
 }
 function adx14(rows){
  const dm=[];for(let i=1;i<rows.length;i++){
   const c=rows[i],p=rows[i-1],up=Number(c.high)-Number(p.high),down=Number(p.low)-Number(c.low);
   dm.push({tr:Math.max(Number(c.high)-Number(c.low),Math.abs(Number(c.high)-Number(p.close)),Math.abs(Number(c.low)-Number(p.close))),plus:up>down&&up>0?up:0,minus:down>up&&down>0?down:0});
  }
  if(dm.length<28)return {adx:null,plusDI:null,minusDI:null};
  let tr=dm.slice(0,14).reduce((s,x)=>s+x.tr,0),plus=dm.slice(0,14).reduce((s,x)=>s+x.plus,0),minus=dm.slice(0,14).reduce((s,x)=>s+x.minus,0),dx=[];
  for(let i=14;i<dm.length;i++){
   tr=tr-tr/14+dm[i].tr;plus=plus-plus/14+dm[i].plus;minus=minus-minus/14+dm[i].minus;
   const pdi=tr?100*plus/tr:0,mdi=tr?100*minus/tr:0;dx.push(pdi+mdi?100*Math.abs(pdi-mdi)/(pdi+mdi):0);
  }
  if(dx.length<14)return {adx:null,plusDI:null,minusDI:null};
  let adx=avg(dx.slice(0,14));for(let i=14;i<dx.length;i++)adx=(adx*13+dx[i])/14;
  return {adx,plusDI:tr?100*plus/tr:0,minusDI:tr?100*minus/tr:0};
 }
 function analyze(candles){
  const rows=(candles||[]).filter(validCandle).slice(-260);
  if(rows.length<253)return {eligible:false,status:"INCOMPLETE",reason:"Need 253 completed daily candles",score:null};
  const last=rows[rows.length-1],prior=rows.slice(0,-1),high52=Math.max(...prior.slice(-252).map(x=>Number(x.high)));
  const s20=sma(rows,20),s50=sma(rows,50),s200=sma(rows,200);
  const s20prev=sma(rows.slice(0,-5),20),s50prev=sma(rows.slice(0,-5),50),s200prev=sma(rows.slice(0,-5),200);
  const avgVol=avg(rows.slice(-21,-1).map(x=>Number(x.volume)));
  const volRatio=avgVol>0?Number(last.volume)/avgVol:null;
  const distHigh=(Number(last.close)/high52-1)*100;
  const tr=[];for(let i=1;i<rows.length;i++){const c=rows[i],p=rows[i-1];tr.push(Math.max(c.high-c.low,Math.abs(c.high-p.close),Math.abs(c.low-p.close)));}
  const atr=avg(tr.slice(-14)),atrPct=atr/Number(last.close)*100;
  const priorHigh20=Math.max(...prior.slice(-20).map(x=>Number(x.high)));
  const consolidation=prior.slice(-20),rangePct=(Math.max(...consolidation.map(x=>x.high))-Math.min(...consolidation.map(x=>x.low)))/Number(last.close)*100;
  const avgVolPrev=avg(prior.slice(-20).map(x=>Number(x.volume))),recentVol=avg(prior.slice(-5).map(x=>Number(x.volume)));
  const dryup=avgVolPrev>0&&recentVol/avgVolPrev<=.8;
  const rising=s20>s20prev&&s50>s50prev&&s200>s200prev;
  const trend=last.close>s20&&s20>s50&&s50>s200&&rising;
  const breakout=last.close>high52 || (last.close>priorHigh20&&volRatio>=1.5&&last.close>=high52*.995);
  const near=!breakout&&distHigh<=0&&distHigh>=-3&&last.close>s20&&last.close>s50&&rangePct<=12&&dryup;
  const rsi=rsi14(rows),direction=adx14(rows),adx=direction.adx,plusDI=direction.plusDI,minusDI=direction.minusDI;
  const candleRange=Number(last.high)-Number(last.low),bodyPct=candleRange>0?(Number(last.close)-Number(last.open))/candleRange:0,closePosition=candleRange>0?(Number(last.close)-Number(last.low))/candleRange:0;
  const strongBullishCandle=Number(last.close)>Number(last.open)&&bodyPct>=.55&&closePosition>=.75;
  const momentum=rsi!==null&&rsi>=55&&rsi<=70&&adx!==null&&adx>25&&plusDI>minusDI;
  const volumeConfirmed=volRatio!==null&&volRatio>=1.5;
  const nearSetup=distHigh>=-3&&distHigh<=0&&rangePct<=8&&dryup&&Number(last.close)>s20;
  const bullishChecks=[
   {name:"Trend structure",pass:trend},
   {name:"RSI 55–70",pass:rsi!==null&&rsi>=55&&rsi<=70},
   {name:"ADX >25 and +DI > -DI",pass:adx!==null&&adx>25&&plusDI>minusDI},
   {name:"Strong bullish candle",pass:strongBullishCandle},
   {name:"ATR ≤4%",pass:atrPct<=4},
   {name:"Breakout / near-high + volume",pass:(breakout&&volumeConfirmed)||(nearSetup&&volRatio>=.8)}
  ];
  const bullishPassCount=bullishChecks.filter(x=>x.pass).length;
  const bullishConfirmed=bullishPassCount===6;
  let category=breakout?"FRESH_BREAKOUT":near?"NEAR_BREAKOUT":trend&&distHigh>=-5?"STRONG_TREND":null;
  const factors=[
   {name:"Price above 20 DMA",pass:last.close>s20,points:15},
   {name:"20 DMA above 50 DMA",pass:s20>s50,points:15},
   {name:"50 DMA above 200 DMA",pass:s50>s200,points:15},
   {name:"Moving averages rising",pass:rising,points:10},
   {name:"Near / above 52W high",pass:distHigh>=-3,points:10},
   {name:"Volume confirmation",pass:volumeConfirmed,points:15},
   {name:"Tight consolidation",pass:rangePct<=8,points:10},
   {name:"Low-volume contraction",pass:dryup,points:10},
   {name:"RSI 55-70",pass:rsi!==null&&rsi>=55&&rsi<=70,points:0},
   {name:"ADX above 25 and +DI above -DI",pass:adx!==null&&adx>25&&plusDI>minusDI,points:0},
   {name:"Strong bullish candle close",pass:strongBullishCandle,points:0}
  ];
  const score=factors.slice(0,8).reduce((s,f)=>s+(f.pass?f.points:0),0);
  return {eligible:!!category,category,status:category||"NOT_QUALIFIED",score,symbol:"",close:last.close,high52,distHigh,volumeRatio:volRatio,atrPct,rangePct,s20,s50,s200,breakout,trend,rsi,adx,plusDI,minusDI,strongBullishCandle,bullishConfirmed,momentum,nearSetup,bullishChecks,bullishPassCount,bullishSignal:bullishPassCount===6?"GREEN":bullishPassCount===5?"YELLOW":null,factors,asOf:last.date||last.time||null};
 }
 function classify(rows){return (rows||[]).map(x=>({...analyze(x.candles),symbol:x.symbol,company:x.company,error:x.error||null}));}
 function isCompletedScanSnapshot(snapshot,todayIst){
  if(!snapshot||snapshot.provider!=="UPSTOX"||snapshot.scan_schema_version!==2||snapshot.in_progress===true)return false;
  if(Number(snapshot.scanned)!==500||!Array.isArray(snapshot.diagnostics)||snapshot.diagnostics.length!==500||!Array.isArray(snapshot.rows))return false;
  const updated=Date.parse(snapshot.updated_at||"");if(!Number.isFinite(updated))return false;
  // A verified completed scan remains reusable until the user explicitly taps Rescan.
  return true;
 }
 root.TD52WeekEngine=Object.freeze({analyze,classify,isCompletedScanSnapshot});
})(typeof window!=="undefined"?window:globalThis);
