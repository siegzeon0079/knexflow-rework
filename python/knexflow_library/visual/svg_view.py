"""Pure-Python SVG vector renderer for K'NEX Control Box and peripherals."""

from __future__ import annotations

import html
from typing import Any
from .state import HardwareState, extract_hardware_state


def render_svg(source: Any) -> str:
    """Render a standalone, scalable SVG graphic of the hardware state."""
    state = extract_hardware_state(source)

    # Palette
    bg_color = "#0b0f19"
    box_body = "#161e2e"
    box_border = "#2d3748"
    card_bg = "#1f293d"
    card_border = "#374151"
    lcd_bg = "#031c26"
    lcd_text = "#38bdf8"
    accent_blue = "#3b82f6"

    svg_parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 640" width="100%" height="100%" '
        f'style="background-color: {bg_color}; font-family: -apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, monospace;">',
        '<defs>',
        '  <linearGradient id="boxGrad" x1="0" y1="0" x2="0" y2="1">',
        '    <stop offset="0%" stop-color="#1e293b" />',
        '    <stop offset="100%" stop-color="#0f172a" />',
        '  </linearGradient>',
        '  <linearGradient id="lcdGrad" x1="0" y1="0" x2="0" y2="1">',
        '    <stop offset="0%" stop-color="#021c27" />',
        '    <stop offset="100%" stop-color="#082f49" />',
        '  </linearGradient>',
        '  <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">',
        '    <feGaussianBlur stdDeviation="3" result="blur" />',
        '    <feMerge>',
        '      <feMergeNode in="blur" />',
        '      <feMergeNode in="SourceGraphic" />',
        '    </feMerge>',
        '  </filter>',
        '</defs>',
    ]

    # Outer Chassis
    svg_parts.append(
        f'<rect x="20" y="20" width="860" height="600" rx="20" ry="20" '
        f'fill="url(#boxGrad)" stroke="{box_border}" stroke-width="2" />'
    )

    # Top Header: Logo, Program Name, Status
    svg_parts.append(f'<text x="50" y="65" font-size="22" font-weight="900" fill="#38bdf8" letter-spacing="2">K\'NEX CONTROL BOX</text>')
    safe_prog_name = html.escape(state.program_name)
    svg_parts.append(f'<text x="50" y="90" font-size="13" font-weight="500" fill="#94a3b8">Program: {safe_prog_name}</text>')

    # Status Pill
    status_bg = "#10b981" if state.status.lower() in ("running", "configured") else "#64748b"
    svg_parts.append(
        f'<g transform="translate(730, 48)">'
        f'  <rect width="110" height="26" rx="13" fill="{status_bg}" opacity="0.2"/>'
        f'  <circle cx="15" cy="13" r="4" fill="{status_bg}"/>'
        f'  <text x="28" y="17" font-size="11" font-weight="700" fill="{status_bg}">{state.status.upper()}</text>'
        f'</g>'
    )

    # Motor Ports Section (Top Left)
    svg_parts.append('<text x="50" y="130" font-size="14" font-weight="700" fill="#e2e8f0" letter-spacing="1">MOTOR PORTS (A – D)</text>')

    motor_x = 50
    for port in ("A", "B", "C", "D"):
        m = state.motors[port]
        is_active = m.connected and (m.speed > 0 or m.action != "stopped")
        border_col = accent_blue if is_active else card_border
        hub_fill = "#1d4ed8" if is_active else "#334155"

        svg_parts.append(
            f'<g transform="translate({motor_x}, 145)">'
            f'  <rect width="90" height="135" rx="10" fill="{card_bg}" stroke="{border_col}" stroke-width="1.5"/>'
            f'  <rect x="0" y="0" width="90" height="24" rx="10" fill="#0f172a"/>'
            f'  <rect x="0" y="14" width="90" height="10" fill="#0f172a"/>'
            f'  <text x="45" y="17" font-size="11" font-weight="800" fill="#e2e8f0" text-anchor="middle">PORT {port}</text>'
            f'  <circle cx="45" cy="62" r="22" fill="{hub_fill}" opacity="0.4"/>'
            f'  <circle cx="45" cy="62" r="14" fill="{hub_fill}"/>'
            f'  <text x="45" y="66" font-size="13" font-weight="900" fill="#ffffff" text-anchor="middle">{m.arrow}</text>'
        )
        if m.connected and m.speed > 0:
            svg_parts.append(
                f'  <text x="45" y="98" font-size="12" font-weight="800" fill="#38bdf8" text-anchor="middle">{m.speed}%</text>'
                f'  <text x="45" y="112" font-size="9" font-weight="600" fill="#94a3b8" text-anchor="middle">{m.direction.upper()}</text>'
            )
            if m.rotations is not None:
                svg_parts.append(f'  <text x="45" y="125" font-size="9" fill="#a78bfa" text-anchor="middle">{m.rotations} rot</text>')
        else:
            status_txt = "STANDBY" if m.connected else "OFF"
            svg_parts.append(f'  <text x="45" y="105" font-size="10" font-weight="600" fill="#64748b" text-anchor="middle">{status_txt}</text>')
        svg_parts.append('</g>')
        motor_x += 100

    # Center Outputs (TriLEDs)
    svg_parts.append('<text x="470" y="130" font-size="14" font-weight="700" fill="#e2e8f0" letter-spacing="1">TRILEDS</text>')
    triled_x = 470
    for ch in (0, 1):
        out = state.outputs[ch]
        led_color = out.hex_color
        is_lit = out.color.lower() in ("red", "green", "yellow")
        glow_attr = 'filter="url(#glow)"' if is_lit else ''

        svg_parts.append(
            f'<g transform="translate({triled_x}, 145)">'
            f'  <rect width="65" height="135" rx="10" fill="{card_bg}" stroke="{card_border}" stroke-width="1.5"/>'
            f'  <text x="32" y="24" font-size="11" font-weight="800" fill="#94a3b8" text-anchor="middle">CH {ch}</text>'
            f'  <circle cx="32" cy="65" r="14" fill="{led_color}" {glow_attr}/>'
            f'  <circle cx="32" cy="65" r="7" fill="#ffffff" opacity="0.3"/>'
            f'  <text x="32" y="105" font-size="10" font-weight="700" fill="{led_color}" text-anchor="middle">{out.color.upper()}</text>'
            f'</g>'
        )
        triled_x += 75

    # Center Right: Controller LCD Display
    svg_parts.append('<text x="635" y="130" font-size="14" font-weight="700" fill="#e2e8f0" letter-spacing="1">LCD DISPLAY</text>')
    svg_parts.append(
        f'<g transform="translate(635, 145)">'
        f'  <rect width="215" height="135" rx="10" fill="url(#lcdGrad)" stroke="#0284c7" stroke-width="1.5"/>'
        f'  <rect x="8" y="8" width="199" height="119" rx="6" fill="#011620" opacity="0.6"/>'
    )
    lcd_y = 35
    for i in range(4):
        line_text = state.lcd.lines[i] if i < len(state.lcd.lines) else ""
        escaped_line = html.escape(line_text)
        prompt = f'<tspan fill="#0284c7" font-weight="700">{i}: </tspan>'
        svg_parts.append(
            f'  <text x="18" y="{lcd_y}" font-size="11" font-family="monospace" fill="{lcd_text}">'
            f'{prompt}{escaped_line}</text>'
        )
        lcd_y += 24
    svg_parts.append('</g>')

    # Bottom: Sensor Ports (1 to 6)
    svg_parts.append('<text x="50" y="325" font-size="14" font-weight="700" fill="#e2e8f0" letter-spacing="1">SENSOR INPUT PORTS (1 – 6)</text>')

    sensor_x = 50
    for port in range(1, 7):
        s = state.sensors[port]
        is_conn = s.sensor_type != "none"
        s_border = "#8b5cf6" if is_conn else card_border
        icon_symbol = "◎"
        if s.sensor_type == "distance":
            icon_symbol = "▲))"
        elif s.sensor_type == "button":
            icon_symbol = "[ ● ]"
        elif s.sensor_type == "colour-light":
            icon_symbol = "☼"

        svg_parts.append(
            f'<g transform="translate({sensor_x}, 340)">'
            f'  <rect width="128" height="235" rx="10" fill="{card_bg}" stroke="{s_border}" stroke-width="1.5"/>'
            f'  <rect x="0" y="0" width="128" height="26" rx="10" fill="#0f172a"/>'
            f'  <rect x="0" y="16" width="128" height="10" fill="#0f172a"/>'
            f'  <text x="64" y="18" font-size="11" font-weight="800" fill="#e2e8f0" text-anchor="middle">PORT {port}</text>'
            f'  <circle cx="64" cy="65" r="22" fill="#2e1065" opacity="0.6"/>'
            f'  <text x="64" y="70" font-size="13" font-weight="900" fill="#c084fc" text-anchor="middle">{icon_symbol}</text>'
            f'  <text x="64" y="112" font-size="10" font-weight="700" fill="#e2e8f0" text-anchor="middle">{html.escape(s.display_name)}</text>'
        )

        if s.sensor_type == "distance":
            val_txt = f"{s.value} mm" if s.value is not None else "Active"
            svg_parts.append(
                f'  <rect x="14" y="130" width="100" height="26" rx="5" fill="#1e1b4b"/>'
                f'  <text x="64" y="147" font-size="11" font-weight="800" fill="#a78bfa" text-anchor="middle">{val_txt}</text>'
            )
        elif s.sensor_type == "button":
            val_txt = "PRESSED" if (s.value == 1 or s.value is True) else "RELEASED"
            btn_col = "#22c55e" if val_txt == "PRESSED" else "#94a3b8"
            svg_parts.append(
                f'  <rect x="14" y="130" width="100" height="26" rx="5" fill="#1e293b"/>'
                f'  <text x="64" y="147" font-size="11" font-weight="800" fill="{btn_col}" text-anchor="middle">{val_txt}</text>'
            )
        elif s.sensor_type == "colour-light":
            led_st = "LED ON" if s.led_on else "LED OFF"
            led_c = "#fbbf24" if s.led_on else "#64748b"
            svg_parts.append(
                f'  <text x="64" y="138" font-size="10" font-weight="700" fill="{led_c}" text-anchor="middle">{led_st}</text>'
                f'  <text x="64" y="156" font-size="10" font-weight="600" fill="#94a3b8" text-anchor="middle">Gain: {s.gain}</text>'
            )
        else:
            svg_parts.append(
                f'  <text x="64" y="145" font-size="10" fill="#64748b" text-anchor="middle">Unused</text>'
            )

        svg_parts.append('</g>')
        sensor_x += 135

    svg_parts.append('</svg>')
    return "\n".join(svg_parts)
