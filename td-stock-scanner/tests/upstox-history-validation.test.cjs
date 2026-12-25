const test=require("node:test");
const assert=require("node:assert/strict");
const {isValidInstrumentKey,isValidEquityInstrumentKey,isValidDate}=require("../../lib/upstox-history-validation.js");
test("Upstox NSE equity instrument keys accept the literal separator",()=>{
 assert.equal(isValidEquityInstrumentKey("NSE_EQ|INE002A01018"),true);
 assert.equal(isValidEquityInstrumentKey("NSE_EQINE002A01018"),false);
 assert.equal(isValidEquityInstrumentKey("NSE_INDEX|Nifty 50"),false);
});
test("Upstox NSE index instrument keys accept documented index names",()=>{
 assert.equal(isValidInstrumentKey("NSE_INDEX|Nifty 50"),true);
 assert.equal(isValidInstrumentKey("NSE_INDEX|Nifty Bank"),true);
 assert.equal(isValidInstrumentKey("BSE_INDEX|SENSEX"),true);
 assert.equal(isValidInstrumentKey("BSE_INDEXSENSEX"),false);
 assert.equal(isValidInstrumentKey("NSE_INDEXNifty 50"),false);
});
test("Upstox history dates require real YYYY-MM-DD calendar dates",()=>{
 assert.equal(isValidDate("2026-12-23"),true);
 assert.equal(isValidDate("2026-02-30"),false);
 assert.equal(isValidDate("23-12-2026"),false);
 assert.equal(isValidDate("2026/12/23"),false);
});
