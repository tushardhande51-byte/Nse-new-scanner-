module.exports = async function handler(req, res) {
  const origin = String(req.headers.origin || "");
  if (origin === "https://localhost" || origin === "capacitor://localhost") {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  }
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "GET") { res.setHeader("Allow", "GET"); return res.status(405).json({error:"Method not allowed"}); }
  res.setHeader("Cache-Control", "s-maxage=3600, stale-while-revalidate=86400");
  try {
    const response = await fetch("https://public.fyers.in/sym_details/NSE_CM.csv");
    if (!response.ok) throw new Error("FYERS NSE instrument master unavailable");
    const csv = await response.text(), seen = new Set(), stocks = [];
    for (const line of csv.split(/\r?\n/)) {
      if (!line) continue;
      const c = line.split(","), instrument = String(c[9] || "").trim().toUpperCase();
      if (!/^NSE:[A-Z0-9&._-]+-EQ$/.test(instrument)) continue;
      const symbol = instrument.slice(4, -3);
      if (seen.has(symbol)) continue;
      seen.add(symbol);
      stocks.push({symbol, company:String(c[1] || "").trim() || symbol, exchange:"NSE", instrument});
    }
    stocks.sort((a,b)=>a.symbol.localeCompare(b.symbol));
    if (!stocks.length) throw new Error("NSE equity universe was empty");
    return res.status(200).json({source:"FYERS NSE_CM instrument master",segment:"NSE cash equities (-EQ)",updated_at:new Date().toISOString(),count:stocks.length,stocks});
  } catch (error) { return res.status(502).json({error:error.message || "Unable to load NSE universe"}); }
};