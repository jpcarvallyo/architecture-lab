import type { IncomingMessage, ServerResponse } from "node:http";
import { companionLimitsFromEnv } from "./companion-limits.ts";
import { handleCompanionHttp } from "./companion-runtime.ts";

function send(response: ServerResponse, status: number, body: unknown) {
  response.statusCode = status;
  response.setHeader("Content-Type", "application/json");
  response.setHeader("Cache-Control", "private, no-store");
  response.end(JSON.stringify(body));
}

function readBody(request: IncomingMessage, maxBodyBytes: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    request.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > maxBodyBytes) {
        reject(new Error("too-large"));
        request.destroy();
        return;
      }
      chunks.push(chunk);
    });
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

function headersOf(request: IncomingMessage): Record<string, string | undefined> {
  const headers: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(request.headers)) {
    headers[key] = Array.isArray(value) ? value[0] : value;
  }
  return headers;
}

export async function handleCompanionNode(request: IncomingMessage, response: ServerResponse): Promise<void> {
  const limits = companionLimitsFromEnv();
  let body = "";
  try {
    body = request.method === "POST" ? await readBody(request, limits.maxBodyBytes) : "";
  } catch {
    send(response, 413, { error: "Companion request is too large." });
    return;
  }
  const result = await handleCompanionHttp({
    method: request.method ?? "GET",
    url: request.url ?? "",
    headers: headersOf(request),
    body,
  });
  send(response, result.status, result.body);
}

export function sendCompanionFailure(response: ServerResponse): void {
  if (!response.headersSent) send(response, 500, { error: "Companion request failed." });
}
