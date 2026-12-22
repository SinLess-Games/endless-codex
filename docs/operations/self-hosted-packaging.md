# GitHub-hosted Tauri package build and verification

This is the Phase 4 successor to the [Phase 3 packaging runbook](tauri-packaging.md). Use this document for the current runner matrix.

## Scope and current status

Endless Codex is one Tauri 2 application with a shared React/Vite frontend and a Cloudflare Worker-hosted API. In this repository **macOS is the Apple desktop target; iOS is the iPhone/iPad target**. The package workflow at [`.github/workflows/tauri-packages.yml`](../../.github/workflows/tauri-packages.yml) targets three platforms without creating a GitHub Release or deploying anything. A separate manual workflow attaches verified test assets to an existing published prerelease.

The Tauri config already has `bundle.active: true`, desktop icons, the `com.sinlessgames.endlesscodex` identifier and `frontendDist: ../dist/client`. The Rust library includes `#[cfg_attr(mobile, tauri::mobile_entry_point)]`. The Android native generated project is **not yet committed**; the workflow initializes it in the runner. Apple package jobs are disabled. This is a build pipeline, not proof of a tested mobile user experience.

**Intended build products:**

- **Windows desktop (x64):** NSIS setup `.exe` and WiX `.msi`.
- **Linux desktop (x64):** Debian `.deb` and AppImage.
- **Android phone/tablet (arm64):** debug-signed test `.apk` from CI, installable for development. A separately signed release `.aab` is required for Google Play.
- **Apple platforms:** macOS desktop packaging is removed from active CI; iOS is deferred because native builds require macOS/Xcode.

## GitHub Actions package check

The workflow runs only when a GitHub release (including a prerelease) is published, building the tagged commit. Ordinary pushes, pull requests, unpublished draft releases, and manual dispatches do not trigger it. It uses the pinned Node 22, pnpm 10.34.9, Rust 1.90 and the locked dependencies.

- Routes general CI, Linux packaging and Android packaging to standard GitHub-hosted Ubuntu 24.04 runners. Windows packaging uses GitHub-hosted Windows 2022. All runners are ephemeral; validate AppImage compatibility on older distributions before distribution.
- Builds a **debug Android arm64 APK** using the pinned Android SDK 37, build-tools 37.0.0 and NDK 28.2.13676358 installed on the runner after `tauri android init --ci`.
- Uploads desktop installers and the Android test APK as workflow artifacts for **7 days**. Artifact creation fails if expected files are missing. The source checks (including coverage) run in parallel with packaging; the entire run must succeed before manual verified-asset attachment.
- Uses only `contents: read` permissions for builds. The separate attachment job uses `actions: read` and `contents: write` only. Neither workflow creates releases, deploys to Cloudflare, uploads to stores, enables native entitlements, or uses signing credentials.

GitHub-hosted runners consume the private repository owner's included Actions minutes; avoid unnecessary builds and retain release-only triggers and per-tag concurrency controls. No dedicated local runners are required. Because the workflow runs after publication, it is not a pre-release quality gate; validate locally before publishing.

## Attach verified test assets

After publishing a prerelease, wait for the release source checks and all three platform builds to succeed. Download the artifacts and actually test installation, launch and API access on Windows, Linux and Android. Review signing limitations and record the evidence. Within the seven-day retention window, manually run **Attach verified Tauri prerelease test assets** from the trusted default branch, supply the prerelease tag and successful build run ID, and affirm runtime verification. Do not affirm it based solely on compilation. The workflow checks that the run is successful, is the release packaging workflow, and matches the release tag/commit; checks that all expected nonempty packages are present; generates SHA-256 checksums; and attaches the test-labeled files to the existing prerelease without overwriting existing assets. GitHub uploads are not transactional, so inspect the asset list if an upload fails partway.

Stable release uploads remain disabled until a signed production packaging and validation process is approved. The Android APK is debug-signed. The manual workflow does not rebuild any platform.

## Local build commands

Run `pnpm install --frozen-lockfile` with the pinned toolchains and the OS prerequisites from [Tauri's installation guide](https://v2.tauri.app/start/prerequisites/). Build on the native operating system unless its exact cross-compile setup is separately verified.

### Windows

Install Visual Studio C++ Build Tools and WebView2 as documented by Tauri. On Windows run:

```powershell
pnpm tauri:desktop:windows
```

Look in `src-tauri/target/release/bundle/nsis/` and `src-tauri/target/release/bundle/msi/`. The generated setup executable or MSI is an installer, but public distribution needs appropriate signing and installation/upgrade validation.

### Linux

Install the distro's WebKitGTK 4.1, GTK/AppIndicator, librsvg and bundling prerequisites. On a compatible Linux host run:

```bash
pnpm tauri:desktop:linux
```

Look in `src-tauri/target/release/bundle/deb/` and `src-tauri/target/release/bundle/appimage/`. Test `.deb` dependencies and AppImage startup on representative distribution versions; an AppImage is usually a directly runnable image rather than a system installer.

### macOS (removed from active CI; historical local reference)

Use macOS with Xcode command-line tools and Rust targets for both Intel and Apple Silicon:

```bash
rustup target add x86_64-apple-darwin aarch64-apple-darwin
pnpm tauri:desktop:macos
```

The universal DMG is in `src-tauri/target/universal-apple-darwin/release/bundle/dmg/`. Historical CI used `--no-sign` for build verification. For external distribution, configure a **Developer ID Application** certificate and Apple notarization before shipping; unsigned downloads may be blocked by Gatekeeper.

### Android

Install Android Studio SDK/NDK, a compatible JDK and the aarch64 Rust target. Set `ANDROID_HOME` and `NDK_HOME` according to [Tauri's Android prerequisites](https://v2.tauri.app/start/prerequisites/#android).

```bash
rustup target add aarch64-linux-android
pnpm tauri:android:init
pnpm tauri:android:apk
```

The `tauri:android:apk` script produces a **debug** arm64 APK; inspect `src-tauri/gen/android/app/build/outputs/apk/`. Install a debug-signed output using `adb install -r path/to/app.apk` on a test device. Debug signing is not acceptable for Play Store releases.

For a Play Store build, configure a private Android upload keystore and Gradle release signing according to [Tauri's signing guide](https://v2.tauri.app/distribute/sign/android/), then run `pnpm tauri:android:aab`. The output should be an `.aab` in `src-tauri/gen/android/app/build/outputs/bundle/`. Never check in `keystore.properties`, `.jks`, passwords or API credentials. Do not claim a Play Store-ready bundle until signing and installation tests are complete.

### iPhone/iPad (iOS, deferred; historical local reference)

**A Mac with full Xcode and CocoaPods is required.** Add the device and simulator Rust targets:

```bash
rustup target add aarch64-apple-ios aarch64-apple-ios-sim
pnpm tauri:ios:init
pnpm tauri:ios:simulator
```

The simulator target only checks whether the app compiles for an iOS simulator. To create a **device-installable IPA**, configure an Apple Developer team, register `com.sinlessgames.endlesscodex`, and establish proper signing certificates and provisioning profiles in Xcode. Then run `pnpm tauri:ios:build` or use the generated Xcode project for archiving/export. TestFlight/App Store distribution requires additional App Store Connect approval. See [Tauri iOS signing](https://v2.tauri.app/distribute/sign/ios/).

No iOS CI job is active and no Apple signing secrets are configured. Do not mislabel simulator outputs as installable iPhone applications.

## Runtime smoke check before calling a platform supported

For each target, record separate results for: **native compilation, package produced, signed as needed, installed, first launch, API access, upgrade and uninstall**. Validate a packaged Tauri window/WebView connects to `https://endless-codex.com/api/v1/trpc`, including `system.version`, the correct platform `Origin`, CORS preflight, CSP `connect-src`, and offline/error behavior. A React build, mock Hono request test, unsigned simulator compile, or package artifact alone cannot confirm this. Test responsive mobile layout and touch accessibility separately.

Do not broaden native capabilities, add global web permissions, or open unauthenticated production APIs just to make mobile builds pass. Any changes to app identity, signed release process, live services, or paid CI/services require owner review.

## Verification status

Until GitHub Actions completes, the matrix is **configured, not verified**. Record the run URL and individual job outcomes after the workflow runs. A Play Store AAB remains pending developer account and signing setup; the repository contains no such credentials.

## Local Android verification, November 30, 2026

The NixOS workstation built and signature-verified ARM64 and x86-64 debug APKs using the pinned Rust 1.90 toolchain, JDK 17, NDK r28c, SDK 37 and Tauri CLI 2.12.6. An API 37 KVM-accelerated x86-64 emulator booted, installed the x86-64 APK via ADB and launched the debug application with a running process and resumed activity. Generated Android sources and binaries remain local. Physical-device tests, interactive WebView and API checks, upgrade/uninstall, production signing, and other platform packaging remain unverified. No release or deployment was created.
