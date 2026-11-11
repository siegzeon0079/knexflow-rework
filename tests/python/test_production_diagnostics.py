"""Unit tests for Factory Production Diagnostics & Sensor EEPROM Protocol ('X*')."""

from __future__ import annotations

import unittest
from typing import Any

from knexflow_library.box import KnexBox
from knexflow_library.production import (
    DistanceCalibrationPoint,
    ProductionDiagnostics,
    ProductionDiagnosticsResult,
    ProductionError,
    format_eeprom_hexdump,
)


class MockReportTransport:
    """Mock ReportTransport capturing sent reports and returning pre-configured replies."""

    def __init__(self, responses: list[bytes] | None = None) -> None:
        self.sent_reports: list[bytes] = []
        self.responses: list[bytes] = list(responses or [])

    def send_report(self, report: bytes) -> None:
        self.sent_reports.append(report)

    def receive_report(self, timeout_ms: int = 50) -> bytes | None:
        if self.responses:
            return self.responses.pop(0)
        return None


class ProductionDiagnosticsTests(unittest.TestCase):
    """Test wire encoding, responses, and calibration parsing for factory production commands."""

    def test_get_serial_string(self) -> None:
        # Controller reply: [0x01, 0x4F ('O'), len=12, 'KNX-2026-TEST', ...]
        serial_payload = b"KNX-2026-TEST"
        resp = bytes([0x01, 0x4F, len(serial_payload)]) + serial_payload + (b"\xFF" * 40)
        transport = MockReportTransport(responses=[resp])
        diag = ProductionDiagnostics(transport)

        serial_str, raw_bytes = diag.get_serial_string()
        self.assertEqual(serial_str, "KNX-2026-TEST")
        self.assertEqual(raw_bytes[: len(serial_payload)], serial_payload)

        # Verify outgoing report
        self.assertEqual(len(transport.sent_reports), 1)
        sent = transport.sent_reports[0]
        self.assertEqual(sent[0], 0x58)  # 'X'
        self.assertEqual(sent[1], 0x43)  # 'C'

    def test_flash_self_test(self) -> None:
        # Trigger ACK, Poll ACK with status != 0
        resp_trigger = bytes([0x01, 0x4F]) + b"\x00" * 62
        resp_poll = bytes([0x01, 0x4F, 0x01]) + b"\x00" * 61
        transport = MockReportTransport(responses=[resp_trigger, resp_poll])
        diag = ProductionDiagnostics(transport)

        passed = diag.run_flash_self_test()
        self.assertTrue(passed)

        self.assertEqual(len(transport.sent_reports), 2)
        # Check Trigger report: 'XD 0'
        self.assertEqual(transport.sent_reports[0][0], 0x58)
        self.assertEqual(transport.sent_reports[0][1], 0x44)
        self.assertEqual(transport.sent_reports[0][2], 0x00)
        # Check Poll report: 'XE'
        self.assertEqual(transport.sent_reports[1][0], 0x58)
        self.assertEqual(transport.sent_reports[1][1], 0x45)

    def test_sound_sensor_self_test(self) -> None:
        resp_trigger = bytes([0x01, 0x4F]) + b"\x00" * 62
        resp_poll = bytes([0x01, 0x4F, 0xFF]) + b"\x00" * 61
        transport = MockReportTransport(responses=[resp_trigger, resp_poll])
        diag = ProductionDiagnostics(transport)

        passed = diag.run_sound_sensor_self_test()
        self.assertTrue(passed)

        self.assertEqual(len(transport.sent_reports), 2)
        # Check Trigger report: 'XD 1'
        self.assertEqual(transport.sent_reports[0][0], 0x58)
        self.assertEqual(transport.sent_reports[0][1], 0x44)
        self.assertEqual(transport.sent_reports[0][2], 0x01)
        # Check Poll report: 'XE'
        self.assertEqual(transport.sent_reports[1][0], 0x58)
        self.assertEqual(transport.sent_reports[1][1], 0x45)

    def test_read_distance_eeprom_byte(self) -> None:
        # Channel 1 (Port 2), Address 0x13 -> returns byte 0xDA
        resp = bytes([0x01, 0x4F, 0xDA]) + b"\x00" * 61
        transport = MockReportTransport(responses=[resp])
        diag = ProductionDiagnostics(transport)

        val = diag.read_distance_eeprom_byte(port_or_channel=2, address=0x13)
        self.assertEqual(val, 0xDA)

        self.assertEqual(len(transport.sent_reports), 1)
        sent = transport.sent_reports[0]
        self.assertEqual(sent[0], 0x58)  # 'X'
        self.assertEqual(sent[1], 0x48)  # 'H'
        self.assertEqual(sent[2], 0x01)  # Channel 1 (Port 2)
        self.assertEqual(sent[3], 0x13)  # Address 0x13

    def test_read_sensor_eeprom_block(self) -> None:
        responses = [bytes([0x01, 0x4F, i]) + b"\x00" * 61 for i in range(4)]
        transport = MockReportTransport(responses=responses)
        diag = ProductionDiagnostics(transport)

        data = diag.read_sensor_eeprom(port_or_channel=2, count=4, inter_byte_delay=0.0)
        self.assertEqual(data, bytes([0, 1, 2, 3]))
        self.assertEqual(len(transport.sent_reports), 4)

    def test_parse_distance_calibration(self) -> None:
        # Build mock EEPROM buffer with header and calibration table starting at 0x13
        eeprom = bytearray(b"\x00" * 128)
        # Point 1: 7 cm at 730 ADC (0x02DA)
        eeprom[0x13] = 0xDA
        eeprom[0x14] = 0x02
        eeprom[0x15] = 0x00
        eeprom[0x16] = 7

        # Point 2: 10 cm at 1230 ADC (0x04CE)
        eeprom[0x17] = 0xCE
        eeprom[0x18] = 0x04
        eeprom[0x19] = 0x00
        eeprom[0x1A] = 10

        points = ProductionDiagnostics.parse_distance_calibration(bytes(eeprom))
        self.assertEqual(len(points), 2)
        self.assertEqual(points[0].distance_cm, 7.0)
        self.assertEqual(points[0].raw_adc, 730)
        self.assertEqual(points[1].distance_cm, 10.0)
        self.assertEqual(points[1].raw_adc, 1230)

        # Verify point to_dict
        d = points[0].to_dict()
        self.assertEqual(d["distance_cm"], 7.0)
        self.assertEqual(d["distance_mm"], 70.0)
        self.assertEqual(d["raw_adc"], 730)

    def test_nack_rejection(self) -> None:
        resp_nack = bytes([0x01, 0x4E]) + b"\x00" * 62  # 'N' NACK
        transport = MockReportTransport(responses=[resp_nack])
        diag = ProductionDiagnostics(transport)

        with self.assertRaises(ProductionError):
            diag.get_serial_string()

    def test_timeout_rejection(self) -> None:
        transport = MockReportTransport(responses=[])
        diag = ProductionDiagnostics(transport)

        with self.assertRaises(ProductionError):
            diag.get_serial_string(timeout_ms=5)

    def test_invalid_channel_or_address(self) -> None:
        diag = ProductionDiagnostics(MockReportTransport())
        with self.assertRaises(ValueError):
            diag.read_distance_eeprom_byte(port_or_channel=99, address=0)
        with self.assertRaises(ValueError):
            diag.read_distance_eeprom_byte(port_or_channel=1, address=999)

    def test_format_terminal_and_hexdump(self) -> None:
        res = ProductionDiagnosticsResult(
            serial_number="TEST-SERIAL-1234",
            flash_self_test_passed=True,
            sound_self_test_passed=True,
            distance_calibrations={
                2: [DistanceCalibrationPoint(distance_cm=7.0, raw_adc=730)]
            },
        )
        report = res.format_terminal()
        self.assertIn("TEST-SERIAL-1234", report)
        self.assertIn("PASSED", report)
        self.assertIn("7.0 cm", report)
        self.assertIn("730 counts", report)

        hexdump = format_eeprom_hexdump(bytes([0x41, 0x42, 0x43, 0x00, 0x01]))
        self.assertIn("41 42 43 00 01", hexdump)
        self.assertIn("|ABC..|", hexdump)

    def test_knex_box_methods(self) -> None:
        box = KnexBox("Diag Box")
        # Test mock diagnostics via KnexBox
        resp_serial = bytes([0x01, 0x4F, 4]) + b"DEMO" + (b"\x00" * 58)
        resp_trig1 = bytes([0x01, 0x4F]) + b"\x00" * 62
        resp_poll1 = bytes([0x01, 0x4F, 0x01]) + b"\x00" * 61
        resp_trig2 = bytes([0x01, 0x4F]) + b"\x00" * 62
        resp_poll2 = bytes([0x01, 0x4F, 0xFF]) + b"\x00" * 61
        # Read 96 bytes for port 2
        eeprom_bytes = [bytes([0x01, 0x4F, 0xFF]) + b"\x00" * 61 for _ in range(96)]

        transport = MockReportTransport(
            responses=[resp_serial, resp_trig1, resp_poll1, resp_trig2, resp_poll2] + eeprom_bytes
        )
        res = box.production_diagnostics(transport=transport, active_ports=(2,), inter_byte_delay=0.0)
        self.assertEqual(res.serial_number, "DEMO")
        self.assertTrue(res.flash_self_test_passed)
        self.assertTrue(res.sound_self_test_passed)
        self.assertIn(2, res.sensor_eeproms)


if __name__ == "__main__":
    unittest.main()

