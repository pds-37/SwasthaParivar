import { createHash } from "node:crypto";
import mongoose from "mongoose";

const GENESIS_HASH = "0000000000000000000000000000000000000000000000000000000000000000";
const LATEST_HASH_KEY = "audit_log_latest_hash";
const MAX_HASH_CHAIN_RETRIES = 5;

export function createAuditLoggerService({ AuditLogModel, SystemStateModel, loggerInstance }) {
  return {
    /**
     * Logs an action to the tamper-evident AuditLog collection.
     * Uses optimistic CAS sequence serialization on SystemState and immutable non-PII payload digests.
     */
    async logAction({
      action,
      resourceType,
      resourceId,
      actorId,
      ipAddress = "unknown",
      metadata = {},
      strict = false,
    }) {
      try {
        const validResourceId =
          resourceId && mongoose.Types.ObjectId.isValid(String(resourceId))
            ? resourceId
            : null;
        const actorRef = createHash("sha256")
          .update(String(actorId || "anonymous"))
          .digest("hex")
          .slice(0, 16);

        for (let attempt = 1; attempt <= MAX_HASH_CHAIN_RETRIES; attempt += 1) {
          await SystemStateModel.findOneAndUpdate(
            { key: LATEST_HASH_KEY },
            { $setOnInsert: { value: GENESIS_HASH } },
            { new: false, upsert: true }
          );

          const headState = await SystemStateModel.findOne({ key: LATEST_HASH_KEY }).lean();
          const previousHash = headState?.value || GENESIS_HASH;

          // Keep hashed payload free of PII that anonymizeUserLogs() later wipes
          const payload = {
            action,
            resourceType,
            resourceId: String(validResourceId || "null"),
            actorRef,
            metadata: JSON.stringify(metadata),
          };

          const dataToHash = previousHash + JSON.stringify(payload);
          const currentHash = createHash("sha256").update(dataToHash).digest("hex");

          const casUpdated = await SystemStateModel.findOneAndUpdate(
            { key: LATEST_HASH_KEY, value: previousHash },
            { $set: { value: currentHash } },
            { new: true }
          );

          if (!casUpdated) {
            continue;
          }

          await AuditLogModel.create({
            action,
            resourceType,
            resourceId: validResourceId,
            actorId,
            ipAddress,
            metadata: {
              ...metadata,
              actorRef,
            },
            previousHash,
            hash: currentHash,
          });
          return true;
        }

        throw new Error("Audit hash chain contention exceeded max CAS retries");
      } catch (error) {
        loggerInstance.error({
          msg: "Failed to write audit log",
          error: error.message,
          action,
          actorId: String(actorId || ""),
        });
        if (strict) {
          throw error;
        }
        return false;
      }
    },

    /**
     * Cryptographically anonymizes all audit logs for a given user.
     * Preserves immutable chain payload (actorRef + previousHash + hash) while wiping identifying fields.
     */
    async anonymizeUserLogs(userId) {
      await AuditLogModel.updateMany(
        { actorId: userId },
        {
          $set: {
            anonymized: true,
            ipAddress: "redacted",
            actorId: "000000000000000000000000",
            "metadata.anonymizedAt": new Date().toISOString(),
          },
        }
      );
    },
  };
}
