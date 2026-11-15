"""Safe, passive hardware probe utility for the K'NEX Control Box.

This module probes device connectivity, battery voltage, firmware status,
and detected ports via read-only USB HID telemetry. It NEVER sends program-start
or motor commands and leaves the controller in a clean, passive state.
"""

from __future__ import annotations

import json
import os
import sys
import time
from dataclasses import asdict, dataclass, field
from typing import Any

from .monitor import calibrate_sensor
from .transport import (
    PRODUCT_ID,
    REPORT_SIZE,
    VENDOR_ID,
    HidApiTransport,
    ReportTransport,
    _make_report,
)
from .visual.diagnostics import STOP_CODES
from .visual.telemetry_replay import TelemetryDecoder


@dataclass
class ControllerProbeResult:
    """Findings from a safe, passive controller probe."""

    connected: bool
    vendor_id: int = VENDOR_ID
    product_id: int = PRODUCT_ID
    device_path: str = ""
    battery_voltage: float = 0.0
    is_high_power: bool = False
    interpreter_state: str = "Stopped"
    ready_for_upload: bool = False
    error_code: int = 0
    error_description: str = "No error"
    motors_detected: list[str] = field(default_factory=list)
    motors_detail: dict[str, dict[str, Any]] = field(default_factory=dict)
    sensors_detected: dict[int, str] = field(default_factory=dict)
    sensors_detail: dict[int, dict[str, Any]] = field(default_factory=dict)
    outputs_detected: list[int] = field(default_factory=list)
    raw_packet_count: int = 0
    warning: str | None = None

    def to_dict(self) -> dict[str, Any]:
        """Convert probe result to a JSON-serializable dictionary."""
        return asdict(self)

    def format_terminal(self) -> str:
        """Format the probe findings as a clean Unicode terminal box."""
        if not self.connected:
            return (
                "┌────────────────────────────────────────────────────────────────────────┐\n"
                "│  K'NEX CONTROL BOX STATUS                        Status: NOT DETECTED  │\n"
                "├────────────────────────────────────────────────────────────────────────┤\n"
                f"│  Result: {self.warning or 'No controller responding on USB HID':<61} │\n"
                "│  Tip:    Ensure the USB cable is plugged in, the power switch is ON,   │\n"
                "│          and press any keypad button to wake up the Control Box.       │\n"
                "└────────────────────────────────────────────────────────────────────────┘"
            )

        status_flag = "ONLINE" if self.interpreter_state != "Unknown" else "UNRESPONSIVE"
        batt_bars = int(max(0, min(10, round((self.battery_voltage - 5.5) / 2.5 * 10)))) if self.battery_voltage > 0 else 0
        batt_bar_str = f"[{'█' * batt_bars}{'░' * (10 - batt_bars)}]"
        power_str = (
            f"{batt_bar_str} {self.battery_voltage:.2f}V"
            + (" (HIGH POWER 9V OK)" if self.is_high_power else " (USB LOGIC ONLY)")
            if self.battery_voltage > 0
            else "Unreported"
        )
        ready_str = "YES (Ready for program uploads)" if self.ready_for_upload else f"NO ({self.interpreter_state})"
        state_str = f"{self.interpreter_state} (Stop Code {self.error_code}: {self.error_description})"

        motors_str = ", ".join(f"Port {m}" for m in self.motors_detected) or "None detected"
        
        # Sensor formatting with live readings
        sensors_lines = []
        for p in sorted(self.sensors_detail.keys()):
            s = self.sensors_detail[p]
            stype = s.get("type", "unknown")
            disp = s.get("display")
            raw = s.get("raw")
            if disp:
                sensors_lines.append(f"Port {p} [{stype}]: {disp} (adc={raw})")
            else:
                sensors_lines.append(f"Port {p} [{stype}]")
        sensors_str = ", ".join(sensors_lines) if sensors_lines else "None detected"

        outputs_str = ", ".join(f"TriLED Ch {ch}" for ch in self.outputs_detected) or "None detected"

        lines = [
            "┌────────────────────────────────────────────────────────────────────────┐",
            f"│  K'NEX CONTROL BOX STATUS                            Status: {status_flag:<9} │",
            "├────────────────────────────────────────────────────────────────────────┤",
            f"│  Device:   USB HID (VID: 0x{self.vendor_id:04X}, PID: 0x{self.product_id:04X})                         │",
            f"│  Ready:    {ready_str:<59} │",
            f"│  Power:    {power_str:<59} │",
            f"│  State:    {state_str:<59} │",
            "├────────────────────────────────────────────────────────────────────────┤",
            "│  CONNECTED ATTACHMENTS:                                                │",
            f"│    Motors:  {motors_str:<59} │",
        ]
        if sensors_lines:
            for sl in sensors_lines:
                lines.append(f"│    Sensors: {sl:<59} │")
        else:
            lines.append(f"│    Sensors: None detected{' ' * 44} │")

        lines.append(f"│    Outputs: {outputs_str:<59} │")

        if self.warning:
            lines.append("├────────────────────────────────────────────────────────────────────────┤")
            lines.append(f"│  CAUTION: {self.warning:<60} │")
        lines.append("└────────────────────────────────────────────────────────────────────────┘")
        return "\n".join(lines)


@dataclass
class PingResult:
    """Outcome of pinging the K'NEX Control Box."""

    connected: bool
    latency_ms: float = 0.0
    ready_for_upload: bool = False
    battery_voltage: float = 0.0
    is_high_power: bool = False
    interpreter_state: str = "Stopped"
    motors_detected: list[str] = field(default_factory=list)
    motors_detail: dict[str, dict[str, Any]] = field(default_factory=dict)
    sensors_detected: dict[int, str] = field(default_factory=dict)
    sensors_detail: dict[int, dict[str, Any]] = field(default_factory=dict)
    outputs_detected: list[int] = field(default_factory=list)
    led_flashed: bool = False
    chime_played: bool = False
    warning: str | None = None

    def to_dict(self) -> dict[str, Any]:
        """Convert ping result to JSON dictionary."""
        return asdict(self)

    def format_terminal(self) -> str:
        """Format ping result as a clean terminal card."""
        if not self.connected:
            return (
                "┌────────────────────────────────────────────────────────────────────────┐\n"
                "│  K'NEX CONTROL BOX PING                          Status: NO RESPONSE   │\n"
                "├────────────────────────────────────────────────────────────────────────┤\n"
                f"│  Result:  {self.warning or 'No controller responding on USB HID':<60} │\n"
                "│  Troubleshoot:                                                         │\n"
                "│    1. Verify USB cable is firmly seated.                               │\n"
                "│    2. Check that the battery / power switch is turned ON.              │\n"
                "│    3. Press any key on the physical Control Box keypad to wake it.     │\n"
                "└────────────────────────────────────────────────────────────────────────┘"
            )

        status_str = "ONLINE & READY" if self.ready_for_upload else "ONLINE (BUSY)"
        ready_desc = "YES (Interpreter Stopped, memory ready for upload)" if self.ready_for_upload else f"NO ({self.interpreter_state})"
        batt_str = f"{self.battery_voltage:.2f}V" + (" (HIGH POWER 9V OK)" if self.is_high_power else " (USB LOGIC ONLY)")
        mot_str = ", ".join(f"Port {m}" for m in self.motors_detected) or "None detected"

        sensors_lines = []
        for p, s in sorted(self.sensors_detail.items()):
            stype = s.get("type", "unknown")
            disp = s.get("display")
            sensors_lines.append(f"Port {p} [{stype}]: {disp}" if disp else f"Port {p} [{stype}]")
        sens_str = ", ".join(sensors_lines) if sensors_lines else "None detected"

        out_flags = []
        for ch in self.outputs_detected:
            flash_info = " (LED Ping Flashed OK)" if self.led_flashed and ch == 0 else ""
            out_flags.append(f"TriLED Ch {ch}{flash_info}")
        out_str = ", ".join(out_flags) or ("Visual flash simulated" if self.led_flashed else "None detected")

        lines = [
            "┌────────────────────────────────────────────────────────────────────────┐",
            f"│  K'NEX CONTROL BOX PING                             Status: {status_str:<10} │",
            "├────────────────────────────────────────────────────────────────────────┤",
            f"│  Round-Trip Latency: {self.latency_ms:6.1f} ms{' ' * 42} │",
            f"│  Ready For Upload:   {ready_desc:<49} │",
            f"│  Power Supply:       {batt_str:<49} │",
            f"│  Interpreter:        {self.interpreter_state:<49} │",
            "├────────────────────────────────────────────────────────────────────────┤",
            "│  CONNECTED ATTACHMENTS:                                                │",
            f"│    Motors:   {mot_str:<56} │",
            f"│    Sensors:  {sens_str:<56} │",
            f"│    Outputs:  {out_str:<56} │",
        ]
        if self.chime_played:
            lines.append(f"│    Feedback: Audio Chime OK{' ' * 43} │")
        if self.warning:
            lines.append("├────────────────────────────────────────────────────────────────────────┤")
            lines.append(f"│  NOTE: {self.warning:<63} │")
        lines.append("└────────────────────────────────────────────────────────────────────────┘")
        return "\n".join(lines)


def probe_controller(
    transport: ReportTransport | None = None,
    timeout_sec: float = 1.5,
    *,
    raise_on_error: bool = False,
) -> ControllerProbeResult:
    """Passively probe the connected K'NEX Control Box over USB HID.

    This function:
    1. Connects to the HID endpoint and acquires passive telemetry stream.
    2. Collects reports for up to ``timeout_sec`` without sending motor or start commands.
    3. Disables the telemetry stream and closes transport cleanly.
    4. Returns a :class:`ControllerProbeResult` with battery, status, and detected hardware.
    """
    should_close = False
    if transport is None:
        try:
            transport = HidApiTransport.open_first()
            should_close = True
        except (RuntimeError, OSError) as error:
            if raise_on_error:
                raise
            return ControllerProbeResult(
                connected=False,
                warning=f"Connection failed: {error}",
            )

    decoder = TelemetryDecoder()
    packet_count = 0
    start_time = time.monotonic()
    seen_types: set[int] = set()

    try:
        # Enable passive telemetry stream (0x49 0x42 0x01)
        transport.send_report(_make_report(0x49, 0x42, b"\x01"))

        # Poll incoming telemetry reports until timeout or sufficient packets seen
        while time.monotonic() - start_time < timeout_sec:
            report = transport.receive_report(timeout_ms=100)
            if report is not None and len(report) >= 2 and report[0] == 0xFF:
                sub_type = report[1]
                seen_types.add(sub_type)
                if decoder.process_packet(report):
                    packet_count += 1

                # Calibrate live sensors
                if sub_type == 0x00 and len(report) >= 17:
                    port_offsets = {1: (15, 16), 2: (31, 32), 3: (47, 48)}
                    for p, (hi, lo) in port_offsets.items():
                        if len(report) > lo and decoder.state.sensors[p].get("connected"):
                            raw_adc = (report[hi] << 8) | report[lo]
                            decoder.state.sensors[p]["raw"] = raw_adc
                            val, disp = calibrate_sensor(decoder.state.sensors[p]["id"], raw_adc)
                            decoder.state.sensors[p]["value"] = val
                            decoder.state.sensors[p]["display"] = disp
                elif sub_type == 0x01 and len(report) >= 4:
                    port_offsets = {4: (2, 3), 5: (18, 19), 6: (34, 35)}
                    for p, (hi, lo) in port_offsets.items():
                        if len(report) > lo and decoder.state.sensors[p].get("connected"):
                            raw_adc = (report[hi] << 8) | report[lo]
                            decoder.state.sensors[p]["raw"] = raw_adc
                            val, disp = calibrate_sensor(decoder.state.sensors[p]["id"], raw_adc)
                            decoder.state.sensors[p]["value"] = val
                            decoder.state.sensors[p]["display"] = disp

                # Once we have seen both hardware detection (packet 0) and status/battery (packet 2)
                if 0 in seen_types and 2 in seen_types and packet_count >= 3:
                    break

        # Disable telemetry stream (0x49 0x42 0x00)
        try:
            transport.send_report(_make_report(0x49, 0x42, b"\x00"))
        except OSError:
            pass

    finally:
        if should_close:
            try:
                transport.close()  # type: ignore[attr-defined]
            except Exception:
                pass

    state = decoder.state
    motors = [p for p, m in state.motors.items() if m.get("present")]
    motors_det = {p: dict(m) for p, m in state.motors.items()}
    sensors = {p: s["type"] for p, s in state.sensors.items() if s.get("connected") and s.get("type") != "none"}
    sensors_det = {p: dict(s) for p, s in state.sensors.items() if s.get("connected") and s.get("type") != "none"}
    outputs = [ch for ch, o in state.outputs.items() if o.get("present")]
    is_ready = (packet_count > 0) and (state.interpreter_state in ("Stopped", "FinishedNormally")) and (state.battery_voltage == 0 or state.battery_voltage >= 6.5)

    # Check for anomalies or warnings
    warning: str | None = None
    if state.battery_voltage > 0 and state.battery_voltage < 7.0:
        warning = f"Low battery voltage ({state.battery_voltage:.2f}V < 7.00V) brownout risk!"
    elif state.error_code > 1:
        warning = f"Controller reported stop/error code {state.error_code} ({STOP_CODES.get(state.error_code, 'Unknown')})."
    elif packet_count == 0:
        warning = "No telemetry reports received from controller during probe interval."

    return ControllerProbeResult(
        connected=(packet_count > 0 or len(seen_types) > 0),
        battery_voltage=state.battery_voltage,
        is_high_power=state.is_high_power,
        interpreter_state=state.interpreter_state,
        ready_for_upload=is_ready,
        error_code=state.error_code,
        error_description=STOP_CODES.get(state.error_code, "No error"),
        motors_detected=motors,
        motors_detail=motors_det,
        sensors_detected=sensors,
        sensors_detail=sensors_det,
        outputs_detected=outputs,
        raw_packet_count=packet_count,
        warning=warning,
    )


def ping_controller(
    transport: ReportTransport | None = None,
    timeout_sec: float = 1.5,
    *,
    flash_led: bool = True,
    play_chime: bool = True,
) -> PingResult:
    """Ping the connected K'NEX Control Box.
    
    Measures round-trip communication latency, flashes attached TriLEDs for visual
    confirmation, plays a host audio chime, and verifies readiness for uploads.
    """
    should_close = False
    if transport is None:
        try:
            transport = HidApiTransport.open_first()
            should_close = True
        except (RuntimeError, OSError) as error:
            return PingResult(
                connected=False,
                warning=f"Connection failed: {error}",
            )

    decoder = TelemetryDecoder()
    start_time = time.monotonic()
    first_report_time = 0.0
    packet_count = 0
    seen_types: set[int] = set()

    try:
        t0 = time.monotonic()
        # Enable passive telemetry stream (0x49 0x42 0x01)
        transport.send_report(_make_report(0x49, 0x42, b"\x01"))

        while time.monotonic() - start_time < timeout_sec:
            report = transport.receive_report(timeout_ms=100)
            if report is not None and len(report) >= 2 and report[0] == 0xFF:
                if first_report_time == 0.0:
                    first_report_time = time.monotonic()
                sub_type = report[1]
                seen_types.add(sub_type)
                if decoder.process_packet(report):
                    packet_count += 1

                # Calibrate live sensors
                if sub_type == 0x00 and len(report) >= 17:
                    port_offsets = {1: (15, 16), 2: (31, 32), 3: (47, 48)}
                    for p, (hi, lo) in port_offsets.items():
                        if len(report) > lo and decoder.state.sensors[p].get("connected"):
                            raw_adc = (report[hi] << 8) | report[lo]
                            decoder.state.sensors[p]["raw"] = raw_adc
                            val, disp = calibrate_sensor(decoder.state.sensors[p]["id"], raw_adc)
                            decoder.state.sensors[p]["value"] = val
                            decoder.state.sensors[p]["display"] = disp
                elif sub_type == 0x01 and len(report) >= 4:
                    port_offsets = {4: (2, 3), 5: (18, 19), 6: (34, 35)}
                    for p, (hi, lo) in port_offsets.items():
                        if len(report) > lo and decoder.state.sensors[p].get("connected"):
                            raw_adc = (report[hi] << 8) | report[lo]
                            decoder.state.sensors[p]["raw"] = raw_adc
                            val, disp = calibrate_sensor(decoder.state.sensors[p]["id"], raw_adc)
                            decoder.state.sensors[p]["value"] = val
                            decoder.state.sensors[p]["display"] = disp

                if 0 in seen_types and 2 in seen_types and packet_count >= 3:
                    break

        latency_ms = round((first_report_time - t0) * 1000.0, 1) if first_report_time > 0 else 0.0

        # Visual LED flash confirmation
        led_flashed = False
        if flash_led:
            from .drive import make_triled_report
            try:
                led_delay = 0.0 if os.environ.get("KNEXFLOW_DISABLE_PHYSICAL_HID") == "1" else 0.10
                transport.send_report(make_triled_report(0, "green"))
                if led_delay > 0:
                    time.sleep(led_delay)
                transport.send_report(make_triled_report(0, "yellow"))
                if led_delay > 0:
                    time.sleep(led_delay)
                transport.send_report(make_triled_report(0, "green"))
                if led_delay > 0:
                    time.sleep(led_delay)
                transport.send_report(make_triled_report(0, "off"))
                led_flashed = True
            except Exception:
                led_flashed = False

        # Audio chime confirmation
        chime_played = False
        if play_chime:
            try:
                if sys.platform == "win32":
                    import winsound
                    winsound.Beep(880, 80)
                    winsound.Beep(1175, 120)
                else:
                    sys.stdout.write("\a")
                    sys.stdout.flush()
                chime_played = True
            except Exception:
                chime_played = False

        # Disable telemetry stream (0x49 0x42 0x00)
        try:
            transport.send_report(_make_report(0x49, 0x42, b"\x00"))
        except OSError:
            pass

    finally:
        if should_close:
            try:
                transport.close()
            except Exception:
                pass

    state = decoder.state
    motors = [p for p, m in state.motors.items() if m.get("present")]
    sensors = {p: s["type"] for p, s in state.sensors.items() if s.get("connected") and s.get("type") != "none"}
    sensors_det = {p: dict(s) for p, s in state.sensors.items() if s.get("connected") and s.get("type") != "none"}
    outputs = [ch for ch, o in state.outputs.items() if o.get("present")]
    is_ready = (packet_count > 0) and (state.interpreter_state in ("Stopped", "FinishedNormally")) and (state.battery_voltage == 0 or state.battery_voltage >= 6.5)

    return PingResult(
        connected=(packet_count > 0 or len(seen_types) > 0),
        latency_ms=latency_ms,
        ready_for_upload=is_ready,
        battery_voltage=state.battery_voltage,
        is_high_power=state.is_high_power,
        interpreter_state=state.interpreter_state,
        motors_detected=motors,
        sensors_detected=sensors,
        sensors_detail=sensors_det,
        outputs_detected=outputs,
        led_flashed=led_flashed,
        chime_played=chime_played,
    )

