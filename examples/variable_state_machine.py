#!/usr/bin/env python3
"""Variable Arithmetic, State Machine & Sensor Math Example.

Demonstrates PIC microcontroller runtime variable assignment (Opcode 0x0D MAKE):
- Initializes runtime variables: `lap_count = 0`, `state = 1`
- Performs sensor math: `clearance = distance(2) - 100`
- Increments and decrements variables: `box.inc_var("lap_count")`
- Evaluates variable conditionals: `box.if_var("lap_count", ">=", 3)`
- Concurrent background thread reacts to shared state variables in real time.
"""

from __future__ import annotations

import sys
import knexflow_library as library

def build_variable_robot() -> library.KnexBox:
    box = library.KnexBox("Variable Robot")

    # Initialize state variables
    box.set_var("laps", 0)
    box.set_var("state", 1) # 1 = cruising, 2 = obstacle evasion, 3 = complete

    # Thread 0: Navigation & State Machine
    with box.loop_forever():
        # State 1: Normal cruising
        with box.if_var("state", "==", 1):
            box.display_text(1, "STATE 1: CRUISING")
            box.display_text(2, "LAPS: COUNTING")
            box.motor("A", speed=35, direction="forward")
            box.motor("B", speed=35, direction="forward")

            # Check obstacle with sensor math
            box.set_var("dist", "distance(2)")
            with box.if_var("dist", "<=", 200):
                box.set_var("state", 2)

        # State 2: Reactive obstacle turn & lap increment
        with box.if_var("state", "==", 2):
            box.display_text(1, "STATE 2: TURNING")
            box.motor("A", speed=30, direction="reverse", rotations=1.0)
            box.motor("B", speed=30, direction="reverse", rotations=1.0)
            box.motor("A", speed=35, direction="forward", rotations=0.8)

            box.inc_var("laps", 1)
            with box.if_var("laps", ">=", 3):
                box.set_var("state", 3)
            with box.else_branch():
                box.set_var("state", 1)

        # State 3: Course complete
        with box.if_var("state", "==", 3):
            box.stop_all()
            box.display_text(1, "COURSE COMPLETE!")
            box.display_text(2, "3 LAPS FINISHED")
            box.beep(880, 0.4)
            box.wait(0.2)
            box.beep(1174, 0.6)
            box.stop_all_threads()

    # Thread 1: Concurrent Button Push / Lap Boost
    with box.thread("boost"):
        with box.loop_forever():
            with box.if_button(port=1, pressed=True):
                # Manual boost / skip lap
                box.inc_var("laps", 1)
                box.output(0, "green")
                box.wait(0.3)
                box.output(0, "off")
            box.wait(0.1)

    return box


def main() -> None:
    box = build_variable_robot()
    print("Compiling Variable Robot with runtime variables & sensor math...")
    compiled = box.compile(hardware_sound=True)
    print(f"Compilation successful! Control program: {compiled.control_program_length} bytes.")

    disasm = compiled.disassemble()
    print("\n" + disasm[:1000] + "\n...")

    slot = 2
    if len(sys.argv) > 1 and sys.argv[1].isdigit():
        slot = int(sys.argv[1])

    print(f"\nTargeting controller slot {slot}...")
    if "--upload" in sys.argv:
        print(f"Uploading to slot {slot}...")
        res = library.upload_program(slot=slot, program=compiled)
        print(f"Uploaded and verified '{res.program_name}' in slot {res.slot}!")


if __name__ == "__main__":
    main()

