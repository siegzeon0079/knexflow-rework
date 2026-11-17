"""Hardware state representations for the K'NEX Control Box and peripherals."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any


@dataclass
class MotorState:
    """State of an individual motor port (A, B, C, or D)."""
    port: str
    connected: bool = False
    speed: int = 0
    direction: str = "fwd"  # "fwd" or "rev"
    rotations: float | None = None
    action: str = "idle"  # "idle", "running", "rotations"

    @property
    def display_direction(self) -> str:
        return "Forward" if self.direction in ("fwd", "forward") else "Reverse"

    @property
    def arrow(self) -> str:
        if not self.connected or self.speed == 0:
            return "■"
        return "▶" if self.direction in ("fwd", "forward") else "◀"


@dataclass
class SensorState:
    """State of an individual sensor port (1 to 6)."""
    port: int
    sensor_type: str = "none"  # "none", "distance", "button", "colour-light"
    value: float | int | str | None = None
    led_on: bool = False
    gain: int = 0  # 0, 1, or 2

    @property
    def display_name(self) -> str:
        types = {
            "none": "Disconnected",
            "distance": "Ultrasonic Distance",
            "button": "Push Button",
            "colour-light": "Colour-Light Sensor",
            "sound": "Onboard Microphone",
        }
        return types.get(self.sensor_type, self.sensor_type.capitalize())

    @property
    def display_value(self) -> str:
        if self.sensor_type == "distance":
            if self.value is not None:
                return f"{self.value} mm"
            return "Ready"
        elif self.sensor_type == "button":
            if self.value == 1 or self.value is True:
                return "PRESSED"
            return "RELEASED"
        elif self.sensor_type == "colour-light":
            led_str = "LED ON" if self.led_on else "LED OFF"
            return f"{led_str}, Gain {self.gain}"
        elif self.sensor_type == "sound":
            if self.value is not None:
                return f"{self.value}%"
            return "Active"
        return "--"


@dataclass
class OutputState:
    """State of a TriLED output channel (0 or 1)."""
    channel: int
    color: str = "off"  # "off", "red", "green", "yellow", "notset"

    @property
    def hex_color(self) -> str:
        colors = {
            "off": "#334155",      # dim slate
            "red": "#ef4444",      # bright red
            "green": "#22c55e",    # bright green
            "yellow": "#eab308",   # bright yellow
            "notset": "#1e293b",
        }
        return colors.get(self.color.lower(), "#334155")


@dataclass
class LcdState:
    """State of the 4-line controller LCD screen."""
    lines: list[str] = field(default_factory=lambda: ["", "", "", ""])

    def set_line(self, index: int, text: str) -> None:
        if 0 <= index < 4:
            self.lines[index] = text[:120]

    def clear(self) -> None:
        self.lines = ["", "", "", ""]


@dataclass
class HardwareState:
    """Complete snapshot of the K'NEX controller and all connected peripherals."""
    program_name: str = "K'NEX Flow Box"
    status: str = "Configured"  # "Configured", "Running", "Stopped", "Error"
    battery_level: str = "100%"
    motors: dict[str, MotorState] = field(default_factory=dict)
    sensors: dict[int, SensorState] = field(default_factory=dict)
    outputs: dict[int, OutputState] = field(default_factory=dict)
    lcd: LcdState = field(default_factory=LcdState)

    def __post_init__(self) -> None:
        # Ensure default entries for all standard hardware ports
        for port in ("A", "B", "C", "D"):
            if port not in self.motors:
                self.motors[port] = MotorState(port=port)
        for port in range(1, 8):
            if port not in self.sensors:
                self.sensors[port] = SensorState(port=port)
        for ch in (0, 1):
            if ch not in self.outputs:
                self.outputs[ch] = OutputState(channel=ch)


def extract_hardware_state(source: Any) -> HardwareState:
    """Extract a HardwareState snapshot from a KnexBox, CompiledProgram, or dict."""
    if isinstance(source, HardwareState):
        return source

    state = HardwareState()

    # Check if source is a KnexBox
    if hasattr(source, "_blocks") and hasattr(source, "name"):
        state.program_name = source.name

        def visit_blocks(blocks: list[Any]) -> None:
            for node in blocks:
                btype = getattr(node, "block_type", "")
                fields = getattr(node, "fields", {})
                statements = getattr(node, "statements", {})

                if btype == "knex_motor_run":
                    port = fields.get("MOTOR", "A").upper()
                    dir_name = fields.get("DIRECTION", "fwd")
                    speed = int(fields.get("SPEED", "40"))
                    state.motors[port] = MotorState(
                        port=port,
                        connected=True,
                        speed=speed,
                        direction=dir_name,
                        action="running",
                    )
                elif btype == "knex_motor_rotations":
                    port = fields.get("MOTOR", "A").upper()
                    dir_name = fields.get("DIRECTION", "fwd")
                    speed = int(fields.get("SPEED", "40"))
                    rot = float(fields.get("ROTATIONS", "1.0"))
                    state.motors[port] = MotorState(
                        port=port,
                        connected=True,
                        speed=speed,
                        direction=dir_name,
                        rotations=rot,
                        action="rotations",
                    )
                elif btype == "knex_motor_pair":
                    p1 = fields.get("MOTOR1", "A").upper()
                    p2 = fields.get("MOTOR2", "D").upper()
                    d1 = fields.get("DIRECTION1", "fwd")
                    d2 = fields.get("DIRECTION2", "fwd")
                    s1 = int(fields.get("SPEED1", "40"))
                    s2 = int(fields.get("SPEED2", "40"))
                    act = fields.get("ACTION", "indefinite")
                    rot = float(fields.get("ROTATIONS", "1.0")) if act == "rotations" else None
                    state.motors[p1] = MotorState(port=p1, connected=True, speed=s1, direction=d1, rotations=rot, action=act)
                    state.motors[p2] = MotorState(port=p2, connected=True, speed=s2, direction=d2, rotations=rot, action=act)
                elif btype == "knex_stop_motors":
                    port = fields.get("MOTOR", "all").upper()
                    if port == "ALL":
                        for p in ("A", "B", "C", "D"):
                            if state.motors[p].connected:
                                state.motors[p].speed = 0
                                state.motors[p].action = "stopped"
                    elif port in state.motors:
                        state.motors[port].speed = 0
                        state.motors[port].action = "stopped"
                elif btype == "knex_output_value":
                    ch = int(fields.get("OUTPUT", "0"))
                    val = fields.get("VALUE", "off").lower()
                    state.outputs[ch] = OutputState(channel=ch, color=val)
                elif btype == "knex_beacon":
                    raw_val = fields.get("VALUE", fields.get("COLOR", "green")).lower()
                    val = {"ok": "green", "caution": "yellow", "alert": "red"}.get(raw_val, raw_val)
                    state.outputs[0] = OutputState(channel=0, color=val)
                    state.outputs[1] = OutputState(channel=1, color=val)
                elif btype == "knex_sensor_led":
                    port = int(fields.get("PORT", "1"))
                    led_st = fields.get("STATE", "OFF").upper() == "ON"
                    cur = state.sensors[port]
                    cur.sensor_type = "colour-light"
                    cur.led_on = led_st
                elif btype == "knex_sensor_gain":
                    port = int(fields.get("PORT", "1"))
                    g_val = int(fields.get("GAIN", "0"))
                    cur = state.sensors[port]
                    cur.sensor_type = "colour-light"
                    cur.gain = g_val
                elif btype == "knex_display_text":
                    line = int(fields.get("LINE", "0"))
                    txt = fields.get("TEXT", "")
                    state.lcd.set_line(line, txt)
                elif btype == "knex_display_clear":
                    state.lcd.clear()
                elif btype in ("knex_if_sensor_distance", "knex_while"):
                    cond = fields.get("CONDITION", "")
                    m = re.search(r"distance\s*\(\s*([1-6])\s*\)", cond)
                    if m:
                        dport = int(m.group(1))
                        state.sensors[dport].sensor_type = "distance"
                    mb = re.search(r"button\s*\(\s*([1-6])\s*\)", cond)
                    if mb:
                        bport = int(mb.group(1))
                        state.sensors[bport].sensor_type = "button"
                elif btype == "knex_if_boolean":
                    cond = fields.get("CONDITION", "")
                    mb = re.search(r"button\s*\(\s*([1-6])\s*\)", cond)
                    if mb:
                        bport = int(mb.group(1))
                        state.sensors[bport].sensor_type = "button"

                # Recurse into statements (DO, ELSE, etc.)
                for branch in statements.values():
                    if isinstance(branch, list):
                        visit_blocks(branch)

        visit_blocks(source._blocks)
        for proc in getattr(source, "_procedures", []):
            visit_blocks([proc])
        return state

    # Check if source is a CompiledProgram or manifest dict
    prog_name = getattr(source, "name", None)
    if not prog_name and isinstance(source, dict):
        prog_name = source.get("name")
    manifest = getattr(source, "metadata", None) or (source if isinstance(source, dict) else {})
    if not prog_name and isinstance(manifest, dict):
        prog_name = manifest.get("name")
    if prog_name:
        state.program_name = str(prog_name)

    # Manifest metadata tags (motorPorts, outputChannels, sensorRequirements)
    for p in manifest.get("motorPorts", []):
        pu = p.upper()
        if pu in state.motors:
            state.motors[pu].connected = True
            state.motors[pu].action = "configured"
    for ch in manifest.get("outputChannels", []):
        if ch in state.outputs:
            state.outputs[ch].color = "configured"
    for req in manifest.get("sensorRequirements", []):
        port = req.get("port")
        sid = req.get("sensorId")
        if port in state.sensors:
            if sid == 1:
                state.sensors[port].sensor_type = "distance"
            elif sid == 2:
                state.sensors[port].sensor_type = "colour-light"
            elif sid == 3:
                state.sensors[port].sensor_type = "button"

    # Decode bytecode if present to populate runtime motor speeds, rotations, LCD lines, TriLEDs
    control_bytes = getattr(source, "control_program", None)
    usable_len = getattr(source, "control_program_length", None)
    if control_bytes is None and isinstance(source, dict) and "controlProgram" in source:
        import base64
        control_bytes = base64.b64decode(source["controlProgram"])
        usable_len = source.get("controlProgramLength")

    if control_bytes:
        from ..disassembler import disassemble_bytecode
        try:
            instructions = disassemble_bytecode(control_bytes, usable_length=usable_len)
            for inst in instructions:
                if inst.mnemonic == "SET_MOTORS":
                    action_type = inst.operands.get("action")
                    amount = inst.operands.get("amount", "0")
                    for m in inst.operands.get("motors", []):
                        port = m.get("port")
                        if port in state.motors:
                            d = m.get("direction", "stop")
                            if d != "stop":
                                state.motors[port].connected = True
                                state.motors[port].direction = "forward" if d == "fwd" else "reverse"
                                state.motors[port].action = "running" if action_type == 1 else "rotating"
                                try:
                                    state.motors[port].speed = int(float(m.get("speed", 0)))
                                except (ValueError, TypeError):
                                    pass
                                if action_type == 3:
                                    try:
                                        state.motors[port].target_rotations = float(amount)
                                    except (ValueError, TypeError):
                                        pass
                elif inst.mnemonic == "OUTPUT_TEXT":
                    for line_idx, line_txt in inst.operands.get("lines", {}).items():
                        state.lcd.set_line(int(line_idx), line_txt)
                elif inst.mnemonic == "SET_OUTPUTS":
                    color_val_map = {0: "off", 1: "red", 4: "green", 5: "yellow"}
                    for ch_idx, val in enumerate(inst.operands.get("outputs", [])):
                        if ch_idx in state.outputs and val in color_val_map:
                            state.outputs[ch_idx].color = color_val_map[val]
        except Exception:
            pass

    return state
