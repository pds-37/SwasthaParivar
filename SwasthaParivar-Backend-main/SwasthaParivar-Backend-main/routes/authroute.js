import { z } from "zod";
import appConfig from "../config/AppConfig.js";
import { getApiKeys } from "../services/ai/geminiService.js";
import express from "express";
import authController from "../controllers/AuthController.js";
import auth from "../middleware/auth.js";
import { authRateLimiter, googleAuthRateLimiter } from "../middleware/rateLimiter.js";
import User from "../models/user.js";
import householdService from "../services/household/HouseholdService.js";
import { validate } from "../middleware/validate.js";
import { loginSchema, signupSchema } from "../validations/authSchemas.js";
const router = express.Router();

router.get("/providers", (req, res) => res.json({ success: true, data: {
  google: appConfig.hasGoogleAuth,
  email: Boolean(process.env.SENDGRID_API_KEY),
  gemini: getApiKeys().length > 0,
  pushKey: process.env.VAPID_PRIVATE_KEY ? process.env.VAPID_PUBLIC_KEY || "" : "",
}}));

router.post("/signup", authRateLimiter.middleware(), validate(signupSchema), (req, res) => authController.signup(req, res));
router.post("/login", authRateLimiter.middleware(), validate(loginSchema), (req, res) => authController.login(req, res));
router.get("/google/start", googleAuthRateLimiter.middleware(), (req, res) => authController.googleStart(req, res));
router.get("/google/callback", googleAuthRateLimiter.middleware(), (req, res) => authController.googleCallback(req, res));
router.post("/refresh", (req, res) => authController.refresh(req, res));
router.post("/logout", (req, res) => authController.logout(req, res));
router.get("/session", auth, (req, res) => authController.session(req, res));
const settingsSchema = z.object({
  onboardingComplete: z.boolean().optional(),
  aiConsent: z.boolean().optional(),
  notifications: z.object({
    familyReminders: z.boolean().optional(),
    medicine: z.boolean().optional(),
    vaccination: z.boolean().optional(),
    reports: z.boolean().optional(),
    trends: z.boolean().optional(),
    weekly: z.boolean().optional(),
    email: z.boolean().optional(),
  }).strict().optional(),
}).strict();

router.patch("/me", auth, validate(settingsSchema), async (req, res) => {
  const { onboardingComplete, aiConsent, notifications } = req.body;
  const updates = {};
  if (onboardingComplete !== undefined) updates.onboardingComplete = onboardingComplete;
  if (aiConsent !== undefined) {
    updates.aiConsent = { granted: aiConsent, version: appConfig.privacyPolicyVersion, timestamp: new Date() };
  }
  for (const [key, enabled] of Object.entries(notifications || {})) {
    updates["preferences.notifications." + key] = enabled;
  }
  const user = await User.findByIdAndUpdate(req.user._id, { $set: updates }, { new: true, runValidators: true });
  const safeUser = householdService.buildSafeUser(user, req.householdContext || {});

  res.status(200).json({
    success: true,
    data: safeUser,
  });
});

export default router;
