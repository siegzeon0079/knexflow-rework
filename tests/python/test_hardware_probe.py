"""Unit tests for the safe, passive hardware probe utility."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python"))

import knexflow_library as library
from knexflow_library.probe import ControllerProbeResult, probe_controller


class MockProbeTransport:
    """Mock HID transport that provides predefined telemetry packets."""

    def __init__(self, packets: list[bytes]) -> None:
        self.packets = list(packets)
        self.sent_reports: list[bytes] = []

    def send_report(self, report: bytes) -> None:
        self.sent_reports.append(bytes(report))

    def receive_report(self, timeout_ms: int) -> bytes | None:
        if self.packets:
            return self.packets.pop(0)
        return None

    def close(self) -> None:
        pass


class HardwareProbeTests(unittest.TestCase):
    def setUp(self) -> None:
        # Build synthetic Packet 0 (Motor A present, Sensor 1 button, Sensor 2 distance)
        pkt0 = bytearray(64)
        pkt0[0] = 0xFF
        pkt0[1] = 0x00
        pkt0[2] = 3   # Port 1: Push button
        pkt0[3] = 1   # Port 2: Distance
        pkt0[9] = 16  # Port A: Motor present
        pkt0[13] = 32 # Output 0: TriLED present

        # Build synthetic Packet 2 (Battery 7.4V -> raw 118, high power 1, interpreter stopped)
        pkt2 = bytearray(64)
        pkt2[0] = 0xFF
        pkt2[1] = 0x02
        pkt2[15] = 118 # 118 / 16.0 = 7.375V (~7.38V)
        pkt2[16] = 1   # High power band
        pkt2[17] = 0   # Interpreter stopped
        pkt2[19] = 0   # Stop code: No error

        self.mock_packets = [bytes(pkt0), bytes(pkt2), bytes(pkt0)]

    def test_passive_probe_successful_detection(self) -> None:
        transport = MockProbeTransport(self.mock_packets)
        result = probe_controller(transport=transport, timeout_sec=0.01)

        self.assertTrue(result.connected)
        self.assertAlmostEqual(result.battery_voltage, 7.38, places=2)
        self.assertTrue(result.is_high_power)
        self.assertEqual(result.interpreter_state, "Stopped")
        self.assertEqual(result.error_code, 0)
        self.assertEqual(result.motors_detected, ["A"])
        self.assertEqual(result.sensors_detected, {1: "button", 2: "distance"})
        self.assertEqual(result.outputs_detected, [0])
        self.assertIsNone(result.warning)

        # Verify telemetry stream was started and cleanly stopped
        stream_enables = [r for r in transport.sent_reports if r[:3] == b"\x49\x42\x01"]
        stream_disables = [r for r in transport.sent_reports if r[:3] == b"\x49\x42\x00"]
        self.assertTrue(len(stream_enables) >= 1)
        self.assertTrue(len(stream_disables) >= 1)

        # Verify terminal formatting contains details
        output = result.format_terminal()
        self.assertIn("ONLINE", output)
        self.assertIn("7.38V", output)
        self.assertIn("Port A", output)
        self.assertIn("Port 1 [button]", output)

    def test_probe_brownout_warning(self) -> None:
        pkt0 = bytearray(64)
        pkt0[0] = 0xFF
        pkt0[1] = 0x00

        # Low battery: 6.5V -> raw 104 (104 / 16.0 = 6.5V)
        pkt2 = bytearray(64)
        pkt2[0] = 0xFF
        pkt2[1] = 0x02
        pkt2[15] = 104
        pkt2[16] = 0

        transport = MockProbeTransport([bytes(pkt0), bytes(pkt2)])
        result = probe_controller(transport=transport, timeout_sec=0.01)

        self.assertTrue(result.connected)
        self.assertAlmostEqual(result.battery_voltage, 6.5, places=1)
        self.assertIsNotNone(result.warning)
        self.assertIn("brownout risk", result.warning)

    def test_probe_interpreter_error_warning(self) -> None:
        pkt0 = bytearray(64)
        pkt0[0] = 0xFF
        pkt0[1] = 0x00

        pkt2 = bytearray(64)
        pkt2[0] = 0xFF
        pkt2[1] = 0x02
        pkt2[15] = 120
        pkt2[17] = 0
        pkt2[19] = 7  # Motor error

        transport = MockProbeTransport([bytes(pkt0), bytes(pkt2)])
        result = probe_controller(transport=transport, timeout_sec=0.01)

        self.assertTrue(result.connected)
        self.assertEqual(result.error_code, 7)
        self.assertEqual(result.error_description, "Motor error")
        self.assertIsNotNone(result.warning)
        self.assertIn("Motor error", result.warning)

    def test_box_probe_convenience_method(self) -> None:
        box = library.KnexBox("TestProbeBox")
        transport = MockProbeTransport(self.mock_packets)
        result = box.status(transport=transport, timeout_sec=0.01)

        self.assertIsInstance(result, ControllerProbeResult)
        self.assertTrue(result.connected)
        self.assertEqual(result.motors_detected, ["A"])

        # probe alias with fresh transport
        transport2 = MockProbeTransport(self.mock_packets)
        res_alias = box.probe(transport=transport2, timeout_sec=0.01)
        self.assertEqual(res_alias.connected, result.connected)

    def test_ping_controller_successful(self) -> None:
        transport = MockProbeTransport(self.mock_packets)
        res = library.ping_controller(transport=transport, timeout_sec=0.01, flash_led=True, play_chime=False)

        self.assertTrue(res.connected)
        self.assertTrue(res.ready_for_upload)
        self.assertGreaterEqual(res.latency_ms, 0.0)
        self.assertEqual(res.motors_detected, ["A"])
        self.assertEqual(res.outputs_detected, [0])
        self.assertTrue(res.led_flashed)

        term_text = res.format_terminal()
        self.assertIn("K'NEX CONTROL BOX PING", term_text)
        self.assertIn("ONLINE & READY", term_text)
        self.assertIn("Round-Trip Latency:", term_text)
        self.assertIn("Ready For Upload:", term_text)

    def test_box_ping_convenience_method(self) -> None:
        box = library.KnexBox("PingBox")
        transport = MockProbeTransport(self.mock_packets)
        res = box.ping(transport=transport, timeout_sec=0.01, flash_led=False, play_chime=False)

        self.assertIsInstance(res, library.PingResult)
        self.assertTrue(res.connected)
        self.assertTrue(res.ready_for_upload)

    def test_ping_unconnected_result(self) -> None:
        res = library.PingResult(connected=False, warning="Cable disconnected")
        terminal_text = res.format_terminal()
        self.assertIn("NO RESPONSE", terminal_text)
        self.assertIn("Cable disconnected", terminal_text)
        self.assertIn("Troubleshoot:", terminal_text)

    def test_probe_unconnected_result(self) -> None:
        res = ControllerProbeResult(connected=False, warning="No device attached")
        terminal_text = res.format_terminal()
        self.assertIn("NOT DETECTED", terminal_text)
        self.assertIn("No device attached", terminal_text)


if __name__ == "__main__":
    unittest.main()
