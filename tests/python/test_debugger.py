"""Unit tests for the Remote In-Flight Debugging Protocol (Frontier 1)."""

from __future__ import annotations

import struct
import time
import unittest

from knexflow_library.debugger import ControllerDebugger, DebuggerError
from knexflow_library.transport import DemuxedTransport


class MockDebugTransport:
    """Mock ReportTransport capturing sent reports and returning programmed responses."""

    def __init__(self, responses: list[bytes] | None = None) -> None:
        self.sent_reports: list[bytes] = []
        self.responses: list[bytes] = list(responses or [])

    def send_report(self, report: bytes) -> None:
        self.sent_reports.append(report)

    def receive_report(self, timeout_ms: int = 50) -> bytes | None:
        if self.responses:
            return self.responses.pop(0)
        return None


class DebuggerTests(unittest.TestCase):
    """Test wire encoding and acknowledgment parsing for remote debugger commands."""

    def test_pause_command_encoding(self) -> None:
        transport = MockDebugTransport(responses=[bytes([0xFF, 0x4F]) + b"\x00" * 62])
        dbg = ControllerDebugger(transport)
        dbg.pause()

        self.assertEqual(len(transport.sent_reports), 1)
        report = transport.sent_reports[0]
        self.assertEqual(report[0], 0x43)  # 'C'
        self.assertEqual(report[1], 0x44)  # 'D'
        self.assertEqual(len(report), 64)

    def test_resume_command_encoding(self) -> None:
        transport = MockDebugTransport(responses=[bytes([0xFF, 0x4F]) + b"\x00" * 62])
        dbg = ControllerDebugger(transport)
        dbg.resume()

        self.assertEqual(len(transport.sent_reports), 1)
        report = transport.sent_reports[0]
        self.assertEqual(report[0], 0x43)  # 'C'
        self.assertEqual(report[1], 0x45)  # 'E'

    def test_single_step_command_encoding(self) -> None:
        transport = MockDebugTransport(responses=[bytes([0xFF, 0x4F]) + b"\x00" * 62])
        dbg = ControllerDebugger(transport)
        dbg.single_step()

        self.assertEqual(len(transport.sent_reports), 1)
        report = transport.sent_reports[0]
        self.assertEqual(report[0], 0x43)  # 'C'
        self.assertEqual(report[1], 0x43)  # 'C'

    def test_set_variable_encoding(self) -> None:
        transport = MockDebugTransport(responses=[bytes([0xFF, 0x4F]) + b"\x00" * 62])
        dbg = ControllerDebugger(transport)
        dbg.set_variable(5, 42.5)

        self.assertEqual(len(transport.sent_reports), 1)
        report = transport.sent_reports[0]
        self.assertEqual(report[0], 0x43)  # 'C'
        self.assertEqual(report[1], 0x47)  # 'G'
        self.assertEqual(report[2], 5)     # var_id
        val = struct.unpack(">f", report[3:7])[0]
        self.assertAlmostEqual(val, 42.5)

    def test_set_breakpoints_encoding(self) -> None:
        transport = MockDebugTransport(responses=[bytes([0xFF, 0x4F]) + b"\x00" * 62])
        dbg = ControllerDebugger(transport)
        dbg.set_breakpoints([0x0100, 0x0250])

        self.assertEqual(len(transport.sent_reports), 1)
        report = transport.sent_reports[0]
        self.assertEqual(report[0], 0x43)  # 'C'
        self.assertEqual(report[1], 0x46)  # 'F'
        self.assertEqual(report[2], 2)     # count
        self.assertEqual(struct.unpack(">H", report[3:5])[0], 0x0100)
        self.assertEqual(struct.unpack(">H", report[5:7])[0], 0x0250)

    def test_run_until_thread_change_encoding(self) -> None:
        transport = MockDebugTransport(responses=[bytes([0xFF, 0x4F]) + b"\x00" * 62])
        dbg = ControllerDebugger(transport)
        dbg.run_until_thread_change([1, 0, 1])

        self.assertEqual(len(transport.sent_reports), 1)
        report = transport.sent_reports[0]
        self.assertEqual(report[0], 0x43)  # 'C'
        self.assertEqual(report[1], 0x48)  # 'H'
        self.assertEqual(report[2], 1)
        self.assertEqual(report[3], 0)
        self.assertEqual(report[4], 1)

    def test_start_command_encoding(self) -> None:
        transport = MockDebugTransport(responses=[bytes([0x01, 0x4F]) + b"\x00" * 62])
        dbg = ControllerDebugger(transport)
        dbg.start(single_step=False)

        self.assertEqual(len(transport.sent_reports), 1)
        report = transport.sent_reports[0]
        self.assertEqual(report[0], 0x43)  # 'C'
        self.assertEqual(report[1], 0x41)  # 'A'
        self.assertEqual(report[2], 0)

    def test_start_single_step_command_encoding(self) -> None:
        transport = MockDebugTransport(responses=[bytes([0x01, 0x4F]) + b"\x00" * 62])
        dbg = ControllerDebugger(transport)
        dbg.start(single_step=True)

        self.assertEqual(len(transport.sent_reports), 1)
        report = transport.sent_reports[0]
        self.assertEqual(report[0], 0x43)  # 'C'
        self.assertEqual(report[1], 0x41)  # 'A'
        self.assertEqual(report[2], 1)

    def test_stop_command_encoding(self) -> None:
        transport = MockDebugTransport(responses=[bytes([0x01, 0x4F]) + b"\x00" * 62])
        dbg = ControllerDebugger(transport)
        dbg.stop()

        self.assertEqual(len(transport.sent_reports), 1)
        report = transport.sent_reports[0]
        self.assertEqual(report[0], 0x43)  # 'C'
        self.assertEqual(report[1], 0x42)  # 'B'

    def test_demuxed_transport_separation(self) -> None:
        # Mock transport providing telemetry then a command response
        telemetry_pkt = bytes([0xFF, 0x02]) + b"\x00" * 62
        cmd_ack_pkt = bytes([0x01, 0x4F, 0x00]) + b"\x00" * 61
        mock = MockDebugTransport(responses=[telemetry_pkt, cmd_ack_pkt])

        demuxed = DemuxedTransport(mock)
        telemetry_received: list[bytes] = []
        demuxed.add_telemetry_callback(lambda p: telemetry_received.append(p))

        demuxed.start()
        try:
            # receive_report should receive ONLY the command ACK, ignoring telemetry
            resp = demuxed.receive_report(timeout_ms=500)
            self.assertIsNotNone(resp)
            self.assertEqual(resp[0], 0x01)
            self.assertEqual(resp[1], 0x4F)
            self.assertEqual(len(telemetry_received), 1)
            self.assertEqual(telemetry_received[0][0], 0xFF)
        finally:
            demuxed.stop()

    def test_timeout_raises_debugger_error(self) -> None:
        transport = MockDebugTransport(responses=[])
        dbg = ControllerDebugger(transport)
        with self.assertRaises(DebuggerError):
            dbg.pause(timeout_ms=20)

    def test_nack_raises_debugger_error(self) -> None:
        transport = MockDebugTransport(responses=[bytes([0xFF, 0x4E, 0x01]) + b"\x00" * 61])
        dbg = ControllerDebugger(transport)
        with self.assertRaises(DebuggerError):
            dbg.pause()


if __name__ == "__main__":
    unittest.main()

