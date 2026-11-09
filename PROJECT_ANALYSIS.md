# K'NEX Flow — Project Analysis (2026-11-04)

## 1. What the project is

A replacement toolchain for the K'NEX Robotics Control Box that doesn't depend on the vendor desktop app. It has two halves:

| Half | Location | Role |
|---|---|---|
| Browser console | `index.html`, `src/` JS, `server.ps1`, `compiler-backend.ps1` | Blockly + text editor, simulator, live HID telemetry, guarded development-program staging. Official compiling still goes through the 32-bit vendor DLLs via PowerShell. |
| Portable Python library | `python/knexflow_library/` | Backup management, package validation, a **pure-Python compiler with byte-for-byte parity against official fixtures**, HID upload, `KnexBox` fluent API, visualization, telemetry replay, diagnostics, CLI. |

The reverse-engineering record (`REVERSE_ENGINEERING_GUIDE.md`, 944 lines) and `MOTOR_A_INCIDENT_INVESTIGATION.md` are the main sources for protocol and safety decisions.

```mermaid
flowchart LR
    KB["KnexBox API"] --> XML["Blockly XML"]
    TXT["Browser text / Blockly"] --> XML
    XML --> PYC["compiler.py (pure Python)"]
    XML --> OFF["Official DLL backend (PowerShell)"]
    PYC --> PKG["CompiledProgram manifest"]
    OFF --> PKG
    PKG --> UP["ProgramUploader (stored slot, no start)"]
    PKG --> DIS["disassembler.py"]
    PKG --> VIS["visual/* (SVG, HTML, terminal)"]
    TEL["HID telemetry"] --> REP["telemetry_replay / diagnostics"]
```

## 2. Size and health

| Metric | Value |
|---|---|
| Python package | ~6,900 lines across 16 modules; `compiler.py` alone is 2,371 |
| JS tests | 129 passing (10 files) |
| Python tests | 78 passing (6 files) |
| Official compiler fixtures | ~50 XML / official-JSON pairs in `tests/fixtures/compiler/` |
| Runtime dependencies | None (optional `hidapi`) |
| Commits | 19 on `main` |

**Strongest part:** the compiler work in steps 1–41. Every supported block family is pinned to a captured official package, there's rejection coverage for out-of-range input, and the safety rule (never start programs from compiler or tests) is followed consistently.

## 3. Problems found (most serious first)

### 🔴 3.1 The disassembler (step 46) uses the wrong opcode map
[`disassembler.py`](python/knexflow_library/disassembler.py) doesn't match the table confirmed in [`REVERSE_ENGINEERING_GUIDE.md`](docs/REVERSE_ENGINEERING_GUIDE.md):

| Byte | Guide (confirmed) | Disassembler says |
|---|---|---|
| `0x04` | StopAllThreads | DISPLAY_LINE_COUNT |
| `0x07` | NOP | END_OF_CHART |
| `0x09` | SetMotors | WAIT |
| `0x0C` | Wait | STOP_MOTORS |
| `0x0D` | Make (assign) | MOTOR_PAIR |
| `0x00` | invalid (the simulator rejects anything outside `0x01..0x0F`) | STOP_ALL |
| `0x89` | `0x09` with bit 7 set, meaning a 2-byte goto follows | GOTO |

It also does a plain linear sweep with guessed instruction lengths. It doesn't parse RPN expressions, float constants, or the bit-7 goto suffix. As a result, most lines it prints are wrong. For example, in `wait-1` the bytes `0C 00 03 07 3F 80 00 00 10` are a Wait (compile ID 3) with a float 1.0 expression, but the disassembler prints STOP_MOTORS followed by several made-up STOP_ALLs. The unit tests only check that `START` and `STOP_ALL` appear somewhere in the output, so they pass anyway.

> [!WARNING]
> My step-46 summary said the disassembler decodes official opcodes correctly. That was wrong. Until it's fixed, don't use `disasm` output as evidence about anything.

### 🔴 3.2 Tones are silent on hardware
`box.tone()`, `play_note()`, `beep()`, and `play_melody()` are converted to plain `knex_wait` blocks at compile time. They play only in the browser timeline preview and WAV export. On the Control Box they're silent pauses. The real hardware sound path is `0x0A OutputSound` with compressed assets in the sound area (ISD2130 chip), and the encoding for that is still unverified. This should be stated plainly in the docstrings and README.

### 🟠 3.3 My hardware test plan overstated what's possible today
- There's no `probe` command yet; that's step 48.
- Phase 2 (LEDs/LCD) and Phase 4 (motor) both need a program to run on the controller. Per `todo` safety constraints, that's only allowed through the guarded development path, with **separate specific authorization**, a fresh preflight, and direct observation. Phase 4 needs that authorization; it can't simply follow on from earlier phases.
- What can safely be done now: HID enumeration plus passive telemetry reads (battery, interpreter state, sensor presence). The browser app and `test_handshake.ps1` already do this.

### 🟠 3.4 Visualization from compiled packages loses information
`visualize` on `motor-a-forward-30.official.json` shows `Program: Compiled Program` and `[A] FWD 0%`. The program name and speed come from the manifest/bytecode and aren't being extracted. Port presence is right; values aren't.

### 🟡 3.5 Housekeeping
- **`todo` is gitignored** (`.gitignore:30`), so the roadmap and validation record aren't version-controlled.
- **Mixed line endings:** new files are LF, existing files are CRLF. `__init__.py` has stray `\r\r\n` lines, and `python/README.md` has doubled blank lines throughout.
- **`__init__.py` re-export list is large and hand-maintained;** it has drifted before.
- **`diagnostics.py` accepts several key spellings** (`battery_volts`, `batteryVoltage`, `battery_voltage`, …) with no defined telemetry JSON schema.
- **Generated HTML uses f-strings with doubled JS braces.** This already caused one syntax-error regression; a template with placeholders would be safer.
- **`compiler.py` (2.4k lines) is one module.** It works, but splitting expression, sensor, and control-flow emitters would make review easier.
- **Root directory clutter:** about 20 untracked ad-hoc `test_*.ps1` / `temp-*.ps1` scripts, decompiler zips, and sample `.KNEX` files. They're ignored, so this is a tidiness issue, not a correctness one.

## 4. Recommendations (priority order)

1. **Rewrite the disassembler from the guide's opcode table.** Decode header byte → opcode (low 7 bits) + goto flag (bit 7), compile ID, per-opcode operands, and the RPN expression grammar already used by `compiler.py`. Add a round-trip test: disassembling each official fixture must account for every byte up to `controlProgramLength`, with no unknown opcodes.
2. **Document the tone limitation** in `box.py` docstrings, README, and `todo`. Optionally make `box.tone()` emit a warning when compiling for upload.
3. **Fix manifest → hardware-state extraction** (name, speeds, rotations) using the corrected decoder.
4. **Step 48 (passive probe):** read-only HID enumeration, handshake, firmware string, battery, interpreter state, sensor presence. It must not send `CP_Start`, resume, motor, or staging commands, and it should be unit-tested against a mock transport.
5. **Housekeeping:** normalize line endings with `.gitattributes`, decide whether `todo` should be tracked, define a telemetry JSON schema.

## 5. Hardware readiness: honest status

| Capability | Status |
|---|---|
| Passive telemetry (battery, sensors, interpreter state) | ✅ Works in the browser app; Python probe not built yet |
| Stored-slot upload (no start) | ✅ Implemented, mock-tested |
| LED / LCD / motor execution | ⚠️ Only via guarded dev-program path, with separate authorization per test |
| Sound playback | ⚠️ ID 0 worked once in a dev program; wider behavior unverified |
| Tone generator on hardware | ❌ Not supported (preview only) |
