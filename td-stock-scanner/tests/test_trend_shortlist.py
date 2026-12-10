import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from trend_shortlist_scan import select_top100


def row(symbol, direction="UP", turnover=5, status="OK"):
    return {
        "symbol": symbol,
        "status": status,
        "monthly": direction,
        "weekly": direction,
        "daily": direction,
        "avg_traded_value_cr": turnover,
        "close": 100.0,
    }


class TrendShortlistTests(unittest.TestCase):
    def test_keeps_both_fully_aligned_directions(self):
        result = select_top100([row("AAA", "UP"), row("BBB", "DOWN")])
        self.assertEqual(result["selected_count"], 2)
        self.assertEqual(result["up_count"], 1)
        self.assertEqual(result["down_count"], 1)

    def test_rejects_mixed_and_low_liquidity(self):
        mixed = row("AAA", "UP")
        mixed["daily"] = "DOWN"
        result = select_top100([mixed, row("BBB", "DOWN", 1.99)])
        self.assertEqual(result["selected_count"], 0)
        self.assertEqual(result["rejected"]["mixed_direction"], 1)
        self.assertEqual(result["rejected"]["liquidity"], 1)

    def test_ranks_by_turnover_and_caps_at_100(self):
        rows = [row(f"S{i:03}", "UP" if i % 2 else "DOWN", i + 2) for i in range(130)]
        result = select_top100(rows)
        self.assertEqual(result["selected_count"], 100)
        self.assertEqual(result["stocks"][0]["symbol"], "S129")
        self.assertEqual(result["stocks"][-1]["symbol"], "S030")
        self.assertEqual(result["overflow_count"], 30)


if __name__ == "__main__":
    unittest.main()
