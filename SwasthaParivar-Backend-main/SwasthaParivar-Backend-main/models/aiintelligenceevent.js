import mongoose from "mongoose";

const schema = new mongoose.Schema({
  operation: { type: String, enum: ["records", "trends"], required: true },
  outcome: { type: String, enum: ["success", "unavailable", "rejected"], required: true },
  durationMs: { type: Number, required: true, min: 0 },
  model: { type: String, maxlength: 80, default: undefined },
  createdAt: { type: Date, default: Date.now, expires: 2592000 },
});

export default mongoose.models.AiIntelligenceEvent || mongoose.model("AiIntelligenceEvent", schema);
