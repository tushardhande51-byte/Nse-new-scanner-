"use strict";
function isValidInstrumentKey(value){
 return /^(?:NSE_EQ\|[A-Z0-9]+|NSE_INDEX\|[A-Za-z0-9 .&_-]+|BSE_INDEX\|[A-Za-z0-9 .&_-]+)$/.test(String(value||""));
}
function isValidEquityInstrumentKey(value){
 return /^NSE_EQ\|[A-Z0-9]+$/.test(String(value||""));
}
function isValidDate(value){
 const text=String(value||"");
 const parsed=new Date(text+"T00:00:00Z");
 return /^\d{4}-\d{2}-\d{2}$/.test(text)&&!Number.isNaN(parsed.getTime())&&parsed.toISOString().slice(0,10)===text;
}
module.exports={isValidInstrumentKey,isValidEquityInstrumentKey,isValidDate};
