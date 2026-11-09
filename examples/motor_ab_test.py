"""Safe Guarded Motor A & B Test for K'NEX Control Box.

This script compiles a gentle 1-second 30% power pulse for Motors A & B,
with live LCD status feedback, and uploads it to Stored Slot 0.
It does NOT automatically start the motor - you run it safely from the
Control Box keypad.
"""

from __future__ import annotations

import sys
from pathlib import Path

# Ensure knexflow_library is importable
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

from knexflow_library import KnexBox


def build_motor_test_box() -> KnexBox:
    box = KnexBox("Motor AB Test")

    # 1. LCD status banner
    box.display_text(1, "MOTOR A+B TEST")

    # 2. Gentle forward drive on Ports A & B at 30% power for 1.0 second
    box.motor_pair("A", "B", speed1=30, speed2=30, direction1="forward", direction2="forward")
    box.wait(1.0)

    # 3. Explicit safety stop for all motors
    box.stop_all()

    # 4. LCD completion notice
    box.display_text(1, "TEST COMPLETE")
    box.wait(2.0)
    box.display_clear()

    return box


def main():
    print("=== K'NEX Control Box Motor A & B Test ===")
    box = build_motor_test_box()

    print("\n1. Compiling program...")
    compiled = box.compile()
    print(f"   Name:     {compiled.name}")
    print(f"   Length:   {compiled.control_program_length} bytes")
    print(f"   Requires: Motors {compiled.metadata['motorPorts']}")

    print("\n2. Disassembly verification:")
    for line in compiled.disassemble().splitlines()[8:]:
        print(f"   {line}")

    print("\n3. Uploading to Stored Program Slot 0 on physical Control Box...")
    result = box.upload(slot=0)
    print(f"\n[SUCCESS] Upload verified in Slot {result.slot}: '{result.program_name}'")
    print("\n-------------------------------------------------------------")
    print("PHYSICAL EXECUTION INSTRUCTIONS:")
    print("1. Ensure your robot wheels are elevated or free to spin safely.")
    print("2. On the Control Box LCD, press 'SELECT' / menu button.")
    print("3. Navigate to Slot 0 ('Motor AB Test').")
    print("4. Press 'RUN' / 'GO' to execute the 1-second 30% test.")
    print("-------------------------------------------------------------")


if __name__ == "__main__":
    main()

