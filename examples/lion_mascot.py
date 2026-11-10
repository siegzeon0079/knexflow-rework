#!/usr/bin/env python3
"""K'NEX Flow Official Feline Mascot: The Lion 🦁

Demonstrates the K'NEX Flow Lion mascot on the 128x64 graphic LCD:
1. Proud Lion Mascot portrait display.
2. Mighty Roaring Lion with canine fangs and audio roar sound effect.
3. 16-frame dynamic animated lion pride cycle with breathing & roaring climax.
4. Compilation down to native PIC microcontroller bytecode.

Usage:
  python examples/lion_mascot.py --preview
  python examples/lion_mascot.py --roar
  python examples/lion_mascot.py -o build/lion_mascot.knexpackage
  python examples/lion_mascot.py --upload-slot 0
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

# Add python path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

from knexflow_library import (
    KnexBox,
    frame_to_ascii,
    generate_lion_mascot_animation,
    generate_lion_mascot_frame,
)
from knexflow_library.devices import Brain, SoundType


def run_lion_mascot_demo(preview: bool = True, roar_only: bool = False) -> KnexBox:
    """Build and demonstrate the Lion Mascot robot program."""
    brain = Brain("Lion Mascot")
    
    print("==============================================================")
    lion_emoji = " 🦁"
    try:
        lion_emoji.encode(sys.stdout.encoding or "ascii")
    except (UnicodeEncodeError, LookupError):
        lion_emoji = ""
    print(f"  K'NEX FLOW OFFICIAL FELINE MASCOT: THE LION{lion_emoji}")
    print("  Pride of STEM Robotics & Creative Engineering")
    print("==============================================================")
    
    if preview:
        if roar_only:
            frame = generate_lion_mascot_frame(roaring=True)
            print("\n[MASCOT] Roaring Lion Frame (Opcode 0x0B):")
            print(frame_to_ascii(frame))
        else:
            frame = generate_lion_mascot_frame(roaring=False)
            print("\n[MASCOT] Proud Lion Portrait (Opcode 0x0B):")
            print(frame_to_ascii(frame))

    # Construct robot program
    box = brain.box
    frames = generate_lion_mascot_animation(16)
    box.set_images(frames)

    # 1. Interactive trigger: pressing Bumper Button on Port 1 triggers an immediate mighty roar!
    with box.when_button_pressed(1):
        box.roar(sound=True)

    # 2. Main program: proud start, initial roar, and looping mascot animation with audio roar
    box.display_image(0)
    box.wait(1.0)
    box.roar(sound=True)
    box.wait(0.5)

    with box.loop_forever():
        box.show_mascot(animated=True, frame_duration=0.12, sound=True)

    return box


def main() -> int:
    parser = argparse.ArgumentParser(description="K'NEX Flow Lion Mascot Demonstration")
    parser.add_argument("--preview", action="store_true", default=True, help="Render ASCII art preview in console")
    parser.add_argument("--roar", action="store_true", help="Display roaring lion frame with fangs")
    parser.add_argument("-o", "--output", type=Path, help="Save compiled .knexpackage JSON file")
    parser.add_argument("--upload-slot", type=int, choices=range(10), help="Upload directly to controller slot (0..9)")
    args = parser.parse_args()

    box = run_lion_mascot_demo(preview=args.preview, roar_only=args.roar)
    compiled = box.compile()

    print(f"\n[COMPILED] Control Program: {compiled.control_program_length} bytes")
    print(f"[COMPILED] Image Area:      {compiled.image_length} bytes ({len(box._images)} frames)")
    if box._sounds:
        print(f"[COMPILED] Sound Bank:      {len(box._sounds)} sound assets")

    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        compiled.save(args.output)
        print(f"[SAVED] Exported package to {args.output}")

    if args.upload_slot is not None:
        res = box.upload(slot=args.upload_slot)
        if res.success:
            print(f"[SUCCESS] Uploaded Lion Mascot to Controller Slot {args.upload_slot}!")
        else:
            print(f"[ERROR] Upload failed: {res.message}", file=sys.stderr)
            return 1

    return 0


if __name__ == "__main__":
    raise SystemExit(main())

