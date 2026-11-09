# KnexFlow Optimization Findings

Date: 2026-11-07. Scope: static review of repo structure, sizes, and hot spots. Tests were not run and no code was changed.

## Priority summary

| # | Area | Issue | Impact | Effort |
|---|------|-------|--------|--------|
| 1 | Packaging | `pyproject.toml` lists only `knexflow_library` in `packages`; the `cad`, `navigation`, `ros`, `visual` subpackages are omitted | **High** (a pip install is broken or incomplete) | Low |
| 2 | Python compiler | `compiler.py` is 3,523 lines (170 KB) with four 400–830-line functions | High (maintainability, risk) | High |
| 3 | Web app | CDN dependencies unpinned or at runtime (`tailwindcss` CDN, `lucide@latest`, Blockly via unpkg) | High (offline use, reproducibility, load time) | Medium |
| 4 | Web JS | Monolithic `app.js` (2.4k lines), `text-programming.js` (2k), `index.html` (111 KB, 29 script tags, no bundling) | Medium | Medium |
| 5 | CLI | `__main__.py` `main()` is 231 lines; 6 broad `except` clauses | Medium | Low–Med |
| 6 | Studio server | `do_POST` is 284 lines; `Access-Control-Allow-Origin: *`; 10 broad `except` clauses | Medium (security, quality) | Medium |
| 7 | Transport | Fixed `time.sleep` delays (150/60 ms) repeated 7 times | Low–Med (latency, flakiness) | Low |
| 8 | Repo hygiene | Large vendor material in the tree; `todo.md` is 92 KB of history | Low–Med | Low |
| 9 | Tests | Python and Node suites are separate with no single runner or CI config found | Medium | Low |

## 1. Packaging bug (fix first)

`python/pyproject.toml`:

```toml
[tool.setuptools]
packages = ["knexflow_library"]
```

Subpackages `knexflow_library/{cad,navigation,ros,visual}` each have an `__init__.py`. The `visual` package is used by `box.hardware_*`, `timeline`, `diagnostics`, and the CLI. A non-editable install will not ship any of them.

**Fix:** use `[tool.setuptools.packages.find] where = ["."] include = ["knexflow_library*"]`. Add `package-data` for any non-Python assets. Add a CI smoke test that builds a wheel, installs it in a clean venv, and runs `knexflow --help` and `import knexflow_library.visual`. The version is also `0.2.0` despite the large feature growth, so consider bumping it.

## 2. `compiler.py` is the main complexity hotspot

| Function | Lines |
|----------|-------|
| `_compile_numeric_if_chart` | 826 |
| `_compile_multithread_workspace` | 623 |
| `_compile_while_chart` | 574 |
| `_compile_procedure_workspace` | 427 |
| `compile_workspace` | 389 |

The `todo.md` history shows recurring bugs from this duplication. One example is the CFG convergence bug where a node was compiled twice and fixups were patched on only one copy. Several compile paths (linear, if, while, procedure, thread) each re-implement block lowering, fixups, and address linking.

**Recommendations**
- Move to one pipeline: AST → IR (an `ir.py` and `builder.py` already exist) → single emitter with a shared fixup and linker pass. Remove per-mode copies.
- Split into modules: `expressions.py`, `emit.py`, `fixups.py`, `charts/` (linear, while, procedure, thread), `headers.py`.
- Keep the byte-for-byte fixtures as the regression net. Add a golden-test mode that diffs all fixtures after each refactor step.
- Add a CFG sanity check after compile that every jump target is non-null and lands on an instruction boundary. This would have caught the `else 0x0000` crash at compile time.
- Add property or fuzz tests (random valid programs → compile → disassemble → check invariants).

## 3. Web front-end loading

`index.html` loads Tailwind from `cdn.tailwindcss.com` (the dev-only runtime JIT, not for production), `lucide@latest` (unpinned and can break), and Blockly 11.2.2 from unpkg. The app also needs a local server and a network connection.

**Recommendations**
- Vendor or bundle Blockly and lucide, pinned. `package.json` and `node_modules` already exist.
- Precompile Tailwind to a static CSS file, or drop it since `css/custom.css` exists.
- Use a bundler (esbuild or Vite) to merge the ~29 script tags into a few hashed chunks. Lazy-load rarely used modules such as the SFC view, audio-synth, and the package inspector.
- Matters especially for the Studio, which serves the app from the local Python server and should work without internet.

## 4. JavaScript structure and runtime

- `app.js` (118 KB) holds 69 `addEventListener` calls and 13 timers in one file. `text-programming.js` is 109 KB and `programming.js` 78 KB. Convert to ES modules with clear boundaries (UI, device, programs).
- 15 `innerHTML` usages. Check each for untrusted content (program names, imported backups or packages) and use `textContent` or DOM building where needed (XSS risk through imported files).
- Timers: 13 in `app.js` and 5 in `hid-engine.js`. Verify they are cleared on disconnect and that polling pauses when the tab is hidden (`visibilitychange`).
- `hid-engine.js` (45 KB) and `protocol-knex.js` duplicate protocol logic that the Python side also implements (`transport.py`, `packages.py`). The two are only kept in sync by tests. Consider generating shared constants (opcodes, report IDs) from one JSON spec.

## 5. Python CLI (`__main__.py`, 50 KB)

- `main()` is 231 lines of argument handling, and several `_cmd_*` functions are 80–117 lines. Move to an `argparse` subparser registry with one module per command (`cli/synth.py`, `cli/anim.py`, …).
- Import heavy optional modules (Pillow, ROS, audio, visual) lazily inside commands to cut `knexflow --help` start time.
- Six broad `except Exception` clauses hide errors. Catch specific exceptions and return consistent exit codes.

## 6. Studio server (`studio.py`)

- `do_POST` is 284 lines. Split it into a route table (`/api/compile`, `/api/upload`, …) with small handlers.
- `Access-Control-Allow-Origin: *` on a local server that can upload programs to hardware allows any webpage the user visits to drive it. Restrict origins to `localhost`, bind to `127.0.0.1` only, and consider a per-session token for mutating endpoints (upload, drive).
- 10 broad `except` clauses. Return structured errors.
- Add request-size limits for the compile and upload POST bodies.
- SSE telemetry: confirm one device reader is shared across clients rather than one per connection.

## 7. Transport and timing

`transport.py` has fixed sleeps (150 ms flash-commit, 60 ms between writes) repeated at 7 sites, plus `sleep` calls in `probe.py`, `drive.py`, and `monitor.py`.

- Centralize them as named constants (e.g. `FLASH_COMMIT_DELAY`). Where the device reports status, poll for ready or ack with a timeout instead of sleeping blind.
- Batch HID writes where the protocol allows. Measure upload time for a 131 KB sound area.
- Make the pure-Python `PyWinUsbTransport` and `hidapi` backends share one tested base class.

## 8. Repository hygiene and size

- `K'NEX_SupportClasses` contains PDB files of 10–16 MB each, duplicated in nested folders (`System.Windows.Forms.pdb`, `mscorlib.pdb`, `System.pdb`). The folder is git-ignored, but it bloats the workspace and slows indexing and search. Move it outside the repo or into one archive.
- `docs/REVERSE_ENGINEERING_GUIDE.md` is ~147 KB. Split it by subsystem (protocol, bytecode, sound, display) and add an index.
- `todo.md` (92 KB, ~1,070 lines) is an append-only changelog. Move completed items to `CHANGELOG.md` and keep only open work in `todo.md`. Several items are numbered inconsistently (two "1–13" lists).
- `__pycache__` directories exist in `examples/` and the package. They are ignored by git, so no action is needed beyond cleaning locally.
- `debugger.py` and `tests/python/test_debugger_breakpoints.py` have uncommitted changes, with a CRLF/LF warning. Add `.gitattributes` (`* text=auto`) to stop line-ending churn.

## 9. Tests and CI

- Two suites: Python (`unittest`, `tests/python`) and Node (`tests/*.test.js`). The `todo.md` quotes counts such as 165 Python and 132 Node tests, but there is no single entry point (`make test` or `npm test` running both).
- Several test files are large (`test_portable_packages.py` 1,700 lines, `text-programming.test.js` 1,200). Split by feature so failures are easier to find, and speed them up with parallel runs.
- Add GitHub Actions that run both suites on Windows and Linux, plus the wheel smoke test from §1.
- Hardware tests (`verify_*.py`) should be marked clearly and excluded from default runs.
- Add static checks: `ruff` and `mypy` for Python, `eslint` for JS. Complexity limits would flag the functions in §2.

## Suggested order

1. Fix `pyproject.toml` packages and add a wheel smoke test (≈30 min).
2. Lock down the Studio server (bind to localhost, restrict CORS, token) (≈2 h).
3. Pin and vendor web dependencies, drop the Tailwind CDN (≈half a day).
4. Add the compile-time jump-target validation and the unified test runner and CI (≈half a day).
5. Refactor `compiler.py` into an IR + emitter pipeline incrementally, with fixtures as the safety net (multi-day).
6. Split the CLI, Studio routes, and `app.js`; tidy the docs and `todo.md`.

> [!NOTE]
> This was a static review. Profiling (compile time on large programs, upload time, Studio SSE load) would give measured numbers for items 2, 4, and 7.

