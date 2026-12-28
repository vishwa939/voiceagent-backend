import WebSocket from "ws";
import { env } from "../../core/config/env.js";
import { AppError } from "../../core/errors/AppError.js";
import { logger } from "../../core/utils/logger.js";

const buildDeepgramUrl = (language = "Auto-detect") => {
  const params = new URLSearchParams({
    model: env.deepgramModel,
    encoding: "linear16",
    sample_rate: "16000",
    channels: "1",
    punctuate: "true",
    interim_results: "true",
    endpointing: "900",
    utterance_end_ms: "1800",
    vad_events: "true",
  });

  if (language === "Hindi") {
    params.set("language", "hi");
  } else if (language === "English") {
    params.set("language", "en-IN");
  } else {
    // Auto-detect / Hinglish works best with multi-language mode on supported models
    params.set("language", "multi");
  }

  return `wss://api.deepgram.com/v1/listen?${params.toString()}`;
};

export const createDeepgramStream = ({
  language = "Auto-detect",
  onTranscript,
  onSpeechStarted,
  onUtteranceEnd,
  onError,
  onClose,
}) => {
  if (!env.deepgramApiKey) {
    throw new AppError(
      "Deepgram API key is missing on the server.",
      503,
      "STT_NOT_CONFIGURED"
    );
  }

  const url = buildDeepgramUrl(language);
  const socket = new WebSocket(url, {
    headers: {
      Authorization: `Token ${env.deepgramApiKey}`,
    },
  });

  let closed = false;
  let keepAliveTimer = null;

  socket.on("open", () => {
    logger.info("Deepgram STT stream opened", { language });
    keepAliveTimer = setInterval(() => {
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: "KeepAlive" }));
      }
    }, 8000);
  });

  socket.on("message", (raw) => {
    try {
      const data = JSON.parse(raw.toString());

      if (data.type === "SpeechStarted") {
        onSpeechStarted?.();
        return;
      }

      if (data.type === "UtteranceEnd") {
        onUtteranceEnd?.();
        return;
      }

      if (data.type === "Results") {
        const alt = data.channel?.alternatives?.[0];
        const transcript = (alt?.transcript || "").trim();
        if (!transcript) return;

        onTranscript?.({
          text: transcript,
          isFinal: Boolean(data.is_final),
          speechFinal: Boolean(data.speech_final),
          detectedLanguage: data.channel?.detected_language || null,
        });
      }
    } catch (err) {
      logger.warn("Failed to parse Deepgram message", { error: err.message });
    }
  });

  socket.on("error", (err) => {
    logger.error("Deepgram STT stream error", { error: err.message });
    onError?.(
      new AppError(
        `Speech-to-text connection failed: ${err.message}`,
        502,
        "STT_ERROR"
      )
    );
  });

  socket.on("close", (code, reason) => {
    closed = true;
    if (keepAliveTimer) {
      clearInterval(keepAliveTimer);
      keepAliveTimer = null;
    }
    logger.info("Deepgram STT stream closed", {
      code,
      reason: reason?.toString() || "",
    });
    onClose?.();
  });

  return {
    sendAudio(buffer) {
      if (!closed && socket.readyState === WebSocket.OPEN) {
        socket.send(buffer);
      }
    },
    close() {
      if (closed) return;
      closed = true;
      if (keepAliveTimer) {
        clearInterval(keepAliveTimer);
        keepAliveTimer = null;
      }
      if (socket.readyState === WebSocket.OPEN) {
        try {
          socket.send(JSON.stringify({ type: "CloseStream" }));
        } catch {
          // ignore close send failure
        }
      }
      socket.close();
    },
  };
};
