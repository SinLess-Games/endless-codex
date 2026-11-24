import type { Config } from "prettier";

/**
 * Shared formatting rules for Endless Codex.
 * https://prettier.io/docs/options
 */
const config = {
  printWidth: 100,
  tabWidth: 2,
  useTabs: false,
  semi: true,
  singleQuote: false,
  jsxSingleQuote: false,
  quoteProps: "as-needed",
  trailingComma: "all",
  bracketSpacing: true,
  bracketSameLine: false,
  arrowParens: "always",
  endOfLine: "lf",
  proseWrap: "preserve",
  embeddedLanguageFormatting: "auto",
  overrides: [
    {
      files: ["*.yaml", "*.yml"],
      options: {
        tabWidth: 2,
        singleQuote: true,
      },
    },
    {
      files: ["*.md", "*.mdx"],
      options: {
        proseWrap: "preserve",
        printWidth: 100,
      },
    },
  ],
} satisfies Config;

export default config;
