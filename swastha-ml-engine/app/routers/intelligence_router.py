"""Private intelligence endpoints called by the authenticated Node gateway."""
import hmac
import os
from typing import Annotated
from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from app.services.intelligence import retrieve, analyze_series, RETRIEVAL_VERSION

router = APIRouter(prefix="/intelligence", tags=["intelligence"])


def authorize(token):
    expected = os.environ.get("AI_INTERNAL_TOKEN") or os.environ.get("ML_SERVICE_TOKEN", "")
    if not expected or not token or not hmac.compare_digest(expected, token):
        raise HTTPException(status_code=403, detail="Service authorization required")


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class Document(StrictModel):
    id: str = Field(min_length=1, max_length=32)
    text: str = Field(min_length=1, max_length=1200)


class RetrievalRequest(StrictModel):
    query: str = Field(min_length=1, max_length=500)
    documents: list[Document] = Field(max_length=200)


class Point(StrictModel):
    date: str = Field(max_length=50)
    value: float


class TrendRequest(StrictModel):
    points: list[Point] = Field(max_length=365)


@router.post("/retrieve")
def retrieve_documents(body: RetrievalRequest, x_ai_internal_token: Annotated[str | None, Header()] = None):
    authorize(x_ai_internal_token)
    documents = [d.model_dump() for d in body.documents]
    if len({d["id"] for d in documents}) != len(documents):
        raise HTTPException(status_code=422, detail="Duplicate source IDs")
    return {"matches": retrieve(body.query, documents), "version": RETRIEVAL_VERSION}


@router.post("/trends")
def trends(body: TrendRequest, x_ai_internal_token: Annotated[str | None, Header()] = None):
    authorize(x_ai_internal_token)
    return analyze_series([p.model_dump() for p in body.points])
