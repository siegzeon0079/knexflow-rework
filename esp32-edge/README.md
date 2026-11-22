# K'NEX Flow — ESP32-S3-N16R8 Edge Hardware Side Project

Standalone investigation and workbench for **on-board ESP-SR offline voice recognition** (`WakeNet9` + `MultiNet6`) and **DVP camera MJPEG streaming & native Edge Vision** (Wi-Fi `:82/stream` MJPEG, fast integer color-blob tracking, 3-band optical line centroid following, and generic fiducial/bounding-box visual servoing) on the **ESP32-S3-DevKitC-1 N16R8** (`CAMERA_MODEL_ESP32S3_EYE`), driving the K'NEX Robotics Control Box (`VID: 0x2A3A`, `PID: 0x03E8`) over 12 Mbps USB-OTG (`EspUsbHost`).

> **Status:** Stage A (Vision Bench Soak) and Stage B (K'NEX USB-OTG `usb_ok=1` + `:81` RFC 6455 WebSocket + `:82/stream` MJPEG coexistence) are verified live on hardware (`PASS`). Stage C (`INMP441` I2S microphone) remains pending hardware availability.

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

## Running Automated Unit Tests

All 9 isolated test suites (`64/64` tests passing, pure Node.js):

```powershell
node --test esp32-edge/tests/edge-vision.test.js esp32-edge/tests/mjpeg-server-parity.test.js esp32-edge/tests/mjpeg-stream-parser.test.js esp32-edge/tests/pinmap-and-budget.test.js esp32-edge/tests/serial-frame-codec.test.js esp32-edge/tests/soak-evaluator.test.js esp32-edge/tests/sr-audio-parity.test.js esp32-edge/tests/stream-metrics.test.js esp32-edge/tests/voice-commands.test.js
```
