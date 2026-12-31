import express from "express";
import monitoring from "./monitoring.js";
import healthRecordController from "../controllers/HealthRecordController.js";
import { validate } from "../middleware/validate.js";
import {
  healthListQuerySchema,
  healthParamsSchema,
  healthRecordSchema,
  healthImportSchema,
  healthConnectionSchema,
} from "../validations/healthSchemas.js";

const router = express.Router();
router.use(monitoring);

router.get(
  "/:memberId/connection",
  validate(healthParamsSchema, "params"),
  (req, res) => healthRecordController.getConnection(req, res)
);
router.put(
  "/:memberId/connection",
  validate(healthParamsSchema, "params"),
  validate(healthConnectionSchema),
  (req, res) => healthRecordController.updateConnection(req, res)
);
router.post(
  "/:memberId/import",
  validate(healthParamsSchema, "params"),
  validate(healthImportSchema),
  (req, res) => healthRecordController.import(req, res)
);

router.post(
  "/:memberId",
  validate(healthParamsSchema, "params"),
  validate(healthRecordSchema),
  (req, res) => healthRecordController.create(req, res)
);
router.get(
  "/:memberId",
  validate(healthParamsSchema, "params"),
  validate(healthListQuerySchema, "query"),
  (req, res) => healthRecordController.list(req, res)
);

export default router;
