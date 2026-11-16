"""Generic educational robotics device abstraction layer for KnexFlow.

Provides high-level, familiar robotics programming concepts (Drivetrain, Motor,
Brain, Bumper, DistanceSensor, TouchLED, and unit conversions) that teach students
standard competition robotics conventions without proprietary trademark entanglements.

Example usage:
    from knexflow_library.devices import *

    brain = Brain("Patrol Bot")
    drivetrain = Drivetrain(
        left_motor=Motor(Ports.A),
        right_motor=Motor(Ports.B),
        wheel_diameter=54.0,  # mm
        track_width=135.0     # mm
    )
    arm = Motor(Ports.C)
    bumper = Bumper(Ports.PORT_1)
    distance = Distance(Ports.PORT_2)

    @when_started
    def autonomous():
        drivetrain.set_drive_velocity(50, PERCENT)
        drivetrain.set_turn_velocity(35, PERCENT)
        drivetrain.drive_for(FORWARD, 200, MM)
        drivetrain.turn_for(RIGHT, 90, DEGREES)
        arm.spin_for(FORWARD, 90, DEGREES)

    @bumper.pressed
    def on_bump():
        drivetrain.stop()
        brain.play_sound(SoundType.ALARM)

    @distance.found_object(180, MM)
    def on_obstacle():
        drivetrain.drive_for(REVERSE, 100, MM)
        drivetrain.turn_for(LEFT, 90, DEGREES)
"""

from __future__ import annotations

import sys
from typing import Any, Callable, Optional, Union

from .box import KnexBox
from .packages import CompiledProgram
from .transport import UploadResult


# ==============================================================================
# Canonical Robotics Direction, Unit, and Port Constants
# ==============================================================================

# Directions
FORWARD = "forward"
REVERSE = "reverse"
LEFT = "left"
RIGHT = "right"

# Distance Units
MM = "mm"
INCHES = "inches"
CM = "cm"

# Angular Units
DEGREES = "degrees"
TURNS = "turns"
ROTATIONS = "rotations"

# Time Units
SECONDS = "seconds"
MSEC = "msec"
MS = "msec"

# Velocity / Percentage Units
PERCENT = "%"


class Color:
    """Standard LED / status colors."""
    RED = "red"
    GREEN = "green"
    YELLOW = "yellow"
    OFF = "off"
    NOTSET = "notset"


class Ports:
    """Standard motor and sensor port identifiers."""
    # Motors
    A = "A"
    B = "B"
    C = "C"
    D = "D"
    PORT_A = "A"
    PORT_B = "B"
    PORT_C = "C"
    PORT_D = "D"

    # Sensors
    PORT_1 = 1
    PORT_2 = 2
    PORT_3 = 3
    PORT_4 = 4
    PORT_5 = 5
    PORT_6 = 6
    PORT_7 = 7
    PORT1 = 1
    PORT2 = 2
    PORT3 = 3
    PORT4 = 4
    PORT5 = 5
    PORT6 = 6
    PORT7 = 7
    MIC = 7
    MICROPHONE = 7


class SoundType:
    """Standard audio sound effects and tones."""
    BEEP = "beep"
    ALARM = "siren"
    SIREN = "siren"
    FANFARE = "fanfare"
    CHARGE = "charge"
    MARIO = "mario"
    TETRIS = "tetris"
    ROAR = "lion_roar"
    LION_ROAR = "lion_roar"
    LION_FANFARE = "lion_fanfare"


# ==============================================================================
# Active Global Brain & Device Registry
# ==============================================================================

_ACTIVE_BRAIN: Optional[Brain] = None


def get_active_brain() -> Brain:
    """Retrieve or automatically instantiate the active default Brain."""
    global _ACTIVE_BRAIN
    if _ACTIVE_BRAIN is None:
        _ACTIVE_BRAIN = Brain("Educational Robot")
    return _ACTIVE_BRAIN


def set_active_brain(brain: Brain) -> None:
    """Set the active default Brain."""
    global _ACTIVE_BRAIN
    _ACTIVE_BRAIN = brain


def reset_active_brain() -> None:
    """Reset the active default Brain."""
    global _ACTIVE_BRAIN
    _ACTIVE_BRAIN = None


# ==============================================================================
# Screen, Timer & Brain Hardware Abstractions
# ==============================================================================

class Screen:
    """LCD display interface for the robot controller."""

    def __init__(self, brain: Brain):
        self._brain = brain

    def print(self, text: str, line: int = 1) -> Screen:
        """Print text to LCD line (1, 2, 3, or 4; 0-indexed internally)."""
        # Accept 1-4 (standard educational line numbering) or 0-3
        actual_line = line - 1 if line in (1, 2, 3, 4) else max(0, min(3, line))
        self._brain.box.display_text(actual_line, str(text))
        return self

    def print_line(self, line: int, text: str) -> Screen:
        """Print text to the specified LCD line."""
        return self.print(text, line=line)

    def clear_screen(self) -> Screen:
        """Clear the controller LCD display."""
        self._brain.box.display_clear()
        return self

    def show_mascot(self, animated: bool = False, frame_duration: float = 0.1) -> Screen:
        """Display the official K'NEX Flow Lion feline mascot on the LCD screen."""
        self._brain.box.show_mascot(animated=animated, frame_duration=frame_duration)
        return self

    def roar(self) -> Screen:
        """Display the roaring lion mascot frame with open jaws and canine fangs."""
        self._brain.box.roar()
        return self

    clear = clear_screen


class BrainTimer:
    """Hardware timer interface."""

    def __init__(self, brain: Brain):
        self._brain = brain

    def reset(self) -> BrainTimer:
        """Reset the hardware timer."""
        self._brain.box.reset_timer()
        return self


class Brain:
    """Central microcontroller brain interface."""

    def __init__(self, name: str = "Robotics Controller", box: Optional[KnexBox] = None):
        self._name = name
        self._box = box or KnexBox(name)
        self.screen = Screen(self)
        self.timer = BrainTimer(self)
        self.keypad = Keypad(self)
        self.microphone = Microphone(Ports.PORT_7, self)
        set_active_brain(self)

    @property
    def box(self) -> KnexBox:
        """Underlying KnexBox instance."""
        return self._box

    @property
    def name(self) -> str:
        return self._name

    def play_sound(self, sound: str = SoundType.BEEP, duration: float = 0.2) -> Brain:
        """Play a tone, sound effect preset, or melody."""
        sound_lower = str(sound).strip().lower()
        if sound_lower == "beep":
            self._box.beep(880.0, duration)
        elif sound_lower in ("siren", "alarm", "fanfare", "charge", "mario", "tetris", "star_wars", "pacman", "lion_roar", "lion_fanfare"):
            self._box.play_rtttl(sound_lower)
        else:
            self._box.beep(440.0, duration)
        return self

    def show_mascot(self, animated: bool = False, frame_duration: float = 0.1) -> Brain:
        """Display the official K'NEX Flow Lion feline mascot on the LCD screen."""
        self.screen.show_mascot(animated=animated, frame_duration=frame_duration)
        return self

    def roar(self, play_sound: bool = True) -> Brain:
        """Display the roaring lion mascot frame and play the mighty lion fanfare."""
        self.screen.roar()
        if play_sound:
            self.play_sound(SoundType.ROAR)
        return self

    def compile(self) -> CompiledProgram:
        """Compile the robot program down to native PIC microcontroller bytecode."""
        return self._box.compile()

    def upload(self, slot: int = 0, name: Optional[str] = None) -> UploadResult:
        """Upload compiled program directly to the controller's flash slot."""
        return self._box.upload(slot=slot, name=name or self._name)

    def disassemble(self) -> str:
        """Disassemble program into readable assembly instructions with opcodes."""
        return self._box.disassemble()


# ==============================================================================
# Motor & Actuator Abstractions
# ==============================================================================

class Motor:
    """Individual motor actuator with speed presets and angular degree conversion."""

    def __init__(
        self,
        port: str,
        direction: str = FORWARD,
        velocity: int = 50,
        brain: Optional[Brain] = None,
    ):
        self.port = port.strip().upper()
        if self.port not in ("A", "B", "C", "D"):
            raise ValueError(f"Motor port must be A, B, C, or D, got '{port}'.")
        self._direction = direction
        self._velocity = velocity
        self._brain = brain

    @property
    def box(self) -> KnexBox:
        return (self._brain or get_active_brain()).box

    def set_velocity(self, velocity: int, unit: str = PERCENT) -> Motor:
        """Set default motor velocity percentage (1-100%)."""
        self._velocity = max(1, min(100, int(velocity)))
        return self

    def spin(self, direction: Optional[str] = None, velocity: Optional[int] = None) -> Motor:
        """Spin motor continuously in direction at specified or default velocity."""
        d = direction or self._direction
        v = velocity if velocity is not None else self._velocity
        self.box.motor(self.port, speed=v, direction=d)
        return self

    def spin_for(
        self,
        direction: str,
        amount: float,
        unit: str = TURNS,
        velocity: Optional[int] = None,
    ) -> Motor:
        """Spin motor for an exact amount in degrees, turns, or rotations."""
        d = direction or self._direction
        v = velocity if velocity is not None else self._velocity

        u_lower = str(unit).strip().lower()
        if u_lower in (DEGREES, "degrees", "deg"):
            rotations = float(amount) / 360.0
        elif u_lower in (TURNS, ROTATIONS, "turns", "rotations", "rot"):
            rotations = float(amount)
        else:
            raise ValueError(f"Unknown angle unit '{unit}'. Use DEGREES or TURNS.")

        self.box.motor(self.port, speed=v, direction=d, rotations=rotations)
        return self

    def stop(self) -> Motor:
        """Halt motor motion."""
        self.box.stop(self.port)
        return self


# ==============================================================================
# Drivetrain Locomotion Abstraction
# ==============================================================================

class Drivetrain:
    """Differential drive locomotion system with metric/imperial units and velocity presets."""

    def __init__(
        self,
        left_motor: Union[Motor, str] = Ports.A,
        right_motor: Union[Motor, str] = Ports.B,
        wheel_diameter: float = 54.0,  # mm
        track_width: float = 135.0,    # mm
        brain: Optional[Brain] = None,
    ):
        self.left_port = left_motor.port if isinstance(left_motor, Motor) else str(left_motor).strip().upper()
        self.right_port = right_motor.port if isinstance(right_motor, Motor) else str(right_motor).strip().upper()
        self.wheel_diameter_mm = float(wheel_diameter)
        self.track_width_mm = float(track_width)
        self.drive_velocity = 50
        self.turn_velocity = 35
        self._brain = brain

    @property
    def box(self) -> KnexBox:
        return (self._brain or get_active_brain()).box

    def set_drive_velocity(self, velocity: int, unit: str = PERCENT) -> Drivetrain:
        """Set baseline driving velocity percentage (1-100%)."""
        self.drive_velocity = max(1, min(100, int(velocity)))
        return self

    def set_turn_velocity(self, velocity: int, unit: str = PERCENT) -> Drivetrain:
        """Set baseline turning velocity percentage (1-100%)."""
        self.turn_velocity = max(1, min(100, int(velocity)))
        return self

    def drive_for(
        self,
        direction: str,
        distance: float,
        unit: str = MM,
        velocity: Optional[int] = None,
    ) -> Drivetrain:
        """Drive forward or in reverse for an exact distance in MM, INCHES, or CM."""
        spd = velocity if velocity is not None else self.drive_velocity
        u_lower = str(unit).strip().lower()
        if u_lower in (MM, "mm"):
            dist_cm = float(distance) / 10.0
        elif u_lower in (INCHES, "inches", "in"):
            dist_cm = float(distance) * 2.54
        elif u_lower in (CM, "cm"):
            dist_cm = float(distance)
        else:
            raise ValueError(f"Unknown distance unit '{unit}'. Use MM, INCHES, or CM.")

        self.box.drive_distance(
            dist_cm,
            speed=spd,
            direction=direction,
            left_motor=self.left_port,
            right_motor=self.right_port,
            wheel_diameter_mm=self.wheel_diameter_mm,
        )
        return self

    def drive(self, direction: str = FORWARD, velocity: Optional[int] = None) -> Drivetrain:
        """Drive continuously in direction at specified or baseline drive velocity."""
        spd = velocity if velocity is not None else self.drive_velocity
        dir_norm = "forward" if direction.lower() in ("forward", "fwd") else "reverse"
        self.box.motor_pair(
            self.left_port,
            self.right_port,
            speed1=spd,
            speed2=spd,
            direction1=dir_norm,
            direction2=dir_norm,
        )
        return self

    def turn_for(
        self,
        direction: str,
        angle: float,
        unit: str = DEGREES,
        velocity: Optional[int] = None,
    ) -> Drivetrain:
        """Spin turn in-place for an exact angle in DEGREES or TURNS."""
        spd = velocity if velocity is not None else self.turn_velocity
        u_lower = str(unit).strip().lower()
        if u_lower in (TURNS, "turns", "rotations"):
            deg = float(angle) * 360.0
        elif u_lower in (DEGREES, "degrees", "deg"):
            deg = float(angle)
        else:
            raise ValueError(f"Unknown angle unit '{unit}'. Use DEGREES or TURNS.")

        self.box.turn_degrees(
            deg,
            speed=spd,
            direction=direction,
            left_motor=self.left_port,
            right_motor=self.right_port,
            track_width_mm=self.track_width_mm,
            wheel_diameter_mm=self.wheel_diameter_mm,
        )
        return self

    def turn(self, direction: str = RIGHT, velocity: Optional[int] = None) -> Drivetrain:
        """Spin turn in-place continuously (left or right) until stopped."""
        spd = velocity if velocity is not None else self.turn_velocity
        is_right = direction.lower() in ("right", "cw")
        left_dir = "forward" if is_right else "reverse"
        right_dir = "reverse" if is_right else "forward"
        self.box.motor_pair(
            self.left_port,
            self.right_port,
            speed1=spd,
            speed2=spd,
            direction1=left_dir,
            direction2=right_dir,
        )
        return self

    def stop(self) -> Drivetrain:
        """Stop all drivetrain motion."""
        self.box.stop(self.left_port)
        self.box.stop(self.right_port)
        return self


# ==============================================================================
# Sensor Abstractions & Event Handlers
# ==============================================================================

class Bumper:
    """Push-button contact bumper sensor."""

    def __init__(self, port: int = Ports.PORT_1, brain: Optional[Brain] = None):
        self.port = int(port)
        self._brain = brain

    @property
    def box(self) -> KnexBox:
        return (self._brain or get_active_brain()).box

    def pressed(self, fn: Optional[Callable[[], Any]] = None):
        """Event trigger when bumper is pressed (decorator or with context)."""
        ctx = self.box.when_button_pressed(port=self.port)
        if fn is not None:
            return ctx(fn)
        return ctx

    def released(self, fn: Optional[Callable[[], Any]] = None):
        """Event trigger when bumper is released (decorator or with context)."""
        ctx = self.box.when_button_released(port=self.port)
        if fn is not None:
            return ctx(fn)
        return ctx


class Distance:
    """Ultrasonic distance / proximity sensor."""

    def __init__(self, port: int = Ports.PORT_2, brain: Optional[Brain] = None):
        self.port = int(port)
        self._brain = brain

    @property
    def box(self) -> KnexBox:
        return (self._brain or get_active_brain()).box

    def found_object(
        self,
        threshold: float = 180.0,
        unit: str = MM,
        fn: Optional[Callable[[], Any]] = None,
    ):
        """Event trigger when an object enters proximity within threshold."""
        u_lower = str(unit).strip().lower()
        if u_lower in (INCHES, "inches", "in"):
            thresh_mm = float(threshold) * 25.4
        elif u_lower in (CM, "cm"):
            thresh_mm = float(threshold) * 10.0
        else:
            thresh_mm = float(threshold)

        ctx = self.box.when_distance_less_than(port=self.port, threshold_mm=thresh_mm)
        if fn is not None:
            return ctx(fn)
        return ctx

    def lost_object(
        self,
        threshold: float = 250.0,
        unit: str = MM,
        fn: Optional[Callable[[], Any]] = None,
    ):
        """Event trigger when an object leaves proximity beyond threshold."""
        u_lower = str(unit).strip().lower()
        if u_lower in (INCHES, "inches", "in"):
            thresh_mm = float(threshold) * 25.4
        elif u_lower in (CM, "cm"):
            thresh_mm = float(threshold) * 10.0
        else:
            thresh_mm = float(threshold)

        ctx = self.box.when_distance_greater_than(port=self.port, threshold_mm=thresh_mm)
        if fn is not None:
            return ctx(fn)
        return ctx


# Alias for curriculum naming
DistanceSensor = Distance


class Keypad:
    """Physical membrane keypad on top of the Control Box (Start, Stop, Up, Down)."""

    def __init__(self, brain: Optional[Brain] = None):
        self._brain = brain

    @property
    def box(self) -> KnexBox:
        return (self._brain or get_active_brain()).box


class Microphone:
    """Onboard electret microphone / sound level sensor (Port 7)."""

    def __init__(self, port: int = Ports.PORT_7, brain: Optional[Brain] = None):
        self.port = int(port)
        self._brain = brain

    @property
    def box(self) -> KnexBox:
        return (self._brain or get_active_brain()).box

    def sound_level(self) -> str:
        """Return sound percentage expression string ('mic()')."""
        return "mic()"

    def wait_for_pulse(
        self,
        threshold: float = 70.0,
        poll_interval: float = 0.05,
    ) -> Microphone:
        """Wait until sound level exceeds threshold percentage."""
        self.box.wait_for_sound_pulse(threshold=threshold, poll_interval=poll_interval)
        return self

    def wait_for_cadence(
        self,
        threshold: float = 70.0,
        window_sec: float = 0.7,
        debounce_sec: float = 0.08,
        result_var: str = "pulses",
        poll_interval: float = 0.005,
    ) -> Microphone:
        """Wait for acoustic pulse cadence (1 clap vs 2 claps) and store count in result_var."""
        self.box.wait_for_cadence(
            threshold=threshold,
            window_sec=window_sec,
            debounce_sec=debounce_sec,
            result_var=result_var,
            poll_interval=poll_interval,
        )
        return self

    def when_sound_greater_than(
        self,
        threshold: float = 70.0,
        fn: Optional[Callable[[], Any]] = None,
    ):
        """Event trigger when sound level exceeds threshold (decorator or context)."""
        ctx = self.box.when_sound_greater_than(threshold=threshold)
        if fn is not None:
            return ctx(fn)
        return ctx

    when_loud = when_sound_greater_than
    on_sound = when_sound_greater_than


SoundSensor = Microphone


class TouchLED:
    """TriLED visual status indicator."""

    def __init__(self, channel: int = 0, brain: Optional[Brain] = None):
        # Channel 0 or 1
        self.channel = int(channel)
        self._brain = brain

    @property
    def box(self) -> KnexBox:
        return (self._brain or get_active_brain()).box

    def set_color(self, color: str) -> TouchLED:
        """Set LED indicator color ('red', 'green', 'yellow', 'off')."""
        self.box.output(self.channel, str(color).strip().lower())
        return self

    def off(self) -> TouchLED:
        """Turn off the LED indicator."""
        return self.set_color(Color.OFF)


class OpticalSensor:
    """Optical light & color sensor on K'NEX sensor ports 1-6."""

    def __init__(self, port: int = Ports.PORT_1, brain: Optional[Brain] = None):
        if isinstance(port, Brain):
            # Support both OpticalSensor(port, brain) and OpticalSensor(brain, port)
            self._brain = port
            self.port = int(brain) if brain is not None else Ports.PORT_1
        else:
            self.port = int(port)
            self._brain = brain

    @property
    def box(self) -> KnexBox:
        return (self._brain or get_active_brain()).box

    def brightness(self) -> str:
        """Return light intensity expression string for this sensor port."""
        return self.box.light_sensor(port=self.port)

    def set_led(self, enabled: bool = True) -> OpticalSensor:
        """Enable or disable the sensor's illumination LED."""
        self.box.sensor_led(port=self.port, enabled=enabled)
        return self

    def set_gain(self, gain: int = 1) -> OpticalSensor:
        """Configure optical sensor gain."""
        self.box.sensor_gain(port=self.port, gain=gain)
        return self


# ==============================================================================
# Global Event Decorators & Convenience Functions
# ==============================================================================

def when_started(fn: Optional[Callable[[], Any]] = None):
    """Event decorator/context executed on robot boot."""
    ctx = get_active_brain().box.when_started()
    if fn is not None:
        return ctx(fn)
    return ctx


def every(seconds: float = 1.0, fn: Optional[Callable[[], Any]] = None):
    """Periodic recurring timer event decorator/context."""
    ctx = get_active_brain().box.every(seconds=float(seconds))
    if fn is not None:
        return ctx(fn)
    return ctx


def wait(duration: float, unit: str = SECONDS) -> None:
    """Pause execution for specified duration in SECONDS or MSEC."""
    u_lower = str(unit).strip().lower()
    if u_lower in (MSEC, MS, "msec", "ms"):
        sec = float(duration) / 1000.0
    else:
        sec = float(duration)
    get_active_brain().box.wait(sec)
