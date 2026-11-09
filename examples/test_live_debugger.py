#!/usr/bin/env python3
"""Interactive Live In-Flight Debugger CLI for K'NEX Control Box.

Tests Frontier 1 (Remote In-Flight Debugging Protocol):
  1. Compiles and uploads a reactive counting target program to Stored Slot 0.
  2. Uses DemuxedTransport to prevent packet race conditions with telemetry.
  3. Supports real-time interactive commands over USB HID:
       [P] Pause        ('CD') -> Freezes interpreter threads in RAM
       [R] Resume       ('CE') -> Resumes execution from current PC
       [S] Single Step  ('CC') -> Steps forward by 1 instruction
       [V] Set Variable ('CG') -> Injects 50.0 into var5 (triggers RED alert)
       [Z] Reset Var    ('CG') -> Injects 0.0 into var5 (restores GREEN normal)
       [Q] Quit / Stop  ('CB') -> Stops program safely and exits
"""

from __future__ import annotations

import argparse
from datetime import datetime
from pathlib import Path
import struct
import sys
import threading
import time

# Ensure knexflow_library is importable
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

from knexflow_library import KnexBox
from knexflow_library.debugger import ControllerDebugger, DebuggerError
from knexflow_library.probe import probe_controller
from knexflow_library.transport import (
    DemuxedTransport,
    HidApiTransport,
    ProgramUploader,
    PyWinUsbTransport,
    _make_report,
)
from knexflow_library.visual.telemetry_replay import TelemetryDecoder


def build_debug_target_program() -> KnexBox:
    """Build a reactive target program with visual feedback on variable 5."""
    box = KnexBox("DebugTarget")

    # Initialize counter variable (assigned to var5 in PIC RAM)
    box.set_var("count", 0)

    # Infinite loop checking variable threshold
    with box.loop_forever():
        box.inc_var("count", 1)

        # High branch: var >= 20 (activated when injecting 50.0)
        with box.if_var("count", ">=", 20):
            box.display_text(0, "DEBUG: ALERT! ")
            box.display_text(1, "INJECT: VAR=50")
            box.output(0, "red")
            box.wait(0.3)

        # Low branch: var < 20 (normal counting rhythm)
        with box.if_var("count", "<", 20):
            box.display_text(0, "DEBUG: RUNNING")
            box.display_text(1, "COUNT: NORMAL ")
            box.output(0, "green")
            box.wait(0.4)
            box.output(0, "yellow")
            box.wait(0.1)

    return box


def run_interactive_debugger(slot: int = 0):
    print("=" * 74)
    print("  K'NEX IN-FLIGHT DEBUGGER (FRONTIER 1 PROTOCOL TEST)")
    print("=" * 74)

    # 1. Probe controller
    info = probe_controller()
    if not info.connected:
        print(f"ERROR: Control Box not detected: {info.warning}")
        sys.exit(1)

    print(f"  Device:       ONLINE (VID: 0x{info.vendor_id:04X}, PID: 0x{info.product_id:04X})")
    print(f"  Power Supply: {info.battery_voltage:.2f}V ({'9V OK' if info.is_high_power else 'USB LOGIC'})")
    print("-" * 74)

    # 2. Build and upload target program
    box = build_debug_target_program()
    compiled = box.compile()

    print(f"[Upload] Uploading target reactive program to Stored Slot {slot}...")
    try:
        raw_transport = PyWinUsbTransport.open_first()
    except Exception:
        raw_transport = HidApiTransport.open_first()

    try:
        uploader = ProgramUploader(raw_transport)
        result = uploader.upload_to_slot(slot, compiled)
        print(f"SUCCESS! Verified in Slot {result.slot}: '{result.program_name}'")
    finally:
        raw_transport.close()

    print("\nExecution Setup:")
    print("  Starting target program via 'CA' start command...")

    # Reopen transport with DemuxedTransport to eliminate race conditions
    try:
        raw_transport = PyWinUsbTransport.open_first()
    except Exception:
        raw_transport = HidApiTransport.open_first()

    demuxed = DemuxedTransport(raw_transport)
    decoder = TelemetryDecoder()
    demuxed.add_telemetry_callback(decoder.process_packet)
    demuxed.start()

    debugger = ControllerDebugger(demuxed)

    # Enable live telemetry
    demuxed.send_report(_make_report(0x49, 0x42, b"\x01"))
    time.sleep(0.2)

    # Boot program
    try:
        debugger.start(single_step=False)
        print("  Program started! (Running)")
    except Exception as e:
        print(f"  [Note] Auto-start returned: {e}")
        print("  (You can also press [START] on the Control Box keypad)")

    print("\n  INTERACTIVE DEBUGGER CONTROLS:")
    print("    [P] Pause execution        ('CD') -> Freezes interpreter & TriLED")
    print("    [R] Resume execution       ('CE') -> Resumes execution")
    print("    [S] Single Step 1 opcode   ('CC') -> Steps forward 1 instruction")
    print("    [V] Inject Variable Value  ('CG') -> Injects var5 = 50.0 (turns TriLED RED)")
    print("    [Z] Reset Variable Value   ('CG') -> Injects var5 = 0.0  (turns TriLED GREEN)")
    print("    [Q] Emergency Halt & Exit  ('CB') -> Stops program and exits\n")

    last_render = 0.0
    action_msg = "Ready. Press [P] to Pause, [V] to Inject 50.0, [Q] to Exit."
    running = True

    try:
        import msvcrt
    except ImportError:
        msvcrt = None

    try:
        while running:
            now = time.monotonic()

            # Non-blocking keypress handling in main loop
            if msvcrt and msvcrt.kbhit():
                ch = msvcrt.getch().decode("utf-8", errors="ignore").upper()
                if ch == "P":
                    try:
                        debugger.pause()
                        action_msg = "PAUSE ('CD') acknowledged! Interpreter HALTED."
                    except Exception as e:
                        action_msg = f"Pause error: {e}"
                elif ch == "R":
                    try:
                        debugger.resume()
                        action_msg = "RESUME ('CE') acknowledged! Interpreter RESUMED."
                    except Exception as e:
                        action_msg = f"Resume error: {e}"
                elif ch == "S":
                    try:
                        debugger.single_step()
                        action_msg = "SINGLE STEP ('CC') acknowledged! Advanced 1 opcode."
                    except Exception as e:
                        action_msg = f"SingleStep error: {e}"
                elif ch == "V":
                    try:
                        debugger.set_variable(5, 50.0)
                        action_msg = "INJECT ('CG') var5 = 50.0 acknowledged! Branch -> RED alert!"
                    except Exception as e:
                        action_msg = f"SetVariable error: {e}"
                elif ch == "Z":
                    try:
                        debugger.set_variable(5, 0.0)
                        action_msg = "RESET ('CG') var5 = 0.0 acknowledged! Branch -> GREEN normal."
                    except Exception as e:
                        action_msg = f"ResetVariable error: {e}"
                elif ch == "Q":
                    action_msg = "Stopping program and exiting..."
                    running = False

            if (now - last_render) >= 0.1:
                last_render = now
                state_str = decoder.state.interpreter_state
                out_color = decoder.state.outputs[0]["color"]
                keys = [k.upper() for k, v in decoder.state.keypad_buttons.items() if v]
                keys_str = "+".join(keys) if keys else "IDLE"

                # ANSI coloring for interpreter state
                if state_str == "Running":
                    st_colored = f"\033[92m{state_str:<7}\033[0m"
                elif state_str == "Paused":
                    st_colored = f"\033[93m{state_str:<7}\033[0m"
                else:
                    st_colored = f"\033[90m{state_str:<7}\033[0m"

                # ANSI coloring for TriLED
                if out_color == "red":
                    led_colored = f"\033[91m{out_color:<6}\033[0m"
                elif out_color == "green":
                    led_colored = f"\033[92m{out_color:<6}\033[0m"
                elif out_color == "yellow":
                    led_colored = f"\033[93m{out_color:<6}\033[0m"
                else:
                    led_colored = f"{out_color:<6}"

                sys.stdout.write(
                    f"\r[STATE: {st_colored}] TriLED: {led_colored} | KEYS: {keys_str:<5} | {action_msg:<55}"
                )
                sys.stdout.flush()

            time.sleep(0.02)

    except KeyboardInterrupt:
        print("\n\nDebugger session interrupted by user.")
    finally:
        print("\n[Shutdown] Halting controller interpreter...")
        try:
            debugger.stop()
        except Exception:
            demuxed.send_report(_make_report(0x43, 0x42))
        try:
            demuxed.send_report(_make_report(0x49, 0x42, b"\x00"))
            demuxed.close()
        except Exception:
            pass

    print("=" * 74)
    print("  DEBUGGER SESSION FINISHED.")
    print("=" * 74)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="K'NEX Live In-Flight Debugger CLI")
    parser.add_argument("--slot", type=int, default=0, help="Target stored slot (default: 0)")
    args = parser.parse_args()

    run_interactive_debugger(slot=args.slot)
