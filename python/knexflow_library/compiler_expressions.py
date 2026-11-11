"""RPN expression compiler and boolean condition parser for the K'NEX compiler."""

from __future__ import annotations

import math
import re
import struct
from typing import Any


def _compile_expression(
    expression: str,
    name: str,
    minimum: float | None = None,
    maximum: float | None = None,
    variables: dict[str, int] | None = None,
    required_sensors: dict[int, int] | None = None,
) -> bytes:
    if not expression or len(expression) > 128 or any(ord(char) < 32 for char in expression):
        raise ValueError(f"{name} must be present, at most 128 characters, and contain no control characters.")

    position = 0

    def peek() -> str:
        nonlocal position
        while position < len(expression) and expression[position].isspace():
            position += 1
        return expression[position] if position < len(expression) else ""

    def consume() -> str:
        nonlocal position
        value = peek()
        if value:
            position += 1
        return value

    def parse_expression(depth: int = 0) -> tuple[bytes, list[float]]:
        if depth > 32:
            raise ValueError(f"{name} expression is nested too deeply.")
        code, constants = parse_term(depth)
        operator = peek()
        if operator in ("+", "-"):
            consume()
            right_code, right_constants = parse_term(depth)
            code += right_code + (b"\x01" if operator == "+" else b"\x02")
            constants += right_constants
        return code, constants

    def parse_term(depth: int) -> tuple[bytes, list[float]]:
        code, constants = parse_factor(depth)
        operator = peek()
        if operator in ("*", "/", "%"):
            consume()
            right_code, right_constants = parse_factor(depth)
            if operator == "%":
                if len(constants) == 1 and len(right_constants) == 1 and code.startswith(b"\x07") and right_code.startswith(b"\x07"):
                    left_val = constants[0]
                    right_val = right_constants[0]
                    if right_val == 0:
                        raise ValueError("Modulo by zero is not allowed.")
                    mod_val = left_val % right_val
                    return b"\x07" + struct.pack(">f", mod_val), [mod_val]
                raise ValueError(
                    f"{name} with runtime variables does not support modulo opcode in standalone PIC RPN; use statement lowering (set var = a % b)."
                )
            code += right_code + (b"\x03" if operator == "*" else b"\x04")
            constants += right_constants
        return code, constants

    def parse_factor(depth: int) -> tuple[bytes, list[float]]:
        unary_minus = peek() == "-"
        if unary_minus:
            consume()
        code, constants = parse_atom(depth)
        if unary_minus:
            code += b"\x05"
        return code, constants

    def parse_atom(depth: int) -> tuple[bytes, list[float]]:
        if peek() == "(":
            consume()
            code, constants = parse_expression(depth + 1)
            if consume() != ")":
                raise ValueError(f"{name} expression has unmatched parentheses.")
            return code, constants

        if peek().isalpha() or peek() == "_":
            token = ""
            while peek() and (peek().isalnum() or peek() == "_"):
                token += consume()
            token_lower = token.lower()
            if token_lower == "abs" and peek() == "(":
                consume()
                arg_code, arg_consts = parse_expression(depth + 1)
                while peek().isspace():
                    consume()
                if consume() != ")":
                    raise ValueError(f"Expected ')' after abs argument in {name} expression.")
                if len(arg_consts) == 1 and arg_code.startswith(b"\x07"):
                    val = abs(arg_consts[0])
                    return b"\x07" + struct.pack(">f", val), [val]
                raise ValueError(f"abs() with runtime variables must be assigned via 'set var = abs(...)' for compiler lowering.")

            if token_lower in ("sin", "cos") and peek() == "(":
                consume()
                arg_code, arg_consts = parse_expression(depth + 1)
                while peek().isspace():
                    consume()
                if consume() != ")":
                    raise ValueError(f"Expected ')' after {token_lower} argument in {name} expression.")
                if len(arg_consts) == 1 and arg_code.startswith(b"\x07"):
                    rad = math.radians(float(arg_consts[0]))
                    val = round(math.sin(rad) if token_lower == "sin" else math.cos(rad), 6)
                    if val == 0.0:
                        val = 0.0
                    return b"\x07" + struct.pack(">f", val), [val]
                raise ValueError(f"{token_lower}() with runtime variables must be assigned via 'set var = {token_lower}(...)' for compiler lowering.")

            if token_lower in ("min", "max") and peek() == "(":
                consume()
                c1, consts1 = parse_expression(depth + 1)
                while peek().isspace():
                    consume()
                if consume() != ",":
                    raise ValueError(f"Expected ',' between arguments in {token_lower}() in {name} expression.")
                c2, consts2 = parse_expression(depth + 1)
                while peek().isspace():
                    consume()
                if consume() != ")":
                    raise ValueError(f"Expected ')' after {token_lower}() arguments in {name} expression.")
                if len(consts1) == 1 and len(consts2) == 1 and c1.startswith(b"\x07") and c2.startswith(b"\x07"):
                    val = min(consts1[0], consts2[0]) if token_lower == "min" else max(consts1[0], consts2[0])
                    return b"\x07" + struct.pack(">f", val), [val]
                raise ValueError(f"{token_lower}() with runtime variables must be assigned via 'set var = {token_lower}(...)' for compiler lowering.")

            if token_lower == "clamp" and peek() == "(":
                consume()
                c1, consts1 = parse_expression(depth + 1)
                while peek().isspace():
                    consume()
                if consume() != ",":
                    raise ValueError(f"Expected ',' after first argument in clamp() in {name} expression.")
                c2, consts2 = parse_expression(depth + 1)
                while peek().isspace():
                    consume()
                if consume() != ",":
                    raise ValueError(f"Expected ',' after second argument in clamp() in {name} expression.")
                c3, consts3 = parse_expression(depth + 1)
                while peek().isspace():
                    consume()
                if consume() != ")":
                    raise ValueError(f"Expected ')' after clamp() arguments in {name} expression.")
                if len(consts1) == 1 and len(consts2) == 1 and len(consts3) == 1 and c1.startswith(b"\x07") and c2.startswith(b"\x07") and c3.startswith(b"\x07"):
                    val = min(max(consts1[0], consts2[0]), consts3[0])
                    return b"\x07" + struct.pack(">f", val), [val]
                raise ValueError(f"clamp() with runtime variables must be assigned via 'set var = clamp(...)' for compiler lowering.")

            if token_lower == "sqrt" and peek() == "(":
                consume()
                arg_code, arg_consts = parse_expression(depth + 1)
                while peek().isspace():
                    consume()
                if consume() != ")":
                    raise ValueError(f"Expected ')' after sqrt argument in {name} expression.")
                if len(arg_consts) == 1 and arg_code.startswith(b"\x07"):
                    if arg_consts[0] < 0:
                        raise ValueError("sqrt() domain error: argument must be non-negative.")
                    val = round(math.sqrt(arg_consts[0]), 6)
                    return b"\x07" + struct.pack(">f", val), [val]
                raise ValueError("sqrt() with runtime variables must be assigned via 'set var = sqrt(...)' for compiler lowering.")

            if token_lower == "log2" and peek() == "(":
                consume()
                arg_code, arg_consts = parse_expression(depth + 1)
                while peek().isspace():
                    consume()
                if consume() != ")":
                    raise ValueError(f"Expected ')' after log2 argument in {name} expression.")
                if len(arg_consts) == 1 and arg_code.startswith(b"\x07"):
                    if arg_consts[0] <= 0:
                        raise ValueError("log2() domain error: argument must be positive.")
                    val = round(math.log2(arg_consts[0]), 6)
                    if val == 0.0:
                        val = 0.0
                    return b"\x07" + struct.pack(">f", val), [val]
                raise ValueError("log2() with runtime variables must be assigned via 'set var = log2(...)' for compiler lowering.")

            if token_lower == "pow" and peek() == "(":
                consume()
                c1, consts1 = parse_expression(depth + 1)
                while peek().isspace():
                    consume()
                if consume() != ",":
                    raise ValueError(f"Expected ',' between arguments in pow() in {name} expression.")
                c2, consts2 = parse_expression(depth + 1)
                while peek().isspace():
                    consume()
                if consume() != ")":
                    raise ValueError(f"Expected ')' after pow() arguments in {name} expression.")
                if len(consts1) == 1 and len(consts2) == 1 and c1.startswith(b"\x07") and c2.startswith(b"\x07"):
                    val = round(math.pow(consts1[0], consts2[0]), 6)
                    return b"\x07" + struct.pack(">f", val), [val]
                raise ValueError("pow() with runtime variables must be assigned via 'set var = pow(...)' for compiler lowering.")

            if peek() == "(" and token_lower in (
                "distance", "sensor", "button", "switch",
                "light", "light1", "light2", "lightdiff", "light_diff",
                "color", "colour", "color1", "colour1", "color2", "colour2",
                "colorrange", "colourrange", "color_range", "colour_range",
                "sound",
            ):
                consume()
                while peek().isspace():
                    consume()
                port_str = ""
                while peek().isdigit():
                    port_str += consume()
                while peek().isspace():
                    consume()
                if not port_str:
                    raise ValueError(f"Sensor port number expected in {name} expression.")
                if consume() != ")":
                    raise ValueError(f"Expected closing parenthesis after sensor port in {name} expression.")
                port = int(port_str)
                if token_lower == "sound" and port == 7:
                    # Port 7 is the onboard microphone (channel 6)
                    return b"\x08\x76", []
                if not 1 <= port <= 6:
                    raise ValueError(f"Sensor port {port} must be from 1 to 6.")

                if token_lower in ("distance", "sensor"):
                    if required_sensors is not None:
                        if port in required_sensors and required_sensors[port] not in (1, 2):
                            raise ValueError(f"Port {port} cannot be configured as both button and distance sensor.")
                        if port not in required_sensors:
                            required_sensors[port] = 1
                    return b"\x08" + bytes((port - 1,)), []

                elif token_lower in ("color1", "colour1", "color", "colour"):
                    if required_sensors is not None:
                        if port in required_sensors and required_sensors[port] != 2:
                            raise ValueError(f"Port {port} cannot be configured as both button/distance and colour/light sensor.")
                        required_sensors[port] = 2
                    return b"\x08" + bytes((0x10 | (port - 1),)), []

                elif token_lower in ("color2", "colour2"):
                    if required_sensors is not None:
                        if port in required_sensors and required_sensors[port] != 2:
                            raise ValueError(f"Port {port} cannot be configured as both button/distance and colour/light sensor.")
                        required_sensors[port] = 2
                    return b"\x08" + bytes((0x20 | (port - 1),)), []

                elif token_lower in ("light", "light1"):
                    if required_sensors is not None:
                        if port in required_sensors and required_sensors[port] != 2:
                            raise ValueError(f"Port {port} cannot be configured as both button/distance and colour/light sensor.")
                        required_sensors[port] = 2
                    return b"\x08" + bytes((0x30 | (port - 1),)), []

                elif token_lower == "light2":
                    if required_sensors is not None:
                        if port in required_sensors and required_sensors[port] != 2:
                            raise ValueError(f"Port {port} cannot be configured as both button/distance and colour/light sensor.")
                        required_sensors[port] = 2
                    return b"\x08" + bytes((0x40 | (port - 1),)), []

                elif token_lower in ("lightdiff", "light_diff"):
                    if required_sensors is not None:
                        if port in required_sensors and required_sensors[port] != 2:
                            raise ValueError(f"Port {port} cannot be configured as both button/distance and colour/light sensor.")
                        required_sensors[port] = 2
                    return b"\x08" + bytes((0x50 | (port - 1),)), []

                elif token_lower in ("button", "switch"):
                    if required_sensors is not None:
                        if port in required_sensors and required_sensors[port] != 3:
                            raise ValueError(f"Port {port} cannot be configured as both button and analog/distance sensor.")
                        required_sensors[port] = 3
                    return b"\x08" + bytes((0x60 | (port - 1),)), []

                elif token_lower == "sound":
                    return b"\x08" + bytes((0x70 | (port - 1),)), []

                elif token_lower in ("colorrange", "colourrange", "color_range", "colour_range"):
                    if required_sensors is not None:
                        if port in required_sensors and required_sensors[port] != 2:
                            raise ValueError(f"Port {port} cannot be configured as both button/distance and colour/light sensor.")
                        required_sensors[port] = 2
                    return b"\x08" + bytes((0xC0 | (port - 1),)), []

            if token_lower in ("mic", "microphone"):
                if peek() == "(":
                    consume()
                    while peek().isspace():
                        consume()
                    if consume() != ")":
                        raise ValueError(f"Expected empty parentheses '()' for {token}() in {name} expression.")
                return b"\x08\x76", []

            if peek() == "(" and token_lower in ("motor_speed", "motorspeed", "motor_dir", "motordir", "motor_direction"):
                consume()
                while peek().isspace():
                    consume()
                quote_char = ""
                if peek() in ("'", '"'):
                    quote_char = consume()
                motor_tok = consume()
                if quote_char and peek() == quote_char:
                    consume()
                while peek().isspace():
                    consume()
                if consume() != ")":
                    raise ValueError(f"Expected closing parenthesis after motor identifier in {name} expression.")
                motor_tok_upper = motor_tok.upper()
                motor_map = {"A": 0, "B": 1, "C": 2, "D": 3, "0": 0, "1": 1, "2": 2, "3": 3}
                if motor_tok_upper not in motor_map:
                    raise ValueError(f"Invalid motor identifier '{motor_tok}' in {name} expression. Expected A, B, C, or D.")
                motor_idx = motor_map[motor_tok_upper]
                if token_lower in ("motor_speed", "motorspeed"):
                    return b"\x08" + bytes((0x90 | motor_idx,)), []
                else:
                    return b"\x08" + bytes((0xA0 | motor_idx,)), []

            if peek() == "(" and token_lower in ("output_color", "output_colour", "output", "triled"):
                consume()
                while peek().isspace():
                    consume()
                out_str = ""
                while peek().isdigit():
                    out_str += consume()
                while peek().isspace():
                    consume()
                if not out_str:
                    raise ValueError(f"Output index expected in {name} expression.")
                if consume() != ")":
                    raise ValueError(f"Expected closing parenthesis after output index in {name} expression.")
                out_idx = int(out_str)
                if out_idx not in (0, 1):
                    raise ValueError(f"Output index {out_idx} must be 0 or 1.")
                return b"\x08" + bytes((0xB0 | out_idx,)), []

            if token_lower in ("elapsed_time", "timer", "time", "elapsed_seconds"):
                if peek() == "(":
                    consume()
                    while peek().isspace():
                        consume()
                    if consume() != ")":
                        raise ValueError(f"Expected empty parentheses '()' for {token}() in {name} expression.")
                return b"\x06\xFA", []

            if token_lower in ("random", "rand"):
                if peek() == "(":
                    consume()
                    while peek().isspace():
                        consume()
                    if consume() != ")":
                        raise ValueError(f"Expected empty parentheses '()' for {token}() in {name} expression.")
                return b"\x06\xFB", []

            if token_lower == "token_fc":
                if peek() == "(":
                    consume()
                    while peek().isspace():
                        consume()
                    if consume() != ")":
                        raise ValueError(f"Expected empty parentheses '()' for token_fc() in {name} expression.")
                return b"\x06\xFC", []

            if token_lower == "token_fd":
                if peek() == "(":
                    consume()
                    while peek().isspace():
                        consume()
                    if consume() != ")":
                        raise ValueError(f"Expected empty parentheses '()' for token_fd() in {name} expression.")
                return b"\x06\xFD", []

            variable_id = (variables or {}).get(token_lower)
            if variable_id is None:
                raise ValueError(
                    f"The Python compiler supports numeric literals and arithmetic "
                    f"only in {name} expressions."
                )
            return b"\x06" + bytes((variable_id,)), []

        token = ""
        while peek() and (peek().isdigit() or peek() == "."):
            token += consume()
        if not token:
            raise ValueError(
                f"The Python compiler supports numeric literals and arithmetic "
                f"only in {name} expressions."
            )
        try:
            value = float(token)
            encoded = struct.pack(">f", value)
        except (ValueError, OverflowError, struct.error) as error:
            raise ValueError(f"{name} expression contains an invalid number.") from error
        if not math.isfinite(value):
            raise ValueError(f"{name} expression must contain finite numbers.")
        return b"\x07" + encoded, [value]

    code, constants = parse_expression()
    if peek():
        raise ValueError(f"{name} expression has invalid syntax.")
    if len(constants) == 1 and minimum is not None and maximum is not None:
        value = constants[0]
        if not minimum <= value <= maximum:
            raise ValueError(f"{name} must be from {minimum:g} to {maximum:g}.")

    stack_depth = 0
    maximum_stack_depth = 0
    index = 0
    while index < len(code):
        opcode = code[index]
        if opcode == 7:
            index += 5
            stack_depth += 1
            maximum_stack_depth = max(maximum_stack_depth, stack_depth)
        elif opcode in (6, 8):
            index += 2
            stack_depth += 1
            maximum_stack_depth = max(maximum_stack_depth, stack_depth)
        elif opcode in (1, 2, 3, 4):
            stack_depth -= 1
            index += 1
        elif opcode == 5:
            index += 1
        else:
            raise ValueError(f"{name} expression contains an unsupported opcode.")
    if stack_depth != 1 or maximum_stack_depth > 16:
        raise ValueError(f"{name} expression exceeds compiler stack limits.")
    return code + b"\x10"


def _compile_simple_number(
    expression: str, name: str, minimum: float, maximum: float
) -> bytes:
    return _compile_expression(expression, name, minimum, maximum)


def _parse_while_condition(expression: str) -> dict[str, Any]:
    if not isinstance(expression, str) or not expression.strip() or len(expression) > 512 or re.search(r"[\x00-\x1f]", expression):
        raise ValueError("Boolean condition must be present, contain 512 characters or fewer, and cannot contain control characters.")
    expr = expression.strip()
    while expr.startswith("(") and expr.endswith(")"):
        depth = 0
        wraps_all = True
        for i, ch in enumerate(expr):
            if ch == "(":
                depth += 1
            elif ch == ")":
                depth -= 1
                if depth == 0 and i < len(expr) - 1:
                    wraps_all = False
                    break
        if wraps_all:
            expr = expr[1:-1].strip()
        else:
            break

    def split_op(s: str, op_str: str) -> list[str] | None:
        depth = 0
        parts = []
        last = 0
        i = 0
        while i < len(s):
            ch = s[i]
            if ch == "(":
                depth += 1
            elif ch == ")":
                depth -= 1
            elif depth == 0 and s[i:].startswith(op_str) and (i == 0 or s[i-1].isspace()) and (i + len(op_str) == len(s) or s[i + len(op_str)].isspace()):
                parts.append(s[last:i].strip())
                i += len(op_str)
                last = i
                continue
            i += 1
        if parts:
            parts.append(s[last:].strip())
            return parts
        return None

    or_parts = split_op(expr, "or")
    if or_parts:
        return {"type": "or", "children": [_parse_while_condition(p) for p in or_parts]}
    and_parts = split_op(expr, "and")
    if and_parts:
        return {"type": "and", "children": [_parse_while_condition(p) for p in and_parts]}
    if re.match(r"^not\b", expr):
        operand = expr[3:].strip()
        if not operand:
            raise ValueError('Expected a condition after "not".')
        return {"type": "not", "child": _parse_while_condition(operand)}

    m = re.match(r"^(.*?)\s*(==|!=|<=|>=|<|>)\s*(.*?)$", expr)
    if not m or not m.group(1).strip() or not m.group(3).strip():
        raise ValueError("Conditions must compare numeric expressions using ==, !=, <, <=, >, or >=.")
    left = m.group(1).strip().lower()
    op = m.group(2)
    right = m.group(3).strip().lower()

    if re.match(r"^light(?:2|diff)?\s*\(", left):
        raise ValueError("Browser-calibrated light predicates are available only in live Blockly/text execution and cannot be uploaded to the controller.")
    if re.match(r"^(?:color|colour)\s*\(", left):
        raise ValueError("Browser-calibrated colour predicates are available only in live Blockly/text execution and cannot be uploaded to the controller.")

    m_dist = re.match(r"^distance\s*\(\s*(\d+)\s*\)$", left)
    m_btn = re.match(r"^button\s*\(\s*(\d+)\s*\)$", left)
    sensor_port = 0
    sensor_id = 0
    if m_dist:
        sensor_port = int(m_dist.group(1))
        if not 1 <= sensor_port <= 6:
            raise ValueError("Distance sensor port must be from 1 to 6.")
        sensor_id = 1
    elif m_btn:
        sensor_port = int(m_btn.group(1))
        if not 1 <= sensor_port <= 6:
            raise ValueError("Button sensor port must be from 1 to 6.")
        if op not in ("==", "!="):
            raise ValueError("Button conditions support only == and != comparisons.")
        if right not in ("0", "1"):
            raise ValueError("Button conditions must compare against 0 or 1.")
        sensor_id = 3
    return {
        "type": "compare",
        "left": left,
        "op": op,
        "right": right,
        "sensor_port": sensor_port,
        "sensor_id": sensor_id,
    }

