#!/usr/bin/env python3
"""Autonomous Audio Telemetry & Voice Cues (ISD2130 Standalone Feedback).

Demonstrates standalone acoustic telemetry and procedural formant voice cues running
directly on the K'NEX Control Box ISD2130 sound flash chip and onboard speaker (Opcode 0x0A):
  - Standard acoustic telemetry cues: ready (chime), obstacle (alert), error (buzz),
    success (fanfare), scan (sonar), click (tick), low_battery (warning)
  - Procedural robotic formant voice synthesizer (3-resonator vocal tract with
    glottal excitation and noise fricatives): "ready", "go", "obstacle", "warning",
    "stop", "error", "complete"
  - Compressed ISD2130 ADPCM sound area partition compiled into standalone package
  - Disassembled PIC16F1527 bytecode inspection (Opcode 0x0A)
  - 1-click upload to RAM Slot 255 or EEPROM Slots 0-2 and live hardware execution.

Uses:
  - High-level Python SDK: `box.cue(name, wait=True)`, `box.say(prompt, wait=True)`
  - or pure KinexBasic DSL: `cue <name> [nowait]`, `say <prompt> [nowait]`
    (`examples/standalone_audio_telemetry.kbas`)
"""

from __future__ import annotations

import argparse
from pathlib import Path
import sys

# Ensure knexflow_library is importable
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

from knexflow_library import KnexBox
from knexflow_library.parser import parse_text


def build_audio_telemetry_box() -> KnexBox:
    """Build the audio telemetry showcase program using the high-level KnexBox API."""
    box = KnexBox("AudioTelemetryDemo")

    # Initial display setup
    box.display_clear()
    box.output(0, "green")
    box.display_text(0, "AUDIO TELEMETRY")

    # 1. System Boot Chime & Voice Greeting
    box.display_text(1, "CHIME: BOOT")
    box.cue("ready")
    box.wait(0.3)

    box.display_text(1, "VOICE: READY")
    box.say("ready")
    box.wait(0.4)

    box.display_text(1, "VOICE: GO")
    box.say("go")
    box.wait(0.6)

    # 2. Sonar Active Ping
    box.display_text(1, "SONAR PING...")
    box.cue("scan")
    box.wait(0.5)

    # 3. Obstacle Alert Notification
    box.output(0, "red")
    box.display_text(1, "VOICE: OBSTACLE!")
    box.say("obstacle")
    box.wait(0.2)
    box.display_text(1, "ALERT CHIRP!")
    box.cue("obstacle")
    box.wait(0.8)

    # 4. Stall / Warning Buzz
    box.output(0, "yellow")
    box.display_text(1, "VOICE: WARNING")
    box.say("warning")
    box.wait(0.2)
    box.display_text(1, "ERROR BUZZ!")
    box.cue("error")
    box.wait(0.8)

    # 5. Mission Complete Fanfare & Voice Prompt
    box.output(0, "green")
    box.display_text(1, "VOICE: COMPLETE")
    box.say("complete")
    box.wait(0.3)
    box.display_text(1, "CHIME: FANFARE!")
    box.cue("success")
    box.wait(1.0)

    # 6. Button Acknowledgment Click
    box.cue("click")
    box.display_text(1, "STANDALONE DONE!")

    return box


def main() -> None:
    parser = argparse.ArgumentParser(
        description="Autonomous Audio Telemetry & Voice Cues (ISD2130 Standalone Feedback)"
    )
    parser.add_argument(
        "--kbas",
        action="store_true",
        help="Compile from examples/standalone_audio_telemetry.kbas instead of Python API",
    )
    parser.add_argument(
        "--slot",
        type=int,
        default=255,
        help="Slot number to upload to (0-2 for flash, 255 for RAM buffer, default: 255)",
    )
    parser.add_argument(
        "--upload",
        action="store_true",
        help="Upload compiled program package to physical K'NEX Control Box over USB HID",
    )
    parser.add_argument(
        "--run",
        action="store_true",
        help="Execute program on K'NEX Control Box immediately after upload",
    )
    args = parser.parse_args()

    # If --run is given without --upload, auto-enable upload
    if args.run:
        args.upload = True

    print("====================================================================")
    print(" K'NEX FLOW // AUTONOMOUS AUDIO TELEMETRY & ROBOTIC VOICE CUES")
    print("====================================================================")

    if args.kbas:
        kbas_path = Path(__file__).parent / "standalone_audio_telemetry.kbas"
        print(f"Reading KinexBasic source from: {kbas_path.name}")
        source_text = kbas_path.read_text(encoding="utf-8")
        box = parse_text(source_text, name="AudioTelemetryKbas")
    else:
        print("Building program using Python KnexBox fluent API (box.cue / box.say)...")
        box = build_audio_telemetry_box()

    print("Compiling program & synthesizing ISD2130 ADPCM sound partition...")
    compiled = box.compile()

    print("\n--- PROGRAM PACKAGE MANIFEST ---")
    print(f"Name:             {compiled.name}")
    print(f"Bytecode Length:  {compiled.control_program_length} bytes")
    print(f"Sound Length:     {compiled.sound_length} bytes ({compiled.sound_length / 1024:.2f} KB)")
    print(f"Sound Area:       {len(compiled.sound_area)} bytes (ISD2130 flash partition)")
    print(f"Sound Checksum:   0x{compiled.sound_checksum:04X}")

    print("\n--- DISASSEMBLY (FIRST 20 INSTRUCTIONS) ---")
    disasm_lines = compiled.disassemble().splitlines()
    for line in disasm_lines[:20]:
        print(f"  {line}")
    if len(disasm_lines) > 20:
        print(f"  ... ({len(disasm_lines) - 20} additional instructions)")

    if args.upload:
        print(f"\n--- HARDWARE UPLOAD (SLOT {args.slot}) ---")
        try:
            print(f"Uploading package to Slot {args.slot}...")
            result = box.upload(slot=args.slot)
            print(f"[OK] Successfully uploaded to Slot {result.slot}: '{result.program_name}'")

            if args.run:
                print(f"Launching autonomous program on Slot {args.slot}...")
                from knexflow_library.debugger import ControllerDebugger
                from knexflow_library.transport import HidApiTransport

                transport = HidApiTransport.open_first()
                try:
                    debugger = ControllerDebugger(transport)
                    debugger.start(single_step=False)
                    print("[OK] Program running! Listen to the K'NEX Control Box onboard speaker.")
                finally:
                    transport.close()
        except Exception as e:
            print(f"[ERROR] Failed during hardware communication: {e}")
            sys.exit(1)
    else:
        print("\n(Run with '--upload --run' or '--kbas --upload --run' to audition live on controller speaker)")


if __name__ == "__main__":
    main()
