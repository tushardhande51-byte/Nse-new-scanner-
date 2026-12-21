const crypto = require("node:crypto");
module.exports = function handler(req, res) {
  if (req.method !== "GET") { res.setHeader("Allow","GET"); return res.status(405).send("Method not allowed"); }
  const clientId=process.env.UPSTOX_API_KEY, redirectUri=process.env.UPSTOX_REDIRECT_URI;
  if(!clientId||!redirectUri) return res.status(503).send("Upstox OAuth is not configured on this Preview deployment.");
  const state=crypto.randomBytes(24).toString("hex");
  res.setHeader("Cache-Control","no-store"); res.setHeader("Referrer-Policy","no-referrer");
  res.setHeader("Set-Cookie",`td_upstox_state=${state}; HttpOnly; Secure; SameSite=Lax; Path=/api/upstox; Max-Age=600`);
  const url=new URL("https://api.upstox.com/v2/login/authorization/dialog");
  url.searchParams.set("client_id",clientId); url.searchParams.set("redirect_uri",redirectUri);
  url.searchParams.set("response_type","code"); url.searchParams.set("state",state);
  return res.redirect(302,url.toString());
};
