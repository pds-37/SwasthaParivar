import express from "express";
import { readFile } from "node:fs/promises";
import { z } from "zod";
import auth from "../middleware/auth.js";
import { rbac } from "../middleware/rbac.middleware.js";
import { aiRateLimiter } from "../middleware/rateLimiter.js";
import { sendError, sendSuccess } from "../utils/apiResponse.js";
import { answerFromRecords, memberTrends } from "../services/ai/intelligenceService.js";
import AiIntelligenceEvent from "../models/aiintelligenceevent.js";

const router = express.Router();
const questionSchema = z.object({
  memberId: z.string().regex(/^[a-f\d]{24}$/i),
  question: z.string().trim().min(3).max(500),
}).strict();

function observe(operation, handler) {
  return async (req, res) => {
    const start = performance.now();
    let outcome = "success";
    let model;
    try {
      if (!req.user.aiConsent?.granted) {
        const error = new Error("AI processing consent is required.");
        Object.assign(error, { status: 403, code: "AI_CONSENT_REQUIRED" });
        throw error;
      }
      const data = await handler(req);
      if (typeof data?.model === "string" && /^[a-zA-Z0-9._-]{1,80}$/.test(data.model)) model = data.model;
      return sendSuccess(res, { data });
    } catch (error) {
      outcome = error.status && error.status < 500 ? "rejected" : "unavailable";
      return sendError(res, {
        status: error.status || 503,
        code: error.code && typeof error.code === "string" ? error.code : "INTELLIGENCE_UNAVAILABLE",
        message: error.status ? error.message : "AI intelligence is unavailable.",
      });
    } finally {
      // Metrics contain no member IDs, questions, answers, or record text.
      AiIntelligenceEvent.create({ operation, outcome, model, durationMs: Math.round(performance.now() - start) })
        .catch(() => {});
    }
  };
}

router.post("/records", auth, aiRateLimiter.middleware(), observe("records", async (req) => {
  const parsed = questionSchema.safeParse(req.body);
  if (!parsed.success) throw Object.assign(new Error("A member and a question are required."), { status: 400, code: "INVALID_INPUT" });
  return answerFromRecords(req.user, parsed.data.memberId, parsed.data.question);
}));

router.get("/trends/:memberId", auth, aiRateLimiter.middleware(),
  observe("trends", (req) => memberTrends(req.userId, req.params.memberId)));

router.get("/evaluation", auth, rbac("national_admin"), async (_req, res) => {
  try {
    const report = JSON.parse(await readFile(new URL("../data/ai-evaluation.json", import.meta.url), "utf8"));
    // Keep chat evaluation separate so regenerating the records report cannot erase chat results.
    const familyChat = await readFile(new URL("../data/family-chat-evaluation.json", import.meta.url), "utf8")
      .then(JSON.parse)
      .catch(() => null);
    const events = await AiIntelligenceEvent.find({ createdAt: { $gte: new Date(Date.now() - 7 * 86400000) } })
      .sort({ createdAt: -1 }).limit(1000).select("operation outcome durationMs model").lean();
    const durations = events.map((e) => e.durationMs).sort((a, b) => a - b);
    const percentile = (p) => durations.length ? durations[Math.ceil(p * durations.length) - 1] : null;
    return sendSuccess(res, { data: { report, familyChat, runtime: {
      sampleCount: events.length, windowDays: 7, sampleLimit: 1000,
      p50Ms: percentile(0.5), p95Ms: percentile(0.95),
      outcomes: events.reduce((acc, e) => ({ ...acc, [e.outcome]: (acc[e.outcome] || 0) + 1 }), {}),
      generationModels: [...new Set(events.map(e => e.model).filter(Boolean))],
    } } });
  } catch {
    return sendError(res, { status: 503, code: "EVALUATION_UNAVAILABLE", message: "Evaluation data is unavailable." });
  }
});

export default router;
