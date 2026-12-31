"""Reproducible synthetic checks. These results do not measure clinical validity."""
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from time import perf_counter

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from app.services.intelligence import analyze_series, retrieve, RETRIEVAL_VERSION, TREND_VERSION

TOPICS = [
    ("blood pressure systolic diastolic", "blood pressure readings"),
    ("heart rate pulse beats per minute", "pulse heart rate"),
    ("blood glucose sugar fasting", "fasting blood glucose"),
    ("sleep duration hours rest", "sleep duration"),
    ("steps walking daily activity", "daily steps walking"),
    ("weight body mass kilograms", "body weight"),
    ("oxygen saturation spo2 percentage", "oxygen saturation"),
    ("temperature body fever celsius", "body temperature"),
]


def main():
    docs = [{"id": f"s{i}", "text": f"{name} recorded on Monday."} for i, (name, _) in enumerate(TOPICS)]
    recalls, times = [], []
    for i, (_, query) in enumerate(TOPICS):
        for question in [query, f"Show my recent {query}", f"What was the recorded {query}?"]:
            start = perf_counter()
            matches = retrieve(question, docs)
            times.append((perf_counter() - start) * 1000)
            recalls.append(int(f"s{i}" in {m["id"] for m in matches}))
    rng = np.random.default_rng(42)
    tp = fp = tn = fn = 0
    forest_tp = forest_fp = forest_tn = forest_fn = 0
    for i in range(40):
        unusual = i % 2 == 1
        values = rng.normal(70, 2, 30).tolist()
        values.append(90 if unusual else float(rng.normal(70, 2)))
        start = datetime(2025, 1, 1, tzinfo=timezone.utc)
        points = [{"date": (start + timedelta(days=j)).isoformat(), "value": v} for j, v in enumerate(values)]
        result = analyze_series(points)
        flag = result["status"] == "unusual"
        forest = result["isolationForestFlag"]
        tp += int(flag and unusual)
        fp += int(flag and not unusual)
        tn += int(not flag and not unusual)
        fn += int(not flag and unusual)
        forest_tp += int(forest and unusual)
        forest_fp += int(forest and not unusual)
        forest_tn += int(not forest and not unusual)
        forest_fn += int(not forest and unusual)

    def metrics(a, b, c, d):
        return {"tp": a, "fp": b, "tn": c, "fn": d,
                "precision": round(a / (a + b), 4) if a + b else None,
                "recall": round(a / (a + d), 4) if a + d else None,
                "falsePositiveRate": round(b / (b + c), 4) if b + c else None}

    report = {
        "generatedAt": datetime.now(timezone.utc).isoformat(),
        "dataset": "synthetic-v1",
        "retrieval": {"version": RETRIEVAL_VERSION, "cases": len(recalls),
                      "recallAt5": round(float(np.mean(recalls)), 4),
                      "latencyP50Ms": round(float(np.percentile(times, 50)), 2),
                      "latencyP95Ms": round(float(np.percentile(times, 95)), 2)},
        "trends": {"version": TREND_VERSION, "cases": 40, "rollingMad": metrics(tp, fp, tn, fn),
                   "isolationForest": metrics(forest_tp, forest_fp, forest_tn, forest_fn)},
        "dataQuality": {
            "cases": 3,
            "emptyHistoryStatus": analyze_series([])["status"],
            "duplicateRowsRetained": analyze_series([{"date": "2025-01-01", "value": 70}] * 2)["count"],
            "invalidRowsRetained": analyze_series([{"date": "invalid", "value": 70}])["count"],
        },
        "answerGrounding": None,
        "limitations": "Synthetic metric queries and injected spikes only. No clinical or generated-answer validation."
    }
    target = ROOT.parent / "SwasthaParivar-Backend-main" / "SwasthaParivar-Backend-main" / "data" / "ai-evaluation.json"
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(target)
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main()
