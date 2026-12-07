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

  function evaluateSixOfSix(input) {
    const reasons = [];
    const tf = input && input.timeframes ? input.timeframes : {};
    const names = ["monthly", "weekly", "daily", "hourly"];
    const checks = {};
    for (const name of names) {
      const t = trendDirection(tf[name]);
      checks[name] = t.direction === "BULLISH";
      if (t.candles_used < 2) reasons.push(name + ": insufficient completed candles");
    }

    const prevClose = input && input.previousSessionClose;
    const openingExpected = ["09:15", "09:30", "09:45"];
    const opening = completed(input && input.opening15m).filter(validCandle).sort((a,b) => String(a.time).localeCompare(String(b.time)));
    const openingSides = opening.map(c => sideOfClose(c, prevClose));
    const openingTimes = opening.map(c => c.time);
    checks.opening_15m = opening.length === 3 && openingExpected.every((t,i) => openingTimes[i] === t) && openingSides.every(x => x === "ABOVE");
    if (!checks.opening_15m) reasons.push("Opening confirmation requires completed 09:15, 09:30 and 09:45 candles, all closing above previous session close");

    const latest = completed(input && input.latest15m).filter(validCandle);
    checks.latest_15m = latest.length > 0 && latest.every(c => c.close > prevClose);
    if (!latest.length) reasons.push("Latest completed 15-minute candle data missing");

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
    return { score, checks, eligible, liquidity: liq, opening_sides: openingSides,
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

  root.TDScannerEngine = Object.freeze({ trendDirection, liquidityFromDaily,
    evaluateSixOfSix, evaluateBreakout, evaluateFundamentals });
})(typeof window !== "undefined" ? window : globalThis);
