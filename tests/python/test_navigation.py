"""Comprehensive unit tests for autonomous waypoint navigation and PID path following."""

import math
import unittest
import xml.etree.ElementTree as ET

from knexflow_library import KnexBox, compile_text, compile_workspace, parse_text
from knexflow_library.navigation import (
    NavigationStatus,
    PathNavigator,
    PIDController,
    PIDGains,
    Waypoint,
    angular_error,
    normalize_angle_deg,
    normalize_angle_rad,
    plan_waypoint_maneuvers,
)


class TestAngleMathAndPID(unittest.TestCase):
    """Test planar angular normalization and PID controller behavior."""

    def test_normalize_angle_rad(self):
        self.assertAlmostEqual(normalize_angle_rad(0.0), 0.0)
        self.assertAlmostEqual(normalize_angle_rad(math.pi), -math.pi)
        self.assertAlmostEqual(normalize_angle_rad(3.0 * math.pi), -math.pi)
        self.assertAlmostEqual(normalize_angle_rad(-3.0 * math.pi), -math.pi)
        self.assertAlmostEqual(normalize_angle_rad(0.5 * math.pi), 0.5 * math.pi)

    def test_normalize_angle_deg(self):
        self.assertAlmostEqual(normalize_angle_deg(0.0), 0.0)
        self.assertAlmostEqual(normalize_angle_deg(180.0), -180.0)
        self.assertAlmostEqual(normalize_angle_deg(540.0), -180.0)
        self.assertAlmostEqual(normalize_angle_deg(-270.0), 90.0)
        self.assertAlmostEqual(normalize_angle_deg(350.0), -10.0)

    def test_angular_error_shortest_arc(self):
        # Target at -3.10 rad, current at +3.10 rad -> difference across boundary is +0.083 rad
        err = angular_error(-3.10, 3.10)
        self.assertAlmostEqual(err, (-3.10 - 3.10 + math.pi) % (2.0 * math.pi) - math.pi, places=5)
        self.assertLess(abs(err), 0.1)

        # 90 degrees CCW
        err90 = angular_error(math.pi / 2.0, 0.0)
        self.assertAlmostEqual(err90, math.pi / 2.0)

        # 90 degrees CW
        err_cw = angular_error(-math.pi / 2.0, 0.0)
        self.assertAlmostEqual(err_cw, -math.pi / 2.0)

    def test_pid_proportional_step(self):
        pid = PIDController(kp=2.0, ki=0.0, kd=0.0, setpoint=10.0)
        out = pid.step(measurement=5.0, dt=0.1)
        # error = 10 - 5 = 5. kp * error = 10.0, clamped by output_limit (default 1.0)
        self.assertEqual(out, 1.0)

        # With generous output limit
        pid2 = PIDController(kp=2.0, ki=0.0, kd=0.0, setpoint=10.0, output_limit=20.0)
        out2 = pid2.step(measurement=5.0, dt=0.1)
        self.assertEqual(out2, 10.0)

    def test_pid_anti_windup_clamping(self):
        pid = PIDController(kp=0.0, ki=1.0, kd=0.0, setpoint=10.0, integral_limit=2.0, output_limit=10.0)
        for _ in range(50):
            pid.step(measurement=0.0, dt=1.0)
        # Integral accumulator clamped at 2.0
        self.assertEqual(pid._integral, 2.0)

    def test_pid_derivative_response(self):
        pid = PIDController(kp=0.0, ki=0.0, kd=1.0, setpoint=10.0, output_limit=100.0)
        # First step has derivative 0.0
        out1 = pid.step(measurement=0.0, dt=0.1)
        self.assertEqual(out1, 0.0)
        # Second step: error went from 10.0 to 5.0 (delta = -5.0 / 0.1 = -50.0)
        out2 = pid.step(measurement=5.0, dt=0.1)
        self.assertAlmostEqual(out2, -50.0)

    def test_pid_reset(self):
        pid = PIDController(kp=1.0, ki=1.0, kd=1.0, setpoint=10.0)
        pid.step(measurement=2.0, dt=0.1)
        self.assertTrue(pid._has_prior_error)
        pid.reset()
        self.assertFalse(pid._has_prior_error)
        self.assertEqual(pid._integral, 0.0)
        self.assertEqual(pid._last_error, 0.0)


class TestPathNavigator(unittest.TestCase):
    """Test waypoint sequencing, arrival detection, and velocity generation."""

    def test_waypoint_convenience_constructor(self):
        wp = Waypoint.from_cm(x_cm=50.0, y_cm=30.0, heading_deg=90.0, tolerance_cm=5.0, speed_percent=50, label="P1")
        self.assertAlmostEqual(wp.x, 0.50)
        self.assertAlmostEqual(wp.y, 0.30)
        self.assertAlmostEqual(wp.heading, math.pi / 2.0)
        self.assertAlmostEqual(wp.tolerance_m, 0.05)
        self.assertAlmostEqual(wp.speed_mps, 0.175)
        self.assertEqual(wp.label, "P1")

    def test_empty_navigator_lifecycle(self):
        nav = PathNavigator()
        self.assertIsNone(nav.current_waypoint)
        twist, status = nav.update(current_x=0.0, current_y=0.0, current_theta=0.0, dt=0.1)
        self.assertEqual(status, NavigationStatus.COMPLETED)
        self.assertEqual(twist.linear.x, 0.0)
        self.assertEqual(twist.angular.z, 0.0)
        self.assertTrue(nav.is_completed)

    def test_obstacle_hold(self):
        wp = Waypoint.from_cm(100.0, 0.0)
        nav = PathNavigator([wp], obstacle_threshold_m=0.20)
        twist, status = nav.update(current_x=0.0, current_y=0.0, current_theta=0.0, dt=0.1, front_obstacle_m=0.15)
        self.assertEqual(status, NavigationStatus.OBSTACLE_HOLD)
        self.assertEqual(twist.linear.x, 0.0)
        self.assertEqual(twist.angular.z, 0.0)

    def test_two_phase_heading_alignment_vs_transit(self):
        # Target is at (0, 1) m (90 deg CCW), but robot is facing 0 deg (heading err = 90 deg > 20 deg threshold)
        wp = Waypoint(x=0.0, y=1.0)
        nav = PathNavigator([wp])
        twist1, status1 = nav.update(current_x=0.0, current_y=0.0, current_theta=0.0, dt=0.1)
        self.assertEqual(status1, NavigationStatus.ALIGNING_HEADING)
        self.assertEqual(twist1.linear.x, 0.0)
        self.assertGreater(twist1.angular.z, 0.0)  # Turning CCW

        # When robot aligns to 90 deg, transit forward begins
        twist2, status2 = nav.update(current_x=0.0, current_y=0.0, current_theta=math.pi / 2.0, dt=0.1)
        self.assertEqual(status2, NavigationStatus.TRANSITING)
        self.assertGreater(twist2.linear.x, 0.0)

    def test_waypoint_arrival_and_progression(self):
        w1 = Waypoint(x=1.0, y=0.0, tolerance_m=0.05)
        w2 = Waypoint(x=2.0, y=0.0, tolerance_m=0.05)
        nav = PathNavigator([w1, w2])
        self.assertEqual(nav.current_index, 0)

        # Robot reaches w1 (distance <= 0.05 m)
        twist, status = nav.update(current_x=0.98, current_y=0.0, current_theta=0.0, dt=0.1)
        # Advance index to w2
        self.assertEqual(nav.current_index, 1)
        self.assertEqual(nav.current_waypoint, w2)

        # Robot reaches w2
        twist2, status2 = nav.update(current_x=2.01, current_y=0.0, current_theta=0.0, dt=0.1)
        self.assertEqual(status2, NavigationStatus.COMPLETED)
        self.assertTrue(nav.is_completed)

    def test_final_heading_alignment(self):
        # Target at (1, 0) m, requiring final orientation of 90 degrees CCW
        wp = Waypoint(x=1.0, y=0.0, heading=math.pi / 2.0, tolerance_m=0.05)
        nav = PathNavigator([wp])

        # Robot reaches position (1, 0) but heading is 0 (needs 90 deg CCW)
        twist, status = nav.update(current_x=1.0, current_y=0.0, current_theta=0.0, dt=0.1)
        self.assertEqual(status, NavigationStatus.FINAL_ALIGNMENT)
        self.assertEqual(twist.linear.x, 0.0)
        self.assertGreater(twist.angular.z, 0.0)

        # When final heading is achieved within 0.08 rad (~4.5 deg)
        twist_aligned, status_aligned = nav.update(current_x=1.0, current_y=0.0, current_theta=math.pi / 2.0, dt=0.1)
        self.assertEqual(status_aligned, NavigationStatus.COMPLETED)


class TestWaypointManeuverPlanning(unittest.TestCase):
    """Test geometric decomposition of waypoints into turn and drive pairs."""

    def test_straight_line_path(self):
        # Starting at (0, 0, theta=0) moving to (50, 0) cm
        maneuvers = plan_waypoint_maneuvers([(50.0, 0.0)], start_pose=(0.0, 0.0, 0.0))
        self.assertEqual(len(maneuvers), 1)
        self.assertEqual(maneuvers[0], ("drive", 50.0))

    def test_90_degree_turn_and_drive(self):
        # Starting at (0, 0, theta=0) moving to (0, 40) cm
        maneuvers = plan_waypoint_maneuvers([(0.0, 40.0)], start_pose=(0.0, 0.0, 0.0))
        self.assertEqual(len(maneuvers), 2)
        # 90 degrees CCW (left = +90 in math / right = + in turn_deg normalize)
        self.assertEqual(maneuvers[0], ("turn", 90.0))
        self.assertEqual(maneuvers[1], ("drive", 40.0))

    def test_square_path_maneuvers(self):
        path = [(50.0, 0.0), (50.0, 50.0), (0.0, 50.0), (0.0, 0.0)]
        maneuvers = plan_waypoint_maneuvers(path, start_pose=(0.0, 0.0, 0.0))
        # (50, 0) -> drive 50
        # (50, 50) -> turn 90, drive 50
        # (0, 50) -> turn 90, drive 50
        # (0, 0) -> turn 90, drive 50
        actions = [a[0] for a in maneuvers]
        self.assertEqual(actions, ["drive", "turn", "drive", "turn", "drive", "turn", "drive"])


class TestKnexBoxNavigationIntegration(unittest.TestCase):
    """Test KnexBox navigate_to and follow_path compilation and execution."""

    def test_box_navigate_to_generates_bytecode(self):
        box = KnexBox("NavBot")
        box.navigate_to(50.0, 30.0, speed=40)
        prog = box.compile()
        self.assertGreater(prog.control_program_length, 136)

    def test_box_follow_path_generates_bytecode(self):
        box = KnexBox("PathBot")
        box.follow_path([(30.0, 0.0), (30.0, 30.0)], speed=45)
        prog = box.compile()
        self.assertGreater(prog.control_program_length, 136)

    def test_kinex_basic_navigate_parser(self):
        source = """
# Autonomous waypoint navigation test
navigate to x 50 y 30 at 40
navigate x -20 y 10 cm at 50
stop all
"""
        box = parse_text(source)
        prog = box.compile()
        self.assertGreater(prog.control_program_length, 136)

    def test_blockly_xml_waypoint_lowering(self):
        xml_text = """
<xml xmlns="https://developers.google.com/blockly/xml">
  <block type="knex_start">
    <statement name="DO">
      <block type="knex_navigate_waypoint">
        <field name="X">50</field>
        <field name="Y">30</field>
        <field name="SPEED">40</field>
        <next>
          <block type="knex_stop_motors"><field name="MOTOR">all</field></block>
        </next>
      </block>
    </statement>
  </block>
</xml>
"""
        res = compile_workspace(xml_text, "WaypointNavTest")
        self.assertGreater(res["controlProgramLength"], 136)
        self.assertIn("A", res["motorPorts"])
        self.assertIn("B", res["motorPorts"])


if __name__ == "__main__":
    unittest.main()
