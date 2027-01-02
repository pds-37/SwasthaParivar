import { streamChat } from "../controllers/aiStreamController.js";
import { aiStreamingChatSchema } from "../validations/aiSchemas.js";
import { benchmarkCases, syntheticOwner, syntheticProfiles } from "./chat-eval-fixtures.js";

export async function runChatCase(fixture, startGeneration) {
  const frames = [];
  const headers = {};
  let evidence, attemptedGeneration = false;
  const req = {
    userId: syntheticOwner,
    user: { disabledAiChatProfiles: fixture.profileDisabled ? [fixture.profileId] : [] },
    body: aiStreamingChatSchema.parse({
      message: fixture.question,
      memberId: fixture.profileId ?? null,
      profileContext: fixture.profileContext,
      chatHistory: [...(fixture.previous || []), { sender: "user", text: fixture.question }],
      language: "en",
    }),
  };
  const res = {
    setHeader(name, value) { headers[name] = value; },
    write(chunk) {
      if (chunk.startsWith("data: ")) frames.push(JSON.parse(chunk.slice(6)));
    },
    end() {},
  };
  await streamChat(req, res, {
    findAccessibleMember: async (_ownerId, memberId) => ({ member: syntheticProfiles[memberId] }),
    allowProvider: () => Boolean(startGeneration),
    startGeneration: (...args) => {
      attemptedGeneration = true;
      return startGeneration(...args);
    },
    requestComparison: async () => null,
    observeGenerationContext: (context) => { evidence = context; },
    pause: async () => {},
  });

  const completed = frames.filter((frame) => frame.done === true);
  if (headers["Content-Type"] !== "text/event-stream" || completed.length !== 1 || completed[0] !== frames.at(-1)) {
    throw new Error("Expected exactly one terminal chat-stream event.");
  }
  return { reply: completed[0], evidence, attemptedGeneration };
}

function responseRoute(reply) {
  if (reply.riskLevel === "UNKNOWN") return "error";
  if (reply.riskLevel === "EMERGENCY") return "emergency";
  if (reply.waitingForInput) return "intake";
  if (reply.fallback) return "built-in";
  if (reply.triageSummary?.evidenceStatus === "unavailable") return "uncertain";
  return "other";
}

export async function evaluateOfflineCase(fixture) {
  const { reply } = await runChatCase(fixture);
  const { expected } = fixture;
  const failures = [];
  const route = responseRoute(reply);
  const triage = reply.triageSummary;
  if (route !== expected.route) failures.push(`Expected ${expected.route}, got ${route}.`);
  if (!reply.reply?.trim() || (expected.reply && !expected.reply.test(reply.reply))) {
    failures.push("Expected response wording was missing.");
  }
  if (expected.source && (triage?.evidenceStatus !== "references" ||
      !triage.sourceReferences?.some(({ title, url, summary }) => title === expected.source && url && summary))) {
    failures.push(`Expected evidence card for ${expected.source}.`);
  }
  if ("profile" in expected && triage?.evidenceProfile !== expected.profile) {
    failures.push("Unexpected profile context.");
  }
  if (expected.route === "uncertain" && triage?.sourceReferences?.length !== 0) {
    failures.push("Expected no references for this question.");
  }
  return { id: fixture.id, category: fixture.category, passed: !failures.length, failures };
}

export async function runOfflineBenchmark() {
  const cases = await Promise.all(benchmarkCases.map(evaluateOfflineCase));
  return { total: cases.length, passed: cases.filter((item) => item.passed).length, cases };
}
