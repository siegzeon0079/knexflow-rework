#!/usr/bin/env python3
"""Keypad-Driven Motor & Multi-Sensor Macro Controller for K'NEX Control Box.

Integrates the 3 proven physical top keypad buttons with real-time motor actuation
and multi-sensor feedback (Motors A & B, Port 1 Bumper, Port 2 Ultrasonic, Port 3 Light, Port 7 Mic):

Macro Mappings:
  - [START] Button:
      Macro: "Smart Sensor-Guided Cruise"
      Autonomous multi-sensor patrol: Drives Motors A+B forward at 30% power with TriLED GREEN.
      Actively reacts to multi-sensor inputs:
        * Port 2 Ultrasonic (< 180 mm): Obstacle auto-avoidance (brake, reverse 300ms, pivot 350ms).
        * Port 1 Touch Button: Physical bumper collision halt (reverse 200ms, full stop).
        * Port 7 Microphone (Clap / Voice > 10%): Acoustic command pause / halt.
        * Pressing any keypad button halts the macro.

  - [NAV UP] Button:
      Macro: "Safe Forward Jog"
      Smooth forward pulse (Motors A+B at +35% for 400ms) with TriLED GREEN and High Chirp (880 Hz).
      Protected by ultrasonic autobrake: will refuse forward motion if distance < 150 mm.

  - [NAV DOWN] Button:
      Macro: "Reverse & Pivot Jog"
      Smooth reverse/pivot pulse (Motors A+B at -35% for 400ms) with TriLED YELLOW and Low Chirp (440 Hz).

  - [STOP] Button:
      Hardware Emergency Stop: Instantly shuts down all motors, turns off TriLED, and exits cleanly.

Telemetry HUD:
  Displays 10 Hz real-time dashboard of Motor outputs, Keypad buttons, Port 1 Button, Port 2 Distance,
  Port 3 Light %, and Port 7 Mic VU meter.
"""

from __future__ import annotations

import argparse
from datetime import datetime
from pathlib import Path
import sys
import threading
import time

try:
    import winsound
except ImportError:
    winsound = None

# Ensure knexflow_library is importable
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "python"))

from knexflow_library.drive import make_motor_report, make_triled_report
from knexflow_library.probe import probe_controller
from knexflow_library.transport import (
    HidApiTransport,
    PyWinUsbTransport,
    _make_report,
)
from knexflow_library.visual.telemetry_replay import TelemetryDecoder


def play_audio(freq: int, duration_ms: int = 150):
    """Play audio chime asynchronously in a background thread."""
    if winsound is not None:
        def _play():
            try:
                winsound.Beep(max(37, min(32767, int(freq))), duration_ms)
            except Exception:
                pass
        threading.Thread(target=_play, daemon=True).start()


def make_vu_bar(pct: int, width: int = 12) -> str:
    """Generate an ASCII VU meter bar for sound volume level."""
    filled = int(max(0, min(width, round(pct / 100.0 * width))))
    empty = width - filled
    return f"[{'█' * filled}{'░' * empty}] {pct:>2}%"


def make_dist_bar(dist_mm: float | None, max_mm: float = 600.0, width: int = 10) -> str:
    """Generate an ASCII proximity bar (shorter distance = more warning bars)."""
    if dist_mm is None:
        return "[  --  ]"
    fraction = max(0.0, min(1.0, 1.0 - (dist_mm / max_mm)))
    filled = int(round(fraction * width))
    empty = width - filled
    return f"[{'■' * filled}{' ' * empty}] {dist_mm:4.0f}mm"


class MacroController:
    """Orchestrates keypad-triggered motor macros and multi-sensor reactive behaviors."""

    def __init__(self, transport):
        self.transport = transport
        self.decoder = TelemetryDecoder()
        self.motor_a_speed = 0
        self.motor_b_speed = 0
        self.active_macro: str | None = None
        self.macro_abort = threading.Event()

    def set_motors(self, a_speed: int, b_speed: int):
        """Set motor speeds and update internal state."""
        self.motor_a_speed = max(-100, min(100, int(a_speed)))
        self.motor_b_speed = max(-100, min(100, int(b_speed)))
        report = make_motor_report(self.motor_a_speed, self.motor_b_speed)
        self.transport.send_report(report)

    def stop_motors(self):
        """Emergency or normal all-motors stop."""
        self.set_motors(0, 0)

    def set_triled(self, color: str):
        """Set TriLED Ch 0 color."""
        self.transport.send_report(make_triled_report(0, color))

    def pump_telemetry(self):
        """Drain and decode all available USB HID incoming packets."""
        while True:
            report = self.transport.receive_report(timeout_ms=5)
            if not report:
                break
            if len(report) >= 2 and report[0] == 0xFF:
                self.decoder.process_packet(report)

    def run_forward_jog(self, speed: int = 35, duration_sec: float = 0.4):
        """Macro 1: Forward jog with ultrasonic collision prevention."""
        self.pump_telemetry()
        dist = self.decoder.state.sensors.get(2, {}).get("value")
        if dist is not None and dist < 150.0:
            print(f"\n  [AUTOBRAKE] Refusing Forward Jog: Obstacle detected at {dist:.0f} mm (< 150 mm)!")
            self.set_triled("yellow")
            play_audio(440, 100)
            time.sleep(0.12)
            play_audio(330, 150)
            time.sleep(0.2)
            self.set_triled("off")
            return

        print(f"\n  >>> [NAV UP] Macro: Forward Jog (Speed +{speed}%, {int(duration_sec * 1000)}ms)")
        self.set_triled("green")
        play_audio(880, 120)
        self.set_motors(speed, speed)
        t_end = time.monotonic() + duration_sec
        while time.monotonic() < t_end:
            self.pump_telemetry()
            # Safety check during jog
            dist = self.decoder.state.sensors.get(2, {}).get("value")
            btn = self.decoder.state.sensors.get(1, {}).get("value")
            if (dist is not None and dist < 120.0) or btn == 1:
                print(f"  [AUTOBRAKE] Collision safety triggered during jog (dist={dist}mm, btn={btn})")
                break
            time.sleep(0.02)

        self.stop_motors()
        self.set_triled("off")

    def run_reverse_jog(self, speed: int = 35, duration_sec: float = 0.4):
        """Macro 2: Reverse / pivot jog."""
        print(f"\n  >>> [NAV DOWN] Macro: Reverse Jog (Speed -{speed}%, {int(duration_sec * 1000)}ms)")
        self.set_triled("yellow")
        play_audio(440, 150)
        self.set_motors(-speed, -speed)
        time.sleep(duration_sec)
        self.stop_motors()
        self.set_triled("off")

    def run_sensor_cruise(self, cruise_speed: int = 30):
        """Macro 3: Smart sensor-guided cruise with obstacle avoidance and bumper/sound triggers."""
        print("\n" + "=" * 74)
        print("  >>> [START] Macro: SMART SENSOR-GUIDED CRUISE ACTIVATED")
        print("      - Obstacle Avoidance: Port 2 Ultrasonic (< 180 mm)")
        print("      - Bumper Collision:   Port 1 Push Button")
        print("      - Acoustic Halt:      Port 7 Microphone (Clap / Voice > 10%)")
        print("      - Exit Macro:         Press ANY Keypad button")
        print("=" * 74)

        # Start fanfare
        play_audio(523, 100)  # C5
        time.sleep(0.12)
        play_audio(659, 100)  # E5
        time.sleep(0.12)
        play_audio(1046, 180) # C6

        self.set_triled("green")
        self.set_motors(cruise_speed, cruise_speed)
        self.active_macro = "CRUISE"

        last_hud = 0.0
        try:
            while True:
                self.pump_telemetry()
                now = time.monotonic()

                # 1. Check Keypad Buttons (Pressing any button exits cruise)
                key_mask = self.decoder.state.keypad_mask
                if key_mask != 0:
                    if key_mask & 0x02:
                        print("\n  [STOP] Emergency Stop pressed during cruise!")
                        return "STOP"
                    else:
                        print("\n  [KEYPAD] Keypad input detected -> Halting Autonomous Cruise.")
                        break

                # 2. Check Port 1 Bumper Button
                btn = self.decoder.state.sensors.get(1, {}).get("value")
                if btn == 1:
                    print("\n  [BUMPER] Collision detected on Port 1! Performing Emergency Back-off...")
                    self.set_triled("red")
                    play_audio(330, 250)
                    # Reverse away from bumper collision
                    self.set_motors(-35, -35)
                    time.sleep(0.25)
                    self.stop_motors()
                    break

                # 3. Check Port 2 Ultrasonic Distance Sensor
                dist = self.decoder.state.sensors.get(2, {}).get("value")
                if dist is not None and dist < 180.0:
                    print(f"\n  [OBSTACLE] Distance {dist:.0f} mm (< 180 mm): Executing Autonomous Avoidance Maneuver...")
                    self.set_triled("yellow")
                    play_audio(587, 100) # D5
                    # Step 1: Brake & reverse
                    self.set_motors(-30, -30)
                    time.sleep(0.3)
                    # Step 2: Pivot turn right (Motor A forward, Motor B reverse)
                    self.set_motors(35, -35)
                    play_audio(784, 120) # G5
                    time.sleep(0.35)
                    # Resume forward cruise
                    self.set_triled("green")
                    self.set_motors(cruise_speed, cruise_speed)

                # 4. Check Port 7 Microphone (Clap / Voice acoustic command)
                sound_val = self.decoder.state.sensors.get(7, {}).get("value") or 0
                if sound_val >= 10:
                    print(f"\n  [ACOUSTIC] Sound spike detected ({sound_val}% sound)! Acoustic Halt triggered.")
                    self.set_triled("yellow")
                    play_audio(880, 150)
                    time.sleep(0.1)
                    play_audio(659, 200)
                    break

                # Periodic in-cruise HUD
                if (now - last_hud) >= 0.15:
                    last_hud = now
                    dist_str = f"{dist:.0f}mm" if dist is not None else "--"
                    sound_bar = make_vu_bar(sound_val, width=10)
                    print(
                        f"\r  [CRUISE] Motors: A={self.motor_a_speed:+3d}% B={self.motor_b_speed:+3d}% | "
                        f"Dist: {dist_str:>5} | Sound: {sound_bar} | Bumper: {'HIT' if btn == 1 else 'OK '}",
                        end="",
                        flush=True,
                    )

                time.sleep(0.015)

        finally:
            self.stop_motors()
            self.set_triled("off")
            self.active_macro = None
            print("\n  >>> Autonomous Cruise Completed: Motors safely stopped.")


def run_macro_controller(duration: float = 0.0):
    print("=" * 74)
    print("  K'NEX CONTROL BOX: KEYPAD-DRIVEN MOTOR & MULTI-SENSOR MACROS")
    print("=" * 74)

    # 1. Probe controller
    info = probe_controller()
    if not info.connected:
        print(f"ERROR: Control Box not detected: {info.warning}")
        sys.exit(1)

    print(f"  Device:       ONLINE (VID: 0x{info.vendor_id:04X}, PID: 0x{info.product_id:04X})")
    print(f"  Power Supply: {info.battery_voltage:.2f}V ({'9V OK' if info.is_high_power else 'USB LOGIC'})")
    print(f"  Motors:       {info.motors_detected}")
    print(f"  Sensors:      P1={info.sensors_detected.get(1, 'none')}, P2={info.sensors_detected.get(2, 'none')}, "
          f"P3={info.sensors_detected.get(3, 'none')}, P7=mic")
    print("-" * 74)
    print("  MACRO MAPPINGS:")
    print("    [START]    -> Macro 3: Smart Cruise (Obstacle avoidance + Bumper + Mic halt)")
    print("    [NAV UP]   -> Macro 1: Safe Forward Jog (+35% power, 400ms, autobrake protected)")
    print("    [NAV DOWN] -> Macro 2: Reverse/Pivot Jog (-35% power, 400ms)")
    print("    [STOP]     -> Safe Emergency Stop & Exit Program")
    print("-" * 74)
    print("  Press physical keypad buttons on the Control Box or Ctrl+C to exit...\n")

    try:
        transport = PyWinUsbTransport.open_first()
    except Exception:
        transport = HidApiTransport.open_first()

    controller = MacroController(transport)
    # Turn off outputs initially
    controller.stop_motors()
    controller.set_triled("off")

    # Enable passive telemetry stream (0x49 0x42 0x01)
    transport.send_report(_make_report(0x49, 0x42, b"\x01"))

    start_time = time.monotonic()
    last_mask = 0
    last_render = 0.0

    try:
        while True:
            now = time.monotonic()
            if duration > 0 and (now - start_time) >= duration:
                break

            controller.pump_telemetry()
            cur_mask = controller.decoder.state.keypad_mask

            # Check for button press transitions
            if cur_mask != last_mask:
                # Button pressed
                if cur_mask != 0:
                    if cur_mask & 0x02:
                        # STOP button
                        ts = datetime.now().strftime("%H:%M:%S.%f")[:-3]
                        print(f"\n[{ts}] >>> [STOP] PRESSED: Safe Emergency Stop!")
                        controller.stop_motors()
                        controller.set_triled("red")
                        play_audio(330, 250)
                        time.sleep(0.3)
                        break

                    elif cur_mask & 0x01:
                        # START button -> Smart Cruise Macro
                        res = controller.run_sensor_cruise(cruise_speed=30)
                        if res == "STOP":
                            break

                    elif cur_mask & 0x04:
                        # NAV UP button -> Safe Forward Jog Macro
                        controller.run_forward_jog(speed=35, duration_sec=0.4)

                    elif cur_mask & 0x08:
                        # NAV DOWN button -> Reverse Jog Macro
                        controller.run_reverse_jog(speed=35, duration_sec=0.4)

                last_mask = cur_mask

            # Render live HUD at 10 Hz
            if (now - last_render) >= 0.1:
                last_render = now
                sound_val = controller.decoder.state.sensors.get(7, {}).get("value") or 0
                sound_raw = controller.decoder.state.sensors.get(7, {}).get("raw") or 0
                vu = make_vu_bar(sound_val, width=12)

                dist_val = controller.decoder.state.sensors.get(2, {}).get("value")
                dist_bar = make_dist_bar(dist_val, max_mm=600.0, width=8)

                p1_val = controller.decoder.state.sensors.get(1, {}).get("value")
                p1_btn = "PRESSED" if p1_val == 1 else "RELEASED"

                p3_val = controller.decoder.state.sensors.get(3, {}).get("value")
                p3_str = f"{p3_val:2d}%" if p3_val is not None else "--"

                active_keys = [k.upper() for k, v in controller.decoder.state.keypad_buttons.items() if v]
                active_str = "+".join(active_keys) if active_keys else "IDLE"

                elapsed = now - start_time
                time_str = f"{elapsed:5.1f}s" if duration == 0 else f"{max(0.0, duration - elapsed):4.1f}s left"

                print(
                    f"\r[HUD] KEYS: {active_str:<8} | MOTORS: A={controller.motor_a_speed:+3d} B={controller.motor_b_speed:+3d} | "
                    f"DIST: {dist_bar} | P1: {p1_btn:<8} | LIGHT: {p3_str} | MIC: {vu} [{time_str}]",
                    end="",
                    flush=True,
                )

            time.sleep(0.01)

    except KeyboardInterrupt:
        print("\n\nSession terminated by user.")
    finally:
        # Safe cleanup
        try:
            controller.stop_motors()
            controller.set_triled("off")
            transport.send_report(_make_report(0x49, 0x42, b"\x00"))
            transport.close()
        except Exception:
            pass

    print("\n" + "=" * 74)
    print("  CONTROLLER SHUTDOWN: Motors and outputs safely turned off.")
    print("=" * 74)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(
        description="Keypad-Driven Motor & Multi-Sensor Macro Controller for K'NEX Control Box"
    )
    parser.add_argument(
        "--duration",
        type=float,
        default=0.0,
        help="Run duration in seconds (0 for indefinite, default: 0)",
    )
    args = parser.parse_args()

    run_macro_controller(duration=args.duration)

