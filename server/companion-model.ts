import type { CompanionMessage, CompanionModel } from "./companion-handler.ts";

export type { CompanionMessage, CompanionModel };

function openaiCompanionModel(key: string): CompanionModel {
  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
  return {
    id: "openai-compatible",
    async complete(messages: CompanionMessage[], options) {
      const upstream = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ model, messages, max_tokens: options.maxOutputTokens }),
        signal: options.signal,
      });
      if (!upstream.ok) throw new Error("The model provider did not return an answer.");
      const payload = (await upstream.json()) as { choices?: Array<{ message?: { content?: string } }> };
      return payload.choices?.[0]?.message?.content ?? "";
    },
  };
}

export function configuredCompanionModel(): CompanionModel | null {
  if (process.env.COMPANION_PROVIDER_CALLS !== "authorized") return null;
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  return openaiCompanionModel(key);
}

export function configuredLessonGradeModel(): CompanionModel | null {
  if (process.env.COMPANION_PROVIDER_CALLS !== "authorized") return null;
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  return openaiCompanionModel(key);
}
