#!/usr/bin/env python3
"""Autonomous Navigation Primitives & Language Parity Control Structures (Item 73).

Demonstrates high-level educational robotics navigation and language parity:
1. Differential kinematics:
   - `box.drive_distance(cm=25.0, speed=50)` -> Calibrated forward/reverse drive by wheel diameter
   - `box.turn_degrees(degrees=90.0, speed=40)` -> Differential in-place spin turn by track width
   - `box.pivot_turn(degrees=45.0, pivot_on="right")` -> Single-wheel pivot turn
   - `box.steer(turn_ratio=25.0, speed=50)` -> Continuous curvature differential steering
2. Closed-loop autonomous routines:
   - `box.obstacle_avoidance()` -> Ultrasonic distance backed reactive navigation
   - `box.wall_follower()` -> Distance feedback maintaining target clearance
   - `box.line_follower()` -> Dual optical reflectance closed-loop tracking
3. Language parity control structures:
   - `box.wait_until("button(1) == 1")`
   - `box.for_range("i", 1, 4, step=1)`
   - `box.switch("mode")` with `case()` and `default()`
   - `box.repeat_until("distance(2) < 150")`
   - `box.if_condition()`, `box.elif_condition()`, `box.else_branch()`
"""

from __future__ import annotations

import sys
from pathlib import Path

# Ensure knexflow_library is importable
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

import knexflow_library as library
from knexflow_library.disassembler import disassemble_program
from knexflow_library.parser import parse_text


def build_autonomous_navigator() -> library.KnexBox:
    """Build a complete autonomous navigation robot using KnexBox fluent API."""
    box = library.KnexBox("Autonomous Navigator")

    # Step 1: Wait until start button on Port 1 is pressed
    box.display_text(1, "PRESS BUTTON 1")
    box.wait_until("button(1) == 1", max_iterations=20, check_interval=0.1)

    # Step 2: Calibrated square patrol using drive_distance & turn_degrees
    box.display_text(1, "SQUARE PATROL")
    with box.for_range("corner", 1, 4, step=1):
        box.drive_distance(cm=20.0, speed=60, direction="forward")
        box.wait(0.1)
        box.turn_degrees(degrees=90.0, speed=40, direction="right")
        box.wait(0.1)

    # Step 3: Curvature steering S-curve maneuver
    box.display_text(1, "STEERING S-CURVE")
    box.steer(turn_ratio=35.0, speed=50, rotations=1.2)  # Curve right
    box.steer(turn_ratio=-35.0, speed=50, rotations=1.2) # Curve left

    # Step 4: Reactive obstacle avoidance zone
    box.display_text(1, "REACTIVE AVOID")
    box.obstacle_avoidance(
        distance_port=2,
        stop_distance_mm=180.0,
        speed=45,
        backup_cm=10.0,
        turn_degrees=90.0,
        max_iterations=10,
    )

    box.stop("all")
    box.display_text(1, "MISSION COMPLETE")
    return box


def compile_basic_and_python_navigation_scripts() -> None:
    """Verify both Python-indentation and BASIC block terminators compile."""
    python_script = """
    # Python-style syntax
    wait until button(1) == 1 max 10
    drive forward 15 cm at 50
    turn right 90 deg at 40
    set mode = 2
    switch mode:
        case 1:
            motor A forward 30
        case 2, 3:
            motor A forward 60
        default:
            stop all
    for step_count = 1 to 3:
        wait 0.2
    """
    box_py = parse_text(python_script, name="Python Nav Script")
    pkg_py = box_py.compile()
    print(f"  [OK] Python syntax compiled: {pkg_py.control_program_length} bytes bytecode.")

    basic_script = """
    ' BASIC-style syntax
    Wait Until button(1) == 1 Max 10
    EndWaitUntil

    drive forward 15 cm at 50
    turn left 90 deg at 40

    set mode = 1
    Switch mode
    Case 1
        motor A forward 40
    Case 2 To 4
        motor A forward 80
    Default
        stop all
    EndSwitch

    For step_count = 1 To 3 Step 1
        wait 0.2
    Next step_count
    """
    box_basic = parse_text(basic_script, name="BASIC Nav Script")
    pkg_basic = box_basic.compile()
    print(f"  [OK] BASIC syntax compiled: {pkg_basic.control_program_length} bytes bytecode.")


def main() -> None:
    print("=" * 65)
    print(" K'NEX Autonomous Navigation & Control Structure Parity Demo ")
    print("=" * 65)

    print("\n1. Building autonomous navigator program via fluent KnexBox API...")
    box = build_autonomous_navigator()
    compiled = box.compile()
    print(f"  [OK] Compiled KnexBox: {compiled.control_program_length} bytes control program.")

    print("\n2. Testing cross-language text compilers (Python & BASIC)...")
    compile_basic_and_python_navigation_scripts()

    print("\n3. Disassembly of Autonomous Navigator control program:")
    disasm = disassemble_program(compiled)
    for line in disasm.splitlines()[:20]:
        print(f"     {line}")
    print("     ...")

    print("\n[SUCCESS] Educational robotics navigation & language parity operational!")


if __name__ == "__main__":
    main()
