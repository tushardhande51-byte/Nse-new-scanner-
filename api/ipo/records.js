module.exports = async function handler(req, res) {
  const origin = String(req.headers.origin || "");
  const allowed = new Set([
    "https://localhost",
    "http://localhost",
    "capacitor://localhost",
    "https://td-stock-scanner.vercel.app"
  ]);
  if (allowed.has(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, apikey, Authorization");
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

  const headers = {
    apikey: publishableKey,
    Authorization: "Bearer " + publishableKey,
    Accept: "application/json"
  };
  const base = supabaseUrl.replace(/\/$/, "") + "/rest/v1/";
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
    return res.status(200).json({
      ok: true,
      predictions: Array.isArray(predictions) ? predictions : [],
      summary: Array.isArray(summary) ? summary : [],
      fetched_at: new Date().toISOString(),
      source: "TD IPO Intelligence database"
    });
  } catch (_) {
    return res.status(502).json({ ok: false, error: "IPO tracking service is temporarily unavailable." });
  }
};
