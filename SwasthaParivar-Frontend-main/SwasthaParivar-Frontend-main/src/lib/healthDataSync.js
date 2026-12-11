import { Capacitor } from "@capacitor/core";
import { HealthFitness } from "@capacitor/health-fitness";

const DATA_WINDOW_DAYS = 30;
const METRIC_QUERIES = [
  { variable: "STEPS", metric: "steps", operation: "SUM" },
  { variable: "HEART_RATE", metric: "heartRate", operation: "AVERAGE" },
  { variable: "SLEEP", metric: "sleep", operation: "SUM" },
  { variable: "WEIGHT", metric: "weight", operation: "MAX" },
];

export const isNativeHealthAvailable = () => Capacitor.isNativePlatform();

export const getNativeHealthProvider = () => {
  if (!isNativeHealthAvailable()) return null;
  return Capacitor.getPlatform() === "ios" ? "healthkit" : "health_connect";
};

const isoForNative = (date) => `${date.toISOString().split(".")[0]}Z`;

export const requestNativeHealthPermissions = async () => {
  const customPermissions = ["STEPS", "HEART_RATE", "SLEEP", "WEIGHT"].map((Variable) => ({
    Variable,
    AccessType: "READ",
  }));
  await HealthFitness.requestHealthPermissions({
    customPermissions: JSON.stringify(customPermissions),
    allVariables: JSON.stringify({ IsActive: false, AccessType: "READ" }),
    fitnessVariables: JSON.stringify({ IsActive: false, AccessType: "READ" }),
    healthVariables: JSON.stringify({ IsActive: false, AccessType: "READ" }),
    profileVariables: JSON.stringify({ IsActive: false, AccessType: "READ" }),
    workoutVariables: JSON.stringify({ IsActive: false, AccessType: "READ" }),
  });
};

const parseJson = (value) => {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
};

const readDate = (row, inheritedDate = null) => {
  const rawDate = row && typeof row === "object"
    ? row.date ?? row.Date ?? row.startDate ?? row.StartDate ?? row.start ?? row.Start ?? row.timestamp ?? row.Timestamp ?? row.time ?? row.Time
    : null;
  const date = rawDate ?? inheritedDate;
  if (date === null || date === undefined) return null;
  const parsed = new Date(date);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const readNumericValue = (row) => {
  if (typeof row === "number" && Number.isFinite(row)) return row;
  if (typeof row === "string" && row.trim() && Number.isFinite(Number(row))) return Number(row);
  if (!row || typeof row !== "object") return null;
  const candidate = row.value ?? row.Value ?? row.result ?? row.Result ?? row.average ?? row.Average ?? row.sum ?? row.Sum ?? row.total ?? row.Total;
  if (candidate !== undefined) return readNumericValue(candidate);
  if (Array.isArray(row.values) && row.values.length === 1) return readNumericValue(row.values[0]);
  if (Array.isArray(row.Values) && row.Values.length === 1) return readNumericValue(row.Values[0]);
  return null;
};

const flattenQueryRows = (data, inheritedDate = null, output = []) => {
  if (Array.isArray(data)) {
    data.forEach((item) => flattenQueryRows(item, inheritedDate, output));
    return output;
  }
  if (!data || typeof data !== "object") return output;

  const date = readDate(data, inheritedDate);
  const directValue = readNumericValue(data);
  if (date && directValue !== null) {
    output.push({ date, value: directValue });
    return output;
  }

  const dates = data.dates ?? data.Dates ?? data.labels ?? data.Labels;
  const values = data.values ?? data.Values ?? data.data ?? data.Data;
  if (Array.isArray(dates) && Array.isArray(values) && dates.length === values.length) {
    dates.forEach((itemDate, index) => {
      const parsedDate = readDate({ date: itemDate });
      const value = readNumericValue(values[index]);
      if (parsedDate && value !== null) output.push({ date: parsedDate, value });
    });
    return output;
  }

  Object.values(data).forEach((value) => flattenQueryRows(value, date, output));
  return output;
};

const normalizeMetricValue = (metric, value) => {
  if (metric === "sleep") {
    // The native APIs can return duration in hours, minutes, seconds, or milliseconds.
    if (value > 864000) return value / 3600000;
    if (value > 1440) return value / 3600;
    if (value > 24) return value / 60;
  }
  return value;
};

const queryMetric = async ({ variable, metric, operation }, startDate, endDate) => {
  const response = await HealthFitness.getData({
    parameters: JSON.stringify({
      Variable: variable,
      StartDate: isoForNative(startDate),
      EndDate: isoForNative(endDate),
      TimeUnit: "DAY",
      OperationType: operation,
      TimeUnitLength: 1,
      AdvancedQueryReturnType: "ALL_DATA",
      AdvancedQueryResultType: "RAW_DATA",
    }),
  });
  const result = parseJson(response?.results) ?? parseJson(response?.resultDataPoints);
  const rows = flattenQueryRows(result);
  const byDay = new Map();
  for (const row of rows) {
    const day = row.date.toISOString().slice(0, 10);
    byDay.set(day, normalizeMetricValue(metric, row.value));
  }
  return [...byDay.entries()].map(([day, value]) => ({
    metric,
    date: `${day}T12:00:00.000Z`,
    value: Number(value.toFixed(2)),
    externalId: `${metric}:${day}`,
  }));
};

export const syncNativeHealthData = async () => {
  const provider = getNativeHealthProvider();
  if (!provider) throw new Error("Health app sync is available in the Swastha Parivar mobile app.");

  const endDate = new Date();
  const startDate = new Date(endDate.getTime() - DATA_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const results = await Promise.allSettled(
    METRIC_QUERIES.map((query) => queryMetric(query, startDate, endDate))
  );
  const readings = results.flatMap((result) => result.status === "fulfilled" ? result.value : []);
  if (readings.length === 0 && results.every((result) => result.status === "rejected")) {
    throw results.find((result) => result.status === "rejected")?.reason || new Error("Could not read health data.");
  }
  if (readings.length > 500) {
    throw new Error("Too many readings to sync at once. Try syncing again later.");
  }
  return { provider, readings };
};

export const revokeNativeHealthAccess = async () => {
  if (Capacitor.getPlatform() === "android" && isNativeHealthAvailable()) {
    await HealthFitness.disconnectFromHealthConnect();
  }
};
