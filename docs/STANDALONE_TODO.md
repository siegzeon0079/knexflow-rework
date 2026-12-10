# Standalone Desktop & Perspectives App — TODO & Tracking

This document tracks active, completed, and backlog tasks for the K'NEX Flow Standalone App and Workspace Perspectives implementation.

For detailed architecture, layout diagrams, and platform specifications, refer to [STANDALONE_APP_PLAN.md](STANDALONE_APP_PLAN.md).

---

## ✅ Status: Phases 1–5 & Backlog Complete

### 🛡️ Repository & Git Discipline Requirements
Any AI model or contributor working on this phase MUST adhere to the following standards:
1. **Atomic, Granular Commits**: Commit one logical task slice at a time (e.g. Task 1.1 alone, then Task 1.2 alone). Do not batch multiple phases into single monolithic commits.
2. **Conventional Commit Format**: Use standard semantic commit messages (e.g. `feat(ui): add KnexViewManager perspective switcher`, `refactor(arena): decouple 2D arena into resizable split container`, `test: add perspective state verification`).
3. **No Dead or Orphaned Code**: When refactoring old buttons or tabs, delete or migrate them cleanly; do not leave dead commented-out blocks or unused duplicate DOM nodes.
4. **Mandatory Test Verification**: Before marking any task complete, run the full test suite (`python tools/test_all.py` or `npm test`) to guarantee zero regression across compilers, parsers, and simulators.
5. **Asset Synchronization**: If editing root `index.html`, `js/`, or `css/`, ensure packaged assets in `python/knexflow_library/web/` are kept in sync.
6. **No Breaking ID/Class Renames**: Existing DOM IDs (`#programWorkspace`, `#virtualArenaCanvas`, `#liveHardwareDock`, etc.) are coupled to existing event listeners and tests. Do not rename existing IDs; wrap or reparent them instead.
7. **Clean Branching**: Work on a dedicated feature branch (e.g. `feature/standalone-phase1`) rather than directly pushing unreviewed changes to main.
8. **Documentation Sync**: As tasks are finished, update their checkboxes (`- [x]`) in this document (`STANDALONE_TODO.md`) in the same commit.
9. **Zero Extra Dependencies**: Do not introduce any new npm or pip packages during Phase 1. All layout and perspective toggling must be vanilla JS, CSS, and HTML.
10. **Touch & Keyboard Accessibility**: Retain accessibility standards (ARIA roles, keyboard focus outlines, and touch pointer events for mobile/tablet drag handles).

### 🚨 Critical AI Guardrails & Anti-Patterns (MUST READ Before Writing Code)
1. **NEVER Rewrite `index.html` from Scratch**: `index.html` is ~2,000 lines of delicate hardware badges, tool modals, and telemetry bindings. Only perform targeted element wraps, moves, or attribute additions.
2. **NEVER Sever the 60 Hz Physics Loop in `js/arena-controller.js`**: When moving `#dockArenaView` out of `#liveHardwareDock`, update `_isDockOpen()` / `_shouldContinueLoop()` so the virtual 2D physics loop doesn't go to sleep while the arena is on screen.
3. **NEVER Bypass `Blockly.svgResize()`**: When the user drags the split pane divider between the editor and the arena, Blockly will clip or stop rendering blocks unless `Blockly.svgResize(workspace)` is explicitly fired on `pointermove` / `pointerup`.
4. **NEVER Hardcode Absolute Pixel Widths**: Split pane widths/heights must use CSS flex-basis, percentage, or CSS Grid with min-constraints (`min-width: 280px`). School Chromebooks (1366×768) must not break or trigger horizontal scrollbars.
5. **NEVER Break E-Stop Priority**: The Emergency Stop (`#eStopBtn` / `Spacebar`) and connection badges (`#connectBtn`) must remain permanently visible and accessible in the sticky header across ALL four views (`simplified`, `programming`, `debugging`, and `advanced`).



### 📌 Implementation Quick Reference (DOM & File Map for Models)

* **Core HTML Layout**: `index.html`
* **Existing Dock Container**: `<aside id="liveHardwareDock">` (contains `#virtualControlBoxPreview`, `#dockBrickView`, `#dockArenaView`).
* **Existing 2D Arena Canvas**: `<canvas id="virtualArenaCanvas">` inside `<div id="dockArenaView">`.
* **Existing Editor Workspaces**:
  * Blocks: `<div id="programWorkspace">`
  * Text Editor: `<section id="textEditorPanel">`
  * SFC Preview: `<section id="sfcPreviewPanel">`
  * In-Flight Debugger: `<section id="inFlightDebuggerPanel">`
* **Existing JS Controllers**:
  * Arena Controller: `js/arena-controller.js` (listens to `#dockTabArena` and `#dockTabBrick`).
  * Programming UI Controller: `js/programming.js`.
  * Dock / Telemetry: `js/telemetry-ui.js`.
* **New Files to Create**:
  * `js/workspace-views.js` (Perspective switcher state, `data-workspace-view` attribute, dock density toggle).
  * `js/split-layout.js` (Divider drag handle between editor and 2D Arena; dispatches `knex:layout-resize` for Blockly and calls `KnexArenaController.onArenaResize()`).

---

## 🧩 Phase 1: Workspace Perspectives & Resizable Arena (Frontend UI) [COMPLETED]

- [x] **1.1 Workspace Perspectives Engine (`js/workspace-views.js`)**

  - [x] Implement `KnexViewManager` class to manage active perspective (`simplified` | `programming` | `debugging` | `advanced`).
  - [x] Distraction-free Simplified Student Perspective (`F1` Student mode with no 2D arena, minimal dock density, enlarged accessible action buttons, and hidden advanced tools to help learners with diverse cognitive/sensory needs).
  - [x] Bind perspective selector in top navigation header (persisted in `localStorage` and `?view=` URL param).
  - [x] Apply `data-workspace-view` attribute on `document.documentElement` to control layout via CSS.
  - [x] Add keyboard shortcuts (`F1` Student, `F2` Programming, `F3` Debugging, `F4` Advanced).

- [x] **1.2 Decouple & Resizable 2D Arena**
  - [x] Extract `#dockArenaView` from `#liveHardwareDock` tabs into a standalone container (`#arenaSplitPane`).
  - [x] Implement smooth drag-to-resize divider handle (`divider-handle`) between Code Editor and 2D Arena.
  - [x] Bind resize listener to call `Blockly.svgResize(workspace)` and repaint the arena (`KnexArenaController.onArenaResize()`) on pointer drag; the splitter dispatches a `knex:layout-resize` event that `programming.js` turns into `Blockly.svgResize`.
  - [x] Ensure 2D physics loop runs whenever the arena pane is visible (regardless of dock state).

- [x] **1.3 SFC Companion View**
  - [x] Add stacked companion toggle (`#sfcPinBtn`, **Pin SFC**) showing the SFC chart (`#sfcPreviewPanel`) below Blocks / KinexBasic; text mode builds the chart live from the KinexBasic source. (Side-by-side deferred: the arena pane already uses the horizontal space.)
  - [x] Synchronize active step highlight tokens with active code blocks during simulation / stepping.

- [x] **1.4 Hardware Dock Density Modes (`data-dock-density`)**
  - [x] Create `essential` mode: compact horizontal motor A–D bars, live sensors 1–7 values, connection status, and battery pill.
  - [x] Collapse 128×64 LCD canvas, membrane keys, and mini-oscilloscope when in `essential` mode.
  - [x] Add Motor Power Warning badge (`⚠️ Motor Power Offline`) when USB is active but 9V battery voltage is `< 6.5V`.
  - [x] Implement `full` mode (restoring virtual LCD, membrane keypad, oscilloscope) for Debugging & Advanced views.

---

## 🚀 Phase 2: Python Desktop Launcher (`knexflow_library/desktop.py`) [COMPLETED]

- [x] **2.1 Desktop Window Manager**
  - [x] Create `python/knexflow_library/desktop.py` using `pywebview`.
  - [x] Launch local `studio.py` server in background daemon thread.
  - [x] Auto-configure default transport to `studio` (Python local HID bridge) to eliminate WebHID prompts.
  - [x] Add window title, default dimensions (1280×800), and application icon.

- [x] **2.2 CLI Integration**
  - [x] Add `knexflow app` subcommand to `knexflow_library/__main__.py`.
  - [x] Support `--view [simplified|programming|debugging|advanced]`, `--student` / `--simplified` shortcut, and `--port` CLI arguments.
  - [x] Implement fallback to browser `--app` chromeless window if `pywebview` is not installed.

- [x] **2.3 Dependencies Update**
  - [x] Add `desktop = ["pywebview>=5.0"]` under `[project.optional-dependencies]` in `python/pyproject.toml`.

---

## 📦 Phase 3: Standalone Packaging & Portability Pipeline [COMPLETED]

- [x] **3.1 PyInstaller Build Script (`tools/build_standalone.py`)**
  - [x] Create PyInstaller specification bundling Python interpreter, `knexflow_library`, and `web/` assets.
  - [x] Configure `onefile` and `onedir` portable output profiles.
  - [x] Output targets:
    - Windows: `knexflow-app.exe`
    - Linux: `knexflow-app.bin` / AppImage
    - macOS: `K'NEX Flow.app` bundle

- [x] **3.2 Asset Sync Automation (Node-Free)**
  - [x] Implement pure-Python asset synchronizer (`tools/sync_web_assets.py`) copying root assets to `python/knexflow_library/web/`.
  - [x] Add automated asset-freshness verification test in `tools/test_all.py`.

- [x] **3.3 Linux & Raspberry Pi Setup Helper**
  - [x] Create `tools/99-knexflow.rules` for USB HID permissions (`VID: 0x2A3A`, `PID: 0x03E8`).
  - [x] Add `knexflow setup-linux-permissions` command to CLI.

- [x] **3.4 CI/CD GitHub Actions**
  - [x] Create `.github/workflows/build-standalone.yml` matrix building Windows, Ubuntu, and macOS binaries on release tags.

---

## 📱 Phase 4: Mobile & Ultra-Lightweight Exploration (Android / Tauri v2) [COMPLETED]

- [x] **4.1 Android Proof of Concept (Kotlin Shell)**
  - [x] Create lightweight Android Studio template project hosting bundled web assets in an Android `WebView`.
  - [x] Implement `android.hardware.usb.UsbManager` permission request on device attach.
  - [x] Bridge 64-byte USB HID report read/write loops between Android Kotlin and JavaScript (`KnexAndroidBridge` & `KnexUsbManager`).
  - [x] Implement WebHID polyfill (`js/android-bridge.js`) allowing untouched execution of `KnexHidEngine` over Android USB-OTG.
  - [x] Test on tablet hardware with USB-C OTG cable connected to Control Box.

- [x] **4.2 Tauri v2 (Rust) Evaluation (Optional Micro-Binary)**
  - [x] Test compiling Studio web assets with Tauri v2 + GNU toolchain (`BrechtSanders.WinLibs.POSIX.UCRT`).
  - [x] Evaluate binary size reduction:
    - Raw release binary: ~22.3 MB
    - Stripped release binary: ~13.8 MB (vs. ~30–40 MB for PyInstaller single-file bundle).
    - Native Windows WebView2 embedding with zero external Python/Node runtime needed.

- [x] **4.3 Zero-Port Native Tauri IPC Compiler Bridge (Option A)**
  - [x] Implement native Tauri command `compile_program` in `src-tauri/src/lib.rs` (`tauri::command`) receiving AST XML/text payload directly from WebView2.
  - [x] Route compilation via standard I/O pipes (`stdin` / `stdout`) to the Python compiler module, completely bypassing TCP sockets, loopback networking, port 8080 conflicts, and firewall prompts.
  - [x] Update frontend compilation hooks in `js/firmware-ui.js` and `js/studio-client.js` to detect `window.__TAURI__`, `window.__TAURI__.core.invoke`, and `window.__TAURI_INTERNALS__.invoke` with `"withGlobalTauri": true` enabled in `tauri.conf.json`.
  - [x] Deprecate long-running background `studio.py` daemon and port 8080 polling in the standalone micro-binary shell, eliminating zombie process risks and localhost dependencies.

---

## ⚡ Phase 5: Hardware Ergonomics, Flash Progress & Desktop Polish [COMPLETED]

- [x] **5.1 Flash Progress & Tactile Feedback**
  - [x] Add transfer progress callback (`onProgress(percent, phase)`) to `KnexHidEngine.uploadCompiledProgram` tracking 32 KB control program, LCD image, and ISD2130 sound packets.
  - [x] Upgrade header `#headerFlashBtn` / `#headerFlashStatus` and Package & Flash dropdown to display incremental percentage (e.g. `25%` → `60%` → `100%` → `SLOT 2 OK`) instead of static `...`.
  - [x] Add inline compiler error diagnostics and highlight offending Blockly block or text DSL line on compilation failure.

- [x] **5.2 USB Plug-and-Play Hotplug & Auto-Reconnection**
  - [x] Implement `navigator.hid.addEventListener('connect', ...)` and `navigator.hid.addEventListener('disconnect', ...)` in WebHID transport layer.
  - [x] Auto-reconnect previously authorized K'NEX Control Box devices (`VID: 0x2A3A`, `PID: 0x03E8`) on cable plug-in without user prompt dialog.
  - [x] Cleanly unbind telemetry and update header connection badge to `DISCONNECTED` on physical unplug.
  - [x] Add controller wake-up handshake probe to seamlessly re-initialize telemetry upon sleep/wake cycle.

- [x] **5.3 Tauri Desktop Shell Polish & Installer Packaging**
  - [x] Add native OS system tray icon with controller connection indicator and tray-triggered Emergency Stop action (keep bare `Spacebar` window-scoped so it never hijacks typing in other apps or code editors).
  - [x] Dynamic OS window title reflecting project name, active slot, and connection status (`K'NEX Flow — [Project] (Slot X) [USB Active]`).
  - [x] Configure NSIS / MSI bundler targets in `tauri.conf.json` for single-click classroom deployment (including bundling or resolving the Python compiler sidecar so fresh PCs work out of the box).

---

## 📋 Backlog / Deferred Ideas

- [x] Support saving window geometry and split divider positions across desktop app restarts.
- [x] Offline documentation reader modal/tab for the Reverse Engineering Guide and OS USB Permissions.
- [x] Instant sound block auditioning via Web Audio API before flashing to ISD2130.

---

## 🛠️ `v0.3.6+` Standalone Maintenance & Polish [COMPLETED]

- [x] Native Rust `save_export_file` Tauri dialog/FS export for PNG/JSON/bundle exports, inline `#lcdCopyFrameBar` replacing `window.prompt()`, `rAF` + `Uint32Array` `ImageData` LCD rendering, and deferred `URL.revokeObjectURL`.
- [x] Default `8000 Hz` ISD2130 ADPCM Slot 255 audio parity across Tauri desktop, WebHID, and Studio proxy, plus offline-bundled Blockly media.
- [x] Direct-to-draft GitHub Release asset uploads in `.github/workflows/build-standalone.yml` (bypassing Actions 500 MB artifact storage quota while preserving offline WebView2 Windows installers).
