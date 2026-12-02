import { cloudflare } from "@cloudflare/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { fileURLToPath, URL } from "node:url";
import process from "node:process";

// Generate exact rules from the client bundle, not a wildcard that could
// accidentally mark an SPA fallback or unversioned public file immutable.
function immutableAssetHeaders(): Plugin {
  return {
    name: "endless-codex-immutable-assets",
    apply: "build",
    generateBundle(_options, bundle) {
      if (this.environment.name !== "client") return;
      const paths = Object.keys(bundle)
        .filter((path) =>
          /^assets\/[a-zA-Z0-9._-]+-[a-zA-Z0-9_-]{8}\.(?:js|css|woff2?|png|webp|svg|avif|jpg|jpeg)$/.test(
            path,
          ),
        )
        .sort();
      if (paths.length > 100)
        this.warn("Static header rule limit reached; additional assets retain revalidation");
      this.emitFile({
        type: "asset",
        fileName: "_headers",
        source: paths
          .slice(0, 100)
          .map((path) => "/" + path + "\n  Cache-Control: public, max-age=31536000, immutable\n")
          .join("\n"),
      });
    },
  };
}

export default defineConfig(({ command, isPreview }) => {
  // The default local dev server must never target production resources.
  if (command === "serve" && !isPreview) {
    process.env.CLOUDFLARE_ENV = "dev";
    process.env.CLOUDFLARE_VITE_FORCE_LOCAL = "true";
  }
  return {
    plugins: [react(), cloudflare(), tailwindcss(), immutableAssetHeaders()],
    server: {
      port: 5173,
      strictPort: true,
    },
    resolve: {
      alias: {
        "@": fileURLToPath(new URL("./src", import.meta.url)),
      },
    },
  };
});
