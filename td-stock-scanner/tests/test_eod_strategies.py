import importlib.util
import unittest
from pathlib import Path
import pandas as pd

MODULE_PATH = Path(__file__).parents[1] / "eod_scanner.py"
spec = importlib.util.spec_from_file_location("eod_scanner", MODULE_PATH)
scanner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(scanner)


def frame(n, start=100.0):
    rows=[]
    for i in range(n):
        o=start+i
        c=o-1 if i==0 else o+1
        rows.append({"open":o,"high":max(o,c)+1,"low":min(o,c)-1,
                     "close":c,"volume":1500 if i==n-1 else 1000})
    return pd.DataFrame(rows)


class EodStrategyTests(unittest.TestCase):
    def test_positional_requires_weekly_daily_and_score(self):
        result=scanner.positional_metrics(frame(60),frame(12),3.0)
        self.assertTrue(result["positional_eligible"])
        self.assertGreaterEqual(result["positional_score"],5)
        self.assertIn(result["positional_risk_bucket"],("NORMAL","HIGH_RISK"))

    def test_positional_missing_history_cannot_pass(self):
        result=scanner.positional_metrics(frame(15),frame(1),3.0)
        self.assertFalse(result["positional_eligible"])
        self.assertIn("50 completed",result["positional_missing"])

    def test_swing_requires_all_three_timeframes_and_liquidity(self):
        result=scanner.swing_metrics(frame(3),frame(12),frame(30),3.0)
        self.assertTrue(result["swing_eligible"])
        self.assertEqual(result["swing_score"],4)

    def test_swing_fails_low_liquidity(self):
        result=scanner.swing_metrics(frame(3),frame(12),frame(30),1.0)
        self.assertFalse(result["swing_eligible"])


if __name__ == "__main__":
    unittest.main()
