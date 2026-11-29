import { defineConfig, normalizePath } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../../", import.meta.url));
// An isolated local preview. No Worker plugin, public assets, or dotenv files.
export default defineConfig({
  root: fileURLToPath(new URL("../../tests/fixtures/ui/", import.meta.url)),
  envDir: false,
  envPrefix: "EC_LOCAL_PREVIEW_",
  publicDir: false,
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": fileURLToPath(new URL("../../src/", import.meta.url)) } },
  server: {
    host: "127.0.0.1",
    port: 5174,
    strictPort: true,
    fs: {
      strict: true,
      allow: [repo],
      deny: [
        "**/.env*",
        "**/.dev.vars*",
        "**/*.{crt,pem,key}",
        "**/.git/**",
        normalizePath(fileURLToPath(new URL("../../.wrangler/", import.meta.url))) + "**",
        "**/.env.production*",
      ],
    },
  },
});
