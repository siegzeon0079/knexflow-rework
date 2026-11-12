#!/usr/bin/env python3
"""Standalone Acoustic Cadence / Pulse Detection (mic() / Port 7).

Demonstrates standalone microphone burst and cadence detection running directly
on the K'NEX Control Box PIC16F1527 microcontroller without host tethering:
  - 1 sharp clap (sound level > 70 with no follow-up in 700 ms) -> "GO"
    (Motor A forward at 40%, TriLED Green, LCD: "1 CLAP: GO")
  - 2 quick claps within 700 ms -> "STOP"
    (Motor A stop, TriLED Red, LCD: "2 CLAPS: STOP")
  - Refractory debounce window (80 ms) to suppress acoustic reverberation
    while maintaining responsiveness to natural double-claps (120-180 ms).

Uses:
  - `knexflow_library.devices.Microphone` with `wait_for_cadence()`
  - or native `KnexBox.wait_for_cadence()`
  - or pure KinexBasic text DSL (`examples/acoustic_cadence_control.kbas`)
"""

from __future__ import annotations

import argparse
from pathlib import Path
import sys

# Ensure knexflow_library is importable
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

from knexflow_library import KnexBox
from knexflow_library.devices import Brain, Microphone, Motor, Ports, Color


def build_cadence_box() -> KnexBox:
    """Build the acoustic cadence control loop using the high-level KnexBox API."""
    box = KnexBox("AcousticCadence")

    # Initial display and status LED reset
    box.display_clear()
    box.display_text(1, "CLAP DETECT")
    box.display_text(2, "READY...")
    box.output(0, "off")

    # Main infinite supervisory loop
    with box.loop():
        # Standalone cadence detection:
        # Measures burst pulses within a 0.7s window with 0.08s debounce refractory delay
        box.wait_for_cadence(
            threshold=70.0,
            window_sec=0.7,
            debounce_sec=0.08,
            result_var="claps",
            poll_interval=0.005,
        )

        with box.if_condition("claps == 1"):
            box.display_text(2, "1 CLAP: GO")
            box.output(0, "green")
            box.motor("A", speed=40, direction="forward")
        with box.else_condition():
            box.display_text(2, "2 CLAPS: STOP")
            box.output(0, "red")
            box.stop_motor("A")

        box.wait(0.2)

    return box


def build_cadence_robot() -> Brain:
    """Build the acoustic cadence control loop using the robotics devices API."""
    brain = Brain("AcousticCadenceRobot")
    mic = Microphone(brain=brain)
    motor_a = Motor(Ports.PORT_A, brain=brain)

    brain.screen.clear_screen()
    brain.screen.print_line(1, "CLAP DETECT")
    brain.screen.print_line(2, "READY...")
    brain.box.output(0, "off")

    with brain.box.loop():
        mic.wait_for_cadence(threshold=70.0, window_sec=0.7, debounce_sec=0.08, result_var="claps")

        with brain.box.if_condition("claps == 1"):
            brain.screen.print_line(2, "1 CLAP: GO")
            brain.box.output(0, "green")
            motor_a.spin("forward", 40)
        with brain.box.else_condition():
            brain.screen.print_line(2, "2 CLAPS: STOP")
            brain.box.output(0, "red")
            motor_a.stop()

        brain.box.wait(0.2)

    return brain


def main() -> None:
    parser = argparse.ArgumentParser(description="Standalone Acoustic Cadence Detection Demo")
    parser.add_argument("--slot", type=int, default=None, help="Upload and stage to physical Control Box slot (e.g. 255 or 0)")
    parser.add_argument("--run", action="store_true", help="Start execution on the physical Control Box immediately after upload")
    parser.add_argument("--kbas", action="store_true", help="Compile and upload KinexBasic (.kbas) source instead of Python AST")
    args = parser.parse_args()

    print("=" * 70)
    print("Standalone Acoustic Cadence Detection (mic() / Port 7)")
    print("=" * 70)

    if args.kbas:
        kbas_path = Path(__file__).parent / "acoustic_cadence_control.kbas"
        print(f"\n1. Reading KinexBasic source from '{kbas_path.name}'...")
        box = KnexBox.from_text(kbas_path.read_text(encoding="utf-8"), name="AcousticCadence")
    else:
        print("\n1. Building program via Python KnexBox SDK...")
        box = build_cadence_box()

    print("\n2. Compiling microcontroller bytecode...")
    compiled = box.compile()
    print(f"   Name:     '{compiled.name}'")
    print(f"   Bytecode: {compiled.control_program_length} bytes (PIC flash footprint)")
    print(f"   Requires: Motors {compiled.metadata['motorPorts']}; Sensors {compiled.metadata['sensorPorts']}")

    print("\n3. Disassembly verification (first 35 instructions):")
    disasm_lines = compiled.disassemble().splitlines()
    for line in disasm_lines[:35]:
        print(f"   {line}")
    if len(disasm_lines) > 35:
        print(f"   ... ({len(disasm_lines) - 35} more lines)")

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
                print("   [OK] Program started on Control Box! Clap once for GO, twice for STOP.")
            finally:
                transport.close()
    else:
        print("\n[NOTE] To upload to physical hardware, run:")
        print("       python examples/acoustic_cadence_control.py --slot 255 --run")


if __name__ == "__main__":
    main()
