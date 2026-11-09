"""Terminal text and Unicode box-drawing dashboard for K'NEX hardware."""

from __future__ import annotations

from typing import Any
from .state import extract_hardware_state


def render_dashboard(source: Any, *, use_color: bool = False) -> str:
    """Render a clean Unicode box-drawing dashboard representing hardware state."""
    state = extract_hardware_state(source)

    # ANSI color codes if enabled
    c_cyan = "\033[96m" if use_color else ""
    c_green = "\033[92m" if use_color else ""
    c_yellow = "\033[93m" if use_color else ""
    c_red = "\033[91m" if use_color else ""
    c_purple = "\033[95m" if use_color else ""
    c_dim = "\033[90m" if use_color else ""
    c_bold = "\033[1m" if use_color else ""
    c_reset = "\033[0m" if use_color else ""

    lines = []
    w = 74
    lines.append("┌" + "─" * w + "┐")

    # Header
    title = f"  {c_bold}{c_cyan}K'NEX CONTROL BOX{c_reset}"
    status_str = f"Status: {c_green}{state.status.upper()}{c_reset}  "
    # plain width calculation
    plain_title = "  K'NEX CONTROL BOX"
    plain_status = f"Status: {state.status.upper()}  "
    pad = w - len(plain_title) - len(plain_status)
    lines.append(f"│{title}{' ' * max(0, pad)}{status_str}│")

    prog_str = f"  Program: {state.program_name[:40]}"
    lines.append(f"│{prog_str}{' ' * max(0, w - len(prog_str))}│")
    lines.append("├" + "─" * w + "┤")

    # Middle columns: Motors (left, 30 chars), TriLEDs (center, 18 chars), LCD (right)
    col_hdr = "  MOTORS (A – D):              TRILEDS:           LCD DISPLAY:"
    lines.append(f"│{col_hdr}{' ' * max(0, w - len(col_hdr))}│")

    # Motor rows
    motor_lines = []
    for port in ("A", "B", "C", "D"):
        m = state.motors[port]
        if m.connected and (m.speed > 0 or m.action != "stopped"):
            arr = "▶" if m.direction in ("fwd", "forward") else "◀"
            rot_info = f" ({m.rotations} rot)" if m.rotations is not None else ""
            txt = f"[{port}] {arr} {m.direction.upper()} {m.speed}%{rot_info}"
        elif m.connected:
            txt = f"[{port}] ■ STANDBY"
        else:
            txt = f"[{port}] ■ OFF"
        motor_lines.append(txt)

    # TriLED rows
    triled_lines = []
    for ch in (0, 1):
        out = state.outputs[ch]
        col_name = out.color.upper()
        symbol = "●" if col_name in ("RED", "GREEN", "YELLOW") else "○"
        triled_lines.append(f"[CH {ch}] {symbol} {col_name}")
    triled_lines.append("")
    triled_lines.append("")

    # LCD rows
    lcd_box = [
        "┌─────────────────┐",
        f"│ 0: {state.lcd.lines[0][:12]:<12} │",
        f"│ 1: {state.lcd.lines[1][:12]:<12} │",
        f"│ 2: {state.lcd.lines[2][:12]:<12} │",
        f"│ 3: {state.lcd.lines[3][:12]:<12} │",
        "└─────────────────┘",
    ]

    for row in range(4):
        m_txt = motor_lines[row] if row < len(motor_lines) else ""
        t_txt = triled_lines[row] if row < len(triled_lines) else ""
        l_txt = lcd_box[row + 1] if row + 1 < len(lcd_box) else ""
        row_str = f"   {m_txt:<27} {t_txt:<18} {l_txt}"
        lines.append(f"│{row_str}{' ' * max(0, w - len(row_str))}│")

    # Close middle and start sensor section
    lines.append("├" + "─" * w + "┤")
    s_hdr = "  SENSOR INPUT PORTS (1 – 6):"
    lines.append(f"│{s_hdr}{' ' * max(0, w - len(s_hdr))}│")

    for port in range(1, 7):
        s = state.sensors[port]
        s_name = s.display_name
        s_val = s.display_value
        row_txt = f"   [{port}] {s_name:<24} : {s_val}"
        lines.append(f"│{row_txt}{' ' * max(0, w - len(row_txt))}│")

    lines.append("└" + "─" * w + "┘")
    return "\n".join(lines)
