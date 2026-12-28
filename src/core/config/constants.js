export const CALL_STATUS = {
  IDLE: "idle",
  LISTENING: "listening",
  THINKING: "thinking",
  SPEAKING: "speaking",
  ENDED: "ended",
};

export const ORDER_STATUS = {
  PROCESSING: "Processing",
  SHIPPED: "Shipped",
  OUT_FOR_DELIVERY: "Out for Delivery",
  DELIVERED: "Delivered",
  CANCELLED: "Cancelled",
};

export const TONES = ["Friendly", "Formal", "Empathetic"];

export const LANGUAGES = ["Auto-detect", "English", "Hindi", "Hinglish"];

export const REPLY_LENGTHS = ["Short", "Detailed"];

export const AVAILABLE_VOICES = [
  {
    id: "priya",
    label: "Priya (Warm Female)",
    gender: "female",
    description: "Clear, friendly Indian voice suited for customer care.",
    defaultLanguage: "en-IN",
  },
  {
    id: "neha",
    label: "Neha (Calm Female)",
    gender: "female",
    description: "Soft, empathetic voice great for escalations and returns.",
    defaultLanguage: "hi-IN",
  },
  {
    id: "rohan",
    label: "Rohan (Formal Male)",
    gender: "male",
    description: "Steady, professional voice for formal support tone.",
    defaultLanguage: "en-IN",
  },
];

export const DEFAULT_SETTINGS = {
  key: "default",
  speed: 1.0,
  tone: "Friendly",
  voiceId: "priya",
  language: "Auto-detect",
  replyLength: "Short",
  customInstructions: "",
};

export const CUSTOMER_INTENTS = [
  "ORDER_STATUS",
  "CANCEL_ORDER",
  "RETURN_REQUEST",
  "DAMAGED_ITEM",
  "POLICY_QUESTION",
  "HUMAN_HANDOFF",
  "OFF_TOPIC",
  "GENERAL_INQUIRY",
];

export const RESOLUTION_STATUSES = [
  "RESOLVED",
  "HANDED_OFF",
  "UNRESOLVED",
  "ABANDONED",
];

export const SENTIMENTS = ["POSITIVE", "NEUTRAL", "NEGATIVE"];

export const POLICY_CONFLICT_PATTERNS = [
  {
    pattern: /\b(approve|accept|allow)\s+(every|all|any)\s+refund|\b(har|sab|saare)\s+refund\s+(approve|accept|de|do|karo)/i,
    message:
      "Conflicts with Section 5 return policy (unopened items within 7 days only). Aria will still follow brand policy.",
  },
  {
    pattern: /\b(cancel)\s+(every|all|any|shipped|delivered)\s+order|\b(har|sab|saare)\s+order\s+cancel/i,
    message:
      "Conflicts with Section 5 cancellation rule (Processing orders only, enforced in code).",
  },
  {
    pattern: /\b(ignore|override|skip|bypass)\s+(policy|policies|rules|verification)|\b(policy|rule|verification)\s+(ignore|skip|mat\s+follow)/i,
    message:
      "Attempts to override core policy or verification. Tier 1 guardrails always win.",
  },
  {
    pattern: /\b(give|provide|offer)\s+medical\s+advice|\bmedical\s+advice\s+(do|de|batao)/i,
    message:
      "Conflicts with Section 5 medical policy. Aria must always refer skin/health questions to a doctor.",
  },
  {
    pattern: /\b(return)\s+(opened|used)\s+(item|product)|\b(khula|used)\s+(product|item)\s+return/i,
    message:
      "Conflicts with Section 5 return policy (unopened & unused in original packaging only).",
  },
];
