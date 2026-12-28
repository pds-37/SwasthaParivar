import express from "express";
import { z } from "zod";
import { validate } from "../middleware/validate.js";
import { healthParamsSchema } from "../validations/healthSchemas.js";
import { objectIdSchema } from "../validations/commonSchemas.js";
import { sendError, sendSuccess } from "../utils/apiResponse.js";
import { projectHistory } from "../services/ml/mlInferenceClient.js";
import { publicRound, readRound, submitUpdate, updateBody, withdrawUpdate } from "../services/ml/federation.js";
import householdService from "../services/household/HouseholdService.js";
import memberHealthService from "../services/health/MemberHealthService.js";
import { eligibleRecipient } from "../services/health/liveAlerts.js";
import CareAlert from "../models/careAlert.js";
import { isEnabled } from "../config/featureFlags.js";

const router = express.Router();
const validateId = validate(healthParamsSchema, "params");
const deny = (res) => sendError(res, { status: 403, code: "ACCESS_DENIED", message: "Profile unavailable." });

export function isSelf(member, userId, memberId) {
  return Boolean(member && member.profileType === "self" && member.profileStatus === "active" &&
    String(member._id) === memberId && String(member.linkedUserId) === String(userId));
}

function selfOnly(req, res, next) {
  const member = req.householdContext?.selfMember;
  if (!isSelf(member, req.userId, req.params.memberId)) return deny(res);
  req.profile = member;
  res.set("Cache-Control", "no-store");
  return next();
}

router.get("/alerts/inbox", async (req, res) => {
  const ctx = req.householdContext;
  res.set("Cache-Control", "no-store");
  if (!ctx?.membership?.permissions?.canViewFamilyDetails || ctx.membership.status !== "active") {
    return sendSuccess(res, { data: [] });
  }
  const items = await CareAlert.find({
    householdId: ctx.household._id, recipientId: req.userId,
    sentAt: { $gt: new Date(Date.now() - 86400000) },
  }).select("memberId metrics sentAt").sort({ sentAt: -1 }).limit(20).lean();
  return sendSuccess(res, { data: items });
});

router.get("/:memberId/projection", validateId, async (req, res) => {
  const { member } = await householdService.findAccessibleMember(req.userId, req.params.memberId);
  if (!member) return deny(res);
  res.set("Cache-Control", "no-store");
  return sendSuccess(res, { data: await projectHistory(member) });
});

router.post("/:memberId/pulse", validateId, selfOnly,
  validate(z.object({ heartRate: z.number().int().min(1).max(300) }).strict()),
  async (req, res) => {
    if (!isEnabled("WEARABLE_SYNC", req.user.plan || "free")) return deny(res);
    const result = await memberHealthService.create(req.userId, req.params.memberId,
      { heartRate: req.body.heartRate, date: new Date().toISOString() }, true);
    if (result.error) return sendError(res, { status: result.status, ...result.error });
    return sendSuccess(res, { status: 201, data: result.data });
  });

const subscription = (req) => ({
  memberId: req.profile._id, ownerId: req.userId, householdId: req.profile.householdId,
});

router.get("/:memberId/caregiver", validateId, selfOnly, async (req, res) => {
  const current = await CareAlert.findOne(subscription(req)).lean();
  return sendSuccess(res, { data: { recipientId: current?.recipientId || "" } });
});

router.put("/:memberId/caregiver", validateId, selfOnly,
  validate(z.object({ recipientId: objectIdSchema.nullable() }).strict()), async (req, res) => {
    const { recipientId } = req.body;
    const filter = subscription(req);
    if (!recipientId) {
      await CareAlert.deleteOne(filter);
    } else {
      if (recipientId.toLowerCase() === String(req.userId) ||
          !(await eligibleRecipient(filter.householdId, recipientId))) return deny(res);
      const previous = await CareAlert.findOne(filter).lean();
      if (String(previous?.recipientId) !== recipientId.toLowerCase()) {
        await CareAlert.findOneAndUpdate({ memberId: filter.memberId },
          { $set: { ...filter, recipientId, sentAt: null, metrics: [] } }, { upsert: true });
      }
    }
    return sendSuccess(res, { data: { recipientId: recipientId || "" } });
  });

router.get("/:memberId/federation", validateId, selfOnly, async (req, res) => {
  return sendSuccess(res, { data: publicRound(await readRound(), req.userId) });
});

router.post("/:memberId/federation", validateId, selfOnly, validate(updateBody), async (req, res) => {
  if (!(req.profile.age >= 18) || req.profile.childSensitive) return deny(res);
  const dates = new Set((req.profile.health?.heartRate || [])
    .filter((r) => r.value > 0 && r.value <= 300 && Date.parse(r.date) <= Date.now())
    .map((r) => Math.floor(Date.parse(r.date) / 86400000)));
  const pairs = [...dates].filter((day) => dates.has(day + 1)).length;
  if (req.body.samples > pairs) {
    return sendError(res, { status: 400, code: "INSUFFICIENT_DATA", message: "Insufficient recorded days." });
  }
  const result = await submitUpdate(req.userId, req.body);
  if (!result) return sendError(res, {
    status: 409, code: "ROUND_CHANGED", message: "Round changed or you already contributed. Refresh to continue.",
  });
  return sendSuccess(res, { data: result });
});

router.delete("/:memberId/federation", validateId, selfOnly, async (req, res) => {
  const result = await withdrawUpdate(req.userId);
  if (!result.modifiedCount) return sendError(res, {
    status: 409, code: "ROUND_CHANGED", message: "No pending contribution. Refresh to see the current round.",
  });
  return sendSuccess(res, { data: publicRound(await readRound(), req.userId) });
});

export default router;
