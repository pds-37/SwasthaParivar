import os
import unittest
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

from fastapi import HTTPException
from app.routers.intelligence_router import authorize
from app.services.intelligence import analyze_series, retrieve


class IntelligenceTests(unittest.TestCase):
    def points(self, values):
        start = datetime(2025, 1, 1, tzinfo=timezone.utc)
        return [{"date": (start + timedelta(days=i)).isoformat(), "value": v}
                for i, v in enumerate(values)]

    def test_retrieval_uses_only_supplied_sources(self):
        docs = [{"id": "S1", "text": "Blood pressure 120/80"},
                {"id": "S2", "text": "Sleep duration 7 hours"}]
        self.assertEqual(retrieve("BP", docs)[0]["id"], "S1")
        self.assertEqual(retrieve("zzzzzz", docs), [])
        self.assertEqual(retrieve("sleep", []), [])

    def test_insufficient_history_and_duplicate_times(self):
        points = self.points([70] * 8)
        self.assertEqual(analyze_series(points)["status"], "insufficient_history")
        self.assertEqual(analyze_series(points + points)["count"], 8)

    def test_latest_excluded_from_baseline(self):
        result = analyze_series(self.points([70] * 20 + [95]))
        self.assertEqual(result["median"], 70)
        self.assertEqual(result["baselineCount"], 20)
        self.assertEqual(result["status"], "unusual")
        self.assertTrue(result["isolationForestFlag"])

    def test_old_and_invalid_values_ignored(self):
        points = self.points([70] * 35)
        points.extend([{"date": "invalid", "value": 2}, {"date": "2025-02-10", "value": float("nan")}])
        self.assertEqual(analyze_series(points)["status"], "within_baseline")

    def test_internal_token_fails_closed(self):
        with patch.dict(os.environ, {"AI_INTERNAL_TOKEN": ""}):
            with self.assertRaises(HTTPException):
                authorize("anything")
        with patch.dict(os.environ, {"AI_INTERNAL_TOKEN": "test-only"}):
            authorize("test-only")
            with self.assertRaises(HTTPException):
                authorize("wrong")


if __name__ == "__main__":
    unittest.main()
