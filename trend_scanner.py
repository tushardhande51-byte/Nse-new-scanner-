import io
import os
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime
from zoneinfo import ZoneInfo

import pandas as pd
import requests

NSE_CSV_URLS = [
    "https://nsearchives.nseindia.com/content/equities/EQUITY_L.csv",
    "https://archives.nseindia.com/content/equities/EQUITY_L.csv",
]
NSE_HOME = "https://www.nseindia.com/"
YAHOO_CHART = "https://query1.finance.yahoo.com/v8/finance/chart/{}.NS"
TIMEOUT = 25
MAX_WORKERS = 10
HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
    "Accept": "application/json,text/csv,*/*",
    "Accept-Language": "en-US,en;q=0.9",
}


def now_ist():
    return datetime.now(ZoneInfo("Asia/Kolkata"))


NSE_UNIVERSE_CACHE = "nse_equity_list.csv"


def parse_nse_universe(csv_source):
    frame = pd.read_csv(csv_source)
    frame.columns = [str(c).strip().upper() for c in frame.columns]
    if "SYMBOL" not in frame.columns or "SERIES" not in frame.columns:
        raise ValueError("NSE CSV missing SYMBOL/SERIES")
    frame["SYMBOL"] = frame["SYMBOL"].astype(str).str.strip()
    frame["SERIES"] = frame["SERIES"].astype(str).str.strip().str.upper()
    frame = frame[(frame["SERIES"] == "EQ") & frame["SYMBOL"].str.fullmatch(r"[A-Z0-9&._-]+")]
    frame = frame.drop_duplicates("SYMBOL")
    if frame.empty:
        raise ValueError("NSE EQ universe is empty")
    name_col = "NAME OF COMPANY" if "NAME OF COMPANY" in frame.columns else None
    return [
        (row["SYMBOL"], str(row[name_col]).strip() if name_col else row["SYMBOL"])
        for _, row in frame.iterrows()
    ]


def get_nse_universe():
    session = requests.Session()
    session.headers.update(HEADERS)
    session.headers.update({"Referer": NSE_HOME, "Origin": "https://www.nseindia.com"})
    try:
        session.get(NSE_HOME, timeout=TIMEOUT)
    except requests.RequestException:
        pass
    last_error = None
    for url in NSE_CSV_URLS:
        for attempt in range(2):
            try:
                response = session.get(url, timeout=TIMEOUT)
                response.raise_for_status()
                # Validate before replacing the last-known-good local copy.
                symbols = parse_nse_universe(io.BytesIO(response.content))
                with open(NSE_UNIVERSE_CACHE, "wb") as cache_file:
                    cache_file.write(response.content)
                print(f"NSE EQ universe: fresh download successful ({len(symbols)} symbols).")
                return symbols
            except Exception as exc:
                last_error = exc
                if attempt == 0:
                    time.sleep(2)
    # GitHub Actions restores this file from its Actions cache before running.
    if os.path.exists(NSE_UNIVERSE_CACHE):
        try:
            symbols = parse_nse_universe(NSE_UNIVERSE_CACHE)
            print(
                f"WARNING: NSE download failed ({last_error}). "
                f"Using cached last-known-good EQ list ({len(symbols)} symbols); "
                "the list may be stale, so verify NSE additions/removals."
            )
            return symbols
        except Exception as cache_error:
            print(f"Cached NSE EQ list is invalid: {cache_error}")
    raise RuntimeError(f"Could not download NSE EQ list and no valid cache is available: {last_error}")


def fetch_chart(symbol, period, interval, min_rows=50):
    url = YAHOO_CHART.format(requests.utils.quote(symbol, safe=""))
    params = {"range": period, "interval": interval, "events": "history"}
    for attempt in range(3):
        try:
            response = requests.get(url, params=params, headers=HEADERS, timeout=TIMEOUT)
            if response.status_code == 429:
                time.sleep(2 ** (attempt + 1))
                continue
            response.raise_for_status()
            chart = response.json().get("chart", {})
            if chart.get("error") or not chart.get("result"):
                return None
            result = chart["result"][0]
            quote = result["indicators"]["quote"][0]
            frame = pd.DataFrame({
                "date": pd.to_datetime(result["timestamp"], unit="s", utc=True),
                "open": quote.get("open"),
                "high": quote.get("high"),
                "low": quote.get("low"),
                "close": quote.get("close"),
                "volume": quote.get("volume"),
            }).dropna()
            frame = frame.sort_values("date").reset_index(drop=True)
            return frame if len(frame) >= min_rows else None
        except Exception:
            if attempt < 2:
                time.sleep(1 + attempt)
    return None


def classify_close_direction(frame):
    """
    Evaluate fully closed candles only. Keep the latest opposite-colour candle
    OPEN as the breakout/reversal level, even when one or more same-colour
    candles appear in between:
    - A GREEN candle flips/keeps trend UP when its CLOSE > latest RED OPEN.
    - A RED candle flips/keeps trend DOWN when its CLOSE < latest GREEN OPEN.
    - A new GREEN/RED candle refreshes that colour's OPEN reference.
    Wicks and the currently forming candle are ignored.
    """
    if frame is None or len(frame) < 2 or not {"open", "close"}.issubset(frame.columns):
        return "DATA NOT AVAILABLE"

    candles = frame[["open", "close"]].copy()
    candles["open"] = pd.to_numeric(candles["open"], errors="coerce")
    candles["close"] = pd.to_numeric(candles["close"], errors="coerce")
    candles = candles.dropna().reset_index(drop=True)
    if len(candles) < 2:
        return "DATA NOT AVAILABLE"

    trend = "SIDEWAYS"
    latest_green_open = None
    latest_red_open = None

    for _, candle in candles.iterrows():
        candle_open = float(candle["open"])
        candle_close = float(candle["close"])

        if candle_close > candle_open:  # GREEN candle
            if latest_red_open is not None and candle_close > latest_red_open:
                trend = "UPTREND"
            latest_green_open = candle_open

        elif candle_close < candle_open:  # RED candle
            if latest_green_open is not None and candle_close < latest_green_open:
                trend = "DOWNTREND"
            latest_red_open = candle_open

        # Doji candles do not change trend or either reference level.

    return trend

def keep_only_closed_daily_bars(frame, now):
    """Daily Yahoo bars are dated by session; today's bar is usable only after NSE close."""
    if frame is None or frame.empty:
        return frame
    local_dates = frame["date"].dt.tz_convert("Asia/Kolkata").dt.date
    today = now.date()
    include_today = now.hour > 15 or (now.hour == 15 and now.minute >= 30)
    mask = (local_dates < today) | ((local_dates == today) & include_today)
    return frame.loc[mask].copy().reset_index(drop=True)


def make_period_bars(daily_frame, rule, now, timeframe):
    if daily_frame is None or daily_frame.empty:
        return None
    indexed = daily_frame.set_index("date")
    bars = indexed.resample(rule).agg({
        "open": "first", "high": "max", "low": "min", "close": "last", "volume": "sum"
    }).dropna().reset_index()
    if bars.empty:
        return bars

    local_period_dates = bars["date"].dt.tz_convert("Asia/Kolkata")
    if timeframe == "MONTHLY":
        # The current calendar month is never treated as a completed monthly candle.
        bars = bars.loc[
            (local_period_dates.dt.year < now.year)
            | ((local_period_dates.dt.year == now.year) & (local_period_dates.dt.month < now.month))
        ]
    elif timeframe == "WEEKLY":
        # Include this week's candle only after Friday's NSE session has closed.
        week_is_closed = now.weekday() > 4 or (now.weekday() == 4 and (now.hour > 15 or (now.hour == 15 and now.minute >= 30)))
        current_week = now.isocalendar()[:2]
        week_keys = local_period_dates.apply(lambda d: (d.isocalendar().year, d.isocalendar().week))
        if not week_is_closed:
            bars = bars.loc[week_keys != current_week]
    return bars.reset_index(drop=True)


def keep_only_closed_hourly_bars(frame, now):
    """Keep only completed 60-minute bars, including NSE's final 15:15-15:30 bar."""
    if frame is None or frame.empty:
        return frame
    local_starts = frame["date"].dt.tz_convert("Asia/Kolkata")
    completed = (local_starts + pd.Timedelta(hours=1)) <= now
    final_nse_bar = (
        (local_starts.dt.hour == 15) & (local_starts.dt.minute == 15)
        & (now.hour > 15 or (now.hour == 15 and now.minute >= 30))
    )
    return frame.loc[completed | final_nse_bar].copy().reset_index(drop=True)


def liquidity_metrics(daily_closed):
    """Classify liquidity using 20 completed sessions of average traded value."""
    if daily_closed is None or daily_closed.empty or not {"close", "volume"}.issubset(daily_closed.columns):
        return {"AVG_DAILY_TRADED_VALUE_CR": None, "AVG_DAILY_VOLUME_20D": None, "LIQUIDITY": "DATA NOT AVAILABLE"}
    recent = daily_closed.tail(20).copy()
    close = pd.to_numeric(recent["close"], errors="coerce")
    volume = pd.to_numeric(recent["volume"], errors="coerce")
    turnover = (close * volume).dropna()
    valid_volume = volume.dropna()
    if len(turnover) < 15 or len(valid_volume) < 15:
        return {"AVG_DAILY_TRADED_VALUE_CR": None, "AVG_DAILY_VOLUME_20D": None, "LIQUIDITY": "DATA NOT AVAILABLE"}
    average_turnover_cr = float(turnover.mean()) / 10000000
    average_volume = float(valid_volume.mean())
    liquidity = "HIGH" if average_turnover_cr >= 10 else "MEDIUM" if average_turnover_cr >= 2 else "LOW"
    return {
        "AVG_DAILY_TRADED_VALUE_CR": round(average_turnover_cr, 2),
        "AVG_DAILY_VOLUME_20D": int(average_volume),
        "LIQUIDITY": liquidity,
    }


def scan_symbol(item):
    symbol, company = item
    now = now_ist()
    daily_raw = fetch_chart(symbol, "5y", "1d", min_rows=20)
    if daily_raw is None:
        return {
            "symbol": symbol, "company": company,
            "MONTHLY": "DATA NOT AVAILABLE", "WEEKLY": "DATA NOT AVAILABLE",
            "DAILY": "DATA NOT AVAILABLE", "1 HOUR": "DATA NOT AVAILABLE",
            "AVG_DAILY_TRADED_VALUE_CR": None, "AVG_DAILY_VOLUME_20D": None,
            "LIQUIDITY": "DATA NOT AVAILABLE",
        }

    daily_closed = keep_only_closed_daily_bars(daily_raw, now)
    liquidity_data = liquidity_metrics(daily_closed)
    weekly_closed = make_period_bars(daily_closed, "W-FRI", now, "WEEKLY")
    monthly_closed = make_period_bars(daily_closed, "ME", now, "MONTHLY")

    hourly_raw = fetch_chart(symbol, "730d", "60m", min_rows=2)
    hourly_closed = keep_only_closed_hourly_bars(hourly_raw, now)

    previous_day_close = float(pd.to_numeric(daily_closed["close"], errors="coerce").dropna().iloc[-1]) if daily_closed is not None and not daily_closed.empty else None
    return {
        "symbol": symbol,
        "company": company,
        "MONTHLY": classify_close_direction(monthly_closed),
        "WEEKLY": classify_close_direction(weekly_closed),
        "DAILY": classify_close_direction(daily_closed),
        "1 HOUR": classify_close_direction(hourly_closed),
        "PREVIOUS_DAY_CLOSE": previous_day_close,
        **liquidity_data,
    }


def get_completed_today_15m(intraday, now):
    """Return today's completed 15m candles only, through the latest expected closed slot."""
    if intraday is None or intraday.empty:
        return None
    local = intraday.copy()
    local["local_time"] = local["date"].dt.tz_convert("Asia/Kolkata")
    local = local[local["local_time"].dt.date == now.date()].copy()
    if local.empty:
        return None
    local["clock"] = local["local_time"].dt.strftime("%H:%M")
    local = local[local["local_time"].dt.hour >= 9].copy()
    # At 12:07, the latest fully completed 15m candle should start at 11:45.
    latest_expected_start = now.replace(
        minute=(now.minute // 15) * 15, second=0, microsecond=0
    ) - pd.Timedelta(minutes=15)
    local = local[local["local_time"] <= latest_expected_start].copy()
    local = local.sort_values("local_time").drop_duplicates("clock", keep="last")
    if local.empty:
        return None
    latest_start = local["local_time"].iloc[-1]
    if latest_start < latest_expected_start:
        return None
    return local.reset_index(drop=True)


def confirm_opening_45m(intraday, now, previous_close):
    """Fixed 10:00 confirmation: 09:15, 09:30 and 09:45 completed closes vs prior close."""
    if now.hour < 10:
        return "NOT READY"
    if previous_close is None or pd.isna(previous_close):
        return "DATA NOT AVAILABLE"
    completed = get_completed_today_15m(intraday, now)
    if completed is None:
        return "DATA NOT AVAILABLE"
    opening = completed[completed["clock"].isin(["09:15", "09:30", "09:45"])]
    by_clock = opening.drop_duplicates("clock").set_index("clock")
    expected = ["09:15", "09:30", "09:45"]
    if not all(clock in by_clock.index for clock in expected):
        return "DATA NOT AVAILABLE"
    closes = [float(by_clock.loc[clock, "close"]) for clock in expected]
    if all(value > float(previous_close) for value in closes):
        return "UPTREND"
    if all(value < float(previous_close) for value in closes):
        return "DOWNTREND"
    return "FAIL"


def confirm_runtime_trend(intraday, now, previous_close):
    """Run-time confirmation: every completed 15m close today must remain on the same side of prior close."""
    if previous_close is None or pd.isna(previous_close):
        return "DATA NOT AVAILABLE", None
    completed = get_completed_today_15m(intraday, now)
    if completed is None:
        return "DATA NOT AVAILABLE", None
    if len(completed) < 3:
        return "NOT READY", None
    closes = pd.to_numeric(completed["close"], errors="coerce").dropna()
    if len(closes) != len(completed):
        return "DATA NOT AVAILABLE", None
    if (closes > float(previous_close)).all():
        return "UPTREND", completed["local_time"].iloc[-1].strftime("%H:%M")
    if (closes < float(previous_close)).all():
        return "DOWNTREND", completed["local_time"].iloc[-1].strftime("%H:%M")
    return "FAIL", completed["local_time"].iloc[-1].strftime("%H:%M")


def time_matched_volume_metrics(intraday, now, previous_close):
    """Compare today's cumulative completed-15m volume with the same clock slots over prior 20 sessions."""
    completed = get_completed_today_15m(intraday, now)
    if completed is None or previous_close is None or float(previous_close) <= 0:
        return None
    clocks = completed["clock"].tolist()
    if not clocks:
        return None
    today_volume = pd.to_numeric(completed["volume"], errors="coerce")
    if today_volume.isna().any():
        return None
    today_volume = float(today_volume.sum())

    history = intraday.copy()
    history["local_time"] = history["date"].dt.tz_convert("Asia/Kolkata")
    history["session_date"] = history["local_time"].dt.date
    history["clock"] = history["local_time"].dt.strftime("%H:%M")
    history = history[history["session_date"] < now.date()]
    history = history[history["clock"].isin(clocks)].copy()
    historical = []
    for session_date, group in history.groupby("session_date"):
        by_clock = group.drop_duplicates("clock").set_index("clock")
        if not all(clock in by_clock.index for clock in clocks):
            continue
        values = pd.to_numeric(by_clock.loc[clocks, "volume"], errors="coerce")
        if values.isna().any():
            continue
        historical.append((session_date, float(values.sum())))
    historical.sort(key=lambda item: item[0], reverse=True)
    historical = historical[:20]
    if len(historical) < 20:
        return None

    average_volume = sum(value for _, value in historical) / len(historical)
    if average_volume <= 0:
        return None
    latest_close = float(completed.iloc[-1]["close"])
    change_pct = (latest_close / float(previous_close) - 1) * 100
    relative_volume = today_volume / average_volume

    # Compare latest completed 15m candle with the same clock slot over prior sessions.
    latest_clock = completed.iloc[-1]["clock"]
    latest_volume = float(pd.to_numeric(pd.Series([completed.iloc[-1]["volume"]]), errors="coerce").iloc[0])
    slot_history = history[history["clock"] == latest_clock].copy()
    slot_averages = []
    for session_date, group in slot_history.groupby("session_date"):
        values = pd.to_numeric(group["volume"], errors="coerce").dropna()
        if len(values):
            slot_averages.append((session_date, float(values.iloc[-1])))
    slot_averages.sort(key=lambda item: item[0], reverse=True)
    slot_averages = slot_averages[:20]
    if len(slot_averages) < 15:
        latest_candle_rvol = None
        average_slot_volume = None
    else:
        average_slot_volume = sum(value for _, value in slot_averages) / len(slot_averages)
        latest_candle_rvol = latest_volume / average_slot_volume if average_slot_volume > 0 else None

    volume_label = (
        "STRONG" if relative_volume >= 1.5 else
        "MODERATE" if relative_volume >= 1.2 else
        "NORMAL"
    )
    latest_volume_label = (
        "STRONG" if latest_candle_rvol is not None and latest_candle_rvol >= 1.2 else
        "NORMAL" if latest_candle_rvol is not None and latest_candle_rvol >= 0.8 else
        "WEAK" if latest_candle_rvol is not None else
        "DATA NOT AVAILABLE"
    )
    return {
        "SESSION_VOLUME_TO_TIME": int(today_volume),
        "AVG_20D_SAME_TIME_VOLUME": round(average_volume, 1),
        "RELATIVE_VOLUME_TO_TIME": round(relative_volume, 2),
        "VOLUME_STRENGTH": volume_label,
        "LATEST_15M_VOLUME": int(latest_volume),
        "LATEST_15M_AVG_20D_SAME_SLOT": round(average_slot_volume, 1) if average_slot_volume is not None else None,
        "LATEST_15M_RVOL": round(latest_candle_rvol, 2) if latest_candle_rvol is not None else None,
        "LATEST_15M_VOLUME_STRENGTH": latest_volume_label,
        "CHANGE_FROM_PREV_CLOSE_PCT": round(change_pct, 2),
        "TREND_STRENGTH_PCT": round(abs(change_pct), 2),
        "DATA_AS_OF": completed["local_time"].iloc[-1].strftime("%H:%M"),
    }




def opening_range_breakout_5m(symbol, direction, now):
    """
    Build the opening range from completed 5m candles 09:15 through 09:55
    (the 09:55 candle completes at 10:00). Confirm a breakout only when a
    later completed 5m candle CLOSES beyond the range high/low.
    """
    empty = {
        "BREAKOUT_LEVEL": None, "BREAKOUT_STATUS": "5M DATA NOT AVAILABLE",
        "BREAKOUT_CANDLE_TIME": None, "BREAKOUT_CANDLE_CLOSE": None,
        "OPENING_RANGE_HIGH": None, "OPENING_RANGE_LOW": None,
    }
    raw = fetch_chart(symbol, "60d", "5m", min_rows=10)
    if raw is None or raw.empty:
        return empty
    frame = raw.copy()
    frame["local_time"] = frame["date"].dt.tz_convert("Asia/Kolkata")
    frame = frame[frame["local_time"].dt.date == now.date()].copy()
    if frame.empty:
        return empty
    frame = frame[(frame["local_time"] + pd.Timedelta(minutes=5)) <= now].copy()
    frame = frame.sort_values("local_time").drop_duplicates("local_time", keep="last")
    frame["clock"] = frame["local_time"].dt.strftime("%H:%M")
    opening = frame[frame["clock"].isin([
        "09:15", "09:20", "09:25", "09:30", "09:35",
        "09:40", "09:45", "09:50", "09:55"
    ])].copy()
    expected = ["09:15", "09:20", "09:25", "09:30", "09:35",
                "09:40", "09:45", "09:50", "09:55"]
    if not all(clock in set(opening["clock"]) for clock in expected):
        return empty
    range_high = float(pd.to_numeric(opening["high"], errors="coerce").max())
    range_low = float(pd.to_numeric(opening["low"], errors="coerce").min())
    if pd.isna(range_high) or pd.isna(range_low):
        return empty

    result = dict(empty)
    result["OPENING_RANGE_HIGH"] = round(range_high, 2)
    result["OPENING_RANGE_LOW"] = round(range_low, 2)
    direction = str(direction).upper()
    if direction == "UPTREND":
        level = range_high
        result["BREAKOUT_LEVEL"] = round(level, 2)
        result["BREAKOUT_STATUS"] = "WAITING FOR 5M CLOSE"
        post_range = frame[frame["local_time"] >= pd.Timestamp(now.date(), tz="Asia/Kolkata") + pd.Timedelta(hours=10)]
        crossed = post_range[pd.to_numeric(post_range["close"], errors="coerce") > level]
        if not crossed.empty:
            candle = crossed.iloc[0]
            result["BREAKOUT_STATUS"] = "UP BREAKOUT CONFIRMED"
            result["BREAKOUT_CANDLE_TIME"] = candle["local_time"].strftime("%H:%M")
            result["BREAKOUT_CANDLE_CLOSE"] = round(float(candle["close"]), 2)
    elif direction == "DOWNTREND":
        level = range_low
        result["BREAKOUT_LEVEL"] = round(level, 2)
        result["BREAKOUT_STATUS"] = "WAITING FOR 5M CLOSE"
        post_range = frame[frame["local_time"] >= pd.Timestamp(now.date(), tz="Asia/Kolkata") + pd.Timedelta(hours=10)]
        crossed = post_range[pd.to_numeric(post_range["close"], errors="coerce") < level]
        if not crossed.empty:
            candle = crossed.iloc[0]
            result["BREAKOUT_STATUS"] = "DOWN BREAKDOWN CONFIRMED"
            result["BREAKOUT_CANDLE_TIME"] = candle["local_time"].strftime("%H:%M")
            result["BREAKOUT_CANDLE_CLOSE"] = round(float(candle["close"]), 2)
    else:
        result["BREAKOUT_STATUS"] = "TREND DIRECTION N/A"
    return result


def split_telegram_message(message, max_length=3500):
    chunks, current = [], ""
    for line in message.splitlines():
        while len(line) > max_length:
            if current:
                chunks.append(current)
                current = ""
            chunks.append(line[:max_length])
            line = line[max_length:]
        candidate = line if not current else current + "\n" + line
        if len(candidate) > max_length:
            if current:
                chunks.append(current)
            current = line
        else:
            current = candidate
    if current:
        chunks.append(current)
    return chunks or [""]


def send_telegram(message):
    token = os.getenv("TELEGRAM_BOT_TOKEN", "").strip()
    chat_id = os.getenv("TELEGRAM_CHAT_ID", "").strip()
    if not token or not chat_id:
        print("Telegram not sent: bot token/chat ID secret missing.")
        return False
    chunks = split_telegram_message(message)
    for index, chunk in enumerate(chunks, 1):
        text_to_send = f"[Part {index}/{len(chunks)}]\n{chunk}" if len(chunks) > 1 else chunk
        try:
            response = requests.post(
                f"https://api.telegram.org/bot{token}/sendMessage",
                json={"chat_id": chat_id, "text": text_to_send, "disable_web_page_preview": True},
                timeout=TIMEOUT,
            )
            if not response.ok or not response.json().get("ok"):
                print(f"Telegram error part {index}/{len(chunks)}: HTTP {response.status_code} {response.text[:400]}")
                return False
            print(f"Telegram part delivered: {index}/{len(chunks)}")
        except Exception as exc:
            print(f"Telegram delivery failed: {exc}")
            return False
        if index < len(chunks):
            time.sleep(1)
    return True


def main():
    started = now_ist()
    print(f"NSE MULTI-TIMEFRAME TREND SCANNER | {started:%Y-%m-%d %H:%M:%S %Z}")
    print("Trend rule: closed candles only. Green CLOSE is checked against the latest Red OPEN (even across intervening Green candles); Red CLOSE is checked against the latest Green OPEN (even across intervening Red candles). Same-colour candles refresh their own OPEN reference. Wicks/live candle ignored. No EMA.")
    print("Timeframes: Monthly, Weekly, Daily, 1 Hour. This scanner is separate from the Daily 6/6 swing scanner.")
    universe = get_nse_universe()
    print(f"NSE EQ symbols downloaded: {len(universe)}")
    results, errors = [], 0
    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as pool:
        futures = {pool.submit(scan_symbol, item): item[0] for item in universe}
        for count, future in enumerate(as_completed(futures), 1):
            symbol = futures[future]
            try:
                result = future.result()
                results.append(result)
            except Exception as exc:
                errors += 1
                print(f"ERROR {symbol}: {exc}")
            if count % 100 == 0:
                print(f"Progress: {count}/{len(universe)} | scanned={len(results)} | errors={errors}")
    results.sort(key=lambda x: x["symbol"])
    # One consolidated row per stock: show all four timeframe directions together.
    for row in results:
        states = [row.get(tf, "DATA NOT AVAILABLE") for tf in ["MONTHLY", "WEEKLY", "DAILY", "1 HOUR"]]
        if all(state == "UPTREND" for state in states):
            row["ALIGNMENT"] = "4/4 UPTREND"
        elif all(state == "DOWNTREND" for state in states):
            row["ALIGNMENT"] = "4/4 DOWNTREND"
        elif any(state == "DATA NOT AVAILABLE" for state in states):
            row["ALIGNMENT"] = "INCOMPLETE DATA"
        else:
            row["ALIGNMENT"] = "MIXED / SIDEWAYS"

    # 6/6 rule: the fixed 10:00 opening trend AND the trend through this run-time must agree.
    base_aligned = [x for x in results if x.get("ALIGNMENT") in ("4/4 UPTREND", "4/4 DOWNTREND")]
    live_checked = []
    rejected_10am = 0
    rejected_runtime = 0
    if now_ist().hour < 10:
        print("10:00 confirmation is not ready; no trend candidates will be published.")
    else:
        with ThreadPoolExecutor(max_workers=MAX_WORKERS) as pool:
            checks = {
                pool.submit(fetch_chart, row["symbol"], "60d", "15m", 3): row
                for row in base_aligned
            }
            for future in as_completed(checks):
                row = checks[future]
                try:
                    intraday = future.result()
                except Exception as exc:
                    print(f"15m data error {row['symbol']}: {exc}")
                    intraday = None
                previous_close = row.get("PREVIOUS_DAY_CLOSE")
                opening_confirmation = confirm_opening_45m(intraday, now_ist(), previous_close)
                expected_direction = "UPTREND" if row["ALIGNMENT"] == "4/4 UPTREND" else "DOWNTREND"
                if opening_confirmation != expected_direction:
                    rejected_10am += 1
                    continue
                runtime_confirmation, data_as_of = confirm_runtime_trend(intraday, now_ist(), previous_close)
                if runtime_confirmation != expected_direction:
                    rejected_runtime += 1
                    continue

                row["15M 10AM"] = opening_confirmation
                row["15M RUN-TIME"] = runtime_confirmation
                row["DATA_AS_OF"] = data_as_of
                row["ALIGNMENT"] = "6/6 UPTREND" if expected_direction == "UPTREND" else "6/6 DOWNTREND"
                volume_data = time_matched_volume_metrics(intraday, now_ist(), previous_close)
                if volume_data is None:
                    row["VOLUME_DATA_STATUS"] = "NOT AVAILABLE - 20 complete same-time sessions required"
                    row["RELATIVE_VOLUME_TO_TIME"] = None
                    row["VOLUME_STRENGTH"] = "DATA NOT AVAILABLE"
                    row["LATEST_15M_VOLUME"] = None
                    row["LATEST_15M_AVG_20D_SAME_SLOT"] = None
                    row["LATEST_15M_RVOL"] = None
                    row["LATEST_15M_VOLUME_STRENGTH"] = "DATA NOT AVAILABLE"
                    row["CHANGE_FROM_PREV_CLOSE_PCT"] = None
                    row["TREND_STRENGTH_PCT"] = None
                else:
                    row.update(volume_data)
                    row["VOLUME_DATA_STATUS"] = "OK"
                    row["DATA_AS_OF"] = volume_data["DATA_AS_OF"]
                rvol = row.get("RELATIVE_VOLUME_TO_TIME")
                latest_rvol = row.get("LATEST_15M_RVOL")
                liquidity = row.get("LIQUIDITY", "DATA NOT AVAILABLE")
                if liquidity == "LOW":
                    row["STATUS"] = "🔴 RED - LOW LIQUIDITY"
                elif liquidity == "DATA NOT AVAILABLE":
                    row["STATUS"] = "🟡 YELLOW - LIQUIDITY DATA N/A"
                elif rvol is not None and rvol >= 1.5 and latest_rvol is not None and latest_rvol >= 0.8:
                    row["STATUS"] = "🟢 GREEN - STRONG TREND"
                elif latest_rvol is not None and latest_rvol < 0.8:
                    row["STATUS"] = "🟡 YELLOW - LATEST 15M VOLUME WEAK"
                else:
                    row["STATUS"] = "🟡 YELLOW - WATCH"
                live_checked.append(row)

    all_up = [x["symbol"] for x in live_checked if x.get("ALIGNMENT") == "6/6 UPTREND"]
    all_down = [x["symbol"] for x in live_checked if x.get("ALIGNMENT") == "6/6 DOWNTREND"]
    volume_ranked = sorted(
        [x for x in live_checked if x.get("RELATIVE_VOLUME_TO_TIME") is not None],
        key=lambda x: x["RELATIVE_VOLUME_TO_TIME"], reverse=True
    )
    trend_ranked = sorted(
        [x for x in live_checked if x.get("TREND_STRENGTH_PCT") is not None],
        key=lambda x: x["TREND_STRENGTH_PCT"], reverse=True
    )
    # Transparent ranking: 60% capped relative volume + 40% capped absolute move.
    for item in live_checked:
        rvol = item.get("RELATIVE_VOLUME_TO_TIME")
        move = item.get("TREND_STRENGTH_PCT")
        item["COMBINED_SCORE"] = (
            round(60 * min(float(rvol), 5.0) / 5.0 + 40 * min(float(move), 5.0) / 5.0, 1)
            if rvol is not None and move is not None else None
        )
    combined_ranked = sorted(
        [x for x in live_checked if x.get("COMBINED_SCORE") is not None],
        key=lambda x: x["COMBINED_SCORE"], reverse=True
    )

    # Final report watchlist: strict 6/6, GREEN volume confirmation, and avoid
    # chasing a stock already extended more than 10% from the previous close.
    final_watchlist = [
        x for x in combined_ranked
        if x.get("STATUS", "").startswith("🟢 GREEN")
        and x.get("LIQUIDITY") in ("HIGH", "MEDIUM")
        and x.get("LATEST_15M_RVOL") is not None
        and x.get("LATEST_15M_RVOL") >= 0.8
        and x.get("TREND_STRENGTH_PCT") is not None
        and x["TREND_STRENGTH_PCT"] <= 10.0
    ][:5]
    for rank, item in enumerate(final_watchlist, 1):
        item["FINAL_WATCHLIST_RANK"] = rank
        direction = "UPTREND" if item.get("ALIGNMENT") == "6/6 UPTREND" else "DOWNTREND"
        item.update(opening_range_breakout_5m(item["symbol"], direction, now_ist()))

    live_checked.sort(key=lambda x: x["symbol"])
    pd.DataFrame(
        live_checked,
        columns=[
            "symbol", "company", "MONTHLY", "WEEKLY", "DAILY", "1 HOUR",
            "15M 10AM", "15M RUN-TIME", "ALIGNMENT", "STATUS", "DATA_AS_OF", "PREVIOUS_DAY_CLOSE",
            "SESSION_VOLUME_TO_TIME", "AVG_20D_SAME_TIME_VOLUME",
            "RELATIVE_VOLUME_TO_TIME", "VOLUME_STRENGTH",
            "LATEST_15M_VOLUME", "LATEST_15M_AVG_20D_SAME_SLOT",
            "LATEST_15M_RVOL", "LATEST_15M_VOLUME_STRENGTH",
            "AVG_DAILY_TRADED_VALUE_CR", "AVG_DAILY_VOLUME_20D", "LIQUIDITY",
            "CHANGE_FROM_PREV_CLOSE_PCT", "TREND_STRENGTH_PCT", "COMBINED_SCORE",
            "FINAL_WATCHLIST_RANK", "VOLUME_DATA_STATUS",
            "OPENING_RANGE_HIGH", "OPENING_RANGE_LOW", "BREAKOUT_LEVEL",
            "BREAKOUT_STATUS", "BREAKOUT_CANDLE_TIME", "BREAKOUT_CANDLE_CLOSE",
        ],
    ).to_csv("nse_timeframe_trends.csv", index=False)

    report_as_of = now_ist()
    latest_data_time = max([x.get("DATA_AS_OF", "N/A") for x in live_checked], default="N/A")
    green_count = sum(1 for x in live_checked if x.get("STATUS", "").startswith("🟢 GREEN"))
    yellow_count = sum(1 for x in live_checked if x.get("STATUS", "").startswith("🟡 YELLOW"))
    red_count = rejected_10am + rejected_runtime
    low_liquidity_count = sum(1 for x in live_checked if x.get("LIQUIDITY") == "LOW")
    lines = [
        "━━━━━━━━━━━━━━━━━━━━━━━━",
        "📊 NSE MULTI-TIMEFRAME | LIVE TREND REPORT",
        "━━━━━━━━━━━━━━━━━━━━━━━━",
        f"📅 Date/Run: {report_as_of:%d-%m-%Y %H:%M IST}",
        f"📊 NSE EQ: {len(universe)} | Scanned: {len(results)} | Errors: {errors}",
        f"⏱️ Latest completed 15m candle: {latest_data_time} IST",
        f"✅ Strict 6/6 candidates: {len(live_checked)}",
        "",
        "📌 SCANNER RULES",
        "• Monthly + Weekly + Daily + 1 Hour directions must align.",
        "• 10 AM: 09:15, 09:30, 09:45 closes must stay on one side of previous close.",
        "• Run-time: every completed 15m close through this run must stay on that same side.",
        "• Monthly/Weekly/Daily/1H: Green CLOSE is checked against the latest Red OPEN; Red CLOSE is checked against the latest Green OPEN, even across intervening same-colour candles.",
        "• Same-colour candles refresh their own OPEN reference. Only fully closed candles; wicks and running candles are ignored. No EMA.",
        "• Liquidity: 20-day average traded value >=₹10 Cr = HIGH; ₹2–10 Cr = MEDIUM; below ₹2 Cr = LOW.",
        "• Latest 15m volume is compared with the same 15m clock slot over the previous 20 sessions.",
        "• Small/Mid/Large caps remain eligible if liquidity is adequate; LOW liquidity is excluded from final watchlist.",
        "• Top 5 breakout: use completed 5m candles from 09:15 through 09:55; UP level = highest HIGH, DOWN level = lowest LOW.",
        "• Breakout/breakdown is confirmed only when a later completed 5m candle CLOSES beyond that level; wick crossing alone does not count.",
        "• Top 5 is a watchlist ranking, NOT an automatic buy signal.",
        "━━━━━━━━━━━━━━━━━━━━━━━━",
        "",
        "🛡️ STATUS SUMMARY",
        f"🟢 GREEN - STRONG: {green_count} | 🟡 YELLOW - WATCH: {yellow_count} | 🔴 LOW LIQUIDITY: {low_liquidity_count}",
        f"🔴 RED - REJECT: {red_count} (10AM failed/unavailable: {rejected_10am} | Run-time failed/unavailable: {rejected_runtime})",
        f"6/6 UPTREND: {len(all_up)} | 6/6 DOWNTREND: {len(all_down)}",
        "",
        "🏆 TOP 5 FINAL WATCHLIST",
        "Strict 6/6 + cumulative same-time RVOL >=1.5x + latest 15m RVOL >=0.8x + HIGH/MEDIUM liquidity + move <=10%.",
        "",
    ]
    if final_watchlist:
        for rank, x in enumerate(final_watchlist, 1):
            lines.extend([
                f"{rank}. {x['symbol']} - {x.get('company', x['symbol'])}",
                f"   Score: {x['COMBINED_SCORE']:.1f}/100 | Session RVOL: {x['RELATIVE_VOLUME_TO_TIME']:.2f}x",
                f"   Latest 15m RVOL: {x.get('LATEST_15M_RVOL') if x.get('LATEST_15M_RVOL') is not None else 'N/A'}x | Liquidity: {x.get('LIQUIDITY', 'N/A')} (₹{x.get('AVG_DAILY_TRADED_VALUE_CR') if x.get('AVG_DAILY_TRADED_VALUE_CR') is not None else 'N/A'} Cr/day)",
                f"   Move: {x['CHANGE_FROM_PREV_CLOSE_PCT']:+.2f}% | {x['ALIGNMENT']} | {x['STATUS']}",
                f"   Data as of: {x.get('DATA_AS_OF', 'N/A')} IST",
                f"   5M Breakout Level: ₹{x.get('BREAKOUT_LEVEL') if x.get('BREAKOUT_LEVEL') is not None else 'N/A'} | {x.get('BREAKOUT_STATUS', 'N/A')}",
                f"   5M Breakout Candle: {x.get('BREAKOUT_CANDLE_TIME') or 'N/A'} | Close: ₹{x.get('BREAKOUT_CANDLE_CLOSE') if x.get('BREAKOUT_CANDLE_CLOSE') is not None else 'N/A'}",
                "",
            ])
    else:
        lines.append("No stock met all final watchlist rules. No forced picks.")
    lines.extend(["📋 ALL STRICT 6/6 CANDIDATES", ""])
    if live_checked:
        for rank, x in enumerate(sorted(live_checked, key=lambda z: z.get("COMBINED_SCORE") or -1, reverse=True), 1):
            rvol = x.get("RELATIVE_VOLUME_TO_TIME")
            move = x.get("CHANGE_FROM_PREV_CLOSE_PCT")
            lines.extend([
                f"{rank}. {x['symbol']} - {x.get('company', x['symbol'])}",
                f"   M/W/D/1H: {x.get('MONTHLY')} / {x.get('WEEKLY')} / {x.get('DAILY')} / {x.get('1 HOUR')}",
                f"   10AM: {x.get('15M 10AM', 'N/A')} | Run-time: {x.get('15M RUN-TIME', 'N/A')}",
                f"   Session RVOL: {f'{rvol:.2f}x' if rvol is not None else 'N/A'} | Latest 15m RVOL: {x.get('LATEST_15M_RVOL') if x.get('LATEST_15M_RVOL') is not None else 'N/A'}x",
                f"   Avg Turnover: ₹{x.get('AVG_DAILY_TRADED_VALUE_CR') if x.get('AVG_DAILY_TRADED_VALUE_CR') is not None else 'N/A'} Cr/day | Liquidity: {x.get('LIQUIDITY', 'N/A')}",
                f"   Move: {f'{move:+.2f}%' if move is not None else 'N/A'} | Status: {x.get('STATUS', 'N/A')} | Data: {x.get('DATA_AS_OF', 'N/A')} IST",
                "",
            ])
    else:
        lines.append("No stock passed the complete 6/6 trend confirmation.")
    lines.extend(["📊 TOP VOLUME", ""])
    if volume_ranked:
        for rank, x in enumerate(volume_ranked[:10], 1):
            lines.append(f"{rank}. {x['symbol']} | RVOL {x['RELATIVE_VOLUME_TO_TIME']:.2f}x | {x['VOLUME_STRENGTH']} | {x['STATUS']}")
    else:
        lines.append("Same-time relative-volume data unavailable.")
    lines.extend(["", "📈 TOP TREND STRENGTH", ""])
    if trend_ranked:
        for rank, x in enumerate(trend_ranked[:10], 1):
            lines.append(f"{rank}. {x['symbol']} | Move {x['CHANGE_FROM_PREV_CLOSE_PCT']:+.2f}% | {x['ALIGNMENT']} | {x['STATUS']}")
    else:
        lines.append("Trend-strength data unavailable.")
    lines.extend([
        "",
        "🛡️ FINAL RISK / ENTRY NOTES",
        "🟢 GREEN = 6/6 + cumulative same-time RVOL >=1.5x + latest 15m RVOL >=0.8x + HIGH/MEDIUM liquidity.",
        "🟡 YELLOW = 6/6 but volume confirmation is weak/incomplete or liquidity data unavailable.",
        "🔴 RED = low liquidity (20-day average traded value below ₹2 Cr/day) or a required trend confirmation failed.",
        "Final watchlist excludes LOW liquidity and moves above 10%; fewer than 5 shown if fewer qualify.",
        "Latest 15m RVOL: >=1.2x STRONG, 0.8–1.19x NORMAL, below 0.8x WEAK.",
        "5M opening range is based on 09:15–09:55 completed candles (09:55 candle closes at 10:00); UP uses highest HIGH, DOWN uses lowest LOW.",
        "Breakout confirmation requires a later completed 5-minute candle CLOSE beyond the level; wick-only cross is not confirmation.",
        "Combined score is a ranking heuristic only; plan stop-loss and risk before any trade.",
        "If Yahoo intraday data is delayed/incomplete, verify candle timestamp before trading.",
        "CSV artifact: nse_timeframe_trends.csv. No orders placed.",
    ])
    message = "\n".join(lines)
    print(message)
    delivered = send_telegram(message)
    print(f"Telegram delivered: {delivered}")
    print(f"Finished: {now_ist():%Y-%m-%d %H:%M:%S %Z}; errors={errors}; rows={len(results)}")


if __name__ == "__main__":
    main()
