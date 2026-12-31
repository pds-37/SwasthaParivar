"""Local retrieval and descriptive time series signals. No patient data is persisted."""
from datetime import datetime, timedelta, timezone
import re
import numpy as np
from sklearn.decomposition import TruncatedSVD
from sklearn.ensemble import IsolationForest
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.preprocessing import normalize

RETRIEVAL_VERSION = "tfidf-lsa-hybrid-v1"
TREND_VERSION = "rolling-mad-iforest-v1"


def retrieve(query, documents, k=5):
    """Rank only the documents supplied by the authorized gateway."""
    if not documents or not query.strip():
        return []
    aliases = {"bp": "blood pressure", "hr": "heart rate", "glucose": "blood sugar glucose",
               "spo2": "oxygen saturation spo2"}
    query = re.sub(r"\b(bp|hr|glucose|spo2)\b", lambda m: aliases[m.group().lower()], query, flags=re.I)
    texts = [doc["text"] for doc in documents]
    vectorizer = TfidfVectorizer(ngram_range=(1, 2), token_pattern=r"(?u)\b[\w.]+\b")
    try:
        matrix = vectorizer.fit_transform(texts)
        q = vectorizer.transform([query])
    except ValueError:
        return []
    lexical = (matrix @ q.T).toarray().ravel()
    scores = lexical.copy()
    dimensions = min(32, matrix.shape[0] - 1, matrix.shape[1] - 1)
    if dimensions >= 2 and q.nnz:
        svd = TruncatedSVD(n_components=dimensions, random_state=42)
        vectors = normalize(svd.fit_transform(matrix))
        query_vector = normalize(svd.transform(q))
        semantic = (vectors @ query_vector.T).ravel()
        scores = 0.7 * lexical + 0.3 * np.maximum(semantic, 0)
    order = np.argsort(-scores, kind="stable")
    return [
        {"id": documents[i]["id"], "score": round(float(scores[i]), 5)}
        for i in order if scores[i] > 0.00001
    ][:k]


def parse_time(value):
    try:
        dt = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        return dt.replace(tzinfo=timezone.utc) if dt.tzinfo is None else dt.astimezone(timezone.utc)
    except (ValueError, TypeError):
        return None


def analyze_series(points):
    """Compare the latest observation with prior observations in a 30 day window."""
    by_time = {}
    for point in points:
        dt = parse_time(point.get("date"))
        value = point.get("value")
        if dt and isinstance(value, (int, float)) and not isinstance(value, bool) and np.isfinite(value):
            by_time[dt] = float(value)
    ordered = sorted(by_time.items())
    result = {"version": TREND_VERSION, "status": "insufficient_history", "count": len(ordered),
              "windowDays": 30, "minimumPriorReadings": 8}
    if not ordered:
        return result
    latest_time, latest = ordered[-1]
    prior = [v for t, v in ordered[:-1] if t >= latest_time - timedelta(days=30)]
    result.update({"date": latest_time.isoformat(), "value": latest, "baselineCount": len(prior)})
    if len(prior) < 8:
        return result
    values = np.asarray(prior)
    median = float(np.median(values))
    mad = float(np.median(np.abs(values - median)))
    # A small relative floor prevents a constant baseline from dividing by zero.
    scale = max(1.4826 * mad, abs(median) * 0.01, 0.01)
    deviation = abs(latest - median) / scale
    forest_flag = None
    if len(prior) >= 20:
        forest = IsolationForest(n_estimators=100, contamination="auto", random_state=42)
        forest.fit(values.reshape(-1, 1))
        forest_flag = bool(forest.predict([[latest]])[0] == -1)
    result.update({
        "status": "unusual" if deviation >= 3.5 else "within_baseline",
        "median": round(median, 3),
        "mad": round(mad, 3),
        "robustDeviation": round(deviation, 3),
        "isolationForestFlag": forest_flag,
    })
    return result
