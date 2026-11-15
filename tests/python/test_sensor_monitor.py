"""Unit tests for the live sensor telemetry monitor utility."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python"))

from knexflow_library.monitor import (
    calibrate_microphone,
    calibrate_sensor,
    format_sensor_summary,
    monitor_sensors,
)
from knexflow_library.visual.telemetry_replay import TelemetryState


class MockMonitorTransport:
    """Mock HID transport providing simulated sensor telemetry packets."""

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


class SensorMonitorTests(unittest.TestCase):
    def test_calibrate_button(self) -> None:
        # High raw ADC is unpressed (weak pull-up)
        val, disp = calibrate_sensor(3, 65472)
        self.assertEqual(val, 0)
        self.assertEqual(disp, "RELEASED")

        # Low raw ADC is pressed
        val, disp = calibrate_sensor(3, 2624)
        self.assertEqual(val, 1)
        self.assertEqual(disp, "PRESSED")

    def test_calibrate_distance(self) -> None:
        # Min endpoint: 173 raw -> 30 mm
        val, disp = calibrate_sensor(1, 173)
        self.assertEqual(val, 30.0)
        self.assertIn("30 mm", disp)

        # Max endpoint: 14251 raw -> 2500 mm
        val, disp = calibrate_sensor(1, 14251)
        self.assertEqual(val, 2500.0)
        self.assertIn("2500 mm", disp)

    def test_calibrate_light(self) -> None:
        val, disp = calibrate_sensor(2, 0)
        self.assertEqual(val, 0)
        self.assertEqual(disp, "0% light")

        val, disp = calibrate_sensor(2, 19456)
        self.assertEqual(val, 100)
        self.assertEqual(disp, "100% light")

    def test_calibrate_sound(self) -> None:
        # Min endpoint: 26624 raw -> 0% sound
        val, disp = calibrate_sensor(4, 26624)
        self.assertEqual(val, 0)
        self.assertIn("0% sound", disp)

        # Max endpoint: 65536 raw -> 100% sound
        val, disp = calibrate_sensor(4, 65536)
        self.assertEqual(val, 100)
        self.assertIn("100% sound", disp)

        # Midpoint: 46080 raw -> 50% sound
        val, disp = calibrate_sensor(4, 46080)
        self.assertEqual(val, 50)
        self.assertIn("50% sound", disp)

    def test_calibrate_microphone_acoustic_normalization(self) -> None:
        # Quiescent DC bias baseline: 26080 raw -> 0% sound
        val, disp = calibrate_microphone(26080)
        self.assertEqual(val, 0)
        self.assertIn("0% sound", disp)

        # Ambient electrical/acoustic jitter within noise gate: 26110 raw -> 0% sound
        val, disp = calibrate_microphone(26110)
        self.assertEqual(val, 0)
        self.assertIn("0% sound", disp)

        # Moderate sound / speech: 26330 raw (delta=250 -> signal=210) -> 42% sound
        val, disp = calibrate_microphone(26330)
        self.assertEqual(val, 42)
        self.assertIn("42% sound", disp)

        # Loud clap peak: 26620 raw (delta=540 -> signal=500) -> 100% sound
        val, disp = calibrate_microphone(26620)
        self.assertEqual(val, 100)
        self.assertIn("100% sound", disp)

        # Negative acoustic swing: 25540 raw (delta=540 -> signal=500) -> 100% sound
        val, disp = calibrate_microphone(25540)
        self.assertEqual(val, 100)
        self.assertIn("100% sound", disp)

    def test_format_sensor_summary(self) -> None:
        state = TelemetryState()
        state.sensors[1] = {
            "id": 3,
            "type": "button",
            "connected": True,
            "raw": 2624,
            "value": 1,
            "display": "PRESSED",
        }
        summary = format_sensor_summary(state)
        self.assertIn("Port 1 [button]: PRESSED", summary)
        self.assertIn("adc=2624", summary)

    def test_monitor_sensors_captures_button_transition(self) -> None:
        # Packet 0: Port 1 has push button (id=3), initially unpressed (raw=65472 = 0xFFC0)
        p0_unpressed = bytearray(64)
        p0_unpressed[0] = 0xFF
        p0_unpressed[1] = 0x00
        p0_unpressed[2] = 3   # Port 1: Button
        p0_unpressed[15] = 0xFF
        p0_unpressed[16] = 0xC0

        # Packet 0: Port 1 pressed (raw=2624 = 0x0A40)
        p0_pressed = bytearray(64)
        p0_pressed[0] = 0xFF
        p0_pressed[1] = 0x00
        p0_pressed[2] = 3
        p0_pressed[15] = 0x0A
        p0_pressed[16] = 0x40

        packets = [bytes(p0_unpressed), bytes(p0_pressed)]
        transport = MockMonitorTransport(packets)

        observed_values: list[int] = []

        def on_update(st: TelemetryState) -> None:
            val = st.sensors[1].get("value")
            if val is not None:
                observed_values.append(val)

        state = monitor_sensors(
            transport=transport,
            duration=0.02,
            poll_interval=0.002,
            callback=on_update,
            show_dashboard=False,
        )

        self.assertIn(1, observed_values)
        self.assertEqual(state.sensors[1]["value"], 1)
        self.assertEqual(state.sensors[1]["display"], "PRESSED")

        # Telemetry stream was started and ended
        stream_enables = [r for r in transport.sent_reports if r[:3] == b"\x49\x42\x01"]
        stream_disables = [r for r in transport.sent_reports if r[:3] == b"\x49\x42\x00"]
        self.assertTrue(len(stream_enables) >= 1)
        self.assertTrue(len(stream_disables) >= 1)

    def test_monitor_sensors_captures_sound_and_keypad(self) -> None:
        # Packet 0: Port 7 has Onboard Microphone (sensor_id=4) at offset 8
        p0 = bytearray(64)
        p0[0] = 0xFF
        p0[1] = 0x00
        p0[8] = 4  # Port 7 sensor type = 4 (sound)

        # Packet 1: Port 7 raw ADC (46080 -> 50%) at offsets 50..51, Keypad at offset 54 (0x0E ^ 0x0F = 0x01 -> START)
        p1 = bytearray(64)
        p1[0] = 0xFF
        p1[1] = 0x01
        p1[50] = 0xB4  # 46080 = 0xB400
        p1[51] = 0x00
        p1[54] = 0x0E  # 0x0E ^ 0x0F = 0x01 (Start button pressed)
        p1[55] = 0x01  # Wi-Fi fitted

        transport = MockMonitorTransport([bytes(p0), bytes(p1)])

        state = monitor_sensors(
            transport=transport,
            duration=0.02,
            poll_interval=0.002,
            show_dashboard=False,
        )

        self.assertTrue(state.sensors[7]["connected"])
        self.assertEqual(state.sensors[7]["value"], 50)
        self.assertEqual(state.sensors[7]["raw"], 46080)
        self.assertIn("50% sound", state.sensors[7]["display"])

        self.assertEqual(state.keypad_mask, 0x01)
        self.assertTrue(state.keypad_buttons["start"])
        self.assertFalse(state.keypad_buttons["stop"])
        self.assertTrue(state.wifi_fitted)

        summary = format_sensor_summary(state)
        self.assertIn("Port 7 [mic]: 50% sound", summary)
        self.assertIn("Keypad: [START]", summary)

    def test_monitor_sensors_acoustic_mic_normalization(self) -> None:
        p0 = bytearray(64)
        p0[0] = 0xFF
        p0[1] = 0x00
        p0[8] = 4  # Port 7 sensor type = 4 (sound)

        # Packet 1 with quiescent bias ~26080
        p1_quiet = bytearray(64)
        p1_quiet[0] = 0xFF
        p1_quiet[1] = 0x01
        p1_quiet[50] = 0x65  # 26080 = 0x65E0
        p1_quiet[51] = 0xE0

        # Packet 2 with clap burst ~26500
        p1_clap = bytearray(64)
        p1_clap[0] = 0xFF
        p1_clap[1] = 0x01
        p1_clap[50] = 0x67  # 26500 = 0x6784
        p1_clap[51] = 0x84

        transport = MockMonitorTransport([bytes(p0), bytes(p1_quiet), bytes(p1_clap)])

        state = monitor_sensors(
            transport=transport,
            duration=0.02,
            poll_interval=0.002,
            show_dashboard=False,
            normalize_mic=True,
        )

        self.assertTrue(state.sensors[7]["connected"])
        # Should detect clap pulse above noise gate (~70-85%)
        self.assertTrue(state.sensors[7]["value"] >= 70)
        self.assertIn("% sound", state.sensors[7]["display"])


if __name__ == "__main__":
    unittest.main()
