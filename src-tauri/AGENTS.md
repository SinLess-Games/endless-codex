# Tauri 2 packaging instructions

These instructions apply inside `src-tauri/` in addition to the root [AGENTS.md](../AGENTS.md). The desktop and mobile builds share this Rust application and the Vite frontend. There is no separate mobile backend or native API server.

## Build targets

- Windows x64: build on Windows and bundle NSIS `.exe` and MSI `.msi`.
- Linux x64: build on Linux with WebKitGTK 4.1 and bundle `.deb` and AppImage.
- macOS: build on macOS, including both `aarch64-apple-darwin` and `x86_64-apple-darwin` to produce a universal DMG. iOS is not a desktop platform.
- Android: `tauri android init` generates `gen/android`; a debug-signed ARM64 APK is for device testing only. Google Play distribution uses a separately configured release signing key and AAB.
- iOS: `tauri ios init` generates `gen/apple` on macOS with full Xcode and CocoaPods. Simulator builds do not establish that an iPhone-installable IPA exists. iPhone/TestFlight/App Store delivery requires an Apple Developer team, a certificate and provisioning profile.

The `.github/workflows/tauri-packages.yml` workflow builds unsigned desktop bundles, a debug Android APK, and an unsigned iOS simulator target only when a GitHub release (including a prerelease) is published. The workflow checks out the release tag's commit. It retains short-lived workflow artifacts. The separate `tauri-release-assets.yml` workflow may attach explicitly runtime-verified test assets to an existing published prerelease after all five platform jobs pass. It never creates a release, publishes stable unsigned packages, deploys or uploads to stores. Read [packaging runbook](../docs/operations/tauri-packaging.md) for local commands and signing requirements.

## App and security boundaries

- Keep `src-tauri/tauri.conf.json` identifier `com.sinlessgames.endlesscodex` and the packaged `frontendDist` path aligned with `dist/client` unless a reviewed migration changes the application identity or asset layout.
- Inspect `src-tauri/capabilities/default.json` before introducing native plugins. Request only the minimum Tauri capabilities; do not add filesystem, shell, OS, or network permissions merely to make CI pass.
- The packaged frontend calls the hosted HTTPS tRPC API. Check the actual WebView Origin and `connect-src` policy for each target; an allowed CORS origin is **not** authentication.
- Do not commit mobile signing credentials, Android keystores, `keystore.properties`, Apple provisioning profiles, certificates, or personal developer identifiers. Put secrets in the platform's secure credential store or approved CI secret mechanism only after explicit owner authorization.
- Generated native projects may later need reviewed, committed customizations. Do not silently overwrite a customized `gen/android` or `gen/apple` project with `init --force`.

## Verification

Before claiming support for a target, verify the exact native bundle exists, inspect its contents and signing state, and install/launch it on the target OS or device. A green Vite build, `cargo check`, dry run, simulator compile or untested GitHub Actions YAML is **not** sufficient.

Record per-platform evidence for build, install, launch, hosted API/CORS behavior, upgrade paths and signing. Distinguish test/debug binaries from public distributions. Review the current Tauri 2 documentation and platform prerequisites before changing mobile or packaging configuration.

No release, signing-service activation, deployment or distribution without the owner's explicit approval.
