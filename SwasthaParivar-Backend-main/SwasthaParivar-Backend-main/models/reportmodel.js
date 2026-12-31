import mongoose from "mongoose";
import mongooseEncryptionGcm from "../plugins/mongoose-encryption-gcm.js";

const reportSchema = new mongoose.Schema(
  {
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    householdId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "Household",
      default: null,
      index: true,
    },
    memberId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "FamilyMember",
      required: true,
      index: true,
    },
    reportType: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    notes: {
      type: String,
      default: "",
      maxlength: 500,
    },
    aiSummary: {
      type: String,
      default: "",
      maxlength: 2000,
    },
    labResultsJson: { type: String, default: "", maxlength: 40000 },
    originalName: {
      type: String,
      required: true,
      maxlength: 255,
    },
    storedFileName: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    mimeType: {
      type: String,
      required: true,
    },
    size: {
      type: Number,
      required: true,
    },
    storageProvider: {
      type: String,
      enum: ["s3_r2", "mongodb_buffer"],
      default: "mongodb_buffer",
      index: true,
    },
    storageKey: {
      type: String,
      default: "",
      trim: true,
    },
    checksumSha256: {
      type: String,
      default: "",
    },
    encryptedAtRest: {
      type: Boolean,
      default: true,
    },
    // Retained only for legacy compatibility or fallback when S3/R2 env vars are unconfigured
    fileBuffer: {
      type: Buffer,
      select: false,
    },
  },
  { timestamps: true }
);

reportSchema.plugin(mongooseEncryptionGcm, { fields: ["notes", "aiSummary", "labResultsJson"] });

reportSchema.index({ ownerId: 1, createdAt: -1 });
reportSchema.index({ householdId: 1, createdAt: -1 });

export default mongoose.models.Report || mongoose.model("Report", reportSchema);
