# Standalone Portable App & Workspace Perspectives Plan

This document outlines the architecture, layout specifications, packaging strategy, and repository organization for turning the K'NEX Flow Studio into a portable, Node-independent standalone desktop application across Windows, macOS, and Linux.

---

## 1. Executive Summary & Goals

* **Zero Node.js Runtime Dependency**: The end-user desktop binary requires zero Node.js / npm installation. All compiler logic, USB HID communications, and file serving are powered by Python and native system WebViews.
* **Studio as the Base**: Leverage the existing K'NEX Flow Studio web assets directly (`vendor/`, `css/`, `js/`), avoiding a UI fork or rewrite.
* **Workspace Perspectives (View Switcher)**: Allow users (students, educators, developers) to pick what is shown on screen:
  * **Simplified View (`F1` Student)**: Distraction-free workspace with enlarged accessible action buttons, minimal dock density, no 2D arena, and hidden advanced tools to support learners with diverse cognitive/sensory needs.
  * **Programming View (`F2`)**: Minimalist workspace focusing on code authoring and execution (Blocks / KinexBasic + SFC preview, resizable 2D Arena, essential live hardware telemetry).
  * **Debugging View (`F3`)**: Programming view + in-flight debugger workbench (PIC multi-thread PC tracker, RAM variable watch/injection, execution stepper/pause) + full live hardware dock.
  * **Advanced View (`F4`)**: Full laboratory console (identical to the current Studio with Direct Control motor matrix, rotation request tool, sound synth, teleop drive, LCD sprite studio, and serial/HID packet monitors).
* **Always-Visible Resizable 2D Arena**: Decoupled from the dock tabs so it can sit side-by-side or stacked with the code editor and resized smoothly via drag handles.
* **Repository Strategy**: Developed within the **same repository** (`knexflow-rework`) to eliminate two-commit sync issues, keep frontend and compiler logic unified, and test both web and desktop modalities in one pipeline.

---

## 2. Desktop Packaging Strategy (Zero Node.js)

Two complementary desktop targets share the same Studio frontend (`index.html`, `js/`, `css/`):

### Primary Micro-Binary: Tauri v2 + Zero-Port IPC (Phase 4.2–4.3)

```
+-------------------------------------------------------------+
|        Native WebView Shell (Tauri v2 / Rust)               |
|  - Windows: Edge WebView2 (~13.8 MB stripped binary)        |
|  - WebHID direct to Control Box (no local HTTP server)      |
+-------------------------------------------------------------+
       | Tauri IPC: invoke("compile_program") -> stdin/stdout
       v
+-------------------------------------------------------------+
|       On-Demand Python Compiler Subprocess                  |
|  - Pure-Python compiler & bytecode assembler                |
|  - Zero open TCP ports, zero port 8080 conflicts, no daemon |
+-------------------------------------------------------------+
```

### Python CLI & Fallback Launcher: Python + `pywebview` + PyInstaller (Phase 2–3)

```
+-------------------------------------------------------------+
|               Native Window (pywebview)                     |
|  - Windows: Edge WebView2 (Chromium engine)                 |
|  - macOS: WebKit                                            |
|  - Linux: WebKitGTK                                         |
+-------------------------------------------------------------+
       | (Local Loopback HTTP / SSE)
       v
+-------------------------------------------------------------+
|       Local Python Daemon Thread (knexflow_library)         |
|  - studio.py HTTP server & SSE telemetry streaming          |
|  - Pure-Python compiler & bytecode assembler                |
|  - Native USB HID Transport (pywinusb / hidapi)             |
|    * Bypasses browser WebHID permission prompts!            |
+-------------------------------------------------------------+
```

### Why This Dual Approach?
1. **Ultra-Lightweight Distribution**: ~13.8 MB stripped Tauri v2 micro-binary, or ~25–40 MB PyInstaller portable bundle (`knexflow-app.exe` on Windows, `.app` bundle on macOS, AppImage on Linux) — compared to 180 MB+ for Electron.
2. **Zero-Port Reliability (Tauri)**: Compilation runs over `stdin`/`stdout` pipes via `compile_program`, eliminating loopback port conflicts, firewall prompts, and zombie background daemons.
3. **OS-Level USB HID Access (`pywebview` / CLI)**: `knexflow app` connects directly to the K'NEX Control Box (VID: `0x2A3A`, PID: `0x03E8`) via Python HID without browser WebHID prompts, ideal for Linux, Raspberry Pi, and headless setups.
4. **Fallback Mode**: If `pywebview` is omitted, the CLI falls back to launching the system default browser in chromeless application mode (`--app=http://localhost:PORT`).

---

## 3. Workspace Perspectives & View Modes

A view selector in the navigation bar (persisted in `localStorage` and URL parameters such as `?view=programming`, or switched via `F1`–`F4`) controls visibility using a root `data-workspace-view="simplified|programming|debugging|advanced"` attribute.

### View Breakdown

| Feature / Panel | Simplified (`F1`) | Programming (`F2`) | Debugging (`F3`) | Advanced (`F4` / Full Studio) |
| :--- | :---: | :---: | :---: | :---: |
| **Blocks / KinexBasic Editor** | **Yes** (Enlarged UI) | **Yes** (Primary) | **Yes** (Primary) | **Yes** |
| **SFC Sequence Preview** | Hidden | **Yes** (Pinned / Stacked) | **Yes** (Pinned / Stacked) | Tabbed |
| **2D Virtual Robot Arena** | Hidden | **Yes** (Always Visible, Resizable) | **Yes** (Always Visible, Resizable) | Tabbed inside Dock |
| **Live Hardware Dock** | **Essential Mode** | **Essential Mode** | **Full Mode** | **Full Mode** |
| **In-Flight Debugger Panel** | Hidden | Hidden | **Yes** (PC tracker, RAM watch) | Hidden / Tabbed |
| **PIC Resource Profiler Bar** | Hidden | Hidden | **Yes** | **Yes** |
| **Direct Control Matrix (Motors A–D)** | Hidden | Hidden | Hidden | **Yes** |
| **Motion Sequencer / Rotation Tool** | Hidden | Hidden | Hidden | **Yes** |
| **Full Sensor Telemetry Matrix** | Hidden | Hidden (Compact in Dock) | Hidden (Compact in Dock) | **Yes** |
| **LCD Pixel & Sprite Studio** | Hidden | Hidden | Hidden | **Yes** |
| **8-Bit Sound Synthesizer Studio** | Hidden | Hidden | Hidden | **Yes** |
| **Gamepad / WASD Teleop Overlay** | Hidden | Hidden | Hidden | **Yes** |
| **Transport & Protocol Settings** | Hidden | Simplified / Hidden | Available | **Yes** (Full) |

---

## 4. UI & Layout Architectural Changes

### 4.1 Decouple 2D Arena from Dock Tabs
* **Current State**: `#dockArenaView` is an alternative tab (`#dockTabArena`) inside `#liveHardwareDock` alongside `#dockBrickView`. You cannot view the arena and the brick telemetry simultaneously.
* **New Design**: Move the 2D Arena into a dedicated, resizable pane (`#arenaSplitPane`) equipped with a split drag handle (`divider-handle`).
* **Dynamic Canvas Sizing**: Resizing triggers `Blockly.svgResize(workspace)` and recalculates the 2D arena canvas aspect ratio. The physics loop (`arena-controller.js`) remains active whenever this pane is visible.

### 4.2 Split / Pin Companion View for SFC
* **Current State**: Blocks, KinexBasic, and SFC are mutually exclusive full-page modes.
* **New Design**: Enable viewing the Sequential Function Chart (SFC) concurrently with the code editor (e.g., side-by-side or stacked). Step execution tokens highlight simultaneously with active code statements during simulation or hardware step execution.

### 4.3 Hardware Dock Density Modes (`data-dock-density`)
* **Essential Density (`data-dock-density="essential"`)**:
  * Visible: Connection status badge, battery voltage indicator, compact Motor A–D horizontal throttle bars, and Sensor 1–7 live numeric values.
  * Collapsed/Hidden: 128×64 Virtual LCD bezel, 4-button membrane keypad, 50 Hz mini-oscilloscope canvas.
* **Full Density (`data-dock-density="full"`)**:
  * Restores the complete virtual brick representation (LCD canvas, membrane keys, Tri-LED status, oscilloscope, motor bars, sensor readouts).

---

## 5. Repository Organization & Development Workflow

### Decision: Single Repository (`knexflow-rework`)

Developing the standalone app within the current repository provides substantial advantages:
1. **Single Source of Truth**: UI edits in HTML/JS immediately reflect in both Web Studio and Desktop App without package version bumping or submodule synchronization.
2. **Prevent UI Drift**: Avoids maintaining two separate `index.html` templates or divergent CSS styles.
3. **Unified Testing**: Existing tests (`python tools/test_all.py`) validate the compiler, virtual arena, and desktop launcher in a single run.

### File Structure Additions

```
knexflow-rework/
├── index.html                   # Core studio layout (view switcher & split arena)
├── js/
│   ├── workspace-views.js       # Manages perspective switching (F1-F4) & dock density
│   ├── split-layout.js          # Drag-to-resize split panes for 2D Arena
│   ├── android-bridge.js        # WebHID polyfill over Android USB-OTG bridge
│   └── ...
├── python/
│   ├── pyproject.toml           # Optional [desktop] and [build] dependencies
│   └── knexflow_library/
│       ├── desktop.py           # pywebview launcher & desktop lifecycle management
│       ├── studio.py            # HTTP/SSE server (Python CLI / fallback mode)
│       └── ...
├── src-tauri/                   # Tauri v2 Rust shell + zero-port stdin/stdout IPC
│   └── src/lib.rs               # compile_program command & window management
├── tools/
│   ├── build_standalone.py      # PyInstaller build script for portable bundles
│   └── sync_web_assets.py       # Pure-Python asset sync to python/knexflow_library/web/
└── docs/
    ├── STANDALONE_APP_PLAN.md   # This planning document
    └── STANDALONE_TODO.md       # Active phase & task tracking
```

### Dependency Configuration (`python/pyproject.toml`)

```toml
[project.optional-dependencies]
hid = [
    "pywinusb>=0.4.2; sys_platform == 'win32'",
    "hidapi>=0.14; sys_platform != 'win32'",
]
desktop = [
    "pywebview>=5.0",
]
build = [
    "pyinstaller>=6.0",
]
```

---

## 6. Lightweight Language Trade-offs & Cross-Platform Portability

To evaluate long-term portability across desktop, embedded devices (Raspberry Pi), and mobile platforms, three primary architectural combinations were analyzed:

| Framework / Stack | Footprint / Binary Size | Memory (Idle) | Cross-Compilation & Portability | Mobile / Android Support | Best Use Case |
| :--- | :---: | :---: | :--- | :--- | :--- |
| **Python + `pywebview`** *(Phase 2 / Current)* | **~25–45 MB** | ~80–120 MB | Uses PyInstaller / Briefcase. Requires building on each target OS. | Possible via Chaquopy / BeeWare, but adds ~25 MB overhead. | **Immediate zero-rewrite delivery**: 100% of existing `knexflow_library` works today. |
| **Rust + System WebView (Tauri v2 / Wry)** | **~8–15 MB** | ~30–50 MB | Static native compilation via Cargo across x86_64, ARM64 (macOS/Linux), and ARMv7 (RPi). | **First-class**: Built-in Android (NDK/JNI) and iOS targets in Tauri v2. | **Long-term micro-binary**: Ultimate lightweight desktop and mobile cross-platform distribution. |
| **Go + Wails v3 / Webview** | **~12–20 MB** | ~40–60 MB | Industry-leading cross-compiler (`GOOS=... GOARCH=... go build`). | Supported via `gomobile` or embedded Android service. | Fast cross-compilation without C toolchains. |

---

## 7. Android Support Analysis

### 7.1 Feasibility & USB OTG Architecture
Android support is **100% technically feasible** because Android features a full USB Host API (`android.hardware.usb.UsbManager`), unlike iOS which restricts custom USB HID devices.

```
+-----------------------------------------------------------+
|          Android Tablet / Chromebook (USB Host)           |
|                                                           |
|   +---------------------------------------------------+   |
|   |        System WebView (K'NEX Flow Studio UI)      |   |
|   |  - Blocks / KinexBasic Editor                     |   |
|   |  - 2D Arena & SFC State Simulator                 |   |
|   +---------------------------------------------------+   |
|                             ^                             |
|                             | JS Bridge / WebMessage      |
|                             v                             |
|   +---------------------------------------------------+   |
|   |        Android Host Layer (Kotlin or Rust NDK)    |   |
|   |  - Prompts: "Allow access to K'NEX Control Box?"   |   |
|   |  - UsbManager.openDevice() -> claims HID Interface |   |
|   |  - 64b bulkTransfer() IN/OUT streaming            |   |
|   +---------------------------------------------------+   |
+-----------------------------------------------------------+
                              |
               [USB-C to USB-B / OTG Cable]
                              v
+-----------------------------------------------------------+
|     K'NEX Control Box (VID: 0x2A3A, PID: 0x03E8)          |
|  - Logic powered via USB (5V)                             |
|  - Motors powered via 9V DC Adapter / 6x AA Batteries     |
+-----------------------------------------------------------+
```

### 7.2 Android Deployment Options

1. **Option A: Lightweight Kotlin Native Shell + Embedded Web Assets (Simplest APK)**
   * A clean ~300-line native Android project using standard Android `WebView`.
   * Directly uses Android's `UsbManager` and `UsbDeviceConnection` to stream 64-byte HID packets.
   * Exposes a simple JavaScript bridge (`window.AndroidBridge.sendReport(bytes)` and event callbacks).
   * Result: **Ultra-lightweight ~5–8 MB APK** with zero runtime dependencies.
2. **Option B: Tauri v2 Android Target**
   * Uses Tauri's official Android target. The Rust backend communicates with Android's USB manager through JNI.
   * Result: **~12–15 MB APK** unified under the same Rust/Tauri toolchain as desktop.

---

## 8. Implementation Milestones

For granular task checkboxes and active progress, see [STANDALONE_TODO.md](STANDALONE_TODO.md).

1. **Phase 1: Workspace Perspectives & Resizable Arena (Frontend UI)** — *Completed*
   * Implemented `js/workspace-views.js` (`simplified`, `programming`, `debugging`, `advanced` via `F1`–`F4`), `js/split-layout.js` for the resizable 2D Arena, stacked SFC companion view, and `data-dock-density="essential|full"`.
2. **Phase 2: Python Desktop Launcher (`knexflow_library/desktop.py`)** — *Completed*
   * Implemented `pywebview` desktop entry point, `knexflow app` CLI flags, and `--app` browser fallback.
3. **Phase 3: Standalone Desktop Packaging Pipeline (`tools/build_standalone.py`)** — *Completed*
   * Implemented PyInstaller packaging, pure-Python `sync_web_assets.py` + freshness test, Linux `udev` setup helper, and GitHub Actions release matrix.
4. **Phase 4: Mobile & Ultra-Lightweight Micro-Binary (Android / Tauri v2)** — *Completed*
   * Implemented Android Kotlin USB-OTG WebHID bridge (`js/android-bridge.js`), Tauri v2 micro-binary build (~13.8 MB stripped), and zero-port `stdin`/`stdout` `compile_program` IPC bridge.
5. **Phase 5: Hardware Ergonomics, Flash Progress & Desktop Polish** — *Active*
   * Incremental flash progress (`onProgress`) and inline compiler diagnostics, USB hotplug & silent auto-reconnection, and Tauri system tray, dynamic window title, and NSIS/MSI installer packaging.

---

## 9. Architecture Principles for Seamless Feature Sync

To ensure that newly developed features are instantly available across both Web and Standalone Desktop/Mobile without manual syncing or divergence:

### 9.1 The "Single Surface" Principle (Zero Forked HTML/JS)
* **Single Shared DOM**: Maintain only one `index.html`. Desktop and mobile shells simply load this file with an environment tag (`<html data-env="desktop-pywebview">` or `data-env="browser"`).
* **Automatic Feature Ingestion**: Any new block, language syntax, or sound generator added to the web studio is automatically present in the desktop app on restart.

### 9.2 Platform Abstraction Layer (PAL)
Isolate platform-specific capabilities behind unified interfaces:
* **File Operations**: `KnexStorage.saveProject(data)` routes to browser download on web, native OS save dialog on desktop (`pywebview.api`), and Android Storage Access Framework on mobile.
* **Hardware Transport**: `KnexHardwareBridge` auto-routes to `WebHID` in Chromium browsers, Python HTTP/SSE endpoints in desktop standalone, and native JNI USB-OTG on Android.

### 9.3 Asset Verification in Test Suite (`tools/test_all.py`)
* Create a pure-Python sync utility (`tools/sync_web_assets.py`) to eliminate Node requirements for syncing assets.
* Integrate an asset-freshness check in `tools/test_all.py` that fails CI if root assets have diverged from `python/knexflow_library/web/`.

### 9.4 Perspective Registration for New Features
* Every new UI module registers with `KnexViewManager`:
  ```javascript
  KnexViewManager.registerPanel({
    id: 'myNewFeaturePanel',
    allowedViews: ['advanced'], // Protects 'programming' view from visual bloat
    defaultDockDensity: 'essential'
  });
  ```
  This guarantees that expanding the lab console with advanced features never compromises the simplicity of the student/classroom Programming perspective.

---

## 10. Anti-Bloat Guardrails & Scope Control

To protect the project from feature creep and codebase inflation over time:

### 10.1 The "Hardware Boundary" Litmus Test
Every proposed feature must pass a 3-question filter:
1. *Does it map directly to the physical K'NEX Control Box, PIC16F1527 firmware, or the 2D Arena Digital Twin?*
2. *Does it respect real brick limits (16-byte RAM `var0..var15`, 16 KB flash bytecode, 4 motors, 6 sensor ports)?*
3. *Does it improve the core student workflow (Connect -> Code/Simulate -> Flash -> Test)?*
If a feature fails any of these criteria (e.g. generic cloud services, unrelated IDE plugins, heavy third-party UI widgets), it is rejected or kept as an external script.

### 10.2 Dependency & Asset Size Budgets
* **Zero Runtime JS Frameworks**: No React, Vue, or bulky component suites. Stick to vanilla ES6 classes, precompiled Tailwind CSS, Lucide icons, and Blockly.
* **Standard-Library Python**: The backend relies solely on the Python standard library, except for platform-specific USB HID (`pywinusb`/`hidapi`) and the window shell (`pywebview`).
* **Asset Ceiling**: Total packaged web assets (`web/`) must remain under **5 MB uncompressed**.

### 10.3 Lazy Initialization of Heavy Components
* Audio synthesis contexts (`audio-synth.js`), LCD sprite tools (`image-editor.js`), and high-frequency oscilloscopes must initialize only when their respective perspective or modal is activated, preserving low memory and fast startup on modest classroom hardware.

### 10.4 Deprecation & Code Sunset Policy
* When unified perspectives (`Programming` / `Debugging` / `Advanced`) supersede legacy toggle buttons or redundant status bars, remove the superseded code rather than accumulating legacy compatibility layers.

---

## 11. Hardware & Classroom Deployment Considerations

Practical operational requirements to guarantee smooth operation across school computer labs, laptops, and student environments:

### 11.1 Linux & Raspberry Pi USB Permissions (`udev`)
On Linux, non-root users cannot access `/dev/hidraw*` by default without a udev rule:
* Provide a standalone rule file (`tools/99-knexflow.rules`):
  ```bash
  SUBSYSTEM=="usb", ATTR{idVendor}=="2a3a", ATTR{idProduct}=="03e8", MODE="0666", GROUP="plugdev"
  SUBSYSTEM=="hidraw", ATTRS{idVendor}=="2a3a", ATTRS{idProduct}=="03e8", MODE="0666", GROUP="plugdev"
  ```
* Include a one-line installer helper (`knexflow setup-linux-permissions`) in the CLI.

### 11.2 Screen Resolution & High-DPI Scaling (1366×768 Support)
* Classroom laptops and budget Chromebooks commonly run at 1366×768 or 1080p with 125%–150% scaling.
* All split layouts must feature dynamic breakpoints: side-by-side columns on wide screens (>= 1200px) and vertical/collapsible drawers on compact viewports.
* Dragging any split divider dynamically fires `Blockly.svgResize(workspace)` and `virtualArena.resize()`.

### 11.3 Graceful USB Hotplug & Silent Auto-Reconnect
* When a student unplugs the USB cable during operation:
  1. Catch transport timeouts cleanly without crashing background threads.
  2. Transition UI badges immediately to `DISCONNECTED`.
  3. Enter a silent 1.5-second polling loop that auto-resumes communication the moment the cable is re-inserted.

### 11.4 100% Offline Air-Gapped Operation
* Never rely on runtime external network requests or CDN dependencies.
* All fonts, icons, Blockly modules, and compiler assets are packaged locally to ensure reliability during offline school competitions and strict firewall environments.

### 11.5 Motor Power Warning Indicator in Essential Dock
* USB 5V delivers logic power only; motors require 9V DC or 6x AA batteries.
* If voltage telemetry reports `< 6.5V` while connected, display an amber badge: `⚠️ Motor Power Offline (Check 9V Switch)` directly inside the compact Essential dock to eliminate student confusion.





