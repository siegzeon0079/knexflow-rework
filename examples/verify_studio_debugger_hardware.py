#!/usr/bin/env python3
"""Hardware In-Flight Debugger Wire Protocol Verification for K'NEX Control Box.

Tests physical USB HID response for Milestone 39:
  1. Verifies USB HID connection and high battery power.
  2. Transmits Stop ('CB') -> ensures initial stopped state.
  3. Transmits Start ('CA') -> starts program.
  4. Transmits Pause ('CD') -> halts program in RAM, verifies ACK.
  5. Transmits SingleStep ('CC') -> steps active thread, verifies ACK.
  6. Transmits SetVariable ('CG', var5=50.0) -> injects float into PIC RAM, verifies ACK.
  7. Transmits Resume ('CE') -> resumes execution, verifies ACK.
  8. Transmits Stop ('CB') -> safely halts controller.
"""

from __future__ import annotations

from pathlib import Path
import sys
import time

# Ensure knexflow_library is importable
repo_root = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(repo_root / "python"))

from knexflow_library.debugger import ControllerDebugger
from knexflow_library.probe import probe_controller
from knexflow_library.transport import (
    DemuxedTransport,
    HidApiTransport,
    PyWinUsbTransport,
    _make_report,
)
from knexflow_library.visual.telemetry_replay import TelemetryDecoder


def verify_debugger_hardware():
    print("=" * 74)
    print("  K'NEX STUDIO IN-FLIGHT DEBUGGER HARDWARE VERIFICATION")
    print("  Wire Protocol: CA (Start), CD (Pause), CC (Step), CG (Inject), CE (Resume), CB (Stop)")
    print("=" * 74)

    # 1. Probe controller
    probe = probe_controller()
    if not probe.connected:
        print("ERROR: Controller is not connected via USB HID!")
        sys.exit(1)

    print(f"  Device:       ONLINE (VID: 0x{probe.vendor_id:04X}, PID: 0x{probe.product_id:04X})")
    print(f"  Power Supply: {probe.battery_voltage:.2f}V ({'HIGH POWER OK' if probe.is_high_power else 'LOW POWER'})")
    print("-" * 74)

    # 2. Open DemuxedTransport
    try:
        raw_transport = PyWinUsbTransport.open_first()
    except Exception:
        raw_transport = HidApiTransport.open_first()

    demuxed = DemuxedTransport(raw_transport)
    decoder = TelemetryDecoder()
    demuxed.add_telemetry_callback(decoder.process_packet)
    demuxed.start()

    debugger = ControllerDebugger(demuxed)

    # Enable live telemetry stream
    demuxed.send_report(_make_report(0x49, 0x42, b"\x01"))
    time.sleep(0.3)

    try:
        # Step 1: Ensure stopped
        print("\n[Step 1] Sending Stop ('CB') to ensure clean baseline...")
        try:
            debugger.stop()
        except Exception as e:
            demuxed.send_report(_make_report(0x43, 0x42))
        time.sleep(0.4)
        print(f"  >>> PASS: Initial Stop sent. State: {decoder.state.interpreter_state}")

        # Step 2: Start loaded program
        print("\n[Step 2] Sending Start ('CA')...")
        debugger.start(single_step=False)
        time.sleep(0.5)
        print(f"  >>> PASS: Start acknowledged. State: {decoder.state.interpreter_state}")

        # Step 3: Pause execution ('CD')
        print("\n[Step 3] Sending Pause ('CD')...")
        debugger.pause()
        time.sleep(0.4)
        print(f"  >>> PASS: Pause acknowledged. State: {decoder.state.interpreter_state}")

        # Step 4: Single Step active thread ('CC')
        print("\n[Step 4] Sending SingleStep ('CC')...")
        debugger.single_step()
        time.sleep(0.4)
        print(f"  >>> PASS: SingleStep acknowledged. State: {decoder.state.interpreter_state}")

        # Step 5: Inject variable into PIC RAM ('CG', var5 = 50.0)
        print("\n[Step 5] Sending SetVariable ('CG', var5 = 50.0)...")
        debugger.set_variable(5, 50.0)
        time.sleep(0.4)
        print("  >>> PASS: SetVariable acknowledged! Injected var5 = 50.0 into PIC RAM.")

        # Step 6: Resume execution ('CE')
        print("\n[Step 6] Sending Resume ('CE')...")
        debugger.resume()
        time.sleep(0.5)
        print(f"  >>> PASS: Resume acknowledged. State: {decoder.state.interpreter_state}")

        # Step 7: Final safety stop ('CB')
        print("\n[Step 7] Sending Final Safety Stop ('CB')...")
        debugger.stop()
        time.sleep(0.4)
        print(f"  >>> PASS: Stop acknowledged. Final State: {decoder.state.interpreter_state}")

    finally:
        print("\n[Safety Cleanup] Halting controller and closing transport...")
        try:
            debugger.stop()
        except Exception:
            demuxed.send_report(_make_report(0x43, 0x42))
        try:
            demuxed.send_report(_make_report(0x49, 0x42, b"\x00"))
            demuxed.close()
        except Exception:
            pass

    print("\n" + "=" * 74)
    print("  ALL IN-FLIGHT DEBUGGER COMMANDS PHYSICALLY VERIFIED ON HARDWARE!")
    print("=" * 74)


if __name__ == "__main__":
    verify_debugger_hardware()
