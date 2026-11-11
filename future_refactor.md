# K'NEX Flow Architecture & Future Refactoring Roadmap

> **Status:** Phases 1–8 Completed; Phases 9–10 Proposed for Post-Studio 2.0 Regrowth (`761/761` Tests Passing)  
> **Updated:** November 2026  
> **Scope:** Full-stack architecture of `knexflow_lib` (Python core library, Web Studio IDE, Text DSL, and test infrastructure)

---

## 1. Executive Summary & Context

`knexflow_lib` has evolved into a full-featured robotics programming ecosystem for the official K'NEX Computer Control Box. It features:
- Dual-mode visual (Blockly) and textual (KinexBasic / Pythonic DSL) programming.
- An offline, stdlib-only Python compiler and disassembler achieving 100% byte-exact parity with all 57 official vendor fixtures, backed by a compile-time bytecode CFG validator (`validate_bytecode_cfg`).
- An educational Sequential Function Chart (SFC) preview (`js/sfc-model.js`, `js/sfc-view.js`) and Ladder Diagram (LD) transpiler (`js/ld-model.js`, `js/ld-transpiler.js`) conforming to IEC 61131-3 standards.
- A visual 128×64 LCD Pixel & Sprite Studio (`js/image-editor.js`, `image.py`), portable `.knexproj` project bundler (`js/project-bundler.js`, `project.py`), and 2D/3D virtual physics arena (`js/virtual-arena.js`).
- A procedural 8-bit audio synth and Nuvoton ISD2130 ADPCM sound compiler (`audio_pipeline.py`, `synth.py`).
- Direct USB HID communication (`DemuxedTransport`), hardware breakpoint debugging (`'CF'`/`'CH'`, Dev Slot 255), live 50 Hz telemetry streaming, and an offline-first Web Studio (`vendor/`).
- A unified cross-language test suite (`python tools/test_all.py`) with **761 passing tests** (`330` Node.js, `431` Python).

**Historical Progress (Phases 1–7):**
Initial modularization passes decomposed the original monolithic modules:
- `compiler.py`: reduced from 3,799L → 561L across 5 modules (`compiler_blocks.py`, `compiler_expressions.py`, `compiler_flow.py`, `compiler_charts.py`).
- `box.py`: extracted sub-services (`builder.py`, `kinematics.py`, `media.py`, `project.py`).
- `js/programming.js`: extracted Blockly definitions (`blocks.js`), code generators (`generators.js`), LocalStorage repository (`program-repository.js`), and XML decompiler (`text-xml-compiler.js`).
- `js/app.js`: extracted focused UI/runtime modules (`web-audio-runtime.js`, `debugger-ui.js`, `telemetry-ui.js`, `direct-control-ui.js`).
- `js/text-programming.js`: extracted `text-lexer.js`, `text-xml-compiler.js`, `text-runtime.js`, and `text-formatter.js`.

**Current Assessment (Post-Studio 2.0 Feature Expansion):**
Following the addition of Studio 2.0 features (LCD Sprite Studio, Virtual Arena physics, Portable `.knexproj` bundling, Code Gutter & Formatter, Audio Synth Studio, and Resource Profiler), several core coordinator files (`js/app.js`, `js/programming.js`, `js/text-programming.js`, and `python/knexflow_library/box.py`) have regrown past the 1,700–2,400 line threshold and are targeted for **Phases 8–10**.

---

## 2. Current Codebase Inventory & Status Profile

### Python Backend
```
Directory                  File                         Lines     Status & Primary Role
─────────────────────────────────────────────────────────────────────────────────────────────────────────────
python/knexflow_library/   box.py                       1,772     ⚠️ GOD FILE CANDIDATE: Fluent SDK facade, transport, media & drivetrain
python/knexflow_library/   compiler_flow.py             1,327     ⚠️ LARGE MODULE: Single-chart conditional, switch & while-loop lowering
python/knexflow_library/   __main__.py                  1,156     ⚠️ LARGE MODULE: CLI dispatcher (interactive REPL, flash, diagnostics)
python/knexflow_library/   parser.py                    1,058     ⚠️ LARGE MODULE: Python-side KinexBasic parser
python/knexflow_library/   compiler_charts.py           1,044     ⚠️ LARGE MODULE: Procedure (Gosub/Return) & 16-thread concurrent lowering
python/knexflow_library/   ld_model.py                    841     ✅ DONE: IEC 61131-3 Ladder Diagram model
python/knexflow_library/   studio.py                      708     ✅ DONE: Hardened loopback HTTP server & _POST_ROUTES dispatch table
python/knexflow_library/   image.py                       698     ✅ DONE: 128×64 monochrome LCD bitmap & GIF codec
python/knexflow_library/   builder.py                     588     ✅ DONE: Extracted AST nodes & 14 control-flow/event context managers
python/knexflow_library/   ld_transpiler.py               579     ✅ DONE: Ladder Diagram to KinexBasic/Blockly transpiler
python/knexflow_library/   compiler.py                    561     ✅ DONE (was 3,799L): Public facade, CFG validator & linear chart
python/knexflow_library/   drive.py                       545     ✅ DONE: High-level drivetrain & navigation helpers
python/knexflow_library/   compiler_blocks.py             507     ✅ DONE: Constants, XML AST helpers, block encoders & manifest builder
python/knexflow_library/   devices.py                     503     ✅ DONE: Hardware device discovery & descriptors
python/knexflow_library/   synth.py                       497     ✅ DONE: Procedural 8-bit audio synthesizer
python/knexflow_library/   compiler_expressions.py        441     ✅ DONE: RPN expression compiler & boolean condition parser
python/knexflow_library/   transport.py                   391     ✅ DONE: Low-level USB HID & serial transport
python/knexflow_library/   kinematics.py                  295     ✅ DONE: Differential drive & optical line-follower service
python/knexflow_library/   production.py                  238     ✅ DONE: Firmware factory diagnostics & EEPROM distance calibration
python/knexflow_library/   project.py                     207     ✅ DONE: Portable .knexproj bundle packager
python/knexflow_library/   media.py                       203     ✅ DONE: LCD animation, mascot & RTTTL audio service
python/knexflow_library/   audio_pipeline.py              183     ✅ DONE: Visual audio synth preprocessing & ISD2130 soundArea packing
python/knexflow_library/   codegen.py                     156     ✅ DONE: Two-pass label-resolving assembler
python/knexflow_library/   ir.py                          107     ✅ DONE: Typed symbolic IR (Opcode, Label, Instruction, ProgramIR)
```

### JavaScript Frontend & HTML
```
Directory                  File                         Lines     Status & Primary Role
─────────────────────────────────────────────────────────────────────────────────────────────────────────────
js/                        app.js                       2,440     ⚠️ GOD FILE: App coordinator, teleop, arena loop, synth UI, simulator
js/                        programming.js               2,168     ⚠️ GOD FILE: IDE controller, Blockly/Text sync, LCD Studio UI, bundler
js/                        text-programming.js          1,953     ⚠️ GOD FILE: KinexBasic statement parser, AST validator & facade
./                         index.html                   1,949     ⚠️ LARGE FILE: Single-page application markup, modals, SVG defs, overlays
js/                        hid-engine.js                1,093     ⚠️ LARGE MODULE: WebHID transport, ring buffers, fragmentation & proxy
js/                        virtual-arena.js             1,000     ⚠️ LARGE MODULE: 3D/2D canvas physics, raycasting & collision engine
js/                        ld-model.js                    987     ✅ DONE: IEC 61131-3 Ladder Diagram AST & rung model
js/                        sfc-view.js                    862     ✅ DONE: SFC DOM renderer
js/                        blocks.js                      800     ✅ DONE: 39 custom Blockly block definitions
js/                        sfc-model.js                   738     ✅ DONE: Pure IEC 61131-3 SFC graph model (zero DOM)
js/                        protocol-knex.js               702     ✅ DONE: Packet framing & command protocol
js/                        ld-transpiler.js               645     ✅ DONE: Ladder Diagram transpiler
js/                        image-editor.js                619     ✅ DONE: 128×64 LCD sprite & animation editor core
js/                        telemetry-ui.js                609     ✅ DONE (Phase 6): 50 Hz sensor cards, mic VU, battery badge, oscilloscope
js/                        audio-synth.js                 597     ✅ DONE: Web Audio procedural synth
js/                        text-xml-compiler.js           586     ✅ DONE (Phase 7): AST-to-Blockly XML compiler & round-trip decompiler
js/                        isd2130-encoder.js             556     ✅ DONE: Nuvoton ISD2130 ADPCM encoder
js/                        text-formatter.js              539     ✅ DONE: KinexBasic code formatter, linter & syntax highlighter
js/                        direct-control-ui.js           407     ✅ DONE (Phase 6): Motor sliders, sync drive, rotation requests, 1-click flash
js/                        text-lexer.js                  406     ✅ DONE (Phase 7): Lexer, indentation analyzer, expression & condition parser
js/                        debugger-ui.js                 352     ✅ DONE (Phase 6): In-flight debugger (CD/CE/CC/CB), Packet 3 PCs, CG RAM
js/                        generators.js                  289     ✅ DONE: 37 Blockly JS code generators
js/                        text-runtime.js                261     ✅ DONE (Phase 7): Autocomplete dictionary & runtime evaluator
js/                        web-audio-runtime.js           254     ✅ DONE (Phase 6): 12-TET notes, melody sequencer, procedural tone/synth
js/                        project-bundler.js             243     ✅ DONE: Portable .knexproj serializer & validator
js/                        program-repository.js          115     ✅ DONE: Pure LocalStorage CRUD & draft recovery
```

---

## 3. Completed Refactoring Targets (Phases 1–7)

### Target 1: `python/knexflow_library/compiler.py` — ✅ COMPLETED (Phases 1, 2 & 5)
- **What was done:**
  1. Extracted ISD2130 audio synthesis preprocessing into [`audio_pipeline.py`](python/knexflow_library/audio_pipeline.py).
  2. Implemented strongly-typed symbolic IR ([`ir.py`](python/knexflow_library/ir.py)) and a two-pass label-resolving assembler ([`codegen.py`](python/knexflow_library/codegen.py)), refactoring `_compile_numeric_if_chart` to eliminate manual jump-offset math.
  3. Added compile-time bytecode control-flow graph validation (`validate_bytecode_cfg` in [`compiler.py`](python/knexflow_library/compiler.py)) verifying every thread entry point and jump target against disassembled instruction boundaries before returning a manifest.
  4. Decomposed the 3,799-line `compiler.py` into 5 focused modules: [`compiler_blocks.py`](python/knexflow_library/compiler_blocks.py) (526L), [`compiler_expressions.py`](python/knexflow_library/compiler_expressions.py) (410L), [`compiler_flow.py`](python/knexflow_library/compiler_flow.py) (1,306L), [`compiler_charts.py`](python/knexflow_library/compiler_charts.py) (1,021L), and [`compiler.py`](python/knexflow_library/compiler.py) (452L).
  5. Consolidated 5× duplicated 136-byte header/manifest assembly blocks into `_build_program_manifest()`.

### Target 2: `js/programming.js` — ✅ COMPLETED (Phases 1, 3 & 7)
- **What was done:**
  1. Extracted pure IEC 61131-3 SFC graph construction into [`js/sfc-model.js`](js/sfc-model.js) (774L) and DOM rendering into [`js/sfc-view.js`](js/sfc-view.js) (412L).
  2. Extracted all 39 custom Blockly block definitions into [`js/blocks.js`](js/blocks.js) (808L) and all 37 JS code generators into [`js/generators.js`](js/generators.js) (242L).
  3. Extracted LocalStorage persistence, draft recovery, and backup restoration into [`js/program-repository.js`](js/program-repository.js) (218L).
  4. Decoupled the ~340-line `blockChainToText` decompiler in Phase 7 into [`js/text-xml-compiler.js`](js/text-xml-compiler.js).
  5. Reduced `js/programming.js` from **3,252 lines to 1,260 lines** (-61%).

### Target 3: `python/knexflow_library/box.py` — ✅ COMPLETED (Phase 4)
- **What was done:**
  1. Extracted `_BlockNode`, `_render_chain`, `ASCII_ANIMATIONS`, and all 14 control-flow/thread/procedure/event context managers into [`builder.py`](python/knexflow_library/builder.py) (622L).
  2. Extracted differential drive motion planning and closed-loop optical reflectance line following (`light`, `light2`, `lightdiff`, white LED, gain `S0`–`S3`) into [`kinematics.py`](python/knexflow_library/kinematics.py) (324L).
  3. Extracted LCD frame validation, procedural animations, mascot/roar helpers, and RTTTL audio mapping into [`media.py`](python/knexflow_library/media.py) (295L), reducing `box.py` from 2,157L to 1,414L.

### Target 4: `js/app.js` — ✅ COMPLETED (Phase 6)
- **What was done:**
  1. Extracted Web Audio runtime, note frequencies, and melodies into [`js/web-audio-runtime.js`](js/web-audio-runtime.js) (248L).
  2. Extracted hardware breakpoint debugger UI and RAM variable watch into [`js/debugger-ui.js`](js/debugger-ui.js) (381L).
  3. Extracted 50 Hz sensor telemetry, mic VU meter, battery status, and oscilloscope plotting into [`js/telemetry-ui.js`](js/telemetry-ui.js) (260L).
  4. Extracted direct motor control sliders, sync drive, and flash modal into [`js/direct-control-ui.js`](js/direct-control-ui.js) (338L).
  5. Reduced `js/app.js` from 2,601 lines to 1,666 lines. Added 4 dedicated unit test suites.

### Target 5: Dual Text DSL Parser Synchronization — ✅ COMPLETED (Phase 4)
- **What was done:**
  1. Authored formal EBNF grammar specification in [`docs/grammar_text_dsl.ebnf`](docs/grammar_text_dsl.ebnf).
  2. Created shared cross-language conformance corpus in [`tests/fixtures/dsl_corpus/conformance.json`](tests/fixtures/dsl_corpus/conformance.json) executed identically by [`tests/dsl-conformance.test.js`](tests/dsl-conformance.test.js) and [`tests/python/test_dsl_conformance.py`](tests/python/test_dsl_conformance.py).

### Target 6: `js/text-programming.js` & Decompiler Decoupling — ✅ COMPLETED (Phase 7)
- **What was done:**
  1. Extracted KinexBasic lexer, tokenizer, constant resolution, array lowering, arithmetic expression evaluator, and condition parser into [`js/text-lexer.js`](js/text-lexer.js) (276L).
  2. Extracted bidirectional AST-to-Blockly XML compiler (`toBlocklyXml`, `compileToXml`) and the `blockChainToText` / `workspaceToText` decompiler from `js/programming.js` into [`js/text-xml-compiler.js`](js/text-xml-compiler.js) (534L).
  3. Extracted autocomplete dictionary and runtime expression/condition evaluator into [`js/text-runtime.js`](js/text-runtime.js) (215L).
  4. Slimmed `js/text-programming.js` down from 2,107 to 1,541 lines as a clean statement parser and backward-compatible UMD facade.
  5. Created 3 dedicated unit test suites ([`tests/text-lexer.test.js`](tests/text-lexer.test.js), [`tests/text-xml-compiler.test.js`](tests/text-xml-compiler.test.js), [`tests/text-runtime.test.js`](tests/text-runtime.test.js)).
  6. Verified 100% test pass rate across the full test suite (**548/548 tests passing**).

---

## 4. God-File Assessment & Post-Studio 2.0 Regrowth Analysis

Following the implementation of Studio 2.0 capabilities (Virtual 2D/3D Arena, LCD 128×64 Pixel & Sprite Studio, Portable `.knexproj` Project Bundler, Code Gutter & Formatter, Audio Synth Studio, and Resource Profiler), a repository-wide scan identified new monolithic growth across 5 primary files and 6 secondary large modules.

### Primary God Files (> 1,300 Lines)

| File | Lines | Size | Primary Domain | Core Anti-Pattern / Why It Qualifies |
| :--- | :---: | :---: | :--- | :--- |
| **[`js/app.js`](js/app.js)** | **2,440** | 111.8 KB | Frontend Studio | **Monolithic Application Coordinator**: Manages connection lifecycle (WebHID/WebSerial), real-time telemetry decoding, virtual 2D/3D arena physics & rendering loop, simulator sensor scenario controls, gamepad polling, audio synth visualizer, firmware flashing UI, and DOM event wiring in a single closure. |
| **[`js/programming.js`](js/programming.js)** | **2,168** | 99.0 KB | Frontend IDE | **Monolithic IDE Controller**: Conflates Blockly workspace management, XML serialization, KinexBasic mode switching & snapshotting, `.knexproj` portable bundle import/export, flash/register/thread resource estimation, code completions, syntax gutter, SFC preview hooks, LCD Sprite Studio UI wiring, and debugger panels. |
| **[`js/text-programming.js`](js/text-programming.js)** | **1,953** | 99.4 KB | KinexBasic Frontend | **Monolithic Statement Parser & Facade**: Despite Phase 7 extractions (`text-lexer.js`, `text-xml-compiler.js`, `text-runtime.js`, `text-formatter.js`), it still holds nearly 2,000 lines of statement parsing, dynamic array desugaring, compiler validation, and facade wrappers. |
| **[`python/knexflow_library/box.py`](python/knexflow_library/box.py)** | **1,772** | 80.8 KB | Python SDK / Client | **Classic God Class (`KnexBox`)**: A single class acting simultaneously as: (1) fluent AST program builder, (2) low-level hardware session & packet dispatcher, (3) media asset & `.knexproj` bundler (animations, GIFs, audio bundles), (4) differential drivetrain configurator, and (5) compilation orchestrator. |
| **[`python/knexflow_library/compiler_flow.py`](python/knexflow_library/compiler_flow.py)** | **1,327** | 61.2 KB | Bytecode Compiler | **Procedural Mega-Module**: Contains deeply nested `if-elif`/`match` control-flow lowering branches, bytecode emission, and jump patchers with high cyclomatic complexity. |

### Secondary Large Modules (> 1,000 Lines)
- **[`index.html`](index.html)** (1,949 lines, 147.6 KB): Monolithic single-page markup containing all modals, SVG icon definitions, telemetry widgets, LCD studio canvas, SFC viewer, and virtual controller overlays.
- **[`python/knexflow_library/__main__.py`](python/knexflow_library/__main__.py)** (1,156 lines, 59.4 KB): CLI entry point covering interactive REPL, batch compiler, device flashing, diagnostics, and test harness routines.
- **[`js/hid-engine.js`](js/hid-engine.js)** (1,093 lines, 45.2 KB): Low-level WebHID protocol handling, packet fragmentation, ring buffers, handshake state machine, and Studio HTTP/SSE proxy.
- **[`python/knexflow_library/parser.py`](python/knexflow_library/parser.py)** (1,058 lines, 52.9 KB): Python-side text parser for KinexBasic.
- **[`python/knexflow_library/compiler_charts.py`](python/knexflow_library/compiler_charts.py)** (1,044 lines, 52.0 KB): Procedure (`Gosub`/`Return`) & 16-thread concurrent chart compiler.
- **[`js/virtual-arena.js`](js/virtual-arena.js)** (1,000 lines, 43.0 KB): 2D/3D canvas physics, obstacle raycasting, robot rendering, and collision detection.

### Recommended Extraction Paths (Phases 8–10)
1. **`js/app.js` Decomposition (Phase 8)**:
   - Extract **Arena UI & Physics Loop** (`renderArena`, `arenaPhysicsLoop`, camera/preset bindings) into `js/arena-controller.js` (~350 lines).
   - Extract **Simulator Sensor Scenarios & Calibration Controls** (`buildSimulatedTelemetry`, `updateSimulatorSensorControls`) into `js/simulator-ui.js` (~300 lines).
   - Extract **Audio Synth Studio UI & Visualizers** (`updateVisualizers`, `syncFormWithParams`, `onParamChange`) into `js/synth-studio-ui.js` (~280 lines).
   - Extract **Firmware Flashing & Header Slot UI** (`handleHeaderFlash`, slot modals) into `js/firmware-ui.js` (~200 lines).
2. **`js/programming.js` Decomposition (Phase 9)**:
   - Extract **LCD 128×64 Pixel & Sprite Studio UI** (`initLcdStudio`, `setupLcdStudioUi`, `renderLcdCanvas`, `mirrorToVirtualLcd`) into `js/lcd-studio-ui.js` (~380 lines).
   - Extract **Program Bundling & Import/Export UI** (`.knexproj` bundle export/import, XML import/export, package inspection) into `js/program-bundler-ui.js` (~320 lines).
   - Extract **Workspace Resource Profiler** (`updateWorkspaceResourceEstimate`, register/thread/flash estimation) into `js/program-profiler.js` (~150 lines).
   - Extract **Code Gutter, Quick Reference & Autocomplete UI** (`updateCodeGutter`, `renderCompletions`, quick-ref drawer) into `js/text-editor-ui.js` (~250 lines).
3. **`python/knexflow_library/box.py` & `js/text-programming.js` Decomposition (Phase 10)**:
   - Extract **Hardware Session & Live Execution Transport** from `KnexBox` (`connect`, `run_live`, `flash_slot`, `read_telemetry`, `stop`) into `python/knexflow_library/session.py` (~350 lines).
   - Extract **Portable `.knexproj` & Package I/O Methods** from `KnexBox` (`save_project`, `load_project`, `export_package`, `inspect_package`) into `python/knexflow_library/project.py` (~200 lines).
   - Split statement family parsers in `js/text-programming.js` (motor/drive statements, audio/synth statements, LCD/display statements, control-flow blocks) into dedicated sub-parser modules (`js/text-parser-commands.js`).
4. **Test Suite Co-Evolution & Optimization (Phases 8–10)**:
   - **Parallel & In-Process Python Test Optimization**: Refactor `tests/python/test_knexflow_cli.py` to test subcommands in-process (cutting 6.2s down to <0.2s), shrink `test_hardware_probe.py` / `test_production_diagnostics.py` mock timeouts from 0.5s to 5ms, and truncate large audio buffers in `test_isd2130_codec.py`.
   - **Companion Unit Test Suites for Extracted UI Modules**: Create dedicated unit tests for `arena-controller.js`, `simulator-ui.js`, `synth-studio-ui.js`, `lcd-studio-ui.js`, and `program-profiler.js`, avoiding overweight DOM-heavy integration tests.
   - **Consolidate Mock DOM Environments**: Unify inline DOM mocks in `tests/webpage-integration.test.js` into `tests/helpers/mock-dom.js`.
   - **Decouple `KnexBox` Tests**: Split `test_knex_box.py` (37.8 KB) alongside `session.py` and `project.py`.

---

## 5. Phased Refactoring Roadmap

```
Phase 1: Low-Risk Modularization (Zero API Changes) [COMPLETED]
├── Split SFC Preview into pure `sfc-model.js` and `sfc-view.js` (Completed: 901 lines decoupled from programming.js)
├── Extract audio synthesis compiler from `compiler.py` into `audio_pipeline.py` (Completed: ~180 lines decoupled)
└── Consolidate shared test mock DOM harness into `tests/helpers/mock-dom.js` (Completed)

Phase 2: Compiler IR Architecture [COMPLETED]
├── Define typed linear IR (`python/knexflow_library/ir.py`) (Completed: Opcode, Label, Instruction, ProgramIR)
├── Implement 2-pass label-resolving assembler (`python/knexflow_library/codegen.py`) (Completed: assemble_ir, build_control_program)
├── Refactor `_compile_numeric_if_chart` to target symbolic IR (Completed: eliminated manual jump fixups)
└── Verify 100% byte-exact fixture match against all official fixtures (Completed: 382/382 tests passing)

Phase 3: JavaScript Blockly & Storage Decomposition [COMPLETED]
├── Decompose `programming.js` into `js/blocks.js`, `js/generators.js`, and `js/program-repository.js` (Completed: 825 lines extracted, programming.js reduced to 1,556 lines)
├── Pure Storage Repository (`js/program-repository.js`) (Completed: CRUD, draft recovery, duplicate resolution)
└── Add unit tests for blocks, generators, and storage (Completed: 10 new tests, 392/392 total passing)

Phase 4: Python Service Extraction & Cross-Language DSL Conformance [COMPLETED]
├── Extract `KnexBox` sub-services (`builder.py`, `kinematics.py`, `media.py`) (Completed: 900+ lines decoupled from box.py; enhanced Light/Colour sensor dual-channel & LED/gain line following)
├── Formal EBNF Grammar Specification (`docs/grammar_text_dsl.ebnf`) (Completed)
└── Establish shared JSON conformance test suite (`tests/fixtures/dsl_corpus/conformance.json`, `tests/dsl-conformance.test.js`, `tests/python/test_dsl_conformance.py`) (Completed: 404/404 total tests passing)

Phase 5: Compiler 5-Module Decomposition, Compile-Time CFG Validation & Studio Hardening [COMPLETED]
├── Split `compiler.py` (3,799 lines) into `compiler_blocks.py`, `compiler_expressions.py`, `compiler_flow.py`, `compiler_charts.py`, and `compiler.py` (452 lines) (Completed)
├── Deduplicate 5× 136-byte program header & manifest assembly into `_build_program_manifest` (Completed)
├── Add compile-time bytecode CFG and jump-target validator (`validate_bytecode_cfg`) (Completed)
├── Harden `studio.py` loopback security, replace 284-line `do_POST` if-chain with `_POST_ROUTES`, and vendor offline web assets (`vendor/`) (Completed)
└── Unified cross-language test runner (`tools/test_all.py`) & `.gitattributes` LF normalization (Completed: 521/521 total tests passing)

Phase 6: `js/app.js` Decomposition (2,601 lines -> 5 modules) [COMPLETED]
├── Extract `js/web-audio-runtime.js` (Completed: 248 lines, 12-TET notes, melodies, procedural synth)
├── Extract `js/debugger-ui.js` (Completed: 381 lines, in-flight debugger CD/CE/CC/CB, Packet 3 thread PCs, CG variable watch)
├── Extract `js/telemetry-ui.js` (Completed: 260 lines, 50 Hz sensor cards, Port 7 mic VU, battery badge, oscilloscope canvas)
├── Extract `js/direct-control-ui.js` (Completed: 338 lines, motor sliders, sync drive, rotation requests, 1-click flash)
├── Slim `js/app.js` (Completed: reduced from 2,601 to 1,666 lines)
└── Verified with 4 new dedicated test suites (Completed: 540/540 total tests passing)

Phase 7: `js/text-programming.js` (2,107 lines) & `js/programming.js` Decompiler Decomposition [COMPLETED]
├── Extract `js/text-lexer.js` (Completed: 276 lines, KinexBasic normalizer, indentation tracker, tokenizer, expression/condition parser)
├── Extract `js/text-xml-compiler.js` (Completed: 534 lines, compileToXml + blockChainToText round-trip decompiler from programming.js)
├── Extract `js/text-runtime.js` (Completed: 215 lines, autocomplete dictionary, live browser expression/condition evaluator)
├── Decouple decompiler from `js/programming.js` (Completed: reduced from 1,670 to 1,260 lines)
├── Slim `js/text-programming.js` (Completed: reduced from 2,107 to 1,541 lines as statement parser & backward-compat facade)
└── Verified with 3 new dedicated test suites (Completed: 548/548 total tests passing)

Phase 8: `js/app.js` Post-Studio 2.0 Decomposition & Test Isolation [COMPLETED]
├── Extract `js/arena-controller.js` (Completed: 295 lines, 2D arena physics loop, dock tab switching, HUD & pointer drag bindings)
├── Extract `js/synth-studio-ui.js` (Completed: 353 lines, procedural audio synth modal, waveform/spectrogram visualizers & ISD2130 flash)
├── Extract `js/simulator-ui.js` (Completed: 343 lines, synthetic 7-port telemetry generator, sensor scenarios & membrane keys)
├── Extract `js/firmware-ui.js` (Completed: 382 lines, 1-click header slot flash, .knexpackage inspector & resource profile bar)
├── Slim `js/app.js` (Completed: reduced from 2,620 to 1,640 lines)
└── Verified with 4 new dedicated test suites (`arena-controller.test.js`, `synth-studio-ui.test.js`, `simulator-ui.test.js`, `firmware-ui.test.js`; 761/761 total tests passing)

Phase 9: `js/programming.js` Studio 2.0 Decomposition & Test Isolation [PROPOSED]
├── Extract `js/lcd-studio-ui.js` (~380 lines: 128×64 pixel canvas UI, sprite frame timeline, preset loader & virtual LCD mirroring)
├── Extract `js/program-bundler-ui.js` (~320 lines: `.knexproj` portable bundle import/export, XML file I/O & package inspector modal)
├── Extract `js/program-profiler.js` (~150 lines: compile-time register pressure, thread count, bytecode & ISD2130 sound usage estimator)
├── Extract `js/text-editor-ui.js` (~250 lines: Studio 2.0 code gutter, line numbers, quick-reference drawer & autocomplete popup)
└── Add companion unit tests (`lcd-studio-ui.test.js`, `program-bundler-ui.test.js`, `program-profiler.test.js`)

Phase 10: `box.py`, Text Sub-Parsers & Test Suite Optimization [PROPOSED]
├── Extract hardware live session & transport methods from `box.py` into `python/knexflow_library/session.py` (~350 lines)
├── Consolidate `.knexproj` & `.knexpackage` I/O wrappers from `box.py` into `python/knexflow_library/project.py` (~200 lines)
├── Split command-family statement parsers from `js/text-programming.js` into `js/text-parser-commands.js` (~650 lines)
├── Decouple `test_knex_box.py` into `test_session.py`, `test_box_builder.py`, and `test_project.py`
├── Optimize Python test hotspots (in-process CLI test dispatch, mock timeout reduction, ISD2130 sample truncation)
└── Consolidate shared DOM mocks into `tests/helpers/mock-dom.js` (cutting test suite runtime from ~19s to ~4.5s)
```

---

## 6. Test Suite & Infrastructure Optimization Plan

To preserve the core invariant **"Test Suite Green at Every Commit"** without degrading developer velocity during Phases 8–10, the test infrastructure must co-evolve and be optimized alongside code extractions.

### 6.1 Performance Profiling & Target Reductions
Currently, the unified test suite executes in **~19.1s** (Node.js: 2.5s, Python: 16.6s across 747 tests on Windows). Identified bottlenecks and optimization targets:

| Test File / Hotspot | Current Duration | Bottleneck Mechanism | Planned Optimization | Target Duration |
| :--- | :---: | :--- | :--- | :---: |
| [`tests/python/test_knexflow_cli.py`](tests/python/test_knexflow_cli.py) | **6.20s** | 17 separate `subprocess.run` invocations incurring Windows process spawn & import cost (~350ms each). | Test CLI subcommands in-process via `knexflow_library.__main__.main()` with `sys.argv` & `io.StringIO` mocking; preserve 1–2 subprocess runs for true smoke verification. | **< 0.20s** |
| [`tests/python/test_hardware_probe.py`](tests/python/test_hardware_probe.py) & [`test_production_diagnostics.py`](tests/python/test_production_diagnostics.py) | **3.31s** | Real wall-clock `timeout_sec=0.5` waits during synthetic packet polling. | Reduce mock timeout parameters to 5ms (`0.005s`) or inject virtual clock steps. | **< 0.10s** |
| [`tests/python/test_isd2130_codec.py`](tests/python/test_isd2130_codec.py) | **2.11s** | Full waveform ADPCM quantization & SNR calculation loops on large audio fixtures. | Truncate sample buffers for regression unit tests; preserve full-duration golden vector verification in targeted codec tests. | **< 0.50s** |
| `tools/test_all.py` / Runner | Sequential | Python `unittest` runs single-threaded across 427 tests. | Add parallel test discovery/worker execution (multi-process runner or `pytest -n auto`). | **< 3.50s** |
| **Total Test Suite Runtime** | **19.14s** | — | — | **~4.50s** |

### 6.2 Test Architecture & Structural Alignments
1. **Isolated Companion Unit Tests**: Following the successful blueprint of Phases 6 & 7 (where `telemetry-ui.test.js`, `text-lexer.test.js`, and `text-runtime.test.js` were introduced), all modules extracted in Phases 8–10 (`arena-controller.js`, `lcd-studio-ui.js`, `program-profiler.js`, `session.py`) must receive dedicated, high-speed unit tests testing pure state and business logic without heavy DOM virtualization.
2. **Mock DOM Harness Consolidation**: `tests/webpage-integration.test.js` currently duplicates ~250 lines of mock DOM element creation logic already present in `tests/helpers/mock-dom.js`. Consolidate both into `tests/helpers/mock-dom.js` to eliminate divergent DOM mocks.
3. **`test_knex_box.py` Decomposition**: With `KnexBox` being decomposed into `session.py` and `project.py`, the 37.8 KB `test_knex_box.py` should be decoupled into focused test files (`test_session.py`, `test_box_builder.py`, `test_project.py`) with mock transports, preventing transport updates from breaking offline builder tests.
4. **Fast-Feedback Test Tiering**: Add `npm run test:fast` in `package.json` for rapid local feedback during iterative refactoring loops (< 2s execution).

---

## 7. Risk Matrix & Invariants (Fully Preserved)

| Invariant | Reason |
|---|---|
| **Zero Vendor Bytecode Regression** | Byte-exact parity with all 57 official vendor `.knexpackage` fixtures and `validate_bytecode_cfg` preserved across all passes. |
| **Python Standard Library Only** | Core library installable with zero external runtime dependencies (`pip install .` without C extensions). |
| **Offline-First Web Studio** | All frontend assets (`vendor/` and `js/*.js`) load locally without external CDN calls, kept in sync via `node tools/sync-web-assets.js`. |
| **Backward Compatibility** | Existing `.knex` backup bundles, `.knexproj` archives, and `.knexpackage` files continue to parse, inspect, and upload cleanly. |
| **Light/Colour Sensor for Line Following** | Optical reflectance pipeline (`light`, `light2`, `lightdiff`, LED illumination, sensitivity gain `S0`–`S3`) strictly preserved. |
| **Test Suite Green at Every Commit** | All tests pass on every intermediate commit during refactoring (currently **761/761 passing**). |

---

## 8. Conclusion

Phases 1–8 established a clean modular foundation across the Python compiler, SDK, and JavaScript frontend. With the completion of Studio 2.0 features, Phase 19 Dev Slot 255 upload acceleration, Phase 8 `js/app.js` decomposition, and the test suite now at **761 passing tests**, executing **Phases 9–10** will decompose the remaining post-Studio 2.0 regrowth in `js/programming.js`, `js/text-programming.js`, and `python/knexflow_library/box.py`, bringing every module back under ~1,300 lines with strict single-responsibility boundaries while keeping test execution fast.
