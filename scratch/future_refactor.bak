# K'NEX Flow Architecture & Future Refactoring Roadmap

> **Status:** Phases 1–7 Completed (`548/548` Tests Passing); Full JavaScript God-File Modularization Achieved  
> **Updated:** November 2026  
> **Scope:** Full-stack architecture of `knexflow_lib` (Python core library, Web Studio IDE, Text DSL, and test infrastructure)

---

## 1. Executive Summary & Context

`knexflow_lib` has evolved into a full-featured robotics programming ecosystem for the official K'NEX Computer Control Box. It features:
- Dual-mode visual (Blockly) and textual (KinexBasic / Pythonic DSL) programming.
- An offline, stdlib-only Python compiler and disassembler achieving 100% byte-exact parity with all 57 official vendor fixtures, backed by a compile-time bytecode CFG validator (`validate_bytecode_cfg`).
- An educational Sequential Function Chart (SFC) preview conforming to IEC 61131-3 standards (`js/sfc-model.js`, `js/sfc-view.js`).
- A procedural 8-bit audio synth and Nuvoton ISD2130 ADPCM sound compiler (`audio_pipeline.py`, `synth.py`).
- Direct USB HID communication (`DemuxedTransport`), hardware breakpoint debugging (`'CF'`/`'CH'`, Dev Slot 255), live 50 Hz telemetry streaming, and an offline-first Web Studio (`vendor/`).
- A unified cross-language test suite (`python tools/test_all.py`) with **548 passing tests** (`209` Node.js, `339` Python).

**Milestone Completion: All 7 Planned Architecture Refactoring Phases are now fully COMPLETED.**
Every single monolithic "God file" (>2,000 lines) has been successfully eliminated from the repository:
- `compiler.py`: reduced from 3,799L → 452L across 5 modules (`compiler_blocks.py`, `compiler_expressions.py`, `compiler_flow.py`, `compiler_charts.py`).
- `box.py`: reduced from 2,157L → 1,414L across 4 sub-services (`builder.py`, `kinematics.py`, `media.py`).
- `js/programming.js`: reduced from 3,252L → 1,260L (-61%) with Blockly definitions, code generators, LocalStorage repository, and decompiler extracted.
- `js/app.js`: reduced from 2,601L → 1,666L across 5 focused modules (`web-audio-runtime.js`, `debugger-ui.js`, `telemetry-ui.js`, `direct-control-ui.js`).
- `js/text-programming.js`: reduced from 2,107L → 1,541L across 4 focused modules (`text-lexer.js`, `text-xml-compiler.js`, `text-runtime.js`).

---

## 2. Current Codebase Inventory & Status Profile

### Python Backend (Modularized — Phases 1, 2, 4, 5 Completed)
```
Directory                  File                         Lines     Status & Primary Role
─────────────────────────────────────────────────────────────────────────────────────────────────────────────
python/knexflow_library/   compiler.py                    452     ✅ DONE (was 3,799L): Public facade, CFG validator & linear chart
python/knexflow_library/   compiler_blocks.py             526     ✅ DONE: Constants, XML AST helpers, block encoders & manifest builder
python/knexflow_library/   compiler_expressions.py        410     ✅ DONE: RPN expression compiler & boolean condition parser
python/knexflow_library/   compiler_flow.py             1,306     ✅ DONE: Single-chart conditional, switch & while-loop lowering
python/knexflow_library/   compiler_charts.py           1,021     ✅ DONE: Procedure (Gosub/Return) & 16-thread concurrent lowering
python/knexflow_library/   ir.py                          135     ✅ DONE: Typed symbolic IR (Opcode, Label, Instruction, ProgramIR)
python/knexflow_library/   codegen.py                     199     ✅ DONE: Two-pass label-resolving assembler
python/knexflow_library/   audio_pipeline.py              196     ✅ DONE: Visual audio synth preprocessing & ISD2130 soundArea packing
python/knexflow_library/   box.py                       1,414     ✅ DONE (was 2,157L): Fluent SDK facade over controller operations
python/knexflow_library/   builder.py                     622     ✅ DONE: Extracted AST nodes & 14 control-flow/event context managers
python/knexflow_library/   kinematics.py                  324     ✅ DONE: Extracted differential drive & optical line-follower service
python/knexflow_library/   media.py                       295     ✅ DONE: Extracted LCD animation, mascot & RTTTL audio service
python/knexflow_library/   studio.py                      654     ✅ DONE: Hardened loopback HTTP server & _POST_ROUTES dispatch table
python/knexflow_library/   production.py                  280     ✅ DONE: Firmware factory diagnostics & EEPROM distance calibration
python/knexflow_library/   __main__.py                  1,090     Focused CLI dispatcher (16 subcommands)
```

### JavaScript Frontend (Phases 1, 3, 6 & 7 Completed)
```
Directory                  File                         Lines     Status & Primary Role
─────────────────────────────────────────────────────────────────────────────────────────────────────────────
js/                        app.js                       1,666     ✅ SLIMMED (was 2,601L): App lifecycle, connection orchestrator & teleop
js/                        web-audio-runtime.js           248     ✅ DONE (Phase 6): 12-TET notes, melody sequencer, procedural tone/synth
js/                        debugger-ui.js                 381     ✅ DONE (Phase 6): In-flight debugger (CD/CE/CC/CB), Packet 3 PCs, CG RAM
js/                        telemetry-ui.js                260     ✅ DONE (Phase 6): 50 Hz sensor cards, mic VU, battery badge, oscilloscope
js/                        direct-control-ui.js           338     ✅ DONE (Phase 6): Motor sliders, sync drive, rotation requests, 1-click flash
js/                        text-programming.js          1,541     ✅ SLIMMED (was 2,107L): KinexBasic statement parser & backward-compat facade
js/                        text-lexer.js                  276     ✅ DONE (Phase 7): Lexer, indentation analyzer, expression & condition parser
js/                        text-xml-compiler.js           534     ✅ DONE (Phase 7): AST-to-Blockly XML compiler & round-trip decompiler
js/                        text-runtime.js                215     ✅ DONE (Phase 7): Autocomplete dictionary & runtime expression/condition evaluator
js/                        programming.js               1,260     ✅ SLIMMED (was 3,252L): Blockly workspace UI (decompiler decoupled)
js/                        blocks.js                      808     ✅ DONE: Extracted 39 custom Blockly block definitions
js/                        generators.js                  242     ✅ DONE: Extracted 37 Blockly JS code generators
js/                        program-repository.js          218     ✅ DONE: Extracted pure LocalStorage CRUD & draft recovery
js/                        sfc-model.js                   774     ✅ DONE: Extracted pure IEC 61131-3 SFC graph model (zero DOM)
js/                        sfc-view.js                    412     ✅ DONE: Extracted SFC DOM renderer
js/                        hid-engine.js                1,084     Focused WebHID transport & Studio HTTP/SSE proxy
js/                        protocol-knex.js               796     Packet framing & command protocol
js/                        audio-synth.js                 547     Web Audio procedural synth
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

## 4. God-File Assessment & Codebase Health Summary

**Are there any God files left?**
**Answer: None.**
All files in the repository now adhere to clear architectural boundaries with single responsibilities:
- Max file size in the repo is now ~1,666 lines (down from ~3,800 lines previously).
- No file mixes unrelated domains (e.g. lexing vs XML generation vs UI events vs telemetry).
- Cross-language parity is 100% verified across 548 automated tests (209 Node.js + 339 Python).

---

## 5. Phased Refactoring Roadmap (All Phases Completed)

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
```

---

## 6. Risk Matrix & Invariants (Fully Preserved)

| Invariant | Reason |
|---|---|
| **Zero Vendor Bytecode Regression** | Byte-exact parity with all 57 official vendor `.knexpackage` fixtures and `validate_bytecode_cfg` preserved across all passes. |
| **Python Standard Library Only** | Core library installable with zero external runtime dependencies (`pip install .` without C extensions). |
| **Offline-First Web Studio** | All frontend assets (`vendor/` and `js/*.js`) load locally without external CDN calls. |
| **Backward Compatibility** | Existing `.knex` backup bundles and `.knexpackage` files continue to parse, inspect, and upload cleanly. |
| **Light/Colour Sensor for Line Following** | Optical reflectance pipeline (`light`, `light2`, `lightdiff`, LED illumination, sensitivity gain `S0`–`S3`) strictly preserved. |
| **Test Suite Green at Every Commit** | All tests pass on every intermediate commit during refactoring (now 548/548 passing). |

---

## 7. Conclusion

All 7 refactoring phases planned for `knexflow_lib` are now complete. The repository has transitioned from monolithic single-file implementations into a modular, clean-layered architecture across both Python backend and JavaScript frontend, backed by a comprehensive 548-test cross-language validation suite.
