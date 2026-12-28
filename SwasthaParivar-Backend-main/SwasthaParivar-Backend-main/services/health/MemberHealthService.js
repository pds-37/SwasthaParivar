import familyMemberService from "../member/FamilyMemberService.js";
import { checkAndAwardBadges } from "../../utils/badgeChecker.js";
import { buildPaginationMeta, parsePagination } from "../../utils/pagination.js";
import { getPlanLimits } from "../../utils/planState.js";
import { notifyChanges } from "./liveAlerts.js";

class MemberHealthService {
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

  async create(ownerId, memberId, payload, fromDevice = false, canRetry = true) {
    const result = await familyMemberService.findOwnedMember(ownerId, memberId);
    if (result.error) {
      return { status: result.status, error: { code: "MEMBER_NOT_FOUND", message: result.error } };
    }

    if (fromDevice && (String(result.member.linkedUserId) !== String(ownerId) || result.member.profileType !== "self")) {
      return { status: 403, error: { code: "SELF_ONLY", message: "Connect your own profile." } };
    }
    const sanitizedSnapshot = familyMemberService.sanitizeSnapshotPayload(payload);
    if (sanitizedSnapshot.error) {
      return { status: 400, error: { code: "VALIDATION_ERROR", message: sanitizedSnapshot.error } };
    }

    result.member.health = familyMemberService.mergeSnapshotIntoHealth(
      result.member.health,
      sanitizedSnapshot.data,
      fromDevice
    );
    
    result.member.markModified("health");
    // A concurrent manual edit and sensor sync must not replace each other's histories.
    if (result.member.__v != null) result.member.$where = { __v: result.member.__v };
    result.member.increment();
    try {
      await result.member.save();
    } catch (error) {
      if (!["VersionError", "DocumentNotFoundError"].includes(error.name)) throw error;
      if (canRetry) return this.create(ownerId, memberId, payload, fromDevice, false);
      return { status: 409, error: { code: "READING_CONFLICT", message: "Readings changed. Please retry." } };
    }
    const alert = await notifyChanges(result.member, sanitizedSnapshot.data);
    const newBadges = fromDevice ? [] : await checkAndAwardBadges(ownerId);

    return {
      status: 201,
      data: {
        member: familyMemberService.serializeMember(result.member),
        records: familyMemberService.buildSnapshotTimeline(result.member),
        newBadges,
        alert,
      },
    };
  }
}

const memberHealthService = new MemberHealthService();

export default memberHealthService;
