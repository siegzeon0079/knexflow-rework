"""Command-line interface for K'NEX Flow program libraries, packages, diagnostics, and visualization."""

from __future__ import annotations

import argparse
import json
import sys
import tempfile
import webbrowser
from pathlib import Path
from typing import Any

from . import (
    CompiledProgram,
    HardwareState,
    HidApiTransport,
    ProgramUploader,
    Timeline,
    extract_hardware_state,
    generate_diagnostic_report,
    import_sound_bundle,
    parse_backup,
    render_dashboard,
    render_html,
    render_svg,
    replay_telemetry_to_timeline,
    compile_text,
    compile_workspace,
    profile_program_resources,
    format_kinexbasic,
    lint_kinexbasic,
)

# Reconfigure standard streams on Windows / non-UTF8 terminals to prevent UnicodeEncodeError
for _stream in (sys.stdout, sys.stderr):
    if hasattr(_stream, "reconfigure"):
        try:
            _stream.reconfigure(errors="replace")
        except Exception:
            pass


def _safe_print(*args: Any, file: Any = None, **kwargs: Any) -> None:
    target = file if file is not None else sys.stdout
    try:
        print(*args, file=target, **kwargs)
    except UnicodeEncodeError:
        encoding = getattr(target, "encoding", None) or "ascii"
        safe_args = [
            str(a).encode(encoding, errors="replace").decode(encoding) for a in args
        ]
        print(*safe_args, file=target, **kwargs)


def _cmd_compile(args: argparse.Namespace) -> int:
    """Compile a .knex / .txt text script or Blockly XML file to a .knexpackage, or process JSON from stdin."""
    if getattr(args, "stdin", False) or args.source is None:
        raw_input = sys.stdin.read()
        if not raw_input.strip():
            print(json.dumps({"error": "Empty stdin input"}), file=sys.stderr)
            return 2
        try:
            payload = json.loads(raw_input)
        except Exception as err:
            print(json.dumps({"error": f"Invalid JSON on stdin: {err}"}), file=sys.stderr)
            return 2
        try:
            from .studio import compile_payload
            manifest = compile_payload(payload)
            print(json.dumps(manifest))
            return 0
        except Exception as err:
            print(json.dumps({"error": str(err)}), file=sys.stderr)
            return 1

    source_path = Path(args.source)
    if not source_path.exists():
        print(f"File not found: {source_path}", file=sys.stderr)
        return 2

    source_text = source_path.read_text(encoding="utf-8")
    prog_name = args.name or source_path.stem

    try:
        if source_text.strip().startswith("<xml") or "<block" in source_text:
            manifest = compile_workspace(source_text, prog_name)
        else:
            manifest = compile_text(source_text, name=prog_name).to_manifest()
    except Exception as error:
        print(f"Compilation failed: {error}", file=sys.stderr)
        return 2

    out_path = Path(args.output) if args.output else source_path.with_suffix(".knexpackage")
    out_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    code_len = manifest.get("usableLength") or manifest.get("controlProgramLength", 0)
    print(f"Compiled '{prog_name}' -> {out_path} ({code_len} bytes code)")

    if args.disasm:
        prog = CompiledProgram.from_manifest(manifest)
        print("\n" + prog.disassemble())

    if args.upload is not None:
        slot = args.upload
        if not 0 <= slot <= 9:
            print(f"Upload requires --upload slot from 0 to 9, got {slot}.", file=sys.stderr)
            return 2
        prog = CompiledProgram.from_manifest(manifest)
        try:
            transport = HidApiTransport.open_first()
            try:
                uploader = ProgramUploader(transport)
                res = uploader.upload_to_slot(slot, prog)
            finally:
                transport.close()
            if res.success:
                print(f"Successfully uploaded '{prog.name}' to Stored Slot {slot}!")
            else:
                print(f"Upload failed: {res.message}", file=sys.stderr)
                return 1
        except Exception as error:
            print(f"Upload failed: {error}", file=sys.stderr)
            return 1

    return 0


def _cmd_disasm(args: argparse.Namespace) -> int:
    """Disassemble a compiled package JSON or .knexpackage file."""
    try:
        program = CompiledProgram.from_file(args.package)
        disasm_text = program.disassemble()
    except (OSError, UnicodeError, json.JSONDecodeError, ValueError) as error:
        print(f"Disassembly failed: {error}", file=sys.stderr)
        return 2

    if args.output:
        try:
            Path(args.output).write_text(disasm_text, encoding="utf-8")
            print(f"Disassembly written to {args.output}")
        except OSError as error:
            print(f"Failed to write output file: {error}", file=sys.stderr)
            return 2
    else:
        print(disasm_text)
    return 0


def _cmd_lint(args: argparse.Namespace) -> int:
    """Lint and optionally auto-format a KinexBasic script."""
    target_path = Path(args.script)
    if not target_path.exists():
        print(f"File not found: {target_path}", file=sys.stderr)
        return 2

    raw_text = target_path.read_text(encoding="utf-8")

    # If --format or --write is specified
    if getattr(args, "format", False) or getattr(args, "write", False):
        formatted = format_kinexbasic(raw_text)
        if getattr(args, "write", False):
            target_path.write_text(formatted, encoding="utf-8")
            print(f"Formatted {target_path}")
            raw_text = formatted
        else:
            if not getattr(args, "json", False):
                print(formatted)
                return 0

    diagnostics = lint_kinexbasic(raw_text)

    if getattr(args, "json", False):
        output = [d.to_dict() for d in diagnostics]
        print(json.dumps(output, indent=2))
        return 1 if any(d.severity == "error" for d in diagnostics) else 0

    if not diagnostics:
        marker = "✓"
        try:
            marker.encode(sys.stdout.encoding or "ascii")
        except (UnicodeEncodeError, LookupError):
            marker = "[OK]"
        _safe_print(f"{marker} {target_path}: No lint issues found.")
        return 0

    has_error = False
    for d in diagnostics:
        badge = "ERROR" if d.severity == "error" else "WARNING"
        print(f"{target_path}:{d.line}: [{badge}] {d.message}")
        if d.severity == "error":
            has_error = True

    return 1 if has_error else 0


def _cmd_profile(args: argparse.Namespace) -> int:
    """Profile static hardware resource utilization for a .knex, .xml, or .knexpackage file."""
    target_path = Path(args.input)
    if not target_path.exists():
        print(f"File not found: {target_path}", file=sys.stderr)
        return 2

    try:
        raw_text = target_path.read_text(encoding="utf-8")
        stripped = raw_text.lstrip()
        if stripped.startswith("{"):
            manifest = json.loads(raw_text)
            prog = CompiledProgram.from_manifest(manifest)
        elif stripped.startswith("<xml") or "<block" in stripped:
            manifest = compile_workspace(raw_text, target_path.stem)
            prog = CompiledProgram.from_manifest(manifest)
        else:
            prog = compile_text(raw_text, name=target_path.stem)
        profile = profile_program_resources(prog)
    except Exception as error:
        print(f"Resource profiling failed: {error}", file=sys.stderr)
        return 2

    if getattr(args, "json", False):
        print(json.dumps(profile, indent=2))
        return 0

    print(f"=== K'NEX Hardware Resource Profile: {prog.name} ===")
    print(
        f"  Registers (RAM):   {profile['registersUsed']:2d} / {profile['registersMax']:2d} "
        f"(User: {profile['userRegistersUsed']}/{profile['userRegistersMax']}, "
        f"Reserved/Array: {profile['reservedRegistersUsed']}/{profile['reservedRegistersMax']})"
    )
    if profile["registerList"]:
        print(f"  Active Registers:  {', '.join(profile['registerList'])}")
    print(f"  Threads:           {profile['threadsUsed']:2d} / {profile['threadsMax']:2d}")
    print(f"  Procedures:        {profile['proceduresCount']}")
    print(f"  Instructions:      {profile['instructionCount']}")
    print(
        f"  Bytecode Flash:    {profile['bytecodeBytes']} / {profile['bytecodeMax']} B "
        f"(+{profile['headerBytes']} B header = {profile['controlProgramLength']} B total)"
    )
    print(
        f"  Audio SPI Flash:   {profile['soundBytesUsed']} / {profile['soundBytesMax']} B "
        f"({profile['soundClipsUsed']} clip(s))"
    )
    print(
        f"  LCD Image Area:    {profile['imageBytesUsed']} / {profile['imageBytesMax']} B "
        f"({profile['imageFramesUsed']} frame(s))"
    )
    if profile["warnings"]:
        print("  Warnings:")
        for w in profile["warnings"]:
            print(f"    ! {w}")
    return 0


def _cmd_sounds(args: argparse.Namespace) -> int:
    """Inspect, extract, or flash sound assets from a package or .knexsound bundle."""
    target_str = str(args.file)
    slot_override = getattr(args, "slot", None)
    upload_slot = getattr(args, "upload_slot", None)

    if target_str.lower() == "flash":
        if not getattr(args, "extra_file", None):
            print("Error: 'sounds flash' requires a path to a .knexsound bundle or package file.", file=sys.stderr)
            return 2
        target_path = Path(args.extra_file)
        slot = slot_override if slot_override is not None else (upload_slot if upload_slot is not None else 0)
    else:
        target_path = Path(args.file)
        slot = upload_slot if upload_slot is not None else slot_override

    if not target_path.exists():
        print(f"File not found: {target_path}", file=sys.stderr)
        return 2

    # Check if bundle archive
    is_bundle = False
    with open(target_path, "rb") as f:
        magic = f.read(4)
        if magic.startswith(b"PK\x03\x04"):
            is_bundle = True

    try:
        if is_bundle:
            sounds, meta = import_sound_bundle(target_path)
            bundle_meta = meta.get("metadata", {})
            print(f"Sound Bundle: {target_path.name}")
            if bundle_meta.get("name"):
                print(f"Name:         {bundle_meta.get('name')}")
            if bundle_meta.get("description"):
                print(f"Description:  {bundle_meta.get('description')}")
            print(f"Assets:       {len(sounds)}")
            for idx, item in enumerate(meta.get("assets", [])):
                print(
                    f"  [{idx}] {item.get('filename')} "
                    f"({item.get('length', len(sounds[idx]))} bytes, sha256={item.get('sha256', '')[:12]}...)"
                )
            raw_sounds = sounds
        else:
            program = CompiledProgram.from_file(target_path)
            print(f"Package Sounds: {program.name}")
            print(f"Sound Area:     {program.sound_length} bytes (Checksum: 0x{program.sound_checksum:04X})")
            print(f"Assets:         {len(program.sounds)}")
            for entry in program.sounds:
                print(
                    f"  [{entry.index}] Offset: 0x{entry.start_offset:04X}..0x{entry.end_offset:04X} "
                    f"({entry.length} bytes)"
                )
            raw_sounds = program.extract_sounds()

        if args.extract:
            extract_dir = Path(args.extract)
            extract_dir.mkdir(parents=True, exist_ok=True)
            for idx, payload in enumerate(raw_sounds):
                fname = f"sound_{idx:02d}.bin"
                (extract_dir / fname).write_bytes(payload)
            print(f"Extracted {len(raw_sounds)} sound payload(s) into {extract_dir}")

        if slot is not None:
            from .box import KnexBox
            from .transport import HidApiTransport, ProgramUploader

            name = (bundle_meta.get("name") if is_bundle else program.name) or "Sound Bank"
            box = KnexBox(name[:25])
            box.set_sounds(raw_sounds)
            box.sound(0, action=1, volume=100)
            prog = box.compile()

            print(f"Flashing sound bank '{name}' ({len(raw_sounds)} assets, {prog.sound_length} bytes) to controller Slot {slot}...")
            transport = HidApiTransport.open_first()
            try:
                uploader = ProgramUploader(transport)
                res = uploader.upload_to_slot(slot, prog)
                if res.success:
                    print(f"Sound bank successfully flashed and verified in Slot {res.slot}!")
                else:
                    print(f"Sound bank flash failed: {res.message}", file=sys.stderr)
                    return 1
            finally:
                transport.close()

    except (OSError, UnicodeError, json.JSONDecodeError, ValueError) as error:
        print(f"Sound inspection failed: {error}", file=sys.stderr)
        return 2

    return 0


def _cmd_synth(args: argparse.Namespace) -> int:
    """Procedural 8-bit sound effect generator and synthesizer."""
    from .synth import (
        RETRO_PRESETS,
        get_preset,
        synthesize_wav,
        render_waveform_ascii,
        render_spectrogram_ascii,
        build_retro_sound_bank,
    )

    if args.list:
        print("=" * 76)
        print("  K'NEX FLOW // RETRO 8-BIT SOUND EFFECT PRESETS")
        print("=" * 76)
        for key in sorted(RETRO_PRESETS.keys()):
            p = RETRO_PRESETS[key]
            sweep = (
                f"{p.start_freq:.0f}Hz -> {p.end_freq:.0f}Hz"
                if p.end_freq and p.end_freq != p.start_freq
                else f"{p.start_freq:.0f}Hz"
            )
            print(f"  * {p.name:<12} [{p.waveform:<8}] {p.duration:.2f}s  {sweep:<18} {p.description}")
        print("=" * 76)
        return 0

    # Build full sound bank
    if args.bank:
        out_path = args.output or Path("retro_sfx.knexsound")
        print(f"Synthesizing 8-bit retro sound bank (6 presets)...")
        bank_path = build_retro_sound_bank(out_path)
        print(f"Exported .knexsound sound bank to: {bank_path} ({bank_path.stat().st_size} bytes)")

        if args.upload_slot is not None:
            from .box import KnexBox
            from .transport import HidApiTransport, ProgramUploader

            box = KnexBox("Retro 8-Bit SFX")
            box.load_sound_bundle(bank_path)
            box.sound(0, action=1, volume=100)
            prog = box.compile()
            print(f"Flashing retro sound bank to controller Slot {args.upload_slot}...")
            transport = HidApiTransport.open_first()
            try:
                uploader = ProgramUploader(transport)
                res = uploader.upload_to_slot(args.upload_slot, prog)
                if res.success:
                    print(f"Sound bank successfully flashed to Slot {res.slot}!")
                else:
                    print(f"Flash failed: {res.message}", file=sys.stderr)
                    return 1
            finally:
                transport.close()
        return 0

    preset_name = args.preset or "jump"
    preset = get_preset(preset_name)
    wav_bytes = synthesize_wav(preset, sample_rate=8000)

    print(f"Sound Preset: {preset.name.upper()} ({preset.description})")
    print(f"  Waveform:   {preset.waveform} | Duration: {preset.duration}s | Freq: {preset.start_freq:.0f}Hz -> {preset.end_freq or preset.start_freq:.0f}Hz")

    # Waveform visualization
    if args.wave or (not args.spectrogram and not args.output and not args.upload_slot):
        print(render_waveform_ascii(wav_bytes, width=54, height=7))

    # Spectrogram visualization
    if args.spectrogram:
        print(render_spectrogram_ascii(wav_bytes, width=46, height=5))

    # Output file export
    if args.output:
        out_file = Path(args.output)
        if out_file.suffix.lower() == ".knexsound":
            build_retro_sound_bank(out_file, presets=[preset], name=preset.name.capitalize())
            print(f"Exported .knexsound bundle to: {out_file}")
        else:
            out_file.write_bytes(wav_bytes)
            print(f"Exported WAV file to: {out_file} ({len(wav_bytes)} bytes)")

    # Flash single sound to slot
    if args.upload_slot is not None:
        from .box import KnexBox
        from .transport import HidApiTransport, ProgramUploader
        from .audio_compiler import compile_wav_payload

        box = KnexBox(f"SFX {preset.name.capitalize()}")
        payload = compile_wav_payload(wav_bytes)
        box.set_sounds([payload])
        box.sound(0, action=1, volume=100)
        prog = box.compile()
        print(f"Flashing preset '{preset.name}' to controller Slot {args.upload_slot}...")
        transport = HidApiTransport.open_first()
        try:
            uploader = ProgramUploader(transport)
            res = uploader.upload_to_slot(args.upload_slot, prog)
            if res.success:
                print(f"Preset '{preset.name}' successfully flashed to Slot {res.slot}!")
            else:
                print(f"Flash failed: {res.message}", file=sys.stderr)
                return 1
        finally:
            transport.close()

    # Local playback
    if args.play:
        if sys.platform == "win32":
            try:
                import winsound

                winsound.PlaySound(wav_bytes, winsound.SND_MEMORY)
            except Exception as e:
                print(f"Audio playback notice: {e}", file=sys.stderr)
        else:
            print("Audio playback is available natively on Windows via winsound.", file=sys.stderr)

    return 0


def _cmd_visualize(args: argparse.Namespace) -> int:
    """Render hardware state or timeline player for a package or telemetry log."""
    target_path = Path(args.file)
    if not target_path.exists():
        print(f"File not found: {target_path}", file=sys.stderr)
        return 2

    try:
        with open(target_path, "r", encoding="utf-8") as f:
            data = json.load(f)

        # Distinguish between compiled package and telemetry records
        if isinstance(data, list):
            # Telemetry records sequence -> create Timeline
            timeline = replay_telemetry_to_timeline(data, title=target_path.stem)
            fmt = args.format or "terminal"
            if fmt == "terminal":
                _safe_print(timeline.render_dashboard())
            elif fmt in ("html", "timeline"):
                html_content = timeline.render_html()
                if args.output:
                    Path(args.output).write_text(html_content, encoding="utf-8")
                    print(f"Timeline HTML player written to {args.output}")
                if args.show or not args.output:
                    with tempfile.NamedTemporaryFile("w", delete=False, suffix=".html", encoding="utf-8") as tf:
                        tf.write(html_content)
                        temp_url = tf.name
                    webbrowser.open(f"file://{Path(temp_url).resolve()}")
            else:
                print(f"Format '{fmt}' is not supported for telemetry sequences (use 'terminal' or 'html').", file=sys.stderr)
                return 2
            return 0

        # Compiled program manifest
        program = CompiledProgram.from_manifest(data)
        state = extract_hardware_state(program)
        fmt = args.format or "terminal"

        if fmt == "terminal":
            _safe_print(render_dashboard(state))
        elif fmt == "svg":
            svg_content = render_svg(state)
            if args.output:
                Path(args.output).write_text(svg_content, encoding="utf-8")
                print(f"Hardware SVG written to {args.output}")
            else:
                print(svg_content)
        elif fmt == "html":
            html_content = render_html(state)
            if args.output:
                Path(args.output).write_text(html_content, encoding="utf-8")
                print(f"Hardware HTML written to {args.output}")
            if args.show or not args.output:
                with tempfile.NamedTemporaryFile("w", delete=False, suffix=".html", encoding="utf-8") as tf:
                    tf.write(html_content)
                    temp_url = tf.name
                webbrowser.open(f"file://{Path(temp_url).resolve()}")
        else:
            print(f"Unknown format '{fmt}'. Choose from terminal, svg, html.", file=sys.stderr)
            return 2

    except (OSError, UnicodeError, json.JSONDecodeError, ValueError) as error:
        print(f"Visualization failed: {error}", file=sys.stderr)
        return 2

    return 0


def _cmd_diagnostics(args: argparse.Namespace) -> int:
    """Analyze recorded telemetry data and generate a diagnostic summary report."""
    target_path = Path(args.file)
    if not target_path.exists():
        print(f"File not found: {target_path}", file=sys.stderr)
        return 2

    try:
        content = target_path.read_text(encoding="utf-8")
        data = json.loads(content)
        if not isinstance(data, list):
            print("Telemetry input must be a JSON array of records or raw packets.", file=sys.stderr)
            return 2

        report_format = args.format or "terminal"
        report_output = generate_diagnostic_report(
            data,
            output_path=args.output,
            format=report_format,
            title=args.title or f"Diagnostic Report: {target_path.stem}",
        )
        if not args.output:
            _safe_print(report_output)
        else:
            print(f"Diagnostic report written to {args.output}")

    except (OSError, UnicodeError, json.JSONDecodeError, ValueError) as error:
        print(f"Diagnostic analysis failed: {error}", file=sys.stderr)
        return 2

    return 0


def _cmd_backup(args: argparse.Namespace) -> int:
    """Inspect or verify a library backup file."""
    try:
        with args.backup.open("r", encoding="utf-8") as backup_file:
            backup = json.load(backup_file)
        programs = parse_backup(backup)
    except (OSError, UnicodeError, json.JSONDecodeError, ValueError) as error:
        print(f"Invalid backup: {error}", file=sys.stderr)
        return 2

    print(f"Valid K'NEX Flow library backup (version {backup['version']})")
    print(f"Exported: {backup['exportedAt']}")
    print(f"Programs: {len(programs)}")
    if not args.verify_only:
        for program in programs:
            kind = (
                "text draft"
                if program.get("editorMode") == "text"
                and isinstance(program.get("sourceText"), str)
                else "Blockly XML"
            )
            print(f"- {program['name']} [{kind}] - updated {program['updatedAt']}")
    return 0


def _cmd_upload(args: argparse.Namespace) -> int:
    """Upload a compiled package to a stored controller slot."""
    if args.slot is None or not 0 <= args.slot <= 9:
        print("Upload requires --slot from 0 to 9.", file=sys.stderr)
        return 2
    try:
        with args.package.open("r", encoding="utf-8") as package_file:
            program = CompiledProgram.from_manifest(json.load(package_file))
        if not args.yes:
            answer = input(
                f'Upload "{program.name}" to controller slot {args.slot}? '
                "Any existing program in that slot will be replaced; "
                "the program will not start. [y/N] "
            )
            if answer.strip().lower() not in ("y", "yes"):
                print("Upload cancelled; controller slot was not changed.")
                return 1
        transport = HidApiTransport.open_first()
        try:
            result = ProgramUploader(transport).upload_to_slot(args.slot, program)
        finally:
            transport.close()
    except (
        OSError,
        UnicodeError,
        json.JSONDecodeError,
        ValueError,
        RuntimeError,
        TimeoutError,
    ) as error:
        print(f"Upload failed: {error}", file=sys.stderr)
        return 2
    print(
        f'Uploaded and verified "{result.program_name}" in slot {result.slot}. '
        "The program was not started."
    )
    return 0


def _cmd_run(args: argparse.Namespace) -> int:
    """Compile and remotely execute a script on the Control Box via Development Slot 255 (with audio)."""
    from .debugger import ControllerDebugger

    source_path = Path(args.source)
    if not source_path.exists():
        print(f"Error: Source file '{args.source}' not found.", file=sys.stderr)
        return 1

    try:
        content = source_path.read_text(encoding="utf-8")
        name = args.name or source_path.stem[:25]
        if content.strip().startswith("<xml") or "<block" in content:
            manifest = compile_workspace(content, name)
            program = CompiledProgram.from_manifest(manifest)
        else:
            program = compile_text(content, name=name)

        print(f"Staging '{program.name}' into volatile Development Slot 255 (audio: {program.sound_length} bytes)...")
        transport = HidApiTransport.open_first()
        try:
            uploader = ProgramUploader(transport)
            result = uploader.upload_dev(program)
            if not result.success:
                print(f"Upload failed: {result.message}", file=sys.stderr)
                return 2

            debugger = ControllerDebugger(transport)
            debugger.start(single_step=bool(args.single_step))
        finally:
            transport.close()
    except (
        OSError,
        UnicodeError,
        ValueError,
        RuntimeError,
        TimeoutError,
    ) as error:
        print(f"Run failed: {error}", file=sys.stderr)
        return 2

    sound_info = f" with {program.sound_length} bytes of ISD2130 audio" if program.sound_length > 0 else ""
    print(
        f"Remotely executing '{result.program_name}' on Control Box (Slot 255){sound_info}! "
        "Audio is playing through the onboard speaker without keypad interaction."
    )
    return 0


def _cmd_monitor(args: argparse.Namespace) -> int:
    """Monitor real-time sensor inputs and telemetry stream."""
    from .monitor import monitor_sensors
    try:
        monitor_sensors(
            duration=args.duration,
            poll_interval=args.interval,
            emit_json=args.json,
        )
        return 0
    except (OSError, RuntimeError) as error:
        print(f"Monitor connection error: {error}", file=sys.stderr)
        return 1


def _cmd_probe(args: argparse.Namespace) -> int:
    """Check status of connected K'NEX Control Box, battery, and attachments."""
    from .probe import probe_controller
    result = probe_controller(timeout_sec=args.timeout)

    factory_res = None
    eeprom_data = None
    if getattr(args, "factory", False) or getattr(args, "eeprom", None) is not None:
        if result.connected:
            from .production import ProductionDiagnostics
            from .transport import HidApiTransport
            try:
                t = HidApiTransport.open_first()
                try:
                    diag = ProductionDiagnostics(t)
                    if getattr(args, "factory", False):
                        factory_res = diag.run_full_diagnostics()
                    if getattr(args, "eeprom", None) is not None:
                        port = args.eeprom
                        eeprom_data = diag.read_sensor_eeprom(port, count=128)
                finally:
                    t.close()
            except Exception as err:
                if not args.json:
                    print(f"Warning: Factory diagnostics query failed: {err}", file=sys.stderr)

    if args.json:
        data = result.to_dict()
        if factory_res is not None:
            data["factory_diagnostics"] = factory_res.to_dict()
        if eeprom_data is not None:
            data["sensor_eeprom"] = {
                "port": args.eeprom,
                "hex": eeprom_data.hex(" "),
                "bytes": list(eeprom_data),
            }
        print(json.dumps(data, indent=2))
    else:
        _safe_print(result.format_terminal())
        if factory_res is not None:
            _safe_print("\n" + factory_res.format_terminal())
        if eeprom_data is not None:
            from .production import format_eeprom_hexdump
            _safe_print(f"\n--- Port {args.eeprom} Sensor EEPROM Hex Dump (128 bytes) ---")
            _safe_print(format_eeprom_hexdump(eeprom_data))

    return 0 if result.connected else 1


def _cmd_ping(args: argparse.Namespace) -> int:
    """Ping the K'NEX Control Box, flash visual indicators, play chime, and verify ready status."""
    from .probe import ping_controller
    result = ping_controller(
        timeout_sec=args.timeout,
        flash_led=not args.no_led,
        play_chime=not args.no_chime,
    )
    if args.json:
        print(json.dumps(result.to_dict(), indent=2))
    else:
        _safe_print(result.format_terminal())
    return 0 if result.connected else 1




def _cmd_drive(args: argparse.Namespace) -> int:
    """Launch interactive keyboard teleoperation session (W/A/S/D/Space) or replay trajectory."""
    from .drive import drive_interactive, replay_drive
    try:
        if args.replay:
            replay_drive(
                recording=args.replay,
                speed_factor=args.speed_factor,
                autobrake=not args.no_autobrake,
                autobrake_threshold_cm=args.autobrake_threshold,
            )
            return 0

        drive_interactive(
            default_speed=args.speed,
            max_duration_sec=args.timeout,
            autobrake=not args.no_autobrake,
            autobrake_threshold_cm=args.autobrake_threshold,
            record_path=args.record,
            upload_slot=args.upload_slot,
            program_name=args.program_name or "Recorded Drive",
        )
        return 0
    except (OSError, RuntimeError) as error:
        print(f"Drive error: {error}", file=sys.stderr)
        return 1


def _cmd_tui(args: argparse.Namespace) -> int:
    """Launch real-time live oscilloscope and telemetry TUI."""
    from .tui import run_tui
    try:
        run_tui(
            duration=args.duration,
            channel=args.channel,
            style=args.style,
        )
        return 0
    except (OSError, RuntimeError) as error:
        print(f"TUI connection error: {error}", file=sys.stderr)
        return 1

def _cmd_anim(args: argparse.Namespace) -> int:
    from .image import (
        convert_gif_to_frames,
        frame_to_ascii,
        generate_lion_mascot_animation,
        generate_lion_mascot_frame,
        generate_oiia_spinning_cat_animation,
        generate_radar_sweep_animation,
        generate_robot_eyes_animation,
    )
    from .box import KnexBox
    import json

    preset_name = args.preset
    if not preset_name and args.image and str(args.image).lower() in ("lion", "mascot", "oiia", "cat", "eyes", "radar"):
        preset_name = str(args.image).lower()

    if preset_name:
        p = preset_name.lower()
        if p in ("lion", "mascot", "lion_mascot", "pride"):
            frames = generate_lion_mascot_animation(steps=min(args.max_frames, 16))
            prog_name = "LionMascot"
        elif p in ("oiia", "cat"):
            frames = generate_oiia_spinning_cat_animation(steps=min(args.max_frames, 16))
            prog_name = "OiiaCat"
        elif p == "eyes":
            frames = generate_robot_eyes_animation()
            prog_name = "RobotEyes"
        elif p == "radar":
            frames = generate_radar_sweep_animation(steps=min(args.max_frames, 16))
            prog_name = "RadarScan"
        else:
            print(f"Error: Unknown preset '{preset_name}'", file=sys.stderr)
            return 1
        print(f"[ANIM] Generated {len(frames)} procedural frame(s) for preset '{preset_name}'")
    else:
        if not args.image:
            print("Error: either an image file path or --preset is required.", file=sys.stderr)
            return 1
        image_path = Path(args.image)
        if not image_path.exists():
            print(f"Error: image file not found: {image_path}", file=sys.stderr)
            return 1

        try:
            frames = convert_gif_to_frames(
                image_path,
                max_frames=args.max_frames,
                dither=not args.no_dither,
                invert=args.invert,
            )
        except Exception as e:
            print(f"Error converting image: {e}", file=sys.stderr)
            return 1
        prog_name = image_path.stem[:24]
        print(f"[ANIM] Loaded {len(frames)} frame(s) (128x64 monochrome) from {image_path.name}")

    if args.preview:
        for idx, frame in enumerate(frames):
            print(f"\n--- Frame {idx + 1}/{len(frames)} ---")
            print(frame_to_ascii(frame, scale_x=2, border=True))

    delay = 1.0 / max(0.1, args.fps)

    box = KnexBox(args.program_name or prog_name)
    box.set_images(frames)
    with box.loop_forever():
        box.play_animation(start_frame=0, end_frame=len(frames) - 1, frame_duration=delay)

    compiled = box.compile()

    if args.output:
        manifest = compiled.to_manifest()
        args.output.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
        print(f"[OK] Exported compiled package to {args.output}")

    if args.upload_slot is not None:
        from .probe import probe_controller
        print(f"[UPLOAD] Checking Control Box status...")
        status = probe_controller(timeout_sec=1.5)
        if not status.connected:
            print("[ERROR] Control Box not detected over USB HID. Verify USB cable and press a keypad key to wake.", file=sys.stderr)
            return 1
        res = box.upload(slot=args.upload_slot)
        if res.success:
            print(f"[SUCCESS] Uploaded {len(frames)}-frame animation to Slot {args.upload_slot}!")
        else:
            print(f"[ERROR] Upload failed: {res.message}", file=sys.stderr)
            return 1

    return 0


def _cmd_mascot(args: argparse.Namespace) -> int:
    """Preview or upload the official K'NEX Flow Lion feline mascot."""
    from .image import frame_to_ascii, generate_lion_mascot_animation, generate_lion_mascot_frame
    from .box import KnexBox

    print("┌─────────────────────────────────────────────────────────────┐")
    print("│  K'NEX FLOW OFFICIAL FELINE MASCOT: THE LION 🦁            │")
    print("│  Pride of STEM Robotics & Creative Engineering              │")
    print("└─────────────────────────────────────────────────────────────┘")

    if getattr(args, "roar", False):
        frame = generate_lion_mascot_frame(roaring=True)
        print("\n[MASCOT] Roaring Lion Mascot Frame:")
    else:
        frame = generate_lion_mascot_frame(roaring=False)
        print("\n[MASCOT] Proud Lion Mascot Frame:")

    print(frame_to_ascii(frame))

    if getattr(args, "animated", False) or getattr(args, "upload_slot", None) is not None:
        max_f = getattr(args, "max_frames", 16)
        frames = generate_lion_mascot_animation(steps=min(max_f, 16))
        print(f"[MASCOT] Generated {len(frames)}-frame lion animation cycle.")
    else:
        frames = [frame]

    slot = getattr(args, "upload_slot", None)
    if slot is not None:
        fps = getattr(args, "fps", 8.0)
        box = KnexBox("LionMascot")
        box.set_images(frames)

        # Reactive interrupt: pressing Bumper Button on Port 1 triggers an immediate mighty roar!
        with box.when_button_pressed(1):
            box.roar(sound=True)

        # Main animation sequence with synchronized roar audio
        with box.loop_forever():
            box.show_mascot(animated=True, frame_duration=1.0 / max(1.0, fps), sound=True)

        compiled = box.compile()
        print(f"[UPLOAD] Uploading Lion Mascot with Roar to Slot {slot} ({compiled.control_program_length} code bytes, {compiled.image_length} image bytes, {len(compiled.sounds)} sound assets)...")
        res = box.upload(slot=slot)
        if res.success:
            print(f"[SUCCESS] Uploaded Lion Mascot with Roar to Controller Slot {slot}!")
        else:
            print(f"[ERROR] Upload failed: {res.message}", file=sys.stderr)
            return 1

    return 0


def _cmd_studio(args: argparse.Namespace) -> int:
    """Launch local web studio and live telemetry dashboard."""
    from .studio import run_studio
    port = args.port_pos if getattr(args, "port_pos", None) is not None else args.port
    return run_studio(
        host=args.host,
        port=port,
        open_browser=not args.no_browser,
        doc_root=args.dir,
    )


def _cmd_app(args: argparse.Namespace) -> int:
    """Launch standalone desktop application window."""
    from .desktop import launch_desktop
    port = args.port_pos if getattr(args, "port_pos", None) is not None else args.port
    view = "simplified" if getattr(args, "student_mode", False) else getattr(args, "view", None)
    return launch_desktop(
        host=args.host,
        port=port,
        view=view,
        doc_root=args.dir,
    )


def _cmd_setup_linux(args: argparse.Namespace) -> int:
    """Print or install Linux udev rules for non-root K'NEX Control Box USB HID access."""
    rules_content = (
        "# K'NEX Flow Robotics Control Box USB HID Permissions\n"
        "# Vendor ID (VID): 0x2A3A, Product ID (PID): 0x03E8\n"
        'SUBSYSTEM=="usb", ATTRS{idVendor}=="2a3a", ATTRS{idProduct}=="03e8", MODE="0666", TAG+="uaccess"\n'
        'SUBSYSTEM=="hidraw", ATTRS{idVendor}=="2a3a", ATTRS{idProduct}=="03e8", MODE="0666", TAG+="uaccess"\n'
        'KERNEL=="hidraw*", ATTRS{busnum}!="", ATTRS{idVendor}=="2a3a", ATTRS{idProduct}=="03e8", MODE="0666", TAG+="uaccess"\n'
    )
    if getattr(args, "print", False):
        print(rules_content)
        return 0

    dest = Path("/etc/udev/rules.d/99-knexflow.rules")
    print("=" * 64)
    print("  K'NEX FLOW // LINUX USB HID UDEV PERMISSION PROVISIONER")
    print("=" * 64)
    print("Target file: /etc/udev/rules.d/99-knexflow.rules\n")

    if sys.platform == "win32":
        print("Notice: Current platform is Windows. Udev rules are for Linux / Raspberry Pi systems.")
        print("\nRules content for reference:")
        print(rules_content)
        return 0

    try:
        dest.write_text(rules_content, encoding="utf-8")
        print(f"[OK] Successfully wrote udev rules to {dest}")
        print("\nReloading udev rules...")
        import subprocess
        subprocess.run(["udevadm", "control", "--reload-rules"], check=False)
        subprocess.run(["udevadm", "trigger"], check=False)
        print("[OK] Udev rules active! Plug or replug the K'NEX Control Box.")
        return 0
    except PermissionError:
        print(f"Error: Permission denied writing to {dest}.", file=sys.stderr)
        print("Please run with sudo: sudo knexflow setup-linux-permissions", file=sys.stderr)
        print("\nOr install manually by saving these lines into /etc/udev/rules.d/99-knexflow.rules:")
        print(rules_content)
        return 1
    except Exception as err:
        print(f"Failed to install udev rules: {err}", file=sys.stderr)
        return 1


def _cmd_ros(args: argparse.Namespace) -> int:
    """Run the ROS 2 educational bridge or export RViz2 / Foxglove configs."""
    import time
    from .ros import (
        BridgeConfig,
        KnexRosBridge,
        export_foxglove_layout,
        export_rviz_config,
        is_ros2_available,
    )

    action_done = False
    if args.export_rviz:
        out = export_rviz_config(args.export_rviz)
        print(f"Exported RViz2 configuration -> {out}")
        action_done = True

    if args.export_foxglove:
        out = export_foxglove_layout(args.export_foxglove)
        print(f"Exported Foxglove layout -> {out}")
        action_done = True

    if (args.export_rviz or args.export_foxglove) and not args.run:
        return 0

    config = BridgeConfig(
        wheel_diameter_m=args.wheel_dia * 0.001,
        track_width_m=args.track_width * 0.001,
        publish_rate_hz=args.rate,
        autobrake_enabled=not args.no_autobrake,
        autobrake_threshold_m=args.autobrake_threshold * 0.01,
        simulated=args.sim,
    )

    transport = None
    if not args.sim:
        try:
            from .transport import HidApiTransport
            transport = HidApiTransport.open_first()
            print("Connected to K'NEX Control Box over USB HID.")
        except Exception:
            print("No physical controller detected. Falling back to simulated mode (--sim).")
            config.simulated = True

    if is_ros2_available() and not args.standalone:
        try:
            import rclpy
            from .ros.node import KnexRosNode
            rclpy.init()
            node = KnexRosNode(config=config, transport=transport)
            print("Started KnexRosNode (ROS 2 topics: /odom, /cmd_vel, /range, /battery_state, /diagnostics, /tf).")
            node.spin()
            return 0
        except Exception as e:
            print(f"ROS 2 node startup notice ({e}), running in pure Python standalone bridge mode.")

    bridge = KnexRosBridge(transport=transport, config=config)
    print(f"KnexFlow ROS Bridge active (Rate: {config.publish_rate_hz} Hz, Mode: {'Simulated' if config.simulated else 'Hardware'}).")
    if args.duration:
        print(f"Running for {args.duration}s...")
    else:
        print("Press Ctrl+C to stop.")

    start_time = time.time()
    period = 1.0 / max(1.0, config.publish_rate_hz)
    try:
        while True:
            now = time.time()
            if args.duration and (now - start_time) >= args.duration:
                break
            res = bridge.step(now=now)
            if args.json:
                print(res["odometry"].to_json())
            time.sleep(period)
    except KeyboardInterrupt:
        pass
    finally:
        if transport:
            transport.close()
    return 0


def _cmd_cad(args: argparse.Namespace) -> int:
    """Inspect or synthesize K'NEX Studio 3D CAD models (.json)."""
    from .cad import (
        KnexStudioModel,
        create_sentry_turret_model,
        create_standard_rover_model,
    )

    if args.cad_action == "template":
        if args.type == "turret":
            model = create_sentry_turret_model(name=args.name or "Sentry Turret")
        else:
            model = create_standard_rover_model(name=args.name or "Classroom Rover")
        out_path = Path(args.output) if args.output else Path(f"{args.type or 'rover'}_model.json")
        model.save(out_path)
        print(f"Generated K'NEX Studio CAD model -> {out_path} ({len(model.parts)} parts)")
        return 0

    if not args.file or not Path(args.file).exists():
        print(f"Error: model file not found: {args.file}", file=sys.stderr)
        return 2

    model = KnexStudioModel.from_file(args.file)
    geom = model.extract_drivetrain_geometry()
    bom = model.bill_of_materials()

    if args.cad_action == "to-ros":
        cfg = geom.to_ros_config()
        print(f"--wheel-dia {geom.wheel_diameter_mm} --track-width {geom.track_width_mm}")
        if args.json:
            print(json.dumps(cfg, indent=2))
        return 0

    # Default action: inspect
    print(f"=== K'NEX Studio Model: {model.name} ===")
    print(f"Part Count: {len(model.parts)} | Estimated Weight: {geom.total_weight_grams}g")
    print(f"\n--- Extracted Robot Kinematics ---")
    print(f"Wheel Diameter:  {geom.wheel_diameter_mm} mm ({geom.wheel_diameter_m:.4f} m)")
    print(f"Track Width:     {geom.track_width_mm} mm ({geom.track_width_m:.4f} m)")
    print(f"Motor Ports:     Left = Port {geom.left_motor_port}, Right = Port {geom.right_motor_port}")
    print(f"Sensors:         Distance = Port {geom.distance_sensor_port}, Bumper = Port {geom.button_sensor_port}")
    if geom.light_sensor_port:
        print(f"                 Light/Color = Port {geom.light_sensor_port}")

    print(f"\n--- Bill of Materials (BOM) ---")
    for part_name, count in bom.items():
        print(f"  {count:3d}x  {part_name}")

    return 0

def main(argv: list[str] | None = None) -> int:
    raw_argv = sys.argv[1:] if argv is None else list(argv)

    # Legacy syntax compatibility:
    # 1. Flag '--upload-package' passed at top-level
    if "--upload-package" in raw_argv:
        parser = argparse.ArgumentParser(
            prog="python -m knexflow_library",
            description="Manage K'NEX Flow backups and upload compiled packages.",
        )
        parser.add_argument("--upload-package", type=Path, required=True)
        parser.add_argument("--slot", type=int, required=True)
        parser.add_argument("--yes", action="store_true")
        args = parser.parse_args(raw_argv)
        upload_args = argparse.Namespace(package=args.upload_package, slot=args.slot, yes=args.yes)
        return _cmd_upload(upload_args)

    # 2. Legacy positional backup invocation (e.g. `python -m knexflow_library file.json [--verify-only]`)
    subcommands = {
        "app", "desktop", "setup-linux-permissions", "studio", "server", "web", "compile", "disasm", "profile", "lint", "sounds", "visualize", "diagnostics", "backup", "upload", "probe", "status", "ping", "monitor", "drive", "tui", "dashboard", "anim", "image", "gif", "synth", "sfx", "mascot", "lion", "ros", "cad",
    }
    first_arg = raw_argv[0] if raw_argv else None

    if first_arg is not None and first_arg not in subcommands and not first_arg.startswith("-"):
        parser = argparse.ArgumentParser(
            prog="python -m knexflow_library",
            description="Manage K'NEX Flow backups and upload compiled packages.",
        )
        parser.add_argument("backup", type=Path)
        parser.add_argument("--verify-only", action="store_true")
        args = parser.parse_args(raw_argv)
        return _cmd_backup(args)

    # Top-level subcommand parser
    parser = argparse.ArgumentParser(
        prog="python -m knexflow_library",
        description="K'NEX Flow toolkit: program library, package compiler, disassembler, and diagnostics.",
    )
    subparsers = parser.add_subparsers(dest="subcommand", help="Available subcommands")

    # compile
    p_compile = subparsers.add_parser("compile", help="Compile a text script or XML workspace to a .knexpackage manifest")
    p_compile.add_argument("source", type=Path, nargs="?", default=None, help="Path to text script (.knex, .txt) or Blockly XML (.xml)")
    p_compile.add_argument("--stdin", action="store_true", help="Read JSON compile request from stdin and output JSON manifest to stdout")
    p_compile.add_argument("-o", "--output", type=Path, help="Output .knexpackage path")
    p_compile.add_argument("-n", "--name", type=str, help="Program name")
    p_compile.add_argument("-d", "--disasm", action="store_true", help="Print disassembly after compiling")
    p_compile.add_argument("-u", "--upload", type=int, choices=range(0, 10), help="Upload compiled package directly to slot (0-9)")

    # disasm
    p_disasm = subparsers.add_parser("disasm", help="Disassemble compiled controller package bytecode")
    p_disasm.add_argument("package", type=Path, help="Path to .knexpackage or compiled JSON file")
    p_disasm.add_argument("-o", "--output", type=Path, help="Output file path (defaults to stdout)")

    # profile
    p_profile = subparsers.add_parser("profile", help="Analyze static PIC16F1527 RAM, thread, and flash resource utilization")
    p_profile.add_argument("input", type=Path, help="Path to .knex script, .xml workspace, or .knexpackage file")
    p_profile.add_argument("--json", action="store_true", help="Output resource profile as JSON")

    # lint
    p_lint = subparsers.add_parser("lint", help="Static semantic linter and auto-formatter for KinexBasic (.kbas / .knex)")
    p_lint.add_argument("script", type=Path, help="Path to KinexBasic script (.kbas, .knex, .txt)")
    p_lint.add_argument("--format", action="store_true", help="Print formatted script to stdout")
    p_lint.add_argument("--write", "-w", action="store_true", help="Format and overwrite script in-place")
    p_lint.add_argument("--json", action="store_true", help="Output diagnostics as JSON")

    # sounds
    p_sounds = subparsers.add_parser("sounds", help="Inspect, extract, or flash sound assets")
    p_sounds.add_argument("file", help="Path to .knexsound bundle or .knexpackage (or 'flash' action)")
    p_sounds.add_argument("extra_file", nargs="?", default=None, help="Bundle path when using 'flash' subcommand")
    p_sounds.add_argument("-x", "--extract", type=Path, help="Directory to extract raw sound payloads into")
    p_sounds.add_argument("--slot", type=int, choices=range(0, 10), help="Target controller slot")
    p_sounds.add_argument("--flash", "--upload-slot", dest="upload_slot", type=int, choices=range(0, 10), help="Synthesize program and flash sound bank to controller slot (0-9)")

    # synth
    p_synth = subparsers.add_parser("synth", aliases=["sfx"], help="Procedural 8-bit sound effect generator & synthesizer")
    p_synth.add_argument("-p", "--preset", default="jump", help="Sound preset to synthesize (jump, laser, coin, alarm, siren, robot_chirp, powerup, explosion)")
    p_synth.add_argument("-o", "--output", type=Path, help="Export WAV or .knexsound bundle to path")
    p_synth.add_argument("--bank", action="store_true", help="Synthesize all 8-bit presets and pack into a .knexsound sound bank")
    p_synth.add_argument("--wave", action="store_true", help="Render ASCII waveform plot")
    p_synth.add_argument("--spectrogram", action="store_true", help="Render ASCII frequency spectrogram")
    p_synth.add_argument("--play", action="store_true", help="Play audio preview through system speakers")
    p_synth.add_argument("--flash", "--upload-slot", dest="upload_slot", type=int, choices=range(0, 10), help="Flash synthesized sound or sound bank to controller slot (0-9)")
    p_synth.add_argument("--list", action="store_true", help="List all retro sound presets and descriptions")

    # visualize
    p_vis = subparsers.add_parser("visualize", help="Render hardware state SVG/HTML diagram or timeline player")
    p_vis.add_argument("file", type=Path, help="Path to compiled package JSON or telemetry JSON")
    p_vis.add_argument("-f", "--format", choices=["terminal", "svg", "html", "timeline"], default="terminal", help="Render format (default: terminal)")
    p_vis.add_argument("-o", "--output", type=Path, help="Output file path")
    p_vis.add_argument("-s", "--show", action="store_true", help="Open rendered HTML in default web browser")

    # diagnostics
    p_diag = subparsers.add_parser("diagnostics", help="Analyze recorded telemetry and generate anomaly report")
    p_diag.add_argument("file", type=Path, help="Path to telemetry JSON or recorded packets log")
    p_diag.add_argument("-f", "--format", choices=["terminal", "markdown", "html"], default="terminal", help="Report format (default: terminal)")
    p_diag.add_argument("-o", "--output", type=Path, help="Output file path")
    p_diag.add_argument("-t", "--title", type=str, help="Custom report title")

    # backup
    p_backup = subparsers.add_parser("backup", help="Inspect or verify a library backup file")
    p_backup.add_argument("backup", type=Path, help="Path to a library backup JSON file")
    p_backup.add_argument("--verify-only", action="store_true", help="Validate without listing programs")

    # status / probe
    p_probe = subparsers.add_parser("status", aliases=["probe"], help="Check Control Box connection, battery, and connected attachments")
    p_probe.add_argument("--timeout", type=float, default=1.5, help="Status listen timeout in seconds (default: 1.5)")
    p_probe.add_argument("--factory", action="store_true", help="Run factory self-test diagnostics ('XD'/'XE') and serial query ('XC')")
    p_probe.add_argument("--eeprom", type=int, nargs="?", const=2, default=None, metavar="PORT", help="Read 128-byte EEPROM from smart sensor on port (default: Port 2)")
    p_probe.add_argument("--json", action="store_true", help="Output findings as JSON")

    # ping
    p_ping = subparsers.add_parser("ping", help="Ping Control Box, flash visual indicators, play chime, and verify ready status")
    p_ping.add_argument("--timeout", type=float, default=1.5, help="Ping timeout in seconds (default: 1.5)")
    p_ping.add_argument("--no-led", action="store_true", help="Disable visual TriLED ping flash")
    p_ping.add_argument("--no-chime", action="store_true", help="Disable audio chime feedback")
    p_ping.add_argument("--json", action="store_true", help="Output findings as JSON")

    # monitor
    p_mon = subparsers.add_parser("monitor", help="Stream real-time sensor readings and telemetry from Control Box")
    p_mon.add_argument("--duration", type=float, default=10.0, help="Monitoring duration in seconds (0 for indefinite, default: 10)")
    p_mon.add_argument("--interval", type=float, default=0.05, help="Polling interval in seconds (default: 0.05)")
    p_mon.add_argument("--json", action="store_true", help="Output stream as JSON lines")

    # upload
    p_upload = subparsers.add_parser("upload", help="Upload a compiled package to a stored controller slot")
    p_upload.add_argument("package", type=Path, help="Path to compiled package JSON")
    p_upload.add_argument("--slot", type=int, required=True, help="Controller slot (0-9)")
    p_upload.add_argument("-y", "--yes", action="store_true", help="Skip confirmation prompt")

    # run / play
    p_run = subparsers.add_parser("run", aliases=["play"], help="Compile and remotely execute a script on the Control Box via Development Slot 255 (with audio)")
    p_run.add_argument("source", type=Path, help="Path to .knex / .knexbasic text script or Blockly .xml file")
    p_run.add_argument("-n", "--name", type=str, default=None, help="Optional program name")
    p_run.add_argument("-s", "--single-step", action="store_true", help="Start execution in paused single-step mode")

    
    # drive
    p_drive = subparsers.add_parser("drive", help="Interactive keyboard teleoperation over USB HID (W/A/S/D/Space) or replay")
    p_drive.add_argument("--speed", type=int, default=35, help="Default motor speed percentage 10-100 (default: 35)")
    p_drive.add_argument("--timeout", type=float, default=None, help="Optional session timeout in seconds")
    p_drive.add_argument("--no-autobrake", action="store_true", help="Disable active collision auto-braking")
    p_drive.add_argument("--autobrake-threshold", type=float, default=15.0, help="Obstacle stopping distance in cm (default: 15.0)")
    p_drive.add_argument("--record", type=Path, help="Record driving trajectory to specified JSON file")
    p_drive.add_argument("--replay", type=Path, help="Replay a previously recorded trajectory JSON file")
    p_drive.add_argument("--upload-slot", type=int, help="Synthesize autonomous KnexBox program and upload to controller slot")
    p_drive.add_argument("--speed-factor", type=float, default=1.0, help="Replay speed multiplier (default: 1.0)")
    p_drive.add_argument("--program-name", type=str, default="Recorded Drive", help="Program name for synthesized autonomous drive")

    # tui / dashboard
    p_tui = subparsers.add_parser("tui", aliases=["dashboard"], help="Real-time live oscilloscope and telemetry TUI")
    p_tui.add_argument("-c", "--channel", default="p2_dist", help="Initial oscilloscope channel (e.g. p2_dist, p1_btn, battery, motor_a)")
    p_tui.add_argument("--style", choices=["block", "line"], default="block", help="Waveform rendering style (default: block)")
    p_tui.add_argument("--duration", type=float, default=None, help="Optional run timeout in seconds (default: indefinite)")

    # anim / gif / image
    p_anim = subparsers.add_parser("anim", aliases=["image", "gif"], help="Convert GIF/image into 128x64 LCD frames, preview ASCII, or upload")
    p_anim.add_argument("image", nargs="?", default=None, type=Path, help="Path to animated GIF or image file (.gif, .png, .jpg, .bmp) or preset name ('lion', 'mascot', 'oiia', 'cat', 'eyes', 'radar')")
    p_anim.add_argument("--preset", choices=["lion", "mascot", "oiia", "cat", "eyes", "radar"], default=None, help="Generate procedural animation preset")
    p_anim.add_argument("--preview", action="store_true", help="Display ASCII terminal preview of each frame")
    p_anim.add_argument("--fps", type=float, default=8.0, help="Playback frame rate in frames per second (default: 8.0)")
    p_anim.add_argument("--max-frames", type=int, default=32, help="Maximum number of frames to convert (1..32, default: 32)")
    p_anim.add_argument("--invert", action="store_true", help="Invert pixel polarity")
    p_anim.add_argument("--no-dither", action="store_true", help="Disable Floyd-Steinberg dithering")
    p_anim.add_argument("--upload-slot", type=int, choices=range(0, 10), help="Synthesize autonomous animation program and upload to slot (0..9)")
    p_anim.add_argument("-o", "--output", type=Path, help="Export compiled .knexpackage JSON file")
    p_anim.add_argument("--program-name", type=str, help="Custom program name (default: image filename)")

    # mascot / lion
    p_mascot = subparsers.add_parser("mascot", aliases=["lion"], help="Display, preview, or upload official K'NEX Flow Lion mascot")
    p_mascot.add_argument("--roar", action="store_true", help="Display roaring lion with canine fangs")
    p_mascot.add_argument("--animated", action="store_true", help="Sequence animated 16-frame lion pride cycle")
    p_mascot.add_argument("--upload-slot", type=int, choices=range(0, 10), default=None, help="Upload mascot program directly to controller slot (0..9)")
    p_mascot.add_argument("--fps", type=float, default=8.0, help="Playback speed in frames per second (default: 8.0)")
    p_mascot.add_argument("--max-frames", type=int, default=16, help="Maximum frames in animation (default: 16)")

    # ros / bridge
    p_ros = subparsers.add_parser("ros", help="ROS 2 / micro-ROS educational bridge and RViz2 exporter")
    p_ros.add_argument("--sim", action="store_true", help="Run simulated robot mode (no physical hardware required)")
    p_ros.add_argument("--rate", type=float, default=20.0, help="Bridge update rate in Hz (default: 20.0)")
    p_ros.add_argument("--wheel-dia", type=float, default=54.0, help="Wheel diameter in mm (default: 54.0)")
    p_ros.add_argument("--track-width", type=float, default=135.0, help="Track width in mm (default: 135.0)")
    p_ros.add_argument("--no-autobrake", action="store_true", help="Disable active collision auto-braking")
    p_ros.add_argument("--autobrake-threshold", type=float, default=15.0, help="Obstacle stopping distance in cm (default: 15.0)")
    p_ros.add_argument("--export-rviz", type=Path, help="Export default RViz2 configuration YAML file")
    p_ros.add_argument("--export-foxglove", type=Path, help="Export default Foxglove Studio layout JSON file")
    p_ros.add_argument("--run", action="store_true", help="Keep running bridge even after exporting config files")
    p_ros.add_argument("--duration", type=float, default=None, help="Run bridge for N seconds before stopping")
    p_ros.add_argument("--json", action="store_true", help="Stream odometry outputs as JSON lines")
    p_ros.add_argument("--standalone", action="store_true", help="Force pure Python standalone bridge even if rclpy is installed")

    # cad / knex-studio
    p_cad = subparsers.add_parser("cad", help="Inspect or synthesize K'NEX Studio 3D CAD models (.json)")
    p_cad.add_argument("cad_action", choices=["inspect", "template", "to-ros"], nargs="?", default="inspect", help="Action: inspect BOM/geometry, generate template, or output ROS args (default: inspect)")
    p_cad.add_argument("file", nargs="?", default=None, type=Path, help="Path to K'NEX Studio model JSON file")
    p_cad.add_argument("--type", choices=["rover", "turret"], default="rover", help="Robot template type (default: rover)")
    p_cad.add_argument("-n", "--name", type=str, help="Model name")
    p_cad.add_argument("-o", "--output", type=Path, help="Output JSON path for template generation")
    p_cad.add_argument("--json", action="store_true", help="Output findings or ROS config as JSON")

    # studio / server / web
    p_studio = subparsers.add_parser("studio", aliases=["server", "web"], help="Launch local web studio & live telemetry dashboard")
    p_studio.add_argument("port_pos", nargs="?", type=int, help="Optional port number (e.g. 8080)")
    p_studio.add_argument("-p", "--port", type=int, default=8080, help="Port to listen on (default: 8080)")
    p_studio.add_argument("-H", "--host", type=str, default="localhost", help="Host interface to bind (default: localhost)")
    p_studio.add_argument("--no-browser", action="store_true", help="Do not automatically launch web browser")
    p_studio.add_argument("--dir", type=Path, help="Override web asset document root")

    # app / desktop
    p_app = subparsers.add_parser("app", aliases=["desktop"], help="Launch standalone desktop application window")
    p_app.add_argument("port_pos", nargs="?", type=int, help="Optional port number (e.g. 8080)")
    p_app.add_argument("-p", "--port", type=int, default=8080, help="Port to listen on (default: 8080)")
    p_app.add_argument("-H", "--host", type=str, default="localhost", help="Host interface to bind (default: localhost)")
    p_app.add_argument(
        "-v", "--view",
        type=str,
        choices=["simplified", "programming", "debugging", "advanced"],
        help="Initial workspace perspective (simplified, programming, debugging, advanced)",
    )
    p_app.add_argument(
        "--student", "--simplified",
        dest="student_mode",
        action="store_true",
        help="Shortcut to launch in simplified distraction-free student programming perspective",
    )
    p_app.add_argument("--dir", type=Path, help="Override web asset document root")

    # setup-linux-permissions
    p_udev = subparsers.add_parser(
        "setup-linux-permissions",
        help="Install or display Linux udev rules for non-root USB HID access",
    )
    p_udev.add_argument("--print", action="store_true", help="Print rules to stdout instead of installing")

    if not raw_argv:
        parser.print_help()
        return 0

    args = parser.parse_args(raw_argv)
    if args.subcommand in ("app", "desktop"):
        return _cmd_app(args)
    if args.subcommand == "setup-linux-permissions":
        return _cmd_setup_linux(args)
    if args.subcommand in ("studio", "server", "web"):
        return _cmd_studio(args)
    if args.subcommand == "compile":
        return _cmd_compile(args)
    if args.subcommand == "disasm":
        return _cmd_disasm(args)
    if args.subcommand == "profile":
        return _cmd_profile(args)
    if args.subcommand == "lint":
        return _cmd_lint(args)
    if args.subcommand == "sounds":
        return _cmd_sounds(args)
    if args.subcommand == "visualize":
        return _cmd_visualize(args)
    if args.subcommand == "diagnostics":
        return _cmd_diagnostics(args)
    if args.subcommand == "backup":
        return _cmd_backup(args)
    if args.subcommand == "upload":
        return _cmd_upload(args)
    if args.subcommand in ("run", "play"):
        return _cmd_run(args)
    if args.subcommand in ("status", "probe"):
        return _cmd_probe(args)
    if args.subcommand == "ping":
        return _cmd_ping(args)
    if args.subcommand == "monitor":
        return _cmd_monitor(args)
    if args.subcommand == "drive":
        return _cmd_drive(args)
    if args.subcommand in ("tui", "dashboard"):
        return _cmd_tui(args)
    if args.subcommand in ("anim", "image", "gif"):
        return _cmd_anim(args)
    if args.subcommand in ("synth", "sfx"):
        return _cmd_synth(args)
    if args.subcommand in ("mascot", "lion"):
        return _cmd_mascot(args)
    if args.subcommand == "ros":
        return _cmd_ros(args)
    if args.subcommand == "cad":
        return _cmd_cad(args)


    parser.print_help()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
