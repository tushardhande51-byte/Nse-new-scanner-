module.exports = async function handler(req, res) {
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
