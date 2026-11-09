"""ROS 2 & micro-ROS educational bridge for KnexFlow.

Provides pure-Python message dataclasses, differential drive kinematics, odometry tracking,
watchdog safety supervision, and optional native rclpy node integration for educational
robotics platforms (K'NEX Control Box, VEX-style drivetrains, simulated mobile robots).
"""

from __future__ import annotations

import importlib.util

from .bridge import BridgeConfig, KnexRosBridge
from .kinematics import (
    DEFAULT_MAX_ANGULAR_SPEED_RADPS,
    DEFAULT_MAX_LINEAR_SPEED_MPS,
    DEFAULT_TRACK_WIDTH_M,
    DEFAULT_WHEEL_DIAMETER_M,
    DifferentialDriveKinematics,
    OdometryTracker,
    quaternion_to_yaw,
    yaw_to_quaternion,
)
from .messages import (
    BatteryState,
    DiagnosticArray,
    DiagnosticStatus,
    Header,
    KeyValue,
    Odometry,
    Point,
    Pose,
    PoseWithCovariance,
    Quaternion,
    Range,
    Time,
    Twist,
    TwistWithCovariance,
    Vector3,
)
from .rviz import (
    export_foxglove_layout,
    export_rviz_config,
    generate_foxglove_layout,
    generate_rviz2_config,
)
from .watchdog import (
    DEFAULT_BROWNOUT_VOLTAGE_V,
    DEFAULT_MIN_OBSTACLE_DIST_M,
    DEFAULT_WATCHDOG_TIMEOUT_SEC,
    RosWatchdog,
)


def is_ros2_available() -> bool:
    """Return True if native rclpy (ROS 2 Python client library) is available on this system."""
    return importlib.util.find_spec("rclpy") is not None


__all__ = [
    # Messages
    "BatteryState",
    "DiagnosticArray",
    "DiagnosticStatus",
    "Header",
    "KeyValue",
    "Odometry",
    "Point",
    "Pose",
    "PoseWithCovariance",
    "Quaternion",
    "Range",
    "Time",
    "Twist",
    "TwistWithCovariance",
    "Vector3",
    # Kinematics & Odometry
    "DEFAULT_MAX_ANGULAR_SPEED_RADPS",
    "DEFAULT_MAX_LINEAR_SPEED_MPS",
    "DEFAULT_TRACK_WIDTH_M",
    "DEFAULT_WHEEL_DIAMETER_M",
    "DifferentialDriveKinematics",
    "OdometryTracker",
    "quaternion_to_yaw",
    "yaw_to_quaternion",
    # Watchdog
    "DEFAULT_BROWNOUT_VOLTAGE_V",
    "DEFAULT_MIN_OBSTACLE_DIST_M",
    "DEFAULT_WATCHDOG_TIMEOUT_SEC",
    "RosWatchdog",
    # Bridge
    "BridgeConfig",
    "KnexRosBridge",
    # Visualizations
    "export_foxglove_layout",
    "export_rviz_config",
    "generate_foxglove_layout",
    "generate_rviz2_config",
    # Availability
    "is_ros2_available",
]
