import { env } from "../../core/config/env.js";
import { AppError } from "../../core/errors/AppError.js";

const SARVAM_TTS_ENDPOINT = "https://api.sarvam.ai/text-to-speech";

const DEVANAGARI_REGEX = /[\u0900-\u097F]/;

export const resolveSarvamLanguageCode = (language = "Auto-detect", text = "") => {
  if (language === "Hindi" || language === "Hinglish") return "hi-IN";
  if (language === "English") return "en-IN";
  if (DEVANAGARI_REGEX.test(text)) return "hi-IN";
  return "en-IN";
};

export const synthesizeSpeech = async ({
  text,
  voiceId = "priya",
  speed = 1.0,
  language = "Auto-detect",
  signal,
}) => {
  if (!env.sarvamApiKey) {
    throw new AppError(
      "Sarvam AI API key is missing on the server.",
      503,
      "TTS_NOT_CONFIGURED"
    );
  }

  const cleanText = (text || "").trim();
  if (!cleanText) {
    throw new AppError("Cannot synthesize empty text.", 400, "TTS_EMPTY_TEXT");
  }

  // Respect Sarvam's 500-char limit without cutting mid-word
  let ttsText = cleanText;
  if (ttsText.length > 500) {
    const slice = ttsText.slice(0, 500);
    const lastBoundary = Math.max(
      slice.lastIndexOf(". "),
      slice.lastIndexOf("। "),
      slice.lastIndexOf("? "),
      slice.lastIndexOf("! "),
      slice.lastIndexOf(" ")
    );
    ttsText = (lastBoundary > 200 ? slice.slice(0, lastBoundary + 1) : slice).trim();
  }

  const startedAt = Date.now();
  const targetLanguageCode = resolveSarvamLanguageCode(language, cleanText);
  const clampedPace = Math.min(1.3, Math.max(0.7, Number(speed) || 1.0));

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await fetch(SARVAM_TTS_ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "api-subscription-key": env.sarvamApiKey,
        },
        body: JSON.stringify({
          inputs: [ttsText],
          target_language_code: targetLanguageCode,
          speaker: voiceId,
          pace: clampedPace,
          pitch: 0,
          loudness: 1.5,
          speech_sample_rate: 22050,
          enable_preprocessing: true,
          model: env.sarvamTtsModel,
        }),
        signal,
      });

      if (!response.ok) {
        const errBody = await response.text();
        if (attempt === 0 && (response.status === 429 || response.status >= 500)) {
          await new Promise((r) => setTimeout(r, 400));
          continue;
        }
        throw new AppError(
          `Sarvam TTS error (${response.status}): ${errBody.slice(0, 200)}`,
          502,
          "TTS_ERROR"
        );
      }

      const payload = await response.json();
      const audioBase64 = payload?.audios?.[0];

      if (!audioBase64) {
        throw new AppError(
          "Sarvam TTS returned no audio data.",
          502,
          "TTS_EMPTY_AUDIO"
        );
      }

      return {
        audioBase64,
        mimeType: "audio/wav",
        latencyMs: Date.now() - startedAt,
        targetLanguageCode,
        voiceId,
        speed: clampedPace,
      };
    } catch (err) {
      if (err.name === "AbortError") {
        throw err;
      }
      if (err instanceof AppError) {
        throw err;
      }
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }
      throw new AppError(
        `Text-to-speech request failed: ${err.message}`,
        502,
        "TTS_ERROR"
      );
    }
  }
};
