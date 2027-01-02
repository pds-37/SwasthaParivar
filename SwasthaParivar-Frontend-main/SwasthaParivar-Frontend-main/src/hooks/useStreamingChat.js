import { useState } from "react";

import { buildApiUrl, refreshSession } from "../lib/api";

const parseSseChunk = (buffer, onEvent) => {
  let workingBuffer = buffer;
  const parts = workingBuffer.split("\n\n");
  workingBuffer = parts.pop() || "";

  for (const part of parts) {
    const line = part
      .split("\n")
      .find((entry) => entry.startsWith("data: "));

    if (!line) {
      continue;
    }

    try {
      onEvent(JSON.parse(line.slice(6)));
    } catch {
      // Ignore malformed SSE frames.
    }
  }

  return workingBuffer;
};

export function useStreamingChat() {
  const [streamingText, setStreamingText] = useState("");
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamMeta, setStreamMeta] = useState({
    riskLevel: "LOW",
    triageSummary: null,
    intakeQuestions: [],
    followUpPrompt: null,
    suggestedReminder: null,
  });

  const resetStreaming = () => {
    setStreamingText("");
    setStreamMeta({
      riskLevel: "LOW",
      triageSummary: null,
      intakeQuestions: [],
      followUpPrompt: null,
      suggestedReminder: null,
    });
  };

  const sendMessage = async (params) => {
    setIsStreaming(true);
    resetStreaming();
    try {
      return await stream(params);
    } finally {
      setIsStreaming(false);
    }
  };

  const stream = async (params, isRetry = false) => {
    const { message, memberId, collectedData, chatHistory, language, profileContext, privateChat } = params;
    const path = privateChat ? "/ai/private/chat" : "/ai/chat/stream";

    const response = await fetch(buildApiUrl(path), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      ...(privateChat ? { cache: "no-store", redirect: "error" } : {}),
      body: JSON.stringify({ message, memberId, collectedData, chatHistory, language, profileContext }),
    });

    if (response.status === 401 && !isRetry) {
      try {
        await refreshSession();
        return stream(params, true);
      } catch {
        // Refresh failed, propagate the 401
      }
    }

    if (!response.ok || !response.body) {
      let errorMessage = "Could not start the AI stream.";
      let errorData = null;

      try {
        errorData = await response.json();
        errorMessage = errorData?.message || errorData?.error?.message || errorMessage;
      } catch {
        // Ignore JSON parsing errors for non-SSE failures.
      }

      const error = new Error(errorMessage);
      error.status = response.status;
      error.data = errorData;
      throw error;
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let finalResult = {
      reply: "",
      riskLevel: "LOW",
      triageSummary: null,
      intakeQuestions: [],
      followUpPrompt: null,
      suggestedReminder: null,
      fallback: false,
      quotaExceeded: false,
    };

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        buffer = parseSseChunk(buffer, (data) => {
          if (data.token) {
            finalResult.reply += data.token;
            setStreamingText((current) => current + data.token);
          }

          if (
            data.riskLevel ||
            data.triageSummary ||
            data.intakeQuestions ||
            data.followUpPrompt ||
            data.suggestedReminder
          ) {
            setStreamMeta((current) => ({
              riskLevel: data.riskLevel || current.riskLevel,
              triageSummary:
                data.triageSummary === undefined
                  ? current.triageSummary
                  : data.triageSummary,
              intakeQuestions:
                data.intakeQuestions === undefined
                  ? current.intakeQuestions
                  : data.intakeQuestions,
              followUpPrompt:
                data.followUpPrompt === undefined
                  ? current.followUpPrompt
                  : data.followUpPrompt,
              suggestedReminder:
                data.suggestedReminder === undefined
                  ? current.suggestedReminder
                  : data.suggestedReminder,
            }));
          }

          if (data.done) {
            finalResult = {
              ...finalResult,
              ...data,
              reply: data.reply || finalResult.reply,
            };
          }
        });
      }

      if (!finalResult.done) throw new Error("The connection ended before the reply was complete.");
      return finalResult;
    } finally {
      reader.releaseLock();
    }
  };

  return {
    streamingText,
    isStreaming,
    streamMeta,
    sendMessage,
    resetStreaming,
  };
}
