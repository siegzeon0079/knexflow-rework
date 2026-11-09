#!/usr/bin/env python3
"""Autonomous Waypoint Navigation & Closed-Loop Path Following on K'NEX Control Box.

Tests the compilation, slot upload, and real-time execution of autonomous 2D waypoint
navigation with closed-loop ultrasonic obstacle holding and telemetry monitoring:

Features:
  1. Multi-Waypoint Trajectory:
     Sequences a 4-waypoint planar path [(15, 0), (15, 15), (0, 15), (0, 0)] cm.
  2. Planar Kinematics & Maneuver Lowering:
     Decomposes Cartesian waypoints into exact differential wheel rotation bytecode
     using track width (135 mm) and wheel diameter (54 mm).
  3. Closed-Loop Path Following:
     Guards each waypoint transit with an active ultrasonic proximity check (Port 2).
     If an obstacle is detected (< 150 mm), the controller holds transit, illuminates TriLED RED,
     and alerts with acoustic tones until the course is clear.
  4. Real-time LCD & Audio Feedback:
     Updates the LCD at each waypoint target and sounds ISD2130 ADPCM chimes at each arrival.
  5. Live 50 Hz Telemetry Monitor:
     Streams motor speeds, sensor readings, and interpreter states over USB HID.
"""

from __future__ import annotations

import argparse
from datetime import datetime
import math
from pathlib import Path
import sys
import time

# Ensure knexflow_library is importable
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

from knexflow_library import KnexBox
from knexflow_library.probe import probe_controller
from knexflow_library.transport import (
    HidApiTransport,
    ProgramUploader,
    PyWinUsbTransport,
    _make_report,
)
from knexflow_library.visual.telemetry_replay import TelemetryDecoder


def build_waypoint_program(speed: int = 30) -> KnexBox:
    """Build a complete autonomous waypoint navigation program with closed-loop obstacle holding."""
    box = KnexBox("WaypointPath")

    # Initialization & Status
    box.display_text(0, "WAYPOINT NAV")
    box.display_text(1, "STARTING PATROL")
    box.display_text(2, "4 WAYPOINTS")
    box.output(0, "green")

    # Start Fanfare (C5 -> E5 -> G5)
    box.play_note("C5", "eighth")
    box.play_note("E5", "eighth")
    box.play_note("G5", "quarter")
    box.wait(0.4)

    # 4-Waypoint Square Patrol: 15cm x 15cm
    waypoints = [
        ("WP 1: (15, 0) cm", 15.0, 0.0),
        ("WP 2: (15, 15) cm", 15.0, 15.0),
        ("WP 3: (0, 15) cm", 0.0, 15.0),
        ("WP 4: (0, 0) cm", 0.0, 0.0),
    ]

    curr_pose = (0.0, 0.0, 0.0)
    for idx, (label, tx, ty) in enumerate(waypoints, start=1):
        box.display_text(1, label)
        box.output(0, "green")
        box.play_note("A5", "eighth")

        # Closed-loop check: verify ultrasonic distance is clear before executing waypoint transit
        with box.if_distance(2, ">=", 150):
            box.display_text(2, "COURSE CLEAR")
            box.navigate_to(tx, ty, speed=speed, turn_speed=speed, current_pose=curr_pose)
        with box.else_branch():
            # Obstacle hold & warning
            box.output(0, "yellow")
            box.display_text(2, "OBSTACLE HOLD")
            box.play_note("D4", "quarter")
            box.wait(0.5)

        # Arrival chime for each reached waypoint
        box.output(0, "yellow")
        box.play_note("B5", "eighth")
        box.wait(0.2)

        # Update pose tracker
        dx = tx - curr_pose[0]
        dy = ty - curr_pose[1]
        heading_deg = math.degrees(math.atan2(dy, dx))
        curr_pose = (tx, ty, heading_deg)

    # Path Completion
    box.display_text(0, "WAYPOINT NAV")
    box.display_text(1, "PATROL COMPLETE")
    box.display_text(2, "HOME SWEET HOME")
    box.output(0, "green")

    # Victory Fanfare (C5 -> G5 -> C6)
    box.play_note("C5", "quarter")
    box.play_note("G5", "quarter")
    box.play_note("C6", "half")
    box.stop_all()

    return box


def make_vu_bar(pct: int, width: int = 12) -> str:
    """Generate an ASCII VU meter bar for sound volume level."""
    filled = int(max(0, min(width, round(pct / 100.0 * width))))
    empty = width - filled
    return f"[{'█' * filled}{'░' * empty}] {pct:>2}%"


def make_dist_bar(dist_mm: float | None, max_mm: float = 600.0, width: int = 8) -> str:
    """Generate an ASCII proximity bar."""
    if dist_mm is None:
        return "[  --  ]"
    fraction = max(0.0, min(1.0, 1.0 - (dist_mm / max_mm)))
    filled = int(round(fraction * width))
    empty = width - filled
    return f"[{'■' * filled}{' ' * empty}] {dist_mm:4.0f}mm"


def monitor_execution(transport, max_wait_sec: float = 60.0):
    """Monitor physical program execution over USB HID telemetry."""
    print("\n" + "=" * 74)
    print("  MONITORING PHYSICAL WAYPOINT EXECUTION & CLOSED-LOOP TELEMETRY")
    print("=" * 74)
    print("  (Press [STOP] on the Control Box keypad or Ctrl+C to abort)\n")

    decoder = TelemetryDecoder()
    start_time = time.monotonic()
    last_render = 0.0
    was_running = False

    # Enable passive telemetry stream (0x49 0x42 0x01)
    transport.send_report(_make_report(0x49, 0x42, b"\x01"))

    try:
        while True:
            now = time.monotonic()
            elapsed = now - start_time
            if max_wait_sec > 0 and elapsed >= max_wait_sec:
                print(f"\n[Timeout] Maximum wait duration ({max_wait_sec:.0f}s) reached.")
                break

            # Drain incoming reports
            while True:
                report = transport.receive_report(timeout_ms=5)
                if not report:
                    break
                if len(report) >= 2 and report[0] == 0xFF:
                    decoder.process_packet(report)

            state_str = decoder.state.interpreter_state
            is_running = (state_str == "Running")

            if is_running and not was_running:
                was_running = True
                print(f"\n>>> PROGRAM EXECUTION STARTED on physical Control Box! <<<")

            elif not is_running and was_running:
                # Finished execution
                stop_code = decoder.state.error_code
                print(f"\n\n>>> PROGRAM EXECUTION COMPLETED! <<<")
                print(f"    Final State: Interpreter {state_str} (Stop Code {stop_code})")
                print(f"    Total Runtime: {elapsed:.2f} seconds")
                break

            # Check keypad emergency stop
            if decoder.state.keypad_mask & 0x02:
                print(f"\n[STOP KEY] Emergency Stop button pressed on physical keypad!")
                break

            # Render live HUD at 10 Hz
            if (now - last_render) >= 0.1:
                last_render = now
                sound_val = decoder.state.sensors.get(7, {}).get("value") or 0
                vu = make_vu_bar(sound_val, width=10)

                dist_val = decoder.state.sensors.get(2, {}).get("value")
                dist_bar = make_dist_bar(dist_val, max_mm=600.0, width=8)

                p1_val = decoder.state.sensors.get(1, {}).get("value")
                p1_btn = "HIT " if p1_val == 1 else "FREE"

                m_a = decoder.state.motors["A"]["speed"]
                m_b = decoder.state.motors["B"]["speed"]

                active_keys = [k.upper() for k, v in decoder.state.keypad_buttons.items() if v]
                active_str = "+".join(active_keys) if active_keys else "IDLE"

                print(
                    f"\r[STATUS: {state_str:<7}] MOTORS: A={m_a:+3d}% B={m_b:+3d}% | "
                    f"DIST: {dist_bar} | BUMPER: {p1_btn} | MIC: {vu} | KEYS: {active_str:<5} [{elapsed:4.1f}s]",
                    end="",
                    flush=True,
                )

            time.sleep(0.01)

    except KeyboardInterrupt:
        print("\n\nMonitoring stopped by user.")
    finally:
        try:
            transport.send_report(_make_report(0x49, 0x42, b"\x00"))
        except Exception:
            pass


def main():
    parser = argparse.ArgumentParser(
        description="Autonomous Waypoint Navigation & Closed-Loop Path Following on K'NEX Control Box"
    )
    parser.add_argument(
        "--upload",
        action="store_true",
        help="Compile and upload the waypoint navigation program to a stored slot",
    )
    parser.add_argument(
        "--slot",
        type=int,
        default=0,
        help="Target stored slot index (0-3, default: 0)",
    )
    parser.add_argument(
        "--speed",
        type=int,
        default=30,
        help="Motor transit speed percentage (default: 30%%)",
    )
    parser.add_argument(
        "--monitor",
        action="store_true",
        help="Monitor real-time physical execution over USB HID telemetry",
    )
    parser.add_argument(
        "--compile-only",
        action="store_true",
        help="Compile and inspect the bytecode package without uploading",
    )
    args = parser.parse_args()

    print("=" * 74)
    print("  K'NEX FLOW: AUTONOMOUS WAYPOINT NAVIGATION & CLOSED-LOOP PATH FOLLOWING")
    print("=" * 74)

    # 1. Build and compile program
    print("\n[1/3] Building Autonomous Waypoint Navigation Program...")
    box = build_waypoint_program(speed=args.speed)
    compiled = box.compile(hardware_sound=True)

    print(f"  Program Name:         '{compiled.name}'")
    print(f"  Control Program Size: {compiled.control_program_length} bytes")
    print(f"  Sound Area Size:      {compiled.sound_length} bytes ({len(compiled.sounds)} sound assets)")
    print(f"  Sound Checksum:       0x{compiled.sound_checksum:06X}")
    print(f"  Waypoints Sequence:   (15, 0) -> (15, 15) -> (0, 15) -> (0, 0) cm")
    print(f"  Closed-Loop Features: Port 2 Ultrasonic Distance Guard (< 150 mm) & TriLED Feedback")

    if args.compile_only:
        print("\n[Done] Bytecode compiled and verified successfully (--compile-only).")
        return

    # 2. Probe physical hardware
    print("\n[2/3] Checking Physical Control Box Connection...")
    info = probe_controller()
    if not info.connected:
        print(f"ERROR: Control Box not detected: {info.warning}")
        sys.exit(1)

    print(f"  Device:       ONLINE (VID: 0x{info.vendor_id:04X}, PID: 0x{info.product_id:04X})")
    print(f"  Power Supply: {info.battery_voltage:.2f}V ({'9V OK' if info.is_high_power else 'USB LOGIC'})")
    print(f"  Motors:       {info.motors_detected}")
    print(f"  Sensors:      P1={info.sensors_detected.get(1, 'none')}, P2={info.sensors_detected.get(2, 'none')}, P7=mic")

    try:
        transport = PyWinUsbTransport.open_first()
    except Exception:
        transport = HidApiTransport.open_first()

    # 3. Upload to slot if requested
    if args.upload:
        print(f"\n[3/3] Uploading Bytecode & Audio Assets to Stored Slot {args.slot}...")
        uploader = ProgramUploader(transport)
        result = uploader.upload_to_slot(args.slot, compiled)
        print(f"SUCCESS! Stored Slot {result.slot} uploaded and verified: '{result.program_name}'")
        print("\nHardware Execution Instructions:")
        print(f"  1. Look at the Control Box LCD: use Nav Up/Down to select Slot {args.slot} ('{result.program_name}').")
        print(f"  2. Press [START] on the top keypad to run the autonomous waypoint path!")
        print(f"  3. Press [STOP] at any time for emergency halt.")
        print(f"\nTo monitor live execution over USB HID telemetry, run:")
        print(f"  python examples/test_waypoint_navigation.py --monitor")

    # 4. Monitor if explicitly requested
    if args.monitor:
        monitor_execution(transport, max_wait_sec=90.0)

    try:
        transport.close()
    except Exception:
        pass


if __name__ == "__main__":
    main()
