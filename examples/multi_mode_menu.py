#!/usr/bin/env python3
"""Multi-Mode Interactive Robot Menu for K'NEX Control Box.

Demonstrates an interactive multi-mode embedded robotics application running
untethered on the physical K'NEX Control Box:
  - Line 0-3 LCD dynamic menu with acoustic tone cues.
  - Port 1 Push Button cyclic selection (Hold/press button on candidate mode).
  - Mode 1: Autonomous Roam & Ultrasonic Obstacle Avoidance (Port 2 < 20 cm).
  - Mode 2: Perimeter Sentry Guard (detects intruder < 30 cm, sounds alarm & warning twitch).
  - Mode 3: Dance Jukebox (synchronized choreography with musical chimes).
  - Pressing Port 1 Push Button in any mode safely exits back to the Main Menu!

Hardware Setup:
  - Motors: Port A & Port B
  - Push Button: Port 1
  - Ultrasonic Distance Sensor: Port 2
  - Target Slot: Stored Slot 2 (empty)
"""

from __future__ import annotations

import argparse
from datetime import datetime
from pathlib import Path
import struct
import sys

# Ensure knexflow_library is importable
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

from knexflow_library.audio_compiler import compile_tone_payload
from knexflow_library.compiler import (
    _WhileFlowItem,
    CONTROL_PROGRAM_CAPACITY,
    PROGRAM_HEADER_LENGTH,
    _compile_display_text_bytes,
    _compile_simple_number,
)
from knexflow_library.disassembler import disassemble_program
from knexflow_library.packages import (
    CompiledProgram,
    build_sound_area,
    import_sound_bundle,
)
from knexflow_library.transport import HidApiTransport, ProgramUploader


def build_multi_mode_program(
    bundle_path: Path,
    name: str = "Robot Menu",
) -> CompiledProgram:
    """Build the multi-mode interactive robot menu compiled package."""
    # 1. Prepare Sound Assets
    # Sounds 3 and 4 from bundle:
    #   Index 3 = Ascending Chime (success / fanfare)
    #   Index 4 = Two-tone Alert Alarm (obstacle / intruder)
    bundled_sounds, _ = import_sound_bundle(bundle_path)
    snd_alert = bundled_sounds[0]   # 880->1175 Hz
    snd_chime = bundled_sounds[1]   # C5->E5->G5

    # Synthesize menu cue tones:
    snd_c5 = compile_tone_payload("C5", 0.25)
    snd_e5 = compile_tone_payload("E5", 0.25)
    snd_g5 = compile_tone_payload("G5", 0.25)
    snd_c6 = compile_tone_payload("C6", 0.35)

    sounds = [
        snd_c5,     # 0: Menu Cue 1 (C5)
        snd_e5,     # 1: Menu Cue 2 (E5)
        snd_g5,     # 2: Menu Cue 3 (G5)
        snd_chime,  # 3: Ascending Chime (Startup / Confirm)
        snd_alert,  # 4: Alert Alarm (Obstacle / Intruder)
        snd_c6,     # 5: Victory Beep (C6)
    ]
    sound_area, sound_len, sound_chk = build_sound_area(sounds)

    items_list: list[_WhileFlowItem] = []
    cur_id = 0

    def make_item(kind: str) -> _WhileFlowItem:
        nonlocal cur_id
        item = _WhileFlowItem(kind, cur_id)
        cur_id += 1
        items_list.append(item)
        return item

    def make_text_node(line: int, text: str) -> _WhileFlowItem:
        it = make_item("display_text")
        it.pcode = bytearray(b"\x0f") + it.id.to_bytes(2, "big") + _compile_display_text_bytes(line, text)
        return it

    def make_sound_node(sound_id: int, action: int = 1, volume: int = 100) -> _WhileFlowItem:
        it = make_item("output_sound")
        it.pcode = bytearray(b"\x0a") + it.id.to_bytes(2, "big") + bytes((sound_id, action, volume))
        return it

    def make_wait_node(seconds: float) -> _WhileFlowItem:
        it = make_item("wait")
        it.pcode = bytearray(b"\x0c") + it.id.to_bytes(2, "big") + _compile_simple_number(str(seconds), "wait", 0, 60)
        return it

    def make_stop_all_node() -> _WhileFlowItem:
        it = make_item("stop_motors")
        pcode = bytearray(b"\x09") + it.id.to_bytes(2, "big") + b"\x01"
        pcode.extend(_compile_simple_number("0", "action", 0, 0))
        pcode.extend(b"\x00\x04")
        for m in range(4):
            pcode.extend(bytes((m, 0)))
            pcode.extend(_compile_simple_number("0", "power", 0, 0))
        it.pcode = pcode
        return it

    def make_motor_pair_node(speed_a: int, speed_b: int, rotations: float | None = None) -> _WhileFlowItem:
        it = make_item("motor")
        if rotations is not None and rotations > 0:
            pcode = bytearray(b"\x09") + it.id.to_bytes(2, "big") + b"\x03"  # rotations
            pcode.extend(_compile_simple_number(str(rotations), "rotations", 0.1, 1000))
            pcode.extend(bytes((0x03, 2)))  # wait mask A+B, 2 motors
        else:
            pcode = bytearray(b"\x09") + it.id.to_bytes(2, "big") + b"\x01"  # run indefinite
            pcode.extend(_compile_simple_number("0", "action", 0, 0))
            pcode.extend(bytes((0, 2)))  # no wait, 2 motors

        dir_a = 1 if speed_a >= 0 else 2
        pcode.extend(bytes((0, dir_a)))
        pcode.extend(_compile_simple_number(str(abs(speed_a)), "speed", 1, 100))

        dir_b = 1 if speed_b >= 0 else 2
        pcode.extend(bytes((1, dir_b)))
        pcode.extend(_compile_simple_number(str(abs(speed_b)), "speed", 1, 100))
        it.pcode = pcode
        return it

    def make_button_decision() -> _WhileFlowItem:
        """Create a decision node checking: button(1) == 1."""
        it = make_item("decision")
        pcode = bytearray(b"\x0e") + it.id.to_bytes(2, "big")
        pcode.append(0)  # ==
        pcode.extend(b"\x08\x60\x10")  # Port 1 button (0x60 + 0)
        pcode.extend(b"\x07" + struct.pack(">f", 1.0) + b"\x10")  # float 1.0
        it.pcode = pcode
        return it

    def make_dist_decision(threshold_mm: int) -> _WhileFlowItem:
        """Create a decision node checking: distance(2) < threshold_mm."""
        it = make_item("decision")
        pcode = bytearray(b"\x0e") + it.id.to_bytes(2, "big")
        pcode.append(4)  # <
        pcode.extend(b"\x08\x01\x10")  # Port 2 distance sensor (method 0, port index 1)
        pcode.extend(_compile_simple_number(str(threshold_mm), "threshold", 0, 2500))
        it.pcode = pcode
        return it

    # =========================================================================
    # Flowchart Graph Assembly
    # =========================================================================

    # 1. Startup banner & chime
    start = make_item("start")
    start.pcode = bytearray(b"\x01\x00\x00")

    snd_welcome = make_sound_node(3, action=1)  # Ascending Chime
    t_welc1 = make_text_node(0, "MULTI-MODE ROBOT")
    t_welc2 = make_text_node(1, "K'NEX FLOW EMBED")
    t_welc3 = make_text_node(2, "SELECT A MODE:")
    t_welc4 = make_text_node(3, "BTN 1 = CONFIRM")
    w_welc = make_wait_node(1.5)

    start.next1 = snd_welcome
    snd_welcome.next1 = t_welc1
    t_welc1.next1 = t_welc2
    t_welc2.next1 = t_welc3
    t_welc3.next1 = t_welc4
    t_welc4.next1 = w_welc

    # -------------------------------------------------------------------------
    # MENU CANDIDATE 1: ROAM AVOID
    # -------------------------------------------------------------------------
    m1_t1 = make_text_node(0, "ROBOT MENU:")
    m1_t2 = make_text_node(1, "> 1. ROAM AVOID")
    m1_t3 = make_text_node(2, "PRESS BTN 1 TO RUN")
    m1_t4 = make_text_node(3, "WAIT TO CYCLE...")
    m1_snd = make_sound_node(0, action=0)  # Cue 1 (C5)
    m1_wait = make_wait_node(2.0)
    m1_dec = make_button_decision()

    w_welc.next1 = m1_t1
    m1_t1.next1 = m1_t2
    m1_t2.next1 = m1_t3
    m1_t3.next1 = m1_t4
    m1_t4.next1 = m1_snd
    m1_snd.next1 = m1_wait
    m1_wait.next1 = m1_dec

    # -------------------------------------------------------------------------
    # MENU CANDIDATE 2: SENTRY GUARD
    # -------------------------------------------------------------------------
    m2_t1 = make_text_node(0, "ROBOT MENU:")
    m2_t2 = make_text_node(1, "> 2. SENTRY GUARD")
    m2_t3 = make_text_node(2, "PRESS BTN 1 TO RUN")
    m2_t4 = make_text_node(3, "WAIT TO CYCLE...")
    m2_snd = make_sound_node(1, action=0)  # Cue 2 (E5)
    m2_wait = make_wait_node(2.0)
    m2_dec = make_button_decision()

    m1_dec.next2 = m2_t1  # If button 1 not pressed at M1, go to M2
    m2_t1.next1 = m2_t2
    m2_t2.next1 = m2_t3
    m2_t3.next1 = m2_t4
    m2_t4.next1 = m2_snd
    m2_snd.next1 = m2_wait
    m2_wait.next1 = m2_dec

    # -------------------------------------------------------------------------
    # MENU CANDIDATE 3: DANCE JUKEBOX
    # -------------------------------------------------------------------------
    m3_t1 = make_text_node(0, "ROBOT MENU:")
    m3_t2 = make_text_node(1, "> 3. DANCE JUKEBOX")
    m3_t3 = make_text_node(2, "PRESS BTN 1 TO RUN")
    m3_t4 = make_text_node(3, "WAIT TO CYCLE...")
    m3_snd = make_sound_node(2, action=0)  # Cue 3 (G5)
    m3_wait = make_wait_node(2.0)
    m3_dec = make_button_decision()

    m2_dec.next2 = m3_t1  # If button 1 not pressed at M2, go to M3
    m3_t1.next1 = m3_t2
    m3_t2.next1 = m3_t3
    m3_t3.next1 = m3_t4
    m3_t4.next1 = m3_snd
    m3_snd.next1 = m3_wait
    m3_wait.next1 = m3_dec
    m3_dec.next2 = m1_t1  # LOOPS BACK TO CANDIDATE 1!

    # =========================================================================
    # MODE 1 IMPLEMENTATION: ROAM AVOID
    # =========================================================================
    m1_start_snd = make_sound_node(3, action=1)
    m1_run_t1 = make_text_node(0, "MODE 1: ROAMING")
    m1_run_t2 = make_text_node(1, "ULTRASONIC GUARD")
    m1_run_t3 = make_text_node(2, "FORWARD 30% SPEED")
    m1_run_t4 = make_text_node(3, "BTN 1 TO MENU")

    # Mode 1 Button Killswitch / Exit check
    m1_btn_check = make_button_decision()

    # Exit branch: Stop motors and return to menu
    m1_exit_stop = make_stop_all_node()
    m1_exit_t1 = make_text_node(0, "ROAM COMPLETED")
    m1_exit_t2 = make_text_node(1, "RETURNING MENU")
    m1_exit_snd = make_sound_node(0, action=1)
    m1_exit_wait = make_wait_node(1.0)

    m1_exit_stop.next1 = m1_exit_t1
    m1_exit_t1.next1 = m1_exit_t2
    m1_exit_t2.next1 = m1_exit_snd
    m1_exit_snd.next1 = m1_exit_wait
    m1_exit_wait.next1 = m1_t1  # Back to Menu Candidate 1!

    # Distance check (< 200 mm)
    m1_dist_check = make_dist_decision(200)

    # Obstacle branch: Alert, Reverse, Pivot Right
    m1_obs_stop = make_stop_all_node()
    m1_obs_t1 = make_text_node(1, "OBSTACLE DETECT!")
    m1_obs_snd = make_sound_node(4, action=1)  # Alert chime
    m1_obs_rev = make_motor_pair_node(-30, -30, rotations=1.2)  # Back up 1.2 rot
    m1_obs_turn = make_motor_pair_node(30, -30, rotations=0.8)   # Pivot turn 0.8 rot
    m1_obs_res = make_text_node(1, "ULTRASONIC GUARD")

    m1_obs_stop.next1 = m1_obs_t1
    m1_obs_t1.next1 = m1_obs_snd
    m1_obs_snd.next1 = m1_obs_rev
    m1_obs_rev.next1 = m1_obs_turn
    m1_obs_turn.next1 = m1_obs_res
    m1_obs_res.next1 = m1_btn_check  # Loop back to button check!

    # Clear path branch: Drive forward indefinitely
    m1_fwd = make_motor_pair_node(30, 30)
    m1_fwd_wait = make_wait_node(0.1)
    m1_fwd.next1 = m1_fwd_wait
    m1_fwd_wait.next1 = m1_btn_check  # Loop back to button check!

    # Wire Mode 1 entry
    m1_dec.next1 = m1_start_snd
    m1_start_snd.next1 = m1_run_t1
    m1_run_t1.next1 = m1_run_t2
    m1_run_t2.next1 = m1_run_t3
    m1_run_t3.next1 = m1_run_t4
    m1_run_t4.next1 = m1_btn_check

    m1_btn_check.next1 = m1_exit_stop     # Button pressed -> Exit
    m1_btn_check.next2 = m1_dist_check    # Button not pressed -> Distance check
    m1_dist_check.next1 = m1_obs_stop     # Distance < 200 mm -> Obstacle avoid
    m1_dist_check.next2 = m1_fwd          # Distance >= 200 mm -> Drive forward

    # =========================================================================
    # MODE 2 IMPLEMENTATION: SENTRY GUARD
    # =========================================================================
    m2_start_snd = make_sound_node(3, action=1)
    m2_stop_mot = make_stop_all_node()
    m2_run_t1 = make_text_node(0, "MODE 2: SENTRY")
    m2_run_t2 = make_text_node(1, "SCANNING PERIMETER")
    m2_run_t3 = make_text_node(2, "ARMED (30 CM)")
    m2_run_t4 = make_text_node(3, "BTN 1 TO MENU")

    # Mode 2 Button Exit check
    m2_btn_check = make_button_decision()

    # Exit branch: Return to menu
    m2_exit_t1 = make_text_node(0, "SENTRY DISARMED")
    m2_exit_t2 = make_text_node(1, "RETURNING MENU")
    m2_exit_snd = make_sound_node(0, action=1)
    m2_exit_wait = make_wait_node(1.0)

    m2_exit_t1.next1 = m2_exit_t2
    m2_exit_t2.next1 = m2_exit_snd
    m2_exit_snd.next1 = m2_exit_wait
    m2_exit_wait.next1 = m1_t1  # Back to Menu Candidate 1!

    # Sentry Distance check (< 300 mm / 30 cm)
    m2_dist_check = make_dist_decision(300)

    # Intruder alert branch: Alert sound, Warning twitch step
    m2_intruder_t1 = make_text_node(1, "INTRUDER ALERT!")
    m2_intruder_snd = make_sound_node(4, action=1)  # Alarm chime
    m2_twitch_fwd = make_motor_pair_node(30, 30, rotations=0.25)
    m2_twitch_rev = make_motor_pair_node(-30, -30, rotations=0.25)
    m2_twitch_wait = make_wait_node(0.5)
    m2_intruder_res = make_text_node(1, "SCANNING PERIMETER")

    m2_intruder_t1.next1 = m2_intruder_snd
    m2_intruder_snd.next1 = m2_twitch_fwd
    m2_twitch_fwd.next1 = m2_twitch_rev
    m2_twitch_rev.next1 = m2_twitch_wait
    m2_twitch_wait.next1 = m2_intruder_res
    m2_intruder_res.next1 = m2_btn_check  # Loop back to button check!

    # Clear perimeter branch: idle pause
    m2_idle_wait = make_wait_node(0.15)
    m2_idle_wait.next1 = m2_btn_check  # Loop back to button check!

    # Wire Mode 2 entry
    m2_dec.next1 = m2_start_snd
    m2_start_snd.next1 = m2_stop_mot
    m2_stop_mot.next1 = m2_run_t1
    m2_run_t1.next1 = m2_run_t2
    m2_run_t2.next1 = m2_run_t3
    m2_run_t3.next1 = m2_run_t4
    m2_run_t4.next1 = m2_btn_check

    m2_btn_check.next1 = m2_exit_t1       # Button pressed -> Disarm & Exit
    m2_btn_check.next2 = m2_dist_check    # Button not pressed -> Distance check
    m2_dist_check.next1 = m2_intruder_t1  # Distance < 300 mm -> Intruder alert
    m2_dist_check.next2 = m2_idle_wait    # Distance >= 300 mm -> Idle scan

    # =========================================================================
    # MODE 3 IMPLEMENTATION: DANCE JUKEBOX
    # =========================================================================
    m3_start_snd = make_sound_node(3, action=1)
    m3_run_t1 = make_text_node(0, "MODE 3: JUKEBOX")
    m3_run_t2 = make_text_node(1, "DANCING ROBOT!")
    m3_run_t3 = make_text_node(2, "FEAT. MOTORS A&B")

    # Move 1: Spin Left with Victory Tone
    m3_d1_mot = make_motor_pair_node(-35, 35, rotations=0.8)
    m3_d1_snd = make_sound_node(5, action=1)  # C6

    # Move 2: Spin Right with Mid Tone
    m3_d2_mot = make_motor_pair_node(35, -35, rotations=0.8)
    m3_d2_snd = make_sound_node(2, action=1)  # G5

    # Move 3: Joyous Wiggle Bow
    m3_d3_fwd = make_motor_pair_node(30, 30, rotations=0.3)
    m3_d3_rev = make_motor_pair_node(-30, -30, rotations=0.3)
    m3_d3_snd = make_sound_node(3, action=1)  # Chime fanfare

    # Dance Finale
    m3_fin_t1 = make_text_node(0, "DANCE COMPLETE!")
    m3_fin_t2 = make_text_node(1, "RETURNING MENU")
    m3_fin_wait = make_wait_node(1.5)

    m3_dec.next1 = m3_start_snd
    m3_start_snd.next1 = m3_run_t1
    m3_run_t1.next1 = m3_run_t2
    m3_run_t2.next1 = m3_run_t3
    m3_run_t3.next1 = m3_d1_mot
    m3_d1_mot.next1 = m3_d1_snd
    m3_d1_snd.next1 = m3_d2_mot
    m3_d2_mot.next1 = m3_d2_snd
    m3_d2_snd.next1 = m3_d3_fwd
    m3_d3_fwd.next1 = m3_d3_rev
    m3_d3_rev.next1 = m3_d3_snd
    m3_d3_snd.next1 = m3_fin_t1
    m3_fin_t1.next1 = m3_fin_t2
    m3_fin_t2.next1 = m3_fin_wait
    m3_fin_wait.next1 = m1_t1  # Back to Menu Candidate 1!

    # =========================================================================
    # Bytecode Assembly and Address Fixup Pass
    # =========================================================================
    code = bytearray()
    decision_gotos: list[_WhileFlowItem] = []

    def compile_chain(node: _WhileFlowItem) -> None:
        cur: _WhileFlowItem | None = node
        while cur is not None:
            if cur.address != 0:
                break
            cur.address = PROGRAM_HEADER_LENGTH + len(code)
            code.extend(cur.pcode)
            if cur.kind != "decision":
                next_node = cur.next1
            else:
                next_node = cur.next1
                alt = cur.next2
                assert alt is not None
                cur.fixups.append((alt, (PROGRAM_HEADER_LENGTH + len(code)) - cur.address))
                code.extend(b"\x00\x00")
                if alt.address == 0 and alt not in decision_gotos:
                    decision_gotos.append(alt)

            if next_node is not None and next_node.address != 0:
                cur.fixups.append((next_node, (PROGRAM_HEADER_LENGTH + len(code)) - cur.address))
                code.extend(b"\x00\x00")
                code[cur.address - PROGRAM_HEADER_LENGTH] |= 0x80
                next_node = None
            cur = next_node

    compile_chain(start)
    while decision_gotos:
        chain_head = decision_gotos.pop(0)
        compile_chain(chain_head)

    # Apply all forward & backward jump fixups
    for it in items_list:
        for target, offset in it.fixups:
            target_addr = target.address
            pos = (it.address - PROGRAM_HEADER_LENGTH) + offset
            code[pos : pos + 2] = target_addr.to_bytes(2, "big")

    safe_name = name[:20]
    control = bytearray(CONTROL_PROGRAM_CAPACITY)
    control[0:2] = PROGRAM_HEADER_LENGTH.to_bytes(2, "big")
    now = datetime.now()
    control[65:71] = bytes((now.year % 100, now.month, now.day, now.hour, now.minute, now.second))
    enc_name = safe_name.encode("utf-16-be")
    control[71] = len(safe_name)
    control[72 : 72 + len(enc_name)] = enc_name
    control[PROGRAM_HEADER_LENGTH : PROGRAM_HEADER_LENGTH + len(code)] = code

    # Declare required hardware in header:
    control[40] = 16  # Motor A
    control[41] = 16  # Motor B
    control[32] = 3   # Sensor 1 = Push Button
    control[33] = 1   # Sensor 2 = Ultrasonic Distance Sensor

    return CompiledProgram(
        name=safe_name,
        control_program=bytes(control),
        control_program_length=PROGRAM_HEADER_LENGTH + len(code),
        sound_area=sound_area,
        sound_length=sound_len,
        sound_checksum=sound_chk,
        compiler="knexflow-python (interactive multi-mode menu)",
        metadata={
            "motorPorts": ["A", "B"],
            "outputChannels": [],
            "sensors": [
                {"port": 1, "type": "Button"},
                {"port": 2, "type": "Ultrasonic"},
            ],
            "soundAssetsCount": len(sounds),
        },
    )


def main() -> int:
    parser = argparse.ArgumentParser(description="Multi-Mode Interactive Robot Menu for K'NEX Control Box.")
    parser.add_argument("--slot", type=int, default=2, help="Stored program slot to upload to (default: 2)")
    parser.add_argument("--upload", action="store_true", help="Upload compiled package to Control Box slot")
    parser.add_argument("--disasm", action="store_true", help="Print disassembled bytecode mnemonics")
    args = parser.parse_args()

    bundle_path = Path(__file__).resolve().parent / "sound_assets" / "robot_sounds.knexsound"
    if not bundle_path.exists():
        print(f"Error: Sound bundle not found at {bundle_path}", file=sys.stderr)
        return 1

    print("=" * 68)
    print("  K'NEX MULTI-MODE INTERACTIVE ROBOT COMPILER")
    print("=" * 68)
    print(f"[*] Building interactive package with 6 sound assets & flowchart graph...")

    pkg = build_multi_mode_program(bundle_path, name="Robot Menu")
    print(f"[+] Program Name:          '{pkg.name}'")
    print(f"[+] Bytecode Length:       {pkg.control_program_length} bytes (usable: {pkg.control_program_length - PROGRAM_HEADER_LENGTH} bytes)")
    print(f"[+] Sound Flash Area:      {pkg.sound_length} bytes (checksum: {pkg.sound_checksum})")
    print(f"[+] Sound Assets:          {pkg.metadata.get('soundAssetsCount')} sounds")
    print(f"[+] Required Hardware:     Motors A, B; Port 1 Button, Port 2 Ultrasonic")

    if args.disasm:
        print("\n" + "=" * 68)
        print("  DISASSEMBLED FLOWCHART BYTECODE")
        print("=" * 68)
        print(pkg.disassemble())

    if args.upload:
        print(f"\n[*] Connecting to K'NEX Control Box via USB HID to upload to Slot {args.slot}...")
        transport = HidApiTransport.open_first()
        try:
            uploader = ProgramUploader(transport)
            res = uploader.upload_to_slot(args.slot, pkg)
            print(f"[+] Upload SUCCESS: Program verified in Slot {res.slot} ('{res.program_name}')")
            print("\n" + "=" * 68)
            print("  READY TO RUN ON HARDWARE!")
            print("=" * 68)
            print("Instructions:")
            print("  1. Disconnect USB or leave connected.")
            print(f"  2. On the Control Box keypad, select Slot {args.slot} ('Robot Menu').")
            print("  3. Press the green RUN button to launch.")
            print("  4. Watch the LCD cycle through the modes:")
            print("       > 1. ROAM AVOID   (Ultrasonic roaming & avoidance)")
            print("       > 2. SENTRY GUARD (Perimeter alarm & warning step)")
            print("       > 3. DANCE JUKEBOX(Musical dance choreography)")
            print("  5. Press Button 1 to select the active mode!")
            print("  6. Press Button 1 while running to return to the Main Menu!")
            print("=" * 68)
        finally:
            transport.close()
    else:
        print("\n[i] Compilation successful. Pass --upload to transfer to Control Box Slot 2.")

    return 0


if __name__ == "__main__":
    sys.exit(main())
