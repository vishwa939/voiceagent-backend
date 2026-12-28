import { Settings } from "./settings.model.js";
import {
  AVAILABLE_VOICES,
  DEFAULT_SETTINGS,
  LANGUAGES,
  POLICY_CONFLICT_PATTERNS,
  REPLY_LENGTHS,
  TONES,
} from "../../core/config/constants.js";
import { AppError } from "../../core/errors/AppError.js";

export const detectPolicyConflicts = (customInstructions = "") => {
  if (!customInstructions.trim()) return [];
  return POLICY_CONFLICT_PATTERNS.filter(({ pattern }) =>
    pattern.test(customInstructions)
  ).map(({ message }) => message);
};

export const sanitizeSettingsInput = (input = {}) => {
  const updates = {};

  if (input.speed !== undefined) {
    const speed = Number(input.speed);
    if (!Number.isFinite(speed) || speed < 0.7 || speed > 1.3) {
      throw new AppError(
        "Speed must be a number between 0.7 and 1.3.",
        400,
        "INVALID_SPEED"
      );
    }
    updates.speed = Number(speed.toFixed(2));
  }

  if (input.tone !== undefined) {
    if (!TONES.includes(input.tone)) {
      throw new AppError(
        `Tone must be one of: ${TONES.join(", ")}.`,
        400,
        "INVALID_TONE"
      );
    }
    updates.tone = input.tone;
  }

  if (input.voiceId !== undefined) {
    const validVoice = AVAILABLE_VOICES.some((v) => v.id === input.voiceId);
    if (!validVoice) {
      throw new AppError(
        `Voice must be one of: ${AVAILABLE_VOICES.map((v) => v.id).join(", ")}.`,
        400,
        "INVALID_VOICE"
      );
    }
    updates.voiceId = input.voiceId;
  }

  if (input.language !== undefined) {
    if (!LANGUAGES.includes(input.language)) {
      throw new AppError(
        `Language must be one of: ${LANGUAGES.join(", ")}.`,
        400,
        "INVALID_LANGUAGE"
      );
    }
    updates.language = input.language;
  }

  if (input.replyLength !== undefined) {
    if (!REPLY_LENGTHS.includes(input.replyLength)) {
      throw new AppError(
        `Reply length must be one of: ${REPLY_LENGTHS.join(", ")}.`,
        400,
        "INVALID_REPLY_LENGTH"
      );
    }
    updates.replyLength = input.replyLength;
  }

  if (input.customInstructions !== undefined) {
    if (typeof input.customInstructions !== "string") {
      throw new AppError(
        "Custom instructions must be text.",
        400,
        "INVALID_CUSTOM_INSTRUCTIONS"
      );
    }
    updates.customInstructions = input.customInstructions.trim().slice(0, 1000);
  }

  return updates;
};

export const getSettings = async () => {
  let doc = await Settings.findOne({ key: DEFAULT_SETTINGS.key }).lean();
  if (!doc) {
    const created = await Settings.create(DEFAULT_SETTINGS);
    doc = created.toObject();
  }
  return {
    ...doc,
    availableVoices: AVAILABLE_VOICES,
    policyWarnings: detectPolicyConflicts(doc.customInstructions),
  };
};

export const updateSettings = async (input) => {
  const updates = sanitizeSettingsInput(input);
  const doc = await Settings.findOneAndUpdate(
    { key: DEFAULT_SETTINGS.key },
    { $set: updates },
    { new: true, upsert: true, runValidators: true }
  ).lean();

  return {
    ...doc,
    availableVoices: AVAILABLE_VOICES,
    policyWarnings: detectPolicyConflicts(doc.customInstructions),
  };
};

export const resetSettings = async () => {
  const doc = await Settings.findOneAndUpdate(
    { key: DEFAULT_SETTINGS.key },
    { $set: DEFAULT_SETTINGS },
    { new: true, upsert: true }
  ).lean();

  return {
    ...doc,
    availableVoices: AVAILABLE_VOICES,
    policyWarnings: [],
  };
};
