"""Internal ML service. Browsers access data through the authenticated Express API."""
from fastapi import FastAPI
from app.routers.prediction_router import router
from app.routers.intelligence_router import router as intelligence_router
from app.schemas.prediction_schema import VERSION

app = FastAPI(title="SwasthaParivar research models", version=VERSION)
app.include_router(router)
app.include_router(intelligence_router)
