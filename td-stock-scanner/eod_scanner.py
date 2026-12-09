import io
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime
from zoneinfo import ZoneInfo

import pandas as pd
import requests

NSE_HOME = "https://www.nseindia.com/"
NSE_LIST = "https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv"
YAHOO_CHART = "https://query1.finance.yahoo.com/v8/finance/chart/{}.NS"
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
    "Accept": "application/json,text/csv,*/*",
    "Accept-Language": "en-US,en;q=0.9",
}
TIMEOUT = 25
MAX_WORKERS = 6


def now_ist():
    return datetime.now(ZoneInfo("Asia/Kolkata"))


def get_universe():
    session = requests.Session()
    session.headers.update(HEADERS)
    session.get(NSE_HOME, timeout=TIMEOUT)
    response = session.get(NSE_LIST, timeout=TIMEOUT)
    response.raise_for_status()
    df = pd.read_csv(io.BytesIO(response.content))
    df.columns = [str(c).strip().upper() for c in df.columns]
    if not {"SYMBOL", "SERIES"}.issubset(df.columns):
        raise ValueError("NSE equity list format changed; SYMBOL/SERIES missing")
    df["SYMBOL"] = df["SYMBOL"].astype(str).str.strip()
    df["SERIES"] = df["SERIES"].astype(str).str.strip().str.upper()
    df = df[(df["SERIES"] == "EQ") & df["SYMBOL"].str.fullmatch(r"[A-Z0-9&._-]+")]
    name_col = "NAME OF COMPANY" if "NAME OF COMPANY" in df.columns else None
    return [(r["SYMBOL"], str(r[name_col]).strip() if name_col else r["SYMBOL"])
            for _, r in df.drop_duplicates("SYMBOL").iterrows()]


def fetch_daily(symbol):
    url = YAHOO_CHART.format(requests.utils.quote(symbol, safe=""))
    for attempt in range(3):
        try:
            r = requests.get(url, params={"range": "5y", "interval": "1d", "events": "history"},
                             headers=HEADERS, timeout=TIMEOUT)
            if r.status_code == 429:
                time.sleep(2 ** (attempt + 1))
                continue
            r.raise_for_status()
            payload = r.json().get("chart", {})
            if payload.get("error") or not payload.get("result"):
                return None
            item = payload["result"][0]
            q = item["indicators"]["quote"][0]
            frame = pd.DataFrame({
                "date": pd.to_datetime(item["timestamp"], unit="s", utc=True),
                "open": q.get("open"), "high": q.get("high"), "low": q.get("low"),
                "close": q.get("close"), "volume": q.get("volume")
            }).dropna(subset=["open", "high", "low", "close", "volume"])
            return frame.sort_values("date").reset_index(drop=True)
        except Exception:
            if attempt == 2:
                return None
            time.sleep(attempt + 1)
    return None


def closed_daily(frame, now):
    if frame is None or frame.empty:
        return pd.DataFrame()
    local = frame["date"].dt.tz_convert("Asia/Kolkata")
    market_closed = now.hour > 15 or (now.hour == 15 and now.minute >= 30)
    mask = (local.dt.date < now.date()) | ((local.dt.date == now.date()) & market_closed)
    return frame.loc[mask].copy().reset_index(drop=True)


def resample_closed(daily, rule, timeframe, now):
    if daily.empty:
        return pd.DataFrame()

    # Yahoo timestamps are UTC instants. Convert each candle to its NSE
    # session date first, then resample at local midnight so Friday/month-end
    # sessions are not accidentally pushed into the next period.
    f = daily.copy()
    f["session_date"] = (
        f["date"].dt.tz_convert("Asia/Kolkata").dt.tz_localize(None).dt.normalize()
    )
    f = f.set_index("session_date").resample(rule).agg({
        "open": "first", "high": "max", "low": "min", "close": "last", "volume": "sum"
    }).dropna().reset_index()

    if timeframe == "WEEKLY":
        week_done = now.weekday() > 4 or (
            now.weekday() == 4 and (now.hour > 15 or (now.hour == 15 and now.minute >= 30))
        )
        if not week_done:
            current = (now.isocalendar().year, now.isocalendar().week)
            keys = f["session_date"].apply(lambda d: (d.isocalendar().year, d.isocalendar().week))
            f = f.loc[keys != current]
    elif timeframe == "MONTHLY":
        local = f["session_date"]
        f = f.loc[
            (local.dt.year < now.year)
            | ((local.dt.year == now.year) & (local.dt.month < now.month))
        ]
    return f.rename(columns={"session_date": "date"}).reset_index(drop=True)


def trend_flip(frame):
    if frame is None or len(frame) < 2:
        return "DATA N/A"
    trend, green_open, red_open = "SIDEWAYS", None, None
    for row in frame.itertuples(index=False):
        o, c = float(row.open), float(row.close)
        if c > o:
            if red_open is not None and c > red_open:
                trend = "UP"
            green_open = o
        elif c < o:
            if green_open is not None and c < green_open:
                trend = "DOWN"
            red_open = o
    return trend


def positional_metrics(daily, weekly, avg_turnover_cr):
    """Six-rule positional screen; Weekly and Daily trend are mandatory."""
    if len(daily) < 50 or len(weekly) < 2:
        return {"positional_score": 0, "positional_eligible": False,
                "positional_entry": None, "positional_stop_loss": None,
                "positional_target_1": None, "positional_target_2": None, "positional_target_3": None,
                "positional_risk_pct": None, "positional_risk_bucket": "UNKNOWN",
                "positional_missing": "Need 50 daily + 2 weekly completed candles"}
    close = float(daily.iloc[-1]["close"])
    sma20 = float(daily["close"].tail(20).mean())
    sma50 = float(daily["close"].tail(50).mean())
    avg_vol = float(daily["volume"].iloc[-21:-1].mean())
    latest_vol = float(daily.iloc[-1]["volume"])
    weekly_up = trend_flip(weekly) == "UP"
    daily_up = trend_flip(daily) == "UP"
    named_checks = {
        "weekly_bullish": weekly_up,
        "daily_bullish": daily_up,
        "close_above_sma20": close > sma20,
        "close_above_sma50": close > sma50,
        "liquidity_at_least_2cr": avg_turnover_cr >= 2,
        "volume_at_least_1_2x": avg_vol > 0 and latest_vol / avg_vol >= 1.2,
    }
    checks = list(named_checks.values())
    score = sum(checks)
    prev_close = daily["close"].shift(1)
    tr = pd.concat([daily["high"] - daily["low"],
                    (daily["high"] - prev_close).abs(),
                    (daily["low"] - prev_close).abs()], axis=1).max(axis=1)
    atr = float(tr.tail(14).mean()) if len(tr.tail(14)) == 14 else None
    stop = close - 2 * atr if atr is not None and atr > 0 else None
    risk_pct = (close - stop) / close * 100 if stop is not None and close > 0 else None
    risk_bucket = "UNKNOWN" if risk_pct is None else "HIGH_RISK" if risk_pct > 10 else "NORMAL"
    eligible = weekly_up and daily_up and score >= 5 and risk_bucket != "UNKNOWN"
    return {"positional_score": score, "positional_eligible": eligible,
            "positional_checks": named_checks,
            "positional_entry": round(close, 2),
            "positional_stop_loss": round(stop, 2) if stop is not None else None,
            "positional_target_1": round(close + 2 * atr, 2) if atr is not None else None,
            "positional_target_2": round(close + 4 * atr, 2) if atr is not None else None,
            "positional_target_3": round(close + 6 * atr, 2) if atr is not None else None,
            "positional_risk_pct": round(risk_pct, 2) if risk_pct is not None else None,
            "positional_risk_bucket": risk_bucket,
            "positional_missing": "" if atr is not None else "ATR unavailable"}


def swing_metrics(monthly, weekly, daily, avg_turnover_cr):
    checks = [trend_flip(monthly) == "UP", trend_flip(weekly) == "UP",
              trend_flip(daily) == "UP", avg_turnover_cr >= 2]
    enough = len(monthly) >= 2 and len(weekly) >= 2 and len(daily) >= 20
    close = float(daily.iloc[-1]["close"]) if len(daily) else None
    prev_close = daily["close"].shift(1) if len(daily) else pd.Series(dtype=float)
    tr = pd.concat([daily["high"] - daily["low"],
                    (daily["high"] - prev_close).abs(),
                    (daily["low"] - prev_close).abs()], axis=1).max(axis=1) if len(daily) else pd.Series(dtype=float)
    atr = float(tr.tail(14).mean()) if len(tr.tail(14)) == 14 else None
    stop = close - 2 * atr if close is not None and atr is not None and atr > 0 else None
    return {"swing_score": sum(checks), "swing_eligible": bool(enough and all(checks)),
            "swing_entry": round(close, 2) if close is not None else None,
            "swing_stop_loss": round(stop, 2) if stop is not None else None,
            "swing_target_1": round(close + 2 * atr, 2) if close is not None and atr is not None else None,
            "swing_target_2": round(close + 4 * atr, 2) if close is not None and atr is not None else None,
            "swing_target_3": round(close + 6 * atr, 2) if close is not None and atr is not None else None,
            "swing_allocation": "50/30/20",
            "swing_missing": "" if enough and atr is not None else "Need 2 monthly, 2 weekly, 20 daily completed candles and ATR"}


def scan(item):
    symbol, company = item
    raw = fetch_daily(symbol)
    if raw is None:
        return {"symbol": symbol, "company": company, "status": "DATA N/A"}
    daily = closed_daily(raw, now_ist())
    if len(daily) < 30:
        return {"symbol": symbol, "company": company, "status": "INSUFFICIENT HISTORY"}
    weekly = resample_closed(daily, "W-FRI", "WEEKLY", now_ist())
    monthly = resample_closed(daily, "ME", "MONTHLY", now_ist())
    t_month = trend_flip(monthly)
    t_week = trend_flip(weekly)
    t_day = trend_flip(daily)
    recent = daily.tail(20)
    avg_turnover_cr = float((recent["close"] * recent["volume"]).mean()) / 1e7
    liquidity = "HIGH" if avg_turnover_cr >= 10 else "MEDIUM" if avg_turnover_cr >= 2 else "LOW"
    score = sum(x == "UP" for x in (t_month, t_week, t_day))
    eligible = score == 3 and liquidity in ("HIGH", "MEDIUM")
    positional = positional_metrics(daily, weekly, avg_turnover_cr)
    swing = swing_metrics(monthly, weekly, daily, avg_turnover_cr)
    return {
        "symbol": symbol, "company": company, "status": "OK",
        "monthly": t_month, "weekly": t_week, "daily": t_day,
        "score": score, "eligible": eligible, "close": round(float(daily.iloc[-1]["close"]), 2),
        "avg_traded_value_cr": round(avg_turnover_cr, 2), "liquidity": liquidity,
        **positional, **swing,
        "last_completed_session": daily.iloc[-1]["date"].tz_convert("Asia/Kolkata").strftime("%Y-%m-%d")
    }


def main():
    now = now_ist()
    print("TD STOCK SCANNER | FREE EOD PERSONAL MODE")
    print("Source: Yahoo Finance chart endpoint (unofficial; availability/adjustments may vary).")
    print("Uses completed daily candles only. This is NOT the 6/6 intraday scanner.")
    universe = get_universe()
    print(f"NSE EQ universe loaded: {len(universe)} symbols")
    rows = []
    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as pool:
        futures = {pool.submit(scan, item): item for item in universe}
        for n, future in enumerate(as_completed(futures), 1):
            try:
                rows.append(future.result())
            except Exception as exc:
                symbol, company = futures[future]
                rows.append({"symbol": symbol, "company": company, "status": f"ERROR: {exc}"})
            if n % 100 == 0:
                print(f"Processed {n}/{len(universe)}")
    df = pd.DataFrame(rows)
    if df.empty:
        raise RuntimeError("Scanner returned no rows; refusing to create an empty success report.")
    df = df.sort_values(["eligible", "score", "avg_traded_value_cr"],
                        ascending=[False, False, False], na_position="last")
    df.to_csv("td_eod_scan.csv", index=False)
    ok = df[df["status"] == "OK"] if "status" in df else pd.DataFrame()
    eligible = df[df["eligible"] == True] if "eligible" in df else pd.DataFrame()
    print(f"Completed: {len(ok)} | Eligible: {len(eligible)}")
    print(eligible[["symbol", "company", "score", "close", "liquidity", "avg_traded_value_cr"]].head(30).to_string(index=False)
          if not eligible.empty else "No stocks passed all EOD filters.")
    print(f"Generated at: {now.isoformat()}")


if __name__ == "__main__":
    main()
