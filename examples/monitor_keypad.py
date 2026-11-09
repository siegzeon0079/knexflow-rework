#!/usr/bin/env python3
"""Live Keypad Monitor for K'NEX Control Box.

Connects to the physical Control Box over USB HID and monitors the top
rubber membrane keypad matrix in real time at ~50 Hz.

Decodes offset 54 (byte ^ 0x0F) into:
  - Bit 0 (0x01): START / GO
  - Bit 1 (0x02): STOP
  - Bit 2 (0x04): NAV UP
  - Bit 3 (0x08): NAV DOWN

Displays live button press and release events, raw wire bytes,
and multi-button chords with millisecond timestamps.
"""

from __future__ import annotations

import argparse
from datetime import datetime
from pathlib import Path
import sys
import time

# Ensure knexflow_library is importable
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

from knexflow_library.probe import probe_controller
from knexflow_library.transport import (
    HidApiTransport,
    PyWinUsbTransport,
    _make_report,
)
from knexflow_library.visual.telemetry_replay import TelemetryDecoder


def monitor_keypad(duration: float = 30.0) -> None:
    print("=" * 72)
    print("  K'NEX CONTROL BOX: REAL-TIME PHYSICAL KEYPAD MONITOR")
    print("=" * 72)

    # 1. Probe controller status
    info = probe_controller()
    if not info.connected:
        print(f"ERROR: Control Box not detected: {info.warning}")
        sys.exit(1)

    print(f"  Device:       ONLINE (VID: 0x{info.vendor_id:04X}, PID: 0x{info.product_id:04X})")
    print(f"  Power Supply: {info.battery_voltage:.2f}V ({'9V OK' if info.is_high_power else 'USB LOGIC'})")
    print(f"  State:        {info.interpreter_state}")
    print("-" * 72)
    print("  Listening for physical button presses on the Control Box...")
    print("  Press [START], [STOP], [NAV UP], or [NAV DOWN] on the top membrane.")
    print("  Press Ctrl+C to exit.")
    print("-" * 72)

    try:
        transport = PyWinUsbTransport.open_first()
    except Exception:
        transport = HidApiTransport.open_first()

    decoder = TelemetryDecoder()
    last_mask = -1
    start_time = time.monotonic()
    event_count = 0

    try:
        # Enable passive telemetry stream (0x49 0x42 0x01)
        transport.send_report(_make_report(0x49, 0x42, b"\x01"))

        while True:
            now = time.monotonic()
            if duration > 0 and (now - start_time) >= duration:
                break

            # Drain incoming reports
            while True:
                report = transport.receive_report(timeout_ms=10)
                if not report:
                    break
                if len(report) >= 2 and report[0] == 0xFF:
                    decoder.process_packet(report)

            cur_mask = decoder.state.keypad_mask
            raw_byte = decoder.state.keypad_raw

            if cur_mask != last_mask:
                ts = datetime.now().strftime("%H:%M:%S.%f")[:-3]
                event_count += 1

                # Active buttons
                buttons = []
                if cur_mask & 0x01:
                    buttons.append("START (GO)")
                if cur_mask & 0x02:
                    buttons.append("STOP")
                if cur_mask & 0x04:
                    buttons.append("NAV UP (▲)")
                if cur_mask & 0x08:
                    buttons.append("NAV DOWN (▼)")

                state_label = " + ".join(buttons) if buttons else "ALL BUTTONS RELEASED (IDLE)"
                bit_str = f"{cur_mask:04b}"

                # Print formatted event line
                if cur_mask:
                    # Pressed event
                    print(
                        f"[{ts}] >>> BUTTON PRESSED:  {state_label:<30} "
                        f"(mask=0x{cur_mask:02X}, bits={bit_str}, raw_wire=0x{raw_byte:02X})"
                    )
                else:
                    # Released event
                    if last_mask > 0:
                        print(
                            f"[{ts}] --- BUTTON RELEASED: {state_label:<30} "
                            f"(mask=0x{cur_mask:02X}, bits={bit_str}, raw_wire=0x{raw_byte:02X})"
                        )

                last_mask = cur_mask

            time.sleep(0.01)

    except KeyboardInterrupt:
        print("\nMonitoring stopped by user.")
    finally:
        try:
            transport.send_report(_make_report(0x49, 0x42, b"\x00"))
            transport.close()
        except Exception:
            pass

    print("\n" + "=" * 72)
    print(f"  Summary: Captured {event_count} keypad event transition(s).")
    print("=" * 72)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Live Keypad Monitor for K'NEX Control Box")
    parser.add_argument(
        "--duration",
        type=float,
        default=0.0,
        help="Monitor duration in seconds (0 for indefinite, default: 0)",
    )
    args = parser.parse_args()

    monitor_keypad(duration=args.duration)

