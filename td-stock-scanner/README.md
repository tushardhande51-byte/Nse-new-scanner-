# TD Stock Scanner — Android-first V1

This is the first installable-web-app (PWA) shell for Android. It is intentionally separate from the existing scanner scripts.

## What works in V1
- Responsive dark dashboard for mobile.
- Dashboard counts, module navigation, search and result filters.
- PWA manifest, SVG app icon and offline shell cache.
- Reads `data/latest.json` and displays only supplied scan records.
- Honest empty state until a validated scanner feed is connected.

## Important data integrity rule
Do not put sample/demo symbols in the production feed. `data/latest.json` currently has zero results and `NO_LIVE_FEED`. The UI must never imply that demo data is a real market signal.

## Android installation (after hosting)
1. Publish this folder over HTTPS (GitHub Pages can host this static PWA).
2. Open the hosted URL in Chrome on Android.
3. Chrome menu → Add to Home screen / Install app.

This creates an installable PWA, not an APK and not a Google Play release. A Play Store package can be considered after backend, testing, privacy, data licensing and legal review.

## Data JSON contract
```json
{
  "schema_version": 1,
  "app": "TD Stock Scanner",
  "data_status": "DELAYED_EOD",
  "demo": false,
  "provider": "Provider name",
  "updated_at": "2026-12-07T16:15:00+05:30",
  "scanned_count": 2400,
  "stocks": [
    {
      "symbol": "EXAMPLE",
      "company": "Example Ltd",
      "score": 5,
      "eligible": true,
      "close": 123.45,
      "liquidity": "HIGH"
    }
  ]
}
```

Use actual provider timestamp and attribution. Do not publish a scan if the provider has not authorized the intended redistribution/display.

## Existing scanner integration plan
- Reuse the repository's existing NSE universe and daily/positional scanner logic after auditing the exact current code.
- First integration target: delayed/EOD positional and daily results.
- Keep all scanner jobs manual-only initially; no automatic broker orders.
- The agreed intraday 5m/15m/1H scanner requires reliable licensed intraday history and is not represented as working in this UI-only build.

## Deploy
Configure GitHub Pages to publish from the repository root or use a workflow that copies this folder to the Pages artifact. The site path will include `/td-stock-scanner/` if served from this folder; keep relative asset paths intact.

## Legal
Screening tool only, not investment advice. Data rights, privacy policy, terms and applicable Indian securities regulations must be reviewed before public distribution.


Preview hosting is configured through GitHub Actions.
