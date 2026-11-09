"""Differential drive kinematics and odometry tracking for educational ROS 2 robots.

Translates high-level geometry_msgs/Twist commands into physical motor power and direction,
and tracks dead-reckoning robot pose (x, y, theta) from encoder rotation feedback using
calibrated K'NEX geometry (54.0 mm wheel diameter, 135.0 mm track width).
"""

from __future__ import annotations

import math
import time
from typing import Tuple

from .messages import (
    Header,
    Odometry,
    Point,
    Pose,
    PoseWithCovariance,
    Quaternion,
    Time,
    Twist,
    TwistWithCovariance,
    Vector3,
)

# Standard K'NEX educational robotics dimensions (in meters)
DEFAULT_WHEEL_DIAMETER_M = 0.054   # 54.0 mm
DEFAULT_TRACK_WIDTH_M = 0.135      # 135.0 mm
DEFAULT_MAX_LINEAR_SPEED_MPS = 0.35   # ~35 cm/s at 100% motor speed
DEFAULT_MAX_ANGULAR_SPEED_RADPS = 3.5  # ~200 deg/s at 100% counter-spin


def yaw_to_quaternion(yaw_rad: float) -> Quaternion:
    """Convert a planar yaw angle (radians) to a unit quaternion around Z axis."""
    half_yaw = yaw_rad * 0.5
    return Quaternion(
        x=0.0,
        y=0.0,
        z=math.sin(half_yaw),
        w=math.cos(half_yaw),
    )


def quaternion_to_yaw(q: Quaternion) -> float:
    """Extract planar yaw angle (radians) from a unit quaternion."""
    siny_cosp = 2.0 * (q.w * q.z + q.x * q.y)
    cosy_cosp = 1.0 - 2.0 * (q.y * q.y + q.z * q.z)
    return math.atan2(siny_cosp, cosy_cosp)


class DifferentialDriveKinematics:
    """Differential drive kinematic transformations.
    
    Attributes:
        wheel_diameter_m: Diameter of drive wheels in meters (default 0.054 m).
        track_width_m: Distance between left and right wheel contact patches (default 0.135 m).
        max_linear_speed_mps: Top speed in m/s at 100% motor command (default 0.35 m/s).
        max_angular_speed_radps: Top rotational velocity in rad/s (default 3.5 rad/s).
    """

    def __init__(
        self,
        wheel_diameter_m: float = DEFAULT_WHEEL_DIAMETER_M,
        track_width_m: float = DEFAULT_TRACK_WIDTH_M,
        max_linear_speed_mps: float = DEFAULT_MAX_LINEAR_SPEED_MPS,
        max_angular_speed_radps: float = DEFAULT_MAX_ANGULAR_SPEED_RADPS,
    ) -> None:
        self.wheel_diameter_m = float(wheel_diameter_m)
        self.track_width_m = float(track_width_m)
        self.max_linear_speed_mps = float(max_linear_speed_mps)
        self.max_angular_speed_radps = float(max_angular_speed_radps)
        self.wheel_circumference_m = math.pi * self.wheel_diameter_m

    def inverse(self, twist: Twist) -> Tuple[int, int, str, str]:
        """Convert a commanded Twist (vx, wz) into Motor A/B speeds and directions.
        
        Differential drive equation:
            v_left  = v_x - (omega_z * L / 2)
            v_right = v_x + (omega_z * L / 2)
            
        Returns:
            (speed_left, speed_right, direction_left, direction_right)
            where speed is 0-100 and direction is 'forward' or 'reverse'.
        """
        vx = twist.linear.x
        wz = twist.angular.z

        # Theoretical linear wheel velocities in m/s
        half_l = self.track_width_m * 0.5
        v_left = vx - (wz * half_l)
        v_right = vx + (wz * half_l)

        # Normalize relative to max achievable linear velocity
        ratio_left = v_left / self.max_linear_speed_mps if self.max_linear_speed_mps > 0 else 0.0
        ratio_right = v_right / self.max_linear_speed_mps if self.max_linear_speed_mps > 0 else 0.0

        # If either wheel exceeds 100%, scale both proportionally to maintain curvature
        max_ratio = max(abs(ratio_left), abs(ratio_right))
        if max_ratio > 1.0:
            ratio_left /= max_ratio
            ratio_right /= max_ratio

        speed_left = int(round(abs(ratio_left) * 100))
        speed_right = int(round(abs(ratio_right) * 100))

        # Clamp to 0..100
        speed_left = max(0, min(100, speed_left))
        speed_right = max(0, min(100, speed_right))

        dir_left = "reverse" if ratio_left < -0.01 else "forward"
        dir_right = "reverse" if ratio_right < -0.01 else "forward"

        return speed_left, speed_right, dir_left, dir_right

    def forward_from_rotations(
        self,
        delta_left_rot: float,
        delta_right_rot: float,
        dt: float,
    ) -> Tuple[float, float, float, float]:
        """Convert wheel rotation increments into linear distance and angular delta.
        
        Returns:
            (delta_dist_m, delta_theta_rad, linear_vx_mps, angular_wz_radps)
        """
        dist_left = delta_left_rot * self.wheel_circumference_m
        dist_right = delta_right_rot * self.wheel_circumference_m

        delta_dist = (dist_right + dist_left) * 0.5
        delta_theta = (dist_right - dist_left) / self.track_width_m

        vx = delta_dist / dt if dt > 1e-6 else 0.0
        wz = delta_theta / dt if dt > 1e-6 else 0.0

        return delta_dist, delta_theta, vx, wz


class OdometryTracker:
    """Maintains dead-reckoning robot pose (x, y, theta) and emits nav_msgs/Odometry.
    
    Uses 2nd-order Runge-Kutta / midpoint planar integration for high angular accuracy.
    """

    def __init__(
        self,
        kinematics: DifferentialDriveKinematics | None = None,
        frame_id: str = "odom",
        child_frame_id: str = "base_footprint",
    ) -> None:
        self.kinematics = kinematics or DifferentialDriveKinematics()
        self.frame_id = frame_id
        self.child_frame_id = child_frame_id

        # Internal state
        self.x: float = 0.0
        self.y: float = 0.0
        self.theta: float = 0.0  # radians

        self.last_left_rot: float = 0.0
        self.last_right_rot: float = 0.0
        self.has_prior_rotations: bool = False
        self.last_timestamp: float = time.time()

        # Current velocity estimates
        self.vx: float = 0.0
        self.wz: float = 0.0

    def reset(self, x: float = 0.0, y: float = 0.0, theta: float = 0.0) -> None:
        """Reset dead-reckoning coordinates to an exact pose."""
        self.x = float(x)
        self.y = float(y)
        self.theta = float(theta)
        self.vx = 0.0
        self.wz = 0.0
        self.has_prior_rotations = False
        self.last_timestamp = time.time()

    def update_from_rotations(
        self,
        left_rot_total: float,
        right_rot_total: float,
        timestamp: float | None = None,
    ) -> Odometry:
        """Integrate dead-reckoning from cumulative motor encoder rotations."""
        now = time.time() if timestamp is None else timestamp
        dt = max(1e-4, now - self.last_timestamp)

        if not self.has_prior_rotations:
            self.last_left_rot = left_rot_total
            self.last_right_rot = right_rot_total
            self.has_prior_rotations = True
            self.last_timestamp = now
            return self.get_odometry_message(timestamp=now)

        delta_l = left_rot_total - self.last_left_rot
        delta_r = right_rot_total - self.last_right_rot
        self.last_left_rot = left_rot_total
        self.last_right_rot = right_rot_total
        self.last_timestamp = now

        delta_dist, delta_theta, self.vx, self.wz = self.kinematics.forward_from_rotations(
            delta_l, delta_r, dt
        )

        # Midpoint planar integration
        mid_theta = self.theta + (delta_theta * 0.5)
        self.x += delta_dist * math.cos(mid_theta)
        self.y += delta_dist * math.sin(mid_theta)
        self.theta = (self.theta + delta_theta + math.pi) % (2.0 * math.pi) - math.pi

        return self.get_odometry_message(timestamp=now)

    def update_from_twist(self, twist: Twist, dt: float, timestamp: float | None = None) -> Odometry:
        """Integrate dead-reckoning from commanded Twist when encoder feedback is unavailable."""
        now = time.time() if timestamp is None else timestamp
        self.vx = twist.linear.x
        self.wz = twist.angular.z

        delta_dist = self.vx * dt
        delta_theta = self.wz * dt

        mid_theta = self.theta + (delta_theta * 0.5)
        self.x += delta_dist * math.cos(mid_theta)
        self.y += delta_dist * math.sin(mid_theta)
        self.theta = (self.theta + delta_theta + math.pi) % (2.0 * math.pi) - math.pi
        self.last_timestamp = now

        return self.get_odometry_message(timestamp=now)

    def get_odometry_message(self, timestamp: float | None = None) -> Odometry:
        """Construct a full nav_msgs/Odometry message representing current state."""
        t = time.time() if timestamp is None else timestamp
        sec = int(t)
        nanosec = int((t - sec) * 1e9)

        odom = Odometry(
            header=Header(stamp=Time(sec=sec, nanosec=nanosec), frame_id=self.frame_id),
            child_frame_id=self.child_frame_id,
            pose=PoseWithCovariance(
                pose=Pose(
                    position=Point(x=self.x, y=self.y, z=0.0),
                    orientation=yaw_to_quaternion(self.theta),
                ),
                covariance=[
                    0.01, 0.0,  0.0,  0.0,  0.0,  0.0,
                    0.0,  0.01, 0.0,  0.0,  0.0,  0.0,
                    0.0,  0.0,  999., 0.0,  0.0,  0.0,
                    0.0,  0.0,  0.0,  999., 0.0,  0.0,
                    0.0,  0.0,  0.0,  0.0,  999., 0.0,
                    0.0,  0.0,  0.0,  0.0,  0.0,  0.05,
                ],
            ),
            twist=TwistWithCovariance(
                twist=Twist.from_linear_angular(linear_x=self.vx, angular_z=self.wz),
                covariance=[
                    0.02, 0.0,  0.0,  0.0,  0.0,  0.0,
                    0.0,  0.02, 0.0,  0.0,  0.0,  0.0,
                    0.0,  0.0,  999., 0.0,  0.0,  0.0,
                    0.0,  0.0,  0.0,  999., 0.0,  0.0,
                    0.0,  0.0,  0.0,  0.0,  999., 0.0,
                    0.0,  0.0,  0.0,  0.0,  0.0,  0.05,
                ],
            ),
        )
        return odom
