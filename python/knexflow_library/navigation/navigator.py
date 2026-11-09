"""Waypoint navigation engine and autonomous closed-loop trajectory following.

Guides differential drive mobile robots through sequences of 2D coordinates (x, y)
with smooth curvature pursuit, target arrival tolerances, heading alignment,
and reactive obstacle holding.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from enum import Enum
from typing import Any, Dict, List, Optional, Tuple

from ..ros.messages import Twist
from .pid import PIDController, angular_error


class NavigationStatus(str, Enum):
    """Current operational state of the waypoint navigator."""
    IDLE = "IDLE"
    ALIGNING_HEADING = "ALIGNING_HEADING"
    TRANSITING = "TRANSITING"
    FINAL_ALIGNMENT = "FINAL_ALIGNMENT"
    WAYPOINT_REACHED = "WAYPOINT_REACHED"
    COMPLETED = "COMPLETED"
    OBSTACLE_HOLD = "OBSTACLE_HOLD"


@dataclass
class Waypoint:
    """A target 2D planar coordinate destination."""
    x: float
    y: float
    heading: Optional[float] = None       # Desired final orientation in radians
    tolerance_m: float = 0.03             # 3 cm arrival tolerance radius
    speed_mps: float = 0.25               # Transit linear velocity in m/s
    stop_at_arrival: bool = True          # Come to full halt or fly-through
    label: str = ""

    @classmethod
    def from_cm(
        cls,
        x_cm: float,
        y_cm: float,
        heading_deg: Optional[float] = None,
        tolerance_cm: float = 3.0,
        speed_percent: int = 50,
        label: str = "",
    ) -> Waypoint:
        """Convenience constructor using centimeter and degree units."""
        heading_rad = math.radians(heading_deg) if heading_deg is not None else None
        # Map 10-100% speed to ~0.05 - 0.35 m/s
        speed_mps = max(0.05, min(0.35, speed_percent * 0.0035))
        return cls(
            x=x_cm * 0.01,
            y=y_cm * 0.01,
            heading=heading_rad,
            tolerance_m=tolerance_cm * 0.01,
            speed_mps=speed_mps,
            label=label,
        )


class PathNavigator:
    """Executes closed-loop path following through an ordered list of waypoints.
    
    Generates standard geometry_msgs/Twist commands for differential drive kinematics.
    """

    def __init__(
        self,
        waypoints: Optional[List[Waypoint]] = None,
        obstacle_threshold_m: float = 0.15,
        max_linear_speed_mps: float = 0.35,
        max_angular_speed_radps: float = 3.0,
    ) -> None:
        self.waypoints: List[Waypoint] = list(waypoints or [])
        self.current_index: int = 0
        self.status: NavigationStatus = NavigationStatus.IDLE
        self.obstacle_threshold_m: float = float(obstacle_threshold_m)
        self.max_linear_speed_mps: float = float(max_linear_speed_mps)
        self.max_angular_speed_radps: float = float(max_angular_speed_radps)

        # Heading alignment PID: maps angular heading error to rotational velocity wz
        self.heading_pid = PIDController(
            kp=2.8,
            ki=0.02,
            kd=0.18,
            integral_limit=0.5,
            output_limit=self.max_angular_speed_radps,
            is_angular=True,
        )

        # Distance transit PID: maps distance error to linear velocity vx
        self.distance_pid = PIDController(
            kp=1.5,
            ki=0.01,
            kd=0.10,
            integral_limit=0.2,
            output_limit=self.max_linear_speed_mps,
            is_angular=False,
        )

    @property
    def current_waypoint(self) -> Optional[Waypoint]:
        """Return the active waypoint being pursued, if any."""
        if 0 <= self.current_index < len(self.waypoints):
            return self.waypoints[self.current_index]
        return None

    @property
    def is_completed(self) -> bool:
        """Return True if all waypoints have been reached."""
        return self.status == NavigationStatus.COMPLETED

    def add_waypoint(self, waypoint: Waypoint) -> PathNavigator:
        """Append a new waypoint to the path."""
        self.waypoints.append(waypoint)
        if self.status in (NavigationStatus.IDLE, NavigationStatus.COMPLETED):
            self.status = NavigationStatus.ALIGNING_HEADING
        return self

    def set_waypoints(self, waypoints: List[Waypoint]) -> PathNavigator:
        """Replace the active path with a new sequence of waypoints."""
        self.waypoints = list(waypoints)
        self.current_index = 0
        self.status = NavigationStatus.ALIGNING_HEADING if self.waypoints else NavigationStatus.IDLE
        self.heading_pid.reset()
        self.distance_pid.reset()
        return self

    def clear(self) -> None:
        """Clear all waypoints and reset navigator to IDLE."""
        self.waypoints.clear()
        self.current_index = 0
        self.status = NavigationStatus.IDLE
        self.heading_pid.reset()
        self.distance_pid.reset()

    def update(
        self,
        current_x: float,
        current_y: float,
        current_theta: float,
        dt: float,
        front_obstacle_m: float = 2.0,
    ) -> Tuple[Twist, NavigationStatus]:
        """Compute the next Twist motion command given current dead-reckoning pose.
        
        Args:
            current_x: Robot X position in meters.
            current_y: Robot Y position in meters.
            current_theta: Robot planar heading angle in radians.
            dt: Elapsed timestep in seconds.
            front_obstacle_m: Distance to obstacle in meters from ultrasonic sensor.
            
        Returns:
            (Twist, NavigationStatus)
        """
        # 1. Obstacle safety check
        if front_obstacle_m < self.obstacle_threshold_m:
            self.status = NavigationStatus.OBSTACLE_HOLD
            return Twist(), self.status

        # 2. Check if path is finished
        wp = self.current_waypoint
        if wp is None:
            self.status = NavigationStatus.COMPLETED
            return Twist(), self.status

        # 3. Distance to target waypoint
        dx = wp.x - current_x
        dy = wp.y - current_y
        dist = math.hypot(dx, dy)

        # 4. Check arrival within tolerance
        if dist <= wp.tolerance_m:
            # Check if optional final orientation is requested
            if wp.heading is not None:
                final_heading_err = angular_error(wp.heading, current_theta)
                if abs(final_heading_err) > 0.08:  # ~4.5 degrees
                    self.status = NavigationStatus.FINAL_ALIGNMENT
                    wz = self.heading_pid.step(current_theta, dt, setpoint=wp.heading)
                    return Twist.from_linear_angular(linear_x=0.0, angular_z=wz), self.status

            # Waypoint reached!
            self.status = NavigationStatus.WAYPOINT_REACHED
            self.current_index += 1
            self.heading_pid.reset()
            self.distance_pid.reset()

            # Advance to next waypoint or finish
            if self.current_index >= len(self.waypoints):
                self.status = NavigationStatus.COMPLETED
                return Twist(), self.status
            else:
                wp = self.waypoints[self.current_index]
                dx = wp.x - current_x
                dy = wp.y - current_y
                dist = math.hypot(dx, dy)

        # 5. Heading to target waypoint
        desired_heading = math.atan2(dy, dx)
        heading_err = angular_error(desired_heading, current_theta)

        # 6. Two-phase pursuit: in-place rotation vs curved transit
        if abs(heading_err) > 0.35:  # > ~20 degrees misalignment: pure spin turn
            self.status = NavigationStatus.ALIGNING_HEADING
            vx = 0.0
            wz = self.heading_pid.step(current_theta, dt, setpoint=desired_heading)
        else:
            # Transiting forward with curvature steering
            self.status = NavigationStatus.TRANSITING
            # Slow down as we approach the waypoint (proportional ramp)
            max_v = min(wp.speed_mps, self.max_linear_speed_mps)
            ramp_factor = min(1.0, dist / max(0.10, wp.tolerance_m * 3.0))
            vx = max_v * ramp_factor
            wz = self.heading_pid.step(current_theta, dt, setpoint=desired_heading)

        twist = Twist.from_linear_angular(linear_x=vx, angular_z=wz)
        return twist, self.status
