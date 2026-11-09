"""2D PID controller and angular error normalization for autonomous mobile robots.

Handles continuous planar heading error wrapping in [-pi, pi] to ensure differential
drive robots always rotate along the shortest arc without windup or redundant full spins.
"""

from __future__ import annotations

import math
from dataclasses import dataclass


def normalize_angle_rad(angle_rad: float) -> float:
    """Normalize any angle to the interval [-pi, pi) radians."""
    return (angle_rad + math.pi) % (2.0 * math.pi) - math.pi


def normalize_angle_deg(angle_deg: float) -> float:
    """Normalize any angle to the interval [-180, 180) degrees."""
    return (angle_deg + 180.0) % 360.0 - 180.0


def angular_error(target_rad: float, current_rad: float) -> float:
    """Compute shortest signed angular difference from current to target in [-pi, pi].
    
    Positive result indicates counter-clockwise turn needed;
    Negative result indicates clockwise turn needed.
    """
    return normalize_angle_rad(target_rad - current_rad)


@dataclass
class PIDGains:
    """Proportional, Integral, Derivative gain coefficients."""
    kp: float = 1.0
    ki: float = 0.0
    kd: float = 0.0
    integral_limit: float = 1.0
    output_limit: float = 1.0


class PIDController:
    """Discrete-time PID controller with anti-windup clamping and derivative filtering."""

    def __init__(
        self,
        kp: float = 1.0,
        ki: float = 0.0,
        kd: float = 0.0,
        setpoint: float = 0.0,
        integral_limit: float = 1.0,
        output_limit: float = 1.0,
        is_angular: bool = False,
    ) -> None:
        self.kp = float(kp)
        self.ki = float(ki)
        self.kd = float(kd)
        self.setpoint = float(setpoint)
        self.integral_limit = float(integral_limit)
        self.output_limit = float(output_limit)
        self.is_angular = bool(is_angular)

        self._integral: float = 0.0
        self._last_error: float = 0.0
        self._has_prior_error: bool = False

    def reset(self) -> None:
        """Reset internal accumulator and derivative history."""
        self._integral = 0.0
        self._last_error = 0.0
        self._has_prior_error = False

    def step(self, measurement: float, dt: float, setpoint: float | None = None) -> float:
        """Calculate the control output given a new measurement and timestep dt."""
        if setpoint is not None:
            self.setpoint = float(setpoint)

        # 1. Error calculation
        if self.is_angular:
            error = angular_error(self.setpoint, measurement)
        else:
            error = self.setpoint - measurement

        dt = max(1e-4, float(dt))

        # 2. Integral term with anti-windup clamping
        self._integral += error * dt
        if self.integral_limit > 0.0:
            self._integral = max(-self.integral_limit, min(self.integral_limit, self._integral))

        # 3. Derivative term (derivative on measurement/error)
        if self._has_prior_error:
            derivative = (error - self._last_error) / dt
        else:
            derivative = 0.0
            self._has_prior_error = True

        self._last_error = error

        # 4. Sum terms
        output = (self.kp * error) + (self.ki * self._integral) + (self.kd * derivative)

        # 5. Output saturation limit
        if self.output_limit > 0.0:
            output = max(-self.output_limit, min(self.output_limit, output))

        return output
