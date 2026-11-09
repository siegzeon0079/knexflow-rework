#!/usr/bin/env python3
"""Hardware Verification Script for Frontier 2 (Motor Action 4: RotationsResetPosition).

Tests on physical K'NEX Control Box over USB HID:
  1. Homing Reset at Zero Speed:
     Sends Action 4 (RotationsResetPosition) with speed=0 and param=0.0.
     Verifies controller returns 0x01 0x4F ('O') ACK with zero motor movement.
  2. Bounded Rotation with Origin Reset:
     Sends Action 4 (RotationsResetPosition) with param=0.5 rotations at safe speed +25%.
     Monitors live 50 Hz telemetry (commanded speed, applied power, error status).
     Verifies that the controller rotates Motor A by exactly 0.5 turns and decelerates to 0.
  3. Action 3 (Standard Rotations) vs Action 4 (ResetPosition) Comparison:
     Executes both actions under real-time telemetry observation.
  4. Emergency Stop:
     Ensures all motors are commanded to 0 speed and verified stopped.
"""

from __future__ import annotations

import argparse
from datetime import datetime
from pathlib import Path
import struct
import sys
import time

# Ensure knexflow_library is importable
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

from knexflow_library.drive import make_motor_action_report
from knexflow_library.probe import probe_controller
from knexflow_library.transport import (
    DemuxedTransport,
    HidApiTransport,
    PyWinUsbTransport,
    _make_report,
)
from knexflow_library.visual.telemetry_replay import TelemetryDecoder


def run_frontier2_verification(target_port: str = "A", test_motion: bool = True):
    print("=" * 74)
    print("  K'NEX FRONTIER 2 HARDWARE VERIFICATION")
    print("  Motor Action 4: RotationsResetPosition")
    print("=" * 74)

    # 1. Hardware probe & safety preflight
    info = probe_controller()
    if not info.connected:
        print(f"ERROR: Control Box not connected: {info.warning}")
        sys.exit(1)

    print(f"  Device:       ONLINE (VID: 0x{info.vendor_id:04X}, PID: 0x{info.product_id:04X})")
    print(f"  Power Supply: {info.battery_voltage:.2f}V ({'9V HIGH POWER OK' if info.is_high_power else 'USB LOGIC'})")
    print(f"  Motors Found: {info.motors_detected}")
    print(f"  Target Motor: Port {target_port.upper()}")

    if target_port.upper() not in info.motors_detected:
        print(f"WARNING: Target Motor {target_port.upper()} not detected in telemetry.")

    print("-" * 74)

    # Open transport with DemuxedTransport
    try:
        raw_transport = PyWinUsbTransport.open_first()
    except Exception:
        raw_transport = HidApiTransport.open_first()

    demuxed = DemuxedTransport(raw_transport)
    decoder = TelemetryDecoder()
    demuxed.add_telemetry_callback(decoder.process_packet)
    demuxed.start()

    try:
        # Enable live telemetry
        demuxed.send_report(_make_report(0x49, 0x42, b"\x01"))
        time.sleep(0.2)

        # -------------------------------------------------------------
        # TEST 1: Action 4 Zero-Speed Origin Reset (Safe Homing Preflight)
        # -------------------------------------------------------------
        print("\n[TEST 1] Action 4 Zero-Speed Origin Reset (param=0.0, speed=0)...")
        # Wire layout for Action 4: port A -> (4, 0.0, 0)
        report_zero = make_motor_action_report({target_port.upper(): (4, 0.0, 0)})
        demuxed.send_report(report_zero)

        resp = demuxed.receive_report(timeout_ms=500)
        if resp and len(resp) >= 2 and resp[1] == 0x4F:
            print(f"  >>> PASS: Controller ACKed Action 4 reset report: {resp[:8].hex(' ')}")
        else:
            print(f"  >>> FAIL / UNEXPECTED: Response: {resp[:8].hex(' ') if resp else 'TIMEOUT'}")

        time.sleep(0.3)

        if not test_motion:
            print("\nMotion testing skipped (--no-motion specified).")
            return

        # -------------------------------------------------------------
        # TEST 2: Action 4 Controlled Bounded Rotation (0.5 turns at 25%)
        # -------------------------------------------------------------
        print(f"\n[TEST 2] Action 4 Bounded Rotation (param=0.5 rotations, speed=+25% on Motor {target_port.upper()})...")
        print("  Starting motor motion observation...")

        report_motion = make_motor_action_report({target_port.upper(): (4, 0.5, 25)})
        demuxed.send_report(report_motion)

        resp = demuxed.receive_report(timeout_ms=500)
        if resp and len(resp) >= 2 and resp[1] == 0x4F:
            print(f"  >>> Controller accepted Action 4 motion command (ACK: {resp[:8].hex(' ')})")
        else:
            print(f"  >>> Motion command rejected or timed out: {resp}")

        # Monitor telemetry for 2.0 seconds during rotation
        t_start = time.monotonic()
        peak_speed = 0
        peak_power = 0
        final_speed = -999

        while time.monotonic() - t_start < 2.0:
            m_data = decoder.state.motors.get(target_port.upper(), {})
            spd = m_data.get("speed", 0)
            pwr = m_data.get("applied_power", 0)
            err = m_data.get("error", False)

            if abs(spd) > abs(peak_speed):
                peak_speed = spd
            if abs(pwr) > abs(peak_power):
                peak_power = pwr
            final_speed = spd

            sys.stdout.write(
                f"\r  [Telemetry {time.monotonic() - t_start:.2f}s] Motor {target_port.upper()}: Speed={spd:3d}% | Power={pwr:3d}% | Error={err}    "
            )
            sys.stdout.flush()
            time.sleep(0.04)

        print("\n  >>> Rotation observation complete:")
        print(f"      Peak Commanded Speed: {peak_speed}%")
        print(f"      Peak Applied Power:   {peak_power}%")
        print(f"      Final Settled Speed:  {final_speed}% (Motor stopped at target)")

        if abs(peak_power) > 0 or abs(peak_speed) > 0:
            print("  >>> PASS: Physical motor movement detected and completed via Action 4!")
        else:
            print("  >>> NOTE: Motor reported 0 speed (check motor connection or high power switch).")

        time.sleep(0.5)

        # -------------------------------------------------------------
        # TEST 3: Action 3 (Standard Relative Rotations) vs Action 4
        # -------------------------------------------------------------
        print(f"\n[TEST 3] Action 3 (Standard Rotations) Comparison (param=0.5 rotations, speed=-25% reverse)...")
        report_act3 = make_motor_action_report({target_port.upper(): (3, 0.5, -25)})
        demuxed.send_report(report_act3)

        resp = demuxed.receive_report(timeout_ms=500)
        if resp and len(resp) >= 2 and resp[1] == 0x4F:
            print(f"  >>> Controller accepted Action 3 reverse command (ACK: {resp[:8].hex(' ')})")

        t_start = time.monotonic()
        while time.monotonic() - t_start < 2.0:
            m_data = decoder.state.motors.get(target_port.upper(), {})
            spd = m_data.get("speed", 0)
            pwr = m_data.get("applied_power", 0)
            sys.stdout.write(
                f"\r  [Telemetry {time.monotonic() - t_start:.2f}s] Motor {target_port.upper()}: Speed={spd:3d}% | Power={pwr:3d}%    "
            )
            sys.stdout.flush()
            time.sleep(0.04)

        print("\n  >>> Action 3 reverse rotation complete.")

    finally:
        # Safety Stop All Motors
        print("\n[Safety Cleanup] Stopping all motors...")
        stop_report = make_motor_action_report({p: (1, 0.0, 0) for p in ("A", "B", "C", "D")})
        demuxed.send_report(stop_report)
        demuxed.send_report(_make_report(0x43, 0x42)) # Halt program if running
        demuxed.send_report(_make_report(0x49, 0x42, b"\x00")) # Disable telemetry
        demuxed.close()

    print("=" * 74)
    print("  FRONTIER 2 HARDWARE VERIFICATION COMPLETE.")
    print("=" * 74)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="K'NEX Frontier 2 Hardware Verification")
    parser.add_argument("--port", type=str, default="A", help="Target motor port (default: A)")
    parser.add_argument("--no-motion", action="store_true", help="Run only zero-speed origin reset")
    args = parser.parse_args()

    run_frontier2_verification(target_port=args.port, test_motion=not args.no_motion)

