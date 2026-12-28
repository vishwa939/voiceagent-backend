import { CallRecord } from "./call.model.js";
import {
  CUSTOMER_INTENTS,
  RESOLUTION_STATUSES,
  SENTIMENTS,
} from "../../core/config/constants.js";
import { generateJson } from "../../providers/llm/gemini.provider.js";
import { AppError } from "../../core/errors/AppError.js";
import { logger } from "../../core/utils/logger.js";

export const generateNextCallId = async () => {
  const latest = await CallRecord.findOne()
    .sort({ call_id: -1 })
    .select("call_id")
    .lean();

  if (!latest?.call_id) {
    return "CALL-0001";
  }

  const match = String(latest.call_id).match(/(\d+)$/);
  const nextNum = match ? Number(match[1]) + 1 : 1;
  return `CALL-${String(nextNum).padStart(4, "0")}`;
};

const summarizeTranscript = async (transcript, context) => {
  const dialogue = transcript
    .filter((t) => t.type === "user" || t.type === "assistant")
    .map((t) => `${t.type === "user" ? "Customer" : "Aria"}: ${t.text}`)
    .join("\n");

  if (!dialogue.trim()) {
    return {
      customer_intent: "GENERAL_INQUIRY",
      customer_sentiment: "NEUTRAL",
      resolution_status: context.handedOffToHuman ? "HANDED_OFF" : "ABANDONED",
      language: context.detectedLanguage || "English",
      call_summary: "Call ended before any customer conversation occurred.",
    };
  }

  try {
    const { data } = await generateJson({
      systemInstruction: `Analyze a customer support call transcript for Aura Skincare and return strict JSON with:
- customer_intent: one of ${CUSTOMER_INTENTS.join(", ")}
- customer_sentiment: one of ${SENTIMENTS.join(", ")}
- resolution_status: one of ${RESOLUTION_STATUSES.join(", ")}
- language: "English", "Hindi", or "Hinglish"
- call_summary: concise 1-2 sentence summary of what happened.`,
      prompt: `Tools used: ${JSON.stringify(context.toolsUsed)}
Customer verified: ${context.verifiedOrders.size > 0}
Order ID: ${context.activeOrderId || "None"}
Handed off to human: ${context.handedOffToHuman}

Transcript:
${dialogue}`,
    });

    return {
      customer_intent: CUSTOMER_INTENTS.includes(data.customer_intent)
        ? data.customer_intent
        : "GENERAL_INQUIRY",
      customer_sentiment: SENTIMENTS.includes(data.customer_sentiment)
        ? data.customer_sentiment
        : "NEUTRAL",
      resolution_status: context.handedOffToHuman
        ? "HANDED_OFF"
        : RESOLUTION_STATUSES.includes(data.resolution_status)
          ? data.resolution_status
          : "RESOLVED",
      language: data.language || context.detectedLanguage || "English",
      call_summary:
        data.call_summary ||
        "Customer spoke with Aria regarding Aura Skincare support.",
    };
  } catch (err) {
    logger.warn("Call summary LLM fallback triggered", { error: err.message });
    return {
      customer_intent: context.toolsUsed.includes("cancel_order")
        ? "CANCEL_ORDER"
        : context.handedOffToHuman
          ? "DAMAGED_ITEM"
          : context.toolsUsed.includes("get_order_details")
            ? "ORDER_STATUS"
            : "GENERAL_INQUIRY",
      customer_sentiment: "NEUTRAL",
      resolution_status: context.handedOffToHuman ? "HANDED_OFF" : "RESOLVED",
      language: context.detectedLanguage || "English",
      call_summary: `Call completed. Tools used: ${
        context.toolsUsed.join(", ") || "none"
      }.`,
    };
  }
};

export const finalizeAndSaveCallRecord = async ({
  context,
  qualityScore,
  startedAt,
  endedAt,
}) => {
  const callId = context.callId || (await generateNextCallId());
  const summaryMeta = await summarizeTranscript(context.transcript, context);
  const durationSeconds = Math.max(
    0,
    Math.round((endedAt.getTime() - startedAt.getTime()) / 1000)
  );

  const recordData = {
    call_id: callId,
    customer_intent: summaryMeta.customer_intent,
    order_id: context.activeOrderId || null,
    customer_verified: context.verifiedOrders.size > 0,
    resolution_status: summaryMeta.resolution_status,
    tools_used: context.toolsUsed,
    handed_off_to_human: context.handedOffToHuman,
    language: summaryMeta.language,
    customer_sentiment: summaryMeta.customer_sentiment,
    voice_settings: {
      speed: context.settings.speed,
      tone: context.settings.tone,
      reply_length: context.settings.replyLength,
      voice_id: context.settings.voiceId,
      language: context.settings.language,
    },
    call_summary: summaryMeta.call_summary,
    transcript: context.transcript,
    tool_events: context.toolEvents,
    handoff_payload: context.handoffPayload,
    quality_score: qualityScore,
    started_at: startedAt,
    ended_at: endedAt,
    duration_seconds: durationSeconds,
  };

  const saved = await CallRecord.create(recordData);
  return saved.toObject();
};

export const listCallRecords = async () => {
  return CallRecord.find()
    .sort({ createdAt: -1 })
    .select(
      "call_id customer_intent order_id customer_verified resolution_status tools_used handed_off_to_human language customer_sentiment voice_settings call_summary quality_score.overall quality_score.grade started_at ended_at duration_seconds"
    )
    .lean();
};

export const getCallRecordById = async (callId) => {
  const record = await CallRecord.findOne({ call_id: callId }).lean();
  if (!record) {
    throw new AppError(`Call record not found: ${callId}`, 404, "CALL_NOT_FOUND");
  }
  return record;
};
