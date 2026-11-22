"""Multi-chart procedure and concurrent thread lowering for the K'NEX compiler."""

from __future__ import annotations

import math
import re
import struct
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from datetime import datetime
from typing import Any

from .compiler_blocks import (
    PROGRAM_HEADER_LENGTH,
    _build_program_manifest,
    _children,
    _compile_display_image,
    _compile_display_text,
    _compile_display_text_bytes,
    _compile_output_value,
    _compile_sensor_gain,
    _compile_sensor_led,
    _compile_sound_block,
    _desugar_controls_if,
    _encode_output_bytes,
    _expand_navigation_block,
    _field,
    _first_statement_block,
    _local_name,
    _normalize_stop_target,
    _register_required_output,
    _straight_chain,
)
from .compiler_expressions import (
    _compile_expression,
    _compile_simple_number,
    _parse_while_condition,
)
from .compiler_flow import _WhileFlowItem


class _ProcChartSpec:
    def __init__(self, name: str, is_procedure: bool, blocks: list[ET.Element]):
        self.name = name
        self.is_procedure = is_procedure
        self.blocks = blocks


class _ProcFlowItem:
    def __init__(self, kind: str, item_id: int):
        self.kind = kind
        self.id = item_id
        self.pcode = bytearray()
        self.next1: _ProcFlowItem | None = None
        self.address = 0
        self.fixups: list[tuple[str, int]] = []


def _compile_procedure_workspace(
    root: ET.Element,
    start_block: ET.Element,
    proc_def_blocks: list[ET.Element],
    program_name: str,
    timestamp: datetime,
) -> dict[str, Any]:
    # Expand start blocks
    start_chain = _straight_chain(start_block)
    if not start_chain:
        raise ValueError('Connect at least one supported block beneath "when program starts".')

    # Validate procedure defs
    procedure_charts: list[_ProcChartSpec] = []
    procedure_names: dict[str, ET.Element] = {}
    for pb in proc_def_blocks:
        pname = _field(pb, "NAME", "").strip()
        if not re.match(r"^[A-Za-z_][A-Za-z0-9_]{0,31}$", pname):
            raise ValueError(
                "Procedure names must start with a letter or underscore and contain at most 32 letters, digits, or underscores."
            )
        if pname in procedure_names:
            raise ValueError(f"Procedure '{pname}' is defined more than once.")
        procedure_names[pname] = pb

        body = _straight_chain(pb)
        if not body:
            raise ValueError(f"Procedure '{pname}' needs at least one command.")
        procedure_charts.append(_ProcChartSpec(pname, True, body))

    # Collect all blocks across all charts
    all_blocks = list(start_chain)
    for pc in procedure_charts:
        all_blocks.extend(pc.blocks)
    if len(all_blocks) > 250:
        raise ValueError("Programs and procedures are limited to 250 total blocks.")

    # Validate calls
    call_graph: dict[str, list[str]] = {pc.name: [] for pc in procedure_charts}
    for b in all_blocks:
        if b.get("type") == "knex_procedure_call":
            cname = _field(b, "NAME", "").strip()
            if not re.match(r"^[A-Za-z_][A-Za-z0-9_]{0,31}$", cname):
                raise ValueError(
                    "Procedure names must start with a letter or underscore and contain at most 32 letters, digits, or underscores."
                )
            if cname not in procedure_names:
                raise ValueError(f"Procedure '{cname}' is not defined.")
            times_str = _field(b, "TIMES", "").strip()
            if len(times_str) > 128 or re.search(r"[\x00-\x1f]", times_str):
                raise ValueError(
                    "Procedure call count must contain 128 characters or fewer and cannot contain control characters."
                )
            if times_str:
                try:
                    t_val = int(times_str)
                    if t_val < 1 or t_val > 100:
                        raise ValueError
                except ValueError:
                    raise ValueError("Procedure call count must be an integer from 1 to 100.")

    for pc in procedure_charts:
        for b in pc.blocks:
            if b.get("type") == "knex_procedure_call":
                call_graph[pc.name].append(_field(b, "NAME", "").strip())

    # Call graph nesting and recursion check
    pending_calls: list[tuple[str, int, list[str]]] = []
    for b in start_chain:
        if b.get("type") == "knex_procedure_call":
            pending_calls.append((_field(b, "NAME", "").strip(), 1, []))
    for pc in procedure_charts:
        pending_calls.append((pc.name, 1, []))

    while pending_calls:
        cname, depth, path = pending_calls.pop()
        if depth > 14:
            raise ValueError("Procedure calls may nest at most 14 levels.")
        if cname in path:
            raise ValueError(f"Recursive procedure calls are not supported ('{cname}').")
        next_path = path + [cname]
        for called in call_graph.get(cname, []):
            pending_calls.append((called, depth + 1, next_path))

    # Check hardware requirements across all blocks
    required_motors: set[int] = set()
    required_outputs: set[int] = set()
    required_sensors: dict[int, int] = {}
    configured_sensor_leds: dict[int, bool] = {}
    configured_sensor_gains: dict[int, int] = {}

    for b in all_blocks:
        btype = b.get("type")
        if btype in ("knex_motor_run", "knex_motor_rotations"):
            m_name = _field(b, "MOTOR", "A")
            m_idx = ("A", "B", "C", "D").index(m_name) if m_name in ("A", "B", "C", "D") else -1
            if m_idx < 0:
                raise ValueError("Motor port must be A, B, C, or D.")
            required_motors.add(m_idx)
        elif btype == "knex_motor_pair":
            for num in (1, 2):
                m_name = _field(b, f"MOTOR{num}", "A" if num == 1 else "D")
                m_idx = ("A", "B", "C", "D").index(m_name) if m_name in ("A", "B", "C", "D") else -1
                if m_idx < 0:
                    raise ValueError("Motor ports must be A, B, C, or D.")
                required_motors.add(m_idx)
        elif btype == "knex_stop_motors":
            target = _normalize_stop_target(_field(b, "MOTOR", "all"))
            if target in ("A", "B", "C", "D"):
                required_motors.add(("A", "B", "C", "D").index(target))
        elif btype in ("knex_output_value", "knex_beacon"):
            ch, _ = _compile_output_value(b)
            _register_required_output(required_outputs, ch)
        elif btype == "knex_sensor_led":
            port, state = _compile_sensor_led(b)
            required_sensors[port] = 2
            configured_sensor_leds[port] = state
        elif btype == "knex_sensor_gain":
            port, gain = _compile_sensor_gain(b)
            required_sensors[port] = 2
            configured_sensor_gains[port] = gain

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

    # Build Chart Specifications
    chart_specs: list[_ProcChartSpec] = [_ProcChartSpec("Untitled1", False, start_chain)] + procedure_charts

    # Build flow items per chart
    chart_starts: dict[str, _ProcFlowItem] = {}
    chart_items_list: list[list[_ProcFlowItem]] = []
    item_id_counter = 0

    for chart in chart_specs:
        items: list[_ProcFlowItem] = []
        # 1. Start item
        start_item = _ProcFlowItem("proc_start" if chart.is_procedure else "start", item_id_counter)
        item_id_counter += 1
        items.append(start_item)
        if chart.is_procedure:
            chart_starts[chart.name] = start_item

        # 2. Stop item
        stop_item = _ProcFlowItem("proc_stop" if chart.is_procedure else "stop", item_id_counter)
        item_id_counter += 1
        items.append(stop_item)

        # Continuation
        continuation = stop_item

        # Check if main chart needs safety stop
        if not chart.is_procedure:
            contains_motor = any(
                b.get("type") in ("knex_motor_run", "knex_motor_rotations", "knex_motor_pair")
                for b in chart.blocks
            )
            last_block = chart.blocks[-1]
            last_stop_all = (
                last_block.get("type") == "knex_stop_motors"
                and _field(last_block, "MOTOR", "all") == "all"
            )
            if contains_motor and not last_stop_all:
                safe_stop = _ProcFlowItem("stop_motors", item_id_counter)
                item_id_counter += 1
                pcode = bytearray(b"\x09")
                pcode.extend(safe_stop.id.to_bytes(2, "big"))
                pcode.append(1)
                pcode.extend(_compile_simple_number("0", "Motor action", 0, 0))
                pcode.extend(b"\x00\x04")
                for m_idx in range(4):
                    pcode.extend(bytes((m_idx, 0)))
                    pcode.extend(_compile_simple_number("0", "Motor power", 0, 0))
                safe_stop.pcode = pcode
                safe_stop.next1 = stop_item
                items.append(safe_stop)
                continuation = safe_stop

        # Process chain blocks in reverse order for ID assignment and linking
        entry = continuation
        for block in reversed(chart.blocks):
            btype = block.get("type")
            cur_item = _ProcFlowItem(btype, item_id_counter)
            item_id_counter += 1
            cur_item.next1 = entry

            if btype == "knex_wait":
                pcode = bytearray(b"\x0c")
                pcode.extend(cur_item.id.to_bytes(2, "big"))
                sec = _field(block, "SECONDS", "1")
                pcode.extend(_compile_expression(sec, "Wait duration", 0, 60, variables=var_map, required_sensors=required_sensors))
                cur_item.pcode = pcode
            elif btype == "knex_procedure_call":
                pcode = bytearray(b"\x05")
                pcode.extend(cur_item.id.to_bytes(2, "big"))
                fixup_offset = len(pcode)
                pcode.extend(b"\x00\x00")
                target_proc = _field(block, "NAME", "").strip()
                cur_item.fixups.append((target_proc, fixup_offset))
                times_expr = _field(block, "TIMES", "1").strip() or "1"
                pcode.extend(_compile_expression(times_expr, "Procedure call count", 1, 100, variables=var_map, required_sensors=required_sensors))
                cur_item.pcode = pcode
            elif btype == "knex_motor_run":
                pcode = bytearray(b"\x09")
                pcode.extend(cur_item.id.to_bytes(2, "big"))
                pcode.append(1)
                pcode.extend(_compile_simple_number("0", "Motor action", 0, 0))
                m_name = _field(block, "MOTOR", "A")
                m_idx = ("A", "B", "C", "D").index(m_name)
                d_name = _field(block, "DIRECTION", "fwd")
                direction = 1 if d_name == "fwd" else 2
                speed = _field(block, "SPEED", "40")
                pcode.extend(b"\x00\x01")
                pcode.extend(bytes((m_idx, direction)))
                pcode.extend(_compile_expression(speed, "Motor speed", 1, 100, variables=var_map, required_sensors=required_sensors))
                cur_item.pcode = pcode
            elif btype == "knex_motor_rotations":
                pcode = bytearray(b"\x09")
                pcode.extend(cur_item.id.to_bytes(2, "big"))
                pcode.append(3)
                rotations = _field(block, "ROTATIONS", "1")
                pcode.extend(_compile_expression(rotations, "Motor rotations", 0.1, 1000, variables=var_map, required_sensors=required_sensors))
                m_name = _field(block, "MOTOR", "A")
                m_idx = ("A", "B", "C", "D").index(m_name)
                d_name = _field(block, "DIRECTION", "fwd")
                direction = 1 if d_name == "fwd" else 2
                speed = _field(block, "SPEED", "40")
                wait_mask = 1 << m_idx
                pcode.extend(bytes((wait_mask, 1)))
                pcode.extend(bytes((m_idx, direction)))
                pcode.extend(_compile_expression(speed, "Motor speed", 1, 100, variables=var_map, required_sensors=required_sensors))
                cur_item.pcode = pcode
            elif btype == "knex_motor_pair":
                selected_motors: list[tuple[int, int, str]] = []
                for num in (1, 2):
                    m_name = _field(block, f"MOTOR{num}", "A" if num == 1 else "D")
                    m_idx = ("A", "B", "C", "D").index(m_name)
                    d_name = _field(block, f"DIRECTION{num}", "fwd")
                    speed = _field(block, f"SPEED{num}", "40")
                    selected_motors.append(
                        (m_idx, 1 if d_name == "fwd" else 2, speed)
                    )
                action_name = _field(block, "ACTION", "indefinite")
                is_rot = action_name == "rotations"
                action = 3 if is_rot else 1
                rot_expr = _field(block, "ROTATIONS", "1") if is_rot else "0"
                pcode = bytearray(b"\x09")
                pcode.extend(cur_item.id.to_bytes(2, "big"))
                pcode.append(action)
                pcode.extend(
                    _compile_expression(
                        rot_expr,
                        "Motor rotations" if is_rot else "Motor action",
                        0.1 if is_rot else 0,
                        1000 if is_rot else 0,
                        variables=var_map,
                        required_sensors=required_sensors,
                    )
                )
                wait_mask = sum(1 << m for m, _, _ in selected_motors) if is_rot else 0
                pcode.extend(bytes((wait_mask, len(selected_motors))))
                for m_idx, direction, speed in selected_motors:
                    pcode.extend(bytes((m_idx, direction)))
                    pcode.extend(_compile_expression(speed, "Motor speed", 1, 100, variables=var_map, required_sensors=required_sensors))
                cur_item.pcode = pcode
            elif btype == "knex_stop_motors":
                pcode = bytearray(b"\x09")
                pcode.extend(cur_item.id.to_bytes(2, "big"))
                pcode.append(1)
                pcode.extend(_compile_simple_number("0", "Motor action", 0, 0))
                target = _normalize_stop_target(_field(block, "MOTOR", "all"))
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
                cur_item.pcode = pcode
            elif btype in ("knex_output_value", "knex_beacon"):
                ch, val = _compile_output_value(block)
                pcode = bytearray(b"\x08")
                pcode.extend(cur_item.id.to_bytes(2, "big"))
                pcode.extend(_encode_output_bytes(ch, val))
                cur_item.pcode = pcode
            elif btype == "knex_display_clear":
                pcode = bytearray(b"\x0f")
                pcode.extend(cur_item.id.to_bytes(2, "big"))
                pcode.append(0)
                cur_item.pcode = pcode
            elif btype == "knex_display_text":
                line, dtext = _compile_display_text(block)
                pcode = bytearray(b"\x0f")
                pcode.extend(cur_item.id.to_bytes(2, "big"))
                pcode.extend(_compile_display_text_bytes(line, dtext))
                cur_item.pcode = pcode
            elif btype == "knex_display_image":
                sel = _compile_display_image(block)
                pcode = bytearray(b"\x0b")
                pcode.extend(cur_item.id.to_bytes(2, "big"))
                pcode.append(sel)
                cur_item.pcode = pcode
            elif btype in ("knex_sound_output", "knex_play_sound", "knex_stop_sound", "knex_audio_cue", "knex_voice_say"):
                s_idx, s_act, s_vol = _compile_sound_block(block)
                pcode = bytearray(b"\x0a")
                pcode.extend(cur_item.id.to_bytes(2, "big"))
                pcode.extend(bytes((s_idx, s_act, s_vol)))
                cur_item.pcode = pcode
            elif btype == "knex_variable_set":
                vname = _field(block, "NAME", "").lower()
                val_expr = _field(block, "VALUE", "")
                pcode = bytearray(b"\x0d")
                pcode.extend(cur_item.id.to_bytes(2, "big"))
                pcode.append(1)
                pcode.append(var_map[vname])
                pcode.extend(_compile_expression(val_expr, "Variable value", variables=var_map, required_sensors=required_sensors))
                cur_item.pcode = pcode
            elif btype == "knex_procedure_return":
                pcode = bytearray(b"\x06")
                pcode.extend(cur_item.id.to_bytes(2, "big"))
                cur_item.pcode = pcode
                cur_item.next1 = stop_item
            elif btype in ("knex_sensor_led", "knex_sensor_gain"):
                pass  # config-only header
            else:
                raise ValueError(f"Block '{btype}' is not supported yet in procedures.")

            if btype not in ("knex_sensor_led", "knex_sensor_gain"):
                items.append(cur_item)
                entry = cur_item

        start_item.next1 = entry

        # Setup pcode for start and stop
        if not chart.is_procedure:
            start_item.pcode = bytearray(b"\x01") + start_item.id.to_bytes(2, "big")
            stop_item.pcode = bytearray(b"\x03") + stop_item.id.to_bytes(2, "big")
        else:
            start_item.pcode = bytearray(b"\x02") + start_item.id.to_bytes(2, "big")
            stop_item.pcode = bytearray(b"\x06") + stop_item.id.to_bytes(2, "big")

        chart_items_list.append(items)

    # Pass 2: Layout bytecodes for each chart in order
    code = bytearray()
    for items in chart_items_list:
        cur: _ProcFlowItem | None = items[0]  # start_item
        while cur is not None:
            cur.address = PROGRAM_HEADER_LENGTH + len(code)
            code.extend(cur.pcode)
            cur = cur.next1

    # Link Pass: Fixup procedure call targets
    for items in chart_items_list:
        for item in items:
            for target_name, rel_offset in item.fixups:
                target_item = chart_starts[target_name]
                target_address = target_item.address
                pos = (item.address - PROGRAM_HEADER_LENGTH) + rel_offset
                code[pos : pos + 2] = target_address.to_bytes(2, "big")

    return _build_program_manifest(
        program_name=program_name,
        compiler_label="knexflow-python (experimental procedure subset)",
        timestamp=timestamp,
        code=code,
        required_motors=required_motors,
        required_outputs=required_outputs,
        required_sensors=required_sensors,
        configured_sensor_leds=configured_sensor_leds,
        configured_sensor_gains=configured_sensor_gains,
    )


@dataclass
class _MultiChartSpec:
    name: str
    is_thread: bool
    blocks: list[ET.Element]
    start_item: _WhileFlowItem | None = None
    stop_item: _WhileFlowItem | None = None


def _compile_multithread_workspace(
    root: ET.Element,
    start_block: ET.Element,
    thread_defs: list[ET.Element],
    proc_defs: list[ET.Element],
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
            elif t == "knex_thread_join":
                t_name = _field(cur, "NAME", "").strip()
                flag_var = f"__th_{t_name}_done"
                timeout_str = _field(cur, "TIMEOUT", "0")
                try:
                    timeout = float(timeout_str)
                except ValueError:
                    timeout = 0.0
                max_iter = min(100, max(5, int(round(timeout / 0.05)))) if timeout > 0 else 50
                w_elem = ET.Element("block", {"type": "knex_while"})
                c_field = ET.SubElement(w_elem, "field", {"name": "CONDITION"})
                c_field.text = f"{flag_var} != 1"
                m_field = ET.SubElement(w_elem, "field", {"name": "MAX_ITERATIONS"})
                m_field.text = str(max_iter)
                s_stmt = ET.SubElement(w_elem, "statement", {"name": "DO"})
                wait_elem = ET.SubElement(s_stmt, "block", {"type": "knex_wait"})
                sec_field = ET.SubElement(wait_elem, "field", {"name": "SECONDS"})
                sec_field.text = "0.05"
                expanded.append(w_elem)
            elif t == "controls_if":
                expanded.append(_desugar_controls_if(cur))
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

    charts: list[_MultiChartSpec] = []
    # Main thread
    main_blocks = expand_chain(_first_statement_block(start_block, "DO"), 0)
    charts.append(_MultiChartSpec("MainThread", True, main_blocks))

    # Background threads
    for t_block in thread_defs:
        t_name = _field(t_block, "NAME", f"thread_{len(charts)}").strip()
        t_blocks = expand_chain(_first_statement_block(t_block, "DO"), 0)
        if not t_blocks:
            raise ValueError(f"Thread '{t_name}' needs at least one command.")
        charts.append(_MultiChartSpec(t_name, True, t_blocks))

    # Procedures
    for p_block in proc_defs:
        p_name = _field(p_block, "NAME", "").strip()
        p_blocks = expand_chain(_first_statement_block(p_block, "DO"), 0)
        if not p_blocks:
            raise ValueError(f"Procedure '{p_name}' needs at least one command.")
        charts.append(_MultiChartSpec(p_name, False, p_blocks))

    # Detect joined threads across all block definitions
    joined_threads: set[str] = set()
    for root_block in [start_block] + thread_defs + proc_defs:
        for b in root_block.iter():
            if _local_name(b.tag) == "block" and b.get("type") == "knex_thread_join":
                jt = _field(b, "NAME", "").strip()
                if jt:
                    joined_threads.add(jt)

    if joined_threads:
        known_threads = {c.name for c in charts if c.is_thread and c.name != "MainThread"}
        for jt in joined_threads:
            if jt not in known_threads:
                raise ValueError(
                    f"Thread '{jt}' not found for join (available threads: {', '.join(sorted(known_threads)) or 'none'})."
                )

        # Inject completion flag at the end of each joined thread
        for c in charts:
            if c.name in joined_threads:
                done_elem = ET.Element("block", {"type": "knex_variable_set"})
                f_name = ET.SubElement(done_elem, "field", {"name": "NAME"})
                f_name.text = f"__th_{c.name}_done"
                f_val = ET.SubElement(done_elem, "field", {"name": "VALUE"})
                f_val.text = "1"
                c.blocks.append(done_elem)

        # Inject initialization of flag at the beginning of MainThread
        for jt in sorted(joined_threads):
            init_elem = ET.Element("block", {"type": "knex_variable_set"})
            f_name = ET.SubElement(init_elem, "field", {"name": "NAME"})
            f_name.text = f"__th_{jt}_done"
            f_val = ET.SubElement(init_elem, "field", {"name": "VALUE"})
            f_val.text = "0"
            charts[0].blocks.insert(0, init_elem)

    all_blocks: list[ET.Element] = []
    def collect(b_list: list[ET.Element]) -> None:
        for b in b_list:
            all_blocks.append(b)
            for stmt in [c for c in b if _local_name(c.tag) == "statement"]:
                bl = [c for c in stmt if _local_name(c.tag) == "block"]
                if bl:
                    collect(expand_chain(bl[0], 1))
    for c in charts:
        collect(c.blocks)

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
        elif btype in ("knex_output_value", "knex_beacon"):
            ch, _ = _compile_output_value(b)
            _register_required_output(required_outputs, ch)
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

    def compile_condition_tree(
        node: dict[str, Any],
        true_entry: _WhileFlowItem,
        false_entry: _WhileFlowItem,
    ) -> _WhileFlowItem:
        nonlocal current_id
        op_map = {"==": 0, "!=": 1, ">": 2, ">=": 3, "<": 4, "<=": 5}
        if node["type"] == "compare":
            item = _WhileFlowItem("decision", current_id)
            current_id += 1
            op = node["op"]
            pcode = bytearray(b"\x0e")
            pcode.extend(item.id.to_bytes(2, "big"))
            pcode.append(op_map[op])
            if node.get("sensor_id", 0) in (1, 3):
                sid = node["sensor_id"]
                sport = node["sensor_port"]
                required_sensors[sport] = sid
                if sid == 1:
                    pcode.extend(bytes((8, (sport - 1), 16)))
                elif sid == 3:
                    pcode.extend(bytes((8, 0x60 | (sport - 1), 16)))
                pcode.extend(_compile_expression(node["right"], "Condition right expression", variables=var_map, required_sensors=required_sensors))
            else:
                pcode.extend(_compile_expression(node["left"], "Condition left expression", variables=var_map, required_sensors=required_sensors))
                pcode.extend(_compile_expression(node["right"], "Condition right expression", variables=var_map, required_sensors=required_sensors))
            item.pcode = pcode
            item.next1 = true_entry
            item.next2 = false_entry
            items_list.append(item)
            return item
        elif node["type"] == "and":
            r_entry = compile_condition_tree(node["right"], true_entry, false_entry)
            return compile_condition_tree(node["left"], r_entry, false_entry)
        elif node["type"] == "or":
            r_entry = compile_condition_tree(node["right"], true_entry, false_entry)
            return compile_condition_tree(node["left"], true_entry, r_entry)
        raise ValueError(f"Unknown condition node: {node}")

    def build_chain(
        chain_blocks: list[ET.Element],
        cont: _WhileFlowItem,
        depth: int = 0,
        loop_ctx: dict[str, Any] | None = None,
    ) -> _WhileFlowItem:
        nonlocal current_id
        entry = cont
        for b in reversed(chain_blocks):
            btype = b.get("type")
            if btype == "knex_loop_break":
                if loop_ctx is None:
                    raise ValueError("break_loop cannot be used outside an infinite loop.")
                item = _WhileFlowItem("break", current_id)
                current_id += 1
                item.pcode = bytearray(b"\x0c") + item.id.to_bytes(2, "big") + b"\x07\x00\x00\x00\x00\x10"
                item.next1 = loop_ctx["exit"]
                items_list.append(item)
                entry = item
            elif btype == "knex_loop_continue":
                if loop_ctx is None:
                    raise ValueError("continue_loop cannot be used outside an infinite loop.")
                item = _WhileFlowItem("continue", current_id)
                current_id += 1
                item.pcode = bytearray(b"\x0c") + item.id.to_bytes(2, "big") + b"\x07\x00\x00\x00\x00\x10"
                item.next1 = loop_ctx["header"]
                items_list.append(item)
                entry = item
            elif btype == "knex_stop_thread":
                item = _WhileFlowItem("stop_thread", current_id)
                current_id += 1
                item.pcode = bytearray(b"\x03") + item.id.to_bytes(2, "big")
                items_list.append(item)
                entry = item
            elif btype == "knex_stop_all_threads":
                item = _WhileFlowItem("stop_all_threads", current_id)
                current_id += 1
                item.pcode = bytearray(b"\x04") + item.id.to_bytes(2, "big")
                items_list.append(item)
                entry = item
            elif btype == "knex_procedure_return":
                item = _WhileFlowItem("return", current_id)
                current_id += 1
                item.pcode = bytearray(b"\x06") + item.id.to_bytes(2, "big")
                items_list.append(item)
                entry = item
            elif btype == "knex_procedure_call":
                item = _WhileFlowItem("proc_call", current_id)
                current_id += 1
                target_proc = _field(b, "NAME", "").strip()
                times_expr = _field(b, "TIMES", "1").strip() or "1"
                pcode = bytearray(b"\x05") + item.id.to_bytes(2, "big")
                fixup_offset = len(pcode)
                pcode.extend(b"\x00\x00")
                pcode.extend(_compile_expression(times_expr, "Procedure call count", 1, 100, variables=var_map))
                item.pcode = pcode
                item.proc_call_fixup = (target_proc, fixup_offset)
                item.next1 = entry
                items_list.append(item)
                entry = item
            elif btype == "knex_wait":
                item = _WhileFlowItem("wait", current_id)
                current_id += 1
                sec = _field(b, "SECONDS", "1")
                pcode = bytearray(b"\x0c")
                pcode.extend(item.id.to_bytes(2, "big"))
                pcode.extend(_compile_expression(sec, "Wait duration", 0, 60, variables=var_map, required_sensors=required_sensors))
                item.pcode = pcode
                item.next1 = entry
                items_list.append(item)
                entry = item
            elif btype == "knex_motor_run":
                m_name = _field(b, "MOTOR", "A")
                m_idx = ("A", "B", "C", "D").index(m_name)
                d_name = _field(b, "DIRECTION", "fwd")
                direction = 1 if d_name == "fwd" else 2
                speed = _field(b, "SPEED", "40")
                item = _WhileFlowItem("motor", current_id)
                current_id += 1
                pcode = bytearray(b"\x09")
                pcode.extend(item.id.to_bytes(2, "big"))
                pcode.append(1)
                pcode.extend(_compile_simple_number("0", "Motor action", 0, 0))
                pcode.extend(b"\x00\x01")
                pcode.extend(bytes((m_idx, direction)))
                pcode.extend(_compile_simple_number(speed, "Motor speed", 1, 100))
                item.pcode = pcode
                item.next1 = entry
                items_list.append(item)
                entry = item
            elif btype == "knex_motor_rotations":
                m_name = _field(b, "MOTOR", "A")
                m_idx = ("A", "B", "C", "D").index(m_name)
                d_name = _field(b, "DIRECTION", "fwd")
                direction = 1 if d_name == "fwd" else 2
                speed = _field(b, "SPEED", "40")
                rotations = _field(b, "ROTATIONS", "1")
                item = _WhileFlowItem("motor", current_id)
                current_id += 1
                action = 3
                act_expr = rotations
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
                    _compile_expression(
                        rot_expr,
                        "Motor rotations" if is_rot else "Motor action",
                        0.1 if is_rot else 0,
                        1000 if is_rot else 0,
                        variables=var_map,
                        required_sensors=required_sensors,
                    )
                )
                wait_mask = sum(1 << m for m, _, _ in selected_motors) if is_rot else 0
                pcode.extend(bytes((wait_mask, len(selected_motors))))
                for m_idx, direction, speed in selected_motors:
                    pcode.extend(bytes((m_idx, direction)))
                    pcode.extend(_compile_expression(speed, "Motor speed", 1, 100, variables=var_map, required_sensors=required_sensors))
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
                    sub_ctx = {"exit": loop_exit, "header": next_iter_entry}
                    body_entry = build_chain(do_blocks, next_iter_entry, depth + 1, loop_ctx=sub_ctx)
                    next_iter_entry = compile_condition_tree(cond_tree, body_entry, loop_exit)
                    if len(items_list) > 250:
                        raise ValueError("Bounded while expansion exceeds 250 native flowchart items; reduce the loop maximum or body size.")
                entry = next_iter_entry
            elif btype == "knex_loop_forever":
                do_head = _first_statement_block(b, "DO")
                body_blocks = expand_chain(do_head, depth + 1) if do_head is not None else []
                if not body_blocks:
                    raise ValueError("Infinite loops need at least one command in the loop body.")
                loop_header = _WhileFlowItem("loop_header", current_id)
                current_id += 1
                loop_header.pcode = bytearray(b"\x0c") + loop_header.id.to_bytes(2, "big") + b"\x07\x00\x00\x00\x00\x10"
                items_list.append(loop_header)
                loop_exit = entry
                loop_goto = _WhileFlowItem("goto", current_id)
                current_id += 1
                loop_goto.pcode = bytearray(b"\x0c") + loop_goto.id.to_bytes(2, "big") + b"\x07\x00\x00\x00\x00\x10"
                loop_goto.next1 = loop_header
                items_list.append(loop_goto)
                body_entry = build_chain(body_blocks, cont=loop_goto, depth=depth + 1, loop_ctx={"header": loop_header, "exit": loop_exit})
                loop_header.next1 = body_entry
                entry = loop_header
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
            elif btype in ("knex_output_value", "knex_beacon"):
                ch, val = _compile_output_value(b)
                item = _WhileFlowItem("output", current_id)
                current_id += 1
                pcode = bytearray(b"\x08")
                pcode.extend(item.id.to_bytes(2, "big"))
                pcode.extend(_encode_output_bytes(ch, val))
                item.pcode = pcode
                item.next1 = entry
                items_list.append(item)
                entry = item
            elif btype == "knex_display_clear":
                item = _WhileFlowItem("display", current_id)
                current_id += 1
                pcode = bytearray(b"\x0f")
                pcode.extend(item.id.to_bytes(2, "big"))
                pcode.append(0)
                item.pcode = pcode
                item.next1 = entry
                items_list.append(item)
                entry = item
            elif btype == "knex_display_text":
                line, dtext = _compile_display_text(b)
                item = _WhileFlowItem("display", current_id)
                current_id += 1
                pcode = bytearray(b"\x0f")
                pcode.extend(item.id.to_bytes(2, "big"))
                pcode.extend(_compile_display_text_bytes(line, dtext))
                item.pcode = pcode
                item.next1 = entry
                items_list.append(item)
                entry = item
            elif btype == "knex_display_image":
                sel = _compile_display_image(b)
                item = _WhileFlowItem("image", current_id)
                current_id += 1
                pcode = bytearray(b"\x0b")
                pcode.extend(item.id.to_bytes(2, "big"))
                pcode.append(sel)
                item.pcode = pcode
                item.next1 = entry
                items_list.append(item)
                entry = item
            elif btype in ("knex_sound_output", "knex_play_sound", "knex_stop_sound", "knex_audio_cue", "knex_voice_say"):
                s_idx, s_act, s_vol = _compile_sound_block(b)
                item = _WhileFlowItem("sound", current_id)
                current_id += 1
                pcode = bytearray(b"\x0a")
                pcode.extend(item.id.to_bytes(2, "big"))
                pcode.extend(bytes((s_idx, s_act, s_vol)))
                item.pcode = pcode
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
            elif btype in ("knex_sensor_led", "knex_sensor_gain"):
                pass
            else:
                raise ValueError(f'Block "{btype}" is not supported yet.')
        return entry

    # Build charts
    for chart in charts:
        if chart.is_thread:
            start_item = _WhileFlowItem("start", current_id)
            current_id += 1
            start_item.pcode = bytearray(b"\x01") + start_item.id.to_bytes(2, "big")
            items_list.append(start_item)

            stop_item = _WhileFlowItem("stop", current_id)
            current_id += 1
            stop_item.pcode = bytearray(b"\x03") + stop_item.id.to_bytes(2, "big")
            items_list.append(stop_item)
        else:
            start_item = _WhileFlowItem("proc_start", current_id)
            current_id += 1
            start_item.pcode = bytearray(b"\x02") + start_item.id.to_bytes(2, "big")
            items_list.append(start_item)

            stop_item = _WhileFlowItem("proc_return", current_id)
            current_id += 1
            stop_item.pcode = bytearray(b"\x06") + stop_item.id.to_bytes(2, "big")
            items_list.append(stop_item)

        chart.start_item = start_item
        chart.stop_item = stop_item

        continuation = stop_item
        if chart.is_thread:
            has_motor = any(b.get("type") in ("knex_motor_run", "knex_motor_rotations", "knex_motor_pair") for b in chart.blocks)
            last_b = chart.blocks[-1] if chart.blocks else None
            last_stop_all = last_b is not None and ((last_b.get("type") == "knex_stop_motors" and _field(last_b, "MOTOR", "") == "all") or last_b.get("type") == "knex_stop_all_threads")
            if has_motor and not last_stop_all:
                safe_stop = _WhileFlowItem("stop_motors", current_id)
                current_id += 1
                pcode = bytearray(b"\x09") + safe_stop.id.to_bytes(2, "big") + b"\x01"
                pcode.extend(_compile_simple_number("0", "Motor action", 0, 0))
                pcode.extend(b"\x00\x04")
                for m_idx in range(4):
                    pcode.extend(bytes((m_idx, 0)))
                    pcode.extend(_compile_simple_number("0", "Motor power", 0, 0))
                safe_stop.pcode = pcode
                safe_stop.next1 = stop_item
                items_list.append(safe_stop)
                continuation = safe_stop

        start_item.next1 = build_chain(chart.blocks, continuation)

    code = bytearray()
    decision_gotos: list[_WhileFlowItem] = []
    thread_entry_addresses: list[int] = []
    proc_entry_addresses: dict[str, int] = {}

    def compile_small_chain(start_node: _WhileFlowItem) -> None:
        cur: _WhileFlowItem | None = start_node
        while cur is not None:
            if cur.address != 0:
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
                if alt_node.address == 0:
                    decision_gotos.append(alt_node)
            if cur.kind in ("goto", "break", "continue"):
                if next_node is not None:
                    cur.fixups.append((next_node, (PROGRAM_HEADER_LENGTH + len(code)) - cur.address))
                    code.extend(b"\x00\x00")
                    code[cur.address - PROGRAM_HEADER_LENGTH] |= 0x80
                    if next_node.address == 0:
                        decision_gotos.append(next_node)
                next_node = None
            elif cur.kind in ("stop_thread", "stop_all_threads", "proc_return", "return"):
                next_node = None
            elif next_node is not None and next_node.address != 0:
                cur.fixups.append((next_node, (PROGRAM_HEADER_LENGTH + len(code)) - cur.address))
                code.extend(b"\x00\x00")
                code[cur.address - PROGRAM_HEADER_LENGTH] |= 0x80
                next_node = None
            cur = next_node

    for chart in charts:
        assert chart.start_item is not None
        if chart.is_thread:
            thread_entry_addresses.append(PROGRAM_HEADER_LENGTH + len(code))
        else:
            proc_entry_addresses[chart.name] = PROGRAM_HEADER_LENGTH + len(code)

        compile_small_chain(chart.start_item)
        while decision_gotos:
            next_chain = decision_gotos.pop(0)
            if next_chain.address != 0:
                continue
            compile_small_chain(next_chain)

    for it in items_list:
        for target, offset in it.fixups:
            target_addr = target.address
            pos = (it.address - PROGRAM_HEADER_LENGTH) + offset
            code[pos : pos + 2] = target_addr.to_bytes(2, "big")
        if hasattr(it, "proc_call_fixup"):
            target_name, offset = it.proc_call_fixup
            if target_name not in proc_entry_addresses:
                raise ValueError(f"Procedure '{target_name}' is not defined.")
            target_addr = proc_entry_addresses[target_name]
            pos = (it.address - PROGRAM_HEADER_LENGTH) + offset
            code[pos : pos + 2] = target_addr.to_bytes(2, "big")

    return _build_program_manifest(
        program_name=program_name,
        compiler_label="knexflow-python (multithread)",
        timestamp=timestamp,
        code=code,
        required_motors=required_motors,
        required_outputs=required_outputs,
        required_sensors=required_sensors,
        configured_sensor_leds=configured_sensor_leds,
        configured_sensor_gains=configured_sensor_gains,
        thread_entry_addresses=thread_entry_addresses,
    )


