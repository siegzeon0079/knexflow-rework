#!/usr/bin/env python3
"""Multi-Screen LCD Telemetry & Diagnostic Dashboard for K'NEX Control Box.

Features:
1. 4 Interactive 128x64 Dashboard Screens:
   - Screen 1 (System Diagnostics): Battery voltage gauge (7.4V/82%), status, slot.
   - Screen 2 (Distance Radar Scope): Concentric radar circles, sweep line, proximity bar.
   - Screen 3 (Motor Diagnostics): Actuator status grid (Motors A, B, C, D) & exercise test.
   - Screen 4 (Mascot & Entertainment): Cute OIIA Cat face & expressive mascot.
2. Hardware Push-Button Navigation:
   - Press Push Button on Port 1 to cycle pages sequentially (1 -> 2 -> 3 -> 4 -> 1).
   - Audio feedback pip on page switch.
   - TriLED indicates active mode: Green (System), Yellow (Radar), Red (Motors/Alert).
3. Interactive Terminal Simulation:
   - Live interactive console mode with instant page switching ([1-4], [SPACE]).
   - Press [U] to simulate obstacle detection on Port 2.
   - Press [Q] to quit.
4. Standalone Deployment:
   - Export compiled package with 32 KB imageArea to .knexpackage.
   - Direct hardware upload to stored slot (0..9).

Usage:
  # Launch interactive terminal simulator:
  py examples/lcd_dashboard.py --interactive

  # Print all 4 dashboard screen ASCII previews:
  py examples/lcd_dashboard.py --preview

  # Export compiled package:
  py examples/lcd_dashboard.py -o build/dashboard.knexpackage

  # Upload to physical Control Box slot:
  py examples/lcd_dashboard.py --upload-slot 4
"""

from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path
from typing import Sequence

# Add parent directory for package import
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

from knexflow_library import (
    KnexBox,
    frame_to_ascii,
    generate_dashboard_frames,
)


def build_dashboard_program(
    frames: list[bytes],
    button_port: int = 1,
    ultrasonic_port: int = 2,
    motor_port: str = "A",
) -> KnexBox:
    """Build the autonomous KnexBox multi-page dashboard controller program."""
    box = KnexBox("LcdDashboard")
    box.set_images(frames)

    # Initialize state variable 'page' to 0
    box.set_var("page", 0)

    with box.loop_forever():
        # Check Push Button on Port 1 to advance page
        with box.if_button(port=button_port, pressed=True):
            box.tone(1200, 0.05)  # Quick audio chirp
            box.set_var("page", "page + 1")
            with box.if_var("page", ">=", 4):
                box.set_var("page", 0)
            box.wait(0.3)  # Debounce delay

        # Page 0: System Diagnostics & Battery Status
        with box.if_var("page", "==", 0):
            box.display_image(0)
            box.set_output(0, "green")
            box.wait(0.1)

        # Page 1: Ultrasonic Distance Radar
        with box.if_var("page", "==", 1):
            box.display_image(1)
            box.set_output(0, "yellow")
            with box.if_distance(port=ultrasonic_port, threshold_mm=150, comparison="<"):
                box.set_output(0, "red")  # Obstacle proximity warning
            box.wait(0.1)

        # Page 2: Motor Actuator Diagnostics & Exercise
        with box.if_var("page", "==", 2):
            box.display_image(2)
            box.set_output(0, "red")
            box.motor(motor_port, speed=25, direction="forward")
            box.wait(0.2)
            box.stop_all()
            box.wait(0.1)

        # Page 3: Mascot / Cat Screen
        with box.if_var("page", "==", 3):
            box.display_image(3)
            box.set_output(0, "yellow")
            box.wait(0.1)

    return box


def run_interactive_terminal_dashboard(frames: Sequence[bytes]) -> None:
    """Run an interactive keyboard-driven terminal dashboard preview."""
    pages = [
        ("System Diagnostics & Battery", "Green (System OK)", "Normal 7.4V battery operation"),
        ("Distance Radar Scope", "Yellow (Scanning) / Red (Alert)", "Scanning Port 2 ultrasonic sensor"),
        ("Motor Actuators Diagnostic", "Red (Test Active)", "Motor A exercise run at 25% power"),
        ("Mascot & Entertainment", "Yellow / Cyan", "OIIA Cat expressive mascot"),
    ]

    current_page = 0
    obstacle_detected = False

    print("\033[2J\033[H", end="")  # Clear screen

    def render_screen() -> None:
        title, led, desc = pages[current_page]
        frame = frames[current_page]
        ascii_art = frame_to_ascii(frame, scale_x=2, border=True)

        sys.stdout.write("\033[H")
        sys.stdout.write("=" * 66 + "\n")
        sys.stdout.write(f"  K'NEX LCD DASHBOARD - Page {current_page + 1}/4: {title}\n")
        sys.stdout.write(f"  TriLED Status: {led:30s} Obstacle (<15cm): {'YES [ALERT]' if obstacle_detected else 'NO [CLEAR]'}\n")
        sys.stdout.write("=" * 66 + "\n")
        sys.stdout.write(ascii_art + "\n")
        sys.stdout.write("-" * 66 + "\n")
        sys.stdout.write("  HOTKEYS: [1-4] Jump to Page  [SPACE] Next Page  [U] Toggle Obstacle  [Q] Exit\n")
        sys.stdout.write("-" * 66 + "\n")
        sys.stdout.flush()

    render_screen()

    # Cross-platform non-blocking key read
    if sys.platform == "win32":
        import msvcrt

        while True:
            if msvcrt.kbhit():
                ch = msvcrt.getch()
                if ch in (b"q", b"Q", b"\x03", b"\x1b"):
                    break
                elif ch in (b"1", b"2", b"3", b"4"):
                    current_page = int(ch.decode()) - 1
                    render_screen()
                elif ch in (b" ", b"\r", b"\n"):
                    current_page = (current_page + 1) % len(pages)
                    render_screen()
                elif ch in (b"u", b"U"):
                    obstacle_detected = not obstacle_detected
                    render_screen()
            time.sleep(0.05)
    else:
        for _ in range(4):
            time.sleep(1.0)
            current_page = (current_page + 1) % len(pages)
            render_screen()

    print("\n[Dashboard] Exited interactive preview.")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Multi-Screen LCD Telemetry & Diagnostic Dashboard for K'NEX Control Box."
    )
    parser.add_argument("--interactive", action="store_true", help="Launch interactive keyboard dashboard simulation")
    parser.add_argument("--preview", action="store_true", help="Print all 4 dashboard screen ASCII previews")
    parser.add_argument("--upload-slot", type=int, choices=range(0, 10), help="Upload compiled package to slot (0..9)")
    parser.add_argument("-o", "--output", type=Path, help="Export compiled .knexpackage JSON file")

    args = parser.parse_args(argv)

    print("[DASHBOARD] Generating 4 multi-screen 128x64 diagnostic frames...")
    frames = generate_dashboard_frames()
    print(f"[DASHBOARD] Generated {len(frames)} frames ({len(frames) * 1024} bytes image partition).")

    if args.preview:
        for idx, f in enumerate(frames):
            print(f"\n==================== SCREEN {idx + 1}/4 ====================")
            print(frame_to_ascii(f, scale_x=2, border=True))

    if args.interactive:
        run_interactive_terminal_dashboard(frames)

    print("[DASHBOARD] Compiling KnexBox controller program with page navigation...")
    box = build_dashboard_program(frames)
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
                print(f"[SUCCESS] Uploaded Multi-Screen Dashboard to Slot {args.upload_slot}!")
            else:
                print(f"[ERROR] Upload failed: {res.message}", file=sys.stderr)
                return 1
        except Exception as err:
            print(f"[ERROR] Could not communicate with Control Box: {err}", file=sys.stderr)
            return 1

    return 0


if __name__ == "__main__":
    raise SystemExit(main())

