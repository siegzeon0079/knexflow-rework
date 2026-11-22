# Graduation RFC — Feature-Flagged Promotion of `esp32-edge` into `firmware/esp32_knex_bridge/` & Studio Live Hardware Dock

> **Status:** **PROPOSED — Architecture Complete & Stage B HIL Verified; Code Promotion Held Pending Stage C Physical Sign-Off & Explicit User Approval**
> **Side-Project Guardrail:** Zero files outside `esp32-edge/` are modified by this RFC. Stage B (K'NEX USB-OTG + `:81`/`:82`) verified on hardware (`PASS`); Stage C (`INMP441`, if enabling ESP-SR) physical soak and explicit user sign-off required prior to promotion.

---

## Verification & Physical Bench Evidence

| Gate / Check | Scope | Result | Notes |
| :--- | :--- | :---: | :--- |
| **Isolated `esp32-edge` JS Unit Tests** | 9 test suites (`pinmap-and-budget`, `serial-frame-codec`, `edge-vision`, `voice-commands`, `sr-audio-parity`, `stream-metrics`, `mjpeg-stream-parser`, `mjpeg-server-parity`, `soak-evaluator`) | **71 / 71 PASS** | Pure Node.js; includes E6.2.2 USB fault disarm failsafe, E6.3.2 adaptive 3-band line calibration, and E7.2.2 :81 503/handshake-timeout/RST parity |
| **Isolated `esp32-edge` Firmware Builds** | `esp32s3_n16r8_edge`, `esp32s3_n16r8_edge_voice`, `esp32s3_n16r8_edge_multimodal` | **3 / 3 PASS** | Built with `-j 12`; `edge` build: RAM 23.3% (76,316 B), Flash 34.5% (1,085,143 B), bin 1,097,808 B; `voice`: RAM 16.9%, Flash 82.9%; `multimodal`: RAM 21.2%, Flash 85.6% |
| **Root Repo Asset & Regression Checks** | `tools/sync_web_assets.py --check`, `tools/build_esp32_web_fs.py --check`, `tools/test_all.py` | **959 / 959 PASS** | 460 Node.js + 499 Python tests + 100% web asset parity |
| **Stage A Physical Bench Soak** | `COM6` @ `921600` baud, ESP32-S3-N16R8 + OV2640, commit `d685309`, `EDGE_ARM 0`, `EDGE_MODE BLOB` | **PASS (Vision Bench)** | `61` `STATUS` + `61` `MJPEGSTAT` samples, `0` crashes, `minFreeInternalSramKb = 231 KB` (`>= 64 KB`), `p95UsbLoopMs = 0.06 ms` / `max = 0.06 ms` (`<= 5 ms`), `avgFps = 12.49 FPS`, `durationSec = 599.94 s`, `usb_ok=0` dry-run |
| **Stage B Physical Graduation Soak** | Stage A + K'NEX Box (`2A3A:03E8`) on `5V VBUS`-bridged USB-OTG + `:81` WS / `:82` MJPEG | **PASS** | `usb_ok=1`, `0` disconnects, `max_usb_tick_us = 601 us` (STA) / `1937 us <= 5000 us` (SoftAP). **1-hop SoftAP `192.168.4.1` `:81` P95 RTT = `19.12 ms` (`< 25 ms` PASS)** under 50 Hz WS + active :82 stream. Multi-client 503 limit, 3 s handshake timeout eviction, and abrupt TCP RST recovery verified PASS. 2-hop router LAN P95 baseline tracks idle AP |
| **Stage C Physical Voice Soak** | Stage B + `INMP441` (`GPIO41/42/2`) + `srmodels.bin` | **PENDING** | Required to validate `sram_min_kb >= 64 KB` and 20 un-waked `"stop"` utterances (`<= 100 ms`) before `KNEX_ENABLE_EDGE_SR` promotion (held pending INMP441 hardware attachment) |

---

## 1. Compile-Time Feature Flags & Radio/SRAM Mutual Exclusion

The production bridge firmware ([firmware/esp32_knex_bridge/platformio.ini](../../firmware/esp32_knex_bridge/platformio.ini)) must remain **100% unchanged in behavior and memory footprint** for standard builds (`env:esp32-s3-n16r8`). All graduated edge features ship **default-off** via `build_src_flags`:

| Flag | Default (`env:esp32-s3-n16r8`) | Opt-In Values | Purpose |
| :--- | :---: | :---: | :--- |
| `-DKNEX_ENABLE_EDGE_CAMERA` | `0` | `0` or `1` | Enables `CAMERA_MODEL_ESP32S3_EYE` DVP capture, native RGB565 vision, `:82/stream` MJPEG, and `0x02..0x03` UART frames |
| `-DKNEX_ENABLE_EDGE_SR` | `0` | `0` or `1` | Enables `INMP441` I2S + ESP-SR (`WakeNet9` + `MultiNet6`) offline voice E-STOP & drive leases |
| `-DKNEX_ENABLE_BLE_NUS` | `1` | `0` or `1` | Existing BLE GATT Nordic UART Service (`~72 KB` internal SRAM); disabled in camera/SR profiles |
| `-DKNEX_ENABLE_WIFI` | `1` | `0` or `1` | Existing SoftAP/STA HTTP `:80`, WS `:81`, TCP `:3333` (`~78 KB` internal SRAM); disabled in multimodal offline profile |
| `-DKNEX_SERIAL_BAUD` | `115200` | `115200` or `921600` | Preserves `js/esp32-client.js` & Python SDK compatibility; `921600` used when streaming `0x02..0x03` frames over UART0 |

### Mandatory Compile-Time `#error` Guards (`esp32_knex_bridge.ino`)

Per [resource-budget.js](../src/resource-budget.js), keeping free internal DMA SRAM `>= 64 KB` prevents Wi-Fi/GDMA/EspUsbHost starvation and cache panics:

```cpp
#if KNEX_ENABLE_EDGE_SR && KNEX_ENABLE_BLE_NUS
#error "KNEX_ENABLE_EDGE_SR=1 requires KNEX_ENABLE_BLE_NUS=0 to preserve >= 64 KB internal DMA SRAM."
#endif

#if KNEX_ENABLE_EDGE_CAMERA && KNEX_ENABLE_EDGE_SR && KNEX_ENABLE_WIFI
#error "All-on (Camera + ESP-SR + Wi-Fi) exceeds internal SRAM headroom; disable Wi-Fi (multimodal UART0) or disable one edge subsystem."
#endif
```

### Target PlatformIO Environment Matrix (`firmware/esp32_knex_bridge/platformio.ini`)

Configure shared `build_cache_dir = .pio/build_cache` and `-pipe` in `build_flags`, isolating feature flags in `build_src_flags` so framework/library `.o` files reuse across environments:

| PlatformIO Env | Camera | ESP-SR | Wi-Fi (`:80/:81/:82`) | BLE NUS | `KNEX_SERIAL_BAUD` | Partition CSV | Extra Flags |
| :--- | :---: | :---: | :---: | :---: | :---: | :--- | :--- |
| `esp32-s3-n16r8` *(default)* | `0` | `0` | `1` | `1` | `115200` | `partitions.csv` | *(Unchanged baseline)* |
| `esp32-s3-n16r8-camera` | `1` | `0` | `1` | `0` | `115200` | `partitions.csv` | `-DCAMERA_MODEL_ESP32S3_EYE` |
| `esp32-s3-n16r8-voice` | `0` | `1` | `1` | `0` | `115200` | `partitions_edge_sr.csv` | `-DEDGE_SR_I2S_SHIFT=14` |
| `esp32-s3-n16r8-multimodal` | `1` | `1` | `0` | `0` | `921600` | `partitions_edge_sr.csv` | `-DCAMERA_MODEL_ESP32S3_EYE -DEDGE_SR_I2S_SHIFT=14` |

---

## 2. Dual 16 MB Flash Partition Layouts

Production `firmware/esp32_knex_bridge/partitions.csv` places `spiffs` (LittleFS Web Studio) at `0x610000` (`2 MB`, currently holding 76 gzipped files totaling `865,058` bytes per `manifest.json`, leaving `> 1.1 MB` free) and `coredump` at `0xFF0000`. That leaves `0x810000..0xFEFFFF` (`~7.875 MB`) unallocated.

### Layout 1 — Baseline & Camera-Only (`partitions.csv`, Unchanged)

Used by `esp32-s3-n16r8` and `esp32-s3-n16r8-camera` (`KNEX_ENABLE_EDGE_SR=0`):

```csv
# Name,   Type, SubType, Offset,  Size, Flags
nvs,      data, nvs,     0x9000,  0x5000,
otadata,  data, ota,     0xe000,  0x2000,
app0,     app,  ota_0,   0x10000, 0x300000,
app1,     app,  ota_1,   0x310000,0x300000,
spiffs,   data, spiffs,  0x610000,0x200000,
coredump, data, coredump,0xFF0000,0x10000,
```

### Layout 2 — Opt-In Edge-SR (`partitions_edge_sr.csv`, New)

Used by `esp32-s3-n16r8-voice` and `esp32-s3-n16r8-multimodal` (`KNEX_ENABLE_EDGE_SR=1`). Keeps `app0`, `app1`, `spiffs` (`0x610000`), and `coredump` (`0xFF0000`) at identical offsets so existing `pio run -t uploadfs` LittleFS Web Studio images never shift, while adding a 4 MB `srmodels` partition at `0x810000`:

```csv
# Name,   Type, SubType, Offset,   Size, Flags
nvs,      data, nvs,     0x9000,   0x5000,
otadata,  data, ota,     0xe000,   0x2000,
app0,     app,  ota_0,   0x10000,  0x300000,
app1,     app,  ota_1,   0x310000, 0x300000,
spiffs,   data, spiffs,  0x610000, 0x200000,
srmodels, data, spiffs,  0x810000, 0x400000,
coredump, data, coredump,0xFF0000, 0x10000,
```

- **Flash `srmodels.bin` (`wn9_hiesp` + `mn6_en`/`mn7_en`):** `esptool.py --chip esp32s3 write_flash 0x810000 srmodels.bin`
- **Offset Note:** Standalone `esp32-edge/firmware/partitions_edge_16mb.csv` places `srmodels` at `0x310000` (single-app layout without `app1` OTA). Graduated `partitions_edge_sr.csv` moves `srmodels` to `0x810000` to preserve dual-OTA (`app0`/`app1`) and LittleFS (`0x610000`); `EdgeSrAudio` locates the partition dynamically by `"srmodels"` label, requiring no code change.

---

## 3. Firmware Integration Plan (`firmware/esp32_knex_bridge/`)

### Header Promotion Mapping

| Source Header (`esp32-edge/firmware/include/`) | Graduated Target (`firmware/esp32_knex_bridge/`) | Feature Guard |
| :--- | :--- | :--- |
| `edge_pinmap_s3_n16r8.h` | `edge_pinmap_s3_n16r8.h` | Always included (`static_assert` pin guards) |
| `edge_vision_core.h` | `edge_vision_core.h` | `#if KNEX_ENABLE_EDGE_CAMERA` |
| `edge_mjpeg_server.h` *(includes `esp_netif_init()` fix from `d685309`)* | `edge_mjpeg_server.h` | `#if KNEX_ENABLE_EDGE_CAMERA && KNEX_ENABLE_WIFI` |
| `edge_serial_frame.h` | `edge_serial_frame.h` | `#if KNEX_ENABLE_EDGE_CAMERA` |
| `edge_bridge_cmds.h` | `edge_bridge_cmds.h` | `#if KNEX_ENABLE_EDGE_CAMERA \|\| KNEX_ENABLE_EDGE_SR` |
| `edge_voice_intent.h` & `edge_sr_audio.h` | `edge_voice_intent.h` & `edge_sr_audio.h` | `#if KNEX_ENABLE_EDGE_SR` |

### Core Pinning, Task Priorities & Lock Hierarchy

1. **Core 0 (`usb_bridge_task` / `loop()`, prio `5`):** Owns `EspUsbHost` (`2A3A:03E8`), `:81` WebSocket `ws_poll_server()`, ASCII command parsing, `VoiceIntentController` deadman lease ticks, and motor HID dispatch (`send_hid_out_report`). Never acquires `g_camera_mutex`.
2. **Core 1 (`vision_worker_task`, prio `3`):** Owns `esp_camera` QVGA PSRAM framebuffers (`g_camera_mutex`), RGB565 blob/line/bbox servoing (publishing `VisionDriveResult` via standalone leaf `g_drive_mutex`), `EdgeMjpegServer::publish_jpeg()` (0-tick trylock into PSRAM slot), and `0x02..0x03` UART0 staging when `KNEX_SERIAL_BAUD >= 921600`.
3. **Core 1 (`EdgeMjpegServer` `mjpeg_82`, prio `2`):** Strictly lower priority than `vision_worker` and `usb_bridge`. Uses `SO_SNDTIMEO = 120 ms`, `SO_SNDBUF = 16 KB`, `TCP_NODELAY = 1`, `Access-Control-Allow-Origin: *`, and drops stalled clients after `3` consecutive timeouts without blocking `:81`.
4. **Core 1 (`EdgeSrAudio` `sr_feed` prio `5`, `sr_detect` prio `4`):** Zero I2S ISR callbacks (prevents PSRAM/flash cache panics during LittleFS/NVS writes). Always-on `MultiNet6` pushes stop IDs `12`/`13`/`14` to the **front** of `g_sr_event_queue` and verifies `>= 64 KB` internal SRAM after initialization (`sram_low` graceful disable on failure).

### Backward-Compatible Protocol, HTTP & Audio Offload Coexistence

- **Additive `STATUS` & `/api/esp32/status` Fields:** Preserve all existing keys (`"board"`, `"hid_ready"`, `"host_ok"`, `"client_ok"`, `"audio_offload"`, `"littlefs"`, `"ws_port"`, `"ap_ip"`, `"sta_ip"`) and append:
  - `"edge_camera": true|false`, `"edge_sr": true|false`, `"mjpeg_port": 82`, `"edge_armed": false|true`, `"edge_mode": "OFF|BLOB|LINE|BBOX"`, `"sram_free_kb": <uint>`.
- **Dry-Run Default & Command Extensions:** `EDGE_ARM 0|1`, `EDGE_MODE OFF|BLOB|LINE|BBOX`, `EDGE_COLOR RED|GREEN|BLUE|YELLOW` added inside `#if KNEX_ENABLE_EDGE_CAMERA || KNEX_ENABLE_EDGE_SR` in `handle_command_line()`. Firmware always boots **DISARMED (`edge_armed=false`)**; `EDGE_ARM 0` and un-waked voice stop immediately emit `'CB'` + zero `'II'` reports over USB-OTG.
- **Audio Offload (`esp32_audio_offload.h`) Coexistence:** `AUDIO_STAGE` allocates PCM/ADPCM scratch in OPI PSRAM (`8 MB`), leaving plenty of headroom alongside QVGA camera buffers (`~180 KB`) and ESP-SR models (`~3.1 MB` PSRAM) while keeping internal SRAM `>= 64 KB`.

---

## 4. Live Hardware Dock FPV Integration Plan (`index.html`, `js/esp32-client.js`, `js/app.js`)

### Capability-Gated Discovery & DOM Placement

Follow the existing pattern of `syncEsp32AudioOffloadUi()` in [js/app.js](../../js/app.js):
- On connect, `KnexEsp32Client` inspects the `STATUS` JSON payload (and `/api/esp32/status` when hosted on-chip).
- `#dockEdgeFpvCard` stays `.hidden` by default and reveals **only** when `edge_camera === true`—preserving zero UI clutter for standard ESP32 bridges, WebHID, or Studio-only sessions.
- Placed inside `#liveHardwareDock` -> `#dockBrickView` ([index.html](../../index.html#L1614-L1783)) directly above `#dockMiniScopeContainer`:
  - Collapsible header + `#dockFpvMetricsBadge` (`FPS • KB/s • P95 ms` powered by graduated `StreamMetricsTracker` from [stream-metrics.js](../src/stream-metrics.js)).
  - `<canvas id="dockFpvCanvas" width="320" height="240">` rendering decoded JPEG frames + `DetectionBox` overlays.
  - Mode selector (`OFF` / `BLOB` / `LINE` / `BBOX`), color picker, **DISARMED-by-default** arm toggle (`EDGE_ARM 0|1`), and dedicated **FPV E-STOP** button (`EDGE_ARM 0` + `'CB'` + zero `'II'`).

### Transport Wiring (`js/esp32-client.js`)

1. **Wi-Fi (`esp32-ws`):** Derive `http://<ws-host>:82/stream` from `#esp32WsUrlInput` (or `window.location.hostname` when served from LittleFS SoftAP). Stream via graduated `MjpegStreamParser.consumeReadableStream` ([mjpeg-stream-parser.js](../src/mjpeg-stream-parser.js)) with busy-flag latest-frame coalescing (`createImageBitmap` -> canvas draw) so slow UI renders drop stale frames instead of queueing TCP backpressure onto `:81`.
2. **USB-UART (`esp32-serial` at opt-in `921600`):** Insert graduated `SerialStreamDemuxer` ([serial-frame-codec.js](../src/serial-frame-codec.js)) ahead of `TextDecoder` inside `_startSerialReadLoop()` when binary vision framing is enabled, dispatching `0x02..0x03` `{ boxes, jpegBytes }` callbacks while forwarding ASCII `RX`/`STATUS`/`OK`/`HID READY` lines unmodified to `_handleLine()`.

### LittleFS Asset Budget & Build Sync Sequence

- Projected gzipped JS/CSS additions (`StreamMetricsTracker` + `MjpegStreamParser` + `SerialStreamDemuxer` + Dock FPV wiring): **`< 12 KB` gzipped** (total LittleFS image stays `< 880 KB` inside the `2 MB` `spiffs` partition).
- Mandatory post-edit verification sequence whenever Studio files change:
  1. `python tools/sync_web_assets.py` (syncs root -> `python/knexflow_library/web/` & `android/app/src/main/assets/web/`)
  2. `python tools/build_esp32_web_fs.py` (rebuilds `firmware/esp32_knex_bridge/data/w/*.gz`, `web_fs_routes.h`, `manifest.json`)
  3. `python tools/sync_web_assets.py --check`
  4. `python tools/build_esp32_web_fs.py --check`
  5. `python tools/test_all.py`

---

## 5. Staged Rollout, Sign-Off Gates & Rollback Plan

### Pre-Promotion Sign-Off Checklist

- [x] **Stage A Vision-Only Bench Soak (`ESP32-S3 + OV2640`):** Passed on `COM6` (`minFreeInternalSramKb = 231 KB`, `p95UsbLoopMs = 0.06 ms`, `0` crashes across `599.94 s`).
- [x] **Stage B Full Graduation Soak (`+ K'NEX 2A3A:03E8` + `:81`/`:82`):** Passed on `COM6` + STA `<lan-ip>` (`usb_ok=1`, `0` disconnects, `max_usb_tick_us = 601 us <= 5000 us`, `ws_min = 3.43 ms`, clean 3-timeout eviction under 50 Hz :81 load; 2-hop router LAN P95 tracks idle baseline; 1-hop SoftAP `192.168.4.1` restored).
- [ ] **Stage C Voice / Multimodal Soak (`+ INMP441`):** PENDING (held pending INMP441 hardware availability).
- [ ] **Explicit User Sign-Off:** User approves promotion out of `esp32-edge/` into tracked repository files.

### Phased Promotion Sequence (3 Isolated PRs)

1. **PR 1 — Feature-Flagged Camera & `:82` Firmware (`firmware/esp32_knex_bridge/`):** Promote `edge_pinmap_s3_n16r8.h`, `edge_vision_core.h`, `edge_mjpeg_server.h`, `edge_serial_frame.h`, and `edge_bridge_cmds.h` behind `-DKNEX_ENABLE_EDGE_CAMERA=0` and add `env:esp32-s3-n16r8-camera`. Verify default `pio run -d firmware/esp32_knex_bridge` and `pio run -d firmware/esp32_knex_bridge -e esp32-s3-n16r8-camera -j 12`.
2. **PR 2 — Live Hardware Dock FPV UI & Synced Web Assets (`index.html`, `js/`):** Promote `MjpegStreamParser`, `SerialStreamDemuxer`, `StreamMetricsTracker`, and `#dockEdgeFpvCard`; run `sync_web_assets.py`, `build_esp32_web_fs.py`, and `tools/test_all.py`.
3. **PR 3 — Opt-In ESP-SR Voice & `partitions_edge_sr.csv` (after Stage C):** Promote `edge_voice_intent.h` + `edge_sr_audio.h` behind `-DKNEX_ENABLE_EDGE_SR=0`, add `partitions_edge_sr.csv`, and wire `esp32-edge/tests/*.test.js` into `tools/test_all.py` alongside `cad-viewer/tests`.

### Rollback Strategy

Because all new capabilities compile out (`=0`) in `env:esp32-s3-n16r8` and `partitions.csv` remains untouched, rolling back a graduated feature only requires building the default `esp32-s3-n16r8` environment or toggling the compile flag back to `0`—no flash re-partitioning or LittleFS re-addressing is needed for existing hardware.
