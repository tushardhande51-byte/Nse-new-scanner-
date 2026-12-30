async function handleIpoTracking(req, res) {
  const origin = String(req.headers.origin || "");
  if (origin === "https://localhost" || origin === "http://localhost" || origin === "capacitor://localhost") {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  }
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET, OPTIONS");
    return res.status(405).json({ ok: false, error: "Method not allowed" });
  }
  const supabaseUrl = process.env.SUPABASE_URL;
  const publishableKey = process.env.SUPABASE_PUBLISHABLE_KEY;
  if (!supabaseUrl || !publishableKey) {
    return res.status(503).json({ ok: false, error: "IPO tracking database is not configured on this deployment." });
  }
  const headers = { apikey: publishableKey, Authorization: "Bearer " + publishableKey, Accept: "application/json" };
  const base = (supabaseUrl.endsWith("/") ? supabaseUrl.slice(0, -1) : supabaseUrl) + "/rest/v1/";
  try {
    const [predictionsResponse, summaryResponse] = await Promise.all([
      fetch(base + "ipo_predictions?select=id,ipo_name,ipo_type,issue_price,listing_date,outlook,score,confidence,model_version,locked_at,ipo_outcomes(actual_open_price,listing_close_price,day7_close_price,day30_close_price,day7_as_of,day30_as_of)&status=eq.locked&order=listing_date.desc&limit=100", { headers, cache: "no-store" }),
      fetch(base + "ipo_accuracy_summary?select=ipo_type,evaluated_count,correct_count,accuracy_pct,avg_listing_return_pct,actual_positive_count,actual_neutral_count,actual_negative_count", { headers, cache: "no-store" })
    ]);
    if (!predictionsResponse.ok || !summaryResponse.ok) {
      const status = !predictionsResponse.ok ? predictionsResponse.status : summaryResponse.status;
      return res.status(502).json({ ok: false, error: "Could not read IPO tracking data.", upstream_status: status });
    }
    const [predictions, summary] = await Promise.all([predictionsResponse.json(), summaryResponse.json()]);
    return res.status(200).json({ ok: true, predictions: Array.isArray(predictions) ? predictions : [], summary: Array.isArray(summary) ? summary : [], fetched_at: new Date().toISOString(), source: "TD IPO Intelligence database" });
  } catch (_) {
    return res.status(502).json({ ok: false, error: "IPO tracking service is temporarily unavailable." });
  }
}

module.exports = async function handler(req, res) {
  if (String(req.query.ipo_tracking || "") === "1") return handleIpoTracking(req, res);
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
    res.setHeader("Allow", "GET, OPTIONS");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const symbol = String(req.query.symbol || "").trim().toUpperCase();
  if (!/^[A-Z0-9&._-]{1,30}$/.test(symbol)) return res.status(400).json({ status: "error", error: "Provide one valid NSE symbol." });
  const apiKey = process.env.MCAPITAL_API_KEY;
  if (!apiKey) return res.status(503).json({ status: "error", error: "MCAPITAL_API_KEY is missing in Vercel Environment Variables." });
  const endpoint = "https://api.mcapital.in/mcp?via=site";
  const protocolVersion = "2025-03-26";
  let sessionId = null;
  async function rpc(payload, notification = false) {
    const headers = {
      Authorization: "Bearer " + apiKey,
      Accept: "application/json, text/event-stream",
      "Content-Type": "application/json",
      "MCP-Protocol-Version": protocolVersion
    };
    if (sessionId) headers["Mcp-Session-Id"] = sessionId;
    const response = await fetch(endpoint, { method: "POST", headers, body: JSON.stringify(payload), cache: "no-store" });
    const sid = response.headers.get("mcp-session-id");
    if (sid) sessionId = sid;
    const raw = await response.text();
    if (!response.ok) {
      const error = new Error("MCapital MCP HTTP " + response.status + ": " + raw.slice(0, 500));
      error.status = response.status;
      throw error;
    }
    if (notification || response.status === 202 || !raw.trim()) return null;
    if ((response.headers.get("content-type") || "").includes("text/event-stream")) {
      for (const line of raw.split(/\r?\n/)) {
        if (line.startsWith("data:")) {
          const value = line.slice(5).trim();
          if (!value || value === "[DONE]") continue;
          try {
            const parsed = JSON.parse(value);
            if (parsed.id === payload.id || parsed.result || parsed.error) return parsed;
          } catch (_) {}
        }
      }
      throw new Error("MCapital MCP returned an unreadable event-stream response.");
    }
    try { return JSON.parse(raw); }
    catch (_) { throw new Error("MCapital MCP returned a non-JSON response: " + raw.slice(0, 300)); }
  }
  try {
    const initialized = await rpc({
      jsonrpc: "2.0", id: 1, method: "initialize",
      params: { protocolVersion, capabilities: {}, clientInfo: { name: "TD Stock Scanner", version: "1.0.0" } }
    });
    if (initialized && initialized.error) throw new Error(initialized.error.message || "MCP initialize failed");
    await rpc({ jsonrpc: "2.0", method: "notifications/initialized", params: {} }, true);
    const called = await rpc({
      jsonrpc: "2.0", id: 2, method: "tools/call",
      params: { name: "get_company", arguments: { company: symbol, include: ["summary", "fundamentals", "shareholding", "holders", "statements", "credit"], quarters: 8, years: 5 } }
    });
    if (called && called.error) throw new Error(called.error.message || "get_company failed");
    const result = called && called.result || {};
    const content = Array.isArray(result.content) ? result.content : [];
    let parsed = null;
    for (const item of content) {
      if (item && item.type === "text" && typeof item.text === "string") {
        try { parsed = JSON.parse(item.text); break; } catch (_) {}
      }
    }
    // MCP shareholding omits pledged percentage; the company page publishes it.
    // Read that exact displayed value; never infer zero from missing data.
    const structured = result.structuredContent || parsed || {};
    let pledge = null;
    let bankMetrics = {};
    const companyPage = structured.company && structured.company.page;
    if (companyPage && /^https:\/\/mcapital\.in\/company\//i.test(companyPage)) {
      try {
        const pageResponse = await fetch(companyPage, { headers: { Accept: "text/html" }, cache: "no-store" });
        if (pageResponse.ok) {
          const html = await pageResponse.text();
          const pageText = html
            .replace(/<script[\s\S]*?<\/script>/gi, " ")
            .replace(/<style[\s\S]*?<\/style>/gi, " ")
            .replace(/<[^>]+>/g, " ")
            .replace(/&nbsp;|&#160;/gi, " ")
            .replace(/&amp;/gi, "&")
            .replace(/\s+/g, " ");
          const match = pageText.match(/Promoter\s+shares\s+pledged\s*([0-9]+(?:\.[0-9]+)?)\s*%/i);
          if (match) pledge = { percentage: Number(match[1]), source: "MCapital company page", period: structured.shareholding && structured.shareholding.period || null };
          const pct = pattern => { const found = pageText.match(pattern); return found ? Number(found[1]) : null; };
          bankMetrics = {
            nim: pct(/(?:domestic\s+)?NIM\s+(?:at|of|is)\s*([0-9]+(?:\.[0-9]+)?)\s*%/i),
            gnpa: pct(/GNPA\s+at\s+a\s+[^,.;]{0,60}?low\s+of\s+([0-9]+(?:\.[0-9]+)?)\s*%/i) ?? pct(/GNPA(?:\s+ratio)?\s+(?:at|of)\s*([0-9]+(?:\.[0-9]+)?)\s*%/i),
            nnpa: pct(/net\s+NPA\s+to\s+([0-9]+(?:\.[0-9]+)?)\s*%/i) ?? pct(/NNPA(?:\s+ratio)?\s+(?:at|of)\s*([0-9]+(?:\.[0-9]+)?)\s*%/i),
            crar: pct(/capital\s+adequacy\s+at\s+([0-9]+(?:\.[0-9]+)?)\s*%/i) ?? pct(/CRAR\s+(?:at|of)\s*([0-9]+(?:\.[0-9]+)?)\s*%/i),
            roa: pct(/(?:H1\s+)?ROA\s+(?:at|of)\s+([0-9]+(?:\.[0-9]+)?)\s*%/i),
            credit_growth: pct(/([0-9]+(?:\.[0-9]+)?)\s*[-–]\s*[0-9]+(?:\.[0-9]+)?\s*%\s*(?:full-year|annual)\s+credit\s+growth/i)
          };
          if (bankMetrics.credit_growth !== null && bankMetrics.credit_growth !== undefined) {
            bankMetrics.credit_growth_source = "MCapital management guidance lower bound";
          }
        }
      } catch (_) {
        // Keep pledge unavailable if the company page cannot be read.
      }
    }
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({
      status: result.isError ? "error" : "success",
      provider: "MCapital",
      symbol,
      pledge,
      bank_metrics: bankMetrics,
      structuredContent: result.structuredContent || null,
      data: parsed || result.structuredContent || content,
      raw_content: parsed || result.structuredContent ? undefined : content
    });
  } catch (error) {
    const status = Number(error.status);
    return res.status(status >= 400 && status <= 599 ? status : 502).json({
      status: "error", provider: "MCapital", symbol,
      error: error.message || "Unable to retrieve MCapital company data."
    });
  }
};
