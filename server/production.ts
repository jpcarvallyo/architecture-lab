import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer } from "node:http";
import path from "node:path";
import { handleCompanionNode, sendCompanionFailure } from "./companion-node.ts";
import { setCompanionBindHost } from "./companion-runtime.ts";

const root = path.resolve(import.meta.dirname, "../dist");
const host = process.env.COMPANION_HOST || "127.0.0.1";
const port = Number(process.env.COMPANION_PORT || 4321);
setCompanionBindHost(host);

const types: Record<string, string> = {
  ".css": "text/css",
  ".html": "text/html",
  ".js": "text/javascript",
  ".json": "application/json",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

function safeFile(url: string): string | null {
  const pathname = decodeURIComponent(url.split("?")[0] || "/");
  const relative = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");
  const resolved = path.resolve(root, relative);
  if (!resolved.startsWith(root)) return null;
  if (existsSync(resolved) && statSync(resolved).isFile()) return resolved;
  const fallback = path.join(root, "index.html");
  return existsSync(fallback) ? fallback : null;
}

const server = createServer((request, response) => {
  void (async () => {
    const url = request.url ?? "/";
    if (url.startsWith("/api/companion") || url.startsWith("/api/lesson-grade")) {
      await handleCompanionNode(request, response);
      return;
    }
    const file = safeFile(url);
    if (!file) {
      response.statusCode = 404;
      response.end("Not found");
      return;
    }
    response.setHeader("Content-Type", types[path.extname(file)] ?? "application/octet-stream");
    createReadStream(file).pipe(response);
  })().catch(() => {
    sendCompanionFailure(response);
  });
});

server.listen(port, host, () => {
  console.log(`Architecture Lab listening on http://${host}:${port}`);
});
