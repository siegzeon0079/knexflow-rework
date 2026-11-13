# K'NEX Flow — Android App Plan (Safe Sideloadable APK)

This document outlines the architecture, platform limitations, dependencies, and phased roadmap to take the existing Android scaffold (`android/`) to an initial **safe, sideloadable APK** release for Android phones and tablets (with Chromebook/tablet USB-OTG classroom support).

---

## 1. Current Scaffold Audit

An initial Kotlin + Android WebView + USB Host scaffold already exists in `android/`:

- **Gradle / SDK Config ([`android/app/build.gradle.kts`](../android/app/build.gradle.kts)):**
  - `applicationId = "org.knexflow.app"`, `minSdk = 26` (Android 8.0 Oreo), `targetSdk = 34` (Android 14), `compileSdk = 34`, Java/Kotlin target `17`.
  - `syncWebAssets` Gradle task copies `index.html`, `favicon.ico`, `css/`, `js/`, `vendor/`, and `docs/` into `android/app/src/main/assets/web/`.
- **Native Shell & USB Host:**
  - [`MainActivity.kt`](../android/app/src/main/java/org/knexflow/app/MainActivity.kt): Hosts full-screen `WebView`, injects `KnexAndroidNative` JS interface, sets `data-env="android-webview"`.
  - [`KnexUsbManager.kt`](../android/app/src/main/java/org/knexflow/app/KnexUsbManager.kt): Targets K'NEX Control Box (`VID: 0x2A3A`, `PID: 0x03E8`), handles 64-byte HID interrupt IN/OUT transfers.
  - [`KnexBridge.kt`](../android/app/src/main/java/org/knexflow/app/KnexBridge.kt) + [`js/android-bridge.js`](../js/android-bridge.js): Bridges `window.KnexAndroidNative` to the Web Studio HID layer.
  - [`device_filter.xml`](../android/app/src/main/res/xml/device_filter.xml) & [`AndroidManifest.xml`](../android/app/src/main/AndroidManifest.xml): Declares `android.hardware.usb.host` (`required="false"` so devices without OTG can still install for offline coding/simulation) and `USB_DEVICE_ATTACHED` intent filter.

---

## 2. Limitations & Technical Considerations

### 2.1 USB OTG & Android 12–14 Security Rules
- **No WebHID in Android WebView:** Android's Chromium WebView does not expose `navigator.hid`. All USB communication must flow through `KnexUsbManager.kt` -> `KnexBridge.kt` -> `js/android-bridge.js`.
- **Android 14 (`API 34`) `PendingIntent` & `BroadcastReceiver` Constraints:**
  - `UsbManager.requestPermission(...)` populates `EXTRA_DEVICE` and `EXTRA_PERMISSION_GRANTED` into the `PendingIntent`. On API 31–34+, this requires `PendingIntent.FLAG_MUTABLE` (paired with an explicit package-scoped `Intent` so it remains safe).
  - System broadcasts (`USB_DEVICE_ATTACHED`, `USB_DEVICE_DETACHED`) vs app-internal permission callbacks need proper `RECEIVER_EXPORTED` / `RECEIVER_NOT_EXPORTED` registration and clean `onResume` / `onDestroy` lifecycle handling.
- **Hardware OTG Cable & Power:**
  - Requires a USB-C (or Micro-USB) **OTG adapter** capable of Host mode.
  - The K'NEX Control Box draws minimal logic current over USB (motors are powered by the Control Box battery/DC pack), but cheap charge-only cables lack data lines (`D+`/`D-`) — troubleshooting tips should call this out.

### 2.2 WebView Asset Loading & `fetch()` Restrictions
- `MainActivity.kt` currently loads `file:///android_asset/web/index.html`.
- Modern Android WebView blocks `fetch()` / XHR requests from `file://` origins (affecting the offline Docs Reader in `js/doc-reader.js` and any relative asset fetches).
- **Solution:** Replace `file:///android_asset/...` with `androidx.webkit.WebViewAssetLoader` serving from `https://appassets.androidplatform.net/assets/web/index.html` (completely offline, zero network traffic, full same-origin `fetch()` support).

### 2.3 File Import & Export in WebView
- Standard `<input type="file">` (loading `.kbas`, `.json`, `.xml`, `.wav`) and `Blob` download links (saving projects/exports) **do not work out of the box** in a bare `WebView`.
- **Solution:**
  - Implement `WebChromeClient.onShowFileChooser(...)` with `ActivityResultContracts.OpenDocument()` in `MainActivity.kt`.
  - Implement `DownloadListener` or a native `KnexBridge.saveFile(...)` using `ActivityResultContracts.CreateDocument()` (Storage Access Framework) so no broad `READ_EXTERNAL_STORAGE` / `MANAGE_EXTERNAL_STORAGE` permissions are ever needed.

### 2.4 No Python Runtime on Android
- Unlike the desktop Tauri/PyInstaller builds, Android does not bundle Python (`knexflow_library`).
- **Impact:**
  - Blockly, KinexBasic text compiler (`js/text-xml-compiler.js`), ISD2130 JS encoder (`js/isd2130-encoder.js`), 2D Virtual Arena, SFC View, and USB flashing/debugging work **100% natively in JS**.
  - Python SDK features (`KnexBox.run_tethered()`, `knexflow ros`, `knexflow cad`) are desktop-only and should be cleanly hidden/disabled when `data-env="android-webview"`.

### 2.5 Mobile / Tablet UX & Lifecycle
- **Screen Real Estate:** 7"–11" tablets work well in landscape; phones need responsive panels (simplified `F1` view by default on narrow viewports) and touch-friendly Blockly zoom/pan.
- **Soft Keyboard & E-Stop:** `windowSoftInputMode="adjustResize"` is already set; verify `#textProgramEditor` stays visible above the keyboard and `#eStopBtn` remains pinned and reachable.
- **Audio Context Unlock:** Web Audio (`js/web-audio-runtime.js`) requires a user gesture (`mediaPlaybackRequiresUserGesture = false` is already set, which helps).
- **Screen Wake / Backgrounding:** Keep screen awake (`FLAG_KEEP_SCREEN_ON`) while connected/running on brick, and trigger safe E-Stop / clean USB release if the app is closed.

---

## 3. Dependencies & Build Environment

### 3.1 Existing Android Dependencies (`android/app/build.gradle.kts`)
- `androidx.core:core-ktx:1.12.0`
- `androidx.appcompat:appcompat:1.6.1`
- `androidx.webkit:webkit:1.10.0` *(already includes `WebViewAssetLoader`)*
- `com.google.android.material:material:1.11.0`
- **No Google Play Services, ads, analytics, or proprietary SDKs** — keeps the APK lightweight, privacy-preserving, and 100% F-Droid/sideload-friendly.

### 3.2 Build Tooling Requirements
- **JDK 17** (required by Android Gradle Plugin / `compileOptions`)
- **Android SDK Platform 34** + Build-Tools 34
- **Gradle Wrapper (`gradlew` / `gradle-wrapper.jar`):** Needs to be verified/added under `android/` so builds are reproducible locally and in GitHub Actions without a pre-installed system Gradle.
- **App Icons:** Replace the placeholder `@android:drawable/sym_def_app_icon` with proper `mipmap-*` adaptive launcher icons (`ic_launcher`, `ic_launcher_round`).

---

## 4. Phased Implementation Plan

### Phase A1: Build Hygiene, `WebViewAssetLoader` & File I/O
- [x] Add/verify Gradle Wrapper (`gradlew`, `gradlew.bat`, `gradle/wrapper/gradle-wrapper.jar`) in `android/` and test `./gradlew assembleDebug` locally/in CI.
- [x] Switch `MainActivity.kt` to `WebViewAssetLoader` (`https://appassets.androidplatform.net/assets/web/index.html`) so offline docs (`doc-reader.js`) and all relative fetches work cleanly.
- [x] Implement `onShowFileChooser` (open `.kbas`/`.xml`/`.json`/`.wav`) and Storage Access Framework export (`CreateDocument`) for saving projects.
- [x] Remove duplicate `KnexUsbManager` instantiation in `MainActivity.kt` and wire proper `onStart` / `onStop` / `onDestroy` lifecycle cleanup.

### Phase A2: USB Host OTG Hardening & Parity with Phase 5
- [x] Audit `KnexUsbManager.kt` for Android 12–14 (`API 31–34`) `PendingIntent.FLAG_MUTABLE` (with explicit intent) and `BroadcastReceiver` export flags.
- [ ] Verify `js/android-bridge.js` supports incremental flash progress (`onProgress`), hotplug `connect`/`disconnect` events, and wake-up recovery matching `KnexHidEngine`.
- [ ] Hardware test on a physical Android phone/tablet + USB OTG adapter with the K'NEX Control Box (`VID: 0x2A3A`, `PID: 0x03E8`).

### Phase A3: Custom WIS Lion Icon, Tablet/Phone Touch Polish & Permissions Minimization
- [x] Design and generate a custom **K'NEX Flow Lion Mascot** app icon inspired by [`docs/assets/knexflow_lion_mascot.png`](../docs/assets/knexflow_lion_mascot.png) and styled with **Western International School (`wis.edu.hn`)** colors (royal/navy blue background, gold/yellow lion mane & robotics/gear motif, crisp white accents), packaged as Android adaptive launcher icons (`mipmap-mdpi`..`xxxhdpi` + `ic_launcher.xml` / `ic_launcher_round.xml`).
- [ ] Default narrow touch screens (`< 768px`) to `simplified` (`F1`) view or collapsible panels; verify Blockly touch drag and `#eStopBtn` accessibility.
- [x] Remove `android.permission.INTERNET` if all studio/docs/fonts/Blockly assets are 100% offline-bundled (makes the sideloadable APK **zero-network-permission**, maximizing trust for schools/parents).

### Phase A4: Safe Sideloadable APK Release & CI
- [x] Configure `release` signing in `android/app/build.gradle.kts` reading keystore credentials from environment variables (never committed to git).
- [x] Add ProGuard / R8 keep rules in `android/app/proguard-rules.pro` for `@JavascriptInterface` (`KnexBridge`) if `isMinifyEnabled = true` is enabled.
- [x] Add an `build-android` job in `.github/workflows/build-standalone.yml` (or dedicated workflow) that runs `./gradlew assembleRelease` (or signed sideload APK) and publishes `knexflow-android.apk` + `knexflow-android.apk.sha256` to GitHub Releases.
- [ ] Document clear sideloading instructions ("Install unknown apps", SHA-256 verification, USB OTG adapter setup) in `README.md` and release notes.

---

## 5. Initial Release Criteria (Safe Sideloadable APK)

Before publishing the first APK on GitHub Releases:
1. **Zero-Trust / Minimal Permissions:** Only USB Host (`required="false"`) — no `INTERNET` (if offline-verified), no location, no contacts, no broad storage permissions.
2. **Proper Release Signing (v2 + v3 APK Signature):** Signed with a dedicated, non-debug release keystore so Android verifies integrity and allows clean in-place upgrades (`versionCode` increments) without uninstalling.
3. **Verifiable Checksum:** Publish `SHA-256` alongside the `.apk` on the GitHub Release page.
4. **Offline Smoke Test Passed:** App launches in Airplane Mode, renders Blockly + KinexBasic + Virtual Arena + Docs Reader, opens/saves a `.kbas`/`.json` file, and connects/flashes a K'NEX Control Box over USB OTG.
