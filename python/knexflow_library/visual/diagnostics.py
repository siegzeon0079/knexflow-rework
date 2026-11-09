"""Offline diagnostic analysis and summary report generator for K'NEX controller runs."""

from __future__ import annotations

import copy
import html
import json
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from .telemetry_replay import INTERPRETER_STATES, SENSOR_NAMES, TelemetryDecoder, TelemetryState

STOP_CODES = {
    0: "No error",
    1: "Finished normally",
    2: "No program to run",
    3: "Invalid thread",
    4: "Stopped by GO",
    5: "Stopped by menu",
    6: "Invalid program",
    7: "Motor error",
    8: "Subroutine stack full",
    9: "Invalid expression",
    10: "Subroutine stack underflow",
    11: "Repeat count is zero",
    12: "Variable not set",
    13: "Division by zero",
    14: "Motor speed out of range",
    15: "Communication disconnect",
}


@dataclass
class DiagnosticReport:
    """Structured offline diagnostic analysis report."""

    title: str = "K'NEX Controller Diagnostic Report"
    captured_at: str = ""
    firmware_version: str = "Unknown"
    transport_mode: str = "offline / replay"
    battery_voltage: float = 0.0
    is_high_power: bool = False
    interpreter_state: str = "Stopped"
    error_code: int = 0
    error_description: str = "No error"
    motors: dict[str, dict[str, Any]] = field(default_factory=dict)
    sensors: dict[int, dict[str, Any]] = field(default_factory=dict)
    outputs: dict[int, str] = field(default_factory=dict)
    anomalies: list[str] = field(default_factory=list)
    packet_count: int = 0
    duration_seconds: float = 0.0

    def to_terminal(self) -> str:
        """Render a formatted ASCII/Unicode diagnostic summary table."""
        w = 76
        status_line = f"Interpreter: {self.interpreter_state}"
        if self.error_code != 0:
            status_line += f" | Code {self.error_code}: {self.error_description}"
        volt_line = f"Battery: {self.battery_voltage:.2f}V" if self.battery_voltage > 0 else "Battery: Unreported"
        if self.is_high_power:
            volt_line += " (High Power)"

        lines = [
            "┌" + "─" * w + "┐",
            f"│ {self.title:^{w-2}} │",
            f"│ Captured: {self.captured_at:<{w-13}} │",
            "├" + "─" * w + "┤",
            f"│ Status:  {status_line:<{w-11}} │",
            f"│ Power:   {volt_line:<{w-11}} │",
            f"│ Packets: {self.packet_count:<6} | Duration: {self.duration_seconds:.2f}s | Mode: {self.transport_mode:<{w-38}} │",
            "├" + "─" * w + "┤",
            "│ MOTORS TELEMETRY:                                                          │",
        ]

        for p in ("A", "B", "C", "D"):
            m = self.motors.get(p, {})
            pres = "Present" if m.get("present") else "Absent "
            spd = m.get("speed", 0)
            pwr = m.get("applied_power", 0)
            err = " [ERROR: STALL/FAULT]" if m.get("error") else ""
            sign = "+" if spd >= 0 else ""
            dir_str = "FWD" if spd > 0 else "REV" if spd < 0 else "IDLE"
            lines.append(
                f"│   Port {p}: {pres} | Speed: {sign}{spd:>3}% ({dir_str}) | Power: {pwr:>3}%{err:<22} │"
            )

        lines.append("├" + "─" * w + "┤")
        lines.append("│ SENSORS & OUTPUTS:                                                         │")

        sensor_parts = []
        for port in range(1, 7):
            s = self.sensors.get(port, {})
            stype = s.get("type", "none")
            if stype != "none":
                val = s.get("value")
                val_str = f"={val}" if val is not None else ""
                sensor_parts.append(f"Port {port}: {stype}{val_str}")
        sens_line = ", ".join(sensor_parts) if sensor_parts else "All sensor ports disconnected"
        if len(sens_line) > w - 4:
            sens_line = sens_line[: w - 7] + "..."
        lines.append(f"│   Sensors: {sens_line:<{w-13}} │")

        outs = []
        for ch in (0, 1):
            c = self.outputs.get(ch, "off")
            if c != "off":
                outs.append(f"Ch {ch}: {c}")
        out_line = ", ".join(outs) if outs else "All TriLEDs OFF"
        lines.append(f"│   Outputs: {out_line:<{w-13}} │")

        if self.anomalies:
            lines.append("├" + "─" * w + "┤")
            lines.append("│ ANOMALIES & SAFETY FLAGS:                                                  │")
            for a in self.anomalies:
                lines.append(f"│   ⚠ {a:<{w-6}} │")

        lines.append("└" + "─" * w + "┘")
        return "\n".join(lines)

    def to_markdown(self) -> str:
        """Render a formatted GitHub-flavored Markdown report."""
        md = [
            f"# {self.title}",
            "",
            f"- **Timestamp:** `{self.captured_at}`",
            f"- **Transport Mode:** `{self.transport_mode}`",
            f"- **Firmware Version:** `{self.firmware_version}`",
            f"- **Packets Analyzed:** `{self.packet_count}` ({self.duration_seconds:.2f}s)",
            "",
            "## Controller Status",
            "",
            f"- **Interpreter State:** `{self.interpreter_state}`",
            f"- **Stop / Error Code:** `{self.error_code}` ({self.error_description})",
            f"- **Battery Voltage:** `{self.battery_voltage:.2f}V`"
            + (" *(High Power Mode)*" if self.is_high_power else ""),
            "",
            "## Motor Telemetry",
            "",
            "| Port | Presence | Commanded Speed | Applied Power | Error Flag |",
            "| :--- | :--- | :--- | :--- | :--- |",
        ]

        for p in ("A", "B", "C", "D"):
            m = self.motors.get(p, {})
            pres = "Connected" if m.get("present") else "Disconnected"
            spd = f"{m.get('speed', 0)}%"
            pwr = f"{m.get('applied_power', 0)}%"
            err = "⚠ ERROR" if m.get("error") else "Normal"
            md.append(f"| Port {p} | {pres} | {spd} | {pwr} | {err} |")

        md.extend([
            "",
            "## Sensor & Output Configuration",
            "",
            "| Channel | Type / Name | Reading / State |",
            "| :--- | :--- | :--- |",
        ])

        for port in range(1, 7):
            s = self.sensors.get(port, {})
            stype = s.get("type", "none")
            val = str(s.get("value")) if s.get("value") is not None else "--"
            md.append(f"| Sensor Port {port} | {stype} | {val} |")

        for ch in (0, 1):
            md.append(f"| TriLED Output {ch} | TriLED | {self.outputs.get(ch, 'off')} |")

        if self.anomalies:
            md.extend([
                "",
                "## Detected Anomalies",
                "",
            ])
            for a in self.anomalies:
                md.append(f"- ⚠ **Anomaly:** {a}")

        return "\n".join(md)

    def to_html(self) -> str:
        """Render a standalone HTML5 diagnostic report."""
        anomalies_html = ""
        if self.anomalies:
            items = "".join(f"<li>⚠ {html.escape(a)}</li>" for a in self.anomalies)
            anomalies_html = f"""
            <div class="card alert-card">
              <h3>Detected Anomalies</h3>
              <ul>{items}</ul>
            </div>
            """

        motor_rows = ""
        for p in ("A", "B", "C", "D"):
            m = self.motors.get(p, {})
            pres = "Connected" if m.get("present") else "Absent"
            spd = f"{m.get('speed', 0)}%"
            pwr = f"{m.get('applied_power', 0)}%"
            err_class = "error-cell" if m.get("error") else ""
            err_text = "⚠ Error" if m.get("error") else "OK"
            motor_rows += f"""
            <tr>
              <td>Port {p}</td>
              <td>{pres}</td>
              <td>{spd}</td>
              <td>{pwr}</td>
              <td class="{err_class}">{err_text}</td>
            </tr>
            """

        sensor_rows = ""
        for port in range(1, 7):
            s = self.sensors.get(port, {})
            sensor_rows += f"""
            <tr>
              <td>Sensor {port}</td>
              <td>{html.escape(s.get('type', 'none'))}</td>
              <td>{html.escape(str(s.get('value', '--')))}</td>
            </tr>
            """

        return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>{html.escape(self.title)}</title>
<style>
  body {{ font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: #0f172a; color: #f8fafc; padding: 24px; }}
  .container {{ max-width: 900px; margin: 0 auto; display: flex; flex-direction: column; gap: 16px; }}
  .card {{ background: #1e293b; border: 1px solid #334155; border-radius: 8px; padding: 16px; }}
  .alert-card {{ border-color: #ef4444; background: rgba(239, 68, 68, 0.1); }}
  h1, h2, h3 {{ color: #fff; margin-bottom: 8px; }}
  table {{ width: 100%; border-collapse: collapse; margin-top: 8px; }}
  th, td {{ padding: 8px 12px; text-align: left; border-bottom: 1px solid #334155; }}
  th {{ background: #334155; color: #94a3b8; font-size: 0.85rem; text-transform: uppercase; }}
  .error-cell {{ color: #ef4444; font-weight: bold; }}
  .badge {{ background: #38bdf8; color: #0f172a; padding: 2px 8px; border-radius: 4px; font-weight: 600; font-size: 0.85rem; }}
</style>
</head>
<body>
<div class="container">
  <div class="card">
    <h1>{html.escape(self.title)}</h1>
    <p>Captured: {html.escape(self.captured_at)} | Packets: {self.packet_count} ({self.duration_seconds:.2f}s)</p>
    <div style="margin-top: 12px; display: flex; gap: 12px;">
      <span class="badge">State: {html.escape(self.interpreter_state)}</span>
      <span class="badge">Battery: {self.battery_voltage:.2f}V</span>
      <span class="badge">Error: {self.error_code} ({html.escape(self.error_description)})</span>
    </div>
  </div>

  {anomalies_html}

  <div class="card">
    <h2>Motors Telemetry</h2>
    <table>
      <thead>
        <tr><th>Port</th><th>Presence</th><th>Speed</th><th>Applied Power</th><th>Fault</th></tr>
      </thead>
      <tbody>{motor_rows}</tbody>
    </table>
  </div>

  <div class="card">
    <h2>Sensors & Outputs</h2>
    <table>
      <thead>
        <tr><th>Port / Channel</th><th>Type</th><th>State / Reading</th></tr>
      </thead>
      <tbody>{sensor_rows}</tbody>
    </table>
  </div>
</div>
</body>
</html>"""


def analyze_telemetry(
    source: Any,
    title: str = "K'NEX Controller Diagnostic Analysis",
) -> DiagnosticReport:
    """Analyze recorded controller packets, telemetry snapshots, or logs to generate a DiagnosticReport."""
    report = DiagnosticReport(
        title=title,
        captured_at=datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z"),
    )

    decoder = TelemetryDecoder()
    packet_count = 0
    last_timestamp = 0.0

    if isinstance(source, dict):
        # Could be a knexflow-controller-diagnostics snapshot
        if source.get("format") == "knexflow-controller-diagnostics":
            ctrl = source.get("controller", {})
            conn = source.get("connection", {})
            report.captured_at = source.get("capturedAt", report.captured_at)
            report.transport_mode = conn.get("telemetrySource", "snapshot")
            report.firmware_version = str(conn.get("firmwareVersion", "Unknown"))
            report.battery_voltage = float(ctrl.get("batteryVoltage", 0.0) or 0.0)
            report.is_high_power = bool(ctrl.get("highPower", False))

            interp = ctrl.get("interpreter") or {}
            st = interp.get("state", 0)
            report.interpreter_state = INTERPRETER_STATES[st] if st < len(INTERPRETER_STATES) else f"Unknown({st})"
            report.error_code = interp.get("errorCode", 0)
            report.error_description = STOP_CODES.get(report.error_code, "Unknown")

            # Motors
            for idx, p in enumerate(("A", "B", "C", "D")):
                motors_arr = ctrl.get("motors", [])
                m = motors_arr[idx] if idx < len(motors_arr) else {}
                report.motors[p] = {
                    "present": bool(m.get("present", False)),
                    "speed": int(m.get("speed", 0)),
                    "applied_power": int(m.get("appliedPower", 0)),
                    "error": bool(m.get("error", False)),
                }

            # Sensors
            sensors_arr = ctrl.get("sensors", [])
            for idx in range(min(6, len(sensors_arr))):
                s = sensors_arr[idx]
                report.sensors[idx + 1] = {
                    "type": s.get("name", s.get("type", "none")),
                    "value": s.get("value"),
                    "connected": bool(s.get("connected", False)),
                }

            # Outputs
            outputs_arr = ctrl.get("outputs", [])
            for idx in range(min(2, len(outputs_arr))):
                out = outputs_arr[idx]
                val = out.get("value", 0)
                color_map = {1: "green", 2: "red", 4: "yellow"}
                report.outputs[idx] = color_map.get(val, "off")

            packet_count = 1

    elif isinstance(source, list):
        # List of (timestamp, raw_packet) or telemetry dict frames
        for item in source:
            if isinstance(item, (tuple, list)) and len(item) == 2 and isinstance(item[1], (bytes, bytearray, list)):
                t, pkt = item
                last_timestamp = float(t)
                pkt_bytes = bytes(pkt) if isinstance(pkt, list) else pkt
                if decoder.process_packet(pkt_bytes):
                    packet_count += 1
            elif isinstance(item, dict):
                packet_count += 1
                t = float(item.get("time", last_timestamp + 0.1))
                last_timestamp = t
                if "packet" in item or "raw_packet" in item:
                    raw_pkt = item.get("packet") or item.get("raw_packet")
                    pkt_bytes = bytes(raw_pkt) if isinstance(raw_pkt, list) else raw_pkt
                    decoder.process_packet(pkt_bytes)
                if "batteryVoltage" in item:
                    decoder.state.battery_voltage = float(item["batteryVoltage"])
                elif "battery_voltage" in item:
                    decoder.state.battery_voltage = float(item["battery_voltage"])
                elif "battery_volts" in item:
                    decoder.state.battery_voltage = float(item["battery_volts"])

                if "interpreterState" in item:
                    decoder.state.interpreter_state = str(item["interpreterState"])
                elif "interpreter_state" in item:
                    decoder.state.interpreter_state = str(item["interpreter_state"])

                if "errorCode" in item:
                    decoder.state.error_code = int(item["errorCode"])
                elif "error_code" in item:
                    decoder.state.error_code = int(item["error_code"])
                elif "stopCode" in item:
                    decoder.state.error_code = int(item["stopCode"])
                elif "stop_code" in item:
                    decoder.state.error_code = int(item["stop_code"])

                if "isHighPower" in item:
                    decoder.state.is_high_power = bool(item["isHighPower"])
                elif "power_high" in item:
                    decoder.state.is_high_power = bool(item["power_high"])

                if "motors" in item and isinstance(item["motors"], list):
                    for m in item["motors"]:
                        port = m.get("port")
                        if port in decoder.state.motors:
                            decoder.state.motors[port]["connected"] = bool(m.get("connected", True))
                            if "speed" in m:
                                decoder.state.motors[port]["speed"] = int(m["speed"])
                            if "power" in m:
                                decoder.state.motors[port]["power"] = int(m["power"])
                            if "error" in m:
                                decoder.state.motors[port]["error"] = bool(m["error"])

        state = decoder.state
        report.battery_voltage = state.battery_voltage
        report.is_high_power = state.is_high_power
        report.interpreter_state = state.interpreter_state
        report.error_code = state.error_code
        report.error_description = STOP_CODES.get(state.error_code, "Unknown")
        report.motors = copy.deepcopy(state.motors)
        report.sensors = copy.deepcopy(state.sensors)
        report.outputs = {ch: o["color"] for ch, o in state.outputs.items()}
        report.packet_count = packet_count
        report.duration_seconds = last_timestamp

    # Detect anomalies
    if report.error_code not in (0, 1):
        report.anomalies.append(f"Interpreter stopped with error {report.error_code}: {report.error_description}")

    if 0 < report.battery_voltage < 7.0:
        report.anomalies.append(f"Low battery voltage detected ({report.battery_voltage:.2f}V < 7.0V)")

    for p, m in report.motors.items():
        if m.get("error"):
            report.anomalies.append(f"Motor Port {p} flagged stall / overcurrent error")
        if m.get("present") and m.get("speed", 0) != 0 and m.get("applied_power", 0) == 0:
            report.anomalies.append(f"Motor Port {p} commanded speed {m['speed']}% but delivered power is 0%")

    return report


def generate_diagnostic_report(
    source: Any,
    output_path: str | Path | None = None,
    format: str = "markdown",
    title: str = "K'NEX Controller Diagnostic Report",
) -> str:
    """Analyze telemetry and generate a diagnostic report in markdown, terminal, or HTML format."""
    rep = analyze_telemetry(source, title=title)
    fmt = format.lower().strip()
    if fmt in ("md", "markdown"):
        content = rep.to_markdown()
    elif fmt in ("html", "htm"):
        content = rep.to_html()
    elif fmt in ("terminal", "text", "txt"):
        content = rep.to_terminal()
    else:
        raise ValueError(f"Unsupported report format '{format}'. Use 'markdown', 'html', or 'terminal'.")

    if output_path is not None:
        Path(output_path).write_text(content, encoding="utf-8")

    return content
