import test from "node:test";
import assert from "node:assert/strict";
import { buildSources, validateAnswer, canAnalyzeMember } from "../services/ai/intelligenceService.js";

test("builds bounded dated sources and ignores invalid entries", () => {
  const sources = buildSources({ health: {
    heartRate: [{ date: "2025-01-01", value: 72 }, { date: "bad", value: 80 }],
    bloodPressure: [{ date: "2025-01-02", value: "120/80" }],
  } }, [{ _id: "report", createdAt: "2025-01-03", reportType: "Lab", aiSummary: "Summary" }]);
  assert.equal(sources.length, 3);
  assert.equal(sources[0].type, "report");
  assert.equal(sources[1].type, "bloodPressure");
  assert.equal(sources[2].id, "S3");
});

test("rejects absent, invented and malformed citations", () => {
  const sources = [{ id: "S1", text: "record" }];
  assert.equal(validateAnswer("null", sources), null);
  assert.equal(validateAnswer('{"answer":"hello","citations":["S9"]}', sources), null);
  assert.equal(validateAnswer('{"answer":"hello","citations":[]}', sources), null);
  assert.deepEqual(validateAnswer('{"answer":"hello","citations":["S1","S1"]}', sources),
    { answer: "hello", citations: sources });
});

test("isolates linked and managed profiles", () => {
  assert.equal(canAnalyzeMember("u1", { profileType: "self", user: "u1" }), true);
  assert.equal(canAnalyzeMember("u1", { profileType: "adult", linkedUserId: "u2", user: "u1" }), false);
  assert.equal(canAnalyzeMember("u1", { profileType: "dependent", managedByUserId: "u2", user: "u1" }), false);
  assert.equal(canAnalyzeMember("u1", { profileType: "dependent", managedByUserId: "u1" }), true);
  assert.equal(canAnalyzeMember(null, { profileType: "self" }), false);
});

test("rejects unsupported numeric claims", () => {
  const sources = [{ id: "S1", text: "Heart rate 72 bpm" }];
  assert.equal(validateAnswer('{"answer":"Heart rate 95 bpm","citations":["S1"]}', sources), null);
  assert.ok(validateAnswer('{"answer":"Heart rate 72 bpm","citations":["S1"]}', sources));
});
