"""CLI subcommand handlers for K'NEX Flow."""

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


def _open_cli_transport(args: argparse.Namespace) -> Any:
    """Open direct USB HID or ESP32 Serial/TCP/BLE transport from CLI args."""
    port = getattr(args, "port", None)
    host = getattr(args, "host", None)
    ble = getattr(args, "ble", None)
    tcp_port = int(getattr(args, "tcp_port", 3333) or 3333)
    if port:
        from .esp32 import Esp32SerialTransport
        return Esp32SerialTransport(port)
    if host:
        from .esp32 import Esp32TcpTransport
        return Esp32TcpTransport(host, port=tcp_port)
    if ble:
        from .esp32 import Esp32BleTransport
        return Esp32BleTransport(ble)
    return HidApiTransport.open_first()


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
        transport = _open_cli_transport(args)
        audio_offload = not bool(getattr(args, "no_audio_offload", False))
        try:
            try:
                result = ProgramUploader(transport).upload_to_slot(
                    args.slot, program, audio_offload=audio_offload
                )
            except TypeError:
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
        transport = _open_cli_transport(args)
        audio_offload = not bool(getattr(args, "no_audio_offload", False))
        try:
            uploader = ProgramUploader(transport)
            try:
                result = uploader.upload_dev(program, audio_offload=audio_offload)
            except TypeError:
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

