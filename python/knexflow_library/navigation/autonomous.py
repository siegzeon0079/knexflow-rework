"""Autonomous Waypoint Patrol with Closed-Loop Action 4 Homing.

Combines differential drive kinematics, dead-reckoning odometry, ultrasonic
collision safety holding, and PIC microcontroller Motor Action 4
(RotationsResetPosition) for multi-segment and multi-loop robotic missions.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from enum import Enum
from typing import Any, Dict, List, Optional, Tuple, Union

from ..box import KnexBox
from ..drive import make_motor_action_report, make_motor_report
from ..ros.kinematics import (
    DEFAULT_TRACK_WIDTH_M,
    DEFAULT_WHEEL_DIAMETER_M,
    DifferentialDriveKinematics,
    OdometryTracker,
)
from ..ros.messages import Twist
from .navigator import NavigationStatus, PathNavigator, Waypoint
from .pid import angular_error, normalize_angle_deg, normalize_angle_rad


@dataclass
class PatrolPose:
    """Robot 2D planar pose representation."""
    x: float = 0.0        # meters
    y: float = 0.0        # meters
    theta: float = 0.0    # radians

    @property
    def x_cm(self) -> float:
        return self.x * 100.0

    @property
    def y_cm(self) -> float:
        return self.y * 100.0

    @property
    def theta_deg(self) -> float:
        return math.degrees(self.theta)

    def as_tuple(self) -> Tuple[float, float, float]:
        return (self.x, self.y, self.theta)

    def reset(self, x: float = 0.0, y: float = 0.0, theta: float = 0.0) -> None:
        self.x = float(x)
        self.y = float(y)
        self.theta = float(theta)


class AutonomousNavigator:
    """Precision autonomous waypoint patrol navigator with Action 4 homing.
    
    Features:
      1. Odometry Origin Calibration (Action 4: RotationsResetPosition):
         Tares pulse and quadrature encoder origins in controller firmware prior
         to patrol start and between loops.
      2. Multi-Loop Patrol Mission:
         Sequences waypoints across one or multiple patrol cycles, automatically
         returning to origin (0, 0) and homing between iterations.
      3. Closed-Loop Obstacle Holding:
         Safely pauses transit when ultrasonic distance drops below threshold.
      4. Embedded Program Synthesis:
         Generates standalone KnexBox programs targeting the physical PIC microcontroller.
    """

    def __init__(
        self,
        waypoints: Optional[List[Union[Waypoint, Tuple[float, float]]]] = None,
        left_motor: str = "A",
        right_motor: str = "B",
        wheel_diameter_m: float = DEFAULT_WHEEL_DIAMETER_M,
        track_width_m: float = DEFAULT_TRACK_WIDTH_M,
        obstacle_threshold_m: float = 0.20,
        loop_count: int = 1,
        auto_homing_reset: bool = True,
    ) -> None:
        self.left_motor = left_motor.upper()
        self.right_motor = right_motor.upper()
        self.wheel_diameter_m = float(wheel_diameter_m)
        self.track_width_m = float(track_width_m)
        self.obstacle_threshold_m = float(obstacle_threshold_m)
        self.loop_count = int(loop_count)
        self.auto_homing_reset = bool(auto_homing_reset)

        self.pose = PatrolPose(0.0, 0.0, 0.0)
        self.completed_loops: int = 0
        self.total_distance_m: float = 0.0
        self.last_twist: Twist = Twist()

        self.kinematics = DifferentialDriveKinematics(
            wheel_diameter_m=self.wheel_diameter_m,
            track_width_m=self.track_width_m,
        )
        self.odometry = OdometryTracker(kinematics=self.kinematics)

        self.base_waypoints: List[Waypoint] = self._normalize_waypoints(waypoints or [])
        self.navigator = PathNavigator(
            waypoints=list(self.base_waypoints),
            obstacle_threshold_m=self.obstacle_threshold_m,
        )

        # Telemetry cache
        self.latest_distance_m: float = 2.0
        self.keypad_start: bool = False
        self.keypad_stop: bool = False
        self.keypad_up: bool = False
        self.keypad_down: bool = False

    @staticmethod
    def _normalize_waypoints(
        pts: List[Union[Waypoint, Tuple[float, float]]],
    ) -> List[Waypoint]:
        """Convert mixed waypoint inputs (tuples or Waypoints) to Waypoint objects."""
        result: List[Waypoint] = []
        for p in pts:
            if isinstance(p, Waypoint):
                result.append(p)
            elif isinstance(p, (tuple, list)) and len(p) >= 2:
                # Assume (x_cm, y_cm) if > 1.5, or meters if <= 1.5
                x, y = float(p[0]), float(p[1])
                # If coordinate is given in cm (> 1.5), convert to meters
                x_m = x * 0.01 if abs(x) > 1.5 else x
                y_m = y * 0.01 if abs(y) > 1.5 else y
                result.append(Waypoint(x=x_m, y=y_m, tolerance_m=0.03))
        return result

    @property
    def is_completed(self) -> bool:
        """Return True if all patrol loops are completed."""
        return self.completed_loops >= self.loop_count and self.navigator.is_completed

    @property
    def status(self) -> NavigationStatus:
        """Return the current navigation status."""
        return self.navigator.status

    @staticmethod
    def build_homing_report(
        left_motor: str = "A",
        right_motor: str = "B",
        left_speed: int = 0,
        right_speed: int = 0,
        left_amount: float = 0.0,
        right_amount: float = 0.0,
    ) -> bytes:
        """Build a Motor Action 4 (RotationsResetPosition) report.
        
        When speed=0 and amount=0.0, this tares/calibrates the position origin
        in controller firmware without generating wheel movement.
        """
        actions = {
            left_motor.upper(): (4, float(left_amount), int(left_speed)),
            right_motor.upper(): (4, float(right_amount), int(right_speed)),
        }
        return make_motor_action_report(actions)

    def calibrate_origin(
        self,
        transport: Any = None,
        timeout_ms: int = 500,
    ) -> bytes:
        """Tare/reset dead-reckoning odometry and send Action 4 origin reset to controller.
        
        Args:
            transport: Optional open USB HID transport (e.g. DemuxedTransport).
            timeout_ms: Acknowledgment timeout in milliseconds.
            
        Returns:
            The 64-byte SetMotorValue report transmitted.
        """
        report = self.build_homing_report(self.left_motor, self.right_motor, 0, 0, 0.0, 0.0)

        if transport is not None:
            try:
                transport.send_report(report)
                if hasattr(transport, "receive_report"):
                    transport.receive_report(timeout_ms=timeout_ms)
            except Exception:
                pass

        # Reset internal tracker pose and kinematics
        self.pose.reset(0.0, 0.0, 0.0)
        self.odometry.reset(0.0, 0.0, 0.0)
        self.navigator.heading_pid.reset()
        self.navigator.distance_pid.reset()
        return report

    def plan_patrol_route(
        self,
        loop_count: int = 1,
        return_to_origin: bool = True,
    ) -> List[Waypoint]:
        """Expand base waypoints into a multi-loop patrol route with origin returns.
        
        Args:
            loop_count: Number of patrol loops to generate.
            return_to_origin: If True, ensures each loop returns to (0, 0).
            
        Returns:
            Ordered list of Waypoints for the entire mission.
        """
        if not self.base_waypoints:
            return []

        route: List[Waypoint] = []
        for loop in range(max(1, loop_count)):
            for wp in self.base_waypoints:
                route.append(
                    Waypoint(
                        x=wp.x,
                        y=wp.y,
                        heading=wp.heading,
                        tolerance_m=wp.tolerance_m,
                        speed_mps=wp.speed_mps,
                        stop_at_arrival=wp.stop_at_arrival,
                        label=f"{wp.label or 'WP'}_L{loop + 1}",
                    )
                )

            # Ensure closure back to origin if requested
            last_wp = route[-1]
            if return_to_origin and math.hypot(last_wp.x, last_wp.y) > 0.01:
                route.append(
                    Waypoint(
                        x=0.0,
                        y=0.0,
                        tolerance_m=0.03,
                        speed_mps=self.base_waypoints[0].speed_mps if self.base_waypoints else 0.25,
                        label=f"Origin_L{loop + 1}",
                    )
                )

        return route

    def start_patrol(self, loop_count: Optional[int] = None) -> None:
        """Initialize or restart the autonomous patrol mission."""
        if loop_count is not None:
            self.loop_count = int(loop_count)

        self.completed_loops = 0
        self.total_distance_m = 0.0
        self.pose.reset(0.0, 0.0, 0.0)
        self.odometry.reset(0.0, 0.0, 0.0)

        loop_wps = self.plan_patrol_route(loop_count=1, return_to_origin=True)
        self.navigator.set_waypoints(loop_wps)

    def step(
        self,
        dt: float,
        front_obstacle_m: Optional[float] = None,
        encoder_rotations: Optional[Tuple[float, float]] = None,
    ) -> Tuple[Twist, NavigationStatus, Dict[str, Tuple[int, float, int]]]:
        """Advance navigation by timestep dt and compute next motor action report.
        
        Args:
            dt: Elapsed time in seconds since previous step.
            front_obstacle_m: Optional ultrasonic distance in meters (defaults to latest cached).
            encoder_rotations: Optional (left_rot, right_rot) absolute encoder feedback.
            
        Returns:
            Tuple of:
              - Twist command (linear_x m/s, angular_z rad/s)
              - NavigationStatus enum
              - Dictionary of motor actions suitable for make_motor_action_report()
        """
        obs_dist = front_obstacle_m if front_obstacle_m is not None else self.latest_distance_m

        # 1. Update pose from encoder feedback or dead-reckoning integration
        if encoder_rotations is not None:
            left_rot, right_rot = encoder_rotations
            odom_msg = self.odometry.update(left_rot, right_rot, timestamp=0.0)
            self.pose.x = odom_msg.pose.pose.position.x
            self.pose.y = odom_msg.pose.pose.position.y
            # Extract planar theta
            half_yaw = math.asin(odom_msg.pose.pose.orientation.z)
            self.pose.theta = half_yaw * 2.0
        else:
            # Dead-reckoning integration from last commanded Twist
            vx = self.last_twist.linear.x
            wz = self.last_twist.angular.z
            dist_step = vx * dt
            self.total_distance_m += abs(dist_step)
            self.pose.theta = (self.pose.theta + (wz * dt) + math.pi) % (2.0 * math.pi) - math.pi
            self.pose.x += dist_step * math.cos(self.pose.theta)
            self.pose.y += dist_step * math.sin(self.pose.theta)

        # 2. Step the path navigator
        twist, status = self.navigator.update(
            current_x=self.pose.x,
            current_y=self.pose.y,
            current_theta=self.pose.theta,
            dt=dt,
            front_obstacle_m=obs_dist,
        )

        # 3. Check loop completion and handle Action 4 homing reset between loops
        if status == NavigationStatus.COMPLETED and self.completed_loops < self.loop_count:
            self.completed_loops += 1
            if self.completed_loops < self.loop_count:
                if self.auto_homing_reset:
                    # Tare origin between loops
                    self.calibrate_origin()
                # Load next loop waypoints
                loop_wps = self.plan_patrol_route(loop_count=1, return_to_origin=True)
                self.navigator.set_waypoints(loop_wps)
                twist, status = self.navigator.update(
                    current_x=self.pose.x,
                    current_y=self.pose.y,
                    current_theta=self.pose.theta,
                    dt=dt,
                    front_obstacle_m=obs_dist,
                )

        self.last_twist = twist

        # 4. Map Twist to motor commands via differential kinematics
        if status in (NavigationStatus.OBSTACLE_HOLD, NavigationStatus.COMPLETED):
            motor_actions = {
                self.left_motor: (1, 0.0, 0),
                self.right_motor: (1, 0.0, 0),
            }
        else:
            speed_l, speed_r, dir_l, dir_r = self.kinematics.inverse(twist)
            cmd_l = speed_l if dir_l == "forward" else -speed_l
            cmd_r = speed_r if dir_r == "forward" else -speed_r
            motor_actions = {
                self.left_motor: (1, 0.0, cmd_l),
                self.right_motor: (1, 0.0, cmd_r),
            }

        return twist, status, motor_actions

    def process_telemetry(self, packet: bytes) -> None:
        """Parse incoming 50 Hz USB HID telemetry packets to update sensor state."""
        if not packet or len(packet) < 2 or packet[0] != 0xFF:
            return

        pkt_type = packet[1]
        if pkt_type == 0x00 and len(packet) >= 28:
            # Sensor Packet 0: Port 2 Ultrasonic distance
            raw_dist = (packet[8] << 8) | packet[9]
            if raw_dist > 0:
                self.latest_distance_m = max(0.03, min(2.5, raw_dist * 0.001))

        elif pkt_type == 0x01 and len(packet) >= 55:
            # Keypad buttons at byte 54
            keypad = packet[54] ^ 0x0F
            self.keypad_start = bool(keypad & 0x01)
            self.keypad_stop = bool(keypad & 0x02)
            self.keypad_up = bool(keypad & 0x04)
            self.keypad_down = bool(keypad & 0x08)

    def generate_box_program(
        self,
        program_name: str = "PatrolHoming",
        loop_count: Optional[int] = None,
        speed: int = 30,
        turn_speed: int = 30,
        obstacle_threshold_mm: float = 150.0,
        wait_button: bool = False,
        button_port: int = 1,
    ) -> KnexBox:
        """Synthesize a complete autonomous KnexBox program with closed-loop Action 4 homing.
        
        Args:
            program_name: Name for the compiled package.
            loop_count: Number of patrol loops (defaults to self.loop_count).
            speed: Transit motor speed (10-100%).
            turn_speed: In-place turn speed (10-100%).
            obstacle_threshold_mm: Safe distance threshold in millimeters.
            wait_button: Whether to wait for Port 1 button press before starting.
            button_port: Sensor port for the start button.
            
        Returns:
            KnexBox instance ready for compile() and slot upload.
        """
        loops = int(loop_count if loop_count is not None else self.loop_count)
        box = KnexBox(program_name)

        # 1. Startup Banners & Fanfare
        box.display_text(0, "AUTONOMOUS PATROL")
        box.display_text(1, f"LOOPS: {loops}")
        box.output(0, "green")

        if wait_button:
            box.display_text(2, f"PRESS BTN {button_port}")
            # Non-blocking wait for button press
            box.wait_until(f"button({button_port}) == 1")
            box.display_text(2, "LAUNCHING...")
            box.wait(0.3)

        # Audio Start Chime (C5 -> E5 -> G5)
        box.play_note("C5", "eighth")
        box.play_note("E5", "eighth")
        box.play_note("G5", "quarter")
        box.wait(0.2)

        # Extract planar points in cm
        pts_cm: List[Tuple[float, float]] = []
        for wp in self.base_waypoints:
            pts_cm.append((round(wp.x * 100.0, 1), round(wp.y * 100.0, 1)))

        # Ensure closure to origin
        if pts_cm and (abs(pts_cm[-1][0]) > 0.5 or abs(pts_cm[-1][1]) > 0.5):
            pts_cm.append((0.0, 0.0))

        curr_pose = (0.0, 0.0, 0.0)

        # 2. Multi-Loop Patrol Execution
        for loop_idx in range(1, loops + 1):
            box.display_text(1, f"PATROL LOOP {loop_idx}/{loops}")
            box.output(0, "green")

            for wp_idx, (tx, ty) in enumerate(pts_cm, start=1):
                box.display_text(2, f"WP {wp_idx}: ({tx:.0f},{ty:.0f})cm")

                # Closed-loop ultrasonic safety guard
                with box.if_distance(2, ">=", obstacle_threshold_mm):
                    box.display_text(3, "TRACK CLEAR")
                    box.output(0, "green")
                    box.navigate_to(
                        tx,
                        ty,
                        speed=speed,
                        turn_speed=turn_speed,
                        left_motor=self.left_motor,
                        right_motor=self.right_motor,
                        wheel_diameter_mm=self.wheel_diameter_m * 1000.0,
                        track_width_mm=self.track_width_m * 1000.0,
                        current_pose=curr_pose,
                    )
                with box.else_branch():
                    # Obstacle safety hold
                    box.output(0, "yellow")
                    box.display_text(3, "OBSTACLE HOLD")
                    box.play_note("D4", "quarter")
                    box.wait(0.5)

                # Update heading tracker
                dx = tx - curr_pose[0]
                dy = ty - curr_pose[1]
                if math.hypot(dx, dy) >= 0.5:
                    heading_deg = math.degrees(math.atan2(dy, dx))
                    curr_pose = (tx, ty, heading_deg)

            # End of loop origin homing reset
            box.display_text(2, "ORIGIN REACHED")
            box.display_text(3, "HOMING TARE")
            box.output(0, "yellow")
            box.play_note("A5", "eighth")
            box.wait(0.3)
            # Re-align pose to origin for subsequent loop
            curr_pose = (0.0, 0.0, 0.0)

        # 3. Mission Completion & Victory Fanfare
        box.display_text(0, "PATROL COMPLETE")
        box.display_text(1, f"{loops} LOOPS FINISHED")
        box.display_text(2, "HOME SWEET HOME")
        box.output(0, "green")

        box.play_note("C5", "quarter")
        box.play_note("G5", "quarter")
        box.play_note("C6", "half")
        box.stop_all()

        return box
