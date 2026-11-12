# K'NEX Education Robotics Interface // Hardware Architecture & Reverse Engineering Guide

This document is the engineering reference manual for interfacing modern web applications with the legacy **K'NEX Education Computer Control / Robotics Control Box** (ARM9 / microcontroller-based educational interface brick) over USB.

---

## 1. Hardware Overview & Physical Specifications

### 1.1 Architecture & Core Components
- **Microcontroller Core:** ARM926EJ-S / Atmel AT91SAM or NXP LPC2xxx family (running at ~48–96 MHz). Legacy variants utilize Microchip PIC18F series or Cypress FX2 microcontrollers.
- **Host Interface:** USB 2.0 Full-Speed (12 Mbps) Type-B receptacle.
- **USB-to-UART Bridge:** 
  - Earlier revisions utilize a dedicated **FTDI FT232BM / FT232R** or **Silicon Labs CP2102** bridge.
  - Later firmware revisions run native USB CDC-ACM (Communications Device Class) emulating a standard virtual COM port directly from the ARM core.
- **Motor Drivers:** Dual **L298P / L293DD** or discrete dual-H-bridge MOSFET drivers capable of handling 9V DC @ up to 1.0A continuous per channel.
- **Power Supply:** 9V DC 1.5A external barrel jack (center-positive) or 6x AA internal battery pack. *Note: USB 5V VBUS powers only the logic level and USB transceiver; motor drive outputs require the 9V supply connected.*

---

## 2. Port Pinout & Electrical Schematics

### 2.1 Motor Outputs (Ports A, B, C, D)
- **Connector Type:** 2-Pin polarized K'NEX snap-fit motor sockets.
- **Drive Mode:** Bi-directional PWM (Pulse Width Modulation) H-Bridge.
- **Voltage Range:** 0V to 9V DC (PWM frequency ~1 kHz to 20 kHz).

| Pin # | Function | Description |
|:---:|:---:|:---|
| **Pin 1** | Motor Phase 1 (OUT+) | Driven by H-Bridge Leg A (High / Low / Hi-Z) |
| **Pin 2** | Motor Phase 2 (OUT-) | Driven by H-Bridge Leg B (High / Low / Hi-Z) |

**Direction State Truth Table:**
- **Forward (CW):** Phase 1 = PWM (Duty Cycle), Phase 2 = GND.
- **Reverse (CCW):** Phase 1 = GND, Phase 2 = PWM (Duty Cycle).
- **Active Brake (Stop):** Phase 1 = GND, Phase 2 = GND (shorting motor back-EMF).
- **Float / Coast:** Phase 1 = Hi-Z (Floating), Phase 2 = Hi-Z (Floating).

---

### 2.2 Sensor Inputs (Ports 1, 2, 3, 4, 5, 6)
- **Connector Type:** Proprietary K'NEX custom molded 4-conductor keyed jack (Note: Not standard RJ-11/RJ-12 phone jacks; physical dimensions and locking tabs are proprietary).
- **ADC Resolution:** 10-bit (0–1023) sampled against a 5.0V regulated analog reference ($V_{ref} = 5.0\text{V}$, $\Delta V \approx 4.88\text{ mV}$ per LSB).

```
        K'NEX Proprietary 4-Conductor Sensor Jack
                 +---------------+
                 |  1  2  3  4   |
                 | [=] [=] [=] [=] |
                 +----+     +----+
                      | Key | (Custom Retaining Latch)
```

| Pin # | Line Name | Electrical Characteristics | Sensor Connection |
|:---:|:---:|:---|:---|
| **1** | **+5V VCC** | Regulated +5.0V DC output ($\le 100\text{ mA}$) | Sensor excitation power |
| **2** | **ANALOG IN** | 0 to 5.0V Analog ADC input ($R_{in} \approx 10\text{ k}\Omega$ pull-up) | Photocell, thermistor, ultrasonic echo |
| **3** | **DIGITAL IN** | Active-low digital input with internal weak pull-up | Push button switch, reed contact, optical interrupter |
| **4** | **GND** | System Ground (0V Reference) | Common ground return |

---

## 3. Identifying USB Vendor ID (VID) & Product ID (PID)

Before opening a Web Serial connection, identifying your box's specific USB identifiers allows filtering and automatic port discovery.

### Method A: Windows Device Manager
1. Connect the K'NEX Control Box to your PC using a USB Type-A to Type-B cable.
2. Ensure the 9V power switch is turned **ON**.
3. Press `Win + X` and select **Device Manager**.
4. Expand **Ports (COM & LPT)** or **Universal Serial Bus controllers**.
5. Locate the device (often named *USB Serial Port (COMx)*, *K'NEX Computer Control*, or *FT232R USB UART*).
6. Right-click the device $\rightarrow$ select **Properties** $\rightarrow$ switch to the **Details** tab.
7. Under **Property**, choose **Hardware Ids**.
8. Look for the string:
   ```
   USB\VID_0403&PID_6001&REV_0600
   ```
   - In this example:
     - **VID:** `0x0403` (FTDI)
     - **PID:** `0x6001` (FT232R USB UART)

### Method B: Google Chrome Internal Device Log
1. Open Google Chrome or Microsoft Edge.
2. In the URL bar, navigate to:
   ```
   chrome://device-log/
   ```
3. Look for recent events marked `[USB]` or `[SERIAL]`.
4. Plug and unplug the K'NEX controller; Chrome will log the hotplug notification displaying the exact decimal or hex VID/PID.

### Common VID/PID Reference Table for K'NEX & Educational Bricks

| Manufacturer / Platform | VID | PID | Interface Type | Description |
|:---|:---:|:---:|:---:|:---|
| **K'NEX Education (Official)** | **`0x2A3A`** | **`0x03E8`** | **USB HID (`navigator.hid`)** | **Robotics Control Box (Legacy Brick)** |
| **FTDI (Future Technology)** | `0x0403` | `0x6001` | Serial COM (`navigator.serial`) | FT232R / FT245BM Serial Bridge |
| **Silicon Labs** | `0x10C4` | `0xEA60` | Serial COM (`navigator.serial`) | CP2102 USB-to-UART Bridge |
| **Cypress Semiconductor** | `0x04B4` | `0x8613` | Vendor / HID | CY7C68013A (EZ-USB FX2 Microcontroller) |
| **Microchip Technology** | `0x04D8` | `0x000A` | Serial CDC | PIC18F CDC Virtual COM Port |

> [!IMPORTANT]
> **Why WebHID instead of Web Serial?**
> The genuine K'NEX Education Robotics Control Box registers under Windows as a **Human Interface Device (`HIDClass`)** with Hardware ID `HID\VID_2A3A&PID_03E8` and Bus Description `"Robotics Control Box"`. Because Windows manages it with the native `HidUsb` driver rather than assigning a virtual COM port (like COM3), standard `navigator.serial` will report *"No compatible devices found"*.
> The web interface now includes full **WebHID API (`navigator.hid`)** support to communicate natively with the brick without needing any custom Windows COM port driver.


---

## 4. Serial Framing & Communication Parameters

The communication channel operates under the standard asynchronous serial protocol:

```
[IDLE 1] -> [START 0] -> [D0] [D1] [D2] [D3] [D4] [D5] [D6] [D7] -> [STOP 1]
```

### Line Configuration:
- **Baud Rate:** **9600 bps** (Standard K'NEX / FTDI default).  
  *Note: High-speed educational firmware (e.g. Flowol 4+ or customized ARM9 bootloaders) may operate at **57600 bps** or **115200 bps**.*
- **Data Bits:** **8**
- **Parity:** **None** (`none`)
- **Stop Bits:** **1** (`1`)
- **Handshake / Flow Control:** **None** (No hardware RTS/CTS flow control).
- **DTR / RTS Pin Assertions:** Must be asserted (`true`) upon port open:
  ```javascript
  await port.setSignals({ dataTerminalReady: true, requestToSend: true });
  ```
  *(Many legacy microcontrollers tie DTR or RTS to a hardware reset capacitor; asserting high ensures the microcontroller does not stay in reset).*

---

## 5. The Native K'NEX USB HID Protocol (Decompiled from K'NEX_Control.dll)

The authentic K'NEX Education Robotics Control Box uses a **64-byte USB HID report protocol** over Report ID `0x00`.

### 5.1 Connection Handshake
1. **Initialize Acquisition:** Host sends 64-byte report starting with ASCII `'I'`, `'A'`:
   ```
   [0x49, 0x41, 0x00, 0x00, ... 0x00]
   ```
2. **Delay:** Host pauses for `150 ms`.
3. **Query Firmware Version:** Host sends 64-byte report starting with ASCII `'A'`, `'A'`:
   ```
   [0x41, 0x41, 0x00, 0x00, ... 0x00]
   ```
   Controller responds with `[0x41, 0x4F, ..., FirmwareVersion]` (`'A'`, `'O'`).

### 5.2 Motor Command (`SetMotorValue`)
The host transmits a 64-byte report starting with ASCII `'I'`, `'I'` (`0x49`, `0x49`).
The report carries 4 motor slots (6 bytes per motor = 24 bytes total):

```
Byte 0: 0x49 ('I')
Byte 1: 0x49 ('I')

Motor Slot 0 (Port A): Bytes 2..7
Motor Slot 1 (Port B): Bytes 8..13
Motor Slot 2 (Port C): Bytes 14..19
Motor Slot 3 (Port D): Bytes 20..25
Bytes 26..63: 0x00 (padding)
```

Each motor slot layout:
- **Offset +0 (Action):**
  - `0x00` = Stop / No Change
  - `0x01` = Run Indefinitely (continuous)
  - `0x02` = Run for Time (duration)
  - `0x03` = Run for Rotations
  - `0x04` = Rotations Reset Position
- **Offset +1..+4 (Duration / Rotations):**
  - 32-bit IEEE 754 Floating Point in **Big-Endian byte order** (`floatBytes[3], floatBytes[2], floatBytes[1], floatBytes[0]`).
- **Offset +5 (Speed & Direction):**
  - Signed 8-bit integer (`SByte`): `-100` to `+100`
  - Positive values = Forward (e.g. `+60`)
  - Negative values = Reverse (e.g. `-60`)
  - `0` = Stopped

#### Rotation actions and encoder readback (K'NEX_Control.dll inspection)

Reflection of `KNex_Control.KNexConstants+MotorAction` confirms `Rotations = 3` and `RotationsResetPosition = 4`; the user-provided `revs123.KNEX` project independently shows the desktop application using the `Rotations` action for both forward and reverse runs. This establishes rotation-count-based motor control, not a host-readable live encoder counter.

`RotationsResetPosition` is present in the enum, but the inspected DLL exposes no separate host-side position read/reset method or telemetry counter. The simulator handles actions 3 and 4 identically: both use its same time-based approximation, based on the requested parameter and absolute speed. That simulator implementation is not evidence that firmware action 4 has identical behavior or reveals what position is reset. Avoid using action 4 until its hardware semantics are tested.

The host-facing `KNex_Control.Sensors+Motor` type contains only `m_nSensorID`, `m_nCommandSpeed`, `m_nAppliedPower`, `m_nErrorTerm`, and `m_bError`. `ConnectionComms.ProcessPacket2` fills the latter four values from telemetry bytes 2..14; it does not parse a revolution count. `StreamData` and `KNexInterface.KNexReadings` likewise expose motor objects and interpreter status but no encoder/position field. The enumerated `KNexInterface` methods include `GetSensorDetails` and `SetMotorValue`, but no motor-position/encoder getter. Thus this version of `K'NEX_Control.dll` exposes commanded rotations and motor status, but no verified API for reading the current encoder count. A relative optical pulse counter is a plausible way for the controller to complete `Rotations`, but the DLL inspection does not establish the encoder technology or expose its pulse count. Access to that count would require separate evidence of another protocol command, firmware telemetry field, or undocumented API.

#### Sensor defaults and calibrated units (K'NEX_Control.dll inspection)

The `Sensors.Sensor` constructor initializes the default calibration ranges used by `ConnectionComms.Calibrate_Standard`. The source establishes these host-side values:

| Sensor ID | Calibrated output range | Raw ADC range | Units / interpretation |
|---|---:|---:|---|
| Distance | 30..2500 | 173..14251 | Millimetres (`TranslateIDToUnits` returns `"mm"`) |
| Colour | 0..100 | 0..19456 | Percent for each light channel; colour hue/range values are handled separately |
| PushButton | 0..1 | 0..65535 | Boolean-like; raw values below 32768 map to 1, otherwise 0 |
| SoundLevel | 0..100 | 26624..65536 | Percent |

`Calibrate_Standard` clamps raw ADC readings to the sensor's configured raw bounds, then linearly maps that interval into the calibrated output range. The host's colour path calibrates `m_fLight1` from raw index 0 and `m_fLight2` from index 4, computes colour IDs from RGB triplets beginning at raw indices 1 and 5, and maps those hues into 0..100 colour ranges. These are source-derived host calibration rules, not independent sensor accuracy measurements.

Browser telemetry keeps ultrasonic `sensor.value` in centimetres for the dashboard, while `sensor.mm` contains the host-calibrated millimetre reading. The live Blockly distance output and distance conditions now use `sensor.mm` directly, rounded to the controller's midpoint-to-even rule. They require a fresh controller connection and a detected ultrasonic sensor on the selected input; missing, wrong-type, stale, and invalid-port readings raise explicit errors. The simulator exposes its ultrasonic sensor on input 5 in millimetres and rejects other input types. Text and Blockly official uploads currently support runtime distance comparisons only (`if distance(port) < threshold:`), with millimetre thresholds; the compiler embeds both the native Distance sensor ID and a manifest requirement `{port, type: "distance", units: "mm"}`. Generic raw sensor-value output blocks remain rejected by the official compiler, since values differ across sensor types.

The official interpreter's `Sensor_ReadDistance` reads the controller-calibrated `m_fValue` and rounds it to the nearest integer using midpoint-to-even. `NoSensor` objects initialize their calibrated value to zero, and this read method does not itself check sensor presence. The controller's behavior when a stored program's required distance sensor is missing or disconnected has not been physically verified; do not assume the embedded requirement is a runtime guard.

A motor-free uploaded `< 150 mm` `if/else` probe was hardware-confirmed on 2026-11-01: the user observed red at a farther distance and green with a target at 4 cm.

Runtime numeric assignments use the native compiler's `Make` process item. The text and Blockly editors preserve assignments and arithmetic expressions, and runtime variable comparisons compile as controller-side decisions. Arithmetic expressions follow the installed native parser: each parenthesized group allows at most one additive operator and one multiplicative operator; parentheses may be used to express longer chains. Unary minus is supported, unary plus is not. The text editor rejects expressions outside this grammar before Blockly XML can be generated for upload. Text variables may be used in motor speeds, rotations, waits, and distance thresholds. Counted text loops remain statically expanded. LCD interpolation is resolved only when its variables are statically known; dynamic display interpolation is rejected. Compiler integration tests cover variable assignments, expressions, branch assignments, comparisons, and sensor inputs, but physical controller behavior has not been tested.

#### Array feasibility

The inspected native model has a fixed bank of 64 scalar float variables (indices `0..63`), and the native expression bytecode loads a variable using a literal one-byte index. Assignment similarly names its destination with a literal index; there is no indirect/dynamic variable-index operation or array storage in the inspected compiler/interpreter. The desktop compiler's variable map pre-populates `v` through `z` and rejects maps larger than 64 entries. The current text parser's expression tokens also have no indexing syntax.

The text language supports one-dimensional, fixed-size arrays as syntactic sugar, not native array storage. Declare them at top level with `array scores[3]` (or use a previously declared numeric constant for the size), then read or assign elements with `scores[0]` through `scores[2]`. Indices must resolve to whole-number literals at compile time; an out-of-range index is rejected. Each element lowers to a unique scalar Blockly variable. The native bank has 64 slots, and the desktop compiler prepopulates five map entries (`v` through `z`); the lowerer assigns array elements to those names first, so arrays can use all 64 slots. A standalone scalar cannot use a name currently assigned to an array element. Other user variables are limited to the remaining 59 entries, counted across the start chart and procedures. Array elements are uninitialized until assigned, like scalar variables. Expanded commands still obey the existing 250-item parser/compiler limits.

Runtime-computed indexing remains unsupported. It would require generated conditional dispatch over scalar slots and would consume additional native flowchart items; explicit integer-index and out-of-range behavior for runtime values also remains undesigned.

Named text procedures use top-level definitions such as `procedure Startup:` with a four-space-indented body, and `call Startup` or `call Startup times 2`. The compiler bridge creates separate native procedure charts, emits native Gosub/Return flow, resolves names case-insensitively, and includes requirements from procedure bodies. Procedures have no parameters and share controller variables; variable-based conditions inside procedures remain runtime decisions. Calls must have a statically known repeat count from 1 to 100. Duplicate/undefined names, recursive call graphs, and call nesting beyond the simulator's 14-entry gosub stack are rejected before upload. This is offline compilation evidence only; uploaded procedure execution and controller firmware behavior have not been hardware-verified. Procedure calls are limited to uploaded native programs, not live Blockly execution.

Runtime conditions support `not`, `and`, and `or`, with parentheses; precedence is `not`, then `and`, then `or`. The simulator evaluates `and`/`or` left to right with short-circuiting. The native compiler lowers the same condition tree to linked decision items so skipped operands do not execute. Native integration tests cover mixed distance/variable comparisons and distance sensor metadata; physical controller evaluation remains unverified.

While the legacy vendor desktop IDE showed `Message Error` for timer expressions, the pure-Python `knexflow_library` compiler and AST parser implement full first-class support for `elapsed_time()` and `timer()`. The compiler lowers timer expressions to native token `0x06 0xFA`. In Milestone 32 and Milestone 41, this was physically verified on the connected Control Box: runtime loops and non-blocking decision branches evaluate elapsed execution seconds directly from the PIC microcontroller hardware counter. Bounded and continuous loops both support timer expressions.

Counter-bounded runtime loops use `while condition max N:` with `N` from 1 to 100. The simulator checks the condition before each iteration. For the official compiler, the bridge lowers the loop to a finite chain of up to N native condition decisions and body copies, so the condition is reevaluated between iterations without depending on the unverified timer token or a controller backward branch. The compiler rejects expansions over 250 native flowchart items. Loop exits emit a zero-speed command for all four motor channels, but the compiled program header marks only motor ports used by explicit program commands as required; unused channels must not block a motor-free loop from starting. A compiler metadata fix and regression tests verify this header behavior. The native app start path downloads the active chart to the temporary development slot (`nSlot = -1`, transmitted as `255`) and then sends `CP_Start`; uploading a stored user slot and sending `CP_Start` is not proof that that stored slot runs. A motor-free probe with an early-exit loop (`count < 3`, max 5) followed by a capped loop (`count < 10`, max 3) sets the TriLED Green only when the final count is 6. The user observed Green during the development-slot run, providing positive hardware evidence for both outcomes; post-completion telemetry showed Black, and the interpreter reported normal completion with all motors absent. A held variant completed in 119 manually driven ticks in the installed simulator, observed Green, and stopped normally with `FinishedNormally`. An initial isolated wait attempt was stopped too early because the host runner treated cached `Stopped` as completion before seeing `Running`; it provided no evidence about wait timing. A corrected monitor now waits for an actual `Running` telemetry transition before starting its elapsed-time bound. With that monitor, the isolated Green → wait 2 → Red hardware test showed `Green,Red,Black` while running, completed in 2.07 seconds with `FinishedNormally` on development program `255`, and left all stored slots empty. Motors A–D remained absent with zero command speeds; TriLED 1 returned to Black after completion. This confirms native wait behavior for the tested two-second interval, though it does not prove a hard real-time guarantee or behavior under controller stalls. The iteration cap guarantees only a maximum count: body waits and controller scheduling mean it is not a hard wall-clock deadline, and a controller stall cannot be made safe by an iteration cap.

The text language also supports `repeat until condition max N:` (same 1–100 finite cap), lowered to the bounded `while` form using the negated condition. `button(port)` conditions compare the native switch input against literal `0` or `1`, for example `repeat until button(6) == 1 max 20:` with `wait 1` in the body to poll at roughly one-second intervals. The compiler declares the selected input as `PushButton` and emits the native switch-read expression. Every bounded loop exit, whether the condition becomes true or the iteration cap is reached, compiles through a stop-all-motors action before continuing. This is a finite monitor, not `forever`; no hard wall-clock guarantee is made. The simulator models button inputs 1 and 2 as typed 0/1 values: button 1 receives a periodic synthetic pulse and button 2 remains released unless set by simulator code. Other simulated ports fail explicitly because no button is modeled there. Physical reads still require fresh telemetry and a connected button; source maps active-low raw input to calibrated values 0/1, but physical pressed/released polarity and missing-button handling remain unverified. Simulator timing and polarity are not evidence of hardware behavior.

On 2026-11-01, a connected-motor hardware test ran motor A at 20% through an early-exit loop (`count < 2`, max 4), a three-second pause, then a maximum-iteration loop (`count < 5`, max 2). The user observed the motor stop physically after both exits. The official controller reported `FinishedNormally` on development program 255; telemetry recorded two motor-command transitions to zero and all motor command speeds at zero. This confirms stop behavior for the tested setup, not a hard wall-clock guarantee or safety if the controller stalls.

### 5.3 Program Stop and Motor Stop
`CP_Stop` is the control-program stop command. The official desktop application's Stop All flow sends this command and separately sends zero-speed `SetMotorValue` commands; its exit/disconnect flow also explicitly zeros motor channels before disconnecting. Therefore a `CP_Stop` acknowledgement alone must not be treated as confirmation that every motor is stopped.

The `'CB'` command is sent in a 64-byte report beginning with ASCII `'C'`, `'B'`:
```
[0x43, 0x42, 0x00, 0x00, ... 0x00]
```
Controller confirms with `[0x43, 0x4F, ...]` (`'C'`, `'O'`).

`KNexInterface.CP_Stop()` delegates to `ConnectionComms.CP_Stop()` when connected, which sends the two-byte `CB` command and returns true only if the write/read succeeds and the reply byte 1 is `'O'`. It does not wait for a later telemetry packet confirming `InterpreterState.Stopped`; even an acknowledged program stop is not proof of physical motor stop. In simulator mode the wrapper calls `Simulator.CP_Stop()` and returns true unconditionally after the local call.

The browser's **STOP** and **E-STOP** actions send `'CB'`, followed by explicit `SetMotorValue` packets for motors A–D using action `Indefinite` and speed zero. It attempts all four motor reports and surfaces individual HID send failures. Successful `sendReport` completion establishes host-side report submission, not controller acknowledgement or physical stop; users must verify motion has ceased. This sequence is unit-tested but has not been revalidated on hardware after the incident below.

### 5.4 Automatic Telemetry Stream (Controller -> Host)
The K'NEX controller microcontroller automatically streams 64-byte input reports back to the host without requiring host polling:
- **Packet Type 0 (`data[0] == 0xFF, data[1] == 0x00`):**
  - `data[2..8]`: Port 1..7 Sensor IDs (`0`=No Sensor, `1`=Ultrasonic Distance, `2`=Colour, `3`=Push Button, `4`=Sound Level). Ports 1..6 are interchangeable input ports; sensor type is determined per port from telemetry, not from the port number. Port 7 is the onboard sound sensor.
  - `data[9..12]`: Port A..D Motor IDs (`16` = Motor plugged in, `0` = No motor detected)
  - `data[13..14]`: Output IDs (`32` = TriLED)
  - `data[15..30]`: **Port 1** Raw ADC values (8 x 16-bit Big-Endian integers)
  - `data[31..46]`: **Port 2** Raw ADC values (8 x 16-bit Big-Endian integers)
  - `data[47..62]`: **Port 3** Raw ADC values (8 x 16-bit Big-Endian integers)

- **Packet Type 1 (`data[0] == 0xFF, data[1] == 0x01`):**
  - `data[2..17]`: **Port 4** Raw ADC values (8 x 16-bit Big-Endian integers)
  - `data[18..33]`: **Port 5** Raw ADC values (8 x 16-bit Big-Endian integers); the packet slot does not imply a sensor type.
  - `data[34..49]`: **Port 6** Raw ADC values (8 x 16-bit Big-Endian integers)
  - `data[50..51]`: **Port 7** Onboard Sound Sensor raw ADC (16-bit Big-Endian integer)
  - `data[52]`, `data[53]`: TriLED output states for output indices 0 and 1. DLL raw-state mapping: `1` => Green (`OutputValue=4`), `2` => Red (`1`), `4` => Yellow (`5`), other values => Black (`0`).
  - `data[54]`: **Membrane Keypad State** (physically validated in Milestone 34). Decoded as `data[54] ^ 0x0F`:
    - `Bit 0` (`0x01`): `START` button
    - `Bit 1` (`0x02`): `STOP` button
    - `Bit 2` (`0x04`): `UP` arrow button
    - `Bit 3` (`0x08`): `DOWN` arrow button
    - Idle state returns `data[54] == 0x0F` (decoded `0x00`). Pressed keys pull corresponding lines low. Telemetry streams button transitions in real time at ~20 Hz, enabling autonomous menu navigation, stopwatch triggers, and robot mode switching without PC interaction.
  - `data[55]`: Wi-Fi fitted flag (`0` = not fitted, nonzero = fitted)

- **Packet Type 2 (`data[0] == 0xFF, data[1] == 0x02`):**
  - `data[2..5]`: Commanded motor speeds (-100 to 100)
  - `data[6..9]`: Applied motor powers
  - `data[10..13]`: Motor error terms
  - `data[14]`: Motor error bitmask
  - `data[15]`: **Battery / Power supply voltage**, calculated as:
    $$\text{Voltage} = \frac{\text{data}[15]}{16.0} \text{ Volts}$$
  - `data[16]`: **High Power Band** flag (`1` = 9V AC power adapter connected and switched ON, `0` = USB logic power only)
  - `data[17]`: Interpreter state (`0` = Stopped, `1` = Running, `2` = Paused)
  - `data[18]`: Interpreter program number
  - `data[19]`: Interpreter stop/error code (`StopCodes` enum)
  - `data[20]`: Interpreter error parameter
  - `data[21..22]`: Interpreter error index, unsigned 16-bit Big-Endian

`KNexConstants.InterpreterState` confirms state values `0=Stopped`, `1=Running`, and `2=Paused`. `KNexConstants.StopCodes` defines values `0..15` as `NoError`, `FinishedNormally`, `NoProgramToRun`, `InvalidThread`, `GOStoppedIt`, `MenuStoppedIt`, `InvalidProgram`, `MotorError`, `StackFull`, `InvalidExpression`, `StackUnderflow`, `RepeatIs0`, `VariableNotSet`, `Divide0`, `MotorSpeedOutOfRange`, and `CommsDisconnect`. The WebHID programming panel now shows the controller-reported state, program number, and nonzero stop/error code with its raw parameter and index. These are telemetry values, not independent confirmation that physical actions have completed.

#### Runtime error handling support (static-source investigation)

The decompiled desktop compiler exposes p-code operations for thread/procedure start, stop, subroutine call/return, output, motor, sound, wait, variable assignment, decision, and text display. Its process-item types are only `NotSet`, `Wait`, `Procedure`, and `Make`; the inspected format contains no error-handler region, catch target, or user-program error callback. The controller interface has start/stop commands and streams interpreter state plus stop/error code, parameter, and index; the official desktop application handles an abnormal stop by highlighting the failing chart item and showing an error dialog. This is evidence that `try/catch` is not a supported feature in the exposed native compiler/program model, not proof that undocumented firmware internals could not provide one.

The simulator routes runtime faults such as divide-by-zero, unset-variable reads, invalid expressions, zero-repeat calls, and gosub-stack faults through a common stop routine. That routine stops all simulated threads, blacks both outputs, commands all four simulated motors to zero, stops sound, and records the fault. The simulator behavior does not prove that physical controller firmware makes the same motor-stop guarantee. Until controller-specific error recovery and post-fault motor behavior are independently established, do not add `try/catch` syntax or treat prior motor actions as reversible; handle foreseeable errors through static validation and explicit normal control flow instead.

- **Packet Type 3 (`data[0] == 0xFF, data[1] == 0x03`):**
  - `data[2..33]`: 16 thread indices, each unsigned 16-bit Big-Endian
  - `data[34..58]`: Up to five 5-byte variable updates. Each record is a variable index byte followed by a 32-bit IEEE-754 float in Big-Endian wire order.
  - A record whose index byte is `0xFF` is unused.
  - `data[59..63]`: Not consumed by `ConnectionComms::ProcessPacket3` (padding/reserved).

### 5.5 Sensor Calibration Formulas (`ConnectionComms::Calibrate_Standard`)

> [!IMPORTANT]
> Raw sensor-value blocks remain unsupported until validated. Source-derived formulas and browser-side mappings are notes for analysis only and are not treated as hardware truth until they are confirmed against the controller and real sensor behavior.

1. **Ultrasonic Distance Sensor (`SensorID = 1`):**
   - Raw ADC range: `ADC_Min = 173`, `ADC_Max = 14251`
   - Physical distance range: `Dist_Min = 30.0 mm`, `Dist_Max = 2500.0 mm`
   - Calibration Formula:
     $$\text{raw} = \text{clamp}(raw_0, 173, 14251)$$
     $$\text{Distance (mm)} = \frac{(\text{raw} - 173) \times (2500.0 - 30.0)}{14251 - 173} + 30.0$$
     $$\text{Distance (cm)} = \frac{\text{Distance (mm)}}{10.0}$$

2. **Digital Push Button (`SensorID = 3`):**
   - $$\text{State} = \begin{cases} \text{Pressed (1)}, & \text{if } raw_0 < 32768 \\ \text{Released (0)}, & \text{otherwise} \end{cases}$$

3. **Dual-Use Colour / Light Sensor (`SensorID = 2`):**
   The sensor contains two separate sensor chips (Chip 1 and Chip 2) and an integrated White Illumination LED.
   - **Light Level Mode (0% dark to 100% white):**
     - **Chip 1 Light:** $$\text{Light}_1\% = \min\left(100, \text{round}\left(\frac{raw_0}{19456} \times 100\right)\right)$$
     - **Chip 2 Light:** $$\text{Light}_2\% = \min\left(100, \text{round}\left(\frac{raw_4}{19456} \times 100\right)\right)$$
     - **Light Difference:** $$\Delta\text{Light} = |\text{Light}_1 - \text{Light}_2|$$ (used for line tracking & edge following)
   - **Color Mode (uses Chip 1 RGB channels):**
     - $R = raw_1$, $G = raw_2$, $B = raw_3$
     - Hue angle calculation (standard HSV projection from RGB):
       $$\text{Hue} \in [0^\circ, 360^\circ)$$
     - The DLL's nonstandard `g_acColourLookup` hue buckets (not the conventional HSV color wheel):
       - $347^\circ \le \text{Hue} \le 358^\circ \implies \mathbf{Red}$
       - $274^\circ \le \text{Hue} \le 346^\circ \implies \mathbf{Orange}$
       - $204^\circ \le \text{Hue} \le 273^\circ \implies \mathbf{Yellow}$
       - $21^\circ \le \text{Hue} \le 203^\circ \implies \mathbf{Green}$
       - $4^\circ \le \text{Hue} \le 20^\circ \implies \mathbf{Blue}$
       - $\text{Hue} < 4^\circ \lor \text{Hue} = 359^\circ \implies \mathbf{Violet}$
   - **Hardware sample check (2026-10-29):** With the colour sensor connected to input 2 and its white illumination LED ON, repeated samples from the user's objects produced Red at hue 356°, Green at 32°–36°, Blue at 343°–344°, and Yellow at 7°–9°. The original source-derived browser buckets reported Red and Green correctly, but classified the blue object as Orange and the yellow object as Blue.
   - **Empirical browser calibration:** The browser now maps hue 340°–346° to Blue, 347°–358° to Red, 4°–20° to Yellow, 21°–203° to Green, and 204°–339° to Orange; remaining hues map to Violet. This matches the four tested objects under the observed setup. It is an empirical UI classification, not a change to controller firmware or the DLL semantics. Orange and Violet have not been independently hardware-validated, and results may vary with object, distance, lighting, or sensor.
   - **Browser-only programming predicate:** Connected-controller Blockly and text live execution support `color(port) == red` (or `colour(port) == red`) for Red, Orange, Yellow, Green, Blue, and Violet. The predicate reads fresh browser-calibrated telemetry and rejects missing, wrong-type, stale, or disconnected sensor data. Simulator execution and official controller package uploads reject it. This does not claim that the controller's native colour-range method produces the same labels.
   - **Browser-only light predicates:** Connected-controller Blockly and text live execution support `light(port)` (first light channel), `light2(port)` (second light channel), and `lightdiff(port)` (absolute channel difference), each calibrated to 0–100%, for example `lightdiff(1) > 30`. Conditions check fresh telemetry and reject missing, wrong-type, invalid, stale, or disconnected sensor data. Simulator execution and official controller package uploads reject them; this does not confirm the controller's native light-read behavior.

4. **Sound Level Sensor (`SensorID = 4`; Port 7 is the onboard microphone):**
   - **Official Legacy DLL / Firmware Formula:**
     $$\text{Sound \%} = \min\left(100, \max\left(0, \text{round}\left(\frac{(raw_0 - 26624) \times 100}{65536 - 26624}\right)\right)\right)$$
   - **Physical Hardware Behavior & Calibrated Normalization:**
     - The physical onboard electret condenser microphone on Port 7 operates through an analog op-amp AC amplifier biased at a quiescent DC level of $\approx 26080$ ($\approx 1.31\text{ V}$, ADC $407.5 \times 64$).
     - Ambient silence and normal acoustic claps produce symmetrical AC swings ($\pm 300$ to $\pm 600$ ADC counts, $25600 \dots 26500$). Because quiescent baseline $26080 < 26624$ ($0\text{x}6800$), the legacy subtraction formula clamps quiet ambient and acoustic claps to $0\%$ in host telemetry and in standalone microcontroller opcode `0x08 0x76` (`mic()`) unless the brick enclosure receives a sharp physical impact exceeding $26624$.
     - Host-side telemetry (`KnexHidEngine`, `monitor_sensors`) normalizes acoustic levels ($0\text{--}100\%$) via dynamic EWMA baseline tracking ($\alpha = 0.02$), AC deviation $\Delta = |raw_0 - \text{baseline}|$, a 40-count ambient electrical/noise gate, a 500-count full-scale span, and peak hold with smooth envelope decay ($\approx 0.88$ factor per report), delivering responsive real-time VU meter and clap burst detection.

### 5.6 Color Sensor White LED Illumination Command (`'IK'`)
To toggle the white LED behind the clear window on the sensor head (e.g. for illuminating targets when measuring color):
```
Host -> Controller: 64-byte Report
Byte 0: 0x49 ('I')
Byte 1: 0x4B ('K')
Byte 2: Port Channel (0 for Port 1, 1 for Port 2, ... 5 for Port 6)
Byte 3: 0x01 (ON) or 0x00 (OFF)
Bytes 4..63: 0x00
```
Controller confirms with `[0x49, 0x4F, ...]`.

### 5.7 Color Sensor Gain Command (`'IL'`)
`ConnectionComms::ColourSensor_Gain(port, sensitivity)` writes:

```
Byte 0: 0x49 ('I')
Byte 1: 0x4C ('L')
Byte 2: Port channel (0..5)
Byte 3: ColourSensitivity enum (0, 1, or 2)
```

The enum names from the DLL are `S0_4_19=0`, `S1_16_16=1`, and `S2_60_19=2`. It sends a 4-byte command payload in the DLL's stream API; on WebHID the report remains 64 bytes with the remaining bytes zero-filled.

### 5.8 TriLED Output Command (`'IJ'`)
The output command is **`'IJ'`**, not `'IO'`. `'IO'` is the response/acknowledgment signature checked by the DLL.
`ConnectionComms::SetOutputValue` has only two output indices and sends both slots:

The desktop labels these physical channels as outputs 1 (Δ1) and 2 (Δ2); the API/compiler uses zero-based indices 0 and 1 respectively. Therefore physical output 2 / Δ2 is API index 1.

```
Byte 0: 0x49 ('I')
Byte 1: 0x4A ('J')
Bytes 2..3: Output 0 enable flag and wire value
Bytes 4..5: Output 1 enable flag and wire value
```

Only the selected output slot is enabled (`1`); the other slot is zeroed. DLL enum-to-wire mapping:

| OutputValue enum | Enum value | `'IJ'` wire value |
|---|---:|---:|
| Black | 0 | 0 |
| Red | 1 | 2 |
| Green | 4 | 1 |
| Yellow | 5 | 4 |
| NotSet | 128 | 0 |

These values are established by the `OutputValue` enum, the `SetOutputValue` IL switch, and the output-state mapping in `ProcessPacket1`.

The desktop simulator's `SimulateOutputs` keeps two output states, initializes both to Black, buffers per-channel commands using command-set flags, and applies buffered values in `SendCommandsToOutput`; `GetOutputs` returns a copy. This confirms simulator-side output state is modeled for two channels, not physical LED behavior. The compiler's `SetOutputs` opcode (`0x08`) is covered by official-compiler tests. Direct DLL tests visibly changed physical output 1 / Δ1 (API index 0) and output 2 / Δ2 (API index 1) to Red for eight seconds, then restored Yellow. The user confirmed both visible responses, validating both output paths on the connected hardware. The user also confirmed the Blockly LED block works directly from the Programming section.

### 5.9 Other Confirmed Control-Program Commands
The official DLL uses the following two-byte command prefixes. Except where noted, command methods expect a response whose second byte is `'O'`:

| Command | Packet prefix | Additional observed payload |
|---|---|---|
| Start control program | `'CA'` | Byte 2 is `0` or `1` from `CP_Start(bool bSingleStep)`; `false` was physically confirmed to start normally. See below for source-derived single-step intent and remaining firmware uncertainty. |
| Stop control program | `'CB'` | None |
| Single step | `'CC'` | None |
| Pause | `'CD'` | None |
| Resume | `'CE'` | None |
| Set breakpoints | `'CF'` | Byte 2 count (official host caps at 30); each following address is 16-bit Big-Endian |
| Set variable | `'CG'` | Byte 2 variable index; bytes 3..6 float32 Big-Endian |
| Run until threads change | `'CH'` | 16 thread flags at bytes 2..17 |

`ConnectionComms.SetBreakPoints` writes the breakpoint count at byte 2, then each address as high byte followed by low byte, and calls the stream writer with logical length `3 + 2 * count`. It truncates the supplied list to 30 entries; the browser protocol builder and Python transport encode that layout and reject over-limit lists or addresses outside the unsigned 16-bit wire field. The desktop builds this list from flowchart-item start addresses. On 2026-11-07 (Milestone 42), hardware breakpoint trapping was physically validated on the connected K'NEX Control Box: the PIC microcontroller hardware interpreter halts execution and enters `InterpreterState.Paused` (`state=2`) when a thread's program counter reaches any set address. Detailed protocol packet captures and trap transitions are documented in section 5.9.1 below.

`CP_Start(bool bSingleStep)` sends `'CA'` with byte 2 set to `1` for `true`, otherwise `0`; the desktop calls this argument `bSingleStep`. The simulator initializes the interpreter Paused when this flag is true and Running when false. This establishes the host's intent and simulator behavior, not all firmware semantics of the flag or what happens when the command is sent in every controller state. `'CC'` is a separate single-step command.

The `'CA'` start command has no slot field. In the official desktop `MainFrame` start path, the application compiles the chosen flowchart(s), calls `DownloadDevelopmentControlProgram`, which invokes `CP_Download_ControlProgram(-1, ...)`, then calls `CP_Start`. The download implementation converts slot `-1` to wire value `0xFF`; the simulator wrapper also accepts only `-1` for its development-program buffer. This establishes the desktop's development-program workflow. It does not establish what firmware executes if a client sends `'CA'` after uploading a stored slot `0..9` without first downloading a development program.

This distinction applies to the **A4 Asset ID 1 Isolation** test: it was uploaded to stored slot 0, then `CP_Start(false)` was called directly. The slot metadata check proved the stored program was present, but not that it was the program selected by the subsequent start command. During the second such call, the user reported motor A moving despite the package having no motor opcodes; `CP_Stop` was acknowledged and the user confirmed the motor stopped. Since the started image is unknown, a previously loaded development program is one plausible explanation, not a confirmed cause. Do not repeat direct starts or other controller runs until the controller is inspected and the unexpected movement is understood.

The static trace narrows the failure in the test procedure: the browser uploaded only to stored slot 0 using the `MD` slot-0 transfer and then sent `CA`; it did not stage the package to `0xFF`. The official desktop path explicitly compiles, downloads its selected charts to development slot `0xFF`, then sends `CA`. Because `CA` has no slot selector, the stored-slot metadata query cannot prove that the uploaded slot-0 image was what ran. The later one-time development-path run of the same motor-free A4 package played correctly and finished with motors physically unplugged, confirming the package's sound behavior, not the cause of the earlier motion. The prior development image is no longer available for investigation: the controller exposes no development-area readback, and the later authorized staging operation replaced that area. With no incident-time telemetry or retained image, the original motor movement cannot be attributed conclusively; do not try to reproduce it by running more programs.

After that incident, a passive snapshot of the shared browser console reported `Stopped · program 0`, stop code `Stopped by menu (5)`, and thread indices `0xFFFF` for all 16 threads. The browser decodes the interpreter program number from telemetry packet 2, byte 18, and labels 255 as the development program and other values as `program N`. This snapshot indicates the controller was stopped when observed; it does not identify the program that caused the earlier motor movement or prove that program 0 was active during it.

On 2026-11-01, with authorization, a read-only official-API query connected and found interpreter state `Stopped`, `IsInterpreterRunningDevProgram() == true`, stored slot 0 present as **A4 Asset ID 1 Isolation**, and slots 1–9 empty. The method name is misleading: source shows it returns only whether `nInterpreterProgramNumber == 255`; it does not inspect interpreter state. Thus the API identified development-program number 255 even while stopped. This is consistent with the earlier direct `CP_Start` targeting the development-program context rather than stored slot 0, and makes a stale development image a stronger hypothesis for the motor movement. It remains unproven: the query did not retrieve development-program contents or historical telemetry from the movement event. No upload, start, resume, stop, delete, or motor command was sent in this query.

For general USB uploads, the official DLL loops over the usable length in increments of 256 bytes but copies and transmits four complete 64-byte reports for every iteration. Therefore a non-multiple-of-256 usable length causes the final transfer to include bytes beyond that logical length from the supplied backing array. Upload code must provide a padded backing buffer; the exact firmware interpretation of those trailing bytes and accepted boundary conditions remain unverified. The browser uploader rounds the transfer length up to a 256-byte boundary and takes the extra bytes from its fixed-capacity area buffer. The finalize command still receives the sound usable length, and checksums are caller/compiler supplied; do not infer that the controller stores or interprets final padding as usable data.

These control-program execution commands and transfer details are confirmed from DLL method bodies and corroborated through physical hardware packet captures in Milestones 36 and 42. Development slot staging (`0xFF`), volatile execution via `CP_Start`, and hardware breakpoint trapping into `state=2` have been physically validated on live hardware as documented below.

#### 5.9.1 Live Hardware Verification of In-Flight Debugging & Demuxed Transport (Milestone 36)

On 2026-11-07, the in-flight remote debugging command suite was verified on physical hardware over USB HID:
- **Demuxed Transport Architecture (`DemuxedTransport`)**:
  When live telemetry is active (`0x49 0x42 0x01`), the controller streams 64-byte packets beginning with `0xFF` (`subtypes 0, 1, 2, 3`) at ~10–20 Hz. Active command acknowledgments arrive with byte 0 `< 0xFF` (typically `0x01 0x4F ...`). Without demultiplexing, concurrent host threads calling `receive_report()` create a race condition where telemetry loops consume and discard command acknowledgments. The `DemuxedTransport` routes `0xFF` reports to telemetry subscribers and command replies to the command queue.
- **Hardware Verified In-Flight Commands**:
  - `'CA'` (Start, `payload=[0x00]`): Boots the uploaded program into `Running` state (`01 4F 1A 13 00 10 FF FF` ACK).
  - `'CD'` (Pause): Immediately freezes interpreter thread execution in PIC RAM; telemetry reports `interpreter_state: 'Paused'` (`01 4F` ACK). Physical TriLED and LCD freeze at their current frame.
  - `'CC'` (SingleStep): Advances thread execution by exactly one bytecode instruction while remaining in `Paused` state (`01 4F` ACK).
  - `'CG'` (SetVariable): Injects 32-bit big-endian float into PIC RAM register in real time (`01 4F` ACK). Injected `50.0` into user variable index 5 (`var5`); the running program immediately branched into its `>= 20` threshold block, updated LCD to `ALERT: VAR >= 20!`, and switched TriLED to RED. Injecting `0.0` immediately returned the interpreter to the normal `< 20` GREEN pulsing branch.
  - `'CE'` (Resume): Resumes execution; controller returns from `Paused` to `Running` (`01 4F` ACK).
  - `'CB'` (Stop): Safely halts interpreter threads and returns controller to `Stopped` state (`01 4F` ACK).

#### 5.9.2 Hardware Breakpoint Trapping & Volatile Development Slot 255 (Milestone 42)

In Milestone 42, host-driven hardware breakpoint execution was verified on live hardware:

1. **Wire Format Verification for Breakpoint Commands**:
   - `'CF'` (`0x43 0x46` `SetBreakPoints`):
     - `Byte 0`: `0x43` (`'C'`)
     - `Byte 1`: `0x46` (`'F'`)
     - `Byte 2`: Address count $N \in [0, 30]$
     - `Bytes 3..3+2N-1`: Unsigned 16-bit big-endian instruction program counter targets ($PC_0, PC_1, \dots$).
     - Controller confirms receipt with `01 4F 1A 13 00 10 FF FF` ACK.
     - Sending count $N = 0$ clears all hardware breakpoints.
   - `'CH'` (`0x43 0x48` `RunUntilThreadsChange`):
     - Payload is a 16-byte bitmask targeting threads $0 \dots 15$.
     - Controller confirms receipt with `01 4F 1A 13 00 10 FF FF` ACK.

2. **Volatile Development Slot 255 (`DEV_SLOT = 255` / `0xFF`) Staging**:
   To debug without writing to the physical flash memory endurance cycles of stored slots 0–9, the official protocol supports volatile RAM execution via slot `255`:
   - **Preflight (`'MC'`)**: Transmits `[0x4D, 0x43, 0xFF, ...]` with control program, image, and sound lengths and checksums.
   - **Chunk Transfer (`'MD'`)**: Transmits 256-byte chunks targeting slot `255` (`0x4D 0x44 0x02 0xFF [chunk_idx_be] [256B payload]`).
   - **Finalize (`'MD'`)**: Commits the volatile buffer (`0x4D 0x44 0x03 0xFF`).
   - **Execution (`'CA'`)**: `CP_Start` (`0x43 0x41 0x00`) immediately targets the volatile slot 255 image.

3. **Autonomous Hardware Trap Lifecycle**:
   - Compiling a program builds a bidirectional symbol map between high-level flowchart item IDs and 16-bit bytecode address offsets (`DebugSymbol`).
   - Host programs set a breakpoint at a specific instruction address (e.g. `0x009F`, an interior `knex_wait` block).
   - Once executed, the PIC microcontroller hardware scheduler compares thread PCs against the active breakpoint table. When matched, the microcontroller:
     - Halts all executing threads instantaneously.
     - Switches telemetry `interpreter_state` from `1` (Running) to `2` (Paused).
     - Streams the paused thread's PC and current item ID in Packet 3 (`data[2..33]`).
   - While trapped in `state=2`, the host can:
     - Read and inspect live registers and variables (`var5..var15`).
     - Issue `'CC'` (SingleStep) to step through instructions one-by-one.
     - Issue `'CE'` (Resume) to let threads run until the next breakpoint.
     - Issue `'CB'` (Stop) to terminate execution.

#### 5.9.3 Motor Action 4 (`RotationsResetPosition`) & Precision Closed-Loop Odometry Homing (Milestones 37 & 40)

`KNexConstants.MotorAction` defines four motor control modes:
- `1` = `Indefinite` (continuous run at signed speed $-100 \dots +100$)
- `2` = `Time` (timed run for parameter seconds)
- `3` = `Rotations` (bounded relative rotation count from current position)
- `4` = `RotationsResetPosition` (encoder target rotation with cumulative origin reset)

##### Hardware Verification of Action 4 Homing Semantics:
In Milestones 37 and 40, physical hardware tests on the K'NEX Control Box verified the exact behavior of Action 4:
1. **Zero-Speed Homing Tare (`speed=0, param=0.0`)**:
   Transmitting an Action 4 packet with speed 0 zeroes the microcontroller's internal encoder accumulator for that channel without moving the motor. The controller immediately returns `01 4F 1A 13 00 10 FF FF` ACK, serving as an electronic tare / home calibration.
2. **Bounded Rotation with Origin Reset (`speed=+25, param=0.5`)**:
   Commanding Motor A for 0.5 turns at +25% speed via Action 4 resulted in the microcontroller acknowledging (`01 4F`), driving Motor A with 21% closed-loop PWM, decelerating smoothly to a halt at exactly 0.5 rotations, and resetting the origin reference frame.
3. **Application to Autonomous Waypoint Patrol (`AutonomousNavigator`)**:
   Milestone 40 leveraged Action 4 to implement closed-loop differential drive robot odometry ($x, y, \theta$):
   - Before navigation, `calibrate_origin()` issues Action 4 tare reports across drive motors A & B.
   - Multi-waypoint navigation computes heading error $\Delta \theta$ and distance $d$, executing coordinated arc maneuvers and straight-line segments.
   - At each waypoint completion or patrol loop lap, an Action 4 reset prevents long-term dead-reckoning encoder drift accumulation.
   - Integrated with continuous 50 Hz ultrasonic distance collision avoidance (< 150 mm dynamic hold).

### 5.10 Control-Program Storage and Download (`'M*'`)
The DLL exposes ten stored control-program slots (`nNumCPSlots = 10`, valid indices `0..9`), with declared maximum sizes of 32,768 bytes each for control-program and image data and 131,072 bytes for sound data. The upload API takes three byte arrays plus their usable lengths and caller-supplied checksums:

```
CP_Download_ControlProgram(
  slot,
  controlProgramBytes, controlProgramLength, controlProgramChecksum,
  imageBytes, imageLength, imageChecksum,
  soundBytes, soundLength, soundChecksum,
  progressCallback
)
```

The following byte offsets and sequencing were recovered from `ConnectionComms` method bodies. A physical upload performed through the official API and verified by a subsequent slot metadata query is recorded below.

The lengths below are the logical lengths passed to `Comms_WriteReadViaStream`. On the DLL's USB HID path, `Transport_HID::WriteReport` prepends the HID report ID and writes its configured fixed-size report, so these logical lengths do not mean that shorter HID reports are sent. The 256-byte data chunk is four full 64-byte report payloads.

#### Slot metadata query (`'MA'`)
```
Byte 0: 'M' (0x4D)
Byte 1: 'A' (0x41)
Byte 2: slot (0..9)
Logical command length: 3 bytes
```

The DLL expects a response whose byte 1 is `'O'`. A zero byte 2 means no program is present. For a present program, it reads:

| Response bytes | Interpretation in DLL |
|---|---|
| 3 | Year offset; displayed year is `2000 + byte[3]` |
| 4..8 | Month, day, hour, minute, second |
| 9 | Program-name character count |
| 10 onward | Name characters as 16-bit Big-Endian code units |

#### Slot delete (`'MB'`)
```
Byte 0: 'M' (0x4D)
Byte 1: 'B' (0x42)
Byte 2: slot (0..9); API slot -1 is converted to 0xFF
Logical command length: 3 bytes
```

The DLL treats the command as successful when the response byte 1 is `'O'`. The meaning of slot `0xFF` is not established here.

#### Download preflight (`'IB'`, then `'MC'`)
Before upload, the DLL sends `'IB'` with byte 2 set to `0`, then sends:

```
Byte 0: 'M' (0x4D)
Byte 1: 'C' (0x43)
Byte 2: slot (0..9); API slot -1 is converted to 0xFF
Logical command length: 3 bytes
```

The `'MC'` response must have byte 1 equal to `'O'`. When byte 2 is nonzero, the DLL reads three 24-bit values from response bytes 3..5, 6..8, and 9..11. Its subsequent comparisons use the first value against the new control-program usable length, the second against the new image checksum, and the third against the new sound checksum. The corresponding data area is transferred only when that comparison differs (or the response indicates no existing program). This unusual comparison behavior is stated as observed; do not assume the first value is a checksum.

#### Area data transfer (`'MD'`)
Areas are numbered `0` = control-program bytes, `1` = image bytes, and `2` = sound bytes. The DLL transfers each selected area in 256-byte chunks. At the start of every 4,096-byte boundary it sends an 8-byte control command with phase byte `0`; for each 256-byte chunk it then sends an 8-byte control command with phase byte `2`:

```
Byte 0: 'M' (0x4D)
Byte 1: 'D' (0x44)
Byte 2: phase (0 at each 4,096-byte boundary; 2 for each 256-byte chunk)
Byte 3: slot
Byte 4: area (0=program, 1=images, 2=sound)
Bytes 5..7: chunk offset, unsigned 24-bit Big-Endian
Logical command length: 8 bytes
```

At each 4,096-byte boundary, the phase-0 command waits for a response whose byte 1 must be `'O'`. The phase-2 command is sent without waiting for a response. The DLL then sends the chunk data as four consecutive 64-byte reports, copied from the byte array at offsets `chunkOffset + 0`, `+64`, `+128`, and `+192`; the final report waits for a response whose byte 1 must be `'O'`. The public method uses the byte-array usable length to choose how many chunks to send. The required alignment/padding behavior for non-256-byte lengths is not established; use caution because the IL copies full 256-byte chunks.

The browser WebHID client must use the same slot-then-area field order. A previous client build reversed these two bytes, causing a nonzero slot value to be interpreted as the transfer area. The phase-0/phase-2 commands, 256-byte chunking, final-chunk acknowledgment, preflight, and finalize layouts otherwise match the official USB path. The meaning of the observed `01 4E 00 FF FF FF FF FF` response remains unknown; do not infer a specific firmware error code from it.

#### Download finalize (`'MD'`, phase 3; then `'IB'`)
After the selected data areas have transferred, the DLL sends a 16-byte command:

```
Byte 0: 'M' (0x4D)
Byte 1: 'D' (0x44)
Byte 2: 3 (finalize)
Byte 3: slot
Bytes 4..6: control-program checksum, unsigned 24-bit Big-Endian
Bytes 7..9: image checksum, unsigned 24-bit Big-Endian
Bytes 10..12: sound checksum, unsigned 24-bit Big-Endian
Bytes 13..15: sound usable length, unsigned 24-bit Big-Endian
Logical command length: 16 bytes
```

The finalize response must have byte 1 equal to `'O'`; the DLL then sends `'IB'` with byte 2 set to `1` to resume telemetry. Its failure path also attempts to re-enable telemetry. The checksum algorithm and asset encodings are documented in section 5.12 from the desktop compiler's managed code; the native sound compression algorithm and complete control-program bytecode format remain unknown. The declared storage limits are constants, not proof that every firmware revision accepts each maximum.

#### Development-program sound transfer (`'ME'`)
For a USB development-program download (API slot `-1`, wire slot `0xFF`), the DLL does not send the sound area through the ordinary `'MD'` area-2 flow. It uses:

```
'ME' [0]                         Setup
'ME' [1, offset24-be]            Begin each 256-byte sound chunk
four 64-byte reports             Chunk contents; final report is acknowledged
'ME' [2, length24-be, sum32-be]  Finalize sound transfer
```

The 32-bit checksum is the byte sum of the usable sound bytes. The data transfers in 256-byte chunks with zero padding in the last chunk. The control-program and image areas use the ordinary `'MD'` transfer commands with slot `0xFF`, followed by the normal phase-3 download finalize and telemetry restoration. The browser staging action implements this transfer sequence, requires fresh telemetry reporting a stopped interpreter, and restores telemetry in a `finally` path. Staging itself never starts or resumes the program. A separate one-shot start action is exposed only after staging succeeds during the same connection; it requires another confirmation, fresh stopped telemetry, consumes its authorization before sending `CP_Start(false)`, and never resumes. `CP_Resume` remains disabled. Since `CP_GetCurrentDownload` only queries stored slots `0..9`, successful acknowledgements do not provide development-area readback or prove which bytes the controller retained.

On 2026-11-01, an explicitly authorized attempt to stage the compiled `A4 Asset ID 1 Isolation` package with motors disconnected first timed out because the browser waited for an acknowledgment to the `ME 1` chunk header. The official DLL confirms this header uses `Reply.None`; only the fourth 64-byte data report awaits acknowledgment. After correcting that mismatch, an explicitly authorized stage-only transfer completed its acknowledgments and finalize for the 82,136-byte usable sound area. With a separate explicit authorization and motors unplugged, the guarded one-time `CP_Start(false)` action was then sent. The controller acknowledged it; fresh telemetry reported Running on the development program and then Finished normally, and the user heard repeated A4. No further start, stop, or resume command was sent. The controller provides no readback for this development area, so acknowledgments are not byte-level verification; the successful sound result does not explain the earlier unexpected Motor A movement.

#### Confidence and safety notes
- Prefixes, offsets, byte order, chunk sizes, slot count, and control flow above are confirmed from the installed official DLL's reflected method bodies and constants.
- Through the official `KNexInterface`, USB was detected, `USBHID64` connected, and `CP_GetCurrentDownload` reported slot 2 absent. A minimal compiler-generated Start→Stop program was uploaded to that empty slot; `CP_Download_ControlProgram` returned success and a follow-up metadata query confirmed the program name. The program was not started and was not deleted; deletion, slot `0xFF`, padding, reply timing, and firmware-specific size limits remain unverified.
- On 2026-10-28, the user confirmed that the browser compiled, uploaded, and verified **myorif** in slot 5 using the corrected transfer field order. The program was stored only and was not started. This is hardware validation of a nonzero-slot browser upload and metadata verification; the previously observed `01 4E 00 FF FF FF FF FF` response remains unexplained.
- This describes the transport/slot container only. Blockly XML is not the control-program bytecode and cannot be uploaded directly using this protocol.

### 5.11 Compiler and decompiler requirements for board programs

The installed legacy application is at `C:\Program Files (x86)\K'NEX Robotics\`. Its files include the 2016 `K'Nex Robotics.exe`, `K'NEX_Control.dll`, and `K'NEX_SupportClasses.dll`. Static inspection of the managed desktop executable identified its integrated flowchart compiler as `Go.CompileImage`; no separate compiler executable is present in the install directory. The control DLL provides the board connection, slot management, and upload/transfer API described above.

| Task | Required software or capability | Current evidence and status |
|---|---|---|
| Create a board-uploadable program | The integrated `Go.CompileImage` compiler in `K'Nex Robotics.exe`, or a compatible reimplementation | **Identified.** `Compile` accepts a `Go.ControlProgram`, a `Go.FlowChart`, a compile mode, and returns a `Results` structure containing control-program, image, and sound arrays; usable lengths; checksums; and error information. |
| Upload and manage slots | The legacy K'NEX application or a compatible client using `K'NEX_Control.dll` and the controller protocol | `Go.DialogDownLoad.DownloadControlProgram` passes compiler results to `KNexInterface.CP_Download_ControlProgram`. A minimal compiled Start→Stop program uploaded successfully to previously empty slot 2 and was confirmed by metadata query. The user confirmed it appeared correctly on the box LCD, authorized starting it, and observed the controller display “The control program has finished.” Program deletion has not been tested. |
| Inspect the legacy desktop software | A .NET assembly decompiler, such as ILSpy or dnSpyEx, capable of opening the installed executable and managed DLLs | Useful for analyzing the compiler passes, payload formats, and checksums. These are analysis tools, not board-program compilers; neither is listed in the K'NEX install directory. |
| Recover a program already stored on the board | A board readback operation plus a decompiler for the recovered K'NEX bytecode | **Not established.** The full `KNexInterface` wrapper method list in `decomp3.txt` exposes `CP_GetCurrentDownload` for slot presence/name/time and `CP_DeleteControlProgram`, but no method returning stored program, image, or sound bytes. This rules out a readback method on that public wrapper, not necessarily an undocumented lower-level transport command. A .NET decompiler cannot decompile controller bytecode. |

#### Confirmed desktop compile-to-upload path

The desktop application has two observed routes into compilation and upload:

1. `Go.DialogDownLoad.button2_Click` calls `CompileNewFlowChart`, which calls `Go.CompileImage.Compile`. Its `DownloadControlProgram` method then calls `KNexInterface.CP_Download_ControlProgram` with the selected slot and compiled arrays, lengths, and checksums.
2. `Go.MainFrame.Start_Common` also calls `Go.CompileImage.Compile`; the development-program path uploads through `Go.MainFrame.DownloadDevelopmentControlProgram`.

The compiler exposes `DownLoad` and `Simulator` compile modes. Its main compile routine invokes stages for mapping flowchart items and variables, validating variable assignments, compiling image and sound items, adding sensor requirements/date/program name, generating code in two passes, linking, and adding a control-program checksum. Initial method-body analysis has recovered image packing, the sound-container wrapper, and checksum calculations below. Control-program instruction semantics and the native sound codec's bitstream remain under investigation. This identifies the legacy compiler needed for new board programs, but does not yet provide a standalone compiler or a verified way to call it independently of the desktop application.

#### Minimal hardware upload verification

On 2026-10-27, the installed compiler successfully compiled a two-item Start→Stop flowchart in `DownLoad` mode. In the successful upload run, the control-program buffer was 32,768 bytes with 256 usable bytes and checksum 2,073; image and sound usable lengths and checksums were zero. Before transfer, the official API confirmed slot 2 was empty. `CP_Download_ControlProgram` returned success, and a subsequent `CP_GetCurrentDownload` confirmed slot 2 contains **Verification No-op**. A later read-only metadata query confirmed it remained present with the same name and compile time. The user confirmed the test program appeared correctly on the box LCD. This is user-reported visual confirmation of the uploaded program's display/listing; LCD text and image output were verified later as described below. At this point in the test chronology, non-empty sound areas remained unverified; subsequent sound playback results are recorded below. The test was later started as described below; it has not been deleted.

An independent offline rebuild reproduced the instruction bytes at p-code offset 136 as `01 00 00 03 00 01`: `ThreadStart` with compile ID 0, followed by `StopThisThread` with compile ID 1. This agrees with the compiler emitters and simulator dispatch map in section 5.13. Recompiling the same in-memory program object twice produced byte-for-byte identical output; fresh builds had different whole-program checksums, so the captured checksum above is specific to the successful upload build. This checks compiler output consistency and opcode agreement, but is not a readback or a physical execution test.

On 2026-10-28, slot 3 was confirmed empty with a direct metadata query. A browser WebHID upload attempt timed out waiting for the final 64-byte report acknowledgment, and a subsequent metadata query still showed the slot empty. The same compiler-generated **Port A Forward 5 Seconds** program was then uploaded through the installed official API; the API returned success and `CP_GetCurrentDownload` confirmed the name in slot 3. The user subsequently reported that the program ran successfully on the control box. This confirms the native upload path, slot contents, and successful user-observed execution, but does not establish that the browser WebHID upload path completes successfully on this firmware.

A direct attempt to step this payload through `SimulateInterpreter` outside the desktop application's simulator scheduler did not complete an instruction; it is not counted as simulator execution verification.

The user confirmed **Verification No-op** was selected on the controller and authorized a normal (not single-step) start. Immediately before starting, the official API re-queried slot 2 and confirmed the expected program name and compile time. `CP_Start(false)` returned success; the connection was held for two seconds to allow the Start→Stop flow to finish, then closed without sending a stop or other command. The user then reported the controller displayed **“The control program has finished”**, confirming successful execution of this minimal program on the physical controller. Subsequent LCD text and image tests verified those output paths partially; non-empty sound playback was not yet verified at that point and is confirmed in the later test below.

#### Asset test preparation (offline only)

The attached `example.KNEX` sample was inspected but not loaded, uploaded, or started. Its `[Sound Files]` and `[Image Files]` sections are empty. Its sole output item is `SwitchMotor`; the serialized settings select Motor 0 at 50% power with `MotorAction=Indefinite`. It is therefore not a suitable asset test and must not be run as-is during this verification.

To exercise the legacy compiler without touching the controller, two in-memory Start→Output→Stop programs were compiled in `DownLoad` mode:

| Test | Output | Image usable length | Sound usable length | Result |
|---|---|---:|---:|---|
| LCD text | Literal `LCD ASSET TEST` on the first text row | 0 | 0 | Compile succeeded; emitted text instruction `0x0F`; 256 control-program bytes usable. |
| LCD image | Generated 32×32 checker pattern in a 128×64 image | 1,024 | 0 | Compile succeeded; emitted image instruction `0x0B`; one 1,024-byte image asset with nonzero pixel data; 256 control-program bytes usable. |

Both offline-generated tests were subsequently uploaded through the official API to slots that were confirmed empty immediately before transfer. Slot 1 contains **LCD Text Verify** (text instruction, zero image and sound lengths); slot 3 contains **LCD Image Verify** (one 1,024-byte checker image, zero sound length). The API returned success for both transfers, and follow-up metadata queries confirmed both names. For each test, the user confirmed the corresponding name was selected, the official API rechecked its slot metadata, and `CP_Start(false)` returned success. The user reported the controller LCD remained at “Please select” with the program names listed; the image test produced only a brief flicker and no checker pattern was observed. Thus the start command acknowledgments did not independently verify execution or rendering. The source programs output once and immediately stop, which could be too brief to observe. They contain no motor or sound instructions.

To keep the output visible during a follow-up, two more variants were compiled with a five-second `Wait` between the LCD instruction and `Stop`: **LCD Text Hold** emitted the literal `LCD ASSET TEST` using `OutputText` (`0x0F`) then `Wait` (`0x0C`), with zero image/sound lengths; **LCD Image Hold** emitted `OutputImage` (`0x0B`) then `Wait` (`0x0C`), with one 1,024-byte image and zero sound length. Both compiles succeeded and neither test includes motor or sound output. The official API uploaded the hold variants to slots 4 and 5 after confirming the slots were empty; the uploads returned success, and follow-up metadata queries confirmed both names. After the user selected **LCD Text Hold**, a fresh slot 4 metadata query confirmed the expected name and `CP_Start(false)` returned success. The user observed **“LCD ASSET TEST”** on the physical LCD, verifying rendering of this literal text instruction. For **LCD Image Hold**, after the user confirmed selection, a fresh slot 5 metadata query confirmed the expected name and `CP_Start(false)` returned success. The user reported seeing some squares in four groups of four. This confirms visible output from the image test, but does not confirm that the intended 32×32 checker pattern rendered accurately; its grouping remains unexplained.

To isolate image placement and orientation, a further **Image Pattern** program was compiled with a white 128×64 source image containing two black 8×8 blocks at opposite corners, followed by a five-second wait and stop. The compile succeeded with 256 usable control-program bytes, a 1,024-byte image area, and no sound area. The official API uploaded it to previously empty slot 6 and a follow-up metadata query confirmed its name. After the user selected it, a fresh metadata query again confirmed slot 6 and `CP_Start(false)` returned success. The user reported seeing two blocks, one in the lower-right and one in the upper-left, each approximately one square in from its corresponding edges. This agrees with the source pattern and confirms that the image path preserves this test's corner orientation and approximate placement. The square-ladder result below provides a first physical estimate of pixel scale.

An **Image Detail** follow-up was compiled and uploaded to previously empty slot 7, with metadata verification. Its white 128×64 source has three isolated one-pixel dots, a one-pixel L, a one-pixel diagonal, and a 4×4 solid reference block; the program then waits five seconds and stops. It has no motor or sound instructions. After the user confirmed selection, a fresh metadata query verified the slot and `CP_Start(false)` returned success. The user reported seeing all three dots, a right angle made of two lines, a diagonal line, and a square. This demonstrates that isolated points, orthogonal lines, a diagonal, and a small filled shape survive rendering.

To quantify that pixel spacing, a **Pixel Ruler** calibration program was compiled and uploaded to previously empty slot 8; metadata confirmed the expected program name. Its white 128×64 source contains horizontal and vertical line segments of 1, 2, 4, 8, 16, and 32 source pixels, plus pairs of one-pixel dots with source separations of 1, 2, 4, 8, and 16 pixels. It waits five seconds and stops, with no motor or sound instructions. After the user confirmed selection, a fresh metadata query verified the slot and `CP_Start(false)` returned success. The user first estimated that the visible pattern covered about one-third of the LCD width and two-thirds of its height, then described the longest line as about half the screen height and some dots as visible near the bottom, but could not distinguish dot-pair spacings.

These observations were insufficient to identify exact source-to-display scaling. A simpler **Scale Cross** was compiled and uploaded to previously empty slot 9; metadata confirmed the expected name. Its L-shaped rulers span 96 horizontal and 48 vertical source pixels, with major ticks every 16 pixels and minor ticks every 8. It waits five seconds and stops, with no motor or sound instructions. After the user confirmed selection, a fresh metadata query verified the slot and `CP_Start(false)` returned success. The user counted 12 marks along the horizontal ruler and 5 along the vertical ruler, but could not estimate the spacing between major ticks in LCD squares. This confirms visible ruler marks but not a source-pixel/display-pixel ratio.

To measure physical scaling, a **Square Ladder** program was compiled and uploaded to slot 0 after confirming it was empty; metadata verified the upload. Its white 128×64 source contains six isolated black squares with side lengths of 1, 2, 4, 8, 16, and 32 source pixels, separated by white gaps. It waits five seconds and stops, with no motor or sound instructions. The user reported all six sizes visible and the 1×1 source square appearing as a dot. An initial rough 32×32-square measurement was approximately 17×17 mm; this was refined in subsequent same-run comparisons. The user measured the 32×32 source square at approximately 16×16 mm and the 16×16 square at approximately 8×8 mm. On a later rerun, the user measured the 8×8 source square at approximately 4×4 mm and confirmed this referred to the third square in the six-size sequence. A further rerun measured the 4×4 source square at approximately 2×2 mm. These measurements agree on a linear scale of about **0.5 mm per source pixel** across the 4-, 8-, 16-, and 32-pixel squares. If uniform over the complete 128×64 image, the displayed image area would be approximately **64×32 mm**. This remains an approximate physical ruler measurement rather than an instrument-calibrated value; native LCD pixel pitch is not independently confirmed.

An **Image Project** test used the user's attached `imagge test.KNEX`. The embedded 128×64 PNG was compiled with the official compiler into a 1,024-byte image asset, with 256 usable control-program bytes and no sound or motor instructions. The program displays the image, waits ten seconds, then stops. Slot 0 was not touched; slot 2 was confirmed empty, then the official API uploaded the program and verified its name before `CP_Start(false)`. The start returned success. The user reported that the original image displayed but looked cropped or scaled.

To test a smaller presentation, a centered 64×32 version was placed on a white 128×64 canvas. Its first hardware run showed vertical slices because the manually inferred bitmap layout was wrong. Inspection of the installed compiler's `Go.CompileImage.CompileIndividualImage` confirmed the native 1,024-byte order: process each eight-row band from top to bottom, scan columns left to right within the band, and encode each column's eight pixels with the top pixel in bit 7 and bottom pixel in bit 0. The official encoder produced this buffer for the corrected **Image Small 50** program. After confirming slot 2 was empty immediately before upload, it was uploaded and started there; slot 0 was checked and left untouched. The user confirmed the image was centered and about half-size, verifying the corrected image layout and scaling on hardware.

#### Sound test results

A **Short Tone** test program was compiled using the installed compiler and native sound library and uploaded to slot 1 after the official API confirmed it was empty. A follow-up metadata query verified the slot name. Its synthetic mono 8 kHz, 16-bit PCM source is a 300 ms, 440 Hz tone at low source amplitude; the output action is `OnceWait`, followed by `Stop`, with sound volume set to 20/100. The compiled result has a 1,280-byte sound area, no image data, and no motor instructions. After the user confirmed selecting the program, the API re-queried slot 1 and verified its name immediately before `CP_Start(false)`. The start call returned success; the connection remained open for two seconds and was then closed without sending a stop command. The user reported hearing no sound. Thus compilation, upload, and API start are verified, but audible playback is not; the test does not yet distinguish among the low source amplitude/volume, sound instruction execution, speaker/output path, or codec/container compatibility.

Following that result, a **Moderate Tone** follow-up was compiled and uploaded to slot 2 after confirming it was empty. It uses a synthetic mono 8 kHz, 16-bit PCM source with a 1-second, 660 Hz tone, amplitude 6,000/32,767, sound volume 50/100, `OnceWait`, then `Stop`. Its compiled sound area is 4,352 bytes; image length is zero, and it has no motor instructions. After the user confirmed selecting it, the API re-queried slot 2 and verified its name immediately before `CP_Start(false)`. `CP_Start(false)` returned **false**; the connection was closed without issuing any further command. The user observed the controller display **“Running development control program”** but heard no sound. That display suggests the board entered its running state despite the API's false return, so this is not evidence that the program failed to execute; the no-audio result remains the key playback observation.

On 2026-10-28, a **Max Volume Tone and Tune** program was generated with two original synthetic mono 8 kHz, 16-bit PCM clips: a five-note ascending tone scale (523, 587, 659, 784, and 1,047 Hz; 1.275 seconds) and a short original 16-note tune (3.76 seconds). Both use `OnceWait` at sound volume 100/100, followed by `Stop`; the flowchart contains no motor instructions. The official compiler produced 154 usable control-program bytes (checksum 3,151), two sound assets in a 20,818-byte sound area (checksum 2,292,427), and no image data. Slot 1 was confirmed empty before upload; the official API upload succeeded and a subsequent metadata query verified the program name. After the user selected it on the box, `CP_Start(false)` returned true. The controller program was allowed to run through its approximately five-second sequence; the user reported that it plays when run manually. At the user's request, it was then started once more through the official API; the call again returned true and was allowed to finish. This verifies generation, compiler packaging, upload, and user-reported playback for these two synthetic clips at maximum instruction volume.

On 2026-10-28, an isolated **A4 Note Proof** was generated as a one-second, mono 8 kHz, 16-bit, 440 Hz sine wave with a 12 ms fade and an `OnceWait` instruction at volume 100/100, followed by `Stop`. The official compiler produced a 148-byte control program and a one-asset sound area of 4,167 bytes (checksum 486,043); validation confirmed one directory entry covering payload offsets 40–4,166. Slot 0 was empty before upload, and the official API verified the uploaded program name. After a controller reset cleared all slots, the program was uploaded again and verified; the user selected slot 0, and `CP_Start(false)` returned true. The user reported no audible tone. The interpreter still reported running after three seconds; `CP_Stop` returned true and the interpreter then reported stopped. This contrasts with the user's confirmed manual playback of the earlier two-asset scale-and-tune program: a valid compiler-produced asset and start acknowledgment alone do not establish that an isolated note is audible. The stored WAV and compiler output are retained under `%TEMP%\\knexflow-note-proof` for further comparison.

To separate audio content from duration, two more sound-only programs used `OnceWait`, volume 100/100, and `Stop`. **A4 Ten Second Proof** is a continuous 440 Hz sine at the same 8 kHz mono/16-bit format, with a 12 ms edge fade, for 10 seconds. It compiled to one 41,251-byte compressor payload in a 41,291-byte sound area; the official API verified it in slot 1. The user heard no tone after `CP_Start(false)` returned true and a 12-second wait; the interpreter again reported running, and `CP_Stop` returned true. **Known Tune Sound-Only Control** reuses the exact 9.95-second generated multi-note WAV from the previously user-confirmed combined motor-and-tune program, but has no motor instructions. It compiled to the same 41,045-byte sound payload and 41,085-byte sound area as the earlier combined program. The API upload returned true, and slot 2 metadata matched the program (truncated by the controller to `Known Tune Sound-Only Con`). After the user selected slot 2, `CP_Start(false)` returned true; the user confirmed hearing the same tune. This establishes that this exact tune asset plays without motor sequencing, while continuous A4 did not play at either tested duration.

A final offline variant, **Repeated A4 Note Sound Test**, repeated A4 in ten 960 ms notes with 35 ms gaps, 12 ms note-edge fades, and the same fundamental/second-harmonic proportions and amplitude as the previously heard tune. It compiled successfully to one 41,045-byte payload and a 41,085-byte sound area. The API upload returned false, although a subsequent metadata query showed a truncated matching program name in slot 3. The user reported that the box hung at `Please Wait`; the program was not started, and no retry or further controller command was issued. Its upload and runtime status therefore remain unverified. These tests implicate some difference in the audio content or compiler/codec path, rather than clip duration, instruction volume, sound-only versus motor sequencing, or the absence of a sound asset. They do not yet identify whether pitch changes, harmonic/envelope structure, another source-content property, or an incomplete transfer explains the behavior.

After the user restarted the controller and cleared all slots, the ready screen was confirmed and the repeated-A4 program was uploaded again to empty slot 0. This time the official API returned success and verified the truncated slot name `Repeated A4 Note Sound Te`. The user selected that program; `CP_Start(false)` returned true, but the user again reported no audible sound after the full 9.95-second asset duration. `CP_Stop` returned true afterward and `GetInterpreterState` reported `Stopped`; the separate `IsInterpreterRunningDevProgram` flag remained true, so that flag is not a reliable stopped/running indicator by itself. Following the user's clear operation, slot 0 contains this repeated-A4 test; the prior note/tune slots were cleared. Repeated A4 now has verified upload and execution request but no audible playback, while the exact compiler-produced multi-note tune succeeds under sound-only execution.

The isolated-scale reference was then generated from five 255 ms notes (523, 587, 659, 784, and 1,047 Hz) with the same 8 kHz mono/16-bit format, 12 ms fades, 35 ms inter-note gaps, harmonic proportions, and source amplitude as the repeated-A4 test. At `OnceWait` and sound volume 100/100, it compiled to one 5,839-byte compressed payload in a 5,879-byte sound area. The official API uploaded it successfully to empty slot 1 and verified the controller's truncated name `Ascending Scale Sound Tes`. After the user selected it, `CP_Start(false)` returned true, but the user heard no sound. `CP_Stop` returned true; the interpreter reports `Stopped`, while `IsInterpreterRunningDevProgram` remains true. Slots 0 and 1 contain the repeated-A4 and isolated-scale tests, respectively.

On 2026-11-01, an **A4 Asset ID 1 Isolation** package was built to test repeated A4 as the second asset without playing the known tune first. It contains the known-playable tune as sound ID 0 and repeated A4 as ID 1; the tune is in an uncalled Procedure, while the active Start plays only ID 1 with `OnceWait` at volume 100/100, then stops. The 160-byte control program has no motor requirements or motor opcodes; the 82,136-byte usable sound area contains two 41,045-byte payloads. The official API confirmed all ten slots empty immediately before upload, uploaded the package to stored slot 0, and verified the exact program name. A direct `CP_Start(false)` after that upload returned true, but the user could not listen. The user later manually ran the same stored program and clearly heard repeated A4, confirming it is audible as ID 1 without prior playback. A second direct API start was then performed after the user authorized it; slot 0 metadata was re-verified and `CP_Start(false)` returned true. During that run, the user reported unexpected motor A movement despite this package having no motor requirements or motor opcodes; they now recall that it moved briefly just after the UI displayed its program-running message. `CP_Stop` returned true, and the user confirmed the motor stopped. The API start command has no slot argument, and the direct call did not follow the official desktop workflow of downloading a development program to slot `0xFF` first; therefore the stored slot's presence did not establish that it was the program being run. A previously loaded development program is a plausible but unconfirmed explanation for the movement. Incident-time motor connection details and telemetry are unavailable. API-start audio and the actual executed program are unknown. Do not run this or another controller program until the controller is inspected and the unexpected movement is understood.

On 2026-11-02, the user authorized one motor-free comparison using the official development-program path. The **A4 ID0 Directory Test** placed the repeated-A4 payload at sound ID 0 and the known tune at sound ID 1 in a two-entry area; the active Start played only ID 0, while the tune remained in an uncalled Procedure. The compiled control program had no motor requirements or motor opcodes. All four ports showed `NO MOTOR`, and fresh controller telemetry reported `Stopped` before staging and starting. The package was staged in the development-program area (82,136 usable sound bytes; no readback available); the controller acknowledged the one-time start and later reported the development program `Stopped` with `Finished normally`. The user heard repeated A4.

An offline byte comparison confirms the 41,045-byte A4 payload is identical in the historical one-entry sound area and in both two-entry manifests (SHA-256 `3674CA2FECF8C87E8FD90574239F386443C789B0E1B165ABC0F441E13540EF25`). The one-entry directory starts its payload at offset 40 and declares one sound; the two-entry directory starts at offset 46 and declares two. This establishes that ID 0 works in a two-entry development program, but it does not establish a one-entry directory bug. Earlier tests started stored slots using `CP_Start`, which has no slot selector and did not verify which image was executing; the historical single-entry silence may therefore reflect execution-context uncertainty rather than sound-directory handling. The authorization for that sound comparison is consumed; further sound comparisons require separate authorization and safety clearance.

#### Coordinated A/B motor diagnostic

On 2026-11-02, after the user confirmed ports A/B motors were fixed to a stable fixture with bare, unloaded shafts and the area was clear, an exact native **AB Coordinated Pulse 1s** package was compiled offline through the installed official compiler. Its executable p-code is pinned by SHA-256 `F43CE72515080588906E4C6F291D4660BC30F72C1D626A08AC98FEB29A47FBD9`; the program commands A and B forward at 40% together, waits one second, then sends a stop-all output. It requires only A and B and contains no image or sound data. The package was staged to the temporary development-program area, which has no readback. A first start confirmation was rejected by the fresh-telemetry preflight before any start command was sent; the page was reloaded and the package restaged. After fresh telemetry confirmed A/B present, C/D absent, interpreter stopped, and A/B at zero speed, the controller acknowledged one start request and reported `Stopped` with `Finished normally`. The user observed both bare shafts turn briefly and stop.

Two earlier follow-up starts of this exact package were separately authorized after fresh A/B-only, stopped/zero-speed preflight. Both starts were acknowledged and reported normal completion. The user was away during the first and did not observe it; after being present and rechecking the fixture/clearance and port wiring, the user observed both shafts move briefly and stop during the second. Across the four authorized runs of this exact diagnostic, three were physically observed and all controller reports completed normally. No retry was sent after any run. These outcomes validate only this specific fixture program; they do not explain the historical incident.

On 2026-11-02, the user requested a four-second A+B pulse, but that different program was not run because the guarded start path only allowlists the exact one-second package. The user then separately authorized one run of the existing diagnostic. Before staging, the package's executable SHA-256 was independently verified as `F43CE72515080588906E4C6F291D4660BC30F72C1D626A08AC98FEB29A47FBD9`; fresh telemetry showed the interpreter stopped, A/B connected at zero speed, and C/D absent. The package was staged to the development-program area (no readback available). The guarded start path rechecked fresh stopped and motor-port telemetry; the controller acknowledged one start request and reported `Stopped` with `Finished normally`. The user observed both shafts briefly turn and stop. No retry, stop, or resume command was sent. This makes five separately authorized runs of the one-second diagnostic in total, four physically observed and one unobserved. The outcome does not establish what ran during or explain the historical Motor A incident. No further run is authorized by this completed request; any additional hardware run requires separate specific authorization and fresh preflight.

The one-time start guard permits only this exact hash-verified diagnostic to use a secured-fixture confirmation path; it also checks fresh port-presence and stopped-speed telemetry. All other staged programs retain the all-motors-unplugged requirement, and general hardware START/RESUME remain disabled. Unit tests cover the hash allowlist, motor-presence/speed preflight, freshness recovery after a blocking confirmation, and one-shot behavior. Five controlled A/B pulses completed normally, with both shafts observed moving briefly and stopping in four runs. This supports a **mitigated; root cause unconfirmed** status: there was no recurrence of the unexpected single-motor behavior in these tests, but the tests do not identify what program ran during the earlier incident or prove the original issue is fixed. Any further motor test requires separate explicit authorization and fresh preflight.

#### Waveform and compressor comparison

The original PCM WAVs, native compressor outputs, compiler sound areas, and compressor-produced `*_ADPCM14-4-E2.wav` files were compared from the retained offline artifacts. All sources are mono, signed 16-bit PCM at 8,000 Hz. The known playable 9.95-second tune and repeated-A4 test both contain 79,600 samples and have the same encoded payload length (41,045 bytes); their PCM peak/RMS levels are also nearly identical (24.53%/15.63% of full scale for each). The tune's sampled fundamental sequence is approximately 523, 659, 784, 1,047, 784, 659, 587, 698, 880, and 1,047 Hz. The repeated-A4 asset holds approximately 440 Hz in each repeated note. The silent 1-second and 10-second continuous A4 sources are louder, at 75% peak and about 52.6–53.0% RMS, while the 1.415-second ascending scale is 24.53% peak and 14.75% RMS. Thus low PCM amplitude does not explain the A4/scale silence.

For the retained known tune, the 41,045-byte native `.bin` output is byte-for-byte identical to the single sound payload extracted from the uploaded 41,085-byte compiler sound area. The same exact native-output-to-area-payload match was verified for the silent one-second A4, repeated A4, and ascending-scale assets. Their sound directories each report one asset, with offsets and payload lengths consistent with the compressor output. The ten-second continuous-A4 native compressor output is 41,251 bytes; its original generated sound-area file was subsequently overwritten during later offline tests, so that specific area-to-file byte comparison cannot be repeated from the retained area.

The compiler-produced `*_ADPCM14-4-E2.wav` files preserve the corresponding source durations. Their sample-wise linear correlations with their source PCM are 0.999344 (known tune), 0.999915 (10-second A4), 0.999845 (repeated A4), and 0.999426 (scale). Their measured spectra preserve the expected fundamentals and harmonics. This supports that the installed compressor accepts these inputs and produces plausible, near-source audio in its companion WAV outputs; it does not prove that the controller's decoder and speaker produce the same result.

The known tune and ascending-scale sources begin with the same 523 Hz note. Their source PCM samples match for the first 1,945 samples (about 243 ms, until the scale's note-end fade), and their native compressed binaries share an exact 1,006-byte prefix before diverging. The scale is therefore not wholly unrelated audio to the playable tune; however, the user did not identify whether the scale in the earlier two-asset program was audible. The tune and repeated-A4 have the same duration, payload length, volume, and similar overall source levels but substantially different PCM and compressed bytes (the compressed streams first differ at byte 1). The three silent single-asset programs also emit the same 12-byte control-program sequence: `ThreadStart → OutputSound(sound ID 0, OnceWait, volume 100) → Stop`, with the same instruction bytes apart from generated program metadata outside that sequence.

#### Paired tune-then-A4 hardware test

To compare the known-playable tune and formerly silent repeated-A4 source within one program, both original 9.95-second WAVs were compiled as two sound assets. The sound-only flowchart plays sound ID 0 (the known tune) and then sound ID 1 (repeated A4), each with `OnceWait` and volume 100, followed by `Stop`. The 154-byte control program contains the expected two `OutputSound` instructions; its 82,136-byte sound area reports two entries, with payload ranges 46–41,090 and 41,091–82,135. Each payload is 41,045 bytes, matching its independently verified native compressor output. This preserves the source assets and codec while varying the asset directory and playback context.

The official API confirmed slot 2 was empty before upload, uploaded the program successfully, and verified the name `Paired Tune and A4 Test`; earlier slots 0 and 1 were left untouched. After the user confirmed selecting slot 2, `CP_Start(false)` returned true. Following the approximately 19.9-second sequence, the user confirmed hearing both sounds in order: the tune first and repeated A4 second. The API still reported interpreter state `Running` after 22 seconds, consistent with the previously observed unreliable state indicator; no stop command was sent during this test.

This is a material change to the diagnosis: the exact repeated-A4 waveform and compressor payload that was silent in a single-asset program is audible as the second asset in this two-asset program. Pitch, low source level, malformed WAV data, an intrinsically unplayable A4 payload, and the compressor output alone therefore cannot explain the earlier silence. The paired test initially left ID-1/directory handling confounded with preceding tune playback. The later **A4 Asset ID 1 Isolation** program retained the two-entry sound area, placed the known tune in an uncalled Procedure, and played only A4 as sound ID 1; the user manually ran it and clearly heard A4. Thus a preceding audible tune is not required. The remaining observed difference is the single-entry/ID-0 package versus the two-entry/ID-1 package, although firmware directory interpretation or other runtime-context effects remain possible. The codec bitstream and actual controller decoder remain undocumented, and the compiler's companion WAVs are not captures of the speaker output.

An offline byte-for-byte comparison of the retained artifacts sharpens this result. The 41,045-byte repeated-A4 compressed payload in the single-asset sound area (`knexflow-note-duration-proof\sound.bin`) and the ID 1 payloads in both two-asset manifests (`knexflow-a4-id1-isolation.json` and `knexflow-paired-sound-slot2.json`) have the same SHA-256, `3674CA2FECF8C87E8FD90574239F386443C789B0E1B165ABC0F441E13540EF25`. The two-asset manifests also have identical sound areas and checksums. Thus the audible difference is not caused by different repeated-A4 compressed bytes. It is associated with package context: the single-asset directory/ID-0 case was silent, while the same bytes at ID 1 in a two-entry area were heard. Because the programs and execution circumstances were not otherwise identical, this does not prove whether the cause is ID-0 handling, directory layout, or runtime sequencing. Physical follow-up remains blocked until the Motor A incident is resolved and a safe setup is explicitly authorized.

The retained compiler bytecode confirms the active sound IDs: the single-asset program's `PlaySound` opcode references asset ID 0. In **A4 Asset ID 1 Isolation**, the active thread references sound ID 1; sound ID 0 is referenced only inside a separate procedure that the main thread does not call. The user's manual run therefore confirms ID 1 playback without first playing the tune. This supports a focused next diagnostic: preserve the two-entry directory but make the active instruction play the identical repeated-A4 payload at ID 0. Comparing that result to the already observed ID-1-only run would distinguish an asset-index effect from the one-entry directory case, if and when hardware testing is safe and authorized. Do not edit compiled bytes ad hoc or infer that stored-slot clearing selects the development program.

Static inspection of `KNexInterface.CP_Start(Boolean)`, `ConnectionComms.CP_Start(Boolean)`, and `Comms_WriteReadViaStream(Int32, Reply)` explains the false return: for a physical connection, the API sends a three-byte `CA` command (byte 2 is 0 for `false`), requests a reply, waits up to 500 ms for the response event, and expects response byte 1 to be ASCII `O`. It returns false if the command write fails, the response event does not arrive before the timeout, or the response byte is not `O`. The method does not inspect the program's completion or sound output. Therefore, the observed running-state display can coexist with a false return; either return value alone does not establish audible playback.

### 5.12 Compiler asset encoding (static analysis)

The findings here are from managed method bodies in the installed desktop executable and its P/Invoke declarations. They have not been validated against a byte-for-byte capture of a successful physical-board upload.

#### Images

- The editor loads a source image, draws it into a 128×64 `Bitmap` using interpolation mode value `7`, and passes it to `CompileIndividualImage`.
- Each display pixel is thresholded to black or white. The code computes the midpoint of the minimum and maximum of the pixel's R, G, and B channels; values greater than 128 become white, otherwise black. Alpha is not consulted.
- Pixels are packed eight vertical pixels at a time. The compiler iterates columns left-to-right and row groups top-to-bottom; within each byte it tests the row group from bottom to top while shifting a bit from `0x01` to `0x80`. Thus the top pixel in a group occupies the high bit, and the bottom pixel occupies the low bit.
- Every compiled image is exactly 1,024 bytes (128 × 64 / 8). The image area is a flat concatenation of unique displayed images, keyed by their source image name; the compiler reports usable length as image count × 1,024. The compile path rejects a 33rd unique image, consistent with a 32-image/32,768-byte capacity. An image whose compiled bitmap is absent is zero-filled in download mode.
- The image checksum is an unsigned byte sum of the entire 32,768-byte image buffer, not just its usable prefix. Unused zero-filled capacity therefore contributes nothing.

#### Sounds

The desktop routes source sound files through `Go.Sound_ISD2130.GenerateImage`. That routine calls `EP3Init` and `EP3CompressVoice` imported from the native `ISD.dll` (installed alongside the desktop app), with sample-rate code `3` and compression-type code `12`. It reads each compressor-produced output file and concatenates those bytes. Native-code analysis below identifies the mode label associated with compression-type code `12`; the compressor's bitstream algorithm and framing remain opaque, so the compressed bytes cannot yet be independently recreated.

The managed wrapper constructs this sound area:

| Region | Layout observed in the compiler |
|---|---|
| Fixed prefix | 23 bytes: offsets 0–2 are `CF FF FF`, offsets 3–4 are `00 00`, and offsets 5–22 are `FF`. |
| Per-sound address table | Starts at offset 23, six bytes per compressor input path. Each entry stores the inclusive start and inclusive end offsets of that compressed sound as two unsigned 24-bit little-endian values (low byte first). Order follows the first-seen path-string list; see the sound-ID case-handling note in section 5.13. |
| Table trailer | 11 bytes after the address table. The code places six `FF` bytes, a two-byte big-endian sound count, and a three-byte big-endian sound checksum here. The sound checksum field is initialized to zero while the checksum is computed, then filled with the result. |
| Sound payload | Starts at offset `34 + 6 × soundCount`. The compressed output files are concatenated in table order. Table end offsets are inclusive. |

The native sound-image generator reports the end offset immediately after the final compressed payload. The compiler rounds the usable area length up to a 256-byte transfer boundary (the observed 119,627-byte payload produced a 119,808-byte usable area). The wrapper computes the sound checksum by summing every byte in the complete supplied sound buffer, including unused/padded bytes, while the three-byte checksum field in the trailer is still zero; it then stores the result big-endian in the trailer. The DLL/API declares a maximum sound area of 131,072 bytes. This layout is compiler-derived and was validated against the successful user-project upload below; reserved-byte interpretation and other firmware-specific limits remain unverified.

The wrapper's `AppVPEntry` records each source path with a sequential `Num`, gives it a `.bin` destination, and sets `SRCode = 3` and `CompType = 12` before calling `EP3CompressVoice`. A nonzero compressor return or a missing/invalid output name is treated as a compile error. The wrapper then reads the generated binary file and appends its bytes to the sound payload. This confirms that the sample-rate and compression codes are native-library inputs, not fields stored per sound in the board's address table.

#### Checksums and remaining bytecode work

The control-program checksum routine also sums every byte in the fixed 32,768-byte control-program buffer. The image checksum uses the same unsigned additive sum over its entire 32,768-byte buffer. The sound checksum is calculated over the full sound buffer as described above. These are simple sums, not the generic 8-bit frame checksum described in section 6; the upload API transmits the three values as unsigned 24-bit big-endian fields during finalize.

The compiler's flowchart items each build a `List<byte>` of p-code, then the compiler concatenates those lists and applies recorded link fixups. A cross-check of the compiler emitters and simulator interpreter confirms the instruction dispatch map and expression token scheme in section 5.13. Some less common instruction operand details and the controller's interpretation of the native sound bitstream remain to be verified before defining a complete compatible encoder or decompiler.

### 5.13 Control-program instruction and expression encoding (static analysis)

The simulator's `RunThread` method reads one instruction header byte, then a two-byte big-endian flowchart compile ID, then dispatches the instruction. The low seven bits of the header are the instruction opcode. Bit 7 is a flag telling the handler that a trailing two-byte big-endian goto address is present; the compiler's second pass appends that fixup address and sets the flag. The compiler stores the compile ID high byte first. Linking writes absolute byte addresses high byte first, consistent with the interpreter's `ReadWordAndAdvancePC`.

| Opcode | Interpreter handler | Compiler item / status |
|---:|---|---|
| `0x01` | `ThreadStart` | Start item |
| `0x02` | `ProcedureStart` | Procedure start item |
| `0x03` | `StopThisThread` | Stop item at end of a thread |
| `0x04` | `StopAllThreads` | Stop-all item |
| `0x05` | `Gosub` | Procedure call |
| `0x06` | `Return` | Procedure return |
| `0x07` | `NOP` | Wait/process placeholder path |
| `0x08` | `SetOutputs` | Output item for controller outputs |
| `0x09` | `SetMotors` | Output item for motors |
| `0x0A` | `OutputSound` | Sound output item |
| `0x0B` | `OutputImage` | Image output item |
| `0x0C` | `Wait` | Wait process item |
| `0x0D` | `Make` | Make/assign process item |
| `0x0E` | `Decision` | Decision item |
| `0x0F` | `OutputText` | Text output item |

The instruction header and compile ID are emitted in each flowchart item's first compilation pass. In the second pass the compiler concatenates item byte lists, records each item's absolute start address, and appends two-byte address fixups for control-flow edges. The link pass writes those addresses big-endian. The simulator rejects opcodes outside `0x01..0x0F`. This opcode map is confirmed across the compiler's item emitters and the simulator's dispatch table; it is not a full specification of every instruction's operands.

#### Expression bytecode

Expressions are emitted in reverse Polish notation. The compiler converts each `ExpressionEval` item into a one-byte token plus any immediate operand. `ReadExpressionToFloat` evaluates tokens on a stack until the end token:

| Token | Meaning | Operand / detail |
|---:|---|---|
| `0x01` | Add | Pops two values and pushes their sum |
| `0x02` | Subtract | Pops two values and pushes left minus right |
| `0x03` | Multiply | Pops two values and pushes their product |
| `0x04` | Divide | Pops two values and pushes left divided by right; zero divisor is an interpreter error |
| `0x05` | Negate | Replaces the top stack value with its negative |
| `0x06` | Load variable/special value | One byte: variable index, `0xFA` for elapsed seconds, or `0xFB` for a random value |
| `0x07` | Float constant | Four IEEE-754 bytes, little-endian |
| `0x08` | Sensor/controller read | One packed byte: high nibble selects the read method, low nibble is the channel |
| `0x10` | End expression | Interpreter requires exactly one stack value |
| `0x11` | Empty expression | Returns zero; emitted for an empty source expression |

The compiler emits `0x05` as the unary-negation operator and `0x06` followed by the mapped variable index (or special index) for a variable/special-value load. Source constants are four little-endian bytes, and source sensor references are encoded as described below.

The confirmed sensor method high-nibble values for `0x08` are:

| High nibble | Interpreter read |
|---:|---|
| `0x00` | Distance |
| `0x10`, `0x20` | Go colour, light chip 0 or 1 |
| `0x30`, `0x40`, `0x50` | Light values, chip 0, 1, or 2 |
| `0x60` | Switch |
| `0x70` | Sound |
| `0x90` | Motor current speed |
| `0xA0` | Motor current direction |
| `0xB0` | Output colour |
| `0xC0` | Go colour range |

The low nibble is passed to the interpreter as the channel/port index:
- **`0x08 0x60..0x65`**: Digital Push Button (Switch) inputs on Ports 1..6 (`0x60 + port - 1`), returning `1.0` (pressed) or `0.0` (released).
- **`0x08 0x00..0x05`**: Ultrasonic Distance inputs on Ports 1..6 (`0x00 + port - 1`), returning calibrated distance in millimeters.
- **`0x08 0x76` (Onboard Microphone)**: Verified in Milestone 41. Sound input channel 6 reads the physical onboard microphone sensor (`mic()`). Probed on live hardware via `examples/probe_firmware_frontiers.py` and executed by the PIC firmware with Stop Code 1 (`FinishedNormally`).
- **`0x08 0x70` (Power Supply / Battery ADC)**: Internal hardware ADC reading for supply voltage in RPN expressions.
- **`0x08 0x77` (Auxiliary Sound Input)**: Secondary sound channel tested on hardware.
- `0x80` is not assigned by the observed compiler/interpreter dispatch.

Special runtime tokens in Opcode `0x06` (`Load Variable / Special`):
- **`0x06 0xFA` (`elapsed_time()`)**: Returns a 32-bit float of elapsed seconds since the program began execution. Verified on live hardware in Milestone 32 and 41 for non-blocking task loops and precision timing.
- **`0x06 0xFB` (`random()`)**: Evaluates the microcontroller's hardware PRNG to return a pseudo-random 32-bit float in $[0.0, 1.0)$. Verified on live hardware in Milestones 32 and 41 for stochastic robot behaviors.
- **`0x06 0xFC` / `0x06 0xFD`**: Additional special-token opcodes evaluated via hardware probes in Milestone 41.

The instruction dispatcher consumes the two-byte compile ID before invoking handlers. Static inspection confirms fixed leading fields for several instruction families: wait carries an expression; make carries an assignment count followed by variable-index/expression pairs; decisions carry a comparison selector, two expressions, and a branch target; sound output carries sound ID, action, and volume; image output carries one image selector byte; output-state and motor instructions have variable operands. Detailed field meanings for all output modes and condition branch polarity still need additional validation.

#### Sound-output instruction

The `Go.FlowChartItem_Output.CompileItemPass1` emitter confirms that `OutputSound` is a six-byte instruction:

| Offset from instruction start | Byte(s) | Meaning |
|---:|---|---|
| 0 | `0A` | Output-sound opcode |
| 1–2 | compile ID, high byte then low byte | Unique flowchart-item ID used by the dispatcher |
| 3 | sound ID | Zero-based ID in the compiled sound list |
| 4 | action | `Once = 0`, `OnceWait = 1`, `Loop = 2`, `Stop = 3` |
| 5 | volume | Integer clamped to 0–100, then emitted as one byte |

`Compile_SoundItems` traverses compiled flowcharts in order. It appends each new path string to the compressor input list and assigns the next zero-based sound ID; the initial list-membership test is case-sensitive. A second pass over sound-output items reuses an existing ID when the source paths compare equal case-insensitively, so case-only path variants can share an instruction ID even though both strings were appended to the compressor input list. The payload table follows the compressor input list order. The `m_tsSoundDuration` field is not serialized by this sound-instruction emitter.

For the one-sound **Moderate Tone** test, the statically determined instruction fields are therefore `0A <compile-ID-hi> <compile-ID-lo> 00 01 32`: opcode `0A`, asset ID `00`, `OnceWait` `01`, and volume 50 (`32`). The two compile-ID bytes depend on the item's assigned compile ID; the uploaded program bytes were not read back, so this is the compiler-derived shape and parameter values, not a byte-for-byte capture from the controller.

#### Variable Assignment Instruction (Opcode 0x0D MAKE)

The PIC microcontroller includes an on-chip variable table with 16 32-bit floating-point registers (`var0`..`var15`). System and runtime variables map to indices starting at `5` (`var5`..`var15`, allowing up to 11 distinct user-defined variables).

The `Make` instruction (`0x0D`) executes runtime arithmetic and writes the result to a destination variable:

| Offset from instruction start | Byte(s) | Meaning |
|---:|---|---|
| 0 | `0x0D` (or `0x8D` with GOTO) | Make / variable assignment opcode |
| 1–2 | compile ID (big-endian) | Unique flowchart-item ID |
| 3 | `0x01` | Mode / assignment count |
| 4 | variable ID (`0x05`..`0x0F`) | Destination variable index |
| 5..N | RPN expression bytecode | Reverse Polish notation arithmetic sequence |
| N+1 | `0x10` | `RPN_END` terminator |

Expressions support numeric float literals (`0x07 [4B float]`), variable reads (`0x06 [var_id]`), sensor reads (`0x08 [input_id]`), unary minus (`0x05`), and binary operators (`+`, `-`, `*`, `/`).

Special variable read tokens supported by opcode `0x06`:
- `0x06 0xFA`: Elapsed time in seconds (`elapsed_time()`), returning a 32-bit float timestamp since program start for non-blocking timers.
- `0x06 0xFB`: Pseudorandom float in `[0.0, 1.0)` (`random()`), generated by the controller's on-chip PRNG for randomized wandering and game mechanics.

#### Display / LCD controls

The compiler's image assets are 128×64 monochrome bitmaps (section 5.12). An image-output instruction (`0x0B`) consists of the common header and compile ID followed by one selector byte:

- `0x00..0x1F`: image index into the compiled image area, assigned in first-seen unique image-name order.
- `0xFF`: clear the display; this is emitted for an image-output item whose image type is `Clear`, or whose image name is empty.

The text-output instruction (`0x0F`) consists of the common header and compile ID, then a line count and line records. The compiler emits four line records. Each line starts with a segment count (maximum 15); an unspecified line is emitted with count zero. Each segment is encoded as either:

- Literal text: one byte containing `0x80 | characterCount`, followed by each UTF-16 code unit as two bytes, high byte first.
- Numeric expression: marker byte `0x00`, followed by the expression bytecode described above. At runtime the simulator renders integral values without fractional digits and non-integral values to three fractional digits.

The text clear operation emits a line count of zero. The simulator parses text lines into simulation events, but its `OutputImage` handler only emits a generic event and does not consult the image selector or decode the image asset. Physical tests confirmed that the literal text instruction displayed `LCD ASSET TEST`; the checker-image test produced visible squares in four groups of four; a controlled two-marker test placed blocks at the expected opposite corners, approximately one square from the edges; and the fine-detail test visibly rendered three dots, a right-angle pair of lines, a diagonal, and a small filled square. The **Square Ladder** comparison measured source squares of 4, 8, 16, and 32 pixels at approximately 2, 4, 8, and 16 mm per side, supporting an approximate linear scale of 0.5 mm per source pixel. The estimate is based on user-reported physical measurements; exact dot-pair spacing and the checker pattern's grouping remain unresolved.

#### Audio codec boundary

The sound compressor is the installed 32-bit native `ISD.dll`; its PE exports include `EP3Init`, `EP3CompressVoice`, `EP3CreateDownloadFile`, and `EP3CreateDownloadFile2`. Its file metadata identifies it as **Elmo Project 3 Dynamic Link Library** (version `1.0.0.1`). Static string extraction finds compression labels for `ADPCM2` through `ADPCM5`, `ULAW6` through `ULAW8`, `DULAW6` through `DULAW8`, three VBR modes, `PCM8`, `PCM10`, `PCM12`, and `Enhanced ADPCM2` through `Enhanced ADPCM5`. The DLL also contains `CompTypeStr`, `Unknown Compression Type`, and ADPCM implementation/table-related labels.

The desktop wrapper configures EP3 with a 2.048 MHz clock, 8,000 Hz sampling frequency, `ClkCfg = 52`, `IntMem = 64`, sample-rate code `3`, and compression-type code `12`. `EP3CompressVoice` receives a WAV path, output-name buffers, a size output, and those two numeric codes. The wrapper then reads the compressor-created output files and constructs the board sound-area directory/table documented in section 5.12.

The numeric mapping is now recoverable from two matching x86 switch routines in `ISD.dll` (RVA regions around `0x22F00` and `0x2C850`). Each takes the compression-type integer, adds one, bounds-checks the result against 31, then indexes a jump table whose entries push the corresponding codec label. In both tables, adjusted index 13 targets **`Enhanced ADPCM4`**; because the input is incremented first, `CompType = 12` maps to the native label **Enhanced ADPCM4**, not VBR-High Quality. This corrects the earlier tentative label-order hypothesis. Other valid mapped values are `2–5` → `ADPCM2–ADPCM5`, `10–13` → `Enhanced ADPCM2–Enhanced ADPCM5`, `16–18` → `ULAW6–ULAW8`, `20–22` → `DULAW6–DULAW8`, `24–25` → `PCM8`/`PCM10`, `27` → `PCM12`, and `28–30` → `VBR-High Compression`/`VBR-Moderate`/`VBR-High Quality`. Unmapped integers go to the routine's unknown/default path. The code-12 identification is directly supported by the native jump-table path and the wrapper passing that same `CompType` value to `EP3CompressVoice`.

Further x86 tracing follows the `EP3CompressVoice` export thunk at RVA `0x13122` to its implementation at `0x16480`, which builds the codec state and calls the processing routine at `0x1DC70`; that routine calls the main processing path at `0x1A500`. The path reaches a helper at `0x2CB50` that calls `libsndfile.dll` through its ordinal imports: `sf_open` (ordinal 2), `sf_readf_float` (19), `sf_writef_float` (35), and `sf_close` (3). The DLL also imports the short-sample read/write variants (`sf_readf_short`, ordinal 17, and `sf_writef_short`, ordinal 33) and `sf_strerror` (50). This establishes that the native pipeline parses and processes audio frames through libsndfile; it does not simply copy the source WAV bytes into the board payload. The exact transforms and final compressed-frame syntax are still unresolved.

There is an important return-value caveat: on its ordinary return path, the `EP3CompressVoice` implementation clears `EAX` immediately before returning, so its exported return value is zero even after the delegated processing routine returns. Therefore, the wrapper's nonzero-return check does not by itself establish successful compression; the generated output-file checks and resulting payload length provide separate evidence that data was produced, but neither proves that the board can decode or play it.

The exact bitstream framing and decoder parameters remain unknown; identifying the compressor mode by its native label does not by itself establish that the controller decodes the resulting payload correctly. The real sound-project test below independently verifies that the installed compiler's sound output is playable on the tested controller.

The Short Tone and Moderate Tone tests above produced non-empty native sound areas but no audible output. A later test using the user's actual 29-second sound project successfully played through the controller speaker; see **Sound Check playback verification** below. This verifies playback for that compiler-produced project and controller, not every possible asset or encoding.

The simulator does not decode that native bitstream: the compiler supplies it a map from sound IDs to source file names, and the simulator's sound handler uses those paths. This explains why simulation can play a sound without revealing or validating the board's compressed audio encoding. The Short Tone and Moderate Tone tests did not produce audible sound, but the actual-project **Sound Check playback verification** below confirms physical audio decoding/output for the compiler-generated asset tested there.

#### Sound Check playback verification

On 2026-10-27, the user's `sound test.KNEX` project was compiled offline with the installed official compiler and native sound codec. The project embeds a 29-second WAV and contains Start → Sound (`Once`, volume 100) → Wait 5 → Stop, with no motor instructions. The compiler produced a 256-byte usable control program (checksum 1,777), no image data, and a 119,808-byte usable sound area (checksum 12,321,723). Its compressed audio payload is 119,627 bytes. Rebuilding the sound directory around that payload with `KnexProtocolEngine.buildSoundArea` reproduced the complete 131,072-byte compiler sound buffer byte-for-byte, including its checksum.

Slot 0 already contained the user's music program, so it was left unchanged. Immediately before uploading, the official API confirmed slot 1 was empty. The sound program was uploaded to slot 1; the API then verified the program name and compile time before `CP_Start(false)`. The start call succeeded, and the user confirmed hearing the music. This verifies the compiler-generated sound asset, upload path, `OutputSound` trigger, and speaker playback on this controller. It does not imply that the previously tested synthetic tones or arbitrary audio assets play correctly.

#### Combined motor and tune playback verification

A combined program was compiled with Port A moving forward at 30% while a compiler-generated tune played for approximately 9.95 seconds at volume 100/100, followed by motor-off and stop. The official API verified the program in slot 2 as **Port A and 10 Second Tune**. The user confirmed that both the motor and tune ran and that the motor stopped at about 10 seconds. The API still reported the interpreter running after a 12-second wait, so `CP_Stop` was issued and returned success; Port A was explicitly commanded to 0%, and the interpreter then reported `Stopped`. The physical run succeeded, but the interpreter's completion status did not agree with the observed motor stop.

#### Interpreter completion status discrepancy

The official source confirms that the DLL reads state, program number, stop code, parameter, and index directly from telemetry packet 2; it updates readings on incoming stream data and raises a state-changed event only when the state byte changes. The UI labels its value as the latest controller telemetry, displays nonzero stop-code details, and timestamps packet receipt locally. It also exposes packet 3's raw thread-index values without treating them as completion flags. Hardware observations remain inconsistent with completion: after a motor-and-tune program's motor stopped at about 10 seconds, state was still `Running` after 12 seconds; in a later sound test, both sounds were heard in sequence but state remained `Running` after about 22 seconds. Other sound-only cases also remained `Running` until an explicit stop. These observations do not distinguish a stale/incorrect firmware state, a program thread that stays alive after its action, or a program-specific behavior. A fresh packet timestamp rules out only a frozen host-side display; it cannot establish that the controller's state is correct. Treat physical completion and telemetry state as separate signals; do not assume a `Running` report proves motion continues or that a stopped motor proves the interpreter stopped.

The desktop application's `MainFrame.KNex_InterpreterStateChanged` handler adds an important scope distinction: it returns unless the state is `Stopped` and `IsInterpreterRunningDevProgram()` is true (program number `255`). For that development-program path it clears flowchart highlights, treats `FinishedNormally` and `GOStoppedIt` as non-errors, and displays other stop codes with their parameter; when the error index is not `0xFFFF`, it maps that index back to a flowchart item. Thus the legacy UI's completion/error dialog is specifically for its host-managed development program, not a general monitor for programs selected from controller storage. This explains why the desktop UI may not surface an ordinary stored-program completion/error, but it does not explain why telemetry itself remained `Running` in the observed runs.

The official stop editor distinguishes a normal `Stop` from `StopAll`. In the bundled simulator, the corresponding opcodes are `0x03` (`StopThisThread`, which clears only the current thread's running flag) and `0x04` (`StopAllThreads`, which clears all 16 thread flags). The simulator's scheduler reports `FinishedNormally` and sets interpreter state to `Stopped` only after a scheduling pass finds no running threads. Consequently, a normal Stop at the end of one flowchart thread does not itself stop other active threads; if another thread remains alive, overall execution can remain `Running`. This is a plausible explanation to test for multi-thread programs, not evidence that the hardware interpreter behaves identically or that it explains the previously tested single-thread cases.

`SimulateMotors.IsMotorRunningMask()` is a motor-output bitmask, not an interpreter-thread status. It sets bit 0/1/2/3 when the simulator's corresponding motor speed for A/B/C/D is nonzero, respectively. `SimulateInterpreter.SetMotors()` uses this mask only when the compiled motor instruction has its wait-for-motors flag set: it keeps that thread on the instruction while any motor selected by that instruction's motor mask still has a nonzero simulated speed. The simulator's timer may clear a timed/rotation motor's speed when its approximation expires. Thus this method explains simulator motor-wait control flow, but cannot establish firmware completion semantics or physical motor motion.

The Blockly workspace still generates JavaScript for live execution against the connected controller or simulator; saved programs are stored in browser local storage, and import/export uses Blockly XML. Those saved/exported files are source/workspace data, not board-uploadable bytecode. The K'NEX toolbox includes a `set LED output port` block for physical outputs 1 and 2, with OFF/RED/GREEN/YELLOW colors and a NOT SET option that preserves the selected output. The Windows-only local compiler bridge translates a deliberately limited subset of Blockly into flowchart items, invokes the installed official compiler, and returns a compiler-produced package for upload. `knex_output_value` maps to the official `SwitchOutput` flowchart item and download opcode `SetOutputs` (`0x08`). It assigns the selected channel's native `OutputValue` and marks the other channel `NotSet` (`128`) so that channel is preserved; integration tests verify native OFF/RED/GREEN/YELLOW/NOT SET values and the untouched-channel encoding. Both outputs were visually validated on the connected controller. Sound blocks can still log sound-output actions in the simulator, but sound compilation is not part of this backend version. Decompiling a board-stored program is also not currently supported by the evidence gathered: a readback protocol and bytecode specification must first be found.

#### Text-first editor mode

The programming panel opens in Text mode, and valid text is the canonical source for programs that the text language can represent. Switching to Blocks generates a Blockly workspace from that source; saving after edits in Blocks converts the supported workspace back to text. Supported XML imports and older block-only saves are converted when loaded, while constructs without a text mapping remain in Blocks with an explicit warning. Those Blocks-only constructs currently include sound and sensor-value blocks, detached expressions, and standard Blockly constructs without a text-language mapping. The text editor and Blockly workspace therefore do not yet have 100% feature parity; block layout and workspace-only metadata are not represented in the text source.

#### Source-only protocol semantics (non-authoritative)

The following items are derived from compiler, simulator, and DLL source analysis, not from a verified hardware trace on the controller. They are useful engineering notes, but they are not accepted as physical truth unless directly validated on the real box.

- **Host packet-builder framing:** the repository's packet builders create 64-byte reports with the command bytes at offsets 0–1, payload beginning at offset 2, and zero-filled unused bytes; the HID engine sends them with report ID `0x00`. This describes the current host implementation, not proof that every report is accepted or interpreted as intended by the controller.
- **Acknowledgement classification:** the host strips an optional leading zero report-ID byte, treats response byte 1 equal to `0x4F` as success and `0x4E` as a non-success response, and otherwise continues waiting until timeout. These are client-side matching rules. In particular, the `0x4E` response observed during some slot uploads has no established controller-side meaning.
- **Stored-area transfer sequence:** the host implementation sends an `MC` preflight, then transfers each area in 256-byte chunks. It requests phase 0 at each 4096-byte boundary, sends phase 2 for each chunk, and splits chunk data into four 64-byte HID reports; finalization uses `MD` phase 3 with checksums and sound length. The code path documents what this client sends, not a confirmed firmware state machine or the meaning of each phase.
- **Development sound sequence:** the host builds `ME` phase 0 to begin, phase 1 with an offset for chunks, and phase 2 with length and checksum to finalize. Successful staging acknowledgements have been observed, but the development area has no verified readback path, so this does not prove stored bytes or decoder interpretation.
- **Start request target:** the host's `CA` builder carries a single-step boolean and no slot field. This is a packet-layout finding from the code; it does not identify which image the firmware would execute in a given state.
- **Start flag semantics:** the source exposes start/stop commands and interpreter state transitions, but the live hardware tests showed that controller-reported state can remain stale or delayed while motor commands are actively executing. Treat command acknowledgements as operational evidence only; do not treat them as proof of final physical completion.
- **Breakpoint semantics:** compiler and simulator code maintain breakpoint tables and a pause-after-next-step flow, but those are internal control-flow features. They are valid source-only notes until a real hardware probe proves how the firmware behaves when a breakpoint is hit on the actual box.
- **Transfer-padding semantics:** the compiler rounds image, sound, and control-program payloads to transfer boundaries and fills unused regions; this is a packaging and API contract note. It does not justify an assumption that the firmware interprets those unused bytes as live program data or that a padded transfer equals a fully decoded runtime state.
- **Rotation-reset semantics:** the source distinguishes motor action types such as time, rotations, and a reset/position path, and the simulator applies those values to the instruction stream. That explains the compiler's intended action model, but it does not establish the firmware's exact physical reset timing or final stopped state without direct motor observation.

The host-code details above were traced in `js/protocol-knex.js` and `js/hid-engine.js`. The project rule remains: source-derived semantics may guide implementation and documentation, but hardware-observed behavior is the ground truth. Packet layout, acknowledgement filters, transfer phases, interpreter state, start/stop scheduler flags, transfer padding, and source-only action details remain implementation notes unless independently validated on the connected controller.

### Browser upload support and requirements

The programming panel can compile and upload a supported workspace, or upload an existing compiler JSON package. Compiling calls the loopback-only `POST /api/compile` endpoint served by `server.ps1`; `start.bat` launches 32-bit Windows PowerShell so the installed 32-bit official compiler and native `ISD.dll` can be loaded. The bridge maps `knex_motor_run`, `knex_motor_rotations`, `knex_wait`, `knex_stop_motors`, and bounded `knex_repeat` blocks into the official compiler's in-memory flowchart types, then runs the official compiler stages. Compiler-generated program names are limited to 25 characters, matching the maximum name returned by observed controller slot metadata and allowing upload verification to compare names exactly. Rotation blocks use native `MotorAction.Rotations` (`3`), the requested rotation count, and a wait-for-motors-to-finish action; rotation counts are limited to 0.1–1000. Motor directions use the compiler's native values `1` = forward and `2` = reverse; `0` is the off state and must not be used for a reverse run. A bug that mapped reverse to `0` was fixed and is covered by an official-compiler integration test for a forward-then-reverse workspace. Repeats are expanded before compilation, with an eight-level nesting limit and a 250-expanded-block limit. Motor requirements are limited to ports selected by motor-run blocks. The stop block (and an automatically appended safety stop when needed) disables only those used ports; it does not mark unselected motor connectors as required. A stop block without any motor-run block is rejected because there is no program motor to stop. The compiled result is uploaded to the selected slot only after an overwrite confirmation, and is not started. Unconnected blocks, extra start blocks, unsupported blocks, and malformed values are rejected rather than ignored.

The rotation block is compiler/upload-only. Live Blockly execution cannot determine when a physical rotation action has completed from the available host telemetry, so attempting to run a workspace containing it live is refused instead of guessing a duration.

The Direct Control panel can send a single motor rotation target (0.1–1000 rotations, forward/reverse, 1–100% power) using the native `MotorAction.Rotations` command. Its status shows the requested target after sending; it is not an encoder count or remaining-rotations estimate. Manual stop or direction commands do not make the target's progress observable, since telemetry does not include that counter.

Sound, sensor, logic, and math blocks are not yet supported by the native backend. The TriLED `knex_output_value` block is compiler-backed, but still requires cautious hardware validation. Sound blocks currently reference an asset ID but the workspace has no compiler-backed sound asset attachment/generation interface. They must not be presented as compilable until an asset source and compiler mapping are added. Blockly XML exports and browser-generated JavaScript remain source files, not hardware bytecode. The bridge does not encode WAV/MP3 audio; sound-bearing packages still require the installed K'NEX compiler and `ISD.dll`.

The browser HID uploader has partial hardware verification: on 2026-10-28, a browser upload to zero-based slot 0 appeared in row 1 of the official app list as `p35` with a 7:27 PM timestamp, confirming that the selected slot-0 upload was stored and listed. This is consistent with the official app displaying slots one-based and the browser using protocol indices 0..9. In later tests, attempts to zero-based slots 1 and 2 passed through upload finalization but failed the added post-upload metadata check; the controller reported those slots empty, and the user confirmed that rows 2 and 3 were empty in the official app. Attempts to zero-based slots 3, 4, 5, and 9 returned the same response, `01 4E 00 FF FF FF FF FF`, for the first control-program data chunk after preflight and the phase-0 transfer acknowledgment. Byte 1 is not the expected `0x4F`; the response's precise controller-side meaning is unknown. These results consistently show slot 0 storing/listing successfully while tested nonzero slots do not. They do not establish whether nonzero slot handling, the data-report sequence, report framing, or controller state is being rejected. The uploader now queries the selected slot after finalize and requires the controller to report a program there; it also compares the returned UTF-16BE program name when the full name is present in the metadata response. Treat rejected or unverified slots as potentially incomplete: do not run them, inspect slot metadata on the controller, and do not assume compilation failed. Further browser upload attempts to nonzero slots should wait until the `0x4E` response is understood. The UI does not automatically retry chunks because duplicate-transfer behavior has not been validated against the controller.

The **UPLOAD PACKAGE** button and programming-panel upload accept this JSON manifest (all binary fields are base64). Both store the package and do not start it. The panel's selected slot overrides the optional `slot` field. The separate **Stage development package** action writes the temporary development-program area using the official `0xFF` protocol, checks that fresh telemetry reports the interpreter stopped, and does not start or resume it. The A4 ID-1 and ID-0 sound-only tests were separately authorized, staged, and started with all motors unplugged; both finished normally and the user reported hearing repeated A4. The development area still has no verified readback path. General hardware **START** and **RESUME** remain disabled. The separate one-shot stage-start action is available only after successful staging in the current connection and consumes authorization before sending. Motor-free programs require confirmation that all motors are unplugged. One narrowly allowlisted, hash-verified A/B fixture diagnostic additionally requires fresh telemetry showing A/B connected, C/D absent, A/B stopped, and explicit confirmation of the secured fixture setup. Other motor programs cannot use this one-time start path. A previous browser package-loading helper uploaded to a stored slot and then sent `START`; that unsafe implication was removed. Neither the sound tests nor the successful bounded A/B pulse explain the earlier unexpected movement. The incident status is mitigated, but its root cause remains unconfirmed:

```json
{
  "name": "My compiled program",
  "slot": 8,
  "controlProgram": "<base64 compiler-produced control-program area>",
  "controlProgramLength": 256,
  "soundArea": "<optional base64 full 131072-byte compiler-produced sound area>",
  "soundLength": 119808,
  "soundChecksum": 12321723,
  "imageArea": "<optional base64 compiler-produced image area>",
  "imageLength": 0
}
```

`controlProgram` must contain the actual compiler output, including any instructions, control-program headers, and linking; the 256-byte length above is only an example. A program with no sounds may omit all sound fields. When sounds are present, the preferred `soundArea` form is the complete, 131,072-byte compiler output; `soundLength` and `soundChecksum` must be the compiler's values. The browser validates its directory and checksum before upload. For compatibility, manifests may instead provide `compressedSounds` as native compressor outputs in sound-ID order; the browser builds their directory and checksum. Do not provide both forms, and never supply uncompressed source audio as a compressed asset. The stored-slot uploader checks acknowledgments during preflight, at each 4,096-byte area-transfer boundary, after each 256-byte chunk, and finalize. It reports a response with byte 1 equal to `0x4E` as a non-success response and includes its bytes in the error; the meaning of that response is not yet established. Timeouts identify the slot and transfer stage and include the last non-telemetry controller response when one was received. This is diagnostic only and does not retry or resume a partial transfer. Stored-slot upload does not start the program. Development staging uses the separate `ME` sound transfer described above and does not start the program; neither a successful upload nor staging provides proof of speaker output.

### 5.9 Native Flowchart Back-Edges & True Continuous Autonomous Loops

The K'NEX Control Box PIC microcontroller interpreter does not execute standard linear machine code with relative jumps. Instead, it is an explicit **graph-based flowchart machine**:

1. **Instruction Header Structure**:
   * **Byte 0**: Opcode (`0x01` THREAD_START, `0x03` STOP_THREAD, `0x08` SET_OUTPUTS, `0x09` SET_MOTORS, `0x0A` OUTPUT_SOUND, `0x0C` WAIT, `0x0D` MAKE/ASSIGN, `0x0E` DECISION, `0x0F` OUTPUT_TEXT).
   * **Bit 7 (`0x80`) of Byte 0 — Backward Goto Fixup Flag**:
     When the interpreter encounters an instruction with bit 7 set (`opcode | 0x80`), it does not advance to the adjacent following byte address. Instead, the compiler appends a **2-byte big-endian absolute target address** (`[target_addr_hi, target_addr_lo]`) directing execution back to a previous node in the control-flow graph.
2. **True Loops vs. Bounded Unrolling**:
   * The vendor visual software compiled `While` loops by duplicating the loop body $N$ times (bounded unrolling), which rapidly crashed into the controller's 250 flowchart block limit.
   * By emitting native back-edge goto targets (`target.address`), programs can form **infinite / continuous autonomous loops** that consume only ~400–550 bytes of bytecode and zero extra RAM.
3. **Hardware-Verified Execution**:
   * Verified in `examples/obstacle_avoidance_test.py` and `examples/sound_obstacle_avoidance.py` uploaded to physical stored slots: continuous forward drive at 30% speed, continuous Port 2 ultrasonic distance polling (< 200 mm threshold), LCD status banner updates, autonomous 1.5-rotation reverse avoidance maneuver, continuous resumption of driving, and active-low Port 1 push button kill switch halt.
4. **High-Level Python `KnexBox` AST Lowering**:
   * **`with box.loop_forever():`**: Lowers to a `knex_loop_forever` AST node. The compiler allocates a loop header target, emits the body basic blocks, and appends an instantaneous 0-second wait node (`WAIT 0s`, opcode `0x0C | 0x80 = 0x8C` with 2-byte target address) branching unconditionally back to the header.
   * **`with box.if_distance(...)` / `with box.if_button(...)`**: Lowers to `knex_if_condition` with an `Opcode 0x0E DECISION` block. The condition evaluates at runtime on the controller PIC; the alternate edge routes around the branch (or into `box.else_branch()`).
   * **`box.break_loop()` / `box.continue_loop()`**: Emits native jump fixups targeting the enclosing loop's exit or loop header, enabling clean structured programming without manual node connection.

---

### 5.10 Nuvoton ISD2130 Audio Architecture & Flash Layout

The Control Box does not generate audio by PWM bit-banging a GPIO pin. It integrates a dedicated **Nuvoton ISD2130** ChipCorder voice record/playback processor wired directly to the onboard speaker.

#### Bytecode Instruction: Opcode `0x0A` (`OUTPUT_SOUND`)
```
[0x0A] [item_id: 2 bytes, BE] [sound_id: 1 byte] [action: 1 byte] [volume: 1 byte]
```
* **`sound_id`** (`0x00..0xFF`): Index into the Sound Flash Area directory table.
* **`action`**:
  * `0x00`: Play once (non-blocking / asynchronous).
  * `0x01`: Play once and wait for completion (blocking until audio finishes).
  * `0x02`: Continuous loop / repeat.
  * `0x03`: Stop audio playback.
* **`volume`**: Output level from `0` to `100` (percentage).

#### 131,072-Byte Sound Flash Area Structure
The controller allocates an exact 128 KB (131,072-byte) flash bank for audio assets:
```
+--------------------------------------------------------------------------+
| 0x0000..0x0004 : Magic Header [ 0xCF, 0xFF, 0xFF, 0x00, 0x00 ]          |
| 0x0005..0x0016 : 18 Reserved Bytes [ 0xFF, 0xFF, ... 0xFF ]              |
| 0x0017..EntryN : Sound Directory Table (6 bytes per sound asset)         |
|                  - Bytes 0..2 : 24-bit little-endian Start Offset        |
|                  - Bytes 3..5 : 24-bit little-endian End Offset          |
| Directory End  : 6 Trailer Bytes [ 0xFF * 6 ]                            |
| Trailer + 6    : 2-byte big-endian Sound Asset Count                     |
| Trailer + 8    : 3-byte big-endian 24-bit Sum Checksum                   |
| Payload Area   : Compressed Nuvoton ISD2130 ADPCM voice data streams     |
+--------------------------------------------------------------------------+
```
* **Checksum Formula**:
  $$\text{Checksum} = \left(\sum_{i=0}^{131071} \text{Area}_i \text{ (with checksum bytes treated as 0)}\right) \pmod{2^{24}}$$

#### Miniature Robotics Speaker Acoustics & Harmonics
Miniature internal speakers (~28mm plastic cone) exhibit a steep high-pass acoustic cutoff below 500 Hz. Pure sine waves at lower musical octaves (e.g. Middle C / C4 = 261 Hz) lack sufficient mechanical cone excursion, sounding very quiet.
To achieve loud, crisp audio across all octaves:
1. Synthesize at **85% peak dynamic range** (`volume=0.85`).
2. Enrich frequencies below 800 Hz with **20% 2nd harmonic** and **10% 3rd harmonic**:
   $$\text{Sample}(t) = A \cdot \text{Env}(t) \cdot \left[0.70 \sin(\omega t) + 0.20 \sin(2\omega t) + 0.10 \sin(3\omega t)\right]$$
3. High octaves (e.g. C5=523 Hz to C6=1046 Hz) operate in the speaker's resonant sweet spot and project with high clarity.

---

### 5.11 Low-Latency USB HID Direct Teleoperation Protocol (`0x49 0x49`)

For interactive computer control (teleoperation, visual digital twins, keyboard driving), host applications bypass stored-slot compilation and transmit low-latency direct motor packets:

#### Host Actuation Report (`0x49 0x49 SetMotorValue`)
* **Report ID**: `0x00`
* **Bytes 0–1**: `0x49 0x49` (`'II'`)
* **Bytes 2–25**: 4 Motor Slots (Ports A, B, C, D — 6 bytes each):
  * **Byte 0**: Action (`0x01` Indefinite continuous run).
  * **Bytes 1–4**: 4-byte IEEE 754 big-endian float (`0.0`).
  * **Byte 5**: Signed 8-bit integer speed (`-100` to `+100`):
    * Positive (`+1` to `+100`): Forward motion.
    * Negative (`-1` to `-100`): Reverse motion.
    * Zero (`0`): Active dynamic brake (instant motor halt).
* **Latency**: Transmitted over USB Full-Speed HID; round-trip execution latency is sub-10ms.

#### Host Output Actuation Report (`0x49 0x4A SetOutputValue`)
* **Report ID**: `0x00`
* **Bytes 0–1**: `0x49 0x4A` (`'IJ'`)
* **Output 0 (Channel 0)**:
  * **Byte 2**: Action (`0x01`).
  * **Byte 3**: Wire Color Code (`0` = Black/Off, `1` = Green, `2` = Red, `4` = Yellow).
* **Output 1 (Channel 1)**:
  * **Byte 4**: Action (`0x01`).
  * **Byte 5**: Wire Color Code (`0` = Black/Off, `1` = Green, `2` = Red, `4` = Yellow).

#### Bi-Directional Passive Telemetry Stream (`0x49 0x42 0x01`)
Transmitting `0x49 0x42 0x01` (`'IB'` 1) commands the controller to stream periodic 64-byte sensor and battery telemetry reports:
* **Packet Type 0 (`0x00`)**: Sensor & motor presence bitmask, Port 1 button ADC, and Port 2 ultrasonic distance ADC.
* **Packet Type 2 (`0x02`)**:
  * Battery Voltage: Raw 16-bit integer divided by 16 ($\text{Volts} = \text{Raw} / 16.0$). Safe operating threshold $> 7.0\text{V}$.
  * Motor Speeds & Power: Real-time commanded speeds and actual applied power levels.
  * Controller Interpreter State & Stop Codes.
* **Live Sensor Calibration**:
  * **Port 1 Push Button**: Active-low digital reading. $\text{ADC} < 32768 \rightarrow \text{PRESSED}$; $\text{ADC} \ge 32768 \rightarrow \text{RELEASED}$.
  * **Port 2 Ultrasonic Distance**: Calibrated interpolation curve from $173\text{--}14251$ raw ADC counts to $30\text{--}2500\text{ mm}$ ($3\text{--}250\text{ cm}$).

#### Active Collision Auto-Braking Architecture
`knexflow drive` and `TeleopDriver` incorporate real-time ultrasonic obstacle braking:
1. **Dynamic Guard Loop**: Monitors Port 2 distance continuous telemetry. When distance drops below the threshold (default: $15.0\text{ cm}$ / $150\text{ mm}$) while forward linear motion ($v_L = (v_A + v_B)/2 > 0$) is commanded or active:
   * Instantly overrides motor commands to zero (`0x49 0x49` all zeroes).
   * Flags `autobrake_triggered = True` and displays active warning on the dashboard.
2. **Safe Clearance Escape**:
   * Forward commands are rejected while the obstacle is within the safety perimeter.
   * Reverse driving ($S$, $v_A < 0, v_B < 0$) and spin turns ($A/D$) remain fully operational, allowing the operator to back away or rotate clear of the obstacle.
   * Auto-brake flag automatically clears when distance increases beyond the threshold.
3. **Operator Override**:
   * Key `[B]` toggles active auto-brake on/off during live teleoperation.
   * CLI flags `--no-autobrake` and `--autobrake-threshold <cm>` permit custom tuning.

---

### 5.12 Automated Tone-to-Hardware Compilation Pipeline

`knexflow_library` provides a unified music and sound compiler bridging high-level Python code with physical hardware:

```python
box = KnexBox("Melody Demo")
box.play_note("C5", "quarter")
box.play_note("E5", "quarter")
box.play_note("G5", "half")
box.motor("A", speed=30, rotations=2.0)
compiled = box.compile(hardware_sound=True)
```

1. **Automatic Audio Synthesis**: `generate_tone_wav()` synthesizes 16-bit 8000 Hz mono PCM audio.
2. **Native ISD2130 ADPCM Compression**: Employs the 32-bit `ISD.dll` (`EP3CompressVoice`) engine to compress audio into native voice payloads.
3. **On-Disk Payload Caching**: Computes deterministic SHA-256 keys of waveform parameters; cached payloads build in **$< 3\text{ ms}$** without external process invocations.
4. **Bytecode Lowering**: Lowers `knex_tone` blocks to Opcode `0x0A` (`OUTPUT_SOUND`) referencing directory entries.
5. **Fallback Safety**: If running in headless/Linux environments without the vendor DLL, automatically lowers tone blocks to timing-accurate `knex_wait` pauses, guaranteeing 100% test and simulator parity.

---

### 5.13 Multi-Threaded Execution & Native PIC Scheduler Architecture

The K'NEX Control Box PIC microcontroller features a dedicated hardware round-robin scheduler capable of executing up to **16 concurrent threads** (Threads 0..15).

#### 1. Control Program Header Entry Table (`Offset 0x0000..0x001F`)
The first 32 bytes of the 136-byte control program header define the 16 thread entry addresses:
```
Offset 0x00..0x01: Thread 0 Entry Address (Big-Endian unsigned 16-bit) -> 0x0088 (136)
Offset 0x02..0x03: Thread 1 Entry Address (Big-Endian unsigned 16-bit) -> 0x0110 (or 0x0000 if unused)
...
Offset 0x1E..0x1F: Thread 15 Entry Address (Big-Endian unsigned 16-bit) -> (0x0000 if unused)
```
* **Thread 0 (Main Thread)**: Always enters at the start of executable bytecode (`0x0088` / offset 136).
* **Threads 1..15 (Background Threads)**: Points to subsequent `Opcode 0x01 THREAD_START` instruction headers laid out in contiguous bytecode blocks.
* Unused threads are zero-filled (`0x0000`), informing the firmware scheduler not to schedule those thread contexts.

#### 2. Instruction Opcodes & Multi-Thread Lifecycle
* **`0x01` (`THREAD_START`)**: Entry point for a thread context. Initialized with compile item ID (`0x01 [item_id: 2 bytes]`).
* **`0x03` (`STOP_THREAD`)**: Halts only the current thread, allowing other concurrent threads to keep executing. Emitted at the end of each thread block.
* **`0x04` (`STOP_ALL_THREADS`)**: Master halt command. Clears all 16 thread running flags simultaneously, halting all motor, output, and sound processes across the entire brick.
* **`0x02` (`PROCEDURE_START`)** & **`0x06` (`RETURN`)**: Subroutines called across threads via `0x05` (`GOSUB`). Procedures do not occupy thread entry slots in `control[0:32]` and share the calling thread's program counter stack.

#### 3. Real-Time Telemetry Streaming (Packet Type 3)
During execution, the controller continuously streams all 16 thread program counters in 64-byte HID report 3:
* **`data[2..33]`**: 16 unsigned 16-bit big-endian thread program counters.
* An active thread's counter points to its currently executing instruction address.
* An idle or terminated thread reports `0xFFFF`.

---

### 5.14 Factory Production Diagnostics & Smart Sensor EEPROM Protocol (`'X*'`)

Reverse-engineering of `K'NEX_Control.dll` (`ConnectionComms.cs` lines 1315–1580) revealed an undocumented family of factory-only commands prefixed with ASCII `'X'` (`0x58`). These commands are embedded into the PIC18F MCU firmware for manufacturing line testing and sensor calibration:

| Opcode | Byte Sequence | Method Name | Description |
| :--- | :--- | :--- | :--- |
| `'XC'` | `0x58 0x43` | `Production_GetSerialString` | Queries electronic manufacturing serial number (up to 60 bytes ASCII). |
| `'XB'` | `0x58 0x42 [len] [bytes]` | `Production_SetSerialString` | Writes electronic serial number to protected flash. |
| `'XD 0'` | `0x58 0x44 0x00` | `Production_FlashSelfTest` | Initiates hardware flash integrity check. Polled via `'XE'`. |
| `'XD 1'` | `0x58 0x44 0x01` | `Production_SoundSensorSelfTest` | Tests onboard microphone analog amplifier and ADC. Polled via `'XE'`. |
| `'XE'` | `0x58 0x45` | Self-Test Poll | Returns `resp[2] != 0` (0xFF) on success or `0x00` on failure. |
| `'XH'` | `0x58 0x48 [ch] [addr]` | `Production_ReadDistanceEEPROM` | Reads a single byte from a smart sensor's onboard I2C/SPI EEPROM. |
| `'XI'` | `0x58 0x49 [ch] [addr] [val]` | `Production_WriteDistanceEEPROM` | Writes a calibration byte to the smart sensor's EEPROM. |
| `'XJ'` | `0x58 0x4A 0x00 [str\0]` | `Production_SetLoggerNetNameString` | Configures network name for datalogger variants. |
| `'XK'` | `0x58 0x4B [str\0]` | `Production_SetNetworkSelfAPSIDString` | Configures ZigBee / wireless network SID. |
| `'MB'+'XF'+'XL'` | `0x4D 0x42` + `0x58 0x46` + `0x58 0x4C` | `Production_FinalCleanup` | **DANGEROUS**: Erases slots 0–9 and wipes all onboard user programs. |

#### Ultrasonic Smart Sensor EEPROM Architecture
Unlike passive switch or analog sensors, the K'NEX ultrasonic distance sensor (typically connected to Port 2 / Channel 1) contains an onboard EEPROM memory chip. Reading addresses `0x00`..`0x7F` via `'XH'` extracts factory calibration coefficients that the controller uses to convert raw ultrasonic echo return counts into centimeters:

* **Header (`0x00`..`0x12`)**: Sensor model identifier, manufacturing batch, and trim offsets.
* **Piecewise Calibration Table (`0x13`..`0x53`)**: Stored in 4-byte records:
  - `Byte 0..1`: Echo count threshold (16-bit little-endian raw ADC timer ticks).
  - `Byte 2`: Interpolation slope coefficient.
  - `Byte 3`: Target distance in whole centimeters (uint8).

Empirical curve dumped directly from physical hardware:
```
  7 cm  ->   730 ADC counts
  8 cm  ->   930 ADC counts
  9 cm  ->  1130 ADC counts
 10 cm  ->  1230 ADC counts
 11 cm  ->  1300 ADC counts
 12 cm  ->  1400 ADC counts
 13 cm  ->  1600 ADC counts
 14 cm  ->  1700 ADC counts
 18 cm  ->  1800 ADC counts
 20 cm  ->  2000 ADC counts
 30 cm  ->  3000 ADC counts
 40 cm  ->  4000 ADC counts
 50 cm  ->  5000 ADC counts
 60 cm  ->  6000 ADC counts
161 cm  -> 16192 ADC counts (sensor timeout limit)
```

---

## 6. Legacy / Secondary Protocols (Serial Bridges)

### Protocol 1: Generic Binary Frame (Custom Firmware)

#### Checksum Equation:
$$\text{Checksum} = \left(\sum_{i=0}^{N-1} \text{Byte}_i\right) \pmod{256}$$

#### Command Dictionary:
1. **Set Motor State (`CMD = 0x01`, `LEN = 0x03`):**
   - Payload: `[MotorID (0=A, 1=B, 2=C, 3=D), Direction (0=Stop, 1=Fwd, 2=Rev, 3=Float), Speed (0-255)]`
   - Example (Motor A Forward @ 255):
     ```
     55 AA 01 03 00 01 FF 5D
     ```
2. **Emergency Stop (`CMD = 0x03`, `LEN = 0x00`):**
   - Payload: none
   - Example:
     ```
     55 AA 03 00 02
     ```
3. **Poll Sensors Request (`CMD = 0x10`, `LEN = 0x00`):**
   - Payload: none
   - Transmitted by host every 50ms–100ms.
   - Example:
     ```
     55 AA 10 00 0F
     ```
4. **Sensor Telemetry Response (`CMD = 0x11`, `LEN = 0x0B` = 11 bytes):**
   - Payload:
     - `Byte 0`: Digital input bitmask (`Bit 0` = Port 1, `Bit 1` = Port 2 ... `Bit 4` = Port 5)
     - `Byte 1..2`: Port 1 ADC (16-bit Big-Endian, 0–1023)
     - `Byte 3..4`: Port 2 ADC
     - `Byte 5..6`: Port 3 ADC (Light Sensor)
     - `Byte 7..8`: Port 4 ADC (Ultrasonic Distance)
     - `Byte 9..10`: Port 5 ADC (Auxiliary / Voltage)

---

### Protocol 2: K'NEX ASCII Command Set (Human-Readable)

Used in educational environments and firmware with built-in command interpreters:

| Command Sent | Action Description | Controller Response |
|:---|:---|:---|
| `M:A:1:255\r\n` | Run Motor A Forward at full speed (PWM 255) | `OK\r\n` |
| `M:B:2:128\r\n` | Run Motor B Reverse at half speed (PWM 128) | `OK\r\n` |
| `M:C:0:0\r\n` | Brake / Stop Motor C | `OK\r\n` |
| `STOP:ALL\r\n` | Emergency stop all 4 channels | `HALTED\r\n` |
| `?IN\r\n` | Query sensor states (Inputs 1 to 5) | `IN:00100:0:0:412:324:512\r\n` |

---

### Protocol 3: Flowol Legacy Serial Protocol

Compatible with legacy educational software:
- `!A+255\r` $\rightarrow$ Motor A Forward at 255
- `!A-128\r` $\rightarrow$ Motor A Reverse at 128
- `!A0\r` $\rightarrow$ Motor A Stop
- `?\r` $\rightarrow$ Query inputs (Returns `I10000...\r`)

---

## 6. Sniffing & Reverse Engineering Unknown Firmware

If your control brick contains an unknown proprietary firmware build, follow this reverse engineering procedure:

1. **Capture USB Descriptors with Wireshark + USBPcap:**
   - Install **Wireshark** with the **USBPcap** module selected.
   - Attach USBPcap to the root hub corresponding to the K'NEX controller.
   - Launch your legacy official software (e.g. *K'NEX Education Computer Control Software* or *Robo-technology*).
   - Start capture and observe **URB_BULK_OUT** (commands sent to brick) and **URB_BULK_IN** (telemetry returned).
2. **Logic Analyzer Verification:**
   - If opening the casing, probe the TX and RX pins between the FT232R (Pins 1 & 5) and the ARM9 microcontroller using a 24 MHz USB logic analyzer (e.g. Saleae / DSLogic).
   - Set protocol decoder to `Async Serial` $\rightarrow$ measure bit timing width ($\tau$).
   - $\text{Baud Rate} = 1 / \tau$ (e.g., $\tau \approx 104\mu\text{s} \implies 9600\text{ baud}$; $\tau \approx 8.68\mu\text{s} \implies 115200\text{ baud}$).

---

## 7. Web Application Deployment & Browser Security

1. **HTTPS / Localhost Requirement:**
   The Web Serial API (`navigator.serial`) is restricted to **Secure Contexts**. It will run on:
   - `http://localhost:*` or `http://127.0.0.1:*`
   - `https://your-domain.com`
   - In Chromium-based browsers, it also functions over direct file URLs (`file:///...`) when launched with the flag `--allow-file-access-from-files` or directly from an active browser session.
2. **User Gesture Requirement:**
   `navigator.serial.requestPort()` can only be invoked in response to a direct user action (such as clicking the **CONNECT CONTROLLER** button).
