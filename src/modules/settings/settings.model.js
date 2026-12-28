import mongoose from "mongoose";
import {
  DEFAULT_SETTINGS,
  LANGUAGES,
  REPLY_LENGTHS,
  TONES,
} from "../../core/config/constants.js";

const settingsSchema = new mongoose.Schema(
  {
    key: {
      type: String,
      unique: true,
      default: DEFAULT_SETTINGS.key,
    },
    speed: {
      type: Number,
      min: 0.7,
      max: 1.3,
      default: DEFAULT_SETTINGS.speed,
    },
    tone: {
      type: String,
      enum: TONES,
      default: DEFAULT_SETTINGS.tone,
    },
    voiceId: {
      type: String,
      default: DEFAULT_SETTINGS.voiceId,
    },
    language: {
      type: String,
      enum: LANGUAGES,
      default: DEFAULT_SETTINGS.language,
    },
    replyLength: {
      type: String,
      enum: REPLY_LENGTHS,
      default: DEFAULT_SETTINGS.replyLength,
    },
    customInstructions: {
      type: String,
      default: DEFAULT_SETTINGS.customInstructions,
      maxlength: 1000,
    },
  },
  { timestamps: true }
);

export const Settings = mongoose.model("Settings", settingsSchema);
