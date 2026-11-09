"""Educational hardware and simulated bridge adapter for KnexFlow ROS.

Translates bidirectional communication between ROS 2 / micro-ROS message streams
and the physical or simulated K'NEX Control Box over USB HID.
"""

from __future__ import annotations

import struct
import time
from dataclasses import dataclass, field
from typing import Any, Callable

from ..drive import (
    CAL_BTN_THRESHOLD,
    CAL_DIST_RAW_MAX,
    CAL_DIST_RAW_MIN,
    CAL_DIST_REAL_MAX,
    CAL_DIST_REAL_MIN,
    make_motor_report,
)
from ..transport import ReportTransport
from .kinematics import DifferentialDriveKinematics, OdometryTracker
from .messages import (
    BatteryState,
    DiagnosticArray,
    Header,
    Odometry,
    Range,
    Time,
    Twist,
)
from .watchdog import RosWatchdog


@dataclass
class BridgeConfig:
    """Configuration settings for KnexRosBridge."""
    wheel_diameter_m: float = 0.054
    track_width_m: float = 0.135
    max_linear_speed_mps: float = 0.35
    max_angular_speed_radps: float = 3.5
    left_motor_port: str = "A"
    right_motor_port: str = "B"
    distance_port: int = 2
    button_port: int = 1
    publish_rate_hz: float = 20.0
    watchdog_timeout_sec: float = 0.250
    autobrake_enabled: bool = True
    autobrake_threshold_m: float = 0.150
    simulated: bool = False


class KnexRosBridge:
    """Coordinates ROS topics, kinematics, watchdog, and controller hardware/sim.
    
    Can run standalone with callbacks or be attached to an rclpy Node.
    """

    def __init__(
        self,
        transport: ReportTransport | None = None,
        config: BridgeConfig | None = None,
    ) -> None:
        self.config = config or BridgeConfig()
        self.transport = transport
        if transport is None and not self.config.simulated:
            # Default to simulated if no transport provided
            self.config.simulated = True

        self.kinematics = DifferentialDriveKinematics(
            wheel_diameter_m=self.config.wheel_diameter_m,
            track_width_m=self.config.track_width_m,
            max_linear_speed_mps=self.config.max_linear_speed_mps,
            max_angular_speed_radps=self.config.max_angular_speed_radps,
        )
        self.odometry = OdometryTracker(kinematics=self.kinematics)
        self.watchdog = RosWatchdog(
            timeout_sec=self.config.watchdog_timeout_sec,
            min_obstacle_distance_m=self.config.autobrake_threshold_m,
        )

        # Telemetry state
        self.latest_battery_v: float = 7.4
        self.latest_range_m: float = 2.0
        self.latest_button_pressed: bool = False

        # Simulation states
        self.sim_simulated_range_m: float = 1.5
        if self.config.simulated:
            self.latest_range_m = self.sim_simulated_range_m
            self.watchdog.feed_range(self.latest_range_m)

        # Callbacks
        self.on_odometry: Callable[[Odometry], None] | None = None
        self.on_range: Callable[[Range], None] | None = None
        self.on_battery: Callable[[BatteryState], None] | None = None
        self.on_diagnostics: Callable[[DiagnosticArray], None] | None = None

        self._last_step_time = time.time()
        self._running = False

    def set_cmd_vel(self, twist: Twist) -> None:
        """Feed an incoming /cmd_vel message to the watchdog."""
        self.watchdog.feed_cmd_vel(twist)

    def set_sim_obstacle_distance(self, distance_m: float) -> None:
        """Set simulated obstacle distance for testing."""
        self.sim_simulated_range_m = float(distance_m)
        self.latest_range_m = float(distance_m)
        self.watchdog.feed_range(self.latest_range_m)

    def _parse_telemetry(self, raw: bytes) -> None:
        """Parse incoming 64-byte USB HID telemetry report from controller."""
        if len(raw) < 64:
            return

        pkt_type = raw[1] if raw[0] == 0x49 else -1
        if pkt_type == 0:  # Sensor ADCs
            # 6 sensor ports, 2 bytes each at offsets 2 + (i*2)
            d_idx = self.config.distance_port - 1
            if 0 <= d_idx < 6:
                d_offset = 2 + (d_idx * 2)
                raw_adc = (raw[d_offset] << 8) | raw[d_offset + 1]
                # Interpolate calibrated mm to meters
                if raw_adc <= CAL_DIST_RAW_MIN:
                    dist_mm = CAL_DIST_REAL_MIN
                elif raw_adc >= CAL_DIST_RAW_MAX:
                    dist_mm = CAL_DIST_REAL_MAX
                else:
                    ratio = (raw_adc - CAL_DIST_RAW_MIN) / (CAL_DIST_RAW_MAX - CAL_DIST_RAW_MIN)
                    dist_mm = CAL_DIST_REAL_MIN + ratio * (CAL_DIST_REAL_MAX - CAL_DIST_REAL_MIN)
                self.latest_range_m = round(dist_mm * 0.001, 3)
                self.watchdog.feed_range(self.latest_range_m)

            b_idx = self.config.button_port - 1
            if 0 <= b_idx < 6:
                b_offset = 2 + (b_idx * 2)
                raw_btn_adc = (raw[b_offset] << 8) | raw[b_offset + 1]
                self.latest_button_pressed = raw_btn_adc < CAL_BTN_THRESHOLD

        elif pkt_type == 2:  # Battery and motor status
            # Battery voltage at offset 24
            raw_v = raw[24]
            volts = raw_v / 16.0
            if volts > 1.0:
                self.latest_battery_v = round(volts, 2)
                self.watchdog.feed_battery(self.latest_battery_v)

    def step(self, now: float | None = None) -> dict[str, Any]:
        """Execute one bridge update cycle.
        
        Evaluates safety watchdog, dispatches motor commands, reads telemetry,
        and generates current ROS messages.
        """
        current_time = time.time() if now is None else now
        dt = max(1e-4, current_time - self._last_step_time)
        self._last_step_time = current_time

        if self.config.simulated:
            self.latest_range_m = self.sim_simulated_range_m
            self.watchdog.feed_range(self.latest_range_m, timestamp=current_time)

        # 1. Evaluate safe twist
        safe_twist, timed_out, vetoed = self.watchdog.evaluate_safe_twist(now=current_time)

        # 2. Inverse kinematics to motor speeds & directions
        spd_left, spd_right, dir_left, dir_right = self.kinematics.inverse(safe_twist)
        val_left = spd_left if dir_left == "forward" else -spd_left
        val_right = spd_right if dir_right == "forward" else -spd_right

        # Map to specific motor ports
        port_speeds = {"A": 0, "B": 0, "C": 0, "D": 0}
        port_speeds[self.config.left_motor_port.upper()] = val_left
        port_speeds[self.config.right_motor_port.upper()] = val_right

        # 3. Hardware dispatch or simulation update
        if self.transport is not None and not self.config.simulated:
            try:
                # Send motor command report
                report = make_motor_report(
                    a_speed=port_speeds["A"],
                    b_speed=port_speeds["B"],
                    c_speed=port_speeds["C"],
                    d_speed=port_speeds["D"],
                )
                self.transport.write_report(report)

                # Poll incoming telemetry
                in_report = self.transport.read_report(timeout_ms=5)
                if in_report:
                    self._parse_telemetry(in_report)
            except Exception:
                pass
            # Update dead-reckoning from safe twist when encoder stream not directly present
            odom_msg = self.odometry.update_from_twist(safe_twist, dt=dt, timestamp=current_time)
        else:
            # Simulated environment
            self.latest_range_m = self.sim_simulated_range_m
            self.watchdog.feed_range(self.latest_range_m, timestamp=current_time)
            odom_msg = self.odometry.update_from_twist(safe_twist, dt=dt, timestamp=current_time)

        # 4. Build output messages
        sec = int(current_time)
        nanosec = int((current_time - sec) * 1e9)

        range_msg = Range(
            header=Header(stamp=Time(sec=sec, nanosec=nanosec), frame_id="sonar_link"),
            range=self.latest_range_m,
        )

        pct = max(0.0, min(1.0, (self.latest_battery_v - 6.0) / (8.4 - 6.0)))
        battery_msg = BatteryState(
            header=Header(stamp=Time(sec=sec, nanosec=nanosec), frame_id="base_link"),
            voltage=self.latest_battery_v,
            percentage=round(pct, 2),
        )

        diag_msg = self.watchdog.get_diagnostics(now=current_time)

        # 5. Fire callbacks
        if self.on_odometry:
            self.on_odometry(odom_msg)
        if self.on_range:
            self.on_range(range_msg)
        if self.on_battery:
            self.on_battery(battery_msg)
        if self.on_diagnostics:
            self.on_diagnostics(diag_msg)

        return {
            "odometry": odom_msg,
            "range": range_msg,
            "battery": battery_msg,
            "diagnostics": diag_msg,
            "safe_twist": safe_twist,
            "timed_out": timed_out,
            "collision_veto": vetoed,
            "motor_left": val_left,
            "motor_right": val_right,
        }
