"""Pure-Python Blockly workspace compiler and CFG validator for K'NEX Robotics."""

from __future__ import annotations

import base64
import xml.etree.ElementTree as ET
from datetime import datetime
from typing import Any

from .audio_pipeline import (
    attach_auto_sounds as _attach_auto_sounds,
    preprocess_audio_synth_blocks as _preprocess_audio_synth_blocks,
)
from .compiler_blocks import (
    MAX_COMPILER_NAME_LENGTH,
    MAX_WORKSPACE_XML_LENGTH,
    OUTPUT_COLORS,
    PROGRAM_HEADER_LENGTH,
    SUPPORTED_BLOCKS,
    _build_program_manifest,
    _children,
    _compile_display_image,
    _compile_display_text,
    _compile_display_text_bytes,
    _compile_output_value,
    _compile_sensor_gain,
    _compile_sensor_led,
    _compile_sensor_port,
    _compile_sound_block,
    _encode_output_bytes,
    _expand_navigation_block,
    _field,
    _first_statement_block,
    _local_name,
    _normalize_stop_target,
    _register_required_output,
    _straight_chain,
)
from .compiler_charts import (
    _MultiChartSpec,
    _ProcChartSpec,
    _ProcFlowItem,
    _compile_multithread_workspace,
    _compile_procedure_workspace,
)
from .compiler_expressions import (
    _compile_expression,
    _compile_simple_number,
    _parse_while_condition,
)
from .compiler_flow import (
    _WhileFlowItem,
    _compile_numeric_if_chart,
    _compile_while_chart,
)


def validate_bytecode_cfg(manifest: dict[str, Any]) -> None:
    """Validate compiled bytecode control-flow graph and jump targets.

    Ensures at compile-time that:
    1. The bytecode disassembles strictly without parsing errors.
    2. Every thread entry address in the 32-byte header points to a valid instruction start.
    3. Every branch/goto target lands on an exact instruction boundary.
    4. No dangling or unlinked pointers (e.g. unlinked 0x0000 targets) exist in executable branches.
    """
    from .disassembler import disassemble_bytecode, DisassemblyError

    raw_control = base64.b64decode(manifest["controlProgram"])
    code_len = manifest["controlProgramLength"]

    try:
        instructions = disassemble_bytecode(raw_control, usable_length=code_len, strict=True)
    except DisassemblyError as err:
        raise ValueError(f"Compiled bytecode failed strict CFG validation: {err}") from err

    instruction_offsets = {inst.offset for inst in instructions}

    # 1. Validate thread entry points
    for thread_idx in range(16):
        entry_addr = (raw_control[thread_idx * 2] << 8) | raw_control[thread_idx * 2 + 1]
        if entry_addr > 0:
            if entry_addr not in instruction_offsets:
                raise ValueError(
                    f"Thread {thread_idx} entry address 0x{entry_addr:04X} does not land on a valid instruction boundary."
                )

    # 2. Validate all goto targets and branch fixups
    for inst in instructions:
        if inst.goto_target is not None and inst.goto_target > 0:
            if inst.goto_target not in instruction_offsets:
                raise ValueError(
                    f"Instruction at 0x{inst.offset:04X} ({inst.mnemonic}) has jump target 0x{inst.goto_target:04X} "
                    f"that does not land on a valid instruction boundary."
                )


def profile_program_resources(program_or_manifest: Any) -> dict[str, Any]:
    """Compute a static hardware resource profile for a compiled K'NEX program or manifest."""
    import re as _re
    from .packages import CompiledProgram

    if isinstance(program_or_manifest, CompiledProgram):
        prog = program_or_manifest
    elif isinstance(program_or_manifest, dict):
        prog = CompiledProgram.from_manifest(program_or_manifest)
    else:
        raise TypeError("Expected CompiledProgram or manifest dict for resource profiling.")

    instructions = prog.disassemble_instructions()
    raw_control = prog.control_program

    threads_used = 0
    for thread_idx in range(16):
        entry_addr = (raw_control[thread_idx * 2] << 8) | raw_control[thread_idx * 2 + 1]
        if entry_addr > 0:
            threads_used += 1

    all_regs: set[int] = set()
    procedures_count = 0
    for inst in instructions:
        if inst.mnemonic == "PROCEDURE_START":
            procedures_count += 1
        text_line = f"{getattr(inst, 'description', '')} {getattr(inst, 'operands', '')}"
        for m in _re.findall(r"\bvar(\d+)\b", text_line):
            reg_id = int(m)
            if 0 <= reg_id <= 15:
                all_regs.add(reg_id)

    var_map: dict[str, int] = {}
    if isinstance(program_or_manifest, dict) and isinstance(program_or_manifest.get("variables"), dict):
        var_map = dict(program_or_manifest["variables"])
    elif hasattr(prog, "manifest") and isinstance(getattr(prog, "manifest", None), dict):
        raw_vars = prog.manifest.get("variables")
        if isinstance(raw_vars, dict):
            var_map = dict(raw_vars)
    for idx in var_map.values():
        if isinstance(idx, int) and 0 <= idx <= 15:
            all_regs.add(idx)

    user_vars = sorted(k for k in var_map if not k.startswith("__arg_") and not k.startswith("__th_") and k not in {"v", "w", "x", "y", "z"})
    proc_args = sorted(k for k in var_map if k.startswith("__arg_"))
    thread_flags = sorted(k for k in var_map if k.startswith("__th_"))
    array_slots = sorted(k for k in var_map if k in {"v", "w", "x", "y", "z"})

    reserved_regs = sorted(r for r in all_regs if 0 <= r <= 4)
    user_regs = sorted(r for r in all_regs if 5 <= r <= 15)
    bytecode_bytes = prog.control_program_length
    sound_clips = len(prog.sounds)
    image_frames = prog.image_length // 1024

    warnings: list[str] = []
    if len(user_regs) >= 9 or len(all_regs) >= 14:
        warnings.append(
            f"High register pressure: using {len(all_regs)}/16 hardware registers ({len(user_regs)}/11 user slots)."
        )
    if threads_used >= 14:
        warnings.append(f"High thread utilization: using {threads_used}/16 hardware thread slots.")
    if bytecode_bytes >= int(0.8 * 16384):
        warnings.append(
            f"High bytecode flash utilization: {bytecode_bytes}/16384 bytes ({bytecode_bytes * 100.0 / 16384.0:.1f}%)."
        )
    if prog.sound_length >= int(0.8 * 131072):
        warnings.append(
            f"High audio flash utilization: {prog.sound_length}/131072 bytes ({prog.sound_length * 100.0 / 131072.0:.1f}%)."
        )

    return {
        "registersUsed": len(all_regs),
        "registersMax": 16,
        "userRegistersUsed": len(user_regs),
        "userRegistersMax": 11,
        "reservedRegistersUsed": len(reserved_regs),
        "reservedRegistersMax": 5,
        "registerList": [f"var{r}" for r in sorted(all_regs)],
        "registerBreakdown": {
            "userVariables": user_vars,
            "procedureArgs": proc_args,
            "threadSyncFlags": thread_flags,
            "arraySlots": array_slots,
        },
        "threadsUsed": max(1, threads_used),
        "threadsMax": 16,
        "proceduresCount": procedures_count,
        "instructionCount": len(instructions),
        "headerBytes": PROGRAM_HEADER_LENGTH,
        "bytecodeBytes": bytecode_bytes,
        "bytecodeMax": 16384,
        "controlProgramLength": prog.control_program_length,
        "soundClipsUsed": sound_clips,
        "soundBytesUsed": prog.sound_length,
        "soundBytesMax": 131072,
        "imageFramesUsed": image_frames,
        "imageBytesUsed": prog.image_length,
        "imageBytesMax": 32768,
        "warnings": warnings,
    }


def _finalize_manifest(manifest: dict[str, Any], auto_sounds: Any) -> dict[str, Any]:
    """Validate CFG, attach synthesized sound assets, and compute static resource profile."""
    validate_bytecode_cfg(manifest)
    manifest = _attach_auto_sounds(manifest, auto_sounds)
    manifest["resourceProfile"] = profile_program_resources(manifest)
    return manifest



def compile_workspace(
    workspace_xml: str,
    program_name: str,
    *,
    compiled_at: datetime | None = None,
    audio_quality: str = "high",
) -> dict[str, Any]:
    """Compile a linear chart with bounded repeats, waits, and motor outputs.

    Rotation actions wait for completion. Motor charts get an appended safety
    stop unless they end with stop-all. Other blocks are rejected rather than
    compiled as guessed bytecode.
    """
    if not isinstance(workspace_xml, str) or not workspace_xml.strip():
        raise ValueError("Workspace XML must be present.")
    if len(workspace_xml) > MAX_WORKSPACE_XML_LENGTH:
        raise ValueError("Workspace XML must be smaller than 1 MB.")
    if "<!DOCTYPE" in workspace_xml.upper() or "<!ENTITY" in workspace_xml.upper():
        raise ValueError("Workspace XML must not contain a DTD or entity declaration.")
    if not isinstance(program_name, str):
        raise ValueError("Program name must be a string.")

    try:
        root = ET.fromstring(workspace_xml)
    except ET.ParseError as error:
        raise ValueError(f"Invalid Blockly workspace XML: {error}") from error
    if _local_name(root.tag) != "xml":
        raise ValueError("Request must contain Blockly workspace XML.")

    auto_sounds = _preprocess_audio_synth_blocks(root, quality=audio_quality)

    top_blocks = [
        child for child in root
        if _local_name(child.tag) in ("block", "shadow")
    ]
    starts = [
        block for block in top_blocks
        if _local_name(block.tag) == "block" and block.get("type") == "knex_start"
    ]
    if len(starts) != 1:
        raise ValueError('Workspace must contain exactly one "when program starts" block.')

    thread_defs = [
        block for block in top_blocks
        if _local_name(block.tag) == "block" and block.get("type") == "knex_thread_def"
    ]
    if 1 + len(thread_defs) > 16:
        raise ValueError(f"K'NEX controller supports at most 16 threads (got {1 + len(thread_defs)}).")

    proc_defs = [
        block for block in top_blocks
        if _local_name(block.tag) == "block" and block.get("type") == "knex_procedure_def"
    ]
    other_top = [
        block for block in top_blocks
        if _local_name(block.tag) == "block" and block.get("type") not in ("knex_start", "knex_thread_def", "knex_procedure_def")
    ]
    if other_top:
        raise ValueError("Top-level blocks must be the program start chart, a thread definition, or a named procedure definition.")

    timestamp = compiled_at or datetime.now().astimezone()
    if not isinstance(timestamp, datetime):
        raise ValueError("compiled_at must be a datetime.")

    has_thread_joins = any(
        _local_name(b.tag) == "block" and b.get("type") == "knex_thread_join" for b in root.iter()
    )
    if has_thread_joins and not thread_defs:
        raise ValueError("Cannot wait for thread when no background threads are defined.")

    if thread_defs:
        return _finalize_manifest(
            _compile_multithread_workspace(root, starts[0], thread_defs, proc_defs, program_name, timestamp),
            auto_sounds,
        )

    start_chain_check = _straight_chain(starts[0])
    has_proc_calls = any(b.get("type") == "knex_procedure_call" for b in root.iter() if _local_name(b.tag) == "block")
    if proc_defs or has_proc_calls:
        control_flow_types = {
            "knex_while",
            "knex_loop_forever",
            "knex_if_condition",
            "knex_if_variable",
            "knex_if_boolean",
            "knex_if_sensor_distance",
            "knex_if_sensor_light",
            "knex_if_sensor_color",
            "controls_if",
        }
        has_proc_control_flow = any(
            _local_name(b.tag) == "block" and b.get("type") in control_flow_types
            for b in root.iter()
        )
        if has_proc_control_flow and proc_defs:
            return _finalize_manifest(
                _compile_multithread_workspace(root, starts[0], [], proc_defs, program_name, timestamp),
                auto_sounds,
            )
        return _finalize_manifest(
            _compile_procedure_workspace(root, starts[0], proc_defs, program_name, timestamp),
            auto_sounds,
        )

    blocks = _straight_chain(starts[0])
    if not blocks:
        raise ValueError('Connect at least one supported block beneath "when program starts".')
    if_types = (
        "knex_if_variable",
        "knex_if_sensor_distance",
        "knex_if_boolean",
    )
    has_nested_if = any(
        any(
            _local_name(desc.tag) == "block"
            and desc is not block
            and desc.get("type") in (
                "knex_if_variable",
                "knex_if_sensor_distance",
                "knex_if_boolean",
                "knex_if_condition",
                "knex_while",
                "knex_loop_forever",
            )
            for desc in block.iter()
        )
        for block in blocks
        if block.get("type") in if_types
    )
    if (
        not has_nested_if
        and not any(block.get("type") in ("knex_while", "knex_loop_forever", "knex_if_condition") for block in blocks)
        and any(block.get("type") in if_types for block in blocks)
    ):
        timestamp = compiled_at or datetime.now().astimezone()
        if not isinstance(timestamp, datetime):
            raise ValueError("compiled_at must be a datetime.")
        return _finalize_manifest(
            _compile_numeric_if_chart(blocks, program_name, timestamp),
            auto_sounds,
        )

    if any(
        block.get("type") in (
            "knex_while",
            "knex_loop_forever",
            "knex_if_condition",
            "knex_if_variable",
            "knex_if_sensor_distance",
            "knex_if_boolean",
            "knex_variable_set",
        )
        for block in blocks
    ):
        timestamp = compiled_at or datetime.now().astimezone()
        if not isinstance(timestamp, datetime):
            raise ValueError("compiled_at must be a datetime.")
        return _finalize_manifest(
            _compile_while_chart(blocks, program_name, timestamp),
            auto_sounds,
        )

    required_motors: set[int] = set()
    required_outputs: set[int] = set()
    required_sensors: dict[int, int] = {}
    configured_sensor_leds: dict[int, bool] = {}
    configured_sensor_gains: dict[int, int] = {}
    motor_stops = 0
    motor_commands: dict[int, tuple[int, str, list[tuple[int, int, str]], int]] = {}
    output_commands: dict[int, tuple[int, int]] = {}
    sound_commands: dict[int, tuple[int, int, int]] = {}
    display_commands: dict[int, bytes] = {}
    image_commands: dict[int, int] = {}
    for block in blocks:
        block_type = block.get("type", "")
        if block_type == "knex_sensor_led":
            port, state = _compile_sensor_led(block)
            if port in required_sensors and required_sensors[port] != 2:
                raise ValueError(f"Sensor port {port} cannot be configured as both distance and colour.")
            required_sensors[port] = 2
            configured_sensor_leds[port] = state
        elif block_type == "knex_sensor_gain":
            port, gain = _compile_sensor_gain(block)
            if port in required_sensors and required_sensors[port] != 2:
                raise ValueError(f"Sensor port {port} cannot be configured as both distance and colour.")
            required_sensors[port] = 2
            configured_sensor_gains[port] = gain
        elif block_type == "knex_display_clear":
            display_commands[id(block)] = b"\x00"
        elif block_type == "knex_display_text":
            line, text = _compile_display_text(block)
            display_commands[id(block)] = _compile_display_text_bytes(line, text)
        elif block_type == "knex_display_image":
            image_commands[id(block)] = _compile_display_image(block)
        elif block_type in ("knex_output_value", "knex_beacon"):
            ch, val = _compile_output_value(block)
            _register_required_output(required_outputs, ch)
            output_commands[id(block)] = (ch, val)
        elif block_type in ("knex_sound_output", "knex_play_sound", "knex_stop_sound", "knex_audio_cue", "knex_voice_say"):
            sound_index, action, volume = _compile_sound_block(block)
            sound_commands[id(block)] = (sound_index, action, volume)
        elif block_type == "knex_wait":
            expression = _field(block, "SECONDS", "1")
            _compile_simple_number(expression, "Wait duration", 0, 60)
        elif block_type in ("knex_motor_run", "knex_motor_rotations"):
            motor_name = _field(block, "MOTOR", "A")
            motor_index = ("A", "B", "C", "D").index(motor_name) if motor_name in ("A", "B", "C", "D") else -1
            if motor_index < 0:
                raise ValueError("Motor port must be A, B, C, or D.")
            direction_name = _field(block, "DIRECTION", "fwd")
            if direction_name not in ("fwd", "rev"):
                raise ValueError("Motor direction must be forward or reverse.")
            speed = _field(block, "SPEED", "40")
            _compile_simple_number(speed, "Motor speed", 1, 100)
            if block_type == "knex_motor_rotations":
                rotations = _field(block, "ROTATIONS", "1")
                _compile_simple_number(rotations, "Motor rotations", 0.1, 1000)
            required_motors.add(motor_index)
            action = 3 if block_type == "knex_motor_rotations" else 1
            action_expression = rotations if block_type == "knex_motor_rotations" else "0"
            motor_commands[id(block)] = (
                action,
                action_expression,
                [(motor_index, 1 if direction_name == "fwd" else 2, speed)],
                (1 << motor_index) if block_type == "knex_motor_rotations" else 0,
            )
        elif block_type == "knex_motor_pair":
            selected_motors: list[tuple[int, int, str]] = []
            for motor_number in (1, 2):
                motor_name = _field(block, f"MOTOR{motor_number}", "A" if motor_number == 1 else "D")
                motor_index = ("A", "B", "C", "D").index(motor_name) if motor_name in ("A", "B", "C", "D") else -1
                if motor_index < 0:
                    raise ValueError("Motor ports must be A, B, C, or D.")
                if any(existing_index == motor_index for existing_index, _, _ in selected_motors):
                    raise ValueError("A coordinated motor command must use two different motor ports.")
                direction_name = _field(block, f"DIRECTION{motor_number}", "fwd")
                if direction_name not in ("fwd", "rev"):
                    raise ValueError("Motor directions must be forward or reverse.")
                speed = _field(block, f"SPEED{motor_number}", "40")
                _compile_simple_number(speed, f"Motor {motor_number} speed", 1, 100)
                selected_motors.append(
                    (motor_index, 1 if direction_name == "fwd" else 2, speed)
                )
                required_motors.add(motor_index)
            action_name = _field(block, "ACTION", "indefinite")
            if action_name == "rotations":
                action = 3
                action_expression = _field(block, "ROTATIONS", "1")
                _compile_simple_number(action_expression, "Motor rotations", 0.1, 1000)
                wait_for_motors = 1
            elif action_name == "indefinite":
                action = 1
                action_expression = "0"
                wait_for_motors = 0
            else:
                raise ValueError("Coordinated motor action must be indefinite or rotations.")
            motor_commands[id(block)] = (
                action,
                action_expression,
                selected_motors,
                (
                    sum(1 << motor_index for motor_index, _, _ in selected_motors)
                    if wait_for_motors
                    else 0
                ),
            )
        elif block_type == "knex_stop_motors":
            target = _normalize_stop_target(_field(block, "MOTOR", "all"))
            if target in ("A", "B", "C", "D"):
                required_motors.add(("A", "B", "C", "D").index(target))
        else:
            raise ValueError(
                f'Block "{block_type}" is not supported by the Python compiler yet.'
            )

    timestamp = compiled_at or datetime.now().astimezone()
    if not isinstance(timestamp, datetime):
        raise ValueError("compiled_at must be a datetime.")

    # The official flow-chart builder allocates item IDs in reverse chain order.
    executable_blocks = [
        b for b in blocks if b.get("type") not in ("knex_sensor_led", "knex_sensor_gain")
    ]
    contains_motor_run = any(
        b.get("type") in ("knex_motor_run", "knex_motor_rotations", "knex_motor_pair")
        for b in executable_blocks
    )
    last_stop_all = (
        bool(executable_blocks)
        and executable_blocks[-1].get("type") == "knex_stop_motors"
        and _normalize_stop_target(_field(executable_blocks[-1], "MOTOR", "all")) == "all"
    )
    auto_stop_motors = contains_motor_run and not last_stop_all
    item_ids: dict[int, int] = {}
    next_id = 3 if auto_stop_motors else 2
    for block_index in range(len(executable_blocks) - 1, -1, -1):
        item_ids[block_index] = next_id
        next_id += 1

    code = bytearray(b"\x01\x00\x00")
    exec_index = 0
    for block in blocks:
        block_type = block.get("type", "")
        if block_type in ("knex_sensor_led", "knex_sensor_gain"):
            continue
        elif block_type in ("knex_output_value", "knex_beacon"):
            ch, val = output_commands[id(block)]
            code.extend(b"\x08")
            code.extend(item_ids[exec_index].to_bytes(2, "big"))
            code.extend(_encode_output_bytes(ch, val))
        elif block_type in ("knex_sound_output", "knex_play_sound", "knex_stop_sound", "knex_audio_cue", "knex_voice_say"):
            s_idx, s_act, s_vol = sound_commands[id(block)]
            code.extend(b"\x0a")
            code.extend(item_ids[exec_index].to_bytes(2, "big"))
            code.extend(bytes((s_idx, s_act, s_vol)))
        elif block_type in ("knex_display_clear", "knex_display_text"):
            payload = display_commands[id(block)]
            code.extend(b"\x0f")
            code.extend(item_ids[exec_index].to_bytes(2, "big"))
            code.extend(payload)
        elif block_type == "knex_display_image":
            sel = image_commands[id(block)]
            code.extend(b"\x0b")
            code.extend(item_ids[exec_index].to_bytes(2, "big"))
            code.append(sel)
        elif block_type == "knex_wait":
            expression = _field(block, "SECONDS", "1")
            code.extend(b"\x0c")
            code.extend(item_ids[exec_index].to_bytes(2, "big"))
            code.extend(_compile_simple_number(expression, "Wait duration", 0, 60))
        elif block_type in ("knex_motor_run", "knex_motor_rotations", "knex_motor_pair"):
            action, action_expression, selected_motors, wait_for_motors = motor_commands[id(block)]
            code.extend(b"\x09")
            code.extend(item_ids[exec_index].to_bytes(2, "big"))
            code.append(action)
            code.extend(
                _compile_simple_number(
                    action_expression,
                    "Motor action",
                    0.1 if action == 3 else 0,
                    1000 if action == 3 else 0,
                )
            )
            code.extend(bytes((wait_for_motors, len(selected_motors))))
            for motor_index, direction, speed in selected_motors:
                code.extend(bytes((motor_index, direction)))
                code.extend(_compile_simple_number(speed, "Motor speed", 1, 100))
        else:
            code.extend(b"\x09")
            code.extend(item_ids[exec_index].to_bytes(2, "big"))
            code.extend(b"\x01")  # Indefinite motor action.
            code.extend(_compile_simple_number("0", "Motor action", 0, 0))
            target = _normalize_stop_target(_field(block, "MOTOR", "all"))
            if target == "all":
                code.extend(b"\x00\x04")  # No wait mask; four motor entries.
                for motor_index in range(4):
                    code.extend(bytes((motor_index, 0)))
                    code.extend(_compile_simple_number("0", "Motor power", 0, 0))
            else:
                motor_index = ("A", "B", "C", "D").index(target)
                code.extend(b"\x00\x01")  # No wait mask; single motor entry.
                code.extend(bytes((motor_index, 0)))
                code.extend(_compile_simple_number("0", "Motor power", 0, 0))
        exec_index += 1

    if auto_stop_motors:
        code.extend(b"\x09\x00\x02\x01")
        code.extend(_compile_simple_number("0", "Motor action", 0, 0))
        code.extend(b"\x00")
        safety_stop_motors = required_motors | {0}
        code.append(len(safety_stop_motors))
        for motor_index in sorted(safety_stop_motors):
            code.extend(bytes((motor_index, 0)))
            code.extend(_compile_simple_number("0", "Motor power", 0, 0))

    code.extend(b"\x03\x00\x01")  # Compiler-generated normal program stop.
    return _finalize_manifest(
        _build_program_manifest(
            program_name=program_name,
            compiler_label="knexflow-python (experimental linear/repeat subset)",
            timestamp=timestamp,
            code=code,
            required_motors=required_motors,
            required_outputs=required_outputs,
            required_sensors=required_sensors,
            configured_sensor_leds=configured_sensor_leds,
            configured_sensor_gains=configured_sensor_gains,
        ),
        auto_sounds,
    )


def compile_wait_workspace(
    workspace_xml: str,
    program_name: str,
    *,
    compiled_at: datetime | None = None,
) -> dict[str, Any]:
    """Compatibility-named entry point for the initial wait/stop subset."""
    return compile_workspace(workspace_xml, program_name, compiled_at=compiled_at)
