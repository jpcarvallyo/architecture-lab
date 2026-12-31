import { handleCompanionHttp } from "../server/companion-runtime.ts";

async function respond(request: Request): Promise<Response> {
  const body = request.method === "POST" ? await request.text() : "";
  const headers: Record<string, string | undefined> = {};
  request.headers.forEach((value, key) => {
    headers[key] = value;
  });
  const result = await handleCompanionHttp({
    method: request.method,
    url: new URL(request.url).pathname,
    headers,
    body,
  });
  return Response.json(result.body, {
    status: result.status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function GET(request: Request): Promise<Response> {
  return respond(request);
}

export async function POST(request: Request): Promise<Response> {
  return respond(request);
}
