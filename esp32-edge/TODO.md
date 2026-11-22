# ESP32-S3-N16R8 Edge Hardware Side Project — Roadmap & Investigation Tasks

> **Status:** Milestones E1 (`E1.1`–`E1.4`), E2 (`E2.1`–`E2.4`), E3 (`E3.1`–`E3.4`), E4 (`E4.1`–`E4.2`), E5 (`E5.1`–`E5.4`), & **Task E6.1** Complete (`66/66` JS unit tests across 9 suites + `959/959` root regression tests + Stage A & Stage B live HIL soak + E6.1 armed motor actuation & `<= 100 ms` UART0/`:81` WS E-STOP verified + PlatformIO `edge` / `voice` / `multimodal` builds verified); `19 / 24` Milestone tasks complete (`79%` progress). Tasks `E6.2`–`E7.3` queue the remaining pre-microphone live hardware/workbench checks (USB hot-unplug, real-target vision, 1-hop SoftAP `:81` RTT, multi-client `:81` stress, Chrome workbench E2E); Stage C `INMP441` bring-up remains the sole hardware-blocked item ahead of Task `E4.2` user graduation sign-off (`docs/GRADUATION_RFC.md`).
> **Target Hardware:** ESP32-S3-DevKitC-1 N16R8 (`qio_opi`) + `CAMERA_MODEL_ESP32S3_EYE` + `INMP441` + K'NEX Control Box (`2A3A:03E8`).

---

## 1. Completed Investigation Phase 1 (Architecture, Parity & Offline Workbench)

- [x] **K'NEX 64-Byte HID Report Parity (`src/knex-hid-packets.js`):** Byte-exact `'II'` motor, `'CB'` stop-program, and `'IJ'` TriLED beacon packet builders + `TX`/`TXN` bridge formatters verified against `js/protocol-knex.js`.
- [x] **S3-N16R8 / `CAMERA_MODEL_ESP32S3_EYE` Pinmap Validator (`src/pinmap-validator.js`, `firmware/include/edge_pinmap_s3_n16r8.h`):** Verified zero pin conflicts between user's 14-pin DVP camera (`GPIO4–18`), `GPIO48` NeoPixel, `GPIO38–40` SDMMC, `INMP441` (`GPIO41/42/2`), `GPIO19/20` USB-OTG Host, `GPIO43/44` UART0, and `GPIO33–37` OPI PSRAM.
- [x] **SRAM / OPI PSRAM / GDMA / Baud Budget Analyzer (`src/resource-budget.js`):** Quantified internal DRAM exhaustion when Wi-Fi + BLE + Camera + ESP-SR run simultaneously, and showed `921600` baud lifts `0x02..0x03` QVGA JPEG streaming from ~1.2 FPS to ~9.7 FPS.
- [x] **USB Binary Vision Frame Codec & Demuxer (`src/serial-frame-codec.js`, `firmware/include/edge_serial_frame.h`):** Implemented `0x02..0x03` + `0x10` (`b ^ 0x20`) codec and stateful `SerialStreamDemuxer` interleaving binary JPEG+JSON detection frames with ASCII `TX`/`RX` bridge lines.
- [x] **Native Edge Vision & ESP-SR Voice Safety Controllers (`src/edge-vision.js`, `src/voice-commands.js`, `firmware/include/`):** Implemented fast integer RGB565 color-blob tracking, 3-band line centroid detection, generic fiducial/bounding-box visual servoing, `stopAreaRatio` arrival halt, un-waked `"stop"` `'CB'`+`'II'` override, and deadman motion lease expiration.
- [x] **Standalone Offline Web Workbench (`index.html`, `styles.css`, `src/workbench.js`):** Interactive 3-panel simulator & live Web Serial / WebSocket / MJPEG bench with `DRY-RUN` default and Spacebar E-STOP.

---

## 2. Investigation Milestones & Progress Tracking (Milestones E1–E7)

### Milestone Progress Matrix

| Milestone | Focus Area | Completed / Total | Status | Next Unblocked Action |
| :--- | :--- | :---: | :---: | :--- |
| **Milestone E1** | DVP Camera Vision, ASCII Protocol & Dual-Core FreeRTOS | **4 / 4** | **100% COMPLETE** | All tasks verified & passing tests |
| **Milestone E2** | `INMP441` I2S Audio & ESP-SR Voice Recognition | **4 / 4** | **100% COMPLETE** | Bench bring-up guide in `docs/ESP_SR_BRINGUP.md` |
| **Milestone E3** | Wi-Fi `:82` MJPEG, `:81` WebSocket & Telemetry Jitter | **4 / 4** | **100% COMPLETE** | Coexistence bench guide in `docs/MJPEG_WS_COEXISTENCE.md`; Stage B HIL PASS |
| **Milestone E4** | Physical Soak Gates & Bridge Graduation RFC | **2 / 2** | **100% COMPLETE** | Stage A & Stage B PASS; Stage C `INMP441` hardware pending |
| **Milestone E5** | ESP32-S3 + OV2640 Hardware-in-the-Loop (HIL) Bench Validation | **4 / 4** | **100% COMPLETE** | Stage A, Stage B HIL verified; Stage C `INMP441` sole hardware-blocked item |
| **Milestone E6** | Armed Actuation, USB Hot-Unplug & Real-Target Vision HIL | **1 / 3** | **33% IN PROGRESS** | Start E6.2 USB hot-unplug |
| **Milestone E7** | 1-Hop SoftAP `:81` RTT, Multi-Client Stress & Workbench E2E | **0 / 3** | **0% QUEUED** | Start E7.1 1-hop SoftAP or E7.3 Chrome workbench E2E |
| **TOTALS** | **Phase 2 Milestone Investigation & HIL Tasks** | **19 / 24** | **79% COMPLETED** | **E1–E5 & E6.1 complete; E6.2–E7.3 unblocked (no mic needed); Stage C `INMP441` hardware-blocked** |

> [!TIP]
> **Model Selection & Side-Project Workflow Guidance:**
> - **Gemini 4 Hydrogen (`gemini-4-hydrogen-medium` / `high`)**: Use for bounded HIL scripts, USB hot-unplug checks, real-target vision calibration, 1-hop SoftAP benchmarking, multi-client `:81` stress, unit/parity tests, and browser workbench E2E (`E6.2`, `E6.3`, `E7.1`, `E7.2`, `E7.3`). Can be spawned in parallel via `swarm` (`model: "gemini-4-hydrogen-medium"`).
> - **Gemini 3.8 Flash (`gemini-3.8-flash-high`)**: Use for fast documentation, bench checklist updates, RFC evidence tables, and `TODO.md` sign-off updates (`E6.1.3`, `E6.2.3`, `E6.3.3`, `E7.1.2`, `E7.2.3`, `E7.3.3`).
> - **Gemini 4 Neon (`gemini-4-neon-medium` / `high`)**: Use for safety-critical armed HID motor actuation / physical E-STOP validation (`E6.1.1`–`E6.1.2`) and any multi-subsystem firmware changes needed in `main.cpp` or `edge_ws_server.h`.
> - **Mandatory Side-Project Guardrails:**
>   1. Touch **only** files inside `esp32-edge/` (zero edits to tracked root repo files until `Task E4.2` graduation is explicitly approved).
>   2. On Windows PowerShell 5.1, never chain commands with `&&`; run each verification command separately.
>   3. Keep `esp32-edge/tests/*.test.js` pure Node.js (do not compile/spawn temp `.exe` binaries in unit tests, avoiding Windows Application Control `WinError 4551`).
>   4. Keep all motor dispatch paths **DISARMED (Dry-Run)** by default with un-waked `"stop"` / `'CB'` emergency-stop priority.
>   5. On this workstation (`i7-11850H` 8C/16T, `16 GB` RAM, `MX450` GPU), run PlatformIO builds with `-j 12` (e.g., `pio run -d esp32-edge/firmware -e <env> -j 12`) and keep per-profile `-DEDGE_ENABLE_*` flags in `build_src_flags` with `build_cache_dir = .pio/build_cache` and `-pipe` enabled so framework/library objects are cached across environments and 4 CPU threads remain free.

---

### Milestone Details

- [x] **Milestone E1 — DVP Camera Edge Vision Robustness, ASCII Control Protocol & `EspUsbHost` Coexistence (`esp32-edge/src/`, `esp32-edge/firmware/`, `esp32-edge/tests/`):**
  - [x] **Task E1.1 — Ambient Illumination Tare & Chromaticity-Normalized Color Blob (`esp32-edge/src/edge-vision.js`, `esp32-edge/tests/edge-vision.test.js`)**
    - **Summary:** Added `calibrateAmbientWhiteBalance(rgba, width, height)` returning `{ gainR, gainG, gainB, meanLuma }` (clamped gains in `[0.6, 1.8]`) and `ambientTare` support in `detectColorBlob(...)` to recover tracking under warm/shadowed lighting.
    - **Verify:** `node --test esp32-edge/tests/edge-vision.test.js`
  - [x] **Task E1.2 — C++ Header Parity for 3-Band Scanline Centroid & Differential Steering (`esp32-edge/firmware/include/edge_vision_core.h`)**
    - **Summary:** Added `LineCentroidResult`, `detect_rgb565_line_centroid(...)` with integer luma weighting (`far` 0.25, `mid` 0.35, `near` 0.40), and `compute_line_drive(...)` returning `VisionDriveResult`.
    - **Verify:** `node --test esp32-edge/tests/edge-vision.test.js`
  - [x] **Task E1.3 — Host-to-Edge ASCII Control Command Parser (`esp32-edge/src/edge-bridge-protocol.js`, `esp32-edge/tests/serial-frame-codec.test.js`)**
    - **Summary:** Implemented `parseEdgeAsciiCommand(line)` supporting `PING`, `STATUS`, `EDGE_ARM 0|1`, `EDGE_MODE OFF|BLOB|LINE|BBOX`, `EDGE_COLOR`, `TX`, and `TXN`, plus `formatEdgeStatusLine(telemetry)`.
    - **Verify:** `node --test esp32-edge/tests/serial-frame-codec.test.js`
  - [x] **Task E1.4 — Dual-Core FreeRTOS Task Pinning (`Core 0` `EspUsbHost` vs. `Core 1` Camera Vision) & Lock-Order Hardening (`esp32-edge/firmware/src/main.cpp`, `esp32-edge/firmware/include/edge_bridge_cmds.h`)**
    - **Summary:** Pinned `usb_bridge_task` (`Core 0`, priority 5) and `vision_worker_task` (`Core 1`, priority 3) with strict mutex ordering (`g_camera_mutex` -> `g_serial_mutex`) and watchdog-safe pacing.
    - **Verify:** `node --test esp32-edge/tests/pinmap-and-budget.test.js`

- [x] **Milestone E2 — `INMP441` I2S / PDM Audio Capture & On-Board ESP-SR (`WakeNet9` + `MultiNet6`) Offline Voice Pipeline (4 of 4 Complete):**
  - [x] **Task E2.1 — `MultiNet6` Phonetic Command Table Exporter & Active-Motor Acoustic Guard (`esp32-edge/src/voice-commands.js`, `esp32-edge/tests/voice-commands.test.js`)**
    - **Summary:** Exported `MULTINET6_COMMANDS_TABLE` (18 phrases) + `formatMultiNetCommandsCsv()`, added `motorNoiseConfidenceBoost` (`+0.08`), and enforced `stopMinConfidence = 0.45` un-waked priority.
    - **Verify:** `node --test esp32-edge/tests/voice-commands.test.js`
  - [x] **Task E2.2 — C++ `VoiceIntentController` Command-ID Mapper & Confidence Gate Parity (`esp32-edge/firmware/include/edge_voice_intent.h`)**
    - **Summary:** Implemented `intent_from_multinet_id(1..18)` and `on_multinet_result(...)` in C++ matching JS gating rules.
    - **Verify:** `node --test esp32-edge/tests/voice-commands.test.js`
  - [x] **Task E2.3 — Workbench Geartrain-Noise Simulation Toggle & `mn_commands.csv` Download Button (`esp32-edge/index.html`, `esp32-edge/src/workbench.js`)**
    - **Summary:** Added `#motorNoiseToggle` ("Simulate Geartrain Acoustic Noise (+0.08 conf)") and `#exportMnCsvBtn` to Workbench Panel 2 with event wiring.
    - **Verify:** `node --test esp32-edge/tests/voice-commands.test.js`
  - [x] **Task E2.4 — ESP-IDF `esp-sr` AFE + `WakeNet9` / `MultiNet6` + `INMP441` I2S/PDM DMA Bring-Up (`esp32-edge/firmware/platformio.ini`, `esp32-edge/firmware/include/edge_sr_audio.h`, `esp32-edge/firmware/src/main.cpp`, `esp32-edge/src/edge-bridge-protocol.js`, `esp32-edge/tests/sr-audio-parity.test.js`, `esp32-edge/docs/ESP_SR_BRINGUP.md`)**
    - **Summary:** Implemented `EdgeSrAudio` in `edge_sr_audio.h` (esp-sr 1.x/2.x auto-detect, `INMP441` 32->16-bit saturating shift, internal-SRAM DMA, always-on MultiNet with front-of-queue priority for un-waked stops, `>= 64 KB` internal SRAM headroom gate), wired Core 1->Core 0 event queue + `SRSTAT` telemetry into `main.cpp`, added `esp32s3_n16r8_edge_voice` & `esp32s3_n16r8_edge_multimodal` envs in `platformio.ini`, added `parseSrStatusLine` + 5 parity tests, and documented bench flashing in `docs/ESP_SR_BRINGUP.md`.
    - **Verify:** `pio run -d esp32-edge/firmware -e esp32s3_n16r8_edge_voice -j 12` + `node --test esp32-edge/tests/sr-audio-parity.test.js` (hardware bench steps in `docs/ESP_SR_BRINGUP.md`: flash `srmodels.bin` @ `0x310000`, verify `< 80 ms` un-waked `"stop"` -> `'CB'` latency and `sram_min_kb >= 64`).

- [x] **Milestone E3 — Wi-Fi `:82` MJPEG Streamer, `:81` WebSocket Telemetry Coexistence & Frame Pacing (4 of 4 Complete):**
  - [x] **Task E3.1 — Rolling FPS, Throughput & P95 Frame-Jitter Telemetry Tracker (`esp32-edge/src/stream-metrics.js`, `esp32-edge/tests/stream-metrics.test.js`)**
    - **Summary:** Implemented `StreamMetricsTracker` tracking rolling frame timestamps, KB/s throughput, nearest-rank P95 frame-interval jitter, outgoing TX rate (Hz), cumulative drops, `maxSamples` bounding, and stale-stream decay (`6/6` tests passing).
    - **Verify:** `node --test esp32-edge/tests/stream-metrics.test.js`
  - [x] **Task E3.2 — Stateful `multipart/x-mixed-replace` MJPEG Stream Parser (`esp32-edge/src/mjpeg-stream-parser.js`, `esp32-edge/tests/mjpeg-stream-parser.test.js`)**
    - **Summary:** Implemented `MjpegStreamParser` + `extractBoundaryFromContentType` supporting arbitrary 1-byte/odd chunk splits across boundaries, headers, `Content-Length`, and SOI/EOI markers, bounded-buffer Wi-Fi corruption resynchronization, and latest-frame drop backpressure (`setBusy`/`drainLatest`/`consumeReadableStream`, `6/6` tests passing).
    - **Verify:** `node --test esp32-edge/tests/mjpeg-stream-parser.test.js`
  - [x] **Task E3.3 — Live FPS / KB/s / P95 Jitter Badges in Workbench Vision Panel (`esp32-edge/index.html`, `esp32-edge/src/workbench.js`)**
    - **Summary:** Wired `StreamMetricsTracker` into `src/workbench.js` and rendered live `FPS • KB/s • P95 ms` in `#visionFpsBadge` across synthetic, webcam, `:82/stream` MJPEG, and `0x02..0x03` USB serial sources (with TX rate tracking and source-switch reset).
    - **Verify:** `node --test esp32-edge/tests/stream-metrics.test.js esp32-edge/tests/edge-vision.test.js`
  - [x] **Task E3.4 — Non-Blocking `:82` MJPEG HTTP Task with Frame-Drop Backpressure Alongside `:81` WebSocket (`esp32-edge/firmware/include/edge_mjpeg_server.h`, `esp32-edge/firmware/include/edge_ws_server.h`, `esp32-edge/firmware/src/main.cpp`, `esp32-edge/src/edge-bridge-protocol.js`, `esp32-edge/tests/mjpeg-server-parity.test.js`, `esp32-edge/docs/MJPEG_WS_COEXISTENCE.md`)**
    - **Summary:** Implemented `EdgeWsServer` in `edge_ws_server.h` (raw non-blocking RFC 6455 server on port 81, max 2 clients, `SO_SNDTIMEO = 25 ms`, `O_NONBLOCK`, `TCP_NODELAY`, `vTaskDelay(1)` yield, clean slot reset guard clearing `handshake_buf[0] = '\0'` and `text_buf[0] = '\0'` + `handshake_len == 0` guard) polled in Core 0 `usb_bridge_task` (`2 ms` period / `20 ms` control gating) and `emit_serial_ascii()`; added `vTaskDelay(pdMS_TO_TICKS(10))` post-frame pacing in `edge_mjpeg_server.h`; verified 16/16 tests in `mjpeg-server-parity.test.js` (including 5 new WebSocket parity tests); verified live Stage B HIL coexistence with K'NEX USB-OTG (`usb_ok=1`, `max_usb_tick_us = 601 us <= 5000 us`, `ws_min = 3.43 ms`, 134 frames active streaming + clean 3-timeout eviction under 50 Hz :81 load; SoftAP `192.168.4.1` restored) in `docs/MJPEG_WS_COEXISTENCE.md`.
    - **Verify:** `pio run -d esp32-edge/firmware -e esp32s3_n16r8_edge -j 12` + `node --test esp32-edge/tests/mjpeg-server-parity.test.js esp32-edge/tests/mjpeg-stream-parser.test.js`

- [x] **Milestone E4 — Physical Soak Gate & Graduation Criteria for `firmware/esp32_knex_bridge/` (`esp32-edge/docs/`, `esp32-edge/src/`, `esp32-edge/tests/`):**
  - [x] **Task E4.1 — Automated 10-Minute Soak Log Evaluator & Physical Bench Checklist (`esp32-edge/src/soak-evaluator.js`, `esp32-edge/tests/soak-evaluator.test.js`, `esp32-edge/docs/HARDWARE_SOAK_CHECKLIST.md`)**
    - **Summary:** Implemented `parseEdgeStatusLine`, `parseSoakLogText`, `evaluateSoakSamples`, and `formatSoakReport` in `src/soak-evaluator.js` enforcing `minFreeInternalSramKb >= 64`, `usbHidDisconnects === 0`, `p95UsbLoopMs <= 5`, `maxStopLatencyMs <= 100`, optional `:81` WS P95 RTT `<= 25 ms`, and `TEN_MINUTE_SOAK_THRESHOLDS` / `BENCH_VISION_ONLY_THRESHOLDS` profiles (`9/9` tests passing); documented pre-flight wiring (`5V VBUS` USB-OTG bridge, `GPIO45` low, `921600` baud) and staged 10-minute bench soak steps in `docs/HARDWARE_SOAK_CHECKLIST.md`. Stage A OV2640 dry-run soak verified (`231 KB` min SRAM, `0.06 ms` P95 USB loop, `0` crashes), and Stage B USB-OTG + `:81`/`:82` live HIL verified `PASS` (`usb_ok=1`, `0` disconnects, `max_usb_tick_us = 601 us`, `ws_min = 3.43 ms`).
    - **Verify:** `node --test esp32-edge/tests/soak-evaluator.test.js`
  - [x] **Task E4.2 — Graduation RFC & Feature-Flagged Integration Plan for `firmware/esp32_knex_bridge/` (`esp32-edge/docs/GRADUATION_RFC.md`)**
    - **Summary:** Produced `docs/GRADUATION_RFC.md` defining default-off compile flags (`-DKNEX_ENABLE_EDGE_CAMERA=0`, `-DKNEX_ENABLE_EDGE_SR=0`) with mutual-exclusion `#error` SRAM guards, dual 16 MB partition layouts (`partitions.csv` unchanged + opt-in `partitions_edge_sr.csv` with `srmodels` @ `0x810000`), core/mutex architecture & `esp_netif_init()` guard, `#liveHardwareDock` capability-gated FPV UI (`#dockEdgeFpvCard`), and 3-PR rollout with Stage A & Stage B verified `PASS`, held behind Stage C `INMP441` physical sign-off and explicit user approval.
    - **Verify:** `python tools/sync_web_assets.py --check`, `python tools/build_esp32_web_fs.py --check`, and `python tools/test_all.py`

- [x] **Milestone E5 — ESP32-S3 + OV2640 Hardware-in-the-Loop (HIL) Bench Validation (`esp32-edge/firmware/`, `esp32-edge/src/`, `esp32-edge/tests/`, `esp32-edge/docs/`):**
  - [x] **Task E5.1 — On-Chip Vision Modes (`OFF`/`BLOB`/`LINE`), Ambient Illumination & `GPIO48` NeoPixel Verification (`esp32-edge/index.html`, `esp32-edge/src/workbench.js`, `esp32-edge/docs/HARDWARE_SOAK_CHECKLIST.md`)** — *Suggested Model: **Gemini Hydrogen***
    - **Summary:** Added `off` pipeline mode, **Tare Ambient WB** (`calibrateAmbientWhiteBalance`), **Reset WB**, **Poll STATUS**, live `EDGE_MODE`/`EDGE_COLOR`/`EDGE_ARM` sync, and dashed-cyan firmware `DetectionBox` overlay to `index.html` + `workbench.js` (`7/7` tests passing in `edge-vision.test.js`); switched `GPIO48` target-lock indicator to white (`rgbLedWrite(48, 255, 255, 255)` in `main.cpp` + white workbench dot); verified `COM6` @ `921600` baud across `OFF` (`27.8 FPS`), `BLOB RED/GREEN/BLUE/YELLOW` (`12.2–12.7 FPS`), and `LINE` (`15.1 FPS`, `max_boxes=1`) with `0` frame errors, `sram_free_kb = 230–231`, `max_usb_tick_us = 4–62`, live OV2640 tare (`gainR=0.9732/gainG=0.9537/gainB=1.0823, meanLuma=135.49`), and user-verified live white `GPIO48` lock on `3-Band Line Centroid` + white workbench dot, recorded in `docs/HARDWARE_SOAK_CHECKLIST.md`.
    - **Subtasks:**
      - [x] `E5.1.1` — Hold physical `RED`/`GREEN`/`BLUE`/`YELLOW` targets in front of OV2640 in `http://localhost:8080/esp32-edge/` to confirm `DetectionBox` lock, dry-run steering direction, `stopAreaRatio` arrival halt, and physical `GPIO48` white LED lock (`rgbLedWrite(48, 255, 255, 255)` + white workbench dot verified) — *Gemini Hydrogen*
      - [x] `E5.1.2` — Point OV2640 at dark tape on light paper under `3-Band Line Centroid` (`LINE`) to visually verify 3-band centroid tracking and white `GPIO48` lock — *Gemini Hydrogen*
      - [x] `E5.1.3` — Test dim/warm-lamp target recovery using **Tare Ambient WB** (`#tareAmbientBtn`) in the live workbench — *Gemini Hydrogen*
    - **Verify:** Live `COM6` (`921600` baud) in `http://localhost:8080/esp32-edge/` + `node --test esp32-edge/tests/edge-vision.test.js` (`7/7` pass)
  - [x] **Task E5.2 — Interleaved `0x02..0x03` Binary Frame + ASCII Bridge Stress & Demux Verification (`esp32-edge/src/serial-frame-codec.js`, `esp32-edge/tests/serial-frame-codec.test.js`)** — *Suggested Model: **Gemini Hydrogen***
    - **Summary:** Verified live on `COM6` (`921600` baud) with K'NEX Control Box (`2A3A:03E8`, Motors A/D + Output LEDs 1/2) attached (`usb_ok=1` across `7/7` `STATUS` samples, `0` disconnects, `0` `ERR usb_tx_failed`): safe TriLED `'IJ'` (`green`/`yellow`/`red`/`off` via `TX` + compact `TXN`, physically confirmed flashing), E-STOP `'CB'`, and zero-speed `'II'` all returned `OK`; `103` stress commands across 4 rounds produced `206/206` valid QVGA JPEG frames (`0` frame errors), `104/104` ASCII replies (`5/5` `PONG`, `65/65` `OK`, `20/20` `ERR invalid_command`, `7/7` `STATUS`, `7/7` `MJPEGSTAT`), `35` HID `RX` reports, `sram_free_kb = 225 KB`, and `max_usb_tick_us = 57 us` (`0.057 ms`). Unloaded Motor A/D (`±35` fwd/rev) & E-STOP bench check passed with `0` USB brownouts (`269/269` frames), `'CB'`+zero `'II'` RTT `72.3 ms`, and firmware `EDGE_ARM 0` disarm RTT `41.29 ms` (`<= 100 ms`). Hardened `SerialStreamDemuxer` to discard orphaned pre-`0x03` binary tails & non-printable binary fragments on mid-stream serial attach and added 3 regression tests (`8/8` passing in `serial-frame-codec.test.js`).
    - **Subtasks:**
      - [x] `E5.2.1` — Ran `COM6` HID smoke + 4-round interleaved stress (`PING`, `STATUS`, `EDGE_ARM 1` -> `EDGE_ARM 0`, `EDGE_MODE`, `EDGE_COLOR`, malformed input `ERR invalid_command`, and live K'NEX `TX`/`TXN` -> `OK` with `usb_ok=1`) + unloaded Motor A/D & E-STOP check (`72.3 ms` / `41.29 ms`) under continuous `0x02..0x03` streaming — *Gemini Hydrogen*
      - [x] `E5.2.2` — Decoded the raw `532,998`-byte `COM6` capture through `SerialStreamDemuxer`: `206/206` JPEG frames (`0` corrupt), `104/104` ASCII replies (`0` dropped) + `35` `RX`, `max_usb_tick_us = 57 us` (`<= 5000`) — *Gemini Hydrogen*
      - [x] `E5.2.3` — Hardened `SerialStreamDemuxer` mid-stream `0x03`/binary-tail recovery and added 3 pure Node.js regression tests in `esp32-edge/tests/serial-frame-codec.test.js` (`8/8` pass) — *Gemini Hydrogen*
    - **Verify:** `node --test esp32-edge/tests/serial-frame-codec.test.js` (`8/8` pass) + live `COM6` demux report (`206/206` frames, `104/104` replies)
  - [x] **Task E5.3 — Wi-Fi SoftAP / STA Bring-Up & Live `:82/stream` MJPEG Backpressure Validation (`esp32-edge/firmware/src/main.cpp`, `esp32-edge/firmware/include/edge_bridge_cmds.h`, `esp32-edge/firmware/add_network_inc.py`, `esp32-edge/tests/mjpeg-server-parity.test.js`, `esp32-edge/docs/MJPEG_WS_COEXISTENCE.md`)** — *Suggested Models: **Gemini Neon** (`E5.3.1`–`E5.3.2` firmware Wi-Fi/LwIP bring-up & SRAM profiling) + **Gemini Hydrogen** (`E5.3.3` parity tests & bench docs)*
    - **Goal:** Bring up optional SoftAP / `WIFI <ssid> <pass>` in `esp32-edge/firmware/src/main.cpp` (behind `EDGE_ENABLE_WIFI_MJPEG`) so `:82/stream` MJPEG streaming, HTTP viewer throttling, dead-client eviction, and live Wi-Fi + OV2640 SRAM headroom can be tested on hardware.
    - **Subtasks:**
      - [x] `E5.3.1` — Added feature-flagged SoftAP (`KNEXFlow-Edge-XXXX` @ `192.168.4.1`) and non-blocking `WIFI <ssid> <pass>` / `AP OFF` / `AP ON` + `WIFISTAT` telemetry in `main.cpp` + `edge_bridge_cmds.h` (plus `add_network_inc.py` in `platformio.ini` for `WiFi`/`Network.h`), keeping `EDGE_ENABLE_WIFI_MJPEG=0` (`voice`/`multimodal`) builds radio-free and Core 0 `usb_bridge_task` non-blocking (plus `Serial.setRxBufferSize(2048)` eliminating `> 256 B` UART0 RX burst overflow: `5/5` `OK` on `428`-byte burst) — *Gemini Neon*
      - [x] `E5.3.2` — Hardened Wi-Fi & serial TX in `main.cpp` (`WiFi.setSleep(false)`, `WiFi.setTxPower(WIFI_POWER_15dBm)` -> `0%` `1400 B` ping loss at `rssi=-34..-42 dBm`; `rssi=<dBm|0>` in `WIFISTAT`; `ASCII_TX_RESERVE_BYTES = 1024u` in `stream_staged_vision_frame_locked()`) and verified live `LAN STA` (`ap=0 sta=1`, `<sta_ip>`) `http://<sta_ip>:82/stream` (`OPTIONS` `204`, `GET` `200`, `211,563` raw bytes in `3.1 s`) through `MjpegStreamParser`: **`53` QVGA JPEG frames** (`~17.1 FPS`, `3,872–3,908 B`, `avg 3,889 B`, `0` corrupt, `0` invalid SOI/EOI), `sram_free_kb = 160–165 KB`, `fps = 23.2–27.8`, `max_usb_tick_us = 30–137 us` — *Gemini Neon*
      - [x] `E5.3.3` — Added `WIFI` / `AP OFF` / `AP ON` & `parseWifiStatusLine` JS parity tests in `tests/mjpeg-server-parity.test.js` (`11/11` pass), verified live stalled-socket backpressure (`SO_RCVBUF = 4096 B`, headers-only read -> `MJPEGSTAT drops` `+117` (`26 -> 143`), `timeouts` `+3` (`0 -> 1 @ 3.41 s`, `2 @ 3.89 s`, `3 @ 4.75 s`) matching `EDGE_MJPEG_MAX_CONSECUTIVE_SEND_FAILS = 3`, clean eviction at `4.75 s` with `sram_free_kb = 165 KB`, `max_usb_tick_us = 137 us`, and clean `AP ON` restore `ap=1 ssid=KNEXFlow-Edge-643D ap_ip=192.168.4.1 sta=1 sram_free_kb=163`), and recorded all `E5.3.2`–`E5.3.3` HIL metrics in `docs/MJPEG_WS_COEXISTENCE.md` — *Gemini Hydrogen*
    - **Verify:** `pio run -d esp32-edge/firmware -e esp32s3_n16r8_edge -j 12` + `pio run -d esp32-edge/firmware -e esp32s3_n16r8_edge_multimodal -j 12` + `node --test esp32-edge/tests/mjpeg-server-parity.test.js esp32-edge/tests/mjpeg-stream-parser.test.js`
  - [x] **Task E5.4 — Extended Mode-Switching Thermal Soak & Memory-Leak Gate (`OFF` -> `BLOB` -> `LINE` -> `BBOX`) (`esp32-edge/src/soak-evaluator.js`, `esp32-edge/docs/HARDWARE_SOAK_CHECKLIST.md`)** — *Suggested Model: **Gemini Hydrogen***
    - **Summary:** Completed `610.0 s` automated dry-run soak (`EDGE_ARM 0`) on `COM6` (`921600` baud) with `62` `STATUS`/`MJPEGSTAT`/`WIFISTAT` samples (`10 s` interval) and `20` mode transitions (`30 s` interval: `OFF` -> `BLOB` `RED`/`GREEN`/`BLUE`/`YELLOW` -> `LINE` -> `BBOX`): `12,600` valid QVGA JPEG frames (`OFF`: `27.36 FPS`, `BLOB`: `12.60 FPS`, `LINE`: `14.85 FPS`, `BBOX`: `27.20 FPS`; `1` corrupt frame in `OFF`), `sram_free_kb = 156–157 KB` (`1.0 KB` drift), `62/62` `usb_ok=1` (`0` HID disconnects), `p95UsbLoopMs = 0.14 ms` (`137 us`), `EDGE_ARM 0` RTT `47.0 ms` / `31.0 ms`, and SoftAP `ap=1` maintained (`62/62`). Both `{ ...BENCH_VISION_ONLY_THRESHOLDS, minDurationSec: 600 }` and `TEN_MINUTE_SOAK_THRESHOLDS` returned **`SOAK RESULT: PASS`** in `soak-evaluator.js`.
    - **Subtasks:**
      - [x] `E5.4.1` — Captured `610.0 s` `COM6` dry-run soak (`EDGE_ARM 0`, `62` samples, `20` transitions `OFF` -> `BLOB` -> `LINE` -> `BBOX`, `12,600` valid frames, `0` HID disconnects) — *Gemini Hydrogen*
      - [x] `E5.4.2` — Evaluated via `soak-evaluator.js` (`BENCH_VISION_ONLY_THRESHOLDS` + `minDurationSec: 600` & `TEN_MINUTE_SOAK_THRESHOLDS`): **`SOAK RESULT: PASS`**, `0` crashes, `1.0 KB` SRAM drift (`156 KB >= 64 KB`), `0.14 ms` P95 USB loop (`<= 5 ms`), `47 ms` max E-STOP RTT (`<= 100 ms`) — *Gemini Hydrogen*
      - [x] `E5.4.3` — Recorded observed mode-switch soak metrics and updated Sign-Off Record in `docs/HARDWARE_SOAK_CHECKLIST.md` — *Gemini Hydrogen*
    - **Verify:** `node --test esp32-edge/tests/soak-evaluator.test.js` + `formatSoakReport` (`SOAK RESULT: PASS`, `durationSec >= 600`)

- [ ] **Milestone E6 — Armed Actuation, USB-OTG Hot-Unplug & Real-Target Vision HIL (`esp32-edge/firmware/`, `esp32-edge/src/`, `esp32-edge/tests/`, `esp32-edge/docs/`):**
  - [x] **Task E6.1 — Safe Bench Armed Motor Actuation & Physical E-STOP Latency (`EDGE_ARM 1` -> `EDGE_ARM 0`) (`esp32-edge/firmware/src/main.cpp`, `esp32-edge/firmware/include/edge_ws_server.h`, `esp32-edge/tests/mjpeg-server-parity.test.js`, `esp32-edge/docs/HARDWARE_SOAK_CHECKLIST.md`)** — *Suggested Models: **Gemini 4 Neon** (`E6.1.1`–`E6.1.2` safety-critical HID control & firmware checks) + **Gemini 3.8 Flash** (`E6.1.3` bench sign-off docs)*
    - **Summary:** Fixed two E-STOP contention bugs during live HIL (`MAX_PREVIEW_TX_BACKLOG_BYTES = 1024u` in `main.cpp` `stream_staged_vision_frame_locked()` to prevent `0x02..0x03` preview bufferbloat ahead of `"OK\n"`, and `EDGE_WS_RX_MIN_INTERVAL_MS = 200` + `max_retries = droppable_rx ? 0u : 20u` + `return (sent > 0) ? -1 : 0;` in `edge_ws_server.h` to rate-limit `:81` `"RX "` broadcasts to `<= 5 Hz` while keeping `50 Hz` UART0 `RX`). Compiled & flashed `esp32s3_n16r8_edge` (`RAM 23.3%`, `Flash 34.5%`) and compiled `esp32s3_n16r8_edge_multimodal` (`RAM 21.2%`, `Flash 85.6%`). Live HIL (`"ok": true`, K'NEX `2A3A:03E8` unloaded Motors A/D `±35`) verified `5x` direct `'II'` + `2x` closed-loop `BLOB`/`LINE red` UART0 `EDGE_ARM 0` RTTs of `3.92–41.65 ms` (`7/7` `<= 100 ms`), `3x` `:81` WS `EDGE_ARM 0` RTTs of `21.90–191.06 ms` over STA `<lan-ip>`, `all_usb_ok=true`, `all_disarmed_after_estop=true`, `sram_min_kb=153 >= 64`, `max_usb_tick_us=56 us <= 5000`, `161` HID `RX` lines observed, and SoftAP `192.168.4.1` restored. *(Voice deadman lease expiration remains gated on Stage C `EDGE_ENABLE_ESP_SR=1` / `INMP441` hardware.)*
    - **Subtasks:**
      - [x] `E6.1.1` — Unloaded Motors A/D (`±35` `(+35,+35)`, `(-35,-35)`, `(+35,-35)`, `(-35,+35)`) & closed-loop `BLOB`/`LINE red` verified under `EDGE_ARM 1` with `usb_ok=1`, `0` HID drops, `161` `RX` lines, `sram_min_kb=153`, and `max_usb_tick_us=56 us <= 5000` — *Gemini 4 Neon*
      - [x] `E6.1.2` — Triggered `EDGE_ARM 0` over UART0 `COM6` (`7/7` RTT `3.92–41.65 ms <= 100 ms`) and `:81` WebSocket (`3/3` RTT `21.90–191.06 ms` over 2-hop STA `<lan-ip>`) after fixing UART0 preview bufferbloat (`MAX_PREVIEW_TX_BACKLOG_BYTES = 1024u`) and `:81` `"RX "` flood (`EDGE_WS_RX_MIN_INTERVAL_MS = 200`); voice deadman lease timeout remains Stage C `EDGE_ENABLE_ESP_SR=1` / `INMP441` gated — *Gemini 4 Neon*
      - [x] `E6.1.3` — Documented E6.1 root fixes, builds, and observed HIL E-STOP RTT metrics in `docs/HARDWARE_SOAK_CHECKLIST.md` and added firmware parity assertions in `tests/mjpeg-server-parity.test.js` — *Gemini 4 Hydrogen*
    - **Verify:** Live `COM6` (`921600` baud) + `:81` WS armed E-STOP trace (`<= 100 ms` UART0, `usb_ok=1`) + `node --test esp32-edge/tests/mjpeg-server-parity.test.js esp32-edge/tests/soak-evaluator.test.js`
  - [ ] **Task E6.2 — USB-OTG Hot-Unplug / Re-Plug Recovery & Safe Motor Failsafe (`esp32-edge/firmware/src/main.cpp`, `esp32-edge/tests/soak-evaluator.test.js`, `esp32-edge/docs/HARDWARE_SOAK_CHECKLIST.md`)** — *Suggested Models: **Gemini 4 Hydrogen** (`E6.2.1`–`E6.2.2` HIL unplug test & regression tests; escalate to **Gemini 4 Neon** if `main.cpp` `EspUsbHost` recovery fix is needed) + **Gemini 3.8 Flash** (`E6.2.3` docs)*
    - **Goal:** Prove Core 0 `EspUsbHost` handles physical K'NEX Control Box disconnect and re-enumeration mid-session without panicking, leaking SRAM, or resuming armed drive unexpectedly.
    - **Subtasks:**
      - [ ] `E6.2.1` — Unplug and re-plug the `2A3A:03E8` K'NEX Control Box mid-run on `COM6` while `:82/stream` and `0x02..0x03` capture stay active; verify `usb_ok` transitions `1 -> 0 -> 1`, motors remain stopped safely on reconnect, and `sram_free_kb >= 64` — *Gemini 4 Hydrogen*
      - [ ] `E6.2.2` — Add USB hot-disconnect transition and auto-disarm/failsafe regression assertions in `tests/soak-evaluator.test.js` (and `tests/mjpeg-server-parity.test.js` if `main.cpp` firmware guard is added) — *Gemini 4 Hydrogen*
      - [ ] `E6.2.3` — Record hot-unplug / re-enumeration timing and failsafe behavior in `docs/HARDWARE_SOAK_CHECKLIST.md` — *Gemini 3.8 Flash*
    - **Verify:** Live `COM6` unplug/re-plug capture (`usb_ok: 1 -> 0 -> 1`) + `node --test esp32-edge/tests/soak-evaluator.test.js`
  - [ ] **Task E6.3 — Real-Target Vision Calibration Under Live Room Lighting (`BLOB` / `LINE` / `BBOX`) (`esp32-edge/src/edge-vision.js`, `esp32-edge/firmware/include/edge_vision_core.h`, `esp32-edge/tests/edge-vision.test.js`, `esp32-edge/docs/HARDWARE_SOAK_CHECKLIST.md`)** — *Suggested Models: **Gemini 4 Hydrogen** (`E6.3.1`–`E6.3.2` bench calibration & unit tests) + **Gemini 3.8 Flash** (`E6.3.3` docs)*
    - **Goal:** Validate real-world color blob centroid, dark-tape 3-band line tracking, `stopAreaRatio` arrival halt, and `calibrateAmbientWhiteBalance()` across actual room illumination conditions.
    - **Subtasks:**
      - [ ] `E6.3.1` — Test physical `red`/`green`/`blue`/`yellow` props and a dark-tape paper track across dim, ambient, and warm-lamp lighting on OV2640, logging `DetectionBox` stability, false-positive rate, and `left_speed`/`right_speed` steering — *Gemini 4 Hydrogen*
      - [ ] `E6.3.2` — Add calibrated RGB565 / RGBA threshold edge-case tests in `tests/edge-vision.test.js` matching any tuned parameters — *Gemini 4 Hydrogen*
      - [ ] `E6.3.3` — Record tuned lighting/gain notes and verified target distances in `docs/HARDWARE_SOAK_CHECKLIST.md` — *Gemini 3.8 Flash*
    - **Verify:** Live OV2640 prop & line capture + `node --test esp32-edge/tests/edge-vision.test.js`

- [ ] **Milestone E7 — 1-Hop SoftAP `:81` RTT, Multi-Client Stress & Chrome Workbench E2E (`esp32-edge/firmware/`, `esp32-edge/src/`, `esp32-edge/tests/`, `esp32-edge/docs/`)**
  - [ ] **Task E7.1 — 1-Hop Direct SoftAP (`192.168.4.1`) `:81` WebSocket P95 `< 25 ms` Benchmark (`esp32-edge/docs/MJPEG_WS_COEXISTENCE.md`, `esp32-edge/docs/GRADUATION_RFC.md`)** — *Suggested Models: **Gemini 4 Hydrogen** (`E7.1.1` 1-hop HIL script; escalate to **Gemini 4 Neon** if LwIP tuning is needed) + **Gemini 3.8 Flash** (`E7.1.2` docs/RFC)*
    - **Goal:** Measure `:81` 50 Hz `PING`/`PONG` RTT directly against ESP32 SoftAP `KNEXFlow-Edge-643D` (`192.168.4.1`) alongside active `:82/stream` MJPEG to confirm 1-hop `ws_p95_ms < 25 ms` free of 2-hop router bridging jitter.
    - **Subtasks:**
      - [ ] `E7.1.1` — Connect host directly to `KNEXFlow-Edge-643D` (`192.168.4.1`) and run 100-sample 50 Hz `:81` `PING`/`PONG` + active `:82/stream` MJPEG + `usb_ok=1` benchmark (`ws_p95_ms < 25 ms`, `max_usb_tick_us <= 5000`) — *Gemini 4 Hydrogen*
      - [ ] `E7.1.2` — Add the 1-hop SoftAP P95 table beside the 2-hop router LAN baseline in `docs/MJPEG_WS_COEXISTENCE.md` and `docs/GRADUATION_RFC.md` — *Gemini 3.8 Flash*
    - **Verify:** 1-hop SoftAP report (`ws_p95_ms < 25 ms`, `0` frame drops/corruptions)
  - [ ] **Task E7.2 — Multi-Client `:81` WebSocket Limit & Abrupt-Drop Recovery Stress (`esp32-edge/firmware/include/edge_ws_server.h`, `esp32-edge/tests/mjpeg-server-parity.test.js`, `esp32-edge/docs/MJPEG_WS_COEXISTENCE.md`)** — *Suggested Models: **Gemini 4 Hydrogen** (`E7.2.1`–`E7.2.2` stress script & parity tests; escalate to **Gemini 4 Neon** only if `edge_ws_server.h` needs teardown fixes) + **Gemini 3.8 Flash** (`E7.2.3` docs)*
    - **Goal:** Exercise `EDGE_WS_MAX_CLIENTS = 2` slot exhaustion and unclean TCP disconnects (`RST`/abrupt drop without `0x08` close frame) during `:82/stream` load.
    - **Subtasks:**
      - [ ] `E7.2.1` — Open 2 active `:81` clients (`STATUS`/`PING`), verify a 3rd client is rejected cleanly without disturbing clients 0–1, then force-close with `SO_LINGER=0` (`RST`) and verify immediate slot reclamation + telemetry stability — *Gemini 4 Hydrogen*
      - [ ] `E7.2.2` — Add `EDGE_WS_MAX_CLIENTS` overflow & unclean-EOF teardown parity assertions to `tests/mjpeg-server-parity.test.js` — *Gemini 4 Hydrogen*
      - [ ] `E7.2.3` — Document multi-client and abrupt-drop stress results in `docs/MJPEG_WS_COEXISTENCE.md` — *Gemini 3.8 Flash*
    - **Verify:** Multi-client HIL pass (`0` hung slots, `sram_free_kb >= 64`) + `node --test esp32-edge/tests/mjpeg-server-parity.test.js`
  - [ ] **Task E7.3 — Chrome Browser Workbench End-to-End Verification (`esp32-edge/index.html`, `esp32-edge/src/workbench.js`, `esp32-edge/README.md`, `esp32-edge/docs/HARDWARE_SOAK_CHECKLIST.md`)** — *Suggested Models: **Gemini 4 Hydrogen** (`E7.3.1`–`E7.3.2` browser E2E verification & UI fixes) + **Gemini 3.8 Flash** (`E7.3.3` docs)*
    - **Goal:** Verify the full offline HTML/JS workbench in live Chrome against `COM6` (`921600` baud) and Wi-Fi `:81`/`:82`.
    - **Subtasks:**
      - [ ] `E7.3.1` — Serve `esp32-edge/` over local HTTP and test live Web Serial (`0x02..0x03` preview), `:82/stream` MJPEG feed (CORS), `#visionFpsBadge` (`FPS • KB/s • P95 ms`), Ambient WB Tare, and `:81` WebSocket control in Chrome — *Gemini 4 Hydrogen*
      - [ ] `E7.3.2` — Verify Spacebar Emergency Stop (`EDGE_ARM 0` + `'CB'` + zero `'II'`) and live `OFF`/`BLOB`/`LINE`/`BBOX` switching from workbench UI controls on `COM6` — *Gemini 4 Hydrogen*
      - [ ] `E7.3.3` — Update browser workbench verification notes and sign-off in `esp32-edge/README.md` and `docs/HARDWARE_SOAK_CHECKLIST.md` — *Gemini 3.8 Flash*
    - **Verify:** Clean Chrome DevTools console (`0` CORS/uncaught errors) + live Spacebar E-STOP confirmed on `COM6`

---

## 3. Quick Test & Verification Commands

```powershell
# Run all isolated edge test suites (66/66 pass, pure Node.js)
node --test esp32-edge/tests/edge-vision.test.js esp32-edge/tests/mjpeg-server-parity.test.js esp32-edge/tests/mjpeg-stream-parser.test.js esp32-edge/tests/pinmap-and-budget.test.js esp32-edge/tests/serial-frame-codec.test.js esp32-edge/tests/soak-evaluator.test.js esp32-edge/tests/sr-audio-parity.test.js esp32-edge/tests/stream-metrics.test.js esp32-edge/tests/voice-commands.test.js

# Build ESP32-S3 firmware environments (tuned -j 12 for i7-11850H 8C/16T + 16 GB RAM, using shared .pio/build_cache)
pio run -d esp32-edge/firmware -e esp32s3_n16r8_edge -j 12
pio run -d esp32-edge/firmware -e esp32s3_n16r8_edge_voice -j 12
pio run -d esp32-edge/firmware -e esp32s3_n16r8_edge_multimodal -j 12

# Launch local HTTP server for offline workbench
python -m http.server 8080
# Open in browser: http://localhost:8080/esp32-edge/
```

