"""Read and edit portable K'NEX Flow program-library backups."""

from __future__ import annotations

__version__ = "0.3.5"

import json
import os
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .packages import (CompiledProgram, SoundDirectoryEntry, build_sound_area, parse_sound_area, export_sound_bundle, import_sound_bundle)
from .project import KnexProject, ProjectMetadata, ProjectProgram, ProjectAssets, ProjectArena
from .transport import DemuxedTransport, HidApiTransport, ProgramUploader, UploadResult
from .esp32 import (
    Esp32BleDeviceInfo,
    Esp32BleTransport,
    Esp32PortInfo,
    Esp32SerialTransport,
    Esp32TcpTransport,
    build_firmware_platformio,
    build_littlefs_partition,
    can_offload_audio_descriptors,
    discover_esp32_ble_devices,
    discover_esp32_ports,
    format_audio_offload_spec,
)
from .devices import (
    Brain,
    Bumper,
    DistanceSensor,
    Drivetrain,
    Motor,
    OpticalSensor,
    TouchLED,
)
from .debugger import ControllerDebugger, DebuggerError
from .compiler import compile_wait_workspace, compile_workspace, profile_program_resources
from .ir import Opcode, Instruction, Label, ProgramIR
from .codegen import assemble_ir, build_control_program, AssemblyError

from .box import ASCII_ANIMATIONS, KnexBox
from .parser import compile_text, parse_text
from .formatter import format_kinexbasic, highlight_kinexbasic, lint_kinexbasic, LintDiagnostic
from .studio import find_document_root, run_studio, start_studio_server
from .desktop import launch_desktop, is_pywebview_available
from .image import (
    FRAME_BYTES,
    FRAME_HEIGHT,
    FRAME_WIDTH,
    MAX_FRAMES,
    build_image_area,
    convert_gif_to_frames,
    decode_bitmap_frame,
    draw_circle,
    draw_line,
    draw_rectangle,
    encode_bitmap_frame,
    frame_to_ascii,
    generate_dashboard_frames,
    generate_lion_mascot_animation,
    generate_lion_mascot_frame,
    generate_oiia_spinning_cat_animation,
    generate_radar_sweep_animation,
    generate_reaction_timer_frames,
    generate_robot_eyes_animation,
)
from .audio_compiler import (
    compile_tone_payload,
    compile_tones_to_sound_area,
    compile_wav_payload,
    is_audio_compiler_available,
    is_vendor_compiler_available,
)
from .isd2130 import (
    decode_isd2130_to_wav,
    encode_wav_to_isd2130,
    isd2130_decode,
    isd2130_encode,
)
from .audio import (
    BEAT_FRACTIONS,
    NOTE_FREQUENCIES,
    RTTTL_PRESETS,
    generate_melody_wav,
    generate_tone_pcm,
    generate_tone_wav,
    parse_duration,
    parse_melody_string,
    parse_note_frequency,
    parse_rtttl,
)
from .probe import (
    ControllerProbeResult,
    PingResult,
    ping_controller,
    probe_controller,
)
from .production import (
    DistanceCalibrationPoint,
    ProductionDiagnostics,
    ProductionDiagnosticsResult,
    ProductionError,
    format_eeprom_hexdump,
)
from .synth import (
    RETRO_PRESETS,
    SynthParams,
    build_retro_sound_bank,
    get_preset,
    render_spectrogram_ascii,
    render_waveform_ascii,
    synthesize_pcm,
    synthesize_wav,
)
from .monitor import (
    calibrate_sensor,
    monitor_sensors,
)
from .drive import (
    DriveRecording,
    DriveStep,
    TeleopDriver,
    drive_interactive,
    replay_drive,
)
from .disassembler import (
    DisassembledInstruction,
    disassemble_bytecode,
    disassemble_program,
)
from .visual import (
    DiagnosticReport,
    HardwareState,
    LcdState,
    MotorState,
    OutputState,
    SensorState,
    TelemetryDecoder,
    TelemetryState,
    Timeline,
    TimelineStep,
    analyze_telemetry,
    extract_hardware_state,
    generate_diagnostic_report,
    render_dashboard,
    render_html,
    render_svg,
    replay_telemetry_to_timeline,
    show_hardware,
    simulate_timeline,
)
from .tui import (
    OscilloscopeChannel,
    TelemetryTui,
    render_block_graph,
    render_line_graph,
    run_tui,
)
from .ld_model import (
    BlockType,
    Coil,
    CoilType,
    Contact,
    ContactType,
    ElementType,
    FunctionBlock,
    LadderDiagram,
    ParallelBranch,
    Rung,
    create_3wire_motor_starter,
    create_timer_delayed_start,
    create_conveyor_counter,
    create_sorting_cell_interlock,
    create_two_hand_safety,
    evaluate_scan_cycle,
    read_tag_value,
    write_tag_value,
)
from .ld_transpiler import (
    compile_ld_to_bytecode,
    kinexbasic_to_ld,
    ld_to_kinexbasic,
    tag_to_edge_var,
    tag_to_hardware_token,
    tag_to_motor_port,
)

FORMAT = "knexflow-program-library"
VERSION = 1
MAX_PROGRAM_NAME_LENGTH = 60


def validate_programs(programs: Any) -> list[dict[str, Any]]:
    """Validate backup program records without changing them."""
    if not isinstance(programs, list):
        raise ValueError("Backup programs must be an array.")

    names: set[str] = set()
    for program in programs:
        if (
            not isinstance(program, dict)
            or not isinstance(program.get("name"), str)
            or not program["name"].strip()
            or not isinstance(program.get("updatedAt"), str)
            or (
                "sourceText" in program
                and not isinstance(program["sourceText"], str)
            )
            or (
                "editorMode" in program
                and program["editorMode"] not in ("blocks", "text")
            )
        ):
            raise ValueError("Backup contains an invalid saved program.")

        text_draft = (
            program.get("editorMode") == "text"
            and isinstance(program.get("sourceText"), str)
        )
        if not isinstance(program.get("xml"), str) or (
            not program["xml"] and not text_draft
        ):
            raise ValueError(
                f'Saved program "{program["name"]}" has no restorable '
                "Blockly XML or text draft."
            )
        if program["name"] in names:
            raise ValueError(
                f'Backup contains more than one program named "{program["name"]}".'
            )
        names.add(program["name"])
    return programs


def create_backup(
    programs: Any, exported_at: str | None = None
) -> dict[str, Any]:
    """Create a version-1 backup compatible with the browser library."""
    if exported_at is None:
        exported_at = (
            datetime.now(timezone.utc)
            .isoformat(timespec="milliseconds")
            .replace("+00:00", "Z")
        )
    if not isinstance(exported_at, str):
        raise ValueError("Backup export time must be a string.")
    return {
        "format": FORMAT,
        "version": VERSION,
        "exportedAt": exported_at,
        "programs": validate_programs(programs),
    }


def create_text_program(
    name: str, source_text: str, updated_at: str | None = None
) -> dict[str, Any]:
    """Create an editable text-program record for the shared library format.

    The source is preserved as-is; this helper does not parse or compile it.
    """
    if not isinstance(name, str) or not name.strip():
        raise ValueError("Program name must not be empty.")
    normalized_name = name.strip()
    if len(normalized_name) > MAX_PROGRAM_NAME_LENGTH:
        raise ValueError(
            f"Program names must be at most {MAX_PROGRAM_NAME_LENGTH} characters."
        )
    if not isinstance(source_text, str):
        raise ValueError("Program source text must be a string.")

    timestamp = updated_at or (
        datetime.now(timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )
    if not isinstance(timestamp, str):
        raise ValueError("Program update time must be a string.")
    return {
        "name": normalized_name,
        "xml": "",
        "sourceText": source_text,
        "editorMode": "text",
        "updatedAt": timestamp,
    }


def create_blocks_program(
    name: str, xml: str, updated_at: str | None = None
) -> dict[str, Any]:
    """Create an editable Blockly program record for the shared library format."""
    if not isinstance(name, str) or not name.strip():
        raise ValueError("Program name must not be empty.")
    normalized_name = name.strip()
    if len(normalized_name) > MAX_PROGRAM_NAME_LENGTH:
        raise ValueError(
            f"Program names must be at most {MAX_PROGRAM_NAME_LENGTH} characters."
        )
    if not isinstance(xml, str) or not xml.strip():
        raise ValueError("Blockly XML must not be empty.")
    timestamp = updated_at or (
        datetime.now(timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )
    if not isinstance(timestamp, str):
        raise ValueError("Program update time must be a string.")
    return {
        "name": normalized_name,
        "xml": xml,
        "updatedAt": timestamp,
    }


def update_program(
    programs: list[dict[str, Any]],
    name: str,
    *,
    new_name: str | None = None,
    xml: str | None = None,
    source_text: str | None = None,
    editor_mode: str | None = None,
    updated_at: str | None = None,
) -> list[dict[str, Any]]:
    """Return an edited library, preserving the input and unrelated records."""
    validate_programs(programs)
    if not isinstance(name, str):
        raise ValueError("A program name is required.")
    index = next(
        (i for i, program in enumerate(programs) if program["name"] == name), None
    )
    if index is None:
        raise ValueError(f'Saved program "{name}" was not found.')
    updated = dict(programs[index])
    if new_name is not None:
        if not isinstance(new_name, str) or not new_name.strip():
            raise ValueError("Program name must not be empty.")
        normalized_name = new_name.strip()
        if len(normalized_name) > MAX_PROGRAM_NAME_LENGTH:
            raise ValueError(
                f"Program names must be at most {MAX_PROGRAM_NAME_LENGTH} characters."
            )
        if any(
            i != index and program["name"] == normalized_name
            for i, program in enumerate(programs)
        ):
            raise ValueError(f'Saved program "{normalized_name}" already exists.')
        updated["name"] = normalized_name
    if xml is not None:
        if not isinstance(xml, str):
            raise ValueError("Blockly XML must be a string.")
        updated["xml"] = xml
    if source_text is not None:
        if not isinstance(source_text, str):
            raise ValueError("Program source text must be a string.")
        updated["sourceText"] = source_text
    if editor_mode is not None:
        if editor_mode not in ("blocks", "text"):
            raise ValueError('Editor mode must be "blocks" or "text".')
        updated["editorMode"] = editor_mode
    timestamp = updated_at or (
        datetime.now(timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )
    if not isinstance(timestamp, str):
        raise ValueError("Program update time must be a string.")
    updated["updatedAt"] = timestamp
    result = list(programs)
    result[index] = updated
    validate_programs(result)
    return result


def parse_backup(value: Any) -> list[dict[str, Any]]:
    """Validate a parsed backup and return its saved program records."""
    if (
        not isinstance(value, dict)
        or value.get("format") != FORMAT
        or type(value.get("version")) is not int
        or value["version"] != VERSION
        or not isinstance(value.get("exportedAt"), str)
    ):
        raise ValueError("This is not a supported K'NEX Flow library backup.")
    return validate_programs(value.get("programs"))


def create_duplicate_name(name: str, existing_names: list[str]) -> str:
    """Create an unused duplicate name, respecting the browser's 60-char limit."""
    if (
        not isinstance(name, str)
        or not name.strip()
        or not isinstance(existing_names, list)
        or any(not isinstance(item, str) for item in existing_names)
    ):
        raise ValueError("A program name and list of existing names are required.")

    base_name = name.strip()
    existing = set(existing_names)
    copy_number = 1
    while True:
        suffix = " copy" if copy_number == 1 else f" copy {copy_number}"
        candidate = f"{base_name[: MAX_PROGRAM_NAME_LENGTH - len(suffix)].rstrip()}{suffix}"
        if candidate not in existing:
            return candidate
        copy_number += 1


def duplicate_program(
    programs: list[dict[str, Any]], name: str, updated_at: str | None = None
) -> list[dict[str, Any]]:
    """Return a copied library containing a duplicate of the named program."""
    validate_programs(programs)
    original = next((program for program in programs if program["name"] == name), None)
    if original is None:
        raise ValueError(f'Saved program "{name}" was not found.')
    timestamp = updated_at or (
        datetime.now(timezone.utc)
        .isoformat(timespec="milliseconds")
        .replace("+00:00", "Z")
    )
    if not isinstance(timestamp, str):
        raise ValueError("Program update time must be a string.")

    duplicate = dict(original)
    duplicate["name"] = create_duplicate_name(
        original["name"], [program["name"] for program in programs]
    )
    duplicate["updatedAt"] = timestamp
    return [*programs, duplicate]


def load_backup(path: str | os.PathLike[str]) -> list[dict[str, Any]]:
    """Load and validate a version-1 browser-compatible backup file."""
    with Path(path).open("r", encoding="utf-8") as backup_file:
        return parse_backup(json.load(backup_file))


def save_backup(
    path: str | os.PathLike[str],
    programs: Any,
    exported_at: str | None = None,
) -> dict[str, Any]:
    """Write a validated backup atomically and return the serialized envelope."""
    backup = create_backup(programs, exported_at)
    destination = Path(path)
    destination.parent.mkdir(parents=True, exist_ok=True)
    temporary_path: str | None = None
    try:
        with tempfile.NamedTemporaryFile(
            "w",
            encoding="utf-8",
            newline="\n",
            dir=destination.parent,
            prefix=f".{destination.name}.",
            suffix=".tmp",
            delete=False,
        ) as backup_file:
            temporary_path = backup_file.name
            json.dump(backup, backup_file, ensure_ascii=False, indent=2)
            backup_file.write("\n")
        os.replace(temporary_path, destination)
    finally:
        if temporary_path is not None and os.path.exists(temporary_path):
            os.unlink(temporary_path)
    return backup


def upload_program(
    slot: int, program: CompiledProgram | dict[str, Any]
) -> UploadResult:
    """Connect to the first available K'NEX Control Box, upload to a slot, and close."""
    if isinstance(program, dict):
        program = CompiledProgram.from_manifest(program)
    transport = HidApiTransport.open_first()
    try:
        uploader = ProgramUploader(transport)
        return uploader.upload_to_slot(slot, program)
    finally:
        transport.close()


__all__ = [

    "KnexBox",
    "parse_text",
    "compile_text",

    "is_audio_compiler_available",

    "compile_tone_payload",

    "compile_tones_to_sound_area",

    "compile_wav_payload",

    "HardwareState",

    "MotorState",

    "SensorState",

    "OutputState",

    "LcdState",

    "extract_hardware_state",

    "render_dashboard",

    "render_html",

    "render_svg",

    "show_hardware",

    "DiagnosticReport",

    "analyze_telemetry",

    "generate_diagnostic_report",
    "TelemetryDecoder",
    "TelemetryState",
    "replay_telemetry_to_timeline",
    "Timeline",
    "TimelineStep",
    "simulate_timeline",
    "OscilloscopeChannel",
    "TelemetryTui",
    "render_block_graph",
    "render_line_graph",
    "run_tui",
    "run_studio",
    "start_studio_server",
    "find_document_root",
    "NOTE_FREQUENCIES",
    "BEAT_FRACTIONS",
    "RTTTL_PRESETS",
    "parse_note_frequency",
    "parse_duration",
    "parse_melody_string",
    "parse_rtttl",
    "generate_tone_pcm",
    "generate_tone_wav",
    "generate_melody_wav",
    "generate_lion_mascot_frame",
    "generate_lion_mascot_animation",
    "DisassembledInstruction",
    "disassemble_bytecode",
    "disassemble_program",
    "ControllerProbeResult",
    "PingResult",
    "probe_controller",
    "ping_controller",
    "DistanceCalibrationPoint",
    "ProductionDiagnostics",
    "ProductionDiagnosticsResult",
    "ProductionError",
    "format_eeprom_hexdump",
    "calibrate_sensor",
    "monitor_sensors",
    "DriveStep",
    "DriveRecording",
    "TeleopDriver",
    "drive_interactive",
    "replay_drive",
    "upload_program",
    "CompiledProgram",
    "SoundDirectoryEntry",
    "build_sound_area",
    "parse_sound_area",
    "export_sound_bundle",
    "import_sound_bundle",
    "SynthParams",
    "RETRO_PRESETS",
    "get_preset",
    "synthesize_pcm",
    "synthesize_wav",
    "render_waveform_ascii",
    "render_spectrogram_ascii",
    "build_retro_sound_bank",
    "FORMAT",
    "DemuxedTransport",
    "HidApiTransport",
    "Esp32BleDeviceInfo",
    "Esp32BleTransport",
    "Esp32PortInfo",
    "Esp32SerialTransport",
    "Esp32TcpTransport",
    "build_firmware_platformio",
    "build_littlefs_partition",
    "can_offload_audio_descriptors",
    "discover_esp32_ble_devices",
    "discover_esp32_ports",
    "format_audio_offload_spec",
    "Brain",
    "Bumper",
    "DistanceSensor",
    "Drivetrain",
    "Motor",
    "OpticalSensor",
    "TouchLED",
    "ControllerDebugger",
    "DebuggerError",
    "KnexProject",
    "ProjectMetadata",
    "ProjectProgram",
    "ProjectAssets",
    "ProjectArena",
    "ASCII_ANIMATIONS",
    "FRAME_BYTES",
    "FRAME_HEIGHT",
    "FRAME_WIDTH",
    "MAX_FRAMES",
    "build_image_area",
    "convert_gif_to_frames",
    "decode_bitmap_frame",
    "draw_circle",
    "draw_line",
    "draw_rectangle",
    "encode_bitmap_frame",
    "frame_to_ascii",
    "generate_dashboard_frames",
    "generate_oiia_spinning_cat_animation",
    "generate_radar_sweep_animation",
    "generate_reaction_timer_frames",
    "generate_robot_eyes_animation",
    "is_vendor_compiler_available",
    "decode_isd2130_to_wav",
    "encode_wav_to_isd2130",
    "isd2130_decode",
    "isd2130_encode",
    "launch_desktop",
    "is_pywebview_available",
    "profile_program_resources",
    "create_conveyor_counter",
    "create_sorting_cell_interlock",
    "create_two_hand_safety",
    "MAX_PROGRAM_NAME_LENGTH",
    "ProgramUploader",
    "UploadResult",
    "VERSION",
    "create_backup",
    "create_blocks_program",
    "create_duplicate_name",
    "create_text_program",
    "compile_wait_workspace",
    "compile_workspace",
    "Opcode",
    "Instruction",
    "Label",
    "ProgramIR",
    "assemble_ir",
    "build_control_program",
    "AssemblyError",
    "duplicate_program",
    "load_backup",
    "parse_backup",
    "save_backup",
    "update_program",
    "validate_programs",
    "format_kinexbasic",
    "lint_kinexbasic",
    "highlight_kinexbasic",
    "LintDiagnostic",
    "BlockType",
    "Coil",
    "CoilType",
    "Contact",
    "ContactType",
    "ElementType",
    "FunctionBlock",
    "LadderDiagram",
    "ParallelBranch",
    "Rung",
    "create_3wire_motor_starter",
    "create_timer_delayed_start",
    "evaluate_scan_cycle",
    "read_tag_value",
    "write_tag_value",
    "compile_ld_to_bytecode",
    "kinexbasic_to_ld",
    "ld_to_kinexbasic",
    "tag_to_edge_var",
    "tag_to_hardware_token",
    "tag_to_motor_port",
]
