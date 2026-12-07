# TD Stock Scanner — Free Personal EOD V1

Android-first PWA preview plus a free, manually triggered end-of-day scanner.

## What works
- Mobile dashboard, search/filter UI, PWA shell and offline cache.
- Standalone JavaScript calculation engine for 6/6 intraday rules, breakout checks and fundamental filters (calculation only; no feed connected).
- Python free EOD scanner at `eod_scanner.py`.
- Manual GitHub Actions workflow: `.github/workflows/td-free-eod-scan.yml`.
- CSV report is uploaded as a 7-day workflow artifact; it is not automatically published into the website.

## Free EOD scanner rules
- Reads NSE EQ symbol universe list.
- Retrieves daily OHLCV history from Yahoo Finance chart endpoint (unofficial endpoint; not a guaranteed or licensed exchange feed).
- Uses completed daily candles only.
- Applies the agreed candle-colour trend-flip rule separately to completed Monthly, Weekly and Daily candles.
- Requires all three directions UP for an eligible technical result.
- 20-session average traded value: HIGH ≥ ₹10 crore; MEDIUM ₹2–10 crore; LOW < ₹2 crore (LOW excluded).
- Output includes symbol, company, last completed close, last completed session, 3-timeframe score and liquidity.

**Important limitations:** This is an EOD 3-timeframe screening mode, not your full 6/6 intraday scanner. It does not calculate the 1-hour, 15-minute, 5-minute opening-range breakout, session RVOL or latest 15-minute RVOL checks. The Yahoo Finance chart endpoint is unofficial, can rate-limit or change, and may have missing/adjusted data. Verify results independently against your broker/exchange source. No stock is a buy/sell recommendation.

## Run it manually
1. Open the repository's **Actions** tab.
2. Select **TD Stock Scanner - Free EOD Personal Scan**.
3. Press **Run workflow** on branch `td-stock-scanner-v1`.
4. Wait until the run completes green.
5. Open that run, go to **Artifacts**, and download `td-stock-scanner-free-eod-report`.
6. Extract the ZIP and open `td_eod_scan.csv` in Google Sheets or Excel.

This is manual-only; it does not run automatically. GitHub Actions usage limits apply. The repository is public, so workflow logs/artifacts may be visible to repository visitors. Do not add passwords, broker tokens, private watchlists or personal account information.

## App / Android
The GitHub Pages site is only the app interface preview. The EOD CSV is not yet connected to the app dashboard. It is a PWA, not an APK or Play Store release.

## Costs and data rights
No paid market-data API is used in this prototype. Free access does not guarantee availability, accuracy, exchange licensing, or permission to redistribute. This version is intended for personal research only; do not resell or redistribute data/results. Before any public release, obtain written data rights and review applicable rules.

## Safety
No broker integration, order placement or automatic trading. Screening and educational research only; not investment advice.
