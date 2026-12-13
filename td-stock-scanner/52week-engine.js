(function(root){
 "use strict";
 const finite=v=>Number.isFinite(Number(v));
 const avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:null;
 function sma(rows,n,key="close"){const a=rows.slice(-n);return a.length===n?avg(a.map(x=>Number(x[key]))):null;}
 function analyze(candles){
  const rows=(candles||[]).filter(c=>c&&c.completed!==false&&[c.open,c.high,c.low,c.close,c.volume].every(finite)).slice(-260);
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
  const avgVolPrev=avg(prior.slice(-20).map(x=>Number(x.volume)));
  const recentVol=avg(prior.slice(-5).map(x=>Number(x.volume)));
  const dryup=avgVolPrev>0&&recentVol/avgVolPrev<=.8;
  const rising=s20>s20prev&&s50>s50prev&&s200>s200prev;
  const trend=last.close>s20&&s20>s50&&s50>s200&&rising;
  const breakout=last.close>high52 || (last.close>priorHigh20&&volRatio>=1.5&&last.close>=high52*.995);
  const near=!breakout&&distHigh<=0&&distHigh>=-3&&last.close>s20&&last.close>s50&&rangePct<=12&&dryup;
  let category=breakout?"FRESH_BREAKOUT":near?"NEAR_BREAKOUT":trend&&distHigh>=-5?"STRONG_TREND":null;
  const factors=[
   {name:"Price above 20 DMA",pass:last.close>s20,points:15},
   {name:"20 DMA above 50 DMA",pass:s20>s50,points:15},
   {name:"50 DMA above 200 DMA",pass:s50>s200,points:15},
   {name:"Moving averages rising",pass:rising,points:10},
   {name:"Near / above 52W high",pass:distHigh>=-3,points:10},
   {name:"Volume confirmation",pass:volRatio>=1.5,points:15},
   {name:"Tight consolidation",pass:rangePct<=8,points:10},
   {name:"Low-volume contraction",pass:dryup,points:10}
  ];
  const score=factors.reduce((s,f)=>s+(f.pass?f.points:0),0);
  return {eligible:!!category,category,status:category||"NOT_QUALIFIED",score,symbol:"",close:last.close,high52,distHigh,volumeRatio:volRatio,atrPct,rangePct,s20,s50,s200,breakout,trend,factors,asOf:last.date||last.time||null};
 }
 function classify(rows){return (rows||[]).map(x=>({...analyze(x.candles),symbol:x.symbol,company:x.company,error:x.error||null}));}
 root.TD52WeekEngine=Object.freeze({analyze,classify});
})(typeof window!=="undefined"?window:globalThis);
