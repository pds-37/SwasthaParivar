import Household from "../../models/householdmodel.js";
import familyMemberService from "../member/FamilyMemberService.js";
import evidenceConvergenceEngine from "../hierarchical/evidenceConvergenceEngine.js";
import { checkAndAwardBadges } from "../../utils/badgeChecker.js";
import { buildPaginationMeta, parsePagination } from "../../utils/pagination.js";
import { getPlanLimits } from "../../utils/planState.js";
import { logger } from "../../utils/logger.js";
import { createHash } from "node:crypto";
import DeviceConnection from "../../models/deviceconnectionmodel.js";

class MemberHealthService {
  async importReadings(ownerId, memberId, provider, readings) {
    const result = await familyMemberService.findOwnedMember(ownerId, memberId);
    if (result.error) {
      return { status: result.status, error: { code: "MEMBER_NOT_FOUND", message: result.error } };
    }
    if (result.member.profileType !== "self" || String(result.member.linkedUserId) !== String(ownerId)) {
      return { status: 403, error: { code: "SELF_ONLY", message: "Connect your own profile." } };
    }

    const normalized = readings.map((reading) => ({
      ...reading,
      externalId: createHash("sha256")
        .update(`${provider}|${reading.metric}|${reading.externalId}`)
        .digest("hex"),
    }));
    const merged = familyMemberService.mergeImportedHealthEntries(
      result.member.health,
      normalized,
      provider,
    );
    result.member.health = merged.health;
    result.member.markModified("health");
    await result.member.save();

    await DeviceConnection.findOneAndUpdate(
      { memberProfileId: result.member._id, provider },
      {
        $set: {
          householdId: result.member.householdId,
          linkedUserId: ownerId,
          status: "connected",
          lastSyncedAt: new Date(),
        },
      },
      { upsert: true, new: true, runValidators: true },
    );

    return {
      status: 200,
      data: {
        member: familyMemberService.serializeMember(result.member),
        records: familyMemberService.buildSnapshotTimeline(result.member),
        imported: merged.imported,
        updated: merged.updated,
        alreadyPresent: merged.alreadyPresent,
        lastSyncedAt: new Date().toISOString(),
      },
    };
  }

  async getConnection(ownerId, memberId) {
    const result = await familyMemberService.findOwnedMember(ownerId, memberId);
    if (result.error) {
      return { status: result.status, error: { code: "MEMBER_NOT_FOUND", message: result.error } };
    }
    const connection = await DeviceConnection.findOne({
      memberProfileId: result.member._id,
      linkedUserId: ownerId,
      provider: { $in: ["health_connect", "healthkit", "fitbit"] },
    }).select("provider status lastSyncedAt updatedAt").lean();
    return { status: 200, data: connection || null };
  }

  async updateConnection(ownerId, memberId, provider, status) {
    const result = await familyMemberService.findOwnedMember(ownerId, memberId);
    if (result.error) {
      return { status: result.status, error: { code: "MEMBER_NOT_FOUND", message: result.error } };
    }
    if (result.member.profileType !== "self" || String(result.member.linkedUserId) !== String(ownerId)) {
      return { status: 403, error: { code: "SELF_ONLY", message: "Connect your own profile." } };
    }
    const connection = await DeviceConnection.findOneAndUpdate(
      { memberProfileId: result.member._id, provider },
      {
        $set: {
          householdId: result.member.householdId,
          linkedUserId: ownerId,
          status,
          ...(status === "revoked" ? { lastSyncedAt: null } : {}),
        },
      },
      { upsert: true, new: true, runValidators: true },
    ).select("provider status lastSyncedAt updatedAt");
    return { status: 200, data: connection };
  }

  async list(ownerId, memberId, query = {}, user = null) {
    const result = await familyMemberService.findOwnedMember(ownerId, memberId);
    if (result.error) {
      return { status: result.status, error: { code: "MEMBER_NOT_FOUND", message: result.error } };
    }

    const pagination = parsePagination(query);
    const limits = getPlanLimits(user || {});
    let records = familyMemberService.buildSnapshotTimeline(result.member);

    if (Number.isFinite(limits.recordHistoryDays)) {
      const cutoff = new Date(Date.now() - limits.recordHistoryDays * 24 * 60 * 60 * 1000);
      records = records.filter((record) => {
        const date = new Date(record?.date || 0);
        return !Number.isNaN(date.getTime()) && date >= cutoff;
      });
    }

    return {
      status: 200,
      data: records.slice(pagination.skip, pagination.skip + pagination.limit),
      meta: buildPaginationMeta({ ...pagination, total: records.length }),
    };
  }

  async create(ownerId, memberId, payload) {
    const result = await familyMemberService.findOwnedMember(ownerId, memberId);
    if (result.error) {
      return { status: result.status, error: { code: "MEMBER_NOT_FOUND", message: result.error } };
    }

    const sanitizedSnapshot = familyMemberService.sanitizeSnapshotPayload(payload);
    if (sanitizedSnapshot.error) {
      return { status: 400, error: { code: "VALIDATION_ERROR", message: sanitizedSnapshot.error } };
    }

    result.member.health = familyMemberService.mergeSnapshotIntoHealth(
      result.member.health,
      sanitizedSnapshot.data
    );

    result.member.markModified("health");
    await result.member.save();
    const newBadges = await checkAndAwardBadges(ownerId);

    // Fault-isolated hierarchical signal emission (must never corrupt or reject personal vitals save)
    let telemetryResult = { status: "SKIPPED" };
    try {
      const household = result.member.householdId
        ? await Household.findById(result.member.householdId).select("location").lean()
        : null;

      telemetryResult = await evidenceConvergenceEngine.processHouseholdVitalTelemetry({
        member: result.member,
        household,
        snapshot: sanitizedSnapshot.data,
      });
    } catch (error) {
      logger.error(
        { err: error.message, memberId: String(result.member._id) },
        "Hierarchical vital telemetry bridge failed gracefully after record save"
      );
      telemetryResult = { status: "FAILED_ISOLATED" };
    }

    return {
      status: 201,
      data: {
        member: familyMemberService.serializeMember(result.member),
        records: familyMemberService.buildSnapshotTimeline(result.member),
        newBadges,
        telemetryStatus: telemetryResult.status,
      },
    };
  }
}

const memberHealthService = new MemberHealthService();

export default memberHealthService;
