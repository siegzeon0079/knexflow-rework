#!/usr/bin/env python3
"""ASCII LCD Animation & Expressive Robot Face Demo for K'NEX Control Box.

This script demonstrates autonomous multi-frame text animations on the
monochrome 4-line LCD screen:
- Line 0: Title banner
- Line 1: Expressive animated robot face (blinking, looking around, reacting)
- Line 2: Animated radar/heartbeat scanner
- Line 3: Interactive sensor status and push button response

Usage:
    # 1. Inspect bytecode disassembly
    python examples/ascii_lcd_animation.py --disasm

    # 2. View animated execution timeline
    python examples/ascii_lcd_animation.py --timeline

    # 3. Upload to Control Box Slot 2 and run
    python examples/ascii_lcd_animation.py --upload-slot 2
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

# Add project python directory to path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

import knexflow_library as library
from knexflow_library.box import KnexBox


def build_ascii_animation_robot() -> KnexBox:
    """Build an expressive robot program with continuous LCD animations."""
    box = KnexBox("AsciiRobotFace")

    # Clear screen and draw initial header
    box.display_clear()
    box.display_text(line=0, text="  K'NEX BOT v1.0  ")
    box.set_output(0, "green")
    box.wait(0.5)
    box.set_output(0, "off")

    # Main continuous animation loop
    with box.loop_forever():
        # Frame 1: Center neutral face
        box.display_text(line=1, text="   (  o   o  )   ")
        box.display_text(line=2, text="[---           ]")
        box.wait(0.3)

        # Frame 2: Glance left + radar step
        box.display_text(line=1, text="   ( o     o )   ")
        box.display_text(line=2, text="[   ---        ]")
        box.wait(0.3)

        # Frame 3: Center look + radar step
        box.display_text(line=1, text="   (  o   o  )   ")
        box.display_text(line=2, text="[      ---     ]")
        box.wait(0.3)

        # Frame 4: Glance right + radar step
        box.display_text(line=1, text="   (   o   o )   ")
        box.display_text(line=2, text="[         ---  ]")
        box.wait(0.3)

        # Frame 5: Blink!
        box.display_text(line=1, text="   (  -   -  )   ")
        box.display_text(line=2, text="[            ---]")
        box.wait(0.15)

        # Frame 6: Open eyes back to center
        box.display_text(line=1, text="   (  o   o  )   ")
        box.display_text(line=2, text="[         ---  ]")
        box.wait(0.3)

        # Interactive reaction: Check if push button on Port 1 is pressed
        with box.if_button(port=1, pressed=True):
            # Surprised reaction!
            box.set_output(0, "yellow")
            box.display_text(line=1, text="   (  O   O  )!  ")
            box.display_text(line=3, text="* BUTTON CLICK! *")
            box.wait(0.4)

            # Happy celebration!
            box.set_output(0, "green")
            box.display_text(line=1, text="   (  ^   ^  ) * ")
            box.display_text(line=3, text="  * HAPPY BOT *  ")
            box.wait(0.6)

            # Return to normal
            box.set_output(0, "off")
            box.display_text(line=3, text="                 ")

        # Check if ultrasonic sensor on Port 2 detects close object (< 15 cm)
        with box.if_distance(port=2, threshold_mm=150, comparison="<"):
            box.set_output(0, "red")
            box.display_text(line=1, text="   (  >   <  )   ")
            box.display_text(line=3, text="! OBSTACLE CLOSE !")
            box.wait(0.5)
            box.set_output(0, "off")
            box.display_text(line=3, text="                 ")

    return box


def main() -> None:
    parser = argparse.ArgumentParser(description="K'NEX LCD ASCII Animation Demo")
    parser.add_argument("--disasm", action="store_true", help="Disassemble compiled program bytecode")
    parser.add_argument("--timeline", action="store_true", help="Print visual execution timeline table")
    parser.add_argument("--upload-slot", type=int, choices=range(0, 10), help="Upload directly to Control Box slot")
    args = parser.parse_args()

    print("[ANIMATION] Building Expressive ASCII Robot Face program...")
    box = build_ascii_animation_robot()

    if args.disasm:
        print("\n" + "=" * 60)
        print("PROGRAM BYTECODE DISASSEMBLY:")
        print("=" * 60)
        print(box.disassemble())
        return

    if args.timeline:
        print("\n" + "=" * 60)
        print("VISUAL EXECUTION TIMELINE:")
        print("=" * 60)
        print(box.timeline_dashboard())
        return

    if args.upload_slot is not None:
        print(f"\n[UPLOAD] Preparing to upload to physical Stored Slot {args.upload_slot}...")
        status = library.probe_controller(timeout_sec=1.5)
        if not status.connected:
            print("[ERROR] K'NEX Control Box is not detected over USB HID.")
            print("Troubleshoot: Ensure USB cable is plugged in, power is ON, and press a keypad key to wake.")
            sys.exit(1)
        if not status.ready_for_upload:
            print(f"[WARNING] Control Box is not ready for upload: {status.warning or status.interpreter_state}")

        try:
            result = box.upload(slot=args.upload_slot)
            if result.verified:
                print(f"[SUCCESS] Program '{result.program_name}' uploaded and verified in Slot {result.slot}!")
                print("You can now start Slot", args.upload_slot, "from the Control Box keypad.")
        except Exception as err:
            print(f"[ERROR] Upload failed: {err}")
            sys.exit(1)
        return

    # Default action: compile and print summary
    compiled = box.compile()
    print(f"\n[OK] Program compiled successfully!")
    print(f"  Program Name:    {compiled.name}")
    print(f"  Bytecode Size:   {compiled.control_program_length} bytes")
    print(f"\nTry running:")
    print(f"  python examples/ascii_lcd_animation.py --disasm")
    print(f"  python examples/ascii_lcd_animation.py --timeline")
    print(f"  python examples/ascii_lcd_animation.py --upload-slot 2")


if __name__ == "__main__":
    main()
