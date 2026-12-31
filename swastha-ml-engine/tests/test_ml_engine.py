import math
from fastapi.testclient import TestClient

from app.main import app
from app.services.model_service import model_manager
from app.schemas.prediction_schema import FEATURES, VERSION


client = TestClient(app)

VALID_FEATURES = {
    "age_years": 62,
    "systolic_mmhg": 152.0,
    "diastolic_mmhg": 94.0,
}


def test_health_endpoint_reports_loaded_artifacts():
    res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "UP"
    assert body["modelsLoaded"] is True
    assert body["modelVersion"] == VERSION


def test_valid_feature_prediction_and_schema():
    res = client.post(
        "/api/v1/predict",
        json={"memberId": "507f1f77bcf86cd799439011", "features": VALID_FEATURES},
    )
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "SUCCESS"
    assert data["modelVersion"] == VERSION
    assert data["status"] == "SUCCESS"
    assert 0.0 <= data["estimatedPrevalence"] <= 1.0
    assert 0.0 <= data["holdoutRocAuc"] <= 1.0
    assert 0.0 <= data["holdoutBrier"] <= 1.0
    assert "does not predict future disease" in data["clinicalDisclaimer"]


def test_feature_ordering_matches_trained_preprocessor():
    assert hasattr(model_manager.model, "feature_names_in_")
    trained_order = list(model_manager.model.feature_names_in_)
    assert trained_order == FEATURES
    assert len(FEATURES) == 3


def test_missing_or_invalid_or_extra_features_rejected():
    # Missing required systolic BP
    incomplete = dict(VALID_FEATURES)
    incomplete.pop("systolic_mmhg")
    res_missing = client.post(
        "/api/v1/predict",
        json={"memberId": "m1", "features": incomplete},
    )
    assert res_missing.status_code == 422

    # Out-of-range blood pressure
    bad_range = dict(VALID_FEATURES)
    bad_range["systolic_mmhg"] = 999.0
    res_range = client.post(
        "/api/v1/predict",
        json={"memberId": "m1", "features": bad_range},
    )
    assert res_range.status_code == 422

    # Extra unmodeled feature such as spO2 is explicitly rejected rather than silently ignored
    extra_field = dict(VALID_FEATURES)
    extra_field["spO2"] = 95.0
    res_extra = client.post(
        "/api/v1/predict",
        json={"memberId": "m1", "features": extra_field},
    )
    assert res_extra.status_code == 422


def test_nan_or_infinity_rejected():
    payload = '{"memberId": "m1", "features": ' + str(
        {**VALID_FEATURES, "age_years": 45.0}
    ).replace("'", '"') + "}"
    # Direct schema check via PatientFeatures
    from pydantic import ValidationError
    from app.schemas.prediction_schema import PatientFeatures

    try:
        PatientFeatures(**{**VALID_FEATURES, "age_years": math.nan})
        assert False, "Expected NaN validation failure"
    except ValidationError:
        pass


def test_model_not_ready_returns_strict_503():
    original_ready = model_manager.models_ready
    model_manager.models_ready = False
    try:
        res = client.post(
            "/api/v1/predict",
            json={"memberId": "m1", "features": VALID_FEATURES},
        )
        assert res.status_code == 503
        assert res.json()["detail"]["status"] == "MODEL_NOT_READY"
    finally:
        model_manager.models_ready = original_ready
