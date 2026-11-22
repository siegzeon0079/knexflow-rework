# ESP32-S3-N16R8 Edge Hardware Side Project — Roadmap & Investigation Tasks

> **Status:** Milestones E1 (`E1.1`–`E1.4`), E2 (`E2.1`–`E2.4`), E3 (`E3.1`–`E3.4`), E4 (`E4.1`–`E4.2`), & E5 (`E5.1`–`E5.4`) Complete (`64/64` JS unit tests across 9 suites + `959/959` root regression tests + Stage A & Stage B live HIL soak verified with K'NEX USB-OTG `usb_ok=1` + `:81` RFC 6455 WebSocket + `:82` MJPEG streaming & dead-client eviction + PlatformIO `edge` / `voice` / `multimodal` builds verified); 18 of 18 Milestone tasks complete (100% progress). Stage C `INMP441` bring-up remains the sole hardware-blocked item ahead of Task `E4.2` user graduation sign-off (`docs/GRADUATION_RFC.md`).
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

## 2. Investigation Milestones & Progress Tracking (Milestones E1–E5)

### Milestone Progress Matrix

| Milestone | Focus Area | Completed / Total | Status | Next Unblocked Action |
| :--- | :--- | :---: | :---: | :--- |
| **Milestone E1** | DVP Camera Vision, ASCII Protocol & Dual-Core FreeRTOS | **4 / 4** | **100% COMPLETE** | All tasks verified & passing tests |
| **Milestone E2** | `INMP441` I2S Audio & ESP-SR Voice Recognition | **4 / 4** | **100% COMPLETE** | Bench bring-up guide in `docs/ESP_SR_BRINGUP.md` |
| **Milestone E3** | Wi-Fi `:82` MJPEG, `:81` WebSocket & Telemetry Jitter | **4 / 4** | **100% COMPLETE** | Coexistence bench guide in `docs/MJPEG_WS_COEXISTENCE.md`; Stage B HIL PASS |
| **Milestone E4** | Physical Soak Gates & Bridge Graduation RFC | **2 / 2** | **100% COMPLETE** | Stage A & Stage B PASS; Stage C `INMP441` hardware pending |
| **Milestone E5** | ESP32-S3 + OV2640 Hardware-in-the-Loop (HIL) Bench Validation | **4 / 4** | **100% COMPLETE** | Stage A, Stage B HIL verified; Stage C `INMP441` sole hardware-blocked item |
| **TOTALS** | **Phase 2 Milestone Investigation & HIL Tasks** | **18 / 18** | **100% COMPLETED** | **All Milestone E1–E5 tasks complete (Stage C `INMP441` sole hardware-blocked item)** |

> [!TIP]
> **Model Selection & Side-Project Workflow Guidance:**
> - **Gemini Hydrogen (`gemini-4-hydrogen-medium` / `high`)** (`1` full task remaining: `E5.4`; `14` completed: `E1.1`–`E1.3`, `E2.1`–`E2.3`, `E2.4` parity/docs, `E3.1`, `E3.3`, `E3.4` parity/docs, `E4.1`, `E5.1`, `E5.2`, `E5.3.3`): Use for bounded 1–2 file tasks with deterministic inputs/outputs (vision bench checks, serial demux stress scripts, soak-log evaluation, unit tests, and bench docs). Can also be spawned in parallel via `swarm` (`model: "gemini-4-hydrogen-medium"`).
> - **Gemini Neon (`gemini-4-neon-high` / `xhigh`)** (`0` remaining; `4` completed: `E3.2`, `E3.4`, `E4.2`, `E5.3.1`–`E5.3.2`; replaces Claude Opus / Gemini Carbon when Opus quota is exhausted): Use for multi-subsystem firmware changes and cross-firmware architecture (`E5.3.1`–`E5.3.2`).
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

---

## 3. Quick Test & Verification Commands

```powershell
# Run all isolated edge test suites (64/64 pass, pure Node.js)
node --test esp32-edge/tests/edge-vision.test.js esp32-edge/tests/mjpeg-server-parity.test.js esp32-edge/tests/mjpeg-stream-parser.test.js esp32-edge/tests/pinmap-and-budget.test.js esp32-edge/tests/serial-frame-codec.test.js esp32-edge/tests/soak-evaluator.test.js esp32-edge/tests/sr-audio-parity.test.js esp32-edge/tests/stream-metrics.test.js esp32-edge/tests/voice-commands.test.js

# Build ESP32-S3 firmware environments (tuned -j 12 for i7-11850H 8C/16T + 16 GB RAM, using shared .pio/build_cache)
pio run -d esp32-edge/firmware -e esp32s3_n16r8_edge -j 12
pio run -d esp32-edge/firmware -e esp32s3_n16r8_edge_voice -j 12
pio run -d esp32-edge/firmware -e esp32s3_n16r8_edge_multimodal -j 12

# Launch local HTTP server for offline workbench
python -m http.server 8080
# Open in browser: http://localhost:8080/esp32-edge/
```

