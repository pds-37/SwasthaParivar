import json
import logging
import os
import time
from pathlib import Path

import joblib
import pandas as pd
from fastapi import HTTPException
from app.schemas.prediction_schema import FEATURES, VERSION, OUTCOME, AssociationResponse
from scripts.train_pipeline import MODEL


class ModelManager:
    def __init__(self, root=Path(__file__).resolve().parents[2] / "models"):
        self.models_ready = False
        try:
            self.metadata = json.loads((root / "metadata.json").read_text(encoding="utf8"))
            if (self.metadata["modelVersion"] != VERSION
                    or self.metadata["features"] != FEATURES
                    or self.metadata["outcome"] != OUTCOME):
                raise ValueError("Run scripts/train_pipeline.py for this schema")
            self.model = joblib.load(root / MODEL)
            if list(self.model.feature_names_in_) != FEATURES or list(self.model.classes_) != [0, 1]:
                raise ValueError("Incompatible model artifact")
            self.models_ready = True
        except Exception:
            logging.exception("Research model unavailable. Retrain the NHANES model.")

    def get_health_status(self):
        ready = self.models_ready and (os.getenv("ML_REQUIRE_TOKEN", "").lower() != "true"
                                       or bool(os.getenv("ML_SERVICE_TOKEN")))
        return {"status": "UP" if ready else "MODEL_NOT_READY",
                "modelsLoaded": ready, "modelVersion": VERSION}

    def predict(self, request):
        if not self.get_health_status()["modelsLoaded"]:
            raise HTTPException(503, "MODEL_NOT_READY")
        start = time.perf_counter()
        fields = request.features.model_dump()
        for name in FEATURES:
            low, high = self.metadata["inputBounds"][name]
            if not low <= fields[name] <= high:
                raise HTTPException(422, "OUTSIDE_TRAINING_RANGE")
        row = pd.DataFrame([fields], columns=FEATURES)
        probability = float(self.model.predict_proba(row)[0, 1])
        held_out = self.metadata["holdoutMetrics"]
        return AssociationResponse(
            memberId=request.memberId, modelVersion=VERSION,
            estimatedPrevalence=probability,
            holdoutRocAuc=held_out["rocAuc"],
            holdoutBrier=held_out["brier"],
            baselineBrier=held_out["baselineBrier"],
            inferenceTimeMs=round((time.perf_counter() - start) * 1000, 3),
        )


model_manager = ModelManager()
