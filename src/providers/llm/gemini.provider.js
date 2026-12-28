import { GoogleGenAI } from "@google/genai";
import { env } from "../../core/config/env.js";
import { AppError } from "../../core/errors/AppError.js";

let client = null;

const getClient = () => {
  if (!env.geminiApiKey) {
    throw new AppError(
      "Gemini API key is missing on the server.",
      503,
      "LLM_NOT_CONFIGURED"
    );
  }
  if (!client) {
    client = new GoogleGenAI({ apiKey: env.geminiApiKey });
  }
  return client;
};

export const generateTurn = async ({
  systemInstruction,
  contents,
  functionDeclarations = [],
  replyLength = "Short",
  temperature = 0.4,
}) => {
  const ai = getClient();
  const startedAt = Date.now();

  const config = {
    systemInstruction,
    temperature,
    maxOutputTokens: replyLength === "Detailed" ? 260 : 95,
    // Disable hidden thinking tokens on Gemini 2.5 Flash for real-time voice speed (< 1s)
    ...(env.geminiModel.includes("2.5")
      ? { thinkingConfig: { thinkingBudget: 0 } }
      : {}),
  };

  if (functionDeclarations.length > 0) {
    config.tools = [{ functionDeclarations }];
  }

  const isTransient = (err) =>
    /429|503|rate.?limit|quota|temporar|overloaded/i.test(err?.message || "");

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const response = await ai.models.generateContent({
        model: env.geminiModel,
        contents,
        config,
      });

      const candidateContent = response.candidates?.[0]?.content || null;

      return {
        text: (response.text || "").trim(),
        functionCalls: response.functionCalls || [],
        candidateContent,
        latencyMs: Date.now() - startedAt,
      };
    } catch (err) {
      if (attempt === 0 && isTransient(err)) {
        await new Promise((r) => setTimeout(r, 400));
        continue;
      }
      throw new AppError(
        `LLM generation failed: ${err.message}`,
        502,
        "LLM_ERROR"
      );
    }
  }
};

export const generateJson = async ({
  systemInstruction,
  prompt,
  temperature = 0.1,
  maxOutputTokens = 700,
}) => {
  const ai = getClient();
  const startedAt = Date.now();

  try {
    const response = await ai.models.generateContent({
      model: env.geminiModel,
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      config: {
        systemInstruction,
        temperature,
        maxOutputTokens,
        responseMimeType: "application/json",
      },
    });

    const raw = (response.text || "").trim();
    const parsed = raw ? JSON.parse(raw) : {};

    return {
      data: parsed,
      latencyMs: Date.now() - startedAt,
    };
  } catch (err) {
    throw new AppError(
      `LLM JSON generation failed: ${err.message}`,
      502,
      "LLM_JSON_ERROR"
    );
  }
};
