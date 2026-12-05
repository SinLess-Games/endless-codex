import { fileURLToPath, URL } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      // Node harness only: the actual Durable Object runs in Cloudflare Workers.
      "cloudflare:workers": fileURLToPath(
        new URL("./tests/helpers/cloudflare-workers-node.ts", import.meta.url),
      ),
    },
  },
  test: {
    environment: "node",
    coverage: {
      provider: "v8",
      // All backend/shared implementation plus the frontend transport/policy
      // modules. UI rendering and the native shell are separate test gates.
      include: [
        "src/worker/**/*.ts",
        "src/shared/**/*.ts",
        "src/lib/observability/**/*.ts",
        "src/ui/lib/trpc.ts",
        "src/ui/public/routes.ts",
      ],
      reporter: ["text", "json-summary", "html"],
      thresholds: { statements: 80, functions: 80, lines: 80, branches: 75 },
    },
    include: ["tests/unit/foundation/**/*.test.ts", "tests/integration/api/**/*.test.ts"],
  },
});
