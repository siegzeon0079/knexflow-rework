# K'NEX Flow — ESP32-S3-N16R8 Edge Hardware Side Project

Standalone investigation and workbench for **on-board ESP-SR offline voice recognition** (`WakeNet9` + `MultiNet6`) and **DVP camera MJPEG streaming & native Edge Vision** (Wi-Fi `:82/stream` MJPEG, fast integer color-blob tracking, 3-band optical line centroid following, generic fiducial/bounding-box visual servoing, and **Chase** / stationary **Turret** tracking behaviors with `EDGE_INVERT` sync) on the **ESP32-S3-DevKitC-1 N16R8** (`CAMERA_MODEL_ESP32S3_EYE`), driving the K'NEX Robotics Control Box (`VID: 0x2A3A`, `PID: 0x03E8`) over 12 Mbps USB-OTG (`EspUsbHost`).

> **Status:** Milestones E1–E5, E7, and Tasks E6.1 (`<= 100 ms` armed UART0/`:81` WS E-STOP) & E6.2 (`usb_ok: 1 -> 0 -> 1` USB-OTG hot-unplug in `2,905 ms` with `arm=0` failsafe) are verified live on hardware (`PASS`; **`23 / 24` Milestone tasks complete, `96%`**). Stage A (Vision Bench Soak), Stage B (K'NEX USB-OTG `usb_ok=1` + `:81` RFC 6455 WebSocket + `:82/stream` MJPEG coexistence, `1-hop SoftAP 192.168.4.1 :81 P95 = 19.12 ms < 25 ms`, multi-client `:81` stress), Chrome browser workbench E2E verification, and `E6.3.1` ambient lighting sweep logging are complete. Tasks `E6.3.3` (physical prop/track lighting sweep) and Stage C (`INMP441` I2S microphone) remain pending hardware bench testing.

**Zero existing repository files are modified**—this side project lives completely inside `esp32-edge/` (modeled after `cad-viewer/`).

## Verified Hardware Pinout (`CAMERA_MODEL_ESP32S3_EYE` + N16R8 `qio_opi`)

| Subsystem | Signals | GPIO Assignments | Notes |
| :--- | :--- | :--- | :--- |
| **USB-OTG Host** | `D-`, `D+` | `19`, `20` | `EspUsbHost` link to K'NEX Control Box (5V VBUS jumper bridged) |
| **CH343 UART0** | `TX`, `RX` | `43`, `44` | `921600` baud (~10 FPS QVGA JPEG) or `115200` baud (~1.2 FPS) |
| **8 MB OPI PSRAM** | `SPIIO4..7`, `SPIDQS` | `33–37` | **Protected** — assigning camera/I2S here causes fatal cache crash |
| **DVP Camera** | `XCLK`, `SIOD/C`, `VSYNC/HREF/PCLK` | `15`, `4/5`, `6/7/13` | `GPIO13` + `GPIO14` `INPUT_PULLUP` per `ESP32S3_EYE` |
| **DVP Data Bus** | `Y2..Y9` (`D0..D7`) | `11, 9, 8, 10, 12, 18, 17, 16` | Hardware-verified on user's OV2640/OV3660 board |
| **NeoPixel** | Status RGB LED | `48` | White when vision target detected |
| **SDMMC (1-bit)** | `CMD`, `CLK`, `D0` | `38`, `39`, `40` | Optional SD logging |
| **I2S / PDM Mic** | `BCLK`, `WS`, `DIN` | `41`, `42`, `2` | `INMP441` 16 kHz mono PCM (or PDM `CLK=42, DIN=41`) |

## USB Binary Frame Protocol (`0x02..0x03`) + Wi-Fi MJPEG (`:82/stream`)

The C++ reference header (`firmware/include/edge_serial_frame.h`) and JS demuxer (`src/serial-frame-codec.js`) define an escaped binary frame format alongside standard Wi-Fi `:82/stream` multipart MJPEG streaming:

```text
0x02 [4B header_len LE] [UTF-8 JSON {"boxes":[...]}] [4B img_len LE] [JPEG bytes] 0x03
```

Any `0x02`, `0x03`, or `0x10` byte inside lengths, JSON, or JPEG data is escaped as `[0x10, byte ^ 0x20]`. Because `SerialStreamDemuxer` tracks `0x02..0x03` boundaries independently of `0x0A`/`0x0D` newlines, binary JPEG frames multiplex cleanly on the same UART0 link as ASCII `TX`/`RX`/`PONG`/`STATUS` K'NEX bridge lines.

- **Baud Rate Finding:** At `115200` baud, an escaped ~9.2 KB QVGA JPEG frame saturates the wire at **~1.2 FPS**. Stepping UART0 to `921600` baud raises throughput to **~9.7 FPS** with zero hardware changes.

## Running the Standalone Workbench Locally

Serve from the repository root (`knexflow-rework/`):

```powershell
python -m http.server 8080
```

Open:

```text
http://localhost:8080/esp32-edge/
```

The workbench starts **DISARMED (DRY-RUN ONLY)** by default. Press **Spacebar** or click **E-STOP** at any time to dispatch `'CB'` + zero-speed `'II'` packets.

- **Material Design 3 + WIS "Casas de Valores" Workbench Theme:** Styled with Western International School ([WIS Casas de Valores](https://www.wis.edu.hn/en/casas-de-valores)) institutional branding (Royal Blue `#294A99`, Lion Gold `#FFDC0E`), M3 Dark & Light theme toggle (`#themeModeBtn`), and `#houseSelectorBar` filter chips mapping the 4 values houses directly to vision target color tracking:
  - **Amikoób** (`red`, `#FF545D` / `#E41E26` Crimson)
  - **Lì Tā Zhǔ Yì** (`green`, `#2AD178` / `#13AF5E` Emerald)
  - **Rêveurs** (`blue`, `#4DB3FF` / `#0074D3` Sapphire)
  - **Isibindi** (`yellow`, `#FFC746` Gold)
- **Verified Live in Chrome & Hardware:** End-to-end headless Chrome E2E and live hardware testing confirmed against `COM6` (@ `921600` baud) and SoftAP `192.168.4.1`: Web Serial `0x02..0x03` preview streaming (`10.8 FPS • 35.1 KB/s • P95 93 ms`), `:82/stream` CORS MJPEG (`320x240`, `15.7 FPS`), `#visionFpsBadge` telemetry, Ambient WB Tare (`#tareAmbientBtn`), `:81` WebSocket telemetry (`WS <- PONG`, `WS <- STATUS`), Spacebar E-STOP (`DISARMED (SAFE)`), and live `EDGE_COLOR RED|GREEN|BLUE|YELLOW` bidirectional house filter chip sync (`4/4` `STATUS` confirmed, `0` console/CORS errors).

## Running Automated Unit Tests

All 9 isolated test suites (`78/78` tests passing, pure Node.js):

```powershell
node --test esp32-edge/tests/edge-vision.test.js esp32-edge/tests/mjpeg-server-parity.test.js esp32-edge/tests/mjpeg-stream-parser.test.js esp32-edge/tests/pinmap-and-budget.test.js esp32-edge/tests/serial-frame-codec.test.js esp32-edge/tests/soak-evaluator.test.js esp32-edge/tests/sr-audio-parity.test.js esp32-edge/tests/stream-metrics.test.js esp32-edge/tests/voice-commands.test.js
```
