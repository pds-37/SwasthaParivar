import cron from "node-cron";
import mongoose from "mongoose";
import { randomUUID } from "node:crypto";
import Reminder from "../models/remindermodel.js";
import { currentCareDueAt, rememberCareOccurrence } from "./careAgenda.js";
import { computeNextRun as computeZonedNextRun } from "./reminderSchedule.js";
import User from "../models/user.js";
import { sendPush } from "../controllers/notificationController.js";
import { getRedisClient } from "./redis.js";
import { logger } from "./logger.js";

const MAX_DELIVERY_RETRIES = 2;
const IST_OFFSET_MS = 330 * 60 * 1000;
const LOCK_LEASE_MS = 55 * 1000;

export function computeNextRun(currentDate = new Date(), frequency, options = {}) {
  // Compute wall-clock schedule fields explicitly in Asia/Kolkata (UTC+05:30) regardless of server TZ
  const istShifted = new Date(new Date(currentDate).getTime() + IST_OFFSET_MS);

  if (options.time) {
    const [hh, mm] = String(options.time).split(":").map(Number);
    istShifted.setUTCHours(Number.isFinite(hh) ? hh : 9, Number.isFinite(mm) ? mm : 0, 0, 0);
  }

  switch (frequency) {
    case "daily":
      istShifted.setUTCDate(istShifted.getUTCDate() + 1);
      break;
    case "weekly": {
      const target = typeof options.weekday === "number" ? options.weekday : istShifted.getUTCDay();
      const delta = (target - istShifted.getUTCDay() + 7) % 7 || 7;
      istShifted.setUTCDate(istShifted.getUTCDate() + delta);
      break;
    }
    case "monthly": {
      const dom = options.dayOfMonth || istShifted.getUTCDate();
      istShifted.setUTCMonth(istShifted.getUTCMonth() + 1, 1);
      const daysInMonth = new Date(
        Date.UTC(istShifted.getUTCFullYear(), istShifted.getUTCMonth() + 1, 0)
      ).getUTCDate();
      istShifted.setUTCDate(Math.min(dom, daysInMonth));
      break;
    }
    case "yearly":
      istShifted.setUTCFullYear(istShifted.getUTCFullYear() + 1);
      break;
    case "once":
    default:
      break;
  }

  return new Date(istShifted.getTime() - IST_OFFSET_MS);
}

let isReminderCycleRunning = false;

async function acquireRedisLock(key, ttlMs) {
  try {
    const redis = getRedisClient();
    if (!redis || redis.status !== "ready") return { acquired: true, token: null };
    const token = randomUUID();
    const res = await redis.set(key, token, "PX", ttlMs, "NX");
    return { acquired: res === "OK", token, redis };
  } catch {
    return { acquired: true, token: null };
  }
}

export async function runDueReminders(now = new Date(), { deliverPush = sendPush } = {}) {
  if (isReminderCycleRunning) {
    logger.warn({ route: "reminder-cron" }, "Skipping overlapping reminder cycle");
    return { skipped: true, processed: 0 };
  }

  if (mongoose.connection.readyState !== 1) {
    return { skipped: true, reason: "DB_NOT_CONNECTED", processed: 0 };
  }

  const distLock = await acquireRedisLock("lock:swastha:reminder_cron", LOCK_LEASE_MS);
  if (!distLock.acquired) {
    return { skipped: true, reason: "DISTRIBUTED_LOCK_HELD", processed: 0 };
  }

  isReminderCycleRunning = true;
  let processed = 0;

  try {
    for (let i = 0; i < 200; i += 1) {
      const leaseExpiry = new Date(now.getTime() + LOCK_LEASE_MS);
      const reminder = await Reminder.findOneAndUpdate(
        {
          active: true,
          deletedAt: null,
          nextRunAt: mongoose.trusted({ $lte: now }),
          $or: [
            { "meta.processingUntil": { $exists: false } },
            { "meta.processingUntil": null },
            { "meta.processingUntil": { $lt: now } },
          ],
        },
        {
          $set: { "meta.processingUntil": leaseExpiry },
        },
        {
          sort: { nextRunAt: 1 },
          new: true,
        }
      ).select("+careOriginalDueAt");

      if (!reminder) {
        break;
      }

      const claimedSchedule = {
        _id: reminder._id,
        active: true,
        deletedAt: null,
        memberId: reminder.memberId ?? null,
        nextRunAt: reminder.nextRunAt,
        "meta.processingUntil": leaseExpiry,
      };

      try {
        const scheduledAt = currentCareDueAt(reminder);
        if (scheduledAt && !(await rememberCareOccurrence(reminder, scheduledAt))) {
          await Reminder.updateOne(claimedSchedule, { $unset: { "meta.processingUntil": "" } });
          break;
        }

        const user = await User.findById(reminder.ownerId).select(
          "email pushSubscriptions preferences"
        );

        let shouldAdvance = true;
        let deliveryStatus = "skipped";

        if (user && user.preferences?.reminderNotifications !== false) {
          const delivery = await deliverPush(
            user,
            `Reminder: ${reminder.title}`,
            reminder.description || `It's time for your ${reminder.category} reminder`,
            {
              tag: `reminder-${reminder._id}`,
              url: "/reminders",
              data: { reminderId: String(reminder._id) },
              actions: [
                { action: "view", title: "View details" },
                { action: "dismiss", title: "Dismiss" },
              ],
            }
          );

          const retryCount = Number(reminder.meta?.retryCount || 0);
          if (!delivery.skipped && delivery.delivered === 0 && delivery.failed > 0 && retryCount < MAX_DELIVERY_RETRIES) {
            reminder.meta = {
              ...(reminder.meta || {}),
              retryCount: retryCount + 1,
              lastDeliveryErrorAt: now.toISOString(),
              lastDeliveryStatus: "retrying",
              processingUntil: null,
            };
            reminder.nextRunAt = new Date(now.getTime() + 60 * 1000);
            shouldAdvance = false;
            deliveryStatus = "retrying";
          } else if (!delivery.skipped && delivery.delivered === 0 && delivery.failed > 0) {
            deliveryStatus = "failed_max_retries";
            reminder.meta = {
              ...(reminder.meta || {}),
              retryCount: 0,
              lastDeliveryStatus: deliveryStatus,
              processingUntil: null,
            };
          } else {
            deliveryStatus = delivery.skipped ? `skipped:${delivery.reason}` : "delivered";
            reminder.meta = {
              ...(reminder.meta || {}),
              retryCount: 0,
              lastDeliveryStatus: deliveryStatus,
              processingUntil: null,
            };
          }
        } else {
          reminder.meta = {
            ...(reminder.meta || {}),
            lastDeliveryStatus: "opt_out_or_missing_user",
            processingUntil: null,
          };
        }

        const fields = { meta: reminder.meta, nextRunAt: reminder.nextRunAt };
        const update = { $set: fields };
        if (shouldAdvance) {
          fields.lastTriggeredAt = now;
          fields.meta = { ...fields.meta, retryCount: 0 };
          update.$unset = { careOriginalDueAt: "" };
          if (reminder.frequency && reminder.frequency !== "once") {
            const anchor = scheduledAt || reminder.nextRunAt || now;
            const options = reminder.options || {};
            fields.nextRunAt = options.timeZone
              ? computeZonedNextRun(anchor, reminder.frequency, options, anchor)
              : computeNextRun(anchor, reminder.frequency, options);
          } else {
            fields.active = false;
          }
        } else if (scheduledAt) {
          fields.careOriginalDueAt = scheduledAt;
        }

        const saved = await Reminder.updateOne(claimedSchedule, update);
        processed += saved.modifiedCount;
      } catch (itemError) {
        logger.error(
          { route: "reminder-cron", reminderId: String(reminder._id || ""), err: itemError?.message },
          "Failed processing individual reminder"
        );
        await Reminder.updateOne(
          { _id: reminder._id, "meta.processingUntil": leaseExpiry },
          { $set: { "meta.processingUntil": null } }
        ).catch(() => {});
      }
    }

    return { skipped: false, processed };
  } catch (error) {
    logger.error(
      {
        route: "reminder-cron",
        error: {
          message: error?.message || "Reminder cron failed",
          stack: error?.stack || null,
        },
      },
      "Reminder cron cycle failed"
    );
    return { skipped: false, processed, error: error?.message };
  } finally {
    isReminderCycleRunning = false;
    if (distLock.redis && distLock.token) {
      await distLock.redis
        .eval(
          "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end",
          1,
          "lock:swastha:reminder_cron",
          distLock.token
        )
        .catch(() => {});
    }
  }
}

let scheduledTask = null;

export function startReminderScheduler() {
  if (scheduledTask) {
    return scheduledTask;
  }

  scheduledTask = cron.schedule("* * * * *", () => runDueReminders(new Date()), {
    scheduled: true,
    timezone: "Asia/Kolkata",
  });

  logger.info(
    { route: "reminder-cron", timezone: "Asia/Kolkata" },
    "Authoritative reminder cron scheduler is active"
  );
  return scheduledTask;
}

export function stopReminderScheduler() {
  if (scheduledTask) {
    scheduledTask.stop();
    scheduledTask = null;
  }
}

// Automatically initialize once when imported by server.js (unless inside unit tests)
if (process.env.NODE_ENV !== "test" && !process.env.NODE_TEST_CONTEXT) {
  startReminderScheduler();
}
