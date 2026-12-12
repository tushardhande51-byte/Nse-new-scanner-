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
    const holdingPayload = holdingEnvelope && holdingEnvelope.data || {};
    const holdingData = holdingPayload.data && typeof holdingPayload.data === "object" ? holdingPayload.data : holdingPayload;

    const peerRows = Array.isArray(peerData.peers) ? peerData.peers : [];
    const subject = peerRows.find(row => row && (row.is_query || String(row.nse_symbol || "").toUpperCase() === symbol)) || null;
    const peerMedian = peerData.peer_medians_ex_query && Object.keys(peerData.peer_medians_ex_query).length
      ? peerData.peer_medians_ex_query : (peerData.peer_medians || {});
    const periods = Array.isArray(financialData.periods) ? financialData.periods : [];
    const holdings = Array.isArray(holdingData.periods) ? holdingData.periods : (Array.isArray(holdingData.rows) ? holdingData.rows : []);
    const latestHolding = holdings[0] || (holdingData.latest ? {
      period_end: holdingData.latest.promoter_pct && holdingData.latest.promoter_pct.period_end || null,
      promoter_pct: holdingData.latest.promoter_pct && holdingData.latest.promoter_pct.value,
      detail: { pledged_pct: holdingData.latest.pledged_pct && holdingData.latest.pledged_pct.value }
    } : null);
    const companyType = String(financialData.company_type || (subject && subject.company_type) || "").toLowerCase();
    const isFinancialCompany = /bank|nbfc|insur|financial institution/.test(companyType);

    const finite = value => value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value)) ? Number(value) : null;
    const growthPct = item => item && finite(item.cagr_3y) !== null ? item.cagr_3y * 100 : null;
    const cashFlow = p => p && p.cash_flow || {};
    const pledge = latestHolding && latestHolding.detail ? finite(latestHolding.detail.pledged_pct) : null;
    const values = {
      sales_growth_3y: growthPct((financialData.growth && (financialData.growth.revenue_from_operations || financialData.growth.revenue)) || null),
      profit_growth_3y: growthPct(financialData.growth && financialData.growth.net_income),
      eps_growth_3y: growthPct(financialData.growth && financialData.growth.eps),
      roce: !isFinancialCompany && subject ? (finite(subject.roce) === null ? null : subject.roce * 100) : null,
      roe: subject ? (finite(subject.roe) === null ? null : subject.roe * 100) : null,
      debt_to_equity: !isFinancialCompany && subject ? finite(subject.debt_to_equity) : null,
      operating_margin: !isFinancialCompany && periods[0] && periods[0].ratios
        ? (finite(periods[0].ratios.operating_margin) === null ? null : periods[0].ratios.operating_margin * 100) : null,
      fcf_year1: periods.length >= 1 ? finite(cashFlow(periods[0]).free_cash_flow) : null,
      fcf_year2: periods.length >= 2 ? finite(cashFlow(periods[1]).free_cash_flow) : null,
      fcf_year3: periods.length >= 3 ? finite(cashFlow(periods[2]).free_cash_flow) : null,
      promoter_holding: latestHolding ? finite(latestHolding.promoter_pct) : null,
      pledge,
      pe: subject ? finite(subject.pe) : null,
      industry_pe: finite(peerMedian.pe),
      peg: null
    };
    const notApplicable = isFinancialCompany
      ? ["roce", "debt_to_equity", "operating_margin", "positive_fcf_3y"]
      : [];

    const notMeaningful = {};
    for (const key of ["net_income", "eps"]) {
      const item = financialData.growth && financialData.growth[key];
      const reason = item && (item.cagr_3y_not_meaningful_reason || (item.null_reasons && item.null_reasons.cagr_3y));
      if (reason === "endpoint_non_positive") {
        notMeaningful[key === "net_income" ? "profit_growth_3y" : "eps_growth_3y"] = "Starting-period value is zero or negative; 3Y CAGR is not mathematically meaningful.";
      }
    }
    const endpointErrors = results.map((result, index) => result.status === "rejected" ? {
      endpoint: ["peers", "financials", "shareholding"][index],
      status: Number(result.reason && result.reason.status) || null,
      reason_code: result.reason && result.reason.reason_code || "provider_error"
    } : null).filter(Boolean);
    const missing = Object.keys(values).filter(key => values[key] === null);
    const dataDates = {
      financials: financialEnvelope && (financialEnvelope.as_of || (periods[0] && periods[0].period_end)) || null,
      shareholding: holdingEnvelope && (holdingEnvelope.as_of || (latestHolding && latestHolding.period_end) || (holdingData.latest && holdingData.latest.promoter_pct && holdingData.latest.promoter_pct.period_end)) || null,
      peer_ratios: peerEnvelope && (peerEnvelope.as_of || (subject && subject.as_of)) || null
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
      company_type: companyType || null,
      not_applicable: notApplicable,
      not_meaningful: notMeaningful,
      data_dates: dataDates,
      missing,
      as_of: asOf,
      cached_at: cachedAt,
      stale,
      source: "DalalOS",
      partial_errors: failures.map(x => x.reason && x.reason.reason_code || "provider_error"),
      endpoint_errors: endpointErrors
    });
  } catch (_) {
    return res.status(502).json({ error: "Unable to retrieve DalalOS fundamental data." });
  }
};
