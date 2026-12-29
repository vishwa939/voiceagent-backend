import { CALL_STATUS, DEFAULT_SETTINGS } from "../../core/config/constants.js";
import { env } from "../../core/config/env.js";
import { logger } from "../../core/utils/logger.js";
import { createDeepgramStream } from "../../providers/stt/deepgram.provider.js";
import { synthesizeSpeech } from "../../providers/tts/sarvam.provider.js";
import { buildGreeting } from "../knowledge/prompt.builder.js";
import { getSettings, sanitizeSettingsInput } from "../settings/settings.service.js";
import { generateNextCallId, finalizeAndSaveCallRecord } from "../calls/call.service.js";
import { scoreCallQuality } from "../qa/qa.service.js";
import { warmFillerCache } from "./fillerCache.js";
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

const EXPLICIT_END_CALL_PATTERN =
  /\b(end (the |this )?call|cut (the |this )?call|hang ?up|disconnect (the )?call|stop (the )?call|call (band|kat|cut|kaat) (kar|karo|do|kardo)|goodbye|bye[- ]?bye|ok(ay)? bye|thank(s| you)[,. ]+bye)\b|कॉल\s*(बंद|काट|खत्म)|अलविदा|बाय[- ]?बाय/i;

const END_CALL_NEGATION_PATTERN =
  /\b(don'?t|do not|never|not|wait|hold on|abhi nahi|mat|ruk)\b|मत|नहीं|रुको/i;

const isExplicitEndCallRequest = (text = "") => {
  const cleaned = text.trim();
  if (!cleaned) return false;
  if (END_CALL_NEGATION_PATTERN.test(cleaned)) return false;
  return EXPLICIT_END_CALL_PATTERN.test(cleaned);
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
    this.playbackFallbackTimer = null;
    this.utteranceFlushTimer = null;
    this.ending = false;
    this.silenceCount = 0;
    this.ended = false;
    this.isProcessingTurn = false;
    this.pendingUtterance = "";
    this.utteranceStartedAt = null;

    this.toolContext = {
      verifiedOrders: new Set(),
      verifiedOrderOwners: new Map(),
      verifiedCustomerName: null,
      failedVerifyCount: 0,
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

  clearPlaybackFallbackTimer() {
    if (this.playbackFallbackTimer) {
      clearTimeout(this.playbackFallbackTimer);
      this.playbackFallbackTimer = null;
    }
  }

  clearUtteranceFlushTimer() {
    if (this.utteranceFlushTimer) {
      clearTimeout(this.utteranceFlushTimer);
      this.utteranceFlushTimer = null;
    }
  }

  flushPendingUtterance() {
    this.clearUtteranceFlushTimer();
    if (this.ended || !this.pendingUtterance || this.isProcessingTurn) return;
    const utterance = this.pendingUtterance;
    const sttMs = this.utteranceStartedAt
      ? Date.now() - this.utteranceStartedAt
      : null;
    this.pendingUtterance = "";
    this.utteranceStartedAt = null;
    this.processUserTurn(utterance, sttMs);
  }

  enterListeningMode() {
    if (this.pendingEndResolve) {
      const resolve = this.pendingEndResolve;
      this.pendingEndResolve = null;
      resolve();
      return;
    }
    if (this.ended || this.ending || this.isProcessingTurn) return;
    this.clearPlaybackFallbackTimer();
    this.setStatus(CALL_STATUS.LISTENING);
    this.scheduleSilenceTimer();
  }

  schedulePlaybackFallback(text = "") {
    this.clearPlaybackFallbackTimer();
    // Estimate max audio duration generously so call never gets stuck in "speaking"
    const estMs = Math.max(5000, Math.min(25000, text.length * 95 + 4000));
    this.playbackFallbackTimer = setTimeout(() => {
      if (!this.ended && this.status === CALL_STATUS.SPEAKING) {
        this.enterListeningMode();
      }
    }, estMs);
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

      const audioSent = await this.speakSystemLine(checkInText, {
        recordInContents: false,
      });
      if (!this.ended && !audioSent) {
        this.enterListeningMode();
      }
      return;
    }

    const goodbyeText =
      this.settings.language === "Hindi"
        ? "लगता है आप व्यस्त हैं। Aura Skincare को कॉल करने के लिए धन्यवाद, आपका दिन शुभ हो!"
        : this.settings.language === "Hinglish"
          ? "Lagta hai aap busy hain. Aura Skincare ko call karne ke liye thank you, take care!"
          : "It seems you are away, so I will end the call politely. Thank you for calling Aura Skincare!";

    await this.speakSystemLine(goodbyeText, { recordInContents: false });
    await this.end("silence_timeout");
  }

  async speakSystemLine(text, { recordInContents = false } = {}) {
    if (this.ended) return false;
    if (this.abortController) {
      this.abortController.abort();
    }
    this.abortController = new AbortController();
    this.addTranscript({
      type: "assistant",
      text,
      language: this.settings.language,
    });

    // Only append to Gemini contents if explicitly requested AND after a user turn
    // so contents always starts with role:"user" and stays alternating.
    if (
      recordInContents &&
      this.contents.length > 0 &&
      this.contents[this.contents.length - 1]?.role === "user"
    ) {
      this.contents.push({ role: "model", parts: [{ text }] });
    }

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
      this.schedulePlaybackFallback(text);
      return true;
    } catch (err) {
      if (err.name !== "AbortError") {
        this.send({
          type: "error",
          code: "TTS_FALLBACK",
          message: err.message,
        });
      }
      return false;
    }
  }

  openSttStream() {
    if (this.sttStream) {
      this.sttStream.close();
      this.sttStream = null;
    }

    try {
      this.sttStream = createDeepgramStream({
        language: this.settings.language,
        onSpeechStarted: () => {
          this.silenceCount = 0;
          this.clearSilenceTimer();
          if (!this.utteranceStartedAt) {
            this.utteranceStartedAt = Date.now();
          }
          // Do NOT blindly barge-in on raw VAD SpeechStarted — background noise
          // and speaker echo trigger it constantly. Real speech barge-in is handled
          // by the client energy gate (sustained loud speech) or actual STT words below.
        },
        onTranscript: (data) => this.handleSttTranscript(data),
        onUtteranceEnd: () => this.flushPendingUtterance(),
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

    this.openSttStream();
    warmFillerCache(this.settings.voiceId);

    const greeting = buildGreeting(this.settings);
    const audioSent = await this.speakSystemLine(greeting, {
      recordInContents: false,
    });

    // Only flip to listening immediately if no audio is playing;
    // otherwise playback.done (or fallback timer) starts listening & silence timer.
    if (!this.ended && !audioSent) {
      this.enterListeningMode();
    }
  }

  handleAudioChunk(chunk) {
    if (this.ended || !this.sttStream) return;
    this.sttStream.sendAudio(chunk);
  }

  handleBargeIn() {
    this.clearPlaybackFallbackTimer();
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
    this.isProcessingTurn = false;
    this.send({ type: "assistant.stop_audio" });
    this.setStatus(CALL_STATUS.LISTENING);
    this.scheduleSilenceTimer();
    logger.debug("Barge-in triggered; interrupted Aria", {
      callId: this.callId,
    });
  }

  handleSttTranscript({ text, isFinal, speechFinal, detectedLanguage }) {
    if (this.ended || this.ending) return;
    const cleanText = (text || "").trim();
    if (!cleanText) return;

    this.silenceCount = 0;
    this.clearSilenceTimer();

    // Only treat meaningful speech (>= 3 chars) as active speaking so faint
    // background noise never resets the flush timer forever.
    if (cleanText.length >= 3) {
      this.clearUtteranceFlushTimer();
    }

    // Only interrupt Aria from STT if Deepgram actually heard real words (not noise/echo)
    if (this.status === CALL_STATUS.SPEAKING && cleanText.length >= 3) {
      this.handleBargeIn();
    }

    if (detectedLanguage) {
      this.detectedLanguage = detectedLanguage.startsWith("hi")
        ? "Hindi"
        : "English";
    }

    if (!isFinal) {
      this.send({
        type: "transcript.partial",
        text: `${this.pendingUtterance} ${cleanText}`.trim(),
      });
      if (this.pendingUtterance && cleanText.length >= 3) {
        this.utteranceFlushTimer = setTimeout(() => {
          this.flushPendingUtterance();
        }, 1250);
      }
      return;
    }

    this.pendingUtterance = `${this.pendingUtterance} ${cleanText}`.trim();

    this.send({
      type: "transcript.partial",
      text: this.pendingUtterance,
    });

    if (speechFinal) {
      // Short 300ms grace window keeps quick breaths inside multi-line sentences
      this.utteranceFlushTimer = setTimeout(() => {
        this.flushPendingUtterance();
      }, 300);
      return;
    }

    // Safety net when Deepgram sends is_final=true with speech_final=false
    this.utteranceFlushTimer = setTimeout(() => {
      this.flushPendingUtterance();
    }, 1250);
  }

  async processUserTurn(userText, sttMs = null) {
    if (this.ended || this.ending || !userText?.trim()) return;

    this.clearSilenceTimer();
    this.clearUtteranceFlushTimer();
    this.silenceCount = 0;

    // Voice-triggered hangup: if the customer clearly asks to end/cut the call,
    // say a polite goodbye and actually terminate the call!
    if (isExplicitEndCallRequest(userText)) {
      this.ending = true;
      this.addTranscript({
        type: "user",
        text: userText.trim(),
        language: this.detectedLanguage,
        latency: sttMs !== null ? { sttMs } : null,
      });

      const goodbyeText =
        this.settings.language === "Hindi"
          ? "Aura Skincare को कॉल करने के लिए धन्यवाद! आपका दिन शुभ हो। नमस्ते!"
          : this.settings.language === "Hinglish"
            ? "Aura Skincare ko call karne ke liye thank you! Take care, bye!"
            : "Thank you for calling Aura Skincare! Have a wonderful day. Goodbye!";

      const audioSent = await this.speakSystemLine(goodbyeText, {
        recordInContents: false,
      });
      if (audioSent) {
        // Give the browser a moment to finish speaking goodbye before ending
        await new Promise((resolve) => {
          this.pendingEndResolve = resolve;
          setTimeout(resolve, 4200);
        });
        this.pendingEndResolve = null;
      }
      await this.end("customer_requested");
      return;
    }

    if (this.abortController) {
      this.abortController.abort();
    }
    this.abortController = new AbortController();
    this.isProcessingTurn = true;
    this.clearPlaybackFallbackTimer();
    this.setStatus(CALL_STATUS.THINKING);

    let turnResult = null;
    try {
      turnResult = await runAssistantTurn({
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
        if (turnResult?.handedOff) {
          this.ending = true;
          if (turnResult.audioSent) {
            await new Promise((resolve) => {
              this.pendingEndResolve = resolve;
              setTimeout(resolve, 4500);
            });
            this.pendingEndResolve = null;
          }
          await this.end("transferred_to_human");
        } else if (turnResult?.audioSent) {
          // Stay in "speaking" until client emits playback.done (or safety fallback fires)
          this.setStatus(CALL_STATUS.SPEAKING);
          this.schedulePlaybackFallback(turnResult.text);
        } else {
          this.enterListeningMode();
        }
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

    // Reconnect Deepgram STT live if manager changes language mid-call
    if (prev.language !== this.settings.language && !this.ended && this.sttStream) {
      this.openSttStream();
    }
    if (prev.voiceId !== this.settings.voiceId || prev.language !== this.settings.language) {
      warmFillerCache(this.settings.voiceId);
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
    this.clearPlaybackFallbackTimer();
    this.clearUtteranceFlushTimer();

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
