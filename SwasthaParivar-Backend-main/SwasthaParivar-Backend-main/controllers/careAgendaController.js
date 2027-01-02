import Reminder from "../models/remindermodel.js";
import { sendError, sendSuccess } from "../utils/apiResponse.js";
import {
  agendaProjection, agendaWindow, buildCareAgenda, careOccurrenceMatch, currentCareDueAt,
  findCareOccurrence, rememberCareOccurrence, resolveAgendaScope, serializeCareOccurrence,
} from "../utils/careAgenda.js";

const householdId = (req) => req.householdContext?.household?._id ?? null;
const missing = (res) => sendError(res, {
  status: 404, code: "CARE_OCCURRENCE_NOT_FOUND", message: "This scheduled reminder is no longer available.",
});
const conflict = (res) => sendError(res, {
  status: 409, code: "CARE_OCCURRENCE_CHANGED", message: "This reminder changed. Review its latest status and try again.",
});

export async function listCareAgenda(req, res) {
  const { timeZone, memberId } = req.query;
  const { members, filter } = await resolveAgendaScope(req.userId, householdId(req), memberId);
  const window = agendaWindow(new Date(), timeZone);
  const dates = { $gte: window.start, $lt: window.end };
  const reminders = await Reminder.find({
    ...filter,
    $or: [
      { active: true, nextRunAt: dates },
      { active: true, careOriginalDueAt: dates },
      { "careOccurrences.scheduledAt": dates },
    ],
  }).select(agendaProjection).lean();

  return sendSuccess(res, { data: buildCareAgenda(reminders, members, window) });
}

export async function setCareOccurrenceStatus(req, res) {
  const { scheduledAt, completed, revision, timeZone } = req.body;
  const due = new Date(scheduledAt);
  const now = new Date();
  const window = agendaWindow(now, timeZone);
  if (due < window.start || due >= window.end) return missing(res);

  const { filter, members } = await resolveAgendaScope(req.userId, householdId(req));
  const scope = { ...filter, _id: req.params.id };
  const load = (extra = {}) => Reminder.findOne({ ...scope, ...extra }).select(agendaProjection).lean();
  const reminder = await load();
  if (!reminder) return missing(res);

  // Pin member identity for the remainder of the update even if a schedule is reassigned concurrently.
  const memberScope = { memberId: reminder.memberId ?? null };
  let occurrence = findCareOccurrence(reminder, due);
  if (!occurrence) {
    if (+currentCareDueAt(reminder) !== +due || revision !== 0) return missing(res);
    if (!(await rememberCareOccurrence(reminder, due, scope))) return conflict(res);
    occurrence = findCareOccurrence(await load(memberScope) || {}, due);
    if (!occurrence) return conflict(res);
  }

  const name = members.get(String(reminder.memberId));
  const saved = (item) => sendSuccess(res, { data: serializeCareOccurrence(reminder, item, name) });

  // A repeated request may see the revision created by its first attempt. An older request can't undo a later change.
  if (Boolean(occurrence.completedAt) === completed &&
      (occurrence.revision === revision || occurrence.revision === revision + 1)) {
    return saved(occurrence);
  }
  if (occurrence.revision !== revision) return conflict(res);

  const updated = await Reminder.findOneAndUpdate({
    ...scope,
    ...memberScope,
    careOccurrences: { $elemMatch: { ...careOccurrenceMatch(reminder, due), revision } },
  }, {
    $set: {
      "careOccurrences.$.completedAt": completed ? now : null,
      "careOccurrences.$.changedBy": req.userId,
      "careOccurrences.$.changedAt": now,
    },
    $inc: { "careOccurrences.$.revision": 1 },
  }, { new: true }).select(agendaProjection).lean();

  const result = findCareOccurrence(updated || await load(memberScope) || {}, due);
  if (!result || result.revision !== revision + 1 || Boolean(result.completedAt) !== completed) {
    return conflict(res);
  }
  return saved(result);
}
