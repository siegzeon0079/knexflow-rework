"""Pure-Python parser for the K'NEX Text Programming Language.

Provides compiler parity with the JavaScript frontend (text-programming.js),
allowing .knex text scripts to be parsed and compiled directly in Python
without Node.js, PowerShell, or browser dependencies.
"""

from __future__ import annotations

import math
import re
import textwrap
from datetime import datetime
from typing import Any

from .box import KnexBox
from .formatter import format_kinexbasic, lint_kinexbasic, LintDiagnostic

_FLIPPED_CMP_OP = {
    "==": "==",
    "!=": "!=",
    "<": ">",
    "<=": ">=",
    ">": "<",
    ">=": "<=",
}


def _normalize_binary_button_op(op: str, val: str) -> tuple[str, str] | None:
    if op in ("==", "!=") and val in ("0", "1"):
        return (op, val)
    if (op == ">" and val == "0") or (op == ">=" and val == "1"):
        return ("==", "1")
    if (op == "<" and val == "1") or (op == "<=" and val == "0"):
        return ("==", "0")
    return None


def _normalize_button_conditions(cond: str) -> str:
    """Normalize equivalent binary button comparisons (> 0, >= 1, < 1, <= 0) to == 1 / == 0."""
    def _repl_fwd(m: re.Match[str]) -> str:
        norm = _normalize_binary_button_op(m.group(2), m.group(3))
        return f"button({m.group(1)}) {norm[0]} {norm[1]}" if norm else m.group(0)

    def _repl_rev(m: re.Match[str]) -> str:
        norm = _normalize_binary_button_op(_FLIPPED_CMP_OP[m.group(2)], m.group(1))
        return f"button({m.group(3)}) {norm[0]} {norm[1]}" if norm else m.group(0)

    out = re.sub(r"\bbutton\s*\(\s*(\d+)\s*\)\s*(==|!=|<=|>=|<|>)\s*([01])(?![\d.])", _repl_fwd, cond, flags=re.IGNORECASE)
    out = re.sub(r"(?<![\d.])([01])\s*(==|!=|<=|>=|<|>)\s*button\s*\(\s*(\d+)\s*\)", _repl_rev, out, flags=re.IGNORECASE)
    return out


def _eval_constant_value(val_expr: str) -> float | int:
    """Safely evaluate constant expressions including arithmetic and math primitives."""
    expr = val_expr.strip()
    try:
        return float(expr) if "." in expr else int(expr)
    except ValueError:
        pass

    m_mod = re.fullmatch(r"(.+?)\s*%\s*(.+)", expr)
    if m_mod:
        a = _eval_constant_value(m_mod.group(1))
        b = _eval_constant_value(m_mod.group(2))
        if b == 0:
            raise ValueError("Modulo by zero is not allowed.")
        res = a % b
        return int(res) if isinstance(res, int) or (isinstance(res, float) and res.is_integer()) else res

    m_abs = re.fullmatch(r"abs\s*\(\s*(.+?)\s*\)", expr, re.IGNORECASE)
    if m_abs:
        v = _eval_constant_value(m_abs.group(1))
        res = abs(v)
        return int(res) if isinstance(res, int) or (isinstance(res, float) and res.is_integer()) else res

    m_trig = re.fullmatch(r"(sin|cos)\s*\(\s*(.+?)\s*\)", expr, re.IGNORECASE)
    if m_trig:
        fn = m_trig.group(1).lower()
        v = _eval_constant_value(m_trig.group(2))
        rad = math.radians(float(v))
        res = round(math.sin(rad) if fn == "sin" else math.cos(rad), 6)
        if res == 0.0:
            return 0
        return int(res) if res.is_integer() else res

    m_min = re.fullmatch(r"min\s*\(\s*(.+?)\s*,\s*(.+?)\s*\)", expr, re.IGNORECASE)
    if m_min:
        a = _eval_constant_value(m_min.group(1))
        b = _eval_constant_value(m_min.group(2))
        res = min(a, b)
        return int(res) if isinstance(res, int) or (isinstance(res, float) and res.is_integer()) else res

    m_max = re.fullmatch(r"max\s*\(\s*(.+?)\s*,\s*(.+?)\s*\)", expr, re.IGNORECASE)
    if m_max:
        a = _eval_constant_value(m_max.group(1))
        b = _eval_constant_value(m_max.group(2))
        res = max(a, b)
        return int(res) if isinstance(res, int) or (isinstance(res, float) and res.is_integer()) else res

    m_clamp = re.fullmatch(r"clamp\s*\(\s*(.+?)\s*,\s*(.+?)\s*,\s*(.+?)\s*\)", expr, re.IGNORECASE)
    if m_clamp:
        v = _eval_constant_value(m_clamp.group(1))
        l = _eval_constant_value(m_clamp.group(2))
        h = _eval_constant_value(m_clamp.group(3))
        res = min(max(v, l), h)
        return int(res) if isinstance(res, int) or (isinstance(res, float) and res.is_integer()) else res

    m_sqrt = re.fullmatch(r"sqrt\s*\(\s*(.+?)\s*\)", expr, re.IGNORECASE)
    if m_sqrt:
        v = _eval_constant_value(m_sqrt.group(1))
        if v < 0:
            raise ValueError("sqrt() domain error: argument must be non-negative.")
        res = round(math.sqrt(float(v)), 6)
        return int(res) if res.is_integer() else res

    m_log2 = re.fullmatch(r"log2\s*\(\s*(.+?)\s*\)", expr, re.IGNORECASE)
    if m_log2:
        v = _eval_constant_value(m_log2.group(1))
        if v <= 0:
            raise ValueError("log2() domain error: argument must be positive.")
        res = round(math.log2(float(v)), 6)
        if res == 0.0:
            return 0
        return int(res) if res.is_integer() else res

    m_pow = re.fullmatch(r"pow\s*\(\s*(.+?)\s*,\s*(.+?)\s*\)", expr, re.IGNORECASE)
    if m_pow:
        a = _eval_constant_value(m_pow.group(1))
        b = _eval_constant_value(m_pow.group(2))
        res = round(math.pow(float(a), float(b)), 6)
        return int(res) if res.is_integer() else res

    m_arith = re.fullmatch(r"(.+?)\s*([+\-*/])\s*(.+)", expr)
    if m_arith:
        left = _eval_constant_value(m_arith.group(1))
        op = m_arith.group(2)
        right = _eval_constant_value(m_arith.group(3))
        if op == "+":
            res = left + right
        elif op == "-":
            res = left - right
        elif op == "*":
            res = left * right
        elif op == "/":
            if right == 0:
                raise ValueError("Division by zero is not allowed.")
            res = left / right
        return int(res) if isinstance(res, int) or (isinstance(res, float) and res.is_integer()) else res

    raise ValueError(f"Cannot evaluate constant expression: '{val_expr}'")


def _split_arguments(arg_str: str) -> list[str]:
    """Split comma-separated arguments preserving nested parentheses and quotes."""
    parts = []
    depth = 0
    in_quote = False
    quote_char = ""
    current = []
    for ch in arg_str:
        if ch in ('"', "'"):
            if not in_quote:
                in_quote = True
                quote_char = ch
            elif ch == quote_char:
                in_quote = False
            current.append(ch)
        elif not in_quote and ch in ("(", "["):
            depth += 1
            current.append(ch)
        elif not in_quote and ch in (")", "]"):
            depth -= 1
            current.append(ch)
        elif not in_quote and depth == 0 and ch == ",":
            parts.append("".join(current).strip())
            current = []
        else:
            current.append(ch)
    if current:
        parts.append("".join(current).strip())
    return [p for p in parts if p]


def normalize_basic_to_indentation(raw_lines: list[str]) -> list[str]:
    """Convert BASIC-style block terminators into 4-space indented Python-style code."""
    stack: list[dict[str, Any]] = []
    output: list[str] = []

    for idx, raw in enumerate(raw_lines):
        text = raw.strip()
        if not text or text.startswith(("#", "//", "'")) or re.match(r"^rem\b", text, re.IGNORECASE):
            output.append(raw)
            continue

        m_for_times = re.match(r"^for\s+(.+?)\s+times$", text, re.IGNORECASE)
        m_for_range = re.match(r"^for\s+([a-z_][a-z0-9_]*)\s*=\s*(.+?)\s+to\s+(.+?)(?:\s+step\s+(.+))?$", text, re.IGNORECASE)
        m_rep_until = re.match(r"^repeat\s+until\s+(.+?)\s+max\s+(\d+)$", text, re.IGNORECASE)
        m_rep_times = re.match(r"^repeat\s+(.+)$", text, re.IGNORECASE)
        m_while_max = re.match(r"^while\s+(.+?)\s+max\s+(\d+)$", text, re.IGNORECASE)
        m_wait_until = re.match(r"^wait\s+until\s+(.+?)(?:\s+timeout\s+(\d+(?:\.\d+)?)(?:\s*(?:s|sec|seconds?))?)?(?:\s+max\s+(\d+))?$", text, re.IGNORECASE)
        m_if_then = re.match(r"^if\s+(.+?)\s+then$", text, re.IGNORECASE)
        m_elif_then = re.match(r"^(?:elseif|elif)\s+(.+?)\s+then$", text, re.IGNORECASE)
        m_else = re.match(r"^else$", text, re.IGNORECASE)
        m_proc = re.match(r"^(?:procedure|def)\s+([a-z_][a-z0-9_]*)(?:\s*\((.*?)\))?$", text, re.IGNORECASE)
        m_thread = re.match(r"^thread\s+([a-z_][a-z0-9_]*)$", text, re.IGNORECASE)
        m_switch = re.match(r"^switch\s+(.+)$", text, re.IGNORECASE)
        m_case = re.match(r"^case\s+(.+)$", text, re.IGNORECASE)
        m_default = re.match(r"^(?:default|case\s+else)$", text, re.IGNORECASE)
        m_when_started = re.match(r"^(?:when|on)\s+started$", text, re.IGNORECASE)
        m_when_btn = re.match(r"^(?:when|on)\s+button\s*\(\s*(\d+)\s*\)\s+(pressed|released)$", text, re.IGNORECASE)
        m_when_dist = re.match(r"^(?:when|on)\s+distance\s*\(\s*(\d+)\s*\)\s*(<|<=|>|>=)\s*(\d+(?:\.\d+)?)$", text, re.IGNORECASE)
        m_when_sound = re.match(r"^(?:when|on)\s+(?:sound|mic\(\))\s*(?:>|>=)\s*(\d+(?:\.\d+)?)$", text, re.IGNORECASE)
        m_when_timer = re.match(r"^(?:when|on)\s+timer\s*(?:>|>=)\s*(\d+(?:\.\d+)?)$", text, re.IGNORECASE)
        m_every = re.match(r"^every\s+(\d+(?:\.\d+)?)(?:\s*(?:seconds?|s))?$", text, re.IGNORECASE)
        m_end = re.match(r"^(endfor|endwhile|wend|endrepeat|endwaituntil|endif|endprocedure|endthread|endswitch|endwhen|endevery|next(?:\s+[a-z_][a-z0-9_]*)?)$", text, re.IGNORECASE)

        if m_if_then:
            output.append("    " * len(stack) + f"if {m_if_then.group(1)}:")
            stack.append({"kind": "if"})
        elif m_elif_then:
            indent = max(0, len(stack) - 1)
            output.append("    " * indent + f"elif {m_elif_then.group(1)}:")
        elif m_else:
            indent = max(0, len(stack) - 1)
            output.append("    " * indent + "else:")
        elif m_for_times:
            output.append("    " * len(stack) + f"repeat {m_for_times.group(1)}:")
            stack.append({"kind": "repeat"})
        elif m_for_range:
            step_str = f" step {m_for_range.group(4)}" if m_for_range.group(4) else ""
            output.append("    " * len(stack) + f"for {m_for_range.group(1)} = {m_for_range.group(2)} to {m_for_range.group(3)}{step_str}:")
            stack.append({"kind": "for"})
        elif m_rep_until:
            output.append("    " * len(stack) + f"repeat until {m_rep_until.group(1)} max {m_rep_until.group(2)}:")
            stack.append({"kind": "repeat"})
        elif m_rep_times:
            output.append("    " * len(stack) + f"repeat {m_rep_times.group(1)}:")
            stack.append({"kind": "repeat"})
        elif m_while_max:
            output.append("    " * len(stack) + f"while {m_while_max.group(1)} max {m_while_max.group(2)}:")
            stack.append({"kind": "while"})
        elif m_wait_until:
            cond = m_wait_until.group(1).strip()
            timeout_str = f" timeout {m_wait_until.group(2)}" if m_wait_until.group(2) else ""
            m_cnt = f" max {m_wait_until.group(3)}" if m_wait_until.group(3) else ("" if m_wait_until.group(2) else " max 20")
            output.append("    " * len(stack) + f"wait until {cond}{timeout_str}{m_cnt}")
        elif m_proc:
            p_name = m_proc.group(1)
            p_params = f"({m_proc.group(2).strip()})" if m_proc.group(2) is not None else ""
            output.append("    " * len(stack) + f"procedure {p_name}{p_params}:")
            stack.append({"kind": "proc"})
        elif m_thread:
            output.append("    " * len(stack) + f"thread {m_thread.group(1)}:")
            stack.append({"kind": "thread"})
        elif m_switch:
            output.append("    " * len(stack) + f"switch {m_switch.group(1)}:")
            stack.append({"kind": "switch"})
        elif m_case:
            if stack and stack[-1]["kind"] == "case":
                stack.pop()
            output.append("    " * len(stack) + f"case {m_case.group(1)}:")
            stack.append({"kind": "case"})
        elif m_default:
            if stack and stack[-1]["kind"] == "case":
                stack.pop()
            output.append("    " * len(stack) + "default:")
            stack.append({"kind": "case"})
        elif m_when_started:
            output.append("    " * len(stack) + "when started:")
            stack.append({"kind": "when"})
        elif m_when_btn:
            output.append("    " * len(stack) + f"when button({m_when_btn.group(1)}) {m_when_btn.group(2).lower()}:")
            stack.append({"kind": "when"})
        elif m_when_dist:
            output.append("    " * len(stack) + f"when distance({m_when_dist.group(1)}) {m_when_dist.group(2)} {m_when_dist.group(3)}:")
            stack.append({"kind": "when"})
        elif m_when_sound:
            output.append("    " * len(stack) + f"when sound > {m_when_sound.group(1)}:")
            stack.append({"kind": "when"})
        elif m_when_timer:
            output.append("    " * len(stack) + f"when timer > {m_when_timer.group(1)}:")
            stack.append({"kind": "when"})
        elif m_every:
            output.append("    " * len(stack) + f"every {m_every.group(1)} seconds:")
            stack.append({"kind": "when"})
        elif m_end:
            end_kw = m_end.group(1).lower()
            if end_kw == "endswitch":
                if stack and stack[-1]["kind"] == "case":
                    stack.pop()
                if stack and stack[-1]["kind"] == "switch":
                    stack.pop()
            elif end_kw.startswith("next") or end_kw == "endfor":
                if stack and stack[-1]["kind"] == "for":
                    stack.pop()
            elif end_kw in ("endwhile", "wend"):
                if stack and stack[-1]["kind"] == "while":
                    stack.pop()
            elif end_kw in ("endrepeat", "endloop"):
                if stack and stack[-1]["kind"] == "repeat":
                    stack.pop()
            elif end_kw == "endif":
                if stack and stack[-1]["kind"] == "if":
                    stack.pop()
            elif end_kw == "endprocedure":
                if stack and stack[-1]["kind"] == "proc":
                    stack.pop()
            elif end_kw == "endthread":
                if stack and stack[-1]["kind"] == "thread":
                    stack.pop()
            elif end_kw == "endwaituntil":
                if stack and stack[-1]["kind"] == "wait_until":
                    stack.pop()
            elif end_kw in ("endwhen", "endevery"):
                if stack and stack[-1]["kind"] == "when":
                    stack.pop()
            else:
                if stack:
                    stack.pop()
            output.append("")
        else:
            output.append("    " * len(stack) + text)

    return output


def parse_text(source: str, name: str = "Text Program") -> KnexBox:
    """Parse K'NEX text programming language source into a configured KnexBox."""
    if not isinstance(source, str):
        raise TypeError("Program text must be a string.")
    if len(source) > 20000:
        raise ValueError("Program text must be 20,000 characters or fewer.")

    source = textwrap.dedent(source)
    lines = source.replace("\r\n", "\n").replace("\r", "\n").split("\n")

    uses_basic = any(
        re.search(
            r"\b(endif|endwhile|wend|endfor|endswitch|endwaituntil|endrepeat|endprocedure|endthread|endloop|endwhen|endevery|then)\b",
            line,
            re.IGNORECASE,
        )
        for line in lines
    )
    if uses_basic:
        lines = normalize_basic_to_indentation(lines)

    constants: dict[str, float | int] = {}
    arrays: dict[str, dict[str, Any]] = {}
    array_element_count = 0
    compiler_reserved = ["v", "w", "x", "y", "z"]

    const_pattern = re.compile(r"^const\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+)$", re.IGNORECASE)
    array_pattern = re.compile(r"^array\s+([A-Za-z_][A-Za-z0-9_]*)\s*\[\s*(.+?)\s*\]$", re.IGNORECASE)

    def fail(msg: str, line_no: int, col: int = 1) -> None:
        raise SyntaxError(f"{msg} (line {line_no}, column {col})")

    def replace_constants(line: str, values: dict[str, Any]) -> str:
        output: list[str] = []
        in_string = False
        escaped = False
        i = 0
        while i < len(line):
            ch = line[i]
            if in_string:
                output.append(ch)
                if escaped:
                    escaped = False
                elif ch == "\\":
                    escaped = True
                elif ch == '"':
                    in_string = False
                i += 1
                continue
            if ch == '"':
                in_string = True
                output.append(ch)
                i += 1
                continue
            if ch == "#":
                output.append(line[i:])
                break
            m = re.match(r"^[A-Za-z_][A-Za-z0-9_]*", line[i:])
            if m:
                ident = m.group(0)
                val = values.get(ident.lower())
                output.append(str(val) if val is not None else ident)
                i += len(ident)
                continue
            output.append(ch)
            i += 1
        return "".join(output)

    def replace_array_references(line: str) -> str:
        def repl(match: re.Match[str]) -> str:
            aname = match.group(1).lower()
            aidx = int(match.group(2))
            if aname in arrays and aidx < len(arrays[aname]["slots"]):
                return arrays[aname]["slots"][aidx]
            return match.group(0)
        return re.sub(r"\b([A-Za-z_][A-Za-z0-9_]*)\[\s*(\d+)\s*\]", repl, line)

    processed_lines: list[str] = []
    for idx, raw_line in enumerate(lines, 1):
        stripped = raw_line.strip()
        if not stripped or stripped.startswith("#"):
            processed_lines.append("")
            continue

        m_arr = array_pattern.match(stripped)
        if m_arr:
            arr_name = m_arr.group(1).lower()
            if arr_name in arrays or arr_name in constants:
                fail(f"Array '{arr_name}' already defined", idx)
            size_expr = replace_constants(m_arr.group(2), constants).strip()
            try:
                size = int(size_expr)
                if size < 1:
                    raise ValueError()
            except ValueError:
                fail("Array sizes must be positive whole numbers", idx)
            slots = []
            for element in range(size):
                res_idx = array_element_count + element
                slot = compiler_reserved[res_idx] if res_idx < len(compiler_reserved) else f"knexarr_{arr_name}_{element}"
                slots.append(slot)
            arrays[arr_name] = {"size": size, "slots": slots}
            array_element_count += size
            processed_lines.append("")
            continue

        m_const = const_pattern.match(stripped)
        if m_const:
            cname = m_const.group(1).lower()
            if cname in constants or cname in arrays:
                fail(f"Constant '{cname}' already defined", idx)
            val_expr = replace_constants(m_const.group(2), constants).strip()
            try:
                cval = _eval_constant_value(val_expr)
            except ValueError:
                fail("Constants must have a numeric value known at declaration", idx)
            constants[cname] = cval
            processed_lines.append("")
            continue

        line_with_consts = replace_constants(raw_line, constants)
        line_with_arrays = replace_array_references(line_with_consts)

        # Dynamic array write: arr[i] = expr
        m_dyn_write = re.match(
            r"^(\s*)(?:set\s+|let\s+)?([A-Za-z_][A-Za-z0-9_]*)\[\s*([^\]]+?)\s*\]\s*=\s*(.+)$",
            line_with_arrays,
            re.IGNORECASE,
        )
        if m_dyn_write and not re.fullmatch(r"\d+", m_dyn_write.group(3).strip()):
            indent = m_dyn_write.group(1)
            arr_name = m_dyn_write.group(2).lower()
            idx_expr = m_dyn_write.group(3).strip()
            val_expr = m_dyn_write.group(4).strip()
            if arr_name in arrays:
                arr = arrays[arr_name]
                if arr["size"] > 8:
                    fail(f"Dynamic array indexing on '{arr_name}' requires size <= 8 (got {arr['size']})", idx)
                processed_lines.append(f"{indent}switch {idx_expr}:")
                for s_idx, s_name in enumerate(arr["slots"]):
                    processed_lines.append(f"{indent}    case {s_idx}:")
                    processed_lines.append(f"{indent}        set {s_name} = {val_expr}")
                continue

        # Dynamic array read assignment: set x = arr[i]
        m_dyn_read = re.match(
            r"^(\s*)(?:set\s+|let\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([A-Za-z_][A-Za-z0-9_]*)\[\s*([^\]]+?)\s*\]\s*$",
            line_with_arrays,
            re.IGNORECASE,
        )
        if m_dyn_read and not re.fullmatch(r"\d+", m_dyn_read.group(4).strip()):
            indent = m_dyn_read.group(1)
            target_var = m_dyn_read.group(2).lower()
            arr_name = m_dyn_read.group(3).lower()
            idx_expr = m_dyn_read.group(4).strip()
            if arr_name in arrays:
                arr = arrays[arr_name]
                if arr["size"] > 8:
                    fail(f"Dynamic array indexing on '{arr_name}' requires size <= 8 (got {arr['size']})", idx)
                processed_lines.append(f"{indent}switch {idx_expr}:")
                for s_idx, s_name in enumerate(arr["slots"]):
                    processed_lines.append(f"{indent}    case {s_idx}:")
                    processed_lines.append(f"{indent}        set {target_var} = {s_name}")
                continue

        # Embedded dynamic array read inside commands/expressions
        embedded_dyn = re.findall(r"\b([A-Za-z_][A-Za-z0-9_]*)\[\s*([^\]\d][^\]]*?)\s*\]", line_with_arrays)
        if embedded_dyn and not line_with_arrays.strip().startswith(("switch ", "case ")):
            indent = re.match(r"^(\s*)", line_with_arrays).group(1)
            modified_line = line_with_arrays
            for m_idx, (aname, iexpr) in enumerate(embedded_dyn):
                aname_low = aname.lower()
                if aname_low in arrays:
                    arr = arrays[aname_low]
                    if arr["size"] > 8:
                        fail(f"Dynamic array indexing on '{aname}' requires size <= 8 (got {arr['size']})", idx)
                    tmp_var = f"__arr_{aname_low}_{m_idx}"
                    processed_lines.append(f"{indent}switch {iexpr.strip()}:")
                    for s_idx, s_name in enumerate(arr["slots"]):
                        processed_lines.append(f"{indent}    case {s_idx}:")
                        processed_lines.append(f"{indent}        set {tmp_var} = {s_name}")
                    modified_line = re.sub(
                        rf"\b{re.escape(aname)}\[\s*{re.escape(iexpr)}\s*\]",
                        tmp_var,
                        modified_line,
                    )
            processed_lines.append(modified_line)
            continue

        processed_lines.append(line_with_arrays)

    box = KnexBox(name)

    def resolve_token(token: str) -> str:
        t = token.strip()
        m_arr_read = re.match(r"^([A-Za-z_][A-Za-z0-9_]*)\[(\d+)\]$", t)
        if m_arr_read:
            aname = m_arr_read.group(1).lower()
            aidx = int(m_arr_read.group(2))
            if aname in arrays and aidx < len(arrays[aname]["slots"]):
                return arrays[aname]["slots"][aidx]
        return t

    def parse_block_lines(start_idx: int, indent_level: int, target_box: KnexBox) -> int:
        i = start_idx
        while i < len(processed_lines):
            raw = processed_lines[i]
            if not raw or raw.strip().startswith(("#", "//", "'")) or re.match(r"^rem\b", raw.strip(), re.IGNORECASE):
                i += 1
                continue
            line_indent = len(raw) - len(raw.lstrip())
            if line_indent < indent_level:
                break
            if line_indent > indent_level:
                fail("Unexpected indentation; indent loop bodies by exactly 4 spaces", i + 1, indent_level + 1)

            text = raw.strip()
            line_no = i + 1

            if text.startswith("else:"):
                break

            m_proc = re.match(r"^(?:procedure|def)\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s*\((.*?)\))?\s*:\s*$", text, re.IGNORECASE)
            if m_proc:
                pname = m_proc.group(1)
                raw_params = m_proc.group(2)
                params = [p.strip() for p in raw_params.split(",") if p.strip()] if raw_params else []
                with target_box.procedure(pname, *params):
                    i = parse_block_lines(i + 1, indent_level + 4, target_box)
                continue

            m_th = re.match(r"^thread\s+([A-Za-z_][A-Za-z0-9_]*)\s*:\s*$", text, re.IGNORECASE)
            if m_th:
                tname = m_th.group(1)
                with target_box.thread(tname):
                    i = parse_block_lines(i + 1, indent_level + 4, target_box)
                continue

            m_call = re.match(r"^call\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s*\((.*?)\))?(?:\s+times\s+(.+))?$", text, re.IGNORECASE)
            if not m_call:
                m_call = re.match(r"^([A-Za-z_][A-Za-z0-9_]*)\s*\((.*?)\)(?:\s+times\s+(.+))?$", text, re.IGNORECASE)
                if m_call and m_call.group(1).lower() in (
                    "if", "while", "for", "repeat", "wait", "switch", "case", "output", "beacon", "motor", "motors",
                    "stop", "sensor", "button", "light", "color", "display", "image", "images", "sound", "note", "tone", "synth", "melody", "cue", "say", "speak",
                    "abs", "min", "max", "clamp", "sin", "cos", "sqrt", "log2", "pow"
                ):
                    m_call = None

            if m_call:
                pname = m_call.group(1)
                raw_args = m_call.group(2)
                times_tok = m_call.group(3)
                times = int(resolve_token(times_tok)) if times_tok else 1
                args = []
                kwargs = {}
                if raw_args:
                    for arg_raw in _split_arguments(raw_args):
                        arg_clean = arg_raw.strip()
                        if "=" in arg_clean and not any(arg_clean.startswith(q) for q in ('"', "'")):
                            k, v = arg_clean.split("=", 1)
                            kwargs[k.strip()] = resolve_token(v.strip())
                        else:
                            args.append(resolve_token(arg_clean))
                target_box.call(pname, *args, times=times, **kwargs)
                i += 1
                continue

            if text.lower() == "return":
                target_box.return_procedure()
                i += 1
                continue

            m_set = re.match(r"^(?:set|let)\s+([A-Za-z_][A-Za-z0-9_]*)(?:\[(\d+)\])?\s*=\s*(.+)$", text, re.IGNORECASE)
            if m_set:
                vname = m_set.group(1).lower()
                arr_idx = m_set.group(2)
                expr = m_set.group(3).strip()
                if arr_idx is not None:
                    if vname not in arrays:
                        fail(f"'{vname}' is not an array", line_no)
                    slot = arrays[vname]["slots"][int(arr_idx)]
                    target_box.set_var(slot, expr)
                else:
                    target_box.set_var(vname, expr)
                i += 1
                continue

            m_mrun = re.match(r"^motor\s+([A-D])\s+(forward|reverse)\s+(.+)$", text, re.IGNORECASE)
            if m_mrun and not re.search(r"\brotations?\b", text, re.IGNORECASE):
                port = m_mrun.group(1).upper()
                dir_str = m_mrun.group(2).lower()
                spd_tok = resolve_token(m_mrun.group(3))
                try:
                    spd = int(spd_tok)
                except ValueError:
                    spd = spd_tok
                target_box.motor(port, speed=spd, direction=dir_str)
                i += 1
                continue

            m_mrot = re.match(r"^motor\s+([A-D])\s+(forward|reverse)\s+rotations?\s+(.+)\s+at\s+(.+)$", text, re.IGNORECASE)
            if m_mrot:
                port = m_mrot.group(1).upper()
                dir_str = m_mrot.group(2).lower()
                rot_tok = resolve_token(m_mrot.group(3))
                spd_tok = resolve_token(m_mrot.group(4))
                try:
                    rot = float(rot_tok)
                except ValueError:
                    rot = rot_tok
                try:
                    spd = int(spd_tok)
                except ValueError:
                    spd = spd_tok
                target_box.motor(port, speed=spd, direction=dir_str, rotations=rot)
                i += 1
                continue

            m_dt = re.match(r"^drivetrain\s+(.+)$", text, re.IGNORECASE)
            if m_dt:
                dt_args_raw = m_dt.group(1).strip()
                left = "A"
                right = "B"
                wheel_dia = 54.0
                track_w = 135.0
                tokens = re.findall(r'[A-Za-z_]+=[^\s,]+|[^\s,]+', dt_args_raw)
                has_kw = any("=" in tok for tok in tokens)
                if has_kw:
                    for tok in tokens:
                        if "=" in tok:
                            k, v = tok.split("=", 1)
                            k = k.strip().lower()
                            v = v.strip()
                            if k in ("left", "l", "motor_left"):
                                left = v.upper()
                            elif k in ("right", "r", "motor_right"):
                                right = v.upper()
                            elif k in ("wheel_diameter", "wheel_dia", "wheel", "dia", "diameter"):
                                wheel_dia = float(v)
                            elif k in ("track_width", "track", "width", "axle_track", "axle"):
                                track_w = float(v)
                elif tokens:
                    if len(tokens) >= 2:
                        left = tokens[0].upper()
                        right = tokens[1].upper()
                    if len(tokens) >= 3:
                        wheel_dia = float(tokens[2])
                    if len(tokens) >= 4:
                        track_w = float(tokens[3])
                target_box.set_drivetrain(left=left, right=right, wheel_diameter=wheel_dia, track_width=track_w)
                i += 1
                continue

            m_drive = re.match(r"^drive\s+(forward|reverse|fwd|rev)\s+(.+?)(?:\s*(cm|mm|inches|in))?(?:\s+at\s+(.+?))?$", text, re.IGNORECASE)
            if m_drive:
                dir_str = "forward" if m_drive.group(1).lower().startswith("f") else "reverse"
                dist_tok = resolve_token(m_drive.group(2))
                dist_val = int(dist_tok) if re.match(r"^\d+$", dist_tok) else float(dist_tok)
                unit_str = (m_drive.group(3) or "cm").lower()
                if unit_str == "in":
                    unit_str = "inches"
                spd = int(resolve_token(m_drive.group(4))) if m_drive.group(4) else 40
                target_box.drive(direction=dir_str, distance=dist_val, unit=unit_str, speed=spd)
                i += 1
                continue

            m_turn = re.match(r"^turn\s+(left|right)\s+(.+?)(?:\s*(?:deg|degrees?))?(?:\s+at\s+(.+?))?$", text, re.IGNORECASE)
            if m_turn:
                dir_str = m_turn.group(1).lower()
                deg_tok = resolve_token(m_turn.group(2))
                deg_val = int(deg_tok) if re.match(r"^\d+$", deg_tok) else float(deg_tok)
                spd = int(resolve_token(m_turn.group(3))) if m_turn.group(3) else 35
                target_box.turn(direction=dir_str, degrees=deg_val, speed=spd)
                i += 1
                continue

            m_nav = re.match(
                r"^navigate(?:\s+to)?\s+x\s+(.+?)\s+y\s+(.+?)(?:\s*(?:cm)?)?(?:\s+(?:at\s+)?(\d+))?$",
                text,
                re.IGNORECASE,
            )
            if m_nav:
                n_x = float(resolve_token(m_nav.group(1)))
                n_y = float(resolve_token(m_nav.group(2)))
                n_spd = int(m_nav.group(3)) if m_nav.group(3) else 40
                target_box.navigate_to(n_x, n_y, speed=n_spd)
                i += 1
                continue

            m_pair = re.match(r"^motors\s+([A-D])\s+(forward|reverse)\s+(.+?)\s+and\s+([A-D])\s+(forward|reverse)\s+(.+?)(?:\s+for\s+(.+?)\s+rotations?)?$", text, re.IGNORECASE)
            if m_pair:
                m1 = {"port": m_pair.group(1).upper(), "direction": m_pair.group(2).lower(), "speed": int(m_pair.group(3))}
                m2 = {"port": m_pair.group(4).upper(), "direction": m_pair.group(5).lower(), "speed": int(m_pair.group(6))}
                rot_str = m_pair.group(7)
                action = "rotations" if rot_str else "indefinite"
                rot = float(rot_str) if rot_str else None
                target_box.motor_pair(m1, m2, action=action, rotations=rot)
                i += 1
                continue

            m_join = re.match(
                r"^(?:wait\s+for\s+thread|wait\s+for|join\s+thread|join)\s+([A-Za-z_][A-Za-z0-9_]*)(?:\s+timeout\s+(\d+(?:\.\d+)?)(?:\s*(?:s|sec|seconds?))?)?$",
                text,
                re.IGNORECASE,
            )
            if m_join and m_join.group(1).lower() not in ("seconds", "sec", "s", "ms", "a", "b", "c", "d"):
                t_name = m_join.group(1).strip()
                t_out = float(m_join.group(2)) if m_join.group(2) else None
                target_box.wait_for_thread(t_name, timeout=t_out)
                i += 1
                continue

            m_wait = re.match(r"^wait\s+(?!until\b)(.+)$", text, re.IGNORECASE)
            if m_wait:
                sec_tok = resolve_token(m_wait.group(1))
                try:
                    sec = float(sec_tok) if "." in sec_tok else int(sec_tok)
                except ValueError:
                    sec = sec_tok
                target_box.wait(sec)
                i += 1
                continue

            if re.match(r"^stop(?:\s+all)?(?:\s+motors?)?$", text, re.IGNORECASE):
                target_box.stop("all")
                i += 1
                continue

            m_mstop = re.match(r"^stop\s+motors?\s+([A-D])$", text, re.IGNORECASE)
            if m_mstop:
                target_box.stop(m_mstop.group(1).upper())
                i += 1
                continue

            m_out = re.match(
                r"^(?:set\s+)?(?:led\s+output|led|output)(?:\s+(?:port|channel))?\s+(\d+)(?:\s+to|\s*=)?\s+(.+)$",
                text,
                re.IGNORECASE,
            )
            if m_out:
                p_num = int(m_out.group(1))
                if p_num not in (0, 1, 2):
                    fail(f"Output port must be 1 or 2, got '{p_num}'", line_no)
                ch = (p_num - 1) if (p_num == 2 or (p_num == 1 and not re.search(r"\bchannel\b", text, re.IGNORECASE))) else p_num
                color_raw = re.sub(r"\s+", "", m_out.group(2).strip().lower())
                if color_raw not in ("off", "red", "green", "yellow", "notset"):
                    fail(f"Invalid output color '{m_out.group(2)}'. Expected off, red, green, yellow, or not set", line_no)
                target_box.output(ch, color_raw)
                i += 1
                continue

            m_beacon = re.match(
                r"^(?:set\s+)?(?:robot\s+)?beacon(?:\s+status)?(?:\s+to|\s*=)?\s+(.+)$",
                text,
                re.IGNORECASE,
            )
            if m_beacon:
                try:
                    target_box.beacon(m_beacon.group(1))
                except ValueError as e:
                    fail(str(e), line_no)
                i += 1
                continue

            if re.match(r"^stop\s+sound$", text, re.IGNORECASE):
                target_box.sound(0, action=3, volume=0)
                i += 1
                continue

            m_snd = re.match(r"^(?:play\s+)?sound\s+(\d+)(?:\s+(wait|once|loop))?(?:\s+(?:at\s+)?(\d+)\s*%)?$", text, re.IGNORECASE)
            if m_snd:
                sid = int(m_snd.group(1))
                mode = (m_snd.group(2) or "wait").lower()
                act = 0 if mode == "once" else (2 if mode == "loop" else 1)
                vol = int(m_snd.group(3)) if m_snd.group(3) else 100
                target_box.sound(sid, action=act, volume=vol)
                i += 1
                continue

            m_pnote = re.match(
                r"^(?:play\s+)?note\s+([A-G][b#]?[0-8])(?:\s*\([^)]*\))?(?:\s+(?:for\s+(.+?)|(?!at\b)(\d+(?:\.\d+)?|[a-z_][a-z0-9_]*))(?:\s*(?:s|sec|seconds?))?)?(?:\s+(?:at\s+)?(\d+)\s*%)?$",
                text,
                re.IGNORECASE,
            )
            if m_pnote:
                n_name = m_pnote.group(1).upper()
                dur_raw = m_pnote.group(2) if m_pnote.group(2) is not None else m_pnote.group(3)
                dur = float(resolve_token(dur_raw)) if dur_raw else 0.5
                vol = int(m_pnote.group(4)) if m_pnote.group(4) is not None else 100
                target_box.note(n_name, dur, volume=vol)
                i += 1
                continue

            m_csynth = re.match(
                r"^(?:play\s+)?synth\s+(square|sine|sawtooth|triangle|noise)\s+from\s+(.+?)\s+to\s+(.+?)\s+for\s+(.+?)(?:\s*(?:s|sec|seconds?))?(?:\s+(?:at\s+)?(\d+)\s*%)?$",
                text,
                re.IGNORECASE,
            )
            if m_csynth:
                wf = m_csynth.group(1).lower()
                sf = float(resolve_token(m_csynth.group(2)))
                ef = float(resolve_token(m_csynth.group(3)))
                dur = float(resolve_token(m_csynth.group(4)))
                vol = int(m_csynth.group(5)) if m_csynth.group(5) is not None else 100
                target_box.synth_custom(wf, sf, ef, dur, volume=vol)
                i += 1
                continue

            m_psynth = re.match(
                r"^(?:play\s+)?(?:synth|effect)\s+([A-Za-z0-9_]+)(?:\s+(?:at\s+)?(\d+)\s*%)?$",
                text,
                re.IGNORECASE,
            )
            if m_psynth:
                eff = m_psynth.group(1).lower()
                vol = int(m_psynth.group(2)) if m_psynth.group(2) is not None else 100
                target_box.synth(eff, volume=vol)
                i += 1
                continue

            m_ptone = re.match(
                r"^(?:play\s+)?tone\s+(?:(.+?)(?:\s*Hz)?\s+for\s+(.+?)|(\d+(?:\.\d+)?|[a-z_][a-z0-9_]*)(?:\s*Hz)?\s+(\d+(?:\.\d+)?|[a-z_][a-z0-9_]*))(?:\s*(?:s|sec|seconds?))?(?:\s+(?:at\s+)?(\d+)\s*%)?$",
                text,
                re.IGNORECASE,
            )
            if m_ptone:
                freq_raw = m_ptone.group(1) if m_ptone.group(1) is not None else m_ptone.group(3)
                dur_raw = m_ptone.group(2) if m_ptone.group(2) is not None else m_ptone.group(4)
                freq = float(resolve_token(freq_raw))
                dur = float(resolve_token(dur_raw))
                vol = int(m_ptone.group(5)) if m_ptone.group(5) is not None else 100
                target_box.tone(freq, dur, volume=vol)
                i += 1
                continue

            m_pmelody = re.match(
                r'^(?:play\s+)?melody\s+(?:"(.*?)"|([A-Za-z0-9_]+))(?:\s+(?:at\s+)?(\d+)\s*%)?$',
                text,
                re.IGNORECASE,
            )
            if m_pmelody:
                mel = m_pmelody.group(1) or m_pmelody.group(2)
                vol = int(m_pmelody.group(3)) if m_pmelody.group(3) is not None else 100
                target_box.melody(mel, volume=vol)
                i += 1
                continue

            m_pcue = re.match(
                r'^(?:play\s+)?cue(?:\s+([A-Za-z0-9_]+)|\s*\(\s*["\']?([A-Za-z0-9_]+)["\']?\s*\))(?:\s+(nowait|wait|once))?(?:\s+(?:at\s+)?(\d+)\s*%)?$',
                text,
                re.IGNORECASE,
            )
            if m_pcue:
                c_name = (m_pcue.group(1) or m_pcue.group(2)).lower()
                mode = (m_pcue.group(3) or "wait").lower()
                wait_b = mode not in ("nowait", "once")
                vol = int(m_pcue.group(4)) if m_pcue.group(4) is not None else 100
                target_box.cue(c_name, volume=vol, wait=wait_b)
                i += 1
                continue

            m_psay = re.match(
                r'^(?:say|speak)(?:\s+(?:"(.*?)"|([A-Za-z0-9_]+))|\s*\(\s*["\'](.*?)["\']\s*\))(?:\s+(nowait|wait|once))?(?:\s+(?:at\s+)?(\d+)\s*%)?$',
                text,
                re.IGNORECASE,
            )
            if m_psay:
                p_text = (m_psay.group(1) or m_psay.group(2) or m_psay.group(3)).lower()
                mode = (m_psay.group(4) or "wait").lower()
                wait_b = mode not in ("nowait", "once")
                vol = int(m_psay.group(5)) if m_psay.group(5) is not None else 100
                target_box.say(p_text, volume=vol, wait=wait_b)
                i += 1
                continue

            m_imgs = re.match(r"^images?\s+([a-z0-9_]+)$", text, re.IGNORECASE)
            if m_imgs:
                preset = m_imgs.group(1).lower()
                target_box.generate_procedural_animation(preset)
                i += 1
                continue

            if re.match(r"^display\s+clear$", text, re.IGNORECASE):
                target_box.display_clear()
                i += 1
                continue

            m_dimg = re.match(r"^display\s+image\s+([a-z0-9_]+)$", text, re.IGNORECASE)
            if m_dimg:
                target = m_dimg.group(1).lower()
                if not target_box._images and target != "clear":
                    from .image import DASHBOARD_SCREENS
                    if target in DASHBOARD_SCREENS:
                        target_box.generate_procedural_animation("dashboard")
                    else:
                        target_box.generate_procedural_animation("eyes")
                target_box.display_image(target)
                i += 1
                continue

            m_dtxt = re.match(r'^display(?:\s+line\s+([1-4]))?\s+"(.*)"$', text, re.IGNORECASE)
            if m_dtxt:
                line_idx = int(m_dtxt.group(1) or 1) - 1
                dstr = m_dtxt.group(2)
                target_box.display_text(line_idx, dstr)
                i += 1
                continue

            m_sled = re.match(
                r"^(?:set\s+)?sensor[-_\s]led\s+(?:port\s+)?([1-6])(?:\s+to|\s*=)?\s+(on|off)$",
                text,
                re.IGNORECASE,
            )
            if m_sled:
                port = int(m_sled.group(1))
                state = m_sled.group(2).upper()
                target_box.sensor_led(port, state)
                i += 1
                continue

            m_sgain = re.match(
                r"^(?:set\s+)?sensor[-_\s]gain\s+(?:port\s+)?([1-6])(?:\s+to|\s*=)?\s+(?:S([0-2])|([0-2]))$",
                text,
                re.IGNORECASE,
            )
            if m_sgain:
                port = int(m_sgain.group(1))
                gain = int(m_sgain.group(2) if m_sgain.group(2) is not None else m_sgain.group(3))
                target_box.sensor_gain(port, gain)
                i += 1
                continue

            if re.match(r"^stop\s+all\s+threads$", text, re.IGNORECASE):
                target_box.stop_all_threads()
                i += 1
                continue

            if re.match(r"^stop\s+thread$", text, re.IGNORECASE):
                target_box.stop_thread()
                i += 1
                continue

            if re.match(r"^break$", text, re.IGNORECASE):
                target_box.break_loop()
                i += 1
                continue

            if re.match(r"^continue$", text, re.IGNORECASE):
                target_box.continue_loop()
                i += 1
                continue

            # High-level differential navigation commands
            m_drive = re.match(
                r"^drive\s+(forward|reverse)\s+(.+?)(?:\s*cm)?(?:\s+(?:at\s+)?(\d+))?$",
                text,
                re.IGNORECASE,
            )
            if m_drive:
                d_dir = m_drive.group(1).lower()
                d_cm = float(resolve_token(m_drive.group(2)))
                d_spd = int(m_drive.group(3)) if m_drive.group(3) else 50
                target_box.drive_distance(d_cm, speed=d_spd, direction=d_dir)
                i += 1
                continue

            m_turn = re.match(
                r"^turn\s+(right|left)\s+(.+?)(?:\s*deg(?:rees)?)?(?:\s+(?:at\s+)?(\d+))?$",
                text,
                re.IGNORECASE,
            )
            if m_turn:
                t_dir = m_turn.group(1).lower()
                t_deg = float(resolve_token(m_turn.group(2)))
                t_spd = int(m_turn.group(3)) if m_turn.group(3) else 40
                target_box.turn_degrees(t_deg, speed=t_spd, direction=t_dir)
                i += 1
                continue

            m_nav = re.match(
                r"^navigate(?:\s+to)?\s+x\s+(.+?)\s+y\s+(.+?)(?:\s*(?:cm)?)?(?:\s+(?:at\s+)?(\d+))?$",
                text,
                re.IGNORECASE,
            )
            if m_nav:
                n_x = float(resolve_token(m_nav.group(1)))
                n_y = float(resolve_token(m_nav.group(2)))
                n_spd = int(m_nav.group(3)) if m_nav.group(3) else 40
                target_box.navigate_to(n_x, n_y, speed=n_spd)
                i += 1
                continue

            m_pivot = re.match(
                r"^pivot\s+(right|left)\s+on\s+(right|left)\s+(.+?)(?:\s*deg(?:rees)?)?(?:\s+(?:at\s+)?(\d+))?$",
                text,
                re.IGNORECASE,
            )
            if m_pivot:
                p_dir = m_pivot.group(1).lower()
                p_on = m_pivot.group(2).lower()
                p_deg = float(resolve_token(m_pivot.group(3)))
                p_spd = int(m_pivot.group(4)) if m_pivot.group(4) else 40
                target_box.pivot_turn(p_deg, speed=p_spd, direction=p_dir, pivot_on=p_on)
                i += 1
                continue

            m_steer = re.match(
                r"^steer\s+([+-]?\d+(?:\.\d+)?)(?:\s+(?:at\s+)?(\d+))?(?:\s+for\s+(.+?)\s+rotations?)?$",
                text,
                re.IGNORECASE,
            )
            if m_steer:
                s_ratio = float(m_steer.group(1))
                s_spd = int(m_steer.group(2)) if m_steer.group(2) else 50
                s_rot = float(m_steer.group(3)) if m_steer.group(3) else None
                target_box.steer(s_ratio, speed=s_spd, rotations=s_rot)
                i += 1
                continue

            m_tare = re.match(
                r"^tare\s+(?:(light|light1|light2|lightdiff|light_diff)\s*\(\s*([1-6])\s*\)|(optical|light|light1|light2|lightdiff|light_diff)(?:\s+port)?\s+([1-6]))(?:\s+(?:into|as|to)\s+([A-Za-z_][A-Za-z0-9_]*))?(?:\s+led\s+(on|off))?$",
                text,
                re.IGNORECASE,
            )
            if m_tare:
                raw_ch = (m_tare.group(1) or m_tare.group(3) or "light").lower()
                t_ch = "light" if raw_ch in ("optical", "light1") else ("lightdiff" if raw_ch == "light_diff" else raw_ch)
                t_port = int(m_tare.group(2) or m_tare.group(4))
                t_var = (m_tare.group(5) or "baseline").lower()
                t_led = (m_tare.group(6) or "on").lower() == "on"
                target_box.tare_optical(port=t_port, var_name=t_var, channel=t_ch, enable_led=t_led)
                i += 1
                continue

            m_lfd = re.match(
                r"^(?:follow[_\s]+line[_\s]+diff|differential[_\s]+line[_\s]+follow(?:er)?)(?:\s+(.*))?$",
                text,
                re.IGNORECASE,
            )
            if m_lfd:
                args_txt = (m_lfd.group(1) or "").strip()
                lfd_port, lfd_margin, lfd_spd, lfd_turn, lfd_iter = 1, 15, 40, 15, 20
                if args_txt:
                    pm = re.search(r"(?:^|\s)(?:port\s+)?([1-6])(?=\s|$)", args_txt, re.IGNORECASE)
                    if pm:
                        lfd_port = int(pm.group(1))
                    mm = re.search(r"(?:^|\s)margin\s+(\d+)(?=\s|$)", args_txt, re.IGNORECASE)
                    if mm:
                        lfd_margin = int(mm.group(1))
                    sm = re.search(r"(?:^|\s)speed\s+(\d+)(?=\s|$)", args_txt, re.IGNORECASE)
                    if sm:
                        lfd_spd = int(sm.group(1))
                    tm = re.search(r"(?:^|\s)turn\s+(\d+)(?=\s|$)", args_txt, re.IGNORECASE)
                    if tm:
                        lfd_turn = int(tm.group(1))
                    im = re.search(r"(?:^|\s)(?:iterations|max)\s+(\d+)(?=\s|$)", args_txt, re.IGNORECASE)
                    if im:
                        lfd_iter = int(im.group(1))
                target_box.differential_line_follower(
                    port=lfd_port,
                    margin=lfd_margin,
                    base_speed=lfd_spd,
                    turn_speed=lfd_turn,
                    max_iterations=lfd_iter,
                )
                i += 1
                continue

            m_lf = re.match(
                r"^(?:line[_\s]+follow(?:er)?|follow[_\s]+line)(?:\s+(?:left\s+|port\s+|sensor\s+)?(\d+))?(?:\s+(?:right\s+)?(\d+))?(?:\s+threshold\s+(\d+))?(?:\s+speed\s+(\d+))?(?:\s+iterations\s+(\d+))?$",
                text,
                re.IGNORECASE,
            )
            if m_lf:
                p1 = int(m_lf.group(1)) if m_lf.group(1) else 3
                p2 = int(m_lf.group(2)) if m_lf.group(2) else p1
                thresh = int(m_lf.group(3)) if m_lf.group(3) else 50
                spd = int(m_lf.group(4)) if m_lf.group(4) else 40
                max_iter = int(m_lf.group(5)) if m_lf.group(5) else 15
                target_box.line_follower(
                    left_sensor_port=p1, right_sensor_port=p2, threshold=thresh, base_speed=spd, max_iterations=max_iter
                )
                i += 1
                continue

            m_wf = re.match(
                r"^wall\s+follow(?:er)?(?:\s+port\s+(\d+))?(?:\s+target\s+(\d+))?(?:\s+speed\s+(\d+))?$",
                text,
                re.IGNORECASE,
            )
            if m_wf:
                dp = int(m_wf.group(1)) if m_wf.group(1) else 2
                tgt = float(m_wf.group(2)) if m_wf.group(2) else 200.0
                spd = int(m_wf.group(3)) if m_wf.group(3) else 40
                target_box.wall_follower(distance_port=dp, target_distance_mm=tgt, base_speed=spd)
                i += 1
                continue

            m_ao = re.match(
                r"^avoid\s+obstacles?(?:\s+port\s+(\d+))?(?:\s+stop\s+(\d+))?(?:\s+speed\s+(\d+))?$",
                text,
                re.IGNORECASE,
            )
            if m_ao:
                dp = int(m_ao.group(1)) if m_ao.group(1) else 2
                dist = float(m_ao.group(2)) if m_ao.group(2) else 180.0
                spd = int(m_ao.group(3)) if m_ao.group(3) else 50
                target_box.obstacle_avoidance(distance_port=dp, stop_distance_mm=dist, speed=spd)
                i += 1
                continue

            # Wait Until (with optional timeout and else branch)
            m_wu = re.match(r"^wait\s+until\s+(.+?)(?:\s+timeout\s+(\d+(?:\.\d+)?)(?:\s*(?:s|sec|seconds?))?)?(?:\s+max\s+(\d+))?\s*(:)?$", text, re.IGNORECASE)
            if m_wu:
                wu_cond = m_wu.group(1).strip()
                wu_timeout = float(m_wu.group(2)) if m_wu.group(2) else None
                wu_max = int(m_wu.group(3)) if m_wu.group(3) else (int(round(wu_timeout / 0.1)) if wu_timeout else 20)
                has_colon = bool(m_wu.group(4))
                if has_colon:
                    target_box.wait_until(wu_cond, max_iterations=wu_max, timeout=wu_timeout)
                    with target_box.if_condition(wu_cond):
                        i = parse_block_lines(i + 1, indent_level + 4, target_box)
                    while i < len(processed_lines):
                        next_raw = processed_lines[i]
                        if not next_raw or next_raw.strip().startswith("#"):
                            i += 1
                            continue
                        next_indent = len(next_raw) - len(next_raw.lstrip())
                        if next_indent != indent_level:
                            break
                        next_text = next_raw.strip()
                        if next_text.startswith("else:"):
                            with target_box.else_branch():
                                i = parse_block_lines(i + 1, indent_level + 4, target_box)
                            break
                        else:
                            break
                else:
                    target_box.wait_until(wu_cond, max_iterations=wu_max, timeout=wu_timeout)
                    i += 1
                continue

            # Repeat Until
            m_rep_u = re.match(r"^repeat\s+until\s+(.+?)\s+max\s+(\d+)\s*:$", text, re.IGNORECASE)
            if m_rep_u:
                u_cond = _normalize_button_conditions(m_rep_u.group(1).strip())
                u_max = int(m_rep_u.group(2))
                with target_box.repeat_until(u_cond, max_iterations=u_max):
                    i = parse_block_lines(i + 1, indent_level + 4, target_box)
                continue

            # For <var> = <start> to <end> [step <step>]:
            m_fr = re.match(
                r"^for\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.+?)\s+to\s+(.+?)(?:\s+step\s+(.+))?\s*:$",
                text,
                re.IGNORECASE,
            )
            if m_fr:
                f_var = m_fr.group(1)
                f_start = int(resolve_token(m_fr.group(2)))
                f_stop = int(resolve_token(m_fr.group(3)))
                f_step = int(resolve_token(m_fr.group(4))) if m_fr.group(4) else (1 if f_start <= f_stop else -1)
                with target_box.for_range(f_var, f_start, f_stop, f_step):
                    i = parse_block_lines(i + 1, indent_level + 4, target_box)
                continue

            # Switch / Case / Default
            m_sw = re.match(r"^switch\s+(.+?)\s*:$", text, re.IGNORECASE)
            if m_sw:
                sw_expr = m_sw.group(1).strip()
                with target_box.switch(sw_expr) as sw:
                    i += 1
                    while i < len(processed_lines):
                        raw_c = processed_lines[i]
                        if not raw_c or raw_c.strip().startswith("#"):
                            i += 1
                            continue
                        c_indent = len(raw_c) - len(raw_c.lstrip())
                        if c_indent < indent_level + 4:
                            break
                        c_text = raw_c.strip()
                        m_case = re.match(r"^case\s+(.+?)\s*:$", c_text, re.IGNORECASE)
                        m_def = re.match(r"^default\s*:$", c_text, re.IGNORECASE)
                        if m_case:
                            val_expr = m_case.group(1).strip()
                            m_rng = re.match(r"^(.+?)\s+to\s+(.+)$", val_expr, re.IGNORECASE)
                            if m_rng:
                                low = resolve_token(m_rng.group(1))
                                high = resolve_token(m_rng.group(2))
                                with sw.case_range(low, high):
                                    i = parse_block_lines(i + 1, indent_level + 8, target_box)
                            else:
                                vals = [resolve_token(v.strip()) for v in val_expr.split(",")]
                                with sw.case(*vals):
                                    i = parse_block_lines(i + 1, indent_level + 8, target_box)
                            continue
                        elif m_def:
                            with sw.default():
                                i = parse_block_lines(i + 1, indent_level + 8, target_box)
                            continue
                        else:
                            fail(f"Expected 'case' or 'default' inside switch block, got: '{c_text}'", i + 1)
                continue

            # Event Handlers (VEX-style When ... / On ...)
            m_ws = re.match(r"^(?:when|on)\s+started\s*:$", text, re.IGNORECASE)
            if m_ws:
                with target_box.when_started():
                    i = parse_block_lines(i + 1, indent_level + 4, target_box)
                continue

            m_wbtn = re.match(
                r"^(?:when|on)\s+button\s*\(\s*(\d+)\s*\)\s+(pressed|released)\s*:$", text, re.IGNORECASE
            )
            if m_wbtn:
                p_num = int(m_wbtn.group(1))
                ev = m_wbtn.group(2).lower()
                ctx = (
                    target_box.when_button_pressed(p_num)
                    if ev == "pressed"
                    else target_box.when_button_released(p_num)
                )
                with ctx:
                    i = parse_block_lines(i + 1, indent_level + 4, target_box)
                continue

            m_wdist = re.match(
                r"^(?:when|on)\s+distance\s*\(\s*(\d+)\s*\)\s*(<|<=|>|>=)\s*(\d+(?:\.\d+)?)\s*:$",
                text,
                re.IGNORECASE,
            )
            if m_wdist:
                p_num = int(m_wdist.group(1))
                op = m_wdist.group(2)
                t_val = float(m_wdist.group(3))
                ctx = (
                    target_box.when_distance_less_than(p_num, t_val)
                    if op in ("<", "<=")
                    else target_box.when_distance_greater_than(p_num, t_val)
                )
                with ctx:
                    i = parse_block_lines(i + 1, indent_level + 4, target_box)
                continue

            m_wsound = re.match(
                r"^(?:when|on)\s+(?:sound|mic\(\))\s*(?:>|>=)\s*(\d+(?:\.\d+)?)\s*:$",
                text,
                re.IGNORECASE,
            )
            if m_wsound:
                s_thresh = float(m_wsound.group(1))
                with target_box.when_sound_greater_than(s_thresh):
                    i = parse_block_lines(i + 1, indent_level + 4, target_box)
                continue

            m_wtmr = re.match(
                r"^(?:when|on)\s+timer\s*(?:>|>=)\s*(\d+(?:\.\d+)?)\s*:$", text, re.IGNORECASE
            )
            if m_wtmr:
                sec = float(m_wtmr.group(1))
                with target_box.when_timer_elapsed(sec):
                    i = parse_block_lines(i + 1, indent_level + 4, target_box)
                continue

            m_wev = re.match(
                r"^every\s+(\d+(?:\.\d+)?)(?:\s*(?:seconds?|s))?\s*:$", text, re.IGNORECASE
            )
            if m_wev:
                sec = float(m_wev.group(1))
                with target_box.every(sec):
                    i = parse_block_lines(i + 1, indent_level + 4, target_box)
                continue

            if re.match(r"^(?:loop|while\s+true)\s*:$", text, re.IGNORECASE):
                with target_box.loop_forever():
                    i = parse_block_lines(i + 1, indent_level + 4, target_box)
                continue

            m_while = re.match(r"^while\s+(.+?)\s+max\s+(\d+)\s*:$", text, re.IGNORECASE)
            if m_while:
                cond = _normalize_button_conditions(m_while.group(1).strip())
                max_iter = int(m_while.group(2))
                with target_box.while_loop(cond, max_iterations=max_iter):
                    i = parse_block_lines(i + 1, indent_level + 4, target_box)
                continue

            m_rep = re.match(r"^(?:repeat\s+(.+)|for\s+(.+)\s+times)\s*:$", text, re.IGNORECASE)
            if m_rep:
                t_expr = (m_rep.group(1) or m_rep.group(2)).strip()
                resolved_t = resolve_token(t_expr)
                try:
                    times = int(float(resolved_t))
                    with target_box.repeat(times):
                        i = parse_block_lines(i + 1, indent_level + 4, target_box)
                except (ValueError, TypeError):
                    counter_var = f"_rep_{line_no}"
                    target_box.set_var(counter_var, 0)
                    with target_box.while_loop(f"{counter_var} < {t_expr}", max_iterations=20):
                        i = parse_block_lines(i + 1, indent_level + 4, target_box)
                        target_box.inc_var(counter_var, 1)
                continue

            m_if = re.match(r"^if\s+(.+)\s*:$", text, re.IGNORECASE)
            if m_if:
                cond_str = _normalize_button_conditions(m_if.group(1).strip())
                m_dist = re.match(r"^distance\s*\(\s*(\d+)\s*\)\s*(<|<=|>|>=|==|!=)\s*(.+)$", cond_str, re.IGNORECASE)
                m_btn = re.match(r"^button\s*\(\s*(\d+)\s*\)\s*(==|!=)\s*([01])$", cond_str, re.IGNORECASE)
                if m_dist:
                    port = int(m_dist.group(1))
                    op = m_dist.group(2)
                    thresh = float(m_dist.group(3))
                    with target_box.if_distance(port, op, thresh):
                        i = parse_block_lines(i + 1, indent_level + 4, target_box)
                elif m_btn:
                    port = int(m_btn.group(1))
                    pressed = (m_btn.group(3) == "1") if m_btn.group(2) == "==" else (m_btn.group(3) == "0")
                    with target_box.if_button(port, pressed=pressed):
                        i = parse_block_lines(i + 1, indent_level + 4, target_box)
                else:
                    with target_box.if_condition(cond_str):
                        i = parse_block_lines(i + 1, indent_level + 4, target_box)

                # Check for elif / elseif / else chains
                while i < len(processed_lines):
                    next_raw = processed_lines[i]
                    if not next_raw or next_raw.strip().startswith("#"):
                        i += 1
                        continue
                    next_indent = len(next_raw) - len(next_raw.lstrip())
                    if next_indent != indent_level:
                        break
                    next_text = next_raw.strip()
                    m_elif = re.match(r"^(?:elif|elseif)\s+(.+)\s*:$", next_text, re.IGNORECASE)
                    if m_elif:
                        elif_cond = _normalize_button_conditions(m_elif.group(1).strip())
                        with target_box.elif_condition(elif_cond):
                            i = parse_block_lines(i + 1, indent_level + 4, target_box)
                        continue
                    elif next_text.startswith("else:"):
                        with target_box.else_branch():
                            i = parse_block_lines(i + 1, indent_level + 4, target_box)
                        break
                    else:
                        break
                continue

            fail(f"Unknown command: '{text}'", line_no)

        return i

    parse_block_lines(0, 0, box)
    return box


def compile_text(
    source: str,
    name: str = "Text Program",
    compiled_at: datetime | None = None,
    *,
    audio_quality: str = "high",
) -> CompiledProgram:
    """Parse text source and compile directly to a native K'NEX CompiledProgram."""
    box = parse_text(source, name=name)
    return box.compile(compiled_at=compiled_at, audio_quality=audio_quality)


# Aliases for KinexBasic syntax
parse_kbasic = parse_text
compile_kbasic = compile_text
