#!/usr/bin/env python3
"""Build the previous-session Monthly/Weekly/Daily NSE Top-100 shortlist.

Both fully aligned directions are retained: UP/UP/UP and DOWN/DOWN/DOWN.
Mixed or sideways directions and turnover below INR 2 crore are excluded.
"""
import json
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from eod_scanner import get_universe, scan

OUTPUT = Path(__file__).resolve().parent / "data" / "trend-shortlist-latest.json"
MAX_WORKERS = 6
LIMIT = 100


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
    selected = select_top100(rows)
    output = {
        "schema_version": 1,
        "generated_at": datetime.now(ZoneInfo("Asia/Kolkata")).isoformat(),
        "last_completed_session": max(
            (str(x.get("last_completed_session")) for x in rows if x.get("last_completed_session")),
            default=None,
        ),
        "market_data_source": "Yahoo Finance chart endpoint (unofficial; verify independently)",
        "universe_source": "NSE EQ list",
        "selection_rule": "Monthly=Weekly=Daily, all UP or all DOWN; 20-session average traded value >= INR 2 crore; rank by turnover; maximum 100",
        **selected,
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    temp = OUTPUT.with_suffix(".tmp")
    temp.write_text(json.dumps(output, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    temp.replace(OUTPUT)
    print(f"Selected {output['selected_count']} / 100 | UP {output['up_count']} | DOWN {output['down_count']}")
    print(f"Output: {OUTPUT}")


if __name__ == "__main__":
    main()
