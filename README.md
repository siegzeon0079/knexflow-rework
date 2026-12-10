# K'NEX Flow

<p align="left">
  <a href="https://pypi.org/project/knexflow/"><img src="https://img.shields.io/pypi/v/knexflow.svg" alt="PyPI version"></a>
  <a href="https://github.com/siegzeon0079/knexflow-rework/releases"><img src="https://img.shields.io/github/v/release/siegzeon0079/knexflow-rework" alt="GitHub Release"></a>
  <a href="https://pypi.org/project/knexflow/"><img src="https://img.shields.io/pypi/pyversions/knexflow.svg" alt="Python versions"></a>
  <a href="https://github.com/siegzeon0079/knexflow-rework/actions/workflows/ci.yml"><img src="https://github.com/siegzeon0079/knexflow-rework/actions/workflows/ci.yml/badge.svg" alt="CI Status"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/Studio-GPL--3.0-blue.svg" alt="Studio License: GPL-3.0"></a>
  <a href="python/LICENSE"><img src="https://img.shields.io/badge/SDK-Apache--2.0-blue.svg" alt="SDK License: Apache 2.0"></a>
</p>

A modern programming suite, reverse-engineered bytecode compiler, and Python SDK for legacy **K'NEX Education Robotics Control Boxes** over native USB HID.

> **Try it live in your browser (zero install, works without hardware):**
> - **Web Studio IDE + 2D Virtual Arena + 128×64 LCD Studio:** https://siegzeon0079.github.io/knexflow-rework/
> - **3D CAD Viewer & Kinematics Simulator:** https://siegzeon0079.github.io/knexflow-rework/cad-viewer/
> - **ESP32-S3 Edge Vision Workbench:** https://siegzeon0079.github.io/knexflow-rework/esp32-edge/

Originally created by a robotics teacher to rescue neglected classroom robotics kits from storage closets, K'NEX Flow makes legacy hardware accessible to 4th–6th grade general students and robotics teams alike through a zero-install WebHID browser studio (Chromebook-ready), gentle beginner-friendly text language (**KinexBasic**), visual Blockly blocks, and a professional Python SDK.

```
       +-----------------------------------------------------------+
       |   [ W ] Forward     [ S ] Reverse     [ A/D ] Spin        |
       |   [ 1-9 ] Speed     [ SPACE ] Brake   [ Q ] Safe Exit     |
       +-----------------------------------------------------------+
       |   Battery: 7.69V    Button 1: RELEASED   Dist 2: 18.4 cm  |
       +-----------------------------------------------------------+
```

<p align="center">
  <img src="docs/assets/knexflow_lion_mascot.gif" alt="K'NEX Flow Official Feline Mascot: The Lion" width="580">
  <br>
  <sub><strong>K'NEX Flow Official Feline Mascot: The Lion 🦁</strong> — 128×64 Graphic LCD Matrix with dynamic mane animation and synthetic acoustic roar</sub>
</p>

---

## Features

* **100% Cross-Language Parity (KinexBasic, Visual Blockly, Python SDK & SFC)**:
  Every program round-trips seamlessly across all 4 environments:
  * **KinexBasic (`.kbas`)**: Beginner-friendly text language with natural syntax, IDE-grade floating caret autocomplete + Quick Reference hints, **11 built-in 1-click runnable examples** (6 Kit Component Tutorials + 5 Full Projects), normalized binary button comparisons, and BASIC-style terminators or Python-style indentation. Features math primitives (`abs`, `min`, `max`, `clamp`, `%`, `sqrt`, `pow`, `log2`, `sin`, `cos`), parameterized procedures (`def proc(a, b)` / `call proc(10, 20)`), procedure early return (`return`), `wait until <cond> timeout <sec>`, in-code drivetrain configuration, line follower macros, thread synchronization (`wait for thread <name>`), bounded dynamic arrays (`arr[i]`), TriLED status beacon (`beacon <status|color>`), autonomous audio telemetry cues (`cue <name>`), and 3-formant robotic voice prompts (`say <prompt>`).
  * **Visual Blocks (Blockly)**: 59 custom blocks and code generators across 9 categories covering motors, drivetrains, sensors, ISD2130 sound (`knex_audio_cue`, `knex_voice_say`), TriLED status beacons (`knex_beacon`), bounded dynamic arrays (`knex_array_decl`, `knex_array_set`, `knex_array_get`, `knex_array_set_dyn`, `knex_array_get_dyn`), thread joins (`knex_thread_join`), timeout waits (`knex_wait_until`), and multi-way branching (`knex_switch_case`), with bidirectional decompilation (including standard Blockly `controls_if`, loops, logic, math, and variables) and pure offline JavaScript bytecode compilation (`js/bytecode-compiler.js`).
  * **Python SDK (`KnexBox`)**: Fluent builder API with `box.motor()`, `box.drive_distance()`, `box.turn_degrees()`, `box.play_note()`, `box.cue()`, `box.say()`, `box.beacon()`, `box.procedure()`, `box.thread()`, `box.wait_for_thread()`, `box.array_decl()`, `box.switch()`, `box.loop_forever()`, and tethered hardware RPC execution (`box.run_tethered()`), plus a VEX-style classroom device abstraction (`knexflow_library.devices`: `Brain`, `Drivetrain`, `Motor`, `Bumper`, `DistanceSensor`, `TouchLED`).
  * **IEC 61131-3 Sequential Function Charts (SFC)**: Interactive visual state machine preview and token stepper (`KnexSfcStepper`) with pinned companion view (`#sfcPinBtn`), rendering concurrent threads, loop cycles with feedback paths, and 3-way decision trees.
* **USB HID Tethered Hardware RPC Execution Mode (`box.run_tethered()`)**:
  Execute complex robotics algorithms (unbounded dynamic arrays, float trigonometry/inverse kinematics, computer vision, deep call stacks) on the host PC while streaming 50 Hz control packets (`0x49 0x49 SetMotorValue`, `0x49 0x4A SetOutputValue`) and reading 50 Hz sensor telemetry over USB HID. Enables an unconstrained robotics runtime far beyond standalone microcontroller limits.
* **Smart Compiler Lowering for Standalone Hardware**:
  Bridges advanced programming language constructs into standalone PIC16F1527 microcontroller bytecode without new firmware opcodes:
  * **Math Functions & Tail-Call Optimization**: `abs`, `min`, `max`, `clamp`, and modulo `%` lowered to constant folding, decision trees, or bounded decrement loops; 4-step unrolled Heron RPN `sqrt(x)`; binary multiplication and decision trees for integer `pow(b, e)`; 4-stage binary range reduction + Padé rational approximant for `log2(x)`; discrete LUT lowering for `sin`/`cos`; and self-tail-call optimization (TCO).
  * **Dynamic Array Indexing ($N \le 8$)**: `arr[i] = val` and `val = arr[i]` lowered to native nested `switch/case` decision ladders directly on the brick.
  * **Thread Join**: Thread synchronization lowered to synthetic completion variables and bounded polling loops.
  * **Parameterized Procedures**: Argument passing lowered to static variable register allocation with pre-call assignment instructions.
  * **Line Following**: Autonomous line tracking lowered to optical reflectance channel sampling and native decision comparison ladders.
* **Official Feline Mascot: The Lion 🦁**:
  Designed to bring identity and pride to STEM robotics classrooms, K'NEX Flow features an official lion mascot portrait and 16-frame animation with synthetic acoustic roar:
  * **Interactive Terminal Preview**: Run `knexflow mascot` to render the 128×64 LCD dot-matrix portrait in ASCII art.
  * **1-Click Hardware Upload**: Sequence the roaring lion animation and synthesized audio roar onto the Control Box with `knexflow mascot --roar --animated --upload-slot 0`.
  * **Python SDK Integration**: Call `box.show_mascot(animated=True, sound=True)` or `brain.show_mascot()`.
* **Drivetrain Navigation & Retro Audio Synthesizer**:
  Command differential drive robots naturally (`drive forward 20 cm at 40`, `turn right 90 deg`) and compose retro 8-bit sound effects (`play synth lion_roar`, `play note C4 for 0.5`, `tone 440 Hz for 1`) compiled to physical ISD2130 sound memory.
* **Sensors as General Value Expressions**:
  Assign sensor telemetry directly to variables (`set d = distance(1)`, `set b = button(2)`) and interpolate live sensor values in LCD strings (`display line 1 "Dist: {distance(1)}"`).
* **ROS 2 & micro-ROS Educational Bridge (`knexflow ros`)**:
  Connect educational robots to standard ROS 2 (Humble, Iron, Jazzy) and Foxglove Studio or RViz2. Operates in dual mode: pure-Python standalone mode (zero external ROS dependencies required) and native `rclpy` mode. Features differential drive forward & inverse kinematics, 2nd-order midpoint dead-reckoning odometry, a 250ms communication safety watchdog, and an active ultrasonic collision auto-brake (< 15 cm). See [ROS2_EDUCATIONAL_BRIDGE.md](docs/ROS2_EDUCATIONAL_BRIDGE.md).
* **ESP32-S3 Wireless Bridge & On-Chip Web Studio (`knexflow esp32`)**:
  Bridge the K'NEX Control Box (`VID: 0x2A3A, PID: 0x03E8`) over an **ESP32-S3-DevKitC-1 N16R8** acting as a USB Host (`EspUsbHost`) across four transports: CH343 UART Serial (`115200` baud), Wi-Fi TCP (`:3333`), RFC 6455 WebSocket (`:81`), and BLE GATT Nordic UART Service (`KNEXFlow-Bridge`). Includes **Standalone On-Chip Web Studio** (`WIFI_AP_STA` SoftAP `192.168.4.1` + gzipped `LittleFS` partition via `knexflow esp32 --build-fs` / `--flash-fs`), **On-Device Melody Synthesis & ISD2130 4-bit ADPCM Encoding Offload (`AUDIO_STAGE` in 8 MB Octal PSRAM)**, **PlatformIO Toolchain (`knexflow esp32 --build-fw` / `--flash-fw`)**, 1-click Web Bluetooth / Android native BLE (`KnexBleManager.kt`) / WebSocket / Web Serial pairing, in-Studio Wi-Fi STA provisioning (`SET ESP32 WI-FI`), differential Slot 255 sound caching with pipelined `TXN` BLE framing + live upload progress bars (`0%–100%`), and Python SDK transports (`Esp32SerialTransport`, `Esp32TcpTransport`, `Esp32BleTransport`, `knexflow esp32 --ble-scan` / `--ble`). Hardware-verified on `COM5` for live Control Box probing, Dev Slot 255 upload, LCD output, ISD2130 audio playback, and Web Bluetooth pairing. See [firmware/esp32_knex_bridge/README.md](firmware/esp32_knex_bridge/README.md).
* **Autonomous Waypoint Navigation & Closed-Loop Path Following (`knexflow_library.navigation`)**:
  Closed-loop planar trajectory tracking and 2D PID motion control with continuous shortest-arc heading wrapping in $[-\pi, \pi]$ to prevent $360^\circ$ spin-outs. Features two-phase steering (in-place alignment vs curved transit), target arrival tolerances, proportional velocity ramping, and ultrasonic obstacle safety holds. Lowers high-level Cartesian waypoints into discrete turn/drive bytecode for offline Control Box execution. See [AUTONOMOUS_NAVIGATION.md](docs/AUTONOMOUS_NAVIGATION.md).
* **K'NEX Studio 3D CAD Integration (`knexflow cad`)**:
  Bridge 3D mechanical chassis models designed in [Ed-GPT/knex-studio](https://github.com/Ed-GPT/knex-studio) directly into K'NEX Flow. Parse digital `.json` models, compute Bills of Materials (BOM) and weight, auto-extract physical drivetrain geometry (wheel diameter, wheelbase gauge, motor/sensor port assignments), and generate classroom CAD templates. See [KNEX_STUDIO_CAD_INTEGRATION.md](docs/KNEX_STUDIO_CAD_INTEGRATION.md).
* **Local Web Studio & Live Telemetry Dashboard (`knexflow studio`)**:
  Zero-dependency cross-platform embedded web server and real-time dashboard. Serves the full Blockly visual programming suite and text scripting IDE at `http://localhost:8080/` with live USB HID telemetry streaming, native `/api/compile`, and slot uploads.
* **Low-Latency Interactive Teleoperation & Active Collision Auto-Brake (`knexflow drive`)**:
  Drive your robot in real-time from the keyboard (`W/A/S/D/Space`) over native USB Full-Speed HID (`0x49 0x49 SetMotorValue` reports) with sub-10ms response latency, active ultrasonic collision auto-braking (`[B]` toggle, 15 cm default threshold), live sensor telemetry, TriLED controls, and battery monitoring.
* **Automated Tone & Music Compilation (`box.play_note()`, `box.tone()`)**:
  Compose melodies and beeps directly in Python. The compiler automatically synthesizes 16-bit 8000 Hz waveforms, compresses them to Nuvoton ISD2130 ADPCM voice payloads, caches them on disk (< 3 ms cached builds), and emits native Opcode `0x0A` (`OUTPUT_SOUND`) instructions for the physical Control Box speaker.
* **Native Flowchart Loop Engine**:
  Compiles true autonomous loops using native bytecode back-edge goto targets (`0x0E DECISION` with `0x80` backward links), bypassing bounded loop-unrolling caps for continuous obstacle avoidance and reactive sensor behaviors.
* **1-Click Remote Execution & Audio Playback on Physical Brick (Development Slot 255)**:
  Compile and immediately execute programs and sound effects/melodies directly through the physical Control Box's onboard ISD2130 speaker without touching the membrane keypad or manually selecting stored slots. Compiles notes, tones, and synth SFX at `8000 Hz` ISD2130 ADPCM parity across the Tauri desktop app, WebHID, and Studio proxy (with offline-bundled Blockly media), stages into volatile Development Slot 255 (`0xFF`), and dispatches opcode `'CA'` (`CP_Start`) over USB HID in 1 click via Web Studio (`RUN ON BRICK (WITH AUDIO)`), Python SDK (`box.run()`, `box.play_on_hardware()`), and CLI (`knexflow run`).
* **Center-Zero Bidirectional Motor Gauges & Live Acoustic Feedback (Web Studio Dock)**:
  Real-time visual telemetry gauges with 50% center notch, right-expanding forward fills (`FWD 40% ►`), left-expanding reverse fills (`◄ REV 40%` with cyan directional glow), distinct motor accent colors (A: orange, B: amber, C: blue, D: cyan), and virtual LCD acoustic notifications (`NOTE: <name>`).
* **Interactive 2D Virtual Robot Arena & Physics Digital Twin (Web Studio Dock)**:
  Simulate robot kinematics at 60 FPS directly in the browser with calibrated geometry matching physical K'NEX robotics (54mm wheels, 135mm track width, 220 mm/s linear velocity). Features 4-motor quad drive simulation (Ports A..D) with independent rotation accumulators, ultrasonic raycasting, edge-to-edge optical reflective ground sensing, push-button bumper contact physics, five classroom map presets (Open Field, Obstacle Slalom, Oval Track, Figure-8, Color Zones), pointer drag-and-drop repositioning for robot and obstacles, historical trajectory trail visualization, and bidirectional 50 Hz USB HID Packet 2 telemetry synchronization.
* **Non-blocking Live Browser Execution Engine**:
  First-class asynchronous execution of motor rotations, differential drivetrain waypoint navigation, LCD display text, and procedures directly in the browser with 60 FPS UI responsiveness and instant E-STOP cancellation.
* **Hardware Digital Twins & Telemetry Diagnostics**:
  Render real-time ASCII dashboards, standalone SVG vector graphics, or interactive HTML5 timeline players with Web Audio simulation. Analyze recorded controller sessions for motor stalls, voltage drops, and error stop codes.
* **Portable Project Bundler (`.knexproj`)**:
  Self-contained, CRC32-verified single-file archives (`js/project-bundler.js`, `KnexProject` in `python/knexflow_library/project.py`) bundling KinexBasic source, Blockly XML, up to 32 LCD frames, audio tracks, and 2D Virtual Arena state.
* **Visual 128×64 LCD Pixel Canvas & Sprite Studio (`js/image-editor.js`, `knexflow_library.image`)**:
  Interactive 32-frame pixel/animation studio featuring **Select & Move** marquee (copy/cut/paste across frames, Flip H/V, transparent/opaque toggle), **Floating Movable Shapes** (Line, Rect, Fill Rect, Circle), **PowerPoint/Word-style Floating Text Box** (5×7 ASCII font, `1×`–`3×` scale, Draw/Erase/Invert, live drag/nudge/Center), **lossless bit-exact PNG frame export & re-import** (auto-detecting LCD themes and dark/light sprite polarity), inline Copy Frame bar, native desktop file-save export dialogs, built-in stamps, and procedural named image banks (`robot_eyes`, `dashboard`, `radar`, `lion`).
* **Pure-Software ISD2130 ADPCM Codec, Audio Telemetry & Robotic Voice Cues (`isd2130.py`, `js/isd2130-encoder.js`, `audio_cues.py`, `js/audio-cues.js`)**:
  Clean-room software ADPCM encoder (zero dependency on 32-bit Windows `ISD.dll`), 17 RTTTL melodies, 12 retro synth presets, procedural telemetry cues (`cue`), and 3-formant voice prompts (`say`).
* **Workspace Perspectives (`F1`–`F4`), Resizable 2D Arena & Material Design 3 + WIS Theme**:
  `Simplified (F1)`, `Programming (F2)`, `Debugging (F3)`, and `Advanced (F4)` views (`js/workspace-views.js`), drag-to-resize 2D Arena split pane (`js/split-layout.js`), and Material Design 3 Dark/Light (`#themeModeBtn`) + WIS Royal Blue (`#294A99`) / Lion Gold (`#FFDC0E`) theme across Web Studio, 3D CAD Viewer, and Android Material 3 wrapper.

---

## Standalone Desktop Releases

Pre-built desktop binaries are published on the [GitHub Releases](https://github.com/siegzeon0079/knexflow-rework/releases) page:

- **Windows (Recommended):** Download `*-setup.exe` (NSIS installer) or `*.msi` and run it — both bundle the offline WebView2 runtime for air-gapped classroom PCs. *(Portable alternative: `knexflow-windows-x64-pyinstaller.exe`.)*
- **macOS:** Download `knexflow-macos-arm64-pyinstaller.zip` (attached when GitHub's arm64 runner is available, or build locally with `python tools/build_standalone.py --mode onefile`), unzip it, and **Right-Click -> Open** `K'NEX Flow` (if Gatekeeper blocks an unsigned binary, run `chmod +x "K'NEX Flow" && xattr -d com.apple.quarantine "K'NEX Flow"` in Terminal).
- **Linux:** Install the `*.deb` (`sudo apt install ./knexflow_*.deb`), run the `*.AppImage` (`chmod +x` first), or extract `knexflow-linux-x64-pyinstaller.tar.gz` and run `./knexflow-app`. For non-root USB HID access on Linux, install the udev rules in [tools/99-knexflow.rules](tools/99-knexflow.rules) (or run `knexflow setup-linux-permissions`).
- **Android (Sideload APK):** Download `knexflow-android*.apk` (and verify against `knexflow-android.apk.sha256`), enable *Install unknown apps*, and connect via USB OTG, BLE GATT, or Wi-Fi bridge.

---

## Quick Start (Python)

### 1. Installation

Requires Python 3.10+:

```powershell
pip install -e python/
```

*(Optional for USB HID access: `pip install pywinusb` or `pip install hidapi`)*

### 2. Launch Local Web Studio & Live Dashboard

Launch the cross-platform browser-based visual and text programming IDE:

```powershell
python -m knexflow_library studio
```

*(Or simply double-click `start.bat` on Windows)*. The studio automatically opens `http://localhost:8080/` with live USB HID telemetry, pure-Python compiler, and package management.

### 3. Interactive Keyboard Driving

Plug in your K'NEX Control Box via USB and run:

```powershell
python -m knexflow_library drive
```

* **Controls**: `W` (Forward), `S` (Reverse), `A` (Spin Left), `D` (Spin Right), `SPACE` (Active Brake), `+`/`-` or `1`-`9` (Speed), `Q` / `ESC` (Safe Exit).
* **Live Telemetry**: Continuously displays battery voltage, Port 1 push button state, and Port 2 ultrasonic distance in mm and cm.

### 4. Writing and Uploading a Program

```python
import knexflow_library as library

# Create a robot program
box = library.KnexBox("Musical Robot")

# Display LCD status banner
box.display_text(1, "ROBOT ACTIVE")
box.display_text(2, "PLAYING ARPEGGIO")

# Play a musical melody on physical Control Box speaker
box.play_note("C5", "quarter")
box.play_note("E5", "quarter")
box.play_note("G5", "quarter")
box.play_note("C6", "half")

# Synchronized encoder-controlled motor rotations
box.motor("A", speed=30, direction="forward", rotations=2.0)
box.motor("B", speed=30, direction="forward", rotations=2.0)

# High fanfare beep
box.beep(1175.0, 0.25)
box.display_text(1, "RUN COMPLETE")
box.stop()

# Compile with automatic hardware tone synthesis & flash packaging
compiled = box.compile(hardware_sound=True)

# Option A: Upload to controller stored slot 1 (stored in EEPROM, run manually from keypad)
library.upload_program(slot=1, program=compiled)

# Option B: 1-Click remote execution with audio directly on the Control Box speaker (no keypad buttons needed!):
box.run()  # or box.play_on_hardware()
```

From the command line, you can execute any script or Blockly XML directly on the physical brick with full ISD2130 audio playback:

```powershell
python -m knexflow_library run my_melody.knex
```
### 5. Autonomous Continuous Loops & Reactive Sensor Branching

Write continuous autonomous routines with clean Python `with` blocks that compile directly to native PIC bytecode back-edges without bounded unrolling:

```python
import knexflow_library as library

box = library.KnexBox("Continuous Roamer")

with box.loop_forever():
    box.motor("A", speed=35, direction="forward")
    box.motor("B", speed=35, direction="forward")
    box.display_text(1, "ROAMING...")

    # Reactive obstacle detection: if distance <= 200 mm (20 cm)
    with box.if_distance(port=2, op="<=", threshold_mm=200):
        box.play_note("A5", "eighth")
        box.display_text(1, "OBSTACLE DETECTED!")
        box.motor("A", speed=30, direction="reverse", rotations=1.5)
        box.motor("B", speed=30, direction="reverse", rotations=1.5)
        box.motor("A", speed=30, direction="forward", rotations=1.0)  # Pivot turn

    # Push button safety kill switch
    with box.if_button(port=1, pressed=True):
        box.display_text(1, "HALTED")
        box.break_loop()

box.stop()
compiled = box.compile(hardware_sound=True)
library.upload_program(slot=2, program=compiled)
```

### 6. Multi-Threaded Parallel Execution (`box.thread()`)

Leverage the PIC microcontroller's native 16-thread round-robin scheduler (Opcode `0x01 THREAD_START`) to execute asynchronous background tasks (such as visual beacons or audio sonars) in parallel with main driving routines:

```python
import knexflow_library as library

box = library.KnexBox("Patrol Robot")

# Thread 0: Autonomous driving & reactive collision avoidance
with box.loop_forever():
    box.motor("A", speed=35, direction="forward")
    box.motor("B", speed=35, direction="forward")
    with box.if_distance(port=2, op="<=", threshold_mm=200):
        box.motor("A", speed=30, direction="reverse", rotations=1.0)
        box.motor("B", speed=30, direction="reverse", rotations=1.0)
    with box.if_button(port=1, pressed=True):
        box.stop_all_threads()  # Halts all concurrent threads immediately (0x04)

# Thread 1: Concurrent flashing beacon (Output 0)
with box.thread("beacon"):
    with box.loop_forever():
        box.output(0, "red")
        box.wait(0.25)
        box.output(0, "green")
        box.wait(0.25)

# Thread 2: Concurrent acoustic sonar pings
with box.thread("sonar"):
    with box.loop_forever():
        box.wait(2.5)
        box.beep(880.0, 0.1)

compiled = box.compile(hardware_sound=True)
library.upload_program(slot=1, program=compiled)
```

### 7. Runtime Variables & Sensor Math (Opcode 0x0D MAKE)

The PIC microcontroller includes 16 internal 32-bit float variable registers (`var0`..`var15`, user variables `var5`..`var15`) and an on-chip RPN arithmetic engine. You can maintain counters, implement multi-state machines, and perform runtime math directly on sensor inputs:

```python
box = library.KnexBox("State Machine")

# Variable assignments (Opcode 0x0D MAKE)
box.set_var("laps", 0)
box.set_var("state", 1)

with box.loop_forever():
    # Read ultrasonic distance directly into a variable in mm
    box.set_var("clearance", "distance(2) - 50")

    # Reactive branching on runtime variables
    with box.if_var("clearance", "<=", 150):
        box.inc_var("laps", 1)     # Increment variable
        box.set_var("state", 2)

    with box.if_var("laps", ">=", 5):
        box.stop_all()
        box.break_loop()
```

### 8. Non-Blocking Timers & Random Wander (`elapsed_time()` & `random()`)

The controller includes hardware special tokens in its RPN engine for runtime time tracking (`0x06 0xFA`) and pseudorandom number generation (`0x06 0xFB`):

```python
# Periodic non-blocking timer without pausing motors
box.reset_timer("ping_timer")
with box.loop_forever():
    box.motor("A", speed=30, direction="forward")
    box.motor("B", speed=30, direction="forward")
    with box.if_timer("ping_timer", ">=", 3.0):  # Every 3 seconds
        box.beep(880, 0.1)
        box.reset_timer("ping_timer")

# Randomized wandering on obstacle detection
with box.if_distance(port=2, op="<=", threshold_mm=200):
    box.motor("A", speed=-30, rotations=1)
    box.motor("B", speed=-30, rotations=1)
    with box.if_random(prob=0.5):  # 50% chance pivot left, 50% pivot right
        box.motor("A", speed=30, rotations=0.8)
    with box.else_branch():
        box.motor("B", speed=30, rotations=0.8)
```

---

## CLI Subcommands

The `knexflow` CLI tool provides convenient modular utilities:

```powershell
# 1-Click remote execution & ISD2130 audio playback on the Control Box speaker (Dev Slot 255)
knexflow run my_melody.knex [--name "My Song"] [--single-step]

# Launch local Web Studio and live dashboard
knexflow studio [--port 8080] [--no-browser]

# Launch standalone native desktop window wrapper (--view simplified|programming|debugging|advanced)
knexflow app [--view programming] [--port 8080]

# Format and semantically lint KinexBasic (.kbas) scripts
knexflow lint path\to\program.kbas [--format] [--write] [--json]

# Run static hardware resource profiler (registers, threads, flash, audio, image memory)
knexflow profile path\to\program.kbas

# ESP32-S3 USB-Host bridge discovery, probing, and PlatformIO firmware / LittleFS build & flash
knexflow esp32 --scan
knexflow esp32 --ble-scan
knexflow esp32 --port COM5 --probe
knexflow esp32 --build-fw
knexflow esp32 --flash-fw --flash-fs --port COM5

# Install Linux/Raspberry Pi udev rules for non-root USB HID access (VID 0x2A3A, PID 0x03E8)
knexflow setup-linux-permissions

# Procedural 8-bit sound effects synthesizer and retro sound bank generator
knexflow synth --preset coin --play
knexflow synth --bank -o retro_sfx.knexsound --flash 1

# Compile text script (.knex) or Blockly XML (.xml) to .knexpackage
knexflow compile robot.knex -o robot.knexpackage --disasm --upload 1

# ROS 2 educational bridge & simulated odometry (publishes /odom, /tf, /range, /diagnostics)
knexflow ros [--sim] [--rate 20] [--json]
knexflow ros --export-rviz classroom.rviz --export-foxglove layout.json

# K'NEX Studio 3D CAD model inspection, BOM calculation, and template synthesis
knexflow cad inspect robot_model.json
knexflow cad template --type rover -o classroom_rover.json
knexflow cad to-ros robot_model.json

# Interactive keyboard teleoperation with active collision auto-brake
knexflow drive [--speed 40] [--no-autobrake] [--autobrake-threshold 15.0]

# Passive hardware probe (battery voltage, motor & sensor detection)
knexflow probe

# Real-time live sensor streaming (push buttons, ultrasonic mm/cm)
knexflow monitor [--duration 10]

# Disassemble a .knexpackage or compiled program to assembly mnemonics
knexflow disasm my_program.knexpackage

# Inspect or extract audio payloads from a .knexsound bundle
knexflow sounds my_sounds.knexsound -x extracted/

# Generate an HTML5 digital twin or ASCII terminal dashboard
knexflow visualize program.json --show

# Analyze recorded telemetry JSON logs for hardware anomalies
knexflow diagnostics session.json --format markdown
```

---

## Hardware Architecture & Protocols

For full technical specifications, packet layouts, and reverse-engineered firmware documentation, see:
* **[PYTHON_SDK_REFERENCE.md](docs/PYTHON_SDK_REFERENCE.md)**: Complete single-file Python SDK and AI-agent reference covering `KnexBox`, `devices`, compiler, transports, and robotics submodules.
* **[KNEXFLOW_TECHNICAL_SPECIFICATION.md](docs/KNEXFLOW_TECHNICAL_SPECIFICATION.md)**: Authoritative hardware, bytecode, audio, and protocol technical specification.
* **[OS_USB_PERMISSIONS.md](docs/OS_USB_PERMISSIONS.md)**: Cross-platform USB HID setup and `udev` permissions guide for Linux, macOS, and Windows.
* **[REVERSE_ENGINEERING_GUIDE.md](docs/REVERSE_ENGINEERING_GUIDE.md)**: Deep dive into USB HID framing, opcode dictionaries, ISD2130 sound flash format, and flowchart bytecode back-edges.
* **[ROS2_EDUCATIONAL_BRIDGE.md](docs/ROS2_EDUCATIONAL_BRIDGE.md)**: Guide for setting up ROS 2, Foxglove Studio, and RViz2 in classrooms and maker spaces.
* **[KNEX_STUDIO_CAD_INTEGRATION.md](docs/KNEX_STUDIO_CAD_INTEGRATION.md)**: Guide for importing 3D K'NEX Studio CAD models, Bill of Materials calculation, and kinematics extraction.
* **[AUTONOMOUS_NAVIGATION.md](docs/AUTONOMOUS_NAVIGATION.md)**: Guide for 2D PID motion control, continuous heading wrapping, and autonomous waypoint pursuit.
* **[cad-viewer/README.md](cad-viewer/README.md)**: Standalone 3D WebGL CAD Viewer, Set 79100/79484 Digital Twins, BOM engine, and KinexBasic kinematics simulator.
* **[esp32-edge/README.md](esp32-edge/README.md)**: ESP32-S3 Edge Vision (MJPEG `:82/stream`, Chase/Turret tracking) and offline voice recognition workbench.

---

## Testing

Comprehensive unit and cross-language integration test suites:

```powershell
# Unified cross-language test runner (Python + Node.js)
python tools/test_all.py

# Or run individual test suites:
# Run 504 Python unit, CLI, CAD, disassembler, ROS bridge, navigation, tethered RPC, and IR tests
python -m unittest discover -s tests\python -v

# Run 506 Node.js protocol, compiler, virtual arena, and DSL conformance tests
node --test tests/*.test.js

# Run isolated side-project test suites (3D CAD Viewer: 19 tests; ESP32-S3 Edge: 78 tests)
node --test cad-viewer/tests/*.test.js
node --test esp32-edge/tests/*.test.js
```

Total: **1,010 / 1,010 tests passing (100% pass rate)** across the main suite, plus **19 / 19** in `cad-viewer/` and **78 / 78** in `esp32-edge/` (**1,107 tests total**).

---

## Safety Constraints

1. **Hardware START/RESUME**: Stored programs in slots 0–9 are launched via the physical keypad on the Control Box brick. Interactive development, audio playback, and diagnostic tests can be executed remotely via volatile Development Slot 255 without touching stored slots 0–9.
2. **Predictable Motion**: Motor routines include safe preflight validation, 150ms flash commit delays, and automatic compiler-generated stop blocks.
3. **Brownout Prevention**: Live battery monitoring warns if battery voltage drops below 7.0V.

---

## Acknowledgments & Third-Party Credits

* **3D CAD Viewer & K'NEX Part Models (`cad-viewer/`)**: The 3D K'NEX part geometry, snapping/constraint engine, gear/motor kinematics, driving arena, and built-in example models in `cad-viewer/vendor/knex-studio/` are the work of **[Ed-GPT](https://github.com/Ed-GPT)** from **[Ed-GPT/knex-studio](https://github.com/Ed-GPT/knex-studio)** ([live editor](https://ed-gpt.github.io/knex-studio/)).
* **Open-Source Libraries & Fonts**: Built with Google Blockly (Apache-2.0), Three.js (MIT), cannon-es (MIT), three-mesh-bvh (MIT), Lucide Icons (ISC), Tailwind CSS (MIT), and SIL OFL 1.1 fonts. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for full attributions, local modification notes, and license status details.

---

## License

K'NEX Flow uses a tiered open-source licensing model designed to keep the core educational environment open while empowering flexible robotics and classroom integration:

* **Web Studio IDE, Standalone Desktop App & Compiler Toolchain**: Licensed under the **GNU General Public License v3.0 (GPL-3.0)** ([LICENSE](LICENSE)). Any distribution, fork, or derivative work of the Web Studio frontend, standalone desktop app, offline server, or compiler tooling must remain free and open-source under GPL-3.0.
* **Python SDK & ROS 2 Bridge (`knexflow-library`)**: Licensed under the **Apache License, Version 2.0** ([python/LICENSE](python/LICENSE)). Students, teachers, robotics clubs, and research labs can freely import (`import knexflow_library`), subclass, and embed the Python client library and ROS 2 nodes into classroom curriculum, competition robots, or third-party frameworks without copyleft restrictions.
* **Third-Party & Upstream Vendored Components**: External and upstream components (including `cad-viewer/vendor/knex-studio/` by Ed-GPT, which currently carries no upstream open-source license file and remains All Rights Reserved by its author) retain their original authors' copyrights and terms and are excluded from K'NEX Flow's GPL-3.0 / Apache-2.0 grant. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

---

## Disclaimer

K'NEX® is a registered trademark of Basic Fun!, Inc. Other product and component names mentioned in this repository (such as Nuvoton ISD2130) are trademarks of their respective owners. K'NEX Flow is an independent, unofficial, clean-room open-source educational project and is not affiliated with, sponsored by, or endorsed by Basic Fun!, Inc. or K'NEX.
