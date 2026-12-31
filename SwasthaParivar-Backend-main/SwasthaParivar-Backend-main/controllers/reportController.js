import Report from "../models/reportmodel.js";
import householdService from "../services/household/HouseholdService.js";
import reportStorageService from "../services/storage/reportStorageService.js";
import { securityEmitter } from "../services/diContainer.js";
import securityConfig from "../config/security.config.js";
import { reviewHealthAttachment } from "../services/ai/reportReviewService.js";
import aiContextService from "../services/ai/aiContextService.js";
import { logger } from "../utils/logger.js";
import {
  MAX_UPLOAD_BYTES,
  buildSignedDownloadToken,
  buildStoredFileName,
  detectMimeFromBuffer,
  isSafeFileName,
  verifySignedDownloadToken,
} from "../utils/fileUpload.js";
import { sendError, sendSuccess } from "../utils/apiResponse.js";
import { buildPaginationMeta, parsePagination } from "../utils/pagination.js";
import { labResultsSchema } from "../services/ai/labExtractionService.js";
import { reviewDocument } from "../services/ai/processing.js";
import { sendPush } from "./notificationController.js";

const buildSignedUrl = (req, reportId, expiresAt) => {
  const token = buildSignedDownloadToken(reportId, expiresAt);
  return `${req.protocol}://${req.get("host")}/api/reports/${reportId}/download?expiresAt=${encodeURIComponent(expiresAt)}&token=${token}`;
};

const serializeReport = (req, report) => {
  const plain = typeof report.toObject === "function" ? report.toObject() : report;
  const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();

  return {
    id: plain._id,
    memberId: plain.memberId,
    reportType: plain.reportType,
    notes: plain.notes,
    aiSummary: plain.aiSummary || "",
    labResults: readLabResults(plain.labResultsJson),
    originalName: plain.originalName,
    storedFileName: plain.storedFileName,
    mimeType: plain.mimeType,
    size: plain.size,
    storageProvider: plain.storageProvider || "mongodb_buffer",
    encryptedAtRest: plain.encryptedAtRest ?? true,
    createdAt: plain.createdAt,
    updatedAt: plain.updatedAt,
    signedUrl: buildSignedUrl(req, plain._id, expiresAt),
    signedUrlExpiresAt: expiresAt,
  };
};

function readLabResults(raw) {
  try { return labResultsSchema.parse(JSON.parse(raw || "[]")); }
  catch { return []; }
}

const buildReportScope = (householdId, ownerId) =>
  householdId
    ? {
        $or: [
          { householdId },
          { ownerId, householdId: null },
        ],
      }
    : { ownerId };

export const listReports = async (req, res) => {
  try {
    const pagination = parsePagination(req.query);
    const householdContext = await householdService.getOptionalUserHouseholdContext(
      req.userId,
      "listReports"
    );
    const filter = buildReportScope(householdContext?.household?._id || null, req.userId);

    if (req.query.memberId) {
      filter.memberId = req.query.memberId;
    }

    if (req.query.reportType) {
      filter.reportType = req.query.reportType;
    }

    const [reports, total] = await Promise.all([
      Report.find(filter)
        .select("-fileBuffer")
        .sort({ createdAt: -1 })
        .skip(pagination.skip)
        .limit(pagination.limit),
      Report.countDocuments(filter),
    ]);

    return sendSuccess(res, {
      data: reports.map((report) => serializeReport(req, report)),
      meta: buildPaginationMeta({ ...pagination, total }),
    });
  } catch (error) {
    logger.error({ err: error.message }, "Could not load reports");
    return sendError(res, {
      status: 500,
      code: "REPORT_LIST_FAILED",
      message: "Could not load reports",
    });
  }
};

export const uploadReport = async (req, res) => {
  try {
    let labResults = [];
    if (req.body.labResults) {
      try {
        labResults = labResultsSchema.parse(JSON.parse(req.body.labResults));
        if (labResults.length && req.body.labConfirmed !== "true") throw new Error("Review required");
      } catch {
        return sendError(res, { status: 400, code: "INVALID_LAB_RESULTS", message: "Review and confirm valid lab results before saving." });
      }
    }
    const householdContext = await householdService.getOptionalUserHouseholdContext(
      req.userId,
      "uploadReport"
    );

    if (!req.file) {
      return sendError(res, {
        status: 400,
        code: "FILE_REQUIRED",
        message: "Report file is required",
      });
    }

    if (req.file.size > MAX_UPLOAD_BYTES) {
      return sendError(res, {
        status: 413,
        code: "FILE_TOO_LARGE",
        message: "File size must be 10MB or less",
      });
    }

    if (!isSafeFileName(req.file.originalname)) {
      return sendError(res, {
        status: 400,
        code: "INVALID_FILE_NAME",
        message: "Filename contains invalid characters",
      });
    }

    const result = await detectMimeFromBuffer(req.file.buffer);
    if (!result || result.mimeType !== req.file.mimetype) {
      securityEmitter.emitEvent({
        userId: req.userId,
        ipAddress: req.ip,
        eventType: "MALICIOUS_UPLOAD_ATTEMPT",
        severity: "critical",
        scoreDelta: securityConfig.threatThresholds.malwareUpload,
        metadata: {
          originalName: req.file.originalname,
          claimedMime: req.file.mimetype,
          actualMime: result?.mimeType || "unknown",
        },
      });

      return sendError(res, {
        status: 400,
        code: "INVALID_FILE_TYPE",
        message: "Unsupported or mismatched file type",
      });
    }

    const memberResult = await householdService.findAccessibleMember(req.userId, req.body.memberId);
    if (memberResult.error || !memberResult.member) {
      return sendError(res, {
        status: 404,
        code: "MEMBER_NOT_FOUND",
        message: "Selected family member was not found",
      });
    }

    const storedFileName = buildStoredFileName(result.extension);
    const objectKey = reportStorageService.buildReportObjectKey({
      ownerId: req.userId,
      householdId: householdContext?.household?._id || null,
      storedFileName,
    });

    const storageResult = await reportStorageService.storeReportObject({
      key: objectKey,
      buffer: req.file.buffer,
      contentType: result.mimeType,
    });

    let report;
    try {
      report = await Report.create({
        ownerId: req.userId,
        householdId: householdContext?.household?._id || null,
        memberId: req.body.memberId,
        reportType: req.body.reportType,
        notes: req.body.notes || "",
        aiSummary: "",
        labResultsJson: labResults.length ? JSON.stringify(labResults) : "",
        originalName: req.file.originalname,
        storedFileName,
        mimeType: result.mimeType,
        size: req.file.size,
        storageProvider: storageResult.storageProvider,
        storageKey: storageResult.storageKey,
        checksumSha256: storageResult.checksumSha256,
        encryptedAtRest: storageResult.encryptedAtRest,
        ...(storageResult.fileBuffer ? { fileBuffer: storageResult.fileBuffer } : {}),
      });
    } catch (dbError) {
      await reportStorageService
        .deleteReportObject({
          storageProvider: storageResult.storageProvider,
          storageKey: storageResult.storageKey,
        })
        .catch(() => {});
      throw dbError;
    }

    return sendSuccess(res, {
      status: 201,
      data: serializeReport(req, report),
    });
  } catch (error) {
    logger.error({ err: error.message }, "Could not upload report");
    return sendError(res, {
      status: 500,
      code: "REPORT_UPLOAD_FAILED",
      message: "Could not upload report",
    });
  }
};

export const analyzeReport = async (req, res) => {
  try {
    const householdContext = await householdService.getOptionalUserHouseholdContext(
      req.userId,
      "analyzeReport"
    );
    const report = await Report.findOne({
      _id: req.params.id,
      ...buildReportScope(householdContext?.household?._id || null, req.userId),
    }).select("+fileBuffer");

    if (!report) {
      return sendError(res, {
        status: 404,
        code: "REPORT_NOT_FOUND",
        message: "Report not found",
      });
    }

    if (
      req.query.presigned === "1" &&
      report.storageProvider === "s3_r2" &&
      report.storageKey &&
      reportStorageService.isObjectStorageConfigured()
    ) {
      const presignedUrl = reportStorageService.buildPresignedGetUrl({
        key: report.storageKey,
        expiresInSeconds: 180,
      });
      if (presignedUrl) {
        return res.redirect(302, presignedUrl);
      }
    }

    const fileBuffer = await reportStorageService.readReportBuffer(report);
    if (!fileBuffer) {
      return sendError(res, {
        status: 404,
        code: "REPORT_CONTENT_MISSING",
        message: "Report file content is unavailable",
      });
    }

    const memberResult = await householdService.findAccessibleMember(req.userId, report.memberId);
    const memberLabel = memberResult?.member?.name || "Family member";
    const healthContext = await aiContextService.getMemberHealthContext(req.userId, report.memberId);

    let review;
    try {
      review = await reviewDocument(req, fileBuffer, reviewHealthAttachment, {
        mimeType: report.mimeType, fileName: report.originalName, memberLabel, healthContext,
      });
    } catch {
      return sendError(res, { status: 422, code: "TEXT_UNAVAILABLE",
        message: "Could not extract readable text. Try a clearer image or an unlocked PDF." });
    }

    if (review.isHealthReport === false) {
      return sendError(res, {
        status: 422,
        code: "INVALID_HEALTH_REPORT",
        message: "Please upload a genuine health report",
        details: review.reason,
      });
    }

    report.aiSummary = (review.summary || "").slice(0, 2000);
    await report.save();
    if (req.user.preferences?.notifications?.reports && req.user.pushSubscriptions?.length) {
      sendPush(req.user, "Report ready", "Open Reports to see your document.", { url: "/reports" }).catch(() => {});
    }

    return sendSuccess(res, {
      data: serializeReport(req, report),
    });
  } catch (error) {
    logger.error({ err: error.message }, "Could not analyze report");
    return sendError(res, {
      status: 500,
      code: "REPORT_ANALYSIS_FAILED",
      message: "Could not analyze report",
    });
  }
};

export const reportLink = async (req, res) => {
  const report = await Report.findOne({
    _id: req.params.id,
    ...buildReportScope(req.householdContext?.household?._id, req.userId),
  });
  if (!report) return sendError(res, { status: 404, code: "REPORT_NOT_FOUND", message: "Report not found" });
  return sendSuccess(res, { data: serializeReport(req, report) });
};

export const downloadReport = async (req, res) => {
  try {
    const householdContext = await householdService.getOptionalUserHouseholdContext(
      req.userId,
      "downloadReport"
    );
    const report = await Report.findOne({
      _id: req.params.id,
      ...buildReportScope(householdContext?.household?._id || null, req.userId),
    }).select("+fileBuffer");

    if (!report) {
      return sendError(res, {
        status: 404,
        code: "REPORT_NOT_FOUND",
        message: "Report not found",
      });
    }

    const expiresAt = new Date(req.query.expiresAt);
    if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() < Date.now()) {
      return sendError(res, {
        status: 401,
        code: "SIGNED_URL_EXPIRED",
        message: "Signed URL has expired",
      });
    }

    const validToken = verifySignedDownloadToken({
      reportId: String(report._id),
      expiresAt: req.query.expiresAt,
      token: req.query.token,
    });

    if (!validToken) {
      return sendError(res, {
        status: 401,
        code: "SIGNED_URL_INVALID",
        message: "Signed URL is invalid",
      });
    }

    if (
      req.query.presigned === "1" &&
      report.storageProvider === "s3_r2" &&
      report.storageKey &&
      reportStorageService.isObjectStorageConfigured()
    ) {
      const presignedUrl = reportStorageService.buildPresignedGetUrl({
        key: report.storageKey,
        expiresInSeconds: 180,
      });
      if (presignedUrl) {
        return res.redirect(302, presignedUrl);
      }
    }

    const fileBuffer = await reportStorageService.readReportBuffer(report);
    if (!fileBuffer) {
      return sendError(res, {
        status: 404,
        code: "REPORT_CONTENT_MISSING",
        message: "Report binary is unavailable",
      });
    }

    res.setHeader("Content-Type", report.mimeType);
    res.setHeader("Content-Length", fileBuffer.length || report.size);
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${encodeURIComponent(report.originalName)}"`
    );

    return res.send(fileBuffer);
  } catch (error) {
    logger.error({ err: error.message }, "Could not download report");
    return sendError(res, {
      status: 500,
      code: "REPORT_DOWNLOAD_FAILED",
      message: "Could not download report",
    });
  }
};

export const deleteReport = async (req, res) => {
  try {
    const householdContext = await householdService.getOptionalUserHouseholdContext(
      req.userId,
      "deleteReport"
    );
    const report = await Report.findOne({
      _id: req.params.id,
      ...buildReportScope(householdContext?.household?._id || null, req.userId),
    });

    if (!report) {
      return sendError(res, {
        status: 404,
        code: "REPORT_NOT_FOUND",
        message: "Report not found",
      });
    }

    await reportStorageService.deleteReportObject(report);
    await Report.deleteOne({ _id: report._id });

    return sendSuccess(res, {
      data: { deleted: true, id: String(report._id) },
    });
  } catch (error) {
    logger.error({ err: error.message }, "Could not delete report");
    return sendError(res, {
      status: 500,
      code: "REPORT_DELETE_FAILED",
      message: "Could not delete report",
    });
  }
};
