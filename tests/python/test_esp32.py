"""Automated tests for ESP32-S3 Serial & TCP Bridge Transport (Milestone 49)."""

from __future__ import annotations

import queue
import sys
import types
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "python"))

from knexflow_library.esp32 import (  # noqa: E402
    ESP32_BOOT_HOLDOFF_SEC,
    Esp32SerialTransport,
    decode_rx_line,
    discover_esp32_ports,
    encode_tx_line,
)
from knexflow_library.transport import REPORT_SIZE, _make_report  # noqa: E402


class _FakeSerial:
    def __init__(self, **kwargs: object) -> None:
        self.kwargs = kwargs
        self.dtr = True
        self.rts = True
        self.closed = False
        self.writes: list[bytes] = []
        self._rx_lines: queue.Queue[bytes] = queue.Queue()

    def write(self, data: bytes) -> int:
        self.writes.append(bytes(data))
        text = data.decode("ascii", errors="replace").strip()
        if text == "PING":
            self._rx_lines.put(b"PONG\n")
        elif text == "STATUS":
            self._rx_lines.put(
                b'STATUS {"board":"ESP32-S3-N16R8","hid_ready":true,"vid":10810,"pid":1000}\n'
            )
        elif text.startswith("TX "):
            self._rx_lines.put(b"OK\n")
        return len(data)

    def flush(self) -> None:
        pass

    def readline(self) -> bytes:
        if self.closed:
            return b""
        try:
            return self._rx_lines.get(timeout=0.02)
        except queue.Empty:
            return b""

    def close(self) -> None:
        self.closed = True


class Esp32BridgeTests(unittest.TestCase):
    def test_hex_line_framing_roundtrip(self) -> None:
        report = _make_report(0x49, 0x41)
        tx = encode_tx_line(report)
        self.assertTrue(tx.startswith(b"TX 4941"))
        self.assertTrue(tx.endswith(b"\n"))

        rx_line = f"RX {report.hex()}\n"
        decoded = decode_rx_line(rx_line)
        self.assertEqual(decoded, report)
        self.assertIsNone(decode_rx_line("RX invalid"))

    def test_serial_transport_disables_dtr_rts_and_bridges_reports(self) -> None:
        self.assertGreaterEqual(ESP32_BOOT_HOLDOFF_SEC, 2.5)
        created: list[_FakeSerial] = []

        def factory(**kwargs: object) -> _FakeSerial:
            ser = _FakeSerial(**kwargs)
            created.append(ser)
            return ser

        transport = Esp32SerialTransport("COM3", boot_holdoff_sec=0.0, serial_factory=factory)
        try:
            ser = created[0]
            self.assertFalse(ser.dtr)
            self.assertFalse(ser.rts)
            self.assertEqual(ser.kwargs.get("dsrdtr"), False)
            self.assertEqual(ser.kwargs.get("rtscts"), False)

            self.assertTrue(transport.ping())
            status = transport.get_status()
            self.assertEqual(status["board"], "ESP32-S3-N16R8")
            self.assertTrue(status["hid_ready"])

            out_pkt = _make_report(0x49, 0x42, b"\x01")
            transport.send_report(out_pkt)
            self.assertTrue(any(w.startswith(b"TX 494201") for w in ser.writes))

            in_pkt = _make_report(0xFF, 0x02, b"\x11\x22")
            ser._rx_lines.put(f"RX {in_pkt.hex()}\n".encode("ascii"))
            received = transport.receive_report(timeout_ms=500)
            self.assertEqual(received, in_pkt)
        finally:
            transport.close()
            self.assertTrue(created[0].closed)

    def test_discover_esp32_ports_filters_ch343_and_espressif(self) -> None:
        fake_ports = [
            types.SimpleNamespace(device="COM3", description="USB-Enhanced-SERIAL CH343 (COM3)", hwid="USB\\VID_1A86&PID_55D3", vid=0x1A86, pid=0x55D3),
            types.SimpleNamespace(device="COM1", description="Standard Serial Port", hwid="ACPI\\PNP0501", vid=None, pid=None),
        ]
        with mock.patch("serial.tools.list_ports.comports", return_value=fake_ports):
            found = discover_esp32_ports()
        self.assertEqual(len(found), 1)
        self.assertEqual(found[0].device, "COM3")
        self.assertEqual(found[0].vid, 0x1A86)


if __name__ == "__main__":
    unittest.main()
