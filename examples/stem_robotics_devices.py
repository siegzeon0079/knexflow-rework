#!/usr/bin/env python3
"""STEM Robotics Device Abstraction Example.

Demonstrates educational competition robotics programming on K'NEX using
the isolated generic device abstraction layer (`from knexflow_library.devices import *`).

This provides students with standard robotics device concepts (Brain, Drivetrain,
Motor, Bumper, DistanceSensor, TouchLED, and units) that prepare them for VEXcode
and FIRST competition platforms while keeping the core K'NEX library clean.

Features demonstrated:
- High-level Drivetrain with velocity presets and metric units (MM, DEGREES).
- Auxiliary mechanism Motor with angular degree positioning.
- Event-driven reactive programming (@when_started, @bumper.pressed, @distance.found_object).
- TriLED visual feedback and controller LCD telemetry.
- Direct compilation to native K'NEX PIC microcontroller bytecode and disassembly.
"""

from __future__ import annotations

import sys
from knexflow_library.devices import (
    FORWARD,
    REVERSE,
    LEFT,
    RIGHT,
    MM,
    INCHES,
    DEGREES,
    TURNS,
    PERCENT,
    Color,
    Ports,
    SoundType,
    Brain,
    Drivetrain,
    Motor,
    Bumper,
    DistanceSensor,
    TouchLED,
    when_started,
    every,
    wait,
)


def setup_robot() -> Brain:
    # 1. Device Declarations (Standard Robotics Device Model)
    brain = Brain("STEM Challenge Robot")
    drivetrain = Drivetrain(
        left_motor=Ports.PORT_A,
        right_motor=Ports.PORT_B,
        wheel_diameter=54.0,  # mm
        track_width=135.0,    # mm
        brain=brain,
    )
    arm = Motor(Ports.PORT_C, brain=brain)
    bumper = Bumper(Ports.PORT_1, brain=brain)
    sonar = DistanceSensor(Ports.PORT_2, brain=brain)
    status_led = TouchLED(0, brain=brain)

    # 2. Startup Autonomous Routine
    @when_started
    def autonomous_routine():
        brain.screen.print("AUTONOMOUS MODE", line=1)
        brain.screen.print_line(2, "SPEED: 50% MM: 250")
        status_led.set_color(Color.GREEN)

        # Velocity configuration
        drivetrain.set_drive_velocity(50, PERCENT)
        drivetrain.set_turn_velocity(35, PERCENT)
        arm.set_velocity(40, PERCENT)

        # Navigate field in millimeters and degrees
        drivetrain.drive_for(FORWARD, 250, MM)
        drivetrain.turn_for(RIGHT, 90, DEGREES)

        # Lift scoring arm by 90 degrees
        arm.spin_for(FORWARD, 90, DEGREES)

        # Drive forward to goal
        drivetrain.drive_for(FORWARD, 150, MM)

        # Lower arm and celebrate
        arm.spin_for(REVERSE, 90, DEGREES)
        brain.play_sound(SoundType.BEEP)

        # Resume continuous cruise
        drivetrain.drive(FORWARD)

    # 3. Reactive Bump Switch Interrupt (Emergency Stop)
    @bumper.pressed
    def on_bumper_pressed():
        drivetrain.stop()
        status_led.set_color(Color.RED)
        brain.screen.print_line(1, "! CONTACT DETECTED !")
        brain.play_sound(SoundType.ALARM)

    @bumper.released
    def on_bumper_released():
        status_led.set_color(Color.GREEN)
        brain.screen.print_line(1, "RESUMING CRUISE")
        drivetrain.drive(FORWARD)

    # 4. Reactive Ultrasonic Proximity Interrupt (Obstacle Evasion)
    @sonar.found_object(threshold=180, unit=MM)
    def on_obstacle_detected():
        status_led.set_color(Color.YELLOW)
        brain.screen.print_line(2, "EVADING OBSTACLE")
        # Stop and back away 100 mm
        drivetrain.stop()
        drivetrain.drive_for(REVERSE, 100, MM)
        # Spin turn left 90 degrees
        drivetrain.turn_for(LEFT, 90, DEGREES)
        # Continue cruising
        drivetrain.drive(FORWARD)
        status_led.set_color(Color.GREEN)
        brain.screen.print_line(2, "PATH CLEAR")

    # 5. Periodic Heartbeat Beacon
    @every(2.0)
    def heartbeat():
        brain.box.wait(0.1)

    return brain


def main() -> None:
    print("=" * 70)
    print("STEM Educational Robotics (knexflow_library.devices)")
    print("=" * 70)

    brain = setup_robot()
    print("\n1. Compiling STEM device program down to native K'NEX PIC bytecode...")
    compiled = brain.compile()
    print(f"   Compiled bytecode size: {len(compiled.bytecode)} bytes")
    print(f"   Active background threads: {len(brain.box._threads)}")
    for t in brain.box._threads:
        print(f"     - Thread '{t.fields.get('NAME')}': {len(t.statements.get('DO', []))} blocks")

    print("\n2. Disassembling generated microcontroller instructions:")
    disasm = brain.disassemble()
    lines = disasm.splitlines()
    for line in lines[:32]:
        print(f"   {line}")
    if len(lines) > 32:
        print(f"   ... ({len(lines) - 32} more instructions)")

    print("\n[OK] Generic robotics device program successfully verified!")


if __name__ == "__main__":
    main()

