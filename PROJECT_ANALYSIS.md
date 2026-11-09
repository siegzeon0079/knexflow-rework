# K'NEX Flow — Project Architecture & Health Analysis (2026-11-08)

## 1. Executive Overview

**K'NEX Flow** is a complete open-source programming ecosystem, reverse-engineered bytecode compiler, hardware digital twin, and educational robotics suite for the legacy **K'NEX Education Robotics Control Box** (`VID: 0x2A3A, PID: 0x03E8`) over native USB HID. It eliminates dependency on the legacy 32-bit Windows vendor desktop application and runs cross-platform (including zero-install WebHID on Chromebooks and offline Python Web Studio).

| Subsystem | Location | Primary Responsibilities |
| :--- | :--- | :--- |
| **Web Studio 2.0 & 2D Arena** | `index.html`, `js/*.js`, `css/custom.css`, `vendor/` | Offline-first IDE combining Visual Blockly (51 blocks), KinexBasic text editor (`.kbas`), IEC 61131-3 SFC state charts, 60 FPS 2D Virtual Robot Arena (`js/virtual-arena.js`), Live Hardware Dock with center-zero motor gauges, Web Audio procedural synth, and In-Flight Hardware Debugger (`CD`/`CE`/`CC`/`CB`/`CG`). |
| **Pure-Python Compiler & SDK** | `python/knexflow_library/` | Zero-dependency stdlib-only compiler (`compiler*.py`), symbolic IR & two-pass assembler (`ir.py`, `codegen.py`), compile-time CFG validator (`validate_bytecode_cfg`), bytecode disassembler (`disassembler.py`), ISD2130 ADPCM sound synthesis (`audio_pipeline.py`, `synth.py`), 128×64 LCD graphics (`image.py`), demuxed USB HID transport (`transport.py`), `KnexBox` fluent SDK (`box.py`), USB Tethered RPC (`run_tethered()`), and 16-command CLI (`__main__.py`). |
| **Robotics Extensions & Curriculum** | `python/knexflow_library/{navigation,ros,cad}`, `docs/curriculum/` | Closed-loop 2D PID waypoint navigation (`navigation/`), ROS 2 Humble/Iron/Jazzy & RViz2/Foxglove bridge (`ros/`), K'NEX Studio 3D CAD chassis parser (`cad/`), VEX-style device abstraction (`devices.py`), and 5 verified Jupyter student lab notebooks. |

```mermaid
flowchart LR
    KB["KnexBox Python SDK"] --> XML["Blockly XML AST"]
    DSL["KinexBasic (.kbas) / Blockly UI"] --> XML
    XML --> PYC["Modular Compiler (compiler_*.py + ir.py + codegen.py)"]
    PYC --> CFG["Compile-Time CFG Validator (validate_bytecode_cfg)"]
    CFG --> PKG["CompiledProgram Manifest + ISD2130 Sound + 128x64 Image"]
    PKG --> SLOT["Stored Slots 0-9 (upload_program, no auto-start)"]
    PKG --> DEV["Volatile Dev Slot 255 (1-Click Remote Run + Audio)"]
    PKG --> DIS["Bytecode Disassembler & Resource Profiler"]
    KB --> RPC["USB Tethered RPC (50 Hz Host Control + Sensor Stream)"]
    DSL --> ARENA["60 FPS 2D Virtual Robot Arena & Browser Runner"]
```

---

## 2. Codebase Size, Modularity & Verification Health

Following the completion of **Refactoring Phases 1–7** and **Language Evolution Phases 8–11**, all monolithic files (>2,000 lines) have been decomposed into cohesive, single-responsibility modules:

| Metric | Status |
| :--- | :--- |
| **Python Package** | Modularized across `compiler.py` (452L), `compiler_blocks.py`, `compiler_expressions.py`, `compiler_flow.py`, `compiler_charts.py`, `ir.py`, `codegen.py`, `audio_pipeline.py`, `box.py`, `builder.py`, `kinematics.py`, `media.py`, `transport.py`, `debugger.py`, `studio.py`, `production.py`, `navigation/`, `ros/`, `cad/`, and `visual/`. |
| **JavaScript Frontend** | Modularized across `app.js`, `programming.js`, `blocks.js` (51 blocks), `generators.js` (51 generators), `text-programming.js`, `text-lexer.js`, `text-xml-compiler.js`, `text-runtime.js`, `sfc-model.js`, `sfc-view.js`, `virtual-arena.js`, `debugger-ui.js`, `telemetry-ui.js`, `direct-control-ui.js`, `web-audio-runtime.js`, `program-repository.js`, `hid-engine.js`, and `protocol-knex.js`. |
| **Official Compiler Fixtures** | **57 / 57 official `.knexpackage` fixtures** in `tests/fixtures/compiler/` matched byte-for-byte. |
| **Cross-Language Conformance** | Shared EBNF grammar (`docs/grammar_text_dsl.ebnf`) and JSON conformance corpus (`tests/fixtures/dsl_corpus/conformance.json`) verified identically in Node.js and Python. |
| **Unified Test Suite** | **591+ automated tests passing (100% pass rate)** via `python tools/test_all.py` (`node --test` + `unittest`). |
| **External Runtime Dependencies** | **None required** (pure Python 3.10+ standard library; optional `hidapi` or `pywinusb` for native USB HID; all Web Studio vendor libraries locally bundled under `vendor/`). |

---

## 3. Resolution of Historical Issues (from 2026-11-04 Audit)

All five issues identified in the initial November 4 audit have been resolved and verified by automated regression tests and physical hardware execution:

1. **✅ Disassembler Opcode Map & RPN Expression Decoding (`disassembler.py`):**
   - Rewritten to match the hardware-verified PIC16F1527 opcode table in [`REVERSE_ENGINEERING_GUIDE.md`](docs/REVERSE_ENGINEERING_GUIDE.md) (`0x01 THREAD_START` through `0x0F OUTPUT_TEXT`, bit-7 `0x80` goto target suffix, 16-thread header table `control[0:32]`, and full infix RPN expression reconstruction including hardware tokens `0x08 0x76` `mic()`, `0x06 0xFA` `elapsed_time()`, and `0x06 0xFB` `random()`).
   - Backed by compile-time control-flow graph verification (`validate_bytecode_cfg` in `compiler.py`), which disassembles every compiled program and verifies all thread entries and branch target addresses before emitting a manifest.
2. **✅ Hardware Tone & Music Compilation (`audio_pipeline.py`, `audio_compiler.py`, `synth.py`):**
   - `box.play_note()`, `box.tone()`, `box.beep()`, `box.play_melody()`, and Blockly/KinexBasic sound blocks now automatically synthesize 8 kHz 16-bit waveforms, compress them into Nuvoton ISD2130 ADPCM voice payloads with 24-bit checksums, pack the 131,072-byte `soundArea`, and emit native Opcode `0x0A OUTPUT_SOUND` instructions.
   - Physically verified on the Control Box speaker via Stored Slots (`0–5`) and 1-click volatile Development Slot 255 (`box.run()` / `knexflow run`).
3. **✅ Passive Hardware Probe & Factory Diagnostics (`probe.py`, `production.py`, `monitor.py`):**
   - Implemented read-only `knexflow probe` (with `--factory` `'XC'`/`'XD'`/`'XE'` and `--eeprom` `'XH'` ultrasonic calibration table extraction) and 50 Hz `knexflow monitor` without starting programs or actuating motors.
4. **✅ Manifest Hardware-State Extraction (`visual/`):**
   - Fixed bytecode and manifest state extraction for program titles, motor speeds, directions, rotation targets, LCD text, and sensor requirements.
5. **✅ Repository Hygiene & Line-Ending Normalization (`.gitattributes`, `scratch/`, `examples/`):**
   - Enforced LF line endings via `.gitattributes`, hardened `studio.py` against DNS rebinding and wildcard CORS, vendored all frontend libraries offline in `vendor/`, and organized ad-hoc PowerShell probes into `scratch/ps1_probes/` and legacy `.KNEX` samples into `examples/legacy_knex/`.

---

## 4. Hardware Readiness & Capability Matrix

| Capability | Status | Verification Evidence |
| :--- | :--- | :--- |
| **Passive Telemetry (`50 Hz` Battery, Sensors 1–6, Port 7 Mic, Keypad)** | ✅ Production Ready | Verified on physical hardware (`VID: 0x2A3A, PID: 0x03E8`) in WebHID, Studio SSE, and `knexflow monitor`. |
| **Stored-Slot Upload (`Slots 0–9`, No Auto-Start)** | ✅ Production Ready | Verified across physical Slots `0–5` with `PyWinUsbTransport` and `DemuxedTransport`. |
| **1-Click Remote Execution & Speaker Audio (`Dev Slot 255 / 0xFF`)** | ✅ Production Ready | Stages bytecode + ISD2130 ADPCM sound area to volatile Slot 255 and triggers `'CA'` (`CP_Start`). |
| **In-Flight Hardware Breakpoint Debugger (`CA`–`CH`)** | ✅ Production Ready | Verified hardware pause (`CD`), single-step (`CC`), breakpoint traps (`CF`/`CH`), live RAM float injection (`CG`), resume (`CE`), and stop (`CB`). |
| **Closed-Loop Motor Rotations & Action 4 Origin Homing** | ✅ Production Ready | Verified 2.0-rotation encoder positioning and Action 4 (`RotationsResetPosition`) zero-speed origin tare on physical motors. |
| **128×64 Monochrome Graphic LCD Animations (`Opcode 0x0B`)** | ✅ Production Ready | Verified 32-frame 32 KB `imageArea` rendering (Lion Mascot 🦁, OIIA Cat, Radar Dashboard, Stopwatch) on physical LCD. |
| **Compiler Smart Lowering (Math, Dynamic Arrays $N \le 8$, Thread Join, Params, Trig LUT, TCO)** | ✅ Production Ready | Lowers high-level constructs into native PIC16F1527 `0x0E DECISION` trees, `0x0D MAKE` assignments, and bounded loops. |
| **USB HID Tethered Hardware RPC (`box.run_tethered()` & Studio Live Link)** | ✅ Production Ready | Streams 50 Hz motor/LED/LCD commands from host CPU while reading live physical sensor telemetry. |
