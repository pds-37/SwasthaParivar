import { IANAZone } from "luxon";
import { z } from "zod";
import { objectIdSchema, paginationSchema } from "./commonSchemas.js";

const frequencySchema = z.enum(["once", "daily", "weekly", "monthly", "yearly"]);
const categorySchema = z.enum([
  "medicine",
  "vaccination",
  "checkup",
  "custom",
  "followup",
  "adverse_check",
  "doctor_handoff",
]);

export const reminderParamsSchema = z.object({
  id: objectIdSchema,
});

export const reminderListQuerySchema = paginationSchema;

const agendaTimeZoneSchema = z.string().max(80).refine(zone => IANAZone.isValidZone(zone), "Invalid time zone");
export const careAgendaQuerySchema = z.object({
  timeZone: agendaTimeZoneSchema.default("UTC"),
  memberId: objectIdSchema.optional(),
}).strict();

export const careOccurrenceStatusSchema = z.object({
  scheduledAt: z.string().datetime(),
  completed: z.boolean(),
  revision: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER - 1),
  timeZone: agendaTimeZoneSchema.default("UTC"),
}).strict();

const reminderFields = z.object({
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().max(500),
  category: categorySchema,
  memberId: objectIdSchema.optional().nullable(),
  frequency: frequencySchema,
  options: z
    .object({
      weekday: z.coerce.number().int().min(0).max(6).optional(),
      dayOfMonth: z.coerce.number().int().min(1).max(31).optional(),
      timeZone: z.string().refine(zone => IANAZone.isValidZone(zone), "Invalid time zone").optional(),
      time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Time must be HH:MM").optional(),
    }),
  nextRunAt: z.string().datetime("Invalid datetime"),
  meta: z.record(z.string(), z.any()),
});

export const reminderBodySchema = reminderFields.extend({
  description: reminderFields.shape.description.default(""),
  frequency: frequencySchema.default("once"),
  options: reminderFields.shape.options.default({}),
  meta: reminderFields.shape.meta.default({}),
});

export const updateReminderSchema = reminderFields.partial().extend({ active: z.boolean().optional() }).refine(
  (value) => Object.keys(value).length > 0,
  "Provide at least one field to update"
);

