#!/usr/bin/env python3
"""Hardware Verification & Demonstration for Milestone 40:
Autonomous Waypoint Patrol with Closed-Loop Action 4 Homing.

Features:
  1. Phase 98.1: Odometry Origin Calibration (Action 4 Homing Reset):
     Issues Motor Action 4 (RotationsResetPosition) with speed=0 and param=0.0
     to tare motor encoder/quadrature counter origins before patrol departure.
  2. Phase 98.2: Differential Waypoint Mission:
     Plans a multi-loop closed-loop navigation mission combining:
       - 4-waypoint planar coordinates: (15, 0) -> (15, 15) -> (0, 15) -> (0, 0) cm
       - Ultrasonic obstacle collision safety hold (Port 2, threshold 150 mm)
       - Real-time multi-line LCD status reporting
       - ISD2130 ADPCM sound cues for start, waypoint arrival, and completion
       - Automatic origin homing reset between loops
  3. Physical Hardware Execution:
     Can upload to a stored slot (default: Slot 0) or verify via live telemetry.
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

from knexflow_library.navigation import AutonomousNavigator, NavigationStatus, Waypoint
from knexflow_library.probe import probe_controller
from knexflow_library.transport import (
    DemuxedTransport,
    HidApiTransport,
    ProgramUploader,
    PyWinUsbTransport,
    _make_report,
)
from knexflow_library.visual.telemetry_replay import TelemetryDecoder


def run_patrol_verification(
    slot: int = 0,
    loops: int = 1,
    speed: int = 30,
    upload: bool = True,
    timeout_sec: float = 60.0,
):
    print("=" * 74)
    print("  K'NEX AUTONOMOUS WAYPOINT PATROL WITH ACTION 4 HOMING (MILESTONE 40)")
    print("=" * 74)

    # 1. Hardware probe & safety preflight
    info = probe_controller()
    if not info.connected:
        print(f"ERROR: Control Box not connected: {info.warning}")
        sys.exit(1)

    print(f"  Device:       ONLINE (VID: 0x{info.vendor_id:04X}, PID: 0x{info.product_id:04X})")
    print(f"  Power Supply: {info.battery_voltage:.2f}V ({'9V HIGH POWER OK' if info.is_high_power else 'USB LOGIC'})")
    print(f"  Motors Found: {info.motors_detected}")
    print(f"  Target Slot:  Slot {slot}")
    print(f"  Patrol Loops: {loops}")
    print("-" * 74)

    # 2. Phase 98.1: Test Action 4 Odometry Origin Calibration over USB HID
    print("\n[PHASE 98.1] Testing Action 4 Zero-Speed Origin Calibration (RotationsResetPosition)...")
    try:
        raw_transport = PyWinUsbTransport.open_first()
    except Exception:
        raw_transport = HidApiTransport.open_first()

    demuxed = DemuxedTransport(raw_transport)
    demuxed.start()

    # Define 4-waypoint patrol route (15cm x 15cm square)
    wps = [
        (15.0, 0.0),
        (15.0, 15.0),
        (0.0, 15.0),
        (0.0, 0.0),
    ]
    navigator = AutonomousNavigator(
        waypoints=wps,
        left_motor="A",
        right_motor="B",
        wheel_diameter_m=0.054,
        track_width_m=0.135,
        obstacle_threshold_m=0.15,
        loop_count=loops,
        auto_homing_reset=True,
    )

    try:
        # Build and send Action 4 homing report
        report = navigator.calibrate_origin(demuxed, timeout_ms=500)
        print(f"  Transmitted Action 4 Homing Report: {report[:14].hex(' ')}")
        resp = demuxed.receive_report(timeout_ms=500)
        if resp and len(resp) >= 2 and resp[1] == 0x4F:
            print(f"  >>> PASS: Controller ACKed Action 4 Homing Reset: {resp[:8].hex(' ')}")
        else:
            print(f"  Note: ACK: {resp[:8].hex(' ') if resp else 'No explicit ACK'}")
    finally:
        demuxed.close()

    # 3. Phase 98.2: Synthesize and Compile Embedded Program
    print("\n[PHASE 98.2] Synthesizing Autonomous Patrol Program with Closed-Loop Guards...")
    box = navigator.generate_box_program(
        program_name="PatrolHoming",
        loop_count=loops,
        speed=speed,
        turn_speed=speed,
        obstacle_threshold_mm=150.0,
        wait_button=False,
    )

    print("  Compiling Program & Audio Assets...")
    compiled = box.compile()
    print(f"  Compiled Successfully: {compiled.control_program_length} bytes Control Program")
    print(f"  Motor Requirements:    {compiled.metadata.get('motorPorts', [])}")
    print(f"  Sensor Requirements:   {compiled.metadata.get('sensorPorts', [])}")
    print(f"  Sound Area Size:       {compiled.sound_length} bytes")

    if not upload:
        print("\nUpload skipped (--no-upload specified). Verification complete.")
        return

    # 4. Upload Program into Controller Stored Slot
    print(f"\n[Uploading Program to Stored Slot {slot}]...")
    try:
        transport = PyWinUsbTransport.open_first()
    except Exception:
        transport = HidApiTransport.open_first()

    try:
        uploader = ProgramUploader(transport)
        result = uploader.upload_to_slot(slot, compiled)
        print(f"  >>> Upload SUCCESS: Slot {result.slot} verified ('{result.program_name}')")
    finally:
        transport.close()

    # 5. Monitor Live Telemetry
    print("\n" + "=" * 74)
    print(f"  SLOT {slot} READY FOR EXECUTION")
    print("=" * 74)
    print("  1. Look at the Control Box LCD: select Slot 0 ('PatrolHoming').")
    print("  2. Press [START] on the top keypad to run the patrol.")
    print("  3. Monitoring live 50 Hz telemetry now (Press Ctrl+C to stop)...\n")

    try:
        raw_transport = PyWinUsbTransport.open_first()
    except Exception:
        raw_transport = HidApiTransport.open_first()

    demuxed = DemuxedTransport(raw_transport)
    decoder = TelemetryDecoder()
    demuxed.add_telemetry_callback(decoder.process_packet)
    demuxed.start()

    try:
        # Enable live telemetry stream
        demuxed.send_report(_make_report(0x49, 0x42, b"\x01"))
        start_time = time.monotonic()
        was_running = False

        while True:
            now = time.monotonic()
            elapsed = now - start_time
            if elapsed > timeout_sec:
                print(f"\n[Timeout] Waited {timeout_sec:.1f}s.")
                break

            state = decoder.state.interpreter_state
            if state == "Running" and not was_running:
                was_running = True
                print(">>> Robot STARTED patrol execution!")
            elif was_running and state != "Running":
                print(f">>> Patrol FINISHED! Final State: {state}, Error Code: {decoder.state.error_code}")
                break

            # Format live dashboard
            mot_a = decoder.state.motors["A"]["speed"]
            mot_b = decoder.state.motors["B"]["speed"]
            pwr_a = decoder.state.motors["A"]["applied_power"]
            pwr_b = decoder.state.motors["B"]["applied_power"]
            triled = decoder.state.outputs[0]["color"]
            btn1 = "PRESSED " if decoder.state.sensors[1].get("active") else "RELEASED"

            raw_dist = decoder.state.sensors[2].get("raw", 0)
            dist_mm = raw_dist * 0.1 if raw_dist else 0.0

            print(
                f"\r  [{elapsed:4.1f}s] State: {state:<8} | A: {mot_a:>3}% ({pwr_a:>3}%) | B: {mot_b:>3}% ({pwr_b:>3}%) | "
                f"Dist: {dist_mm:4.0f}mm | TriLED: {triled:<6} | Btn1: {btn1}",
                end="",
                flush=True,
            )
            time.sleep(0.05)

    finally:
        try:
            demuxed.send_report(_make_report(0x49, 0x42, b"\x00"))
        except Exception:
            pass
        demuxed.close()
        print("\n\nTelemetry session closed cleanly.")


def main():
    parser = argparse.ArgumentParser(description="Autonomous Waypoint Patrol with Action 4 Homing")
    parser.add_argument("--slot", type=int, default=0, help="Stored slot (0-9, default: 0)")
    parser.add_argument("--loops", type=int, default=1, help="Patrol loops (default: 1)")
    parser.add_argument("--speed", type=int, default=30, help="Transit motor speed (default: 30%%)")
    parser.add_argument("--no-upload", action="store_true", help="Compile and verify without uploading")
    parser.add_argument("--timeout", type=float, default=60.0, help="Monitoring timeout in seconds")
    args = parser.parse_args()

    run_patrol_verification(
        slot=args.slot,
        loops=args.loops,
        speed=args.speed,
        upload=not args.no_upload,
        timeout_sec=args.timeout,
    )


if __name__ == "__main__":
    main()
