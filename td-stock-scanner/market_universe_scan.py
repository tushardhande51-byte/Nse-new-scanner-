#!/usr/bin/env python3
"""NSE-wide EOD positional scan, split into Cash, Futures and Options universes.

Uses the existing six-rule positional calculation from eod_scanner.py.
Market data is Yahoo Finance chart data (unofficial); FYERS symbol master is used
only to identify the current NSE cash and F&O instrument universe.
"""
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import requests

from eod_scanner import get_universe, scan

FO_MASTER_URL = "https://public.fyers.in/sym_details/NSE_FO_sym_master.json"
OUTPUT = Path(__file__).resolve().parent / "data" / "market-scan-latest.json"
HEADERS = {"User-Agent": "TD-Stock-Scanner/1.0 (personal market research)"}


def clean_underlying(value):
    text = str(value or "").strip().upper()
    if ":" in text:
        text = text.split(":", 1)[1]
    for suffix in ("-EQ", "-BE", "-SM"):
        if text.endswith(suffix):
            text = text[:-len(suffix)]
    return text if text and text not in {"NAN", "NONE", "-"} else None


def load_fo_universes():
    response = requests.get(FO_MASTER_URL, headers=HEADERS, timeout=45)
    response.raise_for_status()
    payload = response.json()
    if not isinstance(payload, dict) or not payload:
        raise RuntimeError("FYERS NSE_FO symbol master is empty or invalid")

    today = datetime.now(ZoneInfo("Asia/Kolkata")).date()
    futures, options = set(), set()
    for ticker, item in payload.items():
        if not isinstance(item, dict):
            continue
        if str(item.get("tradeStatus", "1")) == "0":
            continue
        expiry_raw = item.get("expiryDate") or item.get("expiry") or ""
        try:
            expiry_num = int(float(expiry_raw))
            expiry = datetime.fromtimestamp(expiry_num, timezone.utc).date() if expiry_num > 1000000000 else None
        except (TypeError, ValueError, OverflowError):
            expiry = None
        if expiry and expiry < today:
            continue

        underlying = clean_underlying(
            item.get("underlyingSymbol") or item.get("underlying_symbol")
            or item.get("underlying") or item.get("underlyingSym")
        )
        if not underlying:
            continue
        opt_type = str(item.get("optType") or item.get("optionType") or "").upper()
        ticker_text = str(item.get("symTicker") or ticker).upper()
        if opt_type in {"CE", "PE"} or ticker_text.endswith(("CE", "PE")):
            options.add(underlying)
        elif expiry and (opt_type in {"", "XX", "FUT"} or ticker_text.endswith("FUT")):
            futures.add(underlying)

    if len(futures) < 10 or len(options) < 10:
        raise RuntimeError(
            "F&O master parsing returned too few underlyings "
            f"(futures={len(futures)}, options={len(options)}); refusing to publish incomplete lists"
        )
    return futures, options


def is_pass_candidate(row):
    return (
        row.get("status") == "OK"
        and row.get("positional_eligible") is True
        and isinstance(row.get("positional_score"), int)
        and row["positional_score"] >= 5
        and row.get("positional_risk_bucket") != "UNKNOWN"
    )


def rank_rows(rows):
    return sorted(
        rows,
        key=lambda x: (
            int(x.get("positional_score") or 0),
            float(x.get("avg_traded_value_cr") or 0),
            -(float(x.get("positional_risk_pct") or 999)),
        ),
        reverse=True,
    )


def main():
    started = datetime.now(ZoneInfo("Asia/Kolkata"))
    universe = get_universe()
    print(f"NSE cash universe: {len(universe)}")
    futures_symbols, options_symbols = load_fo_universes()
    print(f"F&O underlyings: futures={len(futures_symbols)}, options={len(options_symbols)}")

    # Reuse the existing market-wide scanner and its six positional checks.
    results = []
    from concurrent.futures import ThreadPoolExecutor, as_completed
    with ThreadPoolExecutor(max_workers=6) as pool:
        jobs = {pool.submit(scan, item): item for item in universe}
        for n, future in enumerate(as_completed(jobs), 1):
            symbol, company = jobs[future]
            try:
                results.append(future.result())
            except Exception as exc:
                results.append({"symbol": symbol, "company": company, "status": "ERROR", "error": str(exc)})
            if n % 100 == 0:
                print(f"Scanned {n}/{len(universe)}")

    all_rows = [r for r in results if is_pass_candidate(r)]
    cash = rank_rows(all_rows)
    futures = rank_rows([r for r in all_rows if r.get("symbol") in futures_symbols])
    options = rank_rows([r for r in all_rows if r.get("symbol") in options_symbols])

    for rows in (cash, futures, options):
        for rank, row in enumerate(rows, 1):
            row["rank"] = rank

    output = {
        "schema_version": 1,
        "generated_at": datetime.now(ZoneInfo("Asia/Kolkata")).isoformat(),
        "market_data_source": "Yahoo Finance chart endpoint (unofficial; verify independently)",
        "universe_source": "NSE EQ list + daily FYERS NSE_FO symbol master",
        "scan_mode": "completed daily candles; positional 6-check model",
        "eligibility": "5/6 or 6/6, with Weekly and Daily trend mandatory",
        "universe_counts": {
            "cash_scanned": len(universe),
            "cash_eligible": len(cash),
            "futures_underlyings": len(futures_symbols),
            "futures_eligible": len(futures),
            "options_underlyings": len(options_symbols),
            "options_eligible": len(options),
        },
        "cash": cash,
        "futures": futures,
        "options": options,
        "errors": sum(1 for r in results if r.get("status") != "OK"),
    }
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    temp = OUTPUT.with_suffix(".tmp")
    temp.write_text(json.dumps(output, separators=(",", ":"), ensure_ascii=False), encoding="utf-8")
    temp.replace(OUTPUT)
    print(json.dumps(output["universe_counts"], indent=2))
    print(f"Published {len(cash)} Cash / {len(futures)} Futures / {len(options)} Options candidates")
    print(f"Output: {OUTPUT}")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"MARKET-WIDE SCAN FAILED: {exc}", file=sys.stderr)
        raise
