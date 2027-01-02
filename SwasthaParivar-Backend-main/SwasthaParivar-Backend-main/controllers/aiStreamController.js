import { canAnalyzeMember, shouldUseChatProfile } from "../services/ai/chatProfilePolicy.js";
import { appHelp } from "../services/ai/appHelp.js";
import { canUseGemini } from "../services/ai/processing.js";
import {
  INTAKE_PROMPT_MARKER,
  assessContextualTriage,
  assessRisk,
  buildContextualCollectedData,
  buildFallbackResponse,
  buildIntakePrompt,
  buildIntakeQuestions,
  buildPrompt,
  buildSuggestedReminder,
  mergeRisk,
  shouldAskIntakeBeforeAnswer,
  triageCheck,
} from "../aiOrchestrator.js";
import {
  formatKnowledgeForPrompt,
  retrieveClinicalKnowledge,
} from "../services/ai/clinicalKnowledgeService.js";
import { evaluateClinicalRules, researchSummary } from "../services/ai/clinicalRulesEngine.js";
import mlInferenceClient from "../services/ml/mlInferenceClient.js";
import { isGeminiQuotaError, startGeminiTextStream } from "../services/ai/geminiService.js";
import { buildHealthTrends } from "../services/health/healthTrendService.js";
import householdService from "../services/household/HouseholdService.js";
import { logger } from "../utils/logger.js";

const chunkText = (text, size = 28) => {
  const normalized = String(text || "");
  const chunks = [];

  for (let index = 0; index < normalized.length; index += size) {
    chunks.push(normalized.slice(index, index + size));
  }

  return chunks;
};

const writeEvent = (res, payload) => {
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
};

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const loadMember = async (userId, memberId, findAccessibleMember) => {
  if (!memberId) {
    return null;
  }

  const result = await findAccessibleMember(userId, memberId);
  if (!canAnalyzeMember(userId, result?.member)) {
    return null;
  }

  return typeof result.member.toObject === "function"
    ? result.member.toObject()
    : result.member;
};

// The HTTP routes use production dependencies. The synthetic benchmark supplies its own inputs and provider.
export const streamChat = async (req, res, {
  privateChat = false,
  findAccessibleMember = (userId, memberId) => householdService.findAccessibleMember(userId, memberId),
  allowProvider = canUseGemini,
  startGeneration = startGeminiTextStream,
  requestComparison = (args) => mlInferenceClient.requestMlPrediction(args),
  pause = sleep,
  observeGenerationContext,
} = {}) => {
  const { message, memberId, collectedData, chatHistory, language, profileContext } = req.body || {};
  const useProvider = !privateChat && allowProvider(req.user);

  if (!message) {
    return res.status(400).json({
      success: false,
      message: "Message is required",
    });
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Connection", "keep-alive");

  const keepAlive = setInterval(() => {
    res.write(": ping\n\n");
  }, 15000);

  try {
    const useProfile = shouldUseChatProfile({
      message, memberId, profileContext, disabledProfiles: req.user?.disabledAiChatProfiles,
    });
    const member = useProfile ? await loadMember(req.userId, memberId, findAccessibleMember) : null;
    const contextualCollectedData = buildContextualCollectedData(member, collectedData || {});
    const healthTrends = buildHealthTrends(member || {});
    const history = Array.isArray(chatHistory) ? chatHistory : [];
    const priorTurns = history.slice();
    if (priorTurns.at(-1)?.sender === "user" && priorTurns.at(-1)?.text === message) priorTurns.pop();
    const intakeReply = priorTurns.at(-1)?.sender === "ai" &&
      priorTurns.at(-1)?.text?.startsWith(INTAKE_PROMPT_MARKER) && !message.includes("?");
    const intakeConcern = intakeReply ? priorTurns.findLast((turn) => turn.sender === "user")?.text : "";
    const directMatches = retrieveClinicalKnowledge(message);
    const knowledgeEntries = directMatches.length ? directMatches : retrieveClinicalKnowledge(intakeConcern);
    const clinicalRules = evaluateClinicalRules({ message, member: member || {}, trends: healthTrends });
    const clinicalContext = {
      clinicalRules,
      healthTrends,
      knowledgeEntries,
      knowledgeBlock: formatKnowledgeForPrompt(knowledgeEntries),
    };
    const triage = triageCheck(message, member?.age);

    if (triage.stopProcessing || clinicalRules.level === "EMERGENCY") {
      const emergencyRisk = mergeRisk(
        { level: "EMERGENCY", risks: ["emergency symptom pattern"] },
        clinicalRules
      );
      const emergencyResponse =
        triage.response ||
        clinicalRules.actions?.[0] ||
        "Emergency warning signs are present. Call 112 immediately or go to the nearest emergency department now.";
      const triageSummary = assessContextualTriage({
        message,
        member,
        collectedData: contextualCollectedData,
        risk: emergencyRisk,
        clinicalRules,
        healthTrends,
        knowledgeEntries,
        emergency: true,
      });
      writeEvent(res, {
        token: emergencyResponse,
        done: true,
        riskLevel: "EMERGENCY",
        triageSummary,
        intakeQuestions: [],
        followUpPrompt: null,
        suggestedReminder: buildSuggestedReminder(message, member),
        reply: emergencyResponse,
      });
      return res.end();
    }

    const help = appHelp(message);
    if (help) {
      writeEvent(res, { ...help, token: help.reply, done: true, appHelp: true });
      return res.end();
    }

    // Run beside the stream and never block the emergency branch on the ML service.
    const comparison = !privateChat && member
      ? requestComparison({ userId: req.userId, member })
          .then(researchSummary)
          .catch(() => ({ available: false, reason: "OFFLINE" }))
      : Promise.resolve(null);
    const risk = mergeRisk(assessRisk(message, member), clinicalRules);
    const triageSummary = assessContextualTriage({
      message,
      member,
      collectedData: contextualCollectedData,
      risk,
      clinicalRules,
      healthTrends,
      knowledgeEntries,
    });
    triageSummary.evidenceStatus = knowledgeEntries.length ? "references" : "unavailable";
    triageSummary.evidenceProfile = member?.name || "";
    const intakeQuestions = buildIntakeQuestions(message, member, triageSummary, risk);
    const suggestedReminder = privateChat ? null : buildSuggestedReminder(message, member);

    if (shouldAskIntakeBeforeAnswer(intakeQuestions, chatHistory || [], risk)) {
      const intakePrompt = buildIntakePrompt(intakeQuestions, risk, member);

      writeEvent(res, {
        token: intakePrompt,
        done: true,
        riskLevel: risk.level,
        triageSummary: null,
        intakeQuestions: [],
        followUpPrompt: null,
        suggestedReminder: null,
        reply: intakePrompt,
        waitingForInput: true,
        mlAnalysis: await comparison,
      });
      return res.end();
    }

    if (!knowledgeEntries.length && risk.level !== "HIGH") {
      const reply = "I couldn't match a reference to this question, so I'm uncertain about what applies here. What is your main concern, and when did it start?";
      writeEvent(res, { done: true, riskLevel: risk.level, triageSummary, reply, token: reply });
      return res.end();
    }

    let fullResponse = "";
    let usedFallback = !useProvider || !knowledgeEntries.length;
    let quotaExceeded = false;

    if (!usedFallback) {
      // Prior assistant messages can contain saved records. Exclude them when profile access is unavailable.
      const promptHistory = member ? history : history.filter((turn) => turn.sender === "user");
      const prompt = buildPrompt(
        member, "symptom_check", {}, contextualCollectedData, risk,
        promptHistory, language || "en", clinicalContext
      );

      try {
        observeGenerationContext?.({
          references: knowledgeEntries.map(({ id, title, source, url, summary }) => ({ id, title, source, url, summary })),
          collectedData: contextualCollectedData,
          matchedRules: clinicalRules.matchedRules || [],
          trendSummary: healthTrends.summary,
          userMessages: promptHistory.slice(-12).filter((turn) => turn.sender === "user").map((turn) => turn.text),
        });
        const streamResult = await startGeneration(prompt, { mode: "chat-stream" });
        logger.info({ route: "ai-chat-stream", userId: req.userId, model: streamResult.model });
        for await (const chunk of streamResult.stream) {
          const token = chunk.text();
          if (!token) continue;

          fullResponse += token;
          writeEvent(res, { token, done: false, riskLevel: risk.level });
        }
      } catch (error) {
        usedFallback = true;
        quotaExceeded = Boolean(error?.isQuotaExhausted || isGeminiQuotaError(error));
        logger.warn({ route: "ai-chat-stream", userId: req.userId, quotaExceeded }, "Using built-in chat guidance");
      }
    }

    if (usedFallback) {
      const guidance = buildFallbackResponse(message, member, risk, clinicalContext);
      fullResponse = knowledgeEntries.length
        ? guidance
        : "I couldn't match a reference to this question. The following is general safety guidance.\n\n" + guidance;
      for (const token of chunkText(fullResponse)) {
        writeEvent(res, {
          token,
          done: false,
          riskLevel: risk.level,
        });
        await pause(10);
      }
    }

    writeEvent(res, {
      token: "",
      done: true,
      riskLevel: risk.level,
      triageSummary,
      intakeQuestions: [],
      followUpPrompt: null,
      suggestedReminder,
      reply: fullResponse,
      mlAnalysis: await comparison,
      fallback: usedFallback,
      quotaExceeded,
    });
    return res.end();
  } catch (error) {
    if (!privateChat) logger.error({
      route: "ai-chat-stream",
      userId: req.userId || null,
      error: {
        message: error?.message || "AI streaming failed",
        stack: error?.stack || null,
      },
    });

    writeEvent(res, {
      token: "Sorry, I'm having trouble right now. Please try again.",
      done: true,
      riskLevel: "UNKNOWN",
      reply: "Sorry, I'm having trouble right now. Please try again.",
    });
    return res.end();
  } finally {
    clearInterval(keepAlive);
  }
};

export const streamChatWithAI = (req, res) => streamChat(req, res);
export const streamPrivateChat = (req, res) => streamChat(req, res, { privateChat: true });
