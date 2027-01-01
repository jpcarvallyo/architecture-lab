import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { handleCompanionNode, sendCompanionFailure } from "./companion-node.ts";

export function companionPlugin(): Plugin {
  const attach = (server: { middlewares: { use: (handler: (request: IncomingMessage, response: ServerResponse, next: () => void) => void) => void } }) => {
    server.middlewares.use((request, response, next) => {
      if (!request.url?.startsWith("/api/companion") && !request.url?.startsWith("/api/lesson-grade")) {
        next();
        return;
      }
      void handleCompanionNode(request, response).catch(() => sendCompanionFailure(response));
    });
  };
  return {
    name: "architecture-lab-companion",
    configureServer: attach,
    configurePreviewServer: attach,
  };
}
