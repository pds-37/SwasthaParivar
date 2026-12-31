import express from "express";
import { z } from "zod";
import auth from "../middleware/auth.js";
import HealthTimelineEvent from "../models/healthtimelineevent.js";
import { getIntelligenceMember } from "../services/ai/intelligenceService.js";
import { getTimeline } from "../services/healthTimelineService.js";
import { sendError, sendSuccess } from "../utils/apiResponse.js";

const router = express.Router();
router.use(auth);
const querySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
const eventSchema = z.object({
  type: z.enum(["medication", "event"]),
  title: z.string().trim().min(1).max(120),
  details: z.string().trim().max(500).default(""),
  date: z.iso.datetime(),
}).strict();
function failure(res, error) {
  return sendError(res, { status: error.status || 503, code: error.code || "TIMELINE_UNAVAILABLE",
    message: error.status ? error.message : "Timeline is unavailable." });
}
router.get("/:memberId", async (req, res) => {
  const query = querySchema.safeParse(req.query);
  if (!query.success) return sendError(res, { status: 400, code: "INVALID_QUERY", message: "Invalid pagination." });
  try { return sendSuccess(res, { data: await getTimeline(req.userId, req.params.memberId, query.data.page, query.data.limit) }); }
  catch (error) { return failure(res, error); }
});
router.post("/:memberId/events", async (req, res) => {
  const body = eventSchema.safeParse(req.body);
  if (!body.success) return sendError(res, { status: 400, code: "INVALID_EVENT", message: "Enter a valid date, type and title." });
  try {
    await getIntelligenceMember(req.userId, req.params.memberId);
    const event = await HealthTimelineEvent.create({ ...body.data, ownerId: req.userId, memberId: req.params.memberId });
    return sendSuccess(res, { status: 201, data: { id: event._id } });
  } catch (error) { return failure(res, error); }
});
router.delete("/:memberId/events/:eventId", async (req, res) => {
  try {
    await getIntelligenceMember(req.userId, req.params.memberId);
    if (!/^[a-f\d]{24}$/i.test(req.params.eventId)) {
      return sendError(res, { status: 400, code: "INVALID_EVENT", message: "Invalid event." });
    }
    const result = await HealthTimelineEvent.deleteOne({ _id: req.params.eventId, ownerId: req.userId, memberId: req.params.memberId });
    if (!result.deletedCount) return sendError(res, { status: 404, code: "EVENT_NOT_FOUND", message: "Event not found." });
    return sendSuccess(res, { data: { deleted: true } });
  } catch (error) { return failure(res, error); }
});
export default router;
