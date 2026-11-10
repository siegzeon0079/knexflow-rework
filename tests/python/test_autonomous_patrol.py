"""Comprehensive unit tests for AutonomousNavigator with Closed-Loop Action 4 Homing."""

import math
import struct
import unittest

from knexflow_library.disassembler import disassemble_bytecode
from knexflow_library.navigation import (
    AutonomousNavigator,
    NavigationStatus,
    PatrolPose,
    Waypoint,
)


class MockTransport:
    """Mock USB HID transport for testing origin calibration over wire."""

    def __init__(self):
        self.sent_reports = []

    def send_report(self, report: bytes) -> None:
        self.sent_reports.append(report)

    def receive_report(self, timeout_ms: int = 500) -> bytes:
        # Standard controller ACK: 0x01 0x4F ('O')
        return bytes([0x01, 0x4F, 0x1A, 0x13, 0x00, 0x10, 0xFF, 0xFF])


class TestAutonomousPatrol(unittest.TestCase):
    """Test autonomous waypoint patrol navigation, origin calibration, and program synthesis."""

    def test_patrol_pose_representation(self):
        pose = PatrolPose(x=0.50, y=0.30, theta=math.pi / 2.0)
        self.assertAlmostEqual(pose.x_cm, 50.0)
        self.assertAlmostEqual(pose.y_cm, 30.0)
        self.assertAlmostEqual(pose.theta_deg, 90.0)
        self.assertEqual(pose.as_tuple(), (0.50, 0.30, math.pi / 2.0))

        pose.reset(1.0, 2.0, 0.0)
        self.assertEqual(pose.as_tuple(), (1.0, 2.0, 0.0))

    def test_build_homing_report_action4(self):
        # Action 4: RotationsResetPosition
        report = AutonomousNavigator.build_homing_report("A", "B", left_speed=0, right_speed=0, left_amount=0.0, right_amount=0.0)
        self.assertEqual(len(report), 64)
        self.assertEqual(report[0], 0x49)  # 'I'
        self.assertEqual(report[1], 0x49)  # 'I'

        # Motor A (offset 2): action=4, param=0.0, speed=0
        self.assertEqual(report[2], 4)
        param_a = struct.unpack(">f", report[3:7])[0]
        self.assertAlmostEqual(param_a, 0.0)
        self.assertEqual(report[7], 0)

        # Motor B (offset 8): action=4, param=0.0, speed=0
        self.assertEqual(report[8], 4)
        param_b = struct.unpack(">f", report[9:13])[0]
        self.assertAlmostEqual(param_b, 0.0)
        self.assertEqual(report[13], 0)

    def test_build_homing_report_custom_rotations(self):
        # Action 4 with bounded rotations and speeds
        report = AutonomousNavigator.build_homing_report("A", "B", left_speed=30, right_speed=-30, left_amount=1.5, right_amount=1.5)
        self.assertEqual(report[2], 4)
        param_a = struct.unpack(">f", report[3:7])[0]
        self.assertAlmostEqual(param_a, 1.5)
        self.assertEqual(report[7], 30)

        self.assertEqual(report[8], 4)
        param_b = struct.unpack(">f", report[9:13])[0]
        self.assertAlmostEqual(param_b, 1.5)
        self.assertEqual(report[13], 226)  # signed -30 as uint8: 256 - 30 = 226

    def test_calibrate_origin_taring(self):
        wps = [(15.0, 0.0), (15.0, 15.0)]
        nav = AutonomousNavigator(wps)
        nav.pose.reset(1.2, 3.4, 0.5)
        nav.odometry.reset(1.2, 3.4, 0.5)

        mock = MockTransport()
        report = nav.calibrate_origin(mock)
        self.assertEqual(len(mock.sent_reports), 1)
        self.assertEqual(mock.sent_reports[0], report)
        self.assertEqual(nav.pose.as_tuple(), (0.0, 0.0, 0.0))

    def test_plan_patrol_route_multi_loop(self):
        wps = [(20.0, 0.0), (20.0, 20.0), (0.0, 20.0)]
        nav = AutonomousNavigator(wps, loop_count=2)
        route = nav.plan_patrol_route(loop_count=2, return_to_origin=True)

        # 3 base waypoints + 1 origin return per loop * 2 loops = 8 waypoints
        self.assertEqual(len(route), 8)
        self.assertIn("L1", route[0].label)
        self.assertIn("Origin_L1", route[3].label)
        self.assertIn("L2", route[4].label)
        self.assertIn("Origin_L2", route[7].label)
        self.assertAlmostEqual(route[7].x, 0.0)
        self.assertAlmostEqual(route[7].y, 0.0)

    def test_step_obstacle_holding(self):
        wps = [(50.0, 0.0)]
        nav = AutonomousNavigator(wps, obstacle_threshold_m=0.25)
        nav.start_patrol(loop_count=1)

        # Obstacle detected at 15 cm (< 25 cm threshold)
        twist, status, actions = nav.step(dt=0.1, front_obstacle_m=0.15)
        self.assertEqual(status, NavigationStatus.OBSTACLE_HOLD)
        self.assertEqual(twist.linear.x, 0.0)
        self.assertEqual(twist.angular.z, 0.0)
        self.assertEqual(actions["A"], (1, 0.0, 0))
        self.assertEqual(actions["B"], (1, 0.0, 0))

    def test_step_kinematics_and_differential_actions(self):
        # Target directly forward along X axis at (1.0, 0.0) m
        wps = [Waypoint(x=1.0, y=0.0)]
        nav = AutonomousNavigator(wps)
        nav.start_patrol(loop_count=1)

        twist, status, actions = nav.step(dt=0.1, front_obstacle_m=2.0)
        self.assertEqual(status, NavigationStatus.TRANSITING)
        self.assertGreater(twist.linear.x, 0.0)
        # Both wheels commanded forward
        self.assertGreater(actions["A"][2], 0)
        self.assertGreater(actions["B"][2], 0)

    def test_step_multi_loop_completion(self):
        # Short path starting at (0.05, 0.0) m with arrival tolerance 0.06 m
        wps = [Waypoint(x=0.05, y=0.0, tolerance_m=0.06)]
        nav = AutonomousNavigator(wps, loop_count=2, auto_homing_reset=True)
        nav.start_patrol(loop_count=2)

        # Step 1: Robot is at origin, target is within tolerance
        twist, status, actions = nav.step(dt=0.1, front_obstacle_m=2.0)
        self.assertIn(status, (NavigationStatus.TRANSITING, NavigationStatus.WAYPOINT_REACHED, NavigationStatus.ALIGNING_HEADING))

    def test_telemetry_processing_sensors_and_keypad(self):
        nav = AutonomousNavigator()

        # Simulate Packet 0 (Ultrasonic distance on Port 2 at offset 8-9)
        pkt0 = bytearray(64)
        pkt0[0] = 0xFF
        pkt0[1] = 0x00
        pkt0[8] = 0x01
        pkt0[9] = 0xF4  # 0x01F4 = 500 mm = 0.5 m
        nav.process_telemetry(bytes(pkt0))
        self.assertAlmostEqual(nav.latest_distance_m, 0.50)

        # Simulate Packet 1 (Keypad at offset 54: byte ^ 0x0F)
        pkt1 = bytearray(64)
        pkt1[0] = 0xFF
        pkt1[1] = 0x01
        # When START button is pressed: byte ^ 0x0F has bit 0 set, so raw byte is ~0x01 ^ 0x0F = 0x0E
        pkt1[54] = 0x0E  # 0x0E ^ 0x0F = 0x01 (START)
        nav.process_telemetry(bytes(pkt1))
        self.assertTrue(nav.keypad_start)
        self.assertFalse(nav.keypad_stop)

        # When STOP button is pressed: 0x0D ^ 0x0F = 0x02 (STOP)
        pkt1[54] = 0x0D
        nav.process_telemetry(bytes(pkt1))
        self.assertFalse(nav.keypad_start)
        self.assertTrue(nav.keypad_stop)

    def test_generate_box_program_compilation(self):
        wps = [(15.0, 0.0), (15.0, 15.0), (0.0, 15.0), (0.0, 0.0)]
        nav = AutonomousNavigator(wps, loop_count=1)

        box = nav.generate_box_program(
            program_name="PatrolTest",
            speed=35,
            turn_speed=30,
            obstacle_threshold_mm=150.0,
            wait_button=True,
            button_port=1,
        )

        compiled = box.compile()
        self.assertGreater(compiled.control_program_length, 136)
        self.assertIn("A", compiled.metadata.get("motorPorts", []))
        self.assertIn("B", compiled.metadata.get("motorPorts", []))

        # Disassemble to verify clean bytecode instructions
        disasm = disassemble_bytecode(compiled.control_program[:compiled.control_program_length])
        self.assertGreater(len(disasm), 10)
        mnemonics = [inst.mnemonic for inst in disasm]
        self.assertIn("OUTPUT_TEXT", mnemonics)
        self.assertIn("SET_MOTORS", mnemonics)
        from knexflow_library.audio_compiler import is_audio_compiler_available
        if is_audio_compiler_available():
            self.assertIn("OUTPUT_SOUND", mnemonics)
        else:
            self.assertIn("WAIT", mnemonics)


if __name__ == "__main__":
    unittest.main()
