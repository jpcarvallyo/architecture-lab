import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin, ViteDevServer, PreviewServer } from "vite";
import { handleCompanionNode, sendCompanionFailure } from "./companion-node.ts";
import { setCompanionBindHost } from "./companion-runtime.ts";

export function companionPlugin(): Plugin {
  const attach = (server: ViteDevServer | PreviewServer) => {
    setCompanionBindHost(server.config.server.host ?? server.config.preview.host);
    server.middlewares.use((request: IncomingMessage, response: ServerResponse, next: () => void) => {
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
