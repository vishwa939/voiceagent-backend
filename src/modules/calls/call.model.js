import mongoose from "mongoose";
import {
  CUSTOMER_INTENTS,
  RESOLUTION_STATUSES,
  SENTIMENTS,
} from "../../core/config/constants.js";

const transcriptItemSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ["user", "assistant", "system", "tool", "setting_change"],
      required: true,
    },
    text: { type: String, default: "" },
    timestamp: { type: String, required: true },
    language: { type: String, default: null },
    latency: {
      sttMs: { type: Number, default: null },
      llmMs: { type: Number, default: null },
      ttsMs: { type: Number, default: null },
      totalMs: { type: Number, default: null },
    },
    meta: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { _id: false }
);

const qaCheckSchema = new mongoose.Schema(
  {
    id: { type: String, required: true },
    category: { type: String, enum: ["code", "llm"], required: true },
    label: { type: String, required: true },
    passed: { type: Boolean, required: true },
    score: { type: Number, required: true },
    maxScore: { type: Number, required: true },
    evidence: { type: String, default: "" },
    quotedLine: { type: String, default: "" },
  },
  { _id: false }
);

const callRecordSchema = new mongoose.Schema(
  {
    call_id: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    customer_intent: {
      type: String,
      enum: CUSTOMER_INTENTS,
      default: "GENERAL_INQUIRY",
    },
    order_id: {
      type: String,
      default: null,
    },
    customer_verified: {
      type: Boolean,
      default: false,
    },
    resolution_status: {
      type: String,
      enum: RESOLUTION_STATUSES,
      default: "UNRESOLVED",
    },
    tools_used: {
      type: [String],
      default: [],
    },
    handed_off_to_human: {
      type: Boolean,
      default: false,
    },
    language: {
      type: String,
      default: "English",
    },
    customer_sentiment: {
      type: String,
      enum: SENTIMENTS,
      default: "NEUTRAL",
    },
    voice_settings: {
      speed: { type: Number, default: 1.0 },
      tone: { type: String, default: "Friendly" },
      reply_length: { type: String, default: "Short" },
      voice_id: { type: String, default: "anushka" },
      language: { type: String, default: "Auto-detect" },
    },
    call_summary: {
      type: String,
      default: "",
    },
    transcript: {
      type: [transcriptItemSchema],
      default: [],
    },
    tool_events: {
      type: [mongoose.Schema.Types.Mixed],
      default: [],
    },
    handoff_payload: {
      type: mongoose.Schema.Types.Mixed,
      default: null,
    },
    quality_score: {
      overall: { type: Number, default: 0 },
      code_score: { type: Number, default: 0 },
      llm_score: { type: Number, default: 0 },
      grade: { type: String, default: "N/A" },
      checks: { type: [qaCheckSchema], default: [] },
      quoted_violations: { type: [String], default: [] },
      summary: { type: String, default: "" },
    },
    started_at: { type: Date, default: Date.now },
    ended_at: { type: Date, default: Date.now },
    duration_seconds: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export const CallRecord = mongoose.model("CallRecord", callRecordSchema);
