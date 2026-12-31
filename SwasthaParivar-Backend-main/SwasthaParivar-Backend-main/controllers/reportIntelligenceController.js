import { z } from "zod";
import { detectMimeFromBuffer, isSafeFileName } from "../utils/fileUpload.js";
import { getIntelligenceMember } from "../services/ai/intelligenceService.js";
import { extractLabResults } from "../services/ai/labExtractionService.js";
import { sendError, sendSuccess } from "../utils/apiResponse.js";

const bodySchema = z.object({
  memberId: z.string().regex(/^[a-f\d]{24}$/i),
  allowProvider: z.literal("true"),
});
const types = new Set(["application/pdf", "image/jpeg", "image/png", "image/webp"]);

export async function extractReportPreview(req, res) {
  const body = bodySchema.safeParse(req.body);
  if (!body.success || !req.file || !isSafeFileName(req.file.originalname)) {
    return sendError(res, { status: 400, code: "INVALID_INPUT", message: "Choose a profile, file and provider consent." });
  }
  if (!req.user.aiConsent?.granted) {
    return sendError(res, { status: 403, code: "AI_CONSENT_REQUIRED", message: "Enable AI processing consent in settings first." });
  }
  try {
    await getIntelligenceMember(req.userId, body.data.memberId);
    const detected = await detectMimeFromBuffer(req.file.buffer);
    if (!detected || detected.mimeType !== req.file.mimetype || !types.has(detected.mimeType)) {
      return sendError(res, { status: 400, code: "INVALID_FILE_TYPE", message: "Use a PDF, JPEG, PNG or WebP report." });
    }
    const results = await extractLabResults(req.file.buffer, detected.mimeType);
    return sendSuccess(res, { data: { results } });
  } catch (error) {
    return sendError(res, { status: error.status || 503, code: error.code || "EXTRACTION_UNAVAILABLE",
      message: error.status ? error.message : "Could not extract results. You can still upload the original report." });
  }
}
