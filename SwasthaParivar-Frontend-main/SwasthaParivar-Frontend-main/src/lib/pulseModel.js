// All daily summaries and gradient steps run in the browser. Fixed scaling
// keeps coefficients comparable across participating devices.
export function dailyPairs(readings = [], now = Date.now()) {
  const days = new Map();
  for (const { value, date } of readings) {
    const time = Date.parse(date);
    if (!(time <= now) || !Number.isFinite(value) || value <= 0 || value > 300) continue;
    const day = Math.floor(time / 86400000);
    const row = days.get(day) || { sum: 0, count: 0 };
    days.set(day, { sum: row.sum + value, count: row.count + 1 });
  }
  const scaled = ({ sum, count }) => sum / count / 100;
  return [...days.keys()].sort((a, b) => a - b)
    .filter((day) => days.has(day + 1))
    .slice(-90)
    .map((day) => [scaled(days.get(day)), scaled(days.get(day + 1))]);
}

export function trainPulse(pairs, weights) {
  if (pairs.length < 4) return null;
  const clip = (value) => Math.max(-2, Math.min(2, value));
  let [slope, bias] = weights;
  for (let epoch = 0; epoch < 8; epoch++) {
    let dx = 0;
    let db = 0;
    for (const [x, target] of pairs) {
      const error = slope * x + bias - target;
      dx += x * error;
      db += error;
    }
    slope = clip(slope - 0.08 * dx / pairs.length);
    bias = clip(bias - 0.08 * db / pairs.length);
  }
  return { weights: [slope, bias], samples: pairs.length };
}

export function pulseError(pairs, [slope, bias]) {
  return (100 * pairs.reduce((sum, [x, y]) => sum + Math.abs(slope * x + bias - y), 0) / pairs.length).toFixed(1);
}
