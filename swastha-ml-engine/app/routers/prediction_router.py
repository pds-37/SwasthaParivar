import os
from secrets import compare_digest
from fastapi import APIRouter, Header, HTTPException
from app.schemas.prediction_schema import PredictionRequest, AssociationResponse
from app.services.model_service import model_manager
from app.services.projection import ProjectionInput, project

router = APIRouter()


def require_token(provided):
    token = os.getenv("ML_SERVICE_TOKEN", "")
    if token and not compare_digest(provided, token):
        raise HTTPException(401, "Invalid service token")
    if os.getenv("ML_REQUIRE_TOKEN", "").lower() == "true" and not token:
        raise HTTPException(503, "MODEL_NOT_READY")


@router.get("/health")
def check_service_health():
    status = model_manager.get_health_status()
    if not status["modelsLoaded"]:
        raise HTTPException(503, "MODEL_NOT_READY")
    return status


@router.post("/api/v1/predict", response_model=AssociationResponse)
def compute_health_prediction(payload: PredictionRequest, x_ml_service_token: str = Header(default="")):
    require_token(x_ml_service_token)
    return model_manager.predict(payload)


@router.post("/api/v1/projection")
def compute_projection(payload: ProjectionInput, x_ml_service_token: str = Header(default="")):
    require_token(x_ml_service_token)
    return project(payload.rows)
