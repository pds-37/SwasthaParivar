import { readFile, writeFile } from "node:fs/promises";
import { validateAnswer } from "../services/ai/intelligenceService.js";

// Synthetic contract checks only. No model calls or patient records.
const sources = [{ id: "S1", text: "Synthetic heart rate 72 bpm" }];
const cases = [
  ['{"answer":"Reading recorded","citations":["S1"]}', true],
  ['{"answer":"Reading recorded","citations":["S2"]}', false],
  ['{"answer":"Reading recorded","citations":[]}', false],
  ['{"answer":"","citations":["S1"]}', false],
  ["invalid JSON", false],
  ["null", false],
];
const passed = cases.filter(([raw, expected]) => Boolean(validateAnswer(raw, sources)) === expected).length;
const numericCases = [
  ['{"answer":"Heart rate was 72 bpm","citations":["S1"]}', true],
  ['{"answer":"Heart rate was 95 bpm","citations":["S1"]}', false],
  ['{"answer":"Heart rate was 110 bpm","citations":["S1"]}', false],
  ['{"answer":"Heart rate was 60 bpm","citations":["S1"]}', false],
];
const unsupported = numericCases.filter(([, supported]) => !supported).length;
const acceptedUnsupported = numericCases.filter(([raw, supported]) => !supported && validateAnswer(raw, sources)).length;
const file = new URL("../data/ai-evaluation.json", import.meta.url);
const report = JSON.parse(await readFile(file, "utf8"));
report.citationContract = { version: "citation-id-validation-v1", cases: cases.length, passed,
  measuredAt: new Date().toISOString() };
report.numericGrounding = { version: "number-membership-v1", cases: numericCases.length,
  unsupportedCases: unsupported, acceptedUnsupported, unsupportedAcceptanceRate: acceptedUnsupported / unsupported };
await writeFile(file, JSON.stringify(report, null, 2) + "\n");
console.log(`Citation contract: ${passed}/${cases.length}`);
if (passed !== cases.length || acceptedUnsupported !== 0 || !validateAnswer(numericCases[0][0], sources)) process.exitCode = 1;
