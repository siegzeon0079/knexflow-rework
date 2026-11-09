"""PyTello-style K'NEX Control Box programming demonstration.

Run this script directly in PyCharm to compile and inspect your robot program.
If your K'NEX Control Box is connected via USB and 'hidapi' is installed,
you can set UPLOAD_TO_HARDWARE = True to upload directly to Slot 0!
"""

import sys
from pathlib import Path

# Ensure knexflow_library can be imported directly
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

from knexflow_library import KnexBox

UPLOAD_TO_HARDWARE = False  # Set to True when your physical USB control box is plugged in


def main():
    print("=== Creating K'NEX Robot Program (PyTello Style) ===")

    # 1. Instantiate the controller
    box = KnexBox("PyTello Style Robot")

    # 2. Turn on sensor LED on Port 1 and set sensitivity gain to 2
    box.led(port=1, on=True)
    box.gain(port=1, gain=2)

    # 3. Turn on TriLED Output Channel 0 to Red
    box.output(channel=0, value="red")

    # 4. Drive Motor A forward at 50% power
    box.motor("A", speed=50, direction="forward")
    box.wait(2.0)

    # 5. Drive Motor A in reverse at 30% power (you can also pass speed=-30)
    box.motor("A", speed=30, direction="reverse")
    box.wait(1.5)

    # 6. Synchronous paired motors (A and D forward for differential drive)
    box.motor_pair("A", "D", speed1=40, speed2=40, direction1="forward", direction2="forward")
    box.wait(2.0)

    # 7. Stop all motors
    box.stop_all()

    # 8. Compile to validated K'NEX controller bytecode
    print("\nCompiling program...")
    compiled = box.compile()

    print(f"Compilation Successful!")
    print(f"  Program Name:    {compiled.name}")
    print(f"  Bytecode Length: {compiled.control_program_length} bytes")
    print(f"  Motor Ports:     {compiled.metadata['motorPorts']}")
    print(f"  Output Channels: {compiled.metadata['outputChannels']}")
    print(f"  Sensor Ports:    {compiled.metadata['sensorPorts']}")
    print(f"  Sensor Configs:  {compiled.metadata['sensorRequirements']}")

    # 9. Optional: Upload to stored slot 0 on the physical control box
    if UPLOAD_TO_HARDWARE:
        print("\nUploading to physical K'NEX Control Box Slot 0...")
        result = box.upload(slot=0)
        print(f"  Upload Complete! Slot {result.slot} verified: {result.verified}")
        print("  Press the 'Select' / 'Run' button on the box to run your program!")
    else:
        print("\n(Hardware upload skipped. Set UPLOAD_TO_HARDWARE = True to upload via USB.)")


if __name__ == "__main__":
    main()
