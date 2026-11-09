#!/usr/bin/env python3
"""Multi-Thread Patrol Robot Example.

Demonstrates concurrent multi-threading on the K'NEX Control Box PIC microcontroller:
- Thread 0 (Main Thread): Autonomous obstacle navigation & motor drive.
- Thread 1 (Beacon Thread): Asynchronous flashing TriLED indicator on Output 0.
- Thread 2 (Sonar Thread): Periodic acoustic sonar pings on the speaker.
- Push Button 1: Master kill switch triggering stop_all_threads().

Both background threads execute in true parallel with motor control using the
PIC's native 16-thread round-robin scheduler (Opcode 0x01 THREAD_START).
"""

from __future__ import annotations

import sys
import knexflow_library as library

def build_patrol_robot() -> library.KnexBox:
    box = library.KnexBox("Patrol Robot")

    # Thread 0: Main Autonomous Driving & Obstacle Avoidance Loop
    with box.loop_forever():
        box.motor("A", speed=35, direction="forward")
        box.motor("B", speed=35, direction="forward")
        box.display_text(1, "PATROL ACTIVE")
        box.display_text(2, "ALL THREADS RUNNING")

        # Reactive obstacle evasion
        with box.if_distance(port=2, op="<=", threshold_mm=200):
            box.display_text(1, "OBSTACLE DETECTED!")
            box.motor("A", speed=30, direction="reverse", rotations=1.2)
            box.motor("B", speed=30, direction="reverse", rotations=1.2)
            box.motor("A", speed=30, direction="forward", rotations=0.8) # Pivot turn

        # Physical kill switch (Port 1 Push Button)
        with box.if_button(port=1, pressed=True):
            box.display_text(1, "ALL THREADS STOPPED")
            box.stop_all_threads()

    # Thread 1: Concurrent Flashing TriLED Beacon
    with box.thread("beacon"):
        with box.loop_forever():
            box.output(0, "red")
            box.wait(0.25)
            box.output(0, "green")
            box.wait(0.25)

    # Thread 2: Concurrent Sonar Pings
    with box.thread("sonar"):
        with box.loop_forever():
            box.wait(2.5)
            box.beep(880.0, 0.1)

    return box


def main() -> None:
    box = build_patrol_robot()
    print("Compiling Patrol Robot with hardware sound & multi-threading...")
    compiled = box.compile(hardware_sound=True)
    print(f"Compilation successful! Control program: {compiled.control_program_length} bytes.")

    disasm = compiled.disassemble()
    print("\n" + disasm[:800] + "\n...")

    slot = 1
    if len(sys.argv) > 1 and sys.argv[1].isdigit():
        slot = int(sys.argv[1])

    print(f"\nTargeting controller slot {slot}...")
    # Ready for upload: library.upload_program(slot=slot, program=compiled)


if __name__ == "__main__":
    main()
