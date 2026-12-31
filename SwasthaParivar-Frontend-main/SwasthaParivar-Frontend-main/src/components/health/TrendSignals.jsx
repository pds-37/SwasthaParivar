import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../../lib/api";
import "../../pages/AIIntelligence.css";

const labels = {
  heartRate: "Heart rate", bloodSugar: "Blood glucose", spO2: "Oxygen saturation",
  weight: "Weight", sleep: "Sleep", steps: "Steps",
  bpSystolic: "Systolic blood pressure", bpDiastolic: "Diastolic blood pressure",
};

export default function TrendSignals({ memberId }) {
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setResult(null);
    setError("");
    setBusy(false);
  }, [memberId]);

  async function analyze() {
    setBusy(true);
    setError("");
    try {
      const data = await api.get("/ai/intelligence/trends/" + memberId);
      setResult({ memberId, data });
    } catch (e) {
      setError(e.message || "Trend analysis is unavailable.");
    } finally {
      setBusy(false);
    }
  }

  return <section className="health-panel card trend-signals">
    <h2 className="text-h4">Personal trend signals</h2>
    <p>Compare the latest reading with your previous 30 days. These signals do not diagnose conditions.</p>
    <button type="button" disabled={!memberId || busy} onClick={analyze}>{busy ? "Analyzing…" : "Analyze trends"}</button>
    <p><Link to={"/ai/intelligence?member=" + encodeURIComponent(memberId || "")}>Ask about saved records</Link></p>
    {error && <p role="alert">{error}</p>}
    {result?.memberId === memberId && <ul aria-live="polite">
      {Object.entries(result.data).map(([key, signal]) => <li key={key}>
        <strong>{labels[key] || key}</strong> · {signal.status === "unusual" ? "Unusual compared with your baseline" :
          signal.status === "within_baseline" ? "Within your recent baseline" : "More history needed"}
        {signal.baselineCount != null && <small> · {signal.baselineCount} prior readings</small>}
        {signal.median != null && <small> · Baseline median {signal.median} over {signal.windowDays} days</small>}
      </li>)}
    </ul>}
  </section>;
}
