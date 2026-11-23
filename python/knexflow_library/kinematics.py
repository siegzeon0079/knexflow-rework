"""Kinematics, differential drive motion planning, and closed-loop sensor navigation for KnexBox.

Supports calibrated wheel geometry (54.0 mm standard K'NEX wheel diameter, 135.0 mm track width),
differential spin turns, single-wheel pivot turns, curvature steering, ultrasonic wall following,
reactive obstacle avoidance, and closed-loop line following using the downward-facing K'NEX
Light/Colour sensor (`light`, `light2`, `lightdiff`, and `color` channels with white LED
surface illumination and sensitivity gain `S0`–`S3`).
"""

from __future__ import annotations

import math
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from .box import KnexBox


def drive_distance(
    box: KnexBox,
    cm: float,
    speed: int = 50,
    direction: str = "forward",
    left_motor: str = "A",
    right_motor: str = "B",
    wheel_diameter_mm: float = 54.0,
) -> KnexBox:
    """Drive forward or backward by an exact linear distance in centimeters.

    Calculates required wheel rotations based on wheel diameter:
        Rotations = cm / (pi * (wheel_diameter_mm / 10))
    """
    circ_cm = math.pi * (wheel_diameter_mm / 10.0)
    rotations = round(abs(cm) / circ_cm, 3)
    dir_clean = direction.strip().lower()
    return box.motor_pair(
        port1=left_motor.upper(),
        port2=right_motor.upper(),
        speed1=abs(speed),
        speed2=abs(speed),
        direction1=dir_clean,
        direction2=dir_clean,
        rotations=rotations,
    )


def turn_degrees(
    box: KnexBox,
    degrees: float,
    speed: int = 40,
    direction: str = "right",
    left_motor: str = "A",
    right_motor: str = "B",
    track_width_mm: float = 135.0,
    wheel_diameter_mm: float = 54.0,
) -> KnexBox:
    """Perform a differential in-place spin turn by an angle in degrees.

    Both wheels rotate in opposite directions:
        Rotations = (track_width_mm * abs(degrees)) / (wheel_diameter_mm * 360)
    """
    rotations = round((track_width_mm * abs(degrees)) / (wheel_diameter_mm * 360.0), 3)
    dir_clean = direction.strip().lower()
    if dir_clean in ("right", "cw", "clockwise"):
        dir_left = "forward"
        dir_right = "reverse"
    else:
        dir_left = "reverse"
        dir_right = "forward"
    return box.motor_pair(
        port1=left_motor.upper(),
        port2=right_motor.upper(),
        speed1=abs(speed),
        speed2=abs(speed),
        direction1=dir_left,
        direction2=dir_right,
        rotations=rotations,
    )


def pivot_turn(
    box: KnexBox,
    degrees: float,
    speed: int = 40,
    direction: str = "right",
    pivot_on: str = "right",
    left_motor: str = "A",
    right_motor: str = "B",
    track_width_mm: float = 135.0,
    wheel_diameter_mm: float = 54.0,
) -> KnexBox:
    """Perform a single-wheel pivot turn by pivoting on one locked wheel."""
    rotations = round((2.0 * track_width_mm * abs(degrees)) / (wheel_diameter_mm * 360.0), 3)
    p_clean = pivot_on.strip().lower()
    dir_clean = direction.strip().lower()
    active_dir = "forward" if dir_clean in ("right", "forward") else "reverse"
    if p_clean in ("right", "b"):
        return box.motor(left_motor.upper(), speed=speed, direction=active_dir, rotations=rotations)
    else:
        return box.motor(right_motor.upper(), speed=speed, direction=active_dir, rotations=rotations)


def steer(
    box: KnexBox,
    turn_ratio: float,
    speed: int = 50,
    rotations: float | None = None,
    left_motor: str = "A",
    right_motor: str = "B",
) -> KnexBox:
    """Drive with a curvature steering ratio from -100 (hard left) to +100 (hard right)."""
    ratio = max(-100.0, min(100.0, float(turn_ratio)))
    base_spd = abs(speed)
    if ratio == 0.0:
        spd_a = base_spd
        spd_b = base_spd
        dir_a = "forward"
        dir_b = "forward"
    elif ratio > 0.0:
        spd_a = base_spd
        factor = 1.0 - (ratio / 50.0)
        spd_b = int(round(base_spd * abs(factor)))
        dir_a = "forward"
        dir_b = "forward" if factor >= 0 else "reverse"
    else:
        factor = 1.0 - (abs(ratio) / 50.0)
        spd_a = int(round(base_spd * abs(factor)))
        spd_b = base_spd
        dir_a = "forward" if factor >= 0 else "reverse"
        dir_b = "forward"
    return box.motor_pair(
        port1=left_motor.upper(),
        port2=right_motor.upper(),
        speed1=max(1, spd_a),
        speed2=max(1, spd_b),
        direction1=dir_a,
        direction2=dir_b,
        rotations=rotations,
    )


def line_follower(
    box: KnexBox,
    left_sensor_port: int = 3,
    right_sensor_port: int = 4,
    threshold: int = 50,
    base_speed: int = 40,
    turn_speed: int = 20,
    max_iterations: int = 15,
    check_interval: float = 0.05,
    left_motor: str = "A",
    right_motor: str = "B",
    sensor_type: str = "light",
    *,
    left_channel: str | None = None,
    right_channel: str | None = None,
    enable_led: bool = False,
    gain: int | str | None = None,
) -> KnexBox:
    """Autonomous closed-loop line following state machine using the Light/Colour sensor.

    Supports both dual-port tracking (e.g., port 3 and port 4) and single-port dual-channel
    tracking using the physical K'NEX Light/Colour sensor's `light` and `light2` optical
    reflectance channels (when `left_sensor_port == right_sensor_port` or explicit channels
    are provided), with optional white LED illumination (`enable_led=True`) and gain calibration.
    """
    raw_st = sensor_type.strip().lower()
    if raw_st in ("distance", "dist"):
        st = "distance"
    elif raw_st in ("light2", "lightdiff"):
        st = raw_st
    else:
        st = "light"

    if enable_led:
        box.led(left_sensor_port, "on")
        if right_sensor_port != left_sensor_port:
            box.led(right_sensor_port, "on")

    if gain is not None:
        box.gain(left_sensor_port, gain)
        if right_sensor_port != left_sensor_port:
            box.gain(right_sensor_port, gain)

    if left_channel is None and right_channel is None:
        if st == "light" and left_sensor_port == right_sensor_port:
            l_ch = "light"
            r_ch = "light2"
        else:
            l_ch = st
            r_ch = st
    else:
        l_ch = (left_channel or st).strip().lower()
        r_ch = (right_channel or st).strip().lower()

    with box.while_loop("1 == 1", max_iterations=max_iterations):
        box.set_var("__l_opt", f"{l_ch}({left_sensor_port})")
        box.set_var("__r_opt", f"{r_ch}({right_sensor_port})")
        with box.if_condition(
            f"__l_opt >= {threshold} and __r_opt >= {threshold}"
        ):
            box.motor_pair(
                port1=left_motor.upper(),
                port2=right_motor.upper(),
                speed1=base_speed,
                speed2=base_speed,
                direction1="forward",
                direction2="forward",
            )
        with box.elif_condition(
            f"__l_opt < {threshold} and __r_opt >= {threshold}"
        ):
            box.motor_pair(
                port1=left_motor.upper(),
                port2=right_motor.upper(),
                speed1=base_speed,
                speed2=turn_speed,
                direction1="forward",
                direction2="forward",
            )
        with box.elif_condition(
            f"__r_opt < {threshold} and __l_opt >= {threshold}"
        ):
            box.motor_pair(
                port1=left_motor.upper(),
                port2=right_motor.upper(),
                speed1=turn_speed,
                speed2=base_speed,
                direction1="forward",
                direction2="forward",
            )
        with box.else_branch():
            slow_spd = max(10, turn_speed // 2)
            box.motor_pair(
                port1=left_motor.upper(),
                port2=right_motor.upper(),
                speed1=slow_spd,
                speed2=slow_spd,
                direction1="forward",
                direction2="forward",
            )
        box.wait(check_interval)
    return box


def tare_optical(
    box: KnexBox,
    port: int = 1,
    var_name: str = "baseline",
    channel: str = "light",
    enable_led: bool = True,
    settle_sec: float = 0.1,
) -> KnexBox:
    """Stabilize the optical sensor LED and capture an ambient reflectance baseline."""
    if not 1 <= port <= 6:
        raise ValueError("Sensor port must be from 1 to 6.")
    raw_ch = channel.strip().lower()
    if raw_ch in ("light", "light1", "optical"):
        ch = "light"
    elif raw_ch == "light2":
        ch = "light2"
    elif raw_ch in ("lightdiff", "light_diff"):
        ch = "lightdiff"
    else:
        raise ValueError("Optical tare channel must be light, light2, or lightdiff.")
    box.led(port, "on" if enable_led else "off")
    if settle_sec > 0:
        box.wait(settle_sec)
    box.set_var(var_name.strip().lower() or "baseline", f"{ch}({port})")
    return box


def differential_line_follower(
    box: KnexBox,
    port: int = 1,
    margin: int = 15,
    base_speed: int = 40,
    turn_speed: int = 15,
    max_iterations: int = 20,
    check_interval: float = 0.05,
    left_motor: str = "A",
    right_motor: str = "B",
    enable_led: bool = True,
) -> KnexBox:
    """Ambient-immune differential line follower using startup lightdiff() tare."""
    tare_optical(
        box,
        port=port,
        var_name="__diff_base",
        channel="lightdiff",
        enable_led=enable_led,
        settle_sec=0.1,
    )
    with box.while_loop("1 == 1", max_iterations=max_iterations):
        box.set_var("__opt_tmp", f"lightdiff({port})")
        with box.if_condition(
            f"__opt_tmp > __diff_base + {int(margin)} or __opt_tmp < __diff_base - {int(margin)}"
        ):
            box.set_var("__opt_tmp", f"light({port}) - light2({port})")
            with box.if_condition("__opt_tmp < 0"):
                box.motor_pair(
                    port1=left_motor.upper(),
                    port2=right_motor.upper(),
                    speed1=turn_speed,
                    speed2=base_speed,
                    direction1="forward",
                    direction2="forward",
                )
            with box.else_branch():
                box.motor_pair(
                    port1=left_motor.upper(),
                    port2=right_motor.upper(),
                    speed1=base_speed,
                    speed2=turn_speed,
                    direction1="forward",
                    direction2="forward",
                )
        with box.else_branch():
            box.motor_pair(
                port1=left_motor.upper(),
                port2=right_motor.upper(),
                speed1=base_speed,
                speed2=base_speed,
                direction1="forward",
                direction2="forward",
            )
        box.wait(check_interval)
    return box


def wall_follower(
    box: KnexBox,
    distance_port: int = 2,
    target_distance_mm: float = 200.0,
    tolerance_mm: float = 40.0,
    base_speed: int = 40,
    left_motor: str = "A",
    right_motor: str = "B",
    max_iterations: int = 15,
    check_interval: float = 0.05,
) -> KnexBox:
    """Autonomous ultrasonic wall-following state machine."""
    low_bound = target_distance_mm - tolerance_mm
    high_bound = target_distance_mm + tolerance_mm
    with box.while_loop("1 == 1", max_iterations=max_iterations):
        with box.if_condition(f"distance({distance_port}) < {low_bound}"):
            box.motor_pair(
                port1=left_motor.upper(),
                port2=right_motor.upper(),
                speed1=base_speed // 2,
                speed2=base_speed,
                direction1="forward",
                direction2="forward",
            )
        with box.elif_condition(f"distance({distance_port}) > {high_bound}"):
            box.motor_pair(
                port1=left_motor.upper(),
                port2=right_motor.upper(),
                speed1=base_speed,
                speed2=base_speed // 2,
                direction1="forward",
                direction2="forward",
            )
        with box.else_branch():
            box.motor_pair(
                port1=left_motor.upper(),
                port2=right_motor.upper(),
                speed1=base_speed,
                speed2=base_speed,
                direction1="forward",
                direction2="forward",
            )
        box.wait(check_interval)
    return box


def obstacle_avoidance(
    box: KnexBox,
    distance_port: int = 2,
    stop_distance_mm: float = 180.0,
    speed: int = 50,
    backup_cm: float = 12.0,
    turn_degrees: float = 90.0,
    max_iterations: int = 20,
    left_motor: str = "A",
    right_motor: str = "B",
) -> KnexBox:
    """Autonomous reactive obstacle avoidance navigation state machine."""
    with box.while_loop("1 == 1", max_iterations=max_iterations):
        with box.if_condition(f"distance({distance_port}) < {stop_distance_mm}"):
            box.stop("all")
            box.wait(0.2)
            box.drive_distance(
                backup_cm, speed=35, direction="reverse", left_motor=left_motor, right_motor=right_motor
            )
            box.wait(0.1)
            box.turn_degrees(
                turn_degrees, speed=40, direction="right", left_motor=left_motor, right_motor=right_motor
            )
            box.wait(0.1)
        with box.else_branch():
            box.drive_distance(
                15.0, speed=speed, direction="forward", left_motor=left_motor, right_motor=right_motor
            )
    return box

