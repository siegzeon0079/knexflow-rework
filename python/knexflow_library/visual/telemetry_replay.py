"""Decode, parse, and replay live or recorded K'NEX controller telemetry packets."""

from __future__ import annotations

import copy
import struct
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .state import HardwareState, MotorState, SensorState, OutputState, LcdState
from .timeline import Timeline, TimelineStep

SENSOR_NAMES = {
    0: "none",
    1: "distance",
    2: "colour-light",
    3: "button",
    4: "sound",
    16: "motor",
    32: "tri_led",
}

INTERPRETER_STATES = ["Stopped", "Running", "Paused"]


@dataclass
class TelemetryState:
    """Live or decoded state extracted from K'NEX controller HID telemetry packets."""

    battery_voltage: float = 0.0
    is_high_power: bool = False
    interpreter_state: str = "Stopped"
    error_code: int = 0
    motors: dict[str, dict[str, Any]] = field(
        default_factory=lambda: {
            p: {"present": False, "speed": 0, "applied_power": 0, "error": False}
            for p in ("A", "B", "C", "D")
        }
    )
    sensors: dict[int, dict[str, Any]] = field(
        default_factory=lambda: {
            p: {"id": 0, "type": "none", "connected": False, "raw": 0, "value": None}
            for p in range(1, 8)
        }
    )
    outputs: dict[int, dict[str, Any]] = field(
        default_factory=lambda: {
            0: {"present": False, "color": "off"},
            1: {"present": False, "color": "off"},
        }
    )
    keypad_raw: int = 0
    keypad_mask: int = 0
    keypad_buttons: dict[str, bool] = field(
        default_factory=lambda: {
            "start": False,
            "stop": False,
            "nav_up": False,
            "nav_down": False,
        }
    )
    wifi_fitted: bool = False

    def to_hardware_state(self, program_name: str = "Telemetry Run") -> HardwareState:
        """Convert telemetry readings to a visual HardwareState snapshot."""
        hw_motors = {}
        for p, m in self.motors.items():
            speed = m["speed"]
            direction = "fwd" if speed >= 0 else "rev"
            abs_speed = abs(speed)
            hw_motors[p] = MotorState(
                port=p,
                connected=m["present"],
                speed=abs_speed,
                direction=direction,
                action="running" if abs_speed > 0 else "idle",
            )

        hw_sensors = {}
        for p, s in self.sensors.items():
            hw_sensors[p] = SensorState(
                port=p,
                sensor_type=s["type"],
                value=s["value"],
                led_on=False,
                gain=0,
            )

        hw_outputs = {}
        for ch, out in self.outputs.items():
            hw_outputs[ch] = OutputState(channel=ch, color=out["color"])

        voltage_str = f"{self.battery_voltage:.1f}V" if self.battery_voltage > 0 else "100%"
        status_str = f"Interpreter {self.interpreter_state}"
        if self.error_code != 0:
            status_str += f" (Err {self.error_code})"

        return HardwareState(
            program_name=program_name,
            status=status_str,
            battery_level=voltage_str,
            motors=hw_motors,
            sensors=hw_sensors,
            outputs=hw_outputs,
            lcd=LcdState(),
        )


class TelemetryDecoder:
    """Decodes raw 64-byte K'NEX controller USB HID input reports."""

    def __init__(self) -> None:
        self.state = TelemetryState()

    def process_packet(self, data: bytes | bytearray) -> bool:
        """Decode a single telemetry packet and update state. Returns True if recognized."""
        if not isinstance(data, (bytes, bytearray)) or len(data) < 2:
            return False
        if data[0] != 0xFF:
            return False

        sub_type = data[1]

        if sub_type == 0x00 and len(data) >= 23:
            # Packet 0: Sensor & Motor detection
            for i in range(min(6, len(data) - 2)):
                sensor_id = data[2 + i]
                self.state.sensors[i + 1]["id"] = sensor_id
                self.state.sensors[i + 1]["type"] = SENSOR_NAMES.get(sensor_id, "unknown")
                self.state.sensors[i + 1]["connected"] = (sensor_id != 0)

            # Check Port 7 (Onboard Microphone) sensor ID at offset 8
            if len(data) >= 9:
                sound_id = data[8]
                self.state.sensors[7]["id"] = sound_id
                self.state.sensors[7]["type"] = SENSOR_NAMES.get(sound_id, "sound" if sound_id == 4 else "unknown")
                self.state.sensors[7]["connected"] = (sound_id != 0)

            # Motors A-D presence (offsets 9..12)
            if len(data) >= 13:
                for i, p in enumerate(("A", "B", "C", "D")):
                    self.state.motors[p]["present"] = (data[9 + i] == 16)

            # Outputs 0-1 presence (offsets 13..14)
            if len(data) >= 15:
                for i in (0, 1):
                    self.state.outputs[i]["present"] = (data[13 + i] == 32)

            # Ports 1..3 ADC readings
            port_offsets_p0 = {1: (15, 16), 2: (31, 32), 3: (47, 48)}
            for p, (hi, lo) in port_offsets_p0.items():
                if len(data) > lo and self.state.sensors[p].get("connected"):
                    raw_adc = (data[hi] << 8) | data[lo]
                    self.state.sensors[p]["raw"] = raw_adc
                    s_id = self.state.sensors[p]["id"]
                    if s_id == 3:  # Button
                        self.state.sensors[p]["value"] = 1 if raw_adc < 32768 else 0
                    elif s_id == 1:  # Distance
                        clamped = max(173, min(14251, raw_adc))
                        mm = ((clamped - 173) * (2500.0 - 30.0)) / (14251 - 173) + 30.0
                        self.state.sensors[p]["value"] = round(mm, 1)
                    elif s_id == 2:  # Light/Colour
                        self.state.sensors[p]["value"] = max(0, min(100, round((raw_adc / 19456.0) * 100)))
                    else:
                        self.state.sensors[p]["value"] = raw_adc

            return True

        elif sub_type == 0x01 and len(data) >= 54:
            # Packet 1: Port 7 Sound, TriLED Outputs, Keypad, Wi-Fi

            # Ports 4..6 ADC readings
            port_offsets_p1 = {4: (2, 3), 5: (18, 19), 6: (34, 35)}
            for p, (hi, lo) in port_offsets_p1.items():
                if len(data) > lo and self.state.sensors[p].get("connected"):
                    raw_adc = (data[hi] << 8) | data[lo]
                    self.state.sensors[p]["raw"] = raw_adc
                    s_id = self.state.sensors[p]["id"]
                    if s_id == 3:  # Button
                        self.state.sensors[p]["value"] = 1 if raw_adc < 32768 else 0
                    elif s_id == 1:  # Distance
                        clamped = max(173, min(14251, raw_adc))
                        mm = ((clamped - 173) * (2500.0 - 30.0)) / (14251 - 173) + 30.0
                        self.state.sensors[p]["value"] = round(mm, 1)
                    elif s_id == 2:  # Light/Colour
                        self.state.sensors[p]["value"] = max(0, min(100, round((raw_adc / 19456.0) * 100)))
                    else:
                        self.state.sensors[p]["value"] = raw_adc

            # Port 7 Onboard Sound Sensor raw ADC (offsets 50..51)
            sound_raw = (data[50] << 8) | data[51]
            self.state.sensors[7]["raw"] = sound_raw
            # Sound calibration: 26624..65536 maps to 0..100%
            sound_pct = max(0, min(100, round(((sound_raw - 26624) * 100) / (65536 - 26624))))
            self.state.sensors[7]["value"] = sound_pct
            self.state.sensors[7]["display"] = f"{sound_pct}% sound"

            # Output states (offsets 52..53)
            for i in (0, 1):
                raw_val = data[52 + i]
                # Map wire values: 1 -> green, 2 -> red, 4 -> yellow, else off
                color_map = {1: "green", 2: "red", 4: "yellow"}
                self.state.outputs[i]["color"] = color_map.get(raw_val, "off")

            # Keypad state (offset 54: decoded as byte ^ 0x0F)
            if len(data) >= 55:
                raw_keypad = data[54]
                decoded_mask = raw_keypad ^ 0x0F
                self.state.keypad_raw = raw_keypad
                self.state.keypad_mask = decoded_mask
                self.state.keypad_buttons = {
                    "start": bool(decoded_mask & 0x01),
                    "stop": bool(decoded_mask & 0x02),
                    "nav_up": bool(decoded_mask & 0x04),
                    "nav_down": bool(decoded_mask & 0x08),
                }

            # Wi-Fi fitted flag (offset 55)
            if len(data) >= 56:
                self.state.wifi_fitted = (data[55] > 0)

            return True

        elif sub_type == 0x02 and len(data) >= 23:
            # Packet 2: Commanded speed, applied power, battery voltage, interpreter state
            for i, p in enumerate(("A", "B", "C", "D")):
                # signed int8 for commanded speed
                raw_speed = data[2 + i]
                speed = raw_speed if raw_speed < 128 else raw_speed - 256
                self.state.motors[p]["speed"] = speed

                raw_power = data[6 + i]
                power = raw_power if raw_power < 128 else raw_power - 256
                self.state.motors[p]["applied_power"] = power

                err_mask = data[14]
                self.state.motors[p]["error"] = bool(err_mask & (1 << i))

            # Battery voltage: raw byte / 16.0
            raw_v = data[15]
            self.state.battery_voltage = round(raw_v / 16.0, 2)
            self.state.is_high_power = bool(data[16])

            st_idx = data[17]
            self.state.interpreter_state = (
                INTERPRETER_STATES[st_idx] if st_idx < len(INTERPRETER_STATES) else f"Unknown({st_idx})"
            )
            self.state.error_code = data[19]
            return True

        elif sub_type == 0x03:
            # Packet 3: Program variables (handled if needed)
            return True

        return False


def replay_telemetry_to_timeline(
    records: list[tuple[float, bytes | bytearray]] | list[dict[str, Any]],
    title: str = "Recorded Telemetry Replay",
) -> Timeline:
    """Convert recorded controller telemetry events into a visual Timeline."""
    decoder = TelemetryDecoder()
    steps: list[TimelineStep] = []

    # Initial snapshot
    steps.append(
        TimelineStep(
            step_index=0,
            time_seconds=0.0,
            action="Telemetry Session Start",
            state=copy.deepcopy(decoder.state.to_hardware_state(title)),
        )
    )

    last_time = 0.0
    for item in records:
        if isinstance(item, tuple) and len(item) == 2:
            t, raw_packet = item
            last_time = float(t)
            recognized = decoder.process_packet(raw_packet)
            if recognized:
                sub_type = raw_packet[1] if len(raw_packet) > 1 else 0
                desc = f"Packet {sub_type} (t={last_time:.3f}s)"
                steps.append(
                    TimelineStep(
                        step_index=len(steps),
                        time_seconds=last_time,
                        action=desc,
                        state=copy.deepcopy(decoder.state.to_hardware_state(title)),
                    )
                )
        elif isinstance(item, dict):
            # Formatted telemetry dictionary
            t = float(item.get("time", last_time + 0.1))
            last_time = t
            if "batteryVoltage" in item:
                decoder.state.battery_voltage = float(item["batteryVoltage"])
            if "interpreterState" in item:
                decoder.state.interpreter_state = str(item["interpreterState"])
            if "motors" in item:
                for p, m in item["motors"].items():
                    if p in decoder.state.motors:
                        decoder.state.motors[p].update(m)
            if "outputs" in item:
                for ch, out in item["outputs"].items():
                    ch_int = int(ch)
                    if ch_int in decoder.state.outputs:
                        decoder.state.outputs[ch_int].update(out)
            steps.append(
                TimelineStep(
                    step_index=len(steps),
                    time_seconds=last_time,
                    action=item.get("action", f"Telemetry Frame at {last_time:.2f}s"),
                    state=copy.deepcopy(decoder.state.to_hardware_state(title)),
                )
            )

    return Timeline(name=title, steps=steps, duration_seconds=last_time)
