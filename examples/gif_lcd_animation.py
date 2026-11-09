#!/usr/bin/env python3
"""Animated GIF to 128x64 LCD Converter & Player for K'NEX Control Box.

This script converts any animated GIF (or image file) into the K'NEX Control Box's
native 1,024-byte monochrome bitmap layout, packs it into the 32 KB imageArea,
and compiles an autonomous playback loop using Opcode 0x0B (OUTPUT_IMAGE).

Features:
- Auto-resizes and centers to 128x64 while preserving aspect ratio
- Floyd-Steinberg dithering for smooth gradients on 1-bit LCD
- Unicode terminal ASCII art preview
- Direct USB HID upload to physical controller slot (0-9)

Usage:
    # 1. Generate & preview built-in animated robot eyes:
    python examples/gif_lcd_animation.py --preview

    # 2. Convert and preview an external GIF:
    python examples/gif_lcd_animation.py --gif my_animation.gif --preview

    # 3. Disassemble the compiled bytecode:
    python examples/gif_lcd_animation.py --disasm

    # 4. Upload to Control Box Slot 2 and run autonomously:
    python examples/gif_lcd_animation.py --upload-slot 2
"""

from __future__ import annotations

import argparse
import sys
import tempfile
from pathlib import Path

# Add project python directory to path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

import knexflow_library as library
from knexflow_library.box import KnexBox
from knexflow_library.image import (
    FRAME_BYTES,
    convert_gif_to_frames,
    draw_circle,
    draw_rectangle,
    frame_to_ascii,
    generate_radar_sweep_animation,
    generate_robot_eyes_animation,
)


def create_demo_animated_gif(path: Path) -> Path:
    """Create a sample 8-frame animated bouncing ball GIF."""
    try:
        from PIL import Image, ImageDraw
    except ImportError as e:
        raise RuntimeError("Pillow is required. Install with: pip install pillow") from e

    frames: list[Image.Image] = []
    w, h = 128, 64
    ball_r = 10

    # 8 frames of a ball bouncing across the screen
    positions = [
        (16, 44),
        (32, 24),
        (48, 12),
        (64, 24),
        (80, 44),
        (96, 52),
        (112, 44),
        (64, 30),
    ]

    for cx, cy in positions:
        im = Image.new("RGB", (w, h), (255, 255, 255))
        draw = ImageDraw.Draw(im)
        # Ground line
        draw.line([(0, 60), (127, 60)], fill=(0, 0, 0), width=2)
        # Bouncing ball
        draw.ellipse([(cx - ball_r, cy - ball_r), (cx + ball_r, cy + ball_r)], fill=(0, 0, 0))
        # Text label
        draw.text((8, 6), "K'NEX ANIM", fill=(0, 0, 0))
        frames.append(im)

    frames[0].save(
        path,
        save_all=True,
        append_images=frames[1:],
        duration=120,
        loop=0,
    )
    return path


def main() -> None:
    parser = argparse.ArgumentParser(description="K'NEX 128x64 LCD GIF Animator")
    parser.add_argument("--gif", type=Path, help="Path to animated GIF or image to convert")
    parser.add_argument("--preset", choices=["eyes", "radar", "bounce"], default="eyes", help="Built-in animation preset (default: eyes)")
    parser.add_argument("--fps", type=float, default=8.0, help="Playback frame rate in fps (default: 8.0)")
    parser.add_argument("--preview", action="store_true", help="Print Unicode terminal ASCII preview of each frame")
    parser.add_argument("--disasm", action="store_true", help="Disassemble compiled program bytecode")
    parser.add_argument("--upload-slot", type=int, choices=range(0, 10), help="Upload directly to Control Box slot")
    parser.add_argument("-o", "--output", type=Path, help="Export compiled .knexpackage JSON file")
    args = parser.parse_args()

    box = KnexBox("LcdGifPlayer")
    delay = 1.0 / max(0.1, args.fps)

    if args.gif:
        print(f"[GIF] Converting '{args.gif.name}' to 128x64 monochrome frames...")
        frames = box.load_gif(args.gif, max_frames=32, dither=True)
    elif args.preset == "bounce":
        with tempfile.NamedTemporaryFile(suffix=".gif", delete=False) as tmp:
            tmp_path = Path(tmp.name)
        create_demo_animated_gif(tmp_path)
        print(f"[GIF] Generated sample bouncing ball animation...")
        frames = box.load_gif(tmp_path, max_frames=32, dither=False)
    elif args.preset == "radar":
        print(f"[PRESET] Generating 16-frame radar sweep animation...")
        frames = box.generate_procedural_animation("radar")
    else:  # eyes
        print(f"[PRESET] Generating 10-frame expressive robot eyes animation...")
        frames = box.generate_procedural_animation("eyes")

    print(f"[INFO] Loaded {len(frames)} bitmap frame(s) ({len(frames) * FRAME_BYTES} bytes of 32 KB imageArea)")

    # Display preview if requested
    if args.preview:
        print("\n" + "=" * 66)
        print("TERMINAL PREVIEW (128x64 LCD Monochrome):")
        print("=" * 66)
        for idx, f in enumerate(frames):
            print(f"\n--- Frame {idx + 1} / {len(frames)} ---")
            print(frame_to_ascii(f, scale_x=2, border=True))

    # Build continuous autonomous animation loop
    with box.loop_forever():
        box.play_animation(start_frame=0, end_frame=len(frames) - 1, frame_duration=delay)

    # Disassembly
    if args.disasm:
        print("\n" + "=" * 66)
        print("BYTECODE DISASSEMBLY:")
        print("=" * 66)
        print(box.disassemble())
        return

    # Export compiled package
    compiled = box.compile()
    if args.output:
        import json
        manifest = compiled.to_manifest()
        args.output.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
        print(f"\n[OK] Exported compiled package to {args.output}")

    # Upload to physical slot
    if args.upload_slot is not None:
        print(f"\n[UPLOAD] Checking Control Box status...")
        status = library.probe_controller(timeout_sec=1.5)
        if not status.connected:
            print("[ERROR] Control Box not detected over USB HID.")
            print("Troubleshoot: Ensure USB cable is connected and press any key on the keypad to wake.")
            sys.exit(1)

        try:
            result = box.upload(slot=args.upload_slot)
            if result.verified:
                print(f"[SUCCESS] Program '{result.program_name}' with {len(frames)} animation frames uploaded and verified in Slot {result.slot}!")
                print("Select Slot", args.upload_slot, "on the Control Box to watch the animation!")
        except Exception as err:
            print(f"[ERROR] Upload failed: {err}")
            sys.exit(1)
        return

    print(f"\n[OK] Program compiled successfully!")
    print(f"  Program Name:  {compiled.name}")
    print(f"  Bytecode Size: {compiled.control_program_length} bytes")
    print(f"  Image Area:    {compiled.image_length} / 32768 bytes ({len(frames)} frames)")
    print(f"\nTry running:")
    print(f"  python examples/gif_lcd_animation.py --preview")
    print(f"  python examples/gif_lcd_animation.py --preset radar --preview")
    print(f"  python examples/gif_lcd_animation.py --preset bounce --preview")
    print(f"  python examples/gif_lcd_animation.py --upload-slot 2")


if __name__ == "__main__":
    main()

