import test, { describe } from "node:test";
import assert from "node:assert";

import { extractFeatures, requestMlPrediction } from "../services/ml/mlInferenceClient.js";

describe("Phase 7 ML Inference Client Feature & Fallback Tests", () => {
  test("extractFeatures uses only the selected profile's recent valid BP", () => {
    const date = new Date().toISOString();
    const features = extractFeatures({ age: 58, health: {
      bloodPressure: [{ date, value: "154/96" }], heartRate: [{ date, value: 88 }],
    } });
    assert.deepStrictEqual(features, { age_years: 58, systolic_mmhg: 154, diastolic_mmhg: 96 });
    assert.strictEqual(extractFeatures({ age: 19, health: {} }), null);
    assert.strictEqual(extractFeatures({ age: 58, health: { bloodPressure: [{ date, value: "90/150" }] } }), null);
  });

  test("requestMlPrediction gracefully falls back on timeout and 503 without throwing", async () => {
    const audits = [];
    const mockAuditModel = {
      async create(doc) {
        audits.push(doc);
        return doc;
      },
    };

    const timeoutClient = {
      async post() {
        const err = new Error("timeout of 120ms exceeded");
        err.code = "ECONNABORTED";
        throw err;
      },
    };

    const member = { _id: "507f1f77bcf86cd799439011", age: 50,
      health: { bloodPressure: [{ date: new Date().toISOString(), value: "130/80" }] } };
    const resTimeout = await requestMlPrediction({ member }, timeoutClient, mockAuditModel);
    assert.strictEqual(resTimeout.mlAvailable, false);
    assert.strictEqual(resTimeout.reason, "OFFLINE");
    assert.strictEqual(audits.length, 0);

    const readyClient = {
      async post(_path, payload) {
        return {
          status: 200,
          data: {
            modelVersion: "nhanes-cvd-history-v1",
            memberId: payload.memberId,
            outcome: "Self-reported prior coronary heart disease or heart attack",
            estimatedPrevalence: 0.61, holdoutRocAuc: 0.7, holdoutBrier: 0.1, baselineBrier: 0.12,
            inferenceTimeMs: 9.5,
          },
        };
      },
    };

    const resOk = await requestMlPrediction({ userId: "507f1f77bcf86cd799439022", member }, readyClient, mockAuditModel);
    assert.strictEqual(resOk.mlAvailable, true);
    assert.strictEqual(resOk.prediction, "RESEARCH_ASSOCIATION");
    assert.strictEqual(resOk.probability, 0.61);
    assert.strictEqual(audits.length, 1);
  });
});
