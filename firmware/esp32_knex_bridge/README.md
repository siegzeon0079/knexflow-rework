# K'NEX Flow ESP32-S3-N16R8 Dual USB-C Bridge Firmware

Reference firmware for bridging the K'NEX Robotics Control Box (`VID: 0x2A3A`, `PID: 0x03E8`) over an **ESP32-S3-DevKitC-1 N16R8** (16 MB Flash, 8 MB Octal PSRAM) using its **dual USB Type-C ports**.

## Hardware Wiring (Dual USB-C)

1. **Port 1 — `UART / COM` Type-C (CH343, e.g. `COM3`):**
   - Connect to your PC (or a 5V USB power supply when using Wi-Fi TCP mode).
   - Provides 5V power to the board and carries `115200` baud hex-framed HID reports.
2. **Port 2 — `USB / OTG` Type-C (GPIO19 / GPIO20 Native USB):**
   - Connect via a USB-C OTG adapter/cable to the **K'NEX Robotics Control Box**.
   - Runs the ESP32-S3 **USB Host** stack (`usb_host.h`), forwarding raw 64-byte HID IN/OUT reports transparently.
   - *Note:* Some ESP32-S3 DevKitC-1 clones require bridging the `5V-USB` / `IN-OUT` VBUS solder jumper near the OTG port if 5V is not routed to the OTG receptacle by default.

## Compile & Flash (`arduino-cli`)

```powershell
arduino-cli compile --fqbn esp32:esp32:esp32s3:PSRAM=opi,FlashSize=16M firmware/esp32_knex_bridge
arduino-cli upload -p COM3 --fqbn esp32:esp32:esp32s3:PSRAM=opi,FlashSize=16M firmware/esp32_knex_bridge
```

## Wire Protocol (`115200` baud UART & TCP `:3333`)

- `PING` → `PONG`
- `STATUS` → `STATUS {"board":"ESP32-S3-N16R8","hid_ready":true,"vid":10810,"pid":1000,"uptime_ms":...,"ip":""}`
- `TX <128-hex-chars>` → Sends 64-byte HID OUT report to Control Box; responds `OK` or `ERR <reason>`
- `RX <128-hex-chars>` ← Async 64-byte HID IN telemetry / ACK packet from Control Box
- `WIFI <ssid> <password>` → Connects to Wi-Fi STA and starts TCP bridge on port `3333`
