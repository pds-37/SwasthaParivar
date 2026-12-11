import mongoose from "mongoose";
import FamilyMember from "../../models/familymembermodel.js";
import Household from "../../models/householdmodel.js";
import householdService from "../household/HouseholdService.js";
import evidenceConvergenceEngine from "../hierarchical/evidenceConvergenceEngine.js";
import { buildPaginationMeta, parsePagination } from "../../utils/pagination.js";
import { logger } from "../../utils/logger.js";

export const HEALTH_METRICS = [
  "bloodPressure",
  "heartRate",
  "bloodSugar",
  "spO2",
  "weight",
  "sleep",
  "steps",
];

export const HEALTH_ENTRY_SOURCES = new Set([
  "manual", "ble_device", "ble_simulated", "health_connect", "healthkit", "fitbit",
]);

const ALLOWED_GENDERS = new Set(["male", "female", "other"]);
const MAX_MEMBER_AVATAR_LENGTH = 700000;
const AVATAR_DATA_URL_PATTERN = /^data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/;
const activeProfileStatusFilter = () => ({ $ne: "archived" });

class FamilyMemberService {
  normalizeText(value, { maxLength = 80 } = {}) {
    const text = String(value || "")
      .trim()
      .replace(/\s+/g, " ");

    if (!text) return "";
    return text.slice(0, maxLength);
  }

  normalizeAge(value) {
    const parsed = Number(value);

    if (!Number.isFinite(parsed)) return null;
    return Math.min(120, Math.max(0, Math.round(parsed)));
  }

  normalizeBoolean(value) {
    return value === true || value === "true" || value === 1 || value === "1";
  }

  isSelfRelation(value) {
    return this.normalizeText(value, { maxLength: 40 }).toLowerCase() === "self";
  }

  async hasReservedSelfProfile(householdId, { excludeMemberId = null } = {}) {
    if (!householdId) {
      return false;
    }

    const query = {
      householdId,
      profileStatus: activeProfileStatusFilter(),
      $or: [{ profileType: "self" }, { relation: /^self$/i }],
    };

    if (excludeMemberId) {
      query._id = { $ne: excludeMemberId };
    }

    const existing = await FamilyMember.findOne(query).select("_id").lean();
    return Boolean(existing);
  }

  normalizeAvatar(value) {
    const avatar = String(value || "").trim();

    if (!avatar) {
      return { value: "" };
    }

    if (avatar.length > MAX_MEMBER_AVATAR_LENGTH) {
      return {
        error: "Profile photo is too large. Please choose a smaller image.",
      };
    }

    if (avatar.startsWith("data:image/")) {
      if (!AVATAR_DATA_URL_PATTERN.test(avatar)) {
        return { error: "Profile photo format is invalid." };
      }

      return { value: avatar };
    }

    try {
      const url = new URL(avatar);

      if (!["http:", "https:"].includes(url.protocol)) {
        return { error: "Profile photo must use a secure web address." };
      }

      return { value: avatar };
    } catch {
      return { error: "Profile photo must come from an upload or a valid web address." };
    }
  }

  normalizeList(value, { maxItems = 8, maxLength = 60 } = {}) {
    const source = Array.isArray(value)
      ? value
      : typeof value === "string"
        ? value.split(",")
        : [];

    const seen = new Set();

    return source.reduce((items, item) => {
      const normalized = this.normalizeText(item, { maxLength });
      const key = normalized.toLowerCase();

      if (!normalized || seen.has(key) || items.length >= maxItems) {
        return items;
      }

      seen.add(key);
      items.push(normalized);
      return items;
    }, []);
  }

  ensureValidMemberId(memberId) {
    return mongoose.Types.ObjectId.isValid(memberId);
  }

  getEmptyHealth() {
    return HEALTH_METRICS.reduce((health, metric) => {
      health[metric] = [];
      return health;
    }, {});
  }

  normalizeMetricSource(source) {
    const normalized = typeof source === "string" ? source.trim().toLowerCase() : "";
    return HEALTH_ENTRY_SOURCES.has(normalized) ? normalized : "manual";
  }

  normalizeHealthEntry(metric, entry) {
    if (!entry || typeof entry !== "object") return null;

    const date = new Date(entry.date);
    if (Number.isNaN(date.getTime())) return null;

    const source = this.normalizeMetricSource(entry.source);
    const externalId = typeof entry.externalId === "string"
      ? entry.externalId.trim().slice(0, 80)
      : "";

    if (metric === "bloodPressure") {
      const value = this.normalizeText(entry.value, { maxLength: 20 });
      if (!value) return null;

      const pairMatch = value.match(/^(\d{2,3})\s*\/\s*(\d{2,3})$/);
      if (pairMatch) {
        const systolic = Number(pairMatch[1]);
        const diastolic = Number(pairMatch[2]);
        if (systolic < 40 || systolic > 300 || diastolic < 20 || diastolic > 200 || systolic <= diastolic) {
          return null;
        }
        return {
          value: `${systolic}/${diastolic}`,
          date: date.toISOString(),
          source,
          ...(externalId ? { externalId } : {}),
        };
      }

      const numericBp = Number(value);
      if (!Number.isFinite(numericBp) || numericBp < 40 || numericBp > 300) {
        return null;
      }

      return {
        value: String(Math.round(numericBp)),
        date: date.toISOString(),
        source,
        ...(externalId ? { externalId } : {}),
      };
    }

    const metricBounds = {
      heartRate: [20, 260],
      bloodSugar: [10, 1200],
      spO2: [40, 100],
      weight: [0.5, 400],
      sleep: [0, 24],
      steps: [0, 200000],
    };

    const [minAllowed, maxAllowed] = metricBounds[metric] || [0, 200000];
    const value = Number(entry.value);
    if (!Number.isFinite(value) || value < minAllowed || value > maxAllowed) {
      return null;
    }

    return {
      value: Number(value.toFixed(2)),
      date: date.toISOString(),
      source,
      ...(externalId ? { externalId } : {}),
    };
  }

  sanitizeHealthPayload(health) {
    if (!health || typeof health !== "object" || Array.isArray(health)) {
      return { error: "Missing health object" };
    }

    const normalized = this.getEmptyHealth();

    for (const metric of HEALTH_METRICS) {
      const sourceEntries = Array.isArray(health[metric]) ? health[metric] : [];
      const timeline = new Map();

      sourceEntries.forEach((entry) => {
        const normalizedEntry = this.normalizeHealthEntry(metric, entry);
        if (!normalizedEntry) return;
        timeline.set(normalizedEntry.externalId || normalizedEntry.date, normalizedEntry);
      });

      const sortedEntries = Array.from(timeline.values()).sort(
        (left, right) => new Date(left.date) - new Date(right.date)
      );

      // Retain the most recent 365 sorted observations instead of truncating the tail
      normalized[metric] = sortedEntries.slice(-365);
    }

    return { data: normalized };
  }

  sanitizeSnapshotPayload(payload) {
    const date = new Date(payload?.date);

    if (Number.isNaN(date.getTime())) {
      return { error: "Valid date is required" };
    }

    const source = this.normalizeMetricSource(payload?.source);
    const snapshot = { date: date.toISOString(), source };
    let hasMetric = false;

    for (const metric of HEALTH_METRICS) {
      const rawValue = payload?.[metric];

      if (rawValue === "" || rawValue === null || rawValue === undefined) {
        continue;
      }

      const normalizedEntry = this.normalizeHealthEntry(metric, {
        value: rawValue,
        date,
        source,
      });

      if (!normalizedEntry) {
        return { error: `Invalid ${metric} value` };
      }

      snapshot[metric] = normalizedEntry.value;
      hasMetric = true;
    }

    if (!hasMetric) {
      return { error: "Provide at least one health metric" };
    }

    return { data: snapshot };
  }

  mergeSnapshotIntoHealth(currentHealth, snapshot) {
    const nextHealth = this.sanitizeHealthPayload(currentHealth).data || this.getEmptyHealth();
    const source = this.normalizeMetricSource(snapshot?.source);

    for (const metric of HEALTH_METRICS) {
      if (snapshot[metric] === undefined) {
        continue;
      }

      nextHealth[metric] = (nextHealth[metric] || []).filter((entry) => entry.date !== snapshot.date);

      nextHealth[metric].push({
        value: snapshot[metric],
        date: snapshot.date,
        source,
      });

      nextHealth[metric].sort((left, right) => new Date(left.date) - new Date(right.date));
    }

    return nextHealth;
  }

  mergeImportedHealthEntries(currentHealth, readings, source) {
    const nextHealth = this.sanitizeHealthPayload(currentHealth).data || this.getEmptyHealth();
    const byMetric = new Map();
    for (const reading of readings) {
      const normalized = this.normalizeHealthEntry(reading.metric, {
        value: reading.value,
        date: reading.date,
        source,
        externalId: reading.externalId,
      });
      if (!normalized) continue;
      if (!byMetric.has(reading.metric)) byMetric.set(reading.metric, []);
      byMetric.get(reading.metric).push(normalized);
    }

    let imported = 0;
    let updated = 0;
    let alreadyPresent = 0;
    for (const [metric, incoming] of byMetric) {
      const entries = nextHealth[metric] || [];
      const indexes = new Map(entries.map((entry, index) => [entry.externalId, index]).filter(([id]) => id));
      for (const entry of incoming) {
        if (indexes.has(entry.externalId)) {
          const index = indexes.get(entry.externalId);
          const existing = entries[index];
          if (existing.value === entry.value && existing.date === entry.date) {
            alreadyPresent += 1;
          } else {
            entries[index] = entry;
            updated += 1;
          }
        } else {
          entries.push(entry);
          indexes.set(entry.externalId, entries.length - 1);
          imported += 1;
        }
      }
      entries.sort((left, right) => new Date(left.date) - new Date(right.date));
      nextHealth[metric] = entries.slice(-365);
    }
    return { health: nextHealth, imported, updated, alreadyPresent };
  }

  buildSnapshotTimeline(member) {
    const health = this.serializeMember(member).health;
    const timeline = new Map();

    for (const metric of HEALTH_METRICS) {
      for (const entry of health[metric] || []) {
        const existing = timeline.get(entry.date) || { date: entry.date, source: "manual" };
        existing[metric] = entry.value;

        const entrySource = this.normalizeMetricSource(entry.source);
        if (["ble_device", "health_connect", "healthkit", "fitbit"].includes(entrySource) ||
          (entrySource === "ble_simulated" && existing.source !== "ble_device")) {
          existing.source = entrySource;
        }

        timeline.set(entry.date, existing);
      }
    }

    return Array.from(timeline.values()).sort(
      (left, right) => new Date(right.date) - new Date(left.date)
    );
  }

  sanitizeMemberPayload(payload, { requireName = false } = {}) {
    const name = this.normalizeText(payload?.name, { maxLength: 80 });
    const relation = this.normalizeText(payload?.relation, { maxLength: 40 });
    const age = this.normalizeAge(payload?.age);
    const gender = String(payload?.gender || "other").toLowerCase();
    const avatar = this.normalizeAvatar(payload?.avatar);

    if (requireName && !name) {
      return { error: "Name required" };
    }

    if (name && name.length < 2) {
      return { error: "Name must be at least 2 characters" };
    }

    if (!ALLOWED_GENDERS.has(gender)) {
      return { error: "Gender must be male, female, or other" };
    }

    if (avatar.error) {
      return { error: avatar.error };
    }

    return {
      data: {
        name,
        age: age ?? 0,
        gender,
        relation,
        avatar: avatar.value,
        conditions: this.normalizeList(payload?.conditions, { maxItems: 10, maxLength: 60 }),
        allergies: this.normalizeList(payload?.allergies, { maxItems: 10, maxLength: 60 }),
        medications: this.normalizeList(payload?.medications, { maxItems: 12, maxLength: 80 }),
        childSensitive: this.normalizeBoolean(payload?.childSensitive),
      },
    };
  }

  serializeMember(member) {
    const plainMember = typeof member?.toObject === "function" ? member.toObject() : { ...member };
    const normalizedHealth = this.sanitizeHealthPayload(plainMember.health || {}).data || this.getEmptyHealth();

    return {
      ...plainMember,
      health: normalizedHealth,
      relation: plainMember.relation || "",
      conditions: Array.isArray(plainMember.conditions) ? plainMember.conditions : [],
      allergies: Array.isArray(plainMember.allergies) ? plainMember.allergies : [],
      medications: Array.isArray(plainMember.medications) ? plainMember.medications : [],
      childSensitive: Boolean(plainMember.childSensitive),
      profileType: plainMember.profileType || "dependent",
      profileStatus: plainMember.profileStatus || "active",
      linkedUserId: plainMember.linkedUserId || null,
      managedByUserId: plainMember.managedByUserId || null,
      householdId: plainMember.householdId || null,
      connectionStatus: plainMember.connectionStatus || "not_connected",
      sharingPreferences: plainMember.sharingPreferences || {
        visibility: "summary",
        allowFamilySummary: true,
        allowCaregiverDetails: false,
      },
    };
  }

  async findOwnedMember(ownerId, memberId) {
    return householdService.findAccessibleMember(ownerId, memberId);
  }

  async list(ownerId, query = {}) {
    const pagination = parsePagination(query);
    let memberFilter;

    try {
      const householdContext = await householdService.ensureUserHouseholdContext(ownerId);

      if (!householdContext) {
        return {
          status: 404,
          error: { code: "HOUSEHOLD_NOT_FOUND", message: "Household not found" },
        };
      }

      memberFilter = {
        householdId: householdContext.household._id,
        profileStatus: activeProfileStatusFilter(),
      };
    } catch {
      memberFilter = {
        user: ownerId,
        profileStatus: activeProfileStatusFilter(),
      };
    }

    const [members, total] = await Promise.all([
      FamilyMember.find(memberFilter)
        .sort({ createdAt: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit),
      FamilyMember.countDocuments(memberFilter),
    ]);

    return {
      status: 200,
      data: members.map((member) => this.serializeMember(member)),
      meta: buildPaginationMeta({ ...pagination, total }),
    };
  }

  async create(ownerId, payload) {
    const sanitized = this.sanitizeMemberPayload(payload, { requireName: true });
    if (sanitized.error) {
      return { status: 400, error: { code: "VALIDATION_ERROR", message: sanitized.error } };
    }

    const householdContext = await householdService.getOptionalUserHouseholdContext(
      ownerId,
      "createMember"
    );
    if (!householdContext) {
      return {
        status: 503,
        error: {
          code: "HOUSEHOLD_UNAVAILABLE",
          message: "Household setup is still syncing. Please try again in a moment.",
        },
      };
    }

    if (
      this.isSelfRelation(sanitized.data.relation) &&
      (await this.hasReservedSelfProfile(householdContext.household._id))
    ) {
      return {
        status: 409,
        error: {
          code: "SELF_RELATION_CONFLICT",
          message: "Self is already reserved for the connected personal profile in this household.",
        },
      };
    }

    const member = await FamilyMember.create({
      user: ownerId,
      householdId: householdContext.household._id,
      managedByUserId: ownerId,
      linkedUserId: null,
      ...sanitized.data,
      health: this.getEmptyHealth(),
      profileType: "dependent",
      profileStatus: "active",
      sharingPreferences: householdService.getDefaultSharingPreferences("dependent"),
      connectionStatus: "not_connected",
    });

    return {
      status: 201,
      data: this.serializeMember(member),
    };
  }

  async get(ownerId, memberId) {
    const result = await this.findOwnedMember(ownerId, memberId);
    if (result.error) {
      return { status: result.status, error: { code: "MEMBER_NOT_FOUND", message: result.error } };
    }

    return {
      status: 200,
      data: this.serializeMember(result.member),
    };
  }

  async updateHealth(ownerId, memberId, payload) {
    const result = await this.findOwnedMember(ownerId, memberId);
    if (result.error) {
      return { status: result.status, error: { code: "MEMBER_NOT_FOUND", message: result.error } };
    }

    const previousTimeline = this.buildSnapshotTimeline(result.member);
    const previousKeySet = new Set(
      previousTimeline.map((row) => JSON.stringify(row))
    );

    const sanitizedHealth = this.sanitizeHealthPayload(payload?.health);
    if (sanitizedHealth.error) {
      return { status: 400, error: { code: "VALIDATION_ERROR", message: sanitizedHealth.error } };
    }

    result.member.health = sanitizedHealth.data;
    result.member.markModified?.("health");
    await result.member.save();

    const latestSnapshots = this.buildSnapshotTimeline(result.member).filter(
      (row) => !previousKeySet.has(JSON.stringify(row))
    );
    if (latestSnapshots.length > 0) {
      try {
        const household = result.member.householdId
          ? await Household.findById(result.member.householdId).select("location").lean()
          : null;
        await evidenceConvergenceEngine.processHouseholdVitalTelemetry({
          member: result.member,
          household,
          snapshot: latestSnapshots[0],
        });
      } catch (error) {
        logger.error(
          { err: error.message, memberId: String(result.member._id) },
          "Hierarchical telemetry emission failed gracefully during updateHealth"
        );
      }
    }

    return {
      status: 200,
      data: this.serializeMember(result.member),
    };
  }

  async updateProfile(ownerId, memberId, payload) {
    const result = await this.findOwnedMember(ownerId, memberId);
    if (result.error) {
      return { status: result.status, error: { code: "MEMBER_NOT_FOUND", message: result.error } };
    }

    const sanitized = this.sanitizeMemberPayload(payload);
    if (sanitized.error) {
      return { status: 400, error: { code: "VALIDATION_ERROR", message: sanitized.error } };
    }

    if (
      sanitized.data.relation !== undefined &&
      this.isSelfRelation(sanitized.data.relation) &&
      (await this.hasReservedSelfProfile(result.member.householdId, { excludeMemberId: result.member._id }))
    ) {
      return {
        status: 409,
        error: {
          code: "SELF_RELATION_CONFLICT",
          message: "Self is already reserved for the connected personal profile in this household.",
        },
      };
    }

    Object.entries(sanitized.data).forEach(([key, value]) => {
      if (value === undefined) {
        return;
      }

      if (Array.isArray(value)) {
        result.member[key] = value;
        return;
      }

      if (typeof value === "string") {
        if (value !== "" || key === "relation" || key === "avatar") {
          result.member[key] = value;
        }
        return;
      }

      result.member[key] = value;
    });

    await result.member.save();

    return {
      status: 200,
      data: this.serializeMember(result.member),
    };
  }

  async delete(ownerId, memberId) {
    if (!this.ensureValidMemberId(memberId)) {
      return { status: 400, error: { code: "INVALID_MEMBER_ID", message: "Invalid member id" } };
    }

    const householdContext = await householdService.getOptionalUserHouseholdContext(
      ownerId,
      "deleteMember"
    );
    const member = await FamilyMember.findOne(
      householdContext
        ? {
            _id: memberId,
            householdId: householdContext.household._id,
            profileStatus: activeProfileStatusFilter(),
          }
        : {
            _id: memberId,
            user: ownerId,
            profileStatus: activeProfileStatusFilter(),
          }
    );

    if (!member) {
      return { status: 404, error: { code: "MEMBER_NOT_FOUND", message: "Member not found" } };
    }

    if (member.profileType === "self" || member.linkedUserId) {
      return {
        status: 409,
        error: {
          code: "LINKED_MEMBER_DELETE_BLOCKED",
          message: "Linked user profiles cannot be deleted from family management",
        },
      };
    }

    member.profileStatus = "archived";
    await member.save();

    return {
      status: 200,
      data: { id: memberId, deleted: true, archived: true },
    };
  }
}

const familyMemberService = new FamilyMemberService();

export default familyMemberService;
