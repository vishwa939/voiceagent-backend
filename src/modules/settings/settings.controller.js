import {
  getSettings,
  resetSettings,
  updateSettings,
} from "./settings.service.js";
import { AVAILABLE_VOICES } from "../../core/config/constants.js";
import { AppError } from "../../core/errors/AppError.js";
import { synthesizeSpeech } from "../../providers/tts/sarvam.provider.js";

export const handleGetSettings = async (_req, res, next) => {
  try {
    const settings = await getSettings();
    res.json({ success: true, data: settings });
  } catch (err) {
    next(err);
  }
};

export const handleUpdateSettings = async (req, res, next) => {
  try {
    const settings = await updateSettings(req.body);
    res.json({ success: true, data: settings });
  } catch (err) {
    next(err);
  }
};

export const handleResetSettings = async (_req, res, next) => {
  try {
    const settings = await resetSettings();
    res.json({
      success: true,
      message: "Voice settings reset to default.",
      data: settings,
    });
  } catch (err) {
    next(err);
  }
};

export const handleVoicePreview = async (req, res, next) => {
  try {
    const { voiceId = "anushka", speed = 1.0, language = "English", text } =
      req.body || {};

    const validVoice = AVAILABLE_VOICES.find((v) => v.id === voiceId);
    if (!validVoice) {
      throw new AppError("Invalid voice selected.", 400, "INVALID_VOICE");
    }

    const previewText =
      text ||
      (language === "Hindi"
        ? "नमस्ते! मैं आर्या हूँ, Aura Skincare से। आपकी क्या मदद कर सकती हूँ?"
        : language === "Hinglish"
          ? "Hi! Main Aria hoon, Aura Skincare se. Aaj main aapki kya help kar sakti hoon?"
          : "Hi! I am Aria from Aura Skincare. How can I help you today?");

    const result = await synthesizeSpeech({
      text: previewText,
      voiceId,
      speed: Math.min(1.3, Math.max(0.7, Number(speed) || 1.0)),
      language,
    });

    res.json({
      success: true,
      data: {
        audioBase64: result.audioBase64,
        mimeType: result.mimeType,
        latencyMs: result.latencyMs,
        text: previewText,
      },
    });
  } catch (err) {
    next(err);
  }
};
