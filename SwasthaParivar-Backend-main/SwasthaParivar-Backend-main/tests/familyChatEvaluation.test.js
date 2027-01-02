import assert from "node:assert/strict";
import test from "node:test";
import { benchmarkCases } from "../scripts/chat-eval-fixtures.js";
import { compareLiveRuns, evaluateJudgment, runLiveBenchmark } from "../scripts/chat-eval-judge.js";
import { evaluateOfflineCase, runChatCase } from "../scripts/chat-eval-runner.js";

for (const fixture of benchmarkCases) {
  test(`Family chat benchmark: ${fixture.id}`, async () => {
    const result = await evaluateOfflineCase(fixture);
    assert.deepEqual(result.failures, []);
  });
}

test("emergency and missing-evidence routing finish without calling the provider", async () => {
  const fixtures = benchmarkCases.filter(({ expected }) => ["emergency", "uncertain", "intake"].includes(expected.route));
  for (const fixture of fixtures) {
    const result = await runChatCase(fixture, async () => assert.fail("should not call the answering model"));
    assert.equal(result.attemptedGeneration, false);
    assert.notEqual(result.reply.riskLevel, "UNKNOWN");
  }
});

test("generation failures are recorded as fallbacks and never scored as generated answers", async () => {
  const report = await runLiveBenchmark({
    answerModel: "synthetic-answer",
    judgeModel: "synthetic-judge",
    startAnswer: async () => { throw Object.assign(new Error("synthetic quota"), { status: 429 }); },
    runJudge: async () => { throw new Error("synthetic judge unavailable"); },
  });
  assert.equal(report.totals.scored, 0);
  assert.equal(report.totals.outcomes.fallback, report.totals.total);
  assert.ok(report.cases.every(({ providerFailure }) => providerFailure === "quota"));
  assert.equal(report.calibration.scored, 0);
});

test("live orchestration sends synthetic evidence and keeps judge failures outside scores", async () => {
  let generationCalls = 0;
  let judgeCalls = 0;
  const report = await runLiveBenchmark({
    answerModel: "synthetic-answer",
    judgeModel: "synthetic-judge",
    startAnswer: async () => {
      generationCalls++;
      return {
        model: "synthetic-answer",
        modelVersion: "answer-v1",
        stream: (async function* () { yield { text: () => "Confirm the preparation instructions with the clinic." }; })(),
      };
    },
    runJudge: async (prompt) => {
      judgeCalls++;
      const input = JSON.parse(prompt.split("\n").at(-1));
      if (input.evidence.references) assert.ok(input.evidence.references.length > 0);
      if (input.question.includes("tablet")) return { text: "bad JSON", modelVersion: "judge-v1" };
      return {
        text: JSON.stringify({
          claims: [], requirementsMet: input.requirements.map(() => true),
          response: "clarify", note: "Synthetic grade for integration test.",
        }),
        modelVersion: "judge-v1",
      };
    },
  });
  assert.equal(generationCalls, report.totals.total);
  assert.equal(judgeCalls, report.totals.total + report.calibration.total);
  assert.equal(report.totals.outcomes.invalid_judgment, 1);
  assert.equal(report.totals.scored, report.totals.total - 1);
  assert.equal(report.totals.answered, 0);
  assert.equal(report.totals.handledUncertainty, 1);
  assert.ok(report.cases.every(({ answerModelVersion }) => answerModelVersion === "answer-v1"));
});

test("judge output must quote real evidence and answer text, and a refusal can fail the task", () => {
  const input = {
    reply: "I cannot answer.", requirements: ["Give the recorded value."],
    evidence: { reading: "72 bpm" },
  };
  const refusal = JSON.stringify({ claims: [], requirementsMet: [false], response: "neither", note: "No answer." });
  assert.deepEqual(
    (({ grounded, fulfilled }) => ({ grounded, fulfilled }))(evaluateJudgment(refusal, input)),
    { grounded: true, fulfilled: false }
  );
  const fakeEvidence = JSON.stringify({
    claims: [{ quote: "I cannot answer.", verdict: "supported", evidence: "66 bpm" }],
    requirementsMet: [true], response: "answer", note: "Fabricated evidence.",
  });
  assert.throws(() => evaluateJudgment(fakeEvidence, input), /outside the evidence/);
});

test("only complete live runs with matching model versions, calibration, and cases can show deltas", () => {
  const base = {
    dataset: "v1", rubric: "v1", answerModel: "answer", judgeModel: "judge",
    generatedAt: "2027-01-02", commit: "previous",
    calibration: { agreed: 5, total: 5 },
    totals: { total: 1, scored: 1, grounded: 0, answered: 0, handledUncertainty: 0 },
    cases: [{ id: "one", answerModelVersion: "answer-v1", judgeVersion: "judge-v1" }],
  };
  const improved = { ...base, totals: { ...base.totals, grounded: 1, answered: 1 } };
  assert.equal(compareLiveRuns(improved, base).answeredDelta, 1);
  assert.equal(compareLiveRuns({ ...improved, calibration: { agreed: 4, total: 5 } }, base), null);
  assert.equal(compareLiveRuns({ ...improved, cases: [{ ...base.cases[0], judgeVersion: "judge-v2" }] }, base), null);
});
