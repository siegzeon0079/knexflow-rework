"""Closed-Loop Interactive Sensor Test for K'NEX Control Box.

Prompts the user on LCD, waits for physical Push Button press on Port 1,
then triggers precise encoder-based motor rotations on Motor A and Motor B
with real-time LCD status messages.
Uploads safely to Stored Program Slot 0 on the physical Control Box.
"""

from __future__ import annotations

import sys
from pathlib import Path

# Ensure knexflow_library is importable
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

from knexflow_library import KnexBox


def build_closed_loop_box() -> KnexBox:
    box = KnexBox("Button Trigger")

    # 1. LCD prompt to press button
    box.display_text(1, "PRESS BUTTON 1")

    # 2. Bounded polling loop: while button is unpressed (button(1) == 0), wait 0.2s
    # Bounded to 30 iterations (6-second interactive window)
    with box.while_loop("button(1) == 0", max_iterations=30):
        box.wait(0.2)

    # 3. Action triggered by button press:
    box.display_text(1, "BUTTON PRESSED!")
    box.display_text(2, "MOTOR A: 2 ROT")
    box.motor("A", speed=30, direction="forward", rotations=2)
    box.wait(0.5)

    box.display_text(2, "MOTOR B: 2 ROT")
    box.motor("B", speed=30, direction="forward", rotations=2)
    box.wait(0.5)

    # 4. Safety stop all motors
    box.stop_all()

    # 5. Completion notice
    box.display_text(1, "CYCLE COMPLETE")
    box.wait(2.0)
    box.display_clear()

    return box


def main():
    print("=== K'NEX Control Box Closed-Loop Button Trigger Test ===")
    box = build_closed_loop_box()

    print("\n1. Compiling program...")
    compiled = box.compile()
    print(f"   Name:     {compiled.name}")
    print(f"   Length:   {compiled.control_program_length} bytes")
    print(f"   Requires: Motors {compiled.metadata['motorPorts']}; Sensors {compiled.metadata['sensorPorts']}")

    print("\n2. Disassembly verification:")
    lines = compiled.disassemble().splitlines()
    for line in lines[8:22]:
        print(f"   {line}")
    print("   ...")
    for line in lines[-12:]:
        print(f"   {line}")

    target_slot = 0
    print(f"\n3. Uploading to Stored Program Slot {target_slot} on physical Control Box...")
    result = box.upload(slot=target_slot)
    print(f"\n[SUCCESS] Upload verified in Slot {result.slot}: '{result.program_name}'")
    print("\n-------------------------------------------------------------")
    print("PHYSICAL EXECUTION INSTRUCTIONS:")
    print("1. Ensure your robot wheels or motor shafts are free to rotate.")
    print("2. On the Control Box LCD, press 'SELECT' / menu button.")
    print(f"3. Navigate to Slot {target_slot} ('{result.program_name}').")
    print("4. Press 'RUN' / 'GO' to start the program.")
    print("5. The LCD will prompt: 'PRESS BUTTON 1'.")
    print("6. Press the physical push button on Port 1.")
    print("7. Observe the controller immediately respond by updating the LCD")
    print("   ('BUTTON PRESSED!') and executing 2 rotations on Motor A,")
    print("   followed by 2 rotations on Motor B!")
    print("-------------------------------------------------------------")


if __name__ == "__main__":
    main()
