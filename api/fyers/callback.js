const crypto = require("node:crypto");

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[ch]);
}

module.exports = async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).send("Method not allowed");
  }

  const appId = process.env.FYERS_APP_ID;
  const appSecret = process.env.FYERS_APP_SECRET;
  if (!appId || !appSecret) {
    return res.status(503).send("FYERS token exchange is not configured on this deployment.");
  }

  const cookies = Object.fromEntries(
    String(req.headers.cookie || "").split(";").map(part => {
      const at = part.indexOf("=");
      return at < 0 ? [part.trim(), ""] : [part.slice(0, at).trim(), decodeURIComponent(part.slice(at + 1).trim())];
    }).filter(([key]) => key)
  );
  const expectedState = cookies.td_fyers_state || "";
  const receivedState = String(req.query.state || "");
  const authCode = String(req.query.auth_code || "");

  res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private");
  res.setHeader("Pragma", "no-cache");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Set-Cookie", "td_fyers_state=; HttpOnly; Secure; SameSite=Lax; Path=/api/fyers; Max-Age=0");

  const stateA = Buffer.from(expectedState);
  const stateB = Buffer.from(receivedState);
  if (!expectedState || stateA.length !== stateB.length || !crypto.timingSafeEqual(stateA, stateB)) {
    return res.status(400).send("FYERS login state verification failed. Close this page and start login again from TD Stock Scanner.");
  }
  if (!authCode) {
    return res.status(400).send("FYERS did not return an authorization code. Close this page and try login again.");
  }

  try {
    const appIdHash = crypto.createHash("sha256").update(`${appId}:${appSecret}`).digest("hex");
    const response = await fetch("https://api-t1.fyers.in/api/v3/validate-authcode", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ grant_type: "authorization_code", appIdHash, code: authCode })
    });
    const payload = await response.json();
    if (!response.ok || payload.s !== "ok" || !payload.access_token) {
      return res.status(502).send("FYERS token exchange failed. Check the FYERS API app settings and try again.");
    }

    const redisUrl = process.env.KV_REST_API_URL;
    const redisToken = process.env.KV_REST_API_TOKEN;
    if (!redisUrl || !redisToken) {
      return res.status(503).send("Secure token storage is not configured. Check the Upstash environment variables in Vercel.");
    }

    // Store the personal FYERS token only on the server; never send it to the browser.
    const storeResponse = await fetch(redisUrl, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${redisToken}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(["SET", "td:fyers:access_token", payload.access_token])
    });
    const storeResult = await storeResponse.json();
    if (!storeResponse.ok || storeResult.result !== "OK") {
      return res.status(502).send("FYERS login succeeded, but secure token storage failed. Please retry login.");
    }

    // Bind this browser to its own server-side session; the session ID is random and HttpOnly.
    const sessionId = crypto.randomBytes(32).toString("hex");
    const sessionResponse = await fetch(redisUrl, {
      method: "POST",
      headers: { "Authorization": `Bearer ${redisToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(["SET", `td:fyers:session:${sessionId}`, payload.access_token, "EX", 86400])
    });
    const sessionResult = await sessionResponse.json();
    if (!sessionResponse.ok || sessionResult.result !== "OK") {
      return res.status(502).send("FYERS token saved, but browser session setup failed. Please login again.");
    }
    // Create a short-lived, single-use handoff code so the Android app can obtain its own opaque session.
    const handoffCode = crypto.randomBytes(32).toString("hex");
    const handoffResponse = await fetch(redisUrl, {
      method: "POST",
      headers: { "Authorization": `Bearer ${redisToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(["SET", `td:fyers:handoff:${handoffCode}`, sessionId, "EX", 300])
    });
    const handoffResult = await handoffResponse.json();
    if (!handoffResponse.ok || handoffResult.result !== "OK") {
      return res.status(502).send("FYERS connected, but secure app handoff could not be prepared. Please retry login.");
    }
    res.setHeader("Set-Cookie", [
      "td_fyers_state=; HttpOnly; Secure; SameSite=Lax; Path=/api/fyers; Max-Age=0",
      `td_fyers_session=${sessionId}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=86400`
    ]);
    const deepLink = `tdstockscanner://fyers-connected?code=${handoffCode}`;
    const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FYERS connected</title><style>body{font:16px system-ui;background:#08111f;color:#f4f7fb;padding:24px;max-width:620px;margin:auto}.muted{color:#aab8ca;font-size:14px;line-height:1.6}.go{display:block;margin:24px 0;padding:15px 18px;border-radius:12px;background:#2878d0;color:white;text-align:center;text-decoration:none;font-weight:700}</style><h2>FYERS connected successfully</h2><p>Your secure session is ready.</p><a class="go" href="${deepLink}">Return to TD Stock Scanner</a><p class="muted">Tap the button above to securely connect this APK. The one-time link expires in 5 minutes. Your FYERS token remains on the server.</p><p class="muted">Login again after daily token expiry.</p></html>`;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    return res.status(200).send(html);
  } catch (error) {
    return res.status(502).send("Could not reach FYERS to exchange the authorization code. Please try again.");
  }
};
