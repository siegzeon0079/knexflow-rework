# K'NEX Flow — Project Status, Safety Constraints & Roadmap

Status updated: 2026-12-13 11:10

> **Quick Navigation:** [Capabilities](#1-current-capabilities--architecture-summary) · [Active Roadmap](#2-active-roadmap) · [Open Investigations](#3-open-investigations--on-hold-items) · [Safety](#4-hardware-safety-constraints) · [Test Health](#5-validation--test-health) · [Architecture](#6-architectural-reference-standalone-smart-lowering-vs-usb-tethered-mode) · [Completed Log](#7-completed-milestone-log)

---

## 1. Current Capabilities & Architecture Summary

- **Portable Project Bundler (`.knexproj`) & Cross-Language Packaging (`js/project-bundler.js`, `python/knexflow_library/project.py`):**
  - **Single-File Open Specification (`.knexproj`):** Self-contained, cloud-free JSON archive bundling program representations (KinexBasic text code and Blockly XML workspace DOM), active editor mode (`text` or `blocks`), hardware assets (up to 32 128×64 LCD bitmap frames and RTTTL audio tracks), digital twin simulation settings (arena map preset, robot pose, drivetrain geometry, obstacle layouts), and target hardware metadata.
  - **CRC32 Cryptographic Integrity & Tamper Detection:** Standard polynomial (`0xEDB88320`) deterministic CRC32 payload verification across both JavaScript and Python implementations, guarding against corrupted file transfers or incomplete downloads in classroom lab environments.
  - **Web Studio 1-Click Export & Open Actions:** Fully integrated `#exportProjectBtn` ("Export .knexproj") and `#importProjectBtn` ("Open .knexproj") in the Web Studio Library menu with automatic local library storage (`saveProgram()`), editor mode synchronization, LCD frame array restoration, and Virtual Arena twin realignment.
  - **Cross-Language Parity & Direct Bytecode Compilation:** Full bi-directional parity between `js/project-bundler.js` and `python/knexflow_library/project.py` (`KnexProject`), with `KnexProject.compile()` directly generating native `CompiledProgram` bytecode packages ready for USB HID flashing.

- **Visual 128×64 LCD Pixel Canvas & Sprite Studio (`js/image-editor.js`, `js/lcd-studio-ui.js`, `python/knexflow_library/image.py`):**
  - **Pixel-Precise Interactive Canvas (`js/image-editor.js`):** 128×64 interactive drawing viewport with **Select & Move** marquee tool (visible `#38bdf8` cyan marquee & corner handles, lift/drag, Arrow-key nudging, Copy/Cut/Paste across frames, Flip H/V, Transparent/Opaque background toggle), **Floating Movable Shapes** (`line`, `rect`, `rect_fill`, `circle`, `circle_fill` with `#a78bfa` violet overlay, drag-move, Arrow-key nudging, `#lcdShapeOptionsBar` Center/Apply/Cancel), **PowerPoint/Word-style Floating Text Box** (`#fbbf24` amber overlay, 5×7 ASCII `32..126` bitmap font, `1×`–`3×` scale, Draw/Erase/Invert, live edit/drag/nudge/Center/Apply/Cancel), pencil, eraser, brush sizing, color invert, 4-way shift (with optional wrapping), and 30-step undo/redo history stacks.
  - **Multi-Frame Animation Studio:** Manages up to 32 frames (Frames 0..31, matching hardware 32 KB `imageArea`), inline `#lcdCopyFrameBar` frame copy/clear operations, native Tauri `save_export_file` PNG export, `rAF` + `Uint32Array` `ImageData` rendering, and configurable 1–15 FPS animation playback.
  - **Preset Graphic Library:** Built-in stamps including Official Lion Mascot (🦁), Robot Eyes (Neutral, Happy, Wink), Radar Sweep Reticle, Battery Gauge (100%), Heart Icon, and Checkerboard pattern.
  - **Themed LCD Matrix & Live Hardware Dock Mirroring:** Multi-theme dot-matrix bezel emulation (Emerald LCD, Amber Phosphor, Classic B&W) with live mirroring to `#virtualLcdCanvas` in the Live Hardware Dock.
  - **Cross-Language Code & Bytecode Exporters:** 1-click KinexBasic code insertion (`display image <frame>`), 1,024-byte hex array clipboard export, overlay-suppressed PNG export (`#lcdDownloadPngBtn`), lossless bit-exact `4×` interior cell PNG re-import across all 3 LCD themes (`green`, `amber`, `mono`), bimodal auto-polarity sprite thresholding, and Floyd-Steinberg photo dithering fallback (`js/image-editor.js`, `js/lcd-studio-ui.js`). Bit-exact parity with native controller bitmap layout (8 horizontal bands × 128 columns, 1,024 bytes/frame).

- **Cross-Language Programming Suite (KinexBasic, Visual Blockly, Python SDK & IEC 61131-3 SFC):**
  - **KinexBasic (`.kbas`):** Modularized text language (`js/text-programming.js`, `js/text-lexer.js`, `js/text-xml-compiler.js`, `js/text-runtime.js`, `python/knexflow_library/parser.py`). Supports Python-style 4-space indentation or BASIC-style explicit block terminators (cannot be mixed in one file), with **100% JS↔Python parser parity (`248/248` catalog commands)** including custom waveform synth sweeps, variable loop counts (`for count times:`), and normalized equivalent binary button comparisons (`> 0`, `>= 1`, `< 1`, `<= 0` -> `== 1` / `== 0`). Features **IDE-grade autocomplete** (ranked multi-mode matching + semantic tags, context-aware mid-line token completion, live program symbol extraction, color-coded category badges/hints, flex-contained Quick Reference footer, and a persistent floating caret popup), plus **11 built-in 1-click runnable examples** (6 Kit Component Tutorials + 5 Full Projects). Includes runtime variables, arithmetic expressions, math primitives (`abs`, `min`, `max`, `clamp`, `%`, `sqrt`, `pow`, `log2`, `sin`, `cos`), constants, parameterized procedures (`def proc(a, b)` / `call proc(10, 20)`), early `return`, `Switch`/`Case`, `wait until <cond> timeout <sec> [else ...]`, bounded loops (`for`, `repeat`, `while`), unbounded `loop:`, `break`/`continue`, event handlers (`when started:`, `when button(P) pressed:`, `when distance(P) < T:`, `every S seconds:`), thread synchronization (`wait for thread <name>`), fixed-size arrays (`N <= 8` dynamic indexing on brick; unbounded in Tethered RPC mode), in-code `drivetrain` geometry configuration, `follow_line_diff` macros, motor/drivetrain commands, ISD2130 audio (`8000 Hz` default parity across Python/WebHID/Tauri/Studio proxy), and LCD output.
  - **Visual Blocks (Blockly):** **59 custom blocks** (`js/blocks.js`, including `knex_image_bank`, `knex_wait_until`, `knex_array_get_dyn`) and runtime JavaScript code generators (`js/generators.js`) organized across 9 robotics domain categories, with full bidirectional decompilation (`blockChainToText` / `workspaceToText` in `js/text-xml-compiler.js`, including standard Blockly `controls_if`, `controls_repeat_ext`, `controls_whileUntil`, `controls_for`, `controls_flow_statements`, `variables_set`, `math_change`, `logic_*`, `math_*`, and `knex_*_value` blocks).
  - **Python SDK (`KnexBox` & `knexflow_library.devices`):** Fluent builder API (`python/knexflow_library/box.py`, `builder.py`, `kinematics.py`, `media.py`) and VEX-style classroom abstraction layer (`Brain`, `Drivetrain`, `Motor`, `Bumper`, `DistanceSensor`, `TouchLED` in `devices.py`).
  - **Sequential Function Chart (SFC) State Machine & Interactive Stepper (`js/sfc-model.js`, `js/sfc-view.js`, `tests/sfc-stepper.test.js`):**
    - **IEC 61131-3 Visual State Chart Model:** Renders sequential steps (including `knex_drivetrain_config`, `knex_procedure_return`, `knex_thread_join`), transitions, decision branches, cyclic loop feedback paths, procedure subcharts, and concurrent thread AND-divergence/convergence (`===`).
    - **Interactive State Machine Simulation & Stepper (`KnexSfcStepper`):** Virtual state machine token progression with visual active step badges (`.sfc-step-active`, `.sfc-token-badge`), manual step selection via direct click, clickable condition forcing (`.sfc-transition-forced`), play/pause/reset controls, variable execution speeds (100ms–2000ms), concurrent multi-thread simultaneous token stepping, automatic loopback cycling, and real-time virtual actuator status telemetry (Motors A–D, LCD, Sound).

- **Pure-Python Bytecode Compiler, Symbolic IR & Smart Lowering:**
  - Modular stdlib-only compiler (`compiler.py`, `compiler_blocks.py`, `compiler_expressions.py`, `compiler_flow.py`, `compiler_charts.py`), typed symbolic IR (`ir.py`), two-pass label-resolving assembler (`codegen.py`), bytecode disassembler (`disassembler.py`), and compile-time control-flow graph validator (`validate_bytecode_cfg`).
  - Matches all 57 official vendor `.knexpackage` fixtures byte-for-byte across linear, conditional, while-loop, procedure, and 16-thread concurrent charts without requiring the vendor GUI or 32-bit .NET DLLs.
  - Supports the complete PIC16F1527 RPN token set (`distance`, `button`, `light`, `light2`, `lightdiff`, `color`, `color2`, `color_range`, `sound`, `mic()`, `motor_speed`, `motor_dir`, `output_color`, `elapsed_time()`, `random()`).
  - Bridges high-level constructs to standalone PIC hardware without custom firmware opcodes via **Compiler Smart Lowering**: inline decision trees for math primitives (4-step Heron RPN for `sqrt(x)`, binary multiplication trees and balanced decision trees for `pow(b, e)`, and 4-stage binary range reduction + Padé rational approximants for `log2(x)` with $\le 1$ shared scratch register `_math_tmp`), static float register allocation (`var5`..`var15`) for procedure parameters, synthetic completion variables for thread joins, optical channel sampling ladders for line following, and nested `if/else` switch ladders for dynamic array indexing (`N <= 8`).

- **USB HID Tethered Hardware RPC Execution (`box.run_tethered()`):**
  - Executes unconstrained Python host logic (unbounded arrays, 64-bit float math, deep recursion) while streaming 50 Hz control packets (`0x49 0x49 SetMotorValue`, `0x49 0x4A SetOutputValue`) and reading 50 Hz sensor telemetry over USB HID (`python/knexflow_library/box.py`, `transport.py`).

- **1-Click Remote Execution & Audio Playback on Physical Brick (Development Slot 255):**
  - Compiles control bytecode and ISD2130 ADPCM sound assets, stages them into volatile Development Slot 255 (`0xFF`), and dispatches opcode `'CA'` (`CP_Start`) over USB HID in a single action without requiring manual membrane keypad slot selection.
  - Integrated across Web Studio (`RUN ON BRICK (WITH AUDIO)`), Studio Server API (`POST /api/run-dev`), Python SDK (`box.run()`, `box.play_on_hardware()`), and CLI (`knexflow run <script>`).

- **Interactive 2D Virtual Robot Arena & Non-Blocking Browser Execution Engine:**
  - **2D Physics Digital Twin (`js/virtual-arena.js`):** 60 FPS differential drive and 4-motor quad drive simulation (Ports A–D with independent rotation accumulators) calibrated to physical K'NEX geometry (54 mm wheels, 135 mm track width, 220 mm/s linear velocity). Features ultrasonic raycasting, underside dual optical reflectance sensing, tactile bumper collision physics, pointer drag-and-drop repositioning, 5 classroom map presets (Open Field, Obstacle Slalom, Oval Track, Figure-8, Color Zones), and live synchronization with USB HID Packet 2 motor telemetry.
  - **Asynchronous Browser Runner (`js/generators.js`, `js/app.js`):** Non-blocking `AbortController`-wired promises for motor rotations, drivetrain distances/turns, relative Cartesian waypoint pursuit, real-time virtual LCD text updates, and async procedures with instant Spacebar E-STOP cancellation. Simulator behavior is for visualization and classroom rehearsal, not physical firmware evidence.

- **Web Studio 2.0 IDE, Live Hardware Dock & Offline Vendoring:**
  - **Modular Frontend (`js/app.js`, `js/web-audio-runtime.js`, `js/debugger-ui.js`, `js/telemetry-ui.js`, `js/direct-control-ui.js`):** Split-pane workbench with compact IDE Action Bar (`Library` and `Package & Flash` menus), line-numbered code gutter (`#textCodeGutter`), command autocomplete, smart conditional `#powerWarningBanner` (hidden by default; shown automatically only when live connected hardware reports `< 6.5V` motor rail voltage, with a 1-line 9V/6×AA reminder in `#settingsTray`), and collapsible **Live Hardware & Telemetry Dock** (`#liveHardwareDock`).
  - **Center-Zero Bidirectional Motor Gauges & Virtual Control Box:** Calibrated center-zero motor gauges (`◄ REV | FWD ►`) with distinct port accent colors (A: orange, B: amber, C: blue, D: cyan), 128×64 monochrome virtual LCD canvas (`#virtualLcdCanvas`) with acoustic note banners, interactive 4-button membrane keypad preview (`data[54] ^ 0x0F`), and first-class in-flight debugger panel (`CD`/`CE`/`CC`/`CB` + `var5`..`var15` RAM watch and `'CG'` injection).
  - **Hardened Offline Server (`python/knexflow_library/studio.py`, `vendor/`):** Loopback-hardened HTTP/SSE server (`Host` DNS-rebinding guards, canonical loopback `Origin` CORS reconstruction, literal `/index.html` static-root handling, strict payload validation, `_POST_ROUTES` dispatch table) serving locally vendored assets (`blockly@11.2.2` with bundled `vendor/blockly/media/`, `lucide@1.87.0`, `tailwindcss@3.4.19`, local fonts) with zero external CDN dependencies.

- **Audio Synthesis & Nuvoton ISD2130 ADPCM Hardware Pipeline:**
  - Procedural 8-bit synthesizer (`synth.py`, `js/audio-synth.js`), 12-TET musical note/RTTTL generator (`audio.py`), acoustic male lion roar vocalization model (`generate_lion_roar_wav()`), and automated tone-to-ADPCM compiler (`audio_compiler.py`, `audio_pipeline.py`) packing 131,072-byte `soundArea` partitions with 24-bit checksums, intelligent zero-flash sound asset deduplication, and native Opcode `0x0A OUTPUT_SOUND` volume control (`0x00..0x0F` attenuation).
  - **Autonomous Audio Telemetry & Robotic Voice Synthesizer (`python/knexflow_library/audio_cues.py`, `js/audio-cues.js`):** Pure-math procedural audio telemetry cues (`ready`, `obstacle`, `warning`, `error`, `success`, `scan`, `click`, `low_battery`) and 3-formant digital vocal tract robotic voice prompt synthesizer (`"ready"`, `"go"`, `"obstacle"`, `"warning"`, `"stop"`, `"error"`, `"complete"`), automatically compiled into ISD2130 ADPCM sound partitions and lowered to Opcode `0x0A` via KinexBasic `cue`/`say`, Blockly `knex_audio_cue`/`knex_voice_say`, and Python `box.cue()`/`box.say()`.

- **128×64 Monochrome Graphic LCD & Procedural Animation Engine:**
  - Page-based bitmap encoder (`image.py`, 8 bands × 128 columns = 1,024 bytes/frame, up to 32 frames in 32 KB `imageArea`), Floyd-Steinberg GIF dithering, procedural animations (Official Lion Mascot 🦁, OIIA Spinning Cat, Radar Sweep, Robot Eyes, Diagnostic Dashboard, Reaction Stopwatch), and Opcode `0x0B OUTPUT_IMAGE` compilation.

- **Autonomous Navigation, CAD Kinematics & ROS 2 Educational Bridge:**
  - **Waypoint Navigation (`knexflow_library.navigation`):** 2D PID controller with shortest-arc heading wrapping in $[-\pi, \pi]$, two-phase rotate/transit maneuvers, ultrasonic obstacle hold (< 15 cm), and Motor Action 4 (`RotationsResetPosition`) closed-loop encoder origin homing.
  - **ROS 2 Bridge (`knexflow_library.ros`):** Standalone pure-Python and native `rclpy` bridge publishing `/odom`, `/tf`, `/range`, `/battery_state`, and `/diagnostics`, subscribing to `/cmd_vel` with 250 ms deadman watchdog and RViz2/Foxglove config exporters.
  - **3D CAD Integration (`knexflow_library.cad`):** Parses K'NEX Studio `.json` chassis models, computes BOM and mass, and extracts wheelbase/drivetrain geometry.
  - **Classroom Curriculum (`docs/curriculum/`, `examples/notebooks/`):** 5 student labs with automated Jupyter notebook execution tests (`tests/python/test_curriculum_notebooks.py`).

- **USB HID Protocol, Factory Diagnostics & Hardware Baseline:**
  - Demuxed USB HID transport (`DemuxedTransport` in `transport.py` separating 50 Hz `0xFF 0x00..0x03` telemetry from `0x01 0x4F` command ACKs) supporting both `hidapi` and native Windows `PyWinUsbTransport`.
  - Supports Stored Slot upload (`Slots 0–9`), volatile Dev Slot staging (`Slot 255`), In-Flight Debugger opcodes (`CA`–`CH`), Motor Action 4 homing, 50 Hz Port 7 microphone (`data[50..51]`) and membrane keypad (`data[54] ^ 0x0F`) streaming, and factory production commands (`'XC'` serial string, `'XD'`/`'XE'` flash & mic self-tests, `'XH'` 128-byte ultrasonic sensor EEPROM calibration read).
  - Board hardware documentation confirms a dual-MCU architecture (Main Microchip PIC16F1527 MCU + Slave sensor/audio MCU), MCP6004 quad op-amp, Nuvoton ISD2130YYI voice/audio IC, and ULN2003A driver IC.

- **ESP32-S3 Wireless Bridge, Standalone On-Chip Studio, BLE GATT & On-Device Audio Offload (`firmware/esp32_knex_bridge/`, `js/esp32-client.js`, `python/knexflow_library/esp32.py`):**
  - **Multi-Transport Bridge (`EspUsbHost`):** Bridges 64-byte K'NEX Control Box HID reports (`VID: 0x2A3A`, `PID: 0x03E8`) over USB-UART Serial (`115200` baud), Wi-Fi TCP (`:3333`), RFC 6455 WebSocket (`:81`), and BLE GATT Nordic UART Service (`6e400001-...`).
  - **On-Device Melody Synthesis & ISD2130 Encoding Offload (`esp32_audio_offload.h`):** Synthesizes all 17 `MELODY_PRESETS`, single notes (`N:...`), retro synth sweeps (`S:...`), and custom `(freq, dur)` pairs (`P:...`) into 16-bit mono PCM in 8 MB Octal PSRAM on the ESP32-S3 (`240 MHz`), encodes directly with a C++ `fast` ISD2130 4-bit ADPCM encoder, packs the 131,072-byte `soundArea` with exact pre-trailer 24-bit `soundChecksum`, and streams `'ME'` (Slot `255`) or `'MD'` (Slots `0–9`) HID reports locally over 12 Mbps USB-OTG — eliminating multi-kilobyte wireless BLE/Wi-Fi sound payload transfers.
  - **Standalone On-Chip Web Studio (`SoftAP` + `LittleFS`) & PlatformIO Toolchain (`platformio.ini`):** Packages 99 gzipped Web Studio assets (~943 KB) into `/w/000.gz`–`/w/098.gz` with short-path route lookup (`web_fs_routes.h`) and 16 MB partition layout (`partitions.csv`), served from ESP32-S3 `WIFI_AP_STA` (`KNEXFlow-Bridge-XXXX`, `192.168.4.1`) with automatic WebSocket attach. Configured for reproducible builds via PlatformIO (`[env:esp32-s3-n16r8]`: `espressif32@8.0.0`, Arduino-ESP32 `3.3.12`, `EspUsbHost@2.10.2`, 16 MB QIO Flash, 8 MB OPI PSRAM, `ARDUINO_USB_CDC_ON_BOOT=0`).
  - **Browser & Python Clients:** `KnexEsp32Client` (`js/esp32-client.js`) supports Web Serial, WebSocket, Web Bluetooth (`connectBle()`), and `stageAudioOffload()` (`AUDIO_STAGE`), wrapped in a WebHID-compatible `asHidDevice()` adapter integrated into Web Studio (`#esp32BleConnectBtn`, `#esp32WsConnectBtn`, `#esp32SerialConnectBtn`, `#esp32AudioOffloadToggle`). Python SDK provides `Esp32SerialTransport`, `Esp32TcpTransport`, `Esp32BleTransport` (`bleak`), and `knexflow esp32 --build-fw/--flash-fw/--build-fs/--flash-fs/--ble-scan/--ble`.

- **Material Design 3 + WIS Blue/Gold Theme System (`css/custom.css`, `index.html`, `js/app.js`, `js/telemetry-ui.js`, `cad-viewer/`, `android/app/src/main/res/values*/`):**
  - **Full M3 Semantic Palette & Dark/Light Surfaces:** Standardized Material Design 3 `--md-sys-color-*` tokens and high-contrast dark and light (`[data-theme="light"]`) surfaces toggled via `#themeModeBtn` (persisted to `localStorage`), complete with dynamic Light/Dark oscilloscope canvas palettes, WCAG-AA compliant Blockly/SFC workspace contrast, and zero GPU blur/pulse overhead.
  - **Unified WIS Blue / Lion Gold Institutional Accents (`data-house="blue"`):** Aligned Web Studio and 3D CAD Viewer 1:1 with the Royal Blue / Sapphire (`#294A99` / `#4DB3FF` / `#005FA8`) and Lion Gold (`#FFDC0E`) Material 3 accent tokens (`#houseSelectorBar` was removed from Web Studio and CAD Viewer in `63cda79`, and updated to standard color names `Red`, `Green`, `Blue`, `Yellow` in `esp32-edge/`).
  - **Unified Android Material 3 DayNight Resources:** Aligned native Android app theme `Theme.KnexFlow` (`Theme.Material3.DayNight.NoActionBar`) with M3 DayNight resources, color palettes, and translucent navigation/status bars.

---

## 2. Active Roadmap

> [!IMPORTANT]
> **Mandatory Git & Repository Practices (Enforced Across All Active Tasks):**
> 1. **Feature Branch Workflow:** Always work on a dedicated feature branch (e.g., `git checkout -b feat/triled-beacon` or `git checkout -b fix/tauri-zero-python`). Never commit untested or partial changes directly to `main`.
> 2. **Asset Synchronization Before Every Commit:** Whenever any file under `docs/`, `js/`, `css/`, `vendor/`, or `index.html` is added or modified, run `python tools/sync_web_assets.py` (syncing `python/knexflow_library/web/` and `android/app/src/main/assets/web/`) and `python tools/build_esp32_web_fs.py --check` (re-running `python tools/build_esp32_web_fs.py` if any web asset changed).
> 3. **Full Unified Test Gate:** Every task must run its targeted unit tests first and then pass `python tools/test_all.py` with **0 failures** (`100% synchronized` + all Node.js and Python tests passing) before committing.
> 4. **Clean Working Tree & Atomic Commits:** Run `git status --short` and `git diff --stat` before each commit to verify zero untracked build caches (`build/`, `dist/`, `*.egg-info/`, `.pio/`, `*.ino.cpp`, `src-tauri/target/`). Use clear conventional commit messages (`feat(beacon): ...`, `fix(tauri): ...`, `docs(todo): ...`).

- **Main Repository Roadmap (`Phases 0–37 / Milestones 0–99` Complete; `Phase 38` Active):** All 100 core roadmap milestones (`0–99`) are complete and archived in Section 7 (`Phase 37` archived in Section 7.6); **Phase 38 (`Milestones 100–102`)** is planned below for defense-in-depth DOM hardening, GitHub secret protection, repo privacy/docs hygiene, and cross-platform release alignment. Repository is **PUBLIC**, `v0.3.6` is published on GitHub Releases (direct-to-draft release CI) & PyPI, `0` open CodeQL alerts, `0` open Dependabot alerts, GitHub Private Vulnerability Reporting is enabled, and live GitHub Pages is deployed at https://siegzeon0079.github.io/knexflow-rework/.
- **Active Side-Project & Backlog Trackers:**
  - **ESP32-S3 Edge Hardware Investigation ([`esp32-edge/TODO.md`](esp32-edge/TODO.md)):** `23 / 24` Milestone tasks complete (`96%`); `E6.3.1`/`E6.3.3` (physical prop/track lighting sweep) queued with ready HIL scripts; Stage C `INMP441` attach gates Task `E4.2` graduation sign-off.
  - **3D CAD Viewer & Set 79100 Twin ([`cad-viewer/TODO.md`](cad-viewer/TODO.md)):** Line Tracker (`Model 1`) and Bi-Ped Robot (`Model 2`) complete (`20/20` tests passing); `Ed-GPT/knex-studio` licensed under MIT per [`Ed-GPT/knex-studio#3`](https://github.com/Ed-GPT/knex-studio/issues/3) (`cad-viewer/vendor/knex-studio/LICENSE`); pending Priority 5 vehicle dynamics calibration and Alternate Models 3–4 (Search & Rescue Robot, Ball Factory).
  - **Standalone Desktop & Perspectives ([`docs/STANDALONE_TODO.md`](docs/STANDALONE_TODO.md)):** Phases 1–5 and all backlog items complete (including instant Web Audio sound-block & KinexBasic line auditioning via `js/sound-audition.js`).

> [!TIP]
> **Model Selection & Phase 38 Execution Guidance:**
> - **Gemini 4 Neon (`gemini-4-neon-medium` / `high`):** Reserved for complex architectural or multi-boundary security reviews if needed.
> - **Gemini 4 Hydrogen (`gemini-4-hydrogen-medium` / `high`):** Use for all Phase 38 execution tasks — DOM/HTML escaping fixes, regression tests, asset deduplication/sync, GitHub security settings, privacy/docs hygiene, version alignment, `CHANGELOG.md`, and release verification (`Tasks 100.1`–`102.2`).

### Active Phase 38 Progress Matrix

| Milestone | Focus Area | Tasks | Status |
| :--- | :--- | :---: | :---: |
| **Milestone 100** | Defense-in-Depth DOM Hardening & GitHub Secret Protection | `0 / 2` (`5` subtasks) | **PLANNED** |
| **Milestone 101** | Privacy Hygiene, Asset Deduplication & Test-Count Parity | `0 / 3` (`6` subtasks) | **PLANNED** |
| **Milestone 102** | Version Alignment, `CHANGELOG.md` & Release (`v0.3.7` / `v0.4.0`) | `0 / 2` (`3` subtasks) | **PLANNED** |

#### Phase 38 (Active) — Defense-in-Depth Hardening, Repo Hygiene & Cross-Platform Release Alignment (Milestones 100–102) [PLANNED]
- [ ] **Milestone 100 — Defense-in-Depth DOM Hardening & GitHub Secret Protection (`js/`, `cad-viewer/`, `python/`, GitHub Repo Settings):**
  - [ ] **Task 100.1 — Eliminate Remaining Unescaped `innerHTML` Sinks (`js/text-editor-ui.js`, `cad-viewer/src/viewer.js`, `js/doc-reader.js`, `python/knexflow_library/visual/timeline.py`):**
    - [ ] `100.1.1` (`js/text-editor-ui.js:253`): Escape `d.severity` and `d.message` (or build gutter tooltip nodes via `textContent`) so diagnostic messages quoting crafted `.kbas` input cannot inject HTML — *Suggested Model: **Gemini 4 Hydrogen***
    - [ ] `100.1.2` (`cad-viewer/src/viewer.js:1396-1423`): Replace `el.bomSummaryBar.innerHTML` and BOM `tr.innerHTML` with safe DOM construction (`textContent`) so untrusted `.knex.json` part data cannot inject markup — *Suggested Model: **Gemini 4 Hydrogen***
    - [ ] `100.1.3` (`js/doc-reader.js:315-319`, `python/knexflow_library/visual/timeline.py:408`): Escape `${err.message}` in `KnexDocReader.open()` error fallback and `${s.action}` in exported HTML timeline — *Suggested Model: **Gemini 4 Hydrogen***
    - [ ] `100.1.4` (`tests/`, `cad-viewer/tests/`, `tests/python/`): Add regression unit tests for HTML-metacharacter diagnostics, untrusted BOM part rows, doc-reader error fallback, and timeline export — *Suggested Model: **Gemini 4 Hydrogen***
  - [ ] **Task 100.2 — Enable GitHub Secret Scanning, Push Protection & Dependabot Security Updates:**
    - [ ] `100.2.1` (GitHub Repo Settings): Enable `secret_scanning`, `secret_scanning_push_protection`, and `dependabot_security_updates` via `gh api` and verify all three report `enabled` — *Suggested Model: **Gemini 4 Hydrogen***
- [ ] **Milestone 101 — Privacy Hygiene, Asset Deduplication, `.gitignore` & Docs Test-Count Parity (`android/`, `cad-viewer/`, `python/`, `esp32-edge/`, `README.md`, `.gitignore`):**
  - [ ] **Task 101.1 — Remove Hardcoded Local Paths, Personal Email & Historical School Strings:**
    - [ ] `101.1.1` (`cad-viewer/tools/extract_parts.py:8`): Replace hardcoded `C:\Users\David\Downloads\kpartslist.pdf` with CLI argument / `KPARTSLIST_PDF` environment variable — *Suggested Model: **Gemini 4 Hydrogen***
    - [ ] `101.1.2` (`python/pyproject.toml:12`, `esp32-edge/TODO.md:173-177`, `.gitignore`): Replace or omit personal Gmail in `pyproject.toml` (`siegzeon0079@users.noreply.github.com`), neutralize historical school/house prose in `esp32-edge/TODO.md`, and add `*.code-workspace` to `.gitignore` — *Suggested Model: **Gemini 4 Hydrogen***
  - [ ] **Task 101.2 — Reconcile Distinct Test Counts Across Docs & Sync Mirrored Assets:**
    - [ ] `101.2.1` (`README.md`, `python/README.md`, `todo.md`): Update docs to accurate distinct test counts (**1,094+ distinct tests**: `1,015+` unified `[489+ root Node + 20+ cad-viewer + 506+ Python]` + `79+` `esp32-edge`, eliminating `cad-viewer` double-counting) — *Suggested Model: **Gemini 4 Hydrogen***
    - [ ] `101.2.2` (`tools/sync_web_assets.py`, `tools/build_esp32_web_fs.py`, `tools/test_all.py`): Sync patched JS assets (`js/text-editor-ui.js`, `js/doc-reader.js`) to Python/Android/ESP32 LittleFS and pass full unified + side-project test gate (`0` failures) — *Suggested Model: **Gemini 4 Hydrogen***
  - [ ] **Task 101.3 — Eliminate Tracked Asset & Data Duplication (`android/`, `cad-viewer/`, `.github/workflows/build-standalone.yml`, `tools/sync_web_assets.py`):**
    - [ ] `101.3.1` (`android/app/src/main/assets/web/`, `.gitignore`, `.github/workflows/build-standalone.yml`, `tests/android-bridge.test.js`): Resolve `.gitignore:67` vs. 86 tracked files conflict by ensuring Android CI/Gradle syncs web assets on demand via `python tools/sync_web_assets.py` and untracking the duplicate mirror (`git rm -r --cached android/app/src/main/assets/web/`) — *Suggested Model: **Gemini 4 Hydrogen***
    - [ ] `101.3.2` (`cad-viewer/src/knex-parts-data.js`, `cad-viewer/src/knex-parts-data.json`): Deduplicate the 882-part catalog so only a single canonical file is tracked (verifying browser ESM, Node tests, and `cad-viewer/tools/` references) — *Suggested Model: **Gemini 4 Hydrogen***
- [ ] **Milestone 102 — Cross-Platform Version Alignment, `CHANGELOG.md` & Release (`v0.3.7` / `v0.4.0`):**
  - [ ] **Task 102.1 — Synchronize Versions Across Packages & Author `CHANGELOG.md`:**
    - [ ] `102.1.1` (`python/pyproject.toml`, `python/knexflow_library/__init__.py`, `package.json`, `src-tauri/Cargo.toml`, `src-tauri/tauri.conf.json`, `android/app/build.gradle.kts`): Align version metadata across Python, npm, Tauri, and Android (`versionCode` + `versionName`) — *Suggested Model: **Gemini 4 Hydrogen***
    - [ ] `102.1.2` (`CHANGELOG.md`): Create root `CHANGELOG.md` summarizing releases through the 25+ post-`v0.3.6` improvements (Kit Component Tutorials, LCD Floating Shapes & Lossless PNG Import, MIT CAD attribution, Conditional Power Banner, CodeQL Alert Zero & Phase 38 hardening) — *Suggested Model: **Gemini 4 Hydrogen***
  - [ ] **Task 102.2 — Tag, Publish Release & Verify Workflows:**
    - [ ] `102.2.1` (GitHub Releases / PyPI / Pages): Tag release on `main`, verify `build-standalone.yml` + `publish.yml` + `pages.yml` succeed, and archive Phase 38 in `todo.md` Section 7 — *Suggested Model: **Gemini 4 Hydrogen***

---

## 3. Open Investigations & On-Hold Items

- **`[INVESTIGATION — Studio / Teleop Enhancement]` Host-Tethered Natural Voice Control ("Go", "Stop", "Turn") via Web Speech API & Python:**
  - **Context:** True natural language voice recognition of spoken commands offloaded to the host PC/laptop microphone, bypassing microcontroller DSP and memory constraints completely.
  - **Proposed Architecture:**
    - Integrate a voice command toggle in the Web Studio Live Dock leveraging the browser's native **Web Speech API** (`webkitSpeechRecognition` / `SpeechRecognition`) or Python SDK keyword listener.
    - Directly maps recognized speech tokens (`"go"`, `"stop"`, `"forward"`, `"reverse"`, `"turn left"`, `"turn right"`, `"speed up"`, `"slow down"`) into sub-10 ms USB HID reports (`'II'` direct motor drive, `'CB'` + zero-speed `'II'` emergency stop). Fully hands-free operation with zero microcontroller overhead.

- **`[INVESTIGATION — ESP32-S3 Edge Hardware]` On-Board ESP-SR Offline Voice Command Recognition (`WakeNet` + `MultiNet` + I2S Mic):**
  - **Context:** While the K'NEX Port 7 microphone streams at 50 Hz (sufficient for volume/clap/cadence triggers, too slow for speech), the ESP32-S3-N16R8 has SIMD/PIE instructions, 8 MB Octal PSRAM, and 16 MB Flash capable of running Espressif **ESP-SR** offline command recognition directly on-chip.
  - **Current Status:** Firmware (`EdgeSrAudio`, `WakeNet9` + `MultiNet6`) and PlatformIO `voice`/`multimodal` builds are implemented in the isolated [`esp32-edge/`](esp32-edge/TODO.md) side project; physical Stage C bench validation remains gated on `INMP441` hardware attachment ahead of [`esp32-edge/docs/GRADUATION_RFC.md`](esp32-edge/docs/GRADUATION_RFC.md) graduation.

- **`[INVESTIGATION — ESP32-S3 Edge Hardware]` DVP Camera MJPEG Streaming & Edge Vision (ESP32-S3-N16R8 CAM):**
  - **Context:** ESP32-S3-N16R8 boards equipped with a DVP camera connector and 8 MB Octal PSRAM can capture and buffer camera frames alongside `EspUsbHost`.
  - **Current Status:** Prototyped and Stage A/B HIL-verified in [`esp32-edge/`](esp32-edge/TODO.md) (OV2640 RGB565 blob/line/bbox tracking, `:82/stream` MJPEG + `:81` WebSocket `P95 = 19.12 ms`, and `<= 100 ms` armed E-STOP); production firmware promotion remains held behind [`esp32-edge/docs/GRADUATION_RFC.md`](esp32-edge/docs/GRADUATION_RFC.md).

- **`[INVESTIGATION — Mitigated]` Motor A Incident:**
  - Mitigated via mandatory preflight checks and explicit motor safety stops; hardware root cause remains unconfirmed (see Milestone 49 physical validation and operational constraints).

- **`[INVESTIGATION — Requires Authorization]` ISD2130 Single-Entry Historical Payload:**
  - Automated multi-note and multi-asset ISD2130 ADPCM sound banks are verified working on physical hardware (Milestones 54, 56, 57, 20, 52). For the historical repeated-A4 fixture (41,045 bytes; SHA-256 `3674CA2FECF8C87E8FD90574239F386443C789B0E1B165ABC0F441E13540EF25`), ID 0 playback succeeded in a two-entry development program while an earlier single-entry run was inconclusive. Any further raw payload A/B testing requires separate hardware authorization.

- **`[INVESTIGATION — Unverified on Hardware]` Disconnected Ultrasonic Sensor Behavior:**
  - Physical firmware behavior when querying an unplugged ultrasonic distance port in standalone bytecode remains unverified. Browser simulator disconnection supports software UI checks only, not firmware conclusions.

- **`[BLOCKED — Protocol Unsupported]` Stored-Program Bytecode Readback (`Slots 0–9`):**
  - Vendor decompilation and firmware inspection confirmed only slot metadata query (`CP_GetCurrentDownload` / `'MG'`) and host-to-controller upload (`CP_Download_ControlProgram` / `'MC'` + `'MD'`). No stored-bytecode readback opcode exists in main MCU firmware. Unknown `'MD'` phases must never be probed against physical hardware.

- **`[ARCHIVED — Branch `origin/feat/studio-field-teleop`]` Standalone Studio Field Teleop Prototype:**
  - Implemented and tested on `origin/feat/studio-field-teleop` (commits `68bf8bb`, `acfda72`), then superseded on `main` by the integrated Dock **2D Virtual Robot Arena** (`js/virtual-arena.js`, Milestone 50) and CAD library (`knexflow_library.cad`).

- **`[SHELVED — Feature Not Viable / Not Currently Needed]` IEC 61131-3 Ladder Diagram (LD) Web Studio UI & Live Transpilation:**
  - **Status:** Shelved per user feedback; UI components and reverse-transpilation hooks removed from Web Studio.
  - **Findings & Technical Impedance:**
    - *Impedance Mismatch:* IEC 61131-3 Ladder Diagrams evaluate cyclic, top-to-bottom scan loops ($50\text{ Hz}$ continuous execution) with latching/unlatching coils and contacts. KinexBasic and Blockly are sequential, event-driven, and procedural (`wait`, `when button pressed`, etc.).
    - *Source Code Mutation Conflict:* Attempting reverse-decompilation and bidirectional synchronization between sequential programs and ladder rungs led to synthetic artifacts (`loop:`, `_alwaystrue == 1` rungs) that clobbered user-authored Blockly and KinexBasic code when switching tabs or loading preset circuits.
    - *Current Resolution:* Ladder Diagram UI (`#ldModeBtn`, `#ldWorkbenchPanel`) and transpilation hooks were completely removed from [`index.html`](index.html) and [`js/programming.js`](js/programming.js). Headless modules (`js/ld-model.js`, `python/knexflow_library/ld_model.py`, `js/ld-transpiler.js`, etc.) and automated test fixtures (`tests/ld-model.test.js`, `tests/python/test_ld_model.py`, etc.) are retained for regression verification.

- **`[EXPLORATORY]` Rich Code Editor (Monaco / CodeMirror) Evaluation:**
  - Evaluate Monaco/CodeMirror integration only if advanced classroom editing needs outweigh zero-dependency offline simplicity and bundle size.

---

## 4. Hardware Safety Constraints

- **Stored Slot Execution (`Slots 0–9`):** Programs uploaded to non-volatile EEPROM/Flash slots `0–9` are started manually by the user on the Control Box membrane keypad. Host start commands (`'CA'`) do not take a slot index and must never be dispatched automatically after a stored-slot upload.
- **Volatile Development Slot Execution (`Slot 255 / 0xFF`):** Interactive 1-click execution and remote audio playback use volatile Development Slot `255` (`upload_dev()`), which stages bytecode and ISD2130 sound data into scratch memory and issues `'CA'` (`CP_Start`) without modifying stored slots `0–9`.
- **Predictable Motion & Preflight Guards:** Physical motor tests require fresh `Stopped` interpreter telemetry and healthy battery voltage (`> 7.0V`) prior to actuation. Compiler passes automatically emit terminal motor safety stops when explicit stop-all blocks are omitted.
- **Loop Bounds & Active Collision Veto:** Bounded loop defaults prevent accidental infinite lockups for novice students. Interactive teleoperation (`knexflow drive`) and the ROS 2 bridge enforce an active ultrasonic collision auto-brake (`< 15.0 cm`) that halts forward velocity while permitting reverse and spin clearance.
- **Bootloader & Production Command Policy:** Main (`'XA'`, `'YA'`, `'YB'`, `'YC'`) and Slave (`'PA'`, `'PB'`) firmware bootloader opcodes and destructive production erase/write commands (`'XB'`, `'XF'`, `'XG'`, `'XI'`, `'XJ'`, `'XK'`, `'XL'`) are documented strictly for architectural reference and must never be transmitted during normal operation or testing.

---

## 5. Validation & Test Health

- **Unified Automated Test Suite (`python tools/test_all.py`):** **1,015 / 1,015 tests passing (100% pass rate)** across the unified suite (**489** root Node.js + **20** `cad-viewer/` + **506** Python), plus **79 / 79** in `esp32-edge/` (**1,094 distinct tests total**):
  - **Node.js Test Suite (`node --test tests/*.test.js` + `cad-viewer/tests/*.test.js`):** **509 passing tests** (`489` root + `20` `cad-viewer/`) across protocol framing, Blockly blocks/generators (`59` custom blocks + bidirectional standard Blockly decompilation), KinexBasic lexer/XML compiler/runtime/formatter/linter/IDE autocomplete (including binary button normalization and escaped string decompilation), offline JS bytecode compiler & symbolic IR (with multi-pass XML comment sanitization), platform/Android/Tauri bridges, ESP32 Web Serial/WebSocket/Web Bluetooth client & on-device audio offload, workspace perspectives & split layout, SFC model/view/stepper, LD model/renderer/transpiler, 2D virtual arena, debugger/telemetry/direct-control/firmware UIs, LCD pixel editor (Select & Move marquee overlay, Floating Movable Shapes, Floating Text Box, lossless PNG theme re-import) & studio UI, project bundler, audio telemetry / formant voice synthesis, GPU 3D compositor lifecycle optimization, webpage integration (11 runnable KinexBasic examples, conditional power banner, & M3 theme parity), High-DPI canvas scaling, cross-language DSL conformance, and 3D CAD viewer / parts catalog.
  - **Python Test Suite (`python -m unittest discover -s tests/python -v`):** **506 passing tests** across compiler parity, symbolic IR, CFG validation, disassembler, audio/ADPCM synthesis, procedural audio cues / voice synthesis, 128×64 LCD graphics, project bundling, hardware visualizers, in-flight debugger, autonomous navigation, 3D CAD viewer & 79100 robotics models, ROS 2 bridge, LD core/transpiler, standalone desktop & PyInstaller build tooling, hardened local Studio HTTP/CORS server, curriculum notebooks, Dev Slot 255 execution, USB Tethered RPC, session service, ESP32-S3 Serial/TCP/BLE bridge & native C++ `esp32_audio_offload.h` synthesis/ADPCM verification, LittleFS packager & PlatformIO build toolchain, cross-OS HID transport matrix, formatter/linter CLI, acoustic cadence detection, and math lowering.
- **Isolated Side-Project Suites:**
  - **3D CAD Viewer (`node --test cad-viewer/tests/*.test.js`):** **20 / 20 passing** (Line Tracker, Bi-Ped Robot, parts catalog, M3/WIS theme parity, and safe HUD rendering; also included in `tools/test_all.py`).
  - **ESP32-S3 Edge Hardware (`node --test esp32-edge/tests/*.test.js`):** **79 / 79 passing** across 9 suites (including `sanitizeMjpegUrl()` scheme validation; run separately in CI).
- **Official Vendor Fixture Parity:** **57 / 57 official `.knexpackage` fixtures** matched byte-for-byte (`tests/fixtures/compiler/`).
- **Physical Hardware Verification Matrix (`VID: 0x2A3A, PID: 0x03E8`):**
  - **Stored Slot 0:** Verified `motor_ab_test`, `closed_loop_button_test`, `obstacle_avoidance_test`, `sound_motion_test`, `sound_obstacle_avoidance`, `lion_mascot`, `WaypointPath`, and `PatrolHoming` (Motor Action 4 origin tare + multi-loop ultrasonic waypoint patrol).
  - **Stored Slot 1:** Verified `motor_rotation_test` (closed-loop 2.0-rotation encoder positioning on Motors A & B with zero overshoot).
  - **Stored Slot 2:** Verified `variable_state_machine` and `AsciiRobotFace` (multi-branch conditional convergence inside continuous loops).
  - **Stored Slot 3:** Verified `OiiaOiiaCat` (16-frame 3D LCD animation + 150 BPM audio + Motor A turntable + TriLED beat pulse).
  - **Stored Slot 4:** Verified `LcdDashboard` (4-screen diagnostic telemetry dashboard with single-button cyclic navigation).
  - **Stored Slot 5:** Verified `ReactionBench` (hardware timer `0x06 0xFA` + PRNG `0x06 0xFB` reaction stopwatch with false-start detection).
  - **Volatile Dev Slot 255 (`0xFF`):** Verified 1-click staging and `'CA'` remote start, ISD2130 speaker playback, ESP32-S3 `AUDIO_STAGE` on-device PSRAM audio synthesis & ISD2130 ADPCM offload (`COM5`, `13,405 B` staged in `1.19s`, `upload_dev` `1.34s` uncached / `0.48s` cached), procedural audio telemetry & robotic voice cues (`examples/standalone_audio_telemetry.kbas`), hardware breakpoint trapping (`'CF'`/`'CH'`) into `Paused` state (`state=2`), Packet 3 thread PC reporting, single-stepping (`'CC'`), live RAM variable injection (`'CG'`), resume (`'CE'`), halt (`'CB'`), and multi-level playback volume control with zero-flash ISD2130 ADPCM sound asset deduplication.
  - **Passive & Factory Probes:** Verified 50 Hz Port 7 microphone (`data[50..51]`), 4-button membrane keypad (`data[54] ^ 0x0F`), `'XC'` serial query, `'XD'`/`'XE'` self-tests, and `'XH'` Port 2 ultrasonic EEPROM calibration table extraction.

---

## 6. Architectural Reference: Standalone Smart Lowering vs. USB Tethered Mode

While the standalone PIC16F1527 microcontroller has fixed architectural constraints (16 float variable registers, shallow call stack, and no pointer indirection opcodes), K'NEX Flow unlocks advanced programming features through **USB Tethered Hardware Mode (`box.run_tethered()`)** and **Compiler Smart Lowering**:

| Language Feature | Standalone Brick Hardware Limit | Execution in USB Tethered RPC Mode | Execution on Standalone Brick via Smart Lowering |
| :--- | :--- | :--- | :--- |
| **Dynamic Array Indexing (`arr[i]`)** | Fixed 4-bit register addressing; no pointer indirection opcodes. | **Host RAM Execution:** Unbounded arrays, 2D grids, and pathfinding queues live in host memory while streaming 50 Hz motor/LED packets over USB. | **Switch-Ladder Lowering (`Task 53.8`):** For arrays $N \le 8$, the compiler synthesizes a nested `if/else` decision dispatch tree across indices $0 \dots N-1$. |
| **String Variables & Formatting** | Registers are strictly 32-bit IEEE 754 floats; no string heap. | **Real-Time LCD Streaming:** Host formats dynamic strings and streams `'HA'`..`'HD'` LCD packets to the physical screen. | **Tokenized LCD Buffers (`Task 29.1`):** Compiler embeds formatted string templates using native firmware sensor tokens (`{distance(1)}`, `{var5}`). |
| **Trigonometry (`sin`, `cos`, `atan2`)** | Firmware RPN evaluator lacks trig opcodes; Taylor series overflows stack. | **Host 64-Bit Float Math:** Host computes exact IEEE 754 trig (`atan2`, `hypot`, PID odometry) and streams wheel velocity vectors $(v_L, v_R)$. | **Constant Folding & LUT Lowering (`Task 54.2`):** Compile-time evaluation for literal angles; discrete precomputed lookup table lowered to switch cases for runtime angles. |
| **Non-Linear Math (`sqrt`, `pow`, `log2`)** | Firmware RPN evaluator only exposes `+`, `-`, `*`, `/`, and negate (`0x01`..`0x05`). | **Host 64-Bit Float Math:** Host evaluates `math.sqrt`, `math.pow`, `math.log2` natively in double precision. | **Heron, RPN Tree & Padé Lowering (`Tasks 70.1–70.3`):** 4-step unrolled Heron RPN iterations for `sqrt(x)`, binary multiplication trees / decision trees for `pow(b, e)`, and 4-stage range reduction + Padé rational approximant for `log2(x)` with 0 loops and $\le 1$ shared scratch register (`_math_tmp`). |
| **Recursive Procedures (`def fn(n):`)** | Shallow hardware subroutine return stack without stack frames. | **Host Call Stack:** Arbitrary recursion executes on the host CPU while interacting with physical actuators and sensors at each step. | **Tail-Call Optimization (`Task 54.2`):** Self-tail-recursive procedures transpile into bounded iterative `while` loops with parameter register updates. |

---

## 7. Completed Milestone Log

### 7.1 Foundation: Official Fixture Capture & Pure-Python Compiler Parity (Phase 0 / Milestone 0)

#### Phase 0 — Official Vendor Fixture Capture, Compiler Parity & Core CLI Tooling (Milestone 0)

- [x] **Milestone 0 — Official Vendor Fixture Capture, Bytecode Compiler Parity & Core Hardware Validation (`tests/fixtures/compiler/`, `python/knexflow_library/`):**
  - [x] **Task 0.1 — Motor-Free Wait Fixture Capture:** Captured official `program start → wait 1 → stop` fixture and verified deterministic bytecode outside volatile timestamp offsets `65–70` ([`tests/fixtures/compiler/README.md`](./tests/fixtures/compiler/README.md)).
  - [x] **Task 0.2 — Fixture Manifest & Digest Assertions:** Added official fixture metadata, timestamp notes, header assertions, and SHA-256 bytecode digest verification.
  - [x] **Task 0.3 — Linear Wait Bytecode Emission:** Implemented 136-byte header construction, float wait RPN emission, reverse compile IDs, optional stop-all, and normal-stop emission.
  - [x] **Task 0.4 — Initial Subset Parity & Input Validation:** Verified exact byte parity with official wait fixture and explicit rejection of unsupported blocks, XML DTD/entities, and invalid expressions.
  - [x] **Task 0.5 — Constant-Speed Motor Forward Fixture (`Port A, 30%`):** Captured official fixture and implemented Opcode `0x09 SET_MOTORS` constant-speed encoding and motor header requirement bits.
  - [x] **Task 0.6 — Constant-Speed Motor Reverse Fixture (`Port D, 55%`):** Captured and verified byte-exact parity for reverse direction and Port D header flags.
  - [x] **Task 0.7 — Motor Port & Speed Boundary Fixtures (`Port B 1%`, `Port C 100%`):** Verified all motor ports and speed endpoints (`1–100%`) with rejection tests for out-of-range speeds (`0`, `101`) and invalid ports.
  - [x] **Task 0.8 — RPN Arithmetic Expression Compiler:** Captured official arithmetic fixture and implemented `+`, `-`, `*`, `/`, unary minus, and parentheses matching decompiled vendor precedence rules.
  - [x] **Task 0.9 — Single-Motor Encoder Rotations (`Port A Reverse, 2 Rotations`):** Captured official fixture and implemented rotation action (`3`), completion wait mask, and compiler-inserted terminal safety stops.
  - [x] **Task 0.10 — Coordinated Motor Pairs (`A+D Rotations`, `B+C Continuous`):** Captured official fixtures and implemented independent pair directions/speeds, dual completion masks, and distinct-port validation.
  - [x] **Task 0.11 — Bounded Repeat Loop Expansion (`knex_repeat`):** Captured repeat-2 fixture and implemented linear body unrolling prior to reverse compile ID assignment (capped at `1–100` repeats, depth `8`, `250` max blocks).
  - [x] **Task 0.12 — Numeric Conditional Branching (`knex_if_variable`):** Captured 5 official fixtures covering `then`-only, `then`/`else`, implicit false paths, shared continuations, and motor branches with explicit stop-all continuations.
  - [x] **Task 0.13 — Runtime Variable Assignment & Conditional Read:** Captured official fixture for `MAKE` (`0x0D`) variable assignment followed by conditional comparison.
  - [x] **Task 0.14 — Multi-Variable Allocation & Reassignment:** Captured and matched fixtures for multiple distinct variables and same-variable overwrite.
  - [x] **Task 0.15 — Variable Arithmetic & Self-Increment (`count = count + 1`):** Captured and matched fixtures for two-variable comparisons and arithmetic variable reads.
  - [x] **Task 0.16 — Ultrasonic Distance Sensor Conditional (`Port 1`):** Captured official distance predicate fixture (`0x08`, `port - 1`), sensor ID `1` header byte (`offset 31 + port`), and `0–2500 mm` range check.
  - [x] **Task 0.17 — Distance Predicate with Arithmetic Threshold (`Port 4, >= 100 + 20`):** Verified multi-port indexing, `>=` operator enum, and arithmetic threshold expressions.
  - [x] **Task 0.18 — Distance Predicate with Variable Threshold (`Port 2, limit`):** Verified variable reads inside sensor threshold expressions.
  - [x] **Task 0.19 — Distance Upper-Bound & Port 6 Fixture (`Port 6, <= 2500`):** Verified maximum sensor port index and `<=` comparison enum.
  - [x] **Task 0.20 — Distance Inequality Fixture (`Port 3, != 0`):** Verified `!=` comparison operator and Port 3 encoding.
  - [x] **Task 0.21 — Distance Equality Fixture (`Port 1, ==`):** Verified `==` comparison operator enum.
  - [x] **Task 0.22 — Distance Greater-Than Fixture (`Port 5, >`):** Verified Port 5 sensor metadata and `>` operator.
  - [x] **Task 0.23 — Distance Variable-Plus-Offset Fixture (`Port 2, limit + 20`):** Verified compound variable arithmetic in sensor thresholds.
  - [x] **Task 0.24 — Distance Shared Continuation Layout (`Port 3`):** Verified branch convergence and forward jump fixups for sensor conditionals.
  - [x] **Task 0.25 — Distance Conditional with Constant-Speed Motor Branch:** Verified combined motor + sensor header metadata and mandatory terminal stop-all enforcement.
  - [x] **Task 0.26 — Distance Conditional with Then-Branch Motor Rotation:** Verified per-port rotation completion masks inside conditional `then` branches.
  - [x] **Task 0.27 — Distance Conditional with Else-Branch Motor Rotation (`Port D`):** Verified `else`-branch rotation encoding and Port D metadata.
  - [x] **Task 0.28 — Distance Conditional with Coordinated Pair Rotations (`A+D`):** Verified dual-motor completion bits inside conditional branches.
  - [x] **Task 0.29 — Distance Conditional with Continuous Coordinated Pair (`B+C`):** Verified continuous pair branch linking to shared stop-all continuation.
  - [x] **Task 0.30 — Distance Conditional with Rotation Followed by Wait (`Port B`):** Verified multi-step branch chaining after rotation completion.
  - [x] **Task 0.31 — Dual-Branch Single-Motor Rotations Fixture:** Verified independent motor rotations in both `then` and `else` branches.
  - [x] **Task 0.32 — Coordinated Rotations Branch Parity Verification:** Confirmed exact byte parity for dual-port power and completion masks.
  - [x] **Task 0.33 — Continuous Coordinated Branch Safety Verification:** Confirmed shared stop-all continuation requirements for continuous pair branches.
  - [x] **Task 0.34 — Intra-Branch Post-Rotation Link Verification:** Confirmed instruction linking between rotations and subsequent branch actions.
  - [x] **Task 0.35 — Conditional Motor Rejection & Metadata Suite:** Added full rejection test coverage for missing terminal stop-all and duplicate motor pair ports across conditional fixtures.
  - [x] **Task 0.36 — Push-Button Sensor Predicate Support (`knex_if_boolean`):** Captured and matched 4 official fixtures for `button(1..6) == / != 0|1` (`0x08` with `0x60 + port - 1` and sensor ID `3` header metadata).
  - [x] **Task 0.37 — TriLED Output Channel Support (`knex_output_value`):** Captured and matched 4 official fixtures for channels `0` and `1` (`off`, `red`, `green`, `yellow`, `notset`, Opcode `0x08` SetOutputs, and header bytes `48 + ch = 0x20`).
  - [x] **Task 0.38 — Optical Sensor LED & Gain Configuration (`knex_sensor_led`, `knex_sensor_gain`):** Captured and matched 4 official fixtures for ports `1–6` (`gains 0..2` in bits `0–1`, `LED ON/OFF` in bit `7` at header `56 + port - 1`, sensor ID `2` at `31 + port`, zero bytecode opcodes emitted).
  - [x] **Task 0.39 — 4-Line LCD Text Display & Clear (`knex_display_text`, `knex_display_clear`):** Captured and matched 4 official fixtures for Opcode `0x0F` (`0x00` clear, `0x04` line count with UTF-16BE string segments up to 120 chars) and added `box.display_text()` / `box.display_clear()`.
  - [x] **Task 0.40 — Bounded Flowchart While Loops (`knex_while`):** Captured and matched 4 official fixtures modeling vendor Pass 2 `CompileImage.cs` expansion (`0x0E DECISION` + `0x89` false-branch exit safety stop goto fixups) and added `box.while_loop()`.
  - [x] **Task 0.41 — Multi-Chart Named Procedures (`knex_procedure_def`, `knex_procedure_call`):** Captured and matched 4 official fixtures for `0x02 PROCEDURE_START`, `0x06 RETURN_FROM_SUB`, and `0x05 GOSUB` with 16-bit target address fixups and repeat expressions; added `box.procedure()` and `box.call()`. Completed 100% block coverage of official vendor `supportedBlocks`.
  - [x] **Task 0.42 — Hardware Digital Twin Visual Submodule (`knexflow_library.visual`):** Added zero-dependency SVG (`render_svg`), standalone HTML5 (`render_html`), and ANSI/Unicode terminal dashboard (`render_dashboard`) representations of the Control Box, 4 motors, 2 TriLEDs, 4-line LCD, and 6 sensors.
  - [x] **Task 0.43 — Sound Directory Packaging & Interactive HTML5 Timeline Player (`packages.py`, `visual/timeline.py`):** Implemented 131,072-byte `soundArea` builder/parser with 24-bit checksum parity (`0x1D8A`) and stepped execution timeline simulation with interactive browser scrubber.
  - [x] **Task 0.44 — `.knexsound` Archive Bundles & USB HID Telemetry Replay Bridge (`visual/telemetry_replay.py`):** Added SHA-256 verified `.knexsound` zip bundles and `TelemetryDecoder` decoding USB HID Packet types `0–3` into replayable `Timeline` sessions.
  - [x] **Task 0.45 — Automated Telemetry Anomaly & Diagnostic Report Generator (`visual/diagnostics.py`):** Added offline Markdown, ASCII, and HTML5 diagnostic reporting detecting motor stalls, low battery (`< 7.0V`), power drops, and non-zero interpreter stop codes.
  - [x] **Task 0.46 — 12-TET Tone Synthesis, Web Audio Preview & Bytecode Disassembler (`audio.py`, `disassembler.py`):** Added 12-TET note/melody WAV generation, Web Audio timeline synthesizer, and p-code bytecode disassembler (`disassemble_bytecode`, `disassemble_program`).
  - [x] **Task 0.47 — Modular CLI Dispatcher (`python -m knexflow_library` / `knexflow`):** Added `disasm`, `sounds`, `visualize`, `diagnostics`, `backup`, and `upload` CLI subcommands with unit tests in `tests/python/test_knexflow_cli.py`.
  - [x] **Task 0.48 — Safe Passive Hardware Probe (`probe.py`, `knexflow probe`):** Implemented read-only USB HID telemetry probe (`0x49 0x42 0x01` stream enable → capture presence/battery/state → `0x49 0x42 0x00` disable) without starting programs or actuating motors.
  - [x] **Task 0.49 — Native Windows `PyWinUsbTransport` & Physical Motor A+B Preflight Validation:** Implemented `pywinusb` fallback transport and physically validated `examples/motor_ab_test.py` on Stored Slot 0 (paired Motors A+B at 30% for 1.0s + LCD status banners).
  - [x] **Task 0.50 — Physical Validation of Closed-Loop Encoder Motor Rotations (`Slot 1`):** Uploaded `examples/motor_rotation_test.py` to Stored Slot 1 and verified exact 2.0-rotation positioning on Motors A and B with zero overshoot.
  - [x] **Task 0.51 — Real-Time Live Sensor Monitor (`monitor.py`, `knexflow monitor`):** Added live sensor streaming with calibrated active-low push button (`< 32768 = PRESSED`), ultrasonic mm interpolation (`173–14251 raw → 30–2500 mm`), and light %; physically validated with push button on Port 1.
  - [x] **Task 0.52 — Physical Validation of Reactive Closed-Loop Button Trigger (`Slot 0`):** Uploaded `examples/closed_loop_button_test.py` and verified physical Port 1 button wait, LCD transition, and sequential 2-rotation motor actuation.
  - [x] **Task 0.53 — Physical Validation of Continuous Ultrasonic Obstacle Avoidance (`Slot 0`):** Uploaded `examples/obstacle_avoidance_test.py` and verified native backward-goto (`0x80`) loop execution, `< 200 mm` Port 2 ultrasonic obstacle detection, 1.5-rotation reverse maneuver, and Port 1 push-button safety halt.
  - [x] **Task 0.54 — Physical Validation of Onboard ISD2130 Speaker Audio + Synchronized Motion (`Slot 0`):** Uploaded `examples/sound_motion_test.py` (41,085-byte compressed sound area + Opcode `0x0A OUTPUT_SOUND`) and verified melodic chime playback through the physical Control Box speaker followed by synchronized 2.0-rotation motor motion.
  - [x] **Task 0.55 — Interactive Keyboard Teleoperation CLI (`drive.py`, `knexflow drive`):** Added low-latency `W/A/S/D/Space` terminal driving over USB HID (`0x49 0x49 SetMotorValue`) with live ASCII HUD, battery voltage, and sensor readouts.
  - [x] **Task 0.56 — Physical Validation of Multi-Sound Ultrasonic Obstacle Avoidance (`Slot 0`):** Uploaded `examples/sound_obstacle_avoidance.py` (`robot_sounds.knexsound`, 3,804 bytes) and verified startup chime (Sound 1) and obstacle alert chime (Sound 0) during autonomous roaming on hardware.
  - [x] **Task 0.57 — Automated Tone-to-ISD2130 ADPCM Hardware Compilation Pipeline (`audio_compiler.py`):** Automated synthesis of `box.play_note()`, `box.tone()`, `box.beep()`, and `box.play_melody()` into cached 8 kHz WAVs, Nuvoton ISD2130 ADPCM compression, 131,072-byte `soundArea` assembly, and native Opcode `0x0A` emission via `box.compile(hardware_sound=True)`.

### 7.2 Ecosystem, Hardware Frontiers, Architecture Refactoring & Language Evolution (Phases 1–12 / Milestones 1–56)

#### Phase 1 — Core Runtime, Hardware Peripherals, Web Studio Server & SFC Decoupling (Milestones 1–23)

- [x] **Milestone 1 — Active Ultrasonic Collision Auto-Brake in `knexflow drive` (`drive.py`):** Added real-time Port 2 proximity guard (`< 15.0 cm` default) automatically intercepting forward drive while permitting reverse/spin clearance, `[B]` toggle, and `[T]` TriLED cycling (`0x49 0x4A SetOutputValue`). Commit `834873f`.
- [x] **Milestone 2 — Multi-Mode Interactive Robot Menu on Hardware (`examples/multi_mode_menu.py`):** Built and verified a 3-mode embedded application (Roam, Sentry Guard, Dance Jukebox) with 6 ISD2130 sound assets and single-button LCD menu cycling on physical hardware. Commit `ff5c7fc`.
- [x] **Milestone 3 — Unified Continuous Loop & Reactive Sensor Context Managers (`box.py`, `compiler.py`):** Added `with box.loop_forever():`, `if_distance()`, `if_button()`, `if_condition()`, `else_branch()`, `break_loop()`, and `continue_loop()` compiling to native `0x80` back-edges without bounded unrolling.
- [x] **Milestone 4 — 16-Thread Parallel Flowchart Support (`box.thread()`, `compiler_charts.py`):** Reverse-engineered the 32-byte thread entry table (`control[0:32]`) and implemented `0x01 THREAD_START`, `0x03 STOP_THREAD`, and `0x04 STOP_ALL_THREADS` across compiler and disassembler (`examples/multithread_patrol_robot.py`).
- [x] **Milestone 5 — Runtime Variable Arithmetic & Sensor Math (`box.set_var()`, `inc_var()`, `dec_var()`):** Enabled sensor reads (`distance(P)`, `button(P)`) inside general RPN arithmetic and `0x0D MAKE` assignments across all chart modes (`examples/variable_state_machine.py`).
- [x] **Milestone 6 — Hardware Runtime Timer (`0x06 0xFA`) & PRNG (`0x06 0xFB`) Tokens:** Implemented `elapsed_time()` / `timer()` and `random()` in expressions, disassembler, and `KnexBox` (`reset_timer`, `if_timer`, `set_random`, `if_random`); verified on physical Slot 2.
- [x] **Milestone 7 — 128×64 Monochrome Graphic LCD & GIF Animation Pipeline (`image.py`, `knexflow anim`):** Implemented 8-band × 128-column bitmap encoding (32 frames in 32 KB `imageArea`), Floyd-Steinberg GIF dithering, procedural drawing, and Opcode `0x0B OUTPUT_IMAGE`. Commit `50d700b`.
- [x] **Milestone 8 — Expressive ASCII Robot Face & Compiler CFG Convergence Fix (`compiler.py`):** Fixed duplicate convergence-node compilation in `_compile_while_chart` that caused dangling `0x0000` jumps (`Stop Code 6`) on sequential `if` blocks inside loops; verified on physical Slot 2. Commit `db26f28`.
- [x] **Milestone 9 — OIIA Spinning Cat 3D LCD Animation & Synced Audio (`examples/oiia_spinning_cat.py`):** Implemented 16-frame 3D rotating cat head generator and 150 BPM melody hook synced with Motor A turntable and TriLED beat pulse on physical Slot 3. Commit `3df2f18`.
- [x] **Milestone 10 — 4-Screen LCD Telemetry & Diagnostic Dashboard (`examples/lcd_dashboard.py`):** Built 4-page graphical diagnostic dashboard (Battery, Radar Scope, Motor Quadrant Test, Mascot) on physical Slot 4. Commit `304aead`.
- [x] **Milestone 11 — Hardware Precision Stopwatch & Reaction Benchmark (`examples/reaction_stopwatch.py`):** Built millisecond reaction benchmark using `0x06 0xFA` timer and `0x06 0xFB` random countdown with false-start detection on physical Slot 5. Commit `28ea3ca`.
- [x] **Milestone 12 — Standalone Python Text Parser & CLI Compiler (`parser.py`, `knexflow compile`):** Added pure-Python text DSL parser (`KnexBox.from_text()`, `parse_text()`, `compile_text()`) with 4-space indentation, procedures, threads, loops, sound, and LCD commands. Commits `a27493e`, `80a2bbe`, `e71a0ff`.
- [x] **Milestone 13 — Cross-Platform Local Web Studio Server (`studio.py`, `knexflow studio`):** Replaced legacy Windows-only `server.ps1` with a zero-dependency Python HTTP and SSE telemetry server (`/api/compile`, `/api/status`, `/api/telemetry`, `/api/upload`, `/api/ping`, `/api/emergency-stop`, `/api/info`).
- [x] **Milestone 14 — Dual-Mode WebHID / Studio Proxy Client & Gamepad Teleop (`js/studio-client.js`, `js/teleop-controller.js`):** Connected Web Studio to `/api/telemetry` SSE and `/api/drive` with automatic fallback from WebHID to Studio HTTP proxy and added HTML5 Gamepad/D-pad teleop overlay.
- [x] **Milestone 15 — Visual Waveform Synthesizer & Retro Sound Effect Studio (`synth.py`, `js/audio-synth.js`, `knexflow synth`):** Built ADSR/LFO/bitcrushing procedural 8-bit synthesizer with 8 retro presets, ASCII/Canvas oscilloscope and FFT spectrogram visualizers, `.knexsound` bank export, and 1-click slot flash.
- [x] **Milestone 16 — High-Level Differential Navigation & Control Structure Parity (`kinematics.py`, `parser.py`):** Added `wait_until`, `repeat_until`, `elif`, `for_range`, `switch/case`, BASIC-to-indentation normalizer, universal comments (`#`, `//`, `'`, `REM`), `drive_distance`, `turn_degrees`, `pivot_turn`, `steer`, `line_follower`, `wall_follower`, and `obstacle_avoidance`.
- [x] **Milestone 17 — VEX-Aligned Event-Driven Programming (`when_started`, `when_button_pressed`, `when_distance_less_than`, `every`):** Added decorator and context-manager event handlers across Python SDK and JS/Python text compilers lowering to debounced concurrent background threads.
- [x] **Milestone 18 — Educational Robotics Device Abstraction Layer (`knexflow_library.devices`):** Added isolated `Brain`, `Drivetrain`, `Motor`, `Bumper`, `DistanceSensor`, and `TouchLED` classes with metric/imperial unit support (`MM`, `CM`, `INCHES`, `DEGREES`, `TURNS`).
- [x] **Milestone 19 — Blockly Visual Toolbox Expansion & Kinematic Lowering (`js/blocks.js`, `compiler.py`):** Added drivetrain (`knex_drive_distance`, `knex_turn_degrees`), concurrency (`knex_thread_def`, `knex_stop_thread`, `knex_stop_all_threads`), loop (`knex_loop_forever`, `knex_loop_break`, `knex_loop_continue`), LCD image, and sound output blocks across 9 color-coded toolbox categories.
- [x] **Milestone 20 — Official K'NEX Flow Feline Mascot: The Lion 🦁 (`image.py`, `audio.py`, `knexflow mascot`):** Designed 128×64 procedural Lion Mascot portrait and 16-frame roaring animation paired with a multi-harmonic vocal-fold acoustic lion roar model (`generate_lion_roar_wav()`) compiled to ISD2130 ADPCM and verified on physical Slot 0.
- [x] **Milestone 21 — Blockly Visual Audio Synth & Hardware ISD2130 Sound Compilation (`audio_pipeline.py`):** Added `knex_play_synth`, `knex_synth_custom`, `knex_play_note`, `knex_tone`, and `knex_play_melody` Blockly blocks with automatic ADPCM compilation into `soundArea` and Opcode `0x0A` lowering.
- [x] **Milestone 22 — IEC 61131-3 SFC Simultaneous Divergence & Cyclic Loop Tracks (`js/sfc-model.js`, `js/sfc-view.js`):** Upgraded SFC diagrams with `===` AND-divergence/convergence bars for parallel threads, `.sfc-loop-track` loopback indicators, and category-themed step cards.
- [x] **Milestone 23 — Architecture Refactoring Phase 1: SFC Decoupling, Audio Pipeline & Shared Mock DOM:**
  - [x] **Task 23.1 (`tests/helpers/mock-dom.js`):** Consolidated shared DOM mock harness across Node.js test suites.
  - [x] **Task 23.2 (`python/knexflow_library/audio_pipeline.py`):** Extracted audio synth preprocessing and `soundArea` packaging out of `compiler.py`.
  - [x] **Task 23.3 (`js/sfc-model.js`, `js/sfc-view.js`, `tests/sfc-model.test.js`):** Decoupled pure IEC 61131-3 graph generation from DOM rendering, removing 901 lines from `js/programming.js`.

#### Phase 2 — Symbolic Compiler IR & Two-Pass Assembler (Milestone 24)

- [x] **Milestone 24 — Architecture Refactoring Phase 2: Symbolic Compiler IR & Two-Pass Assembler:**
  - [x] **Task 24.1 (`python/knexflow_library/ir.py`):** Implemented `Opcode`, `Label`, `Instruction`, and `ProgramIR`.
  - [x] **Task 24.2 (`python/knexflow_library/codegen.py`):** Implemented two-pass label-resolving assembler (`assemble_ir`, `build_control_program`).
  - [x] **Task 24.3 (`compiler.py`, `tests/python/test_compiler_ir.py`):** Refactored `_compile_numeric_if_chart` to symbolic IR with 100% fixture parity.

#### Phase 3 — Blockly & Storage Repository Decomposition (Milestone 25)

- [x] **Milestone 25 — Architecture Refactoring Phase 3: Blockly & Storage Repository Decomposition:**
  - [x] **Task 25.1 (`js/blocks.js`):** Extracted custom Blockly block definitions out of `js/programming.js`.
  - [x] **Task 25.2 (`js/generators.js`):** Extracted Blockly JavaScript runtime code generators.
  - [x] **Task 25.3 (`js/program-repository.js`, `tests/program-repository.test.js`):** Extracted pure LocalStorage CRUD, draft recovery, and backup validation into `KnexProgramRepository`.

#### Phase 4 — KnexBox Sub-Services, KinexBasic Parity, ROS 2, CAD, Navigation & Hardware Debugger (Milestones 26–42)

- [x] **Milestone 26 — Architecture Refactoring Phase 4: KnexBox Sub-Services & Cross-Language EBNF Conformance:**
  - [x] **Task 26.1 (`python/knexflow_library/builder.py`):** Extracted AST nodes and 14 control-flow/thread/procedure/event context managers from `box.py`.
  - [x] **Task 26.2 (`python/knexflow_library/kinematics.py`):** Extracted differential drive kinematics and dual-channel optical reflectance line following (`light`, `light2`, `lightdiff`, LED, gain `S0`–`S3`).
  - [x] **Task 26.3 (`python/knexflow_library/media.py`):** Extracted LCD animation, mascot, and RTTTL audio helpers from `box.py`.
  - [x] **Task 26.4 (`docs/grammar_text_dsl.ebnf`, `tests/fixtures/dsl_corpus/conformance.json`):** Authored formal EBNF grammar and shared JSON conformance test corpus run identically by Node.js and Python.
- [x] **Milestone 27 — Single-Motor Stop & Multi-Stop Compiler Fix (`compiler_blocks.py`):** Generalized `_normalize_stop_target` to support individual motor stops (`stop motor A..D`) and multiple mid-chart stops across all 5 chart compilers.
- [x] **Milestone 28 — KinexBasic Language Identity & Navigation/Audio Grammar (`js/text-programming.js`, `parser.py`):** Established **KinexBasic** (`.kbas`) identity and unified high-level `drive`, `turn`, `play note`, `play synth`, `tone`, and `play melody` syntax across JS and Python.
- [x] **Milestone 29 — 100% Cross-Language Parity (Sensors in Expressions, Semantic Aliases, Arrays & Switch/Case):**
  - [x] **Task 29.1:** Enabled sensor/token reads (`distance`, `button`, `light`, `light2`, `lightdiff`, `timer()`, `random()`) inside variable assignments, arithmetic expressions, LCD `{...}` string interpolation, and Blockly value blocks.
  - [x] **Task 29.2:** Added natural output/sensor aliases (`set LED output 1 to YELLOW`, `set sensor led 3 to on`, `set sensor-gain 3 to S2`).
  - [x] **Task 29.3:** Added fixed-size array blocks (`knex_array_decl`, `knex_array_set`, `knex_array_get`) and SDK methods (`box.array_decl`, `array_set`, `array_get`).
  - [x] **Task 29.4:** Added multi-way `knex_switch_case` block, SFC 3-way decision tree rendering, and compiler lowering.
  - [x] **Task 29.5:** Completed full round-trip decompilation (`blockChainToText`) for loops, breaks, continues, drivetrain, threads, and LCD images.
- [x] **Milestone 30 — ROS 2 & micro-ROS Educational Bridge (`knexflow_library.ros`, `knexflow ros`):** Implemented isolated ROS 2 message dataclasses, differential drive forward/inverse kinematics, 2nd-order Runge-Kutta midpoint odometry tracker, 250 ms `/cmd_vel` watchdog, `< 15 cm` collision veto, optional native `rclpy` node, and RViz2/Foxglove exporters (`docs/ROS2_EDUCATIONAL_BRIDGE.md`).
- [x] **Milestone 31 — K'NEX Studio 3D CAD Integration (`knexflow_library.cad`, `knexflow cad`):** Implemented digital `.json` chassis parser, Bill of Materials (BOM) and mass calculator, automatic wheel/track/port geometry extractor, and classroom CAD templates (`docs/KNEX_STUDIO_CAD_INTEGRATION.md`).
- [x] **Milestone 32 — Autonomous Waypoint Navigation & 2D PID Path Following (`knexflow_library.navigation`):** Implemented shortest-arc $[-\pi, \pi]$ PID heading controller, `PathNavigator`, `box.navigate_to(x, y)`, `box.follow_path()`, KinexBasic `navigate to x <X> y <Y>`, and Blockly `knex_navigate_waypoint` (`docs/AUTONOMOUS_NAVIGATION.md`).
- [x] **Milestone 33 — Studio Field Teleop Prototype Evaluation (`origin/feat/studio-field-teleop`):** Evaluated standalone field teleop prototype on branch `feat/studio-field-teleop` and archived branch in favor of the integrated Dock 2D Virtual Robot Arena (Milestone 50).
- [x] **Milestone 34 — Port 7 Onboard Microphone & 50 Hz Membrane Keypad Telemetry (`telemetry_replay.py`, `monitor.py`):** Decoded 16-bit Big-Endian electret microphone ADC at Packet 1 offsets `50..51` and 4-button membrane keypad state at offset `54` (`raw ^ 0x0F`: `START=0x01`, `STOP=0x02`, `UP=0x04`, `DOWN=0x08`); verified on hardware with `examples/keypad_motor_macro_controller.py` and `examples/test_waypoint_navigation.py`.
- [x] **Milestone 35 — Embedded Bytecode Microphone (`0x08 0x76`) & Special RPN Token Probing (`examples/probe_firmware_frontiers.py`):** Verified on physical PIC hardware that Opcode `0x08 0x76` (`mic()`) and `0x06 0xFB` (`random()`) execute cleanly and terminate with Stop Code 1 (`Finished normally`).
- [x] **Milestone 36 — Remote In-Flight Debugging Protocol (`CA`–`CH`) & Demuxed USB HID Transport (`debugger.py`, `transport.py`):** Implemented `DemuxedTransport` eliminating telemetry/ACK race conditions and `ControllerDebugger` supporting `Start` (`CA`), `Stop` (`CB`), `SingleStep` (`CC`), `Pause` (`CD`), `Resume` (`CE`), `SetBreakPoints` (`CF`), `SetVariable` (`CG`), and `RunUntilThread` (`CH`); verified live on physical hardware (`examples/test_live_debugger.py`).
- [x] **Milestone 37 — Motor Action 4 (`RotationsResetPosition`) Protocol & Hardware Validation (`drive.py`):** Implemented generalized 64-byte `0x49 0x49` motor action reports (Actions `1–4`) and physically verified Action 4 zero-speed encoder origin reset and bounded closed-loop rotation on Motor A (`examples/verify_frontier2_hardware.py`).
- [x] **Milestone 38 — Frontier Release Consolidation (`v0.9.0-frontiers-verified`):** Merged hardware-verified Milestones 34–37 into `main` with 483/483 passing tests.
- [x] **Milestone 39 — Web Studio In-Flight Debugger & Live PIC RAM Variable Watch (`js/debugger-ui.js`):** Added browser toolbar controls for Pause (`CD`), Resume (`CE`), Single Step (`CC`), and Stop (`CB`), Packet 3 16-thread PC tracker, and live `var5`..`var15` RAM table with real-time `'CG'` float injection; verified on physical hardware (`examples/verify_studio_debugger_hardware.py`).
- [x] **Milestone 40 — Precision Autonomous Waypoint Patrol with Action 4 Homing (`navigation/autonomous.py`):** Combined Action 4 encoder origin taring (`calibrate_origin()`) with multi-loop 4-waypoint planar patrol and closed-loop ultrasonic obstacle hold; verified on physical Stored Slot 0 (`PatrolHoming`).
- [x] **Milestone 41 — Complete Firmware RPN Input Token Mapping (`compiler_expressions.py`, `disassembler.py`):** Probed and mapped all remaining PIC firmware input tokens (`0x08 0x76` `mic()`, `0x08 0x90` `motor_speed()`, `0x08 0xA0` `motor_dir()`, `0x08 0xB0` `output_color()`, `0x08 0x50` `light_diff()`, `0x08 0xC0` `color_range()`, `0x06 0xFC` `token_fc()`) across compiler, disassembler, KinexBasic, and `KnexBox`.
- [x] **Milestone 42 — Hardware Breakpoint Traps (`'CF'`/`'CH'`), Dev Slot 255 Staging & Dual-MCU Firmware Analysis (`debugger.py`, `transport.py`):** Implemented bidirectional `DebugSymbol` PC address mapping, volatile Dev Slot 255 (`0xFF`) upload (`upload_dev()`), and physical hardware breakpoint trapping at exact 16-bit PC addresses; documented dual-MCU (Main + Slave) bootloader and service opcodes from read-only binary inspection.

#### Phase 5 — Compiler 5-Module Split, CFG Validator, Offline Vendoring & Factory Diagnostics (Milestones 43–44)

- [x] **Milestone 43 — Architecture Refactoring Phase 5: Compiler 5-Module Split, CFG Validator, Studio Security & Offline Vendoring:**
  - [x] **Task 43.1 (`compiler.py`, `compiler_blocks.py`, `compiler_expressions.py`, `compiler_flow.py`, `compiler_charts.py`):** Split 3,799-line `compiler.py` into 5 focused modules and unified `_build_program_manifest()`.
  - [x] **Task 43.2 (`validate_bytecode_cfg`):** Added compile-time bytecode disassembly and jump-target boundary validator to `_finalize_manifest()`.
  - [x] **Task 43.3 (`studio.py`, `vendor/`, `tools/test_all.py`, `.gitattributes`):** Hardened loopback CORS/`Host`/`Origin` security, replaced `do_POST` if-chain with `_POST_ROUTES`, vendored all web assets locally in `vendor/`, normalized LF line endings, and added unified test runner `tools/test_all.py`.
- [x] **Milestone 44 — Factory Production Diagnostics & Sensor EEPROM Protocol (`production.py`, `knexflow probe --factory --eeprom`):** Implemented and verified `'XC'` electronic serial number query, `'XD'`/`'XE'` flash and microphone self-tests, and `'XH'` 128-byte ultrasonic sensor EEPROM distance calibration table reader on physical hardware.

#### Phase 6 — Web Studio Frontend Coordinator Decomposition (Milestone 45)

- [x] **Milestone 45 — Architecture Refactoring Phase 6: `js/app.js` Decomposition (2,601L → 5 Modules):**
  - [x] **Task 45.1 (`js/web-audio-runtime.js`):** Extracted 12-TET note frequencies, melodies, and Web Audio synthesis runtime.
  - [x] **Task 45.2 (`js/debugger-ui.js`):** Extracted in-flight hardware debugger UI, Packet 3 thread PC grid, and `'CG'` variable watch.
  - [x] **Task 45.3 (`js/telemetry-ui.js`):** Extracted 50 Hz sensor cards, Port 7 mic VU meter, battery badge, and oscilloscope canvas.
  - [x] **Task 45.4 (`js/direct-control-ui.js`):** Extracted manual motor sliders, sync drive, motion macros, and slot flash modal.
  - [x] **Task 45.5 (`js/app.js`):** Slimmed application coordinator and added 4 dedicated unit test suites.

#### Phase 7 — KinexBasic Compiler Decomposition, Curriculum, Studio 2.0 UI & ESP32-S3 USB-Host Bridge (Milestones 46–49)

- [x] **Milestone 46 — Architecture Refactoring Phase 7: `js/text-programming.js` & Decompiler Decomposition (2,107L → 4 Modules):**
  - [x] **Task 46.1 (`js/text-lexer.js`):** Extracted KinexBasic indentation normalizer, tokenizer, expression evaluator, and condition parser.
  - [x] **Task 46.2 (`js/text-xml-compiler.js`):** Extracted AST-to-Blockly XML compiler and decoupled the `blockChainToText` / `workspaceToText` decompiler from `js/programming.js` (reducing `programming.js` to 1,260 lines).
  - [x] **Task 46.3 (`js/text-runtime.js`, `js/text-programming.js`):** Extracted autocomplete dictionary and runtime evaluator, slimmed `text-programming.js` facade, and added 3 dedicated unit test suites.
- [x] **Milestone 47 — Interactive Classroom Curriculum, Lab Notebooks & WebHID UI Fixes (`docs/curriculum/`, `examples/notebooks/`):** Authored 5 comprehensive Markdown/Jupyter student labs with automated cell-execution verification (`tests/python/test_curriculum_notebooks.py`) and resolved WebHID picker cancellation and sensor card rendering edge cases (`tests/webpage-integration.test.js`).
- [x] **Milestone 48 — K'NEX Flow Studio 2.0 Graphical Interface Overhaul (`index.html`, `css/custom.css`):** Delivered 2-tier responsive telemetry ribbon, collapsible Live Hardware Dock (`#liveHardwareDock`), interactive Virtual Control Box preview (`#virtualControlBoxPreview`), compact single-row IDE Action Bar (`#ideActionBar`), line-numbered code gutter (`#textCodeGutter`), and first-class In-Flight Debugger workbench tab.
- [x] **Milestone 49 — ESP32-S3-N16R8 Dual USB-C Wireless / Serial Bridge & Co-Processor Connection (`firmware/esp32_knex_bridge/`, `python/knexflow_library/esp32.py`, `studio.py`, `js/esp32-client.js`, `tests/`) [Hardware Verified]:**
  - [x] **Task 49.1 — Multi-Transport ESP32 Browser Client (`js/esp32-client.js`, `index.html`):** Added `KnexEsp32Client` supporting Web Serial API (CH343/Native USB with DTR/RTS disabled) and WebSocket transport with a 2,500 ms boot/USB-Host holdoff and 64-byte `TX`/`RX` hex-line framing.
  - [x] **Task 49.2 — Python SDK, CLI & Studio ESP32 Bridge (`python/knexflow_library/esp32.py`, `studio.py`, `__main__.py`):** Added `Esp32SerialTransport`, `Esp32TcpTransport`, `discover_esp32_ports()`, Studio `/api/esp32/ports|connect|disconnect` endpoints, and `knexflow esp32` CLI subcommand.
  - [x] **Task 49.3 — Reference ESP32-S3-N16R8 Firmware (`firmware/esp32_knex_bridge/esp32_knex_bridge.ino`):** Implemented dual USB-C USB-Host HID bridge (`VID: 0x2A3A, PID: 0x03E8` on Native OTG port via `EspUsbHost@2.10.2` `onHIDInput` + `sendHIDVendorOutput`, CH343 UART `115200` baud + optional Wi-Fi TCP `:3333`). Hardware-verified on two ESP32-S3-N16R8 boards (`COM3` & `COM5`) with bridged `USB-OTG` 5V VBUS pads: live K'NEX Control Box probe (`battery_voltage: 8.75V`, `ready_for_upload: true`), Dev Slot `255` verified upload, LCD text display, and ISD2130 audio cue playback.
  - [x] **Task 49.4 — Automated Verification (`tests/esp32-client.test.js`, `tests/python/test_esp32.py`):** Added 6 unit tests covering hex framing, DTR/RTS signal policy, holdoff, Web Serial/WebSocket, and `pyserial` transport, bringing the unified suite to **920 / 920 passing tests (438 Node.js + 482 Python)**.

#### Phase 8 — Interactive 2D Virtual Robot Arena & Physics Digital Twin (Milestone 50)

- [x] **Milestone 50 — Interactive 2D Virtual Robot Arena & Physics Digital Twin (`js/virtual-arena.js`):**
  - [x] **Task 50.1:** Implemented 60 FPS differential drive simulator with ultrasonic raycasting, optical reflectance, tactile bumpers, 5 classroom map presets, drag-and-drop placement, and Studio Dock view toggle.
  - [x] **Task 50.2:** Wired bidirectional 50 Hz Packet 2 motor telemetry synchronization and added 11 unit tests (`tests/virtual-arena.test.js`).
  - [x] **Task 50.3:** Isolated CSS stacking contexts (`z-index`) for `#ideActionBar` dropdown menus and expanded multi-word `stop all motors` grammar.

#### Phase 9 — 4-Motor Quad Drive, Non-Blocking Browser Runner & Dev Slot 255 Execution (Milestones 51–52)

- [x] **Milestone 51 — 4-Motor Quad Drive, Non-Blocking Browser Runner & Bidirectional Motor Gauges:**
  - [x] **Task 51.1 (`js/virtual-arena.js`):** Extended 2D arena kinematics to 4-motor quad drive (Ports A–D) with independent rotation accumulators and HUD readouts.
  - [x] **Task 51.2 (`js/generators.js`, `js/app.js`):** Wired non-blocking async promises for motor rotations, drivetrain distances/turns, relative waypoint navigation, live virtual LCD rendering, and procedures with full unit test coverage.
  - [x] **Task 51.3 (`js/telemetry-ui.js`, `css/custom.css`):** Re-architected Live Dock motor bars into calibrated center-zero bidirectional gauges (`◄ REV | FWD ►`) with explicit port colors and virtual LCD acoustic note banners.
- [x] **Milestone 52 — 1-Click Remote Hardware Execution & Audio Playback via Dev Slot 255:**
  - [x] **Task 52.1:** Wired end-to-end volatile Development Slot 255 (`0xFF`) staging (control program + ISD2130 ADPCM sound area) followed by automatic `'CA'` (`CP_Start`) trigger across Web Studio (`RUN ON BRICK (WITH AUDIO)`), Studio API (`POST /api/run-dev`), Python SDK (`box.run()`), and CLI (`knexflow run`).

#### Phase 10 — Language Evolution & Robotics DSL Expansion (Milestone 53)

- [x] **Milestone 53 — Language Evolution & Robotics DSL Expansion:**
  - [x] **Task 53.1 — Math Primitives & Modulo (`abs`, `min`, `max`, `clamp`, `%`):** Compile-time constant folding and runtime lowering to native `0x0E DECISION` trees and bounded `knex_while` loops. Commit `1335d80`.
  - [x] **Task 53.2 — Wait-Until with Timeout (`wait until <cond> timeout <sec> [else ...]`):** Hardware timer (`0x06 0xFA`) bounded waiting with optional timeout `else` branch. Commit `5641405`.
  - [x] **Task 53.3 — Parameterized Procedures (`def proc(a, b):` / `call proc(10, 20)`):** Static float register allocation (`var5`..`var15`) with pre-call argument assignment injection before `0x05 GOSUB`. Commit `0220006`.
  - [x] **Task 53.4 — Procedure Early Return (`return`):** Early exit inside procedures emitting Opcode `0x06 RETURN_FROM_SUB`; rejected outside procedures. Commit `70f2ff7`.
  - [x] **Task 53.5 — In-Code Drivetrain Geometry Configuration (`drivetrain left=... right=... wheel_diameter=... track_width=...`):** Per-program chassis calibration for distance and turn lowering. Commit `579e563`.
  - [x] **Task 53.6 — High-Level Line Following Macro (`follow_line sensor 3 threshold 50 speed 40 iterations 10`):** Lowered to optical channel sampling (`light`, `light2`) and native `0x0E DECISION` ladders. Commit `663de8b`.
  - [x] **Task 53.7 — Thread Synchronization & Join (`wait for thread <name>` / `knex_thread_join`):** Lowered to compiler-managed `__th_<name>_done` completion variable and bounded polling loop (Blockly total: 51 blocks, 51 generators). Commit `22d043d`.
  - [x] **Task 53.8 — Bounded Array Dynamic Indexing (`arr[i]`, $N \le 8$):** Lowered dynamic array reads and writes (`knex_array_get_dyn`, `knex_array_set_dyn`) into nested `if/else` switch ladders on the standalone brick. Commit `efd6fda`.
  - [x] **Task 53.9 — USB HID Tethered Hardware RPC Engine (`box.run_tethered()`):** Host-side Python execution streaming 50 Hz motor/LED commands and reading 50 Hz sensor telemetry over USB HID (`tests/python/test_tethered_rpc.py`). Commit `cfe945a`.

#### Phase 11 — Smart Lowering Part 2, Resource Profiling, Tethered Studio Tracing & Arena Auto-Grader (Milestone 54)

- [x] **Milestone 54 — Smart Lowering Part 2, Resource Profiling, Tethered Studio Tracing & Arena Auto-Grader:**
  - [x] **Task 54.1 — Repository & Documentation Hygiene (`PROJECT_ANALYSIS.md`, `scratch/`, `examples/`):** Synchronized complete architecture analysis, purged redundant tracking files, moved ad-hoc scripts to `scratch/ps1_probes/`, and ensured zero untracked artifacts.
  - [x] **Task 54.2 — Compiler Smart Lowering Part 2: Discrete Trigonometry (`sin`, `cos`) & Tail-Call Optimization (TCO):** Implemented compile-time constant folding, standalone brick discrete LUT lowering (`0°..360°` binary search), Tethered RPC runtime trig, and self-tail-call optimization (TCO) loop transpilation.
  - [x] **Task 54.3 — Bytecode Static Resource Profiler & Hardware Memory Gauge:** Implemented `profile_program_resources` tracking registers, threads, flash bytecode, audio, and image memory; added `knexflow profile` CLI subcommand and Web Studio `#resourceProfileBar` HUD gauge.
  - [x] **Task 54.4 — Web Studio USB Tethered RPC Mode & Step-by-Step Execution Highlighting:** Added statement generator stepping (`traceStep`), active line gutter badge (`.active-exec-line`), and `#tetheredModeToggle` for live hardware streaming during browser execution.
  - [x] **Task 54.5 — Interactive Classroom Challenges & Auto-Grader in the 2D Virtual Arena:** Added 4 built-in classroom challenges (`parking_bay`, `obstacle_slalom`, `oval_lap`, `color_explorer`) with visual checkpoint rings, collision detection, and automated grading HUD. Commit `0397c3e`, tagged `v0.11.0-phase11-verified`.

#### Phase 12 — KinexBasic Code Auto-Formatter, In-Editor Semantic Linter & Melody Expansion (Milestones 55–56)

- [x] **Milestone 55 — KinexBasic Code Auto-Formatter & In-Editor Semantic Linter:**
  - [x] **Task 55.1 — KinexBasic Code Auto-Formatter (`js/text-formatter.js`, `python/knexflow_library/formatter.py`, `index.html`, `js/programming.js`):** Canonical 4-space block indentation, dual-mode (Pythonic and explicit BASIC block terminator) formatting, binary operator and comma normalization, Web Studio `#formatCodeBtn` in Quick Reference toolbar, and `Shift+Alt+F` keyboard shortcut.
  - [x] **Task 55.2 — In-Gutter Diagnostic Semantic Linter (`js/text-formatter.js`, `js/programming.js`, `css/custom.css`):** Static semantic checks for motor speed $[-100, 100]$, motor ports $A..D$, sensor ports $1..6$, TriLED channel $0..1$, mixed indentation/terminator syntax, undeclared procedures, and high register pressure ($\ge 14$); real-time 300 ms debounced gutter badges (`.gutter-error`, `.gutter-warning`) and hover popovers.
  - [x] **Task 55.3 — Python CLI & SDK Linter Subcommand (`python/knexflow_library/__main__.py`, `formatter.py`):** Added `knexflow lint <script.kbas> [--format] [--write] [--json]` returning structured diagnostics and formatting options.
  - [x] **Task 55.4 — Automated Cross-Language Test Suite (`tests/text-formatter.test.js`, `tests/python/test_linter.py`):** Node.js and Python test suites verifying formatting and linting across language edge cases with zero bytecode regression across all 57 official fixtures via `tools/test_all.py` (625/625 tests passing).
- [x] **Milestone 56 — Melody Repertoire Expansion & KinexBasic Sound Autocomplete Integration:**
  - [x] **Task 56.1 — Melodies Expansion (17 Tunes):** Added 5 new educational/robotics classic melodies (`zelda_secret`, `megalovania`, `pink_panther`, `happy_birthday`, `axel_f`) across Python RTTTL engine (`python/knexflow_library/audio.py`), Web Audio procedural runtime (`js/web-audio-runtime.js`), and Blockly dropdowns (`js/blocks.js`), expanding the total melody repertoire to 17 tunes (`lion_fanfare`, `lion_roar`, `fanfare`, `star_wars`, `imperial_march`, `tetris`, `mario`, `pacman`, `beethoven`, `siren`, `charge`, `oiia_oiia`, `zelda_secret`, `megalovania`, `pink_panther`, `happy_birthday`, `axel_f`).
  - [x] **Task 56.2 — KinexBasic Quick Reference & Autocomplete Integration (`js/text-runtime.js`, `index.html`):** Populated all 17 available melodies and all 9 procedural retro sound effects (`lion_roar`, `jump`, `laser`, `coin`, `alarm`, `siren`, `robot_chirp`, `powerup`, `explosion`) into KinexBasic's suggestions dictionary. Enhanced `getCompletions(line)` with unquoted prefix matching so typing either `play melody "name"` or `play melody name` seamlessly surfaces the desired sound cues.
  - [x] **Task 56.3 — Automated Verification (`tests/web-audio-runtime.test.js`, `tests/text-runtime.test.js`, `tests/python/test_knex_box.py`):** Added automated tests asserting all 17 RTTTL presets compile to valid WAV audio payloads and match between Web Audio and Python pipelines (634/634 tests passing).

### 7.3 Advanced Tooling, Synthesis, Performance & Autonomous Robotics (Phases 13–28 / Milestones 57–77)

#### Phase 13 — Industrial Mechatronics: IEC 61131-3 Ladder Diagram (LD) Integration & PLC Automation (Milestones 57–60) [SHELVED — NOT VIABLE / NOT CURRENTLY NEEDED]
*Evaluated and delivered headless libraries and unit test coverage. Full interactive Studio UI integration and reverse transpilation were shelved and removed from Web Studio because cyclic PLC scan loops impedance-mismatched with sequential KinexBasic/Blockly programs, causing unintended code mutations.*

> [!NOTE]
> **Status:** Not viable / Not currently needed in Web Studio IDE. The visual Ladder Diagram UI workbench (`#ldModeBtn`, `#ldWorkbenchPanel`) and reverse-transpilation hooks (`ldToKinexBasic`, `ldToBlocklyXml`) have been removed from the front-end to protect user KinexBasic and Blockly source integrity. The underlying headless core models (`js/ld-model.js`, `python/knexflow_library/ld_model.py`), compilers (`js/ld-transpiler.js`, `python/knexflow_library/ld_transpiler.py`), and test suites remain in the codebase and test harness (685/685 tests passing) for reference or future offline batch tooling.

- [x] **Milestone 57 — IEC 61131-3 Ladder Diagram (LD) Core Graph Model & Scan-Cycle Evaluator (`js/ld-model.js`, `python/knexflow_library/ld_model.py`) [COMPLETED — Headless Core / UI Shelved]:**
  - [x] **Task 57.1 — Pure LD Data Model (`js/ld-model.js`):** Construct DOM-independent graph representations of Left/Right power rails, sequential rungs, Normally Open (NO `--[ ]--`) and Normally Closed (NC `--[/]--`) contacts, edge detection (Positive `--[P]--` and Negative `--[N]--` transition contacts), normal `--( )--`, Negated `--(/)--`, Set/Latch `--(S)--`, and Reset/Unlatch `--(R)--` coils, parallel OR branches, and function blocks (TON on-delay timer, TOF off-delay timer, CTU count-up counter, CMP comparison block).
  - [x] **Task 57.2 — Scan-Cycle Simulation Engine:** Implement deterministic PLC scan-cycle evaluation (Input Scan -> Logic Solve -> Output Update) with boolean power continuity propagation across rungs and address mapping (%I1..%I6 sensors, %Q0..%Q3 motor channels, %M memory, %T timers, %C counters). Includes classical 3-wire seal-in and timer delay factory helpers.
  - [x] **Task 57.3 — Python Core Model Parity (`python/knexflow_library/ld_model.py`):** Author stdlib-only Python representation with JSON schema serialization, round-trip parity, and scan-cycle simulation for offline compiler integration. Verified with 10 JS unit tests and 10 Python unit tests (654/654 suite passing).

- [x] **Milestone 58 — Visual Ladder Diagram SVG/DOM Renderer & Live Telemetry Power-Flow (`js/ld-view.js`, `index.html`, `css/custom.css`, `js/programming.js`) [SHELVED — UI Removed]:**
  - [x] **Task 58.1 — Responsive Industrial Schematic Renderer (`js/ld-view.js`):** SVG/DOM schematic layout engine rendering dual vertical power rails, numbered rungs, standard IEC contact/coil glyphs, and editable symbolic tag labels (e.g., `%I1.1 "StartPB"`, `%Q0.0 "ConveyorA"`).
  - [x] **Task 58.2 — Web Studio Workbench Tab (`index.html`, `js/app.js`, `js/programming.js`):** Evaluated and subsequently removed from active UI. Bidirectional synchronization conflicted with user code.
  - [x] **Task 58.3 — Real-Time 50 Hz Power-Flow Visualization:** Animate active rungs, conducting contacts, and energized coils in bright emerald green (`#10b981`) driven in real time by 50 Hz Packet 0/1/2 USB HID telemetry and virtual arena signals. (Retained in headless/renderer modules; disabled in main UI).

- [x] **Milestone 59 — Dual-Mode LD Compiler & KinexBasic / Blockly Transpiler (`js/ld-transpiler.js`, `python/knexflow_library/ld_transpiler.py`) [SHELVED — Reverse Transpiler Removed]:**
  - [x] **Task 59.1 — Program Transpiler (`js/ld-transpiler.js`, `python/knexflow_library/ld_transpiler.py`):** Bidirectional conversion between KinexBasic/Blockly conditional statements and industrial ladder rungs. Reverse-transpilation into KinexBasic/Blockly was removed from Web Studio to prevent destructive overwriting of user code.
  - [x] **Task 59.2 — Bytecode Lowering for Standalone Hardware (`compile_ld_to_bytecode`):** Compile LD rungs into native PIC16F1527 scan-cycle infinite loops with state latching registers, automatic coil drop-out de-energization on rung continuity loss, and direct standalone 32 KB controller firmware compilation. Available as offline Python/JS compiler API.

- [x] **Milestone 60 — Industrial PLC Classroom Curriculum & Automated Verification (`docs/curriculum/`, `tests/`) [COMPLETED — Documentation & Tests Retained]:**
  - [x] **Task 60.1 — Classroom Lab 06 (`docs/curriculum/lab_06_industrial_ladder_logic.md`, `examples/notebooks/lab_06_industrial_ladder_logic.ipynb`):** Student lab covering classical 3-wire start/stop motor seal-in latching, ultrasonic bin sortation, and safety e-stop interlocks. Includes companion Jupyter Notebook test with pre-computed outputs and curriculum index entry in `docs/curriculum/README.md`.
  - [x] **Task 60.2 — Cross-Language Test Suite (`tests/ld-model.test.js`, `tests/ld-view.test.js`, `tests/ld-transpiler.test.js`, `tests/python/test_ld_model.py`, `tests/python/test_ld_transpiler.py`, `tests/python/test_curriculum_notebooks.py`):** Automated test coverage verifying model continuity, SVG layout, scan-cycle determinism, KinexBasic/Blockly transpilation, and bytecode compile parity across 685 passing unit and regression tests.

---

#### Phase 14 — Web Studio Performance, Asset Hygiene & Runtime Optimization (Milestones 61–63) [COMPLETED]
*Targeted optimization sprint to minimize memory overhead, eliminate redundant asset loading, optimize 60 FPS canvas loop lifecycle, batch 50 Hz telemetry DOM mutations, and lockstep code editor scrolling.*

- [x] **Milestone 61 — Asset Hygiene & Script Tree Pruning (`index.html`, `css/custom.css`):**
  - [x] **Task 61.1 — Clean Up Shelved Ladder Diagram Script Tags:** Removed dead `<script>` references (`ld-model.js`, `ld-view.js`, `ld-transpiler.js`) from [`index.html`](index.html), eliminating unused network fetches and reducing browser memory overhead.
  - [x] **Task 61.2 — Purge Orphaned Ladder CSS Classes:** Removed residual `.ld-*` styling declarations from [`css/custom.css`](css/custom.css).
  - [x] **Task 61.3 — Asset Load & Regression Audit:** Verified with unified test runner (`python tools/test_all.py`): all 685/685 unit and regression tests pass with clean DOM environment initialization.

- [x] **Milestone 62 — Virtual Arena 60 FPS Canvas Throttling & Visibility Lifecycle (`js/virtual-arena.js`, `js/app.js`, `tests/virtual-arena.test.js`):**
  - [x] **Task 62.1 — Dock Collapse Frame Throttling:** Detect when `#liveHardwareDock` is collapsed (`.hidden`) or tab view is inactive and gate `renderArena()` to drop idle CPU/GPU consumption to near zero.
  - [x] **Task 62.2 — Page Visibility API Integration:** Hook `document.addEventListener('visibilitychange')` to reset simulation clock timing and pause animation frames when the browser tab is minimized or hidden.
  - [x] **Task 62.3 — Dirty-Flag Rendering Optimization:** Implemented `needsRender` tracking and `requestRender()` lifecycle in `KnexVirtualArena`; avoids repainting static canvas when robot is stationary, with comprehensive unit test coverage (14/14 arena tests pass).

- [x] **Milestone 63 — 50 Hz Telemetry DOM Batching & Code Editor Scroll/Gutter Synchronization (`js/telemetry-ui.js`, `js/programming.js`, `css/custom.css`, `tests/telemetry-ui.test.js`):**
  - [x] **Task 63.1 — 50 Hz Telemetry DOM Cache & Selector Optimization:** Implemented `_elemCache` and `_selectorCache` with `clearDomCache()` in [`js/telemetry-ui.js`](js/telemetry-ui.js), eliminating repeated `document.getElementById` and `document.querySelector` thrashing across 50 Hz USB HID telemetry ticks.
  - [x] **Task 63.2 — Lockstep Gutter & Textarea Synchronization:** Implemented `scheduleEditorScrollSync()` throttled via `requestAnimationFrame` with passive scroll and window resize listeners in [`js/programming.js`](js/programming.js); added `box-sizing: border-box;` in [`css/custom.css`](css/custom.css) for sub-pixel gutter alignment.
  - [x] **Task 63.3 — Automated Verification:** Added dedicated DOM selector caching tests in [`tests/telemetry-ui.test.js`](tests/telemetry-ui.test.js), achieving 687/687 passing tests with zero regressions.

---

#### Phase 15 — Visual 128×64 LCD Pixel Canvas & Sprite Studio (Milestone 64) [COMPLETED]
*Empower students to design custom 128×64 LCD graphics, 16×16 icons, and multi-frame animations with immediate physical Control Box preview.*

- [x] **Milestone 64 — Visual Pixel Grid Editor & Bytecode Bitmap Exporter (`index.html`, `css/custom.css`, `js/image-editor.js`, `js/programming.js`, `python/knexflow_library/image.py`):**
  - [x] **Task 64.1 — Visual Pixel Grid Workbench Tab:** Interactive 128×64 drawing grid with pencil, eraser, Bresenham line, rectangle, filled rectangle, and circle drawing tools with brush size, color invert, 4-way shift (with optional wrapping), and 30-step undo/redo history stacks.
  - [x] **Task 64.2 — Real-Time Virtual LCD & Theme Preview:** Instant live mirrored rendering on `#virtualLcdCanvas` with dot-matrix bezel themes (Emerald LCD, Amber Phosphor, Classic B&W).
  - [x] **Task 64.3 — Multi-Frame Management & Animation:** 32-frame manager (Frames 0..31), frame copy/clear, and 1–15 FPS animation playback loop.
  - [x] **Task 64.4 — Preset Graphic Library:** Built-in stamps including Official Lion Mascot (🦁), Robot Eyes (Neutral, Happy, Wink), Radar Sweep Reticle, Battery Gauge (100%), Heart Icon, and Checkerboard.
  - [x] **Task 64.5 — Direct Bytecode & KinexBasic Generation:** 1-click export of drawn graphics to `display image <frame>` commands, 1,024-byte hex array clipboard export, PNG image export, and Floyd-Steinberg / threshold image dithering import. Verified with 10 JS unit tests and 2 Python cross-language parity tests (699/699 tests passing).

---

#### Phase 16 — Portable Project Bundler (`.knexproj`) & Classroom Workstation Backup (Milestone 65) [COMPLETED]
*Single-file project packaging for effortless student assignment submission, cloud-free portability, and computer lab workstation transfers.*

- [x] **Milestone 65 — Unified Project Archive Architecture (`js/project-bundler.js`, `python/knexflow_library/project.py`):**
  - [x] **Task 65.1 — Single-File Archive Format (`.knexproj`):** Open schema JSON bundle format (`knexflow-project` v1) packaging KinexBasic text code, Blockly XML workspace DOM, active editor mode, 128×64 LCD bitmap frames (0..31), RTTTL audio tracks, virtual arena digital twin layout (preset, drivetrain geometry, robot pose, obstacles), target slot/device metadata, and deterministic CRC32 payload checksum.
  - [x] **Task 65.2 — Web Studio Export & Import Workflows:** Added `#exportProjectBtn` ("Export .knexproj") and `#importProjectBtn` ("Open .knexproj") to Web Studio Library dropdown. On export, gathers code, mode, LCD frames, and arena state; on import, verifies CRC32 integrity, restores program code and editor mode, recovers LCD frames, reconfigures virtual arena, and saves directly to the local browser library (`saveProgram()`).
  - [x] **Task 65.3 — Cross-Language Parity & Classroom Safety:** Pure-Python implementation (`KnexProject` in `python/knexflow_library/project.py`) with full cross-language roundtrip parity with `js/project-bundler.js`, tamper detection, and direct `.compile()` bytecode compilation. Verified with 5 JS unit tests and 4 Python parity tests (708/708 unified tests passing).

---

#### Phase 17 — Interactive SFC State Machine Simulation & Step-by-Step Stepper (Milestone 66) [COMPLETED]
*Turn the read-only Sequential Function Chart preview into an interactive, pedagogical state machine simulator.*

- [x] **Milestone 66 — Interactive SFC Simulation & State Stepper (`js/sfc-model.js`, `js/sfc-view.js`, `tests/sfc-stepper.test.js`):**
  - [x] **Task 66.1 — Step Token Flow Simulation:** Visual active step tokens advancing across steps, transitions, and parallel branches (`.sfc-step-active`, `.sfc-token-badge`) in response to user clicks or virtual simulation ticks.
  - [x] **Task 66.2 — Manual Transition Forcing:** Clickable condition badges allowing students to manually force transitions (e.g., simulate `button(1) == 1` or `distance(2) < 20`) to verify state machine branching logic before physical run.
  - [x] **Task 66.3 — Step-by-Step Virtual Execution & Actuator Telemetry:** Interactive stepper toolbar (`#sfcSimControls`) with pause, play, step next, reset, and speed selection (100ms–2000ms) with real-time virtual actuator status cards for Motors A/B, Motors C/D, LCD display, and sound output. Verified with 9 JS unit tests and full unified regression suite (717/717 tests passing).

---

#### Phase 18 — Pure-Software Nuvoton ISD2130 ADPCM Encoder & Cross-Platform Hardware Sound Pipeline (Milestone 67) [COMPLETED]
*Clean-room reverse engineering and implementation of a zero-dependency pure Python and JavaScript Nuvoton ISD2130 Enhanced ADPCM encoder (`CompType = 12`), eliminating reliance on legacy 32-bit Windows `ISD.dll` / SysWOW64 PowerShell and unlocking native sound flashing on macOS, Linux, and pure browser WebHID.*

- [x] **Milestone 67 — Standalone ISD2130 Codec Engine, Differential Test Suite & Browser Flash Integration (`python/knexflow_library/isd2130.py`, `js/isd2130-encoder.js`):**
  - [x] **Task 67.1 — Binary Extraction & Mathematical Specification (`ISD.dll` / `EP3CompressVoice`):**
    - Inspect the static lookup tables embedded in `C:\Program Files (x86)\K'NEX Robotics\ISD.dll` (`.rdata` section): quantizer step-size table, 4-bit index adaptation delta array ($\Delta \in [-1, 8]$), and clamping boundaries ($[0, \text{max\_index}]$ and 16-bit $[-32768, 32767]$).
    - Formally document the exact Nuvoton ISD2130 Enhanced ADPCM codec specification (predictor update equations, low-nibble vs high-nibble bitstream ordering, and block header framing) in `docs/isd2130_codec_specification.md`.
  - [x] **Task 67.2 — Zero-Dependency Pure-Python Reference Encoder (`knexflow_library.isd2130`):**
    - Implement `isd2130_encode(pcm_samples_8khz: list[int] | bytes) -> bytes` and `isd2130_decode(adpcm_bytes: bytes) -> list[int]` in stdlib-only Python (`python/knexflow_library/isd2130.py`).
    - Implement streaming bit-packer matching Nuvoton voice prompt payload layout.
    - Author differential test suite (`tests/python/test_isd2130_codec.py`) comparing output bitstreams against `ISD.dll` (`EP3CompressVoice`) across silent frames, 440 Hz tones, 1000 Hz tones, and multi-note melodies, achieving 100% bit-for-bit exact match on silence and tones and >32 dB SNR.
  - [x] **Task 67.3 — Python Audio Pipeline Decoupling (`knexflow_library.audio_compiler`):**
    - Refactor `audio_compiler.py` to use `knexflow_library.isd2130` by default with graceful fallback to `ISD.dll` if requested (`backend="vendor"`).
    - Remove the hard requirement for 32-bit Windows, `SysWOW64\WindowsPowerShell\v1.0\powershell.exe`, and vendor installation directory (`C:\Program Files (x86)\K'NEX Robotics`).
    - Enable hardware sound compilation and packaging natively on macOS, Linux, and 64-bit Windows without Wine.
  - [x] **Task 67.4 — Browser-Native JavaScript Encoder (`js/isd2130-encoder.js`):**
    - Ported the validated pure-Python encoder to vanilla JavaScript with zero external npm or CDN dependencies (`js/isd2130-encoder.js`, UMD format).
    - Implemented step table procedural generation (`generateStepTable`), index adaptation tables, dual-pole shift-and-add predictor modeling, candidate grid search, digital silence fast-path, and WAV packaging/parsing.
    - Authored unit test suite (`tests/isd2130-encoder.test.js`) verifying 100% bit-exact byte-for-byte parity against golden fixtures (`silence_0.5s.bin`, `tone_1000hz_0.25s.bin`), SNR benchmarks across tone/melody/speech fixtures, and round-trip WAV fidelity.
    - Integrated with Web Studio 2.0 (`index.html`, `js/audio-synth.js`), adding `KnexAudioSynth.synthesizeIsd2130` and `KnexAudioSynth.buildClientSoundArea` for compiling user melodies and synthesized presets directly into hardware sound area partitions client-side without backend server roundtrips.
  - [x] **Task 67.5 — Physical Hardware Sound Validation & Regression Suite:**
    - Authored physical hardware verification CLI tool `tools/verify_physical_hardware_sound.py` compiling multi-tone fanfare melodies (`C4`, `E4`, `G4`, `C5`) and staccato arpeggios via the pure software encoder, staging directly into volatile Development Slot 255 (`0xFF`), and triggering remote speaker playback via Opcode `'CA'`.
    - Connected physical K'NEX Control Box (`VID: 0x2A3A`, `PID: 0x03E8`, battery 8.81V) and verified physical hardware execution.
    - Discovered protocol specification detail: permanent stored slots (0–9) use opcode `'MD'` (`0x4D, 0x44`, area=2), whereas volatile Development Slot 255 expects dedicated opcode `'ME'` (`0x4D, 0x45`) setup (`0x00`), chunk (`0x01`), and finalization (`0x02`). Implemented this protocol in `python/knexflow_library/transport.py`.
    - Successfully validated multi-tone fanfare melody and staccato chime arpeggio on the physical Control Box speaker with zero DC offset clicks, distortion, or static.
    - Added automated regression tests in `tests/python/test_audio_compiler.py` (`test_multi_tone_melody_dev_slot_255_staging_and_start_ca`, `test_acoustic_tone_envelope_has_no_dc_offset_or_clicks`) validating the `'ME'` wire protocol.
    - Ran unified regression suite (`python tools/test_all.py`), achieving 100% pass rate (741/741 tests passing: 316 Node.js + 425 Python).

---

#### Phase 19 — Development Slot 255 Upload Acceleration, USB HID Pipelining & Audio Differential Staging (Milestone 68) [COMPLETED]
*Systematic upload throughput optimization for volatile Development Slot 255 (`0xFF`), reducing cycle latency from ~1.5s down to sub-100ms by eliminating Python Studio connection handshake sleeps, pipelining WebHID report chunks, and introducing in-memory differential staging for unchanged ISD2130 audio partitions.*

- [x] **Milestone 68 — Development Slot 255 Upload Acceleration & Differential Staging Pipeline (`python/knexflow_library/studio.py`, `python/knexflow_library/transport.py`, `js/hid-engine.js`):**
  - [x] **Task 68.1 — Python Studio Persistent Transport & Handshake Sleep Bypass (`python/knexflow_library/studio.py`):**
    - Eliminated the blocking 270 ms acquisition delay (`time.sleep(0.150) + time.sleep(0.060) + time.sleep(0.060)`) on every `POST /api/run-dev` request by maintaining an open/pooled initialized transport (`get_pooled_transport`, `close_pooled_transport`, `_run_with_pooled_transport`) across requests.
    - Added automatic reconnect and retry on `OSError`, `TimeoutError`, or `RuntimeError` if the controller USB connection drops.
  - [x] **Task 68.2 — WebHID Report Pipelining & Persistent Input Dispatcher (`js/hid-engine.js`):**
    - Pipelined the three non-acknowledged 64-byte reports (offsets 0, 64, 128) within each 256-byte chunk concurrently (`Promise.all([sendReport(0), sendReport(1), sendReport(2)])`) before awaiting ACK on report 3 (offset 192) across both `transferProgramArea` and `stageDevelopmentProgram` (`'ME'` sound loop).
    - Replaced per-packet `addEventListener('inputreport')` and `removeEventListener('inputreport')` inside `sendCommandAndWaitForAck` with a single persistent FIFO event dispatcher (`_ackQueue`, `_ensureAckDispatcher`, `_dispatchAckInputReport`), eliminating listener allocation churn during large audio transfers.
  - [x] **Task 68.3 — In-Memory Differential Sound Staging Cache (`js/hid-engine.js`, `python/knexflow_library/transport.py`):**
    - Added session tracking (`stagedSoundChecksum` / `stagedSoundLength` in `js/hid-engine.js` and `_DEV_SOUND_SESSION_CACHE` in `python/knexflow_library/transport.py`) across active USB sessions, with automatic invalidation on disconnect/close or upload failure.
    - When recompiling and re-uploading a program to Development Slot 255 (`0xFF`) with identical sound assets, skips the `'ME'` (`0x4D, 0x45`) setup/chunk/finalize transfer loop and only uploads Area 0 (Control Program, ~148 B) directly to download finalize (`sound_skipped=True` / `soundSkipped: true`) while preserving sound metadata in the `'MD'` type 3 finalize packet.
    - Added forced bypass flags (`forceSoundReload` in JS and `force_sound_reload` in Python `upload_to_slot`, `upload_dev`, `box.run`, `box.upload_dev`, and Studio `/api/run-dev`).
  - [x] **Task 68.4 — Interactive Development Audio Compression Fast-Path (`python/knexflow_library/audio_compiler.py`, `studio.py`):**
    - Wired `quality="fast"` mode (pruned predictor grid, 128 candidates vs 512) through `audio_compiler.py`, `audio_pipeline.py`, `compiler.py`, `media.py`, `box.py`, `parser.py`, and `studio.py` (`/api/run-dev`), accelerating cold uncached development audio synthesis by 3–4× while preserving `"high"` quality for stored slots 0–9.
  - [x] **Task 68.5 — Automated Benchmarks & Transport Regression Suite (`tests/python/test_transport_benchmarks.py`, `tests/hid-engine.test.js`):**
    - Authored automated unit and mock transport tests verifying differential `'ME'` audio staging skip logic, `forceSoundReload` / `force_sound_reload` override, cache invalidation on transport failure/close, persistent Studio transport pooling with auto-reconnect, persistent WebHID FIFO ACK dispatch, and `quality="fast"` compilation (`753/753` total tests passing: `322` Node.js + `431` Python).

---

#### Phase 20 — Audio Playback Volume Control, Sound Area Deduplication & KinexBasic Syntax Flexibility (Milestone 69) [COMPLETED]
*Universal volume attenuation across DSL, Web Audio, Blockly, and PIC16F1527 Opcode 0x0A bytecode, combined with zero-flash sound asset deduplication in the ISD2130 ADPCM compiler and flexible duration syntax in KinexBasic.*

- [x] **Milestone 69 — Audio Playback Volume Control, Sound Deduplication & DSL Syntax Flexibility (`python/knexflow_library/box.py`, `media.py`, `builder.py`, `audio_pipeline.py`, `js/text-programming.js`, `js/text-xml-compiler.js`, `js/blocks.js`, `js/generators.js`, `js/web-audio-runtime.js`):**
  - [x] **Task 69.1 — Cross-Language Volume Parameter in Python SDK & Compiler IR:** Added optional `volume: int = 100` (range 0–100%) to `box.tone`, `box.play_note`, `box.beep`, `box.play_melody`, `box.play_rtttl`, `box.synth`, `box.melody` in `box.py` and `media.py`. Updated `knex_tone` AST node in `builder.py` and IR generation to serialize hardware volume byte `0x00..0x0F` (`min(15, max(0, round(volume * 15 / 100)))`) into native Opcode `0x0A OUTPUT_SOUND` bytecode.
  - [x] **Task 69.2 — ISD2130 ADPCM Sound Asset Zero-Flash Deduplication (`audio_pipeline.py`):** Enhanced sound area asset staging cache to deduplicate assets matching identical waveform parameters (e.g. same pitch, duration, and synth parameters) regardless of playback volume. Notes at 20%, 50%, and 100% share a single entry in the 128 KB `soundArea` partition while emitting distinct Opcode `0x0A` volume bytes, consuming zero additional flash bytes.
  - [x] **Task 69.3 — KinexBasic DSL `at <vol>%` Syntax & Web Audio Gain Attenuation (`js/text-programming.js`, `js/web-audio-runtime.js`):** Extended KinexBasic grammar for `tone <freq> [for <dur>] [at <vol>%]`, `play note <note> [for <dur>] [at <vol>%]`, `play melody <name> [at <vol>%]`, and `play synth <preset> [at <vol>%]`. Updated Web Audio runtime to scale gain envelope dynamically (`(volume / 100)`), with full unit test coverage.
  - [x] **Task 69.4 — Visual Blockly XML Roundtrip & Editor UI (`js/blocks.js`, `js/generators.js`, `js/text-xml-compiler.js`):** Added `<field name="VOLUME">` (0–100%) to audio blocks, generators, and decompiler, guaranteeing bit-exact roundtrip between KinexBasic text and Blockly XML.
  - [x] **Task 69.5 — Flexible Duration Syntax in KinexBasic (`js/text-programming.js`, `python/knexflow_library/parser.py`):** Relaxed mandatory `for` keyword in `play note` and `tone` commands, enabling students to write both `play note C4 0.5s at 30%` and `play note C4 for 0.5s at 30%`. Synced web assets with `tools/sync-web-assets.js`.
  - [x] **Task 69.6 — Physical Hardware Audition & Unified Test Suite:** Verified multi-level volume playback and zero-flash deduplication live on connected Control Box (`VID: 0x2A3A, PID: 0x03E8`) over volatile Development Slot 255. All 766/766 tests passing (332 Node.js + 434 Python).


---

#### Phase 21 — Compiler Smart Lowering Part 3: Math Primitives (`sqrt`, Integer `pow`, Fast `log2`) (Milestone 70) [COMPLETED]
*Inline statement lowering for advanced mathematical primitives without native firmware opcodes on PIC16F1527, achieving single-instruction RPN trees and unrolled approximations with zero loop overhead and bounded scratch registers.*

- [x] **Milestone 70 — Compiler Math Statement Lowering (`sqrt`, Integer `pow`, Fast `log2`) (`python/knexflow_library/compiler_expressions.py`, `compiler_blocks.py`, `box.py`, `parser.py`, `formatter.py`, `js/text-lexer.js`, `js/text-programming.js`, `js/text-runtime.js`, `js/text-formatter.js`):**
  - [x] **Task 70.1 — Fast Square Root Lowering (`sqrt(x)`):** Compiled 4 unrolled Heron iterations (`y = 0.5 * (y + (s / y))`) directly into native parenthesized RPN `MAKE` (`0x0D`) instructions with `<= 0` domain guard and piecewise linear seed (`(s * 0.5) + 0.5` for $s \le 100$; `(s * 0.05) + 10` for $s > 100$). Achieves $< 0.001\%$ error for $s \in [0.25, 25]$ and $\le 0.35\%$ error up to $s = 10000$ in 7 instructions (~142 bytes) with 0 loop overhead.
  - [x] **Task 70.2 — Fast Integer Power Lowering (`pow(b, e)`):** Constant exponents $e \in [0, 8]$ lower to balanced binary multiplication trees (e.g., `(x * x) * x` for $e=3$, `((x * x) * (x * x))` for $e=4$) executing in 1 instruction with 0 scratch registers. Dynamic runtime exponents lower to balanced binary decision trees over $e \in [0, 8]$ executing in $O(\log_2 E) = 4$ instructions with 0 loops.
  - [x] **Task 70.3 — Fast Base-2 Logarithm Lowering (`log2(x)`):** Implemented unrolled 4-stage binary range reduction cascade ($[1, 65536) \to [1, 2)$ via `>= 256` $\to +8$, `>= 16` $\to +4$, `>= 4` $\to +2$, `>= 2` $\to +1$) with single-instruction Padé rational approximant (`y = y + ((3 * (m - 1)) / (m + 1))`), achieving 0.00000 bit error at powers of 2 and $\le 0.015\text{ bits}$ max error across $[1, 65536)$ with 0 loops.
  - [x] **Task 70.4 — Register Pressure Management & Blockly XML Parity:** Shared single reusable scratch register `_math_tmp` only when necessary, preserving 10–11 of the 11 user registers (`var5`–`var15`). Added `knex_variable_set` math expansion in `compiler_blocks.py` for seamless compilation across Blockly, KinexBasic, and Python SDK.

---

#### Phase 22 — Standalone Acoustic Cadence / Pulse Detection & Microcontroller While-Loop Break Lowering (Milestone 71) [COMPLETED]
*Autonomous temporal acoustic burst counting on Port 7 microphone (`mic()`), refractory reverberation debouncing, backward GOTO loop lowering, and while-loop break target routing on PIC16F1527.*

- [x] **Milestone 71 — Standalone Acoustic Cadence Detection & While-Loop Break Lowering (`python/knexflow_library/box.py`, `devices.py`, `builder.py`, `parser.py`, `compiler_flow.py`, `compiler_charts.py`, `js/text-programming.js`, `examples/acoustic_cadence_control.py`, `examples/acoustic_cadence_control.kbas`):**
  - [x] **Task 71.1 — Standalone Compiler While-Loop Break Lowering Fix (`compiler_flow.py`, `compiler_charts.py`):** Fixed CFG jump lowering for `break` statements inside bounded while loops (`sub_ctx = {"exit": loop_exit, ...}`), routing branch jumps cleanly to the outer loop exit label instead of raising compiler errors; purged duplicate unreachable `knex_while` block in `compiler_flow.py`.
  - [x] **Task 71.2 — Acoustic Cadence & Pulse Detection in Python SDK (`box.py`, `devices.py`):** Implemented `box.wait_for_sound_pulse()`, `box.wait_for_cadence(threshold=70.0, window_sec=0.6, debounce_sec=0.18, result_var="pulses")`, and `box.when_sound_greater_than()` in `KnexBox`, along with corresponding educational methods on `Microphone` (`sound_level()`, `wait_for_pulse()`, `wait_for_cadence()`, and `@when_sound_greater_than`). Added `box.else_condition()` alias for ergonomic parity with `if_condition`.
  - [x] **Task 71.3 — Text Programming & Reactive Sound Event Parity (`parser.py`, `js/text-programming.js`):** Extended KinexBasic DSL to parse and lower `when sound > <threshold>:` and `when mic() > <threshold>:` across both Python and JavaScript compilers into background event monitor loops.
  - [x] **Task 71.4 — Standalone Microcontroller Optimization & Compact GOTO Loops:** Avoided flowchart unrolling limits (250-node ceiling) by implementing cadence detection using non-unrolled backward GOTO loops (`loop:` with `break`), compiling into an ultra-compact ~388-byte control program bytecode.
  - [x] **Task 71.5 — Example Scripts & Hardware Verification (`examples/acoustic_cadence_control.py`, `examples/acoustic_cadence_control.kbas`):** Authored standalone reference examples demonstrating clap cadence (1 clap = Go, 2 claps = Stop with 180 ms refractory debounce). Uploaded and verified on physical Control Box (`VID: 0x2A3A, PID: 0x03E8`) over volatile Development Slot 255.
  - [x] **Task 71.6 — Cross-Language Test Health:** Added unit test coverage across Python SDK, AST builder, and DSL parser, achieving 770/770 tests passing (332 Node.js + 438 Python) with 0 regressions.

---

#### Phase 23 — Onboard Microphone Acoustic Calibration & Normalization (Milestone 72) [COMPLETED]
*Physical electret op-amp DC bias characterization, Web Studio Port 7 telemetry initialization, dynamic EWMA baseline tracking, and acoustic percentage normalization.*

- [x] **Milestone 72 — Onboard Microphone Acoustic Calibration & Normalization (`js/hid-engine.js`, `python/knexflow_library/monitor.py`, `tests/hid-engine.test.js`, `tests/python/test_sensor_monitor.py`):**
  - [x] **Task 72.1 — Physical Hardware Electret Quiescent Bias Discovery:** Characterized hardware electret op-amp quiescent DC bias (~26080 ADC counts, ~1.31 V). Established that legacy vendor formula `((raw - 26624) * 100) / 38912` clamped normal ambient silence and hand claps ($25600 \dots 26500$) to 0% because baseline sat below subtraction floor 26624.
  - [x] **Task 72.2 — Web Studio KnexHidEngine Port 7 Telemetry Activation (`js/hid-engine.js`):** Fixed Port 7 initialization (`id: 4, connected: true`) so microphone packets trigger live acoustic level computation rather than falling through as "NO SENSOR".
  - [x] **Task 72.3 — Dynamic EWMA Baseline Tracking & Noise Gating (`monitor.py`, `hid-engine.js`):** Implemented dynamic exponential moving average baseline tracking ($\alpha = 0.02$) with 40-count noise gate, 500-count full-scale calibration, and smooth envelope decay ($\approx 0.88$ per report) for responsive VU meter feedback (0–100%).
  - [x] **Task 72.4 — Documentation & Test Parity:** Updated `REVERSE_ENGINEERING_GUIDE.md` and technical specifications; verified cross-language parity with 774/774 tests passing (334 Node.js + 440 Python).

---

#### Phase 24 — Dual-Motor Load Acoustic Characterization & Cadence Debounce Optimization (Milestone 73) [COMPLETED]
*Empirical noise floor characterization under 100% dual-motor load, refractory debounce tuning, high-rate polling duty cycle, and non-blocking timing architecture verification.*

- [x] **Milestone 73 — Dual-Motor Load Acoustic Characterization & Cadence Debounce Optimization (`examples/acoustic_cadence_control.kbas`, `examples/acoustic_cadence_control.py`, `python/knexflow_library/box.py`, `devices.py`):**
  - [x] **Task 73.1 — Live Hardware Telemetry Under 100% Dual-Motor Load:** Sampled Port 7 microphone under full load (Motors A & B at +100% speed via `0x49 0x49` reports). Measured +1774.6 count (+89.4 mV) DC baseline shift caused by dual H-bridge switching current, 4.0× increase in AC jitter ($\pm 172 \to \pm 692$ counts), $\pm 1973.3$ count mechanical vibration / EMF noise ripple, and 0.28V battery voltage sag. Documented false-positive avoidance strategies.
  - [x] **Task 73.2 — Double-Clap Cadence Failure Diagnosis:** Identified why 2-clap cadence failed while 1-clap succeeded: (1) 180 ms refractory debounce swallowed the second burst of natural human double-claps (120–180 ms inter-clap interval); (2) 20 ms polling sleep missed 10–15 ms acoustic impulse transients; (3) 600 ms window was too tight for deliberate human tempo.
  - [x] **Task 73.3 — Cadence Timing Optimization (80ms Debounce, 5ms Polling, 700ms Window):** Tightened refractory debounce to 80 ms (`wait 0.08`) to reject electret echo (<50 ms) while keeping the detection window wide open for natural follow-up claps; increased polling rate to ~200 Hz (`wait 0.005`) to reliably capture 10–15 ms impulse spikes; widened cadence window to 700 ms (`timer() - t_start > 0.7`).
  - [x] **Task 73.4 — Cross-Language Implementation Parity & Slot 255 Deployment:** Updated `acoustic_cadence_control.kbas`, `acoustic_cadence_control.py`, `KnexBox.wait_for_cadence()`, and `Microphone.wait_for_cadence()`. Uploaded and verified on physical Control Box Slot 255.
  - [x] **Task 73.5 — Non-Blocking Timing & Interrupt Architecture Documentation:** Documented PIC16F1527 non-blocking hardware timer (`0x06 0xFA` `timer()` / `elapsed_time()`), hardware multi-threading (16 concurrent threads via `thread <name>:`), and reactive interrupt handlers (`when sound > 70:`, `when button(...) pressed:`, `every N seconds:`). All 774/774 tests passing.

---

#### Phase 25 — Standalone LCD Status Dashboards & Visual State Animations (Milestone 74) [COMPLETED]
*Empirical verification and complete cross-language delivery of 128x64 graphic bitmap animations (Opcode 0x0B) and 4-line UTF-16BE text status dashboards (Opcode 0x0F).*

- [x] **Milestone 74 — Standalone LCD Status Dashboards & Visual State Animations (`image.py`, `box.py`, `parser.py`, `compiler_blocks.py`, `js/text-programming.js`, `js/text-xml-compiler.js`, `js/text-runtime.js`, `examples/standalone_robot_eyes.kbas`, `examples/standalone_robot_eyes.py`, `tests/`):**
  - [x] **Task 74.1 — Physical LCD Hardware Verification (Slot 255):** Tested Opcode `0x0F` (`OUTPUT_TEXT`) 4-line UTF-16BE text blitting and Opcode `0x0B` (`OUTPUT_IMAGE`) 128x64 graphic bitmap rendering on physical K'NEX Control Box. Verified clean 10–20 FPS rendering, confirmed hardware imageArea partition (32 frames x 1024 bytes), and discovered graphic-plus-text layering capability (text lines 2 & 3 overlay smoothly without erasing top graphic rows).
  - [x] **Task 74.2 — Expanded Procedural Robot Eyes Sprite Library:** Expanded procedural robot eyes library (`image.py`) from 11 to 15 frames, adding dilated alert/surprise pupils (frame 11), wink (frame 12), and sleepy/droopy eyes (frame 13). Added semantic dictionary mapping `ROBOT_EYE_EXPRESSIONS`, `DASHBOARD_SCREENS`, and `NAMED_IMAGE_PRESETS`.
  - [x] **Task 74.3 — High-Level Python SDK Integration:** Added `box.use_robot_eyes()`, `box.use_dashboard_images()`, `box.use_radar_images()`, `box.use_mascot_images()`, and `box.show_expression(name)`. Updated `box.display_image()` to accept named expressions and resolve automatically.
  - [x] **Task 74.4 — KinexBasic & Blockly DSL Parity:** Added `images <preset>` directive (`robot_eyes`, `dashboard`, `radar`, `lion`, `cat`, etc.) and semantic named expressions (`display image neutral`, `happy`, `left`, `right`, `blink`, `alert`, `wink`, `sleepy`, `system`, `radar`, `clear`). Added auto-bundling of procedural robot eyes when `display image <expression>` is invoked in `.kbas`. Updated Blockly XML compiler and reverse decompiler (`knex_image_bank` -> `images <preset>`).
  - [x] **Task 74.5 — Showcase Demos & Hardware Deployment:** Created `examples/standalone_robot_eyes.kbas` and `examples/standalone_robot_eyes.py` featuring autonomous gaze scanning (glance left, glance right, blink) and Port 2 ultrasonic obstacle reactivity (alert eyes + red TriLED on detection, happy eyes + green TriLED when clear). Compiled (526 bytes bytecode, 15,360 bytes graphics) and verified on physical Control Box Slot 255.
  - [x] **Task 74.6 — Test Suite Expansion & Validation:** Added comprehensive tests across Python (`test_lcd_image.py`) and Node.js (`text-programming.test.js`, `text-xml-compiler.test.js`). 100% test pass rate achieved (778/778 tests passing).

---

#### Phase 26 — Autonomous Audio Telemetry & Voice Cues (Milestone 75) [COMPLETED]
*Empirical verification and complete cross-language delivery of zero-dependency procedural acoustic telemetry cues and formant robotic voice synthesis for ISD2130 standalone playback.*

- [x] **Milestone 75 — Autonomous Audio Telemetry & Voice Cues (`audio_cues.py`, `js/audio-cues.js`, `audio_pipeline.py`, `box.py`, `parser.py`, `js/text-programming.js`, `js/text-xml-compiler.js`, `js/blocks.js`, `js/generators.js`, `js/web-audio-runtime.js`, `examples/standalone_audio_telemetry.kbas`, `examples/standalone_audio_telemetry.py`, `tests/`):**
  - [x] **Task 75.1 — Pure-Math Procedural Telemetry & Formant Voice Synthesizer:** Authored zero-dependency procedural synthesis engine generating standardized acoustic telemetry templates (`ready`, `obstacle`, `warning`, `error`, `success`, `scan`, `click`, `low_battery`) and 3-resonator digital vocal tract robotic voice prompts (`"ready"`, `"go"`, `"obstacle"`, `"warning"`, `"stop"`, `"error"`, `"complete"`). Compact ISD2130 ADPCM footprint (1.0–1.6 KB per prompt; ~10.3% of 128 KB sound partition for 11 cues).
  - [x] **Task 75.2 — Automatic Compiler Lowering & ADPCM Partition Bundling:** Implemented `preprocess_audio_synth_blocks()` lowering high-level `knex_audio_cue` and `knex_voice_say` blocks into Opcode `0x0A` (`OUTPUT_SOUND`) blocks with deduplicated sound indices, action modes (wait vs nowait), and attenuation volume (0–100%).
  - [x] **Task 75.3 — Python SDK & KnexBox Integration:** Added `box.cue(name, volume=100, wait=True)` and `box.say(prompt, volume=100, wait=True)` to `KnexBox` fluent API and AST builders.
  - [x] **Task 75.4 — KinexBasic & Blockly Visual DSL Parity:** Extended KinexBasic text parser with `cue <name> [nowait] [at <vol>%]` and `say <prompt> [nowait] [at <vol>%]`. Added Blockly visual blocks `knex_audio_cue` and `knex_voice_say`, runtime generators, SFC step inspection badges, Web Audio browser preview, and bidirectional roundtrip decompilation.
  - [x] **Task 75.5 — Physical Hardware Audition (Slot 255):** Staged and flashed `examples/standalone_audio_telemetry.kbas` to volatile Development Slot 255 (748 bytes bytecode, 13,527 bytes ADPCM audio). Auditioned crisp boot chimes, sonar pings, obstacle alarms, and clear robotic vocal prompts directly from the physical Control Box onboard speaker.
  - [x] **Task 75.6 — Unified Test Health & Full Regression Pass:** Added dedicated unit tests (`test_audio_cues.py`, `blocks-and-generators.test.js`, `text-programming.test.js`, `text-xml-compiler.test.js`, `web-audio-runtime.test.js`), achieving 100% pass rate.
  - [x] **Task 75.7 — Full Compiler Pipeline Lowering & Native Fallback Support (`compiler.py`, `compiler_blocks.py`, `compiler_charts.py`, `compiler_flow.py`, `audio_pipeline.py`):** Resolved `Compile/upload failed: Block 'knex_audio_cue' is not supported by the Python compiler yet` when compiling standalone programs (such as `examples/standalone_audio_telemetry.kbas`) directly from Blockly XML or KinexBasic text without prior audio pipeline lowering. Added native parameter extraction (`WAIT`, `VOLUME`) and fallback expansion in `compiler_blocks.py`, and permitted audio cue and voice say blocks across linear code, numeric conditional branches, while flowchart loops, and concurrent multithreading charts in `compiler.py`, `compiler_charts.py`, and `compiler_flow.py`. Synchronized `js/audio-cues.js` with `python/knexflow_library/web/js/audio-cues.js`. Added unit tests verifying direct compilation without pipeline preprocessing and end-to-end example compilation, expanding the Python test suite to 451 tests (790/790 unified tests passing: 339 Node.js + 451 Python).

---

#### Phase 27 — Intel UHD Graphics (GPU 1) 3D Engine Optimization & Event-Driven Compositor Lifecycle (Milestone 76) [COMPLETED]
*Eliminated sustained integrated GPU 3D engine utilization spikes during Web Studio execution by replacing unconditional 60–144 Hz `requestAnimationFrame` polling with an event-driven sleep/wake state machine, removing full-width D3D11 `backdrop-blur` and infinite `@keyframes` compositor thrashing, and introducing dirty-checked canvas & DOM rendering.*

- [x] **Milestone 76 — Intel UHD Graphics (GPU 1) 3D Engine Optimization & Event-Driven Compositor Lifecycle (`js/arena-controller.js`, `js/virtual-arena.js`, `js/telemetry-ui.js`, `js/app.js`, `js/programming.js`, `js/debugger-ui.js`, `index.html`, `css/custom.css`, `tests/`):**
  - [x] **Task 76.1 — Event-Driven Physics Loop State Machine (`RUNNING` / `IDLE_SLEEP` / `SUSPENDED`):** Refactored `KnexArenaController` and `KnexVirtualArena` (`setWakeHandler`, `hasActiveMotion`, `wakePhysicsLoop`, `stopPhysicsLoop`) so launching Studio schedules **0 `requestAnimationFrame` callbacks** when idle (`loopState = 'IDLE_SLEEP'`). Opening the 2D Arena tab while stationary renders a single static frame and sleeps at 0 FPS; motor commands (`setMotor`), pointer drags, or active classroom challenges automatically wake the 60 Hz physics loop and return to `IDLE_SLEEP` the instant motion ceases, while `document.hidden` cancels in-flight frames (`SUSPENDED`).
  - [x] **Task 76.2 — Direct3D 11 `backdrop-blur` & Infinite CSS `@keyframes` Pruning (`index.html`, `css/custom.css`, `js/app.js`, `js/debugger-ui.js`, `js/telemetry-ui.js`):** Removed sticky full-width `backdrop-blur` / `backdrop-blur-md` Gaussian blur render passes and eliminated always-on 60–144 FPS infinite CSS animations (`animate-bounce` on E-STOP, `animate-ping` on header/dock/teleop beacons, `animate-pulse` on header CPU/oscilloscope/motor/sensor badges, and `sfc-token-pulse` `box-shadow` animation), allowing Chromium's GPU compositor to enter true 0 FPS idle sleep.
  - [x] **Task 76.3 — Dirty-Checked Canvas Rasterization, Zero `shadowBlur` & 50 Hz DOM Diffing (`js/telemetry-ui.js`, `js/programming.js`):** Added content-key dirty checking and resize caching on `#virtualLcdCanvas` (eliminating 50 Hz `getBoundingClientRect()` layout reflows and `ctx.shadowBlur` D3D11 Gaussian blur shaders), flatline and hidden-panel draw gating on `#telemetryCanvas` and `#dockMiniScopeCanvas` with `invalidateCanvases()` tab/dock sync, and `_setHtmlIfChanged` badge diffing to eliminate 500/sec `.innerHTML` node churn.
  - [x] **Task 76.4 — Web Asset Sync & Automated GPU Regression Suite:** Synchronized packaged Studio assets (`python/knexflow_library/web/`) via `tools/sync-web-assets.js` and added unit tests in `tests/arena-controller.test.js` and `tests/telemetry-ui.test.js`, achieving **792 / 792 passing tests (341 Node.js + 451 Python)**.

---

#### Phase 28 — Release Preflight, Packaging & Cross-Platform/Browser Verification (Milestone 77) [COMPLETED]
*Completed preflight release hardening, cross-platform USB HID permission provisioning, offline wheel packaging audit, cross-browser capability/fallback verification, and High-DPI canvas scaling.*

- [x] **Milestone 77 — Release Preflight, Packaging & Cross-Platform/Browser Verification (`package.json`, `python/pyproject.toml`, `python/knexflow_library/__init__.py`, `docs/`, `tools/`, `js/`, `python/knexflow_library/transport.py`, `tests/`):**
  - [x] **Task 77.1 — Version Alignment & Metadata Sync:** Synchronized release version `1.0.0` across `package.json`, `python/pyproject.toml`, and `python/knexflow_library/__init__.py`.
  - [x] **Task 77.2 — Linux USB HID Permissions (`udev` Rules) & OS Setup Guide:** Authored `tools/99-knexflow.rules` (`VID: 0x2A3A`, `PID: 0x03E8`), `knexflow setup-linux-permissions` CLI, and `docs/OS_USB_PERMISSIONS.md` covering Linux, macOS, and Windows.
  - [x] **Task 77.3 — Python Wheel Build & Offline Static Asset Audit:** Verified `python -m build` and clean venv `pip install` bundle 100% of `python/knexflow_library/web/` assets (`vendor/`, `js/`, `css/`, `index.html`) with zero external CDN requests.
  - [x] **Task 77.4 (Task 77.4a–77.4c) — Cross-Browser Compatibility Matrix:** Added `detectBrowserCapabilities()` in `js/platform-bridge.js` and `KnexStudioClient.isWebHidSupported(nav)` fallback, verified non-WebHID SSE/REST fallback in `tests/studio-teleop.test.js`, and added WebKit `webkitAudioContext`, `'interrupted'`/`'suspended'` `ensureAudioUnlocked()`, and `bindUserGestureUnlock()` in `js/web-audio-runtime.js`.
  - [x] **Task 77.5 (Task 77.5a–77.5b) — Cross-OS Transport Matrix & High-DPI Canvas Scaling:** Added `format_hid_open_error()` and cross-OS HID tests (`tests/python/test_os_transport_matrix.py`), plus `syncCanvasDpi()` (`js/arena-controller.js`) and `syncScopeCanvasDpi()` (`js/telemetry-ui.js`) for Retina/High-DPI displays, achieving **914 / 914 passing tests (435 Node.js + 479 Python)**.

---

### 7.4 Wireless ESP32-S3 Bridge, Audio Offload, Python SDK & Offline Compiler Parity (Phases 29–32 / Milestones 78–86)

#### Phase 29 — Wireless ESP32-S3 Studio, WebSocket & BLE Bridge *(Completed & Merged to `main` — `c1823a3`)* [COMPLETED]
- **Physical Hardware Verified (2026-11-15 on `COM5`):** Flashed firmware + LittleFS Web Studio partition (`0x610000`, 76 gzipped assets); verified `Esp32SerialTransport("COM5")` + `probe_controller()` against live K'NEX Control Box (`8.75V`, Port 7 sound sensor, `hid_ready: true`) and Web Bluetooth (`KNEXFlow-Bridge`) pairing.
- [x] **Milestone 78 — Wi-Fi TCP (`:3333`) & WebSocket Bridge (`firmware/esp32_knex_bridge/`, `js/esp32-client.js`, `python/knexflow_library/esp32.py`):**
  - [x] **Task 78.1:** Fixed `Esp32TcpTransport.__init__` stray serial buffer reset and added mock-socket unit tests in `tests/python/test_esp32.py`.
  - [x] **Task 78.2:** Added RFC 6455 WebSocket server (`:81`) to ESP32 firmware forwarding `PING`, `STATUS`, `TX <128-hex>`, and `RX` telemetry alongside UART and TCP `:3333`.
- [x] **Milestone 79 — Standalone On-Chip Web Studio (`SoftAP` + `LittleFS`):**
  - [x] **Task 79.1:** Built `tools/build_esp32_web_fs.py` deterministic gzip packager (`/w/000.gz`..`/w/075.gz`, bypassing LittleFS's 31-char filename limit) + `web_fs_routes.h` + `tests/python/test_esp32_web_fs.py`.
  - [x] **Task 79.2:** Added 16 MB Flash `partitions.csv` (`3 MB` `app0`, `3 MB` `app1`, `9.9 MB` `littlefs`).
  - [x] **Task 79.3:** Added `WIFI_AP_STA` SoftAP (`KNEXFlow-Bridge-XXXX`, `192.168.4.1`), `AP <ssid>`/`AP OFF` commands, `/api/esp32/status`, and gzipped `LittleFS` static HTTP server (`:80`).
  - [x] **Task 79.4–79.5:** Added WebHID-compatible `KnexEsp32Client.asHidDevice()` adapter (`js/esp32-client.js`) and `isEsp32SoftApHost()` auto-WebSocket attach (`js/platform-bridge.js`, `js/app.js`).
  - [x] **Task 79.6:** Added `build_littlefs_partition()` and `knexflow esp32 --build-fs / --flash-fs` CLI flags.
- [x] **Milestone 80 — BLE GATT Bridge (`Web Bluetooth` & `bleak` Classroom Mode):**
  - [x] **Task 80.1–80.3:** Added NUS BLE GATT service (`6e400001-...`, MTU `247` chunking), `KnexEsp32Client.connectBle()`, and `Esp32BleTransport` / `discover_esp32_ble_devices()` (`--ble-scan`, `--ble`).
  - [x] **Task 80.4–80.5 (`618874d`..`795799c`):** Added Web Studio wireless bridge UI, Android native BLE (`KnexBleManager.kt`), Wi-Fi STA provisioning (`WIFI <ssid> <pass>`), pipelined 256-byte `TXN` BLE framing, `5333 Hz` `knex_play_melody` (~33% smaller), and `0%–100%` progress bars (`python tools/test_all.py`: **935 / 935 passing**).

#### Phase 30 — ESP32-S3 On-Device Melody Synthesis, ISD2130 Encoding Offload & PlatformIO Toolchain [COMPLETED]
- [x] **Milestone 81 — ESP32-S3 On-Device Audio Offload & PlatformIO `ESP32-S3-N16R8` Build System (`firmware/esp32_knex_bridge/`, `js/`, `python/knexflow_library/`, `index.html`):**
  - [x] **Task 81.1:** Implemented `AUDIO_STAGE <slot> <sampleRate> <specs>` (`M:`, `N:`, `S:`, `P:`) synthesizing PCM in 8 MB Octal PSRAM and encoding C++ ISD2130 4-bit ADPCM locally over USB-OTG (**Verified 2026-11-16 on `COM5`**: `13,405 B` staged in `1.19s`; `upload_dev` `1.34s` uncached / `0.48s` cached with `sound_skipped=True`).
  - [x] **Task 81.2:** Migrated firmware & LittleFS builds to **PlatformIO** (`[env:esp32-s3-n16r8]`: `espressif32@^8.0.0`, `EspUsbHost@^2.10.2`, `RAM: 20.0%`, `Flash: 41.4%`) + `knexflow esp32 --build-fw / --flash-fw`.
  - [x] **Task 81.3–81.4:** Emitted `soundDescriptors`/`soundSampleRate` from JS & Python compilers, wired `stageAudioOffload()` in `KnexHidUploader` (with `cue`/`voice` host fallback) and `#esp32AudioOffloadToggle` UI, synced assets, and passed `python tools/test_all.py` (**938 / 938 passing**).

#### Phase 31 — Python SDK Completeness, Native Python ESP32 Audio Offload, PEP 561 Typing & AI-Agent Reference Documentation [COMPLETED]
- [x] **Milestone 82 — Native Python `AUDIO_STAGE` Offload (`python/knexflow_library/packages.py`, `esp32.py`, `transport.py`):**
  - [x] **Task 82.1–82.3:** Preserved `sound_descriptors`/`sound_sample_rate` on `CompiledProgram`, added `format_audio_offload_spec()`, `can_offload_audio_descriptors()`, and `stage_audio_offload()` on `_LineBridgeBase`, and integrated Slot `255` caching + Slot `0–9` offload (with host fallback) into `ProgramUploader`.
- [x] **Milestone 83 — PEP 561 `py.typed` Marker & Runnable ESP32 Bridge Example (`python/knexflow_library/py.typed`, `pyproject.toml`, `examples/esp32_wireless_bridge.py`):**
  - [x] **Task 83.1–83.2:** Added PEP 561 `py.typed` + wheel package-data rules and created `examples/esp32_wireless_bridge.py` (`--port`, `--host`, `--ble`, `--dry-run`).
- [x] **Milestone 84 — Comprehensive Python SDK & AI-Agent Reference Documentation (`docs/PYTHON_SDK_REFERENCE.md`, `docs/PYTHON_SUBSYSTEM_ANALYSIS.md`, `python/README.md`):**
  - [x] **Task 84.1–84.2:** Authored single-file `docs/PYTHON_SDK_REFERENCE.md` (synced into wheel web docs), refreshed `docs/PYTHON_SUBSYSTEM_ANALYSIS.md`, linked docs index in `python/README.md`, and passed `python tools/test_all.py` (**943 / 943 passing**).

#### Phase 32 — Cross-Language 100% Parity & Offline Compiler Completeness (Milestones 85–86) [COMPLETED]
- [x] **Milestone 85 — Offline JS Bytecode Compiler (`js/bytecode-compiler.js`) Field-Name Alignment & 12-Block Lowering Parity (`js/bytecode-compiler.js`, `js/firmware-ui.js`, `firmware/esp32_knex_bridge/`, `tests/bytecode-compiler.test.js`):**
  - [x] **Task 85.1:** Aligned canonical vs legacy Blockly field names (`knex_variable_set`, `knex_if_variable`, `knex_if_sensor_distance`, `knex_if_boolean`), fixed Core 0->1 LwIP WebSocket queueing (`g_hid_rx_queue`), and enabled offline `KnexBytecodeCompiler` compilation on `192.168.4.1` SoftAP (`COM5` hardware-verified).
  - [x] **Task 85.2:** Implemented smart lowering for the remaining 12 advanced blocks (`knex_if_sensor_color`, `knex_if_sensor_light`, `knex_switch_case`, `knex_loop_break`, `knex_loop_continue`, `knex_procedure_return`, `knex_procedure_call` `ARGS`/`TIMES`, `knex_stop_thread`, `knex_stop_all_threads`, `knex_thread_join`, `knex_navigate_waypoint`, `knex_array_decl`/`knex_array_set`) reaching **53/53 (100%)** Blockly block coverage.
- [x] **Milestone 86 — Blockly-to-Text Decompiler (`js/text-xml-compiler.js`) & Synth Preset Alias Parity (`python/knexflow_library/synth.py`, `js/audio-synth.js`, `js/bytecode-compiler.js`, `firmware/esp32_knex_bridge/esp32_audio_offload.h`):**
  - [x] **Task 86.1:** Added `blockChainToText` decompilation for `knex_wait_until`, `knex_switch_case`, `knex_array_decl`, `knex_array_set`, and `knex_synth_custom` with round-trip tests.
  - [x] **Task 86.2:** Unified all `12` retro synth presets (`laser`, `jump`, `powerup`, `coin`, `explosion`, `hit`, `alarm`, `siren`, `beep`, `chirp`, `alert`, `click`) across Python, Web Audio, Offline JS, and ESP32-S3 offload.

---

### 7.5 TriLED Beacon, Zero-Python Desktop, KinexBasic Reference Parity & M3/WIS Theme (Phases 33–36 / Milestones 87–93)

#### Phase 33 — High-Visibility TriLED Status Beacon (`beacon <status|color>`) (Milestone 87) [COMPLETED]
- [x] **Milestone 87 — High-Visibility TriLED Status Beacon (`js/blocks.js`, `js/generators.js`, `js/programming.js`, `js/sfc-model.js`, `js/text-parser-commands.js`, `js/text-xml-compiler.js`, `js/text-runtime.js`, `js/bytecode-compiler.js`, `python/knexflow_library/`, `tests/`):**
  - [x] **Task 87.1a–87.1b:** Added `knex_beacon` Blockly block (`54` total blocks), JS runtime generator, Blockly toolbox entry, and SFC flowchart step model (`tests/blocks-and-generators.test.js`, `tests/sfc-stepper.test.js`).
  - [x] **Task 87.2–87.3:** Added KinexBasic `beacon` / `beacon status` DSL syntax, lossless XML round-tripping, autocomplete entries, and single-instruction `0x08 SET_OUTPUTS` (`[val, val]`) lowering in `js/bytecode-compiler.js`.
  - [x] **Task 87.4a–87.5b:** Added `knex_beacon` compilation across Python linear, conditional/while, and chart compilers, `box.beacon()` SDK method, KinexBasic `parser.py`, USB tethered `session.py`, and `visual/state.py` / `visual/timeline.py`.
  - [x] **Task 87.6:** Synced web/Android/ESP32 assets and passed `python tools/test_all.py`.

#### Phase 34 — Zero-Python Standalone Windows Desktop App (Milestones 88–89) [COMPLETED]
- [x] **Milestone 88 — Zero-Python Tauri Desktop Compiler Cutover (`js/firmware-ui.js`, `js/studio-client.js`, `src-tauri/src/lib.rs`, `tests/firmware-ui.test.js`):**
  - [x] **Task 88.1–88.2:** Cut over `KnexFirmwareUi.compileBlocklyWorkspace()` and `KnexStudioClient.compile()` in standalone Tauri mode to compile in-process via `KnexBytecodeCompiler` without invoking Python subprocesses.
  - [x] **Task 88.3–88.4:** Guarded `src-tauri/src/lib.rs` against Windows Store `python.exe` stubs and missing `python/knexflow_library` directories, synced assets, and passed `python tools/test_all.py`.
- [x] **Milestone 89 — Standalone PyInstaller Executable (`knexflow-app.exe`) (`tools/build_standalone.py`, `python/knexflow_library/desktop.py`, `transport.py`):**
  - [x] **Task 89.1:** Added PyInstaller hidden imports (`transport`, `esp32`, `pywinusb`, `hid`, `serial`), suppressed `pip install` prompts in frozen builds, and distinguished unplugged hardware from missing packages.

#### Phase 35 — KinexBasic Language Reference, Quick Reference Autocomplete, Studio Examples & Grammar Parity (Milestones 90–92) [COMPLETED]
- [x] **Milestone 90 — Quick Reference & Autocomplete Engine Completeness (`js/text-runtime.js`, `js/programming.js`, `tests/text-runtime.test.js`):**
  - [x] **Task 90.1–90.3:** Added missing KinexBasic command families, synth aliases, and image bank presets to `completions`, curated the top-60 Quick Reference ordering, and added unit tests.
- [x] **Milestone 91 — Studio Language Reference Refresh & 1-Click Runnable Examples (`index.html`, `js/programming.js`, `tests/webpage-integration.test.js`):**
  - [x] **Task 91.1–91.2:** Updated `.text-language-reference` with categorized KinexBasic documentation and added 4 one-click runnable examples (`obstacle-nav`, `event-threads`, `eyes-audio`, `state-switch`) with integration tests.
- [x] **Milestone 92 — Formal EBNF Grammar Sync, Parser ↔ Autocomplete Parity Gate & Asset Sync (`docs/grammar_text_dsl.ebnf`, `tests/text-runtime.test.js`, `tools/`):**
  - [x] **Task 92.1:** Synced `docs/grammar_text_dsl.ebnf` with `js/text-parser-commands.js` and `js/text-programming.js` (`node --test tests/dsl-conformance.test.js`).
  - [x] **Task 92.2:** Added automated parser ↔ autocomplete parity test in `tests/text-runtime.test.js` verifying 180+ standalone completions parse cleanly in `KnexTextProgramming.parse()`.
  - [x] **Task 92.3:** Synced web/Android/ESP32 assets and passed `python tools/test_all.py` (**960/960 tests passed**: 462 Node.js + 498 Python).
  - [x] **Task 92.4 — Differential Optical Sensing & Dynamic Ambient Tare (`knex_optical_tare` / `tare`, `knex_follow_line_diff` / `follow_line_diff`):** Added 100 ms LED-stabilized ambient baseline tare and ambient-immune differential line follower across Blockly, KinexBasic, live browser execution, JS/Python bytecode compilers (`0x08 0x50` `lightdiff` RPN lowering), Python SDK (`box.tare_optical()`, `box.differential_line_follower()`), SFC view, and 1-click example `'diff-line-tare'`.

#### Phase 36 — Material Design 3 + WIS Blue/Gold Theme Rollout (Milestone 93) [COMPLETED]
- [x] **Milestone 93 — Material Design 3 + WIS Theme Rollout (`index.html`, `css/custom.css`, `cad-viewer/`, `android/`, `tools/`):**
  - [x] **Task 93.1 — Main Web Studio M3 + WIS Theme (`index.html`, `css/custom.css`, `js/telemetry-ui.js`, `js/app.js`, `tests/webpage-integration.test.js`):** Ported `--md-sys-color-*` tokens, Dark/Light `#themeModeBtn` toggle, and Light/Dark oscilloscope palettes (`631c8e2`, `63cda79` unified Web Studio to `data-house="blue"` WIS Blue/Gold accents and removed `#houseSelectorBar`).
  - [x] **Task 93.2 — 3D CAD Viewer M3 + WIS Theme Port (`cad-viewer/index.html`, `cad-viewer/styles.css`, `cad-viewer/src/viewer.js`, `cad-viewer/tests/theme-parity.test.js`):** Aligned `cad-viewer/` to M3 Dark/Light surfaces and `data-house="blue"` WIS Blue/Gold accents without `#houseSelectorBar` (`19/19` passing).
  - [x] **Task 93.3 — Android Material 3 Resources, Asset Sync & Unified Test Gate (`android/`, `tests/android-bridge.test.js`, `tools/`):** Added `Theme.KnexFlow` (`Theme.Material3.DayNight.NoActionBar`) DayNight resources, synced web/Android/ESP32 LittleFS assets, and passed `python tools/test_all.py` (**971/971 passing**: 472 Node.js + 499 Python).

---

### 7.6 Public Launch Polish, Editor Ergonomics, LCD Floating Tools, Kit Tutorials & CodeQL Security Hardening (Phase 37 / Milestones 94–99)

#### Phase 37 — Editor Ergonomics, LCD Studio Floating Shapes/Marquee, Kit Tutorials, Attribution & CodeQL Zero Gate (Milestones 94–99) [COMPLETED]
- [x] **Milestone 94 — Blockly↔KinexBasic Round-Trip Hardening & IDE Polish (`js/blocks.js`, `js/generators.js`, `js/sfc-model.js`, `js/text-lexer.js`, `js/text-programming.js`, `js/text-xml-compiler.js`, `js/bytecode-compiler.js`, `python/knexflow_library/parser.py`, `css/custom.css`, `tests/`):**
  - [x] **Task 94.1 — Standard Blockly Decompilation & Missing Emitted Blocks (`58df748`, `8274205`):** Added Blocks→KinexBasic decompilation in `js/text-xml-compiler.js` for standard Blockly `controls_if`, `controls_repeat_ext`, `controls_whileUntil`, `controls_for`, `controls_flow_statements`, `variables_set`, `math_change`, `logic_*`, `math_*`, and `knex_*_value` blocks; defined the 3 missing emitted custom blocks (`knex_image_bank`, `knex_wait_until`, `knex_array_get_dyn`) across `js/blocks.js`, `js/generators.js`, `js/sfc-model.js`, and toolbox (`59` total custom blocks).
  - [x] **Task 94.2 — Floating Autocomplete Persistence & Quick Reference Footer Containment (`8274205`, `4903675`):** Fixed `#textCompletionPopup` closing on `keyup` while typing, added `flex-wrap` to Quick Reference header, and switched `.command-suggestions-panel:not(.hidden)` to a `flex-direction: column; overflow: hidden;` layout with `min-height: 0` on `.completion-list` so the shortcut footer stays inside the panel card.
  - [x] **Task 94.3 — Binary Button Comparison Normalization (`4903675`):** Normalized equivalent binary button comparisons (`> 0`, `>= 1`, `< 1`, `<= 0`, and reversed forms) to canonical `button(P) == 1` / `button(P) == 0` across `js/text-lexer.js`, `js/text-programming.js`, `js/text-xml-compiler.js`, `js/bytecode-compiler.js`, and `python/knexflow_library/parser.py` while keeping strict `compiler_expressions.py` / `compiler_flow.py` checks intact.
- [x] **Milestone 95 — LCD Studio Marquee Overlay Fix & Floating Movable Shapes (`js/image-editor.js`, `js/lcd-studio-ui.js`, `index.html`, `tests/image-editor.test.js`, `tests/lcd-studio-ui.test.js`):**
  - [x] **Task 95.1 — Fix Marquee & Floating Box Overlay Rendering (`86b929c`):** Fixed `scheduleRender` / `renderCanvas` / `renderFloatingOverlay` in `js/lcd-studio-ui.js` so overlays render on `onCanvasUpdated` (suppressing only on unplaced text hover preview), with translucent fill tints and corner handles for Selection (`#38bdf8`), Floating Shape (`#a78bfa`), and Floating Text (`#fbbf24`).
  - [x] **Task 95.2 — Floating Movable Shapes (`86b929c`):** Added `floatingShape` lifecycle (`line`, `rect`, `rect_fill`, `circle`, `circle_fill` with drag-move, Arrow-key nudging, `Center`/`Apply`/`Cancel` via `#lcdShapeOptionsBar`, and click-outside commit) plus unit and UI overlay regression tests.
  - [x] **Task 95.3 — Lossless LCD PNG Frame Export & Auto-Polarity Re-Import (`20df47a`):** Suppressed floating overlays during `#lcdDownloadPngBtn` export, added `4×` interior cell sampling (`(x*4+1, y*4+1)`) on `512×256` imports in `js/lcd-studio-ui.js`, and added `method === 'auto'` in `KnexImageEditor.loadFromImageData()` (`js/image-editor.js`) for bit-exact Emerald/Amber/Mono theme round-tripping, bimodal auto-polarity sprite thresholding, and Floyd-Steinberg photo fallback.
- [x] **Milestone 96 — Kit Component Tutorials, Conditional Hardware Power Banner & Upstream Attribution (`js/programming.js`, `js/app.js`, `js/telemetry-ui.js`, `index.html`, `THIRD_PARTY_NOTICES.md`, `README.md`, `cad-viewer/`, `docs/`):**
  - [x] **Task 96.1 — 6 Kit Component KinexBasic Tutorials (`94b3441`):** Added `button-basics`, `ultrasonic-basics`, `color-light-basics`, `motors-basics`, `leds-lcd-basics`, and `sound-basics` (`11` total 1-click runnable examples) to `BUILTIN_KBAS_EXAMPLES`, Library dropdown, and Language Reference drawer, verified with `tests/webpage-integration.test.js` (`0` lint errors, XML & bytecode compilation).
  - [x] **Task 96.2 — Smart Conditional Motor Power Warning Banner (`20e81e1`):** Hid `#powerWarningBanner` by default on load, added a 1-line 9V/6×AA reminder inside `#settingsTray`, and wired `KnexTelemetryUi` + `app.js` to show the banner only when a live connected brick reports `< 6.5V` motor rail voltage (with disconnect-scoped dismissal).
  - [x] **Task 96.3 — `Ed-GPT/knex-studio` Attribution & `THIRD_PARTY_NOTICES.md` (`b101eee`, `1eeae27`):** Added [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md), updated [`README.md`](README.md), [`cad-viewer/README.md`](cad-viewer/README.md), [`docs/KNEX_STUDIO_CAD_INTEGRATION.md`](docs/KNEX_STUDIO_CAD_INTEGRATION.md), and [`cad-viewer/index.html`](cad-viewer/index.html) footer credits, and resolved [`Ed-GPT/knex-studio#3`](https://github.com/Ed-GPT/knex-studio/issues/3) with upstream **MIT License** (`cad-viewer/vendor/knex-studio/LICENSE`).
  - [x] **Task 96.4 — Public Repo Hygiene: Private Vulnerability Reporting & Color Token Neutralization (`1eeae27`, `4a3946f`):** Enabled GitHub Private Vulnerability Reporting (`private-vulnerability-reporting: enabled=true`) and removed personal Gmail from `SECURITY.md` and `CODE_OF_CONDUCT.md`; neutralized internal CSS custom properties (`--house-red-*`..`--house-yellow-*`) and Android `colors.xml` resources (`house_red_*`..`house_yellow_*`) across `css/custom.css`, `cad-viewer/styles.css`, `esp32-edge/styles.css`, `android/app/src/main/res/values/colors.xml`, and matching theme/Android tests.
- [x] **Milestone 97 — Frontend & Compiler Sanitization Hardening (`PR #9`, `81d38fd`, CodeQL Alerts `#6–#18`):**
  - [x] **Task 97.1 — Eliminate DOM XSS & URL Scheme Injection (`cad-viewer/src/viewer.js`, `esp32-edge/src/mjpeg-stream-parser.js`, `esp32-edge/src/workbench.js`):** Replaced `el.hud.innerHTML` interpolation with `renderHudSummary()` (`textContent` / `createTextNode`), added `sanitizeMjpegUrl()` enforcing `http:`/`https:` before assigning `els.mjpegImg.src`, and added regression tests in `cad-viewer/tests/theme-parity.test.js` and `esp32-edge/tests/mjpeg-stream-parser.test.js`.
  - [x] **Task 97.2 — Backslash Escaping & Multi-Pass XML Comment Stripping (`js/text-xml-compiler.js`, `js/bytecode-ir.js`):** Added `escapeQuotedText()` for `knex_display_text`, `knex_play_melody`, and `knex_voice_say`, replaced single-pass `<!--...-->` stripping in `parseXmlTree()` with a fixed-point loop rejecting unclosed/stray markers, and added regression tests in `tests/text-programming.test.js` and `tests/bytecode-compiler.test.js`.
- [x] **Milestone 98 — Python Studio Server & CI Workflow Permissions Hardening (`PR #10`, `d57f2df`, CodeQL Alerts `#1–#4`):**
  - [x] **Task 98.1 — Harden `studio.py` CORS Origin Reflection & Static Root Check (`python/knexflow_library/studio.py`, `tests/python/test_studio.py`):** Added `_canonical_local_origin()` rejecting CR/LF/control chars/userinfo/paths/queries/fragments while canonically reconstructing loopback `Origin` headers, removed raw `self.path` joining in `do_GET()` `/index.html` fallback, and added regression tests.
  - [x] **Task 98.2 — Enforce Least-Privilege `GITHUB_TOKEN` Permissions in CI (`.github/workflows/ci.yml`):** Added explicit `permissions: { contents: read }` at workflow level and on both `test` and `tauri-check` jobs.
- [x] **Milestone 99 — Third-Party Alert Triage, Asset Sync & CodeQL Verification Gate (`PR #11`, `c324f3d`, CodeQL Alert `#5` + Final Sign-Off):**
  - [x] **Task 99.1 — Triage Vendored Three.js & Sync Mirrored Web Assets:** Dismissed CodeQL alert `#5` (`cad-viewer/vendor/knex-studio/vendor/three.core.js:1833`, `js/insecure-randomness`) via `gh api` as `won't fix` (non-cryptographic third-party UUID generator in MIT-licensed Three.js); synced Python/Android web mirrors (`tools/sync_web_assets.py`) and rebuilt ESP32 LittleFS bundle (`tools/build_esp32_web_fs.py`).
  - [x] **Task 99.2 — Unified Test Gate, CodeQL Zero Verification & Archive:** Verified `python tools/sync_web_assets.py --check` (`PASS`), `test_esp32_web_fs.py` (`2/2`), `python tools/test_all.py` (**1,015 / 1,015 passing**: `489` root Node.js + `20` `cad-viewer/` + `506` Python), **79 / 79** (`esp32-edge/`), **1,094 distinct tests total**, and **`0` open CodeQL alerts** on `main` via `gh api`.
