"""Blockly XML AST helpers, primitive block encoders, and program header builder."""

from __future__ import annotations

import base64
import math
import re
import xml.etree.ElementTree as ET
from datetime import datetime
from typing import Any

from .packages import CONTROL_PROGRAM_CAPACITY, IMAGE_AREA_CAPACITY

PROGRAM_HEADER_LENGTH = 136
MAX_WORKSPACE_XML_LENGTH = 1_048_576
MAX_COMPILER_NAME_LENGTH = 25
SUPPORTED_BLOCKS = (
    "knex_motor_run",
    "knex_motor_rotations",
    "knex_motor_pair",
    "knex_wait",
    "knex_repeat",
    "knex_stop_motors",
    "knex_output_value",
    "knex_sensor_led",
    "knex_sensor_gain",
    "knex_display_text",
    "knex_display_clear",
    "knex_display_image",
    "knex_while",
    "knex_procedure_call",
    "knex_procedure_def",
)

OUTPUT_COLORS = {
    "off": 0,
    "red": 1,
    "green": 4,
    "yellow": 5,
    "notset": 128,
}


def _normalize_stop_target(raw_target: str) -> str:
    clean = (raw_target or "all").strip()
    if clean.lower() == "all":
        return "all"
    upper = clean.upper()
    if upper in ("A", "B", "C", "D"):
        return upper
    raise ValueError("Stop motor target must be all, A, B, C, or D.")


def _compile_sensor_port(block: ET.Element) -> int:
    port_text = _field(block, "PORT", "1")
    try:
        port = int(port_text)
    except ValueError as error:
        raise ValueError("Sensor port must be 1, 2, 3, 4, 5, or 6.") from error
    if port < 1 or port > 6:
        raise ValueError("Sensor port must be 1, 2, 3, 4, 5, or 6.")
    return port


def _compile_sensor_led(block: ET.Element) -> tuple[int, bool]:
    port = _compile_sensor_port(block)
    state = _field(block, "STATE", "OFF").upper()
    if state not in ("ON", "OFF"):
        raise ValueError("Sensor LED state must be ON or OFF.")
    return port, state == "ON"


def _compile_sensor_gain(block: ET.Element) -> tuple[int, int]:
    port = _compile_sensor_port(block)
    gain_text = _field(block, "GAIN", "0")
    try:
        gain = int(gain_text)
    except ValueError as error:
        raise ValueError("Sensor gain must be 0, 1, or 2.") from error
    if gain not in (0, 1, 2):
        raise ValueError("Sensor gain must be 0, 1, or 2.")
    return port, gain


def _compile_display_text(block: ET.Element) -> tuple[int, str]:
    line_text = _field(block, "LINE", "0")
    try:
        line = int(line_text)
    except ValueError as error:
        raise ValueError("LCD line must be 0, 1, 2, or 3.") from error
    if line not in (0, 1, 2, 3):
        raise ValueError("LCD line must be 0, 1, 2, or 3.")
    text = _field(block, "TEXT", "")
    if len(text) > 120 or re.search(r"[\x00-\x1f]", text):
        raise ValueError(
            "LCD text must be 120 characters or fewer and cannot contain control characters."
        )
    return line, text


def _compile_display_text_bytes(line: int, text: str) -> bytes:
    payload = bytearray([0x04])
    for idx in range(4):
        if idx == line:
            payload.append(1)
            payload.append((len(text) & 0xFF) | 0x80)
            payload.extend(text.encode("utf-16-be"))
        else:
            payload.append(0)
    return bytes(payload)


def _compile_display_image(block: ET.Element) -> int:
    idx_str = _field(block, "IMAGE_INDEX", "0").strip().lower()
    if idx_str in ("clear", "255"):
        return 0xFF
    from .image import NAMED_IMAGE_PRESETS
    if idx_str in NAMED_IMAGE_PRESETS:
        return NAMED_IMAGE_PRESETS[idx_str]
    try:
        val = int(idx_str)
    except ValueError as error:
        raise ValueError(
            f"Image index must be an integer from 0 to 31, a named expression (e.g. 'neutral', 'happy', 'blink', 'alert'), or 'clear', got {idx_str!r}."
        ) from error
    if not (0 <= val <= 31):
        raise ValueError(f"Image index must be between 0 and 31, got {val}.")
    return val


def _compile_sound_block(block: ET.Element) -> tuple[int, int, int]:
    btype = block.get("type")
    if btype == "knex_stop_sound":
        return 0, 3, 0
    if btype in ("knex_audio_cue", "knex_voice_say"):
        wait_val = _field(block, "WAIT", "TRUE").strip().upper()
        s_act = 0 if wait_val in ("FALSE", "0", "NOWAIT", "ONCE") else 1
        s_vol = int(_field(block, "VOLUME", "100"))
        sound_field = _field(block, "SOUND_INDEX", "") or _field(block, "SOUND_ID", "0")
        try:
            s_idx = int(sound_field)
        except (ValueError, TypeError):
            s_idx = 0
        return s_idx, s_act, s_vol
    sound_field = _field(block, "SOUND_INDEX", "") or _field(block, "SOUND_ID", "0")
    try:
        s_idx = int(sound_field)
    except ValueError as error:
        raise ValueError(f"Sound ID must be an integer from 0 to 255, got {sound_field!r}.") from error
    if not (0 <= s_idx <= 255):
        raise ValueError(f"Sound ID must be between 0 and 255, got {s_idx}.")
    s_act = int(_field(block, "ACTION", "1"))
    s_vol = int(_field(block, "VOLUME", "100"))
    return s_idx, s_act, s_vol


def _compile_output_value(block: ET.Element) -> tuple[int, int]:
    if block.get("type") == "knex_beacon":
        raw = _field(block, "VALUE", _field(block, "COLOR", "green")).strip().lower()
        val_name = {"ok": "green", "caution": "yellow", "alert": "red", "off": "off"}.get(raw, raw)
        if val_name not in ("off", "red", "green", "yellow"):
            raise ValueError("Beacon value must be off, red, green, yellow, ok, caution, or alert.")
        return 2, OUTPUT_COLORS[val_name]
    output_text = _field(block, "OUTPUT", "0")
    try:
        output_channel = int(output_text)
    except ValueError as error:
        raise ValueError("Output channel must be 0 or 1.") from error
    if output_channel not in (0, 1):
        raise ValueError("Output channel must be 0 or 1.")
    value_text = _field(block, "VALUE", "off").lower()
    if value_text not in OUTPUT_COLORS:
        raise ValueError("Output value must be off, red, green, yellow, or notset.")
    return output_channel, OUTPUT_COLORS[value_text]


def _register_required_output(required_outputs: set[int], channel: int) -> None:
    """Record required TriLED output channels (channel 2 indicates dual-channel beacon)."""
    if channel == 2:
        required_outputs.update((0, 1))
    else:
        required_outputs.add(channel)


def _encode_output_bytes(channel: int, val: int) -> bytes:
    """Encode 2-byte SET_OUTPUTS (0x08) payload for single-channel or dual-channel beacon."""
    if channel == 2:
        return bytes((val, val))
    return bytes((val, 128)) if channel == 0 else bytes((128, val))


def _local_name(tag: str) -> str:
    return tag.rsplit("}", 1)[-1]


def _children(element: ET.Element, name: str) -> list[ET.Element]:
    return [child for child in element if _local_name(child.tag) == name]


def _field(block: ET.Element, name: str, default: str) -> str:
    for field in _children(block, "field"):
        if field.get("name") == name:
            return (field.text or "").strip()
    return default


def _first_statement_block(block: ET.Element, name: str) -> ET.Element | None:
    statements = [
        item for item in block
        if _local_name(item.tag) in ("statement", "value") and item.get("name") == name
    ]
    if len(statements) > 1:
        raise ValueError(f'Block has more than one "{name}" input.')
    if not statements:
        return None
    nested_blocks = [
        item for item in statements[0]
        if _local_name(item.tag) in ("block", "shadow")
    ]
    if len(nested_blocks) > 1:
        raise ValueError(f'Block input "{name}" contains multiple blocks.')
    return nested_blocks[0] if nested_blocks else None


def _first_value_block(block: ET.Element, name: str) -> ET.Element | None:
    values = [
        item for item in block
        if _local_name(item.tag) == "value" and item.get("name") == name
    ]
    if not values:
        return None
    real_blocks = [item for item in values[0] if _local_name(item.tag) == "block"]
    if real_blocks:
        return real_blocks[0]
    shadow_blocks = [item for item in values[0] if _local_name(item.tag) == "shadow"]
    return shadow_blocks[0] if shadow_blocks else None


_LOGIC_COMPARE_OPS = {
    "EQ": "==",
    "NEQ": "!=",
    "LT": "<",
    "LTE": "<=",
    "GT": ">",
    "GTE": ">=",
}

_MATH_ARITH_OPS = {
    "ADD": "+",
    "MINUS": "-",
    "MULTIPLY": "*",
    "DIVIDE": "/",
}


def _value_block_to_expr(val_block: ET.Element | None, *, as_condition: bool = False) -> str:
    if val_block is None:
        return "1 == 0" if as_condition else "0"
    btype = val_block.get("type", "")
    if btype == "logic_compare":
        op = _LOGIC_COMPARE_OPS.get(_field(val_block, "OP", "EQ"), "==")
        left = _value_block_to_expr(_first_value_block(val_block, "A"), as_condition=False)
        right = _value_block_to_expr(_first_value_block(val_block, "B"), as_condition=False)
        return f"{left} {op} {right}"
    if btype == "logic_operation":
        op = "and" if _field(val_block, "OP", "AND").upper() == "AND" else "or"
        left = _value_block_to_expr(_first_value_block(val_block, "A"), as_condition=True)
        right = _value_block_to_expr(_first_value_block(val_block, "B"), as_condition=True)
        return f"({left}) {op} ({right})"
    if btype == "logic_negate":
        inner = _value_block_to_expr(_first_value_block(val_block, "BOOL"), as_condition=True)
        return f"not ({inner})"
    if btype == "logic_boolean":
        is_true = _field(val_block, "BOOL", "TRUE").upper() == "TRUE"
        if as_condition:
            return "1 == 1" if is_true else "1 == 0"
        return "1" if is_true else "0"

    if btype == "math_number":
        expr = _field(val_block, "NUM", "0") or "0"
    elif btype == "math_arithmetic":
        op = _MATH_ARITH_OPS.get(_field(val_block, "OP", "ADD"))
        if op is None:
            raise ValueError(f'Unsupported math operator "{_field(val_block, "OP", "")}" in controls_if.')
        left = _value_block_to_expr(_first_value_block(val_block, "A"), as_condition=False)
        right = _value_block_to_expr(_first_value_block(val_block, "B"), as_condition=False)
        expr = f"({left} {op} {right})"
    elif btype == "variables_get":
        expr = _field(val_block, "VAR", "x") or "x"
    elif btype == "knex_button_value":
        expr = f"button({_field(val_block, 'PORT', '1')})"
    elif btype == "knex_sensor_value":
        expr = f"distance({_field(val_block, 'PORT', '1')})"
    elif btype == "knex_light_value":
        ch = _field(val_block, "CHANNEL", "light").lower()
        expr = f"{ch}({_field(val_block, 'PORT', '1')})"
    elif btype == "knex_timer_value":
        expr = "timer()"
    elif btype == "knex_random_value":
        expr = "random()"
    else:
        raise ValueError(f'Unsupported value block "{btype}" inside "controls_if".')

    return f"{expr} != 0" if as_condition else expr


def _desugar_controls_if(block: ET.Element) -> ET.Element:
    indices: set[int] = set()
    for child in block:
        tag = _local_name(child.tag)
        name = child.get("name", "")
        if tag == "value" and name.startswith("IF") and name[2:].isdigit():
            indices.add(int(name[2:]))
        elif tag == "statement" and name.startswith("DO") and name[2:].isdigit():
            indices.add(int(name[2:]))
    sorted_indices = sorted(indices) if indices else [0]

    else_head = _first_statement_block(block, "ELSE")
    current_else: ET.Element | None = else_head

    for idx in reversed(sorted_indices):
        if_val = _first_value_block(block, f"IF{idx}")
        if if_val is None:
            raise ValueError(f'Block "controls_if" is missing a condition in IF{idx}.')
        cond_str = _value_block_to_expr(if_val, as_condition=True)

        if_node = ET.Element("block", {"type": "knex_if_condition"})
        cond_field = ET.SubElement(if_node, "field", {"name": "CONDITION"})
        cond_field.text = cond_str

        do_head = _first_statement_block(block, f"DO{idx}")
        if do_head is not None:
            then_stmt = ET.SubElement(if_node, "statement", {"name": "THEN"})
            then_stmt.append(do_head)

        if current_else is not None:
            else_stmt = ET.SubElement(if_node, "statement", {"name": "ELSE"})
            else_stmt.append(current_else)

        current_else = if_node

    assert current_else is not None
    return current_else


def _expand_navigation_block(
    cur: ET.Element,
    context: dict[str, Any] | None = None,
) -> ET.Element | list[ET.Element] | None:
    btype = cur.get("type")
    if btype == "knex_image_bank":
        return None
    if btype == "knex_drivetrain_config":
        if context is not None:
            context["left"] = _field(cur, "LEFT", "A").strip().upper()
            context["right"] = _field(cur, "RIGHT", "B").strip().upper()
            try:
                context["wheel_diameter"] = float(_field(cur, "WHEEL_DIAMETER", "54.0"))
            except (ValueError, TypeError):
                context["wheel_diameter"] = 54.0
            try:
                context["track_width"] = float(_field(cur, "TRACK_WIDTH", "135.0"))
            except (ValueError, TypeError):
                context["track_width"] = 135.0
        return None
    elif btype == "knex_drive_distance":
        left_m = context.get("left", "A") if context else "A"
        right_m = context.get("right", "B") if context else "B"
        wheel_dia_cm = (context.get("wheel_diameter", 54.0) if context else 54.0) / 10.0
        direction = _field(cur, "DIRECTION", "forward").strip().lower()
        try:
            dist_val = float(_field(cur, "DISTANCE", "20"))
        except (ValueError, TypeError):
            dist_val = 20.0
        unit = _field(cur, "UNIT", "cm").strip().lower()
        speed = _field(cur, "SPEED", "40")
        if unit == "mm":
            dist_cm = dist_val / 10.0
        elif unit in ("inches", "in"):
            dist_cm = dist_val * 2.54
        else:
            dist_cm = dist_val
        rotations = max(0.01, dist_cm / (math.pi * wheel_dia_cm))
        dir_field = "fwd" if direction in ("forward", "fwd") else "rev"
        pair_block = ET.Element("block", {"type": "knex_motor_pair"})
        for k, v in [
            ("MOTOR1", left_m), ("DIRECTION1", dir_field), ("SPEED1", speed),
            ("MOTOR2", right_m), ("DIRECTION2", dir_field), ("SPEED2", speed),
            ("ACTION", "rotations"), ("ROTATIONS", f"{rotations:.3f}"),
        ]:
            f = ET.SubElement(pair_block, "field", {"name": k})
            f.text = v
        return pair_block
    elif btype == "knex_navigate_waypoint":
        from .navigation import plan_waypoint_maneuvers
        left_m = context.get("left", "A") if context else "A"
        right_m = context.get("right", "B") if context else "B"
        wheel_dia_cm = (context.get("wheel_diameter", 54.0) if context else 54.0) / 10.0
        wheel_dia_mm = context.get("wheel_diameter", 54.0) if context else 54.0
        track_w_mm = context.get("track_width", 135.0) if context else 135.0
        try:
            x_val = float(_field(cur, "X", "50"))
        except (ValueError, TypeError):
            x_val = 50.0
        try:
            y_val = float(_field(cur, "Y", "30"))
        except (ValueError, TypeError):
            y_val = 30.0
        speed = _field(cur, "SPEED", "40")
        maneuvers = plan_waypoint_maneuvers([(x_val, y_val)], start_pose=(0.0, 0.0, 0.0))
        blocks = []
        for action, val in maneuvers:
            if action == "turn":
                direction = "right" if val >= 0 else "left"
                deg_val = abs(val)
                is_right = direction == "right"
                rotations = max(0.01, (deg_val / 360.0) * (track_w_mm / wheel_dia_mm))
                dir1 = "fwd" if is_right else "rev"
                dir2 = "rev" if is_right else "fwd"
                pb = ET.Element("block", {"type": "knex_motor_pair"})
                for k, v in [
                    ("MOTOR1", left_m), ("DIRECTION1", dir1), ("SPEED1", "35"),
                    ("MOTOR2", right_m), ("DIRECTION2", dir2), ("SPEED2", "35"),
                    ("ACTION", "rotations"), ("ROTATIONS", f"{rotations:.3f}"),
                ]:
                    f = ET.SubElement(pb, "field", {"name": k})
                    f.text = v
                blocks.append(pb)
            elif action == "drive":
                rotations = max(0.01, val / (math.pi * wheel_dia_cm))
                pb = ET.Element("block", {"type": "knex_motor_pair"})
                for k, v in [
                    ("MOTOR1", left_m), ("DIRECTION1", "fwd"), ("SPEED1", speed),
                    ("MOTOR2", right_m), ("DIRECTION2", "fwd"), ("SPEED2", speed),
                    ("ACTION", "rotations"), ("ROTATIONS", f"{rotations:.3f}"),
                ]:
                    f = ET.SubElement(pb, "field", {"name": k})
                    f.text = v
                blocks.append(pb)
        return blocks
    elif btype == "knex_turn_degrees":
        left_m = context.get("left", "A") if context else "A"
        right_m = context.get("right", "B") if context else "B"
        wheel_dia_mm = context.get("wheel_diameter", 54.0) if context else 54.0
        track_w_mm = context.get("track_width", 135.0) if context else 135.0
        direction = _field(cur, "DIRECTION", "right").strip().lower()
        try:
            deg_val = float(_field(cur, "DEGREES", "90"))
        except (ValueError, TypeError):
            deg_val = 90.0
        speed = _field(cur, "SPEED", "35")
        is_right = direction in ("right", "cw")
        rotations = max(0.01, (deg_val / 360.0) * (track_w_mm / wheel_dia_mm))
        dir1 = "fwd" if is_right else "rev"
        dir2 = "rev" if is_right else "fwd"
        pair_block = ET.Element("block", {"type": "knex_motor_pair"})
        for k, v in [
            ("MOTOR1", left_m), ("DIRECTION1", dir1), ("SPEED1", speed),
            ("MOTOR2", right_m), ("DIRECTION2", dir2), ("SPEED2", speed),
            ("ACTION", "rotations"), ("ROTATIONS", f"{rotations:.3f}"),
        ]:
            f = ET.SubElement(pair_block, "field", {"name": k})
            f.text = v
        return pair_block
    elif btype in ("knex_play_synth", "knex_synth_effect", "knex_synth_custom"):
        vol = _field(cur, "VOLUME", "100")
        sound_block = ET.Element("block", {"type": "knex_sound_output"})
        for k, v in [("SOUND_INDEX", "0"), ("ACTION", "1"), ("VOLUME", vol)]:
            f = ET.SubElement(sound_block, "field", {"name": k})
            f.text = v
        return sound_block
    elif btype in ("knex_play_note", "knex_tone"):
        dur = _field(cur, "DURATION", "0.5")
        wait_block = ET.Element("block", {"type": "knex_wait"})
        f = ET.SubElement(wait_block, "field", {"name": "SECONDS"})
        f.text = dur
        return wait_block
    elif btype == "knex_play_melody":
        vol = _field(cur, "VOLUME", "100")
        sound_block = ET.Element("block", {"type": "knex_sound_output"})
        for k, v in [("SOUND_INDEX", "0"), ("ACTION", "1"), ("VOLUME", vol)]:
            f = ET.SubElement(sound_block, "field", {"name": k})
            f.text = v
        return sound_block
    elif btype in ("knex_audio_cue", "knex_voice_say"):
        vol = _field(cur, "VOLUME", "100")
        wait_val = _field(cur, "WAIT", "TRUE").strip().upper()
        act = "0" if wait_val in ("FALSE", "0", "NOWAIT", "ONCE") else "1"
        sound_block = ET.Element("block", {"type": "knex_sound_output"})
        for k, v in [("SOUND_INDEX", "0"), ("ACTION", act), ("VOLUME", vol)]:
            f = ET.SubElement(sound_block, "field", {"name": k})
            f.text = v
        return sound_block
    elif btype == "knex_optical_tare":
        port = _compile_sensor_port(cur)
        raw_ch = _field(cur, "CHANNEL", "light").strip().lower()
        ch = "light" if raw_ch in ("light", "light1", "optical") else ("lightdiff" if raw_ch in ("lightdiff", "light_diff") else "light2")
        var_name = _field(cur, "VAR", "baseline").strip().lower() or "baseline"
        led_state = "OFF" if _field(cur, "LED", "ON").strip().upper() == "OFF" else "ON"

        led_b = ET.Element("block", {"type": "knex_sensor_led"})
        ET.SubElement(led_b, "field", {"name": "PORT"}).text = str(port)
        ET.SubElement(led_b, "field", {"name": "STATE"}).text = led_state

        wait_b = ET.Element("block", {"type": "knex_wait"})
        ET.SubElement(wait_b, "field", {"name": "SECONDS"}).text = "0.1"

        var_b = ET.Element("block", {"type": "knex_variable_set"})
        ET.SubElement(var_b, "field", {"name": "NAME"}).text = var_name
        ET.SubElement(var_b, "field", {"name": "VALUE"}).text = f"{ch}({port})"
        return [led_b, wait_b, var_b]
    elif btype == "knex_follow_line_diff":
        port = _compile_sensor_port(cur)
        margin = max(1, min(80, int(float(_field(cur, "MARGIN", "15")))))
        speed = str(max(10, min(100, int(float(_field(cur, "SPEED", "40"))))))
        turn_speed = str(max(5, min(90, int(float(_field(cur, "TURN_SPEED", "15"))))))
        max_iter = str(max(1, min(100, int(float(_field(cur, "MAX_ITERATIONS", "20"))))))
        left_m = str(context.get("left", "A")).upper()
        right_m = str(context.get("right", "B")).upper()

        def _make_pair(spd1: str, spd2: str) -> ET.Element:
            pb = ET.Element("block", {"type": "knex_motor_pair"})
            for k, v in [
                ("MOTOR1", left_m), ("DIRECTION1", "fwd"), ("SPEED1", spd1),
                ("MOTOR2", right_m), ("DIRECTION2", "fwd"), ("SPEED2", spd2),
                ("ACTION", "indefinite"),
            ]:
                ET.SubElement(pb, "field", {"name": k}).text = v
            return pb

        def _chain(items: list[ET.Element]) -> ET.Element:
            for idx in range(len(items) - 1):
                nxt = ET.SubElement(items[idx], "next")
                nxt.append(items[idx + 1])
            return items[0]

        led_b = ET.Element("block", {"type": "knex_sensor_led"})
        ET.SubElement(led_b, "field", {"name": "PORT"}).text = str(port)
        ET.SubElement(led_b, "field", {"name": "STATE"}).text = "ON"

        wait_tare = ET.Element("block", {"type": "knex_wait"})
        ET.SubElement(wait_tare, "field", {"name": "SECONDS"}).text = "0.1"

        base_b = ET.Element("block", {"type": "knex_variable_set"})
        ET.SubElement(base_b, "field", {"name": "NAME"}).text = "__diff_base"
        ET.SubElement(base_b, "field", {"name": "VALUE"}).text = f"lightdiff({port})"

        sample_diff = ET.Element("block", {"type": "knex_variable_set"})
        ET.SubElement(sample_diff, "field", {"name": "NAME"}).text = "__opt_tmp"
        ET.SubElement(sample_diff, "field", {"name": "VALUE"}).text = f"lightdiff({port})"

        sample_lr = ET.Element("block", {"type": "knex_variable_set"})
        ET.SubElement(sample_lr, "field", {"name": "NAME"}).text = "__opt_tmp"
        ET.SubElement(sample_lr, "field", {"name": "VALUE"}).text = f"light({port}) - light2({port})"

        if_lr = ET.Element("block", {"type": "knex_if_condition"})
        ET.SubElement(if_lr, "field", {"name": "CONDITION"}).text = "__opt_tmp < 0"
        st_lr_then = ET.SubElement(if_lr, "statement", {"name": "THEN"})
        st_lr_then.append(_make_pair(turn_speed, speed))
        st_lr_else = ET.SubElement(if_lr, "statement", {"name": "ELSE"})
        st_lr_else.append(_make_pair(speed, turn_speed))

        if_diff = ET.Element("block", {"type": "knex_if_condition"})
        ET.SubElement(if_diff, "field", {"name": "CONDITION"}).text = f"__opt_tmp > __diff_base + {margin} or __opt_tmp < __diff_base - {margin}"
        st_diff_then = ET.SubElement(if_diff, "statement", {"name": "THEN"})
        st_diff_then.append(_chain([sample_lr, if_lr]))
        st_diff_else = ET.SubElement(if_diff, "statement", {"name": "ELSE"})
        st_diff_else.append(_make_pair(speed, speed))

        wait_step = ET.Element("block", {"type": "knex_wait"})
        ET.SubElement(wait_step, "field", {"name": "SECONDS"}).text = "0.05"

        while_b = ET.Element("block", {"type": "knex_while"})
        ET.SubElement(while_b, "field", {"name": "CONDITION"}).text = "1 == 1"
        ET.SubElement(while_b, "field", {"name": "MAX_ITERATIONS"}).text = max_iter
        st_while = ET.SubElement(while_b, "statement", {"name": "DO"})
        st_while.append(_chain([sample_diff, if_diff, wait_step]))
        return [led_b, wait_tare, base_b, while_b]
    elif btype == "knex_variable_set":
        vname = _field(cur, "NAME", "").strip()
        val_str = _field(cur, "VALUE", "").strip()
        if vname and (
            re.fullmatch(r"(?:abs|min|max|clamp|sin|cos|sqrt|log2|pow)\s*\(.*\)", val_str, re.IGNORECASE)
            or "%" in val_str
        ):
            from .box import KnexBox
            tmp_box = KnexBox()
            tmp_box.set_var(vname, val_str)
            if (
                len(tmp_box._blocks) != 1
                or tmp_box._blocks[0].block_type != "knex_variable_set"
                or tmp_box._blocks[0].fields.get("VALUE") != val_str
            ):
                return [ET.fromstring(n.to_xml()) for n in tmp_box._blocks]
    return None


def _straight_chain(start: ET.Element) -> list[ET.Element]:
    visited_blocks = 0
    arrays: dict[str, list[str]] = {}
    array_elem_count = 0
    compiler_reserved = ["v", "w", "x", "y", "z"]
    nav_context: dict[str, Any] = {"left": "A", "right": "B", "wheel_diameter": 54.0, "track_width": 135.0}

    def expand_chain(head: ET.Element | None, depth: int) -> list[ET.Element]:
        nonlocal visited_blocks, array_elem_count
        if depth > 8:
            raise ValueError("Nested control blocks are limited to 8 levels.")

        expanded: list[ET.Element] = []
        current = head
        while current is not None:
            if _local_name(current.tag) != "block":
                raise ValueError(
                    "Shadow blocks are not supported by the Python compiler yet."
                )
            visited_blocks += 1
            if visited_blocks > 250:
                raise ValueError("The expanded program is limited to 250 blocks.")

            nav = _expand_navigation_block(current, nav_context)
            if nav is not None:
                if isinstance(nav, list):
                    expanded.extend(nav)
                else:
                    expanded.append(nav)
            elif current.get("type") == "knex_drivetrain_config":
                pass
            elif current.get("type") == "knex_repeat":
                times_text = _field(current, "TIMES", "3")
                try:
                    times = int(times_text)
                except ValueError as error:
                    raise ValueError(
                        "Repeat count must be an integer from 1 to 100."
                    ) from error
                if not 1 <= times <= 100:
                    raise ValueError("Repeat count must be an integer from 1 to 100.")
                body = expand_chain(_first_statement_block(current, "DO"), depth + 1)
                if len(expanded) + len(body) * times > 250:
                    raise ValueError("The expanded program is limited to 250 blocks.")
                for _ in range(times):
                    expanded.extend(body)
            elif current.get("type") == "knex_array_decl":
                name = _field(current, "NAME", "scores").strip().lower()
                try:
                    size = int(_field(current, "SIZE", "3"))
                except ValueError:
                    size = 3
                size = max(1, min(64, size))
                slots = []
                for el in range(size):
                    res_idx = array_elem_count + el
                    slot = compiler_reserved[res_idx] if res_idx < len(compiler_reserved) else f"knexarr_{name}_{el}"
                    slots.append(slot)
                arrays[name] = slots
                array_elem_count += size
            elif current.get("type") == "knex_array_set":
                name = _field(current, "NAME", "scores").strip().lower()
                try:
                    idx = int(_field(current, "INDEX", "0"))
                except ValueError:
                    idx = 0
                val = _field(current, "VALUE", "0")
                if name in arrays and 0 <= idx < len(arrays[name]):
                    slot = arrays[name][idx]
                else:
                    slot = compiler_reserved[idx] if idx < len(compiler_reserved) else f"knexarr_{name}_{idx}"
                var_block = ET.Element("block", {"type": "knex_variable_set"})
                f_name = ET.SubElement(var_block, "field", {"name": "NAME"})
                f_name.text = slot
                f_val = ET.SubElement(var_block, "field", {"name": "VALUE"})
                f_val.text = val
                expanded.append(var_block)
            elif current.get("type") == "knex_switch_case":
                expr = _field(current, "EXPRESSION", _field(current, "VARIABLE", "state")).strip()
                case1 = _field(current, "CASE1", "1").strip()
                case2 = _field(current, "CASE2", "").strip()
                do1_head = _first_statement_block(current, "DO1")
                do2_head = _first_statement_block(current, "DO2")
                def_head = _first_statement_block(current, "DEFAULT")

                if case2:
                    if2 = ET.Element("block", {"type": "knex_if_condition"})
                    f2 = ET.SubElement(if2, "field", {"name": "CONDITION"})
                    f2.text = f"{expr} == {case2}"
                    if do2_head is not None:
                        st2 = ET.SubElement(if2, "statement", {"name": "THEN"})
                        st2.append(do2_head)
                    if def_head is not None:
                        se2 = ET.SubElement(if2, "statement", {"name": "ELSE"})
                        se2.append(def_head)
                    else_node = if2
                else:
                    else_node = def_head

                if1 = ET.Element("block", {"type": "knex_if_condition"})
                f1 = ET.SubElement(if1, "field", {"name": "CONDITION"})
                f1.text = f"{expr} == {case1}"
                if do1_head is not None:
                    st1 = ET.SubElement(if1, "statement", {"name": "THEN"})
                    st1.append(do1_head)
                if else_node is not None:
                    se1 = ET.SubElement(if1, "statement", {"name": "ELSE"})
                    se1.append(else_node)

                expanded.append(if1)
            elif current.get("type") == "controls_if":
                expanded.append(_desugar_controls_if(current))
            elif current.get("type") in (
                "knex_if_variable",
                "knex_if_sensor_distance",
                "knex_if_boolean",
                "knex_while",
                "knex_loop_forever",
                "knex_if_condition",
            ):
                expanded.append(current)
            else:
                if _children(current, "statement") or _children(current, "value"):
                    raise ValueError(
                        "Nested statement/value blocks are not supported yet."
                    )
                expanded.append(current)

            next_elements = _children(current, "next")
            if len(next_elements) > 1:
                raise ValueError("A block cannot have more than one next connection.")
            if not next_elements:
                current = None
                continue
            next_blocks = [
                item
                for item in next_elements[0]
                if _local_name(item.tag) in ("block", "shadow")
            ]
            if len(next_blocks) > 1:
                raise ValueError("A next connection contains multiple blocks.")
            current = next_blocks[0] if next_blocks else None
            if len(expanded) > 250:
                raise ValueError("The expanded program is limited to 250 blocks.")
        return expanded

    return expand_chain(_first_statement_block(start, "DO"), 0)


def _build_program_manifest(
    *,
    program_name: str,
    compiler_label: str,
    timestamp: datetime,
    code: bytes | bytearray,
    required_motors: set[int],
    required_outputs: set[int],
    required_sensors: dict[int, int],
    configured_sensor_leds: dict[int, bool],
    configured_sensor_gains: dict[int, int],
    thread_entry_addresses: list[int] | None = None,
    supported_blocks: list[str] | None = None,
) -> dict[str, Any]:
    """Pack the 136-byte program header, bytecode payload, and manifest metadata."""
    safe_name = (program_name.strip() or "Blockly Program")[:MAX_COMPILER_NAME_LENGTH]
    control = bytearray(CONTROL_PROGRAM_CAPACITY)
    if thread_entry_addresses is not None:
        for i, addr in enumerate(thread_entry_addresses):
            control[i * 2 : i * 2 + 2] = addr.to_bytes(2, "big")
    else:
        control[0:2] = PROGRAM_HEADER_LENGTH.to_bytes(2, "big")

    control[65:71] = bytes((
        timestamp.year % 100,
        timestamp.month,
        timestamp.day,
        timestamp.hour,
        timestamp.minute,
        timestamp.second,
    ))
    encoded_name = safe_name.encode("utf-16-be")
    control[71] = len(safe_name)
    control[72 : 72 + len(encoded_name)] = encoded_name
    if PROGRAM_HEADER_LENGTH + len(code) > CONTROL_PROGRAM_CAPACITY:
        raise ValueError("Compiled control program exceeds controller capacity.")
    control[PROGRAM_HEADER_LENGTH : PROGRAM_HEADER_LENGTH + len(code)] = code

    for motor_index in required_motors:
        control[40 + motor_index] = 16
    for output_channel in required_outputs:
        control[48 + output_channel] = 32
    for port, sensor_id in required_sensors.items():
        control[31 + port] = sensor_id
    for port in range(1, 7):
        val = 0
        if configured_sensor_leds.get(port, False):
            val |= 0x80
        val |= configured_sensor_gains.get(port, 0)
        control[56 + (port - 1)] = val

    sensor_ports = sorted(required_sensors.keys())
    sensor_requirements = []
    for port in sensor_ports:
        sid = required_sensors[port]
        stype = "colour-light" if sid == 2 else ("distance" if sid == 1 else "push-button")
        sunits = "mm" if sid == 1 else None
        sensor_requirements.append({
            "port": port,
            "sensorId": sid,
            "type": stype,
            "units": sunits,
        })

    return {
        "name": safe_name,
        "compiler": compiler_label,
        "controlProgram": base64.b64encode(control).decode("ascii"),
        "controlProgramLength": PROGRAM_HEADER_LENGTH + len(code),
        "imageArea": base64.b64encode(bytes(IMAGE_AREA_CAPACITY)).decode("ascii"),
        "imageLength": 0,
        "supportedBlocks": supported_blocks if supported_blocks is not None else list(SUPPORTED_BLOCKS),
        "motorPorts": [
            "ABCD"[index] for index in range(4) if index in required_motors
        ],
        "outputChannels": sorted(list(required_outputs)),
        "sensorPorts": sensor_ports,
        "sensorRequirements": sensor_requirements,
    }

