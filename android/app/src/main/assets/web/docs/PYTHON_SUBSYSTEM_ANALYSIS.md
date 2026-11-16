# Technical Architecture & Analysis: K'NEX Flow Python Subsystem

## 1. Executive Summary

The Python subsystem of **K'NEX Flow** ([`knexflow_library`](../python/knexflow_library)) is a portable, pure-Python software package designed for Python 3.10 and later. 

Historically, K'NEX computer-control software relied on proprietary 32-bit Windows binaries (`K'NEX_Control.dll` and `K'NEX_SupportClasses.dll`) and Windows-specific automation scripts. `knexflow_library` provides a modern, cross-platform alternative that operates on Windows, macOS, and Linux. It delivers four core capabilities:

1. **Portable Program Library Management**: Reading, validating, updating, duplicating, and atomically persisting browser-compatible program backups (`knexflow-program-library` v1).
2. **Controller Memory Layout & Package Validation**: Decoding, checking, and packaging binary manifests across standard controller memory partitions (Control Bytecode, Display Images, and Sound Area).
3. **Hardware USB HID Transport Engine**: A direct communication protocol engine targeting K'NEX control box hardware over USB HID (Vendor ID `0x2A3A`, Product ID `0x03E8`) for slot flashing.
4. **Byte-for-Byte Native Compiler**: A pure-Python compiler translating visual Blockly XML into native K'NEX machine bytecode that exactly matches the binary output of the vendor .NET compiler.

---

## 2. System Architecture

The following diagram illustrates how the Python subsystem bridges the user application layer, the binary package specification, and the physical K'NEX controller hardware:

```mermaid
flowchart TD
    subgraph UI_Layer["Application, SDK & Project Layer"]
        BrowserApp["K'NEX Flow Web Studio\n(HTML5 / JS / Blockly)"]
        SDK["KnexBox / devices / parser.py\n(Fluent API & KinexBasic)"]
        Proj["project.py\n(.knexproj ZIP+CRC32 Bundler)"]
        CLI["CLI Tool\n(knexflow / python -m knexflow_library)"]
    end

    subgraph Core_Package["knexflow_library Subsystem"]
        Comp["5-Module Compiler\n(compiler.py, _blocks, _charts, _expressions, _flow)"]
        IR["Symbolic IR & Linker\n(ir.py, codegen.py)"]
        Audio["Pure-Python Audio & LCD\n(isd2130.py, audio_cues.py, audio_pipeline.py, image.py)"]
        Pkg["packages.py\nCompiledProgram\n(32KB Code + 32KB LCD + 128KB Sound + soundDescriptors)"]
        Dbg["debugger.py\nControllerDebugger\n(Breakpoints, Step, Float Registers)"]
        Trans["transport.py & esp32.py\nProgramUploader, HID, Serial, TCP, BLE & AUDIO_STAGE"]
    end

    subgraph Hardware_Target["K'NEX Controller (VID: 0x2A3A | PID: 0x03E8)"]
        HID["Direct USB HID"]
        ESP32["ESP32-S3-N16R8 Bridge\n(Serial / SoftAP TCP / BLE + PSRAM Audio Offload)"]
        SlotFlash["Stored Slots 0-9 & Volatile Dev Slot 255"]
    end

    BrowserApp -.->|Blockly XML| Comp
    SDK --> Comp
    Proj --> Comp
    CLI --> Comp
    CLI --> Trans
    Comp --> IR
    Comp --> Audio
    IR -->|Bytecode| Pkg
    Audio -->|ISD2130 ADPCM + soundDescriptors| Pkg
    Pkg --> Trans
    Dbg --> Trans
    Trans -->|64-Byte HID Reports| HID
    Trans -->|TX/RX + AUDIO_STAGE| ESP32
    HID --> SlotFlash
    ESP32 -->|USB-OTG Host HID| SlotFlash
```

---

## 3. Subsystem Deep-Dive

### 3.1. Program Library & Backup Management ([`__init__.py`](../python/knexflow_library/__init__.py))

The package implements a versioned envelope schema (`knexflow-program-library`, Version 1) ensuring round-trip compatibility with the web application's IndexedDB storage.

#### Key Functions
- **Validation ([`validate_programs`](../python/knexflow_library/__init__.py))**: Enforces name uniqueness, non-empty naming under 60 characters, valid UTC ISO 8601 timestamps, and presence of either Blockly XML or source text drafts.
- **Atomic Persistence ([`save_backup`](../python/knexflow_library/__init__.py))**: Uses Python's `tempfile.NamedTemporaryFile` in the target directory followed by `os.replace` to guarantee ACID-like write safety and prevent file corruption during sudden process termination or power loss.
- **Program CRUD**:
  - `create_text_program()` / `create_blocks_program()`: Generates normalized immutable dictionaries.
  - `update_program()`: Immutably edits named program records while preserving unaffected programs.
  - `duplicate_program()`: Applies deduplication heuristics, generating suffixes (`" copy"`, `" copy 2"`, etc.) within the 60-character budget.

---

### 3.2. Package Specification & Memory Layout ([`packages.py`](../python/knexflow_library/packages.py))

K'NEX microcontrollers allocate memory into fixed physical segments. [`CompiledProgram`](../python/knexflow_library/packages.py) validates and serializes these segments.

| Memory Area | Fixed Capacity | Protocol Area ID | Description |
|---|---|---|---|
| **Control Program** | 32,768 bytes (32 KB) | `0` | Bytecode instructions, header metadata, execution table |
| **Image Area** | 32,768 bytes (32 KB) | `1` | LCD graphics and bitmap frames |
| **Sound Area** | 131,072 bytes (128 KB) | `2` | Audio directory table, PCM samples, and 24-bit trailer checksum |

#### Sound Area Layout & Checksum Verification
The sound area requires exact structure validation in [`_sound_metadata`](../python/knexflow_library/packages.py):
1. **Magic Header**: Byte sequence `CF FF FF 00 00` followed by 18 `0xFF` padding bytes.
2. **Directory Structure**: 6-byte entries (`start_offset: 3 bytes little-endian`, `end_offset: 3 bytes little-endian`).
3. **Directory Trailer**: 6 bytes `0xFF`, 2-byte big-endian sound count, and 3-byte big-endian checksum.
4. **24-bit Checksum**: Calculated by masking sum of bytes:
   $$\text{Checksum} = \sum (\text{bytes with zeroed checksum field}) \pmod{2^{24}}$$

---

### 3.3. Hardware Transport & Upload Protocol ([`transport.py`](../python/knexflow_library/transport.py))

Hardware interaction avoids proprietary driver APIs by operating directly over USB Human Interface Device (HID) reports.

#### Device Identification
- **Vendor ID (VID)**: `0x2A3A`
- **Product ID (PID)**: `0x03E8`
- **Report Size**: 64 bytes (prepended with report ID `0x00` on Windows HID API)

#### Communication Sequence
```mermaid
sequenceDiagram
    autonumber
    participant Host as Python Uploader
    participant Dev as K'NEX Controller Box

    Note over Host,Dev: Acquisition Handshake
    Host->>Dev: Report (0x49, 0x41)
    Host->>Dev: Report (0x41, 0x41)
    Host->>Dev: Report (0x41, 0x43)
    Host->>Dev: Report (0x49, 0x42, 0x01) [Enable Telemetry]

    Note over Host,Dev: Slot Flashing (Slot 0-9)
    Host->>Dev: Report (0x49, 0x42, 0x00) [Disable Telemetry during flash]
    Host->>Dev: Report (0x4D, 0x43, slot) [Preflight]
    Dev-->>Host: ACK (0xFF, 0x4F, ...)

    loop Every 4096 bytes
        Host->>Dev: (0x4D, 0x44, setup chunk)
        Dev-->>Host: ACK
    end

    loop Stream 256-byte chunks (4x 64-byte reports)
        Host->>Dev: Stream 3 reports
        Host->>Dev: Send 4th report
        Dev-->>Host: ACK
    end

    Host->>Dev: Finalize with area checksums (0x4D, 0x44, checksum payload)
    Dev-->>Host: ACK
    Host->>Dev: Verify slot metadata (0x4D, 0x41, slot)
    Dev-->>Host: Confirm slot status
    Host->>Dev: Report (0x49, 0x42, 0x01) [Restore Telemetry in finally block]
```

> [!IMPORTANT]
> **Safety Assurance**: The uploader writes exclusively to stored slots `0` through `9`. It deliberately omits commands to run or resume motors upon completion, requiring deliberate manual starting by the user.

---

### 3.4. Pure-Python Compiler Engine ([`compiler.py`](../python/knexflow_library/compiler.py))

`compiler.py` (~1,050 lines) compiles a linear subset of Blockly XML directly into native controller bytecode without invoking .NET runtimes.

#### Compiler Pipeline
1. **XML Ingestion & Security Sanitization**:
   - Rejects XML containing `<!DOCTYPE` or `<!ENTITY>` to prevent XML Entity Expansion (billion laughs / XXE attacks).
   - Maximum workspace size restricted to 1 MB.
2. **AST Expansion & Static Unrolling**:
   - Linearizes `knex_start` statement chains.
   - Statically expands `knex_repeat` blocks (counts 1 to 100, maximum nesting depth of 8, max 250 expanded blocks).
3. **Expression Parser (Recursive Descent)**:
   - Parses mathematical expressions: `+`, `-`, `*`, `/`, unary minus, and parenthesized subexpressions.
   - Emits postfix bytecode evaluated on the controller's runtime evaluation stack:
     - `0x07` + `>f` (32-bit big-endian IEEE 754 float literal)
     - `0x06` + `id` (Variable load)
     - `0x01` (`+`), `0x02` (`-`), `0x03` (`*`), `0x04` (`/`), `0x05` (negation)
     - `0x10` (Expression terminator)
   - Statically verifies stack depth limits ($\le 16$).
4. **Instruction Encoding**:
   - Header construction: 136-byte header with timestamp, big-endian UTF-16 program name, and hardware configuration flags (motor mask at byte 40-43, sensor mask at byte 32-37).
   - Instruction codes:
     - `0x01 00 00`: Program entry
     - `0x0C`: Wait block
     - `0x09`: Motor command (ports A-D, forward/reverse, power 1-100, rotation counters, motor wait masks)
     - `0x0D`: Variable assignment
     - `0x0E`: Comparison & conditional branch
     - `0x03 00 01`: Normal termination stop
5. **Two-Pass Jump Fixups**:
   - Resolves forward jump targets for `if / else` branches by patching relative bytecode pointer offsets.
6. **Compiler Quirk Fidelity**:
   - Accurately reproduces vendor compiler behavior: appends an automatic safety stop covering all active motors plus Port A if an explicit stop-all continuation is omitted.

---

### 3.5. 5-Module Compiler Split & Symbolic IR (`compiler*.py`, `ir.py`, `codegen.py`)

The compiler has been modularized into 5 focused files:
- [`compiler.py`](../python/knexflow_library/compiler.py): Public entry points (`compile_workspace`, `compile_wait_workspace`, `profile_program_resources`).
- [`compiler_blocks.py`](../python/knexflow_library/compiler_blocks.py): Blockly XML sanitization, block lowering, and bounded dynamic array (`N <= 8`) / procedure lowering.
- [`compiler_charts.py`](../python/knexflow_library/compiler_charts.py): Multi-thread chart layout (`<= 16` concurrent threads) and join barrier resolution.
- [`compiler_expressions.py`](../python/knexflow_library/compiler_expressions.py): Recursive-descent expression parser and smart-lowered math (`abs`, `min`, `max`, `clamp`, `%`, `sqrt`, `pow`, `log2`, `sin`, `cos`).
- [`compiler_flow.py`](../python/knexflow_library/compiler_flow.py): Structured control-flow (`if/else`, `while`, `repeat`, `break`, `continue`) and jump fixup passes.
- [`ir.py`](../python/knexflow_library/ir.py) & [`codegen.py`](../python/knexflow_library/codegen.py): Symbolic `ProgramIR`, `Instruction`, `Opcode`, `Label`, and `assemble_ir()` / `build_control_program()` emitter.

---

### 3.6. Pure-Software ISD2130 Audio, Vocal Tract Cues & 128×64 LCD (`isd2130.py`, `audio_cues.py`, `audio_pipeline.py`, `image.py`)

- [`isd2130.py`](../python/knexflow_library/isd2130.py): Clean-room Nuvoton ISD2130 4-bit Enhanced ADPCM encoder/decoder (`isd2130_encode`, `isd2130_decode`), eliminating any dependency on legacy 32-bit Windows `ISD.dll`.
- [`audio_cues.py`](../python/knexflow_library/audio_cues.py): Procedural telemetry audio cues (`ready`, `obstacle`, `warning`, `error`, `success`, `scan`, `click`, `low_battery`) and 3-formant robotic voice synthesis (`say`).
- [`audio_pipeline.py`](../python/knexflow_library/audio_pipeline.py): Synthesizes `soundArea` payloads during compilation and emits compact `soundDescriptors` + `soundSampleRate` metadata on `CompiledProgram`.
- [`image.py`](../python/knexflow_library/image.py): Page-based 128×64 monochrome bitmap encoder (up to 32 frames in 32 KB `imageArea`), GIF dithering, and procedural animations.

---

### 3.7. ESP32-S3 Wireless Bridge & `AUDIO_STAGE` Offload (`esp32.py`, `transport.py`)

- [`esp32.py`](../python/knexflow_library/esp32.py): Implements `Esp32SerialTransport` (DTR/RTS kept de-asserted), `Esp32TcpTransport` (SoftAP `192.168.4.1:3333` / STA), and `Esp32BleTransport` (`bleak` Nordic UART GATT), plus `discover_esp32_ports()`, `discover_esp32_ble_devices()`, `build_firmware_platformio()`, and `build_littlefs_partition()`.
- **ESP32 Audio Offload (`AUDIO_STAGE`):** `format_audio_offload_spec()`, `can_offload_audio_descriptors()`, and `_LineBridgeBase.stage_audio_offload()` allow `ProgramUploader` (`upload_dev` and `upload_to_slot`) to offload synthesis and ISD2130 encoding to the ESP32-S3's 8 MB PSRAM instead of streaming 128 KB `soundArea` over wireless links, with automatic fallback for non-offloadable `cue`/`voice` descriptors.

---

### 3.8. Portable `.knexproj` Bundler & In-Flight Debugger (`project.py`, `debugger.py`)

- [`project.py`](../python/knexflow_library/project.py): `KnexProject` single-file ZIP+CRC32 archive format storing KinexBasic drafts, Blockly XML, LCD frames, audio tracks, and 2D Virtual Arena layouts.
- [`debugger.py`](../python/knexflow_library/debugger.py): `ControllerDebugger` supporting hardware breakpoints (`'CF'`/`'CH'`), remote start/pause/resume/single-step (`'CA'`/`'CD'`/`'CE'`/`'CC'`), and live PIC float register read/write (`'CG'`).

---

## 4. Testing & Conformance Verification

The test suite in [`tests/python/`](../tests/python) contains tests using standard library `unittest`:

```powershell
python -m unittest discover -s tests\python -v
```

### Verification Dimensions
- **API & Serialization Fidelity ([`test_knexflow_library.py`](../tests/python/test_knexflow_library.py))**:
  - Validates program drafts, duplicate naming collisions, UTC ISO parsing, and CLI formatting.
- **Byte-for-Byte Golden Tests ([`test_portable_packages.py`](../tests/python/test_portable_packages.py))**:
  - Direct byte-level binary comparison against reference dumps (`tests/fixtures/compiler/*.official.json`).
  - Covers single motors, motor pairs, reverse rotation, distance conditionals (ports 1 through 6), comparison operators (`==`, `!=`, `<`, `<=`, `>`, `>=`), and variable assignment/reassignment arithmetic.

---

## 5. Architectural Evaluation

| Category | Finding / Metric | Evaluation |
|---|---|---|
| **Portability** | Requires only Python 3.10+ standard library. Optional `hidapi` for USB. | **Excellent**: Eliminates dependency on Windows 32-bit COM/.NET binaries. |
| **Correctness** | Verified byte-for-byte against decompiled official compiler fixtures. | **High Confidence**: Deterministic binary compatibility. |
| **Safety & Defensive Design** | Strict integer/float ranges, stack depth caps, safety motor stop generation. | **Robust**: Mitigates runaway hardware actions. |
| **Security** | XXE protection, atomic file replacements, path normalization. | **Secure**: Clean boundary controls. |

---

## 6. Milestone History & Completed Enhancements (Phases 5–31)

All originally identified architectural recommendations have been implemented:
1. **Procedural Calls & Runtime Loops**: Implemented parameterized `def`/`call`/`return`, runtime `while`/`repeat` loops, bounded dynamic arrays (`N <= 8`), and 16-thread concurrency.
2. **Display Image Generation**: Implemented 128×64 monochrome bitmap encoding, GIF dithering, and procedural animations in `image.py`.
3. **Sound Synthesizer / Converter**: Implemented pure-Python ISD2130 ADPCM (`isd2130.py`), retro SFX, RTTTL melodies, vocal-tract cues (`audio_cues.py`), and ESP32-S3 `AUDIO_STAGE` offload (`esp32.py`).
4. **Offline Web Studio & Wireless Bridge**: Bundled Web Studio inside `knexflow_library/web/`, added `knexflow studio` / `knexflow app`, and added ESP32-S3 Serial/Wi-Fi TCP/BLE bridges.
