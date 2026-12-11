/* TD Stock Scanner calculation engine v1
 * Pure calculations only. Feed only licensed, timestamped, completed candles.
 * No network calls, no broker orders, and no fabricated fallback data.
 */
(function (root) {
  "use strict";

  const finite = (v) => typeof v === "number" && Number.isFinite(v);
  const completed = (rows) => Array.isArray(rows) ? rows.filter(x => x && x.completed === true) : [];
  const validCandle = (c) => c && finite(c.open) && finite(c.high) && finite(c.low) &&
    finite(c.close) && finite(c.volume) && c.high >= Math.max(c.open, c.close) &&
    c.low <= Math.min(c.open, c.close) && c.volume >= 0;

  // Trend flip rule: each new candle refreshes its own colour's OPEN reference.
  // A green close above the latest red OPEN is bullish; a red close below the
  // latest green OPEN is bearish. Otherwise the latest state is retained.
  function trendDirection(rows) {
    const candles = completed(rows).filter(validCandle);
    let latestGreenOpen = null, latestRedOpen = null, direction = "NEUTRAL";
    for (const c of candles) {
      if (c.close > c.open) {
        latestGreenOpen = c.open;
        if (latestRedOpen !== null && c.close > latestRedOpen) direction = "BULLISH";
      } else if (c.close < c.open) {
        latestRedOpen = c.open;
        if (latestGreenOpen !== null && c.close < latestGreenOpen) direction = "BEARISH";
      }
    }
    return { direction, candles_used: candles.length,
      latest_green_open: latestGreenOpen, latest_red_open: latestRedOpen };
  }

  function liquidityFromDaily(rows) {
    const candles = completed(rows).filter(validCandle).slice(-20);
    if (candles.length < 20) return { tier: "UNKNOWN", avg_traded_value: null, candles_used: candles.length };
    const avg = candles.reduce((sum, c) => sum + c.close * c.volume, 0) / 20;
    return { tier: avg >= 1e8 ? "HIGH" : avg >= 2e7 ? "MEDIUM" : "LOW",
      avg_traded_value: Math.round(avg), candles_used: 20 };
  }

  function sideOfClose(c, reference) {
    if (!validCandle(c) || !finite(reference)) return "UNKNOWN";
    return c.close > reference ? "ABOVE" : c.close < reference ? "BELOW" : "EQUAL";
  }

  function evaluateSixOfSix(input, requestedDirection) {
    const direction = String(requestedDirection || (input && input.direction) || "UP").trim().toUpperCase();
    if (direction !== "UP" && direction !== "DOWN") throw new Error("Direction must be UP or DOWN");
    const expectedTrend = direction === "UP" ? "BULLISH" : "BEARISH";
    const expectedSide = direction === "UP" ? "ABOVE" : "BELOW";
    const reasons = [];
    const tf = input && input.timeframes ? input.timeframes : {};
    const names = ["monthly", "weekly", "daily", "hourly"];
    const checks = {};
    for (const name of names) {
      const t = trendDirection(tf[name]);
      checks[name] = t.direction === expectedTrend;
      if (t.candles_used < 2) reasons.push(name + ": insufficient completed candles");
    }

    const prevClose = input && input.previousSessionClose;
    const openingExpected = ["09:15", "09:30", "09:45"];
    const opening = completed(input && input.opening15m).filter(validCandle).sort((a,b) => String(a.time).localeCompare(String(b.time)));
    const openingSides = opening.map(c => sideOfClose(c, prevClose));
    const openingTimes = opening.map(c => c.time);
    checks.opening_15m = opening.length === 3 && openingExpected.every((t,i) => openingTimes[i] === t) && openingSides.every(x => x === expectedSide);
    if (!checks.opening_15m) reasons.push("Opening confirmation requires completed 09:15, 09:30 and 09:45 candles, all closing " + (direction === "UP" ? "above" : "below") + " previous session close");

    const latest = completed(input && input.latest15m).filter(validCandle);
    checks.latest_15m = latest.length > 0 && finite(prevClose) && latest.every(c => direction === "UP" ? c.close > prevClose : c.close < prevClose);
    if (!latest.length) reasons.push("Latest completed 15-minute candle data missing");
    else if (!checks.latest_15m) reasons.push("Latest completed 15-minute closes are not all " + (direction === "UP" ? "above" : "below") + " previous session close");

    const score = Object.values(checks).filter(Boolean).length;
    const liq = liquidityFromDaily(input && input.dailyCandles);
    if (liq.tier === "UNKNOWN") reasons.push("Need 20 completed daily candles for liquidity");
    if (liq.tier === "LOW") reasons.push("Average traded value below ₹2 crore; excluded");

    const sessionRvol = input && input.sessionRvol;
    const latestRvol = input && input.latest15mRvol;
    const dayMovePct = input && input.dayMovePct;
    const volumePass = finite(sessionRvol) && sessionRvol >= 1.5;
    const latestVolumePass = finite(latestRvol) && latestRvol >= 0.8;
    const movePass = finite(dayMovePct) && Math.abs(dayMovePct) <= 10;
    if (!volumePass) reasons.push("Session RVOL must be at least 1.5x");
    if (!latestVolumePass) reasons.push("Latest 15-minute RVOL must be at least 0.8x");
    if (!movePass) reasons.push("Absolute day move must not exceed 10%");

    const eligible = score === 6 && liq.tier !== "UNKNOWN" && liq.tier !== "LOW" &&
      volumePass && latestVolumePass && movePass && reasons.length === 0;
    return { direction, score, checks, eligible, liquidity: liq, opening_sides: openingSides,
      volume_checks: { session_rvol: sessionRvol ?? null, session_pass: volumePass,
        latest_15m_rvol: latestRvol ?? null, latest_15m_pass: latestVolumePass,
        day_move_pct: dayMovePct ?? null, move_pass: movePass }, reasons };
  }

  // The reference range uses completed 5m candles from 09:15 through 09:55.
  // Confirmation must be a later completed candle CLOSE beyond the level.
  function evaluateBreakout(rows) {
    const candles = completed(rows).filter(validCandle).sort((a,b) => String(a.time).localeCompare(String(b.time)));
    const expected = ["09:15", "09:20", "09:25", "09:30", "09:35", "09:40", "09:45", "09:50", "09:55"];
    const base = candles.filter(c => typeof c.time === "string" && expected.includes(c.time));
    const later = candles.filter(c => typeof c.time === "string" && c.time > "09:55");
    const baseTimes = new Set(base.map(c => c.time));
    if (!expected.every(t => baseTimes.has(t)) || !later.length) return { status: "INSUFFICIENT_DATA", reason: "Need all 9 completed 5-minute candles from 09:15 to 09:55 and a later completed candle" };
    const high = Math.max(...base.map(c => c.high));
    const low = Math.min(...base.map(c => c.low));
    const up = later.find(c => c.close > high);
    const down = later.find(c => c.close < low);
    return { status: up ? "BULLISH_CONFIRMED" : down ? "BEARISH_CONFIRMED" : "NO_CLOSE_CONFIRMATION",
      reference_high: high, reference_low: low,
      confirmation: up ? { direction: "UP", time: up.time, close: up.close } :
        down ? { direction: "DOWN", time: down.time, close: down.close } : null };
  }

  function evaluateFundamentals(f) {
    const rules = {
      sales_growth_3y: finite(f.sales_growth_3y) && f.sales_growth_3y > 15,
      profit_growth_3y: finite(f.profit_growth_3y) && f.profit_growth_3y > 15,
      eps_growth_3y: finite(f.eps_growth_3y) && f.eps_growth_3y > 15,
      roce: finite(f.roce) && f.roce > 15,
      roe: finite(f.roe) && f.roe > 15,
      debt_to_equity: finite(f.debt_to_equity) && f.debt_to_equity < 0.5,
      operating_margin: finite(f.operating_margin) && f.operating_margin > 10,
      positive_fcf_3y: Array.isArray(f.free_cash_flow_3y) && f.free_cash_flow_3y.length === 3 && f.free_cash_flow_3y.every(x => finite(x) && x > 0),
      promoter_holding: finite(f.promoter_holding) && f.promoter_holding > 35,
      pledge: finite(f.pledge) && f.pledge < 5,
      valuation: (finite(f.pe) && finite(f.industry_pe) && f.pe < f.industry_pe) || (finite(f.peg) && f.peg < 1.5)
    };
    // Report missing source fields using the input schema (FCF is an array).
    const missing = [];
    const requiredInputs = [
      "sales_growth_3y", "profit_growth_3y", "eps_growth_3y", "roce", "roe",
      "debt_to_equity", "operating_margin", "free_cash_flow_3y",
      "promoter_holding", "pledge"
    ];
    for (const key of requiredInputs) {
      const value = f[key];
      if (key === "free_cash_flow_3y") {
        if (!Array.isArray(value) || value.length !== 3 || value.some(x => !finite(x))) missing.push(key);
      } else if (!finite(value)) {
        missing.push(key);
      }
    }
    if (!(finite(f.pe) && finite(f.industry_pe)) && !finite(f.peg)) missing.push("pe/industry_pe or peg");
    const passed = Object.values(rules).filter(Boolean).length;
    return { passed, total: Object.keys(rules).length, eligible: passed === 11,
      rules, missing_inputs: missing };
  }


  // Positional long-only screen (5–20 trading day horizon).
  // Six explicit checks; Weekly and Daily trend are mandatory regardless of score.
  function evaluatePositional(input) {
    const daily = completed(input && input.dailyCandles).filter(validCandle);
    const weekly = completed(input && input.weeklyCandles).filter(validCandle);
    const current = daily[daily.length - 1];
    const close = current ? current.close : null;
    const avg = (n) => daily.length >= n ? daily.slice(-n).reduce((s,c)=>s+c.close,0)/n : null;
    const sma20=avg(20), sma50=avg(50);
    const weeklyTrend=trendDirection(weekly), dailyTrend=trendDirection(daily);
    const turnover=liquidityFromDaily(daily);
    const latestVol=daily.length>=21?daily[daily.length-1].volume:null;
    const avgVol=daily.length>=21?daily.slice(-21,-1).reduce((s,c)=>s+c.volume,0)/20:null;
    const checks={
      weekly_bullish:weeklyTrend.direction==="BULLISH",
      daily_bullish:dailyTrend.direction==="BULLISH",
      close_above_sma20:finite(close)&&finite(sma20)&&close>sma20,
      close_above_sma50:finite(close)&&finite(sma50)&&close>sma50,
      liquidity_at_least_2cr:turnover.tier==="HIGH"||turnover.tier==="MEDIUM",
      volume_at_least_1_2x:finite(latestVol)&&finite(avgVol)&&avgVol>0&&latestVol/avgVol>=1.2
    };
    const score=Object.values(checks).filter(Boolean).length;
    const missing=[];
    if(daily.length<50)missing.push("50 completed daily candles required");
    if(weekly.length<2)missing.push("At least 2 completed weekly candles required");
    if(turnover.tier==="UNKNOWN")missing.push("20 completed daily candles required for liquidity");
    if(!finite(latestVol)||!finite(avgVol)||avgVol<=0)missing.push("Volume history unavailable");
    const atr=finite(input&&input.atr14)?input.atr14:null;
    const stop=finite(close)&&finite(atr)&&atr>0?close-2*atr:null;
    const riskPct=finite(stop)&&close>0?(close-stop)/close*100:null;
    const mandatory=checks.weekly_bullish&&checks.daily_bullish;
    return {score,total:6,checks,mandatory_trend_pass:mandatory,
      eligible:mandatory&&score>=5&&missing.length===0,
      risk_pct:riskPct,risk_bucket:riskPct===null?"UNKNOWN":riskPct>10?"HIGH_RISK":"NORMAL",
      missing_inputs:missing};
  }

  // EOD swing candidate: completed Monthly/Weekly/Daily alignment + liquidity.
  function evaluateSwing(input) {
    const periods=input&&input.timeframes||{};
    const monthly=trendDirection(periods.monthly),weekly=trendDirection(periods.weekly),daily=trendDirection(periods.daily);
    const liquidity=liquidityFromDaily(input&&input.dailyCandles);
    const checks={monthly_bullish:monthly.direction==="BULLISH",
      weekly_bullish:weekly.direction==="BULLISH",daily_bullish:daily.direction==="BULLISH",
      liquidity_pass:liquidity.tier==="HIGH"||liquidity.tier==="MEDIUM"};
    const missing=[];
    for(const [name,result] of Object.entries({monthly,weekly,daily}))if(result.candles_used<2)missing.push(name+" timeframe needs at least 2 completed candles");
    if(liquidity.tier==="UNKNOWN")missing.push("20 completed daily candles required for liquidity");
    const score=Object.values(checks).filter(Boolean).length;
    return {score,total:4,checks,eligible:score===4&&missing.length===0,
      liquidity,missing_inputs:missing};
  }

  // MTF estimate: transparent simple-interest funding and user-supplied total charges.
  // This is an estimate, not a broker quote; taxes/charges must be entered by the user.
  function calculateMtf(input) {
    const fields=["quantity","entryPrice","exitPrice","ownCapital","fundingRatePct","holdingDays","otherCharges"];
    const missing=fields.filter(k=>!finite(input&&input[k]));
    if(missing.length)return {valid:false,missing_inputs:missing};
    const {quantity,entryPrice,exitPrice,ownCapital,fundingRatePct,holdingDays,otherCharges}=input;
    if(quantity<=0||entryPrice<=0||exitPrice<=0||ownCapital<0||fundingRatePct<0||holdingDays<0||otherCharges<0)
      return {valid:false,error:"Quantity/prices must be positive; capital, rate, days and charges cannot be negative."};
    const buyValue=quantity*entryPrice, sellValue=quantity*exitPrice;
    const borrowed=Math.max(0,buyValue-ownCapital);
    const funding=borrowed*fundingRatePct/100*holdingDays/365;
    const gross=sellValue-buyValue;
    const net=gross-funding-otherCharges;
    const stop=input.stopLossPrice;
    const risk=finite(stop)&&stop<entryPrice?(entryPrice-stop)*quantity:null;
    return {valid:true,buy_value:buyValue,sell_value:sellValue,borrowed_amount:borrowed,
      funding_cost:funding,other_charges:otherCharges,gross_pnl:gross,estimated_net_pnl:net,
      return_on_own_capital_pct:ownCapital>0?net/ownCapital*100:null,
      stop_loss_risk:risk,risk_reward:risk&&risk>0?Math.abs(net)/risk:null,
      disclaimer:"Estimate only. Enter actual broker funding rate and all brokerage/taxes/charges; verify current broker terms."};
  }
  root.TDScannerEngine = Object.freeze({ trendDirection, liquidityFromDaily,
    evaluateSixOfSix, evaluateBreakout, evaluateFundamentals, evaluatePositional, evaluateSwing, calculateMtf });
})(typeof window !== "undefined" ? window : globalThis);
