export interface CompanionMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface CompanionModel {
  id: string;
  complete(messages: CompanionMessage[]): Promise<string>;
}

export function configuredCompanionModel(): CompanionModel | null {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return null;
  const model = process.env.OPENAI_MODEL || "gpt-4o-mini";
  return {
    id: "openai-compatible",
    async complete(messages) {
      const upstream = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ model, messages }),
      });
      if (!upstream.ok) throw new Error("The model provider did not return an answer.");
      const payload = (await upstream.json()) as { choices?: Array<{ message?: { content?: string } }> };
      return payload.choices?.[0]?.message?.content ?? "";
    },
  };
}
