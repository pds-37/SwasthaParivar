import test from "node:test";
import assert from "node:assert/strict";
import { agendaWindow, buildCareAgenda, currentCareDueAt, findCareOccurrence } from "../utils/careAgenda.js";

test("Today uses local midnight and includes seven earlier dates even when the clock changes", () => {
  const window = agendaWindow(new Date("2026-11-01T16:00:00Z"), "America/New_York");
  assert.equal(window.start.toISOString(), "2026-10-25T04:00:00.000Z");
  assert.equal(window.today.toISOString(), "2026-11-01T04:00:00.000Z");
  assert.equal(window.end.toISOString(), "2026-11-02T05:00:00.000Z");
});

test("agenda keeps an alerted task on its original date and ignores prior profiles and completed past items", () => {
  const window = agendaWindow(new Date("2026-12-20T14:00:00Z"), "UTC");
  const date = (day) => new Date(`2026-12-${day}T08:00:00Z`);
  const reminder = {
    _id: "sample-reminder", memberId: "sample-person", active: true, title: "Daily check-in", nextRunAt: date(21),
    careOccurrences: [
      { scheduledAt: date(20), memberId: "sample-person" },
      { scheduledAt: date(19), memberId: "sample-person", completedAt: date(19) },
      { scheduledAt: date(18), memberId: "sample-person" },
      { scheduledAt: date(17), memberId: "previous-profile" },
      { scheduledAt: date(12), memberId: "sample-person" },
    ],
  };
  const result = buildCareAgenda([reminder], new Map([["sample-person", "Sample person"]]), window);
  assert.deepEqual(result.today.map(({ scheduledAt }) => scheduledAt), [date(20)]);
  assert.deepEqual(result.earlier.map(({ scheduledAt }) => scheduledAt), [date(18)]);
  assert.equal(result.today[0].memberName, "Sample person");
  assert.equal(findCareOccurrence(reminder, date(17)), undefined);
});

test("a notification retry uses the saved time and never invents a legacy retry occurrence", () => {
  const current = {
    _id: "sample-reminder", memberId: null, title: "Follow-up", active: true,
    nextRunAt: new Date("2026-12-21T00:01:00Z"), meta: { retryCount: 1 },
  };
  const original = new Date("2026-12-20T23:59:00Z");
  assert.equal(currentCareDueAt(current), null);
  const retry = { ...current, careOriginalDueAt: original, careOccurrences: [{ scheduledAt: original, memberId: null }] };
  assert.equal(currentCareDueAt(retry), original);
  const result = buildCareAgenda([retry], new Map(), agendaWindow(new Date("2026-12-21T00:00:00Z"), "UTC"));
  assert.equal(result.today.length, 0);
  assert.equal(result.earlier.length, 1);
  assert.equal(result.earlier[0].scheduledAt, original);
});
