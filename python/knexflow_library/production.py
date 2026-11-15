"""Factory Production Diagnostics and Smart Sensor EEPROM Protocol ('X*').

Implements reverse-engineered production commands from K'NEX_Control.dll:
  - 'XC' (0x58 0x43): Production_GetSerialString (queries electronic serial number)
  - 'XD 0x00' -> 'XE' (0x58 0x44 0x00 -> 0x58 0x45): Production_FlashSelfTest
  - 'XD 0x01' -> 'XE' (0x58 0x44 0x01 -> 0x58 0x45): Production_SoundSensorSelfTest (mic test)
  - 'XH' (0x58 0x48 [channel, addr]): Production_ReadDistanceEEPROM (reads raw factory calibration)
"""

from __future__ import annotations

import os
import time
from dataclasses import dataclass, field
from typing import Any

from .transport import ReportTransport, _make_report


class ProductionError(Exception):
    """Raised when a production command fails, times out, or receives NACK."""


@dataclass
class DistanceCalibrationPoint:
    """A factory-calibrated distance measurement point from sensor EEPROM."""
    distance_cm: float
    raw_adc: int
    offset: int = 0

    def to_dict(self) -> dict[str, Any]:
        return {
            "distance_cm": self.distance_cm,
            "distance_mm": round(self.distance_cm * 10.0, 1),
            "raw_adc": self.raw_adc,
            "offset": self.offset,
        }


@dataclass
class ProductionDiagnosticsResult:
    """Findings from a factory production diagnostics query."""
    serial_number: str = ""
    serial_raw: bytes = b""
    flash_self_test_passed: bool = False
    sound_self_test_passed: bool = False
    sensor_eeproms: dict[int, bytes] = field(default_factory=dict)
    distance_calibrations: dict[int, list[DistanceCalibrationPoint]] = field(default_factory=dict)
    warning: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "serial_number": self.serial_number,
            "serial_raw_hex": self.serial_raw.hex(" "),
            "flash_self_test_passed": self.flash_self_test_passed,
            "sound_self_test_passed": self.sound_self_test_passed,
            "sensor_eeproms": {
                f"port_{port}": data.hex(" ") for port, data in self.sensor_eeproms.items()
            },
            "distance_calibrations": {
                f"port_{port}": [pt.to_dict() for pt in points]
                for port, points in self.distance_calibrations.items()
            },
            "warning": self.warning,
        }

    def format_terminal(self) -> str:
        """Render a clean Unicode terminal report of factory diagnostics."""
        lines = [
            "┌────────────────────────────────────────────────────────────────────────┐",
            "│  K'NEX FACTORY PRODUCTION DIAGNOSTICS ('X*')                           │",
            "├────────────────────────────────────────────────────────────────────────┤",
            f"│  Electronic Serial:   {self.serial_number or '(Unprogrammed / Blank)':<49} │",
            f"│  Flash Integrity:     {'PASSED (0x00 Memory Check OK)' if self.flash_self_test_passed else 'FAILED / UNRESPONSIVE':<49} │",
            f"│  Microphone Analog:   {'PASSED (0xFF Analog ADC OK)' if self.sound_self_test_passed else 'FAILED / UNRESPONSIVE':<49} │",
        ]
        if self.warning:
            lines.append(f"│  Warning:             {self.warning:<49} │")

        for port, points in sorted(self.distance_calibrations.items()):
            lines.append("├────────────────────────────────────────────────────────────────────────┤")
            lines.append(f"│  Smart Ultrasonic Sensor EEPROM Calibration (Port {port}):                │")
            lines.append("│    Distance      Raw ADC Echo Counts                                   │")
            for pt in points:
                dist_str = f"{pt.distance_cm:5.1f} cm"
                adc_str = f"{pt.raw_adc:5d} counts"
                lines.append(f"│    {dist_str:<10}  {adc_str:<50} │")

        for port, eeprom in sorted(self.sensor_eeproms.items()):
            if port not in self.distance_calibrations:
                lines.append("├────────────────────────────────────────────────────────────────────────┤")
                lines.append(f"│  Port {port} Sensor EEPROM: {len(eeprom)} bytes dumped (no distance table found)    │")

        lines.append("└────────────────────────────────────────────────────────────────────────┘")
        return "\n".join(lines)


def format_eeprom_hexdump(data: bytes, width: int = 16) -> str:
    """Format EEPROM raw bytes into standard hex + ASCII dump representation."""
    lines: list[str] = []
    for offset in range(0, len(data), width):
        chunk = data[offset : offset + width]
        hex_bytes = " ".join(f"{b:02X}" for b in chunk)
        ascii_chars = "".join(chr(b) if 32 <= b <= 126 else "." for b in chunk)
        lines.append(f"{offset:04X}:  {hex_bytes:<{width * 3}} |{ascii_chars}|")
    return "\n".join(lines)


class ProductionDiagnostics:
    """Client for executing reverse-engineered factory production commands over USB HID."""

    def __init__(self, transport: ReportTransport) -> None:
        self._transport = transport

    def _send_acknowledged(self, report: bytes, op_name: str, timeout_ms: int = 500) -> bytes:
        """Send a command report and wait for acknowledgment with second byte 'O' (0x4F)."""
        self._transport.send_report(report)
        deadline = time.monotonic() + (timeout_ms / 1000.0)
        while True:
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise ProductionError(f"{op_name} timed out waiting for controller acknowledgment.")
            resp = self._transport.receive_report(timeout_ms=max(1, int(remaining * 1000)))
            if resp is None:
                continue

            # Skip incoming passive telemetry stream packets
            if len(resp) >= 2 and resp[0] == 0xFF and resp[1] in (0, 1, 2, 3):
                continue

            # Non-success response
            if len(resp) >= 2 and (resp[1] == 0x4E or resp[:2] == b"\xffN"):
                raise ProductionError(f"{op_name} rejected with NACK: {resp[:6].hex(' ')}")
            # Acknowledged
            if len(resp) >= 2 and (resp[1] == 0x4F or resp[:2] == b"\xffO"):
                return resp

    def get_serial_string(self, timeout_ms: int = 500) -> tuple[str, bytes]:
        """Query electronic manufacturing serial string (Opcode 'XC', 0x58 0x43).

        Returns:
            (serial_string, raw_bytes)
        """
        report = _make_report(0x58, 0x43)
        resp = self._send_acknowledged(report, "Production_GetSerialString ('XC')", timeout_ms)
        if len(resp) < 3:
            return "", b""

        str_len = resp[2]
        if str_len == 0:
            return "", b""

        # Clamp length to prevent buffer overread (max 60 bytes per ConnectionComms.cs)
        str_len = min(str_len, 60, len(resp) - 3)
        raw_serial = bytes(resp[3 : 3 + str_len])
        # Clean null padding or trailing 0xFF unprogrammed flash bytes
        clean_bytes = bytes(b for b in raw_serial if 32 <= b <= 126)
        serial_str = clean_bytes.decode("ascii", errors="replace").strip()
        return serial_str, raw_serial

    def run_flash_self_test(self, timeout_ms: int = 600) -> bool:
        """Run on-chip flash memory hardware integrity self-test (Opcode 'XD 0x00' -> 'XE').

        Returns:
            True if flash test passed, False otherwise.
        """
        report_trigger = _make_report(0x58, 0x44, bytes([0]))
        self._send_acknowledged(report_trigger, "FlashSelfTest Trigger ('XD 0')", timeout_ms)
        if os.environ.get("KNEXFLOW_DISABLE_PHYSICAL_HID") != "1":
            time.sleep(0.05)

        report_poll = _make_report(0x58, 0x45)
        resp = self._send_acknowledged(report_poll, "FlashSelfTest Poll ('XE')", timeout_ms)
        return bool(len(resp) >= 3 and resp[2] != 0)

    def run_sound_sensor_self_test(self, timeout_ms: int = 600) -> bool:
        """Run onboard microphone analog circuit self-test (Opcode 'XD 0x01' -> 'XE').

        Returns:
            True if microphone analog self-test passed, False otherwise.
        """
        report_trigger = _make_report(0x58, 0x44, bytes([1]))
        self._send_acknowledged(report_trigger, "SoundSensorSelfTest Trigger ('XD 1')", timeout_ms)
        if os.environ.get("KNEXFLOW_DISABLE_PHYSICAL_HID") != "1":
            time.sleep(0.05)

        report_poll = _make_report(0x58, 0x45)
        resp = self._send_acknowledged(report_poll, "SoundSensorSelfTest Poll ('XE')", timeout_ms)
        return bool(len(resp) >= 3 and resp[2] != 0)

    def read_distance_eeprom_byte(self, port_or_channel: int, address: int, timeout_ms: int = 300) -> int:
        """Read a single byte from a smart sensor's onboard EEPROM (Opcode 'XH', 0x58 0x48).

        Args:
            port_or_channel: Sensor port (1..6) or 0-indexed channel (0..5).
            address: EEPROM memory address (0..255).

        Returns:
            Byte value (0..255) read from sensor EEPROM.
        """
        channel = port_or_channel - 1 if 1 <= port_or_channel <= 6 else port_or_channel
        if not (0 <= channel <= 5):
            raise ValueError(f"Sensor channel {channel} out of range (expected 0..5 or Port 1..6).")
        if not (0 <= address <= 255):
            raise ValueError(f"EEPROM address {address} out of range (expected 0..255).")

        report = _make_report(0x58, 0x48, bytes([channel, address]))
        resp = self._send_acknowledged(report, f"ReadDistanceEEPROM ('XH', ch={channel}, addr={address})", timeout_ms)
        if len(resp) < 3:
            raise ProductionError(f"Truncated EEPROM response for address {address}: {resp.hex(' ')}")
        return resp[2]

    def read_sensor_eeprom(self, port_or_channel: int, count: int = 128, inter_byte_delay: float = 0.015) -> bytes:
        """Read a block of bytes from a smart sensor's onboard EEPROM via repeated 'XH' reads.

        Args:
            port_or_channel: Sensor port (1..6) or 0-indexed channel (0..5).
            count: Number of bytes to read (default: 128 bytes).
            inter_byte_delay: Dwell time in seconds between read requests (default: 15ms).

        Returns:
            Bytes read from the sensor's EEPROM.
        """
        buf = bytearray()
        for addr in range(min(256, count)):
            val = self.read_distance_eeprom_byte(port_or_channel, addr)
            buf.append(val)
            if inter_byte_delay > 0:
                time.sleep(inter_byte_delay)
        return bytes(buf)

    @staticmethod
    def parse_distance_calibration(eeprom_data: bytes) -> list[DistanceCalibrationPoint]:
        """Parse raw factory distance calibration curve points from ultrasonic sensor EEPROM.

        The factory calibration table begins at offset 0x13 with 4-byte records:
          - Bytes 0..1: Raw ADC echo duration count (uint16 little-endian)
          - Byte 2: Distance fine adjustment / interpolation scale
          - Byte 3: Calibrated distance in whole centimeters (uint8)

        Returns:
            List of DistanceCalibrationPoint instances sorted by distance.
        """
        points: list[DistanceCalibrationPoint] = []
        if len(eeprom_data) < 0x20:
            return points

        for offset in range(0x13, min(len(eeprom_data) - 3, 0x54), 4):
            raw_adc = eeprom_data[offset] | (eeprom_data[offset + 1] << 8)
            dist_cm = float(eeprom_data[offset + 3])
            # Filter out unprogrammed trailing 0xFFFF entries
            if raw_adc < 0xFFFF and dist_cm < 0xFF and dist_cm > 0:
                points.append(
                    DistanceCalibrationPoint(
                        distance_cm=dist_cm,
                        raw_adc=raw_adc,
                        offset=offset,
                    )
                )

        points.sort(key=lambda p: p.distance_cm)
        return points

    def run_full_diagnostics(
        self,
        active_ports: tuple[int, ...] = (2,),
        *,
        inter_byte_delay: float = 0.015,
    ) -> ProductionDiagnosticsResult:
        """Run all non-destructive factory production tests and sensor calibration reads."""
        result = ProductionDiagnosticsResult()

        try:
            result.serial_number, result.serial_raw = self.get_serial_string()
        except Exception as err:
            result.warning = f"Serial query failed: {err}"

        try:
            result.flash_self_test_passed = self.run_flash_self_test()
        except Exception:
            result.flash_self_test_passed = False

        try:
            result.sound_self_test_passed = self.run_sound_sensor_self_test()
        except Exception:
            result.sound_self_test_passed = False

        for port in active_ports:
            try:
                eeprom = self.read_sensor_eeprom(port, count=96, inter_byte_delay=inter_byte_delay)
                result.sensor_eeproms[port] = eeprom
                cal = self.parse_distance_calibration(eeprom)
                if cal:
                    result.distance_calibrations[port] = cal
            except Exception:
                pass

        return result
