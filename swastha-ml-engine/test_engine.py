import unittest
from pathlib import Path
import pandas as pd
from fastapi.testclient import TestClient
from app.main import app
from app.services.model_service import ModelManager
from scripts.train_pipeline import measured_data


class EngineTest(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_observed_fields(self):
        rows = pd.DataFrame({"age": [33, 41, 51, 57], "trestbps": [120, 0, None, 114],
                             "target": [0, 3, 1, 4], "chol": [205, 40, 245, 120]})
        x, y = measured_data(rows)
        self.assertEqual(list(x), ["age_years", "systolic_mmhg"])
        self.assertEqual(x.values.tolist(), [[33, 120], [57, 114]])
        self.assertEqual(y.tolist(), [0, 2])

    def test_predict(self):
        self.assertTrue(self.client.get("/health").json()["modelsLoaded"])
        payload = {"memberId": "test", "features": {"age_years": 40, "systolic_mmhg": 126}}
        r = self.client.post("/api/v1/predict", json=payload)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["memberId"], "test")
        self.assertAlmostEqual(sum(r.json()["primaryPrediction"]["classProbabilities"].values()), 1)
        self.assertTrue(r.json()["explainableDecision"]["decisionPath"])
        for invalid in ({"age_years": 50}, {"age_years": 80, "systolic_mmhg": 130},
                        {"age_years": 34, "systolic_mmhg": 128, "smoking_status_flag": 0}):
            result = self.client.post("/api/v1/predict", json={**payload, "features": invalid})
            self.assertEqual(result.status_code, 422)

    def test_missing_artifacts(self):
        with self.assertLogs(level="ERROR"):
            self.assertFalse(ModelManager(Path("missing-model-test")).models_ready)

    def test_projection(self):
        rows = [{"heartRate": 70 + i % 3, "weight": 60 + i % 2, "sleep": 6 + i % 4} for i in range(12)]
        rows.insert(0, {"heartRate": 65})
        rows.append({"heartRate": 109, "weight": 81, "sleep": 4})
        r = self.client.post("/api/v1/projection", json={"rows": rows}).json()
        self.assertEqual(len(r["variance"]), 3)
        self.assertAlmostEqual(sum(r["variance"]), 1, places=4)
        self.assertEqual(r["points"][0]["index"], 1)
        self.assertTrue(r["unusualLatest"])

    def test_flat_missing_and_unknown(self):
        for rows in [[{"weight": 70, "sleep": 7}] * 6, [{"weight": 55}, {"heartRate": 85}]]:
            result = self.client.post("/api/v1/projection", json={"rows": rows})
            self.assertEqual(result.json()["status"], "NEED_HISTORY")
        self.assertEqual(self.client.post("/api/v1/projection", json={"rows": [{"name": 1}]}).status_code, 422)
