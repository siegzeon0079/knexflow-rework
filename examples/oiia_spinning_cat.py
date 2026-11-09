#!/usr/bin/env python3
"""OIIA OIIA (Spinning Cat) Meme Recreation for K'NEX Control Box.

Recreates the viral 'Oiia Oiia' spinning cat meme with:
1. 128x64 LCD Graphic Animation: 16-frame 3D rotating cat head with ear/whisker
   perspective projection, rhythmic bobbing, and animated 'OIIA OIIA' header.
2. Catchy 'OIIA OIIA' Melody: 150 BPM electronic hook (E5-E5-E5-F5-E5-D5-D5...).
3. Motorized 360-degree Turntable: Motor A rotates the physical cat in sync.
4. TriLED Party Pulse: Port 0 TriLED pulses colors in rhythm with the beat.
5. Interactive Terminal Preview: Live ASCII player with real-time PC audio playback.

Usage:
  # Live interactive terminal preview with PC sound:
  py examples/oiia_spinning_cat.py --preview

  # Preview without sound (silent mode):
  py examples/oiia_spinning_cat.py --preview --no-sound

  # Export compiled .knexpackage JSON file:
  py examples/oiia_spinning_cat.py -o build/oiia_cat.knexpackage

  # Upload to hardware Control Box slot (when connected):
  py examples/oiia_spinning_cat.py --upload-slot 3
"""

from __future__ import annotations

import argparse
import math
import sys
import time
from pathlib import Path
from typing import Sequence

# Add parent directory for package import
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

from knexflow_library import (
    KnexBox,
    frame_to_ascii,
    generate_oiia_spinning_cat_animation,
    parse_rtttl,
)

# The iconic 'OIIA OIIA' hook in RTTTL format (150 BPM, 4/4)
OIIA_RTTTL = "OiiaOiia:d=16,o=5,b=150:e,e,e,8f,8e,8d,8d,e,e,e,8f,4e,e,e,e,8f,8e,8d,8d,e,e,e,8f,4e"


def build_oiia_cat_box(
    frames: list[bytes],
    enable_motor: bool = True,
    motor_port: str = "A",
    motor_speed: int = 40,
) -> KnexBox:
    """Build the KnexBox program synthesizing LCD animation, tones, and turntable spin."""
    box = KnexBox("OiiaOiiaCat")
    box.set_images(frames)

    _, notes = parse_rtttl(OIIA_RTTTL)

    with box.loop_forever():
        # Spin turntable motor in sync with the song
        if enable_motor:
            box.motor(motor_port, speed=motor_speed, direction="forward")

        # Play through each note of the melody while advancing TriLED and LCD
        colors = ["red", "yellow", "green", "yellow"]
        for idx, (freq, dur, _) in enumerate(notes):
            # Pulse TriLED to the beat
            box.set_output(0, colors[idx % len(colors)])

            # Display animation frame selector (0x0B image output)
            frame_idx = idx % len(frames)
            box.display_image(frame_idx)

            # Play buzzer note if audible
            if freq > 50:
                box.tone(freq, dur)
            else:
                box.wait(dur)

    return box


def play_terminal_preview(
    frames: Sequence[bytes],
    loops: int = 3,
    play_sound: bool = True,
) -> None:
    """Play the spinning cat animation in the terminal with synchronized audio."""
    _, notes = parse_rtttl(OIIA_RTTTL)

    # Prepare sound playback on Windows
    has_winsound = False
    if play_sound and sys.platform == "win32":
        try:
            import winsound
            has_winsound = True
        except ImportError:
            has_winsound = False

    print("\033[2J\033[H", end="")  # Clear screen
    print("=" * 66)
    print("       OIIA OIIA (Spinning Cat) - Live Terminal Preview")
    print("       Press Ctrl+C to stop.")
    print("=" * 66)
    time.sleep(1.0)

    total_frames = len(frames)
    frame_counter = 0

    try:
        for loop_idx in range(loops):
            for freq, dur, label in notes:
                # Render current animation frame
                frame = frames[frame_counter % total_frames]
                ascii_art = frame_to_ascii(frame, scale_x=2, border=True)

                # Cursor home to redraw in place without flicker
                sys.stdout.write("\033[H")
                sys.stdout.write(f"\033[36mLoop {loop_idx + 1}/{loops} | Note: {label:4s} ({freq:5.1f} Hz) | Frame: {frame_counter % total_frames + 1}/{total_frames}\033[0m\n")
                sys.stdout.write(ascii_art + "\n")
                sys.stdout.flush()

                frame_counter += 1

                # Sound playback
                if has_winsound and freq > 50:
                    dur_ms = max(20, int(dur * 1000))
                    try:
                        import winsound
                        winsound.Beep(int(freq), dur_ms)
                    except Exception:
                        time.sleep(dur)
                else:
                    time.sleep(dur)

        print("\n[Preview Finished] Finished playing OIIA OIIA cat!")
    except KeyboardInterrupt:
        print("\n[Stopped] Preview interrupted by user.")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Recreate the viral OIIA OIIA (Spinning Cat) meme with LCD graphics, sound, and turntable spin."
    )
    parser.add_argument("--preview", action="store_true", help="Play live terminal ASCII animation with sound")
    parser.add_argument("--no-sound", action="store_true", help="Disable PC sound in terminal preview")
    parser.add_argument("--loops", type=int, default=3, help="Number of preview loops (default: 3)")
    parser.add_argument("--steps", type=int, default=16, help="Number of 3D animation frames (default: 16)")
    parser.add_argument("--upload-slot", type=int, choices=range(0, 10), help="Upload compiled package to slot (0..9)")
    parser.add_argument("-o", "--output", type=Path, help="Export compiled .knexpackage JSON file")
    parser.add_argument("--no-motor", action="store_true", help="Disable turntable motor movement in Control Box code")

    args = parser.parse_args(argv)

    print("[OIIA] Generating 16-frame 3D rotating cat LCD graphic animation...")
    frames = generate_oiia_spinning_cat_animation(steps=args.steps)
    print(f"[OIIA] Generated {len(frames)} frames ({len(frames) * 1024} bytes image partition).")

    if args.preview:
        play_terminal_preview(frames, loops=args.loops, play_sound=not args.no_sound)

    print("[OIIA] Compiling KnexBox controller program with tone track and turntable rotation...")
    box = build_oiia_cat_box(frames, enable_motor=not args.no_motor)
    compiled = box.compile()
    print(f"[OK] Program compiled successfully: {compiled.control_program_length} bytes bytecode, {len(compiled.image_area)} bytes imageArea.")

    if args.output:
        import json
        manifest = compiled.to_manifest()
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
        print(f"[OK] Exported compiled package to {args.output}")

    if args.upload_slot is not None:
        print(f"[UPLOAD] Attempting upload to Slot {args.upload_slot}...")
        try:
            res = box.upload(slot=args.upload_slot)
            if res.success:
                print(f"[SUCCESS] Uploaded OIIA OIIA Spinning Cat to Slot {args.upload_slot}!")
            else:
                print(f"[ERROR] Upload failed: {res.message}", file=sys.stderr)
                return 1
        except Exception as err:
            print(f"[ERROR] Could not communicate with Control Box: {err}", file=sys.stderr)
            return 1

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
