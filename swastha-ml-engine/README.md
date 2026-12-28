# SwasthaParivar research service

Run these commands in this directory with Python 3.12 or newer. Retrain after changing the input contract or the scikit-learn version. Use only artifacts produced by a trusted training run.

```sh
python -m pip install -r requirements.txt
python scripts/train_pipeline.py
python -m unittest test_engine
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Keep this service on loopback or a private network. It does not implement user authentication. Express resolves the authorized profile and forwards the numerical inputs. Set `ML_SERVICE_URL` on the Express server if the service runs elsewhere.

## Prediction contract

`GET /health` reports whether the three classifiers and scaler are available. `POST /api/v1/predict` accepts the following shape. The gateway uses a fresh request identifier in the legacy `memberId` field. It does not send a database ID.

```json
{"memberId":"example","features":{"age_years":32,"systolic_mmhg":119}}
```

The input schema has changed. Upgrade the Node and Python services together. The former 17-field vector is rejected. The endpoint returns 422 for unsupported measurements and 503 for missing models. The Node client skips profiles with unknown age, children, and records without a paired blood pressure reading in the past 30 days. It uses the latest eligible timestamp and requires a parseable pressure pair. The current training ranges are 29–77 years and 80–200 mmHg. These are dataset bounds only.

The training pipeline reads the bundled CSV, takes observed age and resting blood pressure, excludes missing or invalid rows and groups UCI targets 0, 1 and 2–4 into classes 0, 1 and 2. Home measurements may have different conditions. Identical age-pressure pairs stay on the same side of the split. The CSV has no patient identifiers to support patient-level validation. Of 920 rows, 860 remained, including 668 for training and 192 for evaluation.

| Model | Accuracy | Balanced accuracy | Macro F1 |
| --- | ---: | ---: | ---: |
| Random forest | 46.88% | 45.89% | 0.4488 |
| Logistic regression | 43.23% | 42.65% | 0.3938 |
| Decision tree | 46.88% | 46.35% | 0.4603 |

Always predicting the training majority class scored 44.27% on this split. The v2 forest uses 150 trees. Its depth, minimum leaf size and class weighting were chosen using macro F1 across five grouped folds of the training subset only. The selected configuration averaged 0.4461 macro F1. This evaluation uses the same holdout as the earlier model, so external validation is still needed. Neither these labels nor logistic scores establish individual medical risk. The tree path describes the separate decision tree. Both chat routes isolate these results from advice, medication decisions and triage. The legacy class strings remain in the gateway response for compatibility. The UI shows a collapsed research comparison with the holdout results.

## PCA contract

`POST /api/v1/projection` accepts up to 90 ordered rows of numerical readings. Express keeps dates locally and transmits only the last recorded value per measurement per UTC day. It splits a blood pressure pair into systolic and diastolic values.

```json
{"rows":[{"weight":63,"sleep":6},{"weight":62,"sleep":7},{"weight":64,"sleep":7}]}
```

The service selects the varying feature subset with the largest product of complete days and columns. It needs at least three complete days and two varying columns. It standardizes each column, fits PCA and returns up to three components with explained variance and original row indices. No missing values are invented. Coordinates may rotate or change sign after new data arrives because the basis is refitted.

With ten previous complete days, a separate historical fit compares the latest complete point against earlier reconstruction errors and distances. Exceeding 1.5 times the previous maximum on either statistic triggers an exploratory chart annotation. The chart never triggers a caregiver notification. See [monitoring](../docs/monitoring.md) for the independent save-time checks.
