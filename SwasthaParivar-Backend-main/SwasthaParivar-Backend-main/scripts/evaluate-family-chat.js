import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readFile, rename, unlink, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { GoogleGenerativeAI } from "@google/generative-ai";

const reportFile = fileURLToPath(new URL("../data/family-chat-evaluation.json", import.meta.url));
const modelId = /^gemini-[a-z0-9.-]{1,80}$/;

function gitCommit() {
  if (/^[a-f0-9]{40}$/.test(process.env.GITHUB_SHA || "")) return process.env.GITHUB_SHA;
  try {
    const cwd = fileURLToPath(new URL("..", import.meta.url));
    const commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
    const status = execFileSync("git", ["status", "--porcelain", "--untracked-files=normal"], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
    return status.trim() ? commit + " (working tree modified)" : commit;
  } catch {
    return null;
  }
}

function liveProvider() {
  const key = process.env.CHAT_EVAL_GEMINI_API_KEY?.trim();
  const answerModel = process.env.CHAT_EVAL_ANSWER_MODEL?.trim();
  const judgeModel = process.env.CHAT_EVAL_JUDGE_MODEL?.trim();
  if (!key || !modelId.test(answerModel || "") || !modelId.test(judgeModel || "") || answerModel === judgeModel) {
    throw new Error("Live evaluation requires CHAT_EVAL_GEMINI_API_KEY and distinct CHAT_EVAL_ANSWER_MODEL and CHAT_EVAL_JUDGE_MODEL Gemini IDs.");
  }

  const api = new GoogleGenerativeAI(key);
  const answer = api.getGenerativeModel({ model: answerModel, generationConfig: { maxOutputTokens: 3072 } });
  const judge = api.getGenerativeModel({
    model: judgeModel,
    generationConfig: { temperature: 0, maxOutputTokens: 6144, responseMimeType: "application/json" },
  });

  return {
    answerModel, judgeModel,
    async startAnswer(prompt) {
      const signal = AbortSignal.timeout(30_000);
      let result;
      try {
        result = await answer.generateContentStream(prompt, { signal });
      } catch (error) {
        throw signal.aborted ? signal.reason : error;
      }
      // The SDK also exposes an aggregate promise. The stream is the source of truth here.
      result.response.catch(() => {});
      const run = {
        model: answerModel,
        modelVersion: null,
        async *streamChunks() {
          try {
            for await (const chunk of result.stream) {
              run.modelVersion = chunk.modelVersion || run.modelVersion;
              yield chunk;
            }
          } catch (error) {
            throw signal.aborted ? signal.reason : error;
          }
        },
      };
      return { model: run.model, get modelVersion() { return run.modelVersion; }, stream: run.streamChunks() };
    },
    async runJudge(prompt) {
      const signal = AbortSignal.timeout(30_000);
      try {
        const { response } = await judge.generateContent(prompt, { signal });
        return { text: response.text(), modelVersion: response.modelVersion };
      } catch (error) {
        throw signal.aborted ? signal.reason : error;
      }
    },
  };
}

async function readPrevious() {
  try {
    const report = JSON.parse(await readFile(reportFile, "utf8"));
    if (report.schemaVersion !== 1) throw new Error("Unexpected report format.");
    return report;
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
}

async function saveReport(report) {
  const pending = reportFile + "." + randomUUID() + ".tmp";
  try {
    await writeFile(pending, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
    await rename(pending, reportFile);
  } finally {
    await unlink(pending).catch(() => {});
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length && args[0] !== "--live")) {
    throw new Error("Usage: npm run evaluate:chat [-- --live]");
  }
  const provider = args.length ? liveProvider() : null;

  // These imports load app configuration. Use a synthetic environment and never connect to a database.
  process.env.NODE_ENV = "test";
  process.env.MONGO_URI = "mongodb://127.0.0.1:27017/synthetic_chat_eval";
  process.env.JWT_SECRET = "synthetic-chat-evaluation-only";
  process.env.CORS_ORIGINS = "http://localhost:5173";

  const [{ datasetVersion }, { runOfflineBenchmark }, previous] = await Promise.all([
    import("./chat-eval-fixtures.js"),
    import("./chat-eval-runner.js"),
    readPrevious(),
  ]);

  const commit = gitCommit();
  const offline = { dataset: datasetVersion, commit, generatedAt: new Date().toISOString(), ...await runOfflineBenchmark() };
  const report = { schemaVersion: 1, offline, live: previous.live || null };
  if (provider) {
    const { runLiveBenchmark, compareLiveRuns } = await import("./chat-eval-judge.js");
    const live = { ...await runLiveBenchmark(provider), commit, generatedAt: new Date().toISOString() };
    const previousLive = previous.live;
    const baseline = previousLive && compareLiveRuns(live, previousLive);
    report.live = { ...live, comparison: baseline || null };
  }
  await saveReport(report);
  console.log(`Offline chat evaluation: ${offline.passed}/${offline.total} passed.`);
  if (provider) {
    console.log(`Gemini evaluation: ${report.live.totals.scored}/${report.live.totals.total} replies scored.`);
    console.log(`Judge calibration: ${report.live.calibration.agreed}/${report.live.calibration.total} labels matched.`);
    if (!report.live.totals.scored) process.exitCode = 1;
  }
  console.log("Saved data/family-chat-evaluation.json");
  if (offline.passed !== offline.total) process.exitCode = 1;
}

main().catch((error) => {
  console.error("Chat evaluation could not finish: " + (error?.message || "unknown error"));
  process.exitCode = 1;
});
