# ESP32-S3-N16R8 Edge Hardware Side Project — Roadmap & Investigation Tasks

> **Status:** Milestones E1 (`E1.1`–`E1.4`), E2 (`E2.1`–`E2.4`), E3 (`E3.1`–`E3.4`) & E4 (`E4.1`–`E4.2`) Complete (`51/51` JS unit tests + `959/959` root regression tests + Stage A OV2640 soak + PlatformIO `edge` / `voice` / `multimodal` builds verified); 14 of 18 Milestone tasks complete (78% progress); `E5.1` workbench & `COM6` telemetry verified (interactive target/LED checks remaining) + `E5.2`–`E5.4` remaining. Code promotion outside `esp32-edge/` remains held pending Stage B/C hardware sign-off & explicit user approval (`docs/GRADUATION_RFC.md`).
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
| **Milestone E3** | Wi-Fi `:82` MJPEG, `:81` WebSocket & Telemetry Jitter | **4 / 4** | **100% COMPLETE** | Coexistence bench guide in `docs/MJPEG_WS_COEXISTENCE.md` |
| **Milestone E4** | Physical Soak Gates & Bridge Graduation RFC | **2 / 2** | **100% COMPLETE** | RFC complete; Stage B/C soak & user sign-off gate promotion |
| **Milestone E5** | ESP32-S3 + OV2640 Hardware-in-the-Loop (HIL) Bench Validation | **0 / 4** | **IN PROGRESS** | `E5.1` hands-on visual checks (`COM6` telemetry & workbench done); `E5.2` / `E5.4` (Gemini Hydrogen) & `E5.3` (Gemini Neon + Hydrogen) |
| **TOTALS** | **Phase 2 Milestone Investigation & HIL Tasks** | **14 / 18** | **78% COMPLETED** | **Next: Milestone E5 (`E5.1`–`E5.2` / `E5.4` Hydrogen, `E5.3` Neon + Hydrogen)** |

> [!TIP]
> **Model Selection & Side-Project Workflow Guidance:**
> - **Gemini Hydrogen (`gemini-4-hydrogen-medium` / `high`)** (`3` full tasks + `1` sub-part remaining: `E5.1`, `E5.2`, `E5.3.3`, `E5.4`; `11` completed: `E1.1`–`E1.3`, `E2.1`–`E2.3`, `E2.4` parity/docs, `E3.1`, `E3.3`, `E3.4` parity/docs, `E4.1`): Use for bounded 1–2 file tasks with deterministic inputs/outputs (vision bench checks, serial demux stress scripts, soak-log evaluation, unit tests, and bench docs). Can also be spawned in parallel via `swarm` (`model: "gemini-4-hydrogen-medium"`).
> - **Gemini Neon (`gemini-4-neon-high` / `xhigh`)** (`1` remaining: `E5.3` Wi-Fi SoftAP & `:82` firmware bring-up `E5.3.1`–`E5.3.2`; `3` completed: `E3.2`, `E3.4`, `E4.2`; replaces Claude Opus / Gemini Carbon when Opus quota is exhausted): Use for multi-subsystem firmware changes and cross-firmware architecture (`E5.3.1`–`E5.3.2`).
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
  - [x] **Task E3.4 — Non-Blocking `:82` MJPEG HTTP Task with Frame-Drop Backpressure Alongside `:81` WebSocket (`esp32-edge/firmware/include/edge_mjpeg_server.h`, `esp32-edge/firmware/src/main.cpp`, `esp32-edge/src/edge-bridge-protocol.js`, `esp32-edge/tests/mjpeg-server-parity.test.js`, `esp32-edge/docs/MJPEG_WS_COEXISTENCE.md`)**
    - **Summary:** Isolated `:82/stream` into `EdgeMjpegServer` (Core 1, prio 2, raw LwIP sockets with `SO_SNDTIMEO = 120 ms`, `SO_SNDBUF = 16 KB`, `TCP_NODELAY = 1`, `Access-Control-Allow-Origin: *`, and non-blocking PSRAM latest-frame slot decoupled from `g_camera_mutex`), wired `publish_jpeg` + `MJPEGSTAT` telemetry in `main.cpp`, added `parseMjpegStatusLine` + 7 parity tests, and documented the `:81`/`:82` coexistence benchmark in `docs/MJPEG_WS_COEXISTENCE.md`.
    - **Verify:** `pio run -d esp32-edge/firmware -e esp32s3_n16r8_edge -j 12` + `node --test esp32-edge/tests/mjpeg-server-parity.test.js esp32-edge/tests/mjpeg-stream-parser.test.js` (hardware benchmark in `docs/MJPEG_WS_COEXISTENCE.md`: confirm `:81` P95 RTT `< 25 ms`).

- [x] **Milestone E4 — Physical Soak Gate & Graduation Criteria for `firmware/esp32_knex_bridge/` (`esp32-edge/docs/`, `esp32-edge/src/`, `esp32-edge/tests/`):**
  - [x] **Task E4.1 — Automated 10-Minute Soak Log Evaluator & Physical Bench Checklist (`esp32-edge/src/soak-evaluator.js`, `esp32-edge/tests/soak-evaluator.test.js`, `esp32-edge/docs/HARDWARE_SOAK_CHECKLIST.md`)**
    - **Summary:** Implemented `parseEdgeStatusLine`, `parseSoakLogText`, `evaluateSoakSamples`, and `formatSoakReport` in `src/soak-evaluator.js` enforcing `minFreeInternalSramKb >= 64`, `usbHidDisconnects === 0`, `p95UsbLoopMs <= 5`, `maxStopLatencyMs <= 100`, optional `:81` WS P95 RTT `<= 25 ms`, and `TEN_MINUTE_SOAK_THRESHOLDS` / `BENCH_VISION_ONLY_THRESHOLDS` profiles (`9/9` tests passing); documented pre-flight wiring (`5V VBUS` USB-OTG bridge, `GPIO45` low, `921600` baud) and staged 10-minute bench soak steps in `docs/HARDWARE_SOAK_CHECKLIST.md`. Stage A OV2640 dry-run soak verified (`231 KB` min SRAM, `0.06 ms` P95 USB loop, `0` crashes).
    - **Verify:** `node --test esp32-edge/tests/soak-evaluator.test.js`
  - [x] **Task E4.2 — Graduation RFC & Feature-Flagged Integration Plan for `firmware/esp32_knex_bridge/` (`esp32-edge/docs/GRADUATION_RFC.md`)**
    - **Summary:** Produced `docs/GRADUATION_RFC.md` defining default-off compile flags (`-DKNEX_ENABLE_EDGE_CAMERA=0`, `-DKNEX_ENABLE_EDGE_SR=0`) with mutual-exclusion `#error` SRAM guards, dual 16 MB partition layouts (`partitions.csv` unchanged + opt-in `partitions_edge_sr.csv` with `srmodels` @ `0x810000`), core/mutex architecture & `esp_netif_init()` guard, `#liveHardwareDock` capability-gated FPV UI (`#dockEdgeFpvCard`), and 3-PR rollout held behind Stage B/C physical sign-off and explicit user approval.
    - **Verify:** `python tools/sync_web_assets.py --check`, `python tools/build_esp32_web_fs.py --check`, and `python tools/test_all.py`

- [ ] **Milestone E5 — ESP32-S3 + OV2640 Hardware-in-the-Loop (HIL) Bench Validation (`esp32-edge/firmware/`, `esp32-edge/src/`, `esp32-edge/tests/`, `esp32-edge/docs/`):**
  - [ ] **Task E5.1 — On-Chip Vision Modes (`OFF`/`BLOB`/`LINE`), Ambient Illumination & `GPIO48` NeoPixel Verification (`esp32-edge/index.html`, `esp32-edge/src/workbench.js`, `esp32-edge/docs/HARDWARE_SOAK_CHECKLIST.md`)** — *Suggested Model: **Gemini Hydrogen** (IN PROGRESS — workbench & `COM6` telemetry done; visual bench target checks pending)**
    - **Progress:** Added `off` pipeline mode, **Tare Ambient WB** (`calibrateAmbientWhiteBalance`), **Reset WB**, **Poll STATUS**, live `EDGE_MODE`/`EDGE_COLOR`/`EDGE_ARM` sync, and dashed-cyan firmware `DetectionBox` overlay to `index.html` + `workbench.js` (`6/6` tests passing in `edge-vision.test.js`); verified `COM6` @ `921600` baud across `OFF` (`27.8 FPS`), `BLOB RED/GREEN/BLUE/YELLOW` (`12.2–12.7 FPS`), and `LINE` (`15.1 FPS`, `max_boxes=1`) with `0` frame errors, `sram_free_kb = 230–231`, `max_usb_tick_us = 4–62`, and live OV2640 tare (`gainR=0.9732/gainG=0.9537/gainB=1.0823, meanLuma=135.49`), recorded in `docs/HARDWARE_SOAK_CHECKLIST.md`.
    - **Remaining Bench Visual Subtasks (hands-on camera targets):**
      - [ ] `E5.1.1` — Hold physical `RED`/`GREEN`/`BLUE`/`YELLOW` targets in front of OV2640 in `http://localhost:8080/esp32-edge/` to confirm `DetectionBox` lock, dry-run steering direction, `stopAreaRatio` arrival halt, and physical `GPIO48` green LED lock — *Gemini Hydrogen*
      - [ ] `E5.1.2` — Point OV2640 at dark tape on light paper under `3-Band Line Centroid` (`LINE`) to visually verify 3-band centroid tracking — *Gemini Hydrogen*
      - [ ] `E5.1.3` — Test dim/warm-lamp target recovery using **Tare Ambient WB** (`#tareAmbientBtn`) in the live workbench — *Gemini Hydrogen*
    - **Verify:** Live `COM6` (`921600` baud) in `http://localhost:8080/esp32-edge/` + `node --test esp32-edge/tests/edge-vision.test.js`
  - [ ] **Task E5.2 — Interleaved `0x02..0x03` Binary Frame + ASCII Bridge Stress & Demux Verification (`esp32-edge/src/serial-frame-codec.js`, `esp32-edge/tests/serial-frame-codec.test.js`)** — *Suggested Model: **Gemini Hydrogen***
    - **Goal:** Stress-test rapid host ASCII commands while OV2640 QVGA JPEG frames stream at `921600` baud on `COM6`, verifying zero frame corruption and zero dropped control replies.
    - **Subtasks:**
      - [ ] `E5.2.1` — Run an automated `COM6` serial stress script cycling `PING`, `STATUS`, `EDGE_ARM 1` -> `EDGE_ARM 0` (amber -> off NeoPixel), `EDGE_MODE`, `EDGE_COLOR`, malformed input (`ERR invalid_command`), and `TX` without K'NEX (`ERR hid_not_ready`) under continuous `0x02..0x03` streaming — *Gemini Hydrogen*
      - [ ] `E5.2.2` — Decode the raw `COM6` byte capture through `SerialStreamDemuxer` and verify `0` corrupted JPEG frames, `0` dropped ASCII responses, and `max_usb_tick_us <= 5000` — *Gemini Hydrogen*
      - [ ] `E5.2.3` — Capture any discovered framing/interleaving edge cases as pure Node.js regression tests in `esp32-edge/tests/serial-frame-codec.test.js` — *Gemini Hydrogen*
    - **Verify:** `node --test esp32-edge/tests/serial-frame-codec.test.js` + live `COM6` demux report (`0` corrupt frames, `0` lost replies)
  - [ ] **Task E5.3 — Wi-Fi SoftAP / STA Bring-Up & Live `:82/stream` MJPEG Backpressure Validation (`esp32-edge/firmware/src/main.cpp`, `esp32-edge/firmware/include/edge_bridge_cmds.h`, `esp32-edge/tests/mjpeg-server-parity.test.js`, `esp32-edge/docs/MJPEG_WS_COEXISTENCE.md`)** — *Suggested Models: **Gemini Neon** (`E5.3.1`–`E5.3.2` firmware Wi-Fi/LwIP bring-up & SRAM profiling) + **Gemini Hydrogen** (`E5.3.3` parity tests & bench docs)*
    - **Goal:** Bring up optional SoftAP / `WIFI <ssid> <pass>` in `esp32-edge/firmware/src/main.cpp` (behind `EDGE_ENABLE_WIFI_MJPEG`) so `:82/stream` MJPEG streaming, HTTP viewer throttling, dead-client eviction, and live Wi-Fi + OV2640 SRAM headroom can be tested on hardware.
    - **Subtasks:**
      - [ ] `E5.3.1` — Add feature-flagged SoftAP (`KNEXFlow-Edge-XXXX` @ `192.168.4.1`) and optional `WIFI <ssid> <pass>` / `AP OFF` command handling in `main.cpp` + `edge_bridge_cmds.h`, keeping `EDGE_ENABLE_WIFI_MJPEG=0` (`voice`/`multimodal`) builds radio-free and Core 0 `usb_bridge_task` non-blocking — *Gemini Neon*
      - [ ] `E5.3.2` — Build & flash `esp32s3_n16r8_edge` (`-j 12 -t upload`), open `http://192.168.4.1:82/stream` in Chrome/workbench, and confirm `MJPEGSTAT active=1 clients=1 frames>0` with `sram_free_kb >= 64` under concurrent Wi-Fi + OV2640 load — *Gemini Neon*
      - [ ] `E5.3.3` — Throttle/disconnect the `:82/stream` viewer (`Slow 3G` / offline) to confirm `MJPEGSTAT drops` increments and 3-timeout dead-client eviction fires cleanly, add JS parity tests in `tests/mjpeg-server-parity.test.js`, and document live numbers in `docs/MJPEG_WS_COEXISTENCE.md` — *Gemini Hydrogen*
    - **Verify:** `pio run -d esp32-edge/firmware -e esp32s3_n16r8_edge -j 12` + `pio run -d esp32-edge/firmware -e esp32s3_n16r8_edge_multimodal -j 12` + `node --test esp32-edge/tests/mjpeg-server-parity.test.js esp32-edge/tests/mjpeg-stream-parser.test.js`
  - [ ] **Task E5.4 — Extended Mode-Switching Thermal Soak & Memory-Leak Gate (`OFF` -> `BLOB` -> `LINE` -> `BBOX`) (`esp32-edge/src/soak-evaluator.js`, `esp32-edge/docs/HARDWARE_SOAK_CHECKLIST.md`)** — *Suggested Model: **Gemini Hydrogen***
    - **Goal:** Run a `>= 610 s` automated dry-run soak on `COM6` cycling vision modes every 30 s to prove zero heap drift, zero camera stalls, and a clean `durationSec >= 600 s` `PASS` in `soak-evaluator.js`.
    - **Subtasks:**
      - [ ] `E5.4.1` — Capture a `>= 610 s` `COM6` dry-run soak (`EDGE_ARM 0`) cycling `OFF` -> `BLOB` -> `LINE` -> `BBOX` every 30 s while polling `STATUS` + `MJPEGSTAT` every 10 s — *Gemini Hydrogen*
      - [ ] `E5.4.2` — Evaluate via `soak-evaluator.js` (`BENCH_VISION_ONLY_THRESHOLDS` + `minDurationSec: 600`) confirming `SOAK RESULT: PASS`, `0` crashes, `<= 4 KB` SRAM drift (`minFreeInternalSramKb >= 64`), and `p95UsbLoopMs <= 5 ms` — *Gemini Hydrogen*
      - [ ] `E5.4.3` — Record observed mode-switch soak metrics in `docs/HARDWARE_SOAK_CHECKLIST.md` Sign-Off Record (Stage A Extended) — *Gemini Hydrogen*
    - **Verify:** `node --test esp32-edge/tests/soak-evaluator.test.js` + `formatSoakReport` (`SOAK RESULT: PASS`, `durationSec >= 600`)

---

## 3. Quick Test & Verification Commands

```powershell
# Run all isolated edge test suites (51/51 pass)
node --test esp32-edge/tests/pinmap-and-budget.test.js esp32-edge/tests/serial-frame-codec.test.js esp32-edge/tests/edge-vision.test.js esp32-edge/tests/voice-commands.test.js esp32-edge/tests/sr-audio-parity.test.js esp32-edge/tests/stream-metrics.test.js esp32-edge/tests/mjpeg-stream-parser.test.js esp32-edge/tests/mjpeg-server-parity.test.js esp32-edge/tests/soak-evaluator.test.js

# Build ESP32-S3 firmware environments (tuned -j 12 for i7-11850H 8C/16T + 16 GB RAM, using shared .pio/build_cache)
pio run -d esp32-edge/firmware -e esp32s3_n16r8_edge -j 12
pio run -d esp32-edge/firmware -e esp32s3_n16r8_edge_voice -j 12
pio run -d esp32-edge/firmware -e esp32s3_n16r8_edge_multimodal -j 12

# Launch local HTTP server for offline workbench
python -m http.server 8080
# Open in browser: http://localhost:8080/esp32-edge/
```

