import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import reactHooks from "eslint-plugin-react-hooks";
import reactRefresh from "eslint-plugin-react-refresh";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";

export default defineConfig(
  // ============================================================
  // Global ignores
  // ============================================================
  globalIgnores([
    "**/node_modules/**",
    "**/dist/**",
    "**/build/**",
    "**/coverage/**",
    "**/.cache/**",
    "**/.vite/**",
    "**/.wrangler/**",
    "**/.turbo/**",
    "**/target/**",
    "**/gen/**",
    "**/.output/**",
    "**/.temp/**",
    "**/playwright-report/**",
    "**/test-results/**",
    "**/*.tsbuildinfo",
    "worker-configuration.d.ts",
  ]),

  // ============================================================
  // JavaScript
  // ============================================================
  {
    name: "endless-codex/javascript",

    files: ["**/*.{js,mjs,cjs}"],

    extends: [js.configs.recommended],

    languageOptions: {
      ecmaVersion: "latest",
    },

    linterOptions: {
      reportUnusedDisableDirectives: "warn",
    },

    rules: {
      "no-debugger": "error",
      "no-var": "error",
      "prefer-const": "error",
      "no-duplicate-imports": "error",
      eqeqeq: ["error", "always"],
    },
  },

  // ============================================================
  // TypeScript
  // ============================================================
  {
    name: "endless-codex/typescript",

    files: ["**/*.{ts,tsx,mts,cts}"],

    extends: [js.configs.recommended, ...tseslint.configs.recommended],

    languageOptions: {
      ecmaVersion: "latest",
    },

    linterOptions: {
      reportUnusedDisableDirectives: "warn",
    },

    rules: {
      // --------------------------------------------------------
      // Code quality
      // --------------------------------------------------------
      "no-debugger": "error",
      "no-var": "error",
      "prefer-const": "error",
      "no-duplicate-imports": "error",
      eqeqeq: ["error", "always"],

      // --------------------------------------------------------
      // TypeScript
      // --------------------------------------------------------
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-non-null-assertion": "warn",

      "@typescript-eslint/consistent-type-imports": [
        "error",
        {
          prefer: "type-imports",
          fixStyle: "inline-type-imports",
        },
      ],

      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_",
          destructuredArrayIgnorePattern: "^_",
          ignoreRestSiblings: true,
        },
      ],

      "@typescript-eslint/ban-ts-comment": [
        "error",
        {
          "ts-expect-error": "allow-with-description",
          "ts-ignore": true,
          "ts-nocheck": true,
          "ts-check": false,
          minimumDescriptionLength: 10,
        },
      ],
    },
  },

  // ============================================================
  // Frontend: React, Vite, shadcn and Tauri webview
  // ============================================================
  {
    name: "endless-codex/frontend",

    files: [
      "src/ui/**/*.{ts,tsx}",
      "src/components/**/*.{ts,tsx}",
      "src/hooks/**/*.{ts,tsx}",
      "src/lib/**/*.{ts,tsx}",
    ],

    languageOptions: {
      globals: {
        ...globals.browser,
      },
    },

    rules: {
      "no-console": [
        "warn",
        {
          allow: ["warn", "error"],
        },
      ],

      // Prevent frontend code from importing backend runtime code.
      // Type-only imports remain permitted for tRPC.
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["node:*"],
              message: "Node.js APIs must not be imported into the frontend.",
            },
            {
              group: ["@/worker", "@/worker/**", "**/worker", "**/worker/**"],
              allowTypeImports: true,
              message:
                "Frontend code may only import types from the Worker. Use tRPC for runtime communication.",
            },
          ],
        },
      ],
    },
  },

  // ============================================================
  // React Hooks
  //
  // Use the official flat configuration so ESLint registers
  // the plugin and its recommended rules together.
  // ============================================================
  {
    name: "endless-codex/react-hooks",

    files: [
      "src/ui/**/*.{ts,tsx}",
      "src/components/**/*.{ts,tsx}",
      "src/hooks/**/*.{ts,tsx}",
      "src/lib/**/*.{ts,tsx}",
    ],

    extends: [reactHooks.configs.flat.recommended],

    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
    },
  },

  // ============================================================
  // React Fast Refresh
  // ============================================================
  {
    name: "endless-codex/react-refresh",

    files: [
      "src/ui/**/*.{ts,tsx}",
      "src/components/**/*.{ts,tsx}",
      "src/hooks/**/*.{ts,tsx}",
      "src/lib/**/*.{ts,tsx}",
    ],

    plugins: {
      "react-refresh": reactRefresh,
    },

    rules: {
      "react-refresh/only-export-components": [
        "warn",
        {
          allowConstantExport: true,
        },
      ],
    },
  },

  // ============================================================
  // shadcn UI components
  // ============================================================
  {
    name: "endless-codex/shadcn",

    files: ["src/components/ui/**/*.tsx"],

    rules: {
      // Generated shadcn components may export variant helpers
      // alongside React components.
      "react-refresh/only-export-components": "off",
    },
  },

  // ============================================================
  // Backend: Cloudflare Workers, Hono and tRPC
  // ============================================================
  {
    name: "endless-codex/worker",

    files: ["src/worker/**/*.{ts,tsx}"],

    languageOptions: {
      globals: {
        ...globals.worker,
      },
    },

    rules: {
      // Worker logs are useful for Cloudflare observability.
      "no-console": "off",

      // Prevent accidental usage of browser-only globals.
      "no-restricted-globals": [
        "error",
        {
          name: "window",
          message: "Cloudflare Workers do not have a browser window.",
        },
        {
          name: "document",
          message: "Cloudflare Workers do not have a browser DOM.",
        },
        {
          name: "localStorage",
          message: "Use an appropriate Worker storage binding instead.",
        },
        {
          name: "sessionStorage",
          message: "Use an appropriate server-side session mechanism instead.",
        },
      ],
    },
  },

  // Shared modules may import Zod, other shared modules, and the package version.
  {
    name: "endless-codex/shared-boundary",
    files: ["src/shared/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              regex:
                "^(?!(?:zod|@/shared(?:/[A-Za-z0-9_.-]+)+|\\./[A-Za-z0-9_.-]+|\\.\\./\\.\\./\\.\\./package\\.json)$).+",
              message: "Shared modules may import only Zod, @/shared modules and package metadata.",
            },
          ],
        },
      ],
      "no-restricted-globals": [
        "error",
        "window",
        "document",
        "localStorage",
        "sessionStorage",
        "process",
        "navigator",
        "fetch",
        "crypto",
        "console",
        "Buffer",
      ],
      "no-restricted-syntax": [
        "error",
        {
          selector: "ImportExpression",
          message: "Use static shared imports so boundaries can be checked.",
        },
        {
          selector: "TSImportEqualsDeclaration",
          message: "Use standard shared ES module imports.",
        },
        {
          selector: "CallExpression[callee.name='require']",
          message: "Use standard shared ES module imports.",
        },
      ],
    },
  },
  {
    name: "endless-codex/worker-import-boundary",
    files: ["src/worker/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@/ui",
                "@/ui/**",
                "@/components",
                "@/components/**",
                "@/hooks",
                "@/hooks/**",
                "@/lib",
                "@/lib/**",
                "**/ui",
                "**/ui/**",
                "**/components",
                "**/components/**",
                "**/hooks",
                "**/hooks/**",
                "react",
                "react/**",
                "react-dom",
                "react-dom/**",
                "@tauri-apps/*",
                "@tauri-apps/**",
                "@tanstack/react-query",
                "@trpc/client",
                "@trpc/tanstack-react-query",
              ],
              message: "Worker runtime code must not depend on frontend modules.",
            },
            {
              regex: "^(?:\\.\\./)+lib(?:/|$)|^(?:\\.\\./)+src/lib(?:/|$)",
              message: "Use @/worker/lib or @/shared rather than frontend lib imports.",
            },
          ],
        },
      ],
    },
  },

  // ============================================================
  // Node.js tooling and configuration
  // ============================================================
  {
    name: "endless-codex/tooling",

    files: [
      "*.config.{js,ts,mjs,mts,cjs,cts}",
      "**/*.config.{js,ts,mjs,mts,cjs,cts}",
      "scripts/**/*.{js,ts,mjs,mts,cjs,cts}",
    ],

    languageOptions: {
      globals: {
        ...globals.node,
      },
    },

    rules: {
      "no-console": "off",
    },
  },

  // ============================================================
  // Testing: Vitest and Playwright
  // ============================================================
  {
    name: "endless-codex/testing",

    files: [
      "**/*.test.{js,ts,tsx}",
      "**/*.spec.{js,ts,tsx}",
      "**/__tests__/**/*.{js,ts,tsx}",
      "tests/**/*.{js,ts,tsx}",
      "e2e/**/*.{js,ts,tsx}",
    ],

    rules: {
      "no-console": "off",
    },
  },

  // ============================================================
  // TypeScript-specific testing overrides
  // ============================================================
  {
    name: "endless-codex/testing-typescript",

    files: [
      "**/*.test.{ts,tsx}",
      "**/*.spec.{ts,tsx}",
      "**/__tests__/**/*.{ts,tsx}",
      "tests/**/*.{ts,tsx}",
      "e2e/**/*.{ts,tsx}",
    ],

    rules: {
      "@typescript-eslint/no-non-null-assertion": "off",
    },
  },

  // ============================================================
  // Prettier compatibility
  // Must remain last.
  // ============================================================
  prettier,
);
