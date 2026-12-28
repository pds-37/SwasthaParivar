"""PCA of observed measurements. Never fill missing days with artificial values."""
from itertools import combinations
from typing import Literal
import numpy as np
from pydantic import BaseModel, ConfigDict, Field
from sklearn.decomposition import PCA
from sklearn.preprocessing import StandardScaler

Metric = Literal["systolic", "diastolic", "heartRate", "bloodSugar", "weight", "sleep", "steps"]


class ProjectionInput(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False, strict=True)
    rows: list[dict[Metric, float]] = Field(min_length=1, max_length=90)


def project(rows):
    names = sorted(set().union(*(row.keys() for row in rows)))
    matrix = np.array([[row.get(name, np.nan) for name in names] for row in rows])
    # Prefer a recurring set of measurements over a larger, sparse set.
    best, score = None, 0
    for count in range(2, len(names) + 1):
        for cols in combinations(range(len(names)), count):
            subset = matrix[:, cols]
            indices = np.flatnonzero(np.isfinite(subset).all(axis=1))
            complete = subset[indices]
            if len(indices) < 3 or np.any(np.ptp(complete, axis=0) == 0):
                continue
            if count * len(indices) > score:
                score, best = count * len(indices), (cols, indices, complete)
    if best is None:
        return {"status": "NEED_HISTORY", "points": []}
    cols, indices, complete = best
    scaled = StandardScaler().fit_transform(complete)
    model = PCA(n_components=min(3, len(cols), len(indices) - 1), svd_solver="full")
    points = model.fit_transform(scaled)
    # Out-of-sample comparison against preceding days only. This is a
    # descriptive annotation, independent of the alert rules and triage.
    unusual = False
    if len(complete) >= 11:
        scale = StandardScaler().fit(complete[:-1])
        history = scale.transform(complete[:-1])
        basis = PCA(n_components=0.9, svd_solver="full").fit(history)
        data = scale.transform(complete)
        coords = basis.transform(data)
        residual = np.sum((data - basis.inverse_transform(coords)) ** 2, axis=1)
        distance = np.sum(coords ** 2 / np.maximum(basis.explained_variance_, 1e-8), axis=1)
        unusual = any(float(v[-1]) > max(1e-8, 1.5 * float(np.max(v[:-1]))) for v in (distance, residual))
    return {"status": "OK", "metrics": [names[i] for i in cols],
            "variance": model.explained_variance_ratio_.round(5).tolist(),
            "unusualLatest": unusual,
            "points": [{"index": int(i), "coordinates": p.round(4).tolist()}
                       for i, p in zip(indices, points)]}
