"""Inputs available in the app and the NHANES research response contract."""
from pydantic import BaseModel, ConfigDict, Field, model_validator

FEATURES = ["age_years", "systolic_mmhg", "diastolic_mmhg"]
VERSION = "nhanes-cvd-history-v1"
OUTCOME = "Self-reported prior coronary heart disease or heart attack"


class PatientFeatures(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)
    age_years: int = Field(ge=20, le=80)
    systolic_mmhg: float = Field(ge=70, le=250)
    diastolic_mmhg: float = Field(ge=30, le=150)

    @model_validator(mode="after")
    def check_pressure(self):
        if self.systolic_mmhg <= self.diastolic_mmhg:
            raise ValueError("Systolic pressure must exceed diastolic pressure")
        return self


class PredictionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    memberId: str = Field(min_length=1, max_length=100)
    features: PatientFeatures


class AssociationResponse(BaseModel):
    status: str = "SUCCESS"
    memberId: str
    modelVersion: str
    outcome: str = OUTCOME
    estimatedPrevalence: float = Field(ge=0, le=1)
    holdoutRocAuc: float = Field(ge=0, le=1)
    holdoutBrier: float = Field(ge=0, le=1)
    baselineBrier: float = Field(ge=0, le=1)
    inferenceTimeMs: float
    clinicalDisclaimer: str = (
        "This is an association with past self-reported disease in a US survey. "
        "It does not predict future disease or determine personal medical risk."
    )
