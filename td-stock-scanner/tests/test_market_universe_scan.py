import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from market_universe_scan import clean_underlying, is_pass_candidate, rank_rows


class MarketUniverseScanTests(unittest.TestCase):
    def test_underlying_symbol_normalization(self):
        self.assertEqual(clean_underlying("NSE:SBIN-EQ"), "SBIN")
        self.assertEqual(clean_underlying("M&M"), "M&M")
        self.assertIsNone(clean_underlying(""))

    def test_only_eligible_five_or_six_of_six_rows_are_published(self):
        good = {"status": "OK", "positional_eligible": True,
                "positional_score": 5, "positional_risk_bucket": "NORMAL"}
        self.assertTrue(is_pass_candidate(good))
        self.assertFalse(is_pass_candidate({**good, "positional_score": 4}))
        self.assertFalse(is_pass_candidate({**good, "positional_eligible": False}))
        self.assertFalse(is_pass_candidate({**good, "positional_risk_bucket": "UNKNOWN"}))
        self.assertFalse(is_pass_candidate({**good, "status": "ERROR"}))

    def test_rank_six_of_six_before_five_of_six(self):
        rows = [
            {"symbol": "FIVE", "positional_score": 5, "avg_traded_value_cr": 100},
            {"symbol": "SIX", "positional_score": 6, "avg_traded_value_cr": 5},
        ]
        self.assertEqual([x["symbol"] for x in rank_rows(rows)], ["SIX", "FIVE"])


if __name__ == "__main__":
    unittest.main()
