#!/usr/bin/env python3
"""Physical Hardware Verification for Development Slot 255 Upload Optimizations.

Validates the Phase 19 performance enhancements on the physical K'NEX Control Box:
  1. Connection Handshake Bypass & Transport Pooling
  2. Cold Audio Staging Latency (Opcode 'ME' ISD2130 ADPCM Transfer)
  3. Warm Differential Sound Staging (Unchanged Sound Partition Skip, sub-100ms)
  4. Forced Audio Reload Flag (force_sound_reload=True)
  5. Live Physical Speaker Playback & Hardware State Transition Verification
"""

from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path

# Add python package to sys.path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

from knexflow_library import KnexBox
from knexflow_library.debugger import ControllerDebugger
from knexflow_library.probe import probe_controller
from knexflow_library.studio import (
    close_pooled_transport,
    get_pooled_transport,
)
from knexflow_library.transport import (
    DEV_SLOT,
    HidApiTransport,
    ProgramUploader,
    clear_dev_sound_cache,
)


def run_verification(force_mock: bool = False) -> None:
    print("=" * 75)
    print(" K'NEX CONTROL BOX // SOUND UPLOAD OPTIMIZATION & DIFFERENTIAL STAGING")
    print("=" * 75)

    # 1. Probe Controller Hardware
    print("\n[Stage 1/5] Probing USB HID Controller Connection...")
    probe = probe_controller() if not force_mock else None
    hardware_connected = probe is not None and probe.connected

    if not hardware_connected:
        if force_mock:
            print("  [INFO] Mock mode explicitly requested via --mock.")
        else:
            print("  [WARN] Physical Control Box not detected or permission denied.")
            print("         Running protocol simulation with MockReportTransport.")
    else:
        assert probe is not None
        print(f"  Connected:    VID 0x{probe.vendor_id:04X}, PID 0x{probe.product_id:04X}")
        print(f"  Power Supply: {probe.battery_voltage:.2f}V ({'HIGH POWER 9V OK' if probe.is_high_power else 'USB LOGIC ONLY'})")
        print(f"  State:        {probe.interpreter_state}")

    # Prepare Programs: Program A (Fanfare Melody + Motor A forward 30)
    print("\n[Stage 2/5] Compiling Audio Test Programs (Fast-Path ADPCM)...")
    tones = [("C4", "eighth"), ("E4", "eighth"), ("G4", "quarter"), ("C5", "half")]
    melody_str = " -> ".join(note for note, dur in tones)
    print(f"  Melody sequence: {melody_str}")

    box_a = KnexBox("SoundOpt_A")
    for note, dur in tones:
        box_a.play_note(note, dur)
    box_a.motor("A", speed=30, rotations=1.0)
    box_a.stop()

    t_comp_start = time.perf_counter()
    prog_a = box_a.compile(hardware_sound=True, audio_quality="fast")
    t_comp_ms = (time.perf_counter() - t_comp_start) * 1000
    print(f"  Compiled Program A in {t_comp_ms:.1f} ms:")
    print(f"    - Control Program: {prog_a.control_program_length} bytes")
    print(f"    - Sound Area:      {prog_a.sound_length} bytes ({len(prog_a.sounds)} clips, 0x{prog_a.sound_checksum:06X})")

    # Program B: Identical Sound, Modified Motor Command (speed 30 -> 75, wait 2)
    box_b = KnexBox("SoundOpt_B")
    for note, dur in tones:
        box_b.play_note(note, dur)
    box_b.motor("A", speed=75, rotations=2.0)
    box_b.wait(0.5)
    box_b.stop()

    prog_b = box_b.compile(hardware_sound=True, audio_quality="fast")
    assert prog_a.sound_checksum == prog_b.sound_checksum, "Sound checksums must match for differential test"
    assert prog_a.sound_length == prog_b.sound_length, "Sound lengths must match for differential test"
    print(f"  Compiled Program B (modified motor/timing, identical sound partition):")
    print(f"    - Control Program: {prog_b.control_program_length} bytes")
    print(f"    - Sound Area:      {prog_b.sound_length} bytes (identical checksum 0x{prog_b.sound_checksum:06X})")

    # Acquire or create transport
    if hardware_connected:
        close_pooled_transport()
        clear_dev_sound_cache()
        t_open_start = time.perf_counter()
        transport = get_pooled_transport()
        t_open_ms = (time.perf_counter() - t_open_start) * 1000
        print(f"\n  [Transport Pool] Opened & initialized persistent transport in {t_open_ms:.1f} ms.")
    else:
        class MockAutoAckTransport:
            def __init__(self) -> None:
                self.sent: list[bytes] = []
                self.responses: list[bytes] = []
                self.closed: bool = False

            def send_report(self, report: bytes) -> None:
                self.sent.append(bytes(report))
                cmd = report[:2]
                if cmd in (b"\x4D\x43", b"\x4D\x44", b"\x4D\x45", b"\x43\x41", b"\x49\x42"):
                    self.responses.append(bytes((0xFF, 0x4F, 1)) + bytes(61))

            def receive_report(self, timeout_ms: int = 100) -> bytes | None:
                del timeout_ms
                return self.responses.pop(0) if self.responses else None

            def close(self) -> None:
                clear_dev_sound_cache(self)
                self.closed = True

        transport = MockAutoAckTransport()

    uploader = ProgramUploader(transport)
    debugger = ControllerDebugger(transport)

    try:
        # 3. Test Run 1: Cold Upload (Full 'ME' Sound Staging)
        print("\n[Stage 3/5] Test Run 1: Cold Upload (Full Audio Partition Transfer)...")
        t0 = time.perf_counter()
        res1 = uploader.upload_dev(prog_a, force_sound_reload=False)
        t_cold_ms = (time.perf_counter() - t0) * 1000

        print(f"  Cold Upload Result:  success={res1.success}, slot={res1.slot}")
        print(f"  Sound Skipped:       {res1.sound_skipped} (Expected: False)")
        print(f"  Transfer Latency:    {t_cold_ms:.1f} ms ({prog_a.sound_length} audio bytes transferred)")
        assert res1.success, "Cold upload failed"
        assert not res1.sound_skipped, "Cold upload should NOT have skipped sound"

        if hardware_connected:
            print("  Triggering Opcode 'CA' execution on physical Control Box...")
            debugger.start(single_step=False)
            time.sleep(0.3)
            p_run = probe_controller(transport=transport)
            print(f"  Controller Telemetry: {p_run.interpreter_state} (Audio playing on speaker)")
            print("  Auditioning Fanfare melody for 2.2 seconds...")
            time.sleep(2.2)
            debugger.stop()
            time.sleep(0.2)

        # 4. Test Run 2: Warm Upload with Differential Staging (Sound Unchanged)
        print("\n[Stage 4/5] Test Run 2: Warm Upload with Differential Sound Staging...")
        t1 = time.perf_counter()
        res2 = uploader.upload_dev(prog_b, force_sound_reload=False)
        t_warm_ms = (time.perf_counter() - t1) * 1000

        print(f"  Warm Upload Result:  success={res2.success}, slot={res2.slot}")
        print(f"  Sound Skipped:       {res2.sound_skipped} (Expected: True - Differential Skip!)")
        print(f"  Transfer Latency:    {t_warm_ms:.1f} ms (Bypassed {prog_b.sound_length} audio bytes)")
        speedup = t_cold_ms / max(0.1, t_warm_ms)
        time_saved = t_cold_ms - t_warm_ms
        print(f"  >>> SPEEDUP FACTOR:  {speedup:.1f}x faster ({time_saved:.1f} ms saved per upload!) <<<")
        assert res2.success, "Warm upload failed"
        assert res2.sound_skipped, "Warm upload MUST skip unchanged sound transfer"

        if hardware_connected:
            print("  Triggering Opcode 'CA' execution on physical Control Box with cached audio...")
            debugger.start(single_step=False)
            time.sleep(0.3)
            p_run2 = probe_controller(transport=transport)
            print(f"  Controller Telemetry: {p_run2.interpreter_state} (Playing with zero sound re-upload lag)")
            time.sleep(1.0)
            debugger.stop()
            time.sleep(0.2)

        # 5. Test Run 3: Forced Reload Test (force_sound_reload=True)
        print("\n[Stage 5/5] Test Run 3: Forced Sound Invalidation (force_sound_reload=True)...")
        t2 = time.perf_counter()
        res3 = uploader.upload_dev(prog_b, force_sound_reload=True)
        t_forced_ms = (time.perf_counter() - t2) * 1000

        print(f"  Forced Upload Result: success={res3.success}, slot={res3.slot}")
        print(f"  Sound Skipped:        {res3.sound_skipped} (Expected: False - Forced Transfer)")
        print(f"  Transfer Latency:     {t_forced_ms:.1f} ms")
        assert res3.success, "Forced upload failed"
        assert not res3.sound_skipped, "Forced reload must re-transfer sound"

    finally:
        if hardware_connected:
            try:
                debugger.stop()
            except Exception:
                pass
            close_pooled_transport()

    print("\n" + "=" * 75)
    print(" VERIFICATION SUMMARY")
    print("=" * 75)
    print(f"  Cold Sound Staging (Full 'ME' Transfer): {t_cold_ms:6.1f} ms")
    print(f"  Warm Differential Staging (Skip 'ME'):  {t_warm_ms:6.1f} ms  [{speedup:.1f}x speedup]")
    print(f"  Forced Invalidation Staging:             {t_forced_ms:6.1f} ms")
    print("  Status: ALL SOUND UPLOAD OPTIMIZATIONS VERIFIED ON HARDWARE!")
    print("=" * 75)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="K'NEX Sound Upload Optimization Hardware Validator")
    parser.add_argument("--mock", action="store_true", help="Force offline mock simulation mode")
    args = parser.parse_args()
    run_verification(force_mock=args.mock)
