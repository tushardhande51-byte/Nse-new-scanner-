module.exports = async function handler(req, res) {
  const origin = String(req.headers.origin || "");
  if (origin === "https://localhost" || origin === "capacitor://localhost") {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  }
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const symbol = String(req.query.symbol || "").trim().toUpperCase();
  if (!/^[A-Z0-9&._-]{1,30}$/.test(symbol)) {
    return res.status(400).json({ error: "Provide one valid NSE symbol." });
  }

  const apiKey = process.env.DALALOS_API_KEY;
  if (!apiKey) return res.status(503).json({ error: "DalalOS is not configured. Add DALALOS_API_KEY in Vercel Environment Variables." });

  const base = "https://mcp.dalalos.in/v1";
  const headers = { Authorization: `Bearer ${apiKey}`, Accept: "application/json" };
  const get = async (path) => {
    const response = await fetch(base + path, { headers, cache: "no-store" });
    let body;
    try { body = await response.json(); } catch (_) { body = null; }
    if (!response.ok || !body || body.status !== "success" || !body.data) {
      const reason = body && (body.reason_code || body.error);
      const error = new Error(reason || `DalalOS request failed (${response.status})`);
      error.status = response.status;
      error.reason_code = reason || "provider_error";
      throw error;
    }
    return body;
  };

  try {
    const encoded = encodeURIComponent(symbol);
    const results = await Promise.allSettled([
      get(`/stocks/${encoded}/peers`),
      get(`/stocks/${encoded}/financials?period_type=annual&limit=4&statement_type=auto`),
      get(`/stocks/${encoded}/shareholding?limit=1`)
    ]);

    const [peerResult, financialResult, holdingResult] = results;
    const failures = results.filter(x => x.status === "rejected");
    if (failures.length === 3) {
      const first = failures[0].reason || {};
      const status = Number(first.status) || 502;
      return res.status(status >= 400 && status <= 599 ? status : 502).json({
        error: "DalalOS could not return fundamental data for this symbol.",
        reason_code: first.reason_code || "provider_error"
      });
    }

    const peerEnvelope = peerResult.status === "fulfilled" ? peerResult.value : null;
    const financialEnvelope = financialResult.status === "fulfilled" ? financialResult.value : null;
    const holdingEnvelope = holdingResult.status === "fulfilled" ? holdingResult.value : null;
    const peerData = peerEnvelope && peerEnvelope.data || {};
    const financialData = financialEnvelope && financialEnvelope.data || {};
    const holdingData = holdingEnvelope && holdingEnvelope.data || {};

    const peerRows = Array.isArray(peerData.peers) ? peerData.peers : [];
    const subject = peerRows.find(row => row && (row.is_query || String(row.nse_symbol || "").toUpperCase() === symbol)) || null;
    const peerMedian = peerData.peer_medians_ex_query && Object.keys(peerData.peer_medians_ex_query).length
      ? peerData.peer_medians_ex_query : (peerData.peer_medians || {});
    const periods = Array.isArray(financialData.periods) ? financialData.periods : [];
    const holdings = Array.isArray(holdingData.periods) ? holdingData.periods : [];
    const latestHolding = holdings[0] || null;
    const latestPeriod = periods[0] || null;

    const finite = value => typeof value === "number" && Number.isFinite(value) ? value : null;
    const cagr = (newer, older, years) => {
      if (!(Number.isFinite(newer) && Number.isFinite(older)) || newer <= 0 || older <= 0) return null;
      return (Math.pow(newer / older, 1 / years) - 1) * 100;
    };
    const income = p => p && p.income || {};
    const cashFlow = p => p && p.cash_flow || {};
    const revenueNow = finite(income(periods[0]).revenue_from_operations ?? income(periods[0]).revenue);
    const revenueOld = finite(income(periods[3]).revenue_from_operations ?? income(periods[3]).revenue);
    const profitNow = finite(income(periods[0]).net_income_owners ?? income(periods[0]).net_income);
    const profitOld = finite(income(periods[3]).net_income_owners ?? income(periods[3]).net_income);
    const epsNow = finite(income(periods[0]).eps_adjusted ?? income(periods[0]).eps);
    const epsOld = finite(income(periods[3]).eps_adjusted ?? income(periods[3]).eps);
    const yearSpan = periods.length >= 4 && periods[0].period_end && periods[3].period_end
      ? new Date(periods[0].period_end + "T00:00:00Z").getUTCFullYear() - new Date(periods[3].period_end + "T00:00:00Z").getUTCFullYear()
      : null;
    const hasThreeYearWindow = yearSpan === 3;
    const pledgeDisclosed = latestHolding && latestHolding.pledge_disclosed !== false &&
      latestHolding.detail && latestHolding.detail.pledged_pct !== null && latestHolding.detail.pledged_pct !== undefined;

    const values = {
      sales_growth_3y: hasThreeYearWindow ? cagr(revenueNow, revenueOld, 3) : null,
      profit_growth_3y: hasThreeYearWindow ? cagr(profitNow, profitOld, 3) : null,
      eps_growth_3y: hasThreeYearWindow ? cagr(epsNow, epsOld, 3) : null,
      roce: subject ? finite(subject.roce) === null ? null : subject.roce * 100 : null,
      roe: subject ? finite(subject.roe) === null ? null : subject.roe * 100 : null,
      debt_to_equity: subject ? finite(subject.debt_to_equity) : null,
      operating_margin: latestPeriod && latestPeriod.ratios && finite(latestPeriod.ratios.operating_margin) !== null
        ? latestPeriod.ratios.operating_margin * 100 : null,
      fcf_year1: periods.length >= 1 ? finite(cashFlow(periods[0]).free_cash_flow) : null,
      fcf_year2: periods.length >= 2 ? finite(cashFlow(periods[1]).free_cash_flow) : null,
      fcf_year3: periods.length >= 3 ? finite(cashFlow(periods[2]).free_cash_flow) : null,
      promoter_holding: latestHolding ? finite(latestHolding.promoter_pct) : null,
      pledge: pledgeDisclosed ? finite(latestHolding.detail.pledged_pct) : null,
      pe: subject ? finite(subject.pe) : null,
      industry_pe: finite(peerMedian.pe),
      peg: null
    };

    const missing = Object.keys(values).filter(key => values[key] === null);
    const dataDates = {
      financials: financialEnvelope && financialEnvelope.as_of || null,
      shareholding: holdingEnvelope && holdingEnvelope.as_of || null,
      peer_ratios: peerEnvelope && peerEnvelope.as_of || null
    };
    const asOf = Object.values(dataDates).filter(Boolean).sort().pop() || null;
    const cachedAt = [financialEnvelope, holdingEnvelope, peerEnvelope].filter(Boolean).map(x => x.cached_at).filter(Boolean).sort().pop() || null;
    const stale = [financialEnvelope, holdingEnvelope, peerEnvelope].filter(Boolean).some(x => x.stale === true);

    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({
      status: "success",
      symbol,
      company: subject && subject.name || financialData.name || symbol,
      values,
      missing,
      as_of: asOf,
      cached_at: cachedAt,
      stale,
      source: "DalalOS",
      partial_errors: failures.map(x => x.reason && x.reason.reason_code || "provider_error")
    });
  } catch (_) {
    return res.status(502).json({ error: "Unable to retrieve DalalOS fundamental data." });
  }
};
