import axios from "axios";
import { randomUUID } from "node:crypto";
import { logger } from "../../utils/logger.js";
import MLPredictionAudit from "../../models/mlpredictionaudit.js";

const api = axios.create({
  baseURL: process.env.ML_SERVICE_URL || "http://127.0.0.1:8000",
  timeout: 1500,
  maxRedirects: 0,
  headers: process.env.ML_SERVICE_TOKEN ? { "x-ml-service-token": process.env.ML_SERVICE_TOKEN } : {},
});
const DAY = 86400000;
const VERSION = "nhanes-cvd-history-v1";
const OUTCOME = "Self-reported prior coronary heart disease or heart attack";

export function parsePressure(value) {
  const match = String(value ?? "").trim().match(/^(\d{2,3})\s*\/\s*(\d{2,3})$/);
  if (!match || +match[1] <= +match[2] || +match[2] <= 0) return null;
  return { systolic: +match[1], diastolic: +match[2] };
}

export function extractFeatures(member, now = Date.now()) {
  const age = member?.age;
  if (!Number.isInteger(age) || age < 20 || age > 80 || member.childSensitive) return null;
  const recent = (member.health?.bloodPressure || [])
    .filter(({ date }) => Date.parse(date) <= now && Date.parse(date) >= now - 30 * DAY)
    .sort((a, b) => Date.parse(b.date) - Date.parse(a.date))[0];
  const bp = parsePressure(recent?.value);
  return bp ? { age_years: age, systolic_mmhg: bp.systolic, diastolic_mmhg: bp.diastolic } : null;
}

export function dailyRows(health, now = Date.now()) {
  const days = new Map();
  for (const metric of ["bloodPressure", "heartRate", "weight", "steps", "bloodSugar", "sleep"]) {
    const entries = [...(health?.[metric] || [])].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
    for (const {date, value} of entries) {
      if (!(Date.parse(date) <= now)) continue;
      const day = new Date(date).toISOString().slice(0, 10);
      const part = metric === "bloodPressure" ? parsePressure(value)
        : Number.isFinite(value) && value >= 0 ? { [metric]: value } : null;
      if (part) days.set(day, { ...days.get(day), ...part });
    }
  }
  return [...days.entries()].sort(([a], [b]) => a.localeCompare(b)).slice(-90);
}

export async function projectHistory(member, transport = api) {
  const days = dailyRows(member.health);
  if (days.length < 3) return { status: "NEED_HISTORY", points: [] };
  try {
    const {data} = await transport.post("/api/v1/projection", { rows: days.map(([, row]) => row) });
    return { ...data, points: data.points.map(({index, coordinates}) => ({
      date: days[index][0], coordinates,
    })) };
  } catch {
    return { status: "OFFLINE", points: [] };
  }
}

export async function checkMlServiceHealth() {
  try {
    return (await api.get("/health")).data?.modelsLoaded === true;
  } catch {
    return false;
  }
}

// The model is a research comparison. Do not feed its score to the advice generator.
export async function requestMlPrediction({ userId, member }, transport = api, audit = MLPredictionAudit) {
  if (!member?._id) return { mlAvailable: false, reason: "NO_PROFILE" };
  const features = extractFeatures(member);
  if (!features) return { mlAvailable: false, reason: "NEED_MEASUREMENTS" };
  const requestId = randomUUID();
  const start = Date.now();
  let result;
  try {
    const { data } = await transport.post("/api/v1/predict", { memberId: requestId, features });
    const probability = data?.estimatedPrevalence;
    if (data?.memberId !== requestId || data?.modelVersion !== VERSION || data?.outcome !== OUTCOME ||
        !Number.isFinite(probability) || probability < 0 || probability > 1 ||
        ![data.holdoutRocAuc, data.holdoutBrier, data.baselineBrier]
          .every((v) => Number.isFinite(v) && v >= 0 && v <= 1)) {
      throw new Error("Invalid comparison");
    }
    result = {
      mlAvailable: true, prediction: "RESEARCH_ASSOCIATION", probability,
      decisionPath: [], modelVersion: data.modelVersion,
      comparison: {
        prevalence: probability, rocAuc: data.holdoutRocAuc,
        brier: data.holdoutBrier, baselineBrier: data.baselineBrier,
      },
    };
  } catch (error) {
    return { mlAvailable: false, reason: error.response?.status === 422 ? "OUT_OF_RANGE" : "OFFLINE" };
  }
  try {
    await audit.create({
      userId, patientId: member._id, prediction: result.prediction, probability: result.probability,
      decisionPath: result.decisionPath, modelVersion: result.modelVersion,
      clinicalOverrideStatus: "NOT_APPLICABLE", inferenceTimeMs: Date.now() - start,
    });
  } catch {
    logger.warn({ route: "ml-audit" }, "Comparison audit unavailable");
  }
  return result;
}

export default { extractFeatures, requestMlPrediction, checkMlServiceHealth };
