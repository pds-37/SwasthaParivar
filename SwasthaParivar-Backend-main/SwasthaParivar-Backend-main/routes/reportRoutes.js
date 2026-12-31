import express from "express";
import multer from "multer";
import auth from "../middleware/auth.js";
import { reportLink, analyzeReport, downloadReport, listReports, uploadReport, deleteReport } from "../controllers/reportController.js";
import { requireFeature } from "../middleware/planGuard.js";
import { validate } from "../middleware/validate.js";
import {
  reportDownloadQuerySchema,
  reportListQuerySchema,
  reportParamsSchema,
  reportUploadBodySchema,
} from "../validations/reportSchemas.js";
import { MAX_UPLOAD_BYTES } from "../utils/fileUpload.js";
import { extractReportPreview } from "../controllers/reportIntelligenceController.js";
import timelineRoutes from "./timelineRoutes.js";
import { aiRateLimiter } from "../middleware/rateLimiter.js";

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_UPLOAD_BYTES,
  },
});

const router = express.Router();

router.use("/timeline", timelineRoutes);
router.post("/extract", auth, aiRateLimiter.middleware(), upload.single("file"), extractReportPreview);
router.get("/", auth, validate(reportListQuerySchema, "query"), listReports);
router.post("/upload", auth, upload.single("file"), validate(reportUploadBodySchema), uploadReport);
router.post(
  "/:id/analyse",
  auth,
  validate(reportParamsSchema, "params"),
  requireFeature("reportAiAnalysis"),
  analyzeReport
);
router.get("/:id/link", auth, validate(reportParamsSchema, "params"), reportLink);
router.get(
  "/:id/download",
  auth,
  validate(reportParamsSchema, "params"),
  validate(reportDownloadQuerySchema, "query"),
  downloadReport
);
router.delete(
  "/:id",
  auth,
  validate(reportParamsSchema, "params"),
  deleteReport
);

export default router;
