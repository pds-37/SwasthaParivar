import CareAlert from "../../models/careAlert.js";
import HouseholdMembership from "../../models/householdmembershipmodel.js";
import User from "../../models/user.js";
import { sendPush } from "../../controllers/notificationController.js";
import { buildHealthTrends } from "./healthTrendService.js";
import { parsePressure } from "../ml/mlInferenceClient.js";
import { logger } from "../../utils/logger.js";

const WINDOW = 30 * 60 * 1000;
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return (sorted[mid] + sorted[sorted.length - 1 - mid]) / 2;
};

export function unusual(value, prior) {
  if (prior.length < 7 || !Number.isFinite(value)) return false;
  const center = median(prior);
  const spread = median(prior.map((v) => Math.abs(v - center)));
  // A small relative floor prevents tiny fluctuations on a flat baseline.
  return Math.abs(value - center) > Math.max(1, 0.1 * Math.abs(center), 3.5 * 1.4826 * spread);
}

export function detectChanges(member, snapshot, now = Date.now()) {
  const stamp = Date.parse(snapshot.date);
  if (!(stamp <= now && stamp >= now - 5 * 60 * 1000)) return [];
  const { flags, metrics } = buildHealthTrends(member);
  const changes = new Set();
  for (const metric of ["heartRate", "bloodPressure", "bloodSugar", "weight", "sleep"]) {
    if (snapshot[metric] == null || Date.parse(metrics[metric]?.latestDate) !== stamp) continue;
    const prior = (member.health[metric] || []).filter((row) => Date.parse(row.date) < stamp)
      .sort((a, b) => Date.parse(b.date) - Date.parse(a.date)).slice(0, 30);
    const dimensions = metric === "bloodPressure" ? ["systolic", "diastolic"] : [null];
    for (const key of dimensions) {
      const read = (value) => key ? parsePressure(value)?.[key] : Number(value);
      if (unusual(read(snapshot[metric]), prior.map((row) => read(row.value)).filter(Number.isFinite))) {
        changes.add(metric);
      }
    }
    if (flags.some((flag) => flag.metric === metric && flag.severity === "high")) changes.add(metric);
  }
  return [...changes];
}

export function eligibleRecipient(householdId, userId) {
  return HouseholdMembership.exists({
    householdId, userId, status: "active", "permissions.canViewFamilyDetails": true,
  });
}

export async function notifyChanges(member, snapshot) {
  const metrics = detectChanges(member, snapshot);
  const result = { metrics, delivery: "none" };
  if (!metrics.length || !member.linkedUserId || member.profileType !== "self") return result;
  try {
    const filter = { memberId: member._id, ownerId: member.linkedUserId, householdId: member.householdId };
    const settings = await CareAlert.findOne(filter).lean();
    if (!settings || !(await eligibleRecipient(member.householdId, settings.recipientId))) return result;
    if (settings.sentAt && Date.now() - settings.sentAt.getTime() < WINDOW) {
      return { metrics, delivery: "cooldown" };
    }
    const notice = await CareAlert.findOneAndUpdate({
      ...filter, recipientId: settings.recipientId,
      $or: [{ sentAt: null }, { sentAt: { $lt: new Date(Date.now() - WINDOW) } }],
    }, { $set: { sentAt: new Date(), metrics } });
    if (!notice) return { metrics, delivery: "cooldown" };
    result.delivery = "in-app";
    const user = await User.findById(settings.recipientId).select("pushSubscriptions");
    if (user?.pushSubscriptions?.length) {
      const sent = await sendPush(user, "Family check-in", "A new reading needs review. Open Health for details.",
        { url: "/health", tag: "family-check-in" });
      if (sent) result.delivery = "push-accepted";
    }
  } catch {
    logger.warn({ route: "live-alert" }, "Could not complete caregiver notification");
    if (result.delivery === "none") result.delivery = "failed";
  }
  return result;
}
