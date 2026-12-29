import test from "node:test";
import assert from "node:assert/strict";
import { dailyRows, extractFeatures, projectHistory, requestMlPrediction } from "../services/ml/mlInferenceClient.js";
import { evaluateClinicalRules } from "../services/ai/clinicalRulesEngine.js";
import { advance, fedAvg, publicRound, updateBody } from "../services/ml/federation.js";
import { detectChanges } from "../services/health/liveAlerts.js";
import { recentHistory } from "../services/health/historyWindow.js";
import { isSelf } from "../routes/monitoring.js";

const time = (days) => new Date(Date.now() - days * 86400000).toISOString();
const person = { _id: "abc", age: 32, health: {
  bloodPressure: [{ date: time(1), value: "119/72" }, { date: time(2), value: "125/82" }],
  heartRate: [{ date: time(0), value: 78 }],
} };

test("classifier uses the selected profile and most recent valid-date BP, even if pulse was logged later", () => {
  assert.deepEqual(extractFeatures(person), { age_years: 32, systolic_mmhg: 119, diastolic_mmhg: 72 });
  for (const value of [null, {}, { ...person, age: 0 }, { ...person, childSensitive: true },
    { ...person, health: { bloodPressure: [{ date: time(31), value: "122/75" }] } },
    { ...person, health: { bloodPressure: [{ date: time(1), value: "oops" }] } }]) {
    assert.equal(extractFeatures(value), null);
  }
});

test("research association accepts only the expected outcome and records the comparison", async () => {
  const transport = { post: async (_path, body) => ({ data: {
    memberId: body.memberId, modelVersion: "nhanes-cvd-history-v1",
    outcome: "Self-reported prior coronary heart disease or heart attack",
    estimatedPrevalence: 0.06, holdoutRocAuc: 0.80226,
    holdoutBrier: 0.04832, baselineBrier: 0.05185,
  } }) };
  const saved = [];
  const result = await requestMlPrediction({ userId: "user", member: person }, transport,
    { create: async item => saved.push(item) });
  assert.equal(result.mlAvailable, true);
  assert.equal(result.comparison.prevalence, 0.06);
  assert.equal(saved[0].prediction, "RESEARCH_ASSOCIATION");
  const malformed = { post: async (_path, body) => ({ data: {
    ...(await transport.post(_path, body)).data, outcome: "Future heart attack risk",
  } }) };
  assert.equal((await requestMlPrediction({ member: person }, malformed)).mlAvailable, false);
});

test("no transport for missing measurements, no made-up prediction on malformed reply or timeout", async () => {
  let calls = 0;
  const transport = { post: async () => { calls++; return {data:{}}; } };
  assert.equal((await requestMlPrediction({ member: {} }, transport)).mlAvailable, false);
  assert.equal(calls, 0);
  assert.equal((await requestMlPrediction({ member: person }, transport)).mlAvailable, false);
  assert.equal(calls, 1);
  const offline = { post: async () => { throw Error("timeout"); } };
  assert.equal((await requestMlPrediction({ member: person }, offline)).reason, "OFFLINE");
  assert.equal((await projectHistory(person, offline)).status, "OFFLINE");
  assert.equal(dailyRows(person.health).length, 3);
});

test("research predictions never change triage", () => {
  for (const message of ["chest pain", "headache", "persistent cough"]) {
    const base = evaluateClinicalRules({ message });
    for (const prediction of ["LOW_RISK","HIGH_RISK"]) {
      const result = evaluateClinicalRules({ message, mlPrediction: { mlAvailable: true, prediction } });
      assert.equal(result.level, base.level);
      assert.equal(result.tier, base.tier);
      assert.equal(result.mlAnalysis.verdict, "RESEARCH_ONLY");
    }
  }
});

test("FedAvg weights samples, rejects duplicate/stale rounds and hides per-person data", () => {
  const start = { round: 0, weights: [0, 0], pending: [] };
  const update = { round: 0, consent: true, weights: [1, 0], samples: 4 };
  for (const extra of [{consent: false}, {samples: 0}, {weights: [1, 25]}, { raw: [] }]) {
    assert.equal(updateBody.safeParse({ ...update, ...extra }).success, false);
  }
  const first = { ...start, ...advance(start, "a", update) };
  assert.equal(advance(first, "a", update), null);
  assert.equal(advance(first, "b", { ...update, round: 3 }), null);
  assert.equal(publicRound(first, "b").pending, undefined);
  const second = { ...first, ...advance(first, "b", update) };
  const third = advance(second, "c", { ...update, weights: [0, 1], samples: 8 });
  assert.deepEqual(third, { round: 1, weights: [0.5, 0.5], pending: [] });
  assert.deepEqual(fedAvg([{weights:[1, 2], samples: 9}, {weights:[0, 0], samples: 3}]), [0.75, 1.5]);
});

test("only a linked self profile can connect or contribute", () => {
  const profile = { profileType: "self", profileStatus: "active", linkedUserId: "a", _id: "abc" };
  assert.equal(isSelf(profile, "a", "abc"), true);
  assert.equal(isSelf(profile, "b", "abc"), false);
  assert.equal(isSelf(profile, "a", "other"), false);
  assert.equal(isSelf({...profile,profileType:"dependent"}, "a", "abc"), false);
});

test("new readings trigger checks, backfill and unrelated old flags do not", () => {
  const date = time(0);
  const history = Array.from({length: 7}, (_, i) => ({date: time(i + 1), value: 70}));
  const member = { health: { heartRate: [...history, { date, value: 98 }],
    bloodPressure: [{date: time(7), value: "190/120"}] } };
  assert.deepEqual(detectChanges(member, {date, heartRate:98}), ["heartRate"]);
  assert.deepEqual(detectChanges(member, {date: time(5), heartRate:98}), []);
  assert.deepEqual(detectChanges(member, {date, sleep:7}), []);
  assert.deepEqual(detectChanges(member, {date, heartRate:71}), []);
});

test("device history cap retains manual entries and newest sync", () => {
  const entries = Array.from({length: 366}, (_, i) => ({date:time(i),source:"bluetooth"}));
  const manual = { date: time(500), value: 66 };
  const saved = recentHistory([manual,...entries]);
  assert.equal(saved.length, 366);
  assert.equal(saved[0], manual);
  assert.equal(saved.at(-1), entries[0]);
});
