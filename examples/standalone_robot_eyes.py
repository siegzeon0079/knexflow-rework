#!/usr/bin/env python3
"""Standalone LCD Status Dashboards & Visual State Animations (Opcodes 0x0F & 0x0B).

Demonstrates standalone LCD graphic animations and text status displays running
directly on the K'NEX Control Box PIC16F1527 microcontroller without host tethering:
  - 128x64 1-bpp monochrome graphic bitmaps blitted via Opcode 0x0B (OUTPUT_IMAGE)
  - 4-line UTF-16BE text status lines blitted via Opcode 0x0F (OUTPUT_TEXT)
  - Procedural 15-frame Robot Eyes library (neutral, happy, left, right, blink, alert, wink)
  - Ultrasonic obstacle detection on Port 2 triggering interactive emotional reactions.

Uses:
  - High-level Python SDK: `box.use_robot_eyes()`, `box.show_expression()`
  - or pure KinexBasic DSL: `images robot_eyes`, `display image <expression>`
    (`examples/standalone_robot_eyes.kbas`)
"""

from __future__ import annotations

import argparse
from pathlib import Path
import sys

# Ensure knexflow_library is importable
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

from knexflow_library import KnexBox


def build_robot_eyes_box() -> KnexBox:
    """Build the robot eyes animation program using the high-level KnexBox API."""
    box = KnexBox("RobotEyesDemo")

    # Load procedural Robot Eyes image bank (15 frames)
    box.use_robot_eyes()

    # Initial display setup
    box.display_clear()
    box.output(0, "green")
    box.show_expression("neutral")
    box.display_text(3, "ROBOT EYES READY")
    box.wait(1.0)

    # Main supervisory loop
    with box.loop():
        # 1. Glance Left
        box.display_text(3, "LOOKING LEFT")
        box.show_expression("left")
        box.wait(0.6)

        # 2. Glance Right
        box.display_text(3, "LOOKING RIGHT")
        box.show_expression("right")
        box.wait(0.6)

        # 3. Natural Blink Cycle
        box.display_text(3, "   BLINKING...")
        box.show_expression("blink")
        box.wait(0.15)
        box.show_expression("neutral")
        box.wait(0.4)

        # 4. Check Ultrasonic Distance Sensor on Port 2
        with box.if_condition("distance(2) < 200"):
            # Surprise / Alert state when an obstacle is within 200 mm
            box.output(0, "red")
            box.show_expression("alert")
            box.display_text(3, "ALERT: OBSTACLE!")
            box.tone(1200, 0.15, volume=60)
            box.wait(0.8)

            # Friendly wink acknowledging obstacle
            box.show_expression("wink")
            box.wait(0.6)
        with box.else_condition():
            # Content / Happy state when path is clear
            box.output(0, "green")
            box.show_expression("happy")
            box.display_text(3, "  PATH CLEAR :)")
            box.wait(0.8)

    return box


def main() -> None:
    parser = argparse.ArgumentParser(description="Standalone LCD Robot Eyes & Visual State Animations Demo")
    parser.add_argument("--slot", type=int, default=None, help="Upload and stage to physical Control Box slot (e.g. 255 or 0)")
    parser.add_argument("--run", action="store_true", help="Start execution on the physical Control Box immediately after upload")
    parser.add_argument("--kbas", action="store_true", help="Compile and upload KinexBasic (.kbas) source instead of Python AST")
    args = parser.parse_args()

    print("=" * 70)
    print("Standalone LCD Robot Eyes & Visual State Animations")
    print("Opcodes 0x0F (OUTPUT_TEXT) & 0x0B (OUTPUT_IMAGE)")
    print("=" * 70)

    if args.kbas:
        kbas_path = Path(__file__).parent / "standalone_robot_eyes.kbas"
        print(f"\n1. Reading KinexBasic source from '{kbas_path.name}'...")
        box = KnexBox.from_text(kbas_path.read_text(encoding="utf-8"), name="RobotEyesKbas")
    else:
        print("\n1. Building program via Python KnexBox SDK...")
        box = build_robot_eyes_box()

    print("\n2. Compiling microcontroller bytecode and graphics partition...")
    compiled = box.compile()
    print(f"   Name:             '{compiled.name}'")
    print(f"   Bytecode:         {compiled.control_program_length} bytes (PIC flash footprint)")
    print(f"   Graphics:         {compiled.image_length} bytes ({compiled.image_length // 1024} frames in imageArea)")
    print(f"   Requires Sensors: {compiled.metadata['sensorPorts']}")

    print("\n3. Disassembly verification (first 40 instructions):")
    disasm_lines = compiled.disassemble().splitlines()
    for line in disasm_lines[:40]:
        print(f"   {line}")
    if len(disasm_lines) > 40:
        print(f"   ... ({len(disasm_lines) - 40} more lines)")

    if args.slot is not None:
        target_slot = args.slot
        print(f"\n4. Uploading to Control Box Slot {target_slot}...")
        result = box.upload(slot=target_slot)
        print(f"   [OK] Successfully uploaded to Slot {result.slot}: '{result.program_name}'")

        if args.run:
            print(f"\n5. Starting execution on physical Control Box Slot {target_slot}...")
            from knexflow_library.debugger import ControllerDebugger
            from knexflow_library.transport import HidApiTransport

            transport = HidApiTransport.open_first()
            try:
                debugger = ControllerDebugger(transport)
                debugger.start(single_step=False)
                print("   [OK] Program started on Control Box! Watch LCD screen for Robot Eyes animations.")
            finally:
                transport.close()
    else:
        print("\n[NOTE] To upload and run on physical hardware, run:")
        print("       python examples/standalone_robot_eyes.py --kbas --slot 255 --run")


if __name__ == "__main__":
    main()

