"""Single-chart conditional and loop lowering for the K'NEX compiler."""

from __future__ import annotations

import math
import re
import struct
import xml.etree.ElementTree as ET
from datetime import datetime
from typing import Any

from .codegen import assemble_ir
from .compiler_blocks import (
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
    _compile_sound_block,
    _expand_navigation_block,
    _field,
    _first_statement_block,
    _local_name,
    _normalize_stop_target,
    _straight_chain,
)
from .compiler_expressions import (
    _compile_expression,
    _compile_simple_number,
    _parse_while_condition,
)
from .ir import Instruction, Label, Opcode, ProgramIR


def _compile_numeric_if_chart(
    blocks: list[ET.Element],
    program_name: str,
    timestamp: datetime,
) -> dict[str, Any]:
    decisions = [
        block
        for block in blocks
        if block.get("type") in (
            "knex_if_variable",
            "knex_if_sensor_distance",
            "knex_if_boolean",
        )
    ]
    if len(decisions) != 1:
        raise ValueError("The Python compiler supports one conditional block per chart.")
    decision_block = decisions[0]
    decision_type = decision_block.get("type")
    if any(block.get("type") not in (
        "knex_wait", "knex_if_variable", "knex_if_sensor_distance",
        "knex_if_boolean", "knex_stop_motors", "knex_variable_set",
        "knex_output_value",
        "knex_sound_output", "knex_play_sound", "knex_stop_sound", "knex_sensor_led", "knex_sensor_gain",
        "knex_display_text", "knex_display_clear", "knex_display_image",
    ) for block in blocks):
        raise ValueError(
            "Conditional charts support waits, stop-all continuations, "
            "and numeric variable assignments."
        )
    variable_ids: dict[str, int] = {}
    defined_variables: dict[str, int] = {}
    variable_id_counter = 5
    conditional_variables: dict[str, int] | None = None
    conditional_sensor_port: int | None = None
    conditional_sensor_id: int = 1
    conditional_sensor_type: str = "distance"
    conditional_sensor_units: str | None = "mm"
    conditional_button_op: str | None = None
    conditional_button_val: str | None = None
    conditional_threshold = ""
    required_sensors: dict[int, int] = {}
    configured_sensor_leds: dict[int, bool] = {}
    configured_sensor_gains: dict[int, int] = {}
    for block in blocks:
        block_type = block.get("type")
        if block_type in ("knex_display_clear", "knex_display_image"):
            pass
        elif block_type == "knex_display_text":
            _compile_display_text(block)
        elif block_type == "knex_sensor_led":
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
        elif block_type == "knex_variable_set":
            if conditional_variables is not None:
                raise ValueError("Variables must be assigned before the conditional.")
            variable_name = _field(block, "NAME", "").lower()
            if not re.fullmatch(r"[a-z_][a-z0-9_]{0,31}", variable_name):
                raise ValueError(
                    "Variable names must start with a letter or underscore and contain "
                    "at most 32 letters, digits, or underscores."
                )
            if variable_name not in variable_ids:
                variable_ids[variable_name] = variable_id_counter
                variable_id_counter += 1
            _compile_expression(
                _field(block, "VALUE", ""),
                "Variable value",
                variables=defined_variables,
            )
            defined_variables[variable_name] = variable_ids[variable_name]
        elif block_type == "knex_if_variable":
            if conditional_variables is not None:
                raise ValueError("The Python compiler supports one conditional block per chart.")
            _compile_expression(
                _field(block, "LEFT", ""),
                "Condition left expression",
                variables=defined_variables,
            )
            _compile_expression(
                _field(block, "RIGHT", ""),
                "Condition right expression",
                variables=defined_variables,
            )
            conditional_variables = dict(defined_variables)
        elif block_type == "knex_if_sensor_distance":
            conditional_sensor_id = 1
            conditional_sensor_type = "distance"
            conditional_sensor_units = "mm"
            port_text = _field(block, "PORT", "1")
            try:
                conditional_sensor_port = int(port_text)
            except ValueError as error:
                raise ValueError("Distance sensor port must be from 1 to 6.") from error
            if not 1 <= conditional_sensor_port <= 6:
                raise ValueError("Distance sensor port must be from 1 to 6.")
            if conditional_sensor_port in required_sensors and required_sensors[conditional_sensor_port] != conditional_sensor_id:
                raise ValueError(f"Sensor port {conditional_sensor_port} is required as incompatible sensor types.")
            required_sensors[conditional_sensor_port] = conditional_sensor_id
            conditional_threshold = _field(block, "THRESHOLD", "")
            _compile_expression(
                conditional_threshold,
                "Distance threshold",
                0,
                2500,
                variables=defined_variables,
            )
            conditional_variables = dict(defined_variables)
        elif block_type == "knex_if_boolean":
            condition_text = _field(block, "CONDITION", "").strip()
            cond_clean = condition_text
            if cond_clean.startswith("(") and cond_clean.endswith(")"):
                cond_clean = cond_clean[1:-1].strip()
            button_match = re.match(
                r"^button\s*\(\s*(\d+)\s*\)\s*(==|!=|<=|>=|<|>)\s*(.*?)$",
                cond_clean,
                re.IGNORECASE,
            )
            if not button_match:
                raise ValueError("Boolean conditions must compare button(port) with 0 or 1.")
            port_num = int(button_match.group(1))
            if not 1 <= port_num <= 6:
                raise ValueError("Button sensor port must be from 1 to 6.")
            op = button_match.group(2)
            if op not in ("==", "!="):
                raise ValueError("Button conditions support only == and != comparisons.")
            val = button_match.group(3).strip()
            if val not in ("0", "1"):
                raise ValueError("Button conditions must compare against 0 or 1.")
            conditional_sensor_port = port_num
            conditional_sensor_id = 3
            conditional_sensor_type = "push-button"
            conditional_sensor_units = None
            conditional_button_op = op
            conditional_button_val = val
            if conditional_sensor_port in required_sensors and required_sensors[conditional_sensor_port] != conditional_sensor_id:
                raise ValueError(f"Sensor port {conditional_sensor_port} is required as incompatible sensor types.")
            required_sensors[conditional_sensor_port] = conditional_sensor_id
            conditional_variables = dict(defined_variables)
    expanded_block_count = len(blocks)
    required_motors: set[int] = set()
    required_outputs: set[int] = set()
    has_motor_branch = False

    def motor_command(
        block: ET.Element,
    ) -> tuple[int, str, list[tuple[int, int, str]], int]:
        block_type = block.get("type")
        if block_type in ("knex_motor_run", "knex_motor_rotations"):
            motor_name = _field(block, "MOTOR", "A")
            if motor_name not in ("A", "B", "C", "D"):
                raise ValueError("Motor port must be A, B, C, or D.")
            direction_name = _field(block, "DIRECTION", "fwd")
            if direction_name not in ("fwd", "rev"):
                raise ValueError("Motor direction must be forward or reverse.")
            speed = _field(block, "SPEED", "40")
            _compile_simple_number(speed, "Motor speed", 1, 100)
            motor_index = ("A", "B", "C", "D").index(motor_name)
            required_motors.add(motor_index)
            if block_type == "knex_motor_rotations":
                rotations = _field(block, "ROTATIONS", "1")
                _compile_simple_number(rotations, "Motor rotations", 0.1, 1000)
                return (
                    3,
                    rotations,
                    [(motor_index, 1 if direction_name == "fwd" else 2, speed)],
                    1 << motor_index,
                )
            return (
                1,
                "0",
                [(motor_index, 1 if direction_name == "fwd" else 2, speed)],
                0,
            )

        selected_motors: list[tuple[int, int, str]] = []
        for motor_number in (1, 2):
            motor_name = _field(
                block, f"MOTOR{motor_number}", "A" if motor_number == 1 else "D"
            )
            if motor_name not in ("A", "B", "C", "D"):
                raise ValueError("Motor ports must be A, B, C, or D.")
            motor_index = ("A", "B", "C", "D").index(motor_name)
            if any(index == motor_index for index, _, _ in selected_motors):
                raise ValueError(
                    "A coordinated motor command must use two different motor ports."
                )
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
            action_expression = _field(block, "ROTATIONS", "1")
            _compile_simple_number(action_expression, "Motor rotations", 0.1, 1000)
            return (
                3,
                action_expression,
                selected_motors,
                sum(1 << index for index, _, _ in selected_motors),
            )
        if action_name == "indefinite":
            return 1, "0", selected_motors, 0
        raise ValueError("Coordinated motor action must be indefinite or rotations.")

    def action_branch(head: ET.Element | None) -> list[ET.Element]:
        nonlocal expanded_block_count, has_motor_branch
        branch: list[ET.Element] = []
        current = head
        while current is not None:
            if (
                _local_name(current.tag) != "block"
                or current.get("type") not in (
                    "knex_wait",
                    "knex_motor_run",
                    "knex_motor_rotations",
                    "knex_motor_pair",
                    "knex_stop_motors",
                    "knex_output_value",
                    "knex_sound_output",
                    "knex_play_sound",
                    "knex_stop_sound",
                    "knex_sensor_led",
                    "knex_sensor_gain",
                    "knex_display_text",
                    "knex_display_clear",
                    "knex_display_image",
                )
                or _children(current, "statement")
                or _children(current, "value")
            ):
                raise ValueError(
                    "Conditional branches support waits, motor runs, rotations, "
                    "outputs, and coordinated motor actions only."
                )
            if current.get("type") == "knex_sensor_led":
                port, state = _compile_sensor_led(current)
                if port in required_sensors and required_sensors[port] != 2:
                    raise ValueError(f"Sensor port {port} cannot be configured as both distance and colour.")
                required_sensors[port] = 2
                configured_sensor_leds[port] = state
            elif current.get("type") == "knex_sensor_gain":
                port, gain = _compile_sensor_gain(current)
                if port in required_sensors and required_sensors[port] != 2:
                    raise ValueError(f"Sensor port {port} cannot be configured as both distance and colour.")
                required_sensors[port] = 2
                configured_sensor_gains[port] = gain
            elif current.get("type") in ("knex_display_clear", "knex_display_image"):
                branch.append(current)
            elif current.get("type") == "knex_display_text":
                _compile_display_text(current)
                branch.append(current)
            elif current.get("type") == "knex_wait":
                _compile_simple_number(
                    _field(current, "SECONDS", "1"), "Wait duration", 0, 60
                )
                branch.append(current)
            elif current.get("type") == "knex_output_value":
                ch, _ = _compile_output_value(current)
                required_outputs.add(ch)
                branch.append(current)
            elif current.get("type") in ("knex_sound_output", "knex_play_sound", "knex_stop_sound"):
                branch.append(current)
            elif current.get("type") == "knex_stop_motors":
                target = _normalize_stop_target(_field(current, "MOTOR", "all"))
                if target in ("A", "B", "C", "D"):
                    required_motors.add(("A", "B", "C", "D").index(target))
                branch.append(current)
            else:
                motor_command(current)
                has_motor_branch = True
                branch.append(current)
            expanded_block_count += 1
            if expanded_block_count > 250:
                raise ValueError("The expanded program is limited to 250 blocks.")
            next_elements = _children(current, "next")
            if len(next_elements) > 1:
                raise ValueError("A branch block cannot have multiple next connections.")
            if not next_elements:
                current = None
                continue
            next_blocks = [
                child
                for child in next_elements[0]
                if _local_name(child.tag) in ("block", "shadow")
            ]
            if len(next_blocks) > 1:
                raise ValueError("A branch next connection contains multiple blocks.")
            current = next_blocks[0] if next_blocks else None
            if len(branch) > 250:
                raise ValueError("Conditional charts are limited to 250 blocks.")
        return branch

    nodes: list[dict[str, Any]] = [
        {"kind": "stop", "id": 1, "key": 1, "next": None, "alternate": None}
    ]
    next_id = 2
    next_clone_key = -1

    def clone_fallthrough(
        node: dict[str, Any], *, is_root: bool = True
    ) -> dict[str, Any]:
        nonlocal next_clone_key
        if node["kind"] == "stop":
            if not is_root:
                return node
            clone = {
                "kind": "stop",
                "id": node["id"],
                "key": next_clone_key,
                "next": None,
                "alternate": None,
            }
            next_clone_key -= 1
            return clone
        if node["kind"] == "stop_motors":
            clone = {
                "kind": "stop_motors",
                "id": node["id"],
                "key": next_clone_key,
                "target": node.get("target", "all"),
                "next": node["next"],
                "alternate": None,
            }
            next_clone_key -= 1
            return clone
        if node["kind"] == "output":
            clone = {
                "kind": "output",
                "id": node["id"],
                "key": next_clone_key,
                "output_command": node["output_command"],
                "next": None,
                "alternate": None,
            }
            next_clone_key -= 1
            if node["next"] is not None:
                clone["next"] = clone_fallthrough(node["next"], is_root=False)
            return clone
        if node["kind"] == "display":
            clone = {
                "kind": "display",
                "id": node["id"],
                "key": next_clone_key,
                "payload": node["payload"],
                "next": None,
                "alternate": None,
            }
            next_clone_key -= 1
            if node["next"] is not None:
                clone["next"] = clone_fallthrough(node["next"], is_root=False)
            return clone
        if node["kind"] not in ("wait", "motor"):
            raise ValueError(
                "A numeric if without an else needs a supported action continuation."
            )
        clone = {
            "kind": node["kind"],
            "id": node["id"],
            "key": next_clone_key,
            "block": node["block"],
            "motor": node.get("motor"),
            "motor_command": node.get("motor_command"),
            "next": None,
            "alternate": None,
        }
        next_clone_key -= 1
        if node["next"] is not None:
            clone["next"] = clone_fallthrough(node["next"], is_root=False)
        return clone

    def build_chain(
        chain_blocks: list[ET.Element], continuation: dict[str, Any]
    ) -> dict[str, Any]:
        nonlocal next_id
        entry = continuation
        for block in reversed(chain_blocks):
            block_type = block.get("type")
            if block_type in ("knex_sensor_led", "knex_sensor_gain"):
                continue
            if block_type == "knex_wait":
                expression = _field(block, "SECONDS", "1")
                _compile_simple_number(expression, "Wait duration", 0, 60)
                node = {
                    "kind": "wait",
                    "id": next_id,
                    "key": next_id,
                    "block": block,
                    "next": entry,
                    "alternate": None,
                }
                next_id += 1
                nodes.append(node)
                entry = node
                continue
            if block_type in (
                "knex_motor_run",
                "knex_motor_rotations",
                "knex_motor_pair",
            ):
                node = {
                    "kind": "motor",
                    "id": next_id,
                    "key": next_id,
                    "block": block,
                    "motor_command": motor_command(block),
                    "next": entry,
                    "alternate": None,
                }
                next_id += 1
                nodes.append(node)
                entry = node
                continue
            if block_type == "knex_output_value":
                ch, val = _compile_output_value(block)
                required_outputs.add(ch)
                node = {
                    "kind": "output",
                    "id": next_id,
                    "key": next_id,
                    "output_command": (ch, val),
                    "next": entry,
                    "alternate": None,
                }
                next_id += 1
                nodes.append(node)
                entry = node
                continue
            if block_type == "knex_display_clear":
                node = {
                    "kind": "display",
                    "id": next_id,
                    "key": next_id,
                    "payload": b"\x00",
                    "next": entry,
                    "alternate": None,
                }
                next_id += 1
                nodes.append(node)
                entry = node
                continue
            if block_type == "knex_display_text":
                line, text = _compile_display_text(block)
                node = {
                    "kind": "display",
                    "id": next_id,
                    "key": next_id,
                    "payload": _compile_display_text_bytes(line, text),
                    "next": entry,
                    "alternate": None,
                }
                next_id += 1
                nodes.append(node)
                entry = node
                continue
            if block_type == "knex_display_image":
                sel = _compile_display_image(block)
                node = {
                    "kind": "image",
                    "id": next_id,
                    "key": next_id,
                    "payload": bytes([sel]),
                    "next": entry,
                    "alternate": None,
                }
                next_id += 1
                nodes.append(node)
                entry = node
                continue
            if block_type in ("knex_sound_output", "knex_play_sound", "knex_stop_sound"):
                s_idx, s_act, s_vol = _compile_sound_block(block)
                node = {
                    "kind": "sound",
                    "id": next_id,
                    "key": next_id,
                    "payload": bytes((s_idx, s_act, s_vol)),
                    "next": entry,
                    "alternate": None,
                }
                next_id += 1
                nodes.append(node)
                entry = node
                continue
            if block_type == "knex_variable_set":
                variable_name = _field(block, "NAME", "").lower()
                node = {
                    "kind": "assign",
                    "id": next_id,
                    "key": next_id,
                    "name": variable_name,
                    "variable_id": variable_ids[variable_name],
                    "expression": _field(block, "VALUE", ""),
                    "next": entry,
                    "alternate": None,
                }
                next_id += 1
                nodes.append(node)
                entry = node
                continue
            if block_type == "knex_stop_motors":
                target = _normalize_stop_target(_field(block, "MOTOR", "all"))
                if target in ("A", "B", "C", "D"):
                    required_motors.add(("A", "B", "C", "D").index(target))
                node = {
                    "kind": "stop_motors",
                    "id": next_id,
                    "key": next_id,
                    "target": target,
                    "next": entry,
                    "alternate": None,
                }
                next_id += 1
                nodes.append(node)
                entry = node
                continue

            operator = _field(block, "OPERATOR", "<")
            comparison = {
                "==": 0,
                "!=": 1,
                ">": 2,
                ">=": 3,
                "<": 4,
                "<=": 5,
            }.get(operator)
            if comparison is None:
                raise ValueError("Numeric condition operator is unsupported.")
            if block_type == "knex_if_sensor_distance":
                left = ""
                right = _field(block, "THRESHOLD", "")
                comparison_code = {
                    "==": 0, "!=": 1, ">": 2, ">=": 3, "<": 4, "<=": 5
                }.get(operator)
                if comparison_code is None:
                    raise ValueError("Distance condition operator is unsupported.")
            elif block_type == "knex_if_boolean":
                left = ""
                right = conditional_button_val
                comparison_code = 0 if conditional_button_op == "==" else 1
            else:
                left = _field(block, "LEFT", "")
                right = _field(block, "RIGHT", "")
            then_blocks = action_branch(_first_statement_block(block, "DO"))
            if not then_blocks:
                raise ValueError("Numeric if blocks need an action in the then branch.")
            else_blocks = action_branch(_first_statement_block(block, "ELSE"))
            if has_motor_branch and (
                blocks[-1].get("type") != "knex_stop_motors"
                or _field(blocks[-1], "MOTOR", "all") != "all"
            ):
                raise ValueError(
                    "Conditional motor branches require a terminal stop-all continuation."
                )
            true_entry = build_chain(then_blocks, entry)
            if else_blocks:
                false_entry = build_chain(else_blocks, entry)
            else:
                false_entry = clone_fallthrough(entry)
                nodes.append(false_entry)
            node = {
                "kind": "decision",
                "id": next_id,
                "key": next_id,
                "left_expression": left,
                "right_expression": right,
                "variables": dict(conditional_variables or {}),
                "comparison": comparison_code if block_type in ("knex_if_sensor_distance", "knex_if_boolean") else comparison,
                "sensor_port": conditional_sensor_port,
                "condition_type": block_type,
                "next": true_entry,
                "alternate": false_entry,
            }
            next_id += 1
            nodes.append(node)
            entry = node
        return entry

    entry = build_chain(blocks, nodes[0])
    for node in nodes:
        if node["kind"] == "assign":
            node["expression_code"] = _compile_expression(
                node["expression"], "Variable value", variables=variable_ids
            )
        elif node["kind"] == "decision":
            if node["condition_type"] == "knex_if_sensor_distance":
                node["left_code"] = (
                    b"\x08"
                    + bytes((node["sensor_port"] - 1,))
                    + b"\x10"
                )
                node["right_code"] = _compile_expression(
                    node["right_expression"],
                    "Distance threshold",
                    0,
                    2500,
                    variables=node["variables"],
                )
            elif node["condition_type"] == "knex_if_boolean":
                node["left_code"] = (
                    b"\x08"
                    + bytes((0x60 + (node["sensor_port"] - 1),))
                    + b"\x10"
                )
                node["right_code"] = (
                    b"\x07"
                    + struct.pack(">f", float(node["right_expression"]))
                    + b"\x10"
                )
            else:
                node["left_code"] = _compile_expression(
                    node["left_expression"],
                    "Condition left expression",
                    variables=node["variables"],
                )
                node["right_code"] = _compile_expression(
                    node["right_expression"],
                    "Condition right expression",
                    variables=node["variables"],
                )
    start = {"kind": "start", "id": 0, "key": 0, "next": entry, "alternate": None}
    nodes.insert(0, start)

    ir = ProgramIR(
        program_name=program_name,
        required_motors=required_motors,
        required_outputs=required_outputs,
        required_sensors=required_sensors,
        configured_sensor_leds=configured_sensor_leds,
        configured_sensor_gains=configured_sensor_gains,
    )
    visited_keys: set[int] = set()
    pending_branches: list[dict[str, Any]] = []

    def compile_chain(chain_entry: dict[str, Any]) -> None:
        current: dict[str, Any] | None = chain_entry
        while current is not None and current["key"] not in visited_keys:
            key = current["key"]
            visited_keys.add(key)
            ir.add_label(f"node_{key}")
            kind = current["kind"]
            operands: list[Any] = []
            goto_target = None

            if kind == "start":
                opcode = Opcode.THREAD_START
                compile_id = 0
            elif kind == "stop":
                opcode = Opcode.STOP_THREAD
                compile_id = 1
            elif kind == "stop_motors":
                opcode = Opcode.SET_MOTORS
                compile_id = current["id"]
                operands.append(b"\x01")
                operands.append(_compile_simple_number("0", "Motor action", 0, 0))
                target = current.get("target", "all")
                if target == "all":
                    operands.append(b"\x00\x04")
                    for motor_index in range(4):
                        operands.append(bytes((motor_index, 0)))
                        operands.append(_compile_simple_number("0", "Motor power", 0, 0))
                else:
                    motor_index = ("A", "B", "C", "D").index(target)
                    operands.append(b"\x00\x01")
                    operands.append(bytes((motor_index, 0)))
                    operands.append(_compile_simple_number("0", "Motor power", 0, 0))
            elif kind == "output":
                opcode = Opcode.SET_OUTPUTS
                compile_id = current["id"]
                ch, val = current["output_command"]
                if ch == 0:
                    operands.append(bytes((val, 128)))
                else:
                    operands.append(bytes((128, val)))
            elif kind == "display":
                opcode = Opcode.OUTPUT_TEXT
                compile_id = current["id"]
                operands.append(current["payload"])
            elif kind == "image":
                opcode = Opcode.OUTPUT_IMAGE
                compile_id = current["id"]
                operands.append(current["payload"])
            elif kind == "sound":
                opcode = Opcode.OUTPUT_SOUND
                compile_id = current["id"]
                operands.append(current["payload"])
            elif kind == "assign":
                opcode = Opcode.MAKE
                compile_id = current["id"]
                operands.append(b"\x01")
                operands.append(current["variable_id"])
                operands.append(current["expression_code"])
            elif kind == "wait":
                opcode = Opcode.WAIT
                compile_id = current["id"]
                operands.append(
                    _compile_simple_number(
                        _field(current["block"], "SECONDS", "1"),
                        "Wait duration",
                        0,
                        60,
                    )
                )
            elif kind == "motor":
                action, action_expression, selected_motors, wait_mask = current[
                    "motor_command"
                ]
                opcode = Opcode.SET_MOTORS
                compile_id = current["id"]
                operands.append(action)
                operands.append(
                    _compile_simple_number(
                        action_expression,
                        "Motor action",
                        0.1 if action == 3 else 0,
                        1000 if action == 3 else 0,
                    )
                )
                operands.append(bytes((wait_mask, len(selected_motors))))
                for motor_index, direction, speed in selected_motors:
                    operands.append(bytes((motor_index, direction)))
                    operands.append(
                        _compile_simple_number(speed, "Motor speed", 1, 100)
                    )
            else:
                opcode = Opcode.DECISION
                compile_id = current["id"]
                operands.append(current["comparison"])
                operands.append(current["left_code"])
                operands.append(current["right_code"])
                operands.append(Label(f"node_{current['alternate']['key']}"))
                if current["alternate"]["key"] not in visited_keys:
                    pending_branches.append(current["alternate"])

            next_node = current["next"]
            if next_node is not None and next_node["key"] in visited_keys:
                goto_target = Label(f"node_{next_node['key']}")
                ir.add_instruction(Instruction(opcode, compile_id, operands=operands, goto_target=goto_target))
                break

            ir.add_instruction(Instruction(opcode, compile_id, operands=operands, goto_target=goto_target))
            current = next_node

    compile_chain(start)
    while pending_branches:
        branch_entry = pending_branches.pop(0)
        if branch_entry["key"] not in visited_keys:
            compile_chain(branch_entry)

    code, _ = assemble_ir(ir, base_address=PROGRAM_HEADER_LENGTH)

    return _build_program_manifest(
        program_name=program_name,
        compiler_label="knexflow-python (experimental numeric branch subset)",
        timestamp=timestamp,
        code=code,
        required_motors=required_motors,
        required_outputs=required_outputs,
        required_sensors=required_sensors,
        configured_sensor_leds=configured_sensor_leds,
        configured_sensor_gains=configured_sensor_gains,
        supported_blocks=(
            list(SUPPORTED_BLOCKS)
            + [decision_type]
            + (["knex_variable_set"] if variable_ids else [])
        ),
    )



class _WhileFlowItem:
    def __init__(self, kind: str, item_id: int):
        self.kind = kind
        self.id = item_id
        self.pcode = bytearray()
        self.next1: _WhileFlowItem | None = None
        self.next2: _WhileFlowItem | None = None
        self.address = 0
        self.fixups: list[tuple[_WhileFlowItem, int]] = []


def _compile_while_chart(
    blocks: list[ET.Element],
    program_name: str,
    timestamp: datetime,
) -> dict[str, Any]:
    nav_context: dict[str, Any] = {"left": "A", "right": "B", "wheel_diameter": 54.0, "track_width": 135.0}

    def expand_chain(head: ET.Element | None, depth: int) -> list[ET.Element]:
        if depth > 8:
            raise ValueError("Nested control blocks are limited to 8 levels.")
        expanded = []
        cur = head
        while cur is not None:
            if _local_name(cur.tag) != "block":
                raise ValueError("Shadow blocks are not supported by the Python compiler yet.")
            t = cur.get("type")
            nav = _expand_navigation_block(cur, nav_context)
            if nav is not None:
                if isinstance(nav, list):
                    expanded.extend(nav)
                else:
                    expanded.append(nav)
            elif t == "knex_drivetrain_config":
                pass
            elif t == "knex_repeat":
                times_text = _field(cur, "TIMES", "3")
                times = int(times_text)
                body = expand_chain(_first_statement_block(cur, "DO"), depth + 1)
                for _ in range(times):
                    expanded.extend(body)
            else:
                expanded.append(cur)
            next_elements = _children(cur, "next")
            if not next_elements:
                cur = None
                continue
            next_blocks = [c for c in next_elements[0] if _local_name(c.tag) == "block"]
            cur = next_blocks[0] if next_blocks else None
        return expanded

    all_blocks: list[ET.Element] = []
    def collect(b_list: list[ET.Element]) -> None:
        for b in b_list:
            all_blocks.append(b)
            for stmt in [c for c in b if _local_name(c.tag) == "statement"]:
                bl = [c for c in stmt if _local_name(c.tag) == "block"]
                if bl:
                    collect(expand_chain(bl[0], 1))
    collect(blocks)

    required_motors: set[int] = set()
    required_outputs: set[int] = set()
    required_sensors: dict[int, int] = {}
    configured_sensor_leds: dict[int, bool] = {}
    configured_sensor_gains: dict[int, int] = {}

    for b in all_blocks:
        btype = b.get("type")
        if btype in ("knex_motor_run", "knex_motor_rotations"):
            m = ("A", "B", "C", "D").index(_field(b, "MOTOR", "A"))
            required_motors.add(m)
        elif btype == "knex_motor_pair":
            for n in (1, 2):
                m = ("A", "B", "C", "D").index(_field(b, f"MOTOR{n}", "A"))
                required_motors.add(m)
        elif btype == "knex_stop_motors":
            target = _normalize_stop_target(_field(b, "MOTOR", "all"))
            if target in ("A", "B", "C", "D"):
                required_motors.add(("A", "B", "C", "D").index(target))
        elif btype == "knex_output_value":
            ch, _ = _compile_output_value(b)
            required_outputs.add(ch)
        elif btype == "knex_sensor_led":
            p, s = _compile_sensor_led(b)
            required_sensors[p] = 2
            configured_sensor_leds[p] = s
        elif btype == "knex_sensor_gain":
            p, g = _compile_sensor_gain(b)
            required_sensors[p] = 2
            configured_sensor_gains[p] = g

    var_map: dict[str, int] = {}
    var_id_counter = 5
    for b in all_blocks:
        if b.get("type") == "knex_variable_set":
            vname = _field(b, "NAME", "").lower()
            if not re.fullmatch(r"[a-z_][a-z0-9_]{0,31}", vname):
                raise ValueError(
                    f"Variable names must start with a letter or underscore and contain at most 32 letters, digits, or underscores (got '{vname}')."
                )
            if vname not in var_map:
                if var_id_counter > 15:
                    raise ValueError("Programs support at most 11 distinct user variables (var5..var15).")
                var_map[vname] = var_id_counter
                var_id_counter += 1

    items_list: list[_WhileFlowItem] = []
    current_id = 0

    start_item = _WhileFlowItem("start", current_id)
    start_item.pcode = bytearray(b"\x01\x00\x00")
    items_list.append(start_item)
    current_id += 1

    stop_item = _WhileFlowItem("stop", current_id)
    stop_item.pcode = bytearray(b"\x03\x00\x01")
    items_list.append(stop_item)
    current_id += 1

    continuation = stop_item
    last_block = blocks[-1]
    has_motor_run = any(
        b.get("type") in ("knex_motor_run", "knex_motor_rotations", "knex_motor_pair")
        for b in all_blocks
    )
    last_stop_all = last_block.get("type") == "knex_stop_motors" and _field(last_block, "MOTOR", "all") == "all"
    if has_motor_run and not last_stop_all:
        safe_stop = _WhileFlowItem("safe_stop", current_id)
        current_id += 1
        pcode = bytearray(b"\x09")
        pcode.extend(safe_stop.id.to_bytes(2, "big"))
        pcode.append(1)
        pcode.extend(_compile_simple_number("0", "Motor action", 0, 0))
        pcode.append(0)
        safety_stop_motors = required_motors | {0}
        pcode.append(len(safety_stop_motors))
        for m_idx in sorted(safety_stop_motors):
            pcode.extend(bytes((m_idx, 0)))
            pcode.extend(_compile_simple_number("0", "Motor power", 0, 0))
        safe_stop.pcode = pcode
        safe_stop.next1 = stop_item
        items_list.append(safe_stop)
        continuation = safe_stop

    def make_stop_all() -> _WhileFlowItem:
        nonlocal current_id
        item = _WhileFlowItem("loop_stop", current_id)
        current_id += 1
        pcode = bytearray(b"\x09")
        pcode.extend(item.id.to_bytes(2, "big"))
        pcode.append(1)
        pcode.extend(_compile_simple_number("0", "Motor action", 0, 0))
        pcode.extend(b"\x00\x04")
        for m_idx in range(4):
            pcode.extend(bytes((m_idx, 0)))
            pcode.extend(_compile_simple_number("0", "Motor power", 0, 0))
        item.pcode = pcode
        return item

    def make_decision_item(cond: dict[str, Any], true_entry: _WhileFlowItem, false_entry: _WhileFlowItem) -> _WhileFlowItem:
        nonlocal current_id
        dec_item = _WhileFlowItem("decision", current_id)
        current_id += 1

        op_map = {"==": 0, "!=": 1, ">": 2, ">=": 3, "<": 4, "<=": 5}
        pcode = bytearray(b"\x0e")
        pcode.extend(dec_item.id.to_bytes(2, "big"))

        left = cond["left"]
        op = cond["op"]
        right = cond["right"]
        if cond["sensor_id"] == 1:
            port = cond["sensor_port"]
            pcode.append(op_map[op])
            pcode.extend(b"\x08" + bytes((port - 1,)) + b"\x10")
            pcode.extend(_compile_expression(right, "Distance threshold", 0, 2500, variables=var_map, required_sensors=required_sensors))
            required_sensors[port] = 1
        elif cond["sensor_id"] == 3:
            port = cond["sensor_port"]
            pcode.append(0 if op == "==" else 1)
            pcode.extend(b"\x08" + bytes((0x60 + (port - 1),)) + b"\x10")
            pcode.extend(b"\x07" + struct.pack(">f", float(right)) + b"\x10")
            required_sensors[port] = 3
        else:
            pcode.append(op_map[op])
            pcode.extend(_compile_expression(left, "Condition left expression", variables=var_map, required_sensors=required_sensors))
            pcode.extend(_compile_expression(right, "Condition right expression", variables=var_map, required_sensors=required_sensors))

        dec_item.pcode = pcode
        dec_item.next1 = true_entry
        dec_item.next2 = false_entry
        items_list.append(dec_item)
        return dec_item

    def compile_condition_tree(cond: dict[str, Any], true_entry: _WhileFlowItem, false_entry: _WhileFlowItem) -> _WhileFlowItem:
        if cond["type"] == "not":
            return compile_condition_tree(cond["child"], false_entry, true_entry)
        if cond["type"] == "and":
            next_entry = true_entry
            for child in reversed(cond["children"]):
                next_entry = compile_condition_tree(child, next_entry, false_entry)
            return next_entry
        if cond["type"] == "or":
            next_entry = false_entry
            for child in reversed(cond["children"]):
                next_entry = compile_condition_tree(child, true_entry, next_entry)
            return next_entry
        if cond["type"] == "compare":
            return make_decision_item(cond, true_entry, false_entry)
        raise ValueError(f"Unknown condition type {cond['type']}")

    def build_chain(
        b_list: list[ET.Element],
        cont: _WhileFlowItem,
        depth: int = 0,
        loop_ctx: dict[str, Any] | None = None,
    ) -> _WhileFlowItem:
        nonlocal current_id
        if depth > 8:
            raise ValueError("Nested control blocks are limited to 8 levels.")
        entry = cont
        for b in reversed(b_list):
            btype = b.get("type", "")
            if btype in ("knex_sensor_led", "knex_sensor_gain"):
                continue
            if btype == "knex_while":
                max_iter_text = _field(b, "MAX_ITERATIONS", "10")
                try:
                    max_iter = int(max_iter_text)
                except ValueError as err:
                    raise ValueError("While max iterations must be an integer from 1 to 100.") from err
                if not 1 <= max_iter <= 100:
                    raise ValueError("While max iterations must be an integer from 1 to 100.")
                cond_str = _field(b, "CONDITION", "")
                cond_tree = _parse_while_condition(cond_str)
                do_head = _first_statement_block(b, "DO")
                if do_head is None:
                    raise ValueError("Bounded while blocks need at least one command in the loop body.")
                do_blocks = expand_chain(do_head, depth + 1)
                if not do_blocks:
                    raise ValueError("Bounded while blocks need at least one command in the loop body.")

                loop_stop = make_stop_all()
                loop_stop.next1 = entry
                items_list.append(loop_stop)
                loop_exit = loop_stop
                next_iter_entry = loop_exit

                for it in range(max_iter - 1, -1, -1):
                    body_entry = build_chain(do_blocks, next_iter_entry, depth + 1)
                    next_iter_entry = compile_condition_tree(cond_tree, body_entry, loop_exit)
                    if len(items_list) > 250:
                        raise ValueError("Bounded while expansion exceeds 250 native flowchart items; reduce the loop maximum or body size.")
                entry = next_iter_entry
            elif btype == "knex_wait":
                item = _WhileFlowItem("wait", current_id)
                current_id += 1
                pcode = bytearray(b"\x0c")
                pcode.extend(item.id.to_bytes(2, "big"))
                pcode.extend(_compile_expression(_field(b, "SECONDS", "1"), "Wait duration", 0, 60, variables=var_map))
                item.pcode = pcode
                item.next1 = entry
                items_list.append(item)
                entry = item
            elif btype == "knex_output_value":
                ch, val = _compile_output_value(b)
                required_outputs.add(ch)
                item = _WhileFlowItem("output", current_id)
                current_id += 1
                pcode = bytearray(b"\x08")
                pcode.extend(item.id.to_bytes(2, "big"))
                pcode.extend(bytes((val, 128)) if ch == 0 else bytes((128, val)))
                item.pcode = pcode
                item.next1 = entry
                items_list.append(item)
                entry = item
            elif btype == "knex_display_clear":
                item = _WhileFlowItem("display_clear", current_id)
                current_id += 1
                item.pcode = bytearray(b"\x0f" + item.id.to_bytes(2, "big") + b"\x00")
                item.next1 = entry
                items_list.append(item)
                entry = item
            elif btype == "knex_display_text":
                line, text = _compile_display_text(b)
                item = _WhileFlowItem("display_text", current_id)
                current_id += 1
                item.pcode = bytearray(b"\x0f" + item.id.to_bytes(2, "big") + _compile_display_text_bytes(line, text))
                item.next1 = entry
                items_list.append(item)
                entry = item
            elif btype == "knex_display_image":
                sel = _compile_display_image(b)
                item = _WhileFlowItem("image", current_id)
                current_id += 1
                item.pcode = bytearray(b"\x0b" + item.id.to_bytes(2, "big") + bytes([sel]))
                item.next1 = entry
                items_list.append(item)
                entry = item
            elif btype in ("knex_sound_output", "knex_play_sound", "knex_stop_sound"):
                s_idx, s_act, s_vol = _compile_sound_block(b)
                item = _WhileFlowItem("sound", current_id)
                current_id += 1
                item.pcode = bytearray(b"\x0a") + item.id.to_bytes(2, "big") + bytes((s_idx, s_act, s_vol))
                item.next1 = entry
                items_list.append(item)
                entry = item
            elif btype == "knex_variable_set":
                vname = _field(b, "NAME", "").lower()
                val_expr = _field(b, "VALUE", "")
                item = _WhileFlowItem("assign", current_id)
                current_id += 1
                pcode = bytearray(b"\x0d")
                pcode.extend(item.id.to_bytes(2, "big"))
                pcode.append(1)
                pcode.append(var_map[vname])
                pcode.extend(_compile_expression(val_expr, "Variable value", variables=var_map, required_sensors=required_sensors))
                item.pcode = pcode
                item.next1 = entry
                items_list.append(item)
                entry = item
            elif btype in ("knex_motor_run", "knex_motor_rotations"):
                m_name = _field(b, "MOTOR", "A")
                m_idx = ("A", "B", "C", "D").index(m_name)
                d_name = _field(b, "DIRECTION", "fwd")
                direction = 1 if d_name == "fwd" else 2
                speed = _field(b, "SPEED", "40")
                action = 3 if btype == "knex_motor_rotations" else 1
                act_expr = _field(b, "ROTATIONS", "1") if btype == "knex_motor_rotations" else "0"
                item = _WhileFlowItem("motor", current_id)
                current_id += 1
                pcode = bytearray(b"\x09")
                pcode.extend(item.id.to_bytes(2, "big"))
                pcode.append(action)
                pcode.extend(_compile_expression(act_expr, "Motor action", 0.1 if action == 3 else 0, 1000 if action == 3 else 0, variables=var_map))
                pcode.extend(bytes(((1 << m_idx) if action == 3 else 0, 1)))
                pcode.extend(bytes((m_idx, direction)))
                pcode.extend(_compile_expression(speed, "Motor speed", 1, 100, variables=var_map))
                item.pcode = pcode
                item.next1 = entry
                items_list.append(item)
                entry = item
            elif btype == "knex_stop_motors":
                item = _WhileFlowItem("stop_motors", current_id)
                current_id += 1
                pcode = bytearray(b"\x09")
                pcode.extend(item.id.to_bytes(2, "big"))
                pcode.append(1)
                pcode.extend(_compile_simple_number("0", "Motor action", 0, 0))
                target = _normalize_stop_target(_field(b, "MOTOR", "all"))
                if target == "all":
                    pcode.extend(b"\x00\x04")
                    for m_idx in range(4):
                        pcode.extend(bytes((m_idx, 0)))
                        pcode.extend(_compile_simple_number("0", "Motor power", 0, 0))
                else:
                    m_idx = ("A", "B", "C", "D").index(target)
                    pcode.extend(b"\x00\x01")
                    pcode.extend(bytes((m_idx, 0)))
                    pcode.extend(_compile_simple_number("0", "Motor power", 0, 0))
                item.pcode = pcode
                item.next1 = entry
                items_list.append(item)
                entry = item
            elif btype == "knex_motor_pair":
                selected_motors: list[tuple[int, int, str]] = []
                for num in (1, 2):
                    m_name = _field(b, f"MOTOR{num}", "A" if num == 1 else "D")
                    m_idx = ("A", "B", "C", "D").index(m_name)
                    d_name = _field(b, f"DIRECTION{num}", "fwd")
                    speed = _field(b, f"SPEED{num}", "40")
                    selected_motors.append((m_idx, 1 if d_name == "fwd" else 2, speed))
                action_name = _field(b, "ACTION", "indefinite")
                is_rot = action_name == "rotations"
                action = 3 if is_rot else 1
                rot_expr = _field(b, "ROTATIONS", "1") if is_rot else "0"
                item = _WhileFlowItem("motor", current_id)
                current_id += 1
                pcode = bytearray(b"\x09")
                pcode.extend(item.id.to_bytes(2, "big"))
                pcode.append(action)
                pcode.extend(
                    _compile_simple_number(
                        rot_expr,
                        "Motor rotations" if is_rot else "Motor action",
                        0.1 if is_rot else 0,
                        1000 if is_rot else 0,
                    )
                )
                wait_mask = sum(1 << m for m, _, _ in selected_motors) if is_rot else 0
                pcode.extend(bytes((wait_mask, len(selected_motors))))
                for m_idx, direction, speed in selected_motors:
                    pcode.extend(bytes((m_idx, direction)))
                    pcode.extend(_compile_simple_number(speed, "Motor speed", 1, 100))
                item.pcode = pcode
                item.next1 = entry
                items_list.append(item)
                entry = item
            elif btype == "knex_while":
                max_iter_text = _field(b, "MAX_ITERATIONS", "10")
                try:
                    max_iter = int(max_iter_text)
                except ValueError as err:
                    raise ValueError("While max iterations must be an integer from 1 to 100.") from err
                if not 1 <= max_iter <= 100:
                    raise ValueError("While max iterations must be an integer from 1 to 100.")
                cond_str = _field(b, "CONDITION", "")
                cond_tree = _parse_while_condition(cond_str)
                do_head = _first_statement_block(b, "DO")
                if do_head is None:
                    raise ValueError("Bounded while blocks need at least one command in the loop body.")
                do_blocks = expand_chain(do_head, depth + 1)
                if not do_blocks:
                    raise ValueError("Bounded while blocks need at least one command in the loop body.")

                loop_exit = entry
                next_iter_entry = loop_exit

                for it in range(max_iter - 1, -1, -1):
                    body_entry = build_chain(do_blocks, next_iter_entry, depth + 1, loop_ctx=loop_ctx)
                    next_iter_entry = compile_condition_tree(cond_tree, body_entry, loop_exit)
                    if len(items_list) > 250:
                        raise ValueError("Bounded while expansion exceeds 250 native flowchart items; reduce the loop maximum or body size.")
                entry = next_iter_entry
            elif btype == "knex_loop_forever":
                do_head = _first_statement_block(b, "DO")
                if do_head is None:
                    raise ValueError("Infinite loop blocks need at least one command in the loop body.")
                do_blocks = expand_chain(do_head, depth + 1)
                if not do_blocks:
                    raise ValueError("Infinite loop blocks need at least one command in the loop body.")

                loop_exit = entry
                loop_goto = _WhileFlowItem("goto", current_id)
                current_id += 1
                loop_goto.pcode = bytearray(b"\x0c") + loop_goto.id.to_bytes(2, "big") + _compile_simple_number("0", "wait", 0, 60)
                items_list.append(loop_goto)

                sub_ctx = {
                    "exit": loop_exit,
                    "continue_goto": loop_goto,
                }
                body_entry = build_chain(do_blocks, cont=loop_goto, depth=depth + 1, loop_ctx=sub_ctx)
                loop_goto.next1 = body_entry
                entry = body_entry
            elif btype == "knex_loop_break":
                if not loop_ctx or "exit" not in loop_ctx:
                    raise ValueError("break_loop() can only be used inside an enclosing loop.")
                item = _WhileFlowItem("break", current_id)
                current_id += 1
                item.pcode = bytearray(b"\x0c") + item.id.to_bytes(2, "big") + _compile_simple_number("0", "wait", 0, 60)
                item.next1 = loop_ctx["exit"]
                items_list.append(item)
                entry = item
            elif btype == "knex_loop_continue":
                if not loop_ctx or "continue_goto" not in loop_ctx:
                    raise ValueError("continue_loop() can only be used inside an enclosing loop.")
                item = _WhileFlowItem("continue", current_id)
                current_id += 1
                item.pcode = bytearray(b"\x0c") + item.id.to_bytes(2, "big") + _compile_simple_number("0", "wait", 0, 60)
                item.next1 = loop_ctx["continue_goto"]
                items_list.append(item)
                entry = item
            elif btype in (
                "knex_if_condition",
                "knex_if_boolean",
                "knex_if_variable",
                "knex_if_sensor_distance",
                "knex_if_sensor_light",
                "knex_if_sensor_color",
            ):
                if btype == "knex_if_variable":
                    cond_str = f"{_field(b, 'LEFT', '0')} {_field(b, 'OPERATOR', '==')} {_field(b, 'RIGHT', '0')}"
                elif btype == "knex_if_sensor_distance":
                    cond_str = f"distance({_field(b, 'PORT', '1')}) {_field(b, 'OPERATOR', '<')} {_field(b, 'THRESHOLD', '100')}"
                elif btype == "knex_if_sensor_light":
                    cond_str = f"{_field(b, 'CHANNEL', 'light')}({_field(b, 'PORT', '1')}) {_field(b, 'OPERATOR', '>')} {_field(b, 'THRESHOLD', '50')}"
                elif btype == "knex_if_sensor_color":
                    cond_str = f"color({_field(b, 'PORT', '1')}) {_field(b, 'OPERATOR', '==')} {_field(b, 'COLOR', 'red')}"
                else:
                    cond_str = _field(b, "CONDITION", "")
                cond_tree = _parse_while_condition(cond_str)
                then_head = _first_statement_block(b, "THEN")
                if then_head is None:
                    then_head = _first_statement_block(b, "DO")
                else_head = _first_statement_block(b, "ELSE")
                then_blocks = expand_chain(then_head, depth + 1) if then_head is not None else []
                else_blocks = expand_chain(else_head, depth + 1) if else_head is not None else []
                then_entry = build_chain(then_blocks, cont=entry, depth=depth + 1, loop_ctx=loop_ctx) if then_blocks else entry
                else_entry = build_chain(else_blocks, cont=entry, depth=depth + 1, loop_ctx=loop_ctx) if else_blocks else entry
                entry = compile_condition_tree(cond_tree, true_entry=then_entry, false_entry=else_entry)
            else:
                raise ValueError(f'Block "{btype}" is not supported by the while loop compiler yet.')
            if len(items_list) > 250:
                raise ValueError("The expanded program is limited to 250 blocks.")
        return entry

    start_item.next1 = build_chain(blocks, continuation)

    is_legacy_while = any(b.get("type") == "knex_while" for b in blocks)
    code = bytearray()
    decision_gotos: list[_WhileFlowItem] = []

    def compile_small_chain(start_node: _WhileFlowItem) -> None:
        cur: _WhileFlowItem | None = start_node
        while cur is not None:
            if not is_legacy_while and cur.address != 0:
                break
            cur.address = PROGRAM_HEADER_LENGTH + len(code)
            code.extend(cur.pcode)
            if cur.kind != "decision":
                next_node = cur.next1
            else:
                next_node = cur.next1
                alt_node = cur.next2
                assert alt_node is not None
                cur.fixups.append((alt_node, (PROGRAM_HEADER_LENGTH + len(code)) - cur.address))
                code.extend(b"\x00\x00")
                if alt_node.address == 0 or is_legacy_while:
                    decision_gotos.append(alt_node)
            if cur.kind in ("goto", "break", "continue"):
                if next_node is not None:
                    cur.fixups.append((next_node, (PROGRAM_HEADER_LENGTH + len(code)) - cur.address))
                    code.extend(b"\x00\x00")
                    code[cur.address - PROGRAM_HEADER_LENGTH] |= 0x80
                    if next_node.address == 0 or is_legacy_while:
                        decision_gotos.append(next_node)
                next_node = None
            elif next_node is not None and next_node.address != 0:
                cur.fixups.append((next_node, (PROGRAM_HEADER_LENGTH + len(code)) - cur.address))
                code.extend(b"\x00\x00")
                code[cur.address - PROGRAM_HEADER_LENGTH] |= 0x80
                next_node = None
            cur = next_node

    compile_small_chain(start_item)
    while decision_gotos:
        next_chain = decision_gotos.pop(0)
        if not is_legacy_while and next_chain.address != 0:
            continue
        compile_small_chain(next_chain)

    for it in items_list:
        for target, offset in it.fixups:
            target_addr = target.address
            pos = (it.address - PROGRAM_HEADER_LENGTH) + offset
            code[pos : pos + 2] = target_addr.to_bytes(2, "big")

    return _build_program_manifest(
        program_name=program_name,
        compiler_label="knexflow-python (experimental while loop subset)",
        timestamp=timestamp,
        code=code,
        required_motors=required_motors,
        required_outputs=required_outputs,
        required_sensors=required_sensors,
        configured_sensor_leds=configured_sensor_leds,
        configured_sensor_gains=configured_sensor_gains,
    )


