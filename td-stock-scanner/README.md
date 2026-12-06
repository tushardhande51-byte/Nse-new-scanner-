# TD Stock Scanner — Android-first V1

This is the Android-first PWA shell plus a standalone calculation engine. It is separate from older repository scanner scripts until those scripts are audited.

## What works now
- Responsive mobile dashboard and module navigation.
- Search and result filters.
- PWA manifest, app icon and offline shell cache.
- Reads data/latest.json; the empty feed is shown honestly.
- scanner-engine.js contains pure calculations for 6/6 trend, liquidity, close-confirmed breakout and fundamental filters.
- No broker connection, order placement or automatic trading.

## Calculation engine
The browser loads scanner-engine.js and exposes window.TDScannerEngine.

- trendDirection(candles): completed candles only. A green close above the latest red candle OPEN flips bullish; a red close below the latest green candle OPEN flips bearish. Each new candle refreshes its own colour's OPEN reference.
- liquidityFromDaily(dailyCandles): requires 20 completed daily candles and averages close × volume. HIGH ≥ ₹10 crore; MEDIUM ₹2–10 crore; LOW < ₹2 crore.
- evaluateSixOfSix(input): checks Monthly, Weekly, Daily and 1H bullish trend; first three completed 15m closes above previous session close; latest completed 15m candles above previous close; 20-day liquidity; session RVOL ≥1.5x; latest 15m RVOL ≥0.8x; absolute day move ≤10%.
- evaluateBreakout(candles): builds high/low from completed 5m candles timestamped 09:15–09:55; requires a later completed 5m CLOSE beyond the level. A wick alone never confirms.
- evaluateFundamentals(metrics): applies 11 filters: 3Y sales/profit/EPS growth >15%, ROCE/ROE >15%, debt/equity <0.5, operating margin >10%, positive FCF in each of the last 3 years, promoter holding >35%, pledge <5%, and PE below industry PE OR PEG <1.5.

The engine expects input objects with completed=true for completed candles, numeric OHLCV fields, and provider-supplied timestamps. Never mark a running candle as completed. The calculation engine is not itself a data feed and is not yet connected to the UI result feed.

## Data integrity and provider
- data/latest.json currently has zero results and NO_LIVE_FEED.
- Do not insert sample/demo symbols into the production feed.
- Before choosing a provider, verify that NSE data is licensed for intended public display/redistribution, delayed/EOD timestamps are documented, and price fits the ₹5,000 initial budget.
- Each published scan must carry provider attribution, data status and actual timestamp.
- Provider credentials/API secrets must not be placed in browser JavaScript or committed to GitHub. A server-side job is needed for protected credentials.

## Android installation
1. Publish this folder over HTTPS (GitHub Pages).
2. Open the hosted URL in Chrome on Android.
3. Chrome menu → Add to Home screen / Install app.

This is an installable PWA, not an APK or Google Play release. A Play Store package can be considered after backend, testing, privacy, data licensing and legal review.

## Existing scanner integration plan
Audit the existing NSE universe and daily/positional scanner code before reusing it. First integration target is delayed/EOD positional screening. The agreed 5m/15m/1H intraday checks require licensed intraday history and must remain unavailable until that data is approved.

## Legal and risk
Screening and educational research only, not investment advice. Data rights, privacy policy, terms and applicable Indian securities regulations must be reviewed before public distribution.
