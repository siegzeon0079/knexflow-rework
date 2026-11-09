"""Sound-Enabled Continuous Obstacle Avoidance Routine with Push Button Kill Switch.

Combines ultrasonic sensing, autonomous obstacle avoidance, ISD2130 audio playback,
and multi-line LCD status banners into a continuous native flowchart loop:
  1. Startup: Plays a 3-tone ascending startup chime (Sound ID 1: C5->E5->G5)
     through the Control Box speaker, displays 'RUNNING AVOID / BTN 1 TO STOP'.
  2. Forward Drive: Drives Motors A & B forward at 30% power continuously.
  3. Obstacle Alert & Avoid: When an obstacle is detected within 20 cm on Port 2:
     - Immediately displays 'OBSTACLE DETECT! / BACKING UP...'
     - Emits a high-frequency two-tone alert chime (Sound ID 0: 880->1175 Hz)
     - Reverses Motors A & B for 1.5 rotations
     - Automatically resumes forward driving!
  4. Physical Kill Switch: Pressing Push Button on Port 1 at any time:
     - Immediately halts all motors
     - Displays 'PROGRAM STOPPED / BY BUTTON 1'
     - Cleanly exits

Uses bundled ISD2130 sound assets from 'examples/sound_assets/robot_sounds.knexsound'.
Uploads to Stored Program Slot 0 on the physical Control Box.
"""

from __future__ import annotations

from datetime import datetime
from pathlib import Path
import struct
import sys

# Ensure knexflow_library is importable
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

from knexflow_library.compiler import (
    _WhileFlowItem,
    PROGRAM_HEADER_LENGTH,
    CONTROL_PROGRAM_CAPACITY,
    _compile_simple_number,
    _compile_display_text_bytes,
)
from knexflow_library.disassembler import disassemble_program
from knexflow_library.packages import (
    CompiledProgram,
    build_sound_area,
    import_sound_bundle,
)
from knexflow_library.transport import HidApiTransport, ProgramUploader


def build_sound_avoidance_program(
    bundle_path: Path,
    name: str = "Sound Avoid",
) -> CompiledProgram:
    """Build a continuous obstacle avoidance flowchart with ISD2130 audio and button stop."""
    # 1. Load sound bundle
    sounds, bundle_meta = import_sound_bundle(bundle_path)
    sound_area, sound_len, sound_chk = build_sound_area(sounds)

    items_list: list[_WhileFlowItem] = []
    cur_id = 0

    def make_item(kind: str) -> _WhileFlowItem:
        nonlocal cur_id
        item = _WhileFlowItem(kind, cur_id)
        cur_id += 1
        items_list.append(item)
        return item

    # 1. Start node
    start = make_item("start")
    start.pcode = bytearray(b"\x01\x00\x00")

    # 2. Startup chime: Sound ID 1 (success chime, once-wait, 100% vol)
    snd_start = make_item("output_sound")
    snd_start.pcode = bytearray(b"\x0a") + snd_start.id.to_bytes(2, "big") + bytes((1, 1, 100))

    # 3. Initial LCD Status
    msg1 = make_item("display_text")
    msg1.pcode = bytearray(b"\x0f") + msg1.id.to_bytes(2, "big") + _compile_display_text_bytes(1, "RUNNING AVOID")

    msg2 = make_item("display_text")
    msg2.pcode = bytearray(b"\x0f") + msg2.id.to_bytes(2, "big") + _compile_display_text_bytes(2, "BTN 1 TO STOP")

    # 4. Decision 1: Is Button on Port 1 Pressed? (button(1) == 1)
    btn_dec = make_item("decision")
    pcode_btn = bytearray(b"\x0e") + btn_dec.id.to_bytes(2, "big")
    pcode_btn.append(0)  # ==
    pcode_btn.extend(b"\x08\x60\x10")  # port 1 button (0x60 + 0)
    pcode_btn.extend(b"\x07" + struct.pack(">f", 1.0) + b"\x10")  # float 1.0
    btn_dec.pcode = pcode_btn

    # 5. Stop Branch (Triggered by Button 1)
    stop_msg1 = make_item("display_text")
    stop_msg1.pcode = bytearray(b"\x0f") + stop_msg1.id.to_bytes(2, "big") + _compile_display_text_bytes(1, "PROGRAM STOPPED")

    stop_msg2 = make_item("display_text")
    stop_msg2.pcode = bytearray(b"\x0f") + stop_msg2.id.to_bytes(2, "big") + _compile_display_text_bytes(2, "BY BUTTON 1")

    stop_motors = make_item("stop_motors")
    pcode_stop = bytearray(b"\x09") + stop_motors.id.to_bytes(2, "big") + b"\x01"
    pcode_stop.extend(_compile_simple_number("0", "action", 0, 0))
    pcode_stop.extend(b"\x00\x04")
    for m in range(4):
        pcode_stop.extend(bytes((m, 0)))
        pcode_stop.extend(_compile_simple_number("0", "power", 0, 0))
    stop_motors.pcode = pcode_stop

    stop_thread = make_item("stop")
    stop_thread.pcode = bytearray(b"\x03\x00\x01")

    # 6. Decision 2: Is Obstacle closer than 200 mm? (distance(2) < 200)
    dist_dec = make_item("decision")
    pcode_dist = bytearray(b"\x0e") + dist_dec.id.to_bytes(2, "big")
    pcode_dist.append(4)  # <
    pcode_dist.extend(b"\x08\x01\x10")  # port 2 distance sensor (port - 1 = 1)
    pcode_dist.extend(_compile_simple_number("200", "threshold", 0, 2500))
    dist_dec.pcode = pcode_dist

    # 7. Obstacle Avoidance Branch (Distance < 200 mm)
    obs_msg1 = make_item("display_text")
    obs_msg1.pcode = bytearray(b"\x0f") + obs_msg1.id.to_bytes(2, "big") + _compile_display_text_bytes(1, "OBSTACLE DETECT!")

    obs_msg2 = make_item("display_text")
    obs_msg2.pcode = bytearray(b"\x0f") + obs_msg2.id.to_bytes(2, "big") + _compile_display_text_bytes(2, "BACKING UP...")

    # Obstacle Alert Chime: Sound ID 0 (alert chime, once-wait, 100% vol)
    snd_alert = make_item("output_sound")
    snd_alert.pcode = bytearray(b"\x0a") + snd_alert.id.to_bytes(2, "big") + bytes((0, 1, 100))

    # Reverse Motors A & B for 1.5 rotations
    rev_mot = make_item("motor")
    pcode_rev = bytearray(b"\x09") + rev_mot.id.to_bytes(2, "big") + b"\x03"  # rotations
    pcode_rev.extend(_compile_simple_number("1.5", "rotations", 0.1, 1000))
    pcode_rev.extend(bytes((0x03, 2)))  # wait mask A+B, 2 motors
    pcode_rev.extend(bytes((0, 2)))  # Motor A reverse
    pcode_rev.extend(_compile_simple_number("30", "speed", 1, 100))
    pcode_rev.extend(bytes((1, 2)))  # Motor B reverse
    pcode_rev.extend(_compile_simple_number("30", "speed", 1, 100))
    rev_mot.pcode = pcode_rev

    obs_resume = make_item("display_text")
    obs_resume.pcode = bytearray(b"\x0f") + obs_resume.id.to_bytes(2, "big") + _compile_display_text_bytes(1, "RUNNING AVOID")

    # 8. Clear Path Branch (Distance >= 200 mm)
    fwd_mot = make_item("motor")
    pcode_fwd = bytearray(b"\x09") + fwd_mot.id.to_bytes(2, "big") + b"\x01"  # run indefinite
    pcode_fwd.extend(_compile_simple_number("0", "action", 0, 0))
    pcode_fwd.extend(bytes((0, 2)))  # no wait, 2 motors
    pcode_fwd.extend(bytes((0, 1)))  # Motor A forward
    pcode_fwd.extend(_compile_simple_number("30", "speed", 1, 100))
    pcode_fwd.extend(bytes((1, 1)))  # Motor B forward
    pcode_fwd.extend(_compile_simple_number("30", "speed", 1, 100))
    fwd_mot.pcode = pcode_fwd

    fwd_wait = make_item("wait")
    fwd_wait.pcode = bytearray(b"\x0c") + fwd_wait.id.to_bytes(2, "big") + _compile_simple_number("0.1", "wait", 0, 60)

    # Wire flowchart connections
    start.next1 = snd_start
    snd_start.next1 = msg1
    msg1.next1 = msg2
    msg2.next1 = btn_dec

    # Button pressed branch -> Stop
    btn_dec.next1 = stop_msg1
    stop_msg1.next1 = stop_msg2
    stop_msg2.next1 = stop_motors
    stop_motors.next1 = stop_thread

    # Button not pressed branch -> Distance check
    btn_dec.next2 = dist_dec

    # Obstacle branch -> Alert msg, Alert sound, Reverse, Loop back to button check
    dist_dec.next1 = obs_msg1
    obs_msg1.next1 = obs_msg2
    obs_msg2.next1 = snd_alert
    snd_alert.next1 = rev_mot
    rev_mot.next1 = obs_resume
    obs_resume.next1 = btn_dec  # LOOP BACK

    # Clear path branch -> Drive forward, Wait 0.1s, Loop back to button check
    dist_dec.next2 = fwd_mot
    fwd_mot.next1 = fwd_wait
    fwd_wait.next1 = btn_dec  # LOOP BACK

    # Compile flowchart graph into bytecode with fixups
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
                if alt.address == 0:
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

    # Apply jump fixups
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
        compiler="knexflow-python (sound-enabled obstacle avoidance)",
        metadata={
            "motorPorts": ["A", "B"],
            "outputChannels": [],
            "sensorPorts": [1, 2],
            "soundBundle": str(bundle_path),
            "soundAssets": len(sounds),
        },
    )


def main():
    print("=== K'NEX Control Box Sound-Enabled Obstacle Avoidance Routine ===")
    bundle_file = Path(__file__).resolve().parent / "sound_assets" / "robot_sounds.knexsound"
    if not bundle_file.exists():
        print(f"Error: Sound bundle not found at {bundle_file}")
        sys.exit(1)

    print(f"\n1. Building program with bundled sound assets from {bundle_file.name}...")
    program = build_sound_avoidance_program(bundle_file, "Sound Avoid")
    print(f"   Name:           {program.name}")
    print(f"   Control Length: {program.control_program_length} bytes")
    print(f"   Sound Area:     {program.sound_length} bytes (checksum: {program.sound_checksum})")
    print(f"   Hardware:       Motors {program.metadata['motorPorts']}; Sensors {program.metadata['sensorPorts']}")

    print("\n2. Program Disassembly:")
    print(disassemble_program(program))

    target_slot = 0
    print(f"\n3. Uploading to Stored Program Slot {target_slot} on physical Control Box via USB...")
    transport = HidApiTransport.open_first()
    try:
        uploader = ProgramUploader(transport)
        result = uploader.upload_to_slot(target_slot, program)
        print(f"\n[SUCCESS] Upload verified in Slot {result.slot}: '{result.program_name}' (verified: {result.verified})")
    finally:
        transport.close()

    print("\n" + "=" * 65)
    print("PHYSICAL EXECUTION INSTRUCTIONS:")
    print("1. Ensure robot wheels can spin or place robot on the floor.")
    print("2. On the physical Control Box keypad:")
    print(f"   - Press SELECT / Menu to navigate to Slot {target_slot} ('{result.program_name}').")
    print("   - Press RUN / GO to start.")
    print("3. Behavior to Observe:")
    print("   - Startup: Plays a 3-note ascending chime through the speaker,")
    print("     displays 'RUNNING AVOID / BTN 1 TO STOP'.")
    print("   - Autonomous Drive: Motors A & B drive forward continuously.")
    print("   - Obstacle Avoidance: Wave your hand within 20 cm on Port 2:")
    print("     The speaker plays a sharp 2-tone alert chime, displays")
    print("     'OBSTACLE DETECT! / BACKING UP...', motors reverse 1.5 rot,")
    print("     and forward driving automatically resumes!")
    print("   - Physical Stop: Press the Push Button on Port 1 at any time")
    print("     to instantly halt all motors and exit cleanly.")
    print("=" * 65)


if __name__ == "__main__":
    main()

