import { version } from "../../../package.json";

export const APPLICATION_NAME = "Endless Codex";
export const SERVICE_NAME = "endless-codex";
export const APPLICATION_VERSION = version;
export const PRODUCTION_ORIGIN = "https://endless-codex.com";
export const DEVELOPMENT_ORIGIN = "https://dev.endless-codex.com";

/** Oldest desktop release currently supported by v1. Bump only for intentional incompatibility. */
export const MINIMUM_CLIENT_VERSION = "0.1.0" as const;

/** Tauri 2 packaged webview origins, not a substitute for authentication. */
export const SUPPORTED_TAURI_ORIGINS = ["tauri://localhost", "http://tauri.localhost"] as const;
