# ADR-012: Tauri multi-platform shell

**Status:** Accepted. The desktop shell is configured. Mobile targets are declared in the crate and are not generated in this tree.

## Context

The UI is a Vite React app. Packaged clients need a native shell that loads that frontend and calls the hosted API. `src-tauri` is a Tauri 2 crate (`tauri` 2.12.7, `rust-version` 1.90). The web app is not a Tauri target. The Worker serves it as static assets.

## Decision

Use one Tauri 2 shell for desktop and mobile, and keep the browser build as the web client.

- `src-tauri/tauri.conf.json` sets the desktop window, `bundle.targets` to `"all"`, and `bundle.android.debugApplicationIdSuffix` to `.debug`. `frontendDist` is `../dist/client`. `devUrl` is `http://localhost:5173`. There is no iOS-specific key in that file.
- `src-tauri/src/lib.rs` marks `run` with `#[cfg_attr(mobile, tauri::mobile_entry_point)]`, the Tauri entry used for iOS and Android builds. `Cargo.toml` sets `crate-type` to `staticlib`, `cdylib`, and `rlib` so that entry can link. `src-tauri/src/main.rs` is the desktop binary and calls `app_lib::run()`.
- No `gen/android` or `gen/apple` project is checked in.
- The production CSP `connect-src` allows `'self'`, `ipc:`, `http://ipc.localhost`, and `https://endless-codex.com`.
- `SUPPORTED_TAURI_ORIGINS` in `src/shared/constants/application.ts` is `tauri://localhost` and `http://tauri.localhost`. CORS and the origin guard allow those origins. `isTauri()` in `src/ui/lib/trpc.ts` sends packaged clients to `https://endless-codex.com/api/v1/trpc`; Vite development builds use the same-origin local API.

## Consequences

Web traffic stays a normal browser load of the Worker assets. Desktop builds, and iOS or Android builds after the native projects are generated, share the frontend bundle and the hosted API. The CSP entry for the production origin does not configure cookies or tokens. Each WebView origin still has to be checked on a real packaged build before desktop or mobile release. The local Chromium simulation uses the exact configured CSP and a desktop origin but does not establish native WebView compatibility.

## Implementation scope

Shell configuration, the desktop binary, and the mobile entry point are in the repo. Store packaging, signing, and generated Xcode or Gradle projects are not.
