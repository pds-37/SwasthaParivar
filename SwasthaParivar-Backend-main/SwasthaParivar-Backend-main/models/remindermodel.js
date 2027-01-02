import mongoose from "mongoose";

const careOccurrenceSchema = new mongoose.Schema({
  scheduledAt: { type: Date, required: true },
  memberId: { type: mongoose.Schema.Types.ObjectId, default: null },
  completedAt: { type: Date, default: null },
  changedBy: { type: mongoose.Schema.Types.ObjectId, default: null },
  changedAt: { type: Date, default: null },
  revision: { type: Number, default: 0 },
}, { _id: false });

const reminderSchema = new mongoose.Schema({
  memberId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "FamilyMember",
    required: false,
  },

  ownerId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "User",
    required: true,
  },

  householdId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: "Household",
    default: null,
    index: true,
  },

  title: { type: String, required: true },
  description: { type: String, default: "" },

  category: {
    type: String,
    enum: ["medicine", "vaccination", "checkup", "custom", "followup", "adverse_check", "doctor_handoff"],
    default: "custom",
  },

  frequency: {
    type: String,
    enum: ["once", "daily", "weekly", "monthly", "yearly"],
    default: "once",
  },

  options: {
    weekday: { type: Number },
    dayOfMonth: { type: Number },
    time: { type: String },
    timeZone: { type: String },
  },

  nextRunAt: { type: Date, required: true },

  active: { type: Boolean, default: true },

  // Agenda state stays out of the existing schedule list and edit responses.
  careOccurrences: { type: [careOccurrenceSchema], default: undefined, select: false },
  careOriginalDueAt: { type: Date, default: undefined, select: false },

  meta: { type: mongoose.Schema.Types.Mixed },

  createdAt: { type: Date, default: Date.now },
  lastTriggeredAt: { type: Date },

  deletedAt: { type: Date, default: null },
});

// Index for fast upcoming queries
reminderSchema.index({ ownerId: 1, active: 1, deletedAt: 1, nextRunAt: 1 });
reminderSchema.index({ householdId: 1, active: 1, deletedAt: 1, nextRunAt: 1 });

// ⭐ FIX OverwriteModelError
export default mongoose.models.Reminder ||
  mongoose.model("Reminder", reminderSchema);
