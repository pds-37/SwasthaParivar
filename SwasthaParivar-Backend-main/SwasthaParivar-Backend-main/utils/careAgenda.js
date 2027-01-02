import { DateTime } from "luxon";
import FamilyMember from "../models/familymembermodel.js";
import Reminder from "../models/remindermodel.js";

const PAST_DAYS = 7;
const MAX_OCCURRENCES_PER_REMINDER = 64;
const sameProfile = (left, right) => String(left ?? "") === String(right ?? "");

export function agendaWindow(now, timeZone) {
  const day = DateTime.fromJSDate(now, { zone: timeZone }).startOf("day");
  return {
    start: day.minus({ days: PAST_DAYS }).toJSDate(),
    today: day.toJSDate(),
    end: day.plus({ days: 1 }).toJSDate(),
  };
}

// Older retry rows have already lost the original due time. Don't invent an occurrence for them.
export function currentCareDueAt(reminder) {
  if (!reminder.active) return null;
  if (reminder.careOriginalDueAt) return reminder.careOriginalDueAt;
  if (Number(reminder.meta?.retryCount || 0) > 0) return null;
  return reminder.nextRunAt;
}

export function findCareOccurrence(reminder, scheduledAt) {
  return reminder.careOccurrences?.find((item) =>
    +item.scheduledAt === +scheduledAt && sameProfile(item.memberId, reminder.memberId));
}

export const careOccurrenceMatch = (reminder, scheduledAt) => ({
  scheduledAt,
  memberId: reminder.memberId ?? null,
});

export async function rememberCareOccurrence(reminder, scheduledAt, scope = {}) {
  const occurrence = careOccurrenceMatch(reminder, scheduledAt);
  const currentSchedule = {
    ...scope,
    _id: reminder._id,
    memberId: occurrence.memberId,
    active: true,
    deletedAt: null,
    nextRunAt: reminder.nextRunAt,
    careOriginalDueAt: reminder.careOriginalDueAt ?? null,
  };

  // The schedule lives in the same document, so changing the due time cannot race this insert.
  const inserted = await Reminder.updateOne({
    ...currentSchedule,
    careOccurrences: { $not: { $elemMatch: occurrence } },
  }, {
    $push: {
      careOccurrences: {
        $each: [{ ...occurrence, revision: 0 }],
        $sort: { scheduledAt: -1 },
        $slice: MAX_OCCURRENCES_PER_REMINDER,
      },
    },
  });
  if (inserted.modifiedCount) return true;

  return Boolean(await Reminder.exists({
    ...scope,
    _id: reminder._id,
    memberId: occurrence.memberId,
    deletedAt: null,
    careOccurrences: { $elemMatch: occurrence },
  }));
}

export async function resolveAgendaScope(userId, householdId, selectedMemberId) {
  const members = await FamilyMember.find({
    ...(householdId ? { householdId } : { user: userId }),
    ...(selectedMemberId ? { _id: selectedMemberId } : {}),
    profileStatus: { $ne: "archived" },
    $or: [
      { linkedUserId: userId },
      { linkedUserId: null, profileType: "self", user: userId },
      { linkedUserId: null, profileType: "dependent", managedByUserId: userId },
      { linkedUserId: null, profileType: "dependent", managedByUserId: null, user: userId },
    ],
  }).select("_id name profileType linkedUserId").lean();

  const visibleReminders = householdId
    ? [{ householdId }, { ownerId: userId, householdId: null }]
    : [{ ownerId: userId }];
  const authorizedProfiles = [{ memberId: { $in: members.map(({ _id }) => _id) } }];
  const selectedOwnProfile = members.some((member) =>
    member.profileType === "self" || sameProfile(member.linkedUserId, userId));
  if (!selectedMemberId || selectedOwnProfile) {
    authorizedProfiles.push({ memberId: null, ownerId: userId });
  }

  return {
    members: new Map(members.map((member) => [String(member._id), member.name])),
    filter: { deletedAt: null, $and: [{ $or: visibleReminders }, { $or: authorizedProfiles }] },
  };
}

export const agendaProjection = "title category memberId nextRunAt active meta.retryCount +careOccurrences +careOriginalDueAt";

export function serializeCareOccurrence(reminder, occurrence, name) {
  return {
    reminderId: String(reminder._id),
    memberId: reminder.memberId ?? null,
    memberName: name ?? "Personal reminder",
    title: reminder.title,
    category: reminder.category,
    scheduledAt: occurrence.scheduledAt,
    completedAt: occurrence.completedAt ?? null,
    revision: occurrence.revision ?? 0,
  };
}

export function buildCareAgenda(reminders, names, window) {
  const today = [];
  const earlier = [];
  for (const reminder of reminders) {
    const currentDue = currentCareDueAt(reminder);
    const occurrences = (reminder.careOccurrences || []).filter((item) =>
      sameProfile(item.memberId, reminder.memberId));
    if (currentDue && !occurrences.some(({ scheduledAt }) => +scheduledAt === +currentDue)) {
      occurrences.push({ scheduledAt: currentDue });
    }

    for (const occurrence of occurrences) {
      if (occurrence.scheduledAt < window.start || occurrence.scheduledAt >= window.end) continue;
      const item = serializeCareOccurrence(reminder, occurrence, names.get(String(reminder.memberId)));
      if (occurrence.scheduledAt >= window.today) today.push(item);
      else if (!item.completedAt) earlier.push(item);
    }
  }
  return {
    today: today.sort((a, b) => a.scheduledAt - b.scheduledAt || a.reminderId.localeCompare(b.reminderId)),
    earlier: earlier.sort((a, b) => b.scheduledAt - a.scheduledAt || a.reminderId.localeCompare(b.reminderId)),
  };
}
