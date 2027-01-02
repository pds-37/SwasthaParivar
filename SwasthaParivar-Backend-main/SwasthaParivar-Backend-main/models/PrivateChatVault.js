import mongoose from "mongoose";

const privateChatSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  savedAt: { type: Date, required: true },
  ciphertext: { type: String, required: true },
});

const privateChatVaultSchema = new mongoose.Schema({
  ownerId: { type: mongoose.Schema.Types.ObjectId, required: true, unique: true },
  pinHash: { type: String, required: true },
  revision: { type: String, required: true },
  attempts: { type: Number, default: 0 },
  attemptWindowEndsAt: { type: Date, default: null },
  chats: { type: [privateChatSchema], default: [] },
  passkey: {
    type: new mongoose.Schema({ id: String, publicKey: Buffer, counter: Number }, { _id: false }),
    default: undefined,
  },
});

export default mongoose.model("PrivateChatVault", privateChatVaultSchema);
