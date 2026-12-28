from fastapi import APIRouter
from app.schemas.prediction_schema import PredictionRequest, UnifiedInferenceResponse
from app.services.model_service import model_manager
from app.services.projection import ProjectionInput, project

router = APIRouter()


@router.get("/health")
def check_service_health():
    return model_manager.get_health_status()


@router.post("/api/v1/predict", response_model=UnifiedInferenceResponse)
def compute_health_prediction(payload: PredictionRequest):
    return model_manager.predict(payload)


@router.post("/api/v1/projection")
def compute_projection(payload: ProjectionInput):
    return project(payload.rows)
