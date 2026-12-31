import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { companionPlugin } from "./server/companion-plugin.js";

export default defineConfig({
  plugins: [react(), tailwindcss(), companionPlugin()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  server: {
    host: "127.0.0.1",
    port: 4317,
    strictPort: true,
  },
});
