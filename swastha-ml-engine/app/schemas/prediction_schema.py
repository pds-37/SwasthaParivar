"""The classifier only accepts measurements present in both data sources."""
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field

FEATURES = ["age_years", "systolic_mmhg"]
VERSION = "measured-bp-v2"
LABELS = ["LOW_RISK", "MEDIUM_RISK", "HIGH_RISK"]


class PatientFeatures(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)
    age_years: int = Field(ge=18, le=120)
    systolic_mmhg: float = Field(gt=0, le=300)


class PredictionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    memberId: str = Field(min_length=1, max_length=100)
    features: PatientFeatures


class PrimaryPrediction(BaseModel):
    riskLevel: Literal["LOW_RISK", "MEDIUM_RISK", "HIGH_RISK"]
    riskClassCode: int
    classProbabilities: dict[str, float]


class Benchmark(BaseModel):
    highClassProbability: float = Field(ge=0, le=1)


class Explanation(BaseModel):
    decisionPath: list[str]
    treeClassCode: int


class UnifiedInferenceResponse(BaseModel):
    status: str = "SUCCESS"
    memberId: str
    modelVersion: str
    holdoutAccuracy: float
    baselineAccuracy: float
    inferenceTimeMs: float
    primaryPrediction: PrimaryPrediction
    benchmarkValidation: Benchmark
    explainableDecision: Explanation
    clinicalDisclaimer: str = (
        "Exploratory UCI class comparison only. Home measurements may differ from resting BP. "
        "These classes do not determine personal health risk or treatment."
    )
