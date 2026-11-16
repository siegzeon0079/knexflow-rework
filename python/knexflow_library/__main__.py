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



from .cli_commands import (
    _safe_print,
    _cmd_compile,
    _cmd_disasm,
    _cmd_lint,
    _cmd_profile,
    _cmd_sounds,
    _cmd_synth,
    _cmd_visualize,
    _cmd_diagnostics,
    _cmd_backup,
    _cmd_upload,
    _cmd_run,
    _cmd_monitor,
    _cmd_probe,
    _cmd_ping,
    _cmd_drive,
    _cmd_tui,
    _cmd_anim,
    _cmd_mascot,
    _cmd_studio,
    _cmd_app,
    _cmd_setup_linux,
    _cmd_ros,
    _cmd_cad,
)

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
        "app", "desktop", "setup-linux-permissions", "studio", "server", "web", "compile", "disasm", "profile", "lint", "sounds", "visualize", "diagnostics", "backup", "upload", "probe", "status", "ping", "monitor", "drive", "tui", "dashboard", "anim", "image", "gif", "synth", "sfx", "mascot", "lion", "ros", "cad", "esp32",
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
    p_upload.add_argument("--port", type=str, default=None, help="ESP32-S3 Serial port (e.g. COM3)")
    p_upload.add_argument("--host", type=str, default=None, help="ESP32-S3 Wi-Fi TCP host (e.g. 192.168.4.1)")
    p_upload.add_argument("--tcp-port", type=int, default=3333, help="ESP32-S3 Wi-Fi TCP port (default: 3333)")
    p_upload.add_argument("--ble", type=str, default=None, help="ESP32-S3 BLE GATT device name or address")
    p_upload.add_argument("--no-audio-offload", action="store_true", help="Disable ESP32 AUDIO_STAGE offload")

    # run / play
    p_run = subparsers.add_parser("run", aliases=["play"], help="Compile and remotely execute a script on the Control Box via Development Slot 255 (with audio)")
    p_run.add_argument("source", type=Path, help="Path to .knex / .knexbasic text script or Blockly .xml file")
    p_run.add_argument("-n", "--name", type=str, default=None, help="Optional program name")
    p_run.add_argument("-s", "--single-step", action="store_true", help="Start execution in paused single-step mode")
    p_run.add_argument("--port", type=str, default=None, help="ESP32-S3 Serial port (e.g. COM3)")
    p_run.add_argument("--host", type=str, default=None, help="ESP32-S3 Wi-Fi TCP host (e.g. 192.168.4.1)")
    p_run.add_argument("--tcp-port", type=int, default=3333, help="ESP32-S3 Wi-Fi TCP port (default: 3333)")
    p_run.add_argument("--ble", type=str, default=None, help="ESP32-S3 BLE GATT device name or address")
    p_run.add_argument("--no-audio-offload", action="store_true", help="Disable ESP32 AUDIO_STAGE offload")

    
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

    # esp32
    p_esp32 = subparsers.add_parser(
        "esp32",
        help="Discover, inspect, or probe an ESP32-S3 USB-Host bridge",
    )
    p_esp32.add_argument("--scan", action="store_true", help="List detected ESP32-S3 COM ports")
    p_esp32.add_argument("--ble-scan", action="store_true", help="Scan for ESP32-S3 BLE GATT bridges")
    p_esp32.add_argument("--port", help="Serial COM port (e.g. COM3)")
    p_esp32.add_argument("--host", help="ESP32 Wi-Fi bridge IP/hostname")
    p_esp32.add_argument("--ble", help="ESP32 BLE device address or name (e.g. KNEXFlow-Bridge)")
    p_esp32.add_argument("--tcp-port", type=int, default=3333, help="TCP port (default: 3333)")
    p_esp32.add_argument("--probe", action="store_true", help="Probe K'NEX Control Box through the ESP32 bridge")
    p_esp32.add_argument("--build-fw", action="store_true", help="Compile ESP32-S3-N16R8 firmware via PlatformIO")
    p_esp32.add_argument("--flash-fw", action="store_true", help="Compile and upload ESP32-S3-N16R8 firmware via PlatformIO (requires --port)")
    p_esp32.add_argument("--build-fs", action="store_true", help="Package Web Studio assets into ESP32 LittleFS partition")
    p_esp32.add_argument("--flash-fs", action="store_true", help="Flash packaged LittleFS partition to ESP32-S3 (requires --port)")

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
    if args.subcommand == "esp32":
        from .esp32 import (
            Esp32BleTransport,
            Esp32SerialTransport,
            Esp32TcpTransport,
            build_firmware_platformio,
            build_littlefs_partition,
            discover_esp32_ble_devices,
            discover_esp32_ports,
        )
        from .probe import probe_controller

        if args.build_fw or args.flash_fw:
            result = build_firmware_platformio(
                upload=bool(args.flash_fw),
                port=args.port,
            )
            _safe_print(json.dumps(result, indent=2))
            if not (args.build_fs or args.flash_fs):
                return 0

        if args.build_fs or args.flash_fs:
            result = build_littlefs_partition(
                flash=bool(args.flash_fs),
                port=args.port,
            )
            _safe_print(json.dumps(result, indent=2))
            return 0

        if args.ble_scan:
            devices = discover_esp32_ble_devices()
            _safe_print(json.dumps([d.to_dict() for d in devices], indent=2))
            return 0

        if args.scan or (not args.port and not args.host and not args.ble):
            ports = discover_esp32_ports()
            _safe_print(json.dumps([p.to_dict() for p in ports], indent=2))
            if not args.port and not args.host and not args.ble:
                return 0
        if args.ble:
            transport = Esp32BleTransport(args.ble)
        elif args.host:
            transport = Esp32TcpTransport(args.host, port=args.tcp_port)
        else:
            transport = Esp32SerialTransport(args.port)
        try:
            status = transport.get_status()
            _safe_print(json.dumps({"bridge": status}, indent=2))
            if args.probe:
                res = probe_controller(transport=transport, timeout_sec=1.5)
                _safe_print(json.dumps({"controller": res.to_dict()}, indent=2))
            return 0
        finally:
            transport.close()


    parser.print_help()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
