# K'NEX Flow Architecture & Future Refactoring Roadmap

> **Status:** Phases 1–8 Completed; Phases 9–12 Proposed for Post-Standalone & Multi-Platform Architecture (`856/856` Tests Passing: `385` Node.js, `471` Python)  
> **Updated:** November 2026  
> **Scope:** Full-stack architecture of `knexflow_lib` (Python core library, Web Studio IDE, Text DSL, Pure-JS Offline Bytecode Compiler, Standalone Desktop/Mobile Apps, and test infrastructure)

---

## 1. Executive Summary & Context

`knexflow_lib` has evolved into a full-featured, multi-platform robotics programming ecosystem for the official K'NEX Computer Control Box (`VID: 0x2A3A`, `PID: 0x03E8`). It features:
- **Dual-Mode & State-Machine Programming:** Visual (Blockly), textual (KinexBasic / Pythonic DSL), Python SDK (`KnexBox`), and IEC 61131-3 Sequential Function Chart (SFC) interactive state-machine stepper (`js/sfc-model.js`, `js/sfc-view.js`).
- **Dual Bytecode Compilers (Python & Offline Pure-JS):**
  - An offline, stdlib-only Python compiler and disassembler achieving 100% byte-exact parity with all 57 official vendor fixtures, backed by a compile-time bytecode CFG validator (`validate_bytecode_cfg`).
  - A pure-JavaScript offline bytecode and ISD2130 audio compiler (`js/bytecode-compiler.js`) enabling 100% serverless on-device compilation inside the Android APK and static web hosts.
- **Studio 2.0 & Workspace Perspectives:**
  - Four ergonomic workspace perspectives (`simplified` Student `F1`, `programming` `F2`, `debugging` `F3`, `advanced` `F4` in `js/workspace-views.js`) with resizable split-pane 2D physics arena (`js/split-layout.js`, `js/virtual-arena.js`) and hardware dock density modes (`essential` vs. `full`).
  - Visual 128×64 LCD Pixel & Sprite Studio (`js/image-editor.js`, `image.py`), portable `.knexproj` project bundler (`js/project-bundler.js`, `project.py`), procedural 8-bit audio synth, and 3-formant robotic voice cues (`audio_cues.py`, `js/audio-cues.js`).
- **Four Execution & Standalone App Targets:**
  1. **Web Studio (`index.html` + `studio.py`):** Chromium WebHID direct transport with transparent HTTP/SSE fallback (`KnexStudioClient`) for Firefox/Safari.
  2. **Python Standalone Desktop (`desktop.py` + `tools/build_standalone.py`):** Native `pywebview` window manager (with chromeless `--app` browser fallback) and PyInstaller single-file/folder bundler.
  3. **Tauri v2 Native Micro-Binary (`src-tauri/` + `js/tauri-shell.js`):** ~14 MB native Rust/WebView2 desktop app using zero-port `stdin`/`stdout` IPC (`knexflow compile --stdin`), OS system tray E-Stop, and dynamic window title synchronization.
  4. **Android Native USB-OTG App (`android/` + `js/android-bridge.js`):** Kotlin `UsbManager` 64-byte HID bridge polyfilling `navigator.hid`, `WebViewAssetLoader` offline asset hosting, and Storage Access Framework (SAF) file import/export.

**Historical Progress (Phases 1–8):**
- **`compiler.py` (Phases 1, 2 & 5):** Reduced from 3,799L $\rightarrow$ 608L across 5 modules (`compiler_blocks.py`, `compiler_expressions.py`, `compiler_flow.py`, `compiler_charts.py`) plus `ir.py`, `codegen.py`, and `audio_pipeline.py`.
- **`box.py` (Phase 4):** Extracted `builder.py` (711L), `kinematics.py` (321L), `media.py` (250L), and `project.py` (247L).
- **`js/programming.js` (Phases 1, 3 & 7):** Extracted `sfc-model.js` (795L), `sfc-view.js` (1,006L), `blocks.js` (926L), `generators.js` (316L), `program-repository.js` (127L), and `text-xml-compiler.js` (667L).
- **`js/app.js` (Phases 6 & 8):** Extracted 8 focused UI/controller modules: `web-audio-runtime.js` (410L), `debugger-ui.js` (390L), `telemetry-ui.js` (813L), `direct-control-ui.js` (460L), `arena-controller.js` (400L), `synth-studio-ui.js` (387L), `simulator-ui.js` (394L), and `firmware-ui.js` (657L), reducing `js/app.js` from 2,620L $\rightarrow$ 1,729L.
- **`js/text-programming.js` (Phase 7):** Extracted `text-lexer.js` (458L), `text-xml-compiler.js` (667L), `text-runtime.js` (286L), and `text-formatter.js` (612L).

**Current Assessment (Post-Standalone Apps & Perspectives Expansion):**
While the new native shells (`src-tauri/`, `android/`, `desktop.py`) and perspective modules (`workspace-views.js`, `split-layout.js`, `doc-reader.js`) are compact and well-isolated, the standalone expansion introduced:
1. A new 1,489-line pure-JS compiler monolith (`js/bytecode-compiler.js`) with internal audio/protocol duplication.
2. Duplicated platform-detection and compilation routing logic across `js/firmware-ui.js`, `js/studio-client.js`, and `js/tauri-shell.js`.
3. Tri-target web asset synchronization requirements (`root` $\leftrightarrow$ `python/knexflow_library/web/` $\leftrightarrow$ `android/app/src/main/assets/web/`).
4. Regrowth in `js/programming.js` (2,509L), `python/knexflow_library/box.py` (2,354L), `js/text-programming.js` (2,104L), `js/hid-engine.js` (1,537L), and `python/knexflow_library/__main__.py` (1,440L).

---

## 2. Current Codebase Inventory & Status Profile

### Python Backend (`python/knexflow_library/`)
```
Directory                  File                         Lines     Status & Primary Role
─────────────────────────────────────────────────────────────────────────────────────────────────────────────
python/knexflow_library/   box.py                       2,354     ⚠️ GOD FILE: Fluent SDK facade, live USB session, tethered RPC, cues, visuals
python/knexflow_library/   __main__.py                  1,440     ⚠️ LARGE MODULE: 24 CLI subcommands (--stdin pipe, desktop app, flash, ROS, CAD)
python/knexflow_library/   compiler_flow.py             1,365     ⚠️ LARGE MODULE: Single-chart conditional, switch & while-loop lowering
python/knexflow_library/   parser.py                    1,277     ⚠️ LARGE MODULE: Python-side KinexBasic parser & smart lowering
python/knexflow_library/   compiler_charts.py           1,114     ⚠️ LARGE MODULE: Procedure (Gosub/Return) & 16-thread concurrent lowering
python/knexflow_library/   ld_model.py                    990     ✅ DONE: IEC 61131-3 Ladder Diagram model (headless)
python/knexflow_library/   image.py                       896     ✅ DONE: 128×64 monochrome LCD bitmap & GIF codec
python/knexflow_library/   studio.py                      857     ✅ DONE: Hardened loopback HTTP/SSE server & _POST_ROUTES dispatch table
python/knexflow_library/   visual/timeline.py             782     ✅ DONE: Offline execution timeline simulator
python/knexflow_library/   builder.py                     711     ✅ DONE (Phase 4): AST nodes & 14 control-flow/event context managers
python/knexflow_library/   devices.py                     670     ✅ DONE: VEX-style classroom hardware abstractions (Brain, Drivetrain, etc.)
python/knexflow_library/   ld_transpiler.py               668     ✅ DONE: Ladder Diagram to KinexBasic/Blockly transpiler (headless)
python/knexflow_library/   drive.py                       637     ✅ DONE: High-level drivetrain & interactive teleop controller
python/knexflow_library/   transport.py                   625     ✅ DONE: Demuxed USB HID (hidapi + PyWinUsb) & serial transport
python/knexflow_library/   compiler.py                    608     ✅ DONE (was 3,799L): Public compiler facade, CFG validator & linear chart
python/knexflow_library/   compiler_blocks.py             597     ✅ DONE (Phase 5): Constants, XML AST helpers, block encoders & manifest builder
python/knexflow_library/   synth.py                       560     ✅ DONE: Procedural 8-bit audio synthesizer
python/knexflow_library/   tui.py                         547     ✅ DONE: Terminal UI dashboard
python/knexflow_library/   compiler_expressions.py        534     ✅ DONE (Phase 5): RPN expression compiler & boolean condition parser
python/knexflow_library/   packages.py                    480     ✅ DONE: .knex & .knexpackage archive handling
python/knexflow_library/   formatter.py                   475     ✅ DONE: KinexBasic code formatter & linter
python/knexflow_library/   audio.py                       440     ✅ DONE: 12-TET note & RTTTL melody generator
python/knexflow_library/   isd2130.py                     431     ✅ DONE: Nuvoton ISD2130 ADPCM codec & partition builder
python/knexflow_library/   audio_cues.py                  388     ✅ DONE: Procedural telemetry cues & 3-formant voice synthesizer
python/knexflow_library/   debugger.py                    331     ✅ DONE: Hardware breakpoint & RAM watch controller (CA-CH)
python/knexflow_library/   kinematics.py                  321     ✅ DONE (Phase 4): Differential drive & optical line-follower service
python/knexflow_library/   production.py                  295     ✅ DONE: Factory diagnostics & EEPROM ultrasonic calibration
python/knexflow_library/   media.py                       250     ✅ DONE (Phase 4): LCD animation, mascot & RTTTL audio service
python/knexflow_library/   project.py                     247     ✅ DONE: Portable .knexproj bundle packager with CRC32
python/knexflow_library/   audio_pipeline.py              240     ✅ DONE (Phase 1): Visual audio synth preprocessing & soundArea packing
python/knexflow_library/   desktop.py                     230     ✅ DONE: Pywebview standalone desktop launcher & window geometry manager
python/knexflow_library/   codegen.py                     199     ✅ DONE (Phase 2): Two-pass label-resolving assembler
python/knexflow_library/   ir.py                          135     ✅ DONE (Phase 2): Typed symbolic IR (Opcode, Label, Instruction, ProgramIR)
```

### JavaScript Frontend, HTML & CSS
```
Directory                  File                         Lines     Status & Primary Role
─────────────────────────────────────────────────────────────────────────────────────────────────────────────
js/                        programming.js               2,509     ⚠️ GOD FILE: IDE controller, Blockly/Text/SFC/LCD sync, bundler UI, runner
./                         index.html                   2,160     ⚠️ LARGE FILE: Single-page application markup, perspectives, modals, overlays
js/                        text-programming.js          2,104     ⚠️ GOD FILE: KinexBasic statement parser, array desugaring, AST validator
js/                        app.js                       1,729     ⚠️ LARGE COORDINATOR (was 2,620L): Connection lifecycle, telemetry glue, keybinds
js/                        hid-engine.js                1,537     ⚠️ LARGE MODULE: WebHID transport, hotplug/wake, 50Hz decoder & flash state machine
css/                       custom.css                   1,522     ⚠️ LARGE STYLESHEET: Theme rules, Blockly overrides & 4-perspective layout matrix
js/                        bytecode-compiler.js         1,489     ⚠️ NEW MONOLITH: Offline JS Blockly-to-bytecode compiler, IR & audio synth
js/                        virtual-arena.js             1,175     ✅ DONE: 2D/3D canvas physics, raycasting & collision engine
js/                        ld-model.js                  1,108     ✅ DONE: IEC 61131-3 Ladder Diagram AST & rung model (headless)
js/                        sfc-view.js                  1,006     ✅ DONE (Phase 1): SFC DOM renderer & interactive token stepper
js/                        blocks.js                      926     ✅ DONE (Phase 3): 53 custom Blockly block definitions
js/                        telemetry-ui.js                813     ✅ DONE (Phase 6): 50 Hz sensor cards, mic VU, battery badge, oscilloscope
js/                        protocol-knex.js               796     ✅ DONE: 64-byte packet framing & command protocol
js/                        sfc-model.js                   795     ✅ DONE (Phase 1): Pure IEC 61131-3 SFC graph model (zero DOM)
js/                        ld-transpiler.js               711     ✅ DONE: Ladder Diagram transpiler (headless)
js/                        image-editor.js                679     ✅ DONE: 128×64 LCD sprite & animation editor core
js/                        text-xml-compiler.js           667     ✅ DONE (Phase 7): AST-to-Blockly XML compiler & round-trip decompiler
js/                        audio-synth.js                 662     ✅ DONE: Web Audio procedural synth
js/                        firmware-ui.js                 657     ✅ DONE (Phase 8): Header slot flash, progress UI, package inspector & profiler bar
js/                        isd2130-encoder.js             615     ✅ DONE: Nuvoton ISD2130 ADPCM encoder
js/                        text-formatter.js              612     ✅ DONE: KinexBasic code formatter, linter & syntax highlighter
js/                        direct-control-ui.js           460     ✅ DONE (Phase 6): Motor sliders, sync drive & rotation requests
js/                        text-lexer.js                  458     ✅ DONE (Phase 7): Lexer, indentation analyzer, expression & condition parser
js/                        studio-client.js               444     ✅ DONE: Local Python Studio HTTP/SSE proxy client
js/                        web-audio-runtime.js           410     ✅ DONE (Phase 6): 12-TET notes, melody sequencer, procedural tone/synth
js/                        arena-controller.js            400     ✅ DONE (Phase 8): 2D arena physics loop, split-pane HUD & pointer drag bindings
js/                        simulator-ui.js                394     ✅ DONE (Phase 8): Synthetic 7-port telemetry generator & sensor scenarios
js/                        debugger-ui.js                 390     ✅ DONE (Phase 6): In-flight debugger (CD/CE/CC/CB), Packet 3 PCs, CG RAM
js/                        synth-studio-ui.js             387     ✅ DONE (Phase 8): Procedural audio synth modal & waveform/spectrogram canvas
js/                        audio-cues.js                  378     ✅ DONE: Browser telemetry cues & 3-formant robotic voice synth
js/                        doc-reader.js                  330     ✅ DONE: Offline documentation reader modal
js/                        workspace-views.js             324     ✅ DONE: Workspace perspective engine (F1 Student, F2 Prog, F3 Debug, F4 Adv)
js/                        teleop-controller.js           322     ✅ DONE: Keyboard/gamepad differential teleop controller
js/                        generators.js                  316     ✅ DONE (Phase 3): 53 Blockly JS code generators
js/                        text-runtime.js                286     ✅ DONE (Phase 7): Autocomplete dictionary & runtime evaluator
js/                        serial-engine.js               283     ✅ DONE: WebSerial transport engine
js/                        android-bridge.js              277     ✅ DONE: Android USB-OTG WebHID polyfill & Kotlin JS interface adapter
js/                        project-bundler.js             275     ✅ DONE: Portable .knexproj serializer & CRC32 validator
js/                        text-editor-helpers.js         207     ✅ DONE: Indentation & editor keystroke helpers
js/                        split-layout.js                200     ✅ DONE: Resizable split-pane divider between editor and 2D Arena
js/                        tauri-shell.js                 175     ✅ DONE: Native Tauri v2 window title, connection status & tray E-Stop bridge
js/                        program-repository.js          127     ✅ DONE (Phase 3): Pure LocalStorage CRUD & draft recovery
```

### Standalone Native App Shells (`src-tauri/` & `android/`)
```
Directory                                  File                   Lines     Status & Primary Role
─────────────────────────────────────────────────────────────────────────────────────────────────────────────
android/app/src/main/java/org/knexflow/app KnexUsbManager.kt        290     ✅ DONE: Android UsbManager enumeration, permission & 64B bulk/interrupt I/O
src-tauri/src/                             lib.rs                   283     ✅ DONE: Tauri v2 tray menu, window state & zero-port stdin/stdout Python IPC
android/app/src/main/java/org/knexflow/app MainActivity.kt          274     ✅ DONE: Fullscreen WebView, WebViewAssetLoader & SAF document import/export
android/app/src/main/java/org/knexflow/app KnexBridge.kt             84     ✅ DONE: @JavascriptInterface bridge between Kotlin USB thread and WebView
src-tauri/src/                             main.rs                    6     ✅ DONE: Tauri binary entry point
```

---

## 3. Completed Refactoring Targets (Phases 1–8)

### Target 1: `python/knexflow_library/compiler.py` — ✅ COMPLETED (Phases 1, 2 & 5)
- Extracted ISD2130 audio synthesis preprocessing into [`audio_pipeline.py`](python/knexflow_library/audio_pipeline.py).
- Implemented strongly-typed symbolic IR ([`ir.py`](python/knexflow_library/ir.py)) and two-pass label-resolving assembler ([`codegen.py`](python/knexflow_library/codegen.py)).
- Added compile-time bytecode control-flow graph validation (`validate_bytecode_cfg` in [`compiler.py`](python/knexflow_library/compiler.py)).
- Decomposed the 3,799-line `compiler.py` into 5 focused modules: [`compiler_blocks.py`](python/knexflow_library/compiler_blocks.py), [`compiler_expressions.py`](python/knexflow_library/compiler_expressions.py), [`compiler_flow.py`](python/knexflow_library/compiler_flow.py), [`compiler_charts.py`](python/knexflow_library/compiler_charts.py), and [`compiler.py`](python/knexflow_library/compiler.py).

### Target 2: `js/programming.js` Initial Pass — ✅ COMPLETED (Phases 1, 3 & 7)
- Extracted pure IEC 61131-3 SFC graph construction into [`js/sfc-model.js`](js/sfc-model.js) and DOM rendering/stepping into [`js/sfc-view.js`](js/sfc-view.js).
- Extracted all custom Blockly block definitions into [`js/blocks.js`](js/blocks.js) and JS code generators into [`js/generators.js`](js/generators.js).
- Extracted LocalStorage persistence into [`js/program-repository.js`](js/program-repository.js) and XML decompilation into [`js/text-xml-compiler.js`](js/text-xml-compiler.js).

### Target 3: `python/knexflow_library/box.py` Initial Pass — ✅ COMPLETED (Phase 4)
- Extracted AST nodes and context managers into [`builder.py`](python/knexflow_library/builder.py), differential drive/line-following into [`kinematics.py`](python/knexflow_library/kinematics.py), and LCD/audio helpers into [`media.py`](python/knexflow_library/media.py).

### Target 4: Dual Text DSL Parser Synchronization — ✅ COMPLETED (Phase 4)
- Authored formal EBNF grammar specification in [`docs/grammar_text_dsl.ebnf`](docs/grammar_text_dsl.ebnf) and shared cross-language conformance corpus in [`tests/fixtures/dsl_corpus/conformance.json`](tests/fixtures/dsl_corpus/conformance.json).

### Target 5: `js/text-programming.js` & Decompiler Decoupling — ✅ COMPLETED (Phase 7)
- Extracted [`js/text-lexer.js`](js/text-lexer.js), [`js/text-xml-compiler.js`](js/text-xml-compiler.js), [`js/text-runtime.js`](js/text-runtime.js), and [`js/text-formatter.js`](js/text-formatter.js) with dedicated unit test suites.

### Target 6: `js/app.js` Two-Stage Decomposition — ✅ COMPLETED (Phases 6 & 8)
- **Phase 6:** Extracted [`js/web-audio-runtime.js`](js/web-audio-runtime.js), [`js/debugger-ui.js`](js/debugger-ui.js), [`js/telemetry-ui.js`](js/telemetry-ui.js), and [`js/direct-control-ui.js`](js/direct-control-ui.js).
- **Phase 8:** Extracted [`js/arena-controller.js`](js/arena-controller.js), [`js/synth-studio-ui.js`](js/synth-studio-ui.js), [`js/simulator-ui.js`](js/simulator-ui.js), and [`js/firmware-ui.js`](js/firmware-ui.js), with companion unit test suites (`arena-controller.test.js`, `synth-studio-ui.test.js`, `simulator-ui.test.js`, `firmware-ui.test.js`).

---

## 4. Post-Standalone Architectural Analysis & New Modularization Findings

The introduction of the standalone desktop and mobile apps (**Tauri v2**, **Android APK**, **Pywebview/PyInstaller**, **Workspace Perspectives**, and **Offline JS Bytecode Compilation**) created five new structural challenges alongside the remaining Studio 2.0 God files:

### 4.1 Multi-Platform Runtime Detection & Compiler Routing Sprawl
Detecting the active host environment (`Tauri v2 IPC` vs. `Android WebView` vs. `Python Studio Server` vs. `Offline Static Browser`) and routing compilation requests is currently duplicated across three modules:
- [`js/firmware-ui.js`](js/firmware-ui.js) (`compileBlocklyWorkspace` and `handleHeaderFlash`, lines 284–368)
- [`js/studio-client.js`](js/studio-client.js) (`constructor`, `compile`, and `compileOffline`, lines 12–21, 184–242)
- [`js/tauri-shell.js`](js/tauri-shell.js) (`getTauriInvoke`, `getTauriListen`, lines 37–49)

**Remediation:** Extract a unified **`js/platform-bridge.js`** module providing canonical environment queries (`isTauri()`, `isAndroidWebView()`, `isStandalone()`), unified compilation routing (`compileProgram({ workspaceXml, sourceText, programName, imageArea })`), and cross-platform file save helpers (bridging standard browser Blob downloads with Android's `window.KnexAndroidDownloads.saveBase64` SAF interface).

### 4.2 `js/bytecode-compiler.js` (1,489 Lines) Monolith & Internal Duplication
Built to support 100% offline on-device compilation in the Android app and serverless browsers, [`js/bytecode-compiler.js`](js/bytecode-compiler.js) combines five layers in a single file and duplicates logic already present in sibling JS modules:
1. **Duplicated Audio & Sound Partition Logic (lines 41–286):**
   - `NOTE_FREQS`, `MELODY_PRESETS`, `SYNTH_PRESETS`, and `synthesizeSegmentPcm` duplicate [`js/web-audio-runtime.js`](js/web-audio-runtime.js) and [`js/audio-synth.js`](js/audio-synth.js).
   - `buildSoundArea()` (lines 149–196) duplicates `KnexProtocolEngine.buildSoundArea()` in [`js/protocol-knex.js`](js/protocol-knex.js).
   - `knex_audio_cue` and `knex_voice_say` blocks should leverage [`js/audio-cues.js`](js/audio-cues.js) during `preprocessAudioBlocks` so standalone Android builds synthesize procedural telemetry and formant voice prompts identically to Python.
2. **Decomposition Target:**
   - Reuse `KnexProtocolEngine.buildSoundArea`, shared audio presets, and `KnexAudioCues` (~250 lines removed).
   - Extract XML parsing, Symbolic IR (`Label`, `Instruction`, `ProgramIR`), 2-pass `assembleIR`, and RPN expression/condition compilation into **`js/bytecode-ir.js`** (~500 lines), leaving **`js/bytecode-compiler.js`** (~650 lines) focused strictly on Blockly chart lowering and manifest assembly (mirroring Python's `ir.py` / `codegen.py` / `compiler.py` split).

### 4.3 Tri-Target Web Asset Synchronization & Orphaned File Hazard
Frontend web assets are now packaged into three locations:
1. Repository root (`index.html`, `js/`, `css/`, `vendor/`, `docs/`)
2. Python package & Tauri `frontendDist` (`python/knexflow_library/web/`)
3. Android WebView asset bundle (`android/app/src/main/assets/web/`)

- **Tooling Divergence:** [`tools/sync-web-assets.js`](tools/sync-web-assets.js) (31L) only copies `index.html`, `css`, `js`, `vendor` to `python/knexflow_library/web`, omitting `favicon.ico`, `docs/`, and Android assets, whereas [`tools/sync_web_assets.py`](tools/sync_web_assets.py) (150L) syncs all 6 items and supports `--android` and `--check`.
- **Missing Stale-File Pruning:** Neither script removes orphaned files in destination directories when a source file in `js/` or `css/` is renamed or deleted during refactoring.
- **Remediation:** Enhance `tools/sync_web_assets.py` to prune stale files inside managed subdirectories (`js/`, `css/`, `vendor/`, `docs/`), sync Android assets automatically when `android/` is present, and make `tools/sync-web-assets.js` a thin wrapper or replace its npm script usage with `python tools/sync_web_assets.py`.

### 4.4 Primary God Files & Regrown Modules (> 1,300 Lines)

| File | Lines | Primary Domain | Core Anti-Pattern / Remaining Responsibilities |
| :--- | :---: | :--- | :--- |
| **[`js/programming.js`](js/programming.js)** | **2,509** | Frontend IDE | Conflates Blockly/Text/SFC/LCD mode switching, pinned SFC companion synchronization, LCD 128×64 Sprite Studio UI (~430L), `.knexproj` & XML import/export UI (~350L), code gutter/syntax highlighting/inline compiler diagnostics (~320L), resource profiler (~120L), and the browser simulation runner. |
| **[`python/knexflow_library/box.py`](python/knexflow_library/box.py)** | **2,354** | Python SDK | Single `KnexBox` class acting simultaneously as: (1) fluent AST program builder, (2) live USB HID hardware session & Dev Slot 255 runner (`upload`, `upload_dev`, `run`, `status`, `ping`), (3) 50 Hz USB Tethered RPC engine (`run_tethered`), and (4) offline hardware visualizer/timeline/diagnostic report wrapper. |
| **[`js/text-programming.js`](js/text-programming.js)** | **2,104** | KinexBasic Parser | Holds ~1,200 lines of statement-family regex parsing inside `parseBlock`, dynamic array switch-ladder desugaring, and call-graph/assignment validation. |
| **[`js/app.js`](js/app.js)** | **1,729** | Frontend Coordinator | Post-Phase 8 coordinator still holding connection state transitions, telemetry UI glue, sensor port assignment controls, virtual membrane buttons, and keyboard/gamepad bindings. |
| **[`js/hid-engine.js`](js/hid-engine.js)** | **1,537** | WebHID Transport | Combines WebHID device lifecycle + hotplug/sleep-wake watchdog with 50 Hz Packet 0–3 telemetry decoding (~350L) and multi-phase 32 KB / 128 KB flash upload state machines (~380L). |
| **[`js/bytecode-compiler.js`](js/bytecode-compiler.js)** | **1,489** | Offline JS Compiler | Bundles audio synthesis, ISD2130 `soundArea` packing, XML parser, Symbolic IR + assembler, RPN expression compiler, and Blockly chart lowering in one file. |
| **[`python/knexflow_library/__main__.py`](python/knexflow_library/__main__.py)** | **1,440** | Python CLI | Contains 24 `_cmd_*` command handlers (compiler/stdin pipe, hardware flash/run/probe, audio/synth, LCD/mascot, ROS 2, CAD, desktop app) in a single script. |
| **[`python/knexflow_library/compiler_flow.py`](python/knexflow_library/compiler_flow.py)** | **1,365** | Python Compiler | Procedural control-flow lowering for single-chart conditionals, switch tables, and bounded/unbounded loops. |

---

## 5. Phased Refactoring Roadmap & Atomic Execution Checklist (Hydrogen-Ready)

### 🛡️ Mandatory AI Guardrails for Every Sub-Step (MUST READ Before Writing Code)
1. **One Atomic Sub-Step at a Time:** Complete, sync, and test **one** numbered sub-task (`9.1`, `9.2`, etc.) before starting the next. Never combine multiple file splits in a single turn.
2. **Dual UMD + CommonJS Export Contract:** Every extracted `.js` module MUST use the standard UMD wrapper so it exposes both `window.<GlobalName>` in browser/WebView and `module.exports` in Node.js tests:
   ```js
   (function (root, factory) {
     if (typeof module === 'object' && module.exports) {
       module.exports = factory();
     } else {
       root.<GlobalName> = factory();
     }
   })(typeof self !== 'undefined' ? self : this, function () { ... });
   ```
3. **Strict `index.html` `<script>` Load Order:** Because the frontend runs without a bundler, any extracted module MUST be added as a `<script src="js/<file>.js?v=...">` tag in `index.html` **immediately above** the module that depends on it.
4. **Mandatory Web Asset Sync After Every JS/HTML/CSS Edit:** Always run `python tools/sync_web_assets.py` immediately after editing `index.html`, `js/`, or `css/` so `python/knexflow_library/web/` (and Android assets) stay 100% synchronized.
5. **Backward-Compatible Facades:** When extracting methods from `KnexHidEngine`, `KnexBytecodeCompiler`, `KnexTextProgramming`, or `KnexBox`, keep thin forwarding methods on the parent class/object so existing callers and all 856 existing tests continue to work without modification.
6. **Mandatory Verification Gate:** Every sub-step finishes only when `python tools/test_all.py` reports **100% PASS**.

---

### Completed Phases (Phases 1–8)
- [x] **Phase 1: Low-Risk Modularization** (`sfc-model.js`, `sfc-view.js`, `audio_pipeline.py`, `tests/helpers/mock-dom.js`)
- [x] **Phase 2: Compiler IR Architecture** (`ir.py`, `codegen.py`, 57/57 byte-exact vendor fixtures)
- [x] **Phase 3: JS Blockly & Storage Decomposition** (`blocks.js`, `generators.js`, `program-repository.js`)
- [x] **Phase 4: Python Service Extraction & DSL Conformance** (`builder.py`, `kinematics.py`, `media.py`, `docs/grammar_text_dsl.ebnf`, `conformance.json`)
- [x] **Phase 5: Compiler 5-Module Split & CFG Validation** (`compiler_blocks.py`, `compiler_expressions.py`, `compiler_flow.py`, `compiler_charts.py`, `validate_bytecode_cfg`, `vendor/`)
- [x] **Phase 6: `js/app.js` Pass 1** (`web-audio-runtime.js`, `debugger-ui.js`, `telemetry-ui.js`, `direct-control-ui.js`)
- [x] **Phase 7: `js/text-programming.js` & Decompiler Pass 1** (`text-lexer.js`, `text-xml-compiler.js`, `text-runtime.js`, `text-formatter.js`)
- [x] **Phase 8: `js/app.js` Post-Studio 2.0 Pass 2** (`arena-controller.js`, `synth-studio-ui.js`, `simulator-ui.js`, `firmware-ui.js`)

---

### 🎯 Phase 9: Asset Sync Hardening, Platform Bridge & Offline JS Compiler Split

- [x] **Step 9.1 — Harden Tri-Target Asset Sync & Stale-File Pruning (`tools/sync_web_assets.py`, `tools/sync-web-assets.js`)**
  - **Scope:** ~60 lines in `tools/sync_web_assets.py` & `tools/sync-web-assets.js`.
  - **Actions:**
    1. In `tools/sync_web_assets.py`, add a `prune_stale_assets(dst_root, dry_run)` helper that removes any file inside managed subdirectories (`css/`, `js/`, `vendor/`, `docs/`) of `dst_root` that no longer exists in `SRC_DIR`.
    2. In `check_asset_parity()`, also flag any orphaned extra files inside `DST_DIR` (`python/knexflow_library/web/`).
    3. Update `sync_assets()` so that if `ANDROID_DST_DIR` (`android/app/src/main/assets/web/`) exists on disk, it automatically syncs and prunes `ANDROID_DST_DIR` alongside `DST_DIR`.
    4. Update `tools/sync-web-assets.js` to also copy `favicon.ico` and `docs` (or invoke `sync_web_assets.py`) so `npm` and Python sync scripts never diverge.
  - **Verify:** Run `python tools/sync_web_assets.py --check` and `python tools/test_all.py`.

- [x] **Step 9.2 — Extract Unified Platform & Compiler Host Bridge (`js/platform-bridge.js`)**
  - **Scope:** Create `js/platform-bridge.js` (~160 lines, UMD global `window.KnexPlatformBridge`) and `tests/platform-bridge.test.js`.
  - **Actions:**
    1. Implement `KnexPlatformBridge` with pure environment helpers:
       - `getTauriInvoke(win)` / `getTauriListen(win)`
       - `isTauri(win)` / `isAndroidWebView(win, doc)` / `isStandalone(win)`
       - `saveExportFile(fileName, contentOrBytes, mimeType)` (uses `window.KnexAndroidDownloads.saveBase64` when available on Android, otherwise standard browser `<a download>` Blob URL).
    2. Refactor `js/tauri-shell.js` (lines 37–49), `js/studio-client.js` (lines 12–21, 184–230), and `js/firmware-ui.js` (lines 284–341) to delegate platform detection to `KnexPlatformBridge` when present.
    3. Insert `<script src="js/platform-bridge.js?v=20261113a"></script>` in `index.html` right before `js/android-bridge.js` (line 2104).
  - **Verify:** Run `python tools/sync_web_assets.py` $\rightarrow$ `node --test tests/platform-bridge.test.js` $\rightarrow$ `python tools/test_all.py`.

- [x] **Step 9.3 — Deduplicate Audio & Sound Area Packing in `js/bytecode-compiler.js`**
  - **Scope:** Edit `js/bytecode-compiler.js` (lines 41–286, reducing file by ~150 lines).
  - **Actions:**
    1. Delegate `buildSoundArea(compressedSounds)` to `KnexProtocolEngine.prototype.buildSoundArea` (or shared helper) when `KnexProtocolEngine` is loaded/requireable, keeping a compact fallback.
    2. In `preprocessAudioBlocks(xmlRoot)`, add support for `knex_audio_cue` and `knex_voice_say` blocks by delegating PCM synthesis to `KnexAudioCues` (`js/audio-cues.js`) when available, encoding via `isd2130-encoder.js`, and rewriting to `knex_sound_output` so offline Android builds synthesize telemetry cues and formant voice prompts identically to Python.
  - **Verify:** Run `python tools/sync_web_assets.py` $\rightarrow$ `node --test tests/bytecode-compiler.test.js` $\rightarrow$ `python tools/test_all.py`.

- [x] **Step 9.4 — Extract Symbolic IR, XML Parser & Expression Compiler (`js/bytecode-ir.js`)**
  - **Scope:** Extract lines 323–885 (~560 lines) of `js/bytecode-compiler.js` into `js/bytecode-ir.js` (UMD global `window.KnexBytecodeIr`) and create `tests/bytecode-ir.test.js`.
  - **Actions:**
    1. Move XML parser helpers (`decodeXmlEntities`, `parseXmlTree`, `childElements`, `fieldValue`, `firstStatementBlock`, `makeBlockNode`, `iterBlocks`), binary encoders (`float32Be`, `u16Be`, `encodeUtf16Be`, `bytesToBase64`), Symbolic IR classes (`Label`, `Instruction`, `ProgramIR`, `assembleIR`), and RPN expression/condition compilers (`compileExpression`, `compileSimpleNumber`, `parseCondition`, `CMP_MAP`) into `js/bytecode-ir.js`.
    2. In `js/bytecode-compiler.js`, import `KnexBytecodeIr` (via `window.KnexBytecodeIr` or `require('./bytecode-ir.js')`) and re-export `compileExpression`, `compileSimpleNumber`, and `parseCondition` on `KnexBytecodeCompiler` for backward compatibility.
    3. Insert `<script src="js/bytecode-ir.js?v=20261113a"></script>` in `index.html` immediately above `<script src="js/bytecode-compiler.js...">` (line 2136).
  - **Verify:** Run `python tools/sync_web_assets.py` $\rightarrow$ `node --test tests/bytecode-ir.test.js tests/bytecode-compiler.test.js` $\rightarrow$ `python tools/test_all.py`.

---

### 🎯 Phase 10: `js/programming.js` (2,509L) Studio 2.0 & Perspectives Decomposition

- [x] **Step 10.1 — Extract Workspace Resource Profiler (`js/program-profiler.js`)**
  - **Scope:** Extract `updateWorkspaceResourceEstimate` (lines 684–731 of `js/programming.js`, ~110 lines) into `js/program-profiler.js` (UMD global `window.KnexProgramProfiler`) and create `tests/program-profiler.test.js`.
  - **Actions:**
    1. Create `KnexProgramProfiler.estimateFromText(sourceText, lcdEditor)` returning `{ registersUsed, registersMax, threadsUsed, threadsMax, bytecodeBytes, bytecodeMax, soundBytesUsed, soundBytesMax, warnings }`.
    2. In `js/programming.js`, replace the inline estimation body in `updateWorkspaceResourceEstimate()` with a call to `KnexProgramProfiler.estimateFromText(...)` and pass the result to `window.knexRobot.renderResourceProfileBar`.
    3. Insert `<script src="js/program-profiler.js?v=20261113a"></script>` in `index.html` right before `js/programming.js` (line 2147).
  - **Verify:** Run `python tools/sync_web_assets.py` $\rightarrow$ `node --test tests/program-profiler.test.js` $\rightarrow$ `python tools/test_all.py`.

- [x] **Step 10.2 — Extract LCD 128×64 Pixel & Sprite Studio UI Controller (`js/lcd-studio-ui.js`)**
  - **Scope:** Extract lines 761–1189 (~430 lines) of `js/programming.js` into `js/lcd-studio-ui.js` (UMD global `window.KnexLcdStudioUi`) and create `tests/lcd-studio-ui.test.js`.
  - **Actions:**
    1. Move `initLcdStudio`, `getLcdThemePalette`, `updateLcdStudioFrameUi`, `renderLcdCanvas`, `mirrorToVirtualLcd`, `setupLcdStudioUi`, and `setLcdStudioStatus` into `class KnexLcdStudioUi` accepting `{ callbacks: { onInsertCode, onResourceChange } }`.
    2. Keep `window.__knexLcdStudio` populated with `{ editor, renderCanvas, mirrorToVirtualLcd, getFrames, setFrames, buildImageArea, getImageAreaBase64 }` identically so `js/firmware-ui.js` and `.knexproj` bundler hooks work unchanged.
    3. Insert `<script src="js/lcd-studio-ui.js?v=20261113a"></script>` in `index.html` before `js/programming.js`.
  - **Verify:** Run `python tools/sync_web_assets.py` $\rightarrow$ `node --test tests/lcd-studio-ui.test.js tests/image-editor.test.js` $\rightarrow$ `python tools/test_all.py`.

- [x] **Step 10.3 — Extract Project Bundler & Library Import/Export UI (`js/program-bundler-ui.js`)**
  - **Scope:** Extract lines 1837–2124 (~290 lines) of `js/programming.js` into `js/program-bundler-ui.js` (UMD global `window.KnexProgramBundlerUi`) and create `tests/program-bundler-ui.test.js`.
  - **Actions:**
    1. Move `.knexproj` export/import (`exportProjectButton`, `importProjectButton`, `importProjectFile`), `.xml` program export/import (`exportProgramButton`, `importProgramButton`, `importProgramFile`), and library `.json` backup/restore (`backupProgramLibraryButton`, `restoreProgramLibraryButton`, `restoreProgramLibraryFile`) into `KnexProgramBundlerUi`.
    2. Pass state accessors `{ getEditorState, setEditorState, saveProgram, refreshSavedPrograms, setProgramStatus, validateProgramXml }` from `js/programming.js`.
    3. Insert `<script src="js/program-bundler-ui.js?v=20261113a"></script>` in `index.html` before `js/programming.js`.
  - **Verify:** Run `python tools/sync_web_assets.py` $\rightarrow$ `node --test tests/program-bundler-ui.test.js tests/project-bundler.test.js` $\rightarrow$ `python tools/test_all.py`.

- [x] **Step 10.4 — Extract Code Gutter, Syntax Highlighting & Compiler Error Diagnostics UI (`js/text-editor-ui.js`)**
  - **Scope:** Extract lines 262–460 and 1198–1234 (~240 lines) of `js/programming.js` into `js/text-editor-ui.js` (UMD global `window.KnexTextEditorUi`) and create `tests/text-editor-ui.test.js`.
  - **Actions:**
    1. Move `syncEditorScroll`, `scheduleEditorScrollSync`, `updateCodeHighlighting`, `updateCodeGutter`, gutter tooltip listeners, `formatEditorCode`, and the `knex:compiler-error` diagnostic listener into `KnexTextEditorUi`.
    2. Insert `<script src="js/text-editor-ui.js?v=20261113a"></script>` in `index.html` before `js/programming.js`.
  - **Verify:** Run `python tools/sync_web_assets.py` $\rightarrow$ `node --test tests/text-editor-ui.test.js` $\rightarrow$ `python tools/test_all.py`.

---

### 🎯 Phase 11: `js/hid-engine.js` (1,537L) & `js/text-programming.js` (2,104L) Decomposition

- [x] **Step 11.1 — Extract 50 Hz Telemetry Packet Decoder (`js/hid-telemetry-decoder.js`)**
  - **Scope:** Extract lines 452–790 (~340 lines) of `js/hid-engine.js` into `js/hid-telemetry-decoder.js` (UMD global `window.KnexHidTelemetryDecoder`) and create `tests/hid-telemetry-decoder.test.js`.
  - **Actions:**
    1. Move `parsePacket0`, `parsePacket1`, `updateDetectedSensor`, `copyRawSensorValues`, `getKnexColorInfo`, `calibrateSensor`, `parsePacket2`, and `parsePacket3` into `KnexHidTelemetryDecoder` methods operating on the engine state object.
    2. Keep forwarding methods on `KnexHidEngine.prototype` (`parsePacket0(data)` $\rightarrow$ `KnexHidTelemetryDecoder.parsePacket0(this, data)`) so all existing `tests/hid-engine.test.js` unit tests pass untouched.
    3. Insert `<script src="js/hid-telemetry-decoder.js?v=20261113a"></script>` in `index.html` immediately above `js/hid-engine.js` (line 2105).
  - **Verify:** Run `python tools/sync_web_assets.py` $\rightarrow$ `node --test tests/hid-telemetry-decoder.test.js tests/hid-engine.test.js` $\rightarrow$ `python tools/test_all.py`.

- [x] **Step 11.2 — Extract Multi-Phase Flash Uploader & Dev-Slot Stager (`js/hid-uploader.js`)**
  - **Scope:** Extract lines 979–1401 (~420 lines) of `js/hid-engine.js` into `js/hid-uploader.js` (UMD global `window.KnexHidUploader`) and create `tests/hid-uploader.test.js`.
  - **Actions:**
    1. Move `fixedArea`, `transferProgramArea`, `uploadCompiledProgram`, `stageDevelopmentProgram`, `runDevelopmentProgram`, `startStagedDevelopmentProgramOnce`, and `uploadSoundProgram` into `KnexHidUploader`.
    2. Retain thin forwarding methods on `KnexHidEngine.prototype` and `KnexHidEngine.fixedArea` for 100% API compatibility.
    3. Insert `<script src="js/hid-uploader.js?v=20261113a"></script>` in `index.html` immediately above `js/hid-engine.js`.
  - **Verify:** Run `python tools/sync_web_assets.py` $\rightarrow$ `node --test tests/hid-uploader.test.js tests/hid-engine.test.js` $\rightarrow$ `python tools/test_all.py`.

- [x] **Step 11.3 — Extract Leaf Hardware Command Parsers from `js/text-programming.js` (`js/text-parser-commands.js`)**
  - **Scope:** Extract lines 1038–1350 (~315 lines) of `js/text-programming.js` into `js/text-parser-commands.js` (UMD global `window.KnexTextParserCommands`) and create `tests/text-parser-commands.test.js`.
  - **Actions:**
    1. Extract the non-recursive leaf statement matchers (`motors ... and ...`, `motor ... rotations`, `drivetrain`, `drive`, `turn`, `navigate`, `motor`, `wait for thread`, `wait`, `stop all threads`, `stop thread`, `stop sound`, `play sound/note/synth/tone/melody/cue/say`, `stop motors`, `led/output`, `sensor-led`, `sensor-gain`, `images`, `display clear/image/line`) into `KnexTextParserCommands.tryParseCommand(text, raw, lineNum, helpers)`.
    2. Call `tryParseCommand` inside `parseBlock` in `js/text-programming.js`.
    3. Insert `<script src="js/text-parser-commands.js?v=20261113a"></script>` in `index.html` immediately above `js/text-programming.js` (line 2121).
  - **Verify:** Run `python tools/sync_web_assets.py` $\rightarrow$ `node --test tests/text-parser-commands.test.js tests/text-programming.test.js tests/dsl-conformance.test.js` $\rightarrow$ `python tools/test_all.py`.

---

### 🎯 Phase 12: Python SDK (`box.py`), CLI (`__main__.py`) & Test Speedup

- [x] **Step 12.1 — Extract Hardware Session & Tethered RPC Service (`python/knexflow_library/session.py`)**
  - **Scope:** Extract lines 2010–2192 and 2257–2354 (~280 lines) of `python/knexflow_library/box.py` into `python/knexflow_library/session.py` and create `tests/python/test_session.py`.
  - **Actions:**
    1. Move `upload_dev`, `run`, `play_on_hardware`, `run_tethered`, `upload`, `status`, `ping`, `production_diagnostics`, `read_sensor_eeprom`, `monitor_sensors`, and `drive_interactive` implementation bodies into `python/knexflow_library/session.py` functions accepting a `KnexBox` instance.
    2. Keep one-line delegating methods on `KnexBox` in `box.py` so the public Python SDK API is 100% unchanged.
  - **Verify:** Run `python -m unittest tests/python/test_session.py tests/python/test_knex_box.py` $\rightarrow$ `python tools/test_all.py`.

- [ ] **Step 12.2 — Split CLI Subcommand Handlers out of `python/knexflow_library/__main__.py`**
  - **Scope:** Extract `_cmd_*` functions (lines 55–1145 of `python/knexflow_library/__main__.py`) into `python/knexflow_library/cli_commands.py` (~1,050 lines total, or split into `cli_compiler.py` and `cli_hardware.py` in two passes), leaving `__main__.py` (~320 lines) as the `argparse` parser builder and `main(argv)` entrypoint.
  - ** Actions:**
    1. Re-export `_cmd_*` functions in `__main__.py` so any existing test importing from `knexflow_library.__main__` continues to work.
  - **Verify:** Run `python -m unittest tests/python/test_knexflow_cli.py` $\rightarrow$ `python tools/test_all.py`.

- [ ] **Step 12.3 — Optimize Python CLI & Probe Test Execution Speed**
  - **Scope:** `tests/python/test_knexflow_cli.py` and `tests/python/test_hardware_probe.py`.
  - **Actions:**
    1. In `tests/python/test_knexflow_cli.py`, replace slow `subprocess.run([sys.executable, "-m", "knexflow_library", ...])` calls with in-process `knexflow_library.__main__.main([...])` + `io.StringIO` stdout/stderr capture (retaining 1 subprocess smoke test).
    2. In `tests/python/test_hardware_probe.py` and `tests/python/test_production_diagnostics.py`, pass short mock `timeout_sec=0.01` where default `0.5s` timeouts cause artificial waits.
  - **Verify:** Run `python tools/test_all.py` and verify total Python test duration drops significantly with 100% pass rate.

---

## 6. Test Suite & Infrastructure Optimization Plan

To preserve the core invariant **"Test Suite Green at Every Commit"** without degrading developer velocity during Phases 9–12, the test infrastructure co-evolves alongside code extractions.

### 6.1 Performance Profiling & Target Reductions

| Test File / Hotspot | Bottleneck Mechanism | Planned Optimization | Target Duration |
| :--- | :--- | :--- | :---: |
| [`tests/python/test_knexflow_cli.py`](tests/python/test_knexflow_cli.py) | Multiple `subprocess.run` invocations incurring Windows process spawn & import cost (~350ms each). | Test CLI subcommands in-process via `knexflow_library.__main__.main(argv)` with `io.StringIO` capture; preserve 1–2 subprocess runs for smoke verification. | **< 0.25s** |
| [`tests/python/test_hardware_probe.py`](tests/python/test_hardware_probe.py) & [`test_production_diagnostics.py`](tests/python/test_production_diagnostics.py) | Real wall-clock `timeout_sec=0.5` waits during synthetic packet polling. | Reduce mock timeout parameters to 5ms (`0.005s`) or inject virtual clock steps. | **< 0.10s** |
| [`tests/python/test_isd2130_codec.py`](tests/python/test_isd2130_codec.py) | Full waveform ADPCM quantization & SNR calculation loops on large audio fixtures. | Truncate sample buffers for regression unit tests; preserve full-duration golden vector verification in targeted codec tests. | **< 0.50s** |
| `tools/test_all.py` Asset Sync Check | Verifies `python/knexflow_library/web/` parity before running Node.js and Python suites. | Extend parity verification to cover pruned files and Android asset bundle (`android/app/src/main/assets/web/`) when present. | **< 0.15s** |

### 6.2 Test Architecture & Structural Alignments
1. **Isolated Companion Unit Tests**: All modules extracted in Phases 9–12 (`platform-bridge.js`, `bytecode-ir.js`, `lcd-studio-ui.js`, `program-bundler-ui.js`, `program-profiler.js`, `text-editor-ui.js`, `hid-telemetry-decoder.js`, `session.py`) receive dedicated, high-speed unit tests testing pure state and business logic without heavy DOM virtualization.
2. **Cross-Compiler Conformance (Python vs. JS Bytecode Compiler)**: Extend compiler tests so core Blockly XML fixtures are compiled by both `python/knexflow_library/compiler.py` and `js/bytecode-compiler.js`, asserting identical control-program instruction graphs and valid CFG targets.
3. **Mock DOM Harness Consolidation**: Consolidate remaining inline DOM mocks in `tests/webpage-integration.test.js` into `tests/helpers/mock-dom.js`.

---

## 7. Risk Matrix & Invariants (Fully Preserved)

| Invariant | Reason |
|---|---|
| **Zero Vendor Bytecode Regression** | Byte-exact parity with all 57 official vendor `.knexpackage` fixtures and `validate_bytecode_cfg` preserved across all passes. |
| **Python Standard Library Only** | Core Python library installable with zero external runtime dependencies (`pip install .` without C extensions). |
| **Offline-First Multi-Platform Parity** | All frontend assets (`index.html`, `vendor/`, `css/`, `js/*.js`, `docs/`) load 100% offline across Web Studio, Pywebview Desktop, Tauri v2, and Android WebView (`WebViewAssetLoader`), synchronized via `python tools/sync_web_assets.py`. |
| **Stable DOM IDs & Perspective Guardrails** | Existing DOM IDs (`#programWorkspace`, `#virtualArenaCanvas`, `#liveHardwareDock`, `#eStopBtn`, `#connectBtn`) and 60 Hz arena physics loops remain intact across all 4 perspectives (`F1`–`F4`). |
| **Backward Compatibility** | Existing `.knex` backup bundles, `.knexproj` archives, and `.knexpackage` files continue to parse, inspect, and upload cleanly. |
| **Test Suite Green at Every Commit** | All Node.js and Python tests pass on every intermediate commit during refactoring (`python tools/test_all.py`). |

---

## 8. Conclusion

Phases 1–8 established a clean modular foundation across the Python compiler, SDK, and JavaScript frontend. With the addition of the Standalone Apps (Tauri v2 Rust desktop shell, Android USB-OTG app, Pywebview launcher, Workspace Perspectives, and the pure-JS offline bytecode compiler), executing **Phases 9–12** will unify cross-platform compilation/file bridges, deduplicate and split `js/bytecode-compiler.js`, harden tri-target asset synchronization, and decompose the remaining 1,400–2,500 line coordinator modules (`js/programming.js`, `python/knexflow_library/box.py`, `js/text-programming.js`, `js/hid-engine.js`, and `python/knexflow_library/__main__.py`) into focused, well-tested units.
