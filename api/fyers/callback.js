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

    const token = escapeHtml(payload.access_token);
    const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>FYERS connected</title><style>body{font:16px system-ui;background:#08111f;color:#f4f7fb;padding:24px;max-width:620px;margin:auto}textarea{width:100%;min-height:110px;background:#101d30;color:#fff;border:1px solid #456;padding:12px;border-radius:10px;box-sizing:border-box}button{padding:12px 18px;border:0;border-radius:9px;background:#287bd2;color:white;font-weight:700;margin-top:12px}.muted{color:#aab8ca;font-size:13px;line-height:1.5}</style><h2>FYERS login successful</h2><p class="muted">Your personal access token was generated. Copy it into the FYERS connection field in TD Stock Scanner. Never share this token. It expires at 6:30 AM.</p><textarea id="token" readonly>${token}</textarea><br><button id="copy">Copy access token</button><p id="status" class="muted"></p><script>document.getElementById('copy').onclick=async()=>{try{await navigator.clipboard.writeText(document.getElementById('token').value);document.getElementById('status').textContent='Copied. Return to TD Stock Scanner and paste it there.';}catch(e){document.getElementById('token').select();document.getElementById('status').textContent='Select and copy the token manually.';}};</script></html>`;
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.setHeader("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    return res.status(200).send(html);
  } catch (error) {
    return res.status(502).send("Could not reach FYERS to exchange the authorization code. Please try again.");
  }
};
