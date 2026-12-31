import mongoose from "mongoose";
import encryption from "../plugins/mongoose-encryption-gcm.js";

const schema = new mongoose.Schema({
  ownerId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  memberId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  type: { type: String, enum: ["medication", "event"], required: true },
  date: { type: Date, required: true },
  title: { type: String, required: true },
  details: { type: String, default: "" },
}, { timestamps: true });
schema.plugin(encryption, { fields: ["title", "details"] });
schema.index({ ownerId: 1, memberId: 1, date: -1 });
export default mongoose.models.HealthTimelineEvent || mongoose.model("HealthTimelineEvent", schema);
