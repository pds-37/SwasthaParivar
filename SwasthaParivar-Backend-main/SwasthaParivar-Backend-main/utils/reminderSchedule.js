import { DateTime } from "luxon";

// Keep the originally requested local day and time, including across short months and DST changes.
export function computeNextRun(currentDate, frequency, options = {}, now = new Date()) {
  const current = DateTime.fromJSDate(new Date(currentDate), { zone: options.timeZone || "UTC" });
  const after = DateTime.fromMillis(Math.max(+current, +now), { zone: current.zone });
  const [hour, minute] = options.time?.split(":").map(Number) || [current.hour, current.minute];
  const day = options.dayOfMonth || current.day;
  const clock = { hour, minute, second: 0, millisecond: 0 };
  let next = after.startOf("day");
  switch (frequency) {
    case "daily":
      if (next.set(clock) <= after) next = next.plus({ days: 1 });
      break;
    case "weekly": {
      const weekday = options.weekday ?? current.weekday % 7;
      next = next.plus({ days: (weekday - next.weekday + 7) % 7 });
      if (next.set(clock) <= after) next = next.plus({ weeks: 1 });
      break;
    }
    case "monthly":
    case "yearly": {
      next = next.startOf("month");
      if (frequency === "yearly") next = next.set({ month: current.month });
      const matchDay = date => date.set({ day: Math.min(day, date.daysInMonth) });
      if (matchDay(next).set(clock) <= after) {
        next = next.plus(frequency === "monthly" ? { months: 1 } : { years: 1 });
      }
      next = matchDay(next);
      break;
    }
    default:
      return new Date(currentDate);
  }
  return next.set(clock).toJSDate();
}

export function notificationAllowed(user, category) {
  const key = ["medicine", "vaccination"].includes(category) ? category : "familyReminders";
  return user?.preferences?.notifications?.[key] !== false;
}
