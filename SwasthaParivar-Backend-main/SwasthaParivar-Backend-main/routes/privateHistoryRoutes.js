import { randomUUID } from "node:crypto";
import bcrypt from "bcryptjs";
import express from "express";
import jwt from "jsonwebtoken";
import { z } from "zod";
import {
  generateAuthenticationOptions, generateRegistrationOptions,
  verifyAuthenticationResponse, verifyRegistrationResponse,
} from "@simplewebauthn/server";
import { COSEALG } from "@simplewebauthn/server/helpers";
import Session from "../models/Session.js";
import appConfig from "../config/AppConfig.js";
import User from "../models/user.js";
import PrivateChatVault from "../models/PrivateChatVault.js";
import aesGcmService from "../services/crypto/AesGcmService.js";
import FlexibleRateLimiter from "../middleware/rateLimiter.js";
import { validate } from "../middleware/validate.js";
import { sendError, sendSuccess } from "../utils/apiResponse.js";
import { aiMemoryBodySchema } from "../validations/aiSchemas.js";

const router = express.Router();
const maxChats = 12;
const unlockMinutes = 5;
const maxAttempts = 5;
const attemptWindowMs = 15 * 60 * 1000;
const pin = z.string().regex(/^\d{8}$/);
const newPin = pin.refine((value) => !/^(\d)\1+$/.test(value) &&
  !"01234567890123456".includes(value) && !"98765432109876543".includes(value),
"Choose a PIN that is neither repeated nor sequential.");
const password = z.string().min(1).max(128);
const chatId = z.uuid();
const grantOptions = { issuer: "swasthaparivar", audience: "private-chat-history" };
const verifyIdentityLimit = new FlexibleRateLimiter({
  keyPrefix: "private-history-identity",
  duration: 15 * 60,
  points: 5,
  keyGenerator: (req) => req.userId,
}).middleware();

const passkeyLimit = new FlexibleRateLimiter({
  keyPrefix: "private-history-passkey",
  duration: 5 * 60,
  points: 10,
  keyGenerator: (req) => req.userId,
}).middleware();

const verifyIdentity = async (req, res, next) => {
  const user = await User.findById(req.userId).select("+password");
  if (!user || !(await bcrypt.compare(req.body.password, user.password))) {
    return sendError(res, { status: 403, message: "Your Swastha Parivar account password could not be verified." });
  }
  return next();
};

const requireUnlock = async (req, res, next) => {
  const token = req.get("X-Private-History-Grant");
  if (!token || token.length > 2048) {
    return sendError(res, { status: 403, message: "Unlock private history to continue." });
  }

  let payload;
  try {
    payload = jwt.verify(token, appConfig.jwtSecret, { ...grantOptions, algorithms: ["HS256"] });
  } catch {
    return sendError(res, { status: 403, message: "Unlock private history to continue." });
  }

  if (payload.type !== "private-history" || payload.sub !== String(req.userId) ||
      payload.sessionId !== String(req.sessionId)) {
    return sendError(res, { status: 403, message: "Unlock private history to continue." });
  }

  const filter = { ownerId: req.userId, revision: payload.revision };
  if (!(await PrivateChatVault.exists(filter))) {
    return sendError(res, { status: 403, message: "Unlock private history to continue." });
  }
  req.privateHistoryFilter = filter;
  req.privateHistoryMethod = payload.method;
  return next();
};

router.get("/status", async (req, res) => {
  const vault = await PrivateChatVault.findOne({ ownerId: req.userId }).select("passkey.id").lean();
  return sendSuccess(res, { data: {
    configured: Boolean(vault),
    passkeyRegistered: Boolean(vault?.passkey?.id),
    passkeyOrigin: getPasskeyOrigin()?.origin || null,
  } });
});

router.post("/pin", validate(z.object({ pin: newPin, password }).strict()), verifyIdentityLimit, verifyIdentity, async (req, res) => {
  const pinHash = await bcrypt.hash(req.body.pin, 12);
  await PrivateChatVault.findOneAndUpdate(
    { ownerId: req.userId },
    {
      $set: { pinHash, revision: randomUUID(), attempts: 0, attemptWindowEndsAt: null },
      $unset: { passkey: "" },
    },
    { upsert: true, setDefaultsOnInsert: true }
  );
  return sendSuccess(res, { data: { configured: true } });
});

router.post("/unlock", validate(z.object({ pin }).strict()), async (req, res) => {
  const now = new Date();
  // Reserve a try atomically so simultaneous requests and service restarts share the same limit.
  const vault = await PrivateChatVault.findOneAndUpdate({
    ownerId: req.userId,
    $or: [
      { attemptWindowEndsAt: null },
      { attemptWindowEndsAt: { $lte: now } },
      { attempts: { $lt: maxAttempts } },
    ],
  }, [{
    $set: {
      attempts: {
        $cond: [{ $gt: ["$attemptWindowEndsAt", now] }, { $add: ["$attempts", 1] }, 1],
      },
      attemptWindowEndsAt: {
        $cond: [
          { $gt: ["$attemptWindowEndsAt", now] },
          "$attemptWindowEndsAt",
          new Date(now.getTime() + attemptWindowMs),
        ],
      },
    },
  }], { new: true, projection: { pinHash: 1, revision: 1, attempts: 1 } }).lean();

  if (!vault) {
    return sendError(res, { status: 429, message: "Set up a PIN or wait 15 minutes before trying again." });
  }
  if (!(await bcrypt.compare(req.body.pin, vault.pinHash))) {
    return sendError(res, { status: 403, message: "That private history PIN is incorrect." });
  }

  const current = await PrivateChatVault.updateOne(
    { _id: vault._id, revision: vault.revision, attempts: vault.attempts },
    { $set: { attempts: 0, attemptWindowEndsAt: null } }
  );
  if (!current.matchedCount) {
    return sendError(res, { status: 409, message: "Another unlock attempt is in progress. Please try again." });
  }

  return sendSuccess(res, { data: issueUnlock(req, vault.revision, "pin") });
});

function issueUnlock(req, revision, method) {
  const grant = jwt.sign({
    type: "private-history", revision, method, sessionId: String(req.sessionId),
  }, appConfig.jwtSecret, {
    ...grantOptions, subject: String(req.userId), expiresIn: unlockMinutes * 60, algorithm: "HS256",
  });
  return { grant, expiresInSeconds: unlockMinutes * 60, method };
}

function getPasskeyOrigin() {
  try {
    const origin = new URL(process.env.PRIVATE_HISTORY_WEBAUTHN_ORIGIN || "");
    const secure = origin.protocol === "https:" || (!appConfig.isProduction && origin.hostname === "localhost");
    return secure && appConfig.matchesAllowedOrigin(origin.origin) ? origin : null;
  } catch {
    return null;
  }
}

function requirePasskeyOrigin(req, res, next) {
  const configured = getPasskeyOrigin();
  if (!configured || configured.origin !== req.get("Origin")) {
    return sendError(res, { status: 403, message: "Passkey unlock is unavailable on this site." });
  }
  req.passkeyOrigin = configured;
  return next();
}

async function savePasskeyChallenge(req, purpose, challenge, revision) {
  await Session.updateOne({ _id: req.sessionId, userId: req.userId }, {
    $set: { privateHistoryChallenge: {
      purpose, challenge, revision, expiresAt: new Date(Date.now() + 120_000),
    } },
  });
}

async function consumePasskeyChallenge(req, purpose) {
  const session = await Session.findOneAndUpdate({
    _id: req.sessionId,
    userId: req.userId,
    "privateHistoryChallenge.purpose": purpose,
    "privateHistoryChallenge.expiresAt": { $gt: new Date() },
  }, { $unset: { privateHistoryChallenge: "" } }, {
    projection: { privateHistoryChallenge: 1 },
    new: false,
  }).lean();
  return session?.privateHistoryChallenge;
}

const passkeyResponse = z.object({
  id: z.string().min(1).max(2048),
  rawId: z.string().min(1).max(2048),
  type: z.literal("public-key"),
  response: z.object({
    clientDataJSON: z.string().max(16384),
    attestationObject: z.string().max(16384).optional(),
    authenticatorData: z.string().max(16384).optional(),
    signature: z.string().max(16384).optional(),
    userHandle: z.string().max(128).optional(),
    publicKey: z.string().max(16384).optional(),
    publicKeyAlgorithm: z.number().int().optional(),
    transports: z.array(z.string().max(100)).max(10).optional(),
  }),
  clientExtensionResults: z.record(z.string(), z.unknown()),
  authenticatorAttachment: z.enum(["platform", "cross-platform"]).optional(),
});

router.post("/passkey/register/options", requirePasskeyOrigin, requireUnlock, async (req, res) => {
  if (req.privateHistoryMethod !== "pin") {
    return sendError(res, { status: 403, message: "Unlock with your PIN before changing the passkey." });
  }
  const vault = await PrivateChatVault.findOne(req.privateHistoryFilter).select("passkey revision").lean();
  if (!vault) return sendError(res, { status: 403, message: "Unlock again to register a passkey." });
  const options = await generateRegistrationOptions({
    rpName: "Swastha Parivar",
    rpID: req.passkeyOrigin.hostname,
    userName: req.user.email,
    userID: Buffer.from(String(req.userId), "hex"),
    attestationType: "none",
    supportedAlgorithmIDs: [COSEALG.ES256, COSEALG.RS256],
    authenticatorSelection: { authenticatorAttachment: "platform", userVerification: "required" },
    excludeCredentials: vault.passkey ? [{ id: vault.passkey.id }] : [],
  });
  await savePasskeyChallenge(req, "register", options.challenge, vault.revision);
  return sendSuccess(res, { data: options });
});

router.post("/passkey/register/finish", requirePasskeyOrigin, requireUnlock, validate(passkeyResponse), async (req, res) => {
  if (req.privateHistoryMethod !== "pin") {
    return sendError(res, { status: 403, message: "Unlock with your PIN before changing the passkey." });
  }
  const challenge = await consumePasskeyChallenge(req, "register");
  if (!challenge || challenge.revision !== req.privateHistoryFilter.revision) {
    return sendError(res, { status: 403, message: "Start passkey setup again." });
  }
  const result = await verifyRegistrationResponse({
    response: req.body,
    expectedChallenge: challenge.challenge,
    expectedOrigin: req.passkeyOrigin.origin,
    expectedRPID: req.passkeyOrigin.hostname,
    requireUserVerification: true,
  }).catch(() => null);
  if (!result?.verified) return sendError(res, { status: 403, message: "Passkey registration failed." });
  const { credential } = result.registrationInfo;
  const updated = await PrivateChatVault.updateOne(req.privateHistoryFilter, { $set: {
    passkey: { id: credential.id, publicKey: Buffer.from(credential.publicKey), counter: credential.counter },
  } });
  if (!updated.matchedCount) return sendError(res, { status: 403, message: "Unlock again to register a passkey." });
  return sendSuccess(res, { data: { registered: true } });
});

router.post("/passkey/unlock/options", requirePasskeyOrigin, passkeyLimit, async (req, res) => {
  const vault = await PrivateChatVault.findOne({ ownerId: req.userId }).select("passkey revision").lean();
  if (!vault?.passkey) return sendError(res, { status: 403, message: "Use your PIN to unlock private history." });
  const options = await generateAuthenticationOptions({
    rpID: req.passkeyOrigin.hostname,
    userVerification: "required",
    allowCredentials: [{ id: vault.passkey.id, transports: ["internal"] }],
  });
  await savePasskeyChallenge(req, "unlock", options.challenge, vault.revision);
  return sendSuccess(res, { data: options });
});

router.post("/passkey/unlock/finish", requirePasskeyOrigin, validate(passkeyResponse), async (req, res) => {
  const challenge = await consumePasskeyChallenge(req, "unlock");
  if (!challenge) return sendError(res, { status: 403, message: "Start passkey unlock again." });
  const filter = { ownerId: req.userId, revision: challenge.revision, "passkey.id": req.body.id };
  const vault = await PrivateChatVault.findOne(filter).select("passkey revision");
  if (!vault) return sendError(res, { status: 403, message: "Use your PIN to unlock private history." });
  const result = await verifyAuthenticationResponse({
    response: req.body,
    credential: {
      id: vault.passkey.id,
      publicKey: new Uint8Array(vault.passkey.publicKey),
      counter: vault.passkey.counter,
    },
    expectedChallenge: challenge.challenge,
    expectedOrigin: req.passkeyOrigin.origin,
    expectedRPID: req.passkeyOrigin.hostname,
    requireUserVerification: true,
  }).catch(() => null);
  if (!result?.verified) return sendError(res, { status: 403, message: "Passkey unlock failed." });
  const updated = await PrivateChatVault.updateOne({ ...filter, "passkey.counter": vault.passkey.counter }, {
    $set: { "passkey.counter": result.authenticationInfo.newCounter },
  });
  if (!updated.matchedCount) return sendError(res, { status: 403, message: "Start passkey unlock again." });
  return sendSuccess(res, { data: issueUnlock(req, vault.revision, "passkey") });
});



router.get("/chats", requireUnlock, async (req, res) => {
  const vault = await PrivateChatVault.findOne(req.privateHistoryFilter)
    .select("chats._id chats.savedAt").lean();
  return sendSuccess(res, { data: { chats: vault?.chats || [] } });
});

const savedMessage = z.object({
  sender: z.enum(["user", "ai"]),
  text: z.string().min(1).max(12000),
  triageSummary: aiMemoryBodySchema.shape.messages.element.shape.triageSummary,
}).strict();
const saveChat = z.object({
  id: chatId,
  messages: z.array(savedMessage).min(1).max(40).refine(
    (messages) => Buffer.byteLength(JSON.stringify(messages)) <= 400_000,
    "This conversation is too long to save as one entry."
  ),
}).strict();

router.post("/chats", requireUnlock, validate(saveChat), async (req, res) => {
  const { id, messages } = req.body;
  const filter = req.privateHistoryFilter;
  const result = await PrivateChatVault.updateOne({
    ...filter,
    "chats._id": { $ne: id },
    $expr: { $lt: [{ $size: "$chats" }, maxChats] },
  }, {
    $push: { chats: {
      _id: id,
      savedAt: new Date(),
      ciphertext: aesGcmService.encrypt(JSON.stringify({ owner: String(req.userId), id, messages })),
    } },
  });
  if (!result.modifiedCount && !(await PrivateChatVault.exists({ ...filter, "chats._id": id }))) {
    return sendError(res, { status: 409, message: "Unlock again or delete an older private chat before saving. Locked history holds up to 12 chats." });
  }
  return sendSuccess(res, { status: 201, data: { id } });
});

const params = z.object({ id: chatId });

router.get("/chats/:id", requireUnlock, validate(params, "params"), async (req, res) => {
  const { id } = req.params;
  const vault = await PrivateChatVault.findOne({ ...req.privateHistoryFilter, "chats._id": id })
    .select({ chats: { $elemMatch: { _id: id } } }).lean();
  const ciphertext = vault?.chats?.[0]?.ciphertext;
  if (!ciphertext) return sendError(res, { status: 404, message: "Private chat unavailable." });

  const saved = JSON.parse(aesGcmService.decrypt(ciphertext));
  if (saved.owner !== String(req.userId) || saved.id !== id) {
    return sendError(res, { status: 500, message: "Private chat could not be verified." });
  }

  return sendSuccess(res, { data: { messages: saved.messages } });
});

router.delete("/chats/:id", requireUnlock, validate(params, "params"), async (req, res) => {
  const filter = { ...req.privateHistoryFilter, "chats._id": req.params.id };
  const result = await PrivateChatVault.updateOne(filter, { $pull: { chats: { _id: req.params.id } } });
  if (!result.modifiedCount) return sendError(res, { status: 404, message: "Private chat unavailable." });
  return sendSuccess(res, { data: { deleted: true } });
});

export default router;
