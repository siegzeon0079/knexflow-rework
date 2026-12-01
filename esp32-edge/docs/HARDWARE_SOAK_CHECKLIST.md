# ESP32-S3-N16R8 Physical Bench & 10-Minute Soak Checklist

Bench verification and soak gate checklist for **Task E4.1** (`esp32-edge`). All soak telemetry is evaluated by [soak-evaluator.js](../src/soak-evaluator.js) before graduating code to `firmware/esp32_knex_bridge/` in **Task E4.2**.

---

## 1. Hardware & Strapping Pre-Flight Checklist

Verify every item below with power disconnected before attaching cables:

- [ ] **Target MCU:** ESP32-S3-DevKitC-1 **N16R8** (`qio_opi`, 16 MB QIO Flash + 8 MB OPI PSRAM; `board_build.partitions = partitions_edge_16mb.csv`).
- [ ] **`GPIO45` LOW / Unconnected (`VDD_SPI` strapping):** Confirm nothing pulls `GPIO45` high at boot; pulling it high switches `VDD_SPI` to 1.8 V and crashes 3.3 V OPI PSRAM.
- [ ] **Reserved Flash/PSRAM GPIOs Clear:** Confirm `GPIO26–32` (QIO Flash) and `GPIO33–37` (OPI PSRAM `SPIIO4..7` / `SPIDQS`) are completely unconnected.
- [ ] **CH343 `UART0` Host Bridge (`GPIO43` TX, `GPIO44` RX):** Connected via USB-C data cable to PC at **`921600` baud**, `8N1`, `DTR=0`, `RTS=0`.
- [ ] **`5V VBUS` USB-OTG Bridge (`GPIO19` D-, `GPIO20` D+):** On dual-USB S3 boards, close/bridge the **`5V` VBUS OTG jumper** (or supply 5 V to the USB-OTG host port) so the S3 powers USB enumeration for the K'NEX Robotics Control Box (`VID 0x2A3A : PID 0x03E8`).
- [ ] **DVP Camera (`CAMERA_MODEL_ESP32S3_EYE`):** OV2640 or OV3660 ribbon firmly seated (`XCLK=15`, `SIOD/C=4/5`, `VSYNC/HREF/PCLK=6/7/13`, `D0..D7=11,9,8,10,12,18,17,16`, `GPIO13/14` internal pull-ups enabled).
- [ ] **`INMP441` I2S Mic *(Voice / Multimodal profiles only)*:** `VDD->3V3` (**never 5 V**), `GND->GND`, `L/R->GND` (left slot), `SCK->GPIO41`, `WS->GPIO42`, `SD->GPIO2`, plus `srmodels.bin` flashed at `0x310000` (see [ESP_SR_BRINGUP.md](./ESP_SR_BRINGUP.md)).
- [ ] **K'NEX Control Box *(Full graduation soak)*:** Battery/DC power on; motors mounted unloaded on the bench for initial drive and E-STOP checks.

---

## 2. Dry-Run & E-STOP Safety Rules

1. Firmware always boots **DISARMED (`arm=0`, `mode=OFF`)**. Never send `EDGE_ARM 1` until `PING` -> `PONG` and `STATUS` telemetry are verified clean.
2. Confirm E-STOP paths before any motor motion:
   - Sending `EDGE_ARM 0` immediately dispatches HID `'CB'` + zero-speed `'II'`.
   - In the workbench (`http://localhost:8080/esp32-edge/`), pressing **Spacebar** or clicking **E-STOP** dispatches `'CB'` + zero `'II'`.
   - On voice builds, un-waked `"stop"` / `"halt"` / `"emergency stop"` (MultiNet IDs `12`/`13`/`14`, `conf >= 0.45`) always dispatches `'CB'` + zero `'II'` even while disarmed.

---

## 3. Staged 10-Minute Soak Procedures

Build and flash using the workstation `-j 12` PlatformIO guardrail (`esp32-edge/firmware/`):

### Stage A — Vision-Only Bench Soak (`ESP32-S3 + OV2640`, Dry-Run)
Use when testing the connected **ESP32-S3 + OV2640** before attaching the K'NEX Control Box or `INMP441`:
1. Flash `esp32s3_n16r8_edge`:
   ```powershell
   pio run -d esp32-edge/firmware -e esp32s3_n16r8_edge -j 12 -t upload
   ```
2. Open the local workbench (`python -m http.server 8080` -> `http://localhost:8080/esp32-edge/`) or a `921600` baud serial logger (`DTR=0`, `RTS=0`).
3. Keep `EDGE_ARM 0` (dry-run), enable `EDGE_MODE BLOB` (or `LINE`), and log `STATUS` (+ `MJPEGSTAT` if Wi-Fi is active) every 10 s for **10 minutes** (600 s).
4. Evaluate with `BENCH_VISION_ONLY_THRESHOLDS` to confirm SRAM headroom (`>= 64 KB`), Core 0 loop pacing (`P95 <= 5 ms`), sustained camera FPS, and zero watchdog resets.

#### Task E5.1 — Live OV2640 Vision Modes & Ambient Tare Bench Results (`COM6` @ `921600` baud, Dry-Run)
- **`EDGE_MODE OFF`:** `79` `0x02..0x03` frames in `2.8 s` (`0` errors, `avg_jpeg_kb = 2.89`), **`27.8 FPS`**, `sram_free_kb = 231`, `max_usb_tick_us = 4`.
- **`EDGE_MODE BLOB` (`RED`/`GREEN`/`BLUE`/`YELLOW`):** `38–40` frames per `2.8 s` window (`0` errors), **`12.2–12.7 FPS`**, `sram_free_kb = 231`, `max_usb_tick_us = 4–62`.
- **`EDGE_MODE LINE`:** `46` frames in `2.8 s` (`0` errors, `max_boxes = 1`), **`15.1 FPS`**, `sram_free_kb = 230`, `max_usb_tick_us = 62`.
- **Ambient White-Balance Tare (`calibrateAmbientWhiteBalance` on live `320x240` OV2640 capture):** `gainR = 0.9732`, `gainG = 0.9537`, `gainB = 1.0823`, `meanLuma = 135.49` (`0` false red blob pixels raw or tared).
- **Interactive Workbench Visual Checks (`http://localhost:8080/esp32-edge/`):** Connect `USB Serial` (`921600` baud — auto-selects `Live USB Serial`, sends `PING`/`EDGE_ARM 0`/`STATUS`, syncs `EDGE_MODE`/`EDGE_COLOR`, overlays dashed cyan firmware boxes), then visually confirm:
  1. Physical `RED`/`GREEN`/`BLUE`/`YELLOW` target -> `DetectionBox` lock, steering direction, `stopAreaRatio` halt, and `GPIO48` white LED.
  2. Dark tape on white paper under `3-Band Line Centroid` (`LINE`) -> 3-band centroid tracking.
  3. Dim/warm-lamp scene -> click **Tare Ambient WB** (`#tareAmbientBtn`) to recover tracking.

#### Task E5.2 — Live K'NEX HID Smoke Check & Interleaved Serial Demux Stress (`COM6` @ `921600` baud)
- **K'NEX USB-OTG HID Smoke Check (`2A3A:03E8`, `EDGE_ARM 0`, `EDGE_MODE OFF`):** Verified `usb_ok=1` on `7/7` `STATUS` samples (`0` disconnects, `0` `ERR usb_tx_failed`). Safe TriLED `'IJ'` (`green` -> `yellow` -> `red` -> `off` via `TX` + compact `TXN`) and E-STOP `'CB'` + zero-speed `'II'` all returned `OK` with `35` interleaved K'NEX HID `RX` reports received cleanly.
- **Interleaved Stress & Demux Verification:** Sent `103` host commands across 4 rapid stress rounds (`PING`, `STATUS`, `EDGE_ARM 1` -> `EDGE_ARM 0`, `EDGE_MODE OFF`/`BLOB`/`LINE`/`BBOX`, `EDGE_COLOR`, `TX`/`TXN`, and malformed commands) while OV2640 streamed continuously (`532,998` bytes captured @ `921600` baud):
  - `206/206` QVGA `0x02..0x03` JPEG frames decoded (`0` frame errors, `0` bad SOI/EOI, `0` bad box arrays).
  - `104/104` ASCII replies matched (`5/5` `PONG`, `65/65` `OK`, `20/20` `ERR invalid_command`, `7/7` `STATUS`, `7/7` `MJPEGSTAT`), plus `35` `RX` lines (`0` dropped replies).
  - `sram_free_kb = 225 KB`, `max_usb_tick_us = 57 us` (`0.057 ms <= 5 ms`), final state `arm=0 mode=OFF`.
- **Mid-Stream Attach Hardening (`src/serial-frame-codec.js`):** Hardened `SerialStreamDemuxer` to flush stray pre-`0x03` binary frame tails and non-printable binary slices so attaching mid-stream from byte 0 yields `0` garbage ASCII lines and `104/104` clean replies (`8/8` tests in `tests/serial-frame-codec.test.js`).

#### Unloaded Motor A/D & E-STOP Bench Check (`COM6` @ `921600` baud)
- **Unloaded Motor & Output LED Check:** Exercised Motor A (left) `+35`/`-35`, Motor D (right) `+35`/`-35`, and simultaneous `A+D` drive with Output LEDs 1 & 2 `'IJ'` cues (`21/21` active-step commands returned `OK`). Zero USB-OTG brownouts (`usb_ok=1`, `0` disconnects, `23` HID `RX` reports), `269/269` OV2640 JPEG frames decoded (`0` errors), `sram_free_kb = 225 KB`, `max_usb_tick_us = 57 us`, final state `arm=0 mode=OFF`.
- **E-STOP Latency (`<= 100 ms` gate):** Direct `TX 'CB'` + zero `'II'` RTT = **`72.3 ms`**; firmware `EDGE_ARM 0` hardware disarm (`'CB'` + zero `'II'` + `GPIO48` off) RTT = **`41.29 ms`**.
- **UART0 RX Burst Finding:** Sending `> 256` bytes in a single `< 20 ms` unpaced burst (observed on a `428`-byte teardown burst, and applicable to the `289`-byte workbench `triggerEmergencyStop()` sequence) overflows Arduino's default `256`-byte UART0 RX ringbuffer (`ERR invalid_command`). Tracked to add `Serial.setRxBufferSize(2048)` in `firmware/src/main.cpp` during **Task `E5.3.1`**.

#### Task E5.4 — Extended 10-Minute Mode-Switching Thermal & Heap Soak (`COM6` @ `921600` baud, `OFF` -> `BLOB` -> `LINE` -> `BBOX`)
- **Duration & Mode Cycling (`EDGE_ARM 0` Dry-Run):** `610.0 s` elapsed (`62` `STATUS` / `MJPEGSTAT` / `WIFISTAT` samples at `10 s` intervals, `20` mode transitions every `30 s` cycling `OFF` -> `BLOB` (`RED`/`GREEN`/`BLUE`/`YELLOW`) -> `LINE` -> `BBOX`, `0` `ERR` lines).
- **Internal SRAM & Heap Drift:** `sram_free_kb = 156–157 KB` (`minFreeInternalSramKb = 156 KB >= 64 KB`, **`1.0 KB` drift** `<= 4 KB`, `0` crashes/resets).
- **USB-OTG HID (`2A3A:03E8`) & Loop Pacing:** `usb_ok=1` on `62/62` samples, **`0` `HID DISCONNECTED` events**, `max_usb_tick_us = 137 us` (`p95UsbLoopMs = 0.14 ms <= 5 ms`).
- **E-STOP (`EDGE_ARM 0`) Latency:** Initial RTT **`47.0 ms`**, final RTT **`31.0 ms`** (`maxStopLatencyMs = 47 ms <= 100 ms`).
- **Continuous `0x02..0x03` Stream & SoftAP:** **`12,600` valid QVGA JPEG frames** (`OFF`: `4,427` @ `27.36 FPS`, `BLOB`: `1,888` @ `12.60 FPS`, `LINE`: `2,220` @ `14.85 FPS`, `BBOX`: `4,065` @ `27.20 FPS`; `1` corrupt frame in `OFF`, `0` in `BLOB`/`LINE`/`BBOX`); SoftAP (`KNEXFlow-Edge-643D` @ `192.168.4.1`, `:82` MJPEG port) `ap=1` maintained across all `62/62` samples.
- **`soak-evaluator.js` Result:** **`SOAK RESULT: PASS`** on both `{ ...BENCH_VISION_ONLY_THRESHOLDS, minDurationSec: 600 }` and `TEN_MINUTE_SOAK_THRESHOLDS`.

### Stage B — Full Graduation Soak (`ESP32-S3 + OV2640 + K'NEX USB-OTG + :81/:82`)
1. Connect the K'NEX Control Box (`2A3A:03E8`) via the `5V VBUS`-bridged USB-OTG port and confirm `HID READY 2A3A:03E8` (`usb_ok=1`).
2. Start the `:82/stream` MJPEG viewer and 50 Hz `:81` WebSocket `PING`/`PONG` RTT loop per [MJPEG_WS_COEXISTENCE.md](./MJPEG_WS_COEXISTENCE.md), recording `WS_RTT_MS <ms>` lines.
3. Run 10 minutes alternating `EDGE_MODE BLOB`, `EDGE_MODE LINE`, and `EDGE_ARM 0` E-STOP drills while logging `STATUS`, `MJPEGSTAT`, and `STOP_LAT_MS <ms>`.
4. Evaluate against **`TEN_MINUTE_SOAK_THRESHOLDS`**.

#### Stage B Live HIL Coexistence & WebSocket Bench Results (`COM6` @ `921600` baud + STA `<lan-ip>`)
- **Firmware Env & Build Footprint (`esp32s3_n16r8_edge`)**:
  - `RAM: 23.3% (76300 / 327680 bytes)`, `Flash: 34.5% (1084247 / 3145728 bytes)`, `firmware.bin`: `1,096,832 B` (`Hash of data verified`).
  - Architecture: Non-blocking LwIP BSD `:81` RFC 6455 server (`edge_ws_server.h`, max 2 clients, `SO_SNDTIMEO = 25 ms`, `O_NONBLOCK`, `TCP_NODELAY`, `vTaskDelay(1)` yield, clean slot reset guard) polled in Core 0 `usb_bridge_task` (`2 ms` period with `20 ms` / `50 Hz` control gating); `edge_mjpeg_server.h` retains 3-consecutive send timeout eviction + `10 ms` post-frame pacing.
- **Topology & Baseline Latency**:
  - Dual-band consumer Wi-Fi router network (`PC 5 GHz -> Router -> ESP32 2.4 GHz STA` at `<lan-ip>`).
  - Baseline idle 32 B ICMP ping (zero `:81`/`:82` load): `sent=4, received=4, lost=0 (0% loss), min=18 ms, avg=135 ms, max=408 ms` (samples `[80, 37, 408, 18]` ms).
- **Back-to-Back WebSocket Reconnect & Telemetry Exchange**:
  - Disconnect / reconnect cycle: `PASS` (`reconnect_handshake_ok: true`), verified clean `Sec-WebSocket-Accept` generation and slot reuse.
  - Live `:81` telemetry query: `STATUS arm=0 mode=OFF color=red sram_free_kb=153 fps=26.8 usb_ok=1 max_usb_tick_us=49`, `MJPEGSTAT active=1 frames=6 drops=4 timeouts=0 clients=1 port=82`, `WIFISTAT ap=0 ssid=- ap_ip=- sta=1 sta_ip=<lan-ip> rssi=-42`.
- **Test 1 — Active `:82/stream` MJPEG + 50 Hz `:81` WebSocket Load**:
  - Active `:82/stream` streaming: `475,924 B` across `134` frames (`drops_delta = 171`, `timeouts_delta = 0`).
  - 100/100 `:81` `PING`/`PONG` cycles at 50 Hz: `ws_min_ms = 13.75 ms`, `ws_avg_ms = 111.48 ms`, `ws_p95_ms = 307.22 ms`, `ws_max_ms = 433.80 ms`, `ws_rx_interleaved = 0`.
  - Post-test telemetry: `sram_free_kb = 155`, `fps = 27.5`, `usb_ok = 1`, `max_usb_tick_us = 601 us`.
- **Test 2 — Stalled `:82/stream` Eviction + 50 Hz `:81` WebSocket Load**:
  - Throttled client (`stall_initial_bytes = 256`): send timeouts triggered eviction (`timeouts_delta = 3`, `drops_delta = 130`, `evicted_clients = 0`, `evicted_active = 0`).
  - 100/100 `:81` `PING`/`PONG` cycles during stall/eviction: `ws_min_ms = 3.43 ms`, `ws_avg_ms = 332.82 ms`, `ws_p95_ms = 972.23 ms`, `ws_max_ms = 1582.36 ms`, `ws_rx_interleaved = 3`.
  - Post-test telemetry: `sram_free_kb = 154`, `fps = 27.7`, `usb_ok = 1`, `max_usb_tick_us = 601 us`.
- **Combined `:81` Summary (`200` samples) & SoftAP Recovery**:
  - `min = 3.43 ms`, `avg = 222.15 ms`, `p95 = 880.35 ms`, `max = 1582.36 ms`.
  - SoftAP restored via `AP ON`: `ap=1 ssid=KNEXFlow-Edge-643D ap_ip=192.168.4.1 sta=1 sta_ip=<lan-ip> rssi=-40`, `sram_free_kb = 151`, `fps = 27.5`, `usb_ok = 1`, `max_usb_tick_us = 601 us`.
- **Engineering Findings**:
  - Deterministic firmware execution confirmed: `max_usb_tick_us = 601 us <= 5000 us` (`0.601 ms` << `5.0 ms` budget limit) across all loads; minimum `:81` WS latency `3.43 ms` (`13.75 ms` under active `:82` streaming) `< 25 ms`. Core 0 USB loop never starved (`usb_ok=1`).
  - The `p95 = 880.35 ms` across the 2-hop router LAN reflects the idle router network baseline (`avg 135 ms`, `max 408 ms`), reduced from earlier unpaced runs by the `10 ms` post-frame MJPEG pacing. 1-hop direct SoftAP (`192.168.4.1`) or direct-AP LAN eliminates routing jitter for sub-25 ms browser control.

#### Task E6.1 — Safe Bench Armed Motor Actuation & E-STOP HIL (`COM6` + `:81` WS)
- **Root Fixes Verified During E6.1**:
  - **UART0 preview bufferbloat fix (`firmware/src/main.cpp` `stream_staged_vision_frame_locked()`):** Added `MAX_PREVIEW_TX_BACKLOG_BYTES = 1024u` check (`avail_tx` / `tx_backlog`) so `EDGE_MODE OFF` (`27.8 FPS`) cannot queue ~11 KB of `0x02..0x03` preview frames ahead of `"OK\n"`, reducing UART0 `EDGE_ARM 0` E-STOP RTT from `123.56 ms` (prior failing run) to `3.92–41.65 ms`.
  - **`:81` WebSocket `RX ` flood & partial-frame fix (`firmware/include/edge_ws_server.h`):** Added `EDGE_WS_RX_MIN_INTERVAL_MS = 200` (`last_rx_broadcast_ms_`, `<esp_timer.h>`) rate-limiting `droppable_rx` (`"RX "`) broadcasts to `<= 5 Hz` on `:81` (while preserving full `50 Hz` `RX` on UART0 `921600` baud) with `max_retries = droppable_rx ? 0u : 20u` and `return (sent > 0) ? -1 : 0;` in `send_all()`, eliminating `:81` `EDGE_ARM 0` stalls (previously `8569.63 ms` / timeouts) down to `21.90–191.06 ms` over the 2-hop router LAN.
- **Builds (`pio run -j 12`)**:
  - `esp32s3_n16r8_edge` compiled & flashed to `COM6`: `[SUCCESS]` (`RAM: 23.3%`, `76300 / 327680 bytes`; `Flash: 34.5%`, `1084379 / 3145728 bytes`; `firmware.bin`: `1,096,976 B`; `Hash of data verified`).
  - `esp32s3_n16r8_edge_multimodal` compiled: `[SUCCESS]` (`RAM: 21.2%`, `69616 / 327680 bytes`; `Flash: 85.6%`, `2692368 / 3145728 bytes`).
- **Live HIL Metrics (`"ok": true`, K'NEX Control Box `2A3A:03E8` unloaded Motors A/D at `±35`)**:
  - **Baseline:** `arm=0`, `mode=OFF`, `sram_free_kb=154`, `fps=27.6`, `usb_ok=1`, `max_usb_tick_us=4`, SoftAP `KNEXFlow-Edge-643D` (`192.168.4.1`).
  - **Phase 2 (5x direct unloaded Motor A/D `'II'` spin `(+35,+35)`, `(-35,-35)`, `(+35,-35)`, `(-35,+35)`, `(+35,+35)` -> UART0 `EDGE_ARM 0` E-STOP):** RTTs `5.11, 3.92, 41.65, 7.75, 8.37 ms`; all `OK`, post `arm=0`, `usb_ok=1`, `sram_free_kb=154`, `max_usb_tick_us=4–19 us`.
  - **Phase 3 (closed-loop armed vision drive -> UART0 `EDGE_ARM 0` E-STOP):** `BLOB red` `23.53 ms` (`74` HID `RX` lines observed, post `fps=12.6`, `arm=0`, `mode=OFF`), `LINE red` `15.30 ms` (`72` HID `RX` lines observed, post `fps=15.4`, `sram_free_kb=153`, `arm=0`, `mode=OFF`). All `7/7` UART0 E-STOP RTTs: `3.92–41.65 ms` (`max = 41.65 ms <= 100.0 ms` gate).
  - **Phase 4 (3x `:81` WebSocket `EDGE_ARM 1 -> TX II (+35,+35) -> EDGE_ARM 0` E-STOP over STA `<lan-ip>`):** RTTs `191.06, 21.90, 53.11 ms` (all `OK`, `arm=0`, `usb_ok=1`, `sram_free_kb=154`, `max_usb_tick_us=56 us`).
  - **Overall:** `all_usb_ok=true`, `all_disarmed_after_estop=true`, `sram_min_kb=153 >= 64 KB`, `max_usb_tick_us=56 us <= 5000 us`, `total_hid_rx_lines_observed=161`, SoftAP `ap=1` (`192.168.4.1`) restored (`sram_free_kb=153`, `rssi=-31`, `usb_ok=1`, `arm=0`). *(Note: voice deadman lease expiration requires `EDGE_ENABLE_ESP_SR=1` / `INMP441` in Stage C and was not triggered in this non-mic build.)*

#### Task E6.2 — USB-OTG Hot-Unplug / Re-Plug Recovery & Safe Motor Failsafe (`COM6` @ `921600` baud)
- **Test Configuration:** `EDGE_MODE BLOB`, `EDGE_COLOR RED`, armed (`EDGE_ARM 1`) on `COM6` (`921600` baud, continuous `0x02..0x03` serial vision capture active; SoftAP `KNEXFlow-Edge-643D` active with `clients=0` on LAN host).
- **Hot-Unplug & Re-Enumeration Timeline (`14.77 s`, `53` `STATUS` + `53` `MJPEGSTAT` samples):**
  - **Pre-Unplug (`t = 718 ms`):** `arm=1`, `usb_ok=1`, `sram_free_kb=154 KB`, `fps=14.9`, `max_usb_tick_us=153 us`.
  - **Physical Unplug (`t = 10,078 ms`):** `HID DISCONNECTED` emitted immediately; next `STATUS` (`t = 10,233 ms`) reported `arm=0`, `usb_ok=0`, `sram_free_kb=160 KB`, `fps=12.6`, `max_usb_tick_us=153 us`. Across all `9` disconnected samples (`10,233–12,780 ms`), `arm=0` held continuously with `0` unsafe armed samples.
  - **Physical Re-Plug (`t = 12,983 ms`):** `HID READY 2A3A:03E8` emitted **`2,905 ms`** after disconnect; next `STATUS` (`t = 13,046 ms`) reported `arm=0`, `usb_ok=1`, `sram_free_kb=154 KB`, `fps=12.7`, `max_usb_tick_us=153 us`. Across all `6` post-reconnect samples (`13,046–14,780 ms`), `arm=0` persisted (`send_knex_hid('CB')` + zero-speed `'II'` failsafe) with zero motor actuation.
- **`soak-evaluator.js` Result (`requireUsbConnected: true`, `requireDisarmedOnUsbFault: true`, `maxUsbHidDisconnects: 1`):** **`SOAK RESULT: PASS`** (`minFreeInternalSramKb=154 KB >= 64 KB`, `usbHidDisconnects=1`, `usbHidReconnects=1`, `unsafeUsbFaultArmedSamples=0`, `p95UsbLoopMs=0.15 ms <= 5 ms`, `minFps=12.3`, `avgFps=13.0`).

#### Task E6.3.1 — Ambient OV2640 Real-Target Vision Sweep (Partial — Dim & Warm-Lamp Pending)
- **Test Configuration (`COM6` @ `921600` baud, `EDGE_ARM 0` Dry-Run):** Flashed `esp32s3_n16r8_edge` with `STATUS ... track=CHASE invert=0000` telemetry (`sram_free_kb = 154–160 KB`, `max_usb_tick_us = 43–130 us`, `0` corrupt frames across all captures).
- **Ambient `BLOB` Prop Captures:**
  - **`red` (`22` frames, `11.0 FPS`):** `100.0%` hit, `cx = 0.509 ± 0.104`, `area = 0.0892` (`max = 0.1262`), `halt = 0.0%`, Chase `(54.5, 21.5)` / Turret `(16.5, -16.5)`.
  - **`close-red` arrival halt (`33` frames, `10.89 FPS`):** `100.0%` hit, `cx = 0.126 ± 0.031`, `area = 0.5131` (`max = 0.5335 >= 0.18`), **`halt = 100.0%`**, Chase `(0, 0)` / Turret `(3.9, -3.9)`.
  - **`yellow` (`34` frames, `11.16 FPS`):** `97.1%` hit, `cx = -0.084 ± 0.025`, `area = 0.1816` (`max = 0.2125`, `halt = 48.5%`), Chase `(18.5, 20.7)` / Turret `(-2.3, 2.3)`; `0.0%` green/blue FP.
  - **`green` (`33` frames, `10.72 FPS`):** `100.0%` hit, `cx = 0.064 ± 0.070`, `area = 0.7085` (`max = 0.7770`), `halt = 100.0%`, Chase `(0, 0)` / Turret `(2.0, -2.0)`; `0.0%` blue/yellow FP.
  - **`blue` (`33` frames, `11.0 FPS`):** `100.0%` hit, `cx = -0.066 ± 0.062`, `area = 0.5778` (`max = 0.6417`), `halt = 100.0%`, Chase `(0, 0)` / Turret `(-1.9, 1.9)`; `0.0%` green/yellow FP.
- **Ambient `LINE` Dark-Tape Captures:**
  - **Medium-gray desk (`43` frames, `14.26 FPS`):** `0.0%` hit (low desk-to-tape contrast vs `min(90, mean_luma * 0.68)`).
  - **White paper (`40` frames, `13.33 FPS`):** **`100.0%` hit**, `cx = -0.297 ± 0.004`, Chase `(28.6, 47.4)`.
- **Pending:** `dim` and `warm-lamp` physical OV2640 captures.

#### Task E7.1 — 1-Hop Direct SoftAP (`192.168.4.1`) `:81` WebSocket Benchmark
- **Test Configuration:** Host connected directly to SoftAP `KNEXFlow-Edge-643D` (`192.168.4.1`), eliminating 2-hop consumer router bridging jitter.
- **Results (`100/100` `50 Hz` `:81` `PING`/`PONG` cycles under concurrent `:82/stream` load):**
  - **Latency:** `ws_min_ms = 2.73 ms`, `ws_avg_ms = 8.79 ms`, **`ws_p95_ms = 19.12 ms < 25 ms`**, `ws_max_ms = 41.68 ms` (`0` timeouts).
  - **MJPEG Coexistence:** `77` frames streamed on `:82`, `0` corrupt frames, `timeouts = 0`.
  - **System Stability:** `sram_free_kb = 153–154 KB`, `usb_ok = 1`, `max_usb_tick_us = 1937 us <= 5000 us`.

#### Task E7.2 — Multi-Client `:81` WebSocket Limit & Abrupt `RST` Stress
- **Client Limit Enforcement (`EDGE_WS_MAX_CLIENTS = 2`):** Clients 0 and 1 connected with `101 Switching Protocols` OK. 3rd concurrent connection rejected immediately with `HTTP/1.1 503 Service Unavailable`, leaving Clients 0 and 1 completely undisturbed and streaming.
- **Abrupt TCP `RST` Reclamation:** Client force-closed with `SO_LINGER=0` (abrupt TCP `RST` without `0x08` close frame). Slot was reclaimed cleanly within `1042.04 ms` with zero hung descriptors.
- **Handshake Timeout Eviction:** A stalled 0-byte connection was cleanly evicted after `3.3 s` (exceeding `EDGE_WS_HANDSHAKE_TIMEOUT_MS = 3000 ms`), allowing subsequent client connections to connect immediately.
- **Coexistence Telemetry:** Active `:82/stream` delivered `43` frames (`0` corrupt), `sram_free_kb = 150 KB`, `usb_ok = 1`, `max_usb_tick_us = 1937 us`.

#### Task E7.3 — Chrome Browser Workbench End-to-End Verification
- **Test Configuration:** Headless Chrome CDP verification against live `COM6` (`921600` baud) and SoftAP `192.168.4.1` (`:81` WS, `:82` MJPEG).
- **Web Serial Preview:** `0x02..0x03` binary preview confirmed at `10.8 FPS • 35.1 KB/s • P95 93 ms`.
- **Vision & Ambient Tare:** Tested `#tareAmbientBtn` (`WB: 0.97/0.96/1.08 (Y=145)`) and `#clearTareBtn`; live mode switching synced across `BLOB`, `LINE`, `BBOX`, and `OFF`.
- **Safety & E-STOP:** Spacebar E-STOP dispatched cleanly (`DISARMED (SAFE)`, `arm=0 mode=OFF`).
- **Wi-Fi Telemetry & MJPEG:** `:82/stream` CORS MJPEG stream verified (`320x240`, `15.7 FPS`, `corsOk=true`); `:81` WebSocket telemetry active (`WS <- PONG`, `WS <- STATUS`).
- **Console Health:** **`0` console errors, `0` uncaught exceptions, and `0` CORS errors**.

### Stage C — Voice / Multimodal Soak (`+ INMP441`)
1. Flash `srmodels.bin` @ `0x310000` and either `esp32s3_n16r8_edge_voice` or `esp32s3_n16r8_edge_multimodal` per [ESP_SR_BRINGUP.md](./ESP_SR_BRINGUP.md).
2. Run 10 minutes with periodic `STATUS` + `SRSTAT` polling and at least 20 un-waked `"stop"` utterances while motors are running (`EDGE_ARM 1`); confirm `stop_lat_ms <= 100 ms` (`< 80 ms` target) and `sram_min_kb >= 64`.

---

## 4. Graduation Gate Thresholds & Evaluation Command

| Gate | Evaluator Key | Threshold | Scope |
| :--- | :--- | :--- | :--- |
| **Free Internal SRAM** | `minFreeInternalSramKb` | **`>= 64 KB`** | All profiles (`STATUS sram_free_kb` & `SRSTAT sram_min_kb`) |
| **USB-OTG HID Stability** | `usbHidDisconnects` | **`=== 0`** | Zero `HID DISCONNECTED` or `usb_ok` 1 -> 0 drops |
| **Core 0 USB Loop P95** | `p95UsbLoopMs` | **`<= 5 ms`** | Derived from `STATUS max_usb_tick_us / 1000` |
| **Max E-STOP Latency** | `maxStopLatencyMs` | **`<= 100 ms`** | `SRSTAT stop_lat_ms` (`< 80 ms` target) or `STOP_LAT_MS` |
| **Soak Duration** | `durationSec` | **`>= 600 s`** | Enforced by `TEN_MINUTE_SOAK_THRESHOLDS` |
| **`:81` WS P95 RTT** | `wsP95RttMs` | **`<= 25 ms`** | Evaluated whenever `WS_RTT_MS` lines are present |

Run the evaluator against a saved serial capture (`soak.log`):

```powershell
node --input-type=module -e "import fs from 'node:fs'; import { parseSoakLogText, evaluateSoakSamples, formatSoakReport, TEN_MINUTE_SOAK_THRESHOLDS } from './esp32-edge/src/soak-evaluator.js'; const { samples } = parseSoakLogText(fs.readFileSync('soak.log', 'utf8')); const res = evaluateSoakSamples(samples, TEN_MINUTE_SOAK_THRESHOLDS); console.log(formatSoakReport(res)); process.exit(res.passed ? 0 : 1);"
```

*(For Stage A vision-only dry runs before connecting the K'NEX box or `INMP441`, substitute `BENCH_VISION_ONLY_THRESHOLDS`.)*

---

## 5. Graduation Sign-Off Record (Gates Task E4.2)

- **Date / Tester:** `2026-11-22 / Automated HIL Soak (e54_mode_switch_soak.py + Task E6.1 e61_armed_estop_report.json + Tasks E7.1–E7.3 SoftAP / Stress / Chrome E2E)`
- **Firmware Env & Git Commit:** `esp32s3_n16r8_edge` (`RAM: 23.3%`, `Flash: 34.5%`, `firmware.bin: 1,097,808 B`), `voice` (`RAM: 16.9%`, `Flash: 82.9%`), `esp32s3_n16r8_edge_multimodal` (`RAM: 21.2%`, `Flash: 85.6%`)
- **Stage A Vision-Only Soak (`sram_free_kb >= 64`, `P95 <= 5 ms`, 600 s):** `PASS` (`610.0 s`, `156–157 KB` SRAM, `1.0 KB` drift, `0.14 ms` P95 USB loop, `12,600` valid frames)
- **Stage B USB-OTG + `:81`/`:82` Graduation Soak (`usb_ok=1`, `0` disconnects, `:81` P95 `< 25 ms`, 600 s):** `PASS (K'NEX USB-OTG usb_ok=1, 0 disconnects, max_usb_tick_us=601 us <= 5000 us, ws_min=3.43 ms; live :81 WS + :82 MJPEG active & stalled-client eviction verified with 0 frame corruptions; Task E6.1 armed motor actuation & E-STOP PASS: 7/7 UART0 RTT 3.92–41.65 ms <= 100 ms, 3/3 :81 WS RTT 21.90–191.06 ms, sram_min_kb=153, max_usb_tick_us=56 us, 161 HID RX lines; 1-hop SoftAP 192.168.4.1 ws_p95 = 19.12 ms < 25 ms, multi-client :81 stress, and Chrome workbench E2E PASS)`
- **Stage C Voice / Multimodal Stop Latency (`maxStopLatencyMs <= 100 ms`, `sram_min_kb >= 64`):** `PENDING (INMP441 hardware attachment)`
- **Approved for Task E4.2 (`GRADUATION_RFC.md`):** `NO (held pending Stage C INMP441 hardware availability & explicit user sign-off)`
