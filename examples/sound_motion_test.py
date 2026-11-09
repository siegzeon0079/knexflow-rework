"""ISD2130 Audio Playback, LCD Display, and Coordinated Motor Test.

Tests onboard audio hardware playback on the K'NEX Robotics Control Box
alongside multi-line LCD status banners and encoder-based motor motion:
  1. Displays 'PLAYING AUDIO / ISD2130 CHIP' on the LCD.
  2. Plays a 10-second melodic tune through the onboard speaker via
     opcode 0x0A (OUTPUT_SOUND, once-wait, volume=100%).
  3. Displays 'MOTOR MOTION / A & B: 2 ROT' on the LCD.
  4. Coordinates Motor A and Motor B forward for exactly 2.0 rotations
     at 30% power with wait-for-completion.
  5. Displays 'SOUND + MOTION / TEST COMPLETE' and safely stops.

Uploads to Stored Program Slot 0 on the physical Control Box.
"""

from __future__ import annotations

from datetime import datetime
from pathlib import Path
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
from knexflow_library.packages import CompiledProgram, build_sound_area
from knexflow_library.transport import HidApiTransport, ProgramUploader


def build_sound_motion_program(
    sound_asset_path: Path,
    name: str = "Sound & Motion",
) -> CompiledProgram:
    """Build a complete control program with ISD2130 audio, LCD text, and motor motion."""
    items_list: list[_WhileFlowItem] = []
    cur_id = 0

    def make_item(kind: str) -> _WhileFlowItem:
        nonlocal cur_id
        item = _WhileFlowItem(kind, cur_id)
        cur_id += 1
        items_list.append(item)
        return item

    # 1. Thread start
    start = make_item("start")
    start.pcode = bytearray(b"\x01\x00\x00")

    # 2. Initial LCD Text
    msg1 = make_item("display_text")
    msg1.pcode = bytearray(b"\x0f") + msg1.id.to_bytes(2, "big") + _compile_display_text_bytes(1, "PLAYING AUDIO")

    msg2 = make_item("display_text")
    msg2.pcode = bytearray(b"\x0f") + msg2.id.to_bytes(2, "big") + _compile_display_text_bytes(2, "ISD2130 CHIP")

    # 3. Audio Playback: Sound ID 0, action=1 (once-wait), volume=100%
    # Opcode 0x0A: [0x0A] [item_id: 2B] [sound_id: 1B] [action: 1B] [volume: 1B]
    snd = make_item("output_sound")
    snd.pcode = bytearray(b"\x0a") + snd.id.to_bytes(2, "big") + bytes((0, 1, 100))

    # 4. LCD Text during motion
    msg3 = make_item("display_text")
    msg3.pcode = bytearray(b"\x0f") + msg3.id.to_bytes(2, "big") + _compile_display_text_bytes(1, "MOTOR MOTION")

    msg4 = make_item("display_text")
    msg4.pcode = bytearray(b"\x0f") + msg4.id.to_bytes(2, "big") + _compile_display_text_bytes(2, "A & B: 2 ROT")

    # 5. Coordinated motor motion: Motors A & B forward 2.0 rotations at 30% speed
    mot = make_item("motor")
    pcode_mot = bytearray(b"\x09") + mot.id.to_bytes(2, "big") + b"\x03"  # action 3 = rotations
    pcode_mot.extend(_compile_simple_number("2", "rotations", 0.1, 1000))
    pcode_mot.extend(bytes((0x03, 2)))  # wait mask A+B (bits 0 and 1), 2 motors
    pcode_mot.extend(bytes((0, 1)))  # Motor A forward
    pcode_mot.extend(_compile_simple_number("30", "speed", 1, 100))
    pcode_mot.extend(bytes((1, 1)))  # Motor B forward
    pcode_mot.extend(_compile_simple_number("30", "speed", 1, 100))
    mot.pcode = pcode_mot

    # 6. Completion LCD Text
    msg5 = make_item("display_text")
    msg5.pcode = bytearray(b"\x0f") + msg5.id.to_bytes(2, "big") + _compile_display_text_bytes(1, "SOUND + MOTION")

    msg6 = make_item("display_text")
    msg6.pcode = bytearray(b"\x0f") + msg6.id.to_bytes(2, "big") + _compile_display_text_bytes(2, "TEST COMPLETE")

    # 7. Stop motors safely
    stop_mot = make_item("stop_motors")
    pcode_stop = bytearray(b"\x09") + stop_mot.id.to_bytes(2, "big") + b"\x01"
    pcode_stop.extend(_compile_simple_number("0", "action", 0, 0))
    pcode_stop.extend(b"\x00\x04")
    for m in range(4):
        pcode_stop.extend(bytes((m, 0)))
        pcode_stop.extend(_compile_simple_number("0", "power", 0, 0))
    stop_mot.pcode = pcode_stop

    # 8. Stop thread
    stop = make_item("stop")
    stop.pcode = bytearray(b"\x03\x00\x01")

    # Wire nodes linearly
    start.next1 = msg1
    msg1.next1 = msg2
    msg2.next1 = snd
    snd.next1 = msg3
    msg3.next1 = msg4
    msg4.next1 = mot
    mot.next1 = msg5
    msg5.next1 = msg6
    msg6.next1 = stop_mot
    stop_mot.next1 = stop

    # Compile linear bytecode chain
    code = bytearray()
    cur: _WhileFlowItem | None = start
    while cur is not None:
        cur.address = PROGRAM_HEADER_LENGTH + len(code)
        code.extend(cur.pcode)
        cur = cur.next1

    # Header construction
    safe_name = name[:20]
    control = bytearray(CONTROL_PROGRAM_CAPACITY)
    control[0:2] = PROGRAM_HEADER_LENGTH.to_bytes(2, "big")
    now = datetime.now()
    control[65:71] = bytes((now.year % 100, now.month, now.day, now.hour, now.minute, now.second))
    enc_name = safe_name.encode("utf-16-be")
    control[71] = len(safe_name)
    control[72 : 72 + len(enc_name)] = enc_name
    control[PROGRAM_HEADER_LENGTH : PROGRAM_HEADER_LENGTH + len(code)] = code

    # Declare required hardware: Motors A & B
    control[40] = 16  # Motor A
    control[41] = 16  # Motor B

    # Build sound area from raw compressed ISD2130 asset
    sound_bytes = sound_asset_path.read_bytes()
    sound_area, sound_len, sound_chk = build_sound_area([sound_bytes])

    return CompiledProgram(
        name=safe_name,
        control_program=bytes(control),
        control_program_length=PROGRAM_HEADER_LENGTH + len(code),
        sound_area=sound_area,
        sound_length=sound_len,
        sound_checksum=sound_chk,
        compiler="knexflow-python (ISD2130 audio test)",
        metadata={
            "motorPorts": ["A", "B"],
            "outputChannels": [],
            "sensorPorts": [],
            "soundAssets": 1,
            "soundDurationSec": 9.95,
        },
    )


def main():
    print("=== K'NEX Control Box ISD2130 Audio & Motion Hardware Test ===")
    sound_asset = Path(__file__).resolve().parent / "sound_assets" / "melodic_tune_10s.bin"
    if not sound_asset.exists():
        print(f"Error: Sound asset not found at {sound_asset}")
        sys.exit(1)

    print(f"\n1. Building program with ISD2130 audio asset ({sound_asset.stat().st_size} bytes)...")
    program = build_sound_motion_program(sound_asset, "Sound & Motion")
    print(f"   Program Name:   {program.name}")
    print(f"   Control Length: {program.control_program_length} bytes")
    print(f"   Sound Area:     {program.sound_length} bytes (checksum: {program.sound_checksum})")
    print(f"   Hardware:       Motors {program.metadata['motorPorts']}")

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
    print("1. Ensure your Control Box speaker is unobstructed and wheels are elevated.")
    print("2. On the physical Control Box keypad:")
    print(f"   - Press SELECT / Menu to navigate to Slot {target_slot} ('{result.program_name}').")
    print("   - Press RUN / GO to start.")
    print("3. What to Observe:")
    print("   - Step 1 (Audio): LCD displays 'PLAYING AUDIO / ISD2130 CHIP'.")
    print("     The onboard speaker plays the 10-second melodic chime sequence!")
    print("   - Step 2 (Motion): As soon as the audio finishes, LCD displays")
    print("     'MOTOR MOTION / A & B: 2 ROT', and Motors A & B rotate forward")
    print("     exactly 2.0 rotations with encoder precision!")
    print("   - Step 3 (Done): LCD displays 'SOUND + MOTION / TEST COMPLETE',")
    print("     motors halt, and program cleanly exits.")
    print("=" * 65)


if __name__ == "__main__":
    main()

