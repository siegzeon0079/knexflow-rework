"""Unit tests for USB HID Tethered Hardware RPC mode (Milestone 53)."""

from __future__ import annotations

import unittest
from knexflow_library.box import KnexBox
from knexflow_library.transport import MockReportTransport


class TetheredRpcTests(unittest.TestCase):
    def test_run_tethered_executes_handshake_and_stream(self):
        box = KnexBox("TetheredTest")
        box.motor("A", speed=50, direction="forward")
        box.wait(0.05)
        box.stop("A")

        transport = MockReportTransport()
        box.run_tethered(transport=transport, poll_interval=0.01)

        # Verify handshake sent: 'IA', 'AA', 'AC', 'IB 1'
        self.assertGreater(len(transport.sent_reports), 5)
        self.assertEqual(transport.sent_reports[0][:2], b"IA")
        self.assertEqual(transport.sent_reports[1][:2], b"AA")
        self.assertEqual(transport.sent_reports[2][:2], b"AC")
        self.assertEqual(transport.sent_reports[3][:3], b"IB\x01")

        # Verify motor command report sent: 0x49 0x49 (II)
        motor_reports = [r for r in transport.sent_reports if r[:2] == b"II"]
        self.assertGreaterEqual(len(motor_reports), 2)

        # Final safety command sent: stop all motors (0x49 0x49 with 0 speeds)
        final_report = transport.sent_reports[-1]
        self.assertEqual(final_report[:2], b"II")

    def test_run_tethered_with_triled_and_pairs(self):
        box = KnexBox("PairTethered")
        box.set_output(0, "green")
        box.motor_pair("A", "B", speed1=40, speed2=40, direction1="forward", direction2="forward")
        box.wait(0.02)
        box.stop_all()

        transport = MockReportTransport()
        telemetry_samples = []
        # Simulate incoming telemetry packet
        transport.incoming_reports.append(b"\xff\x00" + b"\x00" * 62)

        box.run_tethered(
            transport=transport,
            poll_interval=0.01,
            on_telemetry=lambda d: telemetry_samples.append(d),
        )

        # TriLED report sent: 0x49 0x4A ('IJ')
        triled_reports = [r for r in transport.sent_reports if r[:2] == b"IJ"]
        self.assertEqual(len(triled_reports), 1)

        # Verify telemetry was captured
        self.assertGreaterEqual(len(telemetry_samples), 1)


if __name__ == "__main__":
    unittest.main()
