"""Unit tests for KnexFlow ROS 2 & micro-ROS educational bridge."""

from __future__ import annotations

import io
import json
import math
import sys
import tempfile
import unittest
from pathlib import Path

from knexflow_library.__main__ import main
from knexflow_library.ros import (
    BatteryState,
    BridgeConfig,
    DiagnosticArray,
    DiagnosticStatus,
    DifferentialDriveKinematics,
    Header,
    KnexRosBridge,
    Odometry,
    OdometryTracker,
    Point,
    Pose,
    Quaternion,
    Range,
    RosWatchdog,
    Time,
    Twist,
    Vector3,
    export_foxglove_layout,
    export_rviz_config,
    generate_foxglove_layout,
    generate_rviz2_config,
    is_ros2_available,
    quaternion_to_yaw,
    yaw_to_quaternion,
)


class TestRosMessages(unittest.TestCase):
    """Test pure-Python message dataclasses and JSON serialization."""

    def test_time_and_header(self):
        t = Time(sec=10, nanosec=500_000_000)
        self.assertAlmostEqual(t.to_sec(), 10.5)

        now = Time.now()
        self.assertGreater(now.sec, 1_700_000_000)

        h = Header(stamp=t, frame_id="odom")
        self.assertEqual(h.frame_id, "odom")
        self.assertEqual(h.stamp.sec, 10)

    def test_twist_construction(self):
        tw = Twist.from_linear_angular(linear_x=0.25, angular_z=-1.2)
        self.assertAlmostEqual(tw.linear.x, 0.25)
        self.assertAlmostEqual(tw.linear.y, 0.0)
        self.assertAlmostEqual(tw.angular.z, -1.2)

    def test_odometry_serialization(self):
        odom = Odometry(
            header=Header(frame_id="odom"),
            child_frame_id="base_footprint",
        )
        d = odom.to_dict()
        self.assertEqual(d["child_frame_id"], "base_footprint")
        self.assertIn("pose", d)
        self.assertIn("twist", d)

        json_str = odom.to_json()
        parsed = json.loads(json_str)
        self.assertEqual(parsed["child_frame_id"], "base_footprint")

    def test_range_serialization(self):
        r = Range(range=0.345)
        d = r.to_dict()
        self.assertEqual(d["radiation_type"], 0)
        self.assertAlmostEqual(d["range"], 0.345)
        self.assertIn("0.345", r.to_json())

    def test_battery_serialization(self):
        bat = BatteryState(voltage=7.42, percentage=0.85)
        d = bat.to_dict()
        self.assertAlmostEqual(d["voltage"], 7.42)
        self.assertAlmostEqual(d["percentage"], 0.85)
        self.assertIn("7.42", bat.to_json())

    def test_diagnostics_serialization(self):
        diag = DiagnosticArray(
            status=[
                DiagnosticStatus(
                    level=DiagnosticStatus.OK,
                    message="All systems operational",
                )
            ]
        )
        d = diag.to_dict()
        self.assertEqual(len(d["status"]), 1)
        self.assertEqual(d["status"][0]["message"], "All systems operational")


class TestKinematicsAndOdometry(unittest.TestCase):
    """Test differential drive inverse/forward kinematics and odometry integration."""

    def test_yaw_quaternion_conversions(self):
        test_angles = [0.0, math.pi / 4.0, math.pi / 2.0, -math.pi / 2.0, math.pi]
        for yaw in test_angles:
            q = yaw_to_quaternion(yaw)
            # Unit norm check
            norm = math.sqrt(q.x**2 + q.y**2 + q.z**2 + q.w**2)
            self.assertAlmostEqual(norm, 1.0, places=5)
            recovered = quaternion_to_yaw(q)
            # Wrap comparison within [-pi, pi]
            diff = (recovered - yaw + math.pi) % (2.0 * math.pi) - math.pi
            self.assertAlmostEqual(diff, 0.0, places=5)

    def test_inverse_kinematics_straight_forward(self):
        kin = DifferentialDriveKinematics(
            wheel_diameter_m=0.054,
            track_width_m=0.135,
            max_linear_speed_mps=0.35,
        )
        # Half speed forward
        tw = Twist.from_linear_angular(linear_x=0.175, angular_z=0.0)
        s_left, s_right, d_left, d_right = kin.inverse(tw)
        self.assertEqual(s_left, 50)
        self.assertEqual(s_right, 50)
        self.assertEqual(d_left, "forward")
        self.assertEqual(d_right, "forward")

    def test_inverse_kinematics_straight_reverse(self):
        kin = DifferentialDriveKinematics(max_linear_speed_mps=0.35)
        tw = Twist.from_linear_angular(linear_x=-0.175, angular_z=0.0)
        s_left, s_right, d_left, d_right = kin.inverse(tw)
        self.assertEqual(s_left, 50)
        self.assertEqual(s_right, 50)
        self.assertEqual(d_left, "reverse")
        self.assertEqual(d_right, "reverse")

    def test_inverse_kinematics_spin_turn(self):
        kin = DifferentialDriveKinematics(
            track_width_m=0.135,
            max_linear_speed_mps=0.35,
        )
        # Counter-clockwise spin (left reverse, right forward)
        # wz = 2.0 rad/s -> wheel v = wz * L/2 = 2.0 * 0.0675 = 0.135 m/s
        tw = Twist.from_linear_angular(linear_x=0.0, angular_z=2.0)
        s_left, s_right, d_left, d_right = kin.inverse(tw)
        self.assertEqual(d_left, "reverse")
        self.assertEqual(d_right, "forward")
        self.assertEqual(s_left, s_right)
        self.assertGreater(s_left, 0)

    def test_odometry_dead_reckoning_linear(self):
        tracker = OdometryTracker()
        tracker.reset(0.0, 0.0, 0.0)

        # Drive forward at 0.2 m/s for 1.0 second
        tw = Twist.from_linear_angular(linear_x=0.2, angular_z=0.0)
        odom = tracker.update_from_twist(tw, dt=1.0, timestamp=100.0)

        self.assertAlmostEqual(tracker.x, 0.2, places=3)
        self.assertAlmostEqual(tracker.y, 0.0, places=3)
        self.assertAlmostEqual(tracker.theta, 0.0, places=3)
        self.assertEqual(odom.header.frame_id, "odom")
        self.assertEqual(odom.child_frame_id, "base_footprint")
        self.assertAlmostEqual(odom.pose.pose.position.x, 0.2, places=3)

    def test_odometry_rotation_integration(self):
        kin = DifferentialDriveKinematics(wheel_diameter_m=0.054, track_width_m=0.135)
        tracker = OdometryTracker(kinematics=kin)
        tracker.reset(0.0, 0.0, 0.0)

        # 1st call initializes previous baseline
        tracker.update_from_rotations(left_rot_total=0.0, right_rot_total=0.0, timestamp=10.0)

        # Rotate 1 full rotation forward on both wheels over 1.0s
        # 1 rotation = pi * 0.054 m = 0.1696 m
        tracker.update_from_rotations(left_rot_total=1.0, right_rot_total=1.0, timestamp=11.0)
        expected_dist = math.pi * 0.054
        self.assertAlmostEqual(tracker.x, expected_dist, places=3)
        self.assertAlmostEqual(tracker.y, 0.0, places=3)
        self.assertAlmostEqual(tracker.theta, 0.0, places=3)


class TestWatchdogAndSafety(unittest.TestCase):
    """Test communication timeout, collision auto-brake veto, and diagnostics."""

    def test_watchdog_timeout(self):
        watchdog = RosWatchdog(timeout_sec=0.25)
        self.assertTrue(watchdog.is_timed_out(now=10.0))

        # Feed cmd_vel at t=10.0
        tw = Twist.from_linear_angular(linear_x=0.2, angular_z=0.0)
        watchdog.feed_cmd_vel(tw, timestamp=10.0)
        self.assertFalse(watchdog.is_timed_out(now=10.1))

        # At t=10.3, it has timed out (> 0.25s)
        self.assertTrue(watchdog.is_timed_out(now=10.3))
        safe_tw, timed_out, vetoed = watchdog.evaluate_safe_twist(now=10.3)
        self.assertTrue(timed_out)
        self.assertFalse(vetoed)
        self.assertEqual(safe_tw.linear.x, 0.0)
        self.assertEqual(safe_tw.angular.z, 0.0)

    def test_collision_veto(self):
        watchdog = RosWatchdog(timeout_sec=0.50, min_obstacle_distance_m=0.15)
        # Feed fresh cmd_vel
        watchdog.feed_cmd_vel(Twist.from_linear_angular(linear_x=0.3, angular_z=1.0), timestamp=10.0)

        # Feed clear obstacle distance (0.50m)
        watchdog.feed_range(0.50, timestamp=10.0)
        safe_tw, timed_out, vetoed = watchdog.evaluate_safe_twist(now=10.05)
        self.assertFalse(timed_out)
        self.assertFalse(vetoed)
        self.assertAlmostEqual(safe_tw.linear.x, 0.3)
        self.assertAlmostEqual(safe_tw.angular.z, 1.0)

        # Now obstacle drops to 0.10m (< 0.15m)
        watchdog.feed_range(0.10, timestamp=10.06)
        safe_tw, timed_out, vetoed = watchdog.evaluate_safe_twist(now=10.07)
        self.assertFalse(timed_out)
        self.assertTrue(vetoed)
        # Forward speed is zeroed, but angular turn is preserved
        self.assertEqual(safe_tw.linear.x, 0.0)
        self.assertAlmostEqual(safe_tw.angular.z, 1.0)

        # Reversing is permitted to back away from obstacle
        watchdog.feed_cmd_vel(Twist.from_linear_angular(linear_x=-0.2, angular_z=0.0), timestamp=10.08)
        safe_tw, timed_out, vetoed = watchdog.evaluate_safe_twist(now=10.09)
        self.assertFalse(timed_out)
        self.assertFalse(vetoed)
        self.assertAlmostEqual(safe_tw.linear.x, -0.2)

    def test_diagnostics_generation(self):
        watchdog = RosWatchdog(timeout_sec=0.25, brownout_voltage_v=7.0)
        watchdog.feed_cmd_vel(Twist.from_linear_angular(linear_x=0.1), timestamp=10.0)
        watchdog.feed_battery(7.4)
        diag = watchdog.get_diagnostics(now=10.05)
        self.assertEqual(diag.status[0].level, DiagnosticStatus.OK)

        # Low battery trigger
        watchdog.feed_battery(6.8)
        diag_low = watchdog.get_diagnostics(now=10.05)
        self.assertEqual(diag_low.status[0].level, DiagnosticStatus.WARN)
        self.assertIn("Low battery", diag_low.status[0].message)


class TestKnexRosBridge(unittest.TestCase):
    """Test high-level simulated and hardware bridge execution."""

    def test_bridge_simulated_step(self):
        config = BridgeConfig(
            simulated=True,
            publish_rate_hz=20.0,
            watchdog_timeout_sec=0.5,
        )
        bridge = KnexRosBridge(config=config)

        received = {}
        bridge.on_odometry = lambda m: received.setdefault("odom", m)
        bridge.on_range = lambda m: received.setdefault("range", m)
        bridge.on_battery = lambda m: received.setdefault("battery", m)
        bridge.on_diagnostics = lambda m: received.setdefault("diag", m)

        # Feed twist and execute step
        bridge.set_cmd_vel(Twist.from_linear_angular(linear_x=0.2, angular_z=0.0))
        res = bridge.step(now=10.0)

        self.assertIn("odom", received)
        self.assertIn("range", received)
        self.assertIn("battery", received)
        self.assertIn("diag", received)
        self.assertFalse(res["timed_out"])
        self.assertGreater(res["motor_left"], 0)
        self.assertGreater(res["motor_right"], 0)

    def test_bridge_simulated_obstacle_veto(self):
        bridge = KnexRosBridge(config=BridgeConfig(simulated=True, autobrake_threshold_m=0.15))
        bridge.set_sim_obstacle_distance(0.10)  # Close obstacle
        bridge.set_cmd_vel(Twist.from_linear_angular(linear_x=0.25))

        res = bridge.step(now=20.0)
        self.assertTrue(res["collision_veto"])
        self.assertEqual(res["motor_left"], 0)
        self.assertEqual(res["motor_right"], 0)


class TestVisualizationsAndCli(unittest.TestCase):
    """Test RViz2 YAML, Foxglove Studio JSON export, and CLI integration."""

    def test_rviz_config_generation(self):
        cfg = generate_rviz2_config()
        self.assertIn("rviz_default_plugins/Odometry", cfg)
        self.assertIn("/odom", cfg)
        self.assertIn("/range", cfg)
        self.assertIn("rviz_default_plugins/TF", cfg)
        self.assertIn("Name: TF", cfg)

    def test_foxglove_layout_generation(self):
        layout = generate_foxglove_layout()
        self.assertIn("configById", layout)
        self.assertIn("3D!1", layout["configById"])
        self.assertIn("Teleop!2", layout["configById"])
        self.assertIn("Diagnostics!3", layout["configById"])

    def test_export_helpers(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            rviz_p = Path(tmpdir) / "test.rviz"
            export_rviz_config(rviz_p)
            self.assertTrue(rviz_p.exists())
            self.assertIn("Grid", rviz_p.read_text(encoding="utf-8"))

            fox_p = Path(tmpdir) / "test.json"
            export_foxglove_layout(fox_p)
            self.assertTrue(fox_p.exists())
            parsed = json.loads(fox_p.read_text(encoding="utf-8"))
            self.assertIn("configById", parsed)

    def test_cli_ros_subcommand(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            rviz_out = Path(tmpdir) / "classroom.rviz"
            fox_out = Path(tmpdir) / "classroom.json"

            # Test export flags via CLI
            code = main([
                "ros",
                "--export-rviz", str(rviz_out),
                "--export-foxglove", str(fox_out),
            ])
            self.assertEqual(code, 0)
            self.assertTrue(rviz_out.exists())
            self.assertTrue(fox_out.exists())

            # Test timed simulated run via CLI
            code = main([
                "ros",
                "--sim",
                "--duration", "0.05",
                "--rate", "50",
                "--json",
            ])
            self.assertEqual(code, 0)


if __name__ == "__main__":
    unittest.main()
