#!/usr/bin/env python3
# Updated shortlist publishing workflow trigger.
# Rebuild both current-session 100/500 reports for the TD 500-stock Intraday rollout.
"""Build previous-session 100-stock Intraday and 500-stock 52W NSE shortlists.

Both fully aligned directions are retained: UP/UP/UP and DOWN/DOWN/DOWN.
Mixed or sideways directions and turnover below INR 2 crore are excluded.
"""
import json
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime
import time

import pandas as pd
import requests
from pathlib import Path
from zoneinfo import ZoneInfo

from eod_scanner import get_universe, scan, HEADERS, TIMEOUT, YAHOO_CHART, now_ist

OUTPUT = Path(__file__).resolve().parent / "data" / "trend-shortlist-latest.json"
OUTPUT_500 = Path(__file__).resolve().parent / "data" / "trend-shortlist-500-latest.json"
MAX_WORKERS = 6
LIMIT = 100
LIMIT_52W = 500


def aligned_direction(row):
    values = [str(row.get(k, "")).upper() for k in ("monthly", "weekly", "daily")]
    if values == ["UP", "UP", "UP"]:
        return "UP"
    if values == ["DOWN", "DOWN", "DOWN"]:
        return "DOWN"
    return None


def select_top100(rows, limit=LIMIT):
    eligible = []
    rejected = {"data": 0, "mixed_direction": 0, "liquidity": 0}
    for row in rows:
        if row.get("status") != "OK":
            rejected["data"] += 1
            continue
        direction = aligned_direction(row)
        if not direction:
            rejected["mixed_direction"] += 1
            continue
        turnover = row.get("avg_traded_value_cr")
        if not isinstance(turnover, (int, float)) or turnover < 2:
            rejected["liquidity"] += 1
            continue
        eligible.append({**row, "direction": direction, "prefilter": "3/3 PASS"})
    eligible.sort(key=lambda x: (-float(x["avg_traded_value_cr"]), x["symbol"]))
    selected = [{**row, "rank": i + 1} for i, row in enumerate(eligible[:limit])]
    return {
        "universe_count": len(rows),
        "eligible_count": len(eligible),
        "selected_count": len(selected),
        "limit": limit,
        "rejected": rejected,
        "up_count": sum(x["direction"] == "UP" for x in selected),
        "down_count": sum(x["direction"] == "DOWN" for x in selected),
        "overflow_count": max(0, len(eligible) - len(selected)),
        "stocks": selected,
    }



def fetch_all_time_high(symbol, now):
    """Check whether the latest completed daily candle touched/broke the prior lifetime high."""
    url = YAHOO_CHART.format(requests.utils.quote(symbol, safe=""))
    last_error = None
    for attempt in range(3):
        try:
            response = requests.get(url, params={"range": "max", "interval": "1d", "events": "history"},
                                    headers=HEADERS, timeout=TIMEOUT)
            if response.status_code == 429:
                time.sleep(2 ** (attempt + 1))
                continue
            response.raise_for_status()
            payload = response.json().get("chart", {})
            if payload.get("error") or not payload.get("result"):
                raise ValueError("Lifetime daily history unavailable")
            item = payload["result"][0]
            quote = item["indicators"]["quote"][0]
            frame = pd.DataFrame({
                "timestamp": pd.to_datetime(item.get("timestamp", []), unit="s", utc=True),
                "high": quote.get("high", []),
            }).dropna(subset=["timestamp", "high"])
            if frame.empty:
                raise ValueError("No valid lifetime daily candles")
            local = frame["timestamp"].dt.tz_convert("Asia/Kolkata")
            market_closed = now.hour > 15 or (now.hour == 15 and now.minute >= 30)
            frame = frame.loc[(local.dt.date < now.date()) | ((local.dt.date == now.date()) & market_closed)]
            frame = frame.sort_values("timestamp").reset_index(drop=True)
            if len(frame) < 2:
                raise ValueError("Insufficient completed lifetime candles")
            latest = frame.iloc[-1]
            previous_high = float(frame.iloc[:-1]["high"].max())
            lifetime_high = float(frame["high"].max())
            high_date = frame.loc[frame["high"].idxmax(), "timestamp"].tz_convert("Asia/Kolkata").strftime("%Y-%m-%d")
            latest_high = float(latest["high"])
            return {
                "at_all_time_high": bool(latest_high >= previous_high * (1 - 1e-6)),
                "ath_checked": True,
                "ath_price": round(lifetime_high, 2),
                "ath_date": high_date,
                "ath_session_high": round(latest_high, 2),
                "ath_previous_high": round(previous_high, 2),
                "ath_error": None,
            }
        except Exception as exc:
            last_error = exc
            if attempt < 2:
                time.sleep(attempt + 1)
    return {"at_all_time_high": False, "ath_checked": False, "ath_error": str(last_error or "Lifetime history unavailable"),
            "ath_price": None, "ath_date": None, "ath_session_high": None, "ath_previous_high": None}


def main():
    universe = get_universe()
    print(f"NSE EQ universe: {len(universe)}")
    rows = []
    with ThreadPoolExecutor(max_workers=MAX_WORKERS) as pool:
        jobs = {pool.submit(scan, item): item for item in universe}
        for n, future in enumerate(as_completed(jobs), 1):
            symbol, company = jobs[future]
            try:
                rows.append(future.result())
            except Exception as exc:
                rows.append({"symbol": symbol, "company": company, "status": "ERROR", "error": str(exc)})
            if n % 100 == 0:
                print(f"Processed {n}/{len(universe)}")
    selected_100 = select_top100(rows, LIMIT)
    selected_500 = select_top100(rows, LIMIT_52W)
    print(f"Checking lifetime ATH history for {len(selected_500['stocks'])} shortlisted 52W stocks")
    with ThreadPoolExecutor(max_workers=4) as pool:
        ath_jobs = {pool.submit(fetch_all_time_high, stock["symbol"], now_ist()): stock
                    for stock in selected_500["stocks"]}
        for n, future in enumerate(as_completed(ath_jobs), 1):
            stock = ath_jobs[future]
            try:
                stock.update(future.result())
            except Exception as exc:
                stock.update({"at_all_time_high": False, "ath_checked": False, "ath_error": str(exc),
                              "ath_price": None, "ath_date": None, "ath_session_high": None})
            if n % 50 == 0:
                print(f"ATH history checked {n}/{len(selected_500['stocks'])}")

    common = {
        "schema_version": 1,
        "generated_at": datetime.now(ZoneInfo("Asia/Kolkata")).isoformat(),
        "last_completed_session": max(
            (str(x.get("last_completed_session")) for x in rows if x.get("last_completed_session")),
            default=None,
        ),
        "market_data_source": "Yahoo Finance chart endpoint (unofficial; verify independently)",
        "universe_source": "NSE EQ list",
    }
    output_100 = {
        **common,
        "selection_rule": "Monthly=Weekly=Daily, all UP or all DOWN; 20-session average traded value >= INR 2 crore; rank by turnover; maximum 100",
        **selected_100,
    }
    output_500 = {
        **common,
        "selection_rule": "Monthly=Weekly=Daily, all UP or all DOWN; 20-session average traded value >= INR 2 crore; rank by turnover; maximum 500 for 52W scan",
        **selected_500,
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    for destination, payload in ((OUTPUT, output_100), (OUTPUT_500, output_500)):
        temp = destination.with_suffix(".tmp")
        temp.write_text(json.dumps(payload, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
        temp.replace(destination)
    print(f"Intraday shortlist: {output_100['selected_count']} / 100 | UP {output_100['up_count']} | DOWN {output_100['down_count']}")
    print(f"52W shortlist: {output_500['selected_count']} / 500 | UP {output_500['up_count']} | DOWN {output_500['down_count']}")
    print(f"Outputs: {OUTPUT} and {OUTPUT_500}")


if __name__ == "__main__":
    main()
# Manual refresh trigger: rebuild aligned 100/500 shortlist reports.
