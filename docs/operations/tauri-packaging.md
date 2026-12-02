# Tauri 2 package build and verification

## Scope and current status

Endless Codex is one Tauri 2 application with a shared React/Vite frontend and a Cloudflare Worker-hosted API. In this repository **macOS is the Apple desktop target; iOS is the iPhone/iPad target**. The package workflow at [`.github/workflows/tauri-packages.yml`](../../.github/workflows/tauri-packages.yml) tests five platforms without creating a GitHub Release or deploying anything. A separate manual workflow attaches verified test assets to an existing published prerelease.

The Tauri config already has `bundle.active: true`, desktop icons, the `com.sinlessgames.endlesscodex` identifier and `frontendDist: ../dist/client`. The Rust library includes `#[cfg_attr(mobile, tauri::mobile_entry_point)]`. Android and iOS native generated projects are **not yet committed**; the workflow initializes them in clean runners. This is a build pipeline, not proof of a tested mobile user experience.

**Intended build products:**

- **Windows desktop (x64):** NSIS setup `.exe` and WiX `.msi`.
- **Linux desktop (x64):** Debian `.deb` and AppImage.
- **macOS desktop (Intel and Apple Silicon):** universal `.dmg` containing a `.app`.
- **Android phone/tablet (arm64):** debug-signed test `.apk` from CI, installable for development. A separately signed release `.aab` is required for Google Play.
- **Apple iPhone/iPad (iOS arm64):** CI compiles the **simulator** app without signing. A real-device `.ipa` requires Apple Developer certificates and provisioning; no signed iOS package is claimed.

## GitHub Actions package check

The workflow runs only when a GitHub release (including a prerelease) is published, building the tagged commit. Ordinary pushes, pull requests, unpublished draft releases, and manual dispatches do not trigger it. It uses the pinned Node 22, pnpm 10.34.9, Rust 1.90 and the locked dependencies.

- Builds on **Windows 2022**, **Ubuntu 22.04**, and **macOS 15** GitHub-hosted runners. The macOS runner installs both Rust desktop targets to build a universal bundle.
- Builds a **debug Android arm64 APK** using the runner Android SDK/NDK after `tauri android init --ci`.
- On a macOS runner, generates the Xcode project and attempts an **unsigned arm64 iOS simulator** compile.
- Uploads desktop installers, the Android test APK and an iOS simulator ZIP as workflow artifacts for **7 days**. Artifact creation fails if expected files are missing. The source checks (including coverage) run in parallel with packaging; the entire run must succeed before manual verified-asset attachment.
- Uses only `contents: read` permissions for builds. The separate attachment job uses `actions: read` and `contents: write` only. Neither workflow creates releases, deploys to Cloudflare, uploads to stores, enables native entitlements, or uses signing credentials.

GitHub Actions consumes runner minutes, including potentially higher-cost macOS minutes. Keep the release-only trigger and per-tag concurrency controls to avoid consuming runner minutes on routine development. Because the workflow runs after publication, it is not a pre-release quality gate; validate locally before publishing.

## Attach verified test assets

After publishing a prerelease, wait for the release source checks and all five builds to succeed. Download the artifacts and actually test installation, launch and API access on Windows, Linux, macOS, Android and an iOS simulator. Review signing limitations and record the evidence. Within the seven-day retention window, manually run **Attach verified Tauri prerelease test assets** from the trusted default branch, supply the prerelease tag and successful build run ID, and affirm runtime verification. Do not affirm it based solely on compilation. The workflow checks that the run is successful, is the release packaging workflow, and matches the release tag/commit; checks that all expected nonempty packages are present; generates SHA-256 checksums; and attaches the test-labeled files to the existing prerelease without overwriting existing assets. GitHub uploads are not transactional, so inspect the asset list if an upload fails partway.

Stable release uploads remain disabled until a signed production packaging and validation process is approved. The iOS simulator ZIP is not a device IPA and the Android APK is debug-signed. The manual workflow does not rebuild any platform.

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

### macOS

Use macOS with Xcode command-line tools and Rust targets for both Intel and Apple Silicon:

```bash
rustup target add x86_64-apple-darwin aarch64-apple-darwin
pnpm tauri:desktop:macos
```

The universal DMG is in `src-tauri/target/universal-apple-darwin/release/bundle/dmg/`. CI uses `--no-sign` for build verification. For external distribution, configure a **Developer ID Application** certificate and Apple notarization before shipping; unsigned downloads may be blocked by Gatekeeper.

### Android

Install Android Studio SDK/NDK, a compatible JDK and the aarch64 Rust target. Set `ANDROID_HOME` and `NDK_HOME` according to [Tauri's Android prerequisites](https://v2.tauri.app/start/prerequisites/#android).

```bash
rustup target add aarch64-linux-android
pnpm tauri:android:init
pnpm tauri:android:apk
```

The `tauri:android:apk` script produces a **debug** arm64 APK; inspect `src-tauri/gen/android/app/build/outputs/apk/`. Install a debug-signed output using `adb install -r path/to/app.apk` on a test device. Debug signing is not acceptable for Play Store releases.

For a Play Store build, configure a private Android upload keystore and Gradle release signing according to [Tauri's signing guide](https://v2.tauri.app/distribute/sign/android/), then run `pnpm tauri:android:aab`. The output should be an `.aab` in `src-tauri/gen/android/app/build/outputs/bundle/`. Never check in `keystore.properties`, `.jks`, passwords or API credentials. Do not claim a Play Store-ready bundle until signing and installation tests are complete.

### iPhone/iPad (iOS)

**A Mac with full Xcode and CocoaPods is required.** Add the device and simulator Rust targets:

```bash
rustup target add aarch64-apple-ios aarch64-apple-ios-sim
pnpm tauri:ios:init
pnpm tauri:ios:simulator
```

The simulator target only checks whether the app compiles for an iOS simulator. To create a **device-installable IPA**, configure an Apple Developer team, register `com.sinlessgames.endlesscodex`, and establish proper signing certificates and provisioning profiles in Xcode. Then run `pnpm tauri:ios:build` or use the generated Xcode project for archiving/export. TestFlight/App Store distribution requires additional App Store Connect approval. See [Tauri iOS signing](https://v2.tauri.app/distribute/sign/ios/).

The iOS CI job deliberately has **no Apple signing secrets**. Do not mislabel simulator outputs as installable iPhone applications.

## Runtime smoke check before calling a platform supported

For each target, record separate results for: **native compilation, package produced, signed as needed, installed, first launch, API access, upgrade and uninstall**. Validate a packaged Tauri window/WebView connects to `https://endless-codex.com/api/v1/trpc`, including `system.version`, the correct platform `Origin`, CORS preflight, CSP `connect-src`, and offline/error behavior. A React build, mock Hono request test, unsigned simulator compile, or package artifact alone cannot confirm this. Test responsive mobile layout and touch accessibility separately.

Do not broaden native capabilities, add global web permissions, or open unauthenticated production APIs just to make mobile builds pass. Any changes to app identity, signed release process, live services, or paid CI/services require owner review.

## Verification status

Until GitHub Actions completes, the matrix is **configured, not verified**. Record the run URL and individual job outcomes after the workflow runs. A signed iPhone IPA and Play Store AAB remain pending external developer account and signing setup; the repository contains no such credentials.

## Local Android verification, November 30, 2026

The NixOS workstation built and signature-verified ARM64 and x86-64 debug APKs using the pinned Rust 1.90 toolchain, JDK 17, NDK r28c, SDK 37 and Tauri CLI 2.12.6. An API 37 KVM-accelerated x86-64 emulator booted, installed the x86-64 APK via ADB and launched the debug application with a running process and resumed activity. Generated Android sources and binaries remain local. Physical-device tests, interactive WebView and API checks, upgrade/uninstall, production signing, and other platform packaging remain unverified. No release or deployment was created.
