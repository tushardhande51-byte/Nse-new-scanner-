// Search the current FYERS NSE cash-market instrument master.
module.exports = async function handler(req, res) {
  res.setHeader("Cache-Control", "s-maxage=3600, stale-while-revalidate=86400");
  res.setHeader("Access-Control-Allow-Origin", "*");
  if (req.method !== "GET") return res.status(405).json({ error: "Method not allowed" });
  const q = String(req.query.q || "").trim().toUpperCase();
  if (q.length < 1) return res.status(200).json({ results: [] });
  try {
    const response = await fetch("https://public.fyers.in/sym_details/NSE_CM.csv");
    if (!response.ok) throw new Error("FYERS instrument list unavailable");
    const csv = await response.text();
    const terms = q.split(/\s+/).filter(Boolean);
    const results = [];
    for (const line of csv.split(/\r?\n/)) {
      if (!line) continue;
      const c = line.split(",");
      const instrument = String(c[9] || "").trim().toUpperCase();
      if (!instrument.startsWith("NSE:") || !instrument.endsWith("-EQ")) continue;
      const symbol = instrument.slice(4, -3);
      const company = String(c[1] || "").trim();
      const haystack = (symbol + " " + company).toUpperCase();
      if (!terms.every(t => haystack.includes(t))) continue;
      results.push({ symbol, company, exchange: "NSE", instrument });
      if (results.length >= 30) break;
    }
    return res.status(200).json({ results });
  } catch (error) {
    return res.status(502).json({ error: error.message || "Stock search failed" });
  }
};
