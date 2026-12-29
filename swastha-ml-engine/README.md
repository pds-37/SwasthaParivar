# SwasthaParivar research model

This service compares an adult's age and a recent blood-pressure reading with
**self-reported prior coronary heart disease or heart attack** in the US NHANES
survey. It estimates an association with past history. It does not predict a
future event, establish personal risk, diagnose disease, or direct treatment.
Home readings are not interchangeable with a rested examination reading.

## Public data and reproducibility

The checked-in `data/nhanes_cvd_2013_2018.csv.gz` is a 15,582-row extract of
public-use CDC data. It contains no survey respondent sequence number. Its
source files, SHA-256 checksums, and cycle sizes are in `data/nhanes_sources.json`.
To regenerate it from the official CDC files, run `python scripts/fetch_nhanes.py`
with internet access. The script checks source hashes against the manifest and
stops if a source changed. Review any revision before using
`--accept-source-changes`. The nine original XPT files remain in ignored
`data/source_cache/`.

The outcome is a **yes** to either [NHANES MCQ160C or MCQ160E](https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/MCQ_J.htm),
with both responses known. Inputs are age and the first complete valid pair of
[NHANES blood-pressure readings](https://wwwn.cdc.gov/Nchs/Data/Nhanes/Public/2017/DataFiles/BPX_J.htm).
Survey exam weights `WTMEC2YR` are normalized within each cycle for training
and scoring. This does not implement the full clustered NHANES design for
uncertainty estimates. See [CDC analytic guidance](https://wwwn.cdc.gov/Nchs/Nhanes/QualityAnalysesGuidelines.aspx).

The training script fits five candidate models on 2013–2014 and selects the
lowest weighted Brier score on 2015–2016. It refits that model on both earlier
cycles, then evaluates it once on the untouched 2017–2018 cycle. The selected
model is a shallow random forest. The app sends only age, systolic and
diastolic pressure. It does not send sex, race, symptoms, or a database ID.
`sex_code` is kept only to check subgroup performance.

| 2017–2018 holdout | Value |
| --- | ---: |
| Records, reported cases | 4,958, 336 |
| Weighted prevalence | 5.49% |
| ROC AUC | 0.8023 |
| Average precision | 0.1788 |
| Brier score | 0.0483 |
| Constant-rate baseline Brier | 0.0519 |

ROC AUC was 0.8205 for men and 0.7857 for women. Within ages 20–49 it was
0.6020, with only 20 reported cases. Within ages 50–80 it was 0.6484. Much of
the overall discrimination reflects age differences. The source is a US
cross-sectional survey, and the model has no prospective or clinical validation.
The group figures are exploratory and should not be used to make decisions.

## Train and test

Use Python 3.12 or newer and a trusted copy of this repository.

```sh
python -m pip install -r requirements.txt
python scripts/train_pipeline.py
python -m unittest test_engine
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

`GET /health` returns 503 if the artifact is missing or the required production
token is unset. `POST /api/v1/predict` accepts the following body. It returns
`estimatedPrevalence`, `holdoutRocAuc`, `holdoutBrier`, and `baselineBrier`.

```json
{"memberId":"random-request-id","features":{"age_years":42,"systolic_mmhg":124,"diastolic_mmhg":78}}
```

The gateway creates a random request identifier, resolves the authorized
profile and forwards only these numbers. It skips members younger than 20,
those older than 80, and those without a blood-pressure pair in the past
30 days. Unsupported readings receive 422. The backend omits the research
comparison when the service is unavailable. Neither chat route uses the
model's output for triage or care instructions.

## Deployment

The root [Render Blueprint](../render.yaml) describes the Python web service.
Set the **same** strong `ML_SERVICE_TOKEN` on this service and on the Express
backend. Set the backend `ML_SERVICE_URL` to the Python service's HTTPS origin.
The Blueprint sets `ML_REQUIRE_TOKEN=true`. With no token, readiness fails.
Keep this service behind trusted network controls where possible. The token
guards prediction requests, while `/health` remains public for platform checks.
If using Render deploy hooks, add this service's hook as the GitHub Actions
secret `RENDER_ML_DEPLOY_HOOK_URL` after provisioning it. The existing backend
hook controls the Express service separately.

The frontend can deploy independently, but its research comparison appears
only after the Python service and backend are both deployed and connected.
The Python model's scikit-learn version is pinned because serialized joblib
artifacts should be loaded with a matching version. Train trusted artifacts
only.

## PCA endpoint

`POST /api/v1/projection` accepts up to 90 ordered rows of numerical readings.
Express keeps dates locally and transmits only the last recorded value per
measurement per UTC day. It splits a blood-pressure pair into systolic and
diastolic values. The service needs at least three complete days and two
varying columns. It refits the exploratory projection when new data arrives,
so axes may rotate. Its annotations never trigger caregiver alerts.
