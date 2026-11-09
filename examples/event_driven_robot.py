#!/usr/bin/env python3
"""Event-Driven Robot Example (VEXcode / VEX IQ Transition Paradigm).

Demonstrates high-level event-driven robotics programming on the K'NEX Control Box,
using familiar event handlers (`when started`, `when button pressed`, `when distance <`,
`every X seconds`) that prepare students for VEXcode and FIRST robotics paradigms:

- when_started: Autonomous forward patrol and LCD status.
- when_button_pressed(port=1): Reactive emergency stop / pause.
- when_button_released(port=1): Resumes robot motion and clears warning.
- when_distance_less_than(port=2, threshold_mm=180): Dynamic reactive obstacle evasion.
- every(seconds=1.5): Periodic heartbeat beacon on TriLED Output 0.

Under the hood, KnexFlow maps each event handler into native K'NEX controller
threads using the hardware's 16-thread round-robin scheduler (Opcode 0x01 THREAD_START),
hardware edge detection loops, debouncing, and condition branching.
"""

from __future__ import annotations

import sys
import knexflow_library as library


def build_event_robot() -> library.KnexBox:
    box = library.KnexBox("VEX Event Patrol Robot")

    # 1. Startup Event: Runs on robot boot
    with box.when_started():
        box.display_text(1, "VEX PATROL READY")
        box.display_text(2, "EVENT SYSTEM ON")
        box.motor("A", speed=40, direction="forward")
        box.motor("B", speed=40, direction="forward")

    # 2. Button Press Event: Emergency Brake
    with box.when_button_pressed(port=1):
        box.stop_motor("all")
        box.display_text(1, "! EMERGENCY STOP !")
        box.beep(880.0, 0.2)

    # 3. Button Release Event: Resume Cruise
    with box.when_button_released(port=1):
        box.display_text(1, "PATROL RESUMED")
        box.motor("A", speed=40, direction="forward")
        box.motor("B", speed=40, direction="forward")

    # 4. Sensor Interrupt Event: Reactive Obstacle Evasion
    with box.when_distance_less_than(port=2, threshold_mm=180):
        box.display_text(2, "AVOIDING OBSTACLE")
        # Reverse away from obstacle
        box.motor("A", speed=35, direction="reverse", rotations=1.0)
        box.motor("B", speed=35, direction="reverse", rotations=1.0)
        # Spin turn right
        box.motor("A", speed=35, direction="forward", rotations=0.7)
        box.motor("B", speed=35, direction="reverse", rotations=0.7)
        # Resume forward
        box.motor("A", speed=40, direction="forward")
        box.motor("B", speed=40, direction="forward")
        box.display_text(2, "PATH CLEAR")

    # 5. Periodic Timer Event: Status Heartbeat Beacon
    with box.every(1.5):
        box.output(0, "green")
        box.wait(0.15)
        box.output(0, "off")

    return box


def main() -> None:
    print("=" * 70)
    print("K'NEXflow Event-Driven Robot (VEXcode Transition Architecture)")
    print("=" * 70)

    box = build_event_robot()
    print("\n1. Compiling event-driven robot program to native K'NEX bytecode...")
    compiled = box.compile()

    print(f"   Compiled bytecode size: {len(compiled.bytecode)} bytes")
    print(f"   Registered background threads: {len(box._threads)}")
    for t in box._threads:
        print(f"     - Thread '{t.fields.get('NAME')}': {len(t.statements.get('DO', []))} blocks")

    print("\n2. Disassembling generated thread entry points and opcodes:")
    disasm = box.disassemble()
    lines = disasm.splitlines()
    for line in lines[:30]:
        print(f"   {line}")
    if len(lines) > 30:
        print(f"   ... ({len(lines) - 30} more instructions)")

    print("\n3. Testing Equivalent Text Programming Script (Python-style Indentation):")
    text_script = """# VEX-style Event-Driven Robot Script
when started:
    motor A forward 40
    motor B forward 40

when button(1) pressed:
    stop all

when distance(2) < 180:
    motor A reverse 35
    motor B reverse 35

every 2.0 seconds:
    output 1 green
    wait 0.2
    output 1 off
"""
    print(text_script)
    parsed_box = library.KnexBox.from_text(text_script, name="Text Event Robot")
    parsed_compiled = parsed_box.compile()
    print(f"   Text script compiled successfully! Bytecode size: {len(parsed_compiled.bytecode)} bytes")
    print("\n[OK] Event-driven robotics program verified!")


if __name__ == "__main__":
    main()
