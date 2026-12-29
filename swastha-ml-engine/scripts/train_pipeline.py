"""Train a time-separated, survey-weighted research model on public NHANES data."""
from datetime import datetime, timezone
from pathlib import Path
import json
import sys

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import average_precision_score, brier_score_loss, roc_auc_score
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app.schemas.prediction_schema import FEATURES, VERSION

DATA = ROOT / "data" / "nhanes_cvd_2013_2018.csv.gz"
MODEL = "cvd_history_model.joblib"


def research_data(path=DATA):
    data = pd.read_csv(path)
    required = {"cycle", "sample_weight", "reported_chd_or_mi", "sex_code", *FEATURES}
    if set(data.columns) != required or data[list(required - {"cycle"})].isna().any().any():
        raise ValueError("Incomplete NHANES extract. Run scripts/fetch_nhanes.py")
    if set(data.cycle) != {"2013-2014", "2015-2016", "2017-2018"}:
        raise ValueError("Expected three NHANES survey cycles")
    if not data.reported_chd_or_mi.isin([0, 1]).all() or not data.sample_weight.gt(0).all():
        raise ValueError("Invalid survey outcome or weight")
    if not (data.age_years.between(20, 80) & data.systolic_mmhg.between(70, 250)
            & data.diastolic_mmhg.between(30, 150)
            & (data.systolic_mmhg > data.diastolic_mmhg)).all():
        raise ValueError("Invalid age or blood pressure")
    return data


def weights(data):
    """Normalize MEC exam weights to one average weight within each cycle."""
    return data.groupby("cycle").sample_weight.transform(lambda x: x / x.mean()).to_numpy()


def candidates():
    return {
        "logistic_l2_c0.1": make_pipeline(StandardScaler(), LogisticRegression(C=0.1, max_iter=1000)),
        "logistic_l2_c1": make_pipeline(StandardScaler(), LogisticRegression(C=1, max_iter=1000)),
        "gradient_boosting_7": HistGradientBoostingClassifier(
            max_leaf_nodes=7, max_iter=120, learning_rate=0.035, l2_regularization=5,
            min_samples_leaf=45, random_state=42),
        "gradient_boosting_15": HistGradientBoostingClassifier(
            max_leaf_nodes=15, max_iter=120, learning_rate=0.035, l2_regularization=5,
            min_samples_leaf=45, random_state=42),
        "random_forest": RandomForestClassifier(
            n_estimators=150, max_depth=5, min_samples_leaf=35, random_state=42,
            n_jobs=-1),
    }


def fit(candidate, frame):
    x = frame[FEATURES]
    y = frame.reported_chd_or_mi.astype(int)
    sample_weight = weights(frame)
    if hasattr(candidate, "named_steps"):
        candidate.fit(x, y, logisticregression__sample_weight=sample_weight)
    else:
        candidate.fit(x, y, sample_weight=sample_weight)
    return candidate


def evaluate(frame, probability, baseline):
    y = frame.reported_chd_or_mi.astype(int).to_numpy()
    w = weights(frame)
    return {
        "rows": len(frame), "positiveRows": int(y.sum()),
        "weightedPrevalence": round(float(np.average(y, weights=w)), 5),
        "rocAuc": round(float(roc_auc_score(y, probability, sample_weight=w)), 5),
        "averagePrecision": round(float(average_precision_score(y, probability, sample_weight=w)), 5),
        "brier": round(float(brier_score_loss(y, probability, sample_weight=w)), 5),
        "baselineBrier": round(float(brier_score_loss(y, np.full(len(y), baseline), sample_weight=w)), 5),
    }


def train(destination=ROOT / "models"):
    data = research_data()
    first = data[data.cycle == "2013-2014"]
    validation = data[data.cycle == "2015-2016"]
    earlier = data[data.cycle != "2017-2018"]
    holdout = data[data.cycle == "2017-2018"]
    prior = np.average(first.reported_chd_or_mi, weights=weights(first))
    comparison = {}
    for name, model in candidates().items():
        fitted = fit(model, first)
        probability = fitted.predict_proba(validation[FEATURES])[:, 1]
        comparison[name] = evaluate(validation, probability, prior)
    # Select only on 2015-2016. The later survey is opened once for reporting.
    selected_name = min(comparison, key=lambda key: comparison[key]["brier"])
    selected = fit(candidates()[selected_name], earlier)
    holdout_probability = selected.predict_proba(holdout[FEATURES])[:, 1]
    baseline = np.average(earlier.reported_chd_or_mi, weights=weights(earlier))
    result = evaluate(holdout, holdout_probability, baseline)
    groups = {}
    for name, subset in {"men": holdout[holdout.sex_code == 1],
                         "women": holdout[holdout.sex_code == 2],
                         "age_20_to_49": holdout[holdout.age_years < 50],
                         "age_50_to_80": holdout[holdout.age_years >= 50]}.items():
        groups[name] = evaluate(subset, selected.predict_proba(subset[FEATURES])[:, 1], baseline)
    metadata = {
        "modelVersion": VERSION, "trainingDate": datetime.now(timezone.utc).isoformat(),
        "datasetSource": "CDC NHANES public-use 2013-2018",
        "outcome": "Self-reported prior coronary heart disease or heart attack",
        "features": FEATURES, "recordCount": len(data),
        "trainingRows": len(earlier), "testRows": len(holdout),
        "selection": {"trainCycle": "2013-2014", "validationCycle": "2015-2016",
                      "objective": "weighted Brier score", "candidates": comparison,
                      "selected": selected_name},
        "holdoutCycle": "2017-2018", "holdoutMetrics": result,
        "subgroupChecks": groups, "weighting": "WTMEC2YR normalized within each cycle",
        "inputBounds": {"age_years": [20, 80], "systolic_mmhg": [70, 250],
                        "diastolic_mmhg": [30, 150]},
        "sourceManifest": "data/nhanes_sources.json",
        "intendedUse": "Cross-sectional research comparison only, not future risk, diagnosis, triage, or treatment.",
    }
    destination.mkdir(parents=True, exist_ok=True)
    joblib.dump(selected, destination / MODEL)
    (destination / "metadata.json").write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf8")
    return metadata


if __name__ == "__main__":
    print(json.dumps(train(), indent=2))
