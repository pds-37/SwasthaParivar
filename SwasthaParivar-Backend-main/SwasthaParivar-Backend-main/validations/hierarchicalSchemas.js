import { z } from "zod";
import { objectIdSchema } from "./commonSchemas.js";

const safeGeoString = z.string().trim().min(1).max(80);
const optionalPincode = z.string().trim().regex(/^\d{6}$/, "Pincode must be a 6-digit postal code").optional();

const spatialScopeInputSchema = z.object({
  state: safeGeoString.optional(),
  district: safeGeoString.optional(),
  pincode: optionalPincode,
  ward: z.string().trim().max(100).optional(),
}).optional();

export const healthStateIdParamSchema = z.object({
  id: objectIdSchema,
});

export const healthStateTransitionParamSchema = z.object({
  healthStateId: objectIdSchema,
});

export const capacityIdParamSchema = z.object({
  id: objectIdSchema,
});

export const transformSignalSchema = z.object({
  level: z.enum(["individual", "household", "community", "facility", "district", "state", "national"]).optional().default("household"),
  nodeId: z.string().trim().min(1).max(120).optional(),
  metrics: z.object({
    bloodPressure: z.union([z.string().trim().max(20), z.coerce.number().min(40).max(300)]).optional(),
    bpSystolic: z.coerce.number().min(40).max(300).optional(),
    bpDiastolic: z.coerce.number().min(20).max(200).optional(),
    heartRate: z.coerce.number().min(20).max(260).optional(),
    bloodSugar: z.coerce.number().min(10).max(1200).optional(),
    spO2: z.coerce.number().min(40).max(100).optional(),
    weight: z.coerce.number().min(0.5).max(400).optional(),
  }).passthrough().optional().default({}),
  symptoms: z.array(z.string().trim().min(1).max(60)).max(25).optional().default([]),
  source: z.enum(["household", "asha_worker", "phc_clinic", "pharmacy_demand", "diagnostic_lab"]).optional().default("household"),
  spatialScope: spatialScopeInputSchema,
  metadata: z.object({
    sourceOrigin: z.string().trim().max(60).optional(),
  }).optional(),
});

export const evidenceIngestSchema = z.object({
  sourceType: z.enum(["household", "asha_worker", "phc_clinic", "pharmacy_demand", "diagnostic_lab"]),
  sourceIdentifier: z.string().trim().min(2).max(120),
  spatialScope: spatialScopeInputSchema,
  signalType: z.enum([
    "SYMPTOM_REPORT",
    "VITAL_ANOMALY",
    "DRUG_SALES_SURGE",
    "LAB_CONFIRMATION",
    "FIELD_SURVEY",
  ]).optional().default("SYMPTOM_REPORT"),
  category: z.enum([
    "METABOLIC_CHRONIC",
    "ACUTE_RESPIRATORY_SURGE",
    "WATERBORNE_CLUSTER",
    "CARDIAC_ANOMALY",
    "FEBRILE_ILLNESS",
    "MATERNAL_CHILD_ALERT",
    "GENERAL_STABLE",
  ]).optional().default("FEBRILE_ILLNESS"),
  payload: z.object({
    symptoms: z.array(z.string().trim().min(1).max(60)).max(20).optional().default([]),
    affectedCount: z.coerce.number().int().min(0).max(10000).optional().default(1),
    severityScore: z.coerce.number().min(0).max(1).optional().default(0.5),
    notes: z.string().trim().max(400).optional().default(""),
    metrics: z.record(z.string(), z.unknown()).optional().default({}),
  }).optional().default({}),
  confidenceWeight: z.coerce.number().min(0).max(1).optional().default(0.6),
});

export const interventionFeedbackSchema = z.object({
  observedSeverity: z.coerce.number().min(0).max(1),
  notes: z.string().trim().max(500).optional(),
});

export const convergenceEvaluateSchema = z.object({
  state: safeGeoString.optional(),
  district: safeGeoString.optional(),
  pincode: z.string().trim().regex(/^\d{6}$/, "Pincode must be a 6-digit postal code").optional(),
  windowHours: z.coerce.number().int().min(1).max(720).optional().default(72),
});

export const ashaSurveySchema = z.object({
  state: safeGeoString.optional(),
  district: safeGeoString.optional(),
  pincode: z.string().trim().regex(/^\d{6}$/, "Pincode must be a 6-digit postal code").optional(),
  ward: z.string().trim().max(100).optional(),
  symptoms: z.array(z.string().trim().min(1).max(60)).max(20).optional().default([]),
  householdCount: z.coerce.number().int().min(1).max(500).optional().default(1),
  positiveScreenCount: z.coerce.number().int().min(0).max(500).optional().default(0),
  notes: z.string().trim().max(500).optional().default(""),
});

export const createFacilitySchema = z.object({
  facilityId: z.string().trim().min(2).max(60),
  name: z.string().trim().min(2).max(160),
  tier: z.enum(["SubCenter", "PHC", "CHC", "DistrictHospital", "StateMedicalCollege"]).default("PHC"),
  state: safeGeoString.optional().default("Uttar Pradesh"),
  district: safeGeoString,
  pincode: z.string().trim().regex(/^\d{6}$/, "Pincode must be a 6-digit postal code"),
  contactPhone: z.string().trim().max(30).optional().default(""),
  operationalStatus: z.enum(["active", "overflow", "restricted", "emergency_surge"]).optional().default("active"),
});

export const updateCapacitySchema = z.object({
  totalBeds: z.coerce.number().int().min(0).max(10000).optional(),
  availableBeds: z.coerce.number().int().min(0).max(10000).optional(),
  icuBedsTotal: z.coerce.number().int().min(0).max(5000).optional(),
  icuBedsAvailable: z.coerce.number().int().min(0).max(5000).optional(),
  doctorsOnDuty: z.coerce.number().int().min(0).max(2000).optional(),
  nursesOnDuty: z.coerce.number().int().min(0).max(5000).optional(),
  ambulancesAvailable: z.coerce.number().int().min(0).max(500).optional(),
  diagnosticCapacityPerDay: z.coerce.number().int().min(0).max(50000).optional(),
  criticalMedicineStockIndex: z.coerce.number().min(0).max(1).optional(),
  currentPatientLoad: z.coerce.number().int().min(0).max(50000).optional(),
}).refine((val) => Object.keys(val).length > 0, "Provide at least one capacity metric to update");

export const dispatchInterventionSchema = z.object({
  healthStateId: objectIdSchema,
});
