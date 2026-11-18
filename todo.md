# K'NEX Flow — Project Status, Safety Constraints & Roadmap

Status updated: 2026-11-17 22:33

---

## 1. Current Capabilities & Architecture Summary

- **Portable Project Bundler (`.knexproj`) & Cross-Language Packaging (`js/project-bundler.js`, `python/knexflow_library/project.py`):**
  - **Single-File Open Specification (`.knexproj`):** Self-contained, cloud-free JSON archive bundling program representations (KinexBasic text code and Blockly XML workspace DOM), active editor mode (`text` or `blocks`), hardware assets (up to 32 128×64 LCD bitmap frames and RTTTL audio tracks), digital twin simulation settings (arena map preset, robot pose, drivetrain geometry, obstacle layouts), and target hardware metadata.
  - **CRC32 Cryptographic Integrity & Tamper Detection:** Standard polynomial (`0xEDB88320`) deterministic CRC32 payload verification across both JavaScript and Python implementations, guarding against corrupted file transfers or incomplete downloads in classroom lab environments.
  - **Web Studio 1-Click Export & Open Actions:** Fully integrated `#exportProjectBtn` ("Export .knexproj") and `#importProjectBtn` ("Open .knexproj") in the Web Studio Library menu with automatic local library storage (`saveProgram()`), editor mode synchronization, LCD frame array restoration, and Virtual Arena twin realignment.
  - **Cross-Language Parity & Direct Bytecode Compilation:** Full bi-directional parity between `js/project-bundler.js` and `python/knexflow_library/project.py` (`KnexProject`), with `KnexProject.compile()` directly generating native `CompiledProgram` bytecode packages ready for USB HID flashing.

- **Visual 128×64 LCD Pixel Canvas & Sprite Studio (`js/image-editor.js`, `python/knexflow_library/image.py`):**
  - **Pixel-Precise Interactive Canvas (`js/image-editor.js`):** 128×64 interactive drawing viewport with pencil, eraser, Bresenham line, outline rectangle, filled rectangle, and circle drawing tools with brush sizing, color invert, 4-way shift (with optional wrapping), and 30-step undo/redo history stacks.
  - **Multi-Frame Animation Studio:** Manages up to 32 frames (Frames 0..31, matching hardware 32 KB `imageArea`), frame copy/clear operations, and configurable 1–15 FPS animation playback.
  - **Preset Graphic Library:** Built-in stamps including Official Lion Mascot (🦁), Robot Eyes (Neutral, Happy, Wink), Radar Sweep Reticle, Battery Gauge (100%), Heart Icon, and Checkerboard pattern.
  - **Themed LCD Matrix & Live Hardware Dock Mirroring:** Multi-theme dot-matrix bezel emulation (Emerald LCD, Amber Phosphor, Classic B&W) with live mirroring to `#virtualLcdCanvas` in the Live Hardware Dock.
  - **Cross-Language Code & Bytecode Exporters:** 1-click KinexBasic code insertion (`display image <frame>`), 1,024-byte hex array clipboard export, PNG image export, and Floyd-Steinberg / threshold image dithering import. Bit-exact parity with native controller bitmap layout (8 horizontal bands × 128 columns, 1,024 bytes/frame).

- **Cross-Language Programming Suite (KinexBasic, Visual Blockly, Python SDK & IEC 61131-3 SFC):**
  - **KinexBasic (`.kbas`):** Modularized text language (`js/text-programming.js`, `js/text-lexer.js`, `js/text-xml-compiler.js`, `js/text-runtime.js`, `python/knexflow_library/parser.py`). Supports Python-style 4-space indentation or BASIC-style explicit block terminators (cannot be mixed in one file). Includes runtime variables, arithmetic expressions, math primitives (`abs`, `min`, `max`, `clamp`, `%`, `sqrt`, `pow`, `log2`), constants, parameterized procedures (`def proc(a, b)` / `call proc(10, 20)`), early `return`, `Switch`/`Case`, `wait until <cond> timeout <sec> [else ...]`, bounded loops (`for`, `repeat`, `while`), unbounded `loop:`, `break`/`continue`, event handlers (`when started:`, `when button(P) pressed:`, `when distance(P) < T:`, `every S seconds:`), thread synchronization (`wait for thread <name>`), fixed-size arrays (`N <= 8` dynamic indexing on brick; unbounded in Tethered RPC mode), in-code `drivetrain` geometry configuration, `follow_line` macros, motor/drivetrain commands, ISD2130 audio (with volume parameter `at <vol>%` and flexible duration syntax `play note C4 0.5s at 30%`), and LCD output.
  - **Visual Blocks (Blockly):** 53 custom blocks (`js/blocks.js`) and 53 runtime JavaScript code generators (`js/generators.js`) organized across 9 robotics domain categories, with full bidirectional decompilation (`blockChainToText` / `workspaceToText` in `js/text-xml-compiler.js`).
  - **Python SDK (`KnexBox` & `knexflow_library.devices`):** Fluent builder API (`python/knexflow_library/box.py`, `builder.py`, `kinematics.py`, `media.py`) and VEX-style classroom abstraction layer (`Brain`, `Drivetrain`, `Motor`, `Bumper`, `DistanceSensor`, `TouchLED` in `devices.py`).
  - **Sequential Function Chart (SFC) State Machine & Interactive Stepper (`js/sfc-model.js`, `js/sfc-view.js`, `tests/sfc-stepper.test.js`):**
  - **IEC 61131-3 Visual State Chart Model:** Renders sequential steps, transitions, decision branches, cyclic loop feedback paths, procedure subcharts, and concurrent thread AND-divergence/convergence (`===`).
  - **Interactive State Machine Simulation & Stepper (`KnexSfcStepper`):** Virtual state machine token progression with visual active step badges (`.sfc-step-active`, `.sfc-token-badge`), manual step selection via direct click, clickable condition forcing (`.sfc-transition-forced`), play/pause/reset controls, variable execution speeds (100ms–2000ms), concurrent multi-thread simultaneous token stepping, automatic loopback cycling, and real-time virtual actuator status telemetry (Motors A–D, LCD, Sound).

- **Pure-Python Bytecode Compiler, Symbolic IR & Smart Lowering:**
  - Modular stdlib-only compiler (`compiler.py`, `compiler_blocks.py`, `compiler_expressions.py`, `compiler_flow.py`, `compiler_charts.py`), typed symbolic IR (`ir.py`), two-pass label-resolving assembler (`codegen.py`), bytecode disassembler (`disassembler.py`), and compile-time control-flow graph validator (`validate_bytecode_cfg`).
  - Matches all 57 official vendor `.knexpackage` fixtures byte-for-byte across linear, conditional, while-loop, procedure, and 16-thread concurrent charts without requiring the vendor GUI or 32-bit .NET DLLs.
  - Supports the complete PIC16F1527 RPN token set (`distance`, `button`, `light`, `light2`, `lightdiff`, `color`, `color2`, `color_range`, `sound`, `mic()`, `motor_speed`, `motor_dir`, `output_color`, `elapsed_time()`, `random()`).
  - Bridges high-level constructs to standalone PIC hardware without custom firmware opcodes via **Compiler Smart Lowering**: inline decision trees for math primitives (4-step Heron RPN for `sqrt(x)`, binary multiplication trees and balanced decision trees for `pow(b, e)`, and 4-stage binary range reduction + Padé rational approximants for `log2(x)` with $\le 1$ shared scratch register `_math_tmp`), static float register allocation (`var5`..`var15`) for procedure parameters, synthetic completion variables for thread joins, optical channel sampling ladders for line following, and nested `if/else` switch ladders for dynamic array indexing (`N <= 8`).

- **USB HID Tethered Hardware RPC Execution (`box.run_tethered()`):**
  - Executes unconstrained Python host logic (unbounded arrays, 64-bit float math, deep recursion) while streaming 50 Hz control packets (`0x49 0x49 SetMotorValue`, `0x49 0x4A SetOutputValue`) and reading 50 Hz sensor telemetry over USB HID (`python/knexflow_library/box.py`, `transport.py`).

- **1-Click Remote Execution & Audio Playback on Physical Brick (Development Slot 255):**
  - Compiles control bytecode and ISD2130 ADPCM sound assets, stages them into volatile Development Slot 255 (`0xFF`), and dispatches opcode `'CA'` (`CP_Start`) over USB HID in a single action without requiring manual membrane keypad slot selection.
  - Integrated across Web Studio (`RUN ON BRICK (WITH AUDIO)`), Studio Server API (`POST /api/run-dev`), Python SDK (`box.run()`, `box.play_on_hardware()`), and CLI (`knexflow run <script>`).

- **Interactive 2D Virtual Robot Arena & Non-Blocking Browser Execution Engine:**
  - **2D Physics Digital Twin (`js/virtual-arena.js`):** 60 FPS differential drive and 4-motor quad drive simulation (Ports A–D with independent rotation accumulators) calibrated to physical K'NEX geometry (54 mm wheels, 135 mm track width, 220 mm/s linear velocity). Features ultrasonic raycasting, underside dual optical reflectance sensing, tactile bumper collision physics, pointer drag-and-drop repositioning, 5 classroom map presets (Open Field, Obstacle Slalom, Oval Track, Figure-8, Color Zones), and live synchronization with USB HID Packet 2 motor telemetry.
  - **Asynchronous Browser Runner (`js/generators.js`, `js/app.js`):** Non-blocking `AbortController`-wired promises for motor rotations, drivetrain distances/turns, relative Cartesian waypoint pursuit, real-time virtual LCD text updates, and async procedures with instant Spacebar E-STOP cancellation. Simulator behavior is for visualization and classroom rehearsal, not physical firmware evidence.

- **Web Studio 2.0 IDE, Live Hardware Dock & Offline Vendoring:**
  - **Modular Frontend (`js/app.js`, `js/web-audio-runtime.js`, `js/debugger-ui.js`, `js/telemetry-ui.js`, `js/direct-control-ui.js`):** Split-pane workbench with compact IDE Action Bar (`Library` and `Package & Flash` menus), line-numbered code gutter (`#textCodeGutter`), command autocomplete, and collapsible **Live Hardware & Telemetry Dock** (`#liveHardwareDock`).
  - **Center-Zero Bidirectional Motor Gauges & Virtual Control Box:** Calibrated center-zero motor gauges (`◄ REV | FWD ►`) with distinct port accent colors (A: orange, B: amber, C: blue, D: cyan), 128×64 monochrome virtual LCD canvas (`#virtualLcdCanvas`) with acoustic note banners, interactive 4-button membrane keypad preview (`data[54] ^ 0x0F`), and first-class in-flight debugger panel (`CD`/`CE`/`CC`/`CB` + `var5`..`var15` RAM watch and `'CG'` injection).
  - **Hardened Offline Server (`python/knexflow_library/studio.py`, `vendor/`):** Loopback-hardened HTTP/SSE server (`Host`/`Origin` DNS-rebinding guards, strict payload validation, `_POST_ROUTES` dispatch table) serving locally vendored assets (`blockly@11.2.2`, `lucide@1.70.0`, `tailwindcss@3.4.17`, local fonts) with zero external CDN dependencies.

- **Audio Synthesis & Nuvoton ISD2130 ADPCM Hardware Pipeline:**
  - Procedural 8-bit synthesizer (`synth.py`, `js/audio-synth.js`), 12-TET musical note/RTTTL generator (`audio.py`), acoustic male lion roar vocalization model (`generate_lion_roar_wav()`), and automated tone-to-ADPCM compiler (`audio_compiler.py`, `audio_pipeline.py`) packing 131,072-byte `soundArea` partitions with 24-bit checksums, intelligent zero-flash sound asset deduplication, and native Opcode `0x0A OUTPUT_SOUND` volume control (`0x00..0x0F` attenuation).
  - **Autonomous Audio Telemetry & Robotic Voice Synthesizer (`python/knexflow_library/audio_cues.py`, `js/audio-cues.js`):** Pure-math procedural audio telemetry cues (`ready`, `obstacle`, `warning`, `error`, `success`, `scan`, `click`, `low_battery`) and 3-formant digital vocal tract robotic voice prompt synthesizer (`"ready"`, `"go"`, `"obstacle"`, `"warning"`, `"stop"`, `"error"`, `"complete"`), automatically compiled into ISD2130 ADPCM sound partitions and lowered to Opcode `0x0A` via KinexBasic `cue`/`say`, Blockly `knex_audio_cue`/`knex_voice_say`, and Python `box.cue()`/`box.say()`.

- **128×64 Monochrome Graphic LCD & Procedural Animation Engine:**
  - Page-based bitmap encoder (`image.py`, 8 bands × 128 columns = 1,024 bytes/frame, up to 32 frames in 32 KB `imageArea`), Floyd-Steinberg GIF dithering, procedural animations (Official Lion Mascot 🦁, OIIA Spinning Cat, Radar Sweep, Robot Eyes, Diagnostic Dashboard, Reaction Stopwatch), and Opcode `0x0B OUTPUT_IMAGE` compilation.

- **Autonomous Navigation, CAD Kinematics & ROS 2 Educational Bridge:**
  - **Waypoint Navigation (`knexflow_library.navigation`):** 2D PID controller with shortest-arc heading wrapping in $[-\pi, \pi]$, two-phase rotate/transit maneuvers, ultrasonic obstacle hold (< 15 cm), and Motor Action 4 (`RotationsResetPosition`) closed-loop encoder origin homing.
  - **ROS 2 Bridge (`knexflow_library.ros`):** Standalone pure-Python and native `rclpy` bridge publishing `/odom`, `/tf`, `/range`, `/battery_state`, and `/diagnostics`, subscribing to `/cmd_vel` with 250 ms deadman watchdog and RViz2/Foxglove config exporters.
  - **3D CAD Integration (`knexflow_library.cad`):** Parses K'NEX Studio `.json` chassis models, computes BOM and mass, and extracts wheelbase/drivetrain geometry.
  - **Classroom Curriculum (`docs/curriculum/`, `examples/notebooks/`):** 5 student labs with automated Jupyter notebook execution tests (`tests/python/test_curriculum_notebooks.py`).

- **USB HID Protocol, Factory Diagnostics & Hardware Baseline:**
  - Demuxed USB HID transport (`DemuxedTransport` in `transport.py` separating 50 Hz `0xFF 0x00..0x03` telemetry from `0x01 0x4F` command ACKs) supporting both `hidapi` and native Windows `PyWinUsbTransport`.
  - Supports Stored Slot upload (`Slots 0–9`), volatile Dev Slot staging (`Slot 255`), In-Flight Debugger opcodes (`CA`–`CH`), Motor Action 4 homing, 50 Hz Port 7 microphone (`data[50..51]`) and membrane keypad (`data[54] ^ 0x0F`) streaming, and factory production commands (`'XC'` serial string, `'XD'`/`'XE'` flash & mic self-tests, `'XH'` 128-byte ultrasonic sensor EEPROM calibration read).
  - Board hardware documentation confirms a dual-MCU architecture (Main Microchip PIC16F1527 MCU + Slave sensor/audio MCU), MCP6004 quad op-amp, Nuvoton ISD2130YYI voice/audio IC, and ULN2003A driver IC.

- **ESP32-S3 Wireless Bridge, Standalone On-Chip Studio, BLE GATT & On-Device Audio Offload (`firmware/esp32_knex_bridge/`, `js/esp32-client.js`, `python/knexflow_library/esp32.py`):**
  - **Multi-Transport Bridge (`EspUsbHost`):** Bridges 64-byte K'NEX Control Box HID reports (`VID: 0x2A3A`, `PID: 0x03E8`) over USB-UART Serial (`115200` baud), Wi-Fi TCP (`:3333`), RFC 6455 WebSocket (`:81`), and BLE GATT Nordic UART Service (`6e400001-...`).
  - **On-Device Melody Synthesis & ISD2130 Encoding Offload (`esp32_audio_offload.h`):** Synthesizes all 17 `MELODY_PRESETS`, single notes (`N:...`), retro synth sweeps (`S:...`), and custom `(freq, dur)` pairs (`P:...`) into 16-bit mono PCM in 8 MB Octal PSRAM on the ESP32-S3 (`240 MHz`), encodes directly with a C++ `fast` ISD2130 4-bit ADPCM encoder, packs the 131,072-byte `soundArea` with exact pre-trailer 24-bit `soundChecksum`, and streams `'ME'` (Slot `255`) or `'MD'` (Slots `0–9`) HID reports locally over 12 Mbps USB-OTG — eliminating multi-kilobyte wireless BLE/Wi-Fi sound payload transfers.
  - **Standalone On-Chip Web Studio (`SoftAP` + `LittleFS`) & PlatformIO Toolchain (`platformio.ini`):** Packages 76 gzipped Web Studio assets (~858 KB) into `/w/000.gz`–`/w/075.gz` with short-path route lookup (`web_fs_routes.h`) and 16 MB partition layout (`partitions.csv`), served from ESP32-S3 `WIFI_AP_STA` (`KNEXFlow-Bridge-XXXX`, `192.168.4.1`) with automatic WebSocket attach. Configured for reproducible builds via PlatformIO (`[env:esp32-s3-n16r8]`: `espressif32@8.0.0`, Arduino-ESP32 `3.3.12`, `EspUsbHost@2.10.2`, 16 MB QIO Flash, 8 MB OPI PSRAM, `ARDUINO_USB_CDC_ON_BOOT=0`).
  - **Browser & Python Clients:** `KnexEsp32Client` (`js/esp32-client.js`) supports Web Serial, WebSocket, Web Bluetooth (`connectBle()`), and `stageAudioOffload()` (`AUDIO_STAGE`), wrapped in a WebHID-compatible `asHidDevice()` adapter integrated into Web Studio (`#esp32BleConnectBtn`, `#esp32WsConnectBtn`, `#esp32SerialConnectBtn`, `#esp32AudioOffloadToggle`). Python SDK provides `Esp32SerialTransport`, `Esp32TcpTransport`, `Esp32BleTransport` (`bleak`), and `knexflow esp32 --build-fw/--flash-fw/--build-fs/--flash-fs/--ble-scan/--ble`.

---

## 2. Active Roadmap

> [!IMPORTANT]
> **Mandatory Git & Repository Practices (Enforced Across All Active Tasks):**
> 1. **Feature Branch Workflow:** Always work on a dedicated feature branch (e.g., `git checkout -b feat/triled-beacon` or `git checkout -b fix/tauri-zero-python`). Never commit untested or partial changes directly to `main`.
> 2. **Asset Synchronization Before Every Commit:** Whenever any file under `docs/`, `js/`, `css/`, `vendor/`, or `index.html` is added or modified, run `python tools/sync_web_assets.py` (syncing `python/knexflow_library/web/` and `android/app/src/main/assets/web/`) and `python tools/build_esp32_web_fs.py --check` (re-running `python tools/build_esp32_web_fs.py` if any web asset changed).
> 3. **Full Unified Test Gate:** Every task must run its targeted unit tests first and then pass `python tools/test_all.py` with **0 failures** (`100% synchronized` + all Node.js and Python tests passing) before committing.
> 4. **Clean Working Tree & Atomic Commits:** Run `git status --short` and `git diff --stat` before each commit to verify zero untracked build caches (`build/`, `dist/`, `*.egg-info/`, `.pio/`, `*.ino.cpp`, `src-tauri/target/`). Use clear conventional commit messages (`feat(beacon): ...`, `fix(tauri): ...`, `docs(todo): ...`).

### Phase 33 — High-Visibility TriLED Status Beacon (`beacon <status|color>`) (Milestone 87) *(Completed)*
*Standalone line-of-sight state visibility for rovers operating 10–20 feet away across a classroom, driving both TriLED outputs synchronously via single-instruction Opcode `0x08` (`SET_OUTPUTS [ch0_val] [ch1_val]`) with zero register pressure.*

- [x] **Milestone 87 — High-Visibility TriLED Status Beacon (`js/blocks.js`, `js/generators.js`, `js/programming.js`, `js/sfc-model.js`, `js/text-parser-commands.js`, `js/text-xml-compiler.js`, `js/text-runtime.js`, `js/bytecode-compiler.js`, `python/knexflow_library/`, `tests/`):**
  - [x] **Task 87.1a — Blockly `knex_beacon` Block & JS Runtime Generator (`js/blocks.js`, `js/generators.js`, `tests/blocks-and-generators.test.js`):**
    - **Goal:** Register `Blockly.Blocks['knex_beacon']` and `Blockly.JavaScript.forBlock['knex_beacon']` reusing existing `knexRobot.setOutputValue(0|1, color)` (touch only these 3 files).
    - **Implementation:**
      1. In `js/blocks.js` (lines 471–473, right after `Blockly.Blocks['knex_output_value']`): add:
         ```js
         Blockly.Blocks['knex_beacon'] = {
           init() {
             this.appendDummyInput()
               .appendField('set robot beacon to')
               .appendField(new Blockly.FieldDropdown([
                 ['OK / GREEN', 'green'], ['CAUTION / YELLOW', 'yellow'], ['ALERT / RED', 'red'], ['OFF', 'off']
               ]), 'VALUE');
             this.setPreviousStatement(true);
             this.setNextStatement(true);
             this.setColour(210);
             this.setTooltip('Set both TriLED outputs (1 and 2) simultaneously as a high-visibility status beacon.');
           }
         };
         ```
      2. In `js/generators.js` (lines 172–174, right after `Blockly.JavaScript.forBlock['knex_output_value']`): add:
         ```js
         Blockly.JavaScript.forBlock['knex_beacon'] = (block) => {
           const raw = String(block.getFieldValue('VALUE') || block.getFieldValue('COLOR') || 'green').toLowerCase();
           const map = { ok: 'green', caution: 'yellow', alert: 'red', off: 'off' };
           const value = map[raw] || raw;
           return `await knexRobot.setOutputValue(0, '${value}');\nawait knexRobot.setOutputValue(1, '${value}');\n`;
         };
         ```
      3. In `tests/blocks-and-generators.test.js`:
         - Update line 25 `assert.equal(blockKeys.length, 53);` to `assert.equal(blockKeys.length, 54);` and add `assert.ok(mockBlockly.Blocks['knex_beacon']);`.
         - Update line 58 `assert.equal(generatorKeys.length, 53);` to `assert.equal(generatorKeys.length, 54);` and assert `mockBlockly.JavaScript.forBlock['knex_beacon']({ getFieldValue: () => 'ok' })` equals `"await knexRobot.setOutputValue(0, 'green');\nawait knexRobot.setOutputValue(1, 'green');\n"`.
    - **Verify:** `node --test tests/blocks-and-generators.test.js`
  - [x] **Task 87.1b — Toolbox Entry & SFC Flowchart Step Model (`js/programming.js`, `js/sfc-model.js`, `tests/sfc-stepper.test.js`):**
    - **Goal:** Add `knex_beacon` to the Blockly toolbox and SFC flowchart step model (touch only these 3 files).
    - **Implementation:**
      1. In `js/programming.js` (line 460, right under `<block type="knex_output_value"></block>`): add `<block type="knex_beacon"></block>`.
      2. In `js/sfc-model.js` (line 240, right after `case 'knex_output_value':` block): add:
         ```js
         case 'knex_beacon':
           return {
             title: 'Set robot beacon',
             detail: value(block, 'VALUE', value(block, 'COLOR', 'green')),
             category: 'hardware',
             icon: '🚨'
           };
         ```
      3. Run `node --test tests/sfc-stepper.test.js` to verify SFC rendering passes.
    - **Verify:** `node --test tests/sfc-stepper.test.js`
  - [x] **Task 87.2 — KinexBasic `beacon` DSL, XML Roundtrip & Autocomplete (`js/text-parser-commands.js`, `js/text-xml-compiler.js`, `js/text-runtime.js`, `tests/text-programming.test.js`):**
    - **Goal:** Support `beacon <green|yellow|red|off|ok|caution|alert>` and `beacon status <ok|caution|alert|off>` in KinexBasic with lossless Text ↔ Blockly XML roundtripping.
    - **Implementation:**
      1. In `js/text-parser-commands.js` (around line 346, right after the `output` command rule): match `/^(?:set\s+)?(?:robot\s+)?beacon(?:\s+status)?(?:\s+to|\s*=)?\s+(.+)$/i`, map `{ ok: 'green', caution: 'yellow', alert: 'red', off: 'off' }`, validate against `['green', 'yellow', 'red', 'off']` (throwing a syntax error on invalid values), and return `{ type: 'beacon', value: normalizedColor }`.
      2. In `js/text-xml-compiler.js`:
         - Line 60 (`nodeToXml` switch): add `case 'beacon': fields = `<field name="VALUE">${xmlEscape(node.value)}</field>`; break;`.
         - Line 188 (`blockTypes` map): add `beacon: 'knex_beacon',`.
         - Line 341 (`blockChainToText` switch): add `case 'knex_beacon': result.push(`${pad}beacon ${field(current, 'VALUE', field(current, 'COLOR', 'green')).toLowerCase()}`); break;`.
      3. In `js/text-runtime.js` (line 148): push `'beacon green'`, `'beacon yellow'`, `'beacon red'`, `'beacon off'`, `'beacon status ok'`, `'beacon status caution'`, `'beacon status alert'` to `completions`.
      4. Add parser and round-trip (`compileTextToXml` ↔ `workspaceToText`) tests in `tests/text-programming.test.js`.
    - **Verify:** `node --test tests/text-programming.test.js tests/text-xml-compiler.test.js`
  - [x] **Task 87.3 — Offline JS Bytecode Compiler (`0x08 SET_OUTPUTS`) (`js/bytecode-compiler.js`, `tests/bytecode-compiler.test.js`):**
    - **Goal:** Compile `knex_beacon` directly to a single `SET_OUTPUTS` (`0x08`) instruction with operands `[val, val]` and `outputChannels: [0, 1]` (touch only these 2 files).
    - **Implementation:**
      1. In `js/bytecode-compiler.js` (line 438): add `'knex_beacon',` right after `'knex_output_value',` in `SUPPORTED_BLOCKS`.
      2. In `js/bytecode-compiler.js` (line 763, right after `if (btype === 'knex_output_value') { ... }`): add:
         ```js
         } else if (btype === 'knex_beacon') {
           const raw = fieldValue(block, 'VALUE', fieldValue(block, 'COLOR', 'green')).toLowerCase();
           const norm = ({ ok: 'green', caution: 'yellow', alert: 'red', off: 'off' })[raw] || raw;
           const val = OUTPUT_COLORS[norm];
           if (val === undefined || norm === 'notset') throw new Error('Invalid beacon color.');
           ir.requiredOutputs.add(0);
           ir.requiredOutputs.add(1);
           ir.addInstruction(new Instruction(Opcode.SET_OUTPUTS, ctx.nextId(), [val, val], gotoTarget));
         ```
      3. Add a unit test in `tests/bytecode-compiler.test.js` verifying `<block type="knex_beacon"><field name="VALUE">green</field></block>` compiles to Opcode `0x08` with `[4, 4]` operands and `outputChannels: [0, 1]`.
    - **Verify:** `node --test tests/bytecode-compiler.test.js`
  - [x] **Task 87.4a — Python Helper & Linear/Chart Compiler Lowering (`python/knexflow_library/compiler_blocks.py`, `compiler.py`, `compiler_charts.py`):**
    - **Goal:** Add `knex_beacon` support to `_compile_output_value()` and the linear (`compiler.py`) and procedure/multithread chart (`compiler_charts.py`) passes (touch only these 3 files).
    - **Pitfall Warning:** Do **NOT** add `"knex_beacon"` to `SUPPORTED_BLOCKS` in `python/knexflow_library/compiler_blocks.py` (lines 17–33); that tuple is the frozen 15-block official vendor metadata list asserted by `tests/python/test_portable_packages.py:761`.
    - **Implementation:**
      1. In `python/knexflow_library/compiler_blocks.py` (lines 157–169, `_compile_output_value`): if `block.get("type") == "knex_beacon"`, read `raw = _field(block, "VALUE", _field(block, "COLOR", "green")).strip().lower()`, map `{"ok": "green", "caution": "yellow", "alert": "red", "off": "off"}`, validate `val_name in ("off", "red", "green", "yellow")`, and return `(2, OUTPUT_COLORS[val_name])` (using `ch == 2` as the dual-channel sentinel).
      2. In `python/knexflow_library/compiler.py`:
         - Line 400: change `elif block_type == "knex_output_value":` to `elif block_type in ("knex_output_value", "knex_beacon"):`, and update `required_outputs.update((0, 1)) if ch == 2 else required_outputs.add(ch)`.
         - Line 511: change `elif block_type == "knex_output_value":` to `elif block_type in ("knex_output_value", "knex_beacon"):`, and emit `bytes((val, val))` when `ch == 2` (else `bytes((val, 128)) if ch == 0 else bytes((128, val))`).
      3. In `python/knexflow_library/compiler_charts.py`:
         - Lines 166 and 602: change `elif btype == "knex_output_value":` to `elif btype in ("knex_output_value", "knex_beacon"):` and `required_outputs.update((0, 1)) if ch == 2 else required_outputs.add(ch)`.
         - Lines 349 and 914: change `elif btype == "knex_output_value":` to `elif btype in ("knex_output_value", "knex_beacon"):` and emit `bytes((val, val))` when `ch == 2`.
    - **Verify:** `python -m unittest tests/python/test_portable_packages.py -v`
  - [x] **Task 87.4b — Python Conditional/While Flow Compiler Lowering & Unit Tests (`python/knexflow_library/compiler_flow.py`, `tests/python/test_portable_packages.py`):**
    - **Goal:** Add `knex_beacon` support to `compiler_flow.py` (conditional and while-loop flowcharts) and add Python bytecode compiler unit tests (touch only these 2 files).
    - **Implementation:**
      1. In `python/knexflow_library/compiler_flow.py`:
         - Lines 61 and 272: add `"knex_beacon",` right after `"knex_output_value",` in both allowed-block tuples.
         - Lines 313, 469, and 905: match `in ("knex_output_value", "knex_beacon")` and update `required_outputs.update((0, 1)) if ch == 2 else required_outputs.add(ch)`.
         - Line 724 (`elif kind == "output":`): emit `operands.append(bytes((val, val)))` when `ch == 2`.
         - Line 1094: change `elif btype == "knex_output_value":` to `elif btype in ("knex_output_value", "knex_beacon"):`, update `required_outputs`, and emit `bytes((val, val))` when `ch == 2`.
      2. In `tests/python/test_portable_packages.py`: add a test method verifying `compile_workspace` on `<block type="knex_beacon"><field name="VALUE">green</field></block>` in both a linear program and a `knex_while` loop emits `0x08` + `[4, 4]` and `outputChannels == [0, 1]`.
    - **Verify:** `python -m unittest tests/python/test_portable_packages.py -v`
  - [x] **Task 87.5a — Python SDK `box.beacon()` & KinexBasic `parser.py` (`python/knexflow_library/box.py`, `parser.py`, `tests/python/test_portable_packages.py`):**
    - **Goal:** Add `box.beacon(value="green")` to `KnexBox` and `beacon` command parsing to `parser.py` (touch only these 3 files).
    - **Implementation:**
      1. In `python/knexflow_library/box.py` (right after `led_output = output` at line 550): add `def beacon(self, value: str = "green") -> KnexBox:` mapping `{"ok": "green", "caution": "yellow", "alert": "red", "off": "off"}`, validating `clean_val in ("green", "yellow", "red", "off")`, and appending `_BlockNode("knex_beacon", fields={"VALUE": clean_val})`.
      2. In `python/knexflow_library/parser.py`:
         - Line 536: add `"beacon"` to the reserved keyword tuple.
         - Line 741 (right after `m_out` handling): match `m_beacon = re.match(r"^(?:set\s+)?(?:robot\s+)?beacon(?:\s+status)?(?:\s+to|\s*=)?\s+(.+)$", text, re.IGNORECASE)` and call `target_box.beacon(m_beacon.group(1))` (calling `fail(str(e), line_no)` on `ValueError`).
      3. Add a unit test in `tests/python/test_portable_packages.py` verifying `box.beacon("ok")` and `compile_text("beacon status caution\nbeacon red")`.
    - **Verify:** `python -m unittest tests/python/test_portable_packages.py -v`
  - [x] **Task 87.5b — Python Tethered Session & Hardware Visualizers (`python/knexflow_library/session.py`, `visual/state.py`, `visual/timeline.py`, `tests/python/test_hardware_visual.py`):**
    - **Goal:** Support `knex_beacon` in USB tethered session execution and hardware state/timeline visualizers (touch only these 4 files).
    - **Implementation:**
      1. In `python/knexflow_library/session.py` (line 219, right after `elif btype == "knex_output_value":`): add `elif btype == "knex_beacon":` normalizing `VALUE` (`ok -> green`, `caution -> yellow`, `alert -> red`, `off -> off`) and sending `make_triled_report(0, color_name)` and `make_triled_report(1, color_name)`.
      2. In `python/knexflow_library/visual/state.py` (line 191, right after `elif btype == "knex_output_value":`): add `elif btype == "knex_beacon":` setting both `state.outputs[0]` and `state.outputs[1]` to `OutputState(channel=ch, color=val)`.
      3. In `python/knexflow_library/visual/timeline.py` (line 639, right after `elif b_type == "knex_output_value":`): add `elif b_type == "knex_beacon":` updating `state.outputs[0]` and `state.outputs[1]` and appending a `TimelineStep` with `action=f"Beacon (TriLED 0 & 1) -> {val}"`.
      4. Add a unit test in `tests/python/test_hardware_visual.py` verifying `knex_beacon` updates both Output 0 and Output 1 in `state.py` and `timeline.py`.
    - **Verify:** `python -m unittest tests/python/test_hardware_visual.py -v`
  - [x] **Task 87.6 — Phase 33 Web/ESP32 Asset Sync & Full Unified Regression Gate (`tools/sync_web_assets.py`, `tools/build_esp32_web_fs.py`, `tools/test_all.py`):**
    - **Goal:** Synchronize all modified JS/docs assets into the Python wheel, Android assets, and ESP32 LittleFS partition and verify 100% test pass rate.
    - **Implementation:**
      1. Run `python tools/sync_web_assets.py` and `python tools/build_esp32_web_fs.py`.
      2. Run `python tools/test_all.py` and `git status -sb` to confirm 0 failures and a clean working tree.
    - **Verify:** `python tools/sync_web_assets.py --check && python tools/build_esp32_web_fs.py --check && python tools/test_all.py`

### Phase 34 — Zero-Python Standalone Windows Desktop App (Tauri v2 Offline Compiler Cutover) (Milestone 88) *(Completed)*
*Eliminate Windows Store `python.exe` stub prompts and missing `knexflow_library` errors in installed NSIS/MSI desktop builds by compiling 100% in-process with `KnexBytecodeCompiler` (54/54 Blockly blocks + ISD2130 audio parity) and guarding `src-tauri` against missing local Python directories.*

- [x] **Milestone 88 — Zero-Python Tauri Desktop Compiler Cutover (`js/firmware-ui.js`, `js/studio-client.js`, `src-tauri/src/lib.rs`, `tests/firmware-ui.test.js`):**
  - [x] **Task 88.1 — Cut Over `js/firmware-ui.js` to In-Process `KnexBytecodeCompiler` in Standalone Tauri Mode (`js/firmware-ui.js`, `tests/firmware-ui.test.js`):**
    - **Goal:** Make `KnexFirmwareUi.prototype.compileBlocklyWorkspace()` use `compileOfflineWithJs()` immediately when `isStandalone` is true so Tauri desktop never calls `tauriInvoke('compile_program')` (touch only these 2 files).
    - **Implementation:**
      1. In `js/firmware-ui.js` (lines 344–365):
         - Change `if ((isAndroidWebView || isEsp32SoftAp || isEsp32BridgeOnly) && jsCompiler)` to `if ((isStandalone || isAndroidWebView || isEsp32SoftAp || isEsp32BridgeOnly) && jsCompiler)`.
         - Inside the `catch (ipcErr)` block of `if (typeof tauriInvoke === 'function')` (line 361), add `if (jsCompiler) { return compileOfflineWithJs(); }` before throwing `new Error(...)`.
      2. In `tests/firmware-ui.test.js`: add a unit test setting `global.window = { __TAURI__: { core: { invoke: async () => { throw new Error('Should not be called'); } } }, KnexBytecodeCompiler: require('../js/bytecode-compiler.js') }` and verifying `fwUi.compileBlocklyWorkspace('<xml><block type="knex_start"><statement name="DO"><block type="knex_wait"><field name="SECONDS">1</field></block></statement></block></xml>', 'TauriOfflineTest')` succeeds in-process without calling `__TAURI__.core.invoke`.
    - **Verify:** `node --test tests/firmware-ui.test.js`
  - [x] **Task 88.2 — Cut Over `js/studio-client.js` to In-Process `KnexBytecodeCompiler` in Standalone Tauri Mode (`js/studio-client.js`, `tests/firmware-ui.test.js`):**
    - **Goal:** Make `KnexStudioClient.prototype.compile()` use `compileOffline()` first in Tauri standalone mode while keeping `fetch('${this.baseUrl}/api/compile')` when connected to an HTTP Studio server (touch only these 2 files).
    - **Pitfall Warning:** In `tests/studio-teleop.test.js`, `KnexStudioClient` runs inside a VM context where `window` is `{}` and `this.baseUrl` is `'http://localhost:8080'`. Only treat `isStandalone` as true when `bridge?.isStandalone()` is true or `window.__TAURI__` / `window.__TAURI_INTERNALS__` / `window.location?.protocol === 'tauri:'` / `window.location?.hostname === 'tauri.localhost'` / `window.location?.protocol === 'file:'` is present.
    - **Implementation:**
      1. In `js/studio-client.js` (lines 199–250):
         - Define `compileOffline` before `if (typeof tauriInvoke === 'function')`.
         - Compute `isStandalone` using `bridge && typeof bridge.isStandalone === 'function' ? bridge.isStandalone() : Boolean(typeof window !== 'undefined' && (window.__TAURI__ || window.__TAURI_INTERNALS__ || (window.location && (window.location.protocol === 'tauri:' || window.location.hostname === 'tauri.localhost' || window.location.protocol === 'file:'))))`.
         - If `isStandalone || isAndroidWebView || !this.baseUrl`, call `const offlineResult = compileOffline(); if (offlineResult) return offlineResult;` **before** `if (typeof tauriInvoke === 'function')`.
         - Inside the `catch (err)` block of `tauriInvoke('compile_program')`, also check `const offlineResult = compileOffline(); if (offlineResult) return offlineResult;` before throwing.
      2. In `tests/firmware-ui.test.js`: add a unit test verifying `new KnexStudioClient().compile({ workspaceXml: '...', programName: 'ClientOfflineTest' })` with `window.__TAURI__` and `window.KnexBytecodeCompiler` compiles offline without calling `__TAURI__.core.invoke`.
    - **Verify:** `node --test tests/firmware-ui.test.js tests/studio-teleop.test.js tests/run-dev.test.js`
  - [x] **Task 88.3 — Guard `src-tauri/src/lib.rs` Against Windows Store `python.exe` Stub & Missing `knexflow_library` (`src-tauri/src/lib.rs`):**
    - **Goal:** Prevent the Rust `compile_program` command from ever spawning Windows 10/11's `WindowsApps\python.exe` Microsoft Store stub when no local `python/knexflow_library` directory is bundled (touch only `src-tauri/src/lib.rs`).
    - **Implementation:**
      1. In `src-tauri/src/lib.rs` (right after `python_path_candidates` resolution around line 104): add:
         ```rust
         if python_path_candidates.is_empty() {
             return Err("Local python/knexflow_library directory not found; use in-process KnexBytecodeCompiler.".to_string());
         }
         ```
      2. Around line 118 (`cmd.args(...)`): change to `cmd.args(["-B", "-m", "knexflow_library", "compile", "--stdin"]);` and add `cmd.env("PYTHONDONTWRITEBYTECODE", "1");` after line 126 so dev runs never leave `__pycache__` files.
    - **Verify:** `node --test tests/tauri-shell.test.js tests/platform-bridge.test.js`
  - [x] **Task 88.4 — Phase 34 Web/ESP32 Asset Sync & Full Unified Test Gate (`tools/sync_web_assets.py`, `tools/build_esp32_web_fs.py`, `tools/test_all.py`):**
    - **Goal:** Sync updated JS modules into `python/knexflow_library/web/` (which serves as `frontendDist` for `src-tauri/tauri.conf.json`), Android assets, and ESP32 LittleFS, and verify 0 test failures.
    - **Implementation:**
      1. Run `python tools/sync_web_assets.py` and `python tools/build_esp32_web_fs.py`.
      2. Run `python tools/test_all.py` and `git status -sb`.
    - **Verify:** `python tools/sync_web_assets.py --check && python tools/build_esp32_web_fs.py --check && python tools/test_all.py`
- [x] **Milestone 89 — Standalone PyInstaller Executable (`knexflow-app.exe`) Lazy-Import Bundling & Zero-`pip install` Prompts (`tools/build_standalone.py`, `python/knexflow_library/desktop.py`, `python/knexflow_library/transport.py`, `tests/python/`):**
  - [x] **Task 89.1 — PyInstaller Hidden Imports & Clean Unplugged/Frozen Prompts (`tools/build_standalone.py`, `python/knexflow_library/desktop.py`, `python/knexflow_library/transport.py`):**
    - Added `--hidden-import` entries for `knexflow_library.transport`, `knexflow_library.esp32`, `pywinusb`, `pywinusb.hid`, `hid`, `serial`, and `serial.tools.list_ports` in `tools/build_standalone.py`.
    - Suppressed `pip install knexflow[desktop]` in `desktop.py` when `getattr(sys, "frozen", False)` is true.
    - Updated `format_hid_open_error()` and `HidApiTransport.open_first()` in `transport.py` to distinguish a missing package from an unplugged Control Box (`missing_package=False`) and frozen builds.
    - **Verify:** `python -m unittest tests/python/test_standalone_tools.py tests/python/test_os_transport_matrix.py tests/python/test_desktop.py -v`

### Phase 35 — KinexBasic Language Reference, Quick Reference Autocomplete, Studio Built-In Examples & Grammar Parity (Milestones 90–92)
*Bring the Web Studio Quick Reference / autocomplete engine (`js/text-runtime.js`, `js/programming.js`), the collapsible Studio language reference and 1-click runnable examples (`index.html`, `js/programming.js`), the formal EBNF specification (`docs/grammar_text_dsl.ebnf`), and automated parser ↔ autocomplete conformance tests (`tests/text-runtime.test.js`) into 100% parity with `js/text-parser-commands.js` and `js/text-programming.js`.*

> [!TIP]
> **Model Selection & Repository Workflow Guidance (Gemini Hydrogen vs. Gemini Carbon):**
> - **Use Gemini Hydrogen** for small, self-contained tasks touching 1–2 files with straightforward array, HTML prose, or EBNF edits (`Task 90.1`, `Task 90.2`, `Task 91.1`, `Task 92.1`, `Task 92.3`).
> - **Switch to Gemini Carbon** for code-heavy tasks involving interactive DOM/state wiring in `js/programming.js` (`Task 91.2`) or multi-module AST/parser conformance test logic (`Task 90.3`, `Task 92.2`).
> - **Mandatory Repo Practices for Phase 35:**
>   1. Start on a dedicated feature branch (`git checkout -b feat/kinexbasic-reference-parity`) before editing code.
>   2. After any task that modifies `js/`, `index.html`, or `docs/`, run `python tools/sync_web_assets.py` and `python tools/build_esp32_web_fs.py` before committing.
>   3. Run targeted `node --test` suites first, then verify `python tools/test_all.py` passes with 0 failures and check `git status --short` / `git diff --stat` before each atomic conventional commit (`feat(kinexbasic): ...`, `docs(ebnf): ...`, `test(runtime): ...`).

- [x] **Milestone 90 — Quick Reference & Autocomplete Engine Completeness (`js/text-runtime.js`, `js/programming.js`, `tests/text-runtime.test.js`):**
  - [x] **Task 90.1 — Add Missing Command Families & Presets to `completions` (`js/text-runtime.js`)** — *Suggested Model: **Gemini Hydrogen***
    - **Goal:** Add all parser-supported KinexBasic commands and image bank presets that are currently missing from `completions` in `js/text-runtime.js` (touch only `js/text-runtime.js`).
    - **Implementation:**
      1. In `js/text-runtime.js` (around lines 104–135 in `completions`): add representative entries for:
         - `'drivetrain left=A right=D wheel_dia=6.5 track=14.0'`
         - `'play cue ready'`, `'say "ready"'`, `'speak "warning"'`
         - `'play synth square from 440 to 880 for 0.3'`
         - `'wait for thread beacon'`, `'join beacon'`
         - `'when sound > 60:'`, `'when timer > 5.0:'`
         - `'return'`
         - `'Repeat Until button(1) == 1 Max 10'`
         - `'images cat'`, `'images oiia'`, `'images timer'`, `'images reaction'`
      2. In `js/text-runtime.js` (lines 180–190, `AVAILABLE_SYNTHS`): add missing shorthand synth aliases `'hit'`, `'beep'`, `'chirp'`, `'alert'`, `'click'` so autocomplete matches Milestone 86.2 preset parity.
    - **Verify:** `node --test tests/text-runtime.test.js`
  - [x] **Task 90.2 — Curate Empty-Line Quick Reference Ordering & Display Cap (`js/text-runtime.js`, `js/programming.js`)** — *Suggested Model: **Gemini Hydrogen***
    - **Goal:** Ensure the default Quick Reference drawer (when the current editor line is empty) surfaces every KinexBasic command category instead of hiding navigation, audio, LCD, threads, and events behind the first 30 `set`/`motor` entries (touch only these 2 files).
    - **Implementation:**
      1. In `js/text-runtime.js` (lines 32–135): reorder the top of `completions` so the first 30 items contain 1–2 representative snippets from every category (Motors, Coordinated Motors, Drivetrain/Navigation, Wait/Wait Until, LCD Text/Images, Audio/Synth/Melody/Cue/Voice, Beacon/LED/Sensor Config, Variables/Arrays/Math, If/Switch/Loops, Procedures, Threads & Events).
      2. In `js/programming.js` (line 733): increase `const displaySuggestions = suggestions.slice(0, 30);` to `const displaySuggestions = suggestions.slice(0, 60);` (the `#textProgramCompletions` container already scrolls with `overflow-y-auto`).
    - **Verify:** `node --test tests/sfc-preview.test.js tests/text-runtime.test.js`
  - [x] **Task 90.3 — Add Autocomplete Coverage Unit Tests (`tests/text-runtime.test.js`)** — *Suggested Model: **Switch to Gemini Carbon** (or Hydrogen)*
    - **Goal:** Verify every newly added command family and image bank preset is returned by `KnexTextRuntime.getCompletions()` (touch only `tests/text-runtime.test.js`).
    - **Implementation:**
      1. In `tests/text-runtime.test.js` (after line 40): add assertions verifying `getCompletions('drivetrain')`, `getCompletions('play cue')`, `getCompletions('say')`, `getCompletions('wait for thread')`, `getCompletions('when sound')`, `getCompletions('Repeat Until')`, `getCompletions('return')`, and `getCompletions('images')` (including `images cat` and `images timer`).
    - **Verify:** `node --test tests/text-runtime.test.js`

- [ ] **Milestone 91 — Studio Language Reference Refresh & 1-Click Runnable Examples (`index.html`, `js/programming.js`, `tests/webpage-integration.test.js`):**
  - [ ] **Task 91.1 — Expand `.text-language-reference` with Categorized KinexBasic Reference (`index.html`)** — *Suggested Model: **Gemini Hydrogen***
    - **Goal:** Update `<details class="text-language-reference">` in `index.html` (lines 1212–1223) so it documents all current KinexBasic commands while preserving existing hardware/compiler safety notes (touch only `index.html`).
    - **Pitfall Warning:** Keep `id="textProgramHelp"` on the first `<p>` inside `<details class="text-language-reference">` so `aria-describedby` and existing DOM queries remain intact.
    - **Implementation:**
      1. In `index.html` (lines 1214–1222): update `#textProgramHelp` and companion paragraphs to include:
         - **Drivetrain & Waypoint Navigation:** `drivetrain left=A right=D wheel_dia=6.5 track=14.0`, `drive forward 20 cm`, `turn right 90 deg`, `navigate to x 50 y 30 at 40`.
         - **Audio, Cues, Voice & Synth Sweeps:** `play note`, `play synth`, `play synth square from 440 to 880 for 0.3`, `tone`, `play melody`, `play cue ready`, `say "ready"` / `speak "warning"`, optional `at <0-100>%` volume, `sound 0 wait`, `stop sound`.
         - **LCD Text & Image Banks:** `display line 1 "..."`, `display clear`, `images <robot_eyes|dashboard|radar|lion|cat|oiia|timer|reaction>`, `display image <0-31|neutral|happy|blink|alert|clear>`.
         - **Sensors, TriLED Outputs & Beacon:** `output 1 red`, `beacon <green|yellow|red|off|ok|caution|alert>`, `sensor-led 1 on`, `sensor-gain 1 S1`, and sensor predicates (`distance`, `button`, `light`, `light2`, `lightdiff`, `color`).
         - **Math, Arrays, Procedures, Threads & Events:** `abs`, `min`, `max`, `clamp`, `sin`, `cos`, `sqrt`, `log2`, `pow`, `array`, `Const`, `procedure` / `call` / `return`, `loop:` / `break` / `continue`, `thread <name>:` / `wait for thread <name>` / `stop thread` / `stop all threads`, and `when started:` / `when button(1) pressed:` / `when distance(2) < 150:` / `when sound > 60:` / `every 1.0 seconds:`.
    - **Verify:** `node --test tests/webpage-integration.test.js`
  - [ ] **Task 91.2 — Add 1-Click Runnable KinexBasic Examples to Studio UI (`index.html`, `js/programming.js`, `tests/webpage-integration.test.js`)** — *Suggested Model: **Switch to Gemini Carbon (Code-Heavy UI & State Wiring)***
    - **Goal:** Add 4 self-contained, 1-click loadable KinexBasic example programs inside `<details class="text-language-reference">` (and/or the Library menu) that load directly into the KinexBasic editor and sync with Blockly/SFC (touch only these 3 files).
    - **Implementation:**
      1. In `index.html` (inside `<details class="text-language-reference">` right after line 1222): add a compact **"Load Runnable Example:"** button bar with `data-kbas-example="<id>"` buttons for:
         - `obstacle-nav` (*Ultrasonic Drivetrain Patrol*: `drivetrain`, `drive`, `turn`, `if distance(1) < 150:`, `beacon`)
         - `event-threads` (*Concurrent Threads & Events*: `when started:`, `when button(1) pressed:`, `every 1.0 seconds:`, `thread`)
         - `eyes-audio` (*LCD Robot Eyes & Synth Audio*: `images robot_eyes`, `display image`, `play synth`, `play cue`, `say`)
         - `state-switch` (*Switch/Case & Array State Machine*: `array`, `Switch`/`Case`, `Wait Until`)
      2. In `js/programming.js`: define the `BUILTIN_KBAS_EXAMPLES` map, wire click listeners on `[data-kbas-example]` buttons that switch to `'text'` mode (if not already in text mode), populate `textProgramEditor.value` and `programNameInput.value`, trigger `updateCodeGutter()` / `updateCodeHighlighting()` / `renderSfcPreview()`, and call `setProgramStatus(...)`.
      3. Add an integration test in `tests/webpage-integration.test.js` verifying the example buttons exist in `index.html` and each built-in example parses and compiles cleanly with `KnexTextProgramming.compileToXml()`.
    - **Verify:** `node --test tests/webpage-integration.test.js`

- [ ] **Milestone 92 — Formal EBNF Grammar Sync, Parser ↔ Autocomplete Parity Gate & Asset Sync (`docs/grammar_text_dsl.ebnf`, `tests/text-runtime.test.js`, `tools/`):**
  - [ ] **Task 92.1 — Sync `docs/grammar_text_dsl.ebnf` with `js/text-parser-commands.js` & `js/text-programming.js` (`docs/grammar_text_dsl.ebnf`)** — *Suggested Model: **Gemini Hydrogen***
    - **Goal:** Bring the formal EBNF specification into 100% alignment with the implemented KinexBasic parser (touch only `docs/grammar_text_dsl.ebnf`).
    - **Implementation:**
      1. In `docs/grammar_text_dsl.ebnf`:
         - Update `event_trigger` (lines 31–34) to include `"sound", ( ">" | ">=" | "<" | "<=" | "==" | "!=" ), number`.
         - Update `drivetrain_stmt` (lines 66–68) to add `"drivetrain", ...` and `"navigate", [ "to" ], "x", expr, "y", expr, [ "cm" ], [ "at", expr ]`, and remove unimplemented `"steer"`.
         - Update `sensor_hw_stmt` (lines 78–80) to include `sensor-led`, `sensor-gain`, and `beacon` (`[ "set" ], [ "robot" ], "beacon", [ "status" ], [ "to" | "=" ], identifier`).
         - Update `display_stmt` (lines 90–92) to include `"images", identifier` and `"display", "image", ( integer | identifier | "clear" )`.
         - Update `sound_stmt` (lines 95–100) to include optional `"play"`, `"at", integer, "%"` volume modifiers, waveform sweeps (`"synth", waveform, "from", number, "to", number, "for", number`), `"cue", identifier`, and `( "say" | "speak" ), string`.
         - Add `thread_ctrl_stmt` (`"stop", "thread" | "stop", "all", "threads" | ( "wait", "for", [ "thread" ] | "join", [ "thread" ] ), identifier`), `"return"`, and `math_fn_expr` (`"abs" | "min" | "max" | "clamp" | "sin" | "cos" | "sqrt" | "log2" | "pow"`).
    - **Verify:** `node --test tests/dsl-conformance.test.js`
  - [ ] **Task 92.2 — Add Automated Parser ↔ Autocomplete Parity Test (`tests/text-runtime.test.js`)** — *Suggested Model: **Switch to Gemini Carbon (Code-Heavy AST Conformance Test)***
    - **Goal:** Prevent future drift between `js/text-parser-commands.js` and `js/text-runtime.js` by asserting that every standalone command completion parses cleanly in `KnexTextProgramming` (touch only `tests/text-runtime.test.js`).
    - **Implementation:**
      1. In `tests/text-runtime.test.js`: require `../js/text-programming.js`.
      2. Add a test `'every standalone command in KnexTextRuntime.completions parses cleanly'` that iterates over `KnexTextRuntime.completions`, skips block headers/closers/indented-context-only tokens (`:` suffix, `If `, `ElseIf `, `Else`, `End*`, `For `, `While `, `Repeat `, `Switch `, `Case `, `Default`, `Procedure `, `break`, `continue`, `return`, `stop thread`) and variable-dependent expressions (or prepends `array values[4]\nset speed = 30\nset count = 3\nset dist = 100\nset raw_val = 50\n`), and asserts `KnexTextProgramming.parse(snippet)` succeeds without throwing.
    - **Verify:** `node --test tests/text-runtime.test.js`
  - [ ] **Task 92.3 — Phase 35 Web/ESP32 Asset Sync & Full Unified Test Gate (`tools/sync_web_assets.py`, `tools/build_esp32_web_fs.py`, `tools/test_all.py`)** — *Suggested Model: **Gemini Hydrogen***
    - **Goal:** Synchronize updated `index.html`, `js/`, and `docs/` into `python/knexflow_library/web/`, `android/app/src/main/assets/web/`, and the ESP32-S3 LittleFS partition, and pass the full test suite.
    - **Implementation:**
      1. Run `python tools/sync_web_assets.py` and `python tools/build_esp32_web_fs.py`.
      2. Run `python tools/test_all.py` and `git status -sb` to confirm 0 failures and a clean working tree.
    - **Verify:** `python tools/sync_web_assets.py --check && python tools/build_esp32_web_fs.py --check && python tools/test_all.py`

*All earlier phases through **Phase 32 (Milestones 0–86)** are complete and archived in Section 7.*

---

## 3. Open Investigations & On-Hold Items

- **`[INVESTIGATION — Standalone Enhancement]` Differential Sensing & Dynamic Ambient Tare (`lightdiff` & Startup Calibrations):**
  - **Context:** Prevent standalone line followers and optical sensors from failing when transitioning from USB desk tethering to classroom floors with variable ambient sunlight or fluorescent flicker.
  - **Proposed Architecture:**
    - Provide prebuilt KinexBasic and Blockly macros for automatic differential sensing via native `lightdiff(port)` token (`0x08 0x50..0x55`), which naturally cancels out common-mode ambient lighting drift across dual phototransistors.
    - Standardize a 100 ms dynamic baseline tare routine (`set baseline = light(port)`) at program start to establish relative thresholds without hardcoded constants.

- **`[INVESTIGATION — Studio / Teleop Enhancement]` Host-Tethered Natural Voice Control ("Go", "Stop", "Turn") via Web Speech API & Python:**
  - **Context:** True natural language voice recognition of spoken commands offloaded to the host PC/laptop microphone, bypassing microcontroller DSP and memory constraints completely.
  - **Proposed Architecture:**
    - Integrate a voice command toggle in the Web Studio Live Dock leveraging the browser's native **Web Speech API** (`webkitSpeechRecognition` / `SpeechRecognition`) or Python SDK keyword listener.
    - Directly maps recognized speech tokens (`"go"`, `"stop"`, `"forward"`, `"reverse"`, `"turn left"`, `"turn right"`, `"speed up"`, `"slow down"`) into sub-10 ms USB HID reports (`'II'` direct motor drive, `'CB'` + zero-speed `'II'` emergency stop). Fully hands-free operation with zero microcontroller overhead.

- **`[INVESTIGATION — ESP32-S3 Edge Hardware]` On-Board ESP-SR Offline Voice Command Recognition (`WakeNet` + `MultiNet` + I2S Mic):**
  - **Context:** While the K'NEX Port 7 microphone streams at 50 Hz (sufficient for volume/clap/cadence triggers, too slow for speech), the ESP32-S3-N16R8 has SIMD/PIE instructions, 8 MB Octal PSRAM, and 16 MB Flash capable of running Espressif **ESP-SR** offline command recognition directly on-chip.
  - **Proposed Architecture:** Pair an external I2S MEMS microphone (e.g., `INMP441`, 16 kHz PCM) with ESP-SR `WakeNet`/`MultiNet` to map spoken commands (`"go"`, `"stop"`, `"turn left"`, `"turn right"`) directly into local USB-Host `'II'`/`'CB'` HID reports with zero PC or internet connection.

- **`[INVESTIGATION — ESP32-S3 Edge Hardware]` DVP Camera MJPEG Streaming & Edge Vision (ESP32-S3-N16R8 CAM):**
  - **Context:** ESP32-S3-N16R8 boards equipped with a DVP camera connector and 8 MB Octal PSRAM can capture and buffer camera frames alongside `EspUsbHost`.
  - **Proposed Architecture:** Stream live MJPEG video over Wi-Fi into the Web Studio Dock for FPV teleoperation, or run lightweight on-board color-blob / line-centroid / AprilTag detection feeding `'II'` motor control reports.

- **`[INVESTIGATION — Mitigated]` Motor A Incident:**
  - Mitigated via mandatory preflight checks and explicit motor safety stops; hardware root cause remains unconfirmed (see Milestone 49 physical validation and operational constraints).

- **`[INVESTIGATION — Requires Authorization]` ISD2130 Single-Entry Historical Payload:**
  - Automated multi-note and multi-asset ISD2130 ADPCM sound banks are verified working on physical hardware (Milestones 54, 56, 57, 20, 52). For the historical repeated-A4 fixture (41,045 bytes; SHA-256 `3674CA2FECF8C87E8FD90574239F386443C789B0E1B165ABC0F441E13540EF25`), ID 0 playback succeeded in a two-entry development program while an earlier single-entry run was inconclusive. Any further raw payload A/B testing requires separate hardware authorization.

- **`[INVESTIGATION — Unverified on Hardware]` Disconnected Ultrasonic Sensor Behavior:**
  - Physical firmware behavior when querying an unplugged ultrasonic distance port in standalone bytecode remains unverified. Browser simulator disconnection supports software UI checks only, not firmware conclusions.

- **`[BLOCKED — Protocol Unsupported]` Stored-Program Bytecode Readback (`Slots 0–9`):**
  - Vendor decompilation and firmware inspection confirmed only slot metadata query (`CP_GetCurrentDownload` / `'MG'`) and host-to-controller upload (`CP_Download_ControlProgram` / `'MC'` + `'MD'`). No stored-bytecode readback opcode exists in main MCU firmware. Unknown `'MD'` phases must never be probed against physical hardware.

- **`[ARCHIVED — Branch `origin/feat/studio-field-teleop`]` Standalone Studio Field Teleop Prototype:**
  - Implemented and tested on `origin/feat/studio-field-teleop` (commits `68bf8bb`, `acfda72`), then superseded on `main` by the integrated Dock **2D Virtual Robot Arena** (`js/virtual-arena.js`, Milestone 50) and CAD library (`knexflow_library.cad`).

- **`[SHELVED — Feature Not Viable / Not Currently Needed]` IEC 61131-3 Ladder Diagram (LD) Web Studio UI & Live Transpilation:**
  - **Status:** Shelved per user feedback; UI components and reverse-transpilation hooks removed from Web Studio.
  - **Findings & Technical Impedance:**
    - *Impedance Mismatch:* IEC 61131-3 Ladder Diagrams evaluate cyclic, top-to-bottom scan loops ($50\text{ Hz}$ continuous execution) with latching/unlatching coils and contacts. KinexBasic and Blockly are sequential, event-driven, and procedural (`wait`, `when button pressed`, etc.).
    - *Source Code Mutation Conflict:* Attempting reverse-decompilation and bidirectional synchronization between sequential programs and ladder rungs led to synthetic artifacts (`loop:`, `_alwaystrue == 1` rungs) that clobbered user-authored Blockly and KinexBasic code when switching tabs or loading preset circuits.
    - *Current Resolution:* Ladder Diagram UI (`#ldModeBtn`, `#ldWorkbenchPanel`) and transpilation hooks were completely removed from [`index.html`](index.html) and [`js/programming.js`](js/programming.js). Headless modules (`js/ld-model.js`, `python/knexflow_library/ld_model.py`, `js/ld-transpiler.js`, etc.) and automated test fixtures (`tests/ld-model.test.js`, `tests/python/test_ld_model.py`, etc.) are retained for regression verification.

- **`[EXPLORATORY]` Rich Code Editor (Monaco / CodeMirror) Evaluation:**
  - Evaluate Monaco/CodeMirror integration only if advanced classroom editing needs outweigh zero-dependency offline simplicity and bundle size.

---

## 4. Hardware Safety Constraints

- **Stored Slot Execution (`Slots 0–9`):** Programs uploaded to non-volatile EEPROM/Flash slots `0–9` are started manually by the user on the Control Box membrane keypad. Host start commands (`'CA'`) do not take a slot index and must never be dispatched automatically after a stored-slot upload.
- **Volatile Development Slot Execution (`Slot 255 / 0xFF`):** Interactive 1-click execution and remote audio playback use volatile Development Slot `255` (`upload_dev()`), which stages bytecode and ISD2130 sound data into scratch memory and issues `'CA'` (`CP_Start`) without modifying stored slots `0–9`.
- **Predictable Motion & Preflight Guards:** Physical motor tests require fresh `Stopped` interpreter telemetry and healthy battery voltage (`> 7.0V`) prior to actuation. Compiler passes automatically emit terminal motor safety stops when explicit stop-all blocks are omitted.
- **Loop Bounds & Active Collision Veto:** Bounded loop defaults prevent accidental infinite lockups for novice students. Interactive teleoperation (`knexflow drive`) and the ROS 2 bridge enforce an active ultrasonic collision auto-brake (`< 15.0 cm`) that halts forward velocity while permitting reverse and spin clearance.
- **Bootloader & Production Command Policy:** Main (`'XA'`, `'YA'`, `'YB'`, `'YC'`) and Slave (`'PA'`, `'PB'`) firmware bootloader opcodes and destructive production erase/write commands (`'XB'`, `'XF'`, `'XG'`, `'XI'`, `'XJ'`, `'XK'`, `'XL'`) are documented strictly for architectural reference and must never be transmitted during normal operation or testing.

---

## 5. Validation & Test Health

- **Unified Automated Test Suite (`python tools/test_all.py`):** **958 / 958 tests passing (100% pass rate)**
  - **Node.js Test Suite (`node --test`):** **460 passing tests** across protocol framing, Blockly blocks/generators, KinexBasic lexer/XML compiler/runtime/formatter/linter, offline JS bytecode compiler & symbolic IR, platform/Android/Tauri bridges, ESP32 Web Serial/WebSocket/Web Bluetooth client & on-device audio offload, workspace perspectives & split layout, SFC model/view/stepper, LD model/renderer/transpiler, 2D virtual arena, debugger/telemetry/direct-control/firmware UIs, LCD pixel editor & studio UI, project bundler, audio telemetry / formant voice synthesis, GPU 3D compositor lifecycle optimization, webpage integration, High-DPI canvas scaling, and cross-language DSL conformance.
  - **Python Test Suite (`python -m unittest discover -s tests/python -v`):** **498 passing tests** across compiler parity, symbolic IR, CFG validation, disassembler, audio/ADPCM synthesis, procedural audio cues / voice synthesis, 128×64 LCD graphics, project bundling, hardware visualizers, in-flight debugger, autonomous navigation, 3D CAD viewer & 79100 robotics models, ROS 2 bridge, LD core/transpiler, standalone desktop & PyInstaller build tooling, curriculum notebooks, Dev Slot 255 execution, USB Tethered RPC, session service, ESP32-S3 Serial/TCP/BLE bridge & native C++ `esp32_audio_offload.h` synthesis/ADPCM verification, LittleFS packager & PlatformIO build toolchain, cross-OS HID transport matrix, formatter/linter CLI, acoustic cadence detection, and math lowering.
- **Official Vendor Fixture Parity:** **57 / 57 official `.knexpackage` fixtures** matched byte-for-byte (`tests/fixtures/compiler/`).
- **Physical Hardware Verification Matrix (`VID: 0x2A3A, PID: 0x03E8`):**
  - **Stored Slot 0:** Verified `motor_ab_test`, `closed_loop_button_test`, `obstacle_avoidance_test`, `sound_motion_test`, `sound_obstacle_avoidance`, `lion_mascot`, `WaypointPath`, and `PatrolHoming` (Motor Action 4 origin tare + multi-loop ultrasonic waypoint patrol).
  - **Stored Slot 1:** Verified `motor_rotation_test` (closed-loop 2.0-rotation encoder positioning on Motors A & B with zero overshoot).
  - **Stored Slot 2:** Verified `variable_state_machine` and `AsciiRobotFace` (multi-branch conditional convergence inside continuous loops).
  - **Stored Slot 3:** Verified `OiiaOiiaCat` (16-frame 3D LCD animation + 150 BPM audio + Motor A turntable + TriLED beat pulse).
  - **Stored Slot 4:** Verified `LcdDashboard` (4-screen diagnostic telemetry dashboard with single-button cyclic navigation).
  - **Stored Slot 5:** Verified `ReactionBench` (hardware timer `0x06 0xFA` + PRNG `0x06 0xFB` reaction stopwatch with false-start detection).
  - **Volatile Dev Slot 255 (`0xFF`):** Verified 1-click staging and `'CA'` remote start, ISD2130 speaker playback, ESP32-S3 `AUDIO_STAGE` on-device PSRAM audio synthesis & ISD2130 ADPCM offload (`COM5`, `13,405 B` staged in `1.19s`, `upload_dev` `1.34s` uncached / `0.48s` cached), procedural audio telemetry & robotic voice cues (`examples/standalone_audio_telemetry.kbas`), hardware breakpoint trapping (`'CF'`/`'CH'`) into `Paused` state (`state=2`), Packet 3 thread PC reporting, single-stepping (`'CC'`), live RAM variable injection (`'CG'`), resume (`'CE'`), halt (`'CB'`), and multi-level playback volume control with zero-flash ISD2130 ADPCM sound asset deduplication.
  - **Passive & Factory Probes:** Verified 50 Hz Port 7 microphone (`data[50..51]`), 4-button membrane keypad (`data[54] ^ 0x0F`), `'XC'` serial query, `'XD'`/`'XE'` self-tests, and `'XH'` Port 2 ultrasonic EEPROM calibration table extraction.

---

## 6. Architectural Reference: Standalone Smart Lowering vs. USB Tethered Mode

While the standalone PIC16F1527 microcontroller has fixed architectural constraints (16 float variable registers, shallow call stack, and no pointer indirection opcodes), K'NEX Flow unlocks advanced programming features through **USB Tethered Hardware Mode (`box.run_tethered()`)** and **Compiler Smart Lowering**:

| Language Feature | Standalone Brick Hardware Limit | Execution in USB Tethered RPC Mode | Execution on Standalone Brick via Smart Lowering |
| :--- | :--- | :--- | :--- |
| **Dynamic Array Indexing (`arr[i]`)** | Fixed 4-bit register addressing; no pointer indirection opcodes. | **Host RAM Execution:** Unbounded arrays, 2D grids, and pathfinding queues live in host memory while streaming 50 Hz motor/LED packets over USB. | **Switch-Ladder Lowering (`Task 53.8`):** For arrays $N \le 8$, the compiler synthesizes a nested `if/else` decision dispatch tree across indices $0 \dots N-1$. |
| **String Variables & Formatting** | Registers are strictly 32-bit IEEE 754 floats; no string heap. | **Real-Time LCD Streaming:** Host formats dynamic strings and streams `'HA'`..`'HD'` LCD packets to the physical screen. | **Tokenized LCD Buffers (`Task 29.1`):** Compiler embeds formatted string templates using native firmware sensor tokens (`{distance(1)}`, `{var5}`). |
| **Trigonometry (`sin`, `cos`, `atan2`)** | Firmware RPN evaluator lacks trig opcodes; Taylor series overflows stack. | **Host 64-Bit Float Math:** Host computes exact IEEE 754 trig (`atan2`, `hypot`, PID odometry) and streams wheel velocity vectors $(v_L, v_R)$. | **Constant Folding & LUT Lowering (`Task 54.2`):** Compile-time evaluation for literal angles; discrete precomputed lookup table lowered to switch cases for runtime angles. |
| **Non-Linear Math (`sqrt`, `pow`, `log2`)** | Firmware RPN evaluator only exposes `+`, `-`, `*`, `/`, and negate (`0x01`..`0x05`). | **Host 64-Bit Float Math:** Host evaluates `math.sqrt`, `math.pow`, `math.log2` natively in double precision. | **Heron, RPN Tree & Padé Lowering (`Tasks 70.1–70.3`):** 4-step unrolled Heron RPN iterations for `sqrt(x)`, binary multiplication trees / decision trees for `pow(b, e)`, and 4-stage range reduction + Padé rational approximant for `log2(x)` with 0 loops and $\le 1$ shared scratch register (`_math_tmp`). |
| **Recursive Procedures (`def fn(n):`)** | Shallow hardware subroutine return stack without stack frames. | **Host Call Stack:** Arbitrary recursion executes on the host CPU while interacting with physical actuators and sensors at each step. | **Tail-Call Optimization (`Task 54.2`):** Self-tail-recursive procedures transpile into bounded iterative `while` loops with parameter register updates. |

---

## 7. Completed Milestone Log

### 7.1 Foundation: Official Fixture Capture & Pure-Python Compiler Parity (Phase 0 / Milestone 0)

#### Phase 0 — Official Vendor Fixture Capture, Compiler Parity & Core CLI Tooling (Milestone 0)

- [x] **Milestone 0 — Official Vendor Fixture Capture, Bytecode Compiler Parity & Core Hardware Validation (`tests/fixtures/compiler/`, `python/knexflow_library/`):**
  - [x] **Task 0.1 — Motor-Free Wait Fixture Capture:** Captured official `program start → wait 1 → stop` fixture and verified deterministic bytecode outside volatile timestamp offsets `65–70` ([`tests/fixtures/compiler/README.md`](./tests/fixtures/compiler/README.md)).
  - [x] **Task 0.2 — Fixture Manifest & Digest Assertions:** Added official fixture metadata, timestamp notes, header assertions, and SHA-256 bytecode digest verification.
  - [x] **Task 0.3 — Linear Wait Bytecode Emission:** Implemented 136-byte header construction, float wait RPN emission, reverse compile IDs, optional stop-all, and normal-stop emission.
  - [x] **Task 0.4 — Initial Subset Parity & Input Validation:** Verified exact byte parity with official wait fixture and explicit rejection of unsupported blocks, XML DTD/entities, and invalid expressions.
  - [x] **Task 0.5 — Constant-Speed Motor Forward Fixture (`Port A, 30%`):** Captured official fixture and implemented Opcode `0x09 SET_MOTORS` constant-speed encoding and motor header requirement bits.
  - [x] **Task 0.6 — Constant-Speed Motor Reverse Fixture (`Port D, 55%`):** Captured and verified byte-exact parity for reverse direction and Port D header flags.
  - [x] **Task 0.7 — Motor Port & Speed Boundary Fixtures (`Port B 1%`, `Port C 100%`):** Verified all motor ports and speed endpoints (`1–100%`) with rejection tests for out-of-range speeds (`0`, `101`) and invalid ports.
  - [x] **Task 0.8 — RPN Arithmetic Expression Compiler:** Captured official arithmetic fixture and implemented `+`, `-`, `*`, `/`, unary minus, and parentheses matching decompiled vendor precedence rules.
  - [x] **Task 0.9 — Single-Motor Encoder Rotations (`Port A Reverse, 2 Rotations`):** Captured official fixture and implemented rotation action (`3`), completion wait mask, and compiler-inserted terminal safety stops.
  - [x] **Task 0.10 — Coordinated Motor Pairs (`A+D Rotations`, `B+C Continuous`):** Captured official fixtures and implemented independent pair directions/speeds, dual completion masks, and distinct-port validation.
  - [x] **Task 0.11 — Bounded Repeat Loop Expansion (`knex_repeat`):** Captured repeat-2 fixture and implemented linear body unrolling prior to reverse compile ID assignment (capped at `1–100` repeats, depth `8`, `250` max blocks).
  - [x] **Task 0.12 — Numeric Conditional Branching (`knex_if_variable`):** Captured 5 official fixtures covering `then`-only, `then`/`else`, implicit false paths, shared continuations, and motor branches with explicit stop-all continuations.
  - [x] **Task 0.13 — Runtime Variable Assignment & Conditional Read:** Captured official fixture for `MAKE` (`0x0D`) variable assignment followed by conditional comparison.
  - [x] **Task 0.14 — Multi-Variable Allocation & Reassignment:** Captured and matched fixtures for multiple distinct variables and same-variable overwrite.
  - [x] **Task 0.15 — Variable Arithmetic & Self-Increment (`count = count + 1`):** Captured and matched fixtures for two-variable comparisons and arithmetic variable reads.
  - [x] **Task 0.16 — Ultrasonic Distance Sensor Conditional (`Port 1`):** Captured official distance predicate fixture (`0x08`, `port - 1`), sensor ID `1` header byte (`offset 31 + port`), and `0–2500 mm` range check.
  - [x] **Task 0.17 — Distance Predicate with Arithmetic Threshold (`Port 4, >= 100 + 20`):** Verified multi-port indexing, `>=` operator enum, and arithmetic threshold expressions.
  - [x] **Task 0.18 — Distance Predicate with Variable Threshold (`Port 2, limit`):** Verified variable reads inside sensor threshold expressions.
  - [x] **Task 0.19 — Distance Upper-Bound & Port 6 Fixture (`Port 6, <= 2500`):** Verified maximum sensor port index and `<=` comparison enum.
  - [x] **Task 0.20 — Distance Inequality Fixture (`Port 3, != 0`):** Verified `!=` comparison operator and Port 3 encoding.
  - [x] **Task 0.21 — Distance Equality Fixture (`Port 1, ==`):** Verified `==` comparison operator enum.
  - [x] **Task 0.22 — Distance Greater-Than Fixture (`Port 5, >`):** Verified Port 5 sensor metadata and `>` operator.
  - [x] **Task 0.23 — Distance Variable-Plus-Offset Fixture (`Port 2, limit + 20`):** Verified compound variable arithmetic in sensor thresholds.
  - [x] **Task 0.24 — Distance Shared Continuation Layout (`Port 3`):** Verified branch convergence and forward jump fixups for sensor conditionals.
  - [x] **Task 0.25 — Distance Conditional with Constant-Speed Motor Branch:** Verified combined motor + sensor header metadata and mandatory terminal stop-all enforcement.
  - [x] **Task 0.26 — Distance Conditional with Then-Branch Motor Rotation:** Verified per-port rotation completion masks inside conditional `then` branches.
  - [x] **Task 0.27 — Distance Conditional with Else-Branch Motor Rotation (`Port D`):** Verified `else`-branch rotation encoding and Port D metadata.
  - [x] **Task 0.28 — Distance Conditional with Coordinated Pair Rotations (`A+D`):** Verified dual-motor completion bits inside conditional branches.
  - [x] **Task 0.29 — Distance Conditional with Continuous Coordinated Pair (`B+C`):** Verified continuous pair branch linking to shared stop-all continuation.
  - [x] **Task 0.30 — Distance Conditional with Rotation Followed by Wait (`Port B`):** Verified multi-step branch chaining after rotation completion.
  - [x] **Task 0.31 — Dual-Branch Single-Motor Rotations Fixture:** Verified independent motor rotations in both `then` and `else` branches.
  - [x] **Task 0.32 — Coordinated Rotations Branch Parity Verification:** Confirmed exact byte parity for dual-port power and completion masks.
  - [x] **Task 0.33 — Continuous Coordinated Branch Safety Verification:** Confirmed shared stop-all continuation requirements for continuous pair branches.
  - [x] **Task 0.34 — Intra-Branch Post-Rotation Link Verification:** Confirmed instruction linking between rotations and subsequent branch actions.
  - [x] **Task 0.35 — Conditional Motor Rejection & Metadata Suite:** Added full rejection test coverage for missing terminal stop-all and duplicate motor pair ports across conditional fixtures.
  - [x] **Task 0.36 — Push-Button Sensor Predicate Support (`knex_if_boolean`):** Captured and matched 4 official fixtures for `button(1..6) == / != 0|1` (`0x08` with `0x60 + port - 1` and sensor ID `3` header metadata).
  - [x] **Task 0.37 — TriLED Output Channel Support (`knex_output_value`):** Captured and matched 4 official fixtures for channels `0` and `1` (`off`, `red`, `green`, `yellow`, `notset`, Opcode `0x08` SetOutputs, and header bytes `48 + ch = 0x20`).
  - [x] **Task 0.38 — Optical Sensor LED & Gain Configuration (`knex_sensor_led`, `knex_sensor_gain`):** Captured and matched 4 official fixtures for ports `1–6` (`gains 0..2` in bits `0–1`, `LED ON/OFF` in bit `7` at header `56 + port - 1`, sensor ID `2` at `31 + port`, zero bytecode opcodes emitted).
  - [x] **Task 0.39 — 4-Line LCD Text Display & Clear (`knex_display_text`, `knex_display_clear`):** Captured and matched 4 official fixtures for Opcode `0x0F` (`0x00` clear, `0x04` line count with UTF-16BE string segments up to 120 chars) and added `box.display_text()` / `box.display_clear()`.
  - [x] **Task 0.40 — Bounded Flowchart While Loops (`knex_while`):** Captured and matched 4 official fixtures modeling vendor Pass 2 `CompileImage.cs` expansion (`0x0E DECISION` + `0x89` false-branch exit safety stop goto fixups) and added `box.while_loop()`.
  - [x] **Task 0.41 — Multi-Chart Named Procedures (`knex_procedure_def`, `knex_procedure_call`):** Captured and matched 4 official fixtures for `0x02 PROCEDURE_START`, `0x06 RETURN_FROM_SUB`, and `0x05 GOSUB` with 16-bit target address fixups and repeat expressions; added `box.procedure()` and `box.call()`. Completed 100% block coverage of official vendor `supportedBlocks`.
  - [x] **Task 0.42 — Hardware Digital Twin Visual Submodule (`knexflow_library.visual`):** Added zero-dependency SVG (`render_svg`), standalone HTML5 (`render_html`), and ANSI/Unicode terminal dashboard (`render_dashboard`) representations of the Control Box, 4 motors, 2 TriLEDs, 4-line LCD, and 6 sensors.
  - [x] **Task 0.43 — Sound Directory Packaging & Interactive HTML5 Timeline Player (`packages.py`, `visual/timeline.py`):** Implemented 131,072-byte `soundArea` builder/parser with 24-bit checksum parity (`0x1D8A`) and stepped execution timeline simulation with interactive browser scrubber.
  - [x] **Task 0.44 — `.knexsound` Archive Bundles & USB HID Telemetry Replay Bridge (`visual/telemetry_replay.py`):** Added SHA-256 verified `.knexsound` zip bundles and `TelemetryDecoder` decoding USB HID Packet types `0–3` into replayable `Timeline` sessions.
  - [x] **Task 0.45 — Automated Telemetry Anomaly & Diagnostic Report Generator (`visual/diagnostics.py`):** Added offline Markdown, ASCII, and HTML5 diagnostic reporting detecting motor stalls, low battery (`< 7.0V`), power drops, and non-zero interpreter stop codes.
  - [x] **Task 0.46 — 12-TET Tone Synthesis, Web Audio Preview & Bytecode Disassembler (`audio.py`, `disassembler.py`):** Added 12-TET note/melody WAV generation, Web Audio timeline synthesizer, and p-code bytecode disassembler (`disassemble_bytecode`, `disassemble_program`).
  - [x] **Task 0.47 — Modular CLI Dispatcher (`python -m knexflow_library` / `knexflow`):** Added `disasm`, `sounds`, `visualize`, `diagnostics`, `backup`, and `upload` CLI subcommands with unit tests in `tests/python/test_knexflow_cli.py`.
  - [x] **Task 0.48 — Safe Passive Hardware Probe (`probe.py`, `knexflow probe`):** Implemented read-only USB HID telemetry probe (`0x49 0x42 0x01` stream enable → capture presence/battery/state → `0x49 0x42 0x00` disable) without starting programs or actuating motors.
  - [x] **Task 0.49 — Native Windows `PyWinUsbTransport` & Physical Motor A+B Preflight Validation:** Implemented `pywinusb` fallback transport and physically validated `examples/motor_ab_test.py` on Stored Slot 0 (paired Motors A+B at 30% for 1.0s + LCD status banners).
  - [x] **Task 0.50 — Physical Validation of Closed-Loop Encoder Motor Rotations (`Slot 1`):** Uploaded `examples/motor_rotation_test.py` to Stored Slot 1 and verified exact 2.0-rotation positioning on Motors A and B with zero overshoot.
  - [x] **Task 0.51 — Real-Time Live Sensor Monitor (`monitor.py`, `knexflow monitor`):** Added live sensor streaming with calibrated active-low push button (`< 32768 = PRESSED`), ultrasonic mm interpolation (`173–14251 raw → 30–2500 mm`), and light %; physically validated with push button on Port 1.
  - [x] **Task 0.52 — Physical Validation of Reactive Closed-Loop Button Trigger (`Slot 0`):** Uploaded `examples/closed_loop_button_test.py` and verified physical Port 1 button wait, LCD transition, and sequential 2-rotation motor actuation.
  - [x] **Task 0.53 — Physical Validation of Continuous Ultrasonic Obstacle Avoidance (`Slot 0`):** Uploaded `examples/obstacle_avoidance_test.py` and verified native backward-goto (`0x80`) loop execution, `< 200 mm` Port 2 ultrasonic obstacle detection, 1.5-rotation reverse maneuver, and Port 1 push-button safety halt.
  - [x] **Task 0.54 — Physical Validation of Onboard ISD2130 Speaker Audio + Synchronized Motion (`Slot 0`):** Uploaded `examples/sound_motion_test.py` (41,085-byte compressed sound area + Opcode `0x0A OUTPUT_SOUND`) and verified melodic chime playback through the physical Control Box speaker followed by synchronized 2.0-rotation motor motion.
  - [x] **Task 0.55 — Interactive Keyboard Teleoperation CLI (`drive.py`, `knexflow drive`):** Added low-latency `W/A/S/D/Space` terminal driving over USB HID (`0x49 0x49 SetMotorValue`) with live ASCII HUD, battery voltage, and sensor readouts.
  - [x] **Task 0.56 — Physical Validation of Multi-Sound Ultrasonic Obstacle Avoidance (`Slot 0`):** Uploaded `examples/sound_obstacle_avoidance.py` (`robot_sounds.knexsound`, 3,804 bytes) and verified startup chime (Sound 1) and obstacle alert chime (Sound 0) during autonomous roaming on hardware.
  - [x] **Task 0.57 — Automated Tone-to-ISD2130 ADPCM Hardware Compilation Pipeline (`audio_compiler.py`):** Automated synthesis of `box.play_note()`, `box.tone()`, `box.beep()`, and `box.play_melody()` into cached 8 kHz WAVs, Nuvoton ISD2130 ADPCM compression, 131,072-byte `soundArea` assembly, and native Opcode `0x0A` emission via `box.compile(hardware_sound=True)`.

### 7.2 Ecosystem, Hardware Frontiers, Architecture Refactoring & Language Evolution (Phases 1–12 / Milestones 1–56)

#### Phase 1 — Core Runtime, Hardware Peripherals, Web Studio Server & SFC Decoupling (Milestones 1–23)

- [x] **Milestone 1 — Active Ultrasonic Collision Auto-Brake in `knexflow drive` (`drive.py`):** Added real-time Port 2 proximity guard (`< 15.0 cm` default) automatically intercepting forward drive while permitting reverse/spin clearance, `[B]` toggle, and `[T]` TriLED cycling (`0x49 0x4A SetOutputValue`). Commit `834873f`.
- [x] **Milestone 2 — Multi-Mode Interactive Robot Menu on Hardware (`examples/multi_mode_menu.py`):** Built and verified a 3-mode embedded application (Roam, Sentry Guard, Dance Jukebox) with 6 ISD2130 sound assets and single-button LCD menu cycling on physical hardware. Commit `ff5c7fc`.
- [x] **Milestone 3 — Unified Continuous Loop & Reactive Sensor Context Managers (`box.py`, `compiler.py`):** Added `with box.loop_forever():`, `if_distance()`, `if_button()`, `if_condition()`, `else_branch()`, `break_loop()`, and `continue_loop()` compiling to native `0x80` back-edges without bounded unrolling.
- [x] **Milestone 4 — 16-Thread Parallel Flowchart Support (`box.thread()`, `compiler_charts.py`):** Reverse-engineered the 32-byte thread entry table (`control[0:32]`) and implemented `0x01 THREAD_START`, `0x03 STOP_THREAD`, and `0x04 STOP_ALL_THREADS` across compiler and disassembler (`examples/multithread_patrol_robot.py`).
- [x] **Milestone 5 — Runtime Variable Arithmetic & Sensor Math (`box.set_var()`, `inc_var()`, `dec_var()`):** Enabled sensor reads (`distance(P)`, `button(P)`) inside general RPN arithmetic and `0x0D MAKE` assignments across all chart modes (`examples/variable_state_machine.py`).
- [x] **Milestone 6 — Hardware Runtime Timer (`0x06 0xFA`) & PRNG (`0x06 0xFB`) Tokens:** Implemented `elapsed_time()` / `timer()` and `random()` in expressions, disassembler, and `KnexBox` (`reset_timer`, `if_timer`, `set_random`, `if_random`); verified on physical Slot 2.
- [x] **Milestone 7 — 128×64 Monochrome Graphic LCD & GIF Animation Pipeline (`image.py`, `knexflow anim`):** Implemented 8-band × 128-column bitmap encoding (32 frames in 32 KB `imageArea`), Floyd-Steinberg GIF dithering, procedural drawing, and Opcode `0x0B OUTPUT_IMAGE`. Commit `50d700b`.
- [x] **Milestone 8 — Expressive ASCII Robot Face & Compiler CFG Convergence Fix (`compiler.py`):** Fixed duplicate convergence-node compilation in `_compile_while_chart` that caused dangling `0x0000` jumps (`Stop Code 6`) on sequential `if` blocks inside loops; verified on physical Slot 2. Commit `db26f28`.
- [x] **Milestone 9 — OIIA Spinning Cat 3D LCD Animation & Synced Audio (`examples/oiia_spinning_cat.py`):** Implemented 16-frame 3D rotating cat head generator and 150 BPM melody hook synced with Motor A turntable and TriLED beat pulse on physical Slot 3. Commit `3df2f18`.
- [x] **Milestone 10 — 4-Screen LCD Telemetry & Diagnostic Dashboard (`examples/lcd_dashboard.py`):** Built 4-page graphical diagnostic dashboard (Battery, Radar Scope, Motor Quadrant Test, Mascot) on physical Slot 4. Commit `304aead`.
- [x] **Milestone 11 — Hardware Precision Stopwatch & Reaction Benchmark (`examples/reaction_stopwatch.py`):** Built millisecond reaction benchmark using `0x06 0xFA` timer and `0x06 0xFB` random countdown with false-start detection on physical Slot 5. Commit `28ea3ca`.
- [x] **Milestone 12 — Standalone Python Text Parser & CLI Compiler (`parser.py`, `knexflow compile`):** Added pure-Python text DSL parser (`KnexBox.from_text()`, `parse_text()`, `compile_text()`) with 4-space indentation, procedures, threads, loops, sound, and LCD commands. Commits `a27493e`, `80a2bbe`, `e71a0ff`.
- [x] **Milestone 13 — Cross-Platform Local Web Studio Server (`studio.py`, `knexflow studio`):** Replaced legacy Windows-only `server.ps1` with a zero-dependency Python HTTP and SSE telemetry server (`/api/compile`, `/api/status`, `/api/telemetry`, `/api/upload`, `/api/ping`, `/api/emergency-stop`, `/api/info`).
- [x] **Milestone 14 — Dual-Mode WebHID / Studio Proxy Client & Gamepad Teleop (`js/studio-client.js`, `js/teleop-controller.js`):** Connected Web Studio to `/api/telemetry` SSE and `/api/drive` with automatic fallback from WebHID to Studio HTTP proxy and added HTML5 Gamepad/D-pad teleop overlay.
- [x] **Milestone 15 — Visual Waveform Synthesizer & Retro Sound Effect Studio (`synth.py`, `js/audio-synth.js`, `knexflow synth`):** Built ADSR/LFO/bitcrushing procedural 8-bit synthesizer with 8 retro presets, ASCII/Canvas oscilloscope and FFT spectrogram visualizers, `.knexsound` bank export, and 1-click slot flash.
- [x] **Milestone 16 — High-Level Differential Navigation & Control Structure Parity (`kinematics.py`, `parser.py`):** Added `wait_until`, `repeat_until`, `elif`, `for_range`, `switch/case`, BASIC-to-indentation normalizer, universal comments (`#`, `//`, `'`, `REM`), `drive_distance`, `turn_degrees`, `pivot_turn`, `steer`, `line_follower`, `wall_follower`, and `obstacle_avoidance`.
- [x] **Milestone 17 — VEX-Aligned Event-Driven Programming (`when_started`, `when_button_pressed`, `when_distance_less_than`, `every`):** Added decorator and context-manager event handlers across Python SDK and JS/Python text compilers lowering to debounced concurrent background threads.
- [x] **Milestone 18 — Educational Robotics Device Abstraction Layer (`knexflow_library.devices`):** Added isolated `Brain`, `Drivetrain`, `Motor`, `Bumper`, `DistanceSensor`, and `TouchLED` classes with metric/imperial unit support (`MM`, `CM`, `INCHES`, `DEGREES`, `TURNS`).
- [x] **Milestone 19 — Blockly Visual Toolbox Expansion & Kinematic Lowering (`js/blocks.js`, `compiler.py`):** Added drivetrain (`knex_drive_distance`, `knex_turn_degrees`), concurrency (`knex_thread_def`, `knex_stop_thread`, `knex_stop_all_threads`), loop (`knex_loop_forever`, `knex_loop_break`, `knex_loop_continue`), LCD image, and sound output blocks across 9 color-coded toolbox categories.
- [x] **Milestone 20 — Official K'NEX Flow Feline Mascot: The Lion 🦁 (`image.py`, `audio.py`, `knexflow mascot`):** Designed 128×64 procedural Lion Mascot portrait and 16-frame roaring animation paired with a multi-harmonic vocal-fold acoustic lion roar model (`generate_lion_roar_wav()`) compiled to ISD2130 ADPCM and verified on physical Slot 0.
- [x] **Milestone 21 — Blockly Visual Audio Synth & Hardware ISD2130 Sound Compilation (`audio_pipeline.py`):** Added `knex_play_synth`, `knex_synth_custom`, `knex_play_note`, `knex_tone`, and `knex_play_melody` Blockly blocks with automatic ADPCM compilation into `soundArea` and Opcode `0x0A` lowering.
- [x] **Milestone 22 — IEC 61131-3 SFC Simultaneous Divergence & Cyclic Loop Tracks (`js/sfc-model.js`, `js/sfc-view.js`):** Upgraded SFC diagrams with `===` AND-divergence/convergence bars for parallel threads, `.sfc-loop-track` loopback indicators, and category-themed step cards.
- [x] **Milestone 23 — Architecture Refactoring Phase 1: SFC Decoupling, Audio Pipeline & Shared Mock DOM:**
  - [x] **Task 23.1 (`tests/helpers/mock-dom.js`):** Consolidated shared DOM mock harness across Node.js test suites.
  - [x] **Task 23.2 (`python/knexflow_library/audio_pipeline.py`):** Extracted audio synth preprocessing and `soundArea` packaging out of `compiler.py`.
  - [x] **Task 23.3 (`js/sfc-model.js`, `js/sfc-view.js`, `tests/sfc-model.test.js`):** Decoupled pure IEC 61131-3 graph generation from DOM rendering, removing 901 lines from `js/programming.js`.

#### Phase 2 — Symbolic Compiler IR & Two-Pass Assembler (Milestone 24)

- [x] **Milestone 24 — Architecture Refactoring Phase 2: Symbolic Compiler IR & Two-Pass Assembler:**
  - [x] **Task 24.1 (`python/knexflow_library/ir.py`):** Implemented `Opcode`, `Label`, `Instruction`, and `ProgramIR`.
  - [x] **Task 24.2 (`python/knexflow_library/codegen.py`):** Implemented two-pass label-resolving assembler (`assemble_ir`, `build_control_program`).
  - [x] **Task 24.3 (`compiler.py`, `tests/python/test_compiler_ir.py`):** Refactored `_compile_numeric_if_chart` to symbolic IR with 100% fixture parity.

#### Phase 3 — Blockly & Storage Repository Decomposition (Milestone 25)

- [x] **Milestone 25 — Architecture Refactoring Phase 3: Blockly & Storage Repository Decomposition:**
  - [x] **Task 25.1 (`js/blocks.js`):** Extracted custom Blockly block definitions out of `js/programming.js`.
  - [x] **Task 25.2 (`js/generators.js`):** Extracted Blockly JavaScript runtime code generators.
  - [x] **Task 25.3 (`js/program-repository.js`, `tests/program-repository.test.js`):** Extracted pure LocalStorage CRUD, draft recovery, and backup validation into `KnexProgramRepository`.

#### Phase 4 — KnexBox Sub-Services, KinexBasic Parity, ROS 2, CAD, Navigation & Hardware Debugger (Milestones 26–42)

- [x] **Milestone 26 — Architecture Refactoring Phase 4: KnexBox Sub-Services & Cross-Language EBNF Conformance:**
  - [x] **Task 26.1 (`python/knexflow_library/builder.py`):** Extracted AST nodes and 14 control-flow/thread/procedure/event context managers from `box.py`.
  - [x] **Task 26.2 (`python/knexflow_library/kinematics.py`):** Extracted differential drive kinematics and dual-channel optical reflectance line following (`light`, `light2`, `lightdiff`, LED, gain `S0`–`S3`).
  - [x] **Task 26.3 (`python/knexflow_library/media.py`):** Extracted LCD animation, mascot, and RTTTL audio helpers from `box.py`.
  - [x] **Task 26.4 (`docs/grammar_text_dsl.ebnf`, `tests/fixtures/dsl_corpus/conformance.json`):** Authored formal EBNF grammar and shared JSON conformance test corpus run identically by Node.js and Python.
- [x] **Milestone 27 — Single-Motor Stop & Multi-Stop Compiler Fix (`compiler_blocks.py`):** Generalized `_normalize_stop_target` to support individual motor stops (`stop motor A..D`) and multiple mid-chart stops across all 5 chart compilers.
- [x] **Milestone 28 — KinexBasic Language Identity & Navigation/Audio Grammar (`js/text-programming.js`, `parser.py`):** Established **KinexBasic** (`.kbas`) identity and unified high-level `drive`, `turn`, `play note`, `play synth`, `tone`, and `play melody` syntax across JS and Python.
- [x] **Milestone 29 — 100% Cross-Language Parity (Sensors in Expressions, Semantic Aliases, Arrays & Switch/Case):**
  - [x] **Task 29.1:** Enabled sensor/token reads (`distance`, `button`, `light`, `light2`, `lightdiff`, `timer()`, `random()`) inside variable assignments, arithmetic expressions, LCD `{...}` string interpolation, and Blockly value blocks.
  - [x] **Task 29.2:** Added natural output/sensor aliases (`set LED output 1 to YELLOW`, `set sensor led 3 to on`, `set sensor-gain 3 to S2`).
  - [x] **Task 29.3:** Added fixed-size array blocks (`knex_array_decl`, `knex_array_set`, `knex_array_get`) and SDK methods (`box.array_decl`, `array_set`, `array_get`).
  - [x] **Task 29.4:** Added multi-way `knex_switch_case` block, SFC 3-way decision tree rendering, and compiler lowering.
  - [x] **Task 29.5:** Completed full round-trip decompilation (`blockChainToText`) for loops, breaks, continues, drivetrain, threads, and LCD images.
- [x] **Milestone 30 — ROS 2 & micro-ROS Educational Bridge (`knexflow_library.ros`, `knexflow ros`):** Implemented isolated ROS 2 message dataclasses, differential drive forward/inverse kinematics, 2nd-order Runge-Kutta midpoint odometry tracker, 250 ms `/cmd_vel` watchdog, `< 15 cm` collision veto, optional native `rclpy` node, and RViz2/Foxglove exporters (`docs/ROS2_EDUCATIONAL_BRIDGE.md`).
- [x] **Milestone 31 — K'NEX Studio 3D CAD Integration (`knexflow_library.cad`, `knexflow cad`):** Implemented digital `.json` chassis parser, Bill of Materials (BOM) and mass calculator, automatic wheel/track/port geometry extractor, and classroom CAD templates (`docs/KNEX_STUDIO_CAD_INTEGRATION.md`).
- [x] **Milestone 32 — Autonomous Waypoint Navigation & 2D PID Path Following (`knexflow_library.navigation`):** Implemented shortest-arc $[-\pi, \pi]$ PID heading controller, `PathNavigator`, `box.navigate_to(x, y)`, `box.follow_path()`, KinexBasic `navigate to x <X> y <Y>`, and Blockly `knex_navigate_waypoint` (`docs/AUTONOMOUS_NAVIGATION.md`).
- [x] **Milestone 33 — Studio Field Teleop Prototype Evaluation (`origin/feat/studio-field-teleop`):** Evaluated standalone field teleop prototype on branch `feat/studio-field-teleop` and archived branch in favor of the integrated Dock 2D Virtual Robot Arena (Milestone 50).
- [x] **Milestone 34 — Port 7 Onboard Microphone & 50 Hz Membrane Keypad Telemetry (`telemetry_replay.py`, `monitor.py`):** Decoded 16-bit Big-Endian electret microphone ADC at Packet 1 offsets `50..51` and 4-button membrane keypad state at offset `54` (`raw ^ 0x0F`: `START=0x01`, `STOP=0x02`, `UP=0x04`, `DOWN=0x08`); verified on hardware with `examples/keypad_motor_macro_controller.py` and `examples/test_waypoint_navigation.py`.
- [x] **Milestone 35 — Embedded Bytecode Microphone (`0x08 0x76`) & Special RPN Token Probing (`examples/probe_firmware_frontiers.py`):** Verified on physical PIC hardware that Opcode `0x08 0x76` (`mic()`) and `0x06 0xFB` (`random()`) execute cleanly and terminate with Stop Code 1 (`Finished normally`).
- [x] **Milestone 36 — Remote In-Flight Debugging Protocol (`CA`–`CH`) & Demuxed USB HID Transport (`debugger.py`, `transport.py`):** Implemented `DemuxedTransport` eliminating telemetry/ACK race conditions and `ControllerDebugger` supporting `Start` (`CA`), `Stop` (`CB`), `SingleStep` (`CC`), `Pause` (`CD`), `Resume` (`CE`), `SetBreakPoints` (`CF`), `SetVariable` (`CG`), and `RunUntilThread` (`CH`); verified live on physical hardware (`examples/test_live_debugger.py`).
- [x] **Milestone 37 — Motor Action 4 (`RotationsResetPosition`) Protocol & Hardware Validation (`drive.py`):** Implemented generalized 64-byte `0x49 0x49` motor action reports (Actions `1–4`) and physically verified Action 4 zero-speed encoder origin reset and bounded closed-loop rotation on Motor A (`examples/verify_frontier2_hardware.py`).
- [x] **Milestone 38 — Frontier Release Consolidation (`v0.9.0-frontiers-verified`):** Merged hardware-verified Milestones 34–37 into `main` with 483/483 passing tests.
- [x] **Milestone 39 — Web Studio In-Flight Debugger & Live PIC RAM Variable Watch (`js/debugger-ui.js`):** Added browser toolbar controls for Pause (`CD`), Resume (`CE`), Single Step (`CC`), and Stop (`CB`), Packet 3 16-thread PC tracker, and live `var5`..`var15` RAM table with real-time `'CG'` float injection; verified on physical hardware (`examples/verify_studio_debugger_hardware.py`).
- [x] **Milestone 40 — Precision Autonomous Waypoint Patrol with Action 4 Homing (`navigation/autonomous.py`):** Combined Action 4 encoder origin taring (`calibrate_origin()`) with multi-loop 4-waypoint planar patrol and closed-loop ultrasonic obstacle hold; verified on physical Stored Slot 0 (`PatrolHoming`).
- [x] **Milestone 41 — Complete Firmware RPN Input Token Mapping (`compiler_expressions.py`, `disassembler.py`):** Probed and mapped all remaining PIC firmware input tokens (`0x08 0x76` `mic()`, `0x08 0x90` `motor_speed()`, `0x08 0xA0` `motor_dir()`, `0x08 0xB0` `output_color()`, `0x08 0x50` `light_diff()`, `0x08 0xC0` `color_range()`, `0x06 0xFC` `token_fc()`) across compiler, disassembler, KinexBasic, and `KnexBox`.
- [x] **Milestone 42 — Hardware Breakpoint Traps (`'CF'`/`'CH'`), Dev Slot 255 Staging & Dual-MCU Firmware Analysis (`debugger.py`, `transport.py`):** Implemented bidirectional `DebugSymbol` PC address mapping, volatile Dev Slot 255 (`0xFF`) upload (`upload_dev()`), and physical hardware breakpoint trapping at exact 16-bit PC addresses; documented dual-MCU (Main + Slave) bootloader and service opcodes from read-only binary inspection.

#### Phase 5 — Compiler 5-Module Split, CFG Validator, Offline Vendoring & Factory Diagnostics (Milestones 43–44)

- [x] **Milestone 43 — Architecture Refactoring Phase 5: Compiler 5-Module Split, CFG Validator, Studio Security & Offline Vendoring:**
  - [x] **Task 43.1 (`compiler.py`, `compiler_blocks.py`, `compiler_expressions.py`, `compiler_flow.py`, `compiler_charts.py`):** Split 3,799-line `compiler.py` into 5 focused modules and unified `_build_program_manifest()`.
  - [x] **Task 43.2 (`validate_bytecode_cfg`):** Added compile-time bytecode disassembly and jump-target boundary validator to `_finalize_manifest()`.
  - [x] **Task 43.3 (`studio.py`, `vendor/`, `tools/test_all.py`, `.gitattributes`):** Hardened loopback CORS/`Host`/`Origin` security, replaced `do_POST` if-chain with `_POST_ROUTES`, vendored all web assets locally in `vendor/`, normalized LF line endings, and added unified test runner `tools/test_all.py`.
- [x] **Milestone 44 — Factory Production Diagnostics & Sensor EEPROM Protocol (`production.py`, `knexflow probe --factory --eeprom`):** Implemented and verified `'XC'` electronic serial number query, `'XD'`/`'XE'` flash and microphone self-tests, and `'XH'` 128-byte ultrasonic sensor EEPROM distance calibration table reader on physical hardware.

#### Phase 6 — Web Studio Frontend Coordinator Decomposition (Milestone 45)

- [x] **Milestone 45 — Architecture Refactoring Phase 6: `js/app.js` Decomposition (2,601L → 5 Modules):**
  - [x] **Task 45.1 (`js/web-audio-runtime.js`):** Extracted 12-TET note frequencies, melodies, and Web Audio synthesis runtime.
  - [x] **Task 45.2 (`js/debugger-ui.js`):** Extracted in-flight hardware debugger UI, Packet 3 thread PC grid, and `'CG'` variable watch.
  - [x] **Task 45.3 (`js/telemetry-ui.js`):** Extracted 50 Hz sensor cards, Port 7 mic VU meter, battery badge, and oscilloscope canvas.
  - [x] **Task 45.4 (`js/direct-control-ui.js`):** Extracted manual motor sliders, sync drive, motion macros, and slot flash modal.
  - [x] **Task 45.5 (`js/app.js`):** Slimmed application coordinator and added 4 dedicated unit test suites.

#### Phase 7 — KinexBasic Compiler Decomposition, Curriculum, Studio 2.0 UI & ESP32-S3 USB-Host Bridge (Milestones 46–49)

- [x] **Milestone 46 — Architecture Refactoring Phase 7: `js/text-programming.js` & Decompiler Decomposition (2,107L → 4 Modules):**
  - [x] **Task 46.1 (`js/text-lexer.js`):** Extracted KinexBasic indentation normalizer, tokenizer, expression evaluator, and condition parser.
  - [x] **Task 46.2 (`js/text-xml-compiler.js`):** Extracted AST-to-Blockly XML compiler and decoupled the `blockChainToText` / `workspaceToText` decompiler from `js/programming.js` (reducing `programming.js` to 1,260 lines).
  - [x] **Task 46.3 (`js/text-runtime.js`, `js/text-programming.js`):** Extracted autocomplete dictionary and runtime evaluator, slimmed `text-programming.js` facade, and added 3 dedicated unit test suites.
- [x] **Milestone 47 — Interactive Classroom Curriculum, Lab Notebooks & WebHID UI Fixes (`docs/curriculum/`, `examples/notebooks/`):** Authored 5 comprehensive Markdown/Jupyter student labs with automated cell-execution verification (`tests/python/test_curriculum_notebooks.py`) and resolved WebHID picker cancellation and sensor card rendering edge cases (`tests/webpage-integration.test.js`).
- [x] **Milestone 48 — K'NEX Flow Studio 2.0 Graphical Interface Overhaul (`index.html`, `css/custom.css`):** Delivered 2-tier responsive telemetry ribbon, collapsible Live Hardware Dock (`#liveHardwareDock`), interactive Virtual Control Box preview (`#virtualControlBoxPreview`), compact single-row IDE Action Bar (`#ideActionBar`), line-numbered code gutter (`#textCodeGutter`), and first-class In-Flight Debugger workbench tab.
- [x] **Milestone 49 — ESP32-S3-N16R8 Dual USB-C Wireless / Serial Bridge & Co-Processor Connection (`firmware/esp32_knex_bridge/`, `python/knexflow_library/esp32.py`, `studio.py`, `js/esp32-client.js`, `tests/`) [Hardware Verified]:**
  - [x] **Task 49.1 — Multi-Transport ESP32 Browser Client (`js/esp32-client.js`, `index.html`):** Added `KnexEsp32Client` supporting Web Serial API (CH343/Native USB with DTR/RTS disabled) and WebSocket transport with a 2,500 ms boot/USB-Host holdoff and 64-byte `TX`/`RX` hex-line framing.
  - [x] **Task 49.2 — Python SDK, CLI & Studio ESP32 Bridge (`python/knexflow_library/esp32.py`, `studio.py`, `__main__.py`):** Added `Esp32SerialTransport`, `Esp32TcpTransport`, `discover_esp32_ports()`, Studio `/api/esp32/ports|connect|disconnect` endpoints, and `knexflow esp32` CLI subcommand.
  - [x] **Task 49.3 — Reference ESP32-S3-N16R8 Firmware (`firmware/esp32_knex_bridge/esp32_knex_bridge.ino`):** Implemented dual USB-C USB-Host HID bridge (`VID: 0x2A3A, PID: 0x03E8` on Native OTG port via `EspUsbHost@2.10.2` `onHIDInput` + `sendHIDVendorOutput`, CH343 UART `115200` baud + optional Wi-Fi TCP `:3333`). Hardware-verified on two ESP32-S3-N16R8 boards (`COM3` & `COM5`) with bridged `USB-OTG` 5V VBUS pads: live K'NEX Control Box probe (`battery_voltage: 8.75V`, `ready_for_upload: true`), Dev Slot `255` verified upload, LCD text display, and ISD2130 audio cue playback.
  - [x] **Task 49.4 — Automated Verification (`tests/esp32-client.test.js`, `tests/python/test_esp32.py`):** Added 6 unit tests covering hex framing, DTR/RTS signal policy, holdoff, Web Serial/WebSocket, and `pyserial` transport, bringing the unified suite to **920 / 920 passing tests (438 Node.js + 482 Python)**.

#### Phase 8 — Interactive 2D Virtual Robot Arena & Physics Digital Twin (Milestone 50)

- [x] **Milestone 50 — Interactive 2D Virtual Robot Arena & Physics Digital Twin (`js/virtual-arena.js`):**
  - [x] **Task 50.1:** Implemented 60 FPS differential drive simulator with ultrasonic raycasting, optical reflectance, tactile bumpers, 5 classroom map presets, drag-and-drop placement, and Studio Dock view toggle.
  - [x] **Task 50.2:** Wired bidirectional 50 Hz Packet 2 motor telemetry synchronization and added 11 unit tests (`tests/virtual-arena.test.js`).
  - [x] **Task 50.3:** Isolated CSS stacking contexts (`z-index`) for `#ideActionBar` dropdown menus and expanded multi-word `stop all motors` grammar.

#### Phase 9 — 4-Motor Quad Drive, Non-Blocking Browser Runner & Dev Slot 255 Execution (Milestones 51–52)

- [x] **Milestone 51 — 4-Motor Quad Drive, Non-Blocking Browser Runner & Bidirectional Motor Gauges:**
  - [x] **Task 51.1 (`js/virtual-arena.js`):** Extended 2D arena kinematics to 4-motor quad drive (Ports A–D) with independent rotation accumulators and HUD readouts.
  - [x] **Task 51.2 (`js/generators.js`, `js/app.js`):** Wired non-blocking async promises for motor rotations, drivetrain distances/turns, relative waypoint navigation, live virtual LCD rendering, and procedures with full unit test coverage.
  - [x] **Task 51.3 (`js/telemetry-ui.js`, `css/custom.css`):** Re-architected Live Dock motor bars into calibrated center-zero bidirectional gauges (`◄ REV | FWD ►`) with explicit port colors and virtual LCD acoustic note banners.
- [x] **Milestone 52 — 1-Click Remote Hardware Execution & Audio Playback via Dev Slot 255:**
  - [x] **Task 52.1:** Wired end-to-end volatile Development Slot 255 (`0xFF`) staging (control program + ISD2130 ADPCM sound area) followed by automatic `'CA'` (`CP_Start`) trigger across Web Studio (`RUN ON BRICK (WITH AUDIO)`), Studio API (`POST /api/run-dev`), Python SDK (`box.run()`), and CLI (`knexflow run`).

#### Phase 10 — Language Evolution & Robotics DSL Expansion (Milestone 53)

- [x] **Milestone 53 — Language Evolution & Robotics DSL Expansion:**
  - [x] **Task 53.1 — Math Primitives & Modulo (`abs`, `min`, `max`, `clamp`, `%`):** Compile-time constant folding and runtime lowering to native `0x0E DECISION` trees and bounded `knex_while` loops. Commit `1335d80`.
  - [x] **Task 53.2 — Wait-Until with Timeout (`wait until <cond> timeout <sec> [else ...]`):** Hardware timer (`0x06 0xFA`) bounded waiting with optional timeout `else` branch. Commit `5641405`.
  - [x] **Task 53.3 — Parameterized Procedures (`def proc(a, b):` / `call proc(10, 20)`):** Static float register allocation (`var5`..`var15`) with pre-call argument assignment injection before `0x05 GOSUB`. Commit `0220006`.
  - [x] **Task 53.4 — Procedure Early Return (`return`):** Early exit inside procedures emitting Opcode `0x06 RETURN_FROM_SUB`; rejected outside procedures. Commit `70f2ff7`.
  - [x] **Task 53.5 — In-Code Drivetrain Geometry Configuration (`drivetrain left=... right=... wheel_diameter=... track_width=...`):** Per-program chassis calibration for distance and turn lowering. Commit `579e563`.
  - [x] **Task 53.6 — High-Level Line Following Macro (`follow_line sensor 3 threshold 50 speed 40 iterations 10`):** Lowered to optical channel sampling (`light`, `light2`) and native `0x0E DECISION` ladders. Commit `663de8b`.
  - [x] **Task 53.7 — Thread Synchronization & Join (`wait for thread <name>` / `knex_thread_join`):** Lowered to compiler-managed `__th_<name>_done` completion variable and bounded polling loop (Blockly total: 51 blocks, 51 generators). Commit `22d043d`.
  - [x] **Task 53.8 — Bounded Array Dynamic Indexing (`arr[i]`, $N \le 8$):** Lowered dynamic array reads and writes (`knex_array_get_dyn`, `knex_array_set_dyn`) into nested `if/else` switch ladders on the standalone brick. Commit `efd6fda`.
  - [x] **Task 53.9 — USB HID Tethered Hardware RPC Engine (`box.run_tethered()`):** Host-side Python execution streaming 50 Hz motor/LED commands and reading 50 Hz sensor telemetry over USB HID (`tests/python/test_tethered_rpc.py`). Commit `cfe945a`.

#### Phase 11 — Smart Lowering Part 2, Resource Profiling, Tethered Studio Tracing & Arena Auto-Grader (Milestone 54)

- [x] **Milestone 54 — Smart Lowering Part 2, Resource Profiling, Tethered Studio Tracing & Arena Auto-Grader:**
  - [x] **Task 54.1 — Repository & Documentation Hygiene (`PROJECT_ANALYSIS.md`, `scratch/`, `examples/`):** Synchronized complete architecture analysis, purged redundant tracking files, moved ad-hoc scripts to `scratch/ps1_probes/`, and ensured zero untracked artifacts.
  - [x] **Task 54.2 — Compiler Smart Lowering Part 2: Discrete Trigonometry (`sin`, `cos`) & Tail-Call Optimization (TCO):** Implemented compile-time constant folding, standalone brick discrete LUT lowering (`0°..360°` binary search), Tethered RPC runtime trig, and self-tail-call optimization (TCO) loop transpilation.
  - [x] **Task 54.3 — Bytecode Static Resource Profiler & Hardware Memory Gauge:** Implemented `profile_program_resources` tracking registers, threads, flash bytecode, audio, and image memory; added `knexflow profile` CLI subcommand and Web Studio `#resourceProfileBar` HUD gauge.
  - [x] **Task 54.4 — Web Studio USB Tethered RPC Mode & Step-by-Step Execution Highlighting:** Added statement generator stepping (`traceStep`), active line gutter badge (`.active-exec-line`), and `#tetheredModeToggle` for live hardware streaming during browser execution.
  - [x] **Task 54.5 — Interactive Classroom Challenges & Auto-Grader in the 2D Virtual Arena:** Added 4 built-in classroom challenges (`parking_bay`, `obstacle_slalom`, `oval_lap`, `color_explorer`) with visual checkpoint rings, collision detection, and automated grading HUD. Commit `0397c3e`, tagged `v0.11.0-phase11-verified`.

#### Phase 12 — KinexBasic Code Auto-Formatter, In-Editor Semantic Linter & Melody Expansion (Milestones 55–56)

- [x] **Milestone 55 — KinexBasic Code Auto-Formatter & In-Editor Semantic Linter:**
  - [x] **Task 55.1 — KinexBasic Code Auto-Formatter (`js/text-formatter.js`, `python/knexflow_library/formatter.py`, `index.html`, `js/programming.js`):** Canonical 4-space block indentation, dual-mode (Pythonic and explicit BASIC block terminator) formatting, binary operator and comma normalization, Web Studio `#formatCodeBtn` in Quick Reference toolbar, and `Shift+Alt+F` keyboard shortcut.
  - [x] **Task 55.2 — In-Gutter Diagnostic Semantic Linter (`js/text-formatter.js`, `js/programming.js`, `css/custom.css`):** Static semantic checks for motor speed $[-100, 100]$, motor ports $A..D$, sensor ports $1..6$, TriLED channel $0..1$, mixed indentation/terminator syntax, undeclared procedures, and high register pressure ($\ge 14$); real-time 300 ms debounced gutter badges (`.gutter-error`, `.gutter-warning`) and hover popovers.
  - [x] **Task 55.3 — Python CLI & SDK Linter Subcommand (`python/knexflow_library/__main__.py`, `formatter.py`):** Added `knexflow lint <script.kbas> [--format] [--write] [--json]` returning structured diagnostics and formatting options.
  - [x] **Task 55.4 — Automated Cross-Language Test Suite (`tests/text-formatter.test.js`, `tests/python/test_linter.py`):** Node.js and Python test suites verifying formatting and linting across language edge cases with zero bytecode regression across all 57 official fixtures via `tools/test_all.py` (625/625 tests passing).
- [x] **Milestone 56 — Melody Repertoire Expansion & KinexBasic Sound Autocomplete Integration:**
  - [x] **Task 56.1 — Melodies Expansion (17 Tunes):** Added 5 new educational/robotics classic melodies (`zelda_secret`, `megalovania`, `pink_panther`, `happy_birthday`, `axel_f`) across Python RTTTL engine (`python/knexflow_library/audio.py`), Web Audio procedural runtime (`js/web-audio-runtime.js`), and Blockly dropdowns (`js/blocks.js`), expanding the total melody repertoire to 17 tunes (`lion_fanfare`, `lion_roar`, `fanfare`, `star_wars`, `imperial_march`, `tetris`, `mario`, `pacman`, `beethoven`, `siren`, `charge`, `oiia_oiia`, `zelda_secret`, `megalovania`, `pink_panther`, `happy_birthday`, `axel_f`).
  - [x] **Task 56.2 — KinexBasic Quick Reference & Autocomplete Integration (`js/text-runtime.js`, `index.html`):** Populated all 17 available melodies and all 9 procedural retro sound effects (`lion_roar`, `jump`, `laser`, `coin`, `alarm`, `siren`, `robot_chirp`, `powerup`, `explosion`) into KinexBasic's suggestions dictionary. Enhanced `getCompletions(line)` with unquoted prefix matching so typing either `play melody "name"` or `play melody name` seamlessly surfaces the desired sound cues.
  - [x] **Task 56.3 — Automated Verification (`tests/web-audio-runtime.test.js`, `tests/text-runtime.test.js`, `tests/python/test_knex_box.py`):** Added automated tests asserting all 17 RTTTL presets compile to valid WAV audio payloads and match between Web Audio and Python pipelines (634/634 tests passing).

### 7.3 Advanced Tooling, Synthesis, Performance & Autonomous Robotics (Phases 13–28 / Milestones 57–77)

#### Phase 13 — Industrial Mechatronics: IEC 61131-3 Ladder Diagram (LD) Integration & PLC Automation (Milestones 57–60) [SHELVED — NOT VIABLE / NOT CURRENTLY NEEDED]
*Evaluated and delivered headless libraries and unit test coverage. Full interactive Studio UI integration and reverse transpilation were shelved and removed from Web Studio because cyclic PLC scan loops impedance-mismatched with sequential KinexBasic/Blockly programs, causing unintended code mutations.*

> [!NOTE]
> **Status:** Not viable / Not currently needed in Web Studio IDE. The visual Ladder Diagram UI workbench (`#ldModeBtn`, `#ldWorkbenchPanel`) and reverse-transpilation hooks (`ldToKinexBasic`, `ldToBlocklyXml`) have been removed from the front-end to protect user KinexBasic and Blockly source integrity. The underlying headless core models (`js/ld-model.js`, `python/knexflow_library/ld_model.py`), compilers (`js/ld-transpiler.js`, `python/knexflow_library/ld_transpiler.py`), and test suites remain in the codebase and test harness (685/685 tests passing) for reference or future offline batch tooling.

- [x] **Milestone 57 — IEC 61131-3 Ladder Diagram (LD) Core Graph Model & Scan-Cycle Evaluator (`js/ld-model.js`, `python/knexflow_library/ld_model.py`) [COMPLETED — Headless Core / UI Shelved]:**
  - [x] **Task 57.1 — Pure LD Data Model (`js/ld-model.js`):** Construct DOM-independent graph representations of Left/Right power rails, sequential rungs, Normally Open (NO `--[ ]--`) and Normally Closed (NC `--[/]--`) contacts, edge detection (Positive `--[P]--` and Negative `--[N]--` transition contacts), normal `--( )--`, Negated `--(/)--`, Set/Latch `--(S)--`, and Reset/Unlatch `--(R)--` coils, parallel OR branches, and function blocks (TON on-delay timer, TOF off-delay timer, CTU count-up counter, CMP comparison block).
  - [x] **Task 57.2 — Scan-Cycle Simulation Engine:** Implement deterministic PLC scan-cycle evaluation (Input Scan -> Logic Solve -> Output Update) with boolean power continuity propagation across rungs and address mapping (%I1..%I6 sensors, %Q0..%Q3 motor channels, %M memory, %T timers, %C counters). Includes classical 3-wire seal-in and timer delay factory helpers.
  - [x] **Task 57.3 — Python Core Model Parity (`python/knexflow_library/ld_model.py`):** Author stdlib-only Python representation with JSON schema serialization, round-trip parity, and scan-cycle simulation for offline compiler integration. Verified with 10 JS unit tests and 10 Python unit tests (654/654 suite passing).

- [x] **Milestone 58 — Visual Ladder Diagram SVG/DOM Renderer & Live Telemetry Power-Flow (`js/ld-view.js`, `index.html`, `css/custom.css`, `js/programming.js`) [SHELVED — UI Removed]:**
  - [x] **Task 58.1 — Responsive Industrial Schematic Renderer (`js/ld-view.js`):** SVG/DOM schematic layout engine rendering dual vertical power rails, numbered rungs, standard IEC contact/coil glyphs, and editable symbolic tag labels (e.g., `%I1.1 "StartPB"`, `%Q0.0 "ConveyorA"`).
  - [x] **Task 58.2 — Web Studio Workbench Tab (`index.html`, `js/app.js`, `js/programming.js`):** Evaluated and subsequently removed from active UI. Bidirectional synchronization conflicted with user code.
  - [x] **Task 58.3 — Real-Time 50 Hz Power-Flow Visualization:** Animate active rungs, conducting contacts, and energized coils in bright emerald green (`#10b981`) driven in real time by 50 Hz Packet 0/1/2 USB HID telemetry and virtual arena signals. (Retained in headless/renderer modules; disabled in main UI).

- [x] **Milestone 59 — Dual-Mode LD Compiler & KinexBasic / Blockly Transpiler (`js/ld-transpiler.js`, `python/knexflow_library/ld_transpiler.py`) [SHELVED — Reverse Transpiler Removed]:**
  - [x] **Task 59.1 — Program Transpiler (`js/ld-transpiler.js`, `python/knexflow_library/ld_transpiler.py`):** Bidirectional conversion between KinexBasic/Blockly conditional statements and industrial ladder rungs. Reverse-transpilation into KinexBasic/Blockly was removed from Web Studio to prevent destructive overwriting of user code.
  - [x] **Task 59.2 — Bytecode Lowering for Standalone Hardware (`compile_ld_to_bytecode`):** Compile LD rungs into native PIC16F1527 scan-cycle infinite loops with state latching registers, automatic coil drop-out de-energization on rung continuity loss, and direct standalone 32 KB controller firmware compilation. Available as offline Python/JS compiler API.

- [x] **Milestone 60 — Industrial PLC Classroom Curriculum & Automated Verification (`docs/curriculum/`, `tests/`) [COMPLETED — Documentation & Tests Retained]:**
  - [x] **Task 60.1 — Classroom Lab 06 (`docs/curriculum/lab_06_industrial_ladder_logic.md`, `examples/notebooks/lab_06_industrial_ladder_logic.ipynb`):** Student lab covering classical 3-wire start/stop motor seal-in latching, ultrasonic bin sortation, and safety e-stop interlocks. Includes companion Jupyter Notebook test with pre-computed outputs and curriculum index entry in `docs/curriculum/README.md`.
  - [x] **Task 60.2 — Cross-Language Test Suite (`tests/ld-model.test.js`, `tests/ld-view.test.js`, `tests/ld-transpiler.test.js`, `tests/python/test_ld_model.py`, `tests/python/test_ld_transpiler.py`, `tests/python/test_curriculum_notebooks.py`):** Automated test coverage verifying model continuity, SVG layout, scan-cycle determinism, KinexBasic/Blockly transpilation, and bytecode compile parity across 685 passing unit and regression tests.

---

#### Phase 14 — Web Studio Performance, Asset Hygiene & Runtime Optimization (Milestones 61–63) [COMPLETED]
*Targeted optimization sprint to minimize memory overhead, eliminate redundant asset loading, optimize 60 FPS canvas loop lifecycle, batch 50 Hz telemetry DOM mutations, and lockstep code editor scrolling.*

- [x] **Milestone 61 — Asset Hygiene & Script Tree Pruning (`index.html`, `css/custom.css`):**
  - [x] **Task 61.1 — Clean Up Shelved Ladder Diagram Script Tags:** Removed dead `<script>` references (`ld-model.js`, `ld-view.js`, `ld-transpiler.js`) from [`index.html`](index.html), eliminating unused network fetches and reducing browser memory overhead.
  - [x] **Task 61.2 — Purge Orphaned Ladder CSS Classes:** Removed residual `.ld-*` styling declarations from [`css/custom.css`](css/custom.css).
  - [x] **Task 61.3 — Asset Load & Regression Audit:** Verified with unified test runner (`python tools/test_all.py`): all 685/685 unit and regression tests pass with clean DOM environment initialization.

- [x] **Milestone 62 — Virtual Arena 60 FPS Canvas Throttling & Visibility Lifecycle (`js/virtual-arena.js`, `js/app.js`, `tests/virtual-arena.test.js`):**
  - [x] **Task 62.1 — Dock Collapse Frame Throttling:** Detect when `#liveHardwareDock` is collapsed (`.hidden`) or tab view is inactive and gate `renderArena()` to drop idle CPU/GPU consumption to near zero.
  - [x] **Task 62.2 — Page Visibility API Integration:** Hook `document.addEventListener('visibilitychange')` to reset simulation clock timing and pause animation frames when the browser tab is minimized or hidden.
  - [x] **Task 62.3 — Dirty-Flag Rendering Optimization:** Implemented `needsRender` tracking and `requestRender()` lifecycle in `KnexVirtualArena`; avoids repainting static canvas when robot is stationary, with comprehensive unit test coverage (14/14 arena tests pass).

- [x] **Milestone 63 — 50 Hz Telemetry DOM Batching & Code Editor Scroll/Gutter Synchronization (`js/telemetry-ui.js`, `js/programming.js`, `css/custom.css`, `tests/telemetry-ui.test.js`):**
  - [x] **Task 63.1 — 50 Hz Telemetry DOM Cache & Selector Optimization:** Implemented `_elemCache` and `_selectorCache` with `clearDomCache()` in [`js/telemetry-ui.js`](js/telemetry-ui.js), eliminating repeated `document.getElementById` and `document.querySelector` thrashing across 50 Hz USB HID telemetry ticks.
  - [x] **Task 63.2 — Lockstep Gutter & Textarea Synchronization:** Implemented `scheduleEditorScrollSync()` throttled via `requestAnimationFrame` with passive scroll and window resize listeners in [`js/programming.js`](js/programming.js); added `box-sizing: border-box;` in [`css/custom.css`](css/custom.css) for sub-pixel gutter alignment.
  - [x] **Task 63.3 — Automated Verification:** Added dedicated DOM selector caching tests in [`tests/telemetry-ui.test.js`](tests/telemetry-ui.test.js), achieving 687/687 passing tests with zero regressions.

---

#### Phase 15 — Visual 128×64 LCD Pixel Canvas & Sprite Studio (Milestone 64) [COMPLETED]
*Empower students to design custom 128×64 LCD graphics, 16×16 icons, and multi-frame animations with immediate physical Control Box preview.*

- [x] **Milestone 64 — Visual Pixel Grid Editor & Bytecode Bitmap Exporter (`index.html`, `css/custom.css`, `js/image-editor.js`, `js/programming.js`, `python/knexflow_library/image.py`):**
  - [x] **Task 64.1 — Visual Pixel Grid Workbench Tab:** Interactive 128×64 drawing grid with pencil, eraser, Bresenham line, rectangle, filled rectangle, and circle drawing tools with brush size, color invert, 4-way shift (with optional wrapping), and 30-step undo/redo history stacks.
  - [x] **Task 64.2 — Real-Time Virtual LCD & Theme Preview:** Instant live mirrored rendering on `#virtualLcdCanvas` with dot-matrix bezel themes (Emerald LCD, Amber Phosphor, Classic B&W).
  - [x] **Task 64.3 — Multi-Frame Management & Animation:** 32-frame manager (Frames 0..31), frame copy/clear, and 1–15 FPS animation playback loop.
  - [x] **Task 64.4 — Preset Graphic Library:** Built-in stamps including Official Lion Mascot (🦁), Robot Eyes (Neutral, Happy, Wink), Radar Sweep Reticle, Battery Gauge (100%), Heart Icon, and Checkerboard.
  - [x] **Task 64.5 — Direct Bytecode & KinexBasic Generation:** 1-click export of drawn graphics to `display image <frame>` commands, 1,024-byte hex array clipboard export, PNG image export, and Floyd-Steinberg / threshold image dithering import. Verified with 10 JS unit tests and 2 Python cross-language parity tests (699/699 tests passing).

---

#### Phase 16 — Portable Project Bundler (`.knexproj`) & Classroom Workstation Backup (Milestone 65) [COMPLETED]
*Single-file project packaging for effortless student assignment submission, cloud-free portability, and computer lab workstation transfers.*

- [x] **Milestone 65 — Unified Project Archive Architecture (`js/project-bundler.js`, `python/knexflow_library/project.py`):**
  - [x] **Task 65.1 — Single-File Archive Format (`.knexproj`):** Open schema JSON bundle format (`knexflow-project` v1) packaging KinexBasic text code, Blockly XML workspace DOM, active editor mode, 128×64 LCD bitmap frames (0..31), RTTTL audio tracks, virtual arena digital twin layout (preset, drivetrain geometry, robot pose, obstacles), target slot/device metadata, and deterministic CRC32 payload checksum.
  - [x] **Task 65.2 — Web Studio Export & Import Workflows:** Added `#exportProjectBtn` ("Export .knexproj") and `#importProjectBtn` ("Open .knexproj") to Web Studio Library dropdown. On export, gathers code, mode, LCD frames, and arena state; on import, verifies CRC32 integrity, restores program code and editor mode, recovers LCD frames, reconfigures virtual arena, and saves directly to the local browser library (`saveProgram()`).
  - [x] **Task 65.3 — Cross-Language Parity & Classroom Safety:** Pure-Python implementation (`KnexProject` in `python/knexflow_library/project.py`) with full cross-language roundtrip parity with `js/project-bundler.js`, tamper detection, and direct `.compile()` bytecode compilation. Verified with 5 JS unit tests and 4 Python parity tests (708/708 unified tests passing).

---

#### Phase 17 — Interactive SFC State Machine Simulation & Step-by-Step Stepper (Milestone 66) [COMPLETED]
*Turn the read-only Sequential Function Chart preview into an interactive, pedagogical state machine simulator.*

- [x] **Milestone 66 — Interactive SFC Simulation & State Stepper (`js/sfc-model.js`, `js/sfc-view.js`, `tests/sfc-stepper.test.js`):**
  - [x] **Task 66.1 — Step Token Flow Simulation:** Visual active step tokens advancing across steps, transitions, and parallel branches (`.sfc-step-active`, `.sfc-token-badge`) in response to user clicks or virtual simulation ticks.
  - [x] **Task 66.2 — Manual Transition Forcing:** Clickable condition badges allowing students to manually force transitions (e.g., simulate `button(1) == 1` or `distance(2) < 20`) to verify state machine branching logic before physical run.
  - [x] **Task 66.3 — Step-by-Step Virtual Execution & Actuator Telemetry:** Interactive stepper toolbar (`#sfcSimControls`) with pause, play, step next, reset, and speed selection (100ms–2000ms) with real-time virtual actuator status cards for Motors A/B, Motors C/D, LCD display, and sound output. Verified with 9 JS unit tests and full unified regression suite (717/717 tests passing).

---

#### Phase 18 — Pure-Software Nuvoton ISD2130 ADPCM Encoder & Cross-Platform Hardware Sound Pipeline (Milestone 67) [COMPLETED]
*Clean-room reverse engineering and implementation of a zero-dependency pure Python and JavaScript Nuvoton ISD2130 Enhanced ADPCM encoder (`CompType = 12`), eliminating reliance on legacy 32-bit Windows `ISD.dll` / SysWOW64 PowerShell and unlocking native sound flashing on macOS, Linux, and pure browser WebHID.*

- [x] **Milestone 67 — Standalone ISD2130 Codec Engine, Differential Test Suite & Browser Flash Integration (`python/knexflow_library/isd2130.py`, `js/isd2130-encoder.js`):**
  - [x] **Task 67.1 — Binary Extraction & Mathematical Specification (`ISD.dll` / `EP3CompressVoice`):**
    - Inspect the static lookup tables embedded in `C:\Program Files (x86)\K'NEX Robotics\ISD.dll` (`.rdata` section): quantizer step-size table, 4-bit index adaptation delta array ($\Delta \in [-1, 8]$), and clamping boundaries ($[0, \text{max\_index}]$ and 16-bit $[-32768, 32767]$).
    - Formally document the exact Nuvoton ISD2130 Enhanced ADPCM codec specification (predictor update equations, low-nibble vs high-nibble bitstream ordering, and block header framing) in `docs/isd2130_codec_specification.md`.
  - [x] **Task 67.2 — Zero-Dependency Pure-Python Reference Encoder (`knexflow_library.isd2130`):**
    - Implement `isd2130_encode(pcm_samples_8khz: list[int] | bytes) -> bytes` and `isd2130_decode(adpcm_bytes: bytes) -> list[int]` in stdlib-only Python (`python/knexflow_library/isd2130.py`).
    - Implement streaming bit-packer matching Nuvoton voice prompt payload layout.
    - Author differential test suite (`tests/python/test_isd2130_codec.py`) comparing output bitstreams against `ISD.dll` (`EP3CompressVoice`) across silent frames, 440 Hz tones, 1000 Hz tones, and multi-note melodies, achieving 100% bit-for-bit exact match on silence and tones and >32 dB SNR.
  - [x] **Task 67.3 — Python Audio Pipeline Decoupling (`knexflow_library.audio_compiler`):**
    - Refactor `audio_compiler.py` to use `knexflow_library.isd2130` by default with graceful fallback to `ISD.dll` if requested (`backend="vendor"`).
    - Remove the hard requirement for 32-bit Windows, `SysWOW64\WindowsPowerShell\v1.0\powershell.exe`, and vendor installation directory (`C:\Program Files (x86)\K'NEX Robotics`).
    - Enable hardware sound compilation and packaging natively on macOS, Linux, and 64-bit Windows without Wine.
  - [x] **Task 67.4 — Browser-Native JavaScript Encoder (`js/isd2130-encoder.js`):**
    - Ported the validated pure-Python encoder to vanilla JavaScript with zero external npm or CDN dependencies (`js/isd2130-encoder.js`, UMD format).
    - Implemented step table procedural generation (`generateStepTable`), index adaptation tables, dual-pole shift-and-add predictor modeling, candidate grid search, digital silence fast-path, and WAV packaging/parsing.
    - Authored unit test suite (`tests/isd2130-encoder.test.js`) verifying 100% bit-exact byte-for-byte parity against golden fixtures (`silence_0.5s.bin`, `tone_1000hz_0.25s.bin`), SNR benchmarks across tone/melody/speech fixtures, and round-trip WAV fidelity.
    - Integrated with Web Studio 2.0 (`index.html`, `js/audio-synth.js`), adding `KnexAudioSynth.synthesizeIsd2130` and `KnexAudioSynth.buildClientSoundArea` for compiling user melodies and synthesized presets directly into hardware sound area partitions client-side without backend server roundtrips.
  - [x] **Task 67.5 — Physical Hardware Sound Validation & Regression Suite:**
    - Authored physical hardware verification CLI tool `tools/verify_physical_hardware_sound.py` compiling multi-tone fanfare melodies (`C4`, `E4`, `G4`, `C5`) and staccato arpeggios via the pure software encoder, staging directly into volatile Development Slot 255 (`0xFF`), and triggering remote speaker playback via Opcode `'CA'`.
    - Connected physical K'NEX Control Box (`VID: 0x2A3A`, `PID: 0x03E8`, battery 8.81V) and verified physical hardware execution.
    - Discovered protocol specification detail: permanent stored slots (0–9) use opcode `'MD'` (`0x4D, 0x44`, area=2), whereas volatile Development Slot 255 expects dedicated opcode `'ME'` (`0x4D, 0x45`) setup (`0x00`), chunk (`0x01`), and finalization (`0x02`). Implemented this protocol in `python/knexflow_library/transport.py`.
    - Successfully validated multi-tone fanfare melody and staccato chime arpeggio on the physical Control Box speaker with zero DC offset clicks, distortion, or static.
    - Added automated regression tests in `tests/python/test_audio_compiler.py` (`test_multi_tone_melody_dev_slot_255_staging_and_start_ca`, `test_acoustic_tone_envelope_has_no_dc_offset_or_clicks`) validating the `'ME'` wire protocol.
    - Ran unified regression suite (`python tools/test_all.py`), achieving 100% pass rate (741/741 tests passing: 316 Node.js + 425 Python).

---

#### Phase 19 — Development Slot 255 Upload Acceleration, USB HID Pipelining & Audio Differential Staging (Milestone 68) [COMPLETED]
*Systematic upload throughput optimization for volatile Development Slot 255 (`0xFF`), reducing cycle latency from ~1.5s down to sub-100ms by eliminating Python Studio connection handshake sleeps, pipelining WebHID report chunks, and introducing in-memory differential staging for unchanged ISD2130 audio partitions.*

- [x] **Milestone 68 — Development Slot 255 Upload Acceleration & Differential Staging Pipeline (`python/knexflow_library/studio.py`, `python/knexflow_library/transport.py`, `js/hid-engine.js`):**
  - [x] **Task 68.1 — Python Studio Persistent Transport & Handshake Sleep Bypass (`python/knexflow_library/studio.py`):**
    - Eliminated the blocking 270 ms acquisition delay (`time.sleep(0.150) + time.sleep(0.060) + time.sleep(0.060)`) on every `POST /api/run-dev` request by maintaining an open/pooled initialized transport (`get_pooled_transport`, `close_pooled_transport`, `_run_with_pooled_transport`) across requests.
    - Added automatic reconnect and retry on `OSError`, `TimeoutError`, or `RuntimeError` if the controller USB connection drops.
  - [x] **Task 68.2 — WebHID Report Pipelining & Persistent Input Dispatcher (`js/hid-engine.js`):**
    - Pipelined the three non-acknowledged 64-byte reports (offsets 0, 64, 128) within each 256-byte chunk concurrently (`Promise.all([sendReport(0), sendReport(1), sendReport(2)])`) before awaiting ACK on report 3 (offset 192) across both `transferProgramArea` and `stageDevelopmentProgram` (`'ME'` sound loop).
    - Replaced per-packet `addEventListener('inputreport')` and `removeEventListener('inputreport')` inside `sendCommandAndWaitForAck` with a single persistent FIFO event dispatcher (`_ackQueue`, `_ensureAckDispatcher`, `_dispatchAckInputReport`), eliminating listener allocation churn during large audio transfers.
  - [x] **Task 68.3 — In-Memory Differential Sound Staging Cache (`js/hid-engine.js`, `python/knexflow_library/transport.py`):**
    - Added session tracking (`stagedSoundChecksum` / `stagedSoundLength` in `js/hid-engine.js` and `_DEV_SOUND_SESSION_CACHE` in `python/knexflow_library/transport.py`) across active USB sessions, with automatic invalidation on disconnect/close or upload failure.
    - When recompiling and re-uploading a program to Development Slot 255 (`0xFF`) with identical sound assets, skips the `'ME'` (`0x4D, 0x45`) setup/chunk/finalize transfer loop and only uploads Area 0 (Control Program, ~148 B) directly to download finalize (`sound_skipped=True` / `soundSkipped: true`) while preserving sound metadata in the `'MD'` type 3 finalize packet.
    - Added forced bypass flags (`forceSoundReload` in JS and `force_sound_reload` in Python `upload_to_slot`, `upload_dev`, `box.run`, `box.upload_dev`, and Studio `/api/run-dev`).
  - [x] **Task 68.4 — Interactive Development Audio Compression Fast-Path (`python/knexflow_library/audio_compiler.py`, `studio.py`):**
    - Wired `quality="fast"` mode (pruned predictor grid, 128 candidates vs 512) through `audio_compiler.py`, `audio_pipeline.py`, `compiler.py`, `media.py`, `box.py`, `parser.py`, and `studio.py` (`/api/run-dev`), accelerating cold uncached development audio synthesis by 3–4× while preserving `"high"` quality for stored slots 0–9.
  - [x] **Task 68.5 — Automated Benchmarks & Transport Regression Suite (`tests/python/test_transport_benchmarks.py`, `tests/hid-engine.test.js`):**
    - Authored automated unit and mock transport tests verifying differential `'ME'` audio staging skip logic, `forceSoundReload` / `force_sound_reload` override, cache invalidation on transport failure/close, persistent Studio transport pooling with auto-reconnect, persistent WebHID FIFO ACK dispatch, and `quality="fast"` compilation (`753/753` total tests passing: `322` Node.js + `431` Python).

---

#### Phase 20 — Audio Playback Volume Control, Sound Area Deduplication & KinexBasic Syntax Flexibility (Milestone 69) [COMPLETED]
*Universal volume attenuation across DSL, Web Audio, Blockly, and PIC16F1527 Opcode 0x0A bytecode, combined with zero-flash sound asset deduplication in the ISD2130 ADPCM compiler and flexible duration syntax in KinexBasic.*

- [x] **Milestone 69 — Audio Playback Volume Control, Sound Deduplication & DSL Syntax Flexibility (`python/knexflow_library/box.py`, `media.py`, `builder.py`, `audio_pipeline.py`, `js/text-programming.js`, `js/text-xml-compiler.js`, `js/blocks.js`, `js/generators.js`, `js/web-audio-runtime.js`):**
  - [x] **Task 69.1 — Cross-Language Volume Parameter in Python SDK & Compiler IR:** Added optional `volume: int = 100` (range 0–100%) to `box.tone`, `box.play_note`, `box.beep`, `box.play_melody`, `box.play_rtttl`, `box.synth`, `box.melody` in `box.py` and `media.py`. Updated `knex_tone` AST node in `builder.py` and IR generation to serialize hardware volume byte `0x00..0x0F` (`min(15, max(0, round(volume * 15 / 100)))`) into native Opcode `0x0A OUTPUT_SOUND` bytecode.
  - [x] **Task 69.2 — ISD2130 ADPCM Sound Asset Zero-Flash Deduplication (`audio_pipeline.py`):** Enhanced sound area asset staging cache to deduplicate assets matching identical waveform parameters (e.g. same pitch, duration, and synth parameters) regardless of playback volume. Notes at 20%, 50%, and 100% share a single entry in the 128 KB `soundArea` partition while emitting distinct Opcode `0x0A` volume bytes, consuming zero additional flash bytes.
  - [x] **Task 69.3 — KinexBasic DSL `at <vol>%` Syntax & Web Audio Gain Attenuation (`js/text-programming.js`, `js/web-audio-runtime.js`):** Extended KinexBasic grammar for `tone <freq> [for <dur>] [at <vol>%]`, `play note <note> [for <dur>] [at <vol>%]`, `play melody <name> [at <vol>%]`, and `play synth <preset> [at <vol>%]`. Updated Web Audio runtime to scale gain envelope dynamically (`(volume / 100)`), with full unit test coverage.
  - [x] **Task 69.4 — Visual Blockly XML Roundtrip & Editor UI (`js/blocks.js`, `js/generators.js`, `js/text-xml-compiler.js`):** Added `<field name="VOLUME">` (0–100%) to audio blocks, generators, and decompiler, guaranteeing bit-exact roundtrip between KinexBasic text and Blockly XML.
  - [x] **Task 69.5 — Flexible Duration Syntax in KinexBasic (`js/text-programming.js`, `python/knexflow_library/parser.py`):** Relaxed mandatory `for` keyword in `play note` and `tone` commands, enabling students to write both `play note C4 0.5s at 30%` and `play note C4 for 0.5s at 30%`. Synced web assets with `tools/sync-web-assets.js`.
  - [x] **Task 69.6 — Physical Hardware Audition & Unified Test Suite:** Verified multi-level volume playback and zero-flash deduplication live on connected Control Box (`VID: 0x2A3A, PID: 0x03E8`) over volatile Development Slot 255. All 766/766 tests passing (332 Node.js + 434 Python).


---

#### Phase 21 — Compiler Smart Lowering Part 3: Math Primitives (`sqrt`, Integer `pow`, Fast `log2`) (Milestone 70) [COMPLETED]
*Inline statement lowering for advanced mathematical primitives without native firmware opcodes on PIC16F1527, achieving single-instruction RPN trees and unrolled approximations with zero loop overhead and bounded scratch registers.*

- [x] **Milestone 70 — Compiler Math Statement Lowering (`sqrt`, Integer `pow`, Fast `log2`) (`python/knexflow_library/compiler_expressions.py`, `compiler_blocks.py`, `box.py`, `parser.py`, `formatter.py`, `js/text-lexer.js`, `js/text-programming.js`, `js/text-runtime.js`, `js/text-formatter.js`):**
  - [x] **Task 70.1 — Fast Square Root Lowering (`sqrt(x)`):** Compiled 4 unrolled Heron iterations (`y = 0.5 * (y + (s / y))`) directly into native parenthesized RPN `MAKE` (`0x0D`) instructions with `<= 0` domain guard and piecewise linear seed (`(s * 0.5) + 0.5` for $s \le 100$; `(s * 0.05) + 10` for $s > 100$). Achieves $< 0.001\%$ error for $s \in [0.25, 25]$ and $\le 0.35\%$ error up to $s = 10000$ in 7 instructions (~142 bytes) with 0 loop overhead.
  - [x] **Task 70.2 — Fast Integer Power Lowering (`pow(b, e)`):** Constant exponents $e \in [0, 8]$ lower to balanced binary multiplication trees (e.g., `(x * x) * x` for $e=3$, `((x * x) * (x * x))` for $e=4$) executing in 1 instruction with 0 scratch registers. Dynamic runtime exponents lower to balanced binary decision trees over $e \in [0, 8]$ executing in $O(\log_2 E) = 4$ instructions with 0 loops.
  - [x] **Task 70.3 — Fast Base-2 Logarithm Lowering (`log2(x)`):** Implemented unrolled 4-stage binary range reduction cascade ($[1, 65536) \to [1, 2)$ via `>= 256` $\to +8$, `>= 16` $\to +4$, `>= 4` $\to +2$, `>= 2` $\to +1$) with single-instruction Padé rational approximant (`y = y + ((3 * (m - 1)) / (m + 1))`), achieving 0.00000 bit error at powers of 2 and $\le 0.015\text{ bits}$ max error across $[1, 65536)$ with 0 loops.
  - [x] **Task 70.4 — Register Pressure Management & Blockly XML Parity:** Shared single reusable scratch register `_math_tmp` only when necessary, preserving 10–11 of the 11 user registers (`var5`–`var15`). Added `knex_variable_set` math expansion in `compiler_blocks.py` for seamless compilation across Blockly, KinexBasic, and Python SDK.

---

#### Phase 22 — Standalone Acoustic Cadence / Pulse Detection & Microcontroller While-Loop Break Lowering (Milestone 71) [COMPLETED]
*Autonomous temporal acoustic burst counting on Port 7 microphone (`mic()`), refractory reverberation debouncing, backward GOTO loop lowering, and while-loop break target routing on PIC16F1527.*

- [x] **Milestone 71 — Standalone Acoustic Cadence Detection & While-Loop Break Lowering (`python/knexflow_library/box.py`, `devices.py`, `builder.py`, `parser.py`, `compiler_flow.py`, `compiler_charts.py`, `js/text-programming.js`, `examples/acoustic_cadence_control.py`, `examples/acoustic_cadence_control.kbas`):**
  - [x] **Task 71.1 — Standalone Compiler While-Loop Break Lowering Fix (`compiler_flow.py`, `compiler_charts.py`):** Fixed CFG jump lowering for `break` statements inside bounded while loops (`sub_ctx = {"exit": loop_exit, ...}`), routing branch jumps cleanly to the outer loop exit label instead of raising compiler errors; purged duplicate unreachable `knex_while` block in `compiler_flow.py`.
  - [x] **Task 71.2 — Acoustic Cadence & Pulse Detection in Python SDK (`box.py`, `devices.py`):** Implemented `box.wait_for_sound_pulse()`, `box.wait_for_cadence(threshold=70.0, window_sec=0.6, debounce_sec=0.18, result_var="pulses")`, and `box.when_sound_greater_than()` in `KnexBox`, along with corresponding educational methods on `Microphone` (`sound_level()`, `wait_for_pulse()`, `wait_for_cadence()`, and `@when_sound_greater_than`). Added `box.else_condition()` alias for ergonomic parity with `if_condition`.
  - [x] **Task 71.3 — Text Programming & Reactive Sound Event Parity (`parser.py`, `js/text-programming.js`):** Extended KinexBasic DSL to parse and lower `when sound > <threshold>:` and `when mic() > <threshold>:` across both Python and JavaScript compilers into background event monitor loops.
  - [x] **Task 71.4 — Standalone Microcontroller Optimization & Compact GOTO Loops:** Avoided flowchart unrolling limits (250-node ceiling) by implementing cadence detection using non-unrolled backward GOTO loops (`loop:` with `break`), compiling into an ultra-compact ~388-byte control program bytecode.
  - [x] **Task 71.5 — Example Scripts & Hardware Verification (`examples/acoustic_cadence_control.py`, `examples/acoustic_cadence_control.kbas`):** Authored standalone reference examples demonstrating clap cadence (1 clap = Go, 2 claps = Stop with 180 ms refractory debounce). Uploaded and verified on physical Control Box (`VID: 0x2A3A, PID: 0x03E8`) over volatile Development Slot 255.
  - [x] **Task 71.6 — Cross-Language Test Health:** Added unit test coverage across Python SDK, AST builder, and DSL parser, achieving 770/770 tests passing (332 Node.js + 438 Python) with 0 regressions.

---

#### Phase 23 — Onboard Microphone Acoustic Calibration & Normalization (Milestone 72) [COMPLETED]
*Physical electret op-amp DC bias characterization, Web Studio Port 7 telemetry initialization, dynamic EWMA baseline tracking, and acoustic percentage normalization.*

- [x] **Milestone 72 — Onboard Microphone Acoustic Calibration & Normalization (`js/hid-engine.js`, `python/knexflow_library/monitor.py`, `tests/hid-engine.test.js`, `tests/python/test_sensor_monitor.py`):**
  - [x] **Task 72.1 — Physical Hardware Electret Quiescent Bias Discovery:** Characterized hardware electret op-amp quiescent DC bias (~26080 ADC counts, ~1.31 V). Established that legacy vendor formula `((raw - 26624) * 100) / 38912` clamped normal ambient silence and hand claps ($25600 \dots 26500$) to 0% because baseline sat below subtraction floor 26624.
  - [x] **Task 72.2 — Web Studio KnexHidEngine Port 7 Telemetry Activation (`js/hid-engine.js`):** Fixed Port 7 initialization (`id: 4, connected: true`) so microphone packets trigger live acoustic level computation rather than falling through as "NO SENSOR".
  - [x] **Task 72.3 — Dynamic EWMA Baseline Tracking & Noise Gating (`monitor.py`, `hid-engine.js`):** Implemented dynamic exponential moving average baseline tracking ($\alpha = 0.02$) with 40-count noise gate, 500-count full-scale calibration, and smooth envelope decay ($\approx 0.88$ per report) for responsive VU meter feedback (0–100%).
  - [x] **Task 72.4 — Documentation & Test Parity:** Updated `REVERSE_ENGINEERING_GUIDE.md` and technical specifications; verified cross-language parity with 774/774 tests passing (334 Node.js + 440 Python).

---

#### Phase 24 — Dual-Motor Load Acoustic Characterization & Cadence Debounce Optimization (Milestone 73) [COMPLETED]
*Empirical noise floor characterization under 100% dual-motor load, refractory debounce tuning, high-rate polling duty cycle, and non-blocking timing architecture verification.*

- [x] **Milestone 73 — Dual-Motor Load Acoustic Characterization & Cadence Debounce Optimization (`examples/acoustic_cadence_control.kbas`, `examples/acoustic_cadence_control.py`, `python/knexflow_library/box.py`, `devices.py`):**
  - [x] **Task 73.1 — Live Hardware Telemetry Under 100% Dual-Motor Load:** Sampled Port 7 microphone under full load (Motors A & B at +100% speed via `0x49 0x49` reports). Measured +1774.6 count (+89.4 mV) DC baseline shift caused by dual H-bridge switching current, 4.0× increase in AC jitter ($\pm 172 \to \pm 692$ counts), $\pm 1973.3$ count mechanical vibration / EMF noise ripple, and 0.28V battery voltage sag. Documented false-positive avoidance strategies.
  - [x] **Task 73.2 — Double-Clap Cadence Failure Diagnosis:** Identified why 2-clap cadence failed while 1-clap succeeded: (1) 180 ms refractory debounce swallowed the second burst of natural human double-claps (120–180 ms inter-clap interval); (2) 20 ms polling sleep missed 10–15 ms acoustic impulse transients; (3) 600 ms window was too tight for deliberate human tempo.
  - [x] **Task 73.3 — Cadence Timing Optimization (80ms Debounce, 5ms Polling, 700ms Window):** Tightened refractory debounce to 80 ms (`wait 0.08`) to reject electret echo (<50 ms) while keeping the detection window wide open for natural follow-up claps; increased polling rate to ~200 Hz (`wait 0.005`) to reliably capture 10–15 ms impulse spikes; widened cadence window to 700 ms (`timer() - t_start > 0.7`).
  - [x] **Task 73.4 — Cross-Language Implementation Parity & Slot 255 Deployment:** Updated `acoustic_cadence_control.kbas`, `acoustic_cadence_control.py`, `KnexBox.wait_for_cadence()`, and `Microphone.wait_for_cadence()`. Uploaded and verified on physical Control Box Slot 255.
  - [x] **Task 73.5 — Non-Blocking Timing & Interrupt Architecture Documentation:** Documented PIC16F1527 non-blocking hardware timer (`0x06 0xFA` `timer()` / `elapsed_time()`), hardware multi-threading (16 concurrent threads via `thread <name>:`), and reactive interrupt handlers (`when sound > 70:`, `when button(...) pressed:`, `every N seconds:`). All 774/774 tests passing.

---

#### Phase 25 — Standalone LCD Status Dashboards & Visual State Animations (Milestone 74) [COMPLETED]
*Empirical verification and complete cross-language delivery of 128x64 graphic bitmap animations (Opcode 0x0B) and 4-line UTF-16BE text status dashboards (Opcode 0x0F).*

- [x] **Milestone 74 — Standalone LCD Status Dashboards & Visual State Animations (`image.py`, `box.py`, `parser.py`, `compiler_blocks.py`, `js/text-programming.js`, `js/text-xml-compiler.js`, `js/text-runtime.js`, `examples/standalone_robot_eyes.kbas`, `examples/standalone_robot_eyes.py`, `tests/`):**
  - [x] **Task 74.1 — Physical LCD Hardware Verification (Slot 255):** Tested Opcode `0x0F` (`OUTPUT_TEXT`) 4-line UTF-16BE text blitting and Opcode `0x0B` (`OUTPUT_IMAGE`) 128x64 graphic bitmap rendering on physical K'NEX Control Box. Verified clean 10–20 FPS rendering, confirmed hardware imageArea partition (32 frames x 1024 bytes), and discovered graphic-plus-text layering capability (text lines 2 & 3 overlay smoothly without erasing top graphic rows).
  - [x] **Task 74.2 — Expanded Procedural Robot Eyes Sprite Library:** Expanded procedural robot eyes library (`image.py`) from 11 to 15 frames, adding dilated alert/surprise pupils (frame 11), wink (frame 12), and sleepy/droopy eyes (frame 13). Added semantic dictionary mapping `ROBOT_EYE_EXPRESSIONS`, `DASHBOARD_SCREENS`, and `NAMED_IMAGE_PRESETS`.
  - [x] **Task 74.3 — High-Level Python SDK Integration:** Added `box.use_robot_eyes()`, `box.use_dashboard_images()`, `box.use_radar_images()`, `box.use_mascot_images()`, and `box.show_expression(name)`. Updated `box.display_image()` to accept named expressions and resolve automatically.
  - [x] **Task 74.4 — KinexBasic & Blockly DSL Parity:** Added `images <preset>` directive (`robot_eyes`, `dashboard`, `radar`, `lion`, `cat`, etc.) and semantic named expressions (`display image neutral`, `happy`, `left`, `right`, `blink`, `alert`, `wink`, `sleepy`, `system`, `radar`, `clear`). Added auto-bundling of procedural robot eyes when `display image <expression>` is invoked in `.kbas`. Updated Blockly XML compiler and reverse decompiler (`knex_image_bank` -> `images <preset>`).
  - [x] **Task 74.5 — Showcase Demos & Hardware Deployment:** Created `examples/standalone_robot_eyes.kbas` and `examples/standalone_robot_eyes.py` featuring autonomous gaze scanning (glance left, glance right, blink) and Port 2 ultrasonic obstacle reactivity (alert eyes + red TriLED on detection, happy eyes + green TriLED when clear). Compiled (526 bytes bytecode, 15,360 bytes graphics) and verified on physical Control Box Slot 255.
  - [x] **Task 74.6 — Test Suite Expansion & Validation:** Added comprehensive tests across Python (`test_lcd_image.py`) and Node.js (`text-programming.test.js`, `text-xml-compiler.test.js`). 100% test pass rate achieved (778/778 tests passing).

---

#### Phase 26 — Autonomous Audio Telemetry & Voice Cues (Milestone 75) [COMPLETED]
*Empirical verification and complete cross-language delivery of zero-dependency procedural acoustic telemetry cues and formant robotic voice synthesis for ISD2130 standalone playback.*

- [x] **Milestone 75 — Autonomous Audio Telemetry & Voice Cues (`audio_cues.py`, `js/audio-cues.js`, `audio_pipeline.py`, `box.py`, `parser.py`, `js/text-programming.js`, `js/text-xml-compiler.js`, `js/blocks.js`, `js/generators.js`, `js/web-audio-runtime.js`, `examples/standalone_audio_telemetry.kbas`, `examples/standalone_audio_telemetry.py`, `tests/`):**
  - [x] **Task 75.1 — Pure-Math Procedural Telemetry & Formant Voice Synthesizer:** Authored zero-dependency procedural synthesis engine generating standardized acoustic telemetry templates (`ready`, `obstacle`, `warning`, `error`, `success`, `scan`, `click`, `low_battery`) and 3-resonator digital vocal tract robotic voice prompts (`"ready"`, `"go"`, `"obstacle"`, `"warning"`, `"stop"`, `"error"`, `"complete"`). Compact ISD2130 ADPCM footprint (1.0–1.6 KB per prompt; ~10.3% of 128 KB sound partition for 11 cues).
  - [x] **Task 75.2 — Automatic Compiler Lowering & ADPCM Partition Bundling:** Implemented `preprocess_audio_synth_blocks()` lowering high-level `knex_audio_cue` and `knex_voice_say` blocks into Opcode `0x0A` (`OUTPUT_SOUND`) blocks with deduplicated sound indices, action modes (wait vs nowait), and attenuation volume (0–100%).
  - [x] **Task 75.3 — Python SDK & KnexBox Integration:** Added `box.cue(name, volume=100, wait=True)` and `box.say(prompt, volume=100, wait=True)` to `KnexBox` fluent API and AST builders.
  - [x] **Task 75.4 — KinexBasic & Blockly Visual DSL Parity:** Extended KinexBasic text parser with `cue <name> [nowait] [at <vol>%]` and `say <prompt> [nowait] [at <vol>%]`. Added Blockly visual blocks `knex_audio_cue` and `knex_voice_say`, runtime generators, SFC step inspection badges, Web Audio browser preview, and bidirectional roundtrip decompilation.
  - [x] **Task 75.5 — Physical Hardware Audition (Slot 255):** Staged and flashed `examples/standalone_audio_telemetry.kbas` to volatile Development Slot 255 (748 bytes bytecode, 13,527 bytes ADPCM audio). Auditioned crisp boot chimes, sonar pings, obstacle alarms, and clear robotic vocal prompts directly from the physical Control Box onboard speaker.
  - [x] **Task 75.6 — Unified Test Health & Full Regression Pass:** Added dedicated unit tests (`test_audio_cues.py`, `blocks-and-generators.test.js`, `text-programming.test.js`, `text-xml-compiler.test.js`, `web-audio-runtime.test.js`), achieving 100% pass rate.
  - [x] **Task 75.7 — Full Compiler Pipeline Lowering & Native Fallback Support (`compiler.py`, `compiler_blocks.py`, `compiler_charts.py`, `compiler_flow.py`, `audio_pipeline.py`):** Resolved `Compile/upload failed: Block 'knex_audio_cue' is not supported by the Python compiler yet` when compiling standalone programs (such as `examples/standalone_audio_telemetry.kbas`) directly from Blockly XML or KinexBasic text without prior audio pipeline lowering. Added native parameter extraction (`WAIT`, `VOLUME`) and fallback expansion in `compiler_blocks.py`, and permitted audio cue and voice say blocks across linear code, numeric conditional branches, while flowchart loops, and concurrent multithreading charts in `compiler.py`, `compiler_charts.py`, and `compiler_flow.py`. Synchronized `js/audio-cues.js` with `python/knexflow_library/web/js/audio-cues.js`. Added unit tests verifying direct compilation without pipeline preprocessing and end-to-end example compilation, expanding the Python test suite to 451 tests (790/790 unified tests passing: 339 Node.js + 451 Python).

---

#### Phase 27 — Intel UHD Graphics (GPU 1) 3D Engine Optimization & Event-Driven Compositor Lifecycle (Milestone 76) [COMPLETED]
*Eliminated sustained integrated GPU 3D engine utilization spikes during Web Studio execution by replacing unconditional 60–144 Hz `requestAnimationFrame` polling with an event-driven sleep/wake state machine, removing full-width D3D11 `backdrop-blur` and infinite `@keyframes` compositor thrashing, and introducing dirty-checked canvas & DOM rendering.*

- [x] **Milestone 76 — Intel UHD Graphics (GPU 1) 3D Engine Optimization & Event-Driven Compositor Lifecycle (`js/arena-controller.js`, `js/virtual-arena.js`, `js/telemetry-ui.js`, `js/app.js`, `js/programming.js`, `js/debugger-ui.js`, `index.html`, `css/custom.css`, `tests/`):**
  - [x] **Task 76.1 — Event-Driven Physics Loop State Machine (`RUNNING` / `IDLE_SLEEP` / `SUSPENDED`):** Refactored `KnexArenaController` and `KnexVirtualArena` (`setWakeHandler`, `hasActiveMotion`, `wakePhysicsLoop`, `stopPhysicsLoop`) so launching Studio schedules **0 `requestAnimationFrame` callbacks** when idle (`loopState = 'IDLE_SLEEP'`). Opening the 2D Arena tab while stationary renders a single static frame and sleeps at 0 FPS; motor commands (`setMotor`), pointer drags, or active classroom challenges automatically wake the 60 Hz physics loop and return to `IDLE_SLEEP` the instant motion ceases, while `document.hidden` cancels in-flight frames (`SUSPENDED`).
  - [x] **Task 76.2 — Direct3D 11 `backdrop-blur` & Infinite CSS `@keyframes` Pruning (`index.html`, `css/custom.css`, `js/app.js`, `js/debugger-ui.js`, `js/telemetry-ui.js`):** Removed sticky full-width `backdrop-blur` / `backdrop-blur-md` Gaussian blur render passes and eliminated always-on 60–144 FPS infinite CSS animations (`animate-bounce` on E-STOP, `animate-ping` on header/dock/teleop beacons, `animate-pulse` on header CPU/oscilloscope/motor/sensor badges, and `sfc-token-pulse` `box-shadow` animation), allowing Chromium's GPU compositor to enter true 0 FPS idle sleep.
  - [x] **Task 76.3 — Dirty-Checked Canvas Rasterization, Zero `shadowBlur` & 50 Hz DOM Diffing (`js/telemetry-ui.js`, `js/programming.js`):** Added content-key dirty checking and resize caching on `#virtualLcdCanvas` (eliminating 50 Hz `getBoundingClientRect()` layout reflows and `ctx.shadowBlur` D3D11 Gaussian blur shaders), flatline and hidden-panel draw gating on `#telemetryCanvas` and `#dockMiniScopeCanvas` with `invalidateCanvases()` tab/dock sync, and `_setHtmlIfChanged` badge diffing to eliminate 500/sec `.innerHTML` node churn.
  - [x] **Task 76.4 — Web Asset Sync & Automated GPU Regression Suite:** Synchronized packaged Studio assets (`python/knexflow_library/web/`) via `tools/sync-web-assets.js` and added unit tests in `tests/arena-controller.test.js` and `tests/telemetry-ui.test.js`, achieving **792 / 792 passing tests (341 Node.js + 451 Python)**.

---

#### Phase 28 — Release Preflight, Packaging & Cross-Platform/Browser Verification (Milestone 77) [COMPLETED]
*Completed preflight release hardening, cross-platform USB HID permission provisioning, offline wheel packaging audit, cross-browser capability/fallback verification, and High-DPI canvas scaling.*

- [x] **Milestone 77 — Release Preflight, Packaging & Cross-Platform/Browser Verification (`package.json`, `python/pyproject.toml`, `python/knexflow_library/__init__.py`, `docs/`, `tools/`, `js/`, `python/knexflow_library/transport.py`, `tests/`):**
  - [x] **Task 77.1 — Version Alignment & Metadata Sync:** Synchronized release version `1.0.0` across `package.json`, `python/pyproject.toml`, and `python/knexflow_library/__init__.py`.
  - [x] **Task 77.2 — Linux USB HID Permissions (`udev` Rules) & OS Setup Guide:** Authored `tools/99-knexflow.rules` (`VID: 0x2A3A`, `PID: 0x03E8`), `knexflow setup-linux-permissions` CLI, and `docs/OS_USB_PERMISSIONS.md` covering Linux, macOS, and Windows.
  - [x] **Task 77.3 — Python Wheel Build & Offline Static Asset Audit:** Verified `python -m build` and clean venv `pip install` bundle 100% of `python/knexflow_library/web/` assets (`vendor/`, `js/`, `css/`, `index.html`) with zero external CDN requests.
  - [x] **Task 77.4 (Task 77.4a–77.4c) — Cross-Browser Compatibility Matrix:** Added `detectBrowserCapabilities()` in `js/platform-bridge.js` and `KnexStudioClient.isWebHidSupported(nav)` fallback, verified non-WebHID SSE/REST fallback in `tests/studio-teleop.test.js`, and added WebKit `webkitAudioContext`, `'interrupted'`/`'suspended'` `ensureAudioUnlocked()`, and `bindUserGestureUnlock()` in `js/web-audio-runtime.js`.
  - [x] **Task 77.5 (Task 77.5a–77.5b) — Cross-OS Transport Matrix & High-DPI Canvas Scaling:** Added `format_hid_open_error()` and cross-OS HID tests (`tests/python/test_os_transport_matrix.py`), plus `syncCanvasDpi()` (`js/arena-controller.js`) and `syncScopeCanvasDpi()` (`js/telemetry-ui.js`) for Retina/High-DPI displays, achieving **914 / 914 passing tests (435 Node.js + 479 Python)**.

---

### 7.3 Wireless ESP32-S3 Bridge, Audio Offload, Python SDK & Offline Compiler Parity (Phases 29–32 / Milestones 78–86)

#### Phase 29 — Wireless ESP32-S3 Studio, WebSocket & BLE Bridge *(Completed & Merged to `main` — `c1823a3`)* [COMPLETED]
- **Physical Hardware Verified (2026-11-15 on `COM5`):** Flashed firmware (`arduino-cli upload`) + LittleFS Web Studio partition (`0x610000`, 76 gzipped assets); verified `Esp32SerialTransport("COM5")` + `probe_controller()` against live K'NEX Control Box (`8.75V`, Port 7 sound sensor, `hid_ready: true`); verified Web Bluetooth (`KNEXFlow-Bridge`) pairing in Web Studio. *(Note: `WIFI <ssid> <pass>` STA-mode TCP `:3333` / WS `:81` live test with Control Box remains optional whenever router credentials are configured.)*
- [x] **Milestone 78 — Wi-Fi TCP (`:3333`) & WebSocket Bridge (`firmware/esp32_knex_bridge/`, `js/esp32-client.js`, `python/knexflow_library/esp32.py`):**
  - [x] **Task 78.1 — Fix `Esp32TcpTransport` Init & Add Socket Unit Tests (`python/knexflow_library/esp32.py`, `tests/python/test_esp32.py`):**
    - Remove the stray `if hasattr(self._serial, "reset_input_buffer"):` block in `Esp32TcpTransport.__init__` (`esp32.py`) that raises `AttributeError`.
    - Add a mock-socket unit test in `tests/python/test_esp32.py` verifying `Esp32TcpTransport` connect, `ping()`, `get_status()`, `send_report()`, and `receive_report()`.
    - **Verify:** `python -m unittest tests/python/test_esp32.py -v`
  - [x] **Task 78.2 — Add WebSocket Server (`:81`) to ESP32 Firmware (`firmware/esp32_knex_bridge/esp32_knex_bridge.ino`):**
    - Add a lightweight RFC 6455 WebSocket server on port `81` (or `WebSocketsServer` / built-in handshake helper) that accepts text frames (`PING`, `STATUS`, `TX <128-hex>`) and broadcasts `emit_line()` (`RX <128-hex>`, `HID READY`, `HID DISCONNECTED`) to connected WebSocket clients alongside UART and TCP `:3333`.
    - Verify `WIFI <ssid> <pass>` STA mode and `Esp32TcpTransport` (`:3333`) + `KnexEsp32Client.connectWebSocket()` (`:81`) end-to-end with a live Control Box.
    - **Verify:** `arduino-cli compile --fqbn esp32:esp32:esp32s3:PSRAM=opi,FlashSize=16M firmware/esp32_knex_bridge`
- [x] **Milestone 79 — Standalone On-Chip Web Studio (`SoftAP` + `LittleFS`):**
  - [x] **Task 79.1 — Gzipped LittleFS Asset Packager & Short-Path Route Table (`tools/build_esp32_web_fs.py`, `tests/python/test_esp32_web_fs.py`):**
    - **Complication Avoided:** Raw Web Studio assets are ~3.17 MB across 76 files, and filenames like `vendor/fonts/jetbrains-mono-latin-400-normal.woff2` (37 chars, 50 chars with path) exceed the Arduino-ESP32 `LittleFS` 31-character object name limit (`CONFIG_LITTLEFS_OBJ_NAME_LEN = 32`), causing silent truncation if copied directly.
    - **Implementation:** Create `tools/build_esp32_web_fs.py` that reads the canonical synced web assets (`index.html`, `favicon.ico`, `css/`, `js/`, `vendor/`), compresses each file deterministically (`gzip.compress(data, compresslevel=9, mtime=0)`, ~829 KB total), writes short indexed files `/w/000.gz` .. `/w/075.gz` (all $\le 10$ chars) into `firmware/esp32_knex_bridge/data/w/`, and generates `firmware/esp32_knex_bridge/web_fs_routes.h` mapping exact URL paths (e.g. `"/vendor/fonts/jetbrains-mono-latin-400-normal.woff2"`) to `{ fs_path, mime_type, gz_size }` plus `manifest.json`. Support `--check` and `--output-dir` CLI flags.
    - **Verify:** `python tools/build_esp32_web_fs.py && python -m unittest tests/python/test_esp32_web_fs.py -v`
  - [x] **Task 79.2 — Custom 16 MB Partition Table (`firmware/esp32_knex_bridge/partitions.csv`):**
    - **Complication Avoided:** Default ESP32 partition scheme only allocates ~1.2 MB to `app0` and ~1.5 MB to `spiffs`, which gets tight when combining `EspUsbHost` + `WiFi` + `WebServer` + `BLE` + `LittleFS`.
    - **Implementation:** Add `firmware/esp32_knex_bridge/partitions.csv` configured for the 16 MB Flash on ESP32-S3-N16R8 (`app0` = 3 MB, `app1` = 3 MB, `spiffs`/`littlefs` = 9.9 MB) so `arduino-cli` automatically picks up the 16 MB layout during compilation.
    - **Verify:** `arduino-cli compile --fqbn esp32:esp32:esp32s3:PSRAM=opi,FlashSize=16M firmware/esp32_knex_bridge`
  - [x] **Task 79.3 — Firmware SoftAP (`WIFI_AP_STA`) + HTTP Gzipped LittleFS Server (`firmware/esp32_knex_bridge/esp32_knex_bridge.ino`):**
    - **Complication Avoided:** Using `WIFI_AP` alone drops any existing classroom `WIFI_STA` connection; browser requests also include cache-busting query strings (`?v=20261109a`) that must be stripped before route lookup.
    - **Implementation:**
      1. Configure `WiFi.mode(WIFI_AP_STA)` on boot and start a default SoftAP (`KNEXFlow-Bridge-XXXX`, default IP `192.168.4.1`) plus serial commands `AP <ssid> [password]` and `AP OFF`. Include `"ap_ip"` and `"ap_ssid"` in `STATUS` JSON.
      2. Mount `LittleFS.begin(false)` and start `WebServer` on port `80`.
      3. Serve `GET /api/esp32/status` returning JSON `{"mode":"esp32-onchip","board":"ESP32-S3-N16R8","hid_ready":...,"ws_port":81,"ap_ip":"192.168.4.1","sta_ip":"..."}`.
      4. For static requests, strip `?query`, map `"/"` to `"/index.html"`, look up the route in `web_fs_routes.h`, add headers `Content-Encoding: gzip` and `Cache-Control: public, max-age=3600`, and stream the `.gz` file from `LittleFS`. If `LittleFS` is unmounted or missing the file, serve a clean fallback HTML status banner on `"/"` or `404` otherwise.
    - **Verify:** `arduino-cli compile --fqbn esp32:esp32:esp32s3:PSRAM=opi,FlashSize=16M firmware/esp32_knex_bridge`
  - [x] **Task 79.4 — WebHID `HIDDevice` Adapter on `KnexEsp32Client` (`js/esp32-client.js`, `tests/esp32-client.test.js`):**
    - **Complication Avoided:** When Web Studio is served directly from the ESP32-S3 (`http://192.168.4.1/`), there is no Python `studio.py` server (`/api/compile`, `/api/upload-slot`, `/api/run-dev`). Wrapping `KnexEsp32Client` in a WebHID-compatible `HIDDevice` adapter lets `KnexHidEngine.attachDevice()`, `KnexHidUploader`, and `KnexBytecodeCompiler` (offline JS compiler) work transparently with zero duplicate protocol code.
    - **Implementation:** Add `asHidDevice()` method to `KnexEsp32Client` in `js/esp32-client.js` returning an object with `{ opened: true, vendorId: 0x2A3A, productId: 0x03E8, productName: "K'NEX Control Box (ESP32 Bridge)", open(), close(), sendReport(reportId, data), addEventListener('inputreport', fn), removeEventListener('inputreport', fn), oninputreport }` that forwards `sendReport` to `client.sendReport(data)` and emits `{ device, reportId: 0x00, data: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength) }` on incoming `RX` reports. Run `python tools/sync_web_assets.py`.
    - **Verify:** `node --test tests/esp32-client.test.js`
  - [x] **Task 79.5 — On-Chip Hosting Detection & Auto-WebSocket Attach (`js/platform-bridge.js`, `js/app.js`, `tests/platform-bridge.test.js`):**
    - **Complication Avoided:** Browsers on iPad/Chromebook connected to `http://192.168.4.1/` lack WebHID and Web Serial, and should not wait 2,500 ms for UART boot holdoff when connecting over WebSocket to an already-running ESP32 HTTP server.
    - **Implementation:**
      1. Add `isEsp32SoftApHost(win)` in `js/platform-bridge.js` (returns `true` when `location.hostname === '192.168.4.1'` or `window.__KNEX_ESP32_ONCHIP__ === true`) and include `hasWebBluetooth: Boolean(n && 'bluetooth' in n)` in `detectBrowserCapabilities()`.
      2. Add a helper `connectEsp32Bridge({ mode, url })` in `js/app.js` (and auto-probe `/api/esp32/status` on startup when `isEsp32SoftApHost` is true) that connects `KnexEsp32Client` via WebSocket (`ws://${location.hostname}:81` with `bootHoldoffMs: 0`) and attaches `esp32Client.asHidDevice()` to `hidEngine.attachDevice()`. Run `python tools/sync_web_assets.py`.
    - **Verify:** `node --test tests/platform-bridge.test.js tests/esp32-client.test.js`
  - [x] **Task 79.6 — CLI LittleFS Image Builder & Flasher (`python/knexflow_library/esp32.py`, `python/knexflow_library/__main__.py`, `tests/python/test_esp32.py`):**
    - Add `build_littlefs_partition()` / `knexflow esp32 --build-fs` (and optional `--flash-fs --port COMx`) in `esp32.py` and `__main__.py` that invokes `tools/build_esp32_web_fs.py` and locates `mklittlefs` / `esptool` from the Arduino ESP32 tools directory when available.
    - **Verify:** `python -m unittest tests/python/test_esp32.py -v`
- [x] **Milestone 80 — BLE GATT Bridge (`Web Bluetooth` & `bleak` Classroom Mode):**
  - [x] **Task 80.1 — BLE GATT NUS Service in ESP32 Firmware (`firmware/esp32_knex_bridge/esp32_knex_bridge.ino`):**
    - **Complication Avoided:** Standard BLE 4.0 default ATT MTU is 23 bytes (20-byte payload), whereas `RX <128-hex>\n` is 132 bytes. Using newline-terminated ASCII framing chunked into `<= (mtu - 3)` slices works at any negotiated MTU (from 20 bytes up to 244 bytes) and reuses `_consumeChunk()` without binary packet-boundary ambiguity.
    - **Implementation:**
      1. Define GATT UUIDs: Service `6e400001-b5a3-f393-e0a9-e50e24dcca9e`, TX Characteristic (Write / WriteNR, Host -> ESP32) `6e400002-b5a3-f393-e0a9-e50e24dcca9e`, RX Characteristic (Notify, ESP32 -> Host) `6e400003-b5a3-f393-e0a9-e50e24dcca9e`.
      2. Initialize `BLEDevice::init("KNEXFlow-Bridge")`, `BLEDevice::setMTU(247)`, start advertising on boot, and auto-restart advertising on client disconnect.
      3. Feed incoming TX characteristic writes into a line buffer (`g_ble_buf`) calling `handle_command_line()`, and in `emit_line()` send newline-terminated notifications over the RX characteristic in slices of `min(len, negotiated_mtu - 3)`.
    - **Verify:** `arduino-cli compile --fqbn esp32:esp32:esp32s3:PSRAM=opi,FlashSize=16M firmware/esp32_knex_bridge`
  - [x] **Task 80.2 — Web Bluetooth Transport in `KnexEsp32Client` (`js/esp32-client.js`, `tests/esp32-client.test.js`):**
    - **Complication Avoided:** Web Bluetooth `writeValueWithoutResponse` / `writeValue` fails if a single write exceeds the browser's negotiated GATT payload limit (especially on ChromeOS/Windows if MTU fallback occurs).
    - **Implementation:**
      1. Export constants `KNEX_BLE_SERVICE_UUID`, `KNEX_BLE_CHAR_TX_UUID`, `KNEX_BLE_CHAR_RX_UUID`, and `DEFAULT_BLE_CHUNK_SIZE = 180`.
      2. Add `KnexEsp32Client.isWebBluetoothSupported(nav)` and `async connectBle({ device = null, chunkSize = DEFAULT_BLE_CHUNK_SIZE } = {})` to `js/esp32-client.js`.
      3. Request device with `{ filters: [{ services: [KNEX_BLE_SERVICE_UUID] }, { namePrefix: 'KNEXFlow' }], optionalServices: [KNEX_BLE_SERVICE_UUID] }`, subscribe to `RX` characteristic notifications (`startNotifications()` + `'characteristicvaluechanged'` -> `_consumeChunk()`), slice outgoing `_writeLine()` payloads into `chunkSize` byte chunks, and handle `'gattserverdisconnected'`.
      4. Add mock Web Bluetooth unit tests in `tests/esp32-client.test.js` covering multi-chunk TX/RX reassembly, `asHidDevice()` integration, and disconnect cleanup. Run `python tools/sync_web_assets.py`.
    - **Verify:** `node --test tests/esp32-client.test.js`
  - [x] **Task 80.3 — Python `Esp32BleTransport` & `bleak` Discovery (`python/knexflow_library/esp32.py`, `python/knexflow_library/__main__.py`, `tests/python/test_esp32.py`):**
    - **Complication Avoided:** Python `bleak` is async (`asyncio`), whereas `knexflow_library` transports (`ReportTransport`) are synchronous (`send_report`, `receive_report`, `ping`, `get_status`). Calling `asyncio.run()` per packet breaks persistent GATT notification subscriptions.
    - **Implementation:**
      1. Add `discover_esp32_ble_devices(timeout_sec=4.0, scanner_cls=None)` and `Esp32BleTransport(_LineBridgeBase)` in `python/knexflow_library/esp32.py`.
      2. Run a dedicated background daemon `asyncio.AbstractEventLoop` thread inside `Esp32BleTransport` (or accept an injectable synchronous/fake `ble_adapter` for testing) so GATT notifications stream continuously into `self._handle_incoming_line()` while `_write_raw()` dispatches chunked GATT writes via `asyncio.run_coroutine_threadsafe()`.
      3. Add `--ble-scan` and `--ble <address-or-name>` flags to `knexflow esp32` in `python/knexflow_library/__main__.py`.
      4. Add offline unit tests in `tests/python/test_esp32.py` using a mock BLE adapter (no physical Bluetooth hardware or `bleak` package required for test pass).
    - **Verify:** `python -m unittest tests/python/test_esp32.py -v`
  - [x] **Task 80.4 — Web Studio Wireless Bridge UI Controls (`index.html`, `js/app.js`, `tests/webpage-integration.test.js`):**
    - Add wireless connection actions (ESP32 Web Serial, ESP32 Web Bluetooth BLE, and ESP32 WebSocket URL) to the Studio connection toolbar/menu so Chromebook, Android, and desktop users can pair in 1 click, routing the connected `KnexEsp32Client.asHidDevice()` directly into `KnexHidEngine`. Run `python tools/sync_web_assets.py`.
    - **Verify:** `python tools/test_all.py`
  - [x] **Task 80.5 — Post-Merge BLE, Wi-Fi Provisioning & Upload UX Enhancements (`618874d`..`795799c`):**
    - Added Android native BLE GATT bridge (`KnexBleManager.kt` / `window.KnexAndroidBle`) and ESP32 Wi-Fi STA setup from Web Studio (`configureWifi()`, `#esp32WifiApplyBtn` -> `WIFI <ssid> <pass>`).
    - Stabilized Header Flash button layout (`#headerFlashProgressFill` + floating `#headerFlashStatus`) and wired live `0%–100%` `onProgress` bars into Slot `0–9` and Slot `255` (`stageDevelopmentProgram` / `runDevelopmentProgram`, `#programUploadProgressContainer`).
    - Pipelined 256-byte BLE chunks via compact `TXN` framing (`sendReportNowait` microtask coalescing) and switched `knex_play_melody` to `5333 Hz` (`fast` quality), reducing melody payload size by ~33%.
    - **Verify:** `python tools/test_all.py` (**935 / 935 passing**: 446 Node.js + 489 Python)

---

#### Phase 30 — ESP32-S3 On-Device Melody Synthesis, ISD2130 Encoding Offload & PlatformIO Toolchain [COMPLETED]
- [x] **Milestone 81 — ESP32-S3 On-Device Audio Offload & PlatformIO `ESP32-S3-N16R8` Build System (`firmware/esp32_knex_bridge/`, `js/bytecode-compiler.js`, `js/firmware-ui.js`, `js/esp32-client.js`, `js/hid-uploader.js`, `python/knexflow_library/`, `index.html`, `js/app.js`):**
  - [x] **Task 81.1 — On-Device PSRAM Synthesizer, Fast ISD2130 ADPCM Encoder & USB-OTG HID Streamer (`firmware/esp32_knex_bridge/esp32_audio_offload.h`, `esp32_knex_bridge.ino`):**
    - Implemented `AUDIO_STAGE <slot> <sampleRate> <specs>` command synthesizing all 17 `MELODY_PRESETS` (`M:<preset>`), single notes (`N:<freq_x100>:<dur_ms>`), retro synth sweeps (`S:<sf_x100>:<ef_x100>:<dur_ms>:<wf>` across square/sine/sawtooth/triangle/noise), and custom `(freq, dur)` pairs (`P:...`) into 16-bit mono PCM in 8 MB Octal PSRAM.
    - Ported the `fast` 128-candidate Nuvoton ISD2130 4-bit Enhanced ADPCM encoder to C++ on ESP32-S3 (`240 MHz`), packing the 131,072-byte `soundArea` with exact pre-trailer 24-bit `soundChecksum`, streaming `'ME'` (Slot `255`) or `'MD'` Area 2 (Slots `0–9`) HID reports locally over 12 Mbps USB-OTG with semaphore-synchronized `0x4F` ACK / `0x4E` NAK handshaking (`g_hid_ack_sem`) and 50 Hz telemetry isolation (`g_waiting_hid_ack`), and replying `OK <soundLength> <soundChecksum>`. Exposed `"audio_offload":true` in `STATUS` and `/api/esp32/status`. **Physical Hardware Verified (2026-11-16 on `COM5`):** Flashed via PlatformIO (`pio run -t upload --upload-port COM5`), verified direct `stage_audio_offload(255, ...)` across all 4 spec types (`M:`, `N:`, `S:`, `P:`; `13,405 B`, checksum `1579454` in `1.19s`) and end-to-end `ProgramUploader.upload_dev()` (`1.34s` uncached offload + `'CA'` playback; `0.48s` cached reload with `sound_skipped=True`).
  - [x] **Task 81.2 — PlatformIO Migration & `ESP32-S3-N16R8` Hardware Configuration (`firmware/esp32_knex_bridge/platformio.ini`, `README.md`, `python/knexflow_library/esp32.py`, `__main__.py`):**
    - Migrated firmware & filesystem builds from `arduino-cli` to **PlatformIO** (`[env:esp32-s3-n16r8]`), pinning `platformio/espressif32@^8.0.0` (Arduino-ESP32 `3.3.12`), `tanakamasayuki/EspUsbHost@^2.10.2`, `tool-mklittlefs`, and `tool-esptool`.
    - Configured full **ESP32-S3-DevKitC-1 N16R8** hardware profile: `240 MHz` CPU, `16 MB` QIO Flash @ `80 MHz`, `8 MB` Octal (`qio_opi`) PSRAM (`-DBOARD_HAS_PSRAM`), custom `partitions.csv` (`3 MB` `app0`, `3 MB` `app1`, `~9.9 MB` `littlefs`), and dual USB-C port isolation (`-DARDUINO_USB_MODE=1`, `-DARDUINO_USB_CDC_ON_BOOT=0`).
    - Added `find_platformio_cli()`, `build_firmware_platformio()`, PlatformIO tool discovery in `find_arduino_esp32_tool()`, and `knexflow esp32 --build-fw / --flash-fw` CLI flags.
    - **Verify:** `pio run -d firmware/esp32_knex_bridge` (`RAM: 20.0% [65,464 B]`, `Flash: 41.4% [1,302,030 / 3,145,728 B]`), `pio run -d firmware/esp32_knex_bridge -t buildfs`, and `knexflow esp32 --build-fw` / `--build-fs`.
  - [x] **Task 81.3 — Cross-Compiler `soundDescriptors`, Uploader Offload & `#esp32AudioOffloadToggle` UI (`js/bytecode-compiler.js`, `js/firmware-ui.js`, `js/esp32-client.js`, `js/hid-uploader.js`, `python/knexflow_library/audio_pipeline.py`, `index.html`, `js/app.js`):**
    - Emitted compact `soundDescriptors` and `soundSampleRate` from both offline JS (`js/bytecode-compiler.js`) and Python (`audio_pipeline.py`) compilers and forwarded them through `prepareCompiledProgramPackage()` (`js/firmware-ui.js`).
    - Added `formatAudioOffloadSpec()`, `canOffloadAudioDescriptors()`, and `stageAudioOffload()` to `KnexEsp32Client` (`js/esp32-client.js`) and wired `KnexHidUploader` (`js/hid-uploader.js`) to offload Slot `255` (with `stagedOffloadKey` session deduplication) and Slots `0–9` (feeding ESP32's `soundLength`/`soundChecksum` into `'MD'` phase-3 finalize), falling back seamlessly to standard host `'ME'`/`'MD'` streaming when disabled or when non-offloadable `cue`/`voice` prompts are present.
    - Added `#esp32AudioOffloadToggle` in Serial & Protocol Settings (`index.html`, `js/app.js`), automatically enabled when connected via an ESP32-S3 bridge and disabled/greyed out when disconnected or on direct wired WebHID.
  - [x] **Task 81.4 — Asset Sync & Automated Regression Verification (`tests/esp32-client.test.js`, `tests/webpage-integration.test.js`, `tests/python/test_esp32.py`):**
    - Added unit and integration tests covering `AUDIO_STAGE` framing, `firmware-ui.js` descriptor forwarding, Slot `255` & Slot `0` offload/caching/fallback, `#esp32AudioOffloadToggle` UI transitions, Python `soundDescriptors` emission, and PlatformIO build helpers; synchronized Web/Android/LittleFS assets (`tools/sync_web_assets.py`, `tools/build_esp32_web_fs.py`).
    - **Verify:** `python tools/test_all.py` (**938 / 938 passing**: 448 Node.js + 490 Python)

---

#### Phase 31 — Python SDK Completeness, Native Python ESP32 Audio Offload, PEP 561 Typing & AI-Agent Reference Documentation [COMPLETED]
- [x] **Milestone 82 — Native Python `AUDIO_STAGE` Offload in `Esp32*Transport` & `ProgramUploader` (`python/knexflow_library/packages.py`, `esp32.py`, `transport.py`, `tests/python/test_esp32.py`):**
  - [x] **Task 82.1 — Preserve `sound_descriptors` & `sound_sample_rate` on `CompiledProgram` (`python/knexflow_library/packages.py`, `box.py`, `parser.py`):**
    - **Goal:** Allow Python `CompiledProgram` objects (returned by `KnexBox.compile()`, `compile_text()`, and `CompiledProgram.from_manifest()`) to carry the compact ESP32 audio offload metadata already emitted in compiler manifest dicts.
    - **Implementation:**
      1. Add optional fields `sound_descriptors: tuple[dict[str, Any], ...] = ()` and `sound_sample_rate: int = 8000` to `CompiledProgram` in `python/knexflow_library/packages.py`.
      2. In `CompiledProgram.from_manifest(manifest)`, parse `manifest.get("soundDescriptors")` into `tuple(dict(d) for d in ...)` and `int(manifest.get("soundSampleRate", 8000))`.
      3. In `CompiledProgram.to_manifest()`, include `"soundDescriptors": list(self.sound_descriptors)` and `"soundSampleRate": self.sound_sample_rate` when `self.sound_descriptors` is non-empty.
    - **Verify:** `python -m unittest tests/python/test_esp32.py -v`
  - [x] **Task 82.2 — Add `format_audio_offload_spec()`, `can_offload_audio_descriptors()`, and `stage_audio_offload()` to `_LineBridgeBase` (`python/knexflow_library/esp32.py`):**
    - **Goal:** Give `Esp32SerialTransport`, `Esp32TcpTransport`, and `Esp32BleTransport` native Python parity with `KnexEsp32Client.stageAudioOffload()` in `js/esp32-client.js`.
    - **Implementation:**
      1. Implement `format_audio_offload_spec(desc: dict[str, Any]) -> str | None` in `python/knexflow_library/esp32.py`:
         - `type == "melody"` -> `f"M:{desc['preset'].strip().lower()}"`
         - `type == "note"` -> `f"N:{round(float(desc['freq']) * 100)}:{max(1, round(float(desc['durationSec']) * 1000))}"`
         - `type == "synth"` -> `f"S:{round(float(desc['startFreq']) * 100)}:{round(float(desc['endFreq']) * 100)}:{max(1, round(float(desc['durationSec']) * 1000))}:{wf_code}"` (mapping `square->q`, `sine->s`, `sawtooth->w`, `triangle->t`, `noise->n`)
         - `type == "pairs"` -> `"P:" + ";".join(f"{round(float(f))},{max(1, round(float(d) * 1000))}" for f, d in desc["pairs"])`
         - Return `None` if `desc.get("offloadable") is False` or for unsupported types (`cue`, `voice`).
      2. Implement `can_offload_audio_descriptors(descriptors: Sequence[dict[str, Any]] | None) -> bool` returning `True` iff `descriptors` is non-empty and every entry produces a valid spec string.
      3. Add `stage_audio_offload(self, slot: int, descriptors: Sequence[dict[str, Any]], sample_rate: int = 8000, timeout_sec: float = 45.0) -> dict[str, int]` on `_LineBridgeBase` that sends `AUDIO_STAGE <slot> <sample_rate> <spec0|spec1|...>` via `self._send_control_command(..., timeout_sec=timeout_sec)` and parses `OK <soundLength> <soundChecksum>` into `{"slot": int(slot), "sound_length": int(length), "sound_checksum": int(checksum)}`. Export the new helper functions in `esp32.py` and `__init__.py`.
    - **Verify:** `python -m unittest tests/python/test_esp32.py -v`
  - [x] **Task 82.3 — Integrate ESP32 Audio Offload into Python `ProgramUploader` (`python/knexflow_library/transport.py`, `tests/python/test_esp32.py`):**
    - **Goal:** Automatically offload audio synthesis and ISD2130 encoding to the ESP32-S3 when uploading from Python (`ProgramUploader.upload_dev()` and `ProgramUploader.upload_to_slot()`, `box.run()`, `box.upload()`, or `knexflow run`/`upload`) over an ESP32 Serial, Wi-Fi TCP, or BLE transport.
    - **Implementation:**
      1. Add `_get_esp32_offload_transport(self)` on `ProgramUploader` (`transport.py`) that unwraps `DemuxedTransport` (if wrapped) and returns the underlying transport if `hasattr(t, "stage_audio_offload")` is true.
      2. Add `audio_offload: bool = True` parameter to `upload_to_slot()` and `upload_dev()`.
      3. In `upload_dev()` (Slot `255`): when `audio_offload` is true, `esp32_transport` is present, and `can_offload_audio_descriptors(compiled.sound_descriptors)` is true, compute a session cache key `(compiled.sound_sample_rate, specs_joined)`. If cached in `_DEV_SOUND_SESSION_CACHE` (and not `force_sound_reload`), skip `stage_audio_offload` (`sound_skipped = True`); otherwise invoke `esp32_transport.stage_audio_offload(255, compiled.sound_descriptors, compiled.sound_sample_rate)` and cache the returned `(sound_length, sound_checksum)`.
      4. In `upload_to_slot()` (Slots `0–9`): after transferring Area `0` (Control) and Area `1` (Image), if offloadable on `esp32_transport`, call `stage_audio_offload(slot, ...)` instead of streaming Area `2` (`'MD'` 128 KB sound area) from host Python, and pass the ESP32's returned `sound_length` and `sound_checksum` into `_finalize_download()` (`'MD'` phase `3`).
      5. Fall back cleanly to standard host `'ME'`/`'MD'` sound transfer when `audio_offload=False` or when non-offloadable `cue`/`voice` descriptors are present.
      6. Add unit tests in `tests/python/test_esp32.py` covering Python `ProgramUploader` Slot `255` offload + session caching, Slot `0` offload + phase-3 finalize checksum, and automatic fallback on `cue`/`voice` descriptors.
    - **Verify:** `python -m unittest tests/python/test_esp32.py -v && python tools/test_all.py`
- [x] **Milestone 83 — PEP 561 `py.typed` Marker, Package Hygiene & Runnable ESP32 Bridge Example (`python/knexflow_library/py.typed`, `python/pyproject.toml`, `examples/esp32_wireless_bridge.py`):**
  - [x] **Task 83.1 — Add PEP 561 `py.typed` Marker & Package Data Rules (`python/knexflow_library/py.typed`, `python/pyproject.toml`, `python/MANIFEST.in`):**
    - **Goal:** Enable static type checkers (Pylance, Mypy, Pyright, Cursor) and AI coding agents inspecting an installed `knexflow` wheel to automatically use `knexflow_library`'s inline type hints.
    - **Implementation:**
      1. Create an empty `python/knexflow_library/py.typed` marker file.
      2. Update `[tool.setuptools.package-data]` in `python/pyproject.toml` to `"*" = ["py.typed", "web/**/*", "web/*"]` and add `include knexflow_library/py.typed` to `python/MANIFEST.in`.
      3. Align version strings if needed and verify no untracked build artifacts exist under `python/`.
    - **Verify:** `python tools/test_all.py`
  - [x] **Task 83.2 — Create Runnable ESP32-S3 Wireless Bridge Example Script (`examples/esp32_wireless_bridge.py`, `tests/python/test_esp32.py`):**
    - **Goal:** Provide a clear, copy-pasteable reference script in `examples/` showing how to discover and use the ESP32-S3 bridge over Serial, Standalone SoftAP Wi-Fi TCP (`192.168.4.1:3333`), and BLE GATT (`KNEXFlow-Bridge`) with on-device audio offload.
    - **Implementation:**
      1. Create `examples/esp32_wireless_bridge.py` with CLI flags `--port COMx`, `--host 192.168.4.1`, `--ble KNEXFlow-Bridge`, `--slot 255`, and `--dry-run`.
      2. In the script, build a `KnexBox("ESP32 Wireless Rover")` program that displays status text on the 128×64 LCD, plays a melody (`box.play_rtttl("tetris")`) and retro synth effect, runs Motors A & B, and stages/starts on Slot `255` via `ProgramUploader(transport).upload_dev(compiled, start_after_upload=True)`.
      3. In `--dry-run` mode, use an in-memory mock ESP32 bridge transport so users and CI tests can execute `python examples/esp32_wireless_bridge.py --dry-run` without physical hardware connected.
      4. Add a unit test in `tests/python/test_esp32.py` invoking `esp32_wireless_bridge.main(["--dry-run"])` and asserting exit code `0`.
    - **Verify:** `python examples/esp32_wireless_bridge.py --dry-run && python -m unittest tests/python/test_esp32.py -v`
- [x] **Milestone 84 — Comprehensive Python SDK & AI-Agent Reference Documentation (`docs/PYTHON_SDK_REFERENCE.md`, `docs/PYTHON_SUBSYSTEM_ANALYSIS.md`, `python/README.md`):**
  - [x] **Task 84.1 — Author Complete Single-File Python SDK & AI-Agent Reference (`docs/PYTHON_SDK_REFERENCE.md`):**
    - **Goal:** Give human developers and LLM/AI agents a single, authoritative markdown reference covering 100% of the Python SDK surface area (automatically synced into `python/knexflow_library/web/docs/PYTHON_SDK_REFERENCE.md` so it ships inside the PyPI wheel).
    - **Implementation:**
      1. Create `docs/PYTHON_SDK_REFERENCE.md` covering:
         - **Package Overview & Safety Rules:** `import knexflow` vs `import knexflow_library`, extras (`[hid]`, `[esp32]`, `[desktop]`), Stored Slots `0–9` (manual keypad start; never auto-send `'CA'`) vs Volatile Dev Slot `255` (`upload_dev` + `'CA'`).
         - **`KnexBox` Fluent API (`box.py`):** Complete method table + runnable examples for Motors, Drivetrain, Control Flow, Parameterized Procedures (`def`/`call`/`return`), 16-Thread Concurrency & Joins (`thread`/`join_thread`), Variables & Bounded Dynamic Arrays ($N \le 8$), Smart-Lowered Math (`abs`, `min`, `max`, `clamp`, `%`, `sqrt`, `pow`, `log2`, `sin`, `cos`), Audio (`tone`, `play_note`, `play_melody`, `play_rtttl`, `cue`, `say`, `sound`), 128×64 LCD Graphics (`clear_lcd`, `display_text`, `display_image`, `load_gif`, `show_lion_mascot`), and Execution (`compile`, `upload`, `upload_dev`, `run`, `play_on_hardware`, `run_tethered`).
         - **VEX-Style Classroom API (`knexflow_library.devices`):** `Brain`, `Motor`, `Drivetrain`, `Bumper`, `DistanceSensor`, `OpticalSensor`, `TouchLED`.
         - **KinexBasic Text Compiler, Formatter & Linter (`parser.py`, `formatter.py`):** `parse_text`, `compile_text`, `format_kinexbasic`, `lint_kinexbasic`.
         - **Hardware Transports & ESP32-S3 Bridge (`transport.py`, `esp32.py`):** `HidApiTransport`, `PyWinUsbTransport`, `DemuxedTransport`, `Esp32SerialTransport`, `Esp32TcpTransport`, `Esp32BleTransport`, `ProgramUploader`, `stage_audio_offload`, `build_firmware_platformio`, `build_littlefs_partition`.
         - **Portable `.knexproj` Bundler, Debugger, Navigation, CAD & ROS 2:** `KnexProject` (`project.py`), `ControllerDebugger` (`debugger.py`), `PathNavigator` (`navigation/`), `parse_cad_file` (`cad/`), and `KnexRosBridge` (`ros/`).
      2. Run `python tools/sync_web_assets.py` so `docs/PYTHON_SDK_REFERENCE.md` is copied into `python/knexflow_library/web/docs/` and `android/app/src/main/assets/web/docs/`.
    - **Verify:** `python tools/sync_web_assets.py --check && python tools/test_all.py`
  - [x] **Task 84.2 — Refresh `docs/PYTHON_SUBSYSTEM_ANALYSIS.md`, Link from `python/README.md` & Run Final Phase 31 Gate:**
    - **Goal:** Bring `docs/PYTHON_SUBSYSTEM_ANALYSIS.md` up to date with Phases 5–31 and link all reference docs from `python/README.md`.
    - **Implementation:**
      1. Update the architecture diagram and module breakdown in `docs/PYTHON_SUBSYSTEM_ANALYSIS.md` to include the 5-module compiler split (`compiler*.py`), Symbolic IR (`ir.py`, `codegen.py`), pure-software ISD2130 codec & vocal tract cues (`isd2130.py`, `audio_cues.py`), ESP32-S3 Serial/TCP/BLE bridge & audio offload (`esp32.py`), `.knexproj` bundler (`project.py`), and in-flight hardware debugger (`debugger.py`).
      2. Add a "Documentation & Examples Index" section in `python/README.md` linking to `docs/PYTHON_SDK_REFERENCE.md`, `docs/PYTHON_SUBSYSTEM_ANALYSIS.md`, `docs/KNEXFLOW_TECHNICAL_SPECIFICATION.md`, `docs/grammar_text_dsl.ebnf`, and `examples/esp32_wireless_bridge.py`.
      3. Run `python tools/sync_web_assets.py`, `python tools/build_esp32_web_fs.py --check`, and `python tools/test_all.py`, then commit cleanly following the Phase 31 Git rules.
    - **Verify:** `python tools/sync_web_assets.py --check && python tools/build_esp32_web_fs.py --check && python tools/test_all.py` (**943 / 943 passing**: 448 Node.js + 495 Python)

---

#### Phase 32 — Cross-Language 100% Parity & Offline Compiler Completeness (Milestones 85–86) [COMPLETED]
- [x] **Milestone 85 — Offline JS Bytecode Compiler (`js/bytecode-compiler.js`) Field-Name Alignment & 12-Block Lowering Parity (`js/bytecode-compiler.js`, `tests/bytecode-compiler.test.js`):**
  - [x] **Task 85.1 — Align 4 Blockly XML Field Names in `js/bytecode-compiler.js` with `js/blocks.js` & Python Compiler (`js/bytecode-compiler.js`, `js/firmware-ui.js`, `js/app.js`, `js/esp32-client.js`, `firmware/esp32_knex_bridge/esp32_knex_bridge.ino`):**
    - **Goal:** Ensure Blockly XML exported from the visual workspace or compiled from KinexBasic (`compileTextToXml`) compiles cleanly in standalone browser / Android / Tauri / ESP32 SoftAP mode without requiring the Python `studio.py` backend, and ensure 50 Hz WebSocket telemetry and slot flashing (`0–9` and `255`) operate reliably on `http://192.168.4.1/`.
    - **Implementation:**
      1. `knex_variable_set`: Read `_field(b, 'NAME', _field(b, 'VAR', 'count'))` so both canonical `NAME` (`blocks.js`, `text-xml-compiler.js`, `compiler_blocks.py`) and legacy `VAR` field names resolve identically.
      2. `knex_if_variable`: Read `left = _field(b, 'LEFT', _field(b, 'VAR', 'count'))`, `op = _field(b, 'OPERATOR', _field(b, 'OP', '<'))`, and `right = _field(b, 'RIGHT', _field(b, 'VALUE', '3'))`.
      3. `knex_if_sensor_distance`: Read `op = _field(b, 'OPERATOR', _field(b, 'OP', '<'))` and `threshold = _field(b, 'THRESHOLD', _field(b, 'VALUE', '150'))`.
      4. `knex_if_boolean`: Parse canonical `CONDITION` field (`button(1..6) == 1`, `button(1..6) != 0`, etc., matching `compiler_blocks.py`) while retaining fallback support for `PORT`/`OP`/`VALUE`.
      5. Fixed cross-core LwIP socket race in `esp32_knex_bridge.ino` by queuing 50 Hz USB Host HID reports (`g_hid_rx_queue`) from Core 0 (`usb_client_task`) to Core 1 (`loopTask`) and writing single-buffer WebSocket frames with `TCP_NODELAY`; updated `js/firmware-ui.js` to compile directly with `KnexBytecodeCompiler` on ESP32 SoftAP / bridge connections (and on HTTP 404 static servers); defaulted `state.transportMode` to `'esp32-ws'` on `192.168.4.1` and prevented duplicate `inputreport` dispatch in `js/esp32-client.js`.
    - **Verify:** `node --test tests/bytecode-compiler.test.js` & flashed firmware + `2 MB` LittleFS image (`0x610000`) to physical `ESP32-S3-N16R8` (`COM5`).
  - [x] **Task 85.2 — Implement Smart Lowering for 12 Remaining Advanced Blocks in Offline JS Compiler (`js/bytecode-compiler.js`, `tests/bytecode-compiler.test.js`):**
    - **Goal:** Bring `js/bytecode-compiler.js` from 41/53 blocks to **53/53 (100%)** Blockly block coverage, matching Python's `compiler.py` / `compiler_blocks.py` / `compiler_flow.py` smart lowering in pure offline JavaScript.
    - **Implementation:**
      1. **Sensor Conditionals (`knex_if_sensor_color`, `knex_if_sensor_light`):** Emit `0x0E DECISION` with optical color (`0x30 + port - 1` / `0x40 + port - 1` or `0x38 + port - 1` range) and light (`0x10 + port - 1` / `0x20 + port - 1` / `0x50 + port - 1` diff) RPN tokens, plus sensor ID `2` (`offset 31 + port`) and LED/gain configuration (`offset 56 + port - 1`).
      2. **Multi-Branch & Loop Control (`knex_switch_case`, `knex_loop_break`, `knex_loop_continue`, `knex_procedure_return`):** Lower `knex_switch_case` (`CASES` JSON) into chained `0x0E DECISION` branches; thread loop exit/head labels through `knex_while` / `knex_forever` for `knex_loop_break` and `knex_loop_continue` (`0x89` unconditional jump); emit `0x06 RETURN_FROM_SUB` for `knex_procedure_return`.
      3. **Procedure Call Repeat & Parameter Passing (`knex_procedure_call`):** Support the `TIMES` repeat expression and `ARGS` parameter register assignments (`var5`..`var15`) before `0x05 GOSUB`.
      4. **Thread Control & Synchronization (`knex_stop_thread`, `knex_stop_all_threads`, `knex_thread_join`):** Emit `0x04 END_THREAD` for `knex_stop_thread`, `0x03 END_PROGRAM` for `knex_stop_all_threads`, and synthesize the `_tdone_<thread>` completion variable polling loop for `knex_thread_join`.
      5. **Waypoints & Bounded Dynamic Arrays (`knex_navigate_waypoint`, `knex_array_decl`, `knex_array_set`):** Lower `knex_navigate_waypoint(X, Y, SPEED)` into two-phase differential turn + forward distance rotation instructions using drivetrain geometry; lower `knex_array_decl` and `knex_array_set` ($N \le 8$) into static element registers (`_arr_<name>_0..7`) and nested `0x0E DECISION` dispatch trees for runtime index expressions (`arr[i]`).
      6. Run `python tools/sync_web_assets.py` and `python tools/build_esp32_web_fs.py`.
    - **Verify:** `node --test tests/bytecode-compiler.test.js && python tools/test_all.py`
- [x] **Milestone 86 — Blockly-to-Text Decompiler (`js/text-xml-compiler.js`) & Synth Preset Alias Parity (`js/text-xml-compiler.js`, `python/knexflow_library/synth.py`, `js/audio-synth.js`, `firmware/esp32_knex_bridge/esp32_audio_offload.h`):**
  - [x] **Task 86.1 — Add 5 Missing Block Types to `blockChainToText` Decompiler (`js/text-xml-compiler.js`, `tests/text-programming.test.js`):**
    - **Goal:** Achieve 100% lossless round-trip decompilation (`Text -> XML -> Text`) across all 53 Blockly blocks when switching between the Visual Blocks and KinexBasic Code editors in Web Studio.
    - **Implementation:**
      1. Add decompilation cases in `blockChainToText()` (`js/text-xml-compiler.js`) for:
         - `knex_wait_until`: emit `wait until <CONDITION> timeout <TIMEOUT>` (and `else:` block if `ELSE` statement input is present).
         - `knex_switch_case`: parse `EXPRESSION`, `CASES` JSON, and `CASE0..N` / `DEFAULT` statement inputs into `switch <expr>:` / `case <val>:` / `default:`.
         - `knex_array_decl`: emit `array <NAME>[<SIZE>] = [<VALUES>]`.
         - `knex_array_set`: emit `set <NAME>[<INDEX>] = <VALUE>`.
         - `knex_synth_custom`: emit `synth <WAVEFORM> from <START_FREQ> to <END_FREQ> for <DURATION>s` (with optional `at <VOLUME>%`).
      2. Add round-trip unit tests (`compileTextToXml` -> `workspaceToText` -> `compileTextToXml`) for all 5 constructs in `tests/text-programming.test.js`.
      3. Run `python tools/sync_web_assets.py` and `python tools/build_esp32_web_fs.py`.
    - **Verify:** `node --test tests/text-programming.test.js`
  - [x] **Task 86.2 — Unify Retro Synth Effect Presets Across Python, Web Audio & ESP32-S3 Offload (`python/knexflow_library/synth.py`, `js/audio-synth.js`, `js/bytecode-compiler.js`, `firmware/esp32_knex_bridge/esp32_audio_offload.h`):**
    - **Goal:** Ensure every named synth effect preset works identically in Web Audio preview (`js/audio-synth.js`), Offline JS compilation (`js/bytecode-compiler.js`), Python compilation (`python/knexflow_library/synth.py`), and ESP32-S3 `AUDIO_STAGE` offload (`esp32_audio_offload.h`).
    - **Implementation:**
      1. Add the 4 shorthand synth aliases (`beep`, `chirp`, `alert`, `click`) from `js/bytecode-compiler.js` (`SYNTH_PRESETS`) into `RETRO_PRESETS` in `python/knexflow_library/synth.py` and `js/audio-synth.js`.
      2. Ensure `js/bytecode-compiler.js` `SYNTH_PRESETS` includes all 8 canonical `RETRO_PRESETS` (`laser`, `jump`, `powerup`, `coin`, `explosion`, `hit`, `alarm`, `siren`) alongside the 4 shorthand aliases (`12` total presets across all runtimes).
      3. Run `python tools/sync_web_assets.py` and `python tools/build_esp32_web_fs.py`.
    - **Verify:** `python tools/test_all.py`
