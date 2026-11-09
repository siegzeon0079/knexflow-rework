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
    subgraph UI_Layer["Application & Backup Layer"]
        BrowserApp["K'NEX Flow Browser UI\n(HTML5 / JS / Blockly)"]
        BackupJSON["Program Library Backup\n(JSON Envelope v1)"]
        CLI["CLI Tool\n(python -m knexflow_library)"]
    end

    subgraph Core_Package["knexflow_library Subsystem"]
        LibInit["__init__.py\nProgram Record CRUD & Atomic I/O"]
        Comp["compiler.py\nPure-Python Bytecode Compiler\n(AST, Expression Parser, Fixup Linker)"]
        Pkg["packages.py\nCompiledProgram\n(Memory Validation & Checksums)"]
        Trans["transport.py\nProgramUploader & HidApiTransport\n(Report Framing & Protocol State Machine)"]
    end

    subgraph Hardware_Target["K'NEX Controller (USB HID)"]
        HID["USB HID Interface\nVID: 0x2A3A | PID: 0x03E8"]
        SlotFlash["Stored Controller Slots\n(Slots 0 - 9)"]
    end

    BrowserApp <-->|Export / Import JSON| BackupJSON
    BackupJSON <--> LibInit
    CLI --> LibInit
    CLI --> Trans

    BrowserApp -.->|Blockly XML| Comp
    Comp -->|Manifest / Bytecode| Pkg
    Pkg --> Trans
    Trans -->|64-Byte HID Reports| HID
    HID --> SlotFlash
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

## 6. Recommendations & Future Enhancements

1. **Procedural Calls & Runtime Loops**: Expand `compiler.py` from statically unrolled loops to dynamic runtime loop opcodes.
2. **Display Image Generation**: Implement a Python-native generator for the 32 KB LCD `imageArea` (currently initialized to zeros).
3. **Sound Synthesizer / Converter**: Build a WAV-to-PCM conversion pipeline matching the 128 KB sound area directory and checksum specification.
4. **Integration with Browser Backend**: Allow the web interface to optionally invoke the Python compiler service locally via HTTP or CLI instead of relying on PowerShell.
