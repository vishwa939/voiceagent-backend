import dotenv from "dotenv";

dotenv.config();

const parseNumber = (value, fallback) => {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
};

export const env = {
  port: parseNumber(process.env.PORT, 5000),
  nodeEnv: process.env.NODE_ENV || "development",
  frontendUrl: process.env.FRONTEND_URL || "http://localhost:3000",

  mongodbUri:
    process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/aura_voice_agent",

  deepgramApiKey: process.env.DEEPGRAM_API_KEY || "",
  deepgramModel: process.env.DEEPGRAM_MODEL || "nova-2",

  geminiApiKey: process.env.GEMINI_API_KEY || "",
  geminiModel: process.env.GEMINI_MODEL || "gemini-2.5-flash",

  sarvamApiKey: process.env.SARVAM_API_KEY || "",
  sarvamTtsModel: process.env.SARVAM_TTS_MODEL || "bulbul:v3",

  silenceCheckinMs: parseNumber(process.env.SILENCE_CHECKIN_MS, 9000),
  silenceHangupMs: parseNumber(process.env.SILENCE_HANGUP_MS, 9000),
};

const isConfigured = (value) =>
  Boolean(value && value.trim() && !value.trim().startsWith("your_"));

export const getMissingProviders = () => {
  const missing = [];
  if (!isConfigured(env.deepgramApiKey)) missing.push("DEEPGRAM_API_KEY");
  if (!isConfigured(env.geminiApiKey)) missing.push("GEMINI_API_KEY");
  if (!isConfigured(env.sarvamApiKey)) missing.push("SARVAM_API_KEY");
  return missing;
};
