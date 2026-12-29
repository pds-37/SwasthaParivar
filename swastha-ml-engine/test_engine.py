import unittest
import os
from pathlib import Path
from unittest.mock import patch
from fastapi.testclient import TestClient
from app.main import app
from app.services.model_service import ModelManager
from scripts.train_pipeline import research_data, DATA


class EngineTest(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(app)

    def test_public_survey_extract(self):
        data = research_data(DATA)
        self.assertEqual(len(data), 15582)
        self.assertEqual(data.reported_chd_or_mi.sum(), 993)
        self.assertEqual(len(data[data.cycle == "2017-2018"]), 4958)
        self.assertNotIn("SEQN", data.columns)

    def test_predict(self):
        self.assertTrue(self.client.get("/health").json()["modelsLoaded"])
        payload = {"memberId": "test", "features": {
            "age_years": 40, "systolic_mmhg": 126, "diastolic_mmhg": 78}}
        r = self.client.post("/api/v1/predict", json=payload)
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["memberId"], "test")
        self.assertGreaterEqual(r.json()["estimatedPrevalence"], 0)
        self.assertLessEqual(r.json()["estimatedPrevalence"], 1)
        self.assertEqual(r.json()["outcome"], "Self-reported prior coronary heart disease or heart attack")
        for invalid in ({"age_years": 50}, {"age_years": 19, "systolic_mmhg": 130, "diastolic_mmhg": 70},
                        {"age_years": 34, "systolic_mmhg": 128, "diastolic_mmhg": 70, "smoking_status_flag": 0},
                        {"age_years": 34, "systolic_mmhg": 100, "diastolic_mmhg": 110}):
            result = self.client.post("/api/v1/predict", json={**payload, "features": invalid})
            self.assertEqual(result.status_code, 422)

    def test_missing_artifacts(self):
        with self.assertLogs(level="ERROR"):
            self.assertFalse(ModelManager(Path("missing-model-test")).models_ready)

    def test_service_token_and_readiness(self):
        payload = {"memberId": "test", "features": {
            "age_years": 45, "systolic_mmhg": 122, "diastolic_mmhg": 76}}
        with patch.dict(os.environ, {"ML_SERVICE_TOKEN": "sample-private-token", "ML_REQUIRE_TOKEN": "true"}):
            self.assertEqual(self.client.post("/api/v1/predict", json=payload).status_code, 401)
            self.assertEqual(self.client.post("/api/v1/projection", json={"rows": [
                {"weight": 60.0, "sleep": 7.0}]}).status_code, 401)
            self.assertEqual(self.client.post("/api/v1/predict", json=payload,
                                             headers={"x-ml-service-token": "sample-private-token"}).status_code, 200)
        with patch.dict(os.environ, {"ML_SERVICE_TOKEN": "", "ML_REQUIRE_TOKEN": "true"}):
            self.assertEqual(self.client.get("/health").status_code, 503)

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
