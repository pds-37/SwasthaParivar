import mongoose from "mongoose";

// Only the linked person selects a recipient. A single document also holds
// the latest notice and cooldown. Deleting the subscription clears both.
const schema = new mongoose.Schema({
  memberId: { type: mongoose.Schema.Types.ObjectId, required: true, unique: true },
  ownerId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  householdId: { type: mongoose.Schema.Types.ObjectId, required: true },
  recipientId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
  sentAt: { type: Date, default: null },
  metrics: [String],
}, { timestamps: true });
export default mongoose.models.CareAlert || mongoose.model("CareAlert", schema);
