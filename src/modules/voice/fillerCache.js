import { synthesizeSpeech } from "../../providers/tts/sarvam.provider.js";
import { logger } from "../../core/utils/logger.js";

const FILLER_PHRASES = {
  English: "Sure, just a moment.",
  Hindi: "जी, एक सेकंड।",
  Hinglish: "Ek second, check karti hoon.",
};

// In-memory cache keyed by `${voiceId}:${lang}` -> { audioBase64, mimeType, text }
const cache = new Map();
const inflight = new Map();

const normalizeLangKey = (language = "Auto-detect") => {
  if (language === "Hindi") return "Hindi";
  if (language === "Hinglish") return "Hinglish";
  return "English";
};

export const getFillerAudio = async ({ voiceId = "priya", language = "English" }) => {
  const langKey = normalizeLangKey(language);
  const key = `${voiceId}:${langKey}`;

  if (cache.has(key)) {
    return cache.get(key);
  }

  if (inflight.has(key)) {
    return inflight.get(key);
  }

  const text = FILLER_PHRASES[langKey] || FILLER_PHRASES.English;

  const promise = synthesizeSpeech({
    text,
    voiceId,
    speed: 1.05,
    language: langKey,
  })
    .then((res) => {
      const entry = {
        audioBase64: res.audioBase64,
        mimeType: res.mimeType,
        text,
      };
      cache.set(key, entry);
      inflight.delete(key);
      logger.debug("Cached thinking filler clip", { key, latencyMs: res.latencyMs });
      return entry;
    })
    .catch((err) => {
      inflight.delete(key);
      logger.warn("Could not synthesize filler clip", { key, error: err.message });
      return null;
    });

  inflight.set(key, promise);
  return promise;
};

export const warmFillerCache = (voiceId = "priya") => {
  // Fire-and-forget warm up so the very first turn has a 0ms cached filler
  getFillerAudio({ voiceId, language: "English" });
  getFillerAudio({ voiceId, language: "Hinglish" });
  getFillerAudio({ voiceId, language: "Hindi" });
};
