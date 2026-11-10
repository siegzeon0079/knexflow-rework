"""Real-Time Live Oscilloscope & Telemetry TUI for K'NEX Control Box.

Provides an interactive ANSI terminal user interface with live waveform graphs,
motor/output gauges, sensor meters, and diagnostic telemetry streaming over passive USB HID.
"""

from __future__ import annotations

import collections
import json
import math
import os
import sys
import time
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any, Callable

from .monitor import calibrate_sensor
from .transport import HidApiTransport, ReportTransport, _make_report
from .visual.telemetry_replay import TelemetryDecoder, TelemetryState


@dataclass
class OscilloscopeChannel:
    """A data channel tracked by the live oscilloscope."""
    key: str
    name: str
    unit: str
    history: collections.deque[float] = field(default_factory=lambda: collections.deque(maxlen=120))
    min_seen: float = float("inf")
    max_seen: float = float("-inf")
    current: float = 0.0

    def add_sample(self, value: float) -> None:
        self.current = float(value)
        self.history.append(self.current)
        if self.current < self.min_seen:
            self.min_seen = self.current
        if self.current > self.max_seen:
            self.max_seen = self.current

    def reset(self) -> None:
        self.history.clear()
        self.min_seen = float("inf")
        self.max_seen = float("-inf")


def render_block_graph(
    values: list[float],
    height: int = 8,
    width: int = 60,
    min_v: float | None = None,
    max_v: float | None = None,
) -> list[str]:
    """Render a smooth Unicode vertical block histogram waveform."""
    if not values:
        grid = [f"{0.0:6.1f} ┤" + " " * width for _ in range(height)]
        grid.append("       └" + "─" * width)
        return grid

    pts = values[-width:]
    if len(pts) < width:
        pts = [pts[0]] * (width - len(pts)) + pts

    actual_min = min(pts) if min_v is None else min_v
    actual_max = max(pts) if max_v is None else max_v
    if actual_min == float("inf"):
        actual_min = 0.0
    if actual_max == float("-inf") or actual_max == actual_min:
        actual_max = actual_min + 1.0

    rng = actual_max - actual_min
    blocks = [" ", " ", "▂", "▃", "▄", "▅", "▆", "▇", "█"]
    grid = [[" " for _ in range(width)] for _ in range(height)]

    for c, val in enumerate(pts):
        norm = max(0.0, min(1.0, (val - actual_min) / rng))
        total_eighths = int(round(norm * (height * 8 - 1)))
        for r in range(height):
            row_idx = height - 1 - r  # 0 is top
            cell_eighths = min(8, max(0, total_eighths - r * 8))
            grid[row_idx][c] = blocks[cell_eighths]

    lines = []
    for r in range(height):
        val_at_row = actual_max - (r / max(1, height - 1)) * rng
        line = f"{val_at_row:6.1f} ┤" + "".join(grid[r])
        lines.append(line)
    lines.append("       └" + "─" * width)
    return lines


def render_line_graph(
    values: list[float],
    height: int = 8,
    width: int = 60,
    min_v: float | None = None,
    max_v: float | None = None,
) -> list[str]:
    """Render a clean ASCII dot/line waveform."""
    if not values:
        grid = [f"{0.0:6.1f} ┤" + " " * width for _ in range(height)]
        grid.append("       └" + "─" * width)
        return grid

    pts = values[-width:]
    if len(pts) < width:
        pts = [pts[0]] * (width - len(pts)) + pts

    actual_min = min(pts) if min_v is None else min_v
    actual_max = max(pts) if max_v is None else max_v
    if actual_min == float("inf"):
        actual_min = 0.0
    if actual_max == float("-inf") or actual_max == actual_min:
        actual_max = actual_min + 1.0

    rng = actual_max - actual_min
    grid = [[" " for _ in range(width)] for _ in range(height)]

    for c, val in enumerate(pts):
        norm = max(0.0, min(1.0, (val - actual_min) / rng))
        r = int(round(norm * (height - 1)))
        row_idx = height - 1 - r
        grid[row_idx][c] = "•"

    lines = []
    for r in range(height):
        val_at_row = actual_max - (r / max(1, height - 1)) * rng
        line = f"{val_at_row:6.1f} ┤" + "".join(grid[r])
        lines.append(line)
    lines.append("       └" + "─" * width)
    return lines


def _get_key() -> str | None:
    """Non-blocking keyboard read across Windows and Unix platforms."""
    if sys.platform == "win32":
        import msvcrt

        if msvcrt.kbhit():
            ch = msvcrt.getch()
            if ch in (b"\x00", b"\xe0"):
                ch2 = msvcrt.getch()
                if ch2 == b"H":
                    return "up"
                if ch2 == b"P":
                    return "down"
                if ch2 == b"K":
                    return "left"
                if ch2 == b"M":
                    return "right"
                return None
            try:
                return ch.decode("utf-8", errors="ignore").lower()
            except Exception:
                return None
        return None

    import select
    dr, _, _ = select.select([sys.stdin], [], [], 0)
    if dr:
        return sys.stdin.read(1).lower()
    return None


class TelemetryTui:
    """Interactive full-terminal dashboard and oscilloscope for K'NEX Control Box."""

    def __init__(
        self,
        transport: ReportTransport | None = None,
        *,
        graph_style: str = "block",
        graph_width: int = 60,
        graph_height: int = 8,
    ):
        self.transport = transport
        self.graph_style = graph_style
        self.graph_width = graph_width
        self.graph_height = graph_height
        self.decoder = TelemetryDecoder()
        self.paused = False
        self.status_message = "Ready"

        # Initialize oscilloscope channels
        self.channels: dict[str, OscilloscopeChannel] = {
            "p2_dist": OscilloscopeChannel("p2_dist", "Port 2: Distance", "mm"),
            "p1_btn": OscilloscopeChannel("p1_btn", "Port 1: Button", "state"),
            "p3_adc": OscilloscopeChannel("p3_adc", "Port 3: Raw ADC", "raw"),
            "p7_mic": OscilloscopeChannel("p7_mic", "Port 7: Onboard Mic", "%"),
            "battery": OscilloscopeChannel("battery", "Battery Voltage", "V"),
            "motor_a": OscilloscopeChannel("motor_a", "Motor A Speed", "%"),
            "motor_b": OscilloscopeChannel("motor_b", "Motor B Speed", "%"),
        }
        self.active_channel_key = "p2_dist"

    @property
    def active_channel(self) -> OscilloscopeChannel:
        return self.channels[self.active_channel_key]

    def cycle_channel(self) -> None:
        keys = list(self.channels.keys())
        idx = keys.index(self.active_channel_key)
        self.active_channel_key = keys[(idx + 1) % len(keys)]
        self.status_message = f"Selected channel: {self.active_channel.name}"

    def select_channel(self, key_or_port: str | int) -> None:
        if isinstance(key_or_port, int) or (isinstance(key_or_port, str) and key_or_port.isdigit()):
            port_num = int(key_or_port)
            if port_num == 1:
                self.active_channel_key = "p1_btn"
            elif port_num == 2:
                self.active_channel_key = "p2_dist"
            elif port_num == 3:
                self.active_channel_key = "p3_adc"
            elif port_num == 7:
                self.active_channel_key = "p7_mic"
            else:
                custom_key = f"p{port_num}_raw"
                if custom_key not in self.channels:
                    self.channels[custom_key] = OscilloscopeChannel(
                        custom_key, f"Port {port_num}: Raw ADC", "raw"
                    )
                self.active_channel_key = custom_key
        elif str(key_or_port).lower() in ("b", "bat", "battery"):
            self.active_channel_key = "battery"
        elif str(key_or_port).lower() in ("a", "motor_a"):
            self.active_channel_key = "motor_a"
        elif str(key_or_port).lower() in ("motor_b",):
            self.active_channel_key = "motor_b"
        self.status_message = f"Selected channel: {self.active_channel.name}"

    def toggle_style(self) -> None:
        self.graph_style = "line" if self.graph_style == "block" else "block"
        self.status_message = f"Graph style: {self.graph_style}"

    def toggle_pause(self) -> None:
        self.paused = not self.paused
        self.status_message = "Graph FROZEN (Paused)" if self.paused else "Graph RESUMED"

    def reset_stats(self) -> None:
        for ch in self.channels.values():
            ch.reset()
        self.status_message = "Reset oscilloscope buffers and statistics"

    def update_telemetry(self, state: TelemetryState) -> None:
        """Update internal channels with a new TelemetryState snapshot."""
        self.decoder.state = state
        if self.paused:
            return

        # Battery
        if state.battery_voltage:
            self.channels["battery"].add_sample(state.battery_voltage)

        # Motors
        if "A" in state.motors:
            self.channels["motor_a"].add_sample(float(state.motors["A"].get("speed", 0)))
        if "B" in state.motors:
            self.channels["motor_b"].add_sample(float(state.motors["B"].get("speed", 0)))

        # Sensors
        for port, s in state.sensors.items():
            if not s.get("connected"):
                continue
            s_type = s.get("type")
            s_val = s.get("value")
            s_raw = s.get("raw", 0)

            if port == 1:
                # Button state (0 or 1)
                self.channels["p1_btn"].add_sample(1.0 if s_val == 1 else 0.0)
            elif port == 2:
                # Ultrasonic distance
                if isinstance(s_val, (int, float)):
                    self.channels["p2_dist"].add_sample(float(s_val))
            elif port == 3:
                self.channels["p3_adc"].add_sample(float(s_raw))
            elif port == 7:
                if isinstance(s_val, (int, float)):
                    self.channels["p7_mic"].add_sample(float(s_val))
                else:
                    self.channels["p7_mic"].add_sample(float(s_raw))
            else:
                key = f"p{port}_raw"
                if key not in self.channels:
                    self.channels[key] = OscilloscopeChannel(key, f"Port {port}: {s_type}", "raw")
                self.channels[key].add_sample(float(s_raw))

    def render_frame(self) -> str:
        """Render the complete ANSI terminal dashboard frame."""
        state = self.decoder.state

        # Status & Battery
        batt_v = state.battery_voltage or 0.0
        batt_bars = int(max(0, min(10, round((batt_v - 5.5) / 2.5 * 10)))) if batt_v > 0 else 0
        batt_str = f"[{'█' * batt_bars}{'░' * (10 - batt_bars)}] {batt_v:.2f}V" if batt_v > 0 else "[DISCONNECTED]"
        interp = state.interpreter_state or "UNKNOWN"
        threads = getattr(state, "active_threads", None)
        threads_count = len(threads) if threads else 1

        # Motors
        def fmt_motor(name: str) -> str:
            m = state.motors.get(name, {})
            spd = m.get("speed", 0)
            direct = m.get("direction", "fwd")
            sign = "+" if direct == "fwd" and spd > 0 else ("-" if spd > 0 else " ")
            bar_len = abs(spd) // 10
            rot = m.get("rotations", 0)
            return f"[{sign}{abs(spd):2d}% {'█' * bar_len}{' ' * (10 - bar_len)}] {rot} rot"

        mot_a = fmt_motor("A")
        mot_b = fmt_motor("B")
        mot_c = fmt_motor("C")
        mot_d = fmt_motor("D")

        # Outputs
        def fmt_output(idx: int) -> str:
            o = state.outputs.get(idx, {})
            val = o.get("value", 0)
            label = o.get("label", "Off")
            return f"{label} (val={val})"

        out_0 = fmt_output(0)
        out_1 = fmt_output(1)

        # Sensors
        def fmt_sensor(port: int) -> str:
            s = state.sensors.get(port, {})
            if not s.get("connected") or s.get("type") == "none":
                return "--"
            stype = s.get("type", "Sensor")
            disp = s.get("display", str(s.get("value", "?")))
            raw = s.get("raw", 0)
            return f"[{stype.capitalize()}] {disp:<12} (adc={raw:<5})"

        s1 = fmt_sensor(1)
        s2 = fmt_sensor(2)
        s3 = fmt_sensor(3)
        s4 = fmt_sensor(4)
        s5 = fmt_sensor(5)
        s6 = fmt_sensor(6)
        s7 = fmt_sensor(7)
        if state.keypad_mask:
            active_keys = [k.upper() for k, pressed in state.keypad_buttons.items() if pressed]
            kp_str = f"[{', '.join(active_keys)}]"
        else:
            kp_str = "Idle (no keys)"

        # Oscilloscope
        ch = self.active_channel
        vals = list(ch.history)
        cur_v = ch.current
        min_v = ch.min_seen if ch.min_seen != float("inf") else cur_v
        max_v = ch.max_seen if ch.max_seen != float("-inf") else cur_v
        avg_v = (sum(vals) / len(vals)) if vals else cur_v

        if self.graph_style == "line":
            graph_lines = render_line_graph(vals, height=self.graph_height, width=self.graph_width)
        else:
            graph_lines = render_block_graph(vals, height=self.graph_height, width=self.graph_width)

        pause_flag = " [FROZEN]" if self.paused else ""

        lines = [
            "\033[H",  # ANSI home
            "┌──────────────────────────────────────────────────────────────────────────────┐",
            "│  K'NEX LIVE TELEMETRY & OSCILLOSCOPE TUI              (Press [Q] to quit)    │",
            "├──────────────────────────────────────────────────────────────────────────────┤",
            f"│  STATUS: {interp:<10}  BATTERY: {batt_str:<25}  THREADS: {threads_count} active{' ' * 8}│",
            "├──────────────────────────────────────────────────────────────────────────────┤",
            "│  MOTORS & OUTPUTS:                                                           │",
            f"│    Motor A: {mot_a:<24}    Output 0: {out_0:<25}│",
            f"│    Motor B: {mot_b:<24}    Output 1: {out_1:<25}│",
            f"│    Motor C: {mot_c:<24}    Output 2: {fmt_output(2):<25}│",
            f"│    Motor D: {mot_d:<24}    Output 3: {fmt_output(3):<25}│",
            "├──────────────────────────────────────────────────────────────────────────────┤",
            "│  CONNECTED SENSORS:                                                          │",
            f"│    Port 1: {s1:<30} Port 4: {s4:<30}│",
            f"│    Port 2: {s2:<30} Port 5: {s5:<30}│",
            f"│    Port 3: {s3:<30} Port 6: {s6:<30}│",
            f"│    Port 7: {s7:<30} Keypad: {kp_str:<30}│",
            "├──────────────────────────────────────────────────────────────────────────────┤",
            f"│  OSCILLOSCOPE: Channel [{ch.name}]{pause_flag:<12} (Style: {self.graph_style}){' ' * 16}│",
        ]

        for gl in graph_lines:
            lines.append(f"│  {gl:<74}  │")

        stats_line = (
            f"Current: {cur_v:6.1f} {ch.unit:<4}  Min: {min_v:6.1f} {ch.unit:<4}  "
            f"Max: {max_v:6.1f} {ch.unit:<4}  Avg: {avg_v:6.1f} {ch.unit:<4}"
        )
        lines.append(f"│  {stats_line:<74}  │")
        lines.append("├──────────────────────────────────────────────────────────────────────────────┤")
        lines.append(f"│  MSG: {self.status_message:<71}│")
        lines.append("│  HOTKEYS: [C] Cycle  [1-7] Port  [B] Battery  [A] Motor  [M] Mode  [P] Pause │")
        lines.append("│           [R] Reset Stats  [S] Save Snapshot  [Q] Exit                       │")
        lines.append("└──────────────────────────────────────────────────────────────────────────────┘")

        return "\n".join(lines)

    def save_snapshot(self, path: Path | str | None = None) -> Path:
        """Export current telemetry and oscilloscope buffers to a JSON file."""
        if path is None:
            ts = datetime.now().strftime("%Y%m%d_%H%M%S")
            target = Path(f"telemetry_snapshot_{ts}.json")
        else:
            target = Path(path)

        data = {
            "timestamp": datetime.now().isoformat(),
            "interpreter_state": self.decoder.state.interpreter_state,
            "battery_voltage": self.decoder.state.battery_voltage,
            "motors": self.decoder.state.motors,
            "outputs": self.decoder.state.outputs,
            "sensors": self.decoder.state.sensors,
            "channels": {
                k: {
                    "name": ch.name,
                    "unit": ch.unit,
                    "current": ch.current,
                    "min": ch.min_seen if ch.min_seen != float("inf") else ch.current,
                    "max": ch.max_seen if ch.max_seen != float("-inf") else ch.current,
                    "samples": list(ch.history),
                }
                for k, ch in self.channels.items()
            },
        }
        target.write_text(json.dumps(data, indent=2), encoding="utf-8")
        self.status_message = f"Snapshot saved to {target.name}"
        return target

    def run(self, duration: float | None = None, poll_interval: float = 0.05) -> None:
        """Run the live TUI session loop."""
        should_close = False
        if self.transport is None:
            self.transport = HidApiTransport.open_first()
            should_close = True

        start_time = time.monotonic()
        sys.stdout.write("\033[2J")  # Clear screen once at startup
        sys.stdout.flush()

        try:
            # Enable passive telemetry stream (0x49 0x42 0x01)
            self.transport.send_report(_make_report(0x49, 0x42, b"\x01"))

            while True:
                now = time.monotonic()
                if duration is not None and duration > 0 and (now - start_time) >= duration:
                    break

                # Handle interactive keypresses
                key = _get_key()
                if key in ("q", "\x1b", "\x03"):  # q, esc, ctrl+c
                    break
                elif key == "c":
                    self.cycle_channel()
                elif key in ("1", "2", "3", "4", "5", "6"):
                    self.select_channel(int(key))
                elif key == "b":
                    self.select_channel("battery")
                elif key == "a":
                    self.select_channel("motor_a")
                elif key == "m":
                    self.toggle_style()
                elif key == "p":
                    self.toggle_pause()
                elif key == "r":
                    self.reset_stats()
                elif key == "s":
                    self.save_snapshot()

                # Process pending USB reports
                report = self.transport.receive_report(timeout_ms=30)
                if report is not None and len(report) >= 2 and report[0] == 0xFF:
                    sub_type = report[1]

                    if sub_type == 0x00 and len(report) >= 17:
                        self.decoder.process_packet(report)
                        port_offsets = {1: (15, 16), 2: (31, 32), 3: (47, 48)}
                        for p, (hi, lo) in port_offsets.items():
                            if len(report) > lo and self.decoder.state.sensors[p].get("connected"):
                                raw_adc = (report[hi] << 8) | report[lo]
                                self.decoder.state.sensors[p]["raw"] = raw_adc
                                val, disp = calibrate_sensor(self.decoder.state.sensors[p]["id"], raw_adc)
                                self.decoder.state.sensors[p]["value"] = val
                                self.decoder.state.sensors[p]["display"] = disp

                    elif sub_type == 0x01 and len(report) >= 4:
                        self.decoder.process_packet(report)
                        port_offsets = {4: (2, 3), 5: (18, 19), 6: (34, 35)}
                        for p, (hi, lo) in port_offsets.items():
                            if len(report) > lo and self.decoder.state.sensors[p].get("connected"):
                                raw_adc = (report[hi] << 8) | report[lo]
                                self.decoder.state.sensors[p]["raw"] = raw_adc
                                val, disp = calibrate_sensor(self.decoder.state.sensors[p]["id"], raw_adc)
                                self.decoder.state.sensors[p]["value"] = val
                                self.decoder.state.sensors[p]["display"] = disp

                    elif sub_type in (0x02, 0x03):
                        self.decoder.process_packet(report)

                self.update_telemetry(self.decoder.state)

                # Render frame
                frame = self.render_frame()
                try:
                    sys.stdout.write(frame)
                except UnicodeEncodeError:
                    encoding = sys.stdout.encoding or "ascii"
                    safe_frame = frame.encode(encoding, errors="replace").decode(encoding)
                    sys.stdout.write(safe_frame)
                sys.stdout.flush()

                time.sleep(poll_interval)

        except KeyboardInterrupt:
            pass
        finally:
            try:
                self.transport.send_report(_make_report(0x49, 0x42, b"\x00"))
            except Exception:
                pass
            if should_close:
                try:
                    self.transport.close()  # type: ignore[attr-defined]
                except Exception:
                    pass
            sys.stdout.write("\n\033[0mExited Oscilloscope TUI.\n")
            sys.stdout.flush()


def run_tui(
    transport: ReportTransport | None = None,
    duration: float | None = None,
    channel: str = "p2_dist",
    style: str = "block",
) -> None:
    """Launch the Real-Time Telemetry & Oscilloscope TUI."""
    tui = TelemetryTui(transport=transport, graph_style=style)
    if channel:
        tui.select_channel(channel)
    tui.run(duration=duration)
