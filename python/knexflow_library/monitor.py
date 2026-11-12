"""Real-time live sensor telemetry monitor for K'NEX Control Box.

Streams live sensor telemetry (push buttons, distance, reflectance, battery)
over passive USB HID without commanding motors or starting programs.
"""

from __future__ import annotations

import sys
import time
from datetime import datetime
from typing import Any, Callable

from .transport import (
    HidApiTransport,
    ReportTransport,
    _make_report,
)
from .visual.telemetry_replay import TelemetryDecoder, TelemetryState


def calibrate_sensor(
    sensor_id: int,
    raw_adc: int,
    baseline: float | None = None,
) -> tuple[Any, str]:
    """Calibrate raw ADC reading according to sensor type.

    Args:
        sensor_id: Hardware sensor identifier.
        raw_adc: Unsigned 16-bit raw ADC reading.
        baseline: Optional quiescent DC baseline for acoustic microphone normalization.
            If None, uses the standard legacy linear scale (26624..65536).

    Returns:
        (calibrated_value, human_display_string)
    """
    if sensor_id == 3:  # Push Button
        pressed = raw_adc < 32768
        return (1 if pressed else 0), ("PRESSED" if pressed else "RELEASED")
    elif sensor_id == 1:  # Ultrasonic Distance
        clamped = max(173, min(14251, raw_adc))
        mm = ((clamped - 173) * (2500.0 - 30.0)) / (14251 - 173) + 30.0
        return round(mm, 1), f"{round(mm)} mm ({round(mm / 10.0, 1)} cm)"
    elif sensor_id == 2:  # Colour / Light Sensor
        light_pct = max(0, min(100, round((raw_adc / 19456.0) * 100)))
        return light_pct, f"{light_pct}% light"
    elif sensor_id == 4:  # Sound Level (Port 7 Onboard Microphone)
        if baseline is not None:
            delta = abs(raw_adc - baseline)
            noise_gate = 40.0
            signal = max(0.0, delta - noise_gate)
            sound_pct = min(100, max(0, round((signal / 500.0) * 100)))
            return sound_pct, f"{sound_pct}% sound"
        sound_pct = max(0, min(100, round(((raw_adc - 26624) * 100) / (65536 - 26624))))
        return sound_pct, f"{sound_pct}% sound"
    return raw_adc, f"raw {raw_adc}"


def calibrate_microphone(
    raw_adc: int,
    baseline: float = 26080.0,
) -> tuple[int, str]:
    """Calibrate Port 7 electret microphone with dynamic DC bias & acoustic normalization.

    Args:
        raw_adc: Unsigned 16-bit left-justified ADC count.
        baseline: Quiescent DC bias (default ~26080, ~1.31V).

    Returns:
        (sound_pct, display_string)
    """
    delta = abs(raw_adc - baseline)
    noise_gate = 40.0
    signal = max(0.0, delta - noise_gate)
    sound_pct = min(100, max(0, round((signal / 500.0) * 100)))
    return sound_pct, f"{sound_pct}% sound (ADC: {raw_adc})"


def format_sensor_summary(state: TelemetryState) -> str:
    """Format connected sensor readings as a compact single line."""
    items = []
    for port in sorted(state.sensors.keys()):
        s = state.sensors[port]
        if s.get("connected") and s.get("type") != "none":
            s_type = s["type"]
            s_disp = s.get("display", str(s.get("value", "?")))
            raw = s.get("raw", 0)
            prefix = "Port 7 [mic]" if port == 7 else f"Port {port} [{s_type}]"
            items.append(f"{prefix}: {s_disp} (adc={raw})")

    # Add active keypad buttons if pressed
    if state.keypad_mask:
        active_keys = [name for name, pressed in state.keypad_buttons.items() if pressed]
        items.append(f"Keypad: [{', '.join(active_keys).upper()}]")

    if not items:
        return "No sensors active"
    return " | ".join(items)


def monitor_sensors(
    transport: ReportTransport | None = None,
    duration: float = 10.0,
    poll_interval: float = 0.05,
    *,
    callback: Callable[[TelemetryState], None] | None = None,
    show_dashboard: bool = True,
    emit_json: bool = False,
    normalize_mic: bool = False,
) -> TelemetryState:
    """Monitor real-time sensor inputs and telemetry stream.

    Args:
        transport: Optional active ReportTransport; if None, opens connected Control Box.
        duration: Monitor run duration in seconds (<= 0 runs indefinitely until Ctrl+C).
        poll_interval: Sleep interval between display updates.
        callback: Optional callback invoked on telemetry update.
        show_dashboard: Print live updates to stdout.
        emit_json: Print updates as JSON lines.

    Returns:
        The final TelemetryState snapshot.
    """
    should_close = False
    if transport is None:
        transport = HidApiTransport.open_first()
        should_close = True

    decoder = TelemetryDecoder()
    start_time = time.monotonic()
    last_display_time = 0.0
    last_values: dict[int, Any] = {}
    last_keypad: int = 0
    sound_baseline: float | None = None

    if show_dashboard and not emit_json:
        print("┌────────────────────────────────────────────────────────────────────────┐")
        print("│  K'NEX LIVE SENSOR MONITOR                    (Press Ctrl+C to stop)   │")
        print("└────────────────────────────────────────────────────────────────────────┘")

    try:
        # Enable passive telemetry stream (0x49 0x42 0x01)
        transport.send_report(_make_report(0x49, 0x42, b"\x01"))

        while True:
            now = time.monotonic()
            if duration > 0 and (now - start_time) >= duration:
                break

            # Process all pending reports in queue
            report = transport.receive_report(timeout_ms=50)
            if report is not None and len(report) >= 2 and report[0] == 0xFF:
                sub_type = report[1]

                # Extract raw ADC values for Ports 1..3 from Packet 0
                if sub_type == 0x00 and len(report) >= 17:
                    decoder.process_packet(report)
                    port_offsets = {1: (15, 16), 2: (31, 32), 3: (47, 48)}
                    for p, (hi, lo) in port_offsets.items():
                        if len(report) > lo and decoder.state.sensors[p].get("connected"):
                            raw_adc = (report[hi] << 8) | report[lo]
                            decoder.state.sensors[p]["raw"] = raw_adc
                            val, disp = calibrate_sensor(decoder.state.sensors[p]["id"], raw_adc)
                            decoder.state.sensors[p]["value"] = val
                            decoder.state.sensors[p]["display"] = disp

                # Extract raw ADC values for Ports 4..6 and Port 7 from Packet 1
                elif sub_type == 0x01 and len(report) >= 4:
                    decoder.process_packet(report)
                    port_offsets = {4: (2, 3), 5: (18, 19), 6: (34, 35)}
                    for p, (hi, lo) in port_offsets.items():
                        if len(report) > lo and decoder.state.sensors[p].get("connected"):
                            raw_adc = (report[hi] << 8) | report[lo]
                            decoder.state.sensors[p]["raw"] = raw_adc
                            val, disp = calibrate_sensor(decoder.state.sensors[p]["id"], raw_adc)
                            decoder.state.sensors[p]["value"] = val
                            decoder.state.sensors[p]["display"] = disp

                    # Port 7 Onboard Microphone raw ADC (offsets 50..51)
                    if len(report) >= 52 and decoder.state.sensors[7].get("connected"):
                        sound_raw = (report[50] << 8) | report[51]
                        decoder.state.sensors[7]["raw"] = sound_raw
                        if normalize_mic:
                            if sound_baseline is None:
                                sound_baseline = float(sound_raw)
                            else:
                                sound_baseline = 0.98 * sound_baseline + 0.02 * float(sound_raw)
                            val, disp = calibrate_sensor(4, sound_raw, baseline=sound_baseline)
                        else:
                            val, disp = calibrate_sensor(4, sound_raw)
                        decoder.state.sensors[7]["value"] = val
                        decoder.state.sensors[7]["display"] = disp

                elif sub_type in (0x02, 0x03):
                    decoder.process_packet(report)

            # Check if any sensor value changed or if display interval elapsed
            changed = False
            for p, s in decoder.state.sensors.items():
                if s.get("connected"):
                    cur_val = s.get("value")
                    if p not in last_values or last_values[p] != cur_val:
                        changed = True
                        last_values[p] = cur_val

            if decoder.state.keypad_mask != last_keypad:
                changed = True
                last_keypad = decoder.state.keypad_mask

            if changed or (now - last_display_time) >= 1.0:
                last_display_time = now
                if callback:
                    callback(decoder.state)

                if show_dashboard:
                    ts = datetime.now().strftime("%H:%M:%S.%f")[:-3]
                    if emit_json:
                        import json
                        record = {
                            "timestamp": ts,
                            "battery": decoder.state.battery_voltage,
                            "interpreter": decoder.state.interpreter_state,
                            "sensors": {
                                p: {
                                    "type": s["type"],
                                    "value": s.get("value"),
                                    "display": s.get("display"),
                                    "raw": s.get("raw"),
                                }
                                for p, s in decoder.state.sensors.items()
                                if s.get("connected")
                            },
                            "keypad": {
                                "mask": decoder.state.keypad_mask,
                                "buttons": decoder.state.keypad_buttons,
                            },
                        }
                        print(json.dumps(record), flush=True)
                    else:
                        summary = format_sensor_summary(decoder.state)
                        v_str = f"{decoder.state.battery_voltage:.2f}V" if decoder.state.battery_voltage else "--"
                        state_str = decoder.state.interpreter_state
                        flag = " [EVENT]" if changed else "        "
                        print(f"[{ts}]{flag} {summary} | Bat: {v_str} ({state_str})", flush=True)

            time.sleep(poll_interval)

    except KeyboardInterrupt:
        if show_dashboard and not emit_json:
            print("\nStopped monitor.")
    finally:
        # Cleanly disable telemetry stream (0x49 0x42 0x00)
        try:
            transport.send_report(_make_report(0x49, 0x42, b"\x00"))
        except Exception:
            pass

        if should_close:
            try:
                transport.close()  # type: ignore[attr-defined]
            except Exception:
                pass

    return decoder.state
