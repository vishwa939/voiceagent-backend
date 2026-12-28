import { buildSystemPrompt } from "../knowledge/prompt.builder.js";
import { TOOL_DECLARATIONS } from "../tools/tool.definitions.js";
import { dispatchToolCall } from "../tools/tool.dispatcher.js";
import { generateTurn } from "../../providers/llm/gemini.provider.js";
import { synthesizeSpeech } from "../../providers/tts/sarvam.provider.js";
import { getFillerAudio } from "./fillerCache.js";
import { logger } from "../../core/utils/logger.js";

const MAX_TOOL_LOOPS = 4;

const TOOL_STAGE_LABELS = {
  get_order_details: "Checking & verifying your order...",
  cancel_order: "Processing cancellation rules...",
  transfer_to_human: "Connecting you to a specialist...",
};

export const runAssistantTurn = async ({
  userText,
  sttMs = null,
  session,
  abortSignal,
  send,
}) => {
  const turnStartedAt = Date.now();
  let totalLlmMs = 0;
  let totalToolMs = 0;
  let fillerSent = false;

  const sendStage = (stage) => {
    if (!abortSignal?.aborted) {
      send({ type: "call.stage", stage });
    }
  };

  // Play an instant cached "One moment..." filler if processing takes > 450ms
  const fillerTimer = setTimeout(async () => {
    if (abortSignal?.aborted || fillerSent || session.ended) return;
    fillerSent = true;
    const fillerLang =
      session.settings.language === "Auto-detect"
        ? session.detectedLanguage || "English"
        : session.settings.language;
    const filler = await getFillerAudio({
      voiceId: session.settings.voiceId,
      language: fillerLang,
    });
    if (filler && !abortSignal?.aborted && !session.ended && session.isProcessingTurn) {
      send({
        type: "assistant.filler_audio",
        text: filler.text,
        audioBase64: filler.audioBase64,
        mimeType: filler.mimeType,
      });
    }
  }, 450);

  if (userText) {
    session.addTranscript({
      type: "user",
      text: userText,
      language: session.detectedLanguage,
      latency: sttMs !== null ? { sttMs } : null,
    });

    // Keep Gemini contents strictly alternating: if a previous turn was
    // aborted mid-flight (barge-in), merge into the trailing user text turn.
    const last = session.contents[session.contents.length - 1];
    const hasPlainTextPart =
      last?.role === "user" &&
      Array.isArray(last.parts) &&
      last.parts.length > 0 &&
      typeof last.parts[last.parts.length - 1]?.text === "string";

    if (hasPlainTextPart) {
      last.parts[last.parts.length - 1].text =
        `${last.parts[last.parts.length - 1].text}\n${userText}`.trim();
    } else {
      session.contents.push({
        role: "user",
        parts: [{ text: userText }],
      });
    }
  }

  sendStage("Understanding what you said...");

  // Always rebuild prompt from the LIVE settings so tone/language/length/custom update mid-call
  const systemInstruction = buildSystemPrompt(session.settings);

  let finalReplyText = "";
  let loops = 0;

  try {
    while (loops < MAX_TOOL_LOOPS) {
      if (abortSignal?.aborted) return;
      loops += 1;

      // Keep sliding window of recent turns (~10 exchanges) starting on a user text turn
      let windowedContents = session.contents;
      if (windowedContents.length > 20) {
        let startIdx = windowedContents.length - 20;
        while (
          startIdx < windowedContents.length - 1 &&
          (windowedContents[startIdx]?.role !== "user" ||
            typeof windowedContents[startIdx]?.parts?.[0]?.text !== "string")
        ) {
          startIdx += 1;
        }
        windowedContents = windowedContents.slice(startIdx);
      }

      const llmResult = await generateTurn({
        systemInstruction,
        contents: windowedContents,
        functionDeclarations: TOOL_DECLARATIONS,
        replyLength: session.settings.replyLength,
      });

      totalLlmMs += llmResult.latencyMs;

      if (abortSignal?.aborted) return;

      if (llmResult.functionCalls && llmResult.functionCalls.length > 0) {
        if (llmResult.candidateContent) {
          session.contents.push(llmResult.candidateContent);
        }

        const functionResponseParts = [];
        for (const fc of llmResult.functionCalls) {
          sendStage(TOOL_STAGE_LABELS[fc.name] || "Running action...");
          const t0 = Date.now();
          const result = await dispatchToolCall(fc, session.toolContext);
          totalToolMs += Date.now() - t0;
          functionResponseParts.push({
            functionResponse: {
              name: fc.name,
              response: result,
            },
          });
        }

        session.contents.push({
          role: "user",
          parts: functionResponseParts,
        });
        sendStage("Preparing Aria's reply...");
        continue;
      }

      finalReplyText = llmResult.text;
      if (llmResult.candidateContent) {
        session.contents.push(llmResult.candidateContent);
      }
      break;
    }

    if (!finalReplyText) {
      finalReplyText =
        "I am sorry, could you please repeat that? I am here to help with your Aura Skincare order.";
    }

    if (abortSignal?.aborted) return;

    sendStage("Preparing Aria's voice...");

    // Synthesize speech using LIVE speed & voice settings
    let ttsResult = null;
    let ttsError = null;
    try {
      ttsResult = await synthesizeSpeech({
        text: finalReplyText,
        voiceId: session.settings.voiceId,
        speed: session.settings.speed,
        language: session.settings.language,
        signal: abortSignal,
      });
    } catch (err) {
      if (err.name === "AbortError") return;
      ttsError = err;
      logger.warn("TTS failed; falling back to text-only reply", {
        error: err.message,
      });
    }

    if (abortSignal?.aborted) return;

    const totalMs = Date.now() - turnStartedAt;
    logger.info("Turn latency breakdown", {
      callId: session.callId,
      sttMs,
      llmMs: totalLlmMs,
      toolMs: totalToolMs,
      ttsMs: ttsResult?.latencyMs ?? null,
      totalMs,
      fillerUsed: fillerSent,
    });

    const entry = session.addTranscript({
      type: "assistant",
      text: finalReplyText,
      language: session.settings.language,
      latency: {
        sttMs,
        llmMs: totalLlmMs,
        ttsMs: ttsResult?.latencyMs ?? null,
        totalMs,
      },
    });

    if (ttsResult) {
      send({ type: "call.status", status: "speaking" });
      send({
        type: "assistant.audio",
        text: finalReplyText,
        audioBase64: ttsResult.audioBase64,
        mimeType: ttsResult.mimeType,
        latency: entry.latency,
        voiceSettings: {
          speed: ttsResult.speed,
          voiceId: ttsResult.voiceId,
        },
      });
      return { audioSent: true, text: finalReplyText };
    } else {
      send({
        type: "error",
        code: "TTS_FALLBACK",
        message: `Voice playback unavailable (${ttsError?.message || "TTS error"}). Showing text reply instead.`,
      });
      return { audioSent: false, text: finalReplyText };
    }
  } finally {
    clearTimeout(fillerTimer);
  }
};
