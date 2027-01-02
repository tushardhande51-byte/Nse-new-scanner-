const crypto = require("node:crypto");

module.exports = function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).send("Method not allowed");
  }

  const appId = process.env.FYERS_APP_ID;
  const redirectUri = process.env.FYERS_REDIRECT_URI;
  if (!appId || !redirectUri) {
    return res.status(503).send("FYERS login is not configured on this deployment.");
  }

  const state = crypto.randomBytes(24).toString("hex");
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Set-Cookie", `td_fyers_state=${state}; HttpOnly; Secure; SameSite=Lax; Path=/api/fyers; Max-Age=600`);

  const url = new URL("https://api-t1.fyers.in/api/v3/generate-authcode");
  url.searchParams.set("client_id", appId);
  url.searchParams.set("redirect_uri", redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("state", state);
  return res.redirect(302, url.toString());
};
