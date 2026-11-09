#!/usr/bin/env python3
"""Hardware Precision Stopwatch & Reaction Time Benchmark for K'NEX Control Box.

Features:
1. Hardware Precision Timing:
   - Uses PIC microcontroller RPN token 0x06 0xFA (elapsed_time()) for
     sub-millisecond runtime time measurement and benchmark calculation.
   - Uses PIC onboard PRNG token 0x06 0xFB (random()) for unpredictable
     2.0 to 4.5 second delay intervals to prevent anticipation.
2. Anti-Cheating False Start Detection:
   - Pressing the push button on Port 1 before the green light triggers
     a foul alert: low penalty buzzer buzz, red LED flash, and round reset.
3. Audio/Visual Reaction Challenge:
   - Ready Screen: Stopwatch icon on 128x64 LCD, Red TriLED armed.
   - GO! Signal: Instant switch to Green TriLED, 1760 Hz high audio chirp,
     and lightning bolt graphic on 128x64 LCD.
   - Record & Rating: Personal best tracking, victory fanfare on new record.
4. Interactive Terminal Simulation:
   - Playable in terminal console with [SPACE] button, sub-millisecond
     perf_counter timing, live ASCII block graphics, and real PC audio!
5. Direct Deployment:
   - Compiles to native bytecode and uploads directly to stored slots.

Usage:
  # Play interactive reaction benchmark on PC:
  py examples/reaction_stopwatch.py --interactive

  # Preview the 4 LCD reaction graphic frames:
  py examples/reaction_stopwatch.py --preview

  # Export compiled .knexpackage:
  py examples/reaction_stopwatch.py -o build/reaction_stopwatch.knexpackage

  # Upload to hardware Control Box slot:
  py examples/reaction_stopwatch.py --upload-slot 5
"""

from __future__ import annotations

import argparse
import random
import sys
import time
from pathlib import Path
from typing import Sequence

# Add parent directory for package import
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

from knexflow_library import (
    KnexBox,
    frame_to_ascii,
    generate_reaction_timer_frames,
)


def build_reaction_benchmark_program(
    frames: list[bytes],
    button_port: int = 1,
) -> KnexBox:
    """Build the autonomous KnexBox reaction benchmark controller program."""
    box = KnexBox("ReactionBench")
    box.set_images(frames)

    # State variables
    # state: 0 = arming, 1 = waiting for green (detecting foul), 2 = measuring reaction
    box.set_var("state", 0)
    box.set_var("t_target", 0)
    box.set_var("t_go", 0)
    box.set_var("t_react", 0)
    box.set_var("best_t", 99.0)

    with box.loop_forever():
        # State 0: Armed, calculate randomized target time and show Ready screen
        with box.if_var("state", "==", 0):
            box.display_image(0)  # Ready screen (Stopwatch icon)
            box.set_output(0, "red")
            box.set_var("t_target", "elapsed_time() + (2.0 + (random() * 2.5))")
            box.set_var("state", 1)

        # State 1: Delay countdown - monitor for false start!
        with box.if_var("state", "==", 1):
            with box.if_button(button_port, True):
                # False start penalty!
                box.display_image(3)  # False start screen (X mark)
                box.set_output(0, "red")
                box.tone(220, 0.35)  # Low foul buzz
                box.wait(1.5)
                box.set_var("state", 0)

            with box.if_var("state", "==", 1):
                with box.if_condition("elapsed_time() >= t_target"):
                    # Green light signal - GO!
                    box.display_image(1)  # GO! screen (Lightning bolt)
                    box.set_output(0, "green")
                    box.tone(1760, 0.05)  # High start chirp
                    box.set_var("t_go", "elapsed_time()")
                    box.set_var("state", 2)

        # State 2: Measuring player reaction time
        with box.if_var("state", "==", 2):
            with box.if_button(button_port, True):
                box.set_var("t_react", "elapsed_time() - t_go")
                box.display_image(2)  # Results screen
                box.set_output(0, "yellow")
                box.tone(1000, 0.08)

                # Check if new personal best
                with box.if_condition("t_react < best_t"):
                    box.set_var("best_t", "t_react")
                    box.set_output(0, "green")
                    box.tone(2000, 0.2)  # High victory chime

                box.wait(3.5)  # Allow player to view results
                box.set_var("state", 0)  # Next round

    return box


def run_interactive_terminal_benchmark(frames: Sequence[bytes], rounds: int = 5) -> None:
    """Run an interactive keyboard-driven reaction benchmark in the terminal."""
    has_winsound = False
    if sys.platform == "win32":
        try:
            import winsound
            has_winsound = True
        except ImportError:
            has_winsound = False

    def beep(freq: int, dur_ms: int) -> None:
        if has_winsound:
            try:
                import winsound
                winsound.Beep(freq, dur_ms)
            except Exception:
                pass

    print("\033[2J\033[H", end="")
    print("=" * 66)
    print("   K'NEX PRECISION REACTION BENCHMARK & STOPWATCH")
    print("   Rules: Wait for GREEN LIGHT, then press [SPACE] immediately!")
    print("   Pressing early triggers a FALSE START penalty.")
    print("=" * 66)
    print("\nPress [ENTER] to start benchmark...")
    try:
        input()
    except (KeyboardInterrupt, EOFError):
        return

    scores: list[float] = []

    if sys.platform == "win32":
        import msvcrt

        def drain_keys() -> None:
            while msvcrt.kbhit():
                msvcrt.getch()

        def wait_key_press(timeout: float | None = None) -> bool:
            start = time.perf_counter()
            while True:
                if msvcrt.kbhit():
                    ch = msvcrt.getch()
                    if ch in (b"q", b"Q", b"\x03"):
                        raise KeyboardInterrupt
                    return True
                if timeout is not None and (time.perf_counter() - start) >= timeout:
                    return False
                time.sleep(0.001)

    for r in range(1, rounds + 1):
        print("\033[2J\033[H", end="")
        best_str = f"{min(scores):.3f} s" if scores else "--"
        print(f"=== ROUND {r}/{rounds} | Current Best: {best_str} ===")
        print("\033[31m[RED LIGHT] GET READY... WAIT FOR GREEN!\033[0m\n")
        print(frame_to_ascii(frames[0], scale_x=2, border=True))

        delay = random.uniform(2.0, 4.5)
        drain_keys()

        # Monitor for false start
        if wait_key_press(timeout=delay):
            # False start!
            beep(250, 400)
            print("\033[2J\033[H", end="")
            print(f"=== ROUND {r}/{rounds} | Current Best: {best_str} ===")
            print("\033[41;37m !! FALSE START / FOUL !! \033[0m Too early! +1.000s penalty.\n")
            print(frame_to_ascii(frames[3], scale_x=2, border=True))
            scores.append(1.0)
            time.sleep(2.0)
            continue

        # GREEN LIGHT - GO!
        t_go = time.perf_counter()
        beep(1760, 50)
        print("\033[2J\033[H", end="")
        print(f"=== ROUND {r}/{rounds} | Current Best: {best_str} ===")
        print("\033[42;30m >> GREEN LIGHT - PRESS [SPACE] NOW!! << \033[0m\n")
        print(frame_to_ascii(frames[1], scale_x=2, border=True))

        drain_keys()
        wait_key_press()
        reaction_sec = time.perf_counter() - t_go
        scores.append(reaction_sec)

        # Rating
        if reaction_sec < 0.200:
            rating = "⚡ SUPERHUMAN / ESPORTS TIER"
            beep(2200, 150)
            color = "\033[32m"
        elif reaction_sec < 0.275:
            rating = "🏎️  VERY FAST REFLEXES"
            beep(1500, 100)
            color = "\033[36m"
        elif reaction_sec < 0.350:
            rating = "👍 AVERAGE HUMAN SPEED"
            beep(1000, 100)
            color = "\033[33m"
        else:
            rating = "🐢 A BIT SLOW - TRY AGAIN!"
            beep(600, 100)
            color = "\033[35m"

        print("\033[2J\033[H", end="")
        print(f"=== ROUND {r}/{rounds} RESULTS ===")
        print(f"Reaction Time: {color}{reaction_sec * 1000:.1f} ms  ({reaction_sec:.3f} s)\033[0m")
        print(f"Rating:        {rating}\n")
        print(frame_to_ascii(frames[2], scale_x=2, border=True))
        time.sleep(2.5)

    print("\n" + "=" * 66)
    print("               BENCHMARK FINAL SUMMARY")
    print("=" * 66)
    valid_scores = [s for s in scores if s < 0.99]
    if valid_scores:
        avg_score = sum(valid_scores) / len(valid_scores)
        best_score = min(valid_scores)
        print(f"  Best Reaction Time:    {best_score * 1000:.1f} ms ({best_score:.3f} s)")
        print(f"  Average Reaction Time: {avg_score * 1000:.1f} ms ({avg_score:.3f} s)")
    else:
        print("  All rounds were false starts!")
    print("=" * 66)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Hardware Precision Stopwatch & Reaction Time Benchmark for K'NEX Control Box."
    )
    parser.add_argument("--interactive", action="store_true", help="Launch interactive keyboard benchmark on PC")
    parser.add_argument("--preview", action="store_true", help="Print all 4 reaction screen ASCII previews")
    parser.add_argument("--rounds", type=int, default=5, help="Number of interactive rounds (default: 5)")
    parser.add_argument("--upload-slot", type=int, choices=range(0, 10), help="Upload compiled package to slot (0..9)")
    parser.add_argument("-o", "--output", type=Path, help="Export compiled .knexpackage JSON file")

    args = parser.parse_args(argv)

    print("[BENCHMARK] Generating 4 multi-screen 128x64 reaction frames...")
    frames = generate_reaction_timer_frames()
    print(f"[BENCHMARK] Generated {len(frames)} frames ({len(frames) * 1024} bytes image partition).")

    if args.preview:
        for idx, f in enumerate(frames):
            print(f"\n==================== SCREEN {idx + 1}/4 ====================")
            print(frame_to_ascii(f, scale_x=2, border=True))

    if args.interactive:
        run_interactive_terminal_benchmark(frames, rounds=args.rounds)

    print("[BENCHMARK] Compiling KnexBox controller program with precision elapsed_time()...")
    box = build_reaction_benchmark_program(frames)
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
                print(f"[SUCCESS] Uploaded Reaction Benchmark to Slot {args.upload_slot}!")
            else:
                print(f"[ERROR] Upload failed: {res.message}", file=sys.stderr)
                return 1
        except Exception as err:
            print(f"[ERROR] Could not communicate with Control Box: {err}", file=sys.stderr)
            return 1

    return 0


if __name__ == "__main__":
    raise SystemExit(main())

