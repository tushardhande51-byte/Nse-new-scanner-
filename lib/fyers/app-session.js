const crypto = require("node:crypto");

module.exports = async function handler(req, res) {
  const origin = String(req.headers.origin || "");
  if (origin === "https://localhost" || origin === "capacitor://localhost") {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  }
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST, OPTIONS");
    return res.status(405).json({ error: "Method not allowed" });
  }
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : (req.body || {});
    const code = String(body.code || "");
    if (!/^[a-f0-9]{64}$/.test(code)) return res.status(400).json({ error: "Invalid or expired handoff code" });
    const redisUrl = process.env.KV_REST_API_URL;
    const redisToken = process.env.KV_REST_API_TOKEN;
    if (!redisUrl || !redisToken) return res.status(503).json({ error: "Secure session storage is not configured" });
    const command = async (parts) => {
      const r = await fetch(redisUrl, {
        method: "POST",
        headers: { Authorization: `Bearer ${redisToken}`, "Content-Type": "application/json" },
        body: JSON.stringify(parts)
      });
      const j = await r.json();
      if (!r.ok || j.error) throw new Error("Secure session storage error");
      return j.result;
    };
    // GETDEL makes the handoff code single-use, even if the link is tapped twice.
    const sessionId = await command(["GETDEL", `td:fyers:handoff:${code}`]);
    if (!sessionId || !/^[a-f0-9]{64}$/.test(String(sessionId))) {
      return res.status(401).json({ error: "Handoff link expired or already used. Connect FYERS again." });
    }
    const accessToken = await command(["GET", `td:fyers:session:${sessionId}`]);
    if (!accessToken) return res.status(401).json({ error: "FYERS session expired. Connect again." });
    const appSession = crypto.randomBytes(32).toString("hex");
    await command(["SET", `td:fyers:app_session:${appSession}`, String(sessionId), "EX", 86400]);
    return res.status(200).json({ ok: true, session: appSession, expires_in: 86400 });
  } catch (error) {
    return res.status(502).json({ error: "Could not establish the secure app session" });
  }
};
