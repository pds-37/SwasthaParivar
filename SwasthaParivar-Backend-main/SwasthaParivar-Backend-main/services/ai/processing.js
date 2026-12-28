import { getApiKeys } from "./geminiService.js";
import { readDocument } from "./localDocument.js";

export const canUseGemini = (user) => user?.aiConsent?.granted === true && getApiKeys().length > 0;

export async function reviewDocument(req, buffer, reviewer, options) {
  if (canUseGemini(req.user)) {
    try {
      const review = await reviewer({
        ...options, userId: req.userId, ipAddress: req.ip, base64Data: buffer.toString("base64"),
      });
      if (review?.summary || review?.isHealthReport === false) return review;
    } catch {
      // The local reader never transmits file contents to another service.
    }
  }
  return readDocument(buffer);
}
