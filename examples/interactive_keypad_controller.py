#!/usr/bin/env python3
"""Interactive Physical Keypad & Sound Controller for K'NEX Control Box.

Directly interacts with the 3 available top keypad buttons and the onboard microphone:
  - [START] button (Bit 0, 0x01): Lights TriLED Ch 0 GREEN, plays High Fanfare Chime.
  - [NAV UP] button (Bit 2, 0x04): Lights TriLED Ch 0 YELLOW, plays Rising Pitch (784 Hz).
  - [NAV DOWN] button (Bit 3, 0x08): Lights TriLED Ch 0 RED, plays Low Pitch (440 Hz).
  - Key Release: Clears TriLED Ch 0.
  - [STOP] button (Bit 1, 0x02): Safely halts all outputs and exits.

Also simultaneously monitors Port 7 Onboard Microphone volume levels in real time.
"""

from __future__ import annotations

import argparse
from datetime import datetime
from pathlib import Path
import sys
import threading
import time

try:
    import winsound
except ImportError:
    winsound = None

# Ensure knexflow_library is importable
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

from knexflow_library.drive import make_triled_report
from knexflow_library.probe import probe_controller
from knexflow_library.transport import (
    HidApiTransport,
    PyWinUsbTransport,
    _make_report,
)
from knexflow_library.visual.telemetry_replay import TelemetryDecoder


def play_audio(freq: int, duration_ms: int = 150):
    """Play audio chime asynchronously in a background thread."""
    if winsound is not None:
        def _play():
            try:
                winsound.Beep(max(37, min(32767, int(freq))), duration_ms)
            except Exception:
                pass
        threading.Thread(target=_play, daemon=True).start()


def make_vu_bar(pct: int, width: int = 20) -> str:
    """Generate an ASCII VU meter bar for sound volume level."""
    filled = int(max(0, min(width, round(pct / 100.0 * width))))
    empty = width - filled
    return f"[{'█' * filled}{'░' * empty}] {pct:>3}%"


def run_interactive_controller(duration: float = 0.0):
    print("=" * 74)
    print("  K'NEX CONTROL BOX: REAL-TIME KEYPAD INTERACTION & SOUND CONTROLLER")
    print("=" * 74)

    # 1. Probe controller
    info = probe_controller()
    if not info.connected:
        print(f"ERROR: Control Box not detected: {info.warning}")
        sys.exit(1)

    print(f"  Device:       ONLINE (VID: 0x{info.vendor_id:04X}, PID: 0x{info.product_id:04X})")
    print(f"  Power Supply: {info.battery_voltage:.2f}V ({'9V OK' if info.is_high_power else 'USB LOGIC'})")
    print(f"  Attachments:  Outputs={info.outputs_detected}, Motors={info.motors_detected}")
    print("-" * 74)
    print("  CONTROLS MAPPING:")
    print("    [START]    -> TriLED Ch 0 GREEN  + High Fanfare (1046 Hz)")
    print("    [NAV UP]   -> TriLED Ch 0 YELLOW + Pitch Up (784 Hz)")
    print("    [NAV DOWN] -> TriLED Ch 0 RED    + Pitch Down (440 Hz)")
    print("    [STOP]     -> Safe Exit & Power Off Outputs")
    print("    [MIC P7]   -> Live acoustic sound volume VU meter")
    print("-" * 74)
    print("  Listening for physical button presses on the Control Box...")
    print("  (Press any of the 3 top keypad buttons or press Ctrl+C to stop)\n")

    try:
        transport = PyWinUsbTransport.open_first()
    except Exception:
        transport = HidApiTransport.open_first()

    decoder = TelemetryDecoder()
    last_mask = 0
    start_time = time.monotonic()
    last_render = 0.0

    # Ensure TriLED is off initially
    try:
        transport.send_report(make_triled_report(0, "off"))
    except Exception:
        pass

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

            # Check for button press/release transitions
            if cur_mask != last_mask:
                ts = datetime.now().strftime("%H:%M:%S.%f")[:-3]

                # Button pressed
                if cur_mask != 0:
                    if cur_mask & 0x02:
                        # STOP button
                        print(f"\n[{ts}] >>> [STOP] PRESSED! Shutting down outputs and exiting...")
                        transport.send_report(make_triled_report(0, "red"))
                        play_audio(330, 250)
                        time.sleep(0.3)
                        break

                    elif cur_mask & 0x01:
                        # START button
                        print(f"[{ts}] >>> [START] PRESSED: Activating TriLED GREEN + High Chime (C6)")
                        transport.send_report(make_triled_report(0, "green"))
                        play_audio(1046, 180)

                    elif cur_mask & 0x04:
                        # NAV UP button
                        print(f"[{ts}] >>> [NAV UP] PRESSED: Activating TriLED YELLOW + Pitch Up (G5)")
                        transport.send_report(make_triled_report(0, "yellow"))
                        play_audio(784, 180)

                    elif cur_mask & 0x08:
                        # NAV DOWN button
                        print(f"[{ts}] >>> [NAV DOWN] PRESSED: Activating TriLED RED + Pitch Down (A4)")
                        transport.send_report(make_triled_report(0, "red"))
                        play_audio(440, 180)

                # All buttons released
                else:
                    if last_mask != 0:
                        ts = datetime.now().strftime("%H:%M:%S.%f")[:-3]
                        print(f"[{ts}] --- Keypad Released: TriLED OFF")
                        transport.send_report(make_triled_report(0, "off"))

                last_mask = cur_mask

            # Render live VU meter and status at 10 Hz
            if (now - last_render) >= 0.1:
                last_render = now
                sound_val = decoder.state.sensors.get(7, {}).get("value") or 0
                sound_raw = decoder.state.sensors.get(7, {}).get("raw") or 0
                vu = make_vu_bar(sound_val, width=16)

                active_keys = [k.upper() for k, v in decoder.state.keypad_buttons.items() if v]
                active_str = "+".join(active_keys) if active_keys else "IDLE"

                p1_btn = "PRESSED" if decoder.state.sensors.get(1, {}).get("value") == 1 else "RELEASED"
                dist_val = decoder.state.sensors.get(2, {}).get("value")
                dist_str = f"{dist_val:4.0f}mm" if dist_val is not None else " -- "

                elapsed = now - start_time
                time_str = f"{elapsed:5.1f}s" if duration == 0 else f"{max(0.0, duration - elapsed):4.1f}s left"

                print(
                    f"\r[STATUS] MIC: {vu} (adc={sound_raw:5d}) | "
                    f"KEYS: {active_str:<10} | P1 BTN: {p1_btn:<8} | DIST: {dist_str} [{time_str}]",
                    end="",
                    flush=True,
                )

            time.sleep(0.01)

    except KeyboardInterrupt:
        print("\n\nInteractive controller stopped by user.")
    finally:
        # Safe cleanup: turn off outputs and disable telemetry
        try:
            transport.send_report(make_triled_report(0, "off"))
            transport.send_report(_make_report(0x49, 0x42, b"\x00"))
            transport.close()
        except Exception:
            pass

    print("\n" + "=" * 74)
    print("  INTERACTIVE SESSION COMPLETE: All outputs turned off safely.")
    print("=" * 74)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(
        description="Interactive Real-Time Keypad & Sound Controller for K'NEX Control Box"
    )
    parser.add_argument(
        "--duration",
        type=float,
        default=0.0,
        help="Run duration in seconds (0 for indefinite, default: 0)",
    )
    args = parser.parse_args()

    run_interactive_controller(duration=args.duration)

