import { generateDigest } from "../jobs/weeklyDigest.js";
import { sendSuccess } from "../utils/apiResponse.js";
import express from "express";
import auth from "../middleware/auth.js";
import { unsubscribe, subscriptionStatus, saveSubscription, testNotification } from "../controllers/notificationController.js";
import { validate } from "../middleware/validate.js";
import { notificationSubscriptionSchema } from "../validations/notificationSchemas.js";

const router = express.Router();

router.get("/notifications/weekly", async (req, res) => {
  const summary = await generateDigest(req.user);
  return sendSuccess(res, { data: { summary } });
});

router.post("/notifications/subscribe", auth, validate(notificationSubscriptionSchema), saveSubscription);
router.post("/notifications/unsubscribe", validate(notificationSubscriptionSchema), unsubscribe);
router.post("/notifications/status", validate(notificationSubscriptionSchema), subscriptionStatus);
router.get("/notifications/test", auth, testNotification);

export default router;
