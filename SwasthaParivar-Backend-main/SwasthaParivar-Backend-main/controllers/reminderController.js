import mongoose from "mongoose";
import Reminder from "../models/remindermodel.js";
import householdService from "../services/household/HouseholdService.js";
import { checkAndAwardBadges } from "../utils/badgeChecker.js";
import { sendError, sendSuccess } from "../utils/apiResponse.js";
import { buildPaginationMeta, parsePagination } from "../utils/pagination.js";

import { computeNextRun } from "../utils/reminderSchedule.js";
import { currentCareDueAt, rememberCareOccurrence } from "../utils/careAgenda.js";

const buildReminderScope = (householdId, ownerId) => {
  if (!householdId) {
    return { ownerId, deletedAt: null };
  }

  return {
    deletedAt: null,
    $or: [
      { householdId },
      { ownerId, householdId: null },
    ],
  };
};

const ensureMemberAccess = async (userId, memberId) => {
  if (!memberId) return true;
  if (!mongoose.Types.ObjectId.isValid(memberId)) return false;

  const result = await householdService.findAccessibleMember(userId, memberId);
  return Boolean(result?.member);
};

const getHouseholdContext = (userId, action) =>
  householdService.getOptionalUserHouseholdContext(userId, action);

export const createReminder = async (req, res) => {
  try {
    const ownerId = req.userId;
    const householdContext = await getHouseholdContext(ownerId, "createReminder");
    const { title, description, category, memberId, frequency, options, nextRunAt, meta } = req.body;

    if (!(await ensureMemberAccess(ownerId, memberId))) {
      return sendError(res, {
        status: 404,
        code: "MEMBER_NOT_FOUND",
        message: "Selected family member was not found",
      });
    }

    let nextDate = nextRunAt ? new Date(nextRunAt) : null;
    
    if (!nextDate || isNaN(nextDate.getTime())) {
      nextDate = computeNextRun(new Date(), frequency || "once", options || {});
    }

    const reminder = await Reminder.create({
      ownerId,
      householdId: householdContext?.household?._id || null,
      memberId: memberId ? new mongoose.Types.ObjectId(memberId) : undefined,
      title,
      description,
      category,
      frequency: frequency || "once",
      options: options || {},
      nextRunAt: nextDate,
      meta: meta || {},
    });
    const newBadges = await checkAndAwardBadges(ownerId);

    return sendSuccess(res, {
      status: 201,
      data: {
        reminder,
        newBadges,
      },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      code: "REMINDER_CREATE_FAILED",
      message: "Could not create reminder",
      details: error.message,
    });
  }
};

export const listReminders = async (req, res) => {
  try {
    const ownerId = req.userId;
    const householdContext = await getHouseholdContext(ownerId, "listReminders");
    const pagination = parsePagination(req.query);
    const filter = buildReminderScope(householdContext?.household?._id || null, ownerId);
    const [reminders, total] = await Promise.all([
      Reminder.find(filter).sort({ nextRunAt: 1 }).skip(pagination.skip).limit(pagination.limit),
      Reminder.countDocuments(filter),
    ]);

    return sendSuccess(res, {
      data: reminders,
      meta: buildPaginationMeta({ ...pagination, total }),
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      code: "REMINDER_LIST_FAILED",
      message: "Could not load reminders",
      details: error.message,
    });
  }
};

export const getReminder = async (req, res) => {
  try {
    const ownerId = req.userId;
    const householdContext = await getHouseholdContext(ownerId, "getReminder");
    const reminder = await Reminder.findOne({
      _id: req.params.id,
      ...buildReminderScope(householdContext?.household?._id || null, ownerId),
    });

    if (!reminder) {
      return sendError(res, {
        status: 404,
        code: "REMINDER_NOT_FOUND",
        message: "Reminder not found",
      });
    }

    return sendSuccess(res, { data: reminder });
  } catch (error) {
    return sendError(res, {
      status: 500,
      code: "REMINDER_FETCH_FAILED",
      message: "Could not load reminder",
      details: error.message,
    });
  }
};

export const updateReminder = async (req, res) => {
  try {
    const ownerId = req.userId;
    const householdContext = await getHouseholdContext(ownerId, "updateReminder");
    const update = { ...req.body };

    if (update.memberId && !(await ensureMemberAccess(ownerId, update.memberId))) {
      return sendError(res, {
        status: 404,
        code: "MEMBER_NOT_FOUND",
        message: "Selected family member was not found",
      });
    }

    if (update.nextRunAt && new Date(update.nextRunAt) > new Date()) {
      update.active ??= true;
    }

    const changesDueTime = Boolean(update.nextRunAt);
    const changesDelivery = changesDueTime || (update.active !== undefined) ||
      (update.memberId !== undefined) || Boolean(update.options) || Boolean(update.frequency);
    const unset = {};
    if (changesDueTime) unset.careOriginalDueAt = "";
    if (changesDelivery && !update.meta) unset["meta.processingUntil"] = "";
    if (changesDueTime && !update.meta) unset["meta.retryCount"] = "";
    const patch = { $set: update, ...(Object.keys(unset).length ? { $unset: unset } : {}) };
    const reminder = await Reminder.findOneAndUpdate(
      { _id: req.params.id, ...buildReminderScope(householdContext?.household?._id || null, ownerId) },
      patch,
      { new: true, runValidators: true }
    );

    if (!reminder) {
      return sendError(res, {
        status: 404,
        code: "REMINDER_NOT_FOUND",
        message: "Reminder not found",
      });
    }

    return sendSuccess(res, { data: reminder });
  } catch (error) {
    return sendError(res, {
      status: 500,
      code: "REMINDER_UPDATE_FAILED",
      message: "Could not update reminder",
      details: error.message,
    });
  }
};

export const deleteReminder = async (req, res) => {
  try {
    const ownerId = req.userId;
    const householdContext = await getHouseholdContext(ownerId, "deleteReminder");
    const reminder = await Reminder.findOneAndDelete({
      _id: req.params.id,
      ...buildReminderScope(householdContext?.household?._id || null, ownerId),
    });

    if (!reminder) {
      return sendError(res, {
        status: 404,
        code: "REMINDER_NOT_FOUND",
        message: "Reminder not found",
      });
    }

    return sendSuccess(res, {
      data: { id: reminder._id, deleted: true },
    });
  } catch (error) {
    return sendError(res, {
      status: 500,
      code: "REMINDER_DELETE_FAILED",
      message: "Could not delete reminder",
      details: error.message,
    });
  }
};

export const triggerReminderNow = async (req, res) => {
  try {
    const ownerId = req.userId;
    const householdContext = await getHouseholdContext(ownerId, "triggerReminder");
    const scope = { _id: req.params.id, ...buildReminderScope(householdContext?.household?._id || null, ownerId) };
    const reminder = await Reminder.findOne(scope).select("+careOriginalDueAt");

    if (!reminder) {
      return sendError(res, {
        status: 404,
        code: "REMINDER_NOT_FOUND",
        message: "Reminder not found",
      });
    }

    const now = new Date();
    const actualDue = currentCareDueAt(reminder);
    if (actualDue && !(await rememberCareOccurrence(reminder, actualDue, scope))) {
      return sendError(res, { status: 409, code: "REMINDER_CHANGED", message: "The reminder changed. Please retry." });
    }
    const fields = { lastTriggeredAt: now, "meta.retryCount": 0, "meta.processingUntil": null };
    if (reminder.frequency && reminder.frequency !== "once") {
      fields.nextRunAt = computeNextRun(actualDue || reminder.nextRunAt || now,
        reminder.frequency, reminder.options || {}, now);
    } else {
      fields.active = false;
    }

    const updated = await Reminder.findOneAndUpdate({
      ...scope, nextRunAt: reminder.nextRunAt, memberId: reminder.memberId ?? null,
      active: reminder.active, careOriginalDueAt: reminder.careOriginalDueAt ?? null,
    }, { $set: fields, $unset: { careOriginalDueAt: "" } }, { new: true });
    if (!updated) return sendError(res, { status: 409, code: "REMINDER_CHANGED", message: "The reminder changed. Please retry." });
    return sendSuccess(res, { data: updated });
  } catch (error) {
    return sendError(res, {
      status: 500,
      code: "REMINDER_TRIGGER_FAILED",
      message: "Could not trigger reminder",
      details: error.message,
    });
  }
};

export const softDeleteReminder = async (req, res) => {
  try {
    const ownerId = req.userId;
    const householdContext = await getHouseholdContext(ownerId, "softDeleteReminder");
    const reminder = await Reminder.findOneAndUpdate(
      {
        _id: req.params.id,
        ...buildReminderScope(householdContext?.household?._id || null, ownerId),
      },
      { active: false, deletedAt: new Date() },
      { new: true }
    );

    if (!reminder) {
      return sendError(res, {
        status: 404,
        code: "REMINDER_NOT_FOUND",
        message: "Reminder not found",
      });
    }

    return sendSuccess(res, { data: reminder });
  } catch (error) {
    return sendError(res, {
      status: 500,
      code: "REMINDER_DELETE_FAILED",
      message: "Could not soft delete reminder",
      details: error.message,
    });
  }
};

export const restoreReminder = async (req, res) => {
  try {
    const ownerId = req.userId;
    const householdContext = await getHouseholdContext(ownerId, "restoreReminder");
    const restoreScope = householdContext?.household?._id
      ? {
          $or: [
            { householdId: householdContext.household._id },
            { ownerId, householdId: null },
          ],
        }
      : { ownerId };
    const reminder = await Reminder.findOneAndUpdate(
      {
        _id: req.params.id,
        ...restoreScope,
      },
      { active: true, deletedAt: null },
      { new: true }
    );

    if (!reminder) {
      return sendError(res, {
        status: 404,
        code: "REMINDER_NOT_FOUND",
        message: "Reminder not found",
      });
    }

    return sendSuccess(res, { data: reminder });
  } catch (error) {
    return sendError(res, {
      status: 500,
      code: "REMINDER_RESTORE_FAILED",
      message: "Could not restore reminder",
      details: error.message,
    });
  }
};
