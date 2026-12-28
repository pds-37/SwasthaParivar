"""Train a reproducible research baseline on observed UCI fields only."""
from datetime import datetime, timezone
from pathlib import Path
import json
import sys

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, balanced_accuracy_score, confusion_matrix, f1_score
from sklearn.model_selection import GridSearchCV, GroupShuffleSplit, StratifiedGroupKFold
from sklearn.preprocessing import StandardScaler
from sklearn.tree import DecisionTreeClassifier

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app.schemas.prediction_schema import FEATURES, VERSION


def measured_data(raw):
    df = raw[["age", "trestbps", "target"]].apply(pd.to_numeric, errors="coerce")
    df = df.replace([np.inf, -np.inf], np.nan).dropna().copy()
    df = df[df.age.between(18, 120) & df.trestbps.between(1, 300) & df.target.isin(range(5))]
    x = df.rename(columns={"age": "age_years", "trestbps": "systolic_mmhg"})[FEATURES]
    return x, df.target.clip(upper=2).astype(int)


def select_forest(x, y, groups):
    # Search on raw training inputs only. Trees are invariant to linear scaling.
    search = GridSearchCV(
        RandomForestClassifier(n_estimators=150, random_state=42),
        {"max_depth": [3, 5, 8], "min_samples_leaf": [5, 10, 25],
         "class_weight": [None, "balanced"]},
        cv=StratifiedGroupKFold(n_splits=5, shuffle=True, random_state=42),
        scoring="f1_macro", error_score="raise", refit=False,
    )
    search.fit(x, y, groups=groups)
    return {
        "strategy": "5-fold StratifiedGroupKFold by input pair on training data",
        "objective": "macro F1",
        "candidates": len(search.cv_results_["params"]),
        "selected": search.best_params_,
        "meanMacroF1": round(float(search.best_score_), 4),
        "stdMacroF1": round(float(search.cv_results_["std_test_score"][search.best_index_]), 4),
    }


def train(destination=ROOT / "models"):
    raw = pd.read_csv(ROOT / "data" / "uci_heart_disease_combined.csv")
    x, y = measured_data(raw)
    # Keep identical input combinations out of the opposite split.
    groups = pd.util.hash_pandas_object(x, index=False)
    split = GroupShuffleSplit(n_splits=1, test_size=0.2, random_state=42)
    train_idx, test_idx = next(split.split(x, y, groups))
    assert not set(groups.iloc[train_idx]).intersection(groups.iloc[test_idx])
    selection = select_forest(x.iloc[train_idx], y.iloc[train_idx], groups.iloc[train_idx])
    scaler = StandardScaler().fit(x.iloc[train_idx])
    train_x, test_x = scaler.transform(x.iloc[train_idx]), scaler.transform(x.iloc[test_idx])
    train_y, test_y = y.iloc[train_idx], y.iloc[test_idx]
    classifiers = {
        "rf_risk_classifier": RandomForestClassifier(
            n_estimators=150, random_state=42, **selection["selected"]),
        "logreg_benchmark": LogisticRegression(max_iter=1000, class_weight="balanced", random_state=42),
        "dt_explainer": DecisionTreeClassifier(
            max_depth=3, min_samples_leaf=15, class_weight="balanced", random_state=42),
    }
    metrics = {}
    for key, clf in classifiers.items():
        clf.fit(train_x, train_y)
        pred = clf.predict(test_x)
        metrics[key] = {
            "accuracy": round(accuracy_score(test_y, pred), 4),
            "balancedAccuracy": round(balanced_accuracy_score(test_y, pred), 4),
            "macroF1": round(f1_score(test_y, pred, average="macro", zero_division=0), 4),
            "confusionMatrix": confusion_matrix(test_y, pred, labels=[0, 1, 2]).tolist(),
        }
    metadata = {
        "modelVersion": VERSION, "trainingDate": datetime.now(timezone.utc).isoformat(),
        "datasetSource": "Bundled UCI heart disease CSV", "features": FEATURES,
        "labelMapping": {"0": [0], "1": [1], "2": [2, 3, 4]},
        "inputRows": len(raw), "recordCount": len(x), "trainCount": len(train_idx),
        "testCount": len(test_idx), "split": "GroupShuffleSplit by input pair, seed 42",
        "trainBounds": {key: [float(x.iloc[train_idx][key].min()), float(x.iloc[train_idx][key].max())]
                        for key in FEATURES},
        "majorityBaselineAccuracy": round(float((test_y == train_y.mode()[0]).mean()), 4),
        "forestSelection": selection, "evaluationMetrics": metrics,
        "intendedUse": "Research only. No clinical validation or patient-level calibration.",
    }
    destination.mkdir(parents=True, exist_ok=True)
    for key, obj in {"preprocessor": scaler, **classifiers}.items():
        joblib.dump(obj, destination / f"{key}.joblib")
    (destination / "metadata.json").write_text(json.dumps(metadata, indent=2) + "\n", encoding="utf8")
    return metadata


if __name__ == "__main__":
    print(json.dumps(train(), indent=2))
