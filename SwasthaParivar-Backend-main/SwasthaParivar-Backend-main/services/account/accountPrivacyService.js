import mongoose from "mongoose";
import appConfig from "../../config/AppConfig.js";
import AIInsight from "../../models/aiinsightmodel.js";
import AIMemory from "../../models/aimemorymodel.js";
import AIChatLog from "../../models/aichatlog.js";
import Consent from "../../models/Consent.js";
import DoctorPacket from "../../models/doctorpacket.js";
import FamilyMember from "../../models/familymembermodel.js";
import HealthRecord from "../../models/healthrecord.js";
import HouseholdInvite from "../../models/householdinvitemodel.js";
import HouseholdMembership from "../../models/householdmembershipmodel.js";
import Household from "../../models/householdmodel.js";
import MLPredictionAudit from "../../models/mlpredictionaudit.js";
import PromptLog from "../../models/PromptLog.js";
import Reminder from "../../models/remindermodel.js";
import Report from "../../models/reportmodel.js";
import HealthTimelineEvent from "../../models/healthtimelineevent.js";
import aesGcmService from "../crypto/AesGcmService.js";
import SecurityEvent from "../../models/SecurityEvent.js";
import Session from "../../models/Session.js";
import SymptomEpisode from "../../models/symptomepisode.js";
import ThreatScore from "../../models/ThreatScore.js";
import User from "../../models/user.js";
import familyMemberService from "../member/FamilyMemberService.js";
import reportStorageService from "../storage/reportStorageService.js";
import { auditLoggerService } from "../diContainer.js";
import { logger } from "../../utils/logger.js";

export function buildAuthorizedMemberScopeQuery(userId) {
  return {
    $or: [{ user: userId }, { linkedUserId: userId }, { managedByUserId: userId }],
    profileStatus: { $ne: "archived" },
  };
}

export function isMemberExportableByUser(member, userId) {
  if (!member) return false;
  const uid = String(userId || "");
  const isCreatorOrLinked =
    String(member.user || "") === uid || String(member.linkedUserId || "") === uid;

  // Never export another connected adult user's personal profile
  if (member.linkedUserId && String(member.linkedUserId) !== uid) {
    return false;
  }

  // Respect explicit "private" visibility unless requester created or is the linked subject
  if (member.sharingPreferences?.visibility === "private" && !isCreatorOrLinked) {
    return false;
  }

  return (
    isCreatorOrLinked ||
    String(member.managedByUserId || "") === uid
  );
}

export function sanitizeUserForExport(user) {
  if (!user) return null;
  const {
    password: _p,
    refreshTokenHash: _rt,
    refreshTokenExpiresAt: _rte,
    pushSubscriptions: _ps,
    googleId: _gid,
    ...safeUser
  } = user;
  return safeUser;
}

export function extractActiveHealthSnapshots(members = []) {
  const snapshots = [];

  for (const member of members) {
    const serializedMember = familyMemberService.serializeMember(member);
    const timeline = familyMemberService.buildSnapshotTimeline(serializedMember);

    for (const row of timeline) {
      snapshots.push({
        memberId: serializedMember._id,
        memberName: serializedMember.name,
        relation: serializedMember.relation || "",
        ...row,
      });
    }
  }

  return snapshots.sort((left, right) => new Date(right.date) - new Date(left.date));
}

export async function exportUserAccountData(userId) {
  const rawUser = await User.findById(userId)
    .select("-password -refreshTokenHash -refreshTokenExpiresAt -pushSubscriptions -googleId")
    .lean();

  if (!rawUser) {
    return null;
  }

  const memberFilter = buildAuthorizedMemberScopeQuery(userId);
  const rawMembers = await FamilyMember.find(memberFilter).lean();
  const members = rawMembers.filter((member) => isMemberExportableByUser(member, userId));
  const memberIds = members.map((member) => member._id);

  const reportScope = memberIds.length
    ? { $or: [{ ownerId: userId }, { memberId: { $in: memberIds } }] }
    : { ownerId: userId };

  const [
    consents,
    legacyHealthRecords,
    reminders,
    reports,
    timelineEvents,
    aiMemories,
    aiInsights,
    aiChatLogs,
    symptomEpisodes,
    doctorPackets,
    memberships,
    invites,
  ] = await Promise.all([
    Consent.find({ userId }).sort({ givenAt: -1 }).lean(),
    HealthRecord.find({ memberId: { $in: memberIds } }).sort({ date: -1 }).lean(),
    Reminder.find({ ownerId: userId, deletedAt: null }).sort({ createdAt: -1 }).lean(),
    Report.find(reportScope).select("-fileBuffer -storageKey").sort({ createdAt: -1 }).lean(),
    HealthTimelineEvent.find({ ownerId: userId }).sort({ date: -1 }).lean(),
    AIMemory.find({ ownerId: userId }).sort({ updatedAt: -1 }).lean(),
    AIInsight.find({ ownerId: userId }).sort({ createdAt: -1 }).lean(),
    AIChatLog.find({ ownerId: userId }).sort({ createdAt: -1 }).lean(),
    SymptomEpisode.find({ ownerId: userId }).sort({ createdAt: -1 }).lean(),
    DoctorPacket.find({ ownerId: userId }).sort({ createdAt: -1 }).lean(),
    HouseholdMembership.find({ userId }).sort({ createdAt: -1 }).lean(),
    HouseholdInvite.find({
      $or: [{ createdByUserId: userId }, { acceptedByUserId: userId }],
    })
      .select("-tokenHash")
      .sort({ createdAt: -1 })
      .lean(),
  ]);

  const serializedMembers = members.map((m) => familyMemberService.serializeMember(m));
  const activeHealthSnapshots = extractActiveHealthSnapshots(serializedMembers);

  return {
    exportedAt: new Date().toISOString(),
    privacyPolicyVersion: appConfig.privacyPolicyVersion,
    user: sanitizeUserForExport(rawUser),
    consents,
    members: serializedMembers,
    activeHealthSnapshots,
    healthRecords: activeHealthSnapshots,
    legacyHealthRecords,
    reminders,
    reports: reports.map(report => ({ ...report, ...(report.labResultsJson ? {
      labResultsJson: aesGcmService.decrypt(report.labResultsJson),
    } : {}) })),
    timelineEvents: timelineEvents.map(event => ({ ...event,
      title: aesGcmService.decrypt(event.title), details: aesGcmService.decrypt(event.details) })),
    aiMemories,
    aiInsights,
    aiChatLogs,
    symptomEpisodes,
    doctorPackets,
    memberships,
    invites,
  };
}

async function promoteNextHouseholdOwner(householdId, deletedUserId) {
  const nextOwnerMembership = await HouseholdMembership.findOne({
    householdId,
    userId: { $ne: deletedUserId },
    status: "active",
  }).sort({ createdAt: 1 });

  if (!nextOwnerMembership) {
    await Promise.all([
      HouseholdInvite.deleteMany({ householdId }),
      Household.deleteOne({ _id: householdId }),
    ]);
    return;
  }

  await Promise.all([
    Household.updateOne({ _id: householdId }, { $set: { createdByUserId: nextOwnerMembership.userId } }),
    HouseholdMembership.updateOne(
      { _id: nextOwnerMembership._id },
      {
        $set: {
          role: "owner",
          permissions: {
            canInvite: true,
            canManageDependents: true,
            canViewFamilyDetails: true,
          },
        },
      }
    ),
  ]);
}

export async function deleteUserAccountData(userId) {
  const personalMemberFilter = {
    $or: [{ user: userId }, { linkedUserId: userId }, { managedByUserId: userId }],
  };
  const members = await FamilyMember.find(personalMemberFilter).select("_id householdId").lean();
  const memberIds = Array.from(
    new Set(
      members
        .map((m) => m._id)
        .filter(Boolean)
        .map(String)
        .filter((id) => mongoose.Types.ObjectId.isValid(id))
    )
  ).map((id) => new mongoose.Types.ObjectId(id));

  const ownedHouseholds = await Household.find({ createdByUserId: userId }).select("_id").lean();
  const userReports = await Report.find({ ownerId: userId }).select("_id storageProvider storageKey").lean();

  const failedObjectKeys = [];
  // Delete external object storage blobs cleanly before deleting Report metadata
  for (const rep of userReports) {
    try {
      await reportStorageService.deleteReportObject(rep);
    } catch (err) {
      failedObjectKeys.push(String(rep._id));
      logger.warn({ reportId: String(rep._id), err: err.message }, "Object delete warning during account erasure");
    }
  }

  try {
    await auditLoggerService.logAction({
      action: "ACCOUNT_DELETE_REQUESTED",
      resourceType: "User",
      resourceId: userId,
      actorId: userId,
      metadata: { reportCount: userReports.length, failedObjectDeletes: failedObjectKeys.length },
    });
  } catch {
    // Non-fatal pre-erasure audit attempt
  }

  await auditLoggerService.anonymizeUserLogs(userId);

  // Occurrences on a reminder created by someone else can outlive the acting account.
  await Reminder.updateMany(
    { ownerId: { $ne: userId }, "careOccurrences.changedBy": userId },
    { $unset: { "careOccurrences.$[occurrence].changedBy": "" } },
    { arrayFilters: [{ "occurrence.changedBy": userId }] }
  );
  if (memberIds.length) {
    await Reminder.updateMany(
      { ownerId: { $ne: userId }, "careOccurrences.memberId": { $in: memberIds } },
      { $pull: { careOccurrences: { memberId: { $in: memberIds } } } }
    );
  }

  // Delete clinical & subsidiary records first so failed partial runs never orphan PHI behind a deleted User/Session
  await Promise.all([
    SecurityEvent.updateMany({ userId }, { $set: { userId: null, ipAddress: "redacted" } }),
    PromptLog.updateMany({ userId }, { $set: { userId: null, ipAddress: "redacted" } }),
    MLPredictionAudit.updateMany({ userId }, { $set: { userId: null, patientId: "redacted" } }),
    HealthRecord.deleteMany({ memberId: { $in: memberIds } }),
    Reminder.deleteMany({ ownerId: userId }),
    Report.deleteMany({ ownerId: userId }),
    HealthTimelineEvent.deleteMany({ ownerId: userId }),
    AIMemory.deleteMany({ ownerId: userId }),
    AIInsight.deleteMany({ ownerId: userId }),
    AIChatLog.deleteMany({ ownerId: userId }),
    SymptomEpisode.deleteMany({ ownerId: userId }),
    DoctorPacket.deleteMany({ ownerId: userId }),
    Consent.deleteMany({ userId }),
    HouseholdInvite.deleteMany({
      $or: [{ createdByUserId: userId }, { acceptedByUserId: userId }],
    }),
    HouseholdMembership.deleteMany({ userId }),
    FamilyMember.deleteMany(personalMemberFilter),
  ]);

  await Promise.all([
    Session.deleteMany({ userId }),
    ThreatScore.deleteOne({ userId }),
    User.deleteOne({ _id: userId }),
  ]);

  await Promise.all(
    ownedHouseholds.map((household) => promoteNextHouseholdOwner(household._id, userId))
  );

  return { deleted: true, failedObjectDeletes: failedObjectKeys.length };
}

export default {
  buildAuthorizedMemberScopeQuery,
  isMemberExportableByUser,
  sanitizeUserForExport,
  extractActiveHealthSnapshots,
  exportUserAccountData,
  deleteUserAccountData,
};
