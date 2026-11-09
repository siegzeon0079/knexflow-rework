"""Standalone educational ROS 2 message dataclasses for KnexFlow.

Provides pure-Python dataclass definitions matching canonical ROS 2 message types
(geometry_msgs, nav_msgs, sensor_msgs, diagnostic_msgs, std_msgs) without requiring
rclpy or a ROS 2 Linux installation.
"""

from __future__ import annotations

import json
import time
from dataclasses import asdict, dataclass, field
from typing import Any


@dataclass
class Time:
    """ROS 2 builtin_interfaces/Time representation."""
    sec: int = 0
    nanosec: int = 0

    @classmethod
    def now(cls) -> Time:
        t = time.time()
        sec = int(t)
        nanosec = int((t - sec) * 1e9)
        return cls(sec=sec, nanosec=nanosec)

    def to_sec(self) -> float:
        return self.sec + self.nanosec * 1e-9


@dataclass
class Header:
    """ROS 2 std_msgs/Header representation."""
    stamp: Time = field(default_factory=Time.now)
    frame_id: str = "odom"


@dataclass
class Vector3:
    """ROS 2 geometry_msgs/Vector3 representation."""
    x: float = 0.0
    y: float = 0.0
    z: float = 0.0


@dataclass
class Point:
    """ROS 2 geometry_msgs/Point representation."""
    x: float = 0.0
    y: float = 0.0
    z: float = 0.0


@dataclass
class Quaternion:
    """ROS 2 geometry_msgs/Quaternion representation."""
    x: float = 0.0
    y: float = 0.0
    z: float = 0.0
    w: float = 1.0


@dataclass
class Twist:
    """ROS 2 geometry_msgs/Twist representation."""
    linear: Vector3 = field(default_factory=Vector3)
    angular: Vector3 = field(default_factory=Vector3)

    @classmethod
    def from_linear_angular(cls, linear_x: float = 0.0, angular_z: float = 0.0) -> Twist:
        return cls(linear=Vector3(x=float(linear_x)), angular=Vector3(z=float(angular_z)))


@dataclass
class Pose:
    """ROS 2 geometry_msgs/Pose representation."""
    position: Point = field(default_factory=Point)
    orientation: Quaternion = field(default_factory=Quaternion)


@dataclass
class PoseWithCovariance:
    """ROS 2 geometry_msgs/PoseWithCovariance representation (6x6 covariance)."""
    pose: Pose = field(default_factory=Pose)
    covariance: list[float] = field(default_factory=lambda: [0.0] * 36)


@dataclass
class TwistWithCovariance:
    """ROS 2 geometry_msgs/TwistWithCovariance representation (6x6 covariance)."""
    twist: Twist = field(default_factory=Twist)
    covariance: list[float] = field(default_factory=lambda: [0.0] * 36)


@dataclass
class Odometry:
    """ROS 2 nav_msgs/Odometry representation."""
    header: Header = field(default_factory=Header)
    child_frame_id: str = "base_footprint"
    pose: PoseWithCovariance = field(default_factory=PoseWithCovariance)
    twist: TwistWithCovariance = field(default_factory=TwistWithCovariance)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    def to_json(self) -> str:
        return json.dumps(self.to_dict())


@dataclass
class Range:
    """ROS 2 sensor_msgs/Range representation for ultrasonic or optical sensors."""
    ULTRASOUND: int = 0
    INFRARED: int = 1

    header: Header = field(default_factory=lambda: Header(frame_id="sonar_link"))
    radiation_type: int = 0  # ULTRASOUND
    field_of_view: float = 0.2618  # ~15 degrees in radians
    min_range: float = 0.05  # 50 mm
    max_range: float = 2.00  # 2000 mm
    range: float = 0.0       # Distance in meters

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    def to_json(self) -> str:
        return json.dumps(self.to_dict())


@dataclass
class BatteryState:
    """ROS 2 sensor_msgs/BatteryState representation."""
    POWER_SUPPLY_STATUS_UNKNOWN: int = 0
    POWER_SUPPLY_STATUS_CHARGING: int = 1
    POWER_SUPPLY_STATUS_DISCHARGING: int = 2
    POWER_SUPPLY_STATUS_NOT_CHARGING: int = 3
    POWER_SUPPLY_STATUS_FULL: int = 4

    header: Header = field(default_factory=lambda: Header(frame_id="base_link"))
    voltage: float = 0.0          # In Volts
    temperature: float = float("nan")
    current: float = float("nan")
    charge: float = float("nan")
    capacity: float = float("nan")
    design_capacity: float = float("nan")
    percentage: float = 0.0       # 0.0 to 1.0
    power_supply_status: int = 2  # DISCHARGING
    power_supply_health: int = 1  # GOOD
    power_supply_technology: int = 3  # NiMH / Li-Ion
    present: bool = True

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    def to_json(self) -> str:
        return json.dumps(self.to_dict())


@dataclass
class KeyValue:
    """ROS 2 diagnostic_msgs/KeyValue representation."""
    key: str = ""
    value: str = ""


@dataclass
class DiagnosticStatus:
    """ROS 2 diagnostic_msgs/DiagnosticStatus representation."""
    OK: int = 0
    WARN: int = 1
    ERROR: int = 2
    STALE: int = 3

    level: int = 0
    name: str = "knex_controller"
    message: str = "OK"
    hardware_id: str = "knex_control_box"
    values: list[KeyValue] = field(default_factory=list)


@dataclass
class DiagnosticArray:
    """ROS 2 diagnostic_msgs/DiagnosticArray representation."""
    header: Header = field(default_factory=lambda: Header(frame_id="base_link"))
    status: list[DiagnosticStatus] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)

    def to_json(self) -> str:
        return json.dumps(self.to_dict())
