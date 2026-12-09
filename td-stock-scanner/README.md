# TD Stock Scanner — Free Personal EOD V1

Android-first PWA preview plus a free, manually triggered end-of-day scanner.

## What works
- Mobile dashboard, search/filter UI, PWA shell and offline cache.
- JavaScript calculation engines for 6/6 intraday checks, 5-minute breakout confirmation, 11-point fundamental checks, positional screening, swing screening and MTF cost estimates.
- EOD scanner now calculates positional (6 checks, weekly/daily mandatory, 5/6 threshold and ATR risk bucket) and swing (monthly/weekly/daily plus liquidity) results from completed daily candles.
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

## Strategy module inputs\n\n- **Positional:** EOD CSV from the updated scanner; 50 daily + 2 weekly candles, Weekly/Daily trend required, at least 5/6 checks, ATR-based risk estimate.\n- **Swing / EOD:** EOD CSV; Monthly/Weekly/Daily trend alignment and liquidity.\n- **Breakout:** import completed 5-minute candles for each symbol (09:15–09:55 range plus later candles).\n- **6/6 intraday:** import completed Monthly/Weekly/Daily/Hourly/Opening15M/Latest15M candles plus previous close, session RVOL, latest 15m RVOL and day move. No real-time data is supplied by the app.\n- **MTF:** calculator only; user enters actual funding rate and all charges.\n- **Fundamental:** user supplies verified company fundamentals CSV; missing data is not passed.\n\n## Run it manually
1. Open the repository's **Actions** tab.
2. Select **TD Stock Scanner - Free EOD Personal Scan**.
3. Press **Run workflow** on branch `td-stock-scanner-v1`.
4. Wait until the run completes green.
5. Open that run, go to **Artifacts**, and download `td-stock-scanner-free-eod-report`.
6. Extract the ZIP and open `td_eod_scan.csv` in Google Sheets or Excel.

This is manual-only; it does not run automatically. GitHub Actions usage limits apply. The repository is public, so workflow logs/artifacts may be visible to repository visitors. Do not add passwords, broker tokens, private watchlists or personal account information.

## App / Android
The GitHub Pages site is only the app interface preview. Import the EOD CSV in the app to populate EOD, positional and swing result screens. Breakout and 6/6 screens accept user-supplied candle CSV templates; these are calculation tools, not live feeds. MTF calculator uses user-entered broker rates and charges. It is a PWA, not an APK or Play Store release.

## Costs and data rights
No paid market-data API is used in this prototype. Free access does not guarantee availability, accuracy, exchange licensing, or permission to redistribute. This version is intended for personal research only; do not resell or redistribute data/results. Before any public release, obtain written data rights and review applicable rules.

## Safety
No broker integration, order placement or automatic trading. Screening and educational research only; not investment advice.


## FYERS live personal scanning

- Connect the user's own FYERS account from the Android app; the access token remains server-side and the app stores only an opaque session key.
- Live quote snapshots are available in Watchlist and Stock Details.
- Positional, Swing/EOD, 6/6 Intraday and 5-minute Breakout scans fetch completed FYERS candles for up to five symbols saved in the local Watchlist per run.
- This is a watchlist scan, not a full-NSE market-wide scan. Missing history, incomplete candles or unavailable RVOL are shown as insufficient/not eligible rather than guessed.
- Fundamental checks require a verified CSV because the FYERS market-data endpoints do not provide the required multi-year financial statements, promoter holding or pledge data.
- MTF remains an estimate calculator; a live Watchlist LTP can prefill its entry price, while funding rate and charges must be entered and verified by the user.
- No orders are placed. Quote snapshots are not a continuous streaming feed.
