#!/usr/bin/env python3
"""Interactive Verification Test Program for Onboard Microphone (Port 7) & Control Box Keypad.

Tests and validates the two newly decoded hardware features:
  1. Port 7 Onboard Electret Microphone (Acoustic Sound Level & VU Meter).
  2. Physical 4-Button Top Membrane Keypad (Start, Stop, Up, Down).

Provides real-time interactive terminal visualization and visual feedback
via attached TriLED indicators without triggering unprompted motor motion.
Also supports uploading an embedded sound & display verification package.
"""

from __future__ import annotations

import argparse
from datetime import datetime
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


def make_vu_bar(pct: int, width: int = 30) -> str:
    """Generate an ASCII VU meter bar for sound volume level."""
    filled = int(max(0, min(width, round(pct / 100.0 * width))))
    empty = width - filled
    return f"[{'█' * filled}{'░' * empty}] {pct:>3}%"


def build_verification_program() -> KnexBox:
    """Build a non-motor verification program testing LCD, TriLED, and ISD2130 sound."""
    box = KnexBox("SoundKeypadTest")

    # LCD Banner: Initialization
    box.display_text(1, "SOUND & KEYPAD")
    box.display_text(2, "PORT 7 MIC TEST")

    # Green visual indicator
    box.output(0, "green")

    # High chime tone fanfare (C5 -> E5 -> G5)
    box.play_note("C5", "quarter")
    box.play_note("E5", "quarter")
    box.play_note("G5", "quarter")

    box.output(0, "off")
    box.display_text(1, "LISTENING MIC...")
    box.display_text(2, "READY FOR KEYPAD")

    # Bounded wait loop (5 seconds)
    with box.while_loop("distance(2) > 50", max_iterations=20):
        box.wait(0.25)

    # Completion tone (High C6)
    box.output(0, "green")
    box.play_note("C6", "half")
    box.display_text(1, "TEST COMPLETE")
    box.display_text(2, "PRESS STOP KEY")
    box.stop_all()

    return box


def upload_test_program(slot: int = 0) -> None:
    """Compile and upload the verification program to a stored slot."""
    print(f"\n[Upload] Building and compiling Sound & Keypad verification program...")
    box = build_verification_program()
    compiled = box.compile(hardware_sound=True)

    print(f"  Program Name:         {compiled.name}")
    print(f"  Control Program Size: {compiled.control_program_length} bytes")
    print(f"  Sound Area Size:      {compiled.sound_length} bytes")
    print(f"  Sound Checksum:       0x{compiled.sound_checksum:06X}")
    print(f"  Sound Assets Count:   {len(compiled.sounds)} tone asset(s)")

    print(f"\n[Upload] Uploading to physical Stored Slot {slot}...")
    try:
        transport = PyWinUsbTransport.open_first()
    except Exception:
        transport = HidApiTransport.open_first()

    try:
        uploader = ProgramUploader(transport)
        result = uploader.upload_to_slot(slot, compiled)
        print(f"\nSUCCESS! Stored Slot {result.slot} uploaded and verified!")
        print(f"Program Name: '{result.program_name}'")
        print("\nHardware Instructions to Run Untethered:")
        print(f"  1. On the Control Box LCD, use Nav Up/Down buttons to select Slot {slot}.")
        print("  2. Press the green [START] button to execute.")
        print("  3. Observe LCD banners and listen to audio chimes from the internal speaker.")
    finally:
        transport.close()


def run_interactive_test(duration: float = 30.0, target_sound_threshold: int = 20):
    print("=" * 72)
    print("  K'NEX CONTROL BOX: ONBOARD MICROPHONE & KEYPAD INTERACTIVE TEST")
    print("=" * 72)

    # 1. Probe controller status
    print("\n[1/3] Probing Control Box hardware link...")
    info = probe_controller()
    if not info.connected:
        print(f"ERROR: Could not connect to Control Box: {info.warning}")
        sys.exit(1)

    print(f"  Status:       ONLINE (VID: 0x{info.vendor_id:04X}, PID: 0x{info.product_id:04X})")
    print(f"  Power Supply: {info.battery_voltage:.2f}V ({'HIGH POWER 9V OK' if info.is_high_power else 'USB LOGIC'})")
    print(f"  State:        {info.interpreter_state}")

    # Check for Port 7
    p7 = info.sensors_detail.get(7, {})
    print(f"  Port 7:       {p7.get('display', 'Connected')} [type={p7.get('type')}]")

    # 2. Open Transport
    print("\n[2/3] Opening live telemetry stream...")
    try:
        transport = PyWinUsbTransport.open_first()
    except Exception:
        transport = HidApiTransport.open_first()

    decoder = TelemetryDecoder()

    # Track keypad buttons pressed during test
    buttons_pressed = {
        "start": False,
        "stop": False,
        "nav_up": False,
        "nav_down": False,
    }
    peak_sound_pct = 0
    sound_spikes_detected = 0

    print("\n" + "-" * 72)
    print("  LIVE INTERACTIVE SENSOR & KEYPAD DASHBOARD")
    print("  Instructions:")
    print("    - Speak, whistle, or clap near the Control Box to test Port 7 Mic.")
    print("    - Press buttons on the top membrane keypad: [START], [STOP], [UP], [DOWN].")
    print("    - Press Ctrl+C at any time to finish.")
    print("-" * 72 + "\n")

    try:
        # Enable passive telemetry stream (0x49 0x42 0x01)
        transport.send_report(_make_report(0x49, 0x42, b"\x01"))

        start_time = time.monotonic()
        last_render = 0.0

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

            # Update sound level from Port 7
            sound_data = decoder.state.sensors.get(7, {})
            sound_pct = sound_data.get("value") or 0
            sound_raw = sound_data.get("raw") or 0

            if sound_pct > peak_sound_pct:
                peak_sound_pct = sound_pct

            if sound_pct >= target_sound_threshold:
                sound_spikes_detected += 1

            # Update keypad buttons
            for btn, state in decoder.state.keypad_buttons.items():
                if state:
                    buttons_pressed[btn] = True

            # Render at ~10 Hz
            if (now - last_render) >= 0.1:
                last_render = now
                vu = make_vu_bar(sound_pct, width=25)
                active_keys = [k.upper() for k, v in decoder.state.keypad_buttons.items() if v]
                active_str = ", ".join(active_keys) if active_keys else "NONE (IDLE)"

                # Keypad checklist
                check_start = "[X]" if buttons_pressed["start"] else "[ ]"
                check_stop = "[X]" if buttons_pressed["stop"] else "[ ]"
                check_up = "[X]" if buttons_pressed["nav_up"] else "[ ]"
                check_down = "[X]" if buttons_pressed["nav_down"] else "[ ]"

                elapsed = now - start_time
                remain = max(0.0, duration - elapsed) if duration > 0 else 0.0

                print(
                    f"\rMIC P7: {vu} (adc={sound_raw:5d}) | "
                    f"KEYS: {check_start}START {check_stop}STOP {check_up}UP {check_down}DOWN | "
                    f"NOW: {active_str:<12} [{remain:4.1f}s]",
                    end="",
                    flush=True,
                )

            time.sleep(0.02)

    except KeyboardInterrupt:
        print("\n\nTest interrupted by user.")
    finally:
        # Disable telemetry stream (0x49 0x42 0x00)
        try:
            transport.send_report(_make_report(0x49, 0x42, b"\x00"))
            transport.close()
        except Exception:
            pass

    print("\n\n" + "=" * 72)
    print("  VERIFICATION SUMMARY & TEST RESULTS")
    print("=" * 72)
    print(f"  Peak Sound Level Captured:   {peak_sound_pct}%")
    print(f"  Sound Spikes (>= {target_sound_threshold}%):       {sound_spikes_detected}")
    print("  Keypad Buttons Verified:")
    print(f"    - START:    {'CONFIRMED PRESSED' if buttons_pressed['start'] else 'Not pressed during test'}")
    print(f"    - STOP:     {'CONFIRMED PRESSED' if buttons_pressed['stop'] else 'Not pressed during test'}")
    print(f"    - NAV UP:   {'CONFIRMED PRESSED' if buttons_pressed['nav_up'] else 'Not pressed during test'}")
    print(f"    - NAV DOWN: {'CONFIRMED PRESSED' if buttons_pressed['nav_down'] else 'Not pressed during test'}")
    print("=" * 72)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Test Port 7 Microphone and Keypad on K'NEX Control Box")
    parser.add_argument("--duration", type=float, default=20.0, help="Interactive test duration in seconds (default: 20s)")
    parser.add_argument("--threshold", type=int, default=20, help="Sound spike detection threshold percent (default: 20)")
    parser.add_argument("--upload", action="store_true", help="Compile and upload sound test program to Control Box slot")
    parser.add_argument("--slot", type=int, default=0, help="Target stored slot for upload (default: 0)")
    args = parser.parse_args()

    if args.upload:
        upload_test_program(slot=args.slot)
    else:
        run_interactive_test(duration=args.duration, target_sound_threshold=args.threshold)
