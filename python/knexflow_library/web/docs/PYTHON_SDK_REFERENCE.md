# K'NEX Flow Python SDK & AI-Agent Reference

Single-file authoritative reference for the `knexflow` / `knexflow_library` Python SDK (v0.3.0, Python 3.10+, PEP 561 typed).

---

## 1. Package Overview, Installation & Safety Rules

### Imports & Extras
- Top-level alias `knexflow` re-exports all public symbols from `knexflow_library`:
  ```python
  from knexflow import KnexBox, compile_text, ProgramUploader
  # Equivalent to:
  from knexflow_library import KnexBox, compile_text, ProgramUploader
  ```
- **Zero-dependency core** (`pip install knexflow`): `KnexBox`, `devices`, KinexBasic parser/formatter/linter, 5-module bytecode compiler, Symbolic IR/assembler, pure-Python ISD2130 ADPCM audio & vocal-tract synthesis, 128×64 LCD bitmap/GIF tools, `.knexproj` bundler, and offline Web Studio HTTP server.
- **Optional extras:**
  - `pip install "knexflow[hid]"` — Direct USB HID (`pywinusb` on Windows, `hidapi` on Linux/macOS) for `VID: 0x2A3A`, `PID: 0x03E8`.
  - `pip install "knexflow[esp32]"` — ESP32-S3 USB-Host Serial, Wi-Fi TCP, and BLE GATT wireless bridge (`pyserial`, `bleak`).
  - `pip install "knexflow[desktop]"` — Native desktop Web Studio window (`pywebview`).

### Hardware Safety Rules (Mandatory)
1. **Stored Slots `0–9` (Non-Volatile):** `ProgramUploader.upload_to_slot(slot, program)` and `box.upload(slot=0)` write to Flash and verify metadata (`'MA'`), **never** sending `'CA'` (Start). Stored slots must be started manually on the Control Box keypad.
2. **Volatile Development Slot `255` (`DEV_SLOT`):** `upload_dev(program)` stages to volatile RAM Slot `255` (with differential `'ME'` or ESP32 `AUDIO_STAGE` audio caching). Remote execution requires explicit `ControllerDebugger(transport).start()` (or `box.run()` / `knexflow run`).
3. **Always close transports** in `try ... finally: transport.close()` so telemetry (`0x49 0x42 0x01`) is restored and USB/Serial/TCP/BLE handles are released.

---

## 2. `KnexBox` Fluent API (`knexflow_library.box`)

```python
from knexflow import KnexBox

box = KnexBox("Autonomous Rover")
box.display_clear()
box.display_text(0, "Rover Active")
box.cue("ready", volume=90)

with box.procedure("patrol_step", params=["speed"]):
    box.motor("A", speed="speed", direction="forward")
    box.motor("B", speed="speed", direction="forward")
    box.wait(0.5)
    box.stop_all()

box.assign("dist_mm", "distance(1)")
with box.if_sensor_distance(port=1, operator="<", threshold_mm=200):
    box.say("obstacle", volume=100)
    box.synth("alarm")
else_branch = None  # or use with box.if_else(...)

box.call("patrol_step", args=[75])
compiled = box.compile()
```

### Method Reference Table

| Category | Method | Key Parameters & Notes |
|---|---|---|
| **Motors & Drivetrain** | `motor(port, speed=100, direction="forward", duration=None, action=None)` | `port`: `"A"`–`"D"` (or `"AB"`/`"CD"`). `speed`: `0..100` or variable/expression string. |
| | `motor_pair(left_speed, right_speed, duration=None, left_port="A", right_port="B")` | Differential drive pair (`-100..100` signed speeds). |
| | `drivetrain_configure(wheel_diameter_mm=56.0, track_width_mm=120.0, left_port="A", right_port="B")` | Configures kinematics for `drive_distance` / `turn_degrees`. |
| | `drive_distance(cm, speed=70, direction="forward")` | Timed/encoder drive maneuver. |
| | `turn_degrees(degrees, speed=60)` | In-place turn (`>0` right, `<0` left). |
| | `stop(port="all")` / `stop_all()` | Stops specified motor port or all motors. |
| **Control Flow** | `wait(seconds)` / `wait_until(condition)` | Delay in seconds (float or expression) or sensor wait loop. |
| | `forever()` | Context manager for infinite loop (`while True`). |
| | `repeat(count)` | Context manager for counted loop (`count` int or expression). |
| | `while_loop(condition)` / `while_sensor(...)` | Context manager for conditional loop. |
| | `if_condition(condition)` / `if_else(condition)` | Context manager for `if` / `(if_ctx, else_ctx)`. |
| | `if_sensor_distance(port, operator, threshold_mm)` | Typed distance sensor branch (`<`, `<=`, `>`, `>=`, `==`). |
| | `break_loop()` / `continue_loop()` | Loop control inside `repeat`/`while_loop`/`forever`. |
| **Procedures** | `procedure(name, params=())` | Context manager defining a parameterized procedure (`def`). |
| | `call(name, args=())` / `return_value(expr=None)` | Call procedure with arguments; return value into `RESULT`. |
| **Concurrency** | `thread(name=None)` | Context manager for up to **16** concurrent PIC threads. |
| | `join_thread(name)` / `stop_thread()` / `stop_all_threads()` | Synchronize or halt concurrent threads. |
| **Variables & Arrays** | `assign(name, expr)` / `change_var(name, delta)` | Scalar float32 variables & smart-lowered math expressions. |
| | `array_create(name, size)` / `array_set(name, index, value)` / `array_get(name, index)` | Bounded dynamic arrays (**N ≤ 8** elements). |
| **Smart-Lowered Math** | Expressions in `assign` / conditions | Supports `+ - * / %`, `abs()`, `min()`, `max()`, `clamp()`, `sqrt()`, `pow()`, `log2()`, `sin()`, `cos()`. |
| **Audio** | `tone(freq, duration=0.5, volume=100)` | Pure tone (Hz or note name, seconds). |
| | `play_note(note="C4", beat="quarter", volume=100)` | Musical note + beat duration. |
| | `play_melody(melody, bpm=120.0, volume=100)` | String DSL (`"C4 E4 G4"`) or list of `(note, beat)`. |
| | `play_rtttl(rtttl_or_preset, bpm=None, volume=100)` | 17 built-in presets (`"tetris"`, `"star_wars"`, `"mario"`, etc.) or RTTTL string. |
| | `synth(effect="laser", volume=100)` | 9 retro SFX (`"lion_roar"`, `"jump"`, `"laser"`, `"coin"`, `"alarm"`, `"siren"`, `"robot_chirp"`, `"powerup"`, `"explosion"`). |
| | `cue(name="ready", volume=100, wait=True)` | Audio cues (`"ready"`, `"obstacle"`, `"warning"`, `"error"`, `"success"`, `"scan"`, `"click"`, `"low_battery"`). |
| | `say(prompt="ready", volume=100, wait=True)` | 3-formant voice (`"ready"`, `"go"`, `"obstacle"`, `"warning"`, `"stop"`, `"error"`, `"complete"`). |
| | `sound(index=0, action=1, volume=100)` | Play attached ISD2130 sound slot directly. |
| **128×64 LCD** | `display_clear()` / `display_text(line=0, text="")` | Clear OLED/LCD or write text on lines `0..7`. |
| | `display_image(index=0)` / `clear_image()` | Show/clear stored 1,024-byte frame in `imageArea`. |
| | `load_gif(path, max_frames=32)` | Load & dither animated GIF into `imageArea` frames. |
| | `show_lion_mascot(animated=True, sound=True)` | Procedural mascot animation + roar audio. |
| **Compilation & Execution** | `compile(compiled_at=None, *, hardware_sound=None, audio_quality="high") -> CompiledProgram` | Compiles Blockly XML + audio + images into `CompiledProgram`. |
| | `upload(slot=0, name=None) -> UploadResult` | Compile & upload to Stored Slot `0–9` (no auto-start). |
| | `upload_dev(name=None, *, audio_quality="fast", force_sound_reload=False) -> UploadResult` | Compile & stage to Volatile Slot `255`. |
| | `run(name=None, *, single_step=False, audio_quality="fast", force_sound_reload=False) -> UploadResult` | Compile, stage to Slot `255`, and start via `'CA'`. |
| | `play_on_hardware(name=None) -> UploadResult` | Alias for `run()`. |
| | `run_tethered(transport=None, poll_interval=0.02, max_duration=None, on_telemetry=None)` | 50 Hz host-tethered USB HID RPC execution. |

---

## 3. VEX-Style Classroom API (`knexflow_library.devices`)

```python
from knexflow_library.devices import Brain, Motor, Drivetrain, Bumper, DistanceSensor, OpticalSensor, TouchLED

brain = Brain("Classroom Bot")
left = Motor(brain, "A")
right = Motor(brain, "B", reversed=True)
drive = Drivetrain(left, right, wheel_diameter_mm=56.0, track_width_mm=120.0)
bumper = Bumper(brain, port=1)
sonar = DistanceSensor(brain, port=2)
color = OpticalSensor(brain, port=3)
led = TouchLED(brain, port=1)

drive.drive_for("forward", 200, "mm")
if sonar.object_distance("mm") < 150:
    led.set_color("red")
    drive.turn_for("right", 90, "deg")
compiled = brain.compile()
```

---

## 4. KinexBasic Text Compiler, Formatter & Linter (`parser.py`, `formatter.py`)

```python
from knexflow import parse_text, compile_text, format_kinexbasic, lint_kinexbasic

src = """
motor A forward 80%
wait 1s
stop all
"""
formatted = format_kinexbasic(src)
diagnostics = lint_kinexbasic(formatted)  # list[LintDiagnostic]
box = parse_text(formatted, name="QuickMotor")
program = compile_text(formatted, name="QuickMotor")  # -> CompiledProgram
```

- `parse_text(source, name="Text Program") -> KnexBox`
- `compile_text(source, name="Text Program", *, audio_quality="high") -> CompiledProgram`
- `format_kinexbasic(source, indent_size=4) -> str`
- `lint_kinexbasic(source) -> list[LintDiagnostic]`

---

## 5. Hardware Transports, ESP32-S3 Bridge & Offload (`transport.py`, `esp32.py`)

### Transports (`ReportTransport` Protocol)
- **USB HID:** `HidApiTransport.open_first()`, `PyWinUsbTransport` (Windows), `DemuxedTransport(transport)` (separates command ACKs from `0xFF` 50 Hz telemetry).
- **ESP32-S3 USB-Host Bridge:**
  - `Esp32SerialTransport(port, baudrate=115200, boot_holdoff_sec=2.5)` — DTR/RTS kept de-asserted (`dtr=False, rts=False`).
  - `Esp32TcpTransport(host="192.168.4.1", port=3333)` — SoftAP or STA Wi-Fi TCP bridge.
  - `Esp32BleTransport(address_or_name="KNEXFlow-Bridge")` — BLE GATT Nordic UART bridge.
  - Discovery: `discover_esp32_ports()`, `discover_esp32_ble_devices()`.
  - Firmware & LittleFS tools: `build_firmware_platformio(...)`, `build_littlefs_partition(...)`.

### `ProgramUploader` & ESP32 `AUDIO_STAGE` Offload
```python
from knexflow import Esp32TcpTransport, ProgramUploader, ControllerDebugger, compile_text

program = compile_text("synth laser\nmotor A forward 80%\nwait 1s\nstop all\n")
transport = Esp32TcpTransport("192.168.4.1", port=3333)
try:
    uploader = ProgramUploader(transport)
    # Automatically offloads offloadable sound_descriptors via AUDIO_STAGE when using an ESP32 transport:
    result = uploader.upload_dev(program, audio_offload=True)
    if result.verified:
        ControllerDebugger(transport).start()
finally:
    transport.close()
```
- **Audio Offload Helpers (`esp32.py`):**
  - `format_audio_offload_spec(desc) -> str | None` (`M:<preset>`, `N:<freq_x100>:<ms>`, `S:<sf_x100>:<ef_x100>:<ms>:<wf>`, `P:<f>,<ms>;...`)
  - `can_offload_audio_descriptors(descriptors) -> bool`
  - `_LineBridgeBase.stage_audio_offload(slot, descriptors, sample_rate=8000, timeout_sec=45.0) -> dict[str, int]`
- **Automatic Fallback:** If `audio_offload=False` or any descriptor is non-offloadable (`cue`, `voice`, `lion_roar`), `ProgramUploader` automatically falls back to host `'ME'` (Slot 255) or Area 2 `'MD'` (Slots 0–9) ISD2130 ADPCM transfer.

---

## 6. `.knexproj` Bundler, Debugger, Navigation, CAD & ROS 2

| Subsystem | Module / Entry Points | Purpose |
|---|---|---|
| **`.knexproj` Bundler** | `KnexProject` (`knexflow_library.project`) | Single-file ZIP+CRC32 project archive (`KnexProject.load(path)`, `.save(path)`, `.compile()`). |
| **In-Flight Debugger** | `ControllerDebugger` (`knexflow_library.debugger`) | Hardware breakpoints (`set_breakpoint`, `clear_breakpoints`), `start(single_step=...)`, `pause()`, `resume()`, `step()`, `read_variables()`, `write_variable()`. |
| **Autonomous Navigation** | `PathNavigator`, `AutonomousNavigator`, `Waypoint`, `plan_waypoint_maneuvers` (`knexflow_library.navigation`) | 2D PID trajectory tracking, shortest-arc turn planning, and Motor Action 4 encoder homing. |
| **3D CAD Integration** | `KnexStudioModel`, `DrivetrainGeometry`, `create_standard_rover_model`, `create_sentry_turret_model` (`knexflow_library.cad`) | Parse/export K'NEX Studio `.json` 3D models, compute BOM, and extract wheel/track geometry. |
| **ROS 2 / micro-ROS** | `KnexRosBridge`, `BridgeConfig`, `DifferentialDriveKinematics`, `OdometryTracker`, `RosWatchdog` (`knexflow_library.ros`) | Pure-Python ROS 2 message dataclasses (`/odom`, `/tf`, `/range`, `/cmd_vel`), kinematics, and optional `rclpy` bridge. |

---

## 7. Related Documentation & Examples
- [Python Subsystem Architecture](PYTHON_SUBSYSTEM_ANALYSIS.md)
- [K'NEX Flow Technical Specification](KNEXFLOW_TECHNICAL_SPECIFICATION.md)
- [KinexBasic EBNF Grammar](grammar_text_dsl.ebnf)
- [ESP32 Wireless Bridge Example](../examples/esp32_wireless_bridge.py) (`python examples/esp32_wireless_bridge.py --dry-run`)
