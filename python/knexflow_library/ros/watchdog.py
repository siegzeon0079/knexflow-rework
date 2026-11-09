"""Safety communication watchdog and active obstacle collision veto for KnexFlow ROS bridge.

Enforces physical safety constraints for educational robotics:
1. Communication Watchdog: Halts motors if /cmd_vel updates cease for >250 ms.
2. Collision Veto: Prevents forward movement when ultrasonic sensor detects obstacles < 15 cm.
3. Brownout Protection: Monitors battery voltage and raises warnings below 7.0 V.
"""

from __future__ import annotations

import time
from typing import Tuple

from .messages import (
    DiagnosticArray,
    DiagnosticStatus,
    Header,
    KeyValue,
    Range,
    Twist,
    Vector3,
)

DEFAULT_WATCHDOG_TIMEOUT_SEC = 0.250     # 250 milliseconds
DEFAULT_MIN_OBSTACLE_DIST_M = 0.150      # 15 cm
DEFAULT_BROWNOUT_VOLTAGE_V = 7.00        # 7.0 Volts


class RosWatchdog:
    """Safety supervisor for commanded velocity and incoming sensor feedback.
    
    Attributes:
        timeout_sec: Maximum permissible silence between /cmd_vel messages before zeroing.
        min_obstacle_distance_m: Distance threshold below which forward driving is vetoed.
        brownout_voltage_v: Threshold for battery warning diagnostics.
    """

    def __init__(
        self,
        timeout_sec: float = DEFAULT_WATCHDOG_TIMEOUT_SEC,
        min_obstacle_distance_m: float = DEFAULT_MIN_OBSTACLE_DIST_M,
        brownout_voltage_v: float = DEFAULT_BROWNOUT_VOLTAGE_V,
    ) -> None:
        self.timeout_sec = float(timeout_sec)
        self.min_obstacle_distance_m = float(min_obstacle_distance_m)
        self.brownout_voltage_v = float(brownout_voltage_v)

        self.last_cmd_vel_time: float = 0.0
        self.last_cmd_vel: Twist = Twist()

        self.last_range_m: float = 2.0  # start clear
        self.last_range_time: float = 0.0

        self.last_voltage_v: float = 7.5
        self.collision_veto_active: bool = False
        self.watchdog_timed_out: bool = True

    def feed_cmd_vel(self, twist: Twist, timestamp: float | None = None) -> None:
        """Feed a newly received velocity command."""
        now = time.time() if timestamp is None else timestamp
        self.last_cmd_vel = twist
        self.last_cmd_vel_time = now
        self.watchdog_timed_out = False

    def feed_range(self, range_m: float, timestamp: float | None = None) -> None:
        """Feed a newly received ultrasonic sensor reading in meters."""
        now = time.time() if timestamp is None else timestamp
        self.last_range_m = float(range_m)
        self.last_range_time = now

    def feed_battery(self, voltage_v: float) -> None:
        """Feed battery voltage telemetry."""
        self.last_voltage_v = float(voltage_v)

    def is_timed_out(self, now: float | None = None) -> bool:
        """Check if command stream has gone silent."""
        current = time.time() if now is None else now
        if self.last_cmd_vel_time == 0.0:
            return True
        return (current - self.last_cmd_vel_time) > self.timeout_sec

    def evaluate_safe_twist(self, now: float | None = None) -> Tuple[Twist, bool, bool]:
        """Compute the safe twist to execute.
        
        Returns:
            (safe_twist, is_timed_out, is_collision_vetoed)
        """
        current = time.time() if now is None else now

        # Check timeout first
        if self.is_timed_out(current):
            self.watchdog_timed_out = True
            self.collision_veto_active = False
            return Twist(), True, False

        self.watchdog_timed_out = False
        requested = self.last_cmd_vel
        vx = requested.linear.x
        wz = requested.angular.z

        # Active collision guard: veto forward driving if obstacle is too close
        if self.last_range_m < self.min_obstacle_distance_m and vx > 0.0:
            self.collision_veto_active = True
            safe_linear_x = 0.0
            # Allow angular turning or reverse to navigate away from the obstacle
            safe_twist = Twist.from_linear_angular(linear_x=safe_linear_x, angular_z=wz)
            return safe_twist, False, True

        self.collision_veto_active = False
        return requested, False, False

    def get_diagnostics(self, now: float | None = None) -> DiagnosticArray:
        """Build a diagnostic status array summarizing watchdog health."""
        current = time.time() if now is None else now
        sec = int(current)
        nanosec = int((current - sec) * 1e9)

        timed_out = self.is_timed_out(current)
        low_battery = self.last_voltage_v < self.brownout_voltage_v

        if timed_out and low_battery:
            level = DiagnosticStatus.ERROR
            message = "Watchdog timeout & low battery"
        elif timed_out:
            level = DiagnosticStatus.WARN
            message = "Watchdog timeout (motors stopped)"
        elif low_battery:
            level = DiagnosticStatus.WARN
            message = f"Low battery voltage: {self.last_voltage_v:.2f}V"
        elif self.collision_veto_active:
            level = DiagnosticStatus.WARN
            message = f"Obstacle collision guard active ({self.last_range_m*100:.1f} cm)"
        else:
            level = DiagnosticStatus.OK
            message = "Nominal operation"

        status = DiagnosticStatus(
            level=level,
            name="knex_watchdog",
            message=message,
            hardware_id="knex_control_box",
            values=[
                KeyValue(key="watchdog_timed_out", value=str(timed_out)),
                KeyValue(key="collision_veto_active", value=str(self.collision_veto_active)),
                KeyValue(key="last_range_m", value=f"{self.last_range_m:.3f}"),
                KeyValue(key="battery_voltage_v", value=f"{self.last_voltage_v:.2f}"),
                KeyValue(key="cmd_vel_age_s", value=f"{max(0.0, current - self.last_cmd_vel_time):.3f}" if self.last_cmd_vel_time > 0 else "none"),
            ],
        )

        return DiagnosticArray(
            header=Header(frame_id="base_link"),
            status=[status],
        )
