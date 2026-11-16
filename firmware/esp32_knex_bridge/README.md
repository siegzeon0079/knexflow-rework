# K'NEX Flow ESP32-S3-N16R8 Dual USB-C Bridge Firmware

Reference firmware for bridging the K'NEX Robotics Control Box (`VID: 0x2A3A`, `PID: 0x03E8`) over an **ESP32-S3-DevKitC-1 N16R8** (16 MB QIO Flash, 8 MB Octal PSRAM, 240 MHz Dual-Core) using its **dual USB Type-C ports**, with on-device **Melody Synthesis & ISD2130 4-bit ADPCM Encoding Offload**, **Standalone LittleFS Web Studio**, **Wi-Fi SoftAP/STA**, **WebSocket (`:81`)**, and **BLE GATT NUS**.

## Hardware Wiring (Dual USB-C)

1. **Port 1 — `UART / COM` Type-C (CH343, e.g. `COM5`):**
   - Connect to your PC (or a 5V USB power supply when using Wi-Fi / BLE wireless mode).
   - Provides 5V power to the board and carries `115200` baud hex-framed HID reports (`ARDUINO_USB_CDC_ON_BOOT=0`).
2. **Port 2 — `USB / OTG` Type-C (GPIO19 / GPIO20 Native USB):**
   - Connect via a USB-C OTG adapter/cable to the **K'NEX Robotics Control Box**.
   - Runs the ESP32-S3 **USB Host** stack via `EspUsbHost` (`onHIDInput` + `sendHIDVendorOutput`), forwarding raw 64-byte HID IN/OUT reports at full 12 Mbps USB speed.
   - **Important Hardware Note:** Even though the K'NEX Control Box is self-powered, USB 2.0 devices wait for **5V on VBUS** before pulling `D+` high to enumerate. On ESP32-S3-DevKitC-1 N16R8 dual USB-C boards, bridge/solder the **`USB-OTG`** (or `5V-USB` / `IN-OUT`) jumper pads near the OTG connector (or use a powered OTG hub/Y-cable) so 5V VBUS is present on Port 2.

## Build, Flash & LittleFS Packaging (`PlatformIO` + `knexflow`)

All board settings (`ESP32-S3-N16R8`: `qio_opi`, 16 MB Flash, 8 MB OPI PSRAM, custom `partitions.csv`, `LittleFS`), framework (`platformio/espressif32@^8.0.0`, Arduino-ESP32 `3.3.12`), and USB Host dependencies (`tanakamasayuki/EspUsbHost@^2.10.2`) are pinned in [`platformio.ini`](platformio.ini) and installed automatically on first build:

```powershell
# Compile firmware via PlatformIO
pio run -d firmware/esp32_knex_bridge

# Upload firmware to ESP32-S3-N16R8 (replace COM5 with your UART port)
pio run -d firmware/esp32_knex_bridge -t upload --upload-port COM5

# Package gzipped Web Studio assets & build/upload LittleFS partition
python tools/build_esp32_web_fs.py
pio run -d firmware/esp32_knex_bridge -t buildfs
pio run -d firmware/esp32_knex_bridge -t uploadfs --upload-port COM5

# Or via the K'NEX Flow CLI:
python -m knexflow_library esp32 --build-fw
python -m knexflow_library esp32 --flash-fw --flash-fs --port COM5
python -m knexflow_library esp32 --port COM5 --probe
```

## Wire Protocol (`115200` baud UART, TCP `:3333`, WebSocket `:81`, & BLE GATT NUS)

- `PING` → `PONG`
- `STATUS` → `STATUS {"board":"ESP32-S3-N16R8","hid_ready":true,"host_ok":true,"client_ok":true,"audio_offload":true,...}`
- `TX <128-hex-chars>` → Sends 64-byte HID OUT report to Control Box; responds `OK` or `ERR <reason>`
- `TXN <compact-hex>` → Pipelined no-ACK 64-byte HID OUT report (trailing zero bytes elided)
- `AUDIO_STAGE <slot> <sampleRate> <spec1>|<spec2>|...` → Synthesizes 16-bit mono PCM in PSRAM (`M:<preset>`, `N:<freq_x100>:<dur_ms>`, `S:<sf_x100>:<ef_x100>:<dur_ms>:<wf>`, `P:<freq>,<dur_ms>;...`), encodes ISD2130 4-bit ADPCM (`fast` mode), packs the 131,072-byte `soundArea`, streams `'ME'` (Slot `255`) or `'MD'` (Slots `0–9`) over USB-OTG at 12 Mbps, and replies `OK <soundLength> <soundChecksum>`
- `RX <128-hex-chars>` ← Async 64-byte HID IN telemetry / ACK packet from Control Box
- `WIFI <ssid> <password>` → Connects to Wi-Fi STA and starts TCP bridge on port `3333`
- `AP <ssid> [password]` / `AP OFF` → Configures or disables the on-chip Web Studio SoftAP (`192.168.4.1`)
