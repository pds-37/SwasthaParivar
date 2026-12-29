import test from "node:test";
import assert from "node:assert/strict";

import { validateReminderForm } from "./src/lib/reminderValidation.js";

const now = Date.parse("2026-12-29T10:00:00Z");
const base = { title: "Morning medicine", selectedMembers: ["member-1"] };

test("reminder form requires a real future time before saving", () => {
  assert.equal(validateReminderForm({ ...base, nextRunAt: "" }, now).nextRunAt, "Choose the reminder date and time.");
  assert.equal(validateReminderForm({ ...base, nextRunAt: "not-a-date" }, now).nextRunAt, "Choose a valid date and time.");
  assert.equal(validateReminderForm({ ...base, nextRunAt: "2026-12-29T09:00:00Z" }, now).nextRunAt, "Choose a future date and time.");
  assert.deepEqual(validateReminderForm({ ...base, nextRunAt: "2026-12-29T11:00:00Z" }, now), {});
});

test("reminder form identifies missing title and member selection", () => {
  assert.deepEqual(validateReminderForm({ title: "  ", selectedMembers: [], nextRunAt: "2026-12-29T11:00:00Z" }, now), {
    title: "Reminder title is required.",
    selectedMembers: "Select at least one family member.",
  });
});
