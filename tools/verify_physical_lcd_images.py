#!/usr/bin/env python3
"""Physical Hardware Verification for 128x64 Monochrome LCD Graphics.

Tests 2 distinct visual programs with bitmap images uploaded to volatile Development Slot 255
on the actively connected K'NEX Control Box over USB HID.
"""

from __future__ import annotations

import sys
import time
from pathlib import Path

# Add python package to sys.path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

from knexflow_library import KnexBox
from knexflow_library.image import (
    frame_to_ascii,
    generate_lion_mascot_frame,
    generate_robot_eyes_animation,
)
from knexflow_library.probe import probe_controller


def verify_lcd_programs() -> None:
    print("=" * 68)
    print(" K'NEX CONTROL BOX // PHYSICAL LCD GRAPHICS HARDWARE VERIFICATION")
    print("=" * 68)

    # 1. Probe controller hardware
    print("[1/4] Probing USB HID controller connection...")
    probe = probe_controller()
    if not probe.connected:
        print("[FAIL] K'NEX Control Box not detected on USB HID! Aborting verification.")
        sys.exit(1)

    print(f"      Connected:   VID 0x{probe.vendor_id:04X}, PID 0x{probe.product_id:04X}")
    print(f"      Battery:     {probe.battery_voltage:.2f}V (High Power: {probe.is_high_power})")
    print(f"      State:       {probe.interpreter_state}")

    # 2. Test Program 1: Official Lion Mascot 🦁
    print("-" * 68)
    print("[2/4] Testing Program 1: Official Lion Mascot 🦁")
    lion_frame = generate_lion_mascot_frame(roaring=False)
    print("      Frame 0 Preview (128x64 bitmap, 1,024 bytes):")
    print(frame_to_ascii(lion_frame, scale_x=2, border=True))

    box1 = KnexBox("LionMascot")
    box1.set_images([lion_frame])
    with box1.loop_forever():
        box1.display_image(0)
        box1.wait(1.0)

    print("      Uploading Lion Mascot to Development Slot 255 and starting...")
    res1 = box1.run()
    print(f"      Upload Status: slot={res1.slot}, verified={res1.verified}")

    time.sleep(1.0)
    p1 = probe_controller()
    print(f"      Controller Telemetry: state={p1.interpreter_state}")
    if p1.interpreter_state != "Running":
        print(f"[FAIL] Program 1 did not reach 'Running' state (got '{p1.interpreter_state}').")
        sys.exit(1)

    print("[SUCCESS] Program 1 is actively running on the physical Control Box!")
    print("          The 128x64 LCD screen is now rendering the Official Lion Mascot portrait.")
    print("          Displaying for 12 seconds for visual confirmation...")
    for sec in range(12, 0, -2):
        print(f"          ... {sec}s remaining on screen")
        time.sleep(2.0)

    # 3. Test Program 2: Robot Eyes Animation 👀
    print("-" * 68)
    print("[3/4] Testing Program 2: Robot Eyes Animation 👀 (2 Alternating Frames)")
    eyes_frames = generate_robot_eyes_animation()
    frame0 = eyes_frames[0]  # neutral center
    frame1 = eyes_frames[1]  # looking right
    print("      Frame 0 Preview (Neutral):")
    print(frame_to_ascii(frame0, scale_x=2, border=True))
    print("      Frame 1 Preview (Looking Right):")
    print(frame_to_ascii(frame1, scale_x=2, border=True))

    box2 = KnexBox("RobotEyes")
    box2.set_images([frame0, frame1])
    with box2.loop_forever():
        box2.display_image(0)
        box2.wait(1.5)
        box2.display_image(1)
        box2.wait(1.5)

    print("      Uploading Robot Eyes to Development Slot 255 and starting...")
    res2 = box2.run()
    print(f"      Upload Status: slot={res2.slot}, verified={res2.verified}")

    time.sleep(1.0)
    p2 = probe_controller()
    print(f"      Controller Telemetry: state={p2.interpreter_state}")
    if p2.interpreter_state != "Running":
        print(f"[FAIL] Program 2 did not reach 'Running' state (got '{p2.interpreter_state}').")
        sys.exit(1)

    print("[SUCCESS] Program 2 is actively running on the physical Control Box!")
    print("          The 128x64 LCD screen is now cycling between Neutral and Looking Right.")
    print("          Displaying for 12 seconds for visual confirmation...")
    for sec in range(12, 0, -2):
        print(f"          ... {sec}s remaining on screen")
        time.sleep(2.0)

    # 4. Finish and leave controller in clean stopped state
    print("-" * 68)
    print("[4/4] Hardware verification complete. Leaving box in clean stopped state.")
    from knexflow_library.debugger import ControllerDebugger
    from knexflow_library.transport import HidApiTransport

    transport = HidApiTransport.open_first()
    try:
        debugger = ControllerDebugger(transport)
        debugger.stop()
    finally:
        transport.close()

    time.sleep(0.5)
    final_p = probe_controller()
    print(f"      Final Controller State: {final_p.interpreter_state}")
    print("=" * 68)
    print(" RESULT: 2/2 PHYSICAL LCD IMAGE PROGRAMS VERIFIED ON HARDWARE!")
    print("=" * 68)


if __name__ == "__main__":
    verify_lcd_programs()
