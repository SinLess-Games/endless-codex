import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { fileURLToPath, URL } from "node:url";
import process from "node:process";
import { existsSync, readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { readLoopbackAuthOrigin } from "./src/worker/lib/auth/preview-origin";

// Use only the Worker auth origin to choose the dev listener. Never expose
// the rest of .dev.vars to Vite's client environment.
function localAuthListener() {
  const devVars = new URL(".dev.vars.dev", import.meta.url);
  const fallback = new URL(".dev.vars", import.meta.url);
  const file = existsSync(devVars) ? devVars : fallback;
  if (!existsSync(file)) return undefined;
  const origin = readLoopbackAuthOrigin(
    parseEnv(readFileSync(file, "utf8")).AUTH_OAUTH_PREVIEW_ORIGIN,
  );
  if (!origin) return undefined;
  const url = new URL(origin);
  if (url.protocol !== "http:" || !url.port) return undefined;
  return { host: url.hostname.replace(/^\[|\]$/g, ""), port: Number(url.port) };
}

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

export default defineConfig(async ({ command, isPreview }) => {
  const localDev = command === "serve" && !isPreview;
  const listener = localDev ? localAuthListener() : undefined;
  const frontendOnly = localDev && process.env.EC_DEV_FRONTEND_ONLY === "1";
  const workerPort = process.env.EC_DEV_HONO_PORT ?? "8788";
  if (
    frontendOnly &&
    (!/^\d{1,5}$/.test(workerPort) || Number(workerPort) < 1 || Number(workerPort) > 65535)
  ) {
    throw new Error("EC_DEV_HONO_PORT must be a TCP port (1–65535)");
  }
  // The default local dev server must never target production resources.
  if (localDev) {
    process.env.CLOUDFLARE_ENV = "dev";
    process.env.CLOUDFLARE_VITE_FORCE_LOCAL = "true";
    // Miniflare reads this when it loads and forwards the OS roots to workerd.
    // Preserve an explicitly configured CA bundle and keep TLS verification on.
    if (!process.env.NODE_EXTRA_CA_CERTS && existsSync("/etc/NIXOS")) {
      const bundle = process.env.NIX_SSL_CERT_FILE ?? "/etc/ssl/certs/ca-certificates.crt";
      if (existsSync(bundle)) process.env.NODE_EXTRA_CA_CERTS = bundle;
    }
  }
  const cloudflare = frontendOnly
    ? undefined
    : (await import("@cloudflare/vite-plugin")).cloudflare;
  return {
    plugins: [
      react(),
      ...(cloudflare ? [cloudflare()] : []),
      tailwindcss(),
      immutableAssetHeaders(),
    ],
    cacheDir: frontendOnly ? "node_modules/.vite-frontend" : "node_modules/.vite",
    server: {
      host: listener?.host,
      port: listener?.port ?? 5173,
      strictPort: true,
      proxy: frontendOnly
        ? {
            "^/api(?:/|$)": {
              target: `http://127.0.0.1:${workerPort}`,
              // Preserve the browser origin for OAuth redirects and CSRF checks.
              changeOrigin: false,
            },
          }
        : undefined,
    },
    resolve: {
      alias: {
        "@": fileURLToPath(new URL("./src", import.meta.url)),
      },
    },
  };
});
