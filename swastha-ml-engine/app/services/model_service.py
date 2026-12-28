import json
import logging
import time
from pathlib import Path

import joblib
import pandas as pd
from fastapi import HTTPException
from app.schemas.prediction_schema import FEATURES, VERSION, LABELS, UnifiedInferenceResponse
from app.services.explainability_service import describe_tree


class ModelManager:
    def __init__(self, root=Path(__file__).resolve().parents[2] / "models"):
        self.models_ready = False
        try:
            self.metadata = json.loads((root / "metadata.json").read_text(encoding="utf8"))
            if self.metadata["modelVersion"] != VERSION or self.metadata["features"] != FEATURES:
                raise ValueError("Run scripts/train_pipeline.py for this schema")
            self.scaler = joblib.load(root / "preprocessor.joblib")
            self.rf = joblib.load(root / "rf_risk_classifier.joblib")
            self.lr = joblib.load(root / "logreg_benchmark.joblib")
            self.tree = joblib.load(root / "dt_explainer.joblib")
            if list(self.scaler.feature_names_in_) != FEATURES or any(
                    model.n_features_in_ != len(FEATURES) or list(model.classes_) != [0, 1, 2]
                    for model in (self.rf, self.lr, self.tree)):
                raise ValueError("Incompatible artifacts")
            self.models_ready = True
        except Exception:
            logging.exception("Classifier unavailable. Retrain the measured-data model.")

    def get_health_status(self):
        return {"status": "UP" if self.models_ready else "MODEL_NOT_READY",
                "modelsLoaded": self.models_ready, "modelVersion": VERSION}

    def predict(self, request):
        if not self.models_ready:
            raise HTTPException(503, "MODEL_NOT_READY")
        start = time.perf_counter()
        fields = request.features.model_dump()
        for name in FEATURES:
            low, high = self.metadata["trainBounds"][name]
            if not low <= fields[name] <= high:
                raise HTTPException(422, "OUTSIDE_TRAINING_RANGE")
        row = self.scaler.transform(pd.DataFrame([fields], columns=FEATURES))
        votes = self.rf.predict_proba(row)[0]
        index = int(votes.argmax())
        benchmark = float(self.lr.predict_proba(row)[0, 2])
        explanation = describe_tree(self.tree, self.scaler, row)
        return UnifiedInferenceResponse(
            memberId=request.memberId, modelVersion=VERSION,
            holdoutAccuracy=self.metadata["evaluationMetrics"]["rf_risk_classifier"]["accuracy"],
            baselineAccuracy=self.metadata["majorityBaselineAccuracy"],
            inferenceTimeMs=round((time.perf_counter() - start) * 1000, 3),
            primaryPrediction={"riskLevel": LABELS[index], "riskClassCode": index,
                               "classProbabilities": dict(zip(LABELS, votes.tolist()))},
            benchmarkValidation={"highClassProbability": benchmark},
            explainableDecision=explanation,
        )


model_manager = ModelManager()
