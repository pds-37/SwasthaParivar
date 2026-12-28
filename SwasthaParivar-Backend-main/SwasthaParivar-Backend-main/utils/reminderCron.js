import cron from "node-cron";
import mongoose from "mongoose";
import Reminder from "../models/remindermodel.js";
import User from "../models/user.js";
import { sendPush } from "../controllers/notificationController.js";
import { logger } from "./logger.js";

import { computeNextRun, notificationAllowed } from "./reminderSchedule.js";

cron.schedule("* * * * *", async () => {
  const now = new Date();

  try {
    const reminders = await Reminder.find({
      active: true,
      deletedAt: null,
      nextRunAt: mongoose.trusted({ $lte: now }),
    })
      .limit(200)
      .exec();

    if (!reminders.length) {
      return;
    }

    for (const reminder of reminders) {
      const advance = reminder.frequency && reminder.frequency !== "once"
        ? { nextRunAt: computeNextRun(reminder.nextRunAt, reminder.frequency, reminder.options, now) }
        : { active: false };
      const claimed = await Reminder.updateOne({
        _id: reminder._id, nextRunAt: reminder.nextRunAt, active: true, deletedAt: null,
      }, { $set: { ...advance, lastTriggeredAt: now } });
      if (!claimed.modifiedCount) continue;
      const user = await User.findById(reminder.ownerId);
      if (!user?.pushSubscriptions?.length || !notificationAllowed(user, reminder.category)) continue;

      await sendPush(
        user,
        "Scheduled reminder",
        "Open your care schedule for details.",
        {
          tag: `reminder-${reminder._id}`,
          url: `/reminders`,
          data: { reminderId: reminder._id },
          actions: [
            { action: "view", title: "View details" },
            { action: "dismiss", title: "Dismiss" }
          ]
        }
      );

    }
  } catch (error) {
    logger.error({
      route: "reminder-cron",
      error: {
        message: error?.message || "Reminder cron failed",
        stack: error?.stack || null,
      },
    });
  }
});

logger.info({ route: "reminder-cron" }, "Reminder cron job is running every minute");
