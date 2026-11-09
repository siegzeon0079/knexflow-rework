"""Unit tests for the real-time live oscilloscope and telemetry TUI."""

from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python"))

from knexflow_library.tui import (
    OscilloscopeChannel,
    TelemetryTui,
    render_block_graph,
    render_line_graph,
)
from knexflow_library.transport import ReportTransport
from knexflow_library.visual.telemetry_replay import TelemetryState


class MockTransport(ReportTransport):
    def __init__(self, incoming: list[bytes] | None = None) -> None:
        self.sent: list[bytes] = []
        self.incoming = list(incoming or [])
        self.closed = False

    def send_report(self, report: bytes) -> None:
        self.sent.append(bytes(report))

    def receive_report(self, timeout_ms: int = 1000) -> bytes | None:
        if self.incoming:
            return self.incoming.pop(0)
        return None

    def close(self) -> None:
        self.closed = True


class TuiTests(unittest.TestCase):
    def test_oscilloscope_channel(self) -> None:
        ch = OscilloscopeChannel("dist", "Distance", "mm")
        ch.add_sample(250.0)
        ch.add_sample(300.0)
        ch.add_sample(200.0)

        self.assertEqual(ch.current, 200.0)
        self.assertEqual(ch.min_seen, 200.0)
        self.assertEqual(ch.max_seen, 300.0)
        self.assertEqual(list(ch.history), [250.0, 300.0, 200.0])

        ch.reset()
        self.assertEqual(len(ch.history), 0)
        self.assertEqual(ch.min_seen, float("inf"))

    def test_render_block_graph(self) -> None:
        vals = [100.0, 150.0, 200.0, 250.0, 300.0]
        lines = render_block_graph(vals, height=6, width=20)
        self.assertEqual(len(lines), 7)  # 6 height + 1 axis
        self.assertIn("┤", lines[0])
        self.assertIn("└", lines[-1])

        # Empty values
        empty_lines = render_block_graph([], height=4, width=10)
        self.assertEqual(len(empty_lines), 5)

    def test_render_line_graph(self) -> None:
        vals = [50.0, 60.0, 70.0, 80.0]
        lines = render_line_graph(vals, height=5, width=15)
        self.assertEqual(len(lines), 6)
        self.assertTrue(any("•" in line for line in lines))

    def test_telemetry_tui_state_and_render_frame(self) -> None:
        tui = TelemetryTui(graph_width=40, graph_height=6)

        state = TelemetryState()
        state.interpreter_state = "STOPPED"
        state.battery_voltage = 7.15
        state.motors["A"] = {"speed": 40, "direction": "fwd", "rotations": 2}
        state.motors["B"] = {"speed": -30, "direction": "rev", "rotations": 1}
        state.outputs[0] = {"value": 1, "label": "Green"}
        state.sensors[1] = {"id": 3, "type": "button", "connected": True, "value": 0, "display": "RELEASED", "raw": 65472}
        state.sensors[2] = {"id": 1, "type": "distance", "connected": True, "value": 293.0, "display": "293 mm (29.3 cm)", "raw": 1752}

        tui.update_telemetry(state)
        frame = tui.render_frame()

        self.assertIn("K'NEX LIVE TELEMETRY & OSCILLOSCOPE TUI", frame)
        self.assertIn("7.15V", frame)
        self.assertIn("Motor A:", frame)
        self.assertIn("Motor B:", frame)
        self.assertIn("Port 1:", frame)
        self.assertIn("Port 2:", frame)
        self.assertIn("293 mm", frame)
        self.assertIn("OSCILLOSCOPE:", frame)

    def test_telemetry_tui_controls(self) -> None:
        tui = TelemetryTui()
        init_chan = tui.active_channel_key

        # Cycle channel
        tui.cycle_channel()
        self.assertNotEqual(tui.active_channel_key, init_chan)

        # Select specific channel
        tui.select_channel(1)
        self.assertEqual(tui.active_channel_key, "p1_btn")
        tui.select_channel("battery")
        self.assertEqual(tui.active_channel_key, "battery")

        # Toggle style
        self.assertEqual(tui.graph_style, "block")
        tui.toggle_style()
        self.assertEqual(tui.graph_style, "line")

        # Pause / Freeze
        self.assertFalse(tui.paused)
        tui.toggle_pause()
        self.assertTrue(tui.paused)

        # Reset stats
        tui.reset_stats()
        self.assertEqual(len(tui.active_channel.history), 0)

    def test_save_snapshot(self) -> None:
        tui = TelemetryTui()
        state = TelemetryState()
        state.battery_voltage = 7.05
        tui.update_telemetry(state)

        with tempfile.TemporaryDirectory() as tmpdir:
            out_file = Path(tmpdir) / "snapshot.json"
            saved_path = tui.save_snapshot(out_file)
            self.assertTrue(saved_path.exists())

            data = json.loads(saved_path.read_text(encoding="utf-8"))
            self.assertEqual(data["battery_voltage"], 7.05)
            self.assertIn("channels", data)
            self.assertIn("battery", data["channels"])

    def test_tui_run_with_mock_transport(self) -> None:
        pkt0 = bytearray(64)
        pkt0[0] = 0xFF
        pkt0[1] = 0x00
        # Port 1 button (raw ~65535)
        pkt0[15] = 0xFF
        pkt0[16] = 0xFF
        # Port 2 distance (~1752 -> ~293mm)
        pkt0[31] = (1752 >> 8) & 0xFF
        pkt0[32] = 1752 & 0xFF

        transport = MockTransport(incoming=[bytes(pkt0)])
        tui = TelemetryTui(transport=transport)
        # Run for 0.05 seconds to verify startup, read, render, and shutdown
        tui.run(duration=0.05, poll_interval=0.01)
        self.assertTrue(len(transport.sent) > 0)


if __name__ == "__main__":
    unittest.main()

