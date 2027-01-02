module.exports = async function handler(req, res) {
  const origin = String(req.headers.origin || "");
  if (origin === "https://localhost" || origin === "capacitor://localhost") {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "X-TD-Fyers-Session");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  }
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Pragma", "no-cache");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST, OPTIONS");
    return res.status(405).json({ error: "Method not allowed" });
  }
  const appSession = String(req.headers["x-td-fyers-session"] || "");
  if (!/^[a-f0-9]{64}$/.test(appSession)) return res.status(401).json({ error: "Invalid app session" });
  const redisUrl = process.env.KV_REST_API_URL;
  const redisToken = process.env.KV_REST_API_TOKEN;
  if (!redisUrl || !redisToken) return res.status(503).json({ error: "Secure session storage is not configured" });
  try {
    const command = async parts => {
      const response = await fetch(redisUrl, {
        method: "POST",
        headers: { Authorization: `Bearer ${redisToken}`, "Content-Type": "application/json" },
        body: JSON.stringify(parts)
      });
      const data = await response.json();
      if (!response.ok || data.error) throw new Error("Secure session storage error");
      return data.result;
    };
    const sessionId = await command(["GET", `td:fyers:app_session:${appSession}`]);
    if (!sessionId || !/^[a-f0-9]{64}$/.test(String(sessionId))) {
      return res.status(200).json({ ok: true, revoked: false, message: "Session already expired" });
    }
    await command(["DEL", `td:fyers:app_session:${appSession}`]);
    await command(["DEL", `td:fyers:session:${sessionId}`]);
    return res.status(200).json({ ok: true, revoked: true });
  } catch (error) {
    return res.status(502).json({ error: "Could not revoke FYERS session securely" });
  }
};
