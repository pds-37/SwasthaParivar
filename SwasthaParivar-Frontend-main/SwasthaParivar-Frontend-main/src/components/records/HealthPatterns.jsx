import { useEffect, useState } from "react";
import { ChartScatter, Rotate3D } from "lucide-react";
import api from "../../lib/api";
import { Button } from "../ui";

const labels = {
  systolic: "systolic BP", diastolic: "diastolic BP", heartRate: "heart rate",
  weight: "weight", steps: "steps", sleep: "sleep", bloodSugar: "blood sugar",
};

function Plot({ data }) {
  const [angle, setAngle] = useState(0);
  const [selected, select] = useState(null);
  const points = data.points;
  const hasDepth = data.variance[2] > 0;
  const radians = angle * Math.PI / 180;
  const radius = Math.max(1, ...points.map(({ coordinates }) => Math.hypot(...coordinates)));
  const projected = points.map(({ coordinates: [x, y, z = 0], date }) => ({
    x: 230 + (x * Math.cos(radians) + z * Math.sin(radians)) * 180 / radius,
    y: 126 - y * 105 / radius,
    date,
  }));
  const index = selected ?? points.length - 1;
  const active = projected[index];
  return (
    <>
      <p>Latest daily values for {data.metrics.map((m) => labels[m]).join(", ")}.
        {" "}Nearby points represent similar days. Distance does not measure health risk.</p>
      <div className="pattern-chart">
        <svg viewBox="0 0 460 260" role="img" aria-label="Daily readings projected onto principal components">
          <path d="M20 126H440 M230 18V236" stroke="currentColor" strokeDasharray="4 5" opacity=".3" />
          <text x="236" y="18">PC2</text>
          <text x="387" y="145">{angle ? "PC1 + PC3" : "PC1"}</text>
          <polyline points={projected.map(({ x, y }) => x + "," + y).join(" ")}
            fill="none" stroke="currentColor" strokeWidth="1.8" opacity=".55" />
          {projected.map((dot, i) => (
            <circle key={dot.date} cx={dot.x} cy={dot.y} r={5} fill="currentColor"
              opacity={0.35 + 0.65 * (i + 1) / points.length}
              onClick={() => select(i)}><title>{dot.date}</title></circle>
          ))}
          <circle cx={active.x} cy={active.y} r="10" stroke="currentColor" fill="none" strokeWidth="2" />
        </svg>
        <div>
          <strong>{active.date} · UTC</strong>
          <input aria-label="Select a recorded day" type="range" min="0" max={points.length - 1}
            value={index} onChange={(e) => select(Number(e.target.value))} />
          <span>{index + 1} of {points.length} complete days</span>
          {hasDepth && (
            <label><Rotate3D size={16} /> Rotate by {angle}°
              <input aria-label="Rotate the third component" type="range" min="-90" max="90"
                value={angle} onChange={(e) => setAngle(Number(e.target.value))} />
            </label>
          )}
          <p>Variation explained</p>
          {data.variance.map((value, i) => (
            <div className="pattern-share" key={i}>PC{i + 1}
              <meter value={value} max="1" /> {(value * 100).toFixed(1)}%
            </div>
          ))}
        </div>
      </div>
      {data.unusualLatest && <p role="status">The last plotted day differs from the earlier pattern. Check the saved readings.</p>}
    </>
  );
}

export default function HealthPatterns({ memberId, latest }) {
  const [data, setData] = useState(null);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    let current = true;
    api.get("/health/" + memberId + "/projection", { suppressErrorToast: true })
      .then((response) => { if (current) setData(response); })
      .catch(() => { if (current) setData({ status: "OFFLINE" }); });
    return () => { current = false; };
  }, [memberId, latest, attempt]);
  return (
    <section className="health-panel card monitor-panel">
      <h2 className="text-h4"><ChartScatter size={20} /> Daily patterns · PCA</h2>
      {!data ? <p>Comparing recorded days…</p> : data.status === "OK" ? (
        <Plot key={data.points.at(-1).date + data.points.length} data={data} />
      ) : data.status === "NEED_HISTORY" ? (
        <p>Log at least two measurements together on three different days. The plot needs variation in both measurements.</p>
      ) : (
        <div><p>Pattern analysis is unavailable. Your regular timeline is still available.</p>
          <Button size="sm" variant="secondary" onClick={() => retry((n) => n + 1)}>Retry analysis</Button></div>
      )}
    </section>
  );
}
