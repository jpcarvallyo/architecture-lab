import type { CompanionContext } from "./policy";

export async function modelCompanionAvailable(): Promise<boolean> {
  try {
    const response = await fetch("/api/companion/status");
    if (!response.ok) return false;
    const body = (await response.json()) as { configured?: boolean; authorized?: boolean };
    return Boolean(body.configured && body.authorized);
  } catch {
    return false;
  }
}

export async function requestModelReply(input: {
  message: string;
  history: Array<{ role: "user" | "assistant"; text: string }>;
  context: CompanionContext;
}): Promise<string | null> {
  try {
    const response = await fetch("/api/companion", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(input),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { reply?: string };
    return body.reply?.trim() || null;
  } catch {
    return null;
  }
}
