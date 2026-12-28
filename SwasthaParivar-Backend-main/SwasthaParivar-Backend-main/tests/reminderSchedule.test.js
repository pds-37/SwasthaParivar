import { test } from "node:test";
import assert from "node:assert/strict";
import { computeNextRun, notificationAllowed } from "../utils/reminderSchedule.js";

const next = (when, frequency, options, now = when) =>
  computeNextRun(new Date(when), frequency, options, new Date(now)).toISOString();

test("monthly clamps to February, recovers original day and keeps IST", () => {
  const options = { timeZone: "Asia/Kolkata", time: "08:30", dayOfMonth: 31 };
  const feb = next("2028-01-31T03:00Z", "monthly", options);
  assert.equal(feb, "2028-02-29T03:00:00.000Z");
  assert.equal(next(feb, "monthly", options), "2028-03-31T03:00:00.000Z");
});

test("weekly skips downtime and daily keeps local hour across DST", () => {
  assert.equal(next("2026-01-05T11:30Z", "weekly", {}, "2026-04-13T12:30Z"), "2026-04-20T11:30:00.000Z");
  assert.equal(next("2026-03-07T14:00Z", "daily", { timeZone: "America/New_York" }), "2026-03-08T13:00:00.000Z");
});

test("notification preferences are category specific", () => {
  const user = { preferences: { notifications: { familyReminders: false, medicine: false } } };
  assert.equal(notificationAllowed(user, "medicine"), false);
  assert.equal(notificationAllowed(user, "checkup"), false);
  assert.equal(notificationAllowed(user, "vaccination"), true);
});
