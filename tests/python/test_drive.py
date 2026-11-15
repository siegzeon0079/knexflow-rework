"""Unit tests for the interactive keyboard teleoperation module (knexflow_library.drive)."""

from __future__ import annotations

import json
import struct
import sys
import time
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python"))

from knexflow_library.drive import (
    CAL_DIST_RAW_MAX,
    CAL_DIST_RAW_MIN,
    DriveRecording,
    DriveStep,
    TeleopDriver,
    TeleopState,
    drive_interactive,
    make_motor_action_report,
    make_motor_report,
    make_triled_report,
    replay_drive,
)
from knexflow_library.transport import ReportTransport


class MockTransport(ReportTransport):
    def __init__(self, incoming_reports: list[bytes] | None = None) -> None:
        self.sent_reports: list[bytes] = []
        self.incoming_reports: list[bytes] = list(incoming_reports or [])
        self.closed: bool = False

    def send_report(self, report: bytes) -> None:
        self.sent_reports.append(bytes(report))

    def receive_report(self, timeout_ms: int = 1000) -> bytes | None:
        if self.incoming_reports:
            return self.incoming_reports.pop(0)
        return None

    def close(self) -> None:
        self.closed = True


def _make_distance_packet(raw_adc: int) -> bytes:
    """Helper to build a 64-byte packet 0 with given distance raw ADC on Port 2."""
    pkt = bytearray(64)
    pkt[0] = 0xFF
    pkt[1] = 0x00
    pkt[15] = 0xFF  # Button released (raw ~65535 > 32768)
    pkt[16] = 0xFF
    pkt[31] = (raw_adc >> 8) & 0xFF
    pkt[32] = raw_adc & 0xFF
    return bytes(pkt)


class DriveTests(unittest.TestCase):
    def test_make_motor_report_layout(self) -> None:
        # Motor A +40, Motor B -30
        report = make_motor_report(a_speed=40, b_speed=-30)
        self.assertEqual(len(report), 64)
        self.assertEqual(report[0], 0x49)  # 'I'
        self.assertEqual(report[1], 0x49)  # 'I'

        # Motor A: action 1, float 0.0, speed +40
        self.assertEqual(report[2], 1)
        self.assertEqual(struct.unpack(">f", report[3:7])[0], 0.0)
        self.assertEqual(report[7], 40)

        # Motor B: action 1, float 0.0, speed -30 (signed 8-bit = 256 - 30 = 226)
        self.assertEqual(report[8], 1)
        self.assertEqual(struct.unpack(">f", report[9:13])[0], 0.0)
        self.assertEqual(report[13], 226)

        # Motor C & D: action 1, speed 0
        self.assertEqual(report[14], 1)
        self.assertEqual(report[19], 0)
        self.assertEqual(report[20], 1)
        self.assertEqual(report[25], 0)

    def test_make_motor_action_report_layout(self) -> None:
        # Motor A Action 4 (RotationsResetPosition), amount 0.0, speed 0
        # Motor B Action 3 (Rotations), amount 2.5, speed 50
        report = make_motor_action_report({
            "A": (4, 0.0, 0),
            "B": (3, 2.5, 50),
        })
        self.assertEqual(len(report), 64)
        self.assertEqual(report[0], 0x49)
        self.assertEqual(report[1], 0x49)

        # Motor A: action 4
        self.assertEqual(report[2], 4)
        self.assertEqual(struct.unpack(">f", report[3:7])[0], 0.0)
        self.assertEqual(report[7], 0)

        # Motor B: action 3, 2.5 rotations, speed 50
        self.assertEqual(report[8], 3)
        self.assertAlmostEqual(struct.unpack(">f", report[9:13])[0], 2.5)
        self.assertEqual(report[13], 50)

    def test_teleop_driver_commands(self) -> None:
        transport = MockTransport()
        driver = TeleopDriver(transport, default_speed=40)

        # Forward
        driver.send_motors(40, 40, "DRIVING FORWARD")
        self.assertEqual(driver.state.motor_a, 40)
        self.assertEqual(driver.state.motor_b, 40)
        self.assertEqual(driver.state.mode_text, "DRIVING FORWARD")
        self.assertEqual(len(transport.sent_reports), 1)

        # Turn Left (Motor A -40, Motor B +40)
        driver.send_motors(-40, 40, "SPINNING LEFT")
        self.assertEqual(driver.state.motor_a, -40)
        self.assertEqual(driver.state.motor_b, 40)
        self.assertEqual(driver.state.mode_text, "SPINNING LEFT")

        # Stop
        driver.stop_all()
        self.assertEqual(driver.state.motor_a, 0)
        self.assertEqual(driver.state.motor_b, 0)
        self.assertEqual(driver.state.mode_text, "STOPPED")
        last_rep = transport.sent_reports[-1]
        self.assertEqual(last_rep[7], 0)
        self.assertEqual(last_rep[13], 0)

    def test_teleop_telemetry_decoding(self) -> None:
        pkt0 = bytearray(64)
        pkt0[0] = 0xFF
        pkt0[1] = 0x00
        # Button port 1 (offset 15)
        pkt0[15] = (300 >> 8) & 0xFF
        pkt0[16] = 300 & 0xFF
        # Distance port 2 (offset 31) -> ~7000 raw ADC
        raw_dist = 7000
        pkt0[31] = (raw_dist >> 8) & 0xFF
        pkt0[32] = raw_dist & 0xFF

        # Battery packet (packet 2, offset 18) -> 7.8V = raw ~51117
        pkt2 = bytearray(64)
        pkt2[0] = 0xFF
        pkt2[1] = 0x02
        raw_batt = int((7.8 / 10.0) * 65535)
        pkt2[18] = (raw_batt >> 8) & 0xFF
        pkt2[19] = raw_batt & 0xFF

        transport = MockTransport([bytes(pkt0), bytes(pkt2)])
        driver = TeleopDriver(transport)

        # Read packet 0
        driver.read_telemetry()
        self.assertTrue(driver.state.button_pressed)
        self.assertGreater(driver.state.distance_mm, 1000.0)

        # Read packet 2
        driver.read_telemetry()
        self.assertAlmostEqual(driver.state.battery_volts, 7.8, delta=0.1)

    def test_autobrake_initialization_and_toggle(self) -> None:
        transport = MockTransport()
        driver = TeleopDriver(transport, default_speed=35, autobrake=True, autobrake_threshold_cm=15.0)

        self.assertTrue(driver.state.autobrake_enabled)
        self.assertEqual(driver.state.autobrake_threshold_mm, 150.0)
        self.assertFalse(driver.state.autobrake_triggered)

        # Toggle off
        enabled = driver.toggle_autobrake()
        self.assertFalse(enabled)
        self.assertFalse(driver.state.autobrake_enabled)

        # Toggle back on
        enabled = driver.toggle_autobrake()
        self.assertTrue(enabled)
        self.assertTrue(driver.state.autobrake_enabled)

        # Reconfigure via set_autobrake
        driver.set_autobrake(True, threshold_cm=25.0)
        self.assertEqual(driver.state.autobrake_threshold_mm, 250.0)

    def test_autobrake_blocks_forward_drive_when_obstacle_present(self) -> None:
        transport = MockTransport()
        driver = TeleopDriver(transport, autobrake=True, autobrake_threshold_cm=15.0)
        driver.state.distance_mm = 120.0  # 12.0 cm < 15.0 cm threshold

        # Attempt to drive forward
        driver.send_motors(40, 40, "DRIVING FORWARD")

        # Motors must be prevented from running forward
        self.assertEqual(driver.state.motor_a, 0)
        self.assertEqual(driver.state.motor_b, 0)
        self.assertTrue(driver.state.autobrake_triggered)
        self.assertIn("AUTO-BRAKE", driver.state.mode_text)

        # Packet sent to hardware must have zero speed
        last_rep = transport.sent_reports[-1]
        self.assertEqual(last_rep[7], 0)
        self.assertEqual(last_rep[13], 0)

    def test_autobrake_permits_reverse_when_obstacle_present(self) -> None:
        transport = MockTransport()
        driver = TeleopDriver(transport, autobrake=True, autobrake_threshold_cm=15.0)
        driver.state.distance_mm = 100.0
        driver.state.autobrake_triggered = True

        # Commanding reverse must be allowed so robot can back away
        driver.send_motors(-35, -35, "DRIVING REVERSE")

        self.assertEqual(driver.state.motor_a, -35)
        self.assertEqual(driver.state.motor_b, -35)
        self.assertEqual(driver.state.mode_text, "DRIVING REVERSE")

        last_rep = transport.sent_reports[-1]
        self.assertEqual(last_rep[7], (-35) & 0xFF)
        self.assertEqual(last_rep[13], (-35) & 0xFF)

    def test_autobrake_permits_spin_turns_when_obstacle_present(self) -> None:
        transport = MockTransport()
        driver = TeleopDriver(transport, autobrake=True, autobrake_threshold_cm=15.0)
        driver.state.distance_mm = 110.0

        # Spin left (Motor A reverse, Motor B forward - net linear motion is zero)
        driver.send_motors(-35, 35, "SPINNING LEFT")
        self.assertEqual(driver.state.motor_a, -35)
        self.assertEqual(driver.state.motor_b, 35)
        self.assertEqual(driver.state.mode_text, "SPINNING LEFT")

        # Spin right (Motor A forward, Motor B reverse)
        driver.send_motors(35, -35, "SPINNING RIGHT")
        self.assertEqual(driver.state.motor_a, 35)
        self.assertEqual(driver.state.motor_b, -35)
        self.assertEqual(driver.state.mode_text, "SPINNING RIGHT")

    def test_autobrake_dynamic_halt_on_telemetry(self) -> None:
        # Simulate robot driving forward, then distance sensor detects close obstacle
        raw_close_obstacle = 500  # Raw ADC ~500 => ~87 mm < 150 mm
        raw_clear_path = 8000      # Raw ADC ~8000 => ~1400 mm > 150 mm

        pkt_close = _make_distance_packet(raw_close_obstacle)
        pkt_clear = _make_distance_packet(raw_clear_path)

        transport = MockTransport([pkt_close, pkt_clear])
        driver = TeleopDriver(transport, autobrake=True, autobrake_threshold_cm=15.0)

        # Initially driving forward with clear path
        driver.send_motors(40, 40, "DRIVING FORWARD")
        self.assertEqual(driver.state.motor_a, 40)
        self.assertEqual(driver.state.motor_b, 40)

        # Incoming close obstacle packet arrives
        driver.read_telemetry()

        # TeleopDriver must detect obstacle and immediately stop forward motion
        self.assertTrue(driver.state.autobrake_triggered)
        self.assertEqual(driver.state.motor_a, 0)
        self.assertEqual(driver.state.motor_b, 0)
        self.assertIn("AUTO-BRAKE TRIGGERED", driver.state.mode_text)

        last_rep = transport.sent_reports[-1]
        self.assertEqual(last_rep[7], 0)
        self.assertEqual(last_rep[13], 0)

        # Clear path packet arrives
        driver.read_telemetry()
        self.assertFalse(driver.state.autobrake_triggered)
        self.assertGreater(driver.state.distance_mm, 150.0)

    def test_autobrake_disabled_allows_forward_drive(self) -> None:
        transport = MockTransport()
        driver = TeleopDriver(transport, autobrake=False)
        driver.state.distance_mm = 80.0  # Close obstacle

        driver.send_motors(35, 35, "DRIVING FORWARD")
        self.assertEqual(driver.state.motor_a, 35)
        self.assertEqual(driver.state.motor_b, 35)
        self.assertFalse(driver.state.autobrake_triggered)

    def test_make_triled_report(self) -> None:
        # Test Green (wire code 1) on Output 0
        rep_green = make_triled_report(0, "green")
        self.assertEqual(len(rep_green), 64)
        self.assertEqual(rep_green[0], 0x49)  # 'I'
        self.assertEqual(rep_green[1], 0x4A)  # 'J'
        self.assertEqual(rep_green[2], 1)
        self.assertEqual(rep_green[3], 1)

        # Test Red (wire code 2) on Output 0
        rep_red = make_triled_report(0, "red")
        self.assertEqual(rep_red[2], 1)
        self.assertEqual(rep_red[3], 2)

        # Test Yellow (wire code 4) on Output 1
        rep_yellow = make_triled_report(1, "yellow")
        self.assertEqual(rep_yellow[4], 1)
        self.assertEqual(rep_yellow[5], 4)

        # Test Off (wire code 0)
        rep_off = make_triled_report(0, "off")
        self.assertEqual(rep_off[3], 0)

    def test_render_dashboard(self) -> None:
        transport = MockTransport()
        driver = TeleopDriver(transport, default_speed=50, autobrake=True, autobrake_threshold_cm=15.0)
        driver.send_motors(50, 50, "DRIVING FORWARD")
        dashboard = driver.render_dashboard()
        self.assertIn("TELEOPERATION CONTROLLER", dashboard)
        self.assertIn("DRIVING FORWARD", dashboard)
        self.assertIn("FWD 50%", dashboard)
        self.assertIn("PORT 1", dashboard)
        self.assertIn("PORT 2", dashboard)
        self.assertIn("COLLISION BRAKE:", dashboard)
        self.assertIn("ARMED (Active at <= 15.0cm)", dashboard)

        # Triggered state
        driver.state.autobrake_triggered = True
        dash_triggered = driver.render_dashboard()
        self.assertIn("TRIGGERED (< 15.0cm)", dash_triggered)

        # Disabled state
        driver.set_autobrake(False)
        dash_disabled = driver.render_dashboard()
        self.assertIn("DISABLED", dash_disabled)

    def test_drive_recording_and_knexbox_synthesis(self) -> None:
        rec = DriveRecording(name="Square Run")
        rec.add_step(1.5, 40, 40, "FORWARD")
        rec.add_step(0.8, -35, 35, "SPIN LEFT")
        rec.add_step(1.5, 40, 40, "FORWARD")
        rec.add_step(0.5, 0, 0, "STOP")

        self.assertEqual(len(rec.steps), 4)
        self.assertAlmostEqual(rec.total_duration, 4.3, places=2)

        # JSON serialization
        rec_json = rec.to_json()
        restored = DriveRecording.from_dict(json.loads(rec_json))
        self.assertEqual(len(restored.steps), 4)
        self.assertEqual(restored.steps[0].motor_a, 40)

        # Autonomous KnexBox program synthesis & compilation
        box = rec.to_knexbox()
        compiled = box.compile()
        disasm = compiled.disassemble()
        self.assertIn("SET_MOTORS", disasm)
        self.assertIn("WAIT", disasm)
        self.assertIn("A:stop@0", disasm)
        self.assertIn("STOP_THREAD", disasm)

    def test_teleop_driver_live_recording(self) -> None:
        transport = MockTransport()
        driver = TeleopDriver(transport, default_speed=40)
        driver.enable_recording("Live Session")

        # Simulate actions
        driver.send_motors(40, 40, "FORWARD")
        time.sleep(0.03)
        driver.send_motors(-30, 30, "SPIN")
        time.sleep(0.03)
        driver.stop_all()

        rec = driver.finish_recording()
        self.assertIsNotNone(rec)
        assert rec is not None
        self.assertGreaterEqual(len(rec.steps), 2)
        self.assertEqual(rec.name, "Live Session")

    def test_replay_drive_execution_and_autobrake(self) -> None:
        rec = DriveRecording(name="Test Replay")
        rec.add_step(0.02, 40, 40, "FORWARD")
        rec.add_step(0.02, 0, 0, "STOP")

        transport = MockTransport()
        replayed_steps: list[int] = []

        def on_step(idx: int, step: DriveStep, state: TeleopState) -> None:
            replayed_steps.append(idx)

        replay_drive(rec, transport=transport, callback=on_step)
        self.assertEqual(replayed_steps, [0, 1])
        self.assertGreater(len(transport.sent_reports), 0)


if __name__ == "__main__":
    unittest.main()
