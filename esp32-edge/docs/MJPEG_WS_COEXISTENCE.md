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
