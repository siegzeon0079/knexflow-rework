# ESP-SR Offline Voice Bench Bring-Up Guide

Concise bench guide for bringing up the **ESP-SR (AFE + WakeNet9 + MultiNet6/7) + INMP441** offline voice pipeline on the ESP32-S3-N16R8 (`esp32-edge`).

## 1. INMP441 I2S Wiring

| INMP441 Pin | ESP32-S3-N16R8 Pin | Notes |
| --- | --- | --- |
| `VDD` | `3V3` | 3.3 V power (do not use 5 V) |
| `GND` | `GND` | Common ground |
| `L/R` | `GND` | Ties mic to left I2S slot (`I2S_STD_SLOT_LEFT`) |
| `SCK` | `GPIO41` | `PIN_I2S_BCLK` |
| `WS` | `GPIO42` | `PIN_I2S_WS` |
| `SD` | `GPIO2` | `PIN_I2S_DIN` |

## 2. Build & Flash `srmodels.bin`

Pack `wn9_hiesp` (WakeNet9 "Hi ESP") and `mn6_en` (or `mn7_en`) using Espressif `esp-sr`'s `movemodel.py`.

> **Important:** Do **not** pack `mn5` models. `mn5` English requires phoneme strings, whereas `edge_sr_audio.h` registers grapheme phrases and explicitly rejects `mn5` (`model_missing`).

Example `movemodel.py` invocation (from your `esp-sr` checkout, passing a `sdkconfig` or model list that selects `wn9_hiesp` + `mn6_en` / `mn7_en`):

```bash
python tools/movemodel.py -d <path-to-sdkconfig-or-project> -m wn9_hiesp mn6_en -o srmodels.bin
```

Flash `srmodels.bin` to the `srmodels` partition at offset `0x310000` (4 MB / `0x400000`, defined in `esp32-edge/firmware/partitions_edge_16mb.csv`):

```bash
esptool.py --chip esp32s3 write_flash 0x310000 srmodels.bin
```

## 3. Build & Flash Firmware (PlatformIO)

Build and upload one of the two ESP-SR PlatformIO environments in `esp32-edge/firmware/`:

- **Profile C minus Wi-Fi (`esp32s3_n16r8_edge_voice`)**: ESP-SR + K'NEX USB host, no camera (`EDGE_ENABLE_WIFI_MJPEG=0`, because MJPEG is camera-gated until Task E3.4).
  ```bash
  pio run -d esp32-edge/firmware -e esp32s3_n16r8_edge_voice -j 12 -t upload
  ```
- **Profile D (`esp32s3_n16r8_edge_multimodal`)**: ESP-SR + DVP camera + K'NEX USB host, no Wi-Fi.
  ```bash
  pio run -d esp32-edge/firmware -e esp32s3_n16r8_edge_multimodal -j 12 -t upload
  ```

## 4. Bench Verification Procedure

1. Open UART0 at **921600 baud**.
2. Observe the firmware UART0 event/telemetry lines:
   - At boot: `SR BOOT <state> free_internal_kb=N`
   - On wake word (`"Hi ESP"`): `SR WAKE`
   - Per MultiNet result: `SR CMD <id> <conf> ACCEPT|REJECT`
   - After every `STATUS` command: `STATUS ...` followed by `SRSTAT ...`
3. Send `STATUS` and verify both `STATUS` and `SRSTAT` lines are returned, for example:
   ```text
   STATUS arm=0 mode=OFF color=red sram_free_kb=112 fps=0 usb_ok=1
   SRSTAT state=ok wake=0 cmds=0 last_id=0 last_conf=0.00 stop_lat_ms=0 sram_min_kb=92 i2s_err=0 drops=0
   ```
4. Arm motors with `EDGE_ARM 1` and run the pass-gate checks:
   - **`state=ok`** in `SRSTAT`.
   - **`sram_min_kb >= 64`** (meets `EDGE_SR_MIN_INTERNAL_KB` / `safeInternalSramHeadroomKb`).
   - **Un-waked E-STOP latency & safety override**: Speak 20 un-waked `"stop"` utterances while motors are running (`EDGE_ARM 1`); verify **`stop_lat_ms < 80`** and motors halt on every utterance. Note that any voice stop (IDs `12`/`13`/`14`, `conf >= 0.45`, no wake word needed) dispatches `'CB'` + zero `'II'` even when DISARMED and forces `EDGE_MODE OFF`.
   - **Wake-word gating**: Confirm non-stop commands (e.g., `"go"`, `"turn left"`, `"beacon green"`) are ignored (`REJECT`) until `"Hi ESP"` (`wn9_hiesp`, emitting `SR WAKE`) is spoken.

## 5. Troubleshooting

| `SRSTAT state` / Fault | Likely Cause & Fix |
| --- | --- |
| `model_missing` | `srmodels.bin` not flashed at `0x310000`, wrong partition label (`srmodels`), missing `wn9_hiesp`/`mn6_en`, or an `mn5` model was packed instead of `mn6_en`/`mn7_en`. |
| `i2s_failed` | INMP441 pins or wiring fault. Check `SCK->GPIO41`, `WS->GPIO42`, `SD->GPIO2`, `VDD->3V3`, `GND->GND`, `L/R->GND`. |
| `afe_failed` | AFE initialization failed (PSRAM availability or model mismatch). |
| `mn_failed` | MultiNet initialization or command-table registration failed (chunk size or model mismatch). |
| `sram_low` | Free internal DMA SRAM dropped below `64 KB`. Disable Wi-Fi or camera (use `esp32s3_n16r8_edge_voice` with no Wi-Fi/camera or `esp32s3_n16r8_edge_multimodal` with no Wi-Fi). |
| `disabled` | Firmware was built without `EDGE_ENABLE_ESP_SR` enabled. |
| `Guru Meditation: Cache disabled but cached memory region accessed` | An ISR is touching PSRAM or flash during flash writes (NVS/LittleFS). Note that `EdgeSrAudio` registers **no I2S ISR callbacks** and runs all audio processing at task level; check any other peripheral ISRs you added. |
