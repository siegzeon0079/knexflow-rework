"""Interactive Direct Keyboard Teleoperation CLI for K'NEX Control Box.

Controls Motors A and B directly in real time over USB HID with low latency:
  [W] Forward        [A] Spin Left       [D] Spin Right
  [S] Reverse        [SPACE] Stop All    [Q / ESC] Quit
  [+] Speed Up       [-] Speed Down      [1-9] Direct Speed (10%-90%)

Streams live sensor telemetry (Port 1 Push Button, Port 2 Ultrasonic Distance)
and battery voltage in an in-place ASCII dashboard.
"""

from __future__ import annotations

from pathlib import Path
import sys

# Ensure knexflow_library is importable
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

from knexflow_library import drive_interactive


def main():
    print("Starting K'NEX Interactive Keyboard Teleoperation...")
    print("Ensure Motors A and B are connected and wheels have clearance.")
    try:
        drive_interactive(default_speed=35)
    except KeyboardInterrupt:
        print("\n[TELEOP] Interrupted by user. Exiting cleanly.")


if __name__ == "__main__":
    main()

