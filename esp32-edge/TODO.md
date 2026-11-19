# ESP32-S3-N16R8 Edge Hardware Side Project — Roadmap & Investigation Tasks

> **Status:** Phase 1 Architecture & Workbench Complete (`esp32-edge/`); Phase 2 Investigation Broken into Executable Tasks
> **Target Hardware:** ESP32-S3-DevKitC-1 N16R8 (`qio_opi`) + `CAMERA_MODEL_ESP32S3_EYE` + `INMP441` + K'NEX Control Box (`2A3A:03E8`)

---

## 1. Completed Investigation Phase 1 (Architecture, Parity & Offline Workbench)

- [x] **K'NEX 64-Byte HID Report Parity (`src/knex-hid-packets.js`):** Byte-exact `'II'` motor, `'CB'` stop-program, and `'IJ'` TriLED beacon packet builders + `TX`/`TXN` bridge formatters verified against `js/protocol-knex.js`.
- [x] **S3-N16R8 / `CAMERA_MODEL_ESP32S3_EYE` Pinmap Validator (`src/pinmap-validator.js`, `firmware/include/edge_pinmap_s3_n16r8.h`):** Verified zero pin conflicts between user's 14-pin DVP camera (`GPIO4–18`), `GPIO48` NeoPixel, `GPIO38–40` SDMMC, `INMP441` (`GPIO41/42/2`), `GPIO19/20` USB-OTG Host, `GPIO43/44` UART0, and `GPIO33–37` OPI PSRAM.
- [x] **SRAM / OPI PSRAM / GDMA / Baud Budget Analyzer (`src/resource-budget.js`):** Quantified internal DRAM exhaustion when Wi-Fi + BLE + Camera + ESP-SR run simultaneously, and showed `921600` baud lifts `0x02..0x03` QVGA JPEG streaming from ~1.2 FPS to ~9.7 FPS.
- [x] **USB Binary Vision Frame Codec & Demuxer (`src/serial-frame-codec.js`, `firmware/include/edge_serial_frame.h`):** Implemented `0x02..0x03` + `0x10` (`b ^ 0x20`) codec and stateful `SerialStreamDemuxer` interleaving binary JPEG+JSON detection frames with ASCII `TX`/`RX` bridge lines.
- [x] **Native Edge Vision & ESP-SR Voice Safety Controllers (`src/edge-vision.js`, `src/voice-commands.js`, `firmware/include/`):** Implemented fast integer RGB565 color-blob tracking, 3-band line centroid detection, generic fiducial/bounding-box visual servoing, `stopAreaRatio` arrival halt, un-waked `"stop"` `'CB'`+`'II'` override, and deadman motion lease expiration.
- [x] **Standalone Offline Web Workbench (`index.html`, `styles.css`, `src/workbench.js`):** Interactive 3-panel simulator & live Web Serial / WebSocket / MJPEG bench with `DRY-RUN` default and Spacebar E-STOP.

---

## 2. Investigation Milestones & Model-Routed Task Breakdown (Milestones E1–E4)

> [!TIP]
> **Model Selection & Side-Project Workflow Guidance (Gemini Hydrogen vs. Gemini Carbon vs. Claude Opus 4.6 (Thinking)):**
> - **Gemini Hydrogen** (`Task E1.1`, `Task E1.2`, `Task E1.3`, `Task E2.1`, `Task E2.2`, `Task E2.3`, `Task E3.1`, `Task E3.3`, `Task E4.1` — **9 tasks**): Use for bounded 1–2 file tasks with well-defined inputs/outputs (ambient white-balance tare math, C++ header scanline parity, ASCII command parsers, `MultiNet6` command tables, noise confidence margins, metrics trackers, UI controls, and soak-log evaluators).
> - **Switch to Gemini Carbon** (`Task E1.4`, `Task E3.2`, `Task E3.4` — **3 tasks**): Switch when a task spans stateful binary stream chunking (`ReadableStream` multipart MJPEG boundary parsing), non-blocking LwIP TCP backpressure (`:82` MJPEG alongside `:81` 50 Hz WebSocket), or dual-core FreeRTOS task pinning & mutex lock-ordering.
> - **Switch to Claude Opus 4.6 (Thinking)** (`Task E2.4`, `Task E4.2` — **2 tasks**): Switch for deep ESP-IDF / `esp-sr` (`afe_config_t`, `srmodels` flash mmap, `MALLOC_CAP_INTERNAL | MALLOC_CAP_DMA` vs. OPI PSRAM cache-coherency) bring-up and final cross-firmware graduation architecture review before touching production `firmware/esp32_knex_bridge/`.
> - **Mandatory Side-Project Guardrails:**
>   1. Touch **only** files inside `esp32-edge/` (zero edits to tracked root repo files until `Task E4.2` graduation is explicitly approved).
>   2. On Windows PowerShell 5.1, never chain commands with `&&`; run each verification command separately.
>   3. Keep `esp32-edge/tests/*.test.js` pure Node.js (do not compile/spawn temp `.exe` binaries in unit tests, avoiding Windows Application Control `WinError 4551`).
>   4. Keep all motor dispatch paths **DISARMED (Dry-Run)** by default with un-waked `"stop"` / `'CB'` emergency-stop priority.

- [x] **Milestone E1 — DVP Camera Edge Vision Robustness, ASCII Control Protocol & `EspUsbHost` Coexistence (`esp32-edge/src/`, `esp32-edge/firmware/`, `esp32-edge/tests/`):**
  - [x] **Task E1.1 — Ambient Illumination Tare & Chromaticity-Normalized Color Blob (`esp32-edge/src/edge-vision.js`, `esp32-edge/tests/edge-vision.test.js`)** — *Suggested Model: **Gemini Hydrogen***
    - **Goal:** Add `calibrateAmbientWhiteBalance(rgba, width, height)` returning `{ gainR, gainG, gainB, meanLuma }` (clamped gains in `[0.6, 1.8]`) and accept an optional `ambientTare` parameter in `detectColorBlob(...)` so warm classroom lighting or shadows do not break RGB target tracking (touch only these 2 files).
    - **Implementation:**
      1. In `esp32-edge/src/edge-vision.js`: export `calibrateAmbientWhiteBalance(rgba, width, height)` computing channel averages over a 4×4 stride sample and gray-world gains `meanGray / meanChannel` clamped to `[0.6, 1.8]`.
      2. In `detectColorBlob(rgba, width, height, options)`: accept `ambientTare = null`; when provided, scale `r, g, b` by `gainR, gainG, gainB` (clamped `0..255`) before calling `matchesColor(...)`.
      3. In `esp32-edge/tests/edge-vision.test.js`: add a unit test rendering a dim/warm-tinted red target scene and verifying `detectColorBlob` recovers detection with `ambientTare`.
    - **Verify:** `node --test esp32-edge/tests/edge-vision.test.js`
  - [x] **Task E1.2 — C++ Header Parity for 3-Band Scanline Centroid & Differential Steering (`esp32-edge/firmware/include/edge_vision_core.h`)** — *Suggested Model: **Gemini Hydrogen***
    - **Goal:** Add header-only integer `LineCentroidResult`, `detect_rgb565_line_centroid(...)`, and `compute_line_drive(...)` to `edge_vision_core.h` matching `detectLineCentroid` in `src/edge-vision.js` (touch only `edge_vision_core.h`).
    - **Implementation:**
      1. Define `struct LineCentroidResult { bool detected = false; float offset_norm = 0.0f; float heading_delta = 0.0f; };`.
      2. Implement `detect_rgb565_line_centroid(const uint16_t *rgb565, uint16_t width, uint16_t height, bool dark_line = true, uint8_t luma_threshold = 90)` scanning the `far` (`0.55–0.65`, weight `0.25f`), `mid` (`0.70–0.80`, weight `0.35f`), and `near` (`0.85–0.95`, weight `0.40f`) horizontal bands with integer luma `(r * 77 + g * 150 + b * 29) >> 8`.
      3. Implement `compute_line_drive(const LineCentroidResult &line, const VisionDriveConfig &cfg, float kd_turn = 12.0f)` returning a `VisionDriveResult`.
    - **Verify:** `node --test esp32-edge/tests/edge-vision.test.js`
  - [x] **Task E1.3 — Host-to-Edge ASCII Control Command Parser (`esp32-edge/src/edge-bridge-protocol.js`, `esp32-edge/tests/serial-frame-codec.test.js`)** — *Suggested Model: **Gemini Hydrogen***
    - **Goal:** Implement a pure-JS parser and formatter for ASCII control commands multiplexed alongside `0x02..0x03` vision frames over UART0/WebSocket (touch only these 2 files).
    - **Implementation:**
      1. Create `esp32-edge/src/edge-bridge-protocol.js` exporting `parseEdgeAsciiCommand(line)` supporting `PING`, `STATUS`, `EDGE_ARM 0|1`, `EDGE_MODE OFF|BLOB|LINE|BBOX`, `EDGE_COLOR RED|GREEN|BLUE|YELLOW|ORANGE`, `TX <hex>`, and `TXN <hex>` (returning `{ valid: false, reason }` on malformed inputs), plus `formatEdgeStatusLine(telemetryObj)`.
      2. Add unit tests in `esp32-edge/tests/serial-frame-codec.test.js` verifying valid/invalid command parsing and `SerialStreamDemuxer` round-tripping of `STATUS` lines interleaved with binary JPEG frames.
    - **Verify:** `node --test esp32-edge/tests/serial-frame-codec.test.js`
  - [x] **Task E1.4 — Dual-Core FreeRTOS Task Pinning (`Core 0` `EspUsbHost` vs. `Core 1` Camera Vision) & Lock-Order Hardening (`esp32-edge/firmware/src/main.cpp`, `esp32-edge/firmware/include/edge_bridge_cmds.h`)** — *Suggested Model: **Switch to Gemini Carbon (RTOS Concurrency, Task Starvation & Mutex Hierarchy)***
    - **Model Note:** Requires careful FreeRTOS priority assignment, strict mutex acquisition ordering (`g_camera_mutex` -> `g_serial_mutex`), and watchdog-safe non-blocking `vTaskDelayUntil` pacing so Core 1 image scans never starve Core 0 `EspUsbHost` 50 Hz USB-OTG polling.
    - **Goal:** Replace single-threaded `loop()` polling with pinned `usb_bridge_task` (`Core 0`, priority 5) and `vision_worker_task` (`Core 1`, priority 3), handling `EDGE_ARM` / `EDGE_MODE` / `STATUS` commands and reporting `sram_free_kb` and `max_usb_tick_us`.
    - **Verify:** `pio run -d esp32-edge/firmware` (on workstation with PlatformIO) and `node --test esp32-edge/tests/pinmap-and-budget.test.js`

- [ ] **Milestone E2 — `INMP441` I2S / PDM Audio Capture & On-Board ESP-SR (`WakeNet9` + `MultiNet6`) Offline Voice Pipeline (`esp32-edge/src/`, `esp32-edge/firmware/`, `esp32-edge/tests/`):**
  - [x] **Task E2.1 — `MultiNet6` Phonetic Command Table Exporter & Active-Motor Acoustic Guard (`esp32-edge/src/voice-commands.js`, `esp32-edge/tests/voice-commands.test.js`)** — *Suggested Model: **Gemini Hydrogen***
    - **Goal:** Export deterministic `MULTINET6_COMMANDS_TABLE` + `formatMultiNetCommandsCsv()` for ESP-SR `mn_commands.csv` generation, and add `motorNoiseConfidenceBoost` (`+0.08` default when `motorsActive === true`) on non-`stop` commands while keeping un-waked `"stop"` at `stopMinConfidence = 0.45` (touch only these 2 files).
    - **Pitfall Warning:** Never raise the confidence floor on `"stop"`, `"halt"`, or `"emergency stop"` when motors are spinning—geartrain noise is highest precisely when an emergency stop is needed!
    - **Implementation:**
      1. In `esp32-edge/src/voice-commands.js`: export `formatMultiNetCommandsCsv()` emitting ordered `commandId,phrase` rows (`1..18`) from `VOICE_PHRASE_MAP`.
      2. Add `this.motorNoiseConfidenceBoost = Number(options.motorNoiseConfidenceBoost ?? 0.08)` to `VoiceCommandController`; when `this.activeMotionIntent !== null` (or `motorsActive: true` is passed to `onCommand`), require `conf >= Math.min(0.95, this.minConfidence + this.motorNoiseConfidenceBoost)` for non-`stop` intents.
      3. Add unit tests in `esp32-edge/tests/voice-commands.test.js` verifying CSV output (`18` commands) and confirming that spinning motors reject marginal `0.68` `"turn left"` noise while still accepting `0.50` un-waked `"stop"`.
    - **Verify:** `node --test esp32-edge/tests/voice-commands.test.js`
  - [x] **Task E2.2 — C++ `VoiceIntentController` Command-ID Mapper & Confidence Gate Parity (`esp32-edge/firmware/include/edge_voice_intent.h`)** — *Suggested Model: **Gemini Hydrogen***
    - **Goal:** Add `intent_from_multinet_id(int command_id)` (`1..18` matching `VOICE_PHRASE_MAP`) and `on_multinet_result(int command_id, float confidence, uint32_t now_ms)` with `min_confidence = 0.65f`, `stop_min_confidence = 0.45f`, and `motor_noise_boost = 0.08f` to `edge_voice_intent.h` (touch only `edge_voice_intent.h`).
    - **Verify:** `node --test esp32-edge/tests/voice-commands.test.js`
  - [x] **Task E2.3 — Workbench Geartrain-Noise Simulation Toggle & `mn_commands.csv` Download Button (`esp32-edge/index.html`, `esp32-edge/src/workbench.js`)** — *Suggested Model: **Gemini Hydrogen***
    - **Goal:** Add a `#motorNoiseToggle` checkbox ("Simulate Geartrain Acoustic Noise (+0.08 conf)") and `#exportMnCsvBtn` button ("Download `mn_commands.csv`") to Panel 2 (`#voicePanel`) in `index.html` and wire them in `src/workbench.js` (touch only these 2 files).
    - **Verify:** `node --test esp32-edge/tests/voice-commands.test.js`
  - [ ] **Task E2.4 — ESP-IDF `esp-sr` AFE + `WakeNet9` / `MultiNet6` + `INMP441` I2S/PDM DMA Bring-Up (`esp32-edge/firmware/platformio.ini`, `esp32-edge/firmware/include/edge_sr_audio.h`, `esp32-edge/firmware/src/main.cpp`)** — *Suggested Model: **Switch to Claude Opus 4.6 (Thinking) (ESP-IDF `esp-sr` Component, `srmodels` Flash Mmap & OPI PSRAM Cache Safety)***
    - **Model Note:** Espressif's `esp-sr` Audio Front-End (`esp_afe_sr_iface_t`, `esp_srmodel_init("srmodels")`) mixes internal DMA-capable SRAM ringbuffers (`MALLOC_CAP_INTERNAL | MALLOC_CAP_8BIT`) with 8 MB Octal PSRAM model weights and 32-bit -> 16-bit `INMP441` I2S slot shifting on `GPIO41/42/2`. Misconfiguring DMA caps or flash cache access under Arduino-ESP32 / ESP-IDF hybrid builds triggers Guru Meditation `Cache disabled but cached memory region accessed` faults—best handled by a deep-reasoning model.
    - **Goal:** Wire `#if EDGE_ENABLE_ESP_SR` 16 kHz mono capture + `WakeNet9` (`wn9_hiesp`) + `MultiNet6` (`mn6_en`) feeding `g_voice_ctrl.on_multinet_result(...)`, maintaining `>= 64 KB` free internal SRAM.
    - **Verify:** Flash `partitions_edge_16mb.csv` + `srmodels` onto `ESP32-S3-N16R8`; verify `< 80 ms` un-waked `"stop"` -> `'CB'` latency and `>= 64 KB` internal DRAM headroom.

- [ ] **Milestone E3 — Wi-Fi `:82` MJPEG Streamer, `:81` WebSocket Telemetry Coexistence & Frame Pacing (`esp32-edge/src/`, `esp32-edge/firmware/`, `esp32-edge/tests/`):**
  - [ ] **Task E3.1 — Rolling FPS, Throughput & P95 Frame-Jitter Telemetry Tracker (`esp32-edge/src/stream-metrics.js`, `esp32-edge/tests/stream-metrics.test.js`)** — *Suggested Model: **Gemini Hydrogen***
    - **Goal:** Create pure-JS `StreamMetricsTracker` tracking rolling frame timestamps, byte sizes, dropped-frame counts, and TX packet timestamps, returning `{ fps, kbps, p95FrameIntervalMs, droppedFrames, txRateHz }` (touch only these 2 new files).
    - **Verify:** `node --test esp32-edge/tests/stream-metrics.test.js`
  - [ ] **Task E3.2 — Stateful `multipart/x-mixed-replace` MJPEG Stream Parser (`esp32-edge/src/mjpeg-stream-parser.js`, `esp32-edge/tests/mjpeg-stream-parser.test.js`)** — *Suggested Model: **Switch to Gemini Carbon (Binary Stream Boundary & SOI/EOI Framing State Machine)***
    - **Model Note:** Arbitrary `ReadableStream` network chunk splits inside `--knexframe` headers, `Content-Length` digits, or `0xFF 0xD8 .. 0xFF 0xD9` JPEG payloads require zero-leak buffer management and resynchronization on corrupted Wi-Fi packets.
    - **Goal:** Implement `MjpegStreamParser` emitting `{ jpegBytes, contentLength, timestampMs }` from chunked byte streams with latest-frame drop support when downstream vision processing is busy.
    - **Verify:** `node --test esp32-edge/tests/mjpeg-stream-parser.test.js`
  - [ ] **Task E3.3 — Live FPS / KB/s / P95 Jitter Badges in Workbench Vision Panel (`esp32-edge/index.html`, `esp32-edge/src/workbench.js`)** — *Suggested Model: **Gemini Hydrogen***
    - **Goal:** Wire `StreamMetricsTracker` into `src/workbench.js` and display live `FPS`, `KB/s`, and `P95 ms` in `#visionFpsBadge` across synthetic, webcam, `:82/stream` MJPEG, and `0x02..0x03` USB serial sources (touch only these 2 files).
    - **Verify:** `node --test esp32-edge/tests/stream-metrics.test.js esp32-edge/tests/edge-vision.test.js`
  - [ ] **Task E3.4 — Non-Blocking `:82` MJPEG HTTP Task with Frame-Drop Backpressure Alongside `:81` WebSocket (`esp32-edge/firmware/include/edge_mjpeg_server.h`, `esp32-edge/firmware/src/main.cpp`)** — *Suggested Model: **Switch to Gemini Carbon (LwIP Socket Backpressure & `:81`/`:82` Coexistence)***
    - **Model Note:** Naive blocking TCP writes on `:82` stall LwIP buffers under congested Wi-Fi and spike `:81` 50 Hz K'NEX HID latency; requires socket send timeouts (`SO_SNDTIMEO`), `Access-Control-Allow-Origin: *` headers, and `CAMERA_GRAB_LATEST` frame dropping on a low-priority FreeRTOS task.
    - **Goal:** Isolate `:82/stream` into `edge_mjpeg_server.h` so slow HTTP viewers drop intermediate JPEG frames rather than delaying Core 0 `:81` WebSocket or `EspUsbHost` motor packets.
    - **Verify:** Benchmark `:82/stream` + 50 Hz `:81` WebSocket simultaneously; confirm `:81` P95 RTT `< 25 ms`.

- [ ] **Milestone E4 — Physical Soak Gate & Graduation Criteria for `firmware/esp32_knex_bridge/` (`esp32-edge/docs/`, `esp32-edge/src/`, `esp32-edge/tests/`):**
  - [ ] **Task E4.1 — Automated 10-Minute Soak Log Evaluator & Physical Bench Checklist (`esp32-edge/src/soak-evaluator.js`, `esp32-edge/tests/soak-evaluator.test.js`, `esp32-edge/docs/HARDWARE_SOAK_CHECKLIST.md`)** — *Suggested Model: **Gemini Hydrogen***
    - **Goal:** Implement `evaluateSoakSamples(samples, thresholds)` checking graduation gates (`minFreeInternalSramKb >= 64`, `usbHidDisconnects === 0`, `p95UsbLoopMs <= 5`, `maxStopLatencyMs <= 100`) and document the physical bench wiring/jumper checklist (`5V VBUS` USB-OTG bridge, `GPIO45` low, `921600` baud) (touch only files inside `esp32-edge/`).
    - **Verify:** `node --test esp32-edge/tests/soak-evaluator.test.js`
  - [ ] **Task E4.2 — Graduation RFC & Feature-Flagged Integration Plan for `firmware/esp32_knex_bridge/` (`esp32-edge/docs/GRADUATION_RFC.md`)** — *Suggested Model: **Switch to Claude Opus 4.6 (Thinking) (Production Partition Table, BLE/Wi-Fi DRAM & Web Studio Integration Architecture)***
    - **Model Note:** Merging camera (`:82` MJPEG + vision) or `ESP-SR` (`4 MB srmodels` partition) into the production `firmware/esp32_knex_bridge/` affects the 16 MB `partitions.csv` layout (shared with the 76-asset gzipped LittleFS Web Studio), Bluedroid BLE GATT NUS internal SRAM coexistence, and `js/esp32-client.js` / `tools/sync_web_assets.py` parity.
    - **Goal:** After physical soak passes `Task E4.1`, produce `GRADUATION_RFC.md` specifying compile-time default-off flags (`-DKNEX_ENABLE_EDGE_CAMERA=0`, `-DKNEX_ENABLE_EDGE_SR=0`), dual partition layouts, and Live Hardware Dock FPV integration steps—promoting code outside `esp32-edge/` **only** after explicit user sign-off.
    - **Verify:** `python tools/sync_web_assets.py --check`, `python tools/build_esp32_web_fs.py --check`, and `python tools/test_all.py`
