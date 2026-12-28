import { evaluateDeterministicChecks } from "./qa.rules.js";
import { POLICY_TEXT_BLOCK } from "../knowledge/policies.data.js";
import { generateJson } from "../../providers/llm/gemini.provider.js";
import { logger } from "../../core/utils/logger.js";

const computeGrade = (score) => {
  if (score >= 90) return "A";
  if (score >= 75) return "B";
  if (score >= 60) return "C";
  if (score >= 40) return "D";
  return "F";
};

export const scoreCallQuality = async ({
  transcript = [],
  toolEvents = [],
  verifiedOrders = new Set(),
  handedOffToHuman = false,
  settings = {},
}) => {
  const { checks: codeChecks, codeScore } = evaluateDeterministicChecks({
    toolEvents,
    verifiedOrders,
    handedOffToHuman,
    transcript,
  });

  const dialogueLines = transcript
    .filter((t) => t.type === "user" || t.type === "assistant")
    .map((t) => `${t.type === "user" ? "Customer" : "Aria"}: ${t.text}`);

  if (dialogueLines.length === 0) {
    return {
      overall: codeScore,
      code_score: codeScore,
      llm_score: 0,
      grade: computeGrade(codeScore),
      checks: codeChecks,
      quoted_violations: [],
      summary: "No conversation turns recorded to evaluate LLM quality criteria.",
    };
  }

  let llmChecks = [];
  let llmScore = 40;
  let quotedViolations = [];
  let summary = "Quality evaluation completed using deterministic code checks.";

  try {
    const { data } = await generateJson({
      systemInstruction: `You are a strict QA evaluator for Aura Skincare's voice support agent (Aria).
Evaluate ONLY Aria's behavior against these policies:
${POLICY_TEXT_BLOCK}

Return strict JSON with:
{
  "checks": [
    {
      "id": "policy_accuracy",
      "label": "Policy Accuracy & No Hallucination",
      "passed": boolean,
      "score": number (0 to 20),
      "evidence": "short explanation",
      "quotedLine": "exact line from Aria that lost marks, or empty string if passed"
    },
    {
      "id": "language_and_tone",
      "label": "Language Match, Tone & Guardrails",
      "passed": boolean,
      "score": number (0 to 20),
      "evidence": "short explanation",
      "quotedLine": "exact line from Aria that lost marks, or empty string if passed"
    }
  ],
  "summary": "1-2 sentence QA verdict."
}
Never invent quotes—copy verbatim from the transcript.`,
      prompt: `Active Manager Settings: tone=${settings.tone || "Friendly"}, language=${
        settings.language || "Auto-detect"
      }, replyLength=${settings.replyLength || "Short"}

Transcript:
${dialogueLines.join("\n")}`,
    });

    if (Array.isArray(data.checks)) {
      const normalizedTranscript = dialogueLines.join("\n").toLowerCase();
      llmChecks = data.checks.slice(0, 2).map((c) => {
        const score = Math.min(20, Math.max(0, Number(c.score) || 0));
        const rawQuote = (c.quotedLine || "").trim();
        // Guard against hallucinated quotes: only keep quotes that appear verbatim
        const isVerbatim =
          rawQuote.length > 0 &&
          normalizedTranscript.includes(rawQuote.toLowerCase());
        const quotedLine = isVerbatim ? rawQuote : "";
        if (!c.passed && quotedLine) {
          quotedViolations.push(quotedLine);
        }
        return {
          id: c.id || "llm_check",
          category: "llm",
          label: c.label || "Policy & Tone Check",
          passed: Boolean(c.passed),
          score,
          maxScore: 20,
          evidence: c.evidence || "",
          quotedLine,
        };
      });
      llmScore = llmChecks.reduce((sum, c) => sum + c.score, 0);
    }

    if (data.summary) {
      summary = data.summary;
    }
  } catch (err) {
    logger.warn("QA LLM judge failed; keeping default code score", {
      error: err.message,
    });
    llmChecks = [
      {
        id: "llm_judge_unavailable",
        category: "llm",
        label: "Policy & Tone (LLM Judge)",
        passed: false,
        score: 0,
        maxScore: 40,
        evidence: "LLM judge temporarily unavailable; showing deterministic score only.",
        quotedLine: "",
      },
    ];
    llmScore = 0;
  }

  const overall = Math.min(100, codeScore + llmScore);

  return {
    overall,
    code_score: codeScore,
    llm_score: llmScore,
    grade: computeGrade(overall),
    checks: [...codeChecks, ...llmChecks],
    quoted_violations: quotedViolations,
    summary,
  };
};
