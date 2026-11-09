"""Autonomous waypoint navigation, 2D PID trajectory tracking, and closed-loop path following.

Bridges high-level coordinate destinations (x, y waypoints) with differential drive
kinematics, real-time ROS 2 odometry, and native K'NEX Flow bytecode compilers.
"""

from __future__ import annotations

import math
from typing import List, Optional, Tuple

from .autonomous import AutonomousNavigator, PatrolPose
from .navigator import NavigationStatus, PathNavigator, Waypoint
from .pid import (
    PIDController,
    PIDGains,
    angular_error,
    normalize_angle_deg,
    normalize_angle_rad,
)


def plan_waypoint_maneuvers(
    waypoints: List[Waypoint | Tuple[float, float]],
    start_pose: Tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> List[Tuple[str, float]]:
    """Convert an ordered sequence of 2D waypoints into discrete turn and drive maneuvers.
    
    Generates a list of ('turn', degrees) and ('drive', cm) tuples suitable for
    bytecode compilation into physical Control Box stored slots.
    
    Args:
        waypoints: List of Waypoint objects or (x_cm, y_cm) tuples.
        start_pose: Starting (x_cm, y_cm, theta_deg). Defaults to (0, 0, 0).
        
    Returns:
        List of ('turn', degrees) and ('drive', distance_cm) actions.
    """
    actions: List[Tuple[str, float]] = []
    curr_x, curr_y, curr_theta_deg = start_pose

    for pt in waypoints:
        if isinstance(pt, Waypoint):
            target_x = pt.x * 100.0  # convert m to cm
            target_y = pt.y * 100.0
        else:
            target_x, target_y = float(pt[0]), float(pt[1])

        dx = target_x - curr_x
        dy = target_y - curr_y
        dist_cm = math.hypot(dx, dy)

        if dist_cm < 0.5:
            continue

        desired_theta_deg = math.degrees(math.atan2(dy, dx))
        turn_deg = normalize_angle_deg(desired_theta_deg - curr_theta_deg)

        if abs(turn_deg) >= 1.0:
            actions.append(("turn", round(turn_deg, 1)))
            curr_theta_deg = (curr_theta_deg + turn_deg + 180.0) % 360.0 - 180.0

        actions.append(("drive", round(dist_cm, 1)))
        curr_x = target_x
        curr_y = target_y

    return actions


__all__ = [
    # Autonomous Patrol & Homing
    "AutonomousNavigator",
    "PatrolPose",
    # PID
    "PIDController",
    "PIDGains",
    "angular_error",
    "normalize_angle_deg",
    "normalize_angle_rad",
    # Navigator
    "NavigationStatus",
    "PathNavigator",
    "Waypoint",
    # Planning
    "plan_waypoint_maneuvers",
]
