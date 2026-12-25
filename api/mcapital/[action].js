async function company(req, res) {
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
      params: { name: "get_company", arguments: { company: symbol, include: ["summary", "fundamentals", "shareholding", "holders", "statements", "credit", "banking", "ratios", "financials"], quarters: 8, years: 5 } }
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
    const bankDiagnostics = { structured_present: !!result.structuredContent, parsed_present: !!parsed, company_page_found: false, company_page_fetched: false, company_page_status: null, page_text_length: 0, matched: {} };
    const companyPage = structured.company && structured.company.page;
    bankDiagnostics.company_page_found = !!companyPage;
    if (companyPage && /^https:\/\/mcapital\.in\/company\//i.test(companyPage)) {
      try {
        const pageResponse = await fetch(companyPage, { headers: { Accept: "text/html" }, cache: "no-store" });
        bankDiagnostics.company_page_status = pageResponse.status;
        if (pageResponse.ok) {
          bankDiagnostics.company_page_fetched = true;
          const html = await pageResponse.text();
          const pageText = html
            .replace(/<script[\s\S]*?<\/script>/gi, " ")
            .replace(/<style[\s\S]*?<\/style>/gi, " ")
            .replace(/<[^>]+>/g, " ")
            .replace(/&nbsp;|&#160;/gi, " ")
            .replace(/&amp;/gi, "&")
            .replace(/&#?\w+;/g, " ")
            .replace(/\s+/g, " ");
          bankDiagnostics.page_text_length = pageText.length;
          const match = pageText.match(/Promoter\s+shares\s+pledged\s*([0-9]+(?:\.[0-9]+)?)\s*%/i);
          if (match) pledge = { percentage: Number(match[1]), source: "MCapital company page", period: structured.shareholding && structured.shareholding.period || null };
          const pct = patterns => {
            for (const pattern of patterns) {
              const found = pageText.match(pattern);
              if (found) return Number(found[1]);
            }
            return null;
          };
          bankMetrics = {
            nim: pct([/(?:net\s+interest\s+margin|NIM)\s*(?:is|at|of|:)?\s*([0-9]+(?:\.[0-9]+)?)\s*%/i, /([0-9]+(?:\.[0-9]+)?)\s*%\s*(?:NIM|net\s+interest\s+margin)/i]),
            gnpa: pct([/(?:gross\s+NPA|GNPA)(?:\s+(?:ratio|level))?\s*(?:is|at|of|:)?\s*([0-9]+(?:\.[0-9]+)?)\s*%/i, /GNPA\s+at\s+a\s+[^,.;]{0,60}?low\s+of\s+([0-9]+(?:\.[0-9]+)?)\s*%/i]),
            nnpa: pct([/(?:net\s+NPA|NNPA)(?:\s+(?:ratio|level))?\s*(?:is|at|of|:)?\s*([0-9]+(?:\.[0-9]+)?)\s*%/i, /net\s+NPA\s+to\s+([0-9]+(?:\.[0-9]+)?)\s*%/i]),
            crar: pct([/(?:capital\s+adequacy(?:\s+ratio)?|CRAR)(?:\s+ratio)?\s*(?:is|at|of|:)?\s*([0-9]+(?:\.[0-9]+)?)\s*%/i, /capital\s+adequacy\s+at\s+([0-9]+(?:\.[0-9]+)?)\s*%/i]),
            roa: pct([/(?:return\s+on\s+(?:average\s+)?assets|ROA)(?:\s+ratio)?\s*(?:is|at|of|:)?\s*([0-9]+(?:\.[0-9]+)?)\s*%/i, /(?:H1\s+)?ROA\s+(?:at|of)\s+([0-9]+(?:\.[0-9]+)?)\s*%/i]),
            credit_growth: pct([/([0-9]+(?:\.[0-9]+)?)\s*[-–]\s*[0-9]+(?:\.[0-9]+)?\s*%\s*(?:full-year|annual)\s+credit\s+growth/i, /credit\s+growth\s*(?:is|at|of|:)?\s*([0-9]+(?:\.[0-9]+)?)\s*%/i])
          };
          for (const [key, value] of Object.entries(bankMetrics)) bankDiagnostics.matched[key] = value !== null && value !== undefined;
          bankDiagnostics.keyword_excerpts = {};
          for (const keyword of ["NIM", "net interest margin", "GNPA", "gross NPA", "NNPA", "net NPA", "CRAR", "capital adequacy", "ROA", "return on assets"]) {
            const at = pageText.toLowerCase().indexOf(keyword.toLowerCase());
            if (at >= 0) bankDiagnostics.keyword_excerpts[keyword] = pageText.slice(Math.max(0, at - 70), Math.min(pageText.length, at + 150));
          }
          if (bankMetrics.credit_growth !== null && bankMetrics.credit_growth !== undefined) {
            bankMetrics.credit_growth_source = "MCapital management guidance";
          }
        }
      } catch (error) {
        bankDiagnostics.page_fetch_error = String(error && error.message || error).slice(0, 240);
      }
    }
    const toolErrorText = result.isError
      ? content.filter(item => item && item.type === "text" && typeof item.text === "string").map(item => item.text).join("\\n").slice(0, 1200)
      : null;
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({
      status: result.isError ? "error" : "success",
      provider: "MCapital",
      symbol,
      error: result.isError ? (toolErrorText || "MCapital get_company returned an MCP tool error.") : undefined,
      mcp_is_error: !!result.isError,
      pledge,
      bank_metrics: bankMetrics,
      bank_metrics_diagnostics: bankDiagnostics,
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


async function tools(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = process.env.MCAPITAL_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      status: "error",
      error: "MCAPITAL_API_KEY is missing in Vercel Environment Variables."
    });
  }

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

    const response = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      cache: "no-store"
    });

    const sid = response.headers.get("mcp-session-id");
    if (sid) sessionId = sid;

    const raw = await response.text();
    if (!response.ok) {
      const error = new Error("MCapital MCP HTTP " + response.status + ": " + raw.slice(0, 500));
      error.status = response.status;
      throw error;
    }
    if (notification || response.status === 202 || !raw.trim()) return null;

    const contentType = response.headers.get("content-type") || "";
    if (contentType.includes("text/event-stream")) {
      const events = raw.split(/\r?\n/);
      for (const line of events) {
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
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion,
        capabilities: {},
        clientInfo: { name: "TD Stock Scanner", version: "1.0.0" }
      }
    });

    if (initialized && initialized.error) {
      return res.status(502).json({ status: "error", stage: "initialize", error: initialized.error.message || "MCP initialize failed" });
    }

    await rpc({
      jsonrpc: "2.0",
      method: "notifications/initialized",
      params: {}
    }, true);

    const listed = await rpc({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/list",
      params: {}
    });

    if (listed && listed.error) {
      return res.status(502).json({ status: "error", stage: "tools/list", error: listed.error.message || "Could not list MCP tools" });
    }

    const tools = listed && listed.result && Array.isArray(listed.result.tools) ? listed.result.tools : [];
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({
      status: "success",
      provider: "MCapital",
      connection: "connected",
      tools_count: tools.length,
      tools: tools.map(tool => ({
        name: tool.name,
        description: tool.description || "",
        inputSchema: tool.inputSchema || {}
      }))
    });
  } catch (error) {
    const status = Number(error.status);
    return res.status(status >= 400 && status <= 599 ? status : 502).json({
      status: "error",
      provider: "MCapital",
      connection: "failed",
      error: error.message || "MCapital MCP connection failed"
    });
  }
};


module.exports = async function handler(req,res) {
 const action=String(req.query.action||"").toLowerCase();
 if(action==="company") return company(req,res);
 if(action==="tools") return tools(req,res);
 return res.status(404).json({error:"Unknown MCapital action"});
};
