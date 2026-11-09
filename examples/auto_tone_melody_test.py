#!/usr/bin/env python3
"""Example demonstrating automatic tone synthesis and hardware ISD2130 compilation.

You can compose high-level musical notes and melodies using standard Python methods:
    box.play_note("C4", "quarter")
    box.play_note("E4", "quarter")
    box.play_note("G4", "half")
    box.beep(880, 0.1)

KnexBox.compile() automatically:
1. Synthesizes 16-bit 8000Hz PCM waveforms.
2. Compresses them into native ISD2130 ADPCM voice payloads using the 32-bit backend.
3. Caches compressed payloads on disk for sub-millisecond future compilation.
4. Packs the official 131,072-byte Sound Flash Area with directory headers and 24-bit checksum.
5. Emits native Opcode 0x0A (OUTPUT_SOUND) instructions in the control program bytecode.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

# Add python library to sys.path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

import knexflow_library as library
from knexflow_library.transport import HidApiTransport, ProgramUploader, PyWinUsbTransport


def build_musical_program() -> library.KnexBox:
    """Build a high-level musical program using fluent tone commands."""
    box = library.KnexBox("Musical Melody")

    # LCD Banner: Announce melody
    box.display_text(1, "PLAYING MELODY")
    box.display_text(2, "AUTO TONE PIPELINE")

    # Bright musical arpeggio: C5 -> E5 -> G5 -> C6 (in the speaker's resonant sweet spot)
    box.play_note("C5", "quarter")  # C5 (523 Hz, 0.5s)
    box.play_note("E5", "quarter")  # E5 (659 Hz, 0.5s)
    box.play_note("G5", "quarter")  # G5 (784 Hz, 0.5s)
    box.play_note("C6", "half")     # C6 (1046 Hz, 1.0s)

    # LCD Banner: Announce motor actuation
    box.display_text(1, "MOTOR CHORUS")
    box.display_text(2, "A & B 1.0 ROT")

    # Synchronized motor victory spin: Motor A & B forward 1 rotation
    box.motor("A", speed=30, direction="forward", rotations=1.0)
    box.motor("B", speed=30, direction="forward", rotations=1.0)

    # High beep fanfare
    box.beep(880.0, 0.15)
    box.beep(1175.0, 0.25)

    # LCD Banner: Complete
    box.display_text(1, "MELODY COMPLETE")
    box.display_text(2, "PRESS STOP")
    box.stop()

    return box


def main():
    parser = argparse.ArgumentParser(description="Automated Tone-to-Hardware Compilation and Upload")
    parser.add_argument("--slot", type=int, default=0, help="Target controller stored slot (0-9)")
    parser.add_argument("--upload", action="store_true", help="Upload compiled package to physical Control Box")
    args = parser.parse_args()

    print("=" * 65)
    print(" K'NEX FLOW AUTOMATED TONE-TO-HARDWARE COMPILATION PIPELINE")
    print("=" * 65)

    box = build_musical_program()
    print(f"\n[1/3] Compiling '{box.name}' with automatic hardware tone synthesis...")
    compiled = box.compile(hardware_sound=True)

    print(f"  Program Name:         {compiled.name}")
    print(f"  Control Program Size: {compiled.control_program_length} bytes")
    print(f"  Sound Area Size:      {compiled.sound_length} bytes")
    print(f"  Sound Checksum:       0x{compiled.sound_checksum:06X} ({compiled.sound_checksum})")
    print(f"  Sound Assets Count:   {len(compiled.sounds)} distinct tone payload(s)")
    for idx, s in enumerate(compiled.sounds):
        print(f"    - Sound {idx}: {s.length} bytes (Offsets {s.start_offset}..{s.end_offset})")

    print("\n[2/3] Program Disassembly:")
    print("-" * 65)
    print(compiled.disassemble())
    print("-" * 65)

    if not args.upload:
        print("\nPackage compiled and verified offline successfully!")
        print("To upload to physical hardware, run:")
        print(f"  py examples/auto_tone_melody_test.py --upload --slot {args.slot}")
        return

    print(f"\n[3/3] Uploading package to physical Stored Slot {args.slot}...")
    try:
        transport = HidApiTransport.open_first()
    except Exception:
        transport = PyWinUsbTransport.open_first()

    try:
        uploader = ProgramUploader(transport)
        result = uploader.upload_to_slot(args.slot, compiled)
        print(f"\nSUCCESS! Stored Slot {result.slot} uploaded and verified!")
        print(f"Program Name: '{result.program_name}'")
        print("\nPhysical Hardware Instructions:")
        print("1. Disconnect or leave USB connected.")
        print(f"2. On the Control Box keypad, navigate to Slot {result.slot}: '{result.program_name}'.")
        print("3. Press START to play the melody and watch the synchronized motors and LCD!")
    finally:
        transport.close()


if __name__ == "__main__":
    main()

