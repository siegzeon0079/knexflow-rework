#!/usr/bin/env python3
"""Firmware Frontier Exploration Probe for K'NEX Control Box.

Investigates unexplored PIC microcontroller firmware boundaries:
  - Frontier 3: Embedded Bytecode Sound/Mic Reads (Opcode 0x08 0x76/0x70) & Special RPN Tokens (Opcode 0x06).
  - Frontier 1: Remote In-Flight Debugging Protocol ('CD' Pause, 'CE' Resume, 'CC' SingleStep, 'CG' SetVariable).
  - Frontier 2: Motor Action 4 (RotationsResetPosition origin homing).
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

from knexflow_library import KnexBox
from knexflow_library.codegen import assemble_ir, build_control_program
from knexflow_library.ir import Instruction, Label, Opcode, ProgramIR
from knexflow_library.debugger import ControllerDebugger
from knexflow_library.probe import probe_controller
from knexflow_library.transport import (
    CompiledProgram,
    DemuxedTransport,
    HidApiTransport,
    ProgramUploader,
    PyWinUsbTransport,
    _make_report,
)
from knexflow_library.visual.diagnostics import STOP_CODES
from knexflow_library.visual.telemetry_replay import TelemetryDecoder


def build_raw_expression_probe(
    probe_name: str,
    rpn_bytes: bytes,
    display_title: str = "PROBE EXEC",
) -> CompiledProgram:
    """Build a minimal standalone bytecode program that evaluates a raw RPN expression.
    
    Structure:
      1. Display LCD Header (Opcode 0x0F)
      2. Set Variable 5 = <rpn_bytes> (Opcode 0x0D)
      3. Decision: If Variable 5 > 0:
           - True Branch: TriLED GREEN (Opcode 0x08)
           - False Branch: TriLED RED (Opcode 0x08)
      4. Display Completion & Stop All (Opcode 0x04)
    """
    ir = ProgramIR(program_name=probe_name)

    lbl_start = Label("start")
    lbl_decision = Label("decide_val")
    lbl_true = Label("val_positive")
    lbl_false = Label("val_nonpositive")
    lbl_done = Label("done")

    ir.add_label(lbl_start)

    # 1. LCD Header: 0x0F OUTPUT_TEXT
    line0_txt = display_title[:16]
    line1_txt = probe_name[:16]
    payload = bytearray([0x04]) # 4 lines
    # Line 0
    payload.append(1)
    payload.append((len(line0_txt) & 0xFF) | 0x80)
    payload.extend(line0_txt.encode("utf-16-be"))
    # Line 1
    payload.append(1)
    payload.append((len(line1_txt) & 0xFF) | 0x80)
    payload.extend(line1_txt.encode("utf-16-be"))
    # Line 2 & 3 empty
    payload.extend([0, 0])

    ir.add_instruction(Instruction(Opcode.OUTPUT_TEXT, compile_id=1, operands=[bytes(payload)]))

    # 2. Assign variable 5 = RPN expression
    # 0x0D: MAKE -> [1 (mode/count), 5 (var_id)] + rpn_bytes + [0x10 (RPN_END)]
    make_payload = bytes([1, 5]) + rpn_bytes + b"\x10"
    ir.add_instruction(Instruction(Opcode.MAKE, compile_id=2, operands=[make_payload]))

    # 3. Decision: compare variable 5 with 0.0 using '>' (comparator 2)
    # Left expr: var5 (0x06 0x05 0x10)
    # Right expr: float 0.0 (0x07 0x00 0x00 0x00 0x00 0x10)
    left_expr = bytes([0x06, 0x05, 0x10])
    right_expr = bytes([0x07]) + struct.pack(">f", 0.0) + bytes([0x10])

    ir.add_instruction(
        Instruction(
            Opcode.DECISION,
            compile_id=3,
            operands=[bytes([2]), left_expr, right_expr, lbl_false],
            goto_target=lbl_true,
        )
    )

    # RPN Wait 1.5 sec: 0x07 (float) + 4 bytes float + 0x10 (RPN_END)
    rpn_wait = bytes([0x07]) + struct.pack(">f", 1.5) + bytes([0x10])

    # TRUE BRANCH: TriLED GREEN (0x04)
    ir.add_label(lbl_true)
    ir.add_instruction(Instruction(Opcode.SET_OUTPUTS, compile_id=4, operands=[bytes([0x04, 0x00])]))
    ir.add_instruction(Instruction(Opcode.WAIT, compile_id=5, operands=[rpn_wait], goto_target=lbl_done))

    # FALSE BRANCH: TriLED RED (0x01)
    ir.add_label(lbl_false)
    ir.add_instruction(Instruction(Opcode.SET_OUTPUTS, compile_id=6, operands=[bytes([0x01, 0x00])]))
    ir.add_instruction(Instruction(Opcode.WAIT, compile_id=7, operands=[rpn_wait], goto_target=lbl_done))

    # DONE: Turn off outputs & normal stop
    ir.add_label(lbl_done)
    ir.add_instruction(Instruction(Opcode.SET_OUTPUTS, compile_id=8, operands=[bytes([0x00, 0x00])]))
    ir.add_instruction(Instruction(Opcode.STOP_ALL_THREADS, compile_id=9))

    # Assemble and build control program
    code, _ = assemble_ir(ir, base_address=136)
    usable_length = 136 + len(code)
    control_program, label_map = build_control_program(ir)

    return CompiledProgram(
        name=probe_name,
        control_program=bytes(control_program),
        control_program_length=usable_length,
        image_area=b"\x00" * 32768,
        image_length=0,
        sound_area=b"",
        sound_length=0,
        sound_checksum=0,
    )


def run_probe_on_hardware(compiled: CompiledProgram, slot: int = 0, timeout_sec: float = 10.0) -> dict:
    """Upload probe program to slot, launch it via remote start ('CA'), and report results."""
    print(f"\n[Probe] Uploading '{compiled.name}' ({compiled.control_program_length} bytes) to Slot {slot}...")

    try:
        transport = PyWinUsbTransport.open_first()
    except Exception:
        transport = HidApiTransport.open_first()

    try:
        uploader = ProgramUploader(transport)
        result = uploader.upload_to_slot(slot, compiled)
        print(f"  Verified in Slot {result.slot}: '{result.program_name}'")
    finally:
        transport.close()

    print("\n[Connecting Demuxed Transport for Remote Start & Telemetry]...")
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

    was_running = False
    stop_code = 0
    final_state = "Unknown"
    final_output_color = "OFF"

    try:
        # Try remote start ('CA')
        print("  Sending Remote Start ('CA')...")
        try:
            debugger.start()
            print("  >>> Remote Start ACK received.")
        except Exception as e:
            print(f"  Note: Remote Start returned {e}. If program did not start, press [START] on keypad.")

        start_time = time.monotonic()
        while True:
            now = time.monotonic()
            elapsed = now - start_time
            if timeout_sec > 0 and elapsed >= timeout_sec:
                print(f"\n[Timeout] Waited {timeout_sec:.1f}s for probe execution.")
                break

            state = decoder.state.interpreter_state
            if state == "Running" and not was_running:
                was_running = True
                print(f">>> Probe RUNNING on Control Box hardware...")

            elif was_running and state != "Running":
                final_state = state
                stop_code = decoder.state.error_code
                final_output_color = decoder.state.outputs[0]["color"]
                print(f">>> Probe FINISHED: State={final_state}, Stop Code={stop_code} ({STOP_CODES.get(stop_code, 'Unknown')}) | TriLED: {final_output_color}")
                break

            out_color = decoder.state.outputs[0]["color"]
            keys = [k.upper() for k, v in decoder.state.keypad_buttons.items() if v]
            keys_str = "+".join(keys) if keys else "IDLE"

            print(
                f"\r[STATUS: {state:<7}] TriLED: {out_color:<6} | KEYS: {keys_str:<5} | Err: {decoder.state.error_code} [{elapsed:4.1f}s]",
                end="",
                flush=True,
            )

            time.sleep(0.05)

    finally:
        try:
            debugger.stop()
        except Exception:
            try:
                demuxed.send_report(_make_report(0x43, 0x42))
            except Exception:
                pass
        try:
            demuxed.send_report(_make_report(0x49, 0x42, b"\x00"))
        except Exception:
            pass
        demuxed.close()

    return {
        "ran": was_running,
        "final_state": final_state,
        "stop_code": stop_code,
        "error_name": STOP_CODES.get(stop_code, "Unknown"),
        "triled_color": final_output_color,
    }


def main():
    parser = argparse.ArgumentParser(description="K'NEX Control Box Firmware Frontiers Probe")
    parser.add_argument(
        "--test",
        choices=[
            "mic_76",
            "mic_77",
            "mic_70",
            "rand_fb",
            "time_fa",
            "token_fc",
            "token_fd",
            "speed_90",
            "dir_a0",
            "outcol_b0",
            "light_diff_50",
            "dist_00",
            "color_range_c0",
            "all",
        ],
        default="all",
        help="Frontier 3 test probe to compile and upload (default: all)",
    )
    parser.add_argument("--slot", type=int, default=0, help="Target stored slot (default: 0)")
    parser.add_argument("--timeout", type=float, default=15.0, help="Wait timeout in seconds")
    parser.add_argument("--upload-only", action="store_true", help="Upload probe program and exit without waiting")
    parser.add_argument("--monitor-only", action="store_true", help="Monitor probe execution without re-uploading")
    args = parser.parse_args()

    print("=" * 74)
    print("  K'NEX FIRMWARE FRONTIER 3 PROBE: EMBEDDED MIC & RPN TOKENS")
    print("=" * 74)

    probes = {
        "mic_76": ("ProbeMic_0x76", b"\x08\x76", "MIC OP: 0x08 0x76 (Sound Ch 6 / P7 Onboard Mic)"),
        "mic_77": ("ProbeMic_0x77", b"\x08\x77", "MIC OP: 0x08 0x77 (Sound Ch 7)"),
        "mic_70": ("ProbeMic_0x70", b"\x08\x70", "MIC OP: 0x08 0x70 (Sound Ch 0 / Port 1)"),
        "rand_fb": ("ProbeRand_0xFB", b"\x06\xFB", "TOKEN: 0x06 0xFB (PRNG random)"),
        "time_fa": ("ProbeTime_0xFA", b"\x06\xFA", "TOKEN: 0x06 0xFA (elapsed_time)"),
        "token_fc": ("ProbeToken_0xFC", b"\x06\xFC", "TOKEN: 0x06 0xFC (Mystery Token)"),
        "token_fd": ("ProbeToken_0xFD", b"\x06\xFD", "TOKEN: 0x06 0xFD (Mystery Token)"),
        "speed_90": ("ProbeSpeed_0x90", b"\x08\x90", "MOTOR SPEED: 0x08 0x90 (Motor A Current Speed)"),
        "dir_a0": ("ProbeDir_0xA0", b"\x08\xA0", "MOTOR DIR: 0x08 0xA0 (Motor A Current Direction)"),
        "outcol_b0": ("ProbeOutCol_0xB0", b"\x08\xB0", "OUTPUT COLOR: 0x08 0xB0 (TriLED 0 Color Index)"),
        "light_diff_50": ("ProbeLightDiff_0x50", b"\x08\x50", "LIGHT DIFF: 0x08 0x50 (|Light1 - Light2| Port 1)"),
        "dist_00": ("ProbeDist_0x00", b"\x08\x00", "DISTANCE: 0x08 0x00 (Distance Sensor Port 1)"),
        "color_range_c0": ("ProbeColRange_0xC0", b"\x08\xC0", "COLOR RANGE: 0x08 0xC0 (Color Range Port 1)"),
    }

    test_keys = list(probes.keys()) if args.test == "all" else [args.test]

    # Run on hardware
    info = probe_controller()
    if not info.connected:
        print(f"ERROR: Control Box not detected: {info.warning}")
        sys.exit(1)

    print(f"Controller Online: VID: 0x{info.vendor_id:04X}, PID: 0x{info.product_id:04X}, Battery: {info.battery_voltage:.2f}V")

    summary_results = {}

    for test_key in test_keys:
        pname, rpn_bytes, title = probes[test_key]
        print("\n" + "-" * 74)
        print(f"Testing Probe [{test_key}]: {title}")
        print(f"Raw RPN Bytes:      {rpn_bytes.hex(' ')}")

        compiled = build_raw_expression_probe(pname, rpn_bytes, display_title="FRONTIER 3 PROBE")
        print(f"Assembled Bytecode: {compiled.control_program_length} bytes")

        if args.upload_only:
            try:
                transport = PyWinUsbTransport.open_first()
            except Exception:
                transport = HidApiTransport.open_first()
            try:
                uploader = ProgramUploader(transport)
                result = uploader.upload_to_slot(args.slot, compiled)
                print(f"[Upload SUCCESS] Stored Slot {result.slot} uploaded and verified: '{result.program_name}'")
            finally:
                transport.close()
            continue

        res = run_probe_on_hardware(compiled, slot=args.slot, timeout_sec=args.timeout)
        summary_results[test_key] = res
        print(f"  Result: State={res['final_state']}, Stop Code={res['stop_code']} ({res['error_name']}), TriLED={res['triled_color']}")
        time.sleep(0.5)

    if summary_results:
        print("\n" + "=" * 74)
        print("  PROBE EXECUTION SUMMARY TABLE:")
        print(f"  {'TEST KEY':<16} | {'RPN BYTES':<10} | {'RAN':<5} | {'STOP CODE':<10} | {'TRILED':<8} | {'VERDICT'}")
        print("  " + "-" * 70)
        for key, res in summary_results.items():
            rpn_hex = probes[key][1].hex(" ")
            code = res["stop_code"]
            triled = res.get("triled_color", "OFF")
            ran_str = "YES" if res["ran"] else "NO"
            if code == 1:
                verdict = "SUPPORTED (OK)"
            elif code in (6, 9):
                verdict = f"REJECTED ({res['error_name']})"
            elif not res["ran"]:
                verdict = "DID NOT RUN"
            else:
                verdict = f"CODE {code} ({res['error_name']})"
            print(f"  {key:<16} | {rpn_hex:<10} | {ran_str:<5} | {code:<10} | {triled:<8} | {verdict}")
        print("=" * 74)


if __name__ == "__main__":
    main()
