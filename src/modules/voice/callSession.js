import { CALL_STATUS, DEFAULT_SETTINGS } from "../../core/config/constants.js";
import { env } from "../../core/config/env.js";
import { logger } from "../../core/utils/logger.js";
import { createDeepgramStream } from "../../providers/stt/deepgram.provider.js";
import { synthesizeSpeech } from "../../providers/tts/sarvam.provider.js";
import { buildGreeting } from "../knowledge/prompt.builder.js";
import { getSettings, sanitizeSettingsInput } from "../settings/settings.service.js";
import { generateNextCallId, finalizeAndSaveCallRecord } from "../calls/call.service.js";
import { scoreCallQuality } from "../qa/qa.service.js";
import { runAssistantTurn } from "./turnPipeline.js";

const buildSettingDiffMarkers = (prev, next) => {
  const markers = [];
  if (prev.speed !== next.speed) {
    markers.push(`Speed changed: ${prev.speed}x → ${next.speed}x`);
  }
  if (prev.tone !== next.tone) {
    markers.push(`Tone changed: ${prev.tone} → ${next.tone}`);
  }
  if (prev.voiceId !== next.voiceId) {
    markers.push(`Voice changed: ${prev.voiceId} → ${next.voiceId}`);
  }
  if (prev.language !== next.language) {
    markers.push(`Language changed: ${prev.language} → ${next.language}`);
  }
  if (prev.replyLength !== next.replyLength) {
    markers.push(`Reply length changed: ${prev.replyLength} → ${next.replyLength}`);
  }
  if (prev.customInstructions !== next.customInstructions) {
    markers.push("Custom instructions updated");
  }
  return markers;
};

export class CallSession {
  constructor(send) {
    this.send = send;
    this.callId = null;
    this.startedAt = new Date();
    this.status = CALL_STATUS.IDLE;
    this.settings = { ...DEFAULT_SETTINGS };
    this.contents = [];
    this.transcript = [];
    this.detectedLanguage = "English";
    this.sttStream = null;
    this.abortController = null;
    this.silenceTimer = null;
    this.silenceCount = 0;
    this.ended = false;
    this.isProcessingTurn = false;
    this.pendingUtterance = "";
    this.utteranceStartedAt = null;

    this.toolContext = {
      verifiedOrders: new Set(),
      verifiedCustomerName: null,
      activeOrderId: null,
      toolsUsed: [],
      toolEvents: [],
      handedOffToHuman: false,
      handoffPayload: null,
      onToolEvent: (event) => {
        this.addTranscript({
          type: "tool",
          text: `${event.name}(${JSON.stringify(event.args)})`,
          meta: event,
        });
        this.send({ type: "tool.event", event });
      },
      onOrderUpdated: (orderId, status) => {
        this.send({ type: "order.updated", orderId, status });
      },
      onHandoffCreated: (handoff) => {
        this.send({ type: "handoff.created", handoff });
      },
    };
  }

  setStatus(status) {
    this.status = status;
    this.send({ type: "call.status", status });
  }

  addTranscript(entry) {
    const item = {
      type: entry.type,
      text: entry.text || "",
      timestamp: entry.timestamp || new Date().toISOString(),
      language: entry.language || null,
      latency: entry.latency || null,
      meta: entry.meta || null,
    };
    this.transcript.push(item);
    this.send({ type: "transcript.entry", entry: item });
    return item;
  }

  clearSilenceTimer() {
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
  }

  scheduleSilenceTimer() {
    this.clearSilenceTimer();
    if (this.ended) return;

    const delay =
      this.silenceCount === 0 ? env.silenceCheckinMs : env.silenceHangupMs;

    this.silenceTimer = setTimeout(() => {
      this.handleSilenceTimeout();
    }, delay);
  }

  async handleSilenceTimeout() {
    if (this.ended || this.isProcessingTurn) return;

    if (this.silenceCount === 0) {
      this.silenceCount = 1;
      const checkInText =
        this.settings.language === "Hindi"
          ? "क्या आप अभी भी लाइन पर हैं? मैं आपकी मदद के लिए यहाँ हूँ।"
          : this.settings.language === "Hinglish"
            ? "Kya aap abhi bhi line par hain? Main aapki help ke liye hoon."
            : "Are you still there? I am here whenever you are ready.";

      await this.speakSystemLine(checkInText);
      if (!this.ended) {
        this.setStatus(CALL_STATUS.LISTENING);
        this.scheduleSilenceTimer();
      }
      return;
    }

    const goodbyeText =
      this.settings.language === "Hindi"
        ? "लगता है आप व्यस्त हैं। Aura Skincare को कॉल करने के लिए धन्यवाद, आपका दिन शुभ हो!"
        : this.settings.language === "Hinglish"
          ? "Lagta hai aap busy hain. Aura Skincare ko call karne ke liye thank you, take care!"
          : "It seems you are away, so I will end the call politely. Thank you for calling Aura Skincare!";

    await this.speakSystemLine(goodbyeText);
    await this.end("silence_timeout");
  }

  async speakSystemLine(text) {
    if (this.ended) return;
    this.abortController = new AbortController();
    this.addTranscript({
      type: "assistant",
      text,
      language: this.settings.language,
    });
    this.contents.push({ role: "model", parts: [{ text }] });

    try {
      const tts = await synthesizeSpeech({
        text,
        voiceId: this.settings.voiceId,
        speed: this.settings.speed,
        language: this.settings.language,
        signal: this.abortController.signal,
      });
      this.setStatus(CALL_STATUS.SPEAKING);
      this.send({
        type: "assistant.audio",
        text,
        audioBase64: tts.audioBase64,
        mimeType: tts.mimeType,
        latency: { ttsMs: tts.latencyMs, totalMs: tts.latencyMs },
      });
    } catch (err) {
      if (err.name !== "AbortError") {
        this.send({
          type: "error",
          code: "TTS_FALLBACK",
          message: err.message,
        });
      }
    }
  }

  async start(initialSettings = null) {
    this.callId = await generateNextCallId();
    this.startedAt = new Date();

    const persisted = await getSettings();
    this.settings = {
      speed: persisted.speed,
      tone: persisted.tone,
      voiceId: persisted.voiceId,
      language: persisted.language,
      replyLength: persisted.replyLength,
      customInstructions: persisted.customInstructions,
    };

    if (initialSettings) {
      const sanitized = sanitizeSettingsInput(initialSettings);
      this.settings = { ...this.settings, ...sanitized };
    }

    this.send({
      type: "call.started",
      callId: this.callId,
      settings: this.settings,
    });

    try {
      this.sttStream = createDeepgramStream({
        language: this.settings.language,
        onSpeechStarted: () => {
          this.silenceCount = 0;
          this.clearSilenceTimer();
          if (!this.utteranceStartedAt) {
            this.utteranceStartedAt = Date.now();
          }
          if (this.status === CALL_STATUS.SPEAKING) {
            this.handleBargeIn();
          }
        },
        onTranscript: (data) => this.handleSttTranscript(data),
        onError: (err) => {
          this.send({
            type: "error",
            code: err.code || "STT_ERROR",
            message: err.message,
          });
        },
        onClose: () => {
          this.sttStream = null;
        },
      });
    } catch (err) {
      this.send({
        type: "error",
        code: err.code || "STT_UNAVAILABLE",
        message: `${err.message} You can still test using text input.`,
      });
    }

    const greeting = buildGreeting(this.settings);
    await this.speakSystemLine(greeting);

    if (!this.ended) {
      this.setStatus(CALL_STATUS.LISTENING);
      this.scheduleSilenceTimer();
    }
  }

  handleAudioChunk(chunk) {
    if (this.ended || !this.sttStream) return;
    this.sttStream.sendAudio(chunk);
  }

  handleBargeIn() {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    this.isProcessingTurn = false;
    this.send({ type: "assistant.stop_audio" });
    this.setStatus(CALL_STATUS.LISTENING);
    logger.debug("Barge-in triggered; interrupted Aria", {
      callId: this.callId,
    });
  }

  handleSttTranscript({ text, isFinal, speechFinal, detectedLanguage }) {
    if (this.ended) return;
    this.silenceCount = 0;
    this.clearSilenceTimer();

    if (detectedLanguage) {
      this.detectedLanguage = detectedLanguage.startsWith("hi")
        ? "Hindi"
        : "English";
    }

    if (!isFinal) {
      this.send({
        type: "transcript.partial",
        text: `${this.pendingUtterance} ${text}`.trim(),
      });
      return;
    }

    this.pendingUtterance = `${this.pendingUtterance} ${text}`.trim();

    if (speechFinal && this.pendingUtterance) {
      const utterance = this.pendingUtterance;
      const sttMs = this.utteranceStartedAt
        ? Date.now() - this.utteranceStartedAt
        : null;
      this.pendingUtterance = "";
      this.utteranceStartedAt = null;
      this.processUserTurn(utterance, sttMs);
    }
  }

  async processUserTurn(userText, sttMs = null) {
    if (this.ended || !userText?.trim()) return;

    this.clearSilenceTimer();
    this.silenceCount = 0;

    if (this.abortController) {
      this.abortController.abort();
    }
    this.abortController = new AbortController();
    this.isProcessingTurn = true;
    this.setStatus(CALL_STATUS.THINKING);

    try {
      await runAssistantTurn({
        userText: userText.trim(),
        sttMs,
        session: this,
        abortSignal: this.abortController.signal,
        send: this.send,
      });
    } catch (err) {
      if (err.name !== "AbortError") {
        logger.error("Turn pipeline failed", {
          callId: this.callId,
          error: err.message,
        });
        this.send({
          type: "error",
          code: err.code || "TURN_ERROR",
          message: err.message || "Failed to process reply.",
        });
      }
    } finally {
      this.isProcessingTurn = false;
      if (!this.ended) {
        this.setStatus(CALL_STATUS.LISTENING);
        this.scheduleSilenceTimer();
      }
    }
  }

  updateLiveSettings(newSettings = {}) {
    const prev = { ...this.settings };
    const sanitized = sanitizeSettingsInput(newSettings);
    this.settings = { ...this.settings, ...sanitized };

    const markers = buildSettingDiffMarkers(prev, this.settings);
    for (const marker of markers) {
      this.addTranscript({
        type: "setting_change",
        text: `${marker} (applies from next reply)`,
        meta: { previous: prev, current: this.settings },
      });
    }

    this.send({
      type: "settings.applied",
      settings: this.settings,
      markers,
    });
  }

  async end(reason = "user_hangup") {
    if (this.ended) return;
    this.ended = true;
    this.clearSilenceTimer();

    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }

    if (this.sttStream) {
      this.sttStream.close();
      this.sttStream = null;
    }

    this.setStatus(CALL_STATUS.ENDED);

    try {
      const qualityScore = await scoreCallQuality({
        transcript: this.transcript,
        toolEvents: this.toolContext.toolEvents,
        verifiedOrders: this.toolContext.verifiedOrders,
        handedOffToHuman: this.toolContext.handedOffToHuman,
        settings: this.settings,
      });

      const savedRecord = await finalizeAndSaveCallRecord({
        context: {
          callId: this.callId,
          transcript: this.transcript,
          toolEvents: this.toolContext.toolEvents,
          toolsUsed: this.toolContext.toolsUsed,
          verifiedOrders: this.toolContext.verifiedOrders,
          activeOrderId: this.toolContext.activeOrderId,
          handedOffToHuman: this.toolContext.handedOffToHuman,
          handoffPayload: this.toolContext.handoffPayload,
          detectedLanguage: this.detectedLanguage,
          settings: this.settings,
        },
        qualityScore,
        startedAt: this.startedAt,
        endedAt: new Date(),
      });

      this.send({
        type: "call.completed",
        reason,
        record: savedRecord,
      });
    } catch (err) {
      logger.error("Failed to finalize call record", {
        callId: this.callId,
        error: err.message,
      });
      this.send({
        type: "error",
        code: "CALL_SAVE_ERROR",
        message: "Call ended, but failed to save the call record.",
      });
    }
  }
}
