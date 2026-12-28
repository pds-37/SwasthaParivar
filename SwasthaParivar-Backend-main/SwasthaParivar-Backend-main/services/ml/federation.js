import mongoose from "mongoose";
import { z } from "zod";

const MODEL = "pulse-next-day-v1";
const QUORUM = 3;
const updateSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, required: true },
  weights: [Number], samples: Number,
}, { _id: false });

export const Round = mongoose.models.PulseRound || mongoose.model("PulseRound", new mongoose.Schema({
  _id: String,
  round: { type: Number, default: 0 },
  revision: { type: Number, default: 0 },
  weights: { type: [Number], default: [0, 0] },
  pending: [updateSchema],
}));

const weight = z.number().min(-2).max(2);
export const updateBody = z.object({
  consent: z.literal(true),
  round: z.number().int().nonnegative(),
  samples: z.number().int().min(4).max(90),
  weights: z.tuple([weight, weight]),
}).strict();

export function fedAvg(updates) {
  const total = updates.reduce((sum, row) => sum + row.samples, 0);
  return [0, 1].map((i) => updates.reduce((sum, row) => sum + row.weights[i] * row.samples, 0) / total);
}

export function publicRound(doc, userId) {
  return {
    round: doc.round, weights: doc.weights, quorum: QUORUM, participants: doc.pending.length,
    contributed: doc.pending.some((row) => String(row.userId) === String(userId)),
  };
}

export function advance(doc, userId, update) {
  if (doc.round !== update.round || publicRound(doc, userId).contributed) return null;
  const pending = [...doc.pending, { userId, weights: update.weights, samples: update.samples }];
  if (pending.length < QUORUM) return { pending };
  // Commit and discard the individual updates in the same database write.
  return { round: doc.round + 1, weights: fedAvg(pending), pending: [] };
}

export function readRound() {
  return Round.findByIdAndUpdate(MODEL, { $setOnInsert: { round: 0 } },
    { upsert: true, new: true, setDefaultsOnInsert: true }).lean();
}

export async function submitUpdate(userId, update) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const doc = await readRound();
    const next = advance(doc, userId, update);
    if (!next) return null;
    const saved = await Round.findOneAndUpdate(
      { _id: MODEL, revision: doc.revision },
      { $set: next, $inc: { revision: 1 } }, { new: true }
    ).lean();
    if (saved) return publicRound(saved, userId);
  }
  return null;
}

export function withdrawUpdate(userId) {
  return Round.updateOne({ _id: MODEL, "pending.userId": userId },
    { $pull: { pending: { userId } }, $inc: { revision: 1 } });
}
