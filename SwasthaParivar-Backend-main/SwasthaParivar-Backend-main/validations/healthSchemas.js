import { z } from "zod";
import { objectIdSchema, paginationSchema } from "./commonSchemas.js";

export const healthParamsSchema = z.object({
  memberId: objectIdSchema,
});

export const healthListQuerySchema = paginationSchema;

export const HEALTH_ENTRY_SOURCES = [
  "manual", "ble_device", "ble_simulated", "health_connect", "healthkit", "fitbit",
];

const importedMetricSchema = z.object({
  metric: z.enum(["heartRate", "spO2", "bloodSugar", "bloodPressure", "weight", "sleep", "steps"]),
  date: z.string().datetime({ offset: true }),
  value: z.union([
    z.string().trim().min(1).max(24),
    z.number().finite().min(0).max(200000),
  ]),
  externalId: z.string().trim().min(1).max(80),
});

export const healthImportSchema = z.object({
  provider: z.enum(["health_connect", "healthkit", "fitbit"]),
  readings: z.array(importedMetricSchema).max(500),
});

export const healthConnectionSchema = z.object({
  provider: z.enum(["health_connect", "healthkit", "fitbit"]),
  status: z.enum(["connected", "revoked", "error"]),
});

const BP_STRING_PATTERN = /^(\d{2,3})\s*\/\s*(\d{2,3})$/;

export const healthRecordSchema = z.object({
  date: z.string().min(1, "Date is required"),
  bloodPressure: z
    .union([
      z.string().trim().refine((val) => {
        const match = val.match(BP_STRING_PATTERN);
        if (!match) return false;
        const sys = Number(match[1]);
        const dia = Number(match[2]);
        return sys >= 40 && sys <= 300 && dia >= 20 && dia <= 200 && sys > dia;
      }, "Blood pressure must be in valid 'systolic/diastolic' mmHg format (e.g. 120/80)"),
      z.coerce.number().min(40).max(300),
    ])
    .optional(),
  heartRate: z.coerce.number().min(20).max(260).optional(),
  bloodSugar: z.coerce.number().min(10).max(1200).optional(),
  spO2: z.coerce.number().min(40).max(100).optional(),
  weight: z.coerce.number().min(0.5).max(400).optional(),
  sleep: z.coerce.number().min(0).max(24).optional(),
  steps: z.coerce.number().min(0).max(200000).optional(),
  source: z.enum(HEALTH_ENTRY_SOURCES).optional().default("manual"),
});

