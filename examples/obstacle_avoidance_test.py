"""Continuous Ultrasonic Obstacle Avoidance Routine with Push Button Kill Switch.

Uses Ultrasonic Distance Sensor on Port 2 to drive Motors A & B forward continuously.
When an obstacle is detected within 200 mm (20 cm):
  - Displays "OBSTACLE DETECT!"
  - Backs up for 1.5 rotations
  - Automatically resumes driving forward
Runs indefinitely until Push Button on Port 1 is pressed:
  - Immediately stops all motors
  - Displays "PROGRAM STOPPED / BY BUTTON 1"
  - Cleanly exits program

Compiled as a native K'NEX flowchart loop program and uploaded to Stored Slot 0.
"""

from __future__ import annotations

import base64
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
    IMAGE_AREA_CAPACITY,
    _compile_simple_number,
    _compile_display_text_bytes,
    SUPPORTED_BLOCKS,
)
from knexflow_library.disassembler import disassemble_program
from knexflow_library.packages import CompiledProgram
from knexflow_library.transport import HidApiTransport, ProgramUploader


def build_continuous_avoidance_program(name: str = "Obstacle Avoid") -> CompiledProgram:
    """Build a native flowchart loop for continuous obstacle avoidance with button exit."""
    items_list: list[_WhileFlowItem] = []
    cur_id = 0

    def make_item(kind: str) -> _WhileFlowItem:
        nonlocal cur_id
        item = _WhileFlowItem(kind, cur_id)
        cur_id += 1
        items_list.append(item)
        return item

    # 1. Start instruction
    start = make_item("start")
    start.pcode = bytearray(b"\x01\x00\x00")

    # 2. Initial LCD status
    init_msg1 = make_item("display_text")
    init_msg1.pcode = bytearray(b"\x0f") + init_msg1.id.to_bytes(2, "big") + _compile_display_text_bytes(1, "RUNNING AVOID")

    init_msg2 = make_item("display_text")
    init_msg2.pcode = bytearray(b"\x0f") + init_msg2.id.to_bytes(2, "big") + _compile_display_text_bytes(2, "BTN 1 TO STOP")

    # 3. Decision 1: Is Push Button (Port 1) Pressed? (button(1) == 1)
    btn_dec = make_item("decision")
    pcode_btn = bytearray(b"\x0e") + btn_dec.id.to_bytes(2, "big")
    pcode_btn.append(0)  # ==
    pcode_btn.extend(b"\x08\x60\x10")  # port 1 button (0x60 + 0)
    pcode_btn.extend(b"\x07" + struct.pack(">f", 1.0) + b"\x10")  # value 1.0
    btn_dec.pcode = pcode_btn

    # 4. Stop Branch (Executed when Button 1 is pressed)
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

    # 5. Decision 2: Is Obstacle closer than 200 mm? (distance(2) < 200)
    dist_dec = make_item("decision")
    pcode_dist = bytearray(b"\x0e") + dist_dec.id.to_bytes(2, "big")
    pcode_dist.append(4)  # <
    pcode_dist.extend(b"\x08\x01\x10")  # port 2 distance sensor (port - 1 = 1)
    pcode_dist.extend(_compile_simple_number("200", "threshold", 0, 2500))
    dist_dec.pcode = pcode_dist

    # 6. Obstacle Avoidance Branch (Distance < 200 mm)
    obs_msg1 = make_item("display_text")
    obs_msg1.pcode = bytearray(b"\x0f") + obs_msg1.id.to_bytes(2, "big") + _compile_display_text_bytes(1, "OBSTACLE DETECT!")

    obs_msg2 = make_item("display_text")
    obs_msg2.pcode = bytearray(b"\x0f") + obs_msg2.id.to_bytes(2, "big") + _compile_display_text_bytes(2, "BACKING UP...")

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

    # 7. Clear Path Branch (Distance >= 200 mm)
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

    # Wire flowchart edges:
    start.next1 = init_msg1
    init_msg1.next1 = init_msg2
    init_msg2.next1 = btn_dec

    # Button pressed branch -> Stop
    btn_dec.next1 = stop_msg1
    stop_msg1.next1 = stop_msg2
    stop_msg2.next1 = stop_motors
    stop_motors.next1 = stop_thread

    # Button not pressed branch -> Check distance
    btn_dec.next2 = dist_dec

    # Obstacle branch -> Alert, reverse 1.5 rot, loop back to button check
    dist_dec.next1 = obs_msg1
    obs_msg1.next1 = obs_msg2
    obs_msg2.next1 = rev_mot
    rev_mot.next1 = obs_resume
    obs_resume.next1 = btn_dec  # LOOP BACK

    # Clear path branch -> Drive fwd 0.1s, loop back to button check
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

    manifest = {
        "name": safe_name,
        "compiler": "knexflow-python (native flowchart loop)",
        "controlProgram": base64.b64encode(control).decode("ascii"),
        "controlProgramLength": PROGRAM_HEADER_LENGTH + len(code),
        "imageArea": base64.b64encode(bytes(IMAGE_AREA_CAPACITY)).decode("ascii"),
        "imageLength": 0,
        "supportedBlocks": list(SUPPORTED_BLOCKS),
        "motorPorts": ["A", "B"],
        "outputChannels": [],
        "sensorPorts": [1, 2],
        "sensorRequirements": [
            {"port": 1, "sensorId": 3, "type": "push-button", "units": None},
            {"port": 2, "sensorId": 1, "type": "distance", "units": "mm"},
        ],
    }

    return CompiledProgram.from_manifest(manifest)


def main():
    print("=== K'NEX Control Box Continuous Obstacle Avoidance Routine ===")
    print("Feature: Native flowchart loop running until physical Push Button (Port 1) is pressed.")

    print("\n1. Building native loop program...")
    program = build_continuous_avoidance_program("Obstacle Avoid")
    print(f"   Name:     {program.name}")
    print(f"   Length:   {program.control_program_length} bytes")
    print(f"   Requires: Motors {program.metadata['motorPorts']}; Sensors {program.metadata['sensorPorts']}")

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
    print("3. Behavior:")
    print("   - LCD will show 'RUNNING AVOID' / 'BTN 1 TO STOP'.")
    print("   - Motors A & B will drive forward continuously.")
    print("   - Whenever an obstacle is detected within 20 cm on Port 2:")
    print("     LCD shows 'OBSTACLE DETECT!', motors reverse 1.5 rot,")
    print("     and it automatically resumes driving forward!")
    print("4. Press Push Button on Port 1 at ANY TIME:")
    print("   - Motors immediately halt.")
    print("   - LCD displays 'PROGRAM STOPPED / BY BUTTON 1'.")
    print("   - Program cleanly exits.")
    print("=" * 65)


if __name__ == "__main__":
    main()
