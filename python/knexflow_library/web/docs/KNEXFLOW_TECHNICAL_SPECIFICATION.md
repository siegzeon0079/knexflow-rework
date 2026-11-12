# K'NEX Flow — Complete Technical Specification & Clean-Room Rebuild Blueprint

## Reverse-Engineered Hardware Architecture, Wire Protocols, Bytecode Virtual Machine, Compiler Internals, and Educational Robotics Bridge

> **Audience & Purpose:** This document is an exhaustive, completely self-contained engineering reference manual. It is written under clean-room engineering principles so that any developer, educator, or robotics team can recreate the entire **K'NEX Flow** ecosystem from scratch—including the USB HID communication driver, bytecode compiler, disassembler, text programming language (**KinexBasic**), visual Blockly blocks, procedural audio synthesizer, 128×64 LCD graphics pipeline, and ROS 2 bridge—**without requiring access to the original proprietary vendor files, Windows binaries, or decompilation tools.**

---

## Table of Contents

1. [System Overview & Architectural Philosophy](#1-system-overview--architectural-philosophy)
2. [Physical Hardware Specifications & Electrical Schematics](#2-physical-hardware-specifications--electrical-schematics)
3. [USB HID Transport Protocol & Wire Framing](#3-usb-hid-transport-protocol--wire-framing)
4. [Live Telemetry Stream & Sensor Calibration Mathematics](#4-live-telemetry-stream--sensor-calibration-mathematics)
5. [Control-Program Image Layout, Bytecode VM & Instruction Set](#5-control-program-image-layout-bytecode-vm--instruction-set)
6. [Compiler Pipeline, RPN Expression Engine & Linking Pass](#6-compiler-pipeline-rpn-expression-engine--linking-pass)
7. [Nuvoton ISD2130 Audio Architecture & 128×64 LCD Graphics](#7-nuvoton-isd2130-audio-architecture--12864-lcd-graphics)
8. [File & Package Formats (.knexpackage, .knexsound, .KNEX)](#8-file--package-formats-knexpackage-knexsound-knex)
9. [Hardware Safety Engineering & Historical Field Findings](#9-hardware-safety-engineering--historical-field-findings)
10. [Appendix A: Formal EBNF Grammar of the KinexBasic DSL](#appendix-a-formal-ebnf-grammar-of-the-kinexbasic-dsl)
11. [Appendix B: ROS 2 & Educational Robotics Bridge Specification](#appendix-b-ros-2--educational-robotics-bridge-specification)
12. [Appendix C: Factory Production & Smart Sensor EEPROM Specification](#appendix-c-factory-production--smart-sensor-eeprom-specification)
13. [Appendix D: Golden Test Fixtures with Exact Byte-by-Byte Hex Listings](#appendix-d-golden-test-fixtures-with-exact-byte-by-byte-hex-listings)
14. [Appendix E: Standalone Reference Implementation in Pure Python](#appendix-e-standalone-reference-implementation-in-pure-python)

---

## 1. System Overview & Architectural Philosophy

The **K'NEX Education Computer Control / Robotics Control Box** (originally released circa 2016) was designed as an interactive brick for STEM classrooms. The original software was tied to 32-bit Windows `.NET` and native x86 binaries (`K'Nex Robotics.exe`, `K'NEX_Control.dll`, `K'NEX_SupportClasses.dll`, and `ISD.dll`).

The goal of this project is to replace the entire vendor stack with an open, portable, zero-install software ecosystem:

- **Zero Runtime Dependencies**: The core Python compiler, package manager, and driver operate exclusively on the Python standard library.
- **Universal Intermediate Representation**: Visual Blockly blocks, text scripting (KinexBasic), and procedural Python APIs all compile to and decompile from a single canonical XML schema.
- **Compile-Time Bytecode Verification**: Prior to emitting binary output, the compiler disassembles and checks the control flow graph (CFG) to guarantee that all jump targets and thread entry points land on valid instruction boundaries.
- **Deterministic Golden Parity**: The compiler matches the binary output of the legacy vendor compiler across 57 official test fixtures.

```mermaid
flowchart TD
    subgraph UI["1. Authoring Layer (100% Round-Trip Parity)"]
        KBAS["KinexBasic Text Scripting\n(Indent-aware / BASIC keywords)"]
        BLK["Visual Blockly (39 Custom Blocks)\n(Zero-install WebHID Studio)"]
        SDK["Python Fluent SDK\n(KnexBox fluent API)"]
        SFC["IEC 61131-3 State Charts\n(Concurrent SFC visualizer)"]
    end

    subgraph Core["2. Compiler & Intermediate Representation"]
        XML["Canonical Blockly XML AST"]
        IR["Symbolic Linear IR (ir.py)\nLabels + Instructions"]
        ASM["Two-Pass Assembler (codegen.py)\nForward/Back Jump Fixups"]
        CFG["CFG Verifier (validate_bytecode_cfg)\nStrict Boundary Checking"]
        PKG["Binary Package Manifest\n(.knexpackage / JSON)"]
    end

    subgraph IO["3. Transport & Hardware Bridge"]
        DEMUX["DemuxedTransport\n(Thread-Safe Queue Splitter)"]
        ROS["ROS 2 Bridge / Navigation\n(Odometry + Collision Auto-Brake)"]
        USB["USB 2.0 Full-Speed HID\n(VID 0x2A3A : PID 0x03E8)"]
    end

    subgraph Brick["4. K'NEX Control Box Hardware"]
        MCU["Microchip PIC MCU (Flowchart VM)\n16 Threads | 16 Float Registers"]
        ACT["4x PWM H-Bridge Motors (A-D)\n6x Sensor Ports (1-6) | 2x TriLEDs\n128x64 Graphic LCD | 4-Key Membrane"]
        ISD["Nuvoton ISD2130 Voice IC\n128 KB Audio Flash Partition"]
    end

    KBAS <--> XML
    BLK <--> XML
    SDK --> XML
    XML --> SFC
    XML --> IR
    IR --> ASM
    ASM --> CFG
    CFG --> PKG
    PKG --> DEMUX
    ROS --> DEMUX
    DEMUX <-->|"64-Byte HID Reports (Report ID 0x00)"| USB
    USB <--> MCU
    MCU <--> ACT
    MCU <--> ISD
```

---

## 2. Physical Hardware Specifications & Electrical Schematics

### 2.1 Core Device Specifications

- **USB Vendor ID (VID):** `0x2A3A`
- **USB Product ID (PID):** `0x03E8`
- **USB Class:** Human Interface Device (`HIDClass`), native OS driver (`HidUsb`).
- **Product Name String:** `"Robotics Control Box"`
- **Main Microcontroller:** Microchip PIC18F high-density microcontroller running a 16-thread round-robin flowchart interpreter.
- **Audio Processor:** Nuvoton ISD2130 ChipCorder dedicated voice storage and playback IC wired to an internal 28 mm speaker.
- **Power Configuration:**
  - USB 5V VBUS supplies logic, flash memory, and USB transceivers only.
  - Motor outputs require external 9V DC (6× AA batteries or 9V 1.5A center-positive barrel jack).
  - Telemetry monitors the power rail: $<7.0\text{V}$ indicates impending brownout.

### 2.2 Port Pinouts & Electrical Details

#### 2.2.1 Motor Outputs (Ports A, B, C, D)

- **Connector:** Proprietary K'NEX custom 2-pin polarized snap-fit keyed socket (NOT standard JST or generic 2-pin header).
- **Drive Mode:** Dual H-bridge bi-directional PWM (duty cycle 0–100%, sign sets direction).
- **Ratings:** 0V to 9V DC, up to 1.0A continuous per channel.

```
       K'NEX Proprietary 2-Pin Polarized Motor Socket
                 +-------------+
          Pin 1  | [ + ] Keyed |  Phase 1 (OUT+) -> Driven by H-Bridge Leg A
          Pin 2  | [ - ] Notch |  Phase 2 (OUT-) -> Driven by H-Bridge Leg B
                 +-------------+
```

| Phase 1 | Phase 2 | Shaft Action | Electrical State |
| :---: | :---: | :--- | :--- |
| PWM (Duty) | GND | **Forward (CW)** | Direction = 1 |
| GND | PWM (Duty) | **Reverse (CCW)** | Direction = 2 |
| GND | GND | **Active Dynamic Brake** | Both legs shorted to ground (back-EMF absorption) |
| Hi-Z | Hi-Z | **Coast / Float** | Both legs floating |

#### 2.2.2 Sensor Inputs (Ports 1, 2, 3, 4, 5, 6)

- **Connector:** **Proprietary K'NEX custom molded 4-conductor keyed jack** (Often mistaken for RJ-11/RJ-12 phone jacks due to the modular look, but physical dimensions, pin pitch, and retaining latch geometry are strictly proprietary to K'NEX).
  > [!IMPORTANT]
  > **Physical Interfacing Notice:** Standard RJ-11, RJ-12 (6P4C/6P6C), or RJ-45 modular plugs **will not fit** into the K'NEX sensor sockets. For custom sensor construction or clean-room hardware clones:
  > 1. **Interfacing with Genuine K'NEX Bricks:** Developers must harvest original K'NEX molded cables, solder pigtail breakout adapters, or 3D-print a custom-keyed plug shell with custom metal contact leaves.
  > 2. **Clean-Room Hardware Reproductions (Custom Clone PCBs):** Designers can replace these proprietary receptacles with standard 2.54mm pitch headers, JST-XH (4-pin), or standard RJ-12 while maintaining the exact pinout below.
- **ADC Sampling:** 16-bit virtual resolution (oversampled 10-bit hardware ADC, 0–65535, $V_{\text{ref}} = 5.0\text{V}$).
- **Interchangeability:** Ports 1 through 6 are physically identical. The firmware dynamically identifies the connected sensor from its electrical signature and streams the detected ID in telemetry.

```
       K'NEX Proprietary 4-Conductor Sensor Jack
                 +---------------+
                 |  1  2  3  4   |  (Internal Leaf Spring Contacts)
                 | [=] [=] [=] [=] |
                 +----+     +----+
                      | Key | (Custom Retaining Latch)
```

| Pin | Designation | Voltage / Level | Description |
| :---: | :--- | :--- | :--- |
| **1** | `+5V VCC` | +5.0V DC ($\le 100\text{ mA}$) | Regulated excitation supply for active sensors. |
| **2** | `ANALOG IN` | 0.0V to 5.0V | Analog ADC channel ($R_{\text{in}} \approx 10\text{ k}\Omega$ pull-up). |
| **3** | `DIGITAL IN` | 0V / 5V TTL | Active-low digital line with internal pull-up / EEPROM 1-wire bus. |
| **4** | `GND` | 0V Reference | Common system return. |

#### 2.2.3 TriLED Outputs (Outputs 0 and 1)

- Labeled $\Delta 1$ (API index `0`) and $\Delta 2$ (API index `1`).
- Contains cross-wired red and green LEDs. Sourcing current in one direction produces Red, in reverse produces Green, and high-frequency toggling produces Yellow.

#### 2.2.4 Membrane Keypad & Display

- **Keypad:** 4 momentary tactile switches configured as active-low inputs: `START`, `STOP`, `UP`, `DOWN`.
- **Display:** 128×64 pixel graphic STN reflective monochrome LCD panel with green backlight.

---

## 3. USB HID Transport Protocol & Wire Framing

Communication with the hardware occurs over **64-byte USB HID reports** using **Report ID `0x00`**.

### 3.1 Operating System Framing Rules

- **Report Size:** Exactly **64 bytes** per report.
- **Windows APIs (`hidapi` / `pywinusb`):**
  - **Writes:** Prepend a leading `0x00` report ID byte, transmitting a **65-byte buffer** (`b"\x00" + report_64`).
  - **Reads:** When the API returns 65 bytes and byte 0 is `0x00`, strip byte 0 to yield the 64-byte payload.
- **WebHID (`navigator.hid`):**
  - **Writes:** Call `device.sendReport(0x00, buffer_64)`.
  - **Reads:** The incoming event `event.data` contains a 64-byte `DataView` with `event.reportId == 0`.

### 3.2 Protocol Synchronization & Response Signatures

The host initiates requests with a 2-byte command prefix `[Cmd0, Cmd1, ...]`.

- **Command Acknowledgement (Synchronous):** The device responds with a 64-byte report where **Byte 0 $< 0xFF$** (typically `0x01` or echoing `Cmd0`) and **Byte 1 is `0x4F` (`'O'`) for Success (ACK)** or **`0x4E` (`'N'`) for Failure (NAK)**. A typical ACK report begins:

  ```
  01 4F 1A 13 00 10 FF FF ... (padded to 64 bytes)
  ```

- **Telemetry Reports (Asynchronous):** The device automatically streams telemetry reports where **Byte 0 is always `0xFF`** and **Byte 1 is the packet subtype `0x00`, `0x01`, `0x02`, or `0x03`**.
- **Demultiplexing Rule:** Host transport layers must run a dedicated background read loop that inspects Byte 0:
  - If `Byte 0 == 0xFF`: Route to the telemetry subscriber callback.
  - If `Byte 0 < 0xFF`: Route to the synchronous command response queue.

### 3.3 Connection Handshake Sequence

Upon opening the USB device handle, execute this exact sequence:

```mermaid
sequenceDiagram
    autonumber
    participant Host as Host PC / Browser
    participant Brick as K'NEX Control Box

    Host->>Brick: Write [0x49, 0x41, 0x00...] ('IA') - Init Acquisition
    Note over Host: Delay 150 ms
    Host->>Brick: Write [0x41, 0x41, 0x00...] ('AA') - Query Firmware
    Note over Host: Delay 60 ms
    Host->>Brick: Write [0x41, 0x43, 0x00...] ('AC') - Query Status
    Note over Host: Delay 60 ms
    Host->>Brick: Write [0x49, 0x42, 0x01, 0x00...] ('IB' 1) - Enable Telemetry
    Note over Brick: Begins streaming 0xFF 0x00..0x03 reports at 20-50 Hz
```

### 3.4 Direct Hardware Actuation Commands (`'I*'`)

#### 3.4.1 Direct Motor Control (`'II'` / `0x49 0x49`)

Commands all 4 motor ports simultaneously in a single 64-byte report with sub-10 ms round-trip latency:

```
Offset 0..1   : 0x49, 0x49 ('I', 'I')
Offset 2..7   : Motor Slot 0 (Port A) - 6 bytes
Offset 8..13  : Motor Slot 1 (Port B) - 6 bytes
Offset 14..19 : Motor Slot 2 (Port C) - 6 bytes
Offset 20..25 : Motor Slot 3 (Port D) - 6 bytes
Offset 26..63 : 0x00 (padding to 64 bytes)
```

Each 6-byte motor slot has the structure:

- **`Offset +0` (Action, 1 byte):**
  - `0x00` = No change / Stop
  - `0x01` = Indefinite (continuous PWM drive at specified speed)
  - `0x02` = Time (run for parameter seconds)
  - `0x03` = Rotations (run for relative parameter rotations)
  - `0x04` = RotationsResetPosition (run for rotations and reset internal encoder accumulator; sending `Action=0x04, Param=0.0, Speed=0` performs an instant zero-speed encoder homing tare).
- **`Offset +1..+4` (Parameter, 4 bytes):** 32-bit IEEE-754 float in **Big-Endian** order (`>f`).
- **`Offset +5` (Speed, 1 byte):** Signed 8-bit integer (`-100` to `+100`):
  - Positive (`+1` to `+100`): Forward motion.
  - Negative (`-1` to `-100`): Reverse motion.
  - Zero (`0`): Active dynamic brake.

#### 3.4.2 TriLED Actuation (`'IJ'` / `0x49 0x4A`)

Controls both TriLED outputs in one report:

```
Offset 0..1 : 0x49, 0x4A ('I', 'J')
Offset 2    : Output 0 Enable Flag (0x01 = update channel, 0x00 = ignore)
Offset 3    : Output 0 Color Wire Code
Offset 4    : Output 1 Enable Flag (0x01 = update channel, 0x00 = ignore)
Offset 5    : Output 1 Color Wire Code
Offset 6..63: 0x00 (padding)
```

**TriLED Color Wire Codes:**

- `0` (`0x00`): Off / Black
- `1` (`0x01`): Green
- `2` (`0x02`): Red
- `4` (`0x04`): Yellow

#### 3.4.3 Sensor Peripheral Controls

- **Color Sensor White Illumination LED (`'IK'` / `0x49 0x4B`):**
  `[0x49, 0x4B, port_index (0..5 for Ports 1..6), state (0x01=ON, 0x00=OFF), 0x00...]`
- **Color Sensor Sensitivity Gain (`'IL'` / `0x49 0x4C`):**
  `[0x49, 0x4C, port_index (0..5), gain (0=S0, 1=S1, 2=S2), 0x00...]`

### 3.5 Execution & In-Flight Debugging Commands (`'C*'`)

| Command | Bytes 0..1 | Payload Structure | Action & Hardware Semantics |
| --- | --- | --- | --- |
| `CP_Start` | `0x43 0x41` | `Byte 2`: `0x00` (normal) or `0x01` (start paused) | Starts the **Volatile Development Slot (`255`)** image. **Has no slot selector parameter.** |
| `CP_Stop` | `0x43 0x42` | *(None, 0x00 padded)* | Halts interpreter threads (`state -> 0`). Must be paired with zero-speed `'II'` motor packets. |
| `CP_SingleStep` | `0x43 0x43` | *(None)* | Executes 1 instruction on paused threads; remains in `Paused` (`state=2`). |
| `CP_Pause` | `0x43 0x44` | *(None)* | Freezes active threads in RAM (`state -> 2`). LCD and LEDs hold state. |
| `CP_Resume` | `0x43 0x45` | *(None)* | Resumes execution from `Paused` back to `Running` (`state=1`). |
| `SetBreakPoints` | `0x43 0x46` | `Byte 2`: $N \in [0..30]$<br>`Bytes 3..3+2N-1`: $N \times$ `uint16 BE` addresses | Sets hardware address traps in MCU RAM. The scheduler halts threads and enters `Paused` when a thread PC matches. |
| `SetVariable` | `0x43 0x47` | `Byte 2`: `var_id` (`0..15`, user `5..15`)<br>`Bytes 3..6`: `float32 BE` | Injects a 32-bit float value directly into a live variable register in real time. |
| `RunUntilChange` | `0x43 0x48` | `Bytes 2..17`: 16 thread flags (`0` or `1`) | Runs until the state of the designated threads transitions. |

### 3.6 Memory Flash & Slot Upload Protocol (`'M*'`)

The physical unit has 10 stored user slots (`0..9`) and 1 volatile development slot (`255` / `0xFF`).
Each slot contains three memory partitions:

- **Area 0 (`controlProgram`):** 32,768 bytes (Bytecode, headers, configuration)
- **Area 1 (`imageArea`):** 32,768 bytes (LCD graphics)
- **Area 2 (`soundArea`):** 131,072 bytes (ISD2130 ADPCM voice bank)

#### Flash Upload Sequence

1. **Disable Telemetry:** Send `[0x49, 0x42, 0x00, 0x00...]`. Drain any queued `0xFF` reports.
2. **Preflight (`'MC'`):** Send `[0x4D, 0x43, slot, 0x00...]`. Await ACK (`response[1] == 0x4F`).
3. **Data Block Transfer (`'MD'`):** For each area (`0`, `1`, `2`) with non-zero length:
   - Round `usable_length` up to a multiple of **256 bytes**.
   - Loop `offset` from `0` to `padded_length - 256` in increments of `256`:
     - **At 4,096-byte boundaries (`offset % 4096 == 0`):** Send Phase-0 header and **wait for ACK**:

       ```
       [0x4D, 0x44, 0x00, slot, area_id, offset_hi, offset_mid, offset_lo, 0x00...]
       ```

     - **For each 256-byte chunk:** Send Phase-2 header **without waiting for ACK**:

       ```
       [0x4D, 0x44, 0x02, slot, area_id, offset_hi, offset_mid, offset_lo, 0x00...]
       ```

     - **Transmit four 64-byte reports:** Reports 0, 1, and 2 are sent without waiting. **Wait for ACK on the 4th report (`offset + 192`)**.
4. **Finalize Flash (`'MD'` Phase 3):** Compute 24-bit byte sums for each area (`sum(buffer) & 0xFFFFFF`). Send and **wait for ACK**:

   ```
   Byte 0..1  : 0x4D, 0x44 ('M', 'D')
   Byte 2     : 0x03 (Phase 3 = Finalize)
   Byte 3     : slot (0..9 or 0xFF)
   Byte 4..6  : controlProgram 24-bit BE checksum
   Byte 7..9  : imageArea 24-bit BE checksum
   Byte 10..12: soundArea 24-bit BE checksum (0 if no sound)
   Byte 13..15: soundLength 24-bit BE length (0 if no sound)
   ```

5. **Verify Slot Metadata (`'MA'`):** If `slot` is `0..9`, wait `150 ms`, then send `[0x4D, 0x41, slot, 0x00...]`:
   - `response[1]` must be `'O'` and `response[2]` must be `1` (slot occupied).
   - `response[3..8]`: `[year - 2000, month, day, hour, minute, second]`.
   - `response[9]`: Name character length $L$.
   - `response[10 : 10 + 2L]`: Program name in `UTF-16BE`.
6. **Re-Enable Telemetry:** Send `[0x49, 0x42, 0x01, 0x00...]` inside a `finally` block.

---

## 4. Live Telemetry Stream & Sensor Calibration Mathematics

When enabled (`'IB' 1`), the brick streams four 64-byte report packets at 20–50 Hz.

### 4.1 Telemetry Packet Layouts

#### Packet Type 0 (`0xFF 0x00`): Device Presence & Ports 1–3 ADC

```
Offset 0..1   : 0xFF, 0x00 (Packet Type Identifier)
Offset 2..8   : Sensor IDs for Ports 1..7 (0=None, 1=Distance, 2=Colour, 3=Button, 4=Sound)
Offset 9..12  : Motor Connected Bitmask for Ports A..D (16 = connected, 0 = absent)
Offset 13..14 : Output Connected Flags for Outputs 0..1 (32 = TriLED connected)
Offset 15..30 : Port 1 Raw ADC values (8 x 16-bit Big-Endian integers: raw[0]..raw[7])
Offset 31..46 : Port 2 Raw ADC values (8 x 16-bit Big-Endian integers: raw[0]..raw[7])
Offset 47..62 : Port 3 Raw ADC values (8 x 16-bit Big-Endian integers: raw[0]..raw[7])
Offset 63     : Reserved / Padding
```

#### Packet Type 1 (`0xFF 0x01`): Ports 4–7 ADC, TriLED Status & Keypad

```
Offset 0..1   : 0xFF, 0x01 (Packet Type Identifier)
Offset 2..17  : Port 4 Raw ADC values (8 x 16-bit Big-Endian integers)
Offset 18..33 : Port 5 Raw ADC values (8 x 16-bit Big-Endian integers)
Offset 34..49 : Port 6 Raw ADC values (8 x 16-bit Big-Endian integers)
Offset 50..51 : Port 7 (Onboard Microphone) Raw ADC (16-bit Big-Endian integer)
Offset 52..53 : Live TriLED Wire Colors for Outputs 0 and 1 (0=Off, 1=Green, 2=Red, 4=Yellow)
Offset 54     : Membrane Keypad State (Active-low, decoded as: data[54] ^ 0x0F):
                - Bit 0 (0x01): START button
                - Bit 1 (0x02): STOP button
                - Bit 2 (0x04): UP button
                - Bit 3 (0x08): DOWN button
Offset 55     : Wi-Fi expansion card fitted flag (0 = absent, non-zero = present)
Offset 56..63 : Reserved / Padding
```

#### Packet Type 2 (`0xFF 0x02`): Closed-Loop Motor Status, Battery & Interpreter State

```
Offset 0..1   : 0xFF, 0x02 (Packet Type Identifier)
Offset 2..5   : Commanded Motor Speeds for Ports A..D (-100 to +100, signed int8)
Offset 6..9   : Applied Motor PWM Power for Ports A..D (-100 to +100, signed int8)
Offset 10..13 : Motor PID Closed-Loop Error Terms for Ports A..D
Offset 14     : Motor Error Bitmask (Bit 0=A, Bit 1=B, Bit 2=C, Bit 3=D)
Offset 15     : Power Supply Voltage Byte: Voltage (V) = data[15] / 16.0
Offset 16     : High Power Band Flag (1 = 9V power switch ON, 0 = USB 5V logic only)
Offset 17     : Interpreter State (0 = Stopped, 1 = Running, 2 = Paused)
Offset 18     : Active Program Number (0..9 = Stored Slot, 255 = Development Program)
Offset 19     : Stop / Error Code (StopCodes enum 0..15)
Offset 20     : Error Parameter Byte
Offset 21..22 : Error Bytecode Address (16-bit Big-Endian instruction pointer)
Offset 23..63 : Reserved / Padding
```

**`StopCodes` Lookup Table:**

- `0` = `NoError`
- `1` = `FinishedNormally`
- `2` = `NoProgramToRun`
- `3` = `InvalidThread`
- `4` = `GOStoppedIt` (Stopped by USB command)
- `5` = `MenuStoppedIt` (Stopped by keypad button)
- `6` = `InvalidProgram`
- `7` = `MotorError`
- `8` = `StackFull`
- `9` = `InvalidExpression`
- `10` = `StackUnderflow`
- `11` = `RepeatIs0`
- `12` = `VariableNotSet`
- `13` = `Divide0`
- `14` = `MotorSpeedOutOfRange`
- `15` = `CommsDisconnect`

#### Packet Type 3 (`0xFF 0x03`): Thread PCs & Live Variable Registers

```
Offset 0..1   : 0xFF, 0x03 (Packet Type Identifier)
Offset 2..33  : Program Counters for Threads 0..15 (16 x 16-bit Big-Endian integers)
                (0xFFFF indicates the thread is terminated or inactive)
Offset 34..58 : Live Variable Watch Records (up to 5 records x 5 bytes):
                - Byte 0: Variable index (0..15, 0xFF = unused record)
                - Bytes 1..4: Current 32-bit float value (Big-Endian IEEE-754)
Offset 59..63 : Reserved / Padding
```

### 4.2 Sensor Calibration Mathematics

#### 1. Ultrasonic Distance Sensor (`SensorID = 1`)

Raw ADC values range from $173$ to $14,251$. Clamping and linear interpolation produce distance in millimeters:

$$\text{raw}_{\text{clamped}} = \min(14251, \max(173, \text{raw}_0))$$

$$\text{Distance (mm)} = 30.0 + \frac{(\text{raw}_{\text{clamped}} - 173) \times (2500.0 - 30.0)}{14251 - 173}$$

$$\text{Distance (cm)} = \frac{\text{Distance (mm)}}{10.0}$$

#### 2. Push Button (`SensorID = 3`)

Uses an active-low threshold against internal pull-up:

$$\text{State} = \begin{cases} 1 \text{ (Pressed)}, & \text{if } \text{raw}_0 < 32768 \\ 0 \text{ (Released)}, & \text{if } \text{raw}_0 \ge 32768 \end{cases}$$

#### 3. Dual-Chip Colour & Light Sensor (`SensorID = 2`)

- **Light Level Channel 1 (`light(p)`):** $\min(100, \text{round}(\frac{\text{raw}_0}{19456} \times 100))$
- **Light Level Channel 2 (`light2(p)`):** $\min(100, \text{round}(\frac{\text{raw}_4}{19456} \times 100))$
- **Differential Edge Tracking (`lightdiff(p)`):** $|\text{Light}_1 - \text{Light}_2|$
- **Color Hue Classification:** Projected from RGB triplet $(\text{raw}_1, \text{raw}_2, \text{raw}_3)$ into standard HSV hue $[0^\circ, 360^\circ)$:
  - **Red:** $347^\circ \le \text{Hue} \le 358^\circ$
  - **Yellow:** $4^\circ \le \text{Hue} \le 20^\circ$
  - **Green:** $21^\circ \le \text{Hue} \le 203^\circ$
  - **Orange:** $204^\circ \le \text{Hue} \le 339^\circ$
  - **Blue:** $340^\circ \le \text{Hue} \le 346^\circ$
  - **Violet:** $\text{Hue} < 4^\circ \lor \text{Hue} = 359^\circ$

#### 4. Sound Level Sensor / Microphone (`SensorID = 4` / Port 7)

- **Legacy DLL / Microcontroller Firmware Transfer Function:**
  $$\text{Sound \%} = \min\left(100, \max\left(0, \text{round}\left(\frac{(\text{raw}_0 - 26624) \times 100}{65536 - 26624}\right)\right)\right)$$

- **Physical Electret Bias & Calibrated Normalization:**
  The physical onboard microphone on Port 7 is an electret capsule AC-coupled to an analog op-amp biased at a quiescent DC baseline of $\approx 26080$ ($\approx 1.31\text{ V}$, ADC $407.5 \times 64$). Acoustic waves produce AC swings of $\pm 300$ to $\pm 600$ ADC counts around this baseline ($25600 \dots 26500$). Because quiescent baseline $26080 < 26624$ ($0\text{x}6800$), the legacy subtraction formula evaluates to $0\%$ in quiet ambient and normal claps in both host telemetry and standalone opcode `0x08 0x76` (`mic()`). Host telemetry (`KnexHidEngine`, `monitor_sensors`) normalizes acoustic levels ($0\text{--}100\%$) via dynamic EWMA baseline tracking ($\alpha = 0.02$), AC amplitude deviation $\Delta = |raw_0 - \text{baseline}|$, a 40-count ambient electrical/noise gate, a 500-count full-scale span, and peak hold with smooth envelope decay ($\approx 0.88$ factor per report).

---

## 5. Control-Program Image Layout, Bytecode VM & Instruction Set

Every compiled program occupies a fixed **32,768-byte** partition. The first 136 bytes contain the program header, and executable bytecode begins at offset `136` (`0x0088`).

### 5.1 The 136-Byte Program Header

```
Offset 0x00..0x1F (32 B)  : 16-Thread Entry Vector Table (16 x uint16 Big-Endian).
                            - Thread 0 entry address is always 0x0088 (offset 136).
                            - Threads 1..15 point to the offset of their THREAD_START opcode.
                            - Unused threads are set to 0x0000.
Offset 0x20..0x25 (6 B)   : Sensor Port Requirements (Ports 1..6):
                            - 0 = None, 1 = Distance, 2 = Colour, 3 = Button, 4 = Sound.
Offset 0x26..0x27 (2 B)   : Reserved (0x0000).
Offset 0x28..0x2B (4 B)   : Motor Port Requirements (Ports A..D):
                            - 16 (0x10) if used by program, 0 if unused.
Offset 0x2C..0x2F (4 B)   : Reserved.
Offset 0x30..0x31 (2 B)   : TriLED Output Requirements (Outputs 0..1):
                            - 32 (0x20) if used by program, 0 if unused.
Offset 0x32..0x37 (6 B)   : Reserved.
Offset 0x38..0x3D (6 B)   : Sensor Port Configuration (Ports 1..6):
                            - Bit 7 (0x80): White LED illumination enable.
                            - Bits 0..1: Color sensor sensitivity gain (0, 1, 2).
Offset 0x3E..0x40 (3 B)   : Reserved.
Offset 0x41..0x46 (6 B)   : Compilation Timestamp: [Year % 100, Month, Day, Hour, Min, Sec].
Offset 0x47 (1 B)         : Program Name Character Length L (max 25).
Offset 0x48..0x48+2L-1    : Program Name UTF-16BE encoded string (up to 50 bytes).
Offset 0x48+2L..0x87      : Zero-padding to offset 136 (0x0088).
Offset 0x88..end          : Executable Bytecode Stream.
```

### 5.2 Flowchart Instruction Framing & Control Flow

The PIC microcontroller does not execute linear sequential machine code; it processes a graph of flowchart nodes:

```
+--------------------+------------------------+-----------------------+-------------------------------+
| Header Byte (1 B)  | Compile ID (2 B, BE)   | Operands (Variable)   | Optional Goto Target (2 B, BE)|
| [Bit 7: Goto Flag] | [Flowchart Item ID]    | [Opcode-Specific +    | [Present ONLY if Header       |
| [Bits 0..6: Opcode]|                        |  RPN Expressions]     |  Bit 7 (0x80) is set]         |
+--------------------+------------------------+-----------------------+-------------------------------+
```

- **Bit 7 (`0x80`) of Header:** The **Goto Target Flag**.
  - If Bit 7 is **0**: Normal execution falls through to the next sequential instruction.
  - If Bit 7 is **1**: The instruction ends with an explicit **2-byte Big-Endian absolute target address** (`goto_target`), routing execution to an earlier or distant node.
- **Compile ID (2 bytes, Big-Endian):** Unique ID assigned to each flowchart block for debugging, simulator tracing, and breakpoint mapping.

### 5.3 Complete Instruction Set Architecture (Opcodes 0x01–0x0F)

| Opcode | Mnemonic | Operands Layout | Behavioral Semantics |
| :---: | --- | --- | --- |
| `0x01` | `THREAD_START` | *(None)* | Entry point for a thread context. Target of entry vector table. |
| `0x02` | `PROCEDURE_START` | *(None)* | Entry point for a callable procedure subroutine. |
| `0x03` | `STOP_THREAD` | *(None)* | Halts only the current thread (`thread_pc -> 0xFFFF`). |
| `0x04` | `STOP_ALL_THREADS` | *(None)* | Master program halt. Immediately clears all 16 thread flags and stops motors. |
| `0x05` | `GOSUB` | `[target: uint16 BE] [count: RPN expr]` | Pushes return address onto 14-entry call stack, calling procedure at `target` `count` times. |
| `0x06` | `RETURN` | *(None)* | Returns from procedure call or decrements repetition counter. |
| `0x07` | `NOP` | *(None)* | No-operation placeholder. |
| `0x08` | `SET_OUTPUTS` | `[ch0_val: uint8] [ch1_val: uint8]` | Sets TriLEDs: `0`=Off, `1`=Red, `4`=Green, `5`=Yellow, `128` (`0x80`)=Unchanged. |
| `0x09` | `SET_MOTORS` | `[action: uint8] [amount: RPN expr] [wait_mask: uint8] [count: uint8]`<br>followed by `count` records of:<br>`[motor_idx: uint8] [dir: uint8] [speed: RPN expr]` | Commands motors. `action`: `1`=Indefinite, `3`=Rotations. `dir`: `0`=Stop, `1`=Fwd, `2`=Rev. `wait_mask`: Bitmask `(1 << motor_idx)` causing thread to block until rotations complete. |
| `0x0A` | `OUTPUT_SOUND` | `[sound_id: uint8] [action: uint8] [volume: uint8 (0..100)]` | Triggers ISD2130 sound playback. `action`: `0`=Once, `1`=OnceWait, `2`=Loop, `3`=Stop. |
| `0x0B` | `OUTPUT_IMAGE` | `[selector: uint8]` | Renders 1,024-byte bitmap `0x00..0x1F` to LCD, or `0xFF` to clear display. |
| `0x0C` | `WAIT` | `[duration_sec: RPN expr]` | Pauses thread for duration. Opcode `0x8C` (`WAIT` + Goto) with 0.0s serves as an unconditional jump. |
| `0x0D` | `MAKE` | `[mode: uint8 (1)] [var_id: uint8] [val: RPN expr]` | Evaluates RPN expression and stores float32 result in register `var[var_id]`. |
| `0x0E` | `DECISION` | `[cmp: uint8] [left: RPN] [right: RPN] [false_target: uint16 BE]` | Conditional branch (`0`:`==`, `1`:`!=`, `2`:`>`, `3`:`>=`, `4`:`<`, `5`:`<=`). If True, falls through (or follows goto); if False, branches to `false_target`. |
| `0x0F` | `OUTPUT_TEXT` | `[line_count: uint8]` (`0`=clear LCD, `4`=full screen).<br>Each line: `[seg_count: uint8]`.<br>Text: `[0x80 \| len] [UTF-16BE bytes]`.<br>Expr: `[0x00] [RPN expr]`. | Formats literal text or live numerical expressions to LCD lines 0..3. |

### 5.4 Reverse Polish Notation (RPN) Expression Bytecode

All numerical values in instruction operands are encoded as postfix RPN byte sequences terminated by `0x10` (`RPN_END`):

| Token Byte | Immediate Payload | Operation Description |
| :---: | --- | --- |
| `0x01` | *(None)* | Float32 Addition (`+`) |
| `0x02` | *(None)* | Float32 Subtraction (`-`) |
| `0x03` | *(None)* | Float32 Multiplication (`*`) |
| `0x04` | *(None)* | Float32 Division (`/`) |
| `0x05` | *(None)* | Float32 Unary Negation (`-`) |
| `0x06` | `1 byte (id)` | **Load Variable / Hardware Register:**<br>• `0x00..0x0F`: Read variable `var0..var15` (user variables allocate `0x05..0x0F`).<br>• `0xFA`: `elapsed_time()` — reads runtime execution seconds as float32.<br>• `0xFB`: `random()` — hardware PRNG float in $[0.0, 1.0)$. |
| `0x07` | `4 bytes (float32 BE)` | **Push Float32 Constant (Big-Endian IEEE-754 `>f`).**<br>Example: `1.0` = `07 3F 80 00 00`, `30.0` = `07 41 F0 00 00`. |
| `0x08` | `1 byte (method \| port-1)` | **Read Sensor / Hardware Input:**<br>• `0x00..0x05`: Distance Ports 1..6 (mm)<br>• `0x30..0x35`: Light Sensor Channel 1 (0–100%)<br>• `0x40..0x45`: Light Sensor Channel 2 (0–100%)<br>• `0x50..0x55`: Light Difference $\Delta$<br>• `0x60..0x65`: Push Button Ports 1..6 (`1.0`=pressed, `0.0`=released)<br>• `0x76`: Onboard Microphone `mic()` (Port 7)<br>• `0x90..0x93`: Motor Commanded Speed (Ports A..D)<br>• `0xA0..0xA3`: Motor Commanded Direction (Ports A..D) |
| `0x10` | *(None)* | **`RPN_END`:** Terminates expression; stack depth must be exactly 1. |

---

## 6. Compiler Pipeline, RPN Expression Engine & Linking Pass

### 6.1 Two-Pass Linking & Control Flow Graph Resolution

The compiler avoids fragile byte-offset calculations by operating across three clean compilation stages:

1. **AST Lowering & Block Expansion:** Converts input (Blockly XML or KinexBasic text) into a linear list of symbolic Intermediate Representation (IR) instructions ([`ir.py`](../python/knexflow_library/ir.py)). Loops and branches emit symbolic label references (`Label("L_body")`, `Label("L_exit")`).
2. **First Assembler Pass (Address Assignment):** Emits instruction headers, compile IDs, and operands to calculate exact byte lengths. Records the start address of every labelled block.
3. **Second Assembler Pass (Target Linking):** Patches branch operands (`false_target` in `DECISION`, jump target in `GOSUB`, and `goto_target` in instructions with bit 7 set) with their 16-bit Big-Endian addresses.
4. **CFG Validation Pass:** The resulting binary is fed into [`validate_bytecode_cfg()`](../python/knexflow_library/compiler.py) before writing to disk, confirming that:
   - Bytecode disassembles strictly without errors.
   - All 16 thread entry vectors in the 136-byte header point to valid instruction boundaries.
   - Every branch and goto target lands on an instruction boundary.

### 6.2 Vendor Quirks Required for Byte-Exact Golden Parity

To match the vendor compiler output byte-for-byte:

1. **Reverse Compile ID Allocation:** In a linear sequence, block IDs are assigned **in reverse order from bottom to top**:
   - `THREAD_START` is always `id = 0`.
   - The trailing program stop is always `id = 1`.
   - An automatically inserted motor safety stop is always `id = 2`.
   - User blocks are assigned IDs starting from `id = 3` upwards, walking backward from the bottom block to the top block.
2. **Automatic Motor Safety Stop Quirk:** If a chart commands any motor and does not end with an explicit `stop all`, the compiler automatically inserts a safety stop instruction (`SET_MOTORS` stop). This instruction stops `required_motors | {0}` (Motor A is always stopped, even if only Motors B, C, or D were used in the program).

---

## 7. Nuvoton ISD2130 Audio Architecture & 128×64 LCD Graphics

### 7.1 ISD2130 Audio Partition Layout (`131,072` Bytes)

The controller allocates an exact 128 KB flash sector for audio assets. The directory structure is laid out as follows:

```
+--------------------------------------------------------------------------+
| 0x0000..0x0004 (5 B)  : Magic Header [ 0xCF, 0xFF, 0xFF, 0x00, 0x00 ]    |
| 0x0005..0x0016 (18 B) : Padding Bytes [ 0xFF, 0xFF, ... 0xFF ]           |
| 0x0017..EntryN (6N B) : Directory Table (6 bytes per sound asset):       |
|                         - Bytes 0..2: 24-bit Little-Endian Start Offset  |
|                         - Bytes 3..5: 24-bit Little-Endian End Offset    |
|                         (First entry begins at offset 34 + 6 * N)         |
| Directory End (6 B)   : Directory Trailer [ 0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF ] |
| Trailer + 6 (2 B)     : Sound Asset Count N (16-bit Big-Endian)          |
| Trailer + 8 (3 B)     : 24-bit Big-Endian Checksum (see formula below)   |
| Payload Area          : Concatenated ISD2130 Enhanced ADPCM4 payloads    |
| Remaining to 128 KB   : 0x00 padding to 131,072 bytes                    |
+--------------------------------------------------------------------------+
```

#### Checksum Calculation

The 24-bit sound checksum is computed over the entire 131,072-byte buffer with the 3 checksum bytes temporarily treated as zero:

$$\text{Checksum} = \left(\sum_{i=0}^{131071} \text{Area}_i \quad \text{where } \text{Area}_{[\text{cksum\_off}\dots\text{cksum\_off}+2]} = 0\right) \pmod{2^{24}}$$

#### Audio Codec Parameters

- **Sampling Frequency:** 8,000 Hz, 16-bit mono PCM input.
- **Compression Mode:** `Enhanced ADPCM4` (`CompType = 12`, `SRCode = 3`, clock 2.048 MHz).
- **Acoustic Harmonic Enhancement:** Miniature speakers roll off steeply below 500 Hz. For notes $< 800\text{ Hz}$, add 20% 2nd harmonic and 10% 3rd harmonic to achieve clear, resonant output:

$$\text{Sample}(t) = A \cdot E(t) \cdot \left[0.70\sin(\omega t) + 0.20\sin(2\omega t) + 0.10\sin(3\omega t)\right]$$

### 7.2 128×64 LCD Graphic Bitmap Packing (`32,768` Bytes)

The `imageArea` stores up to 32 frames of 1,024 bytes each ($128 \times 64 / 8 = 1024$ bytes):

- **Screen Geometry:** 128 columns wide by 64 rows high.
- **Band Layout:** Divided horizontally into **8 page bands** (Bands 0..7), with each band containing 8 vertical rows:
  - Band 0: Rows 0..7
  - Band 1: Rows 8..15
  - ...
  - Band 7: Rows 56..63
- **Column Order:** Within each band, 128 column bytes are stored left-to-right ($x = 0 \dots 127$).
- **Bit Mapping:**
  - `1` = Dark pixel (visible on green display), `0` = Light background.
  - **Bit 7 (`0x80`) is the TOP row** of the band ($y = \text{band} \times 8 + 0$).
  - **Bit 0 (`0x01`) is the BOTTOM row** of the band ($y = \text{band} \times 8 + 7$).

```python
def encode_lcd_bitmap(pixels: list[list[int]]) -> bytes:
    """Encode a 128x64 grid (pixels[y][x]) into 1024 native controller bytes."""
    out = bytearray(1024)
    for band in range(8):
        band_y = band * 8
        band_offset = band * 128
        for x in range(128):
            byte_val = 0
            for bit in range(8):
                if pixels[band_y + bit][x]:
                    byte_val |= (1 << (7 - bit))
            out[band_offset + x] = byte_val
    return bytes(out)
```

---

## 8. File & Package Formats (.knexpackage, .knexsound, .KNEX)

### 8.1 `.knexpackage` (Compiled JSON Package)

```json
{
  "name": "Patrol Robot",
  "compiler": "knexflow-python",
  "controlProgram": "<Base64 encoded 32,768-byte control buffer>",
  "controlProgramLength": 215,
  "imageArea": "<Base64 encoded 32,768-byte image buffer>",
  "imageLength": 1024,
  "soundArea": "<Base64 encoded 131,072-byte sound buffer>",
  "soundLength": 41085,
  "soundChecksum": 486043,
  "motorPorts": ["A", "B"],
  "outputChannels": [0],
  "sensorPorts": [2],
  "sensorRequirements": [
    {"port": 2, "sensorId": 1, "type": "distance", "units": "mm"}
  ]
}
```

### 8.2 `.knexsound` (Portable Sound Bundle Archive)

Standard ZIP archive containing:

- `sound_manifest.json`: Metadata listing asset count, checksum, and an array of individual asset objects:

  ```json
  {
    "format": "knexflow-sound-bundle",
    "version": 1,
    "soundCount": 2,
    "soundLength": 82136,
    "soundChecksum": 2292427,
    "assets": [
      {"index": 0, "filename": "sound_000.bin", "length": 41045, "sha256": "..."}
    ]
  }
  ```

- Binary payload files: `sound_000.bin`, `sound_001.bin`, etc.

### 8.3 Legacy `.KNEX` Project Files

Stored as **UTF-16LE** Windows INI-style text. Flowchart blocks are defined under `[FlowCharts]` as comma-separated records:

```ini
[Control Progam]
Name=Rover
Date=639291284664095029
NumberOfNewFlowChart=1
[FlowCharts]
StartFlowChart=1
FC_Size=160,280
FCI_Start=40,5,2,-1,Start,Main Program
FCI_Output=40,50,3,-1,SwitchMotor,True,1,40,False,0,,False,0,,True,1,40,Indefinite,,False
FCI_Decision=40,90,4,2,Is,0,"2 {K}",LessThan,200
FCI_Stop=40,140,-1,-1,StopAll,
EndFlowChart=1
[Sensors]
Sensor0=NoSensor
Sensor1=Distance
Motor0=Motor
Motor1=Motor
```

---

## 9. Hardware Safety Engineering & Historical Field Findings

### 9.1 Root Cause Analysis: The "Motor A Incident"

During early hardware testing, a sound-only program was uploaded to stored slot 0, followed by sending `CP_Start(false)` (`0x43 0x41 0x00`). Motor A moved unexpectedly.

Decompilation of `ConnectionComms.cs` and `MainFrame.cs` revealed the underlying issue:

1. **The `'CA'` (`CP_Start`) command has no slot parameter.**
2. In the vendor desktop application, clicking "Run" always compiles the program into memory, uploads it to the **Volatile Development Program Buffer (`slot = -1` / wire `0xFF`)**, and then sends `'CA'`.
3. The `'CA'` command **only** executes whatever code currently resides in the volatile development area (`0xFF`).
4. If a host uploads a program to a stored slot (`0..9`) and then sends `'CA'`, the microcontroller executes the *previous* code left in development slot `255`, **not** the newly uploaded stored slot.

### 9.2 Critical Safety Rules for Developers

1. **Never Send `'CA'` Following Stored-Slot Uploads:** Programs saved to slots `0..9` must be started manually by the user pressing the physical `START` button on the controller keypad.
2. **Dual-Command Emergency Stop:** To halt all physical motion, always issue `'CB'` (`CP_Stop`) **and** follow it with an `'II'` (`SetMotorValue`) command setting speeds for motors A, B, C, and D to zero.
3. **150 ms Flash Commit Delay:** When flashing firmware slots, wait at least $150\text{ ms}$ before querying metadata or restoring telemetry, allowing on-chip EEPROM write cycles to complete.

---

## Appendix A: Formal EBNF Grammar of the KinexBasic DSL

KinexBasic is a beginner-friendly text language with cross-language parity across both JavaScript (`js/text-programming.js`) and Python (`parser.py`). It supports both Python-style 4-space indentation and explicit BASIC-style block terminators (`endif`, `wend`, `endrepeat`).

```ebnf
(* ========================================================================== *)
(* Formal EBNF Grammar Specification for KinexBasic                           *)
(* ========================================================================== *)

program             = { top_level_item } ;

top_level_item      = procedure_def
                    | thread_def
                    | statement
                    | comment ;

(* --- Block Structure --- *)
block_body          = INDENT, { statement }, DEDENT
                    | { statement }, block_terminator ;

block_terminator    = "endif" | "endfor" | "next", [ identifier ]
                    | "endwhile" | "wend" | "endrepeat" | "endwaituntil"
                    | "endprocedure" | "endthread" | "endswitch" ;

(* --- Definitions --- *)
procedure_def       = "procedure", identifier, [ ":" ], EOL, block_body ;
thread_def          = "thread", identifier, [ ":" ], EOL, block_body ;

(* --- Statements --- *)
statement           = motor_stmt
                    | drivetrain_stmt
                    | stop_stmt
                    | wait_stmt
                    | sensor_hw_stmt
                    | display_stmt
                    | sound_stmt
                    | variable_stmt
                    | array_decl_stmt
                    | const_decl_stmt
                    | procedure_call_stmt
                    | loop_stmt
                    | if_stmt
                    | switch_stmt ;

(* --- Actuators & Drivetrain --- *)
motor_stmt          = "motor", motor_port, motor_direction, [ "at", expr ], [ "for", number, "rotations" ] ;
drivetrain_stmt     = "drive", ( "forward" | "reverse" ), number, [ "cm" | "mm" | "inches" ], [ "at", number ]
                    | "turn", ( "left" | "right" ), number, [ "deg" | "degrees" ], [ "at", number ] ;
stop_stmt           = "stop", [ "all" | "motor", motor_port | motor_port ] ;

(* --- Timing --- *)
wait_stmt           = "wait", number, [ "s" | "sec" | "seconds" ] ;

(* --- Hardware Outputs & Sensors --- *)
sensor_hw_stmt      = "led", port_id, ( "on" | "off" )
                    | "gain", port_id, ( "0" | "1" | "2" | "S0" | "S1" | "S2" )
                    | "output", output_port, expr ;

display_stmt        = "display", [ "line", lcd_line ], string_or_expr
                    | "clear", [ "display" | "lcd" ]
                    | "image", ( integer | "clear" ) ;

sound_stmt          = "sound", integer, [ "action", integer ], [ "volume", integer ]
                    | "note", identifier, [ "for" ], number
                    | "tone", number, [ "for" ], number
                    | "synth", identifier ;

(* --- Variables & Arrays --- *)
const_decl_stmt     = "const", identifier, "=", number ;
array_decl_stmt     = "array", identifier, "[", integer, "]" ;
variable_stmt       = ( "set" | "let" ), identifier, [ "[", expr, "]" ], "=", expr ;
procedure_call_stmt = "call", identifier, [ "times", integer ] ;

(* --- Control Flow --- *)
loop_stmt           = "loop", [ "forever" ], [ ":" ], EOL, block_body
                    | "while", condition, [ "max", integer ], [ ":" ], EOL, block_body
                    | "repeat", expr, [ "times" ], [ ":" ], EOL, block_body
                    | "break" | "continue" ;

if_stmt             = "if", condition, [ ":" ], EOL, block_body,
                      { ( "elif" | "elseif" ), condition, [ ":" ], EOL, block_body },
                      [ "else", [ ":" ], EOL, block_body ] ;

switch_stmt         = "switch", expr, [ ":" ], EOL,
                      { "case", expr, [ ":" ], EOL, { statement } },
                      [ ( "default" | "case else" ), [ ":" ], EOL, { statement } ],
                      "endswitch" ;

(* --- Expressions & Operators --- *)
condition           = boolean_or ;
boolean_or          = boolean_and, { "or", boolean_and } ;
boolean_and         = boolean_not, { "and", boolean_not } ;
boolean_not         = [ "not" ], comparison ;
comparison          = expr, ( "==" | "!=" | "<" | "<=" | ">" | ">=" ), expr
                    | "(", condition, ")" ;

expr                = term, { ( "+" | "-" ), term } ;
term                = factor, { ( "*" | "/" ), factor } ;
factor              = [ "-" ], primary ;
primary             = number
                    | identifier, [ "[", expr, "]" ]
                    | sensor_read
                    | "(", expr, ")" ;

sensor_read         = "distance", "(", port_id, ")"
                    | "button", "(", port_id, ")"
                    | "light", "(", port_id, ")"
                    | "light2", "(", port_id, ")"
                    | "lightdiff", "(", port_id, ")"
                    | "mic", "(", ")"
                    | "elapsed_time", "(", ")"
                    | "random", "(", ")" ;

(* --- Lexical Tokens --- *)
motor_port          = "A" | "B" | "C" | "D" ;
motor_direction     = "forward" | "reverse" | "fwd" | "rev" ;
port_id             = "1" | "2" | "3" | "4" | "5" | "6" ;
output_port         = "0" | "1" ;
lcd_line            = "0" | "1" | "2" | "3" ;
number              = digit, { digit }, [ ".", { digit } ] ;
identifier          = ( letter | "_" ), { letter | digit | "_" } ;
```

---

## Appendix B: ROS 2 & Educational Robotics Bridge Specification

The ROS 2 bridge ([`knexflow_library.ros`](../python/knexflow_library/ros/)) provides a standard bridge to ROS 2 (Humble/Iron/Jazzy) and visualization tools (RViz2, Foxglove Studio).

### B.1 Kinematics & 2nd-Order Midpoint Odometry

Default geometry for K'NEX mobile bases:

- Wheel diameter $D = 0.054\text{ m}$ ($54\text{ mm}$, circumference $C = \pi D \approx 0.1696\text{ m}$)
- Track width (wheelbase) $L = 0.135\text{ m}$ ($135\text{ mm}$)

#### Inverse Kinematics (Twist to Motors)

Given linear velocity $v_x$ and rotational velocity $\omega_z$:

$$v_{\text{left}} = v_x - \frac{\omega_z \cdot L}{2}, \qquad v_{\text{right}} = v_x + \frac{\omega_z \cdot L}{2}$$

If $|v_{\text{left}}| > v_{\max}$ or $|v_{\text{right}}| > v_{\max}$, scale both by $\frac{v_{\max}}{\max(|v_{\text{left}}|, |v_{\text{right}}|)}$ to preserve heading curvature.

#### Forward Odometry Integration (2nd-Order Runge-Kutta / Midpoint)

Given wheel rotation changes $\Delta R_{\text{left}}$ and $\Delta R_{\text{right}}$ over time $\Delta t$:

$$\Delta d = \frac{(\Delta R_{\text{right}} + \Delta R_{\text{left}}) \cdot C}{2}, \qquad \Delta\theta = \frac{(\Delta R_{\text{right}} - \Delta R_{\text{left}}) \cdot C}{L}$$

$$\theta_{\text{mid}} = \theta_k + \frac{\Delta\theta}{2}$$

$$x_{k+1} = x_k + \Delta d \cdot \cos(\theta_{\text{mid}}), \qquad y_{k+1} = y_k + \Delta d \cdot \sin(\theta_{\text{mid}})$$

$$\theta_{k+1} = \left(\theta_k + \Delta\theta + \pi \pmod{2\pi}\right) - \pi$$

### B.2 Safety Systems

1. **Communication Watchdog (250 ms):** If no `/cmd_vel` message arrives for $>250\text{ ms}$, wheel speeds are immediately commanded to zero.
2. **Active Collision Auto-Brake (15 cm):** When Port 2 ultrasonic distance reports $<0.15\text{ m}$, any forward command ($v_x > 0$) is zeroed. Reverse ($v_x < 0$) and spin turns ($\omega_z \neq 0$) remain permitted so the robot can navigate away from the obstacle.
3. **Brownout Monitor (7.0V):** Battery voltage below 7.0V publishes a warning to `/diagnostics`.

---

## Appendix C: Factory Production & Smart Sensor EEPROM Specification

The controller firmware contains a factory command set prefixed with ASCII `'X'` (`0x58`):

### C.1 Commands

- `'XC'` (`0x58 0x43`): Read manufacturing serial string (up to 60 ASCII characters).
- `'XB'` (`0x58 0x42 [len] [data]`): Write manufacturing serial string to protected flash.
- `'XD 0'` (`0x58 0x44 0x00`): Start on-chip flash diagnostic test (poll result with `'XE'`; `response[2] != 0` indicates pass).
- `'XD 1'` (`0x58 0x44 0x01`): Start onboard microphone amplifier diagnostic (poll with `'XE'`).
- `'XH'` (`0x58 0x48 [port_idx 0..5] [addr 0..127]`): Read 1 byte from the smart sensor EEPROM.
- `'XI'` (`0x58 0x49 [port_idx 0..5] [addr] [val]`): Write 1 byte to the smart sensor EEPROM.

### C.2 Ultrasonic Sensor Onboard EEPROM Map

The ultrasonic distance sensor contains an on-chip EEPROM storing factory calibration points:

- **`0x00..0x12`:** Sensor hardware revision, batch identification, and zero-offset trim.
- **`0x13..0x53`:** Piecewise calibration table in 4-byte records `[raw_ticks_lo, raw_ticks_hi, slope_coeff, target_cm]`:

```
7 cm   ->   730 ADC counts
8 cm   ->   930 ADC counts
9 cm   ->  1130 ADC counts
10 cm  ->  1230 ADC counts
11 cm  ->  1300 ADC counts
12 cm  ->  1400 ADC counts
14 cm  ->  1700 ADC counts
20 cm  ->  2000 ADC counts
30 cm  ->  3000 ADC counts
50 cm  ->  5000 ADC counts
161 cm -> 16192 ADC counts (timeout horizon)
```

---

## Appendix D: Golden Test Fixtures with Exact Byte-by-Byte Hex Listings

These verified hex patterns can be used to validate clean-room compiler implementations without original vendor binaries. Executable bytecode starts at offset `136` (`0x0088`).

### D.1 Fixture: `wait-1`

- **Description:** Start $\rightarrow$ Wait 1.0s $\rightarrow$ Stop All.
- **Header:** Length 195, zero motors/sensors required.
- **Bytecode (`Offset 136..194`, 59 bytes):**

```text
01 00 00                                                       ; THREAD_START (id=0)
0C 00 03 07 3F 80 00 00 10                                    ; WAIT (id=3) 1.0s
09 00 02 01 07 00 00 00 00 10 00 04                           ; SET_MOTORS (id=2) stop 4 motors
   00 00 07 00 00 00 00 10                                     ;   Motor A: stop @ 0.0
   01 00 07 00 00 00 00 10                                     ;   Motor B: stop @ 0.0
   02 00 07 00 00 00 00 10                                     ;   Motor C: stop @ 0.0
   03 00 07 00 00 00 00 10                                     ;   Motor D: stop @ 0.0
03 00 01                                                       ; STOP_THREAD (id=1)
```

### D.2 Fixture: `motor-a-forward-30`

- **Description:** Motor A forward at 30% $\rightarrow$ Wait 1.0s $\rightarrow$ Stop All.
- **Header:** Length 215, `controlProgram[40] = 16` (Motor A required).
- **Bytecode (`Offset 136..214`, 79 bytes):**

```text
01 00 00                                                       ; THREAD_START (id=0)
09 00 04 01 07 00 00 00 00 10 00 01 00 01 07 41 F0 00 00 10   ; SET_MOTORS (id=4) A fwd @ 30.0
0C 00 03 07 3F 80 00 00 10                                    ; WAIT (id=3) 1.0s
09 00 02 01 07 00 00 00 00 10 00 04 [4 motors stop @ 0.0]     ; SET_MOTORS (id=2) stop all
03 00 01                                                       ; STOP_THREAD (id=1)
```

### D.3 Fixture: `procedure-call-times-3`

- **Description:** Call `Proc` 3 times $\rightarrow$ Wait 1.0s $\rightarrow$ Stop; Procedure `Proc`: Wait 1.0s $\rightarrow$ Return.
- **Header:** Length 177.
- **Bytecode (`Offset 136..176`, 41 bytes):**

```text
01 00 00                                                       ; THREAD_START (id=0)
05 00 03 00 A2 07 40 40 00 00 10                              ; GOSUB (id=3) target=0x00A2, count=3.0
0C 00 02 07 3F 80 00 00 10                                    ; WAIT (id=2) 1.0s
03 00 01                                                       ; STOP_THREAD (id=1)
02 00 04                                                       ; L_00A2: PROCEDURE_START (id=4)
0C 00 06 07 3F 80 00 00 10                                    ; WAIT (id=6) 1.0s
06 00 05                                                       ; RETURN (id=5)
```

---

## Appendix E: Standalone Reference Implementation in Pure Python

The following minimal script demonstrates how to assemble a valid program, frame it, and communicate with the controller using standard Python libraries.

```python
#!/usr/bin/env python3
"""Standalone clean-room reference driver and compiler for K'NEX Control Box."""

import struct
import time
from typing import Optional

VENDOR_ID = 0x2A3A
PRODUCT_ID = 0x03E8
REPORT_SIZE = 64
HEADER_SIZE = 136

def make_hid_report(cmd0: int, cmd1: int, payload: bytes = b"") -> bytes:
    """Construct a 64-byte HID output report."""
    base = bytes((cmd0, cmd1)) + payload
    if len(base) > REPORT_SIZE:
        raise ValueError("Report exceeds 64 bytes.")
    return base + bytes(REPORT_SIZE - len(base))

def assemble_simple_program(name: str, seconds: float = 1.0) -> bytes:
    """Assemble a minimal 32KB program image: Start -> Wait N sec -> Stop."""
    buf = bytearray(32768)

    # 1. Thread vector table: Thread 0 entry = 0x0088 (136)
    buf[0:2] = struct.pack(">H", HEADER_SIZE)

    # 2. Timestamp
    now = time.localtime()
    buf[65:71] = bytes([now.tm_year % 100, now.tm_mon, now.tm_mday,
                        now.tm_hour, now.tm_min, now.tm_sec])

    # 3. Program name (UTF-16BE)
    encoded_name = name[:25].encode("utf-16-be")
    buf[71] = len(name[:25])
    buf[72 : 72 + len(encoded_name)] = encoded_name

    # 4. Executable Bytecode at offset 136 (0x0088)
    code = bytearray()
    code.extend(b"\x01\x00\x00")                     # THREAD_START (id=0)
    code.extend(b"\x0C\x00\x02")                     # WAIT (id=2)
    code.extend(b"\x07" + struct.pack(">f", seconds) + b"\x10")  # float32 BE + RPN_END
    code.extend(b"\x03\x00\x01")                     # STOP_THREAD (id=1)

    buf[HEADER_SIZE : HEADER_SIZE + len(code)] = code
    return bytes(buf)

class MinimalKnexDriver:
    """Communicates with the K'NEX Control Box over USB HID."""

    def __init__(self, device_handle) -> None:
        self.dev = device_handle

    def send_report(self, report: bytes) -> None:
        # Prepend 0x00 Report ID for OS HID APIs (65 bytes total)
        self.dev.write(b"\x00" + report)

    def read_report(self, timeout_ms: int = 500) -> Optional[bytes]:
        raw = self.dev.read(REPORT_SIZE + 1, timeout_ms)
        if raw and len(raw) == REPORT_SIZE + 1 and raw[0] == 0:
            return bytes(raw[1:])
        return bytes(raw) if raw else None

    def initialize(self) -> None:
        """Execute interface handshake."""
        self.send_report(make_hid_report(0x49, 0x41))  # 'IA'
        time.sleep(0.150)
        self.send_report(make_hid_report(0x41, 0x41))  # 'AA'
        time.sleep(0.060)
        self.send_report(make_hid_report(0x49, 0x42, b"\x01"))  # 'IB' 1 (Enable Telemetry)

    def set_motors(self, speed_a: int, speed_b: int) -> None:
        """Drive Motors A and B continuously (-100 to +100)."""
        payload = bytearray(24)
        # Motor A (Slot 0): Action=1 (Indefinite), Param=0.0, Speed=speed_a
        payload[0:6] = struct.pack(">Bfb", 1, 0.0, max(-100, min(100, speed_a)))
        # Motor B (Slot 1): Action=1, Param=0.0, Speed=speed_b
        payload[6:12] = struct.pack(">Bfb", 1, 0.0, max(-100, min(100, speed_b)))
        self.send_report(make_hid_report(0x49, 0x49, bytes(payload)))

    def stop_all(self) -> None:
        """Emergency stop: Stop interpreter and active brake motors."""
        self.send_report(make_hid_report(0x43, 0x42))  # 'CB' (CP_Stop)
        self.set_motors(0, 0)                          # Active brake

    def decode_telemetry(self, packet: bytes) -> dict:
        """Parse 64-byte incoming telemetry reports."""
        if len(packet) < 2 or packet[0] != 0xFF:
            return {}

        subtype = packet[1]
        if subtype == 0x02:  # Packet Type 2: Battery and Status
            voltage = packet[15] / 16.0
            state = packet[17]  # 0=Stopped, 1=Running, 2=Paused
            program = packet[18]
            stop_code = packet[19]
            return {
                "type": "status",
                "voltage": voltage,
                "state": ["Stopped", "Running", "Paused"][state] if state <= 2 else "Unknown",
                "program": program,
                "stop_code": stop_code,
            }
        elif subtype == 0x00:  # Packet Type 0: Sensors
            p2_raw = struct.unpack(">H", packet[31:33])[0]
            clamped = min(14251, max(173, p2_raw))
            dist_mm = 30.0 + ((clamped - 173) * 2470.0) / (14251 - 173)
            return {
                "type": "sensors",
                "port2_distance_mm": round(dist_mm, 1),
            }
        return {"type": f"packet_{subtype}"}
```
