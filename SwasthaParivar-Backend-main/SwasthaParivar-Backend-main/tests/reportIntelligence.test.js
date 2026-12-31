import test from "node:test";
import assert from "node:assert/strict";
import { parseLabExtraction, labResultsSchema } from "../services/ai/labExtractionService.js";
import { mergeTimeline } from "../services/healthTimelineService.js";

test("validates extracted values and dates without coercing medical values", () => {
  const rows = parseLabExtraction('{"results":[{"name":"Glucose","value":"< 5","unit":"mmol/L","date":"2025-02-28"}]}');
  assert.equal(rows[0].value, "< 5");
  assert.equal(rows[0].referenceRange, "");
  assert.throws(() => labResultsSchema.parse([{ name: "X", value: "1", date: "2025-02-30" }]));
  assert.throws(() => parseLabExtraction('{"results":[{"name":"X","value":42}]}'));
});

test("timeline combines dated readings, confirmed labs, reports and events", () => {
  const items = mergeTimeline({ health: { heartRate: [{ date: "2025-01-01", value: 72 }] } }, [
    { _id: "r1", reportType: "Lab report", originalName: "lab.pdf", createdAt: "2025-01-03",
      labResultsJson: '[{"name":"Glucose","value":"90","unit":"mg/dL","date":"2025-01-02"}]' },
  ], [{ _id: "e1", type: "medication", title: "Recorded medication", date: "2025-01-04" }]);
  assert.deepEqual(items.map(x => x.type), ["medication", "report", "lab", "vital"]);
  assert.equal(items[2].dateBasis, "reported");
  assert.equal(items[0].editable, true);
});
