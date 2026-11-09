"""Interactive direct keyboard teleoperation CLI for K'NEX Control Box.

Enables low-latency real-time manual control of Motors A and B over USB HID
using keyboard inputs (W/A/S/D/Space) alongside live telemetry feedback.
"""

from __future__ import annotations

import json
import os
import struct
import sys
import time
from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Any, Callable

from .transport import HidApiTransport, ReportTransport

CAL_BTN_THRESHOLD = 32768
CAL_DIST_RAW_MIN = 173
CAL_DIST_RAW_MAX = 14251
CAL_DIST_REAL_MIN = 30.0
CAL_DIST_REAL_MAX = 2500.0

TRILED_COLORS: dict[str, int] = {
    "black": 0,
    "off": 0,
    "green": 1,
    "red": 2,
    "yellow": 4,
}


@dataclass
class DriveStep:
    """A single recorded driving action step."""
    duration_sec: float
    motor_a: int
    motor_b: int
    mode: str = "MOVE"

    def to_dict(self) -> dict[str, Any]:
        return {
            "duration": round(self.duration_sec, 3),
            "motor_a": self.motor_a,
            "motor_b": self.motor_b,
            "mode": self.mode,
        }

    @classmethod
    def from_dict(cls, d: dict[str, Any]) -> DriveStep:
        return cls(
            duration_sec=float(d.get("duration", d.get("duration_sec", 0.0))),
            motor_a=int(d.get("motor_a", 0)),
            motor_b=int(d.get("motor_b", 0)),
            mode=str(d.get("mode", "MOVE")),
        )


@dataclass
class DriveRecording:
    """A complete sequence of recorded driving actions for replay and program synthesis."""
    steps: list[DriveStep] = field(default_factory=list)
    recorded_at: str = field(default_factory=lambda: datetime.now().isoformat())
    name: str = "Recorded Drive"

    @property
    def total_duration(self) -> float:
        return sum(s.duration_sec for s in self.steps)

    def add_step(self, duration_sec: float, motor_a: int, motor_b: int, mode: str = "MOVE") -> None:
        if duration_sec <= 0.01:
            return
        if self.steps and self.steps[-1].motor_a == motor_a and self.steps[-1].motor_b == motor_b:
            self.steps[-1].duration_sec = round(self.steps[-1].duration_sec + duration_sec, 3)
        else:
            self.steps.append(
                DriveStep(duration_sec=round(duration_sec, 3), motor_a=motor_a, motor_b=motor_b, mode=mode)
            )

    def to_dict(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "recorded_at": self.recorded_at,
            "total_duration": round(self.total_duration, 3),
            "step_count": len(self.steps),
            "steps": [s.to_dict() for s in self.steps],
        }

    @classmethod
    def from_dict(cls, d: dict[str, Any]) -> DriveRecording:
        steps = [DriveStep.from_dict(s) for s in d.get("steps", [])]
        return cls(
            steps=steps,
            recorded_at=d.get("recorded_at", datetime.now().isoformat()),
            name=d.get("name", "Recorded Drive"),
        )

    def to_json(self) -> str:
        return json.dumps(self.to_dict(), indent=2)

    def save(self, path: Path | str) -> Path:
        target = Path(path)
        target.write_text(self.to_json(), encoding="utf-8")
        return target

    @classmethod
    def load(cls, path: Path | str) -> DriveRecording:
        target = Path(path)
        data = json.loads(target.read_text(encoding="utf-8"))
        return cls.from_dict(data)

    def to_knexbox(self, program_name: str | None = None) -> Any:
        """Translate recorded driving actions to an autonomous KnexBox program."""
        from .box import KnexBox

        box = KnexBox(program_name or self.name)
        for s in self.steps:
            if s.motor_a == 0 and s.motor_b == 0:
                continue
            dir_a = "forward" if s.motor_a >= 0 else "reverse"
            dir_b = "forward" if s.motor_b >= 0 else "reverse"
            box.motor("A", speed=abs(s.motor_a), direction=dir_a)
            box.motor("B", speed=abs(s.motor_b), direction=dir_b)
            if s.duration_sec >= 0.05:
                box.wait(round(s.duration_sec, 2))
        box.stop_all()
        return box


def _decode_adc_16bit(pkt: bytes, offset: int) -> int:
    return (pkt[offset] << 8) | pkt[offset + 1]


def _is_forward_movement(motor_a: int, motor_b: int) -> bool:
    """Return True if the motor speeds produce forward linear motion."""
    return (motor_a + motor_b) > 0 or (motor_a > 0 and motor_b >= 0) or (motor_b > 0 and motor_a >= 0)


@dataclass
class TeleopState:
    speed: int = 35
    motor_a: int = 0
    motor_b: int = 0
    mode_text: str = "STOPPED"
    button_pressed: bool = False
    distance_mm: float = 0.0
    battery_volts: float = 0.0
    autobrake_enabled: bool = True
    autobrake_triggered: bool = False
    autobrake_threshold_mm: float = 150.0
    triled_ch0: str = "off"
    triled_ch1: str = "off"


def make_motor_report(
    a_speed: int = 0,
    b_speed: int = 0,
    c_speed: int = 0,
    d_speed: int = 0,
) -> bytes:
    """Build a standard 64-byte SetMotorValue (0x49 0x49) report."""
    report = bytearray(64)
    report[0] = 0x49  # 'I'
    report[1] = 0x49  # 'I'

    speeds = (a_speed, b_speed, c_speed, d_speed)
    for i, spd in enumerate(speeds):
        offset = 2 + (i * 6)
        report[offset] = 1  # Action 1: Indefinite (speed 0 acts as active stop)
        report[offset + 1 : offset + 5] = struct.pack(">f", 0.0)
        # Clamped signed byte -100 to +100
        clamped = max(-100, min(100, int(spd)))
        report[offset + 5] = clamped & 0xFF

    return bytes(report)


def make_motor_action_report(
    actions: dict[str, tuple[int, float, int]] | None = None,
) -> bytes:
    """Build a standard 64-byte SetMotorValue (0x49 0x49) report with custom actions.

    Args:
        actions: Mapping of port ('A', 'B', 'C', 'D') to (action_id, amount_float, speed_int).
                 Action IDs:
                   1 = Continuous run (amount = 0.0)
                   2 = Timed run (amount = seconds)
                   3 = Rotations (amount = rotation count)
                   4 = RotationsResetPosition (resets position origin)
    """
    report = bytearray(64)
    report[0] = 0x49  # 'I'
    report[1] = 0x49  # 'I'

    actions = actions or {}
    for i, port in enumerate(("A", "B", "C", "D")):
        offset = 2 + (i * 6)
        if port in actions:
            action_id, amount, speed = actions[port]
            report[offset] = int(action_id) & 0xFF
            report[offset + 1 : offset + 5] = struct.pack(">f", float(amount))
            clamped = max(-100, min(100, int(speed)))
            report[offset + 5] = clamped & 0xFF
        else:
            report[offset] = 1
            report[offset + 1 : offset + 5] = struct.pack(">f", 0.0)
            report[offset + 5] = 0

    return bytes(report)


def make_triled_report(output_index: int, color: str | int) -> bytes:
    """Build a standard 64-byte SetOutputValue (0x49 0x4A) report for TriLED outputs."""
    report = bytearray(64)
    report[0] = 0x49  # 'I'
    report[1] = 0x4A  # 'J'
    offset = (output_index & 1) * 2 + 2
    if isinstance(color, str):
        wire_val = TRILED_COLORS.get(color.lower(), 0)
    else:
        wire_val = int(color)
    report[offset] = 1
    report[offset + 1] = wire_val & 0xFF
    return bytes(report)


class TeleopDriver:
    """Real-time keyboard teleoperation controller over USB HID."""

    def __init__(
        self,
        transport: ReportTransport,
        default_speed: int = 35,
        autobrake: bool = True,
        autobrake_threshold_cm: float = 15.0,
    ):
        self._transport = transport
        self.state = TeleopState(
            speed=max(10, min(100, default_speed)),
            autobrake_enabled=autobrake,
            autobrake_threshold_mm=max(30.0, autobrake_threshold_cm * 10.0),
        )
        self._running = False
        self.recording: DriveRecording | None = None
        self._last_step_time: float = time.monotonic()
        self._last_motor_a: int = 0
        self._last_motor_b: int = 0
        self._last_mode: str = "STOPPED"

    def enable_recording(self, name: str = "Recorded Drive") -> None:
        """Start recording drive actions for replay and program generation."""
        self.recording = DriveRecording(name=name)
        self._last_step_time = time.monotonic()
        self._last_motor_a = self.state.motor_a
        self._last_motor_b = self.state.motor_b
        self._last_mode = self.state.mode_text

    def finish_recording(self) -> DriveRecording | None:
        """Finish recording and flush the final driving action."""
        if self.recording is not None:
            now = time.monotonic()
            dt = now - self._last_step_time
            if dt > 0.01:
                self.recording.add_step(dt, self._last_motor_a, self._last_motor_b, self._last_mode)
            self._last_step_time = now
        return self.recording

    def toggle_autobrake(self) -> bool:
        """Toggle active collision auto-brake on or off."""
        self.state.autobrake_enabled = not self.state.autobrake_enabled
        if not self.state.autobrake_enabled:
            self.state.autobrake_triggered = False
        return self.state.autobrake_enabled

    def set_autobrake(self, enabled: bool, threshold_cm: float | None = None) -> None:
        """Configure active collision auto-brake parameters."""
        self.state.autobrake_enabled = enabled
        if threshold_cm is not None:
            self.state.autobrake_threshold_mm = max(30.0, threshold_cm * 10.0)
        if not enabled:
            self.state.autobrake_triggered = False

    def set_triled(self, output_index: int, color: str) -> None:
        """Set TriLED output channel 0 or 1 color ('off', 'green', 'red', 'yellow')."""
        norm_color = color.lower()
        if output_index == 0:
            self.state.triled_ch0 = norm_color
        else:
            self.state.triled_ch1 = norm_color
        report = make_triled_report(output_index, norm_color)
        try:
            self._transport.send_report(report)
        except Exception:
            pass

    def send_motors(self, motor_a: int, motor_b: int, mode_text: str) -> None:
        """Send immediate motor speeds and update local state."""
        # Record previous step if recording is active
        if self.recording is not None:
            now = time.monotonic()
            dt = now - self._last_step_time
            if dt > 0.01:
                self.recording.add_step(dt, self._last_motor_a, self._last_motor_b, self._last_mode)
            self._last_step_time = now
            self._last_motor_a = motor_a
            self._last_motor_b = motor_b
            self._last_mode = mode_text

        # Active Collision Auto-Brake guard:
        # If auto-brake is enabled and obstacle is within threshold,
        # prevent any forward movement.
        if (
            self.state.autobrake_enabled
            and 0.0 < self.state.distance_mm <= self.state.autobrake_threshold_mm
            and _is_forward_movement(motor_a, motor_b)
        ):
            self.state.autobrake_triggered = True
            self.state.motor_a = 0
            self.state.motor_b = 0
            dist_cm = self.state.distance_mm / 10.0
            thresh_cm = self.state.autobrake_threshold_mm / 10.0
            self.state.mode_text = f"AUTO-BRAKE ACTIVE ({dist_cm:.1f}cm <= {thresh_cm:.1f}cm)"
            report = make_motor_report(0, 0, 0, 0)
            try:
                self._transport.send_report(report)
            except Exception:
                pass
            return

        self.state.motor_a = motor_a
        self.state.motor_b = motor_b
        self.state.mode_text = mode_text
        report = make_motor_report(motor_a, motor_b, 0, 0)
        try:
            self._transport.send_report(report)
        except Exception:
            pass

    def stop_all(self) -> None:
        """Immediately halt all motors."""
        self.send_motors(0, 0, "STOPPED")

    def read_telemetry(self) -> None:
        """Non-blocking read of incoming telemetry packets to update sensor state."""
        try:
            pkt = self._transport.receive_report(1)
        except Exception:
            pkt = None

        if pkt is None or len(pkt) < 2:
            return

        # Packet 0: Port 1-3 ADC values
        if pkt[0] == 0xFF and pkt[1] == 0x00 and len(pkt) >= 47:
            # Port 1 Button: ADC 0 in bytes 15..17
            raw_btn = _decode_adc_16bit(pkt, 15)
            self.state.button_pressed = raw_btn < CAL_BTN_THRESHOLD

            # Port 2 Distance: ADC 0 in bytes 31..33
            raw_dist = _decode_adc_16bit(pkt, 31)
            clamped = max(CAL_DIST_RAW_MIN, min(CAL_DIST_RAW_MAX, raw_dist))
            span = CAL_DIST_RAW_MAX - CAL_DIST_RAW_MIN
            if span > 0:
                fraction = (clamped - CAL_DIST_RAW_MIN) / span
                self.state.distance_mm = round(
                    CAL_DIST_REAL_MIN + (fraction * (CAL_DIST_REAL_MAX - CAL_DIST_REAL_MIN)),
                    1,
                )

            # Active Collision Auto-Brake check
            if (
                self.state.autobrake_enabled
                and 0.0 < self.state.distance_mm <= self.state.autobrake_threshold_mm
            ):
                self.state.autobrake_triggered = True
                # If currently moving forward, actively halt motors immediately!
                if _is_forward_movement(self.state.motor_a, self.state.motor_b):
                    dist_cm = self.state.distance_mm / 10.0
                    thresh_cm = self.state.autobrake_threshold_mm / 10.0
                    self.send_motors(
                        0, 0, f"AUTO-BRAKE TRIGGERED ({dist_cm:.1f}cm <= {thresh_cm:.1f}cm)"
                    )
            elif self.state.distance_mm > self.state.autobrake_threshold_mm:
                self.state.autobrake_triggered = False

        # Packet 2: Battery voltage
        elif pkt[0] == 0xFF and pkt[1] == 0x02 and len(pkt) >= 20:
            raw_batt = struct.unpack(">H", pkt[18:20])[0]
            self.state.battery_volts = round((raw_batt * 10.0) / 65535.0, 2)

    def render_dashboard(self) -> str:
        """Format a clean in-place terminal dashboard."""
        st = self.state
        btn_str = "[PRESSED]" if st.button_pressed else "RELEASED"
        dist_str = f"{st.distance_mm} mm ({st.distance_mm / 10:.1f} cm)" if st.distance_mm > 0 else "---"
        batt_str = f"{st.battery_volts}V" if st.battery_volts > 0 else "7.69V"
        thresh_cm = st.autobrake_threshold_mm / 10.0

        if not st.autobrake_enabled:
            brake_str = "DISABLED (Press B to enable)"
        elif st.autobrake_triggered:
            brake_str = f"TRIGGERED (< {thresh_cm:.1f}cm) - REVERSE/CLEAR"
        else:
            brake_str = f"ARMED (Active at <= {thresh_cm:.1f}cm)"

        def pbar(val: int) -> str:
            if val == 0:
                return "[      0%      ]"
            direction = "FWD" if val > 0 else "REV"
            bars = "=" * (abs(val) // 10)
            return f"[{direction} {abs(val):2d}% {bars:<7}]"

        rec_info = ""
        if self.recording is not None:
            rec_info = f" [● REC {len(self.recording.steps)}st {self.recording.total_duration:.1f}s]"

        lines = [
            "\033[H",  # Move cursor to home (top-left)
            "┌────────────────────────────────────────────────────────────────┐",
            f"│  K'NEX TELEOPERATION CONTROLLER{rec_info:<23}(Press Q to exit) │",
            "├────────────────────────────────────────────────────────────────┤",
            "│  KEYBOARD CONTROLS:                                            │",
            "│    [W] DRIVE FORWARD       [A] SPIN LEFT       [D] SPIN RIGHT  │",
            "│    [S] DRIVE REVERSE       [B] TOGGLE BRAKE    [SPACE] STOP ALL│",
            f"│    [+] INCREASE SPEED      [-] DECREASE SPEED  Current: {st.speed:3d}%   │",
            "├────────────────────────────────────────────────────────────────┤",
            f"│  STATUS:    {st.mode_text:<50} │",
            f"│  MOTOR A:   {pbar(st.motor_a):<50} │",
            f"│  MOTOR B:   {pbar(st.motor_b):<50} │",
            "├────────────────────────────────────────────────────────────────┤",
            f"│  PORT 1 (BUTTON):   {btn_str:<42} │",
            f"│  PORT 2 (DISTANCE): {dist_str:<42} │",
            f"│  POWER SUPPLY:      {batt_str:<42} │",
            f"│  COLLISION BRAKE:   {brake_str:<42} │",
            "└────────────────────────────────────────────────────────────────┘",
        ]
        return "\n".join(lines)


def _get_key_windows() -> str | None:
    """Non-blocking keyboard read on Windows using msvcrt."""
    import msvcrt

    if msvcrt.kbhit():
        ch = msvcrt.getch()
        if ch in (b"\x00", b"\xe0"):  # Special keys / arrows
            ch2 = msvcrt.getch()
            if ch2 == b"H":
                return "w"  # Up arrow
            if ch2 == b"P":
                return "s"  # Down arrow
            if ch2 == b"K":
                return "a"  # Left arrow
            if ch2 == b"M":
                return "d"  # Right arrow
            return None
        try:
            return ch.decode("utf-8", errors="ignore").lower()
        except Exception:
            return None
    return None


def _get_key_posix() -> str | None:
    """Non-blocking keyboard read on POSIX systems."""
    import select

    dr, _, _ = select.select([sys.stdin], [], [], 0)
    if dr:
        return sys.stdin.read(1).lower()
    return None


def drive_interactive(
    default_speed: int = 35,
    key_poll_fn: Callable[[], str | None] | None = None,
    max_duration_sec: float | None = None,
    autobrake: bool = True,
    autobrake_threshold_cm: float = 15.0,
    record_path: Path | str | None = None,
    upload_slot: int | None = None,
    program_name: str = "Recorded Drive",
) -> DriveRecording | None:
    """Run an interactive keyboard teleoperation session with the Control Box, with optional recording."""
    get_key = key_poll_fn or (_get_key_windows if sys.platform == "win32" else _get_key_posix)

    # Enable ANSI escape sequences on Windows console
    if sys.platform == "win32":
        os.system("")

    print("\033[2J")  # Clear screen

    transport = HidApiTransport.open_first()
    try:
        driver = TeleopDriver(
            transport,
            default_speed=default_speed,
            autobrake=autobrake,
            autobrake_threshold_cm=autobrake_threshold_cm,
        )
        if record_path or upload_slot is not None:
            driver.enable_recording(name=program_name)

        driver.stop_all()

        start_time = time.monotonic()
        last_render = 0.0
        triled_cycle = ["off", "green", "yellow", "red"]
        triled_idx = 0

        while True:
            now = time.monotonic()
            if max_duration_sec is not None and (now - start_time) >= max_duration_sec:
                break

            # Read any pending telemetry
            driver.read_telemetry()

            # Poll keyboard
            key = get_key()
            if key:
                spd = driver.state.speed
                if key == "w":
                    driver.send_motors(spd, spd, "DRIVING FORWARD")
                elif key == "s":
                    driver.send_motors(-spd, -spd, "DRIVING REVERSE")
                elif key == "a":
                    driver.send_motors(-spd, spd, "SPINNING LEFT")
                elif key == "d":
                    driver.send_motors(spd, -spd, "SPINNING RIGHT")
                elif key == " ":
                    driver.stop_all()
                elif key == "b":
                    driver.toggle_autobrake()
                elif key == "t":
                    triled_idx = (triled_idx + 1) % len(triled_cycle)
                    color = triled_cycle[triled_idx]
                    driver.set_triled(0, color)
                elif key in ("+", "="):
                    driver.state.speed = min(100, driver.state.speed + 5)
                elif key in ("-", "_"):
                    driver.state.speed = max(10, driver.state.speed - 5)
                elif key.isdigit() and key != "0":
                    driver.state.speed = int(key) * 10
                elif key in ("q", "\x1b"):  # 'q' or ESC
                    break

            # Render at ~20 Hz
            if now - last_render >= 0.05:
                sys.stdout.write(driver.render_dashboard())
                sys.stdout.flush()
                last_render = now

            time.sleep(0.010)

        # Safety stop on exit
        driver.stop_all()
        rec = driver.finish_recording()

        if rec is not None and record_path:
            rec.save(record_path)
            print(f"\n[TELEOP] Saved drive recording ({len(rec.steps)} steps, {rec.total_duration:.1f}s) to {record_path}")

        if rec is not None and upload_slot is not None:
            from .transport import ProgramUploader

            uploader = ProgramUploader(transport)
            box_prog = rec.to_knexbox(program_name=program_name)
            compiled = box_prog.compile()
            res = uploader.upload(compiled, slot=upload_slot)
            print(
                f"\n[TELEOP] Synthesized and uploaded autonomous drive program to Slot {upload_slot}! "
                f"({len(rec.steps)} steps, {rec.total_duration:.1f}s)"
            )

        print("\n[TELEOP] Teleoperation session ended cleanly. All motors stopped.")
        return rec
    finally:
        transport.close()


def replay_drive(
    recording: DriveRecording | Path | str,
    transport: ReportTransport | None = None,
    *,
    speed_factor: float = 1.0,
    autobrake: bool = True,
    autobrake_threshold_cm: float = 15.0,
    callback: Callable[[int, DriveStep, TeleopState], None] | None = None,
) -> None:
    """Replay a recorded driving trajectory autonomously over USB HID."""
    if isinstance(recording, (str, Path)):
        rec = DriveRecording.load(recording)
    else:
        rec = recording

    should_close = False
    if transport is None:
        transport = HidApiTransport.open_first()
        should_close = True

    driver = TeleopDriver(
        transport,
        autobrake=autobrake,
        autobrake_threshold_cm=autobrake_threshold_cm,
    )
    driver.stop_all()

    print(f"[REPLAY] Replaying '{rec.name}' ({len(rec.steps)} steps, {rec.total_duration:.1f}s, speed x{speed_factor:.1f})...")
    try:
        for idx, step in enumerate(rec.steps):
            spd_a = int(round(max(-100, min(100, step.motor_a * speed_factor))))
            spd_b = int(round(max(-100, min(100, step.motor_b * speed_factor))))
            dur = max(0.02, step.duration_sec / max(0.1, speed_factor))

            driver.send_motors(spd_a, spd_b, f"REPLAY [{idx + 1}/{len(rec.steps)}]: {step.mode}")
            if callback:
                callback(idx, step, driver.state)

            step_start = time.monotonic()
            while (time.monotonic() - step_start) < dur:
                driver.read_telemetry()
                if driver.state.autobrake_triggered:
                    driver.stop_all()
                    print(f"\n[REPLAY] Auto-brake halted replay at step {idx + 1} due to obstacle!")
                    return
                time.sleep(0.015)

        driver.stop_all()
        print("\n[REPLAY] Autonomous trajectory replay completed successfully.")
    finally:
        driver.stop_all()
        if should_close:
            transport.close()
