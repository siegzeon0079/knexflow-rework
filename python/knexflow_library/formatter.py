"""KinexBasic Code Auto-Formatter and Semantic Linter.

Provides canonical 4-space indentation, operator spacing, and static diagnostic
linting for .kbas source code, matching the JavaScript KnexTextFormatter.
"""

from __future__ import annotations

import html
import re
from dataclasses import dataclass
from typing import Any


@dataclass
class LintDiagnostic:
    line: int
    severity: str  # "error" | "warning"
    message: str
    column: int = 1

    def to_dict(self) -> dict[str, Any]:
        return {
            "line": self.line,
            "column": self.column,
            "severity": self.severity,
            "message": self.message,
        }


BASIC_TERMINATOR_REGEX = re.compile(
    r"^(?:endif|endwhile|endfor|endrepeat|endswitch|endprocedure|endwhen|endevery|endloop)\b",
    re.IGNORECASE,
)
BASIC_HEADER_REGEX = re.compile(
    r"^(?:if\b.*?then|elseif\b.*?then|while\b.*?max\s+\d+|for\b.*?(?:times|to)|repeat\b.*?max\s+\d+|repeat\b|switch\b|(?:procedure|def)\b|when\b|every\b)",
    re.IGNORECASE,
)


def format_line_tokens(raw_line: str) -> str:
    """Format single line tokens: operator spacing, commas, and inline comments."""
    if not raw_line.strip():
        return ""

    leading_match = re.match(r"^(\s*)", raw_line)
    leading_whitespace = leading_match.group(1) if leading_match else ""
    content = raw_line[len(leading_whitespace) :]

    # Extract comment outside strings
    in_string = False
    comment_idx = -1
    for i, ch in enumerate(content):
        if ch == '"':
            in_string = not in_string
        elif not in_string:
            if ch == "#" or (ch == "/" and i + 1 < len(content) and content[i + 1] == "/"):
                comment_idx = i
                break

    comment = ""
    if comment_idx >= 0:
        comment = content[comment_idx:].strip()
        content = content[:comment_idx].rstrip()

    if not content and comment:
        return f"{leading_whitespace}{comment}"

    # Protect strings
    strings: list[str] = []

    def _repl_str(m: re.Match[str]) -> str:
        placeholder = f"\x01STR_{len(strings)}\x02"
        strings.append(m.group(0))
        return placeholder

    content = re.sub(r'"(?:\\.|[^"\\])*"', _repl_str, content)

    # Normalize comma spacing
    content = re.sub(r"\s*,\s*", ", ", content)

    # Normalize colons at end of line
    content = re.sub(r"\s*:\s*$", ":", content)

    # Normalize comparison operators
    content = re.sub(r"([A-Za-z0-9_)\]])\s*(==|!=|<=|>=)\s*(?=[A-Za-z0-9_(\[])", r"\1 \2 ", content)
    content = re.sub(r"([A-Za-z0-9_)\]])\s*([<>])\s*(?=[A-Za-z0-9_(\[])", r"\1 \2 ", content)
    content = re.sub(r"([A-Za-z0-9_)\]])\s*([=])\s*(?=[A-Za-z0-9_(\[])", r"\1 \2 ", content)

    # Normalize arithmetic operators
    content = re.sub(r"([A-Za-z0-9_)\]])\s*([+\-*/%])\s*(?=[A-Za-z0-9_(])", r"\1 \2 ", content)

    # Collapse multiple whitespace
    content = re.sub(r"[ \t]+", " ", content)

    # Restore strings
    for i, s in enumerate(strings):
        content = content.replace(f"\x01STR_{i}\x02", s)

    result = f"{leading_whitespace}{content.strip()}"
    if comment:
        result = f"{result}  {comment}" if content.strip() else f"{leading_whitespace}{comment}"
    return result


def format_kinexbasic(source: str, indent_size: int = 4) -> str:
    """Format KinexBasic source code into canonical 4-space indentation."""
    if not isinstance(source, str):
        return ""

    indent_str = " " * indent_size
    raw_lines = source.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    formatted_lines: list[str] = []

    has_basic_terminators = any(BASIC_TERMINATOR_REGEX.search(l.strip()) for l in raw_lines)

    if not has_basic_terminators:
        # In Pythonic mode, parse relative indentation
        detected_indent_unit = 4
        for line in raw_lines:
            m = re.match(r"^(\s*)", line)
            leading = m.group(1) if m else ""
            if leading and line.strip():
                spaces = len(leading.replace("\t", "    "))
                if spaces > 0 and (spaces < detected_indent_unit or detected_indent_unit == 4):
                    detected_indent_unit = spaces

        consecutive_blanks = 0
        for line in raw_lines:
            trimmed = line.strip()
            if not trimmed:
                consecutive_blanks += 1
                if consecutive_blanks <= 1:
                    formatted_lines.append("")
                continue
            consecutive_blanks = 0

            m = re.match(r"^(\s*)", line)
            leading = m.group(1) if m else ""
            raw_spaces = len(leading.replace("\t", "    "))
            indent_level = round(raw_spaces / detected_indent_unit)

            formatted_content = format_line_tokens(trimmed)
            formatted_lines.append(f"{indent_str * indent_level}{formatted_content}")

        while formatted_lines and formatted_lines[-1] == "":
            formatted_lines.pop()

        return "\n".join(formatted_lines) + "\n"

    current_indent = 0
    consecutive_blanks = 0

    for line in raw_lines:
        trimmed = line.strip()
        if not trimmed:
            consecutive_blanks += 1
            if consecutive_blanks <= 1:
                formatted_lines.append("")
            continue
        consecutive_blanks = 0

        # Comments
        if trimmed.startswith("#") or trimmed.startswith("//"):
            formatted_lines.append(f"{indent_str * current_indent}{trimmed}")
            continue

        # De-denting in BASIC mode
        if BASIC_TERMINATOR_REGEX.search(trimmed):
            current_indent = max(0, current_indent - 1)
        elif re.match(r"^(?:else|elseif|case|default)\b", trimmed, re.IGNORECASE):
            current_indent = max(0, current_indent - 1)

        formatted_content = format_line_tokens(trimmed)
        formatted_lines.append(f"{indent_str * current_indent}{formatted_content}")

        # Indenting in BASIC mode
        if BASIC_HEADER_REGEX.search(trimmed) and not BASIC_TERMINATOR_REGEX.search(trimmed):
            current_indent += 1
        elif re.match(r"^(?:else|case|default)\b", trimmed, re.IGNORECASE):
            current_indent += 1

    while formatted_lines and formatted_lines[-1] == "":
        formatted_lines.pop()

    return "\n".join(formatted_lines) + "\n"


def lint_kinexbasic(source: str) -> list[LintDiagnostic]:
    """Perform static semantic checks on KinexBasic source code."""
    diagnostics: list[LintDiagnostic] = []
    if not isinstance(source, str) or not source.strip():
        return diagnostics

    raw_lines = source.replace("\r\n", "\n").replace("\r", "\n").split("\n")

    has_colon_blocks = False
    has_basic_terminators = False
    colon_line = 0
    basic_terminator_line = 0

    procedures: dict[str, dict[str, Any]] = {}
    procedure_calls: list[dict[str, Any]] = []
    declared_variables: set[str] = set()
    declared_arrays: dict[str, int] = {}

    for idx, raw in enumerate(raw_lines):
        line_no = idx + 1
        trimmed = raw.strip()
        if not trimmed or trimmed.startswith("#") or trimmed.startswith("//"):
            continue

        if trimmed.endswith(":"):
            has_colon_blocks = True
            if not colon_line:
                colon_line = line_no
        if BASIC_TERMINATOR_REGEX.search(trimmed):
            has_basic_terminators = True
            if not basic_terminator_line:
                basic_terminator_line = line_no

        proc_def = re.match(r"^(?:procedure|def)\s+([a-zA-Z_][a-zA-Z0-9_]*)(?:\s*\((.*?)\))?", trimmed, re.IGNORECASE)
        if proc_def:
            p_name = proc_def.group(1).lower()
            params = [p.strip() for p in proc_def.group(2).split(",") if p.strip()] if proc_def.group(2) else []
            if p_name in procedures:
                diagnostics.append(LintDiagnostic(line_no, "error", f"Procedure '{proc_def.group(1)}' is already defined."))
            else:
                procedures[p_name] = {"line": line_no, "param_count": len(params)}

        var_def = re.match(r"^(?:set|let)\s+([a-zA-Z_][a-zA-Z0-9_]*)\s*=", trimmed, re.IGNORECASE)
        if var_def:
            declared_variables.add(var_def.group(1).lower())

        arr_def = re.match(r"^array\s+([a-zA-Z_][a-zA-Z0-9_]*)\[\s*(\d+)\s*\]", trimmed, re.IGNORECASE)
        if arr_def:
            declared_arrays[arr_def.group(1).lower()] = int(arr_def.group(2))

    if has_colon_blocks and has_basic_terminators:
        diagnostics.append(
            LintDiagnostic(
                basic_terminator_line,
                "error",
                "Do not mix colon-and-indentation blocks with BASIC-style block terminators in the same file.",
            )
        )

    for idx, raw in enumerate(raw_lines):
        line_no = idx + 1
        trimmed = raw.strip()
        if not trimmed or trimmed.startswith("#") or trimmed.startswith("//"):
            continue

        # 1. Motor Speed Out of Bounds
        motor_matches = re.finditer(
            r"motor(?:s)?\s+([A-Za-z])\s+(?:forward|reverse)\s+(-?\d+(?:\.\d+)?)", trimmed, re.IGNORECASE
        )
        for m in motor_matches:
            port = m.group(1).upper()
            speed = float(m.group(2))
            if port not in ("A", "B", "C", "D"):
                diagnostics.append(
                    LintDiagnostic(line_no, "error", f"Invalid motor port '{port}'. Supported motor ports are A, B, C, or D.")
                )
            if abs(speed) > 100:
                diagnostics.append(
                    LintDiagnostic(
                        line_no,
                        "warning",
                        f"Motor {port} speed {speed} exceeds standard range (-100 to 100); will be clamped by hardware.",
                    )
                )

        dual_match = re.match(
            r"^motors\s+([A-Za-z])\s+(?:forward|reverse)\s+(-?\d+)\s+and\s+([A-Za-z])\s+(?:forward|reverse)\s+(-?\d+)",
            trimmed,
            re.IGNORECASE,
        )
        if dual_match:
            p1 = dual_match.group(1).upper()
            s1 = float(dual_match.group(2))
            p2 = dual_match.group(3).upper()
            s2 = float(dual_match.group(4))
            if p1 == p2:
                diagnostics.append(
                    LintDiagnostic(line_no, "error", f"Coordinated motor command requires two different ports, got '{p1}' for both.")
                )
            if p1 not in ("A", "B", "C", "D") or p2 not in ("A", "B", "C", "D"):
                diagnostics.append(LintDiagnostic(line_no, "error", f"Invalid motor ports '{p1}' and '{p2}'. Supported ports are A, B, C, D."))
            if abs(s1) > 100 or abs(s2) > 100:
                diagnostics.append(
                    LintDiagnostic(line_no, "warning", "Motor speed exceeds [-100, 100] range; will be clamped by hardware.")
                )

        stop_motor_match = re.match(r"^stop\s+motor\s+([A-Za-z])", trimmed, re.IGNORECASE)
        if stop_motor_match:
            port = stop_motor_match.group(1).upper()
            if port not in ("A", "B", "C", "D"):
                diagnostics.append(LintDiagnostic(line_no, "error", f"Invalid stop motor port '{port}'. Supported ports are A, B, C, D."))

        # 2. Sensor Port Range (1..6)
        sensor_funcs = re.finditer(r"\b(distance|button|light|light2|color|colour)\s*\(\s*(\d+)\s*\)", trimmed, re.IGNORECASE)
        for sm in sensor_funcs:
            fn = sm.group(1)
            port = int(sm.group(2))
            if port < 1 or port > 6:
                diagnostics.append(
                    LintDiagnostic(
                        line_no,
                        "error",
                        f"Sensor function {fn}({port}) uses invalid port {port}. Hardware sensor ports are 1 to 6.",
                    )
                )

        sensor_cmd_match = re.match(r"^sensor-(?:led|gain)\s+(\d+)", trimmed, re.IGNORECASE)
        if sensor_cmd_match:
            port = int(sensor_cmd_match.group(1))
            if port < 1 or port > 6:
                diagnostics.append(
                    LintDiagnostic(line_no, "error", f"Sensor command uses invalid port {port}. Supported sensor ports are 1 to 6.")
                )

        # 3. TriLED Output Channel Range (0..1)
        output_match = re.match(r"^output\s+(\d+)\s+", trimmed, re.IGNORECASE)
        if output_match:
            ch = int(output_match.group(1))
            if ch not in (0, 1):
                diagnostics.append(
                    LintDiagnostic(line_no, "error", f"Output channel {ch} is out of bounds. Valid TriLED output channels are 0 or 1.")
                )

        # 4. Procedure Calls
        call_match = re.match(r"^(?:call\s+)?([a-zA-Z_][a-zA-Z0-9_]*)\s*\((.*?)\)$", trimmed, re.IGNORECASE)
        if call_match and not re.match(r"^(?:if|while|for|repeat|switch|wait|return|set|let|array|const)\b", call_match.group(1), re.IGNORECASE):
            name = call_match.group(1).lower()
            if name not in (
                "distance", "button", "light", "light2", "color", "colour", "sin", "cos", "abs", "min", "max",
                "clamp", "sqrt", "log2", "pow", "random", "timer", "mic",
            ):
                args = [a.strip() for a in call_match.group(2).split(",") if a.strip()] if call_match.group(2) else []
                procedure_calls.append({"name": name, "line": line_no, "arg_count": len(args), "orig": call_match.group(1)})

    for call in procedure_calls:
        if call["name"] not in procedures:
            diagnostics.append(LintDiagnostic(call["line"], "error", f"Procedure '{call['orig']}' is called but not declared."))
        else:
            proc = procedures[call["name"]]
            if proc["param_count"] != call["arg_count"]:
                diagnostics.append(
                    LintDiagnostic(
                        call["line"],
                        "error",
                        f"Procedure '{call['orig']}' expects {proc['param_count']} arguments, but got {call['arg_count']}.",
                    )
                )

    total_var_slots = len(declared_variables) + sum(declared_arrays.values())
    if total_var_slots >= 14:
        diagnostics.append(
            LintDiagnostic(
                1,
                "warning",
                f"High register allocation pressure: {total_var_slots} scalar/array slots used (PIC16F1527 has 16 hardware registers).",
            )
        )

    return diagnostics


HIGHLIGHT_KEYWORDS = {
    "when", "started", "if", "then", "else", "elif", "elseif", "endif",
    "while", "endwhile", "repeat", "endrepeat", "for", "endfor", "times", "to",
    "switch", "case", "default", "endswitch", "loop", "endloop",
    "break", "continue", "return", "wait", "until", "timeout", "every", "seconds",
    "thread", "def", "procedure", "endprocedure", "call", "array", "const", "set", "let",
}

HIGHLIGHT_ACTUATORS = {
    "motor", "motors", "forward", "reverse", "rotations", "rotations_reset_position",
    "drive", "turn", "pivot_turn", "steer", "stop", "all", "follow_line", "follow_line_diff", "navigate", "to",
}

HIGHLIGHT_SENSORS = {
    "distance", "button", "light", "light2", "lightdiff", "color", "colour",
    "mic", "timer", "random", "sensor-led", "sensor-gain", "tare", "optical", "into", "margin",
}

HIGHLIGHT_OUTPUTS = {
    "output", "red", "green", "blue", "yellow", "cyan", "magenta", "white", "off",
    "play", "note", "melody", "synth", "tone", "print", "clear", "image",
}

HIGHLIGHT_MATH = {
    "abs", "min", "max", "clamp", "sin", "cos", "sqrt", "log2", "pow",
}

TOKEN_REGEX = re.compile(
    r'("(?:\\.|[^"\\])*")|(#.*$|//.*$)|(\b\d+(?:\.\d+)?\b)|(==|!=|<=|>=|[<>=+\-*/%])|([():,\[\]])|([a-zA-Z_][a-zA-Z0-9_\-]*)|(\s+)|([^"a-zA-Z0-9_\s#/]+)'
)


def _highlight_line(line: str) -> str:
    if not line:
        return ""

    prev_word = ""
    parts: list[str] = []

    for match in TOKEN_REGEX.finditer(line):
        s_str, comment, num, op, punct, word, ws, other = match.groups()
        if s_str:
            parts.append(f'<span class="token-string">{html.escape(s_str)}</span>')
        elif comment:
            parts.append(f'<span class="token-comment">{html.escape(comment)}</span>')
        elif num:
            parts.append(f'<span class="token-number">{html.escape(num)}</span>')
        elif op:
            parts.append(f'<span class="token-operator">{html.escape(op)}</span>')
        elif punct:
            parts.append(f'<span class="token-punct">{html.escape(punct)}</span>')
        elif word:
            lower = word.lower()
            cls = "token-ident"
            if lower in HIGHLIGHT_KEYWORDS:
                cls = "token-keyword"
            elif lower in HIGHLIGHT_ACTUATORS:
                cls = "token-actuator"
            elif lower in HIGHLIGHT_SENSORS:
                cls = "token-sensor"
            elif lower in HIGHLIGHT_OUTPUTS:
                cls = "token-output"
            elif lower in HIGHLIGHT_MATH:
                cls = "token-math"
            elif lower in ("a", "b", "c", "d") and prev_word in ("motor", "motors", "stop"):
                cls = "token-port"
            prev_word = lower
            parts.append(f'<span class="{cls}">{html.escape(word)}</span>')
        elif ws:
            parts.append(ws)
        elif other:
            parts.append(html.escape(other))

    return "".join(parts)


def highlight_kinexbasic(source: str, error_lines: set[int] | list[int] | None = None) -> str:
    """Highlight KinexBasic source code into HTML with token color spans.

    Args:
        source: Raw KinexBasic source string.
        error_lines: Optional 1-based line numbers flagged with error diagnostics.

    Returns:
        HTML formatted string with CSS class spans.
    """
    if not isinstance(source, str):
        return ""

    err_set = set(error_lines) if error_lines else set()
    lines = source.replace("\r\n", "\n").replace("\r", "\n").split("\n")

    highlighted_lines: list[str] = []
    for idx, line in enumerate(lines):
        line_no = idx + 1
        is_error = line_no in err_set
        highlighted = _highlight_line(line)
        if is_error:
            highlighted_lines.append(f'<span class="token-error-line">{highlighted}</span>')
        else:
            highlighted_lines.append(highlighted)

    result = "\n".join(highlighted_lines)
    if source.endswith("\n"):
        result += "\n "
    return result
