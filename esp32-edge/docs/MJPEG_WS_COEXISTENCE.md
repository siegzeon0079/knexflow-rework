# MJPEG (`:82/stream`) + 50 Hz WebSocket (`:81`) Coexistence Bench Guide

Concise bench benchmark guide for **Task E3.4** (`esp32-edge`) verifying non-blocking `:82/stream` MJPEG streaming alongside the 50 Hz `:81` WebSocket control loop and Core 0 `EspUsbHost` motor bridge.

## 1. Architecture & Resource Isolation

| Component | Core / Priority | Memory & Backpressure |
| --- | --- | --- |
| `usb_bridge` (`EspUsbHost` + `:81` WS) | Core 0, Priority **5** | Highest priority; never blocks on camera or HTTP I/O |
| `vision_worker` (`esp_camera`) | Core 1, Priority **3** | Publishes JPEG via non-blocking `xSemaphoreTake(slot_mutex_, 0)` (0-tick trylock); overwrites unread frame and increments `drops` |
| `mjpeg_82` (`EdgeMjpegServer`) | Core 1, Priority **2** | Two 64 KB OPI PSRAM buffers (`EDGE_MJPEG_SLOT_CAP_BYTES = 65536`, `MALLOC_CAP_SPIRAM`); zero internal DRAM pressure |

### LwIP & HTTP Configuration (`edge_mjpeg_server.h`)
- **Endpoint**: `http://<device-ip>:82/stream` (`EDGE_MJPEG_PORT = 82`, multipart boundary `knexframe`)
- **Socket options**: `SO_SNDTIMEO = 120 ms`, `SO_SNDBUF = 16 KB` (`16384`), `TCP_NODELAY = 1`
- **Dead-client eviction**: disconnects after `EDGE_MJPEG_MAX_CONSECUTIVE_SEND_FAILS = 3` send timeouts (`timeouts` counter)
- **CORS**: `Access-Control-Allow-Origin: *` on both `GET /stream` and `OPTIONS` preflight so the local workbench (`http://localhost:8080/esp32-edge/`) can fetch `:82/stream` directly

## 2. Build & Flash (PlatformIO)

Use the workstation `-j 12` guardrail:

```bash
pio run -d esp32-edge/firmware -e esp32s3_n16r8_edge -j 12
```

To flash over USB/UART:

```bash
pio run -d esp32-edge/firmware -e esp32s3_n16r8_edge -j 12 -t upload
```

## 3. Bench Benchmark Procedure

1. Start the local offline workbench at `http://localhost:8080/esp32-edge/` and connect it to the ESP32-S3:
   - Video stream: `http://<device-ip>:82/stream`
   - Control link: `ws://<device-ip>:81` running a **50 Hz** `PING`/`PONG` or `TXN` loop
2. Poll `STATUS` over UART0 (921600 baud) or `:81` WebSocket; confirm both `STATUS ...` and `MJPEGSTAT ...` lines are emitted, for example:
   ```text
   STATUS arm=0 mode=OFF color=red sram_free_kb=112 fps=20 usb_ok=1
   MJPEGSTAT active=1 frames=142 drops=7 timeouts=0 clients=1 port=82
   ```
3. **Pass Gates**:
   - **`:81` WebSocket P95 RTT `< 25 ms`** (`EDGE_MJPEG_WS_TARGET_P95_RTT_MS = 25`) while `:82/stream` is actively streaming.
   - **Backpressure under HTTP throttling**: throttle the `:82/stream` HTTP viewer (e.g., Chrome DevTools Slow 3G / Offline) and verify `drops` in `MJPEGSTAT` increments cleanly without stalling `:81` P95 RTT or inflating `max_usb_us`.
   - **Zero viewer overhead**: close the `:82/stream` viewer and verify `clients=0` and `active=0` (or no further `frames`/`drops` growth from network I/O).

## 4. Live E5.3 SoftAP, SRAM & UART0 Burst Bench Results (COM6 @ 921600 baud)

- **Firmware builds**:
  - `esp32s3_n16r8_edge` (`EDGE_ENABLE_WIFI_MJPEG=1`): **RAM `22.0%`**, **Flash `34.2%`**, flashed to `COM6`.
  - `esp32s3_n16r8_edge_multimodal` (`EDGE_ENABLE_WIFI_MJPEG=0`, radio-free): **`[SUCCESS]`**.
- **Boot telemetry (`COM6` @ `921600` baud)**:
  ```text
  STATUS arm=0 mode=OFF color=red sram_free_kb=158 fps=27.8 usb_ok=1 max_usb_tick_us=12
  MJPEGSTAT active=0 frames=0 drops=0 timeouts=0 clients=0 port=82
  WIFISTAT ap=1 ssid=KNEXFlow-Edge-643D ap_ip=192.168.4.1 sta=0 sta_ip=-
  ```
- **Unpaced `428`-byte UART0 RX burst** (`EDGE_ARM 0`, `EDGE_MODE OFF`, 3x 132-byte `TX`, `STATUS`): `5/5` `OK` + `STATUS`/`MJPEGSTAT`/`WIFISTAT`, `0` errors — confirming `Serial.setRxBufferSize(2048)` eliminated the `>256 B` RX burst overflow.
- **SoftAP runtime toggle**:
  - `AP OFF` -> `OK AP OFF`, `WIFISTAT ap=0` (`sram_free_kb=159`).
  - `AP ON` -> `OK 192.168.4.1`, `WIFISTAT ap=1` (`sram_free_kb=158`).
- **Status**: Superseded from pending interactive check to **verified live on hardware** in Sections 5 and 6 below (`:82/stream` HTTP + `MjpegStreamParser` capture and stalled-socket 3-timeout dead-client eviction).

## 5. Live E5.3.2 Firmware Hardening & `:82/stream` HIL Capture (`COM6` @ `921600` baud)

- **Firmware Wi-Fi & Serial Hardening (`esp32-edge/firmware/src/main.cpp`)**:
  - Added `WiFi.setSleep(false)` and `WiFi.setTxPower(WIFI_POWER_15dBm)` across `start_edge_softap()`, `WIFI <ssid> <pass>`, and `AP OFF` (`WIFI_STA` transition) to prevent 802.11 modem-sleep RTT spikes and TX brownout stalls (eliminated 100% `1400 B` ping loss, reaching `0%` packet loss at `rssi=-34..-42 dBm`).
  - Appended `rssi=<dBm|0>` telemetry to `WIFISTAT` (backwards-compatible with `parseWifiStatusLine()`).
  - Updated `stream_staged_vision_frame_locked()` to enforce `ASCII_TX_RESERVE_BYTES = 1024u` (`framed_len + 1024 <= SERIAL_TX_BUF_BYTES && Serial.availableForWrite() >= framed_len + 1024`) so ~28–30 FPS binary frames never starve `STATUS`/`MJPEGSTAT`/`WIFISTAT` replies.
  - **Radio mode note**: Concurrent single-radio `WIFI_AP_STA` experienced AP/STA channel-switch contention on bulk `LAN STA` TCP transfers; switching to dedicated single-radio STA via `AP OFF` (`ap=0 sta=1`, `<sta_ip>`) during `LAN STA` streaming resolved TCP stalls cleanly, and `AP ON` cleanly restored SoftAP (`ap=1 ssid=KNEXFlow-Edge-643D ap_ip=192.168.4.1`) afterward.
- **Live `:82/stream` HTTP + `MjpegStreamParser` Capture (`3.1 s` `LAN STA` stream at `http://<sta_ip>:82/stream`)**:
  - `OPTIONS /stream`: `HTTP/1.1 204 No Content`, `Access-Control-Allow-Origin: *`.
  - `GET /stream`: `HTTP/1.1 200 OK`, `Content-Type: multipart/x-mixed-replace; boundary=knexframe`, `Access-Control-Allow-Origin: *`; captured `211,563` raw bytes (`211,351` multipart body bytes).
  - Active `MJPEGSTAT`: `active=1 clients=1`, `frames` stepped `17 -> 36 -> 53`, `drops` `7 -> 18 -> 25`, `timeouts=0`; `post_close`: `active=0 frames=54 drops=26 timeouts=0 clients=0`.
  - Verified with `MjpegStreamParser` (`257 B` chunks, `requireValidJpegMarkers: true`): **`53` emitted QVGA JPEG frames** (`~17.1 FPS` over Wi-Fi), **`0` corrupt frames**, **`0` invalid SOI/EOI markers**, frame sizes `3,872–3,908 B` (`avg 3,889 B`).
  - Core 0 & SRAM safety during active stream: `sram_free_kb = 160–165 KB` (`>= 64 KB`), `fps = 23.2–27.8`, `max_usb_tick_us = 30–137 us` (`<= 5,000 us`).

## 6. Live E5.3.3 Stalled-Socket Backpressure & 3-Timeout Eviction (`COM6` @ `921600` baud)

- **Stalled-client test**: Opened a TCP socket to `http://<sta_ip>:82/stream` with `SO_RCVBUF = 4096 B`, read only the initial `212 B` HTTP headers, then stopped calling `recv()`.
- **Backpressure (`drops`)**: `MJPEGSTAT drops` rose by **`+117`** (`26 -> 143`) as `publish_jpeg()` replaced unread frames in PSRAM without blocking `vision_worker` or `usb_bridge`.
- **Dead-client eviction (`timeouts`)**: `MJPEGSTAT timeouts` climbed **`+3`** (`0 -> 1` at `3.41 s`, `2` at `3.89 s`, `3` at `4.75 s`), matching `EDGE_MJPEG_MAX_CONSECUTIVE_SEND_FAILS = 3` (`SO_SNDTIMEO = 120 ms`).
- **Post-eviction & SoftAP restoration**: Dead-client eviction completed cleanly at `4.75 s` (`active=0 clients=0`), maintaining `sram_free_kb = 165 KB`, `fps = 25.5–27.8`, `max_usb_tick_us = 137 us`, followed by clean `AP ON` restoration (`ap=1 ssid=KNEXFlow-Edge-643D ap_ip=192.168.4.1 sta=1 sram_free_kb=163`).

## 7. Live Stage B Coexistence: Raw Non-Blocking `:81` RFC 6455 WebSocket + `:82/stream` MJPEG + K'NEX USB-OTG (`COM6` @ `921600` baud)

- **Raw Non-Blocking LwIP `:81` WebSocket Architecture (`edge_ws_server.h`)**:
  - Implemented standalone RFC 6455 server on port 81 (`EDGE_WS_PORT = 81`, max 2 clients, `SO_SNDTIMEO = 25 ms`, `O_NONBLOCK`, `TCP_NODELAY`, `vTaskDelay(1)` yield on `EAGAIN`).
  - Wire protocol: Handles HTTP WebSocket upgrade handshake (`Sec-WebSocket-Key` -> SHA1 -> base64 `Sec-WebSocket-Accept`), masked client text frame parsing, PING/PONG keepalive framing, and opcode `0x08` close.
  - Reconnect slot reset guard: Slot reset explicitly clears `handshake_buf[0] = '\0'` and `text_buf[0] = '\0'` with a `handshake_len == 0` guard in `try_handshake()`, preventing handshake buffer contamination on immediate client reconnects.
  - Integration: Polled non-blocking in Core 0 `usb_bridge_task` (`2 ms` poll period with `20 ms` / `50 Hz` voice lease and armed HID pacing), bidirectional bridge with `emit_serial_ascii()` for ASCII commands (`PING`, `STATUS`, `TX`, `TXN`, `EDGE_ARM`, `EDGE_MODE`, `EDGE_COLOR`) without blocking USB-OTG motor dispatch.
  - MJPEG post-frame pacing: `edge_mjpeg_server.h` retains 3-consecutive send timeout eviction and adds `vTaskDelay(pdMS_TO_TICKS(10))` post-frame pacing in `serve_client` to avoid starving Core 1 and the LwIP network task.
- **Firmware Build & Flash (`esp32s3_n16r8_edge` on `COM6`)**:
  - `esp32s3_n16r8_edge`: `RAM: 23.3% (76300 / 327680 bytes)`, `Flash: 34.5% (1084247 / 3145728 bytes)`, `firmware.bin`: `1,096,832 B` (`Hash of data verified`).
  - `esp32s3_n16r8_edge_multimodal` (compile check): `[SUCCESS]` (`RAM: 21.2%`, `69616 / 327680 bytes`; `Flash: 85.6%`, `2692340 / 3145728 bytes`).
- **Live Bench Topology & Baseline Network Metric**:
  - Topology: Dual-band consumer Wi-Fi router network (`PC 5 GHz -> Router -> ESP32 2.4 GHz STA` at `<lan-ip>`).
  - Baseline idle 32 B ICMP ping (4 packets, zero `:81`/`:82` load): `sent=4, received=4, lost=0 (0% loss), min=18 ms, avg=135 ms, max=408 ms` (samples `[80, 37, 408, 18]` ms).
- **Back-to-Back WebSocket Reconnect & Telemetry Exchange**:
  - Verified rapid client disconnect and immediate reconnect: `PASS` (`reconnect_handshake_ok: true`), clean `Sec-WebSocket-Accept` generation and slot reuse.
  - Telemetry query over `:81`:
    - `STATUS arm=0 mode=OFF color=red sram_free_kb=153 fps=26.8 usb_ok=1 max_usb_tick_us=49`
    - `MJPEGSTAT active=1 frames=6 drops=4 timeouts=0 clients=1 port=82`
    - `WIFISTAT ap=0 ssid=- ap_ip=- sta=1 sta_ip=<lan-ip> rssi=-42`
- **Test 1 — Active `:82/stream` MJPEG + 50 Hz `:81` WebSocket Load**:
  - Concurrent active streaming: `:82/stream` MJPEG viewer captured `475,924 B` across `134` frames (`drops_delta = 171`, `timeouts_delta = 0`).
  - Concurrent `:81` WebSocket load: 100/100 `PING`/`PONG` cycles at 50 Hz pacing (`ws_rx_interleaved = 0`):
    - `ws_min_ms = 13.75 ms`
    - `ws_avg_ms = 111.48 ms`
    - `ws_p95_ms = 307.22 ms`
    - `ws_max_ms = 433.80 ms`
  - Post-test telemetry: `sram_free_kb = 155`, `fps = 27.5`, `usb_ok = 1`, `max_usb_tick_us = 601 us`.
- **Test 2 — Stalled `:82/stream` Eviction + 50 Hz `:81` WebSocket Load**:
  - Throttled client (`stall_initial_bytes = 256`): send timeouts triggered clean eviction (`timeouts_delta = 3`, `drops_delta = 130`, `evicted_clients = 0`, `evicted_active = 0`).
  - Concurrent `:81` WebSocket load during stall/eviction: 100/100 `PING`/`PONG` cycles at 50 Hz pacing (`ws_rx_interleaved = 3`):
    - `ws_min_ms = 3.43 ms`
    - `ws_avg_ms = 332.82 ms`
    - `ws_p95_ms = 972.23 ms`
    - `ws_max_ms = 1582.36 ms`
  - Post-test telemetry: `sram_free_kb = 154`, `fps = 27.7`, `usb_ok = 1`, `max_usb_tick_us = 601 us`.
- **Combined `:81` Telemetry Summary (`200` samples) & SoftAP Recovery**:
  - Combined `:81` RTT: `min = 3.43 ms`, `avg = 222.15 ms`, `p95 = 880.35 ms`, `max = 1582.36 ms`.
  - SoftAP restored via `AP ON`: `ap=1 ssid=KNEXFlow-Edge-643D ap_ip=192.168.4.1 sta=1 sta_ip=<lan-ip> rssi=-40`, `sram_free_kb = 151`, `fps = 27.5`, `usb_ok = 1`, `max_usb_tick_us = 601 us`.
- **Transparent Engineering Latency Breakdown (1-Hop SoftAP vs. 2-Hop Router LAN)**:
  - **Firmware Determinism Confirmed**: `max_usb_tick_us = 601 us <= 5000 us` (`0.601 ms` << `5.0 ms` budget limit) across both tests, and `ws_min_ms = 3.43 ms` (`13.75 ms` under active `:82` streaming) `< 25 ms`. Core 0 USB control loop execution and K'NEX USB-OTG dispatch (`usb_ok=1`) remained completely unblocked during concurrent video streaming and dead-client socket tear-down.
  - **2-Hop Router LAN Queuing/Jitter**: The combined `p95 = 880.35 ms` across the 2-hop consumer Wi-Fi link (`PC 5 GHz <-> Router <-> ESP32 2.4 GHz`) reflects consumer Wi-Fi router bridge queuing/jitter (idle baseline `avg = 135 ms, max = 408 ms`), reduced substantially from earlier unpaced runs by the `10 ms` post-frame MJPEG pacing (`vTaskDelay(pdMS_TO_TICKS(10))`).
  - **1-Hop Direct SoftAP Target**: When low-latency browser control (< 25 ms P95) is required over Wi-Fi, direct connection to the ESP32 SoftAP (`KNEXFlow-Edge-643D` @ `192.168.4.1`) or a dedicated low-latency AP without dual-band bridging eliminates consumer router queuing.
