# FYERS authentication backend for TD Stock Scanner

This is the first step of a personal FYERS market-data connection. It does not place orders.

## Deploy the backend

1. Import this GitHub repository into a Vercel project.
2. Keep the project root at the repository root. The included `vercel.json` serves the app from `td-stock-scanner/` and deploys the two serverless endpoints.
3. In Vercel Project Settings → Environment Variables, add:
   - `FYERS_APP_ID`: your FYERS App ID (not the secret)
   - `FYERS_APP_SECRET`: your FYERS App Secret
   - `FYERS_REDIRECT_URI`: the exact deployed callback URL, for example `https://YOUR-VERCEL-DOMAIN/api/fyers/callback`
4. Redeploy after adding the variables.
5. In the FYERS API Dashboard, edit the existing app's Redirect URI to exactly the same callback URL. Do not use the old `http://127.0.0.1:5000/callback` URL.
6. Open `https://YOUR-VERCEL-DOMAIN/api/fyers/login`. Complete FYERS login and 2FA. The callback page will show the personal access token and a copy button.

## Security

- Never put the App Secret in browser code, GitHub source, APK assets, screenshots, or chat.
- Never commit access tokens. Do not share tokens with friends.
- The login endpoint uses a random state value stored in a short-lived HttpOnly cookie and verifies it on callback.
- The callback exchanges the one-time authorization code server-side and does not log the token.
- The callback page displays the token for manual copying. The TD app's token-entry and live-feed UI still needs to be connected before this token can drive scanner signals.
- FYERS individual apps are for the app creator's own account. Friends cannot authenticate using the owner's individual app. A public/friends release needs a FYERS-approved third-party app and explicit data-distribution rights.

## Important operating limits

- FYERS access tokens expire daily at 6:30 AM; a fresh login and 2FA is required for each trading day.
- FYERS Standard plan data socket supports up to 100 subscribed symbols. This is suitable for a selected watchlist, not a live subscription across all ~2,400 NSE symbols.
- This backend currently performs authentication only. It does not yet stream candles or run the 6/6 and breakout scanners.
