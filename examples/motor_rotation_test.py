"""Encoder-Based Motor Rotation and Precision Test for K'NEX Control Box.

Tests precise firmware rotation counting (2.0 rotations at 30% speed)
with wait-for-completion on Port A, then Port B, accompanied by live LCD messages.
Uploads safely to Stored Program Slot 1 (preserving Slot 0).
"""

from __future__ import annotations

import sys
from pathlib import Path

# Ensure knexflow_library is importable
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

from knexflow_library import KnexBox


def build_rotation_test_box() -> KnexBox:
    box = KnexBox("Rotation Test")

    # 1. LCD status banner
    box.display_text(1, "ROTATION TEST")

    # 2. Motor A: 2 precise rotations forward at 30% power (waits for encoder count)
    box.display_text(2, "MOTOR A: 2 ROT")
    box.motor("A", speed=30, direction="forward", rotations=2)
    box.wait(1.0)

    # 3. Motor B: 2 precise rotations forward at 30% power (waits for encoder count)
    box.display_text(2, "MOTOR B: 2 ROT")
    box.motor("B", speed=30, direction="forward", rotations=2)
    box.wait(1.0)

    # 4. Explicit safety stop for all motors
    box.stop_all()

    # 5. LCD completion notice
    box.display_text(1, "ROTATIONS DONE")
    box.wait(2.0)
    box.display_clear()

    return box


def main():
    print("=== K'NEX Control Box Rotation Precision Test ===")
    box = build_rotation_test_box()

    print("\n1. Compiling program...")
    compiled = box.compile()
    print(f"   Name:     {compiled.name}")
    print(f"   Length:   {compiled.control_program_length} bytes")
    print(f"   Requires: Motors {compiled.metadata['motorPorts']}")

    print("\n2. Disassembly verification:")
    for line in compiled.disassemble().splitlines()[8:]:
        print(f"   {line}")

    # Upload to Slot 1 so Slot 0 ("Motor AB Test") is also preserved
    target_slot = 1
    print(f"\n3. Uploading to Stored Program Slot {target_slot} on physical Control Box...")
    result = box.upload(slot=target_slot)
    print(f"\n[SUCCESS] Upload verified in Slot {result.slot}: '{result.program_name}'")
    print("\n-------------------------------------------------------------")
    print("PHYSICAL EXECUTION INSTRUCTIONS:")
    print("1. Ensure your robot wheels or motor shafts are free to rotate.")
    print("2. On the Control Box LCD, press 'SELECT' / menu button.")
    print(f"3. Navigate to Slot {target_slot} ('{result.program_name}').")
    print("4. Press 'RUN' / 'GO' to execute the rotation test.")
    print("5. Observe Motor A complete exactly 2 rotations, pause for 1s,")
    print("   then Motor B complete exactly 2 rotations.")
    print("-------------------------------------------------------------")


if __name__ == "__main__":
    main()
