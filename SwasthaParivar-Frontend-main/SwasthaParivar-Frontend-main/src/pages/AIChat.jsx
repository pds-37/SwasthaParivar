import { useAuth } from "../components/auth-context";
import { useProviders } from "../hooks/useProviders";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ArrowLeft,
  Download,
  Languages,
  Mic,
  PanelLeftClose,
  PanelLeftOpen,
  Paperclip,
  Plus,
  Send,
  ShieldCheck,
  Sparkles,
  Stethoscope,
  Trash2,
  UserRound,
} from "lucide-react";

import api from "../lib/api";
import AiDisclaimer from "../components/ai/AiDisclaimer";
import ChatEvidence from "../components/ai/ChatEvidence";
import PrivateHistoryDialog from "../components/ai/PrivateHistoryDialog";
import FollowUpChips from "../components/ai/FollowUpChips";
import ProfileAvatar from "../components/common/ProfileAvatar";
import { Button, Select } from "../components/ui";
import EmptyState from "../components/common/EmptyState";
import { useAIChat } from "../hooks/useAIChat";
import { useFeatureFlags } from "../hooks/useFeatureFlags";
import { useStreamingChat } from "../hooks/useStreamingChat";
import { useVoiceInput } from "../hooks/useVoiceInput";
import notify from "../lib/notify";
import { saveReminderDraft } from "../lib/reminderDraft";
import { useFamilyStore } from "../store/family-store";
import { useUIStore } from "../store/ui-store";
import { trackEvent } from "../utils/analytics";
import { exportAiCarePacketPdf } from "../utils/doctorSharePdf";
import "./AIChat.css";

const MEDICATION_KEYWORDS = [
  "paracetamol",
  "acetaminophen",
  "ibuprofen",
  "cetirizine",
  "azithromycin",
  "amoxicillin",
  "omeprazole",
  "pantoprazole",
  "metformin",
  "insulin",
  "iron",
  "vitamin d",
  "calcium",
  "salbutamol",
];

const SYMPTOM_KEYWORDS = [
  "fever",
  "cough",
  "cold",
  "sore throat",
  "headache",
  "body ache",
  "nausea",
  "vomiting",
  "diarrhea",
  "acidity",
  "bloating",
  "fatigue",
  "rash",
  "congestion",
  "dizziness",
  "wheezing",
  "hair loss",
  "hair fall",
  "alopecia",
  "dandruff",
  "scalp",
];

const SUGGESTED_PROMPTS = [
  "What are symptoms of dengue?",
  "Is paracetamol safe for children under 5?",
  "What can help with mild acidity after dinner?",
  "How should I prepare for a blood test tomorrow morning?",
];

const LANGUAGE_OPTIONS = [
  { value: "en", label: "English" },
  { value: "hi", label: "Hindi" },
  { value: "mr", label: "Marathi" },
  { value: "ta", label: "Tamil" },
  { value: "te", label: "Telugu" },
  { value: "bn", label: "Bengali" },
];

const VOICE_LANGUAGE_CODES = {
  en: "en-IN",
  hi: "hi-IN",
  mr: "mr-IN",
  ta: "ta-IN",
  te: "te-IN",
  bn: "bn-IN",
};

const SHOW_AI_WARNING_LEVELS = new Set(["HIGH", "EMERGENCY"]);

const HEALTH_FALLBACK_KEYWORDS = [
  "health",
  "symptom",
  "symptoms",
  "fever",
  "cough",
  "cold",
  "pain",
  "headache",
  "throat",
  "diarrhea",
  "vomiting",
  "nausea",
  "rash",
  "allergy",
  "medicine",
  "medicines",
  "medication",
  "doctor",
  "report",
  "blood",
  "pressure",
  "sugar",
  "sleep",
  "hydration",
  "hair",
  "hair loss",
  "hair fall",
  "alopecia",
  "dandruff",
  "scalp",
  "remedy",
  "remedies",
  "reminder",
];

const CHAT_HISTORY_LIMIT = 15;
const CHAT_HISTORY_TEXT_MAX = 2000;
const MEMORY_THREAD_STORAGE_KEY = "swastha:last_thread_by_context";
const MEMORY_MESSAGE_LIMIT = 40;
const MEMORY_ATTACHMENT_PREVIEW_MAX = 250000;

const fileToBase64Payload = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      const result = String(reader.result || "");
      const [prefix, data] = result.split(",", 2);
      const mimeType = prefix.match(/data:(.*);base64/)?.[1] || file.type || "image/png";

      if (!data) {
        reject(new Error("Could not read attachment"));
        return;
      }

      resolve({
        data,
        mimeType,
        preview: result,
        fileName: file.name,
      });
    };

    reader.onerror = () => reject(new Error("Could not read attachment"));
    reader.readAsDataURL(file);
  });

const serializeHistoryForRequest = (entries = []) =>
  entries.slice(-CHAT_HISTORY_LIMIT).map(({ sender, text, ts }) => ({
    sender: sender === "user" ? "user" : "ai",
    text: String(text || "").trim().slice(0, CHAT_HISTORY_TEXT_MAX),
    ts,
  }));

const readStoredThreadSelections = () => {
  if (typeof window === "undefined") {
    return {};
  }

  try {
    const rawValue = localStorage.getItem(MEMORY_THREAD_STORAGE_KEY);
    const parsedValue = rawValue ? JSON.parse(rawValue) : {};
    return parsedValue && typeof parsedValue === "object" ? parsedValue : {};
  } catch {
    return {};
  }
};

const persistThreadSelections = (value) => {
  if (typeof window === "undefined") {
    return;
  }

  if (!value || !Object.keys(value).length) {
    localStorage.removeItem(MEMORY_THREAD_STORAGE_KEY);
    return;
  }

  localStorage.setItem(MEMORY_THREAD_STORAGE_KEY, JSON.stringify(value));
};

const serializeMessagesForMemory = (entries = []) =>
  entries.slice(-MEMORY_MESSAGE_LIMIT).map((entry) => ({
    sender: entry?.sender === "user" ? "user" : "ai",
    text: String(entry?.text || "").trim().slice(0, 12000),
    ts: Number.isFinite(entry?.ts) ? entry.ts : Date.now(),
    attachment:
      typeof entry?.attachment === "string" && entry.attachment.length <= MEMORY_ATTACHMENT_PREVIEW_MAX
        ? entry.attachment
        : null,
    riskLevel: entry?.riskLevel ? String(entry.riskLevel).trim().slice(0, 32) : null,
    comparison: entry?.comparison || null,
    triageSummary:
      entry?.triageSummary && typeof entry.triageSummary === "object"
        ? {
            evidenceStatus: entry.triageSummary.evidenceStatus || null,
            evidenceProfile: String(entry.triageSummary.evidenceProfile || "").trim().slice(0, 120),
            tier: String(entry.triageSummary.tier || "").trim().slice(0, 32),
            label: String(entry.triageSummary.label || "").trim().slice(0, 120),
            action: String(entry.triageSummary.action || "").trim().slice(0, 240),
            contextSignals: Array.isArray(entry.triageSummary.contextSignals)
              ? entry.triageSummary.contextSignals.map((item) => String(item).slice(0, 160)).slice(0, 6)
              : [],
            profileGaps: Array.isArray(entry.triageSummary.profileGaps)
              ? entry.triageSummary.profileGaps.map((item) => String(item).slice(0, 120)).slice(0, 5)
              : [],
            doctorPacket: Array.isArray(entry.triageSummary.doctorPacket)
              ? entry.triageSummary.doctorPacket.map((item) => String(item).slice(0, 220)).slice(0, 6)
              : [],
            trendFlags: Array.isArray(entry.triageSummary.trendFlags)
              ? entry.triageSummary.trendFlags.map((item) => String(item).slice(0, 220)).slice(0, 6)
              : [],
            sourceReferences: Array.isArray(entry.triageSummary.sourceReferences)
              ? entry.triageSummary.sourceReferences.slice(0, 6).map((ref) => ({
                  title: String(ref?.title || "").trim().slice(0, 160),
                  source: String(ref?.source || "").trim().slice(0, 220),
                  url: String(ref?.url || "").trim().slice(0, 500),
                  summary: String(ref?.summary || "").trim().slice(0, 600),
                }))
              : [],
          }
        : null,
    intakeQuestions: Array.isArray(entry?.intakeQuestions)
      ? entry.intakeQuestions
          .map((question) => {
            const prompt = String(question?.prompt || "").trim().slice(0, 300);

            if (!prompt) {
              return null;
            }

            return {
              id: String(question?.id || prompt).trim().slice(0, 60),
              label: String(question?.label || "Add context").trim().slice(0, 80),
              prompt,
            };
          })
          .filter(Boolean)
          .slice(0, 4)
      : [],
    followUpPrompt: entry?.followUpPrompt ? String(entry.followUpPrompt).trim().slice(0, 400) : null,
    suggestedReminder: entry?.suggestedReminder?.title
      ? {
          title: String(entry.suggestedReminder.title).trim().slice(0, 160),
          type: entry.suggestedReminder.type
            ? String(entry.suggestedReminder.type).trim().slice(0, 60)
            : "",
        }
      : null,
  }));

const findMatches = (text, keywords) => {
  const normalized = String(text || "").toLowerCase();
  return keywords.filter((keyword) => normalized.includes(keyword)).slice(0, 3);
};

const toDisplayLabel = (value = "") =>
  value.replace(/\b\w/g, (character) => character.toUpperCase());

const isLikelyHealthMessage = (text = "") => {
  const normalized = String(text || "").trim().toLowerCase();
  return HEALTH_FALLBACK_KEYWORDS.some((keyword) => normalized.includes(keyword));
};

const buildClientHealthFallbackReply = (message = "", focusLabel = "your family") => {
  const normalized = String(message || "").trim().toLowerCase();

  if (!normalized) {
    return "Please ask a health-related question about symptoms, medicines, reports, or reminders.";
  }

  if (!isLikelyHealthMessage(normalized)) {
    return "I can help with family health topics like symptoms, medicines, reports, remedies, and reminders. Please ask a health-related question and mention who it is about.";
  }

  const response = {
    summary: `Here is a careful health-support answer for ${focusLabel}.`,
    doNow: [
      "Encourage rest, hydration, and light food if the person feels unwell.",
      "Track symptoms for the next 12 to 24 hours and note whether they improve or worsen.",
    ],
    watchOuts: [
      "Do not start new medicines unless you already know they are safe for this person.",
    ],
    doctor: [
      "Seek medical help sooner if symptoms are severe, unusual, or getting worse.",
    ],
  };

  if (/(acidity|acid reflux|heartburn|indigestion|gas|bloating)/i.test(normalized)) {
    response.summary = `This sounds like mild acidity or indigestion for ${focusLabel}.`;
    response.doNow = [
      "Sip water slowly and stay upright after meals.",
      "Keep the next meal light and avoid oily, spicy, or very late-night food.",
      "A short gentle walk can help if the person feels comfortable.",
    ];
    response.watchOuts = [
      "Avoid lying flat right after eating.",
      "Avoid repeated trigger foods if they usually worsen symptoms.",
    ];
    response.doctor = [
      "Get urgent medical care for chest pain, vomiting blood, black stools, trouble swallowing, or severe persistent pain.",
      "Arrange a medical review if this is happening often or disturbing sleep.",
    ];
  } else if (/(fever|temperature|viral)/i.test(normalized)) {
    response.summary = `This sounds like a fever-related concern for ${focusLabel}.`;
    response.doNow = [
      "Encourage fluids, rest, and light food.",
      "Check temperature and note any worsening symptoms.",
      "Use only medicines already known to be safe for that person.",
    ];
    response.watchOuts = [
      "Watch for dehydration, unusual sleepiness, confusion, or reduced urination.",
    ];
    response.doctor = [
      "Get urgent help for breathing trouble, severe weakness, seizures, dehydration, or fever that is very high or persistent.",
    ];
  } else if (/(cough|cold|sore throat|congestion)/i.test(normalized)) {
    response.summary = `This sounds like a mild upper-respiratory issue for ${focusLabel}.`;
    response.doNow = [
      "Encourage fluids, warm drinks, and rest.",
      "Steam inhalation may help some adults if done carefully.",
      "Honey can soothe the throat for adults and children over 1 year old.",
    ];
    response.watchOuts = [
      "Avoid smoke exposure and very cold drinks if they worsen symptoms.",
    ];
    response.doctor = [
      "Get medical help for breathing difficulty, chest pain, blue lips, wheezing, or symptoms that keep worsening.",
    ];
  } else if (/(medicine|medicines|medication|tablet|dose|dosage)/i.test(normalized)) {
    response.summary = `This looks like a medicine-safety question for ${focusLabel}.`;
    response.doNow = [
      "Double-check the medicine name, dose, age, allergies, and current medicines before taking it.",
      "Use the prescription label or pharmacist instructions if available.",
    ];
    response.watchOuts = [
      "Do not guess the dose for children, pregnancy, or older adults.",
      "Avoid combining medicines unless you know they are safe together.",
    ];
    response.doctor = [
      "Contact a pharmacist or doctor if the medicine, dose, or timing is unclear.",
    ];
  } else if (/(hair loss|hair fall|alopecia|dandruff|itchy scalp|thinning hair)/i.test(normalized)) {
    response.summary = `This sounds like a hair or scalp concern for ${focusLabel}.`;
    response.doNow = [
      "Check for recent stress, illness, rapid weight change, poor sleep, or diet changes that may be contributing.",
      "Use gentle hair care, avoid harsh heat or tight hairstyles, and keep the scalp clean.",
      "Support recovery with balanced meals that include enough protein and iron-rich foods.",
    ];
    response.watchOuts = [
      "Avoid starting random supplements or medicated products without understanding the cause.",
      "Watch for patchy bald spots, scalp redness, severe itching, or rapid worsening.",
    ];
    response.doctor = [
      "Arrange a medical review if hair loss is sudden, patchy, persistent, or happening with fatigue, weight change, or hormonal symptoms.",
    ];
  }

  return [
    "Summary:",
    response.summary,
    "",
    "What to do now:",
    ...response.doNow.map((item) => `- ${item}`),
    "",
    "Watch-outs:",
    ...response.watchOuts.map((item) => `- ${item}`),
    "",
    "When to contact a doctor:",
    ...response.doctor.map((item) => `- ${item}`),
  ].join("\n");
};

const truncateThreadTitle = (value = "", maxLength = 42) => {
  const normalized = String(value || "").replace(/\s+/g, " ").trim();
  if (!normalized) return "";
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, maxLength - 3).trimEnd()}...`;
};

const formatConversationTime = (timestamp) => {
  if (!timestamp) return "No activity yet";

  const date = new Date(timestamp);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();

  if (sameDay) {
    return date.toLocaleTimeString("en-IN", {
      hour: "numeric",
      minute: "2-digit",
    });
  }

  const diffDays = Math.floor((now.getTime() - date.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 7) {
    return date.toLocaleDateString("en-IN", { weekday: "short" });
  }

  return date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
  });
};

const TriageSummary = ({ triage, onExport }) => {
  if (!triage?.tier) {
    return null;
  }

  const checkedSignals = Array.isArray(triage.contextSignals) ? triage.contextSignals : [];
  const profileGaps = Array.isArray(triage.profileGaps) ? triage.profileGaps : [];

  return (
    <div className={`ai-chat-triage ai-chat-triage--${String(triage.tier).toLowerCase()}`}>
      <div className="ai-chat-triage__head">
        <span>
          <Stethoscope size={14} />
          Care routing
        </span>
        <strong>{triage.label || "Contextual triage"}</strong>
      </div>
      {triage.action ? <p>{triage.action}</p> : null}
      {checkedSignals.length ? (
        <div className="ai-chat-triage__meta">
          <span>Checked</span>
          <ul>
            {checkedSignals.map((signal) => (
              <li key={signal}>{signal}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {profileGaps.length ? (
        <div className="ai-chat-triage__meta">
          <span>Missing context</span>
          <ul>
            {profileGaps.map((gap) => (
              <li key={gap}>{gap}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {typeof onExport === "function" ? (
        <button type="button" className="ai-chat-triage__export" onClick={onExport}>
          <Download size={14} />
          Doctor packet
        </button>
      ) : null}
    </div>
  );
};

const getConversationTitle = (messages = [], fallbackLabel = "New chat") => {
  const firstUserMessage = messages.find(
    (message) => message?.sender === "user" && String(message?.text || "").trim()
  );

  if (!firstUserMessage) {
    return fallbackLabel;
  }

  return truncateThreadTitle(firstUserMessage.text);
};

const Conversation = () => {
  const navigate = useNavigate();
  const {
    members: userFamily,
    selfMember,
    selectedMember,
    activeView,
    setSelectedMember,
    refreshMembers,
  } = useFamilyStore();
  const { sidebarCollapsed } = useUIStore();
  const contexts = useMemo(
    () =>
      activeView === "self"
        ? (selfMember
            ? [
                {
                  key: selfMember._id || "self",
                  label: selfMember.name || "Self",
                  memberValue: selfMember.name || "Self",
                  memberId: selfMember._id,
                  requestValue: "Self",
                },
              ]
            : [{ key: "self", label: "Self", memberValue: "Self", memberId: null, requestValue: "Self" }])
        : [
            {
              key: "family",
              label: "All family",
              memberValue: "All family",
              memberId: null,
              requestValue: "family",
            },
            ...userFamily.map((member) => ({
              key: member._id || member.name,
              label: member.name,
              memberValue: member.name,
              memberId: member._id,
              requestValue: member.name,
            })),
          ],
    [activeView, selfMember, userFamily]
  );

  const [selectedContext, setSelectedContext] = useState(() =>
    activeView === "self" ? selfMember?._id || "self" : selectedMember?._id || "family"
  );
  const [messages, setMessages] = useState([]);
  const [privateChat, setPrivateChat] = useState(false);
  const [privatePanel, setPrivatePanel] = useState(null);
  const [profileContext, setProfileContext] = useState("auto");
  const [updatingProfile, setUpdatingProfile] = useState(false);
  const [input, setInput] = useState(() => sessionStorage.getItem("remedies_red_flag_query") || "");
  const [loading, setLoading] = useState(false);
  const [mobileHistoryOpen, setMobileHistoryOpen] = useState(false);
  const [desktopRailCollapsed, setDesktopRailCollapsed] = useState(false);
  const [attachmentPreview, setAttachmentPreview] = useState(null);
  const [pendingReminderSuggestion, setPendingReminderSuggestion] = useState(null);
  const [language, setLanguage] = useState("en");
  const listRef = useRef(null);
  const { flags } = useFeatureFlags();
  const { user, updateUser } = useAuth();
  const allowAudioUpload = useProviders().gemini && user.aiConsent?.granted && !privateChat;
  const {
    streamingText,
    isStreaming,
    streamMeta,
    sendMessage: streamMessage,
    resetStreaming,
  } = useStreamingChat();
  const {
    listening,
    processing: voiceProcessing,
    supported: voiceSupported,
    start: startVoiceInput,
    stop: stopVoiceInput,
  } = useVoiceInput({
    onResult: (transcript) => {
      setInput((current) => (current ? `${current} ${transcript}` : transcript));
      trackEvent("voice_input_completed", {
        language,
      });
    },
    onError: (message, details = {}) => {
      notify.error(message);
      trackEvent("voice_input_failed", {
        language,
        source: details.source || "voice-input",
        reason: details.reason || "unknown",
      });
    },
    transcribeAudio: !allowAudioUpload ? null : async ({ audioData, mimeType, language: voiceLanguage }) => {
      const response = await api.post(
        "/ai/voice/transcribe",
        {
          audioData,
          mimeType,
          language: voiceLanguage,
        },
        {
          suppressErrorToast: true,
        }
      );

      return response?.transcript || "";
    },
  });

  const currentContext = contexts.find((item) => item.key === selectedContext) || contexts[0];
  const contextLabel = currentContext?.label || "All family";
  const memberValue = currentContext?.memberValue || "All family";
  const contextThreadKey = currentContext?.memberId || "family";
  const activeMember = useMemo(
    () => userFamily.find((member) => member._id === currentContext?.memberId) || null,
    [currentContext?.memberId, userFamily]
  );
  const contextMember = activeMember || (currentContext?.memberId === selfMember?._id ? selfMember : null);
  const [threadSelections, setThreadSelections] = useState(() => readStoredThreadSelections());
  const [draftContextKey, setDraftContextKey] = useState(null);
  const activeThreadId = threadSelections[contextThreadKey] || null;
  const setStoredActiveThreadId = useCallback(
    (nextThreadId, targetContextKey = contextThreadKey) => {
      setThreadSelections((currentSelections) => {
        const nextSelections = { ...currentSelections };

        if (nextThreadId) {
          nextSelections[targetContextKey] = nextThreadId;
        } else {
          delete nextSelections[targetContextKey];
        }

        persistThreadSelections(nextSelections);
        return nextSelections;
      });
    },
    [contextThreadKey]
  );
  
  const { threads, saveMemory, deleteThread, usingLocalFallback, loading: chatLoading } =
    useAIChat(contextThreadKey, memberValue, !privateChat);
  const profileDisabled = user.disabledAiChatProfiles?.includes(currentContext?.memberId);
  const hasMessages = messages.length > 0;
  const isBusy = loading || isStreaming || voiceProcessing || (!privateChat && chatLoading);
  useEffect(() => {
    setAttachmentPreview(null);
    sessionStorage.removeItem("remedies_red_flag_query");
  }, [contextThreadKey]);

  useEffect(() => {
    if (activeView === "self" && selfMember?._id) {
      setSelectedContext(selfMember._id);
      if (selectedMember?._id !== selfMember._id) setSelectedMember(selfMember);
      return;
    }

    setSelectedContext(selectedMember?._id || "family");
  }, [activeView, selectedMember?._id, selfMember, setSelectedMember]);

  useEffect(() => {
    if (typeof window === "undefined") return;

    if (sidebarCollapsed && window.matchMedia("(min-width: 64rem)").matches) {
      setDesktopRailCollapsed(true);
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    if (contexts.some((context) => context.key === selectedContext)) return;
    setSelectedContext("family");
  }, [contexts, selectedContext]);

  useEffect(() => {
    if (privateChat || chatLoading) return;
    const restore = entries => setMessages(current => {
      const actions = new Map(current.filter(item => item.actions?.length).map(item => [item.ts, item.actions]));
      return entries.map(entry => actions.has(entry.ts) ? { ...entry, actions: actions.get(entry.ts) } : entry);
    });
    if (!threads.length) {
      if (activeThreadId) {
        setStoredActiveThreadId(null);
      }
      setMessages([]);
      return;
    }

    const activeThread = activeThreadId ? threads.find((thread) => thread._id === activeThreadId) : null;

    if (activeThread) {
      restore(activeThread.messages || []);
      return;
    }

    if (draftContextKey === contextThreadKey) {
      setMessages([]);
      return;
    }

    const latestThread = threads[0] || null;
    if (latestThread?._id && latestThread._id !== activeThreadId) {
      setStoredActiveThreadId(latestThread._id);
      return;
    }

    restore(latestThread?.messages || []);
  }, [activeThreadId, chatLoading, contextThreadKey, draftContextKey, privateChat, setStoredActiveThreadId, threads]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [isStreaming, loading, messages, streamingText]);

  const conversationHistory = useMemo(
    () =>
      (threads || [])
        .map((thread) => {
          const lastMessage = thread.messages?.[thread.messages.length - 1];
          const userMessageCount = thread.messages?.filter((message) => message?.sender === "user").length || 0;

          return {
            _id: thread._id,
            title: thread.title || "New chat",
            member: thread.member,
            updatedLabel: formatConversationTime(
              thread.updatedAt ? new Date(thread.updatedAt).getTime() : lastMessage?.ts || 0
            ),
            messageCount: userMessageCount,
            ts: thread.updatedAt ? new Date(thread.updatedAt).getTime() : lastMessage?.ts || 0,
          };
        })
        .sort((a, b) => b.ts - a.ts),
    [threads]
  );

  const persistConversation = async (nextMessages) => {
    if (privateChat) return;
    try {
      const derivedTitle = getConversationTitle(nextMessages, `New ${contextLabel.toLowerCase()} chat`);
      const res = await saveMemory({
        ...(activeThreadId ? { threadId: activeThreadId } : {}),
        contextKey: contextThreadKey,
        member: memberValue,
        title: derivedTitle,
        messages: serializeMessagesForMemory(nextMessages),
      });
      if (res?.threadId) {
        setStoredActiveThreadId(res.threadId);
        setDraftContextKey(null);
      }
    } catch {
      // API call failed
    }
  };

  const handleVoiceToggle = async () => {
    if (!voiceSupported) {
      notify.error("Speech recognition is unavailable here. Type your message or enable configured voice transcription in Settings.");
      return;
    }

    if (listening) {
      await stopVoiceInput();
      return;
    }

    const started = await startVoiceInput(VOICE_LANGUAGE_CODES[language] || "en-IN");
    if (started) {
      trackEvent("voice_input_started", {
        language,
      });
    }
  };

  const startNewChat = () => {
    if (privateChat) return;
    setStoredActiveThreadId(null);
    setDraftContextKey(contextThreadKey);
    setMessages([]);
    setInput("");
    setAttachmentPreview(null);
    setPendingReminderSuggestion(null);
    setMobileHistoryOpen(false);
  };

  const beginPrivateChat = () => {
    if (isBusy || listening) return;
    setMessages([]);
    setInput("");
    resetStreaming();
    setAttachmentPreview(null);
    setPendingReminderSuggestion(null);
    setMobileHistoryOpen(false);
    setProfileContext("off");
    setPrivateChat(true);
  };

  const endPrivateChat = () => {
    setMessages([]);
    setInput("");
    resetStreaming();
    setProfileContext("auto");
    setPrivatePanel(null);
    setPrivateChat(false);
  };

  const changeProfilePreference = async () => {
    setUpdatingProfile(true);
    try {
      updateUser(await api.patch("/auth/me/ai-chat-profile", {
        memberId: currentContext.memberId,
        enabled: Boolean(profileDisabled),
      }, { suppressErrorToast: true }));
    } catch (error) {
      notify.error(error.serverMessage || "Could not update profile personalization.");
    } finally {
      setUpdatingProfile(false);
    }
  };

  const buildAiActions = (text) => {
    if (!activeMember) {
      return [];
    }

    const medications = findMatches(text, MEDICATION_KEYWORDS);
    const symptoms = findMatches(text, SYMPTOM_KEYWORDS);
    const actions = [];

    if (medications[0]) {
      actions.push({
        type: "add-medication",
        label: `Add ${toDisplayLabel(medications[0])} to ${activeMember.name}`,
        value: medications[0],
      });
    }

    if (symptoms.length) {
      actions.push({
        type: "log-symptom",
        label: `Log ${symptoms.map(toDisplayLabel).join(", ")}`,
        value: symptoms,
      });
    }

    if (medications.length || /daily|twice|schedule|remind|follow up|take\b/i.test(text)) {
      actions.push({
        type: "set-reminder",
        label: `Set reminder for ${activeMember.name}`,
        value: medications[0] || "Follow-up care",
      });
    }

    return actions;
  };

  const createAiMessage = (text, options = {}) => ({
    sender: "ai",
    text,
    ts: Date.now(),
    riskLevel: options.riskLevel || "LOW",
    comparison: options.mlAnalysis?.comparison,
    triageSummary: options.triageSummary || null,
    intakeQuestions: Array.isArray(options.intakeQuestions) ? options.intakeQuestions : [],
    followUpPrompt: options.followUpPrompt || null,
    suggestedReminder: options.suggestedReminder || null,
    actions: options.disableActions ? [] : buildAiActions(text),
  });

  const openReminderDraft = ({ title, memberId, memberName, description = "", frequency = "daily", category = "medicine" }) => {
    saveReminderDraft({
      title,
      description,
      category,
      frequency,
      selectedMembers: [memberId],
      memberName,
    });
    navigate("/reminders");
  };

  const createReminderFromSuggestion = (suggestion) => {
    if (!suggestion) {
      return;
    }

    openReminderDraft({
      title: suggestion.title || "Follow-up care",
      memberId: activeMember?._id,
      memberName: activeMember?.name || contextLabel,
      description: `Suggested from AI guidance for ${activeMember?.name || contextLabel}.`,
      frequency: suggestion.type === "medicine" ? "daily" : "once",
      category: ["checkup", "medicine", "vaccination"].includes(suggestion.type) ? suggestion.type : "custom",
    });
  };

  const exportCarePacket = (message, index) => {
    const previousUserMessage = messages
      .slice(0, index)
      .reverse()
      .find((entry) => entry?.sender === "user");

    if (contextMember?._id && message?.triageSummary?.tier) {
      api.post(
        "/ai/doctor-packets",
        {
          memberId: contextMember._id,
          source: "ai_chat",
          triageTier: message.triageSummary.label || message.triageSummary.tier,
          riskLevel: message.riskLevel || "",
          summary: String(message?.text || "").slice(0, 4000),
          userConcern: previousUserMessage?.text || "",
          warningsTriggered: message.triageSummary.contextSignals || [],
          contextChecked: message.triageSummary.contextSignals || [],
          missingContext: message.triageSummary.profileGaps || [],
          doctorNotes: message.triageSummary.doctorPacket || [],
          trendFlags: message.triageSummary.trendFlags || [],
          sourceReferences: message.triageSummary.sourceReferences || [],
        },
        { suppressErrorToast: true }
      ).catch(() => {
        // PDF export should still work if server-side packet storage is unavailable.
      });
    }

    exportAiCarePacketPdf({
      member: contextMember,
      contextLabel,
      userMessage: previousUserMessage?.text || "",
      aiReply: message?.text || "",
      triageSummary: message?.triageSummary || {},
    });

    trackEvent("ai_care_packet_exported", {
      active_view: activeView,
      context: contextLabel,
      tier: message?.triageSummary?.tier || "unknown",
    });
    notify.success("Doctor packet downloaded");
  };

  const handleMessageAction = async (action, message) => {
    if (!activeMember) {
      notify.error("Select a specific family member first");
      return;
    }

    try {
      if (action.type === "add-medication") {
        const nextMedications = Array.from(
          new Set([...(activeMember.medications || []), toDisplayLabel(action.value)])
        );
        await api.patch(`/members/${activeMember._id}/profile`, {
          medications: nextMedications,
        });
        await refreshMembers?.();
        notify.success(`${toDisplayLabel(action.value)} added to ${activeMember.name}`);
        setPendingReminderSuggestion({
          title: toDisplayLabel(action.value),
          memberId: activeMember._id,
          memberName: activeMember.name,
        });
        return;
      }

      if (action.type === "log-symptom") {
        await api.post("/symptoms/episodes", {
          memberId: activeMember._id,
          symptoms: action.value.map((item) => ({
            name: toDisplayLabel(item),
            severity: 2,
          })),
          severity: "mild",
          sourceMessage: message.text,
        });
        notify.success(`Symptom episode logged for ${activeMember.name}`);
        return;
      }

      if (action.type === "set-reminder") {
        openReminderDraft({
          title: toDisplayLabel(action.value),
          memberId: activeMember._id,
          memberName: activeMember.name,
          description: `Suggested from AI guidance for ${activeMember.name}.`,
        });
      }
    } catch (error) {
      notify.error(error.message || "Could not complete that action");
    }
  };

  const sendMessage = async (messageText = input) => {
    const trimmed = String(messageText || "").trim();
    if (!trimmed || isBusy || privatePanel) return;

    const nextUserMessage = { sender: "user", text: trimmed, ts: Date.now() };
    const history = [...messages, nextUserMessage];
    setMessages(history);
    setInput("");
    setMobileHistoryOpen(false);
    resetStreaming();
    if (!privateChat) trackEvent("ai_chat_message_sent", {
      active_view: activeView,
      context: contextLabel,
      language,
    });

    try {
      const response = await streamMessage({
        message: trimmed,
        memberId: currentContext?.memberId || null,
        chatHistory: serializeHistoryForRequest(history),
        collectedData: {},
        language,
        profileContext,
        privateChat,
      });
      if (profileContext === "requested") setProfileContext("auto");

      let replyText =
        String(response?.reply || "").trim() ||
        buildClientHealthFallbackReply(trimmed, contextLabel);

      if (response?.quotaExceeded) {
        replyText = `> Warning: *The AI provider quota is temporarily exceeded. Showing pre-built guidance below. For a personalized answer, please try again later.*\n\n${replyText}`;
      } else if (response?.fallback && !privateChat) {
        replyText = `> Notice: *Using local guidance. External AI requires configuration and permission in Settings.*\n\n${replyText}`;
      }

      const nextMessages = [
        ...history,
        createAiMessage(replyText, {
          riskLevel: response?.riskLevel,
          mlAnalysis: response?.mlAnalysis,
          triageSummary: response?.triageSummary,
          intakeQuestions: response?.intakeQuestions,
          followUpPrompt: response?.followUpPrompt,
          suggestedReminder: response?.suggestedReminder,
          disableActions: Boolean(privateChat || response?.waitingForInput || response?.appHelp ||
            response?.outOfScope || response?.riskLevel === "EMERGENCY" ||
            response?.triageSummary?.evidenceStatus === "unavailable"),
        }),
      ];
      setMessages(nextMessages);
      persistConversation(nextMessages);
    } catch (error) {
      if (privateChat) {
        setMessages([...history, createAiMessage("Private chat is unavailable. Please try again.", { disableActions: true })]);
        return;
      }
      let fallbackMessage = `> Notice: *Could not reach the AI service right now. Here is pre-built guidance:*\n\n${buildClientHealthFallbackReply(trimmed, contextLabel)}`;
      const status = error?.status || null;
      const serverMessage = String(error?.message || "").trim();
      const upgradeRequired = Boolean(error?.data?.upgradeRequired);

      if (status === 429) {
        if (/AI chats for today/i.test(serverMessage)) {
          fallbackMessage = upgradeRequired
            ? `> Warning: *${serverMessage}* Free-plan chat is capped per day. Please try again tomorrow or upgrade the plan to continue.`
            : `> Warning: *${serverMessage}* Please try again tomorrow.`;
        } else {
          fallbackMessage = `> Warning: *${serverMessage || "Too many AI chat requests right now."}* Please wait a minute and try again.`;
        }
      } else if (status === 403) {
        fallbackMessage = `> Warning: *${serverMessage || "This account does not currently have access to AI chat."}*`;
      } else if (status === 401) {
        fallbackMessage = `> Warning: *${serverMessage || "Your session has expired."}* Please sign in again and retry your question.`;
      } else if (serverMessage) {
        fallbackMessage = `> Notice: *${serverMessage}*\n\n${buildClientHealthFallbackReply(trimmed, contextLabel)}`;
      }
      const nextMessages = [
        ...history,
        createAiMessage(fallbackMessage),
      ];
      setMessages(nextMessages);
      persistConversation(nextMessages);
    }
  };

  const sendAttachment = async () => {
    if (!attachmentPreview || isBusy || privateChat) return;

    const nextMessages = [
      ...messages,
      {
        sender: "user",
        text: `Attached ${attachmentPreview.fileName}`,
        ts: Date.now(),
        attachment: attachmentPreview.preview,
      },
    ];
    setMessages(nextMessages);
    setLoading(true);
    trackEvent("ai_attachment_review_requested", {
      context: contextLabel,
      language,
    });

    try {
      const response = await api.post("/ai/attachments", {
        imageData: attachmentPreview.data,
        mimeType: attachmentPreview.mimeType,
        fileName: attachmentPreview.fileName,
        member: memberValue,
      });

      const replyText =
        response?.attachmentType === "medicine"
          ? response?.reply ||
            `I found a medicine image${response?.medicineName ? ` for ${response.medicineName}` : ""}, but I could not build the full summary.`
          : ["report", "text"].includes(response?.attachmentType)
            ? response?.reply || "Health report reviewed successfully."
            : response?.reason || "Please upload a medicine image or a genuine health report.";

      const updatedMessages = [...nextMessages, createAiMessage(replyText)];
      setMessages(updatedMessages);
      persistConversation(updatedMessages);
      setAttachmentPreview(null);
    } catch {
      const updatedMessages = [
        ...nextMessages,
        createAiMessage("I could not analyze this attachment right now."),
      ];
      setMessages(updatedMessages);
      persistConversation(updatedMessages);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="ai-chat-page">
      {privatePanel && (
        <PrivateHistoryDialog
          pendingMessages={privatePanel === "closing"
            ? serializeMessagesForMemory(messages).map(({ sender, text, triageSummary }) => ({ sender, text, triageSummary }))
            : null}
          onSaved={() => { endPrivateChat(); notify.success("Private chat saved"); }}
          onDiscard={endPrivateChat}
          onClose={() => setPrivatePanel(null)}
        />
      )}
      {!privateChat && usingLocalFallback && <p role="status">History is unavailable. New messages are saved only in this tab.</p>}
      <div className={`app-shell ai-chat-shell ${desktopRailCollapsed ? "is-rail-collapsed" : ""}`}>
        <aside
          className={`ai-chat-sidebar ${mobileHistoryOpen ? "is-open" : ""} ${desktopRailCollapsed ? "is-collapsed" : ""}`}
          aria-hidden={desktopRailCollapsed || undefined}
        >
          <div className="ai-chat-sidebar__head">
            <div className="ai-chat-sidebar__title-block">
              <span className="eyebrow">
                <Sparkles size={16} />
                Care conversations
              </span>
              <h1 className="text-h4">Conversations</h1>
            </div>

            <button type="button" className="ai-chat-sidebar__new" onClick={startNewChat} disabled={privateChat}>
              <Plus size={16} />
              New chat
            </button>
          </div>

          <div className="ai-chat-history">
            {!privateChat && conversationHistory.map((conversation) => (
              <div key={conversation._id} className={`ai-chat-history__item-wrap ${activeThreadId === conversation._id ? "is-active" : ""}`}>
                <button
                  type="button"
                  className="ai-chat-history__item"
                  onClick={() => {
                    setStoredActiveThreadId(conversation._id);
                    setDraftContextKey(null);
                    setMobileHistoryOpen(false);
                  }}
                >
                  <ProfileAvatar name={conversation.member} size="sm" />
                  <div className="ai-chat-history__content">
                    <div className="ai-chat-history__item-head">
                      <strong>{conversation.title}</strong>
                      <small>{conversation.updatedLabel}</small>
                    </div>
                    <div className="ai-chat-history__item-meta">
                      <span>{conversation.member}</span>
                      <span>{conversation.messageCount} question{conversation.messageCount === 1 ? "" : "s"}</span>
                    </div>
                  </div>
                </button>
                <button 
                  className="ai-chat-history__delete" 
                  onClick={(e) => {
                    e.stopPropagation();
                    if (window.confirm("Delete this chat?")) {
                      deleteThread(conversation._id).then(() => {
                        if (activeThreadId === conversation._id) startNewChat();
                      }).catch(() => notify.error("Could not delete the conversation."));
                    }
                  }}
                  aria-label="Delete chat"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            ))}
          </div>
        </aside>

        <section className="ai-chat-main">
          <div className="ai-chat-main__top">
            <div className="ai-chat-main__intro">
              <button
                type="button"
                className="icon-btn ai-chat-history-toggle"
                onClick={() => setDesktopRailCollapsed((currentValue) => !currentValue)}
                aria-label={desktopRailCollapsed ? "Show conversations" : "Hide conversations"}
              >
                {desktopRailCollapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
              </button>

              {!privateChat && (
                <button type="button" className="icon-btn ai-chat-back" aria-label="Show conversations"
                  onClick={() => setMobileHistoryOpen(true)}>
                  <ArrowLeft size={18} />
                </button>
              )}

              <div>
                <div className="ai-chat-main__eyebrow-row">
                  <span className="eyebrow">
                    <Sparkles size={16} />
                    Premium AI workspace
                  </span>
                  <span className="ai-chat-main__safety-pill">
                    <ShieldCheck size={14} />
                    Health-only guidance
                  </span>
                </div>
                <h2 className="ai-chat-main__title">Family AI advisor</h2>
                {!privateChat && <Link to={"/ai/intelligence" + (/^[a-f\d]{24}$/i.test(selectedContext) ? "?member=" + selectedContext : "")}>Ask about saved health records</Link>}
                <p className="ai-chat-main__subtitle">
                  {activeView === "self"
                    ? "Your personal AI coach for symptoms, medicines, reports, and reminders"
                    : "Health-only guidance for symptoms, medicines, reports, and reminders"}
                </p>
              </div>
            </div>

            <div className="ai-chat-main__context">
              {privateChat ? (
                <Button variant="secondary" size="sm" disabled={isBusy || Boolean(privatePanel)}
                  onClick={() => messages.length ? setPrivatePanel("closing") : endPrivateChat()}>
                  End private chat
                </Button>
              ) : (
                <>
                  <Button variant="secondary" size="sm" disabled={isBusy || listening} onClick={beginPrivateChat}>
                    Private chat
                  </Button>
                  <Button variant="secondary" size="sm" disabled={isBusy || listening} onClick={() => setPrivatePanel("history")}>
                    Locked history
                  </Button>
                </>
              )}

              <div className="badge badge--primary">
                <UserRound size={14} />
                Context: talking about {contextLabel}
              </div>

              {privateChat && (
                <p className="ai-chat-private-notice" role="status">
                  Swastha Parivar processes this chat internally using built-in guidance. Saving is optional.
                </p>
              )}
              {currentContext?.memberId && (
                <>
                  <Select label="Saved profile for this reply" value={profileDisabled ? "off" : profileContext}
                    disabled={isBusy || profileDisabled || Boolean(privatePanel)}
                    onChange={(event) => setProfileContext(event.target.value)}>
                    <option value="auto">When relevant</option>
                    <option value="requested">Use for the next message</option>
                    <option value="off">Do not use</option>
                  </Select>
                  {!privateChat && (
                    <Button variant="secondary" size="sm" disabled={isBusy || updatingProfile || Boolean(privatePanel)}
                      onClick={changeProfilePreference}>
                      {profileDisabled ? "Enable personalization for this profile" : "Turn off personalization for this profile"}
                    </Button>
                  )}
                </>
              )}

              {flags.HINDI_AI && !privateChat ? (
                <Select
                  wrapperClassName="ai-chat-language"
                  label="Reply language"
                  value={language}
                  onChange={(event) => setLanguage(event.target.value)}
                  leftIcon={<Languages size={16} />}
                >
                  {LANGUAGE_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              ) : null}

              <div className="ai-chat-context-pills">
                {contexts.map((context) => (
                  <button
                    key={context.key}
                    type="button"
                    className={`pill-button ${selectedContext === context.key ? "is-active" : ""}`}
                    disabled={isBusy || privateChat || Boolean(privatePanel)}
                    onClick={() => {
                      setSelectedContext(context.key);
                      setSelectedMember(
                        context.memberId
                          ? userFamily.find((member) => member._id === context.memberId) || null
                          : null
                      );
                    }}
                  >
                    {context.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="ai-chat-messages" ref={listRef}>
            <div className={`ai-chat-thread ${hasMessages ? "" : "is-empty"}`}>
              {!hasMessages ? (
                <div className="ai-chat-empty">
                  <EmptyState type="chat" />
                  <div className="ai-chat-empty__suggestions">
                    {SUGGESTED_PROMPTS.map((prompt) => (
                      <button key={prompt} type="button" className="pill-button" onClick={() => sendMessage(prompt)}>
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {messages.map((message, index) => (
                <article
                  key={`${message.ts || index}-${index}`}
                  className={`ai-chat-message ${message.sender === "user" ? "is-user" : "is-ai"}`}
                >
                  <div className={`ai-chat-bubble ${message.sender === "user" ? "is-user" : "is-ai"}`}>
                    {message.attachment && message.attachment.startsWith("data:") ? (
                      <img src={message.attachment} alt="attachment" loading="lazy" />
                    ) : null}
                    {message.sender === "ai" && SHOW_AI_WARNING_LEVELS.has(message.riskLevel) ? (
                      <AiDisclaimer riskLevel={message.riskLevel} />
                    ) : null}
                    {message.sender === "ai" ? (
                      <TriageSummary
                        triage={message.triageSummary}
                        onExport={
                          !privateChat && message.triageSummary?.tier
                            ? () => exportCarePacket(message, index)
                            : null
                        }
                      />
                    ) : null}
                    {privateChat ? <p className="ai-chat-private-text">{message.text}</p>
                      : <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.text}</ReactMarkdown>}
                    {message.sender === "ai" && <ChatEvidence triage={message.triageSummary} />}
                    {message.comparison && (
                      <details className="chat-comparison">
                        <summary>Research comparison · excluded from advice</summary>
                        {typeof message.comparison.prevalence === "number" ? (
                          <>
                            <p>Using age and a recent blood pressure reading, the model estimated that {(message.comparison.prevalence * 100).toFixed(1)}% of comparable survey records reported prior coronary heart disease or heart attack. The CDC survey was conducted in the US. Home readings can differ from its examination readings.</p>
                            <p>On the later survey cycle, the model’s ROC AUC was {message.comparison.rocAuc.toFixed(3)} and Brier score was {message.comparison.brier.toFixed(3)}, compared with {message.comparison.baselineBrier.toFixed(3)} for a constant-rate baseline. This does not predict future disease or establish your personal medical risk.</p>
                          </>
                        ) : (
                          <p>Earlier UCI model selected dataset class {message.comparison.classCode} of 0–2. This archived result does not establish your medical risk.</p>
                        )}
                      </details>
                    )}

                    {!privateChat && message.sender === "ai" &&
                    (message.followUpPrompt || message.suggestedReminder) ? (
                      <FollowUpChips
                        followUpPrompt={message.followUpPrompt}
                        suggestedReminder={message.suggestedReminder}
                        onCreateReminder={createReminderFromSuggestion}
                        onAskFollowUp={(followUpPrompt) => sendMessage(followUpPrompt)}
                      />
                    ) : null}

                    {message.sender === "ai" && message.actions?.length ? (
                      <div className="ai-chat-actions">
                        {message.actions.map((action) => (
                          <button
                            key={`${message.ts}-${action.type}-${action.label}`}
                            type="button"
                            className="pill-button"
                            onClick={() => handleMessageAction(action, message)}
                          >
                            {action.label}
                          </button>
                        ))}
                      </div>
                    ) : null}

                    <small>{new Date(message.ts || Date.now()).toLocaleString("en-IN")}</small>
                  </div>
                </article>
              ))}

              {isStreaming ? (
                <article className="ai-chat-message is-ai">
                  <div
                    className={`ai-chat-bubble is-ai ${streamingText ? "" : "ai-chat-bubble--typing"}`}
                  >
                    {streamingText ? (
                      <>
                        {SHOW_AI_WARNING_LEVELS.has(streamMeta.riskLevel) ? (
                          <AiDisclaimer riskLevel={streamMeta.riskLevel} />
                        ) : null}
                        <TriageSummary triage={streamMeta.triageSummary} />
                        {privateChat ? <p className="ai-chat-private-text">{streamingText}</p>
                          : <ReactMarkdown remarkPlugins={[remarkGfm]}>{streamingText}</ReactMarkdown>}
                        {streamMeta.followUpPrompt || streamMeta.suggestedReminder ? (
                          <FollowUpChips
                            followUpPrompt={streamMeta.followUpPrompt}
                            suggestedReminder={streamMeta.suggestedReminder}
                            onCreateReminder={createReminderFromSuggestion}
                            onAskFollowUp={(followUpPrompt) => sendMessage(followUpPrompt)}
                          />
                        ) : null}
                      </>
                    ) : (
                      <>
                        <span />
                        <span />
                        <span />
                      </>
                    )}
                  </div>
                </article>
              ) : null}

              {loading && !isStreaming ? (
                <article className="ai-chat-message is-ai">
                  <div className="ai-chat-bubble is-ai ai-chat-bubble--typing">
                    <span />
                    <span />
                    <span />
                  </div>
                </article>
              ) : null}
            </div>
          </div>

          <div className="ai-chat-composer-wrap">
            {pendingReminderSuggestion ? (
              <div className="ai-chat-reminder-suggestion">
                <div>
                  <strong>Want to set a daily reminder for {pendingReminderSuggestion.title}?</strong>
                  <p>
                    This was just added to {pendingReminderSuggestion.memberName}&apos;s medications, so we can prefill
                    the reminder for you.
                  </p>
                </div>
                <Button size="sm" onClick={() => openReminderDraft(pendingReminderSuggestion)}>
                  Create reminder
                </Button>
              </div>
            ) : null}

            {attachmentPreview ? (
              <div className="ai-chat-attachment">
                <img src={attachmentPreview.preview} alt={attachmentPreview.fileName} loading="lazy" />
                <div>
                  <strong>{attachmentPreview.fileName}</strong>
                  <p>Ready for medicine or report review.</p>
                </div>
                <Button size="sm" onClick={sendAttachment}>
                  Send attachment
                </Button>
              </div>
            ) : null}

            <div className={`ai-chat-composer${privateChat ? " ai-chat-composer--private" : ""}`}>
              {!privateChat && <div className="ai-chat-composer__tools">
                <label className="ai-chat-composer__icon">
                  <Paperclip size={18} />
                  <input
                    type="file"
                    accept="image/*"
                    onChange={async (event) => {
                      const file = event.target.files?.[0];
                      if (!file) return;
                      const payload = await fileToBase64Payload(file);
                      setAttachmentPreview(payload);
                    }}
                    disabled={isBusy}
                  />
                </label>

                {flags.VOICE_INPUT ? (
                  <button
                    type="button"
                    className={`ai-chat-composer__icon ${listening ? "is-listening" : ""}`}
                    onClick={handleVoiceToggle}
                    disabled={voiceProcessing || loading || isStreaming}
                    aria-label={
                      listening
                        ? "Stop voice input"
                        : voiceProcessing
                          ? "Transcribing voice input"
                          : "Start voice input"
                    }
                  >
                    <Mic size={18} />
                  </button>
                ) : null}
              </div>}

              <textarea
                className="ai-chat-composer__input"
                value={input}
                onChange={(event) => {
                  setInput(event.target.value);
                  // Basic auto-resize
                  event.target.style.height = "auto";
                  event.target.style.height = `${event.target.scrollHeight}px`;
                }}
                placeholder={privateChat ? "Type a private health question" : "Ask about symptoms, medicines, reports, medicine photos, vitals, or reminders"}
                autoComplete={privateChat ? "off" : undefined}
                spellCheck={privateChat ? false : undefined}
                disabled={isBusy || Boolean(privatePanel)}
                rows={1}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    sendMessage();
                    event.target.style.height = "auto";
                  }
                }}
              />

              <Button
                rightIcon={<Send size={16} />}
                onClick={() => sendMessage()}
                disabled={!input.trim() || isBusy || Boolean(privatePanel)}
              >
                Send
              </Button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};

export default function AIChat() {
  const { activeView, selfMember, selectedMember, loading } = useFamilyStore();
  const { user } = useAuth();
  // A late response from the previous profile must never appear in a different conversation.
  if (loading) return <p role="status">Loading conversations…</p>;
  const key = activeView === "self" ? selfMember?._id : selectedMember?._id;
  return <Conversation key={`${user?.id}:${key || "family"}`} />;
}
