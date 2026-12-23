"use strict";
function isValidInstrumentKey(value){
 return /^(?:NSE_EQ\|[A-Z0-9]+|NSE_INDEX\|[A-Za-z0-9 .&_-]+)$/.test(String(value||""));
}
function isValidEquityInstrumentKey(value){
 return /^NSE_EQ\|[A-Z0-9]+$/.test(String(value||""));
}
function isValidDate(value){
 const text=String(value||"");
 return /^\d{4}-\d{2}-\d{2}$/.test(text)&&!Number.isNaN(Date.parse(text+"T00:00:00Z"));
}
module.exports={isValidInstrumentKey,isValidEquityInstrumentKey,isValidDate};
