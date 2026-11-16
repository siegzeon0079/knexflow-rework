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
    ESP32_DEFAULT_TCP_PORT,
    Esp32SerialTransport,
    Esp32TcpTransport,
    build_littlefs_partition,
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


class _FakeSocketFile:
    def __init__(self, sock: _FakeSocket) -> None:
        self._sock = sock
        self.closed = False

    def readline(self) -> str:
        if self.closed or self._sock.closed:
            return ""
        try:
            return self._sock._rx_lines.get(timeout=0.02)
        except queue.Empty as exc:
            raise TimeoutError("timed out") from exc

    def close(self) -> None:
        self.closed = True


class _FakeSocket:
    def __init__(self) -> None:
        self.timeouts: list[float] = []
        self.connected_to: tuple[str, int] | None = None
        self.closed = False
        self.writes: list[bytes] = []
        self._rx_lines: queue.Queue[str] = queue.Queue()

    def settimeout(self, timeout: float) -> None:
        self.timeouts.append(timeout)

    def connect(self, address: tuple[str, int]) -> None:
        self.connected_to = address

    def makefile(self, mode: str, encoding: str = "utf-8", errors: str = "replace") -> _FakeSocketFile:
        return _FakeSocketFile(self)

    def sendall(self, data: bytes) -> None:
        self.writes.append(bytes(data))
        text = data.decode("ascii", errors="replace").strip()
        if text == "PING":
            self._rx_lines.put("PONG\n")
        elif text == "STATUS":
            self._rx_lines.put(
                'STATUS {"board":"ESP32-S3-N16R8","hid_ready":true,"sta_ip":"192.168.1.50"}\n'
            )
        elif text.startswith("TX "):
            self._rx_lines.put("OK\n")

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

    def test_tcp_transport_connects_and_bridges_reports(self) -> None:
        created: list[_FakeSocket] = []

        def socket_factory() -> _FakeSocket:
            sock = _FakeSocket()
            created.append(sock)
            return sock

        transport = Esp32TcpTransport("192.168.1.50", socket_factory=socket_factory)
        try:
            sock = created[0]
            self.assertEqual(sock.connected_to, ("192.168.1.50", ESP32_DEFAULT_TCP_PORT))
            self.assertEqual(sock.timeouts, [3.0, 0.1])

            self.assertTrue(transport.ping())
            status = transport.get_status()
            self.assertEqual(status["board"], "ESP32-S3-N16R8")
            self.assertEqual(status["sta_ip"], "192.168.1.50")
            self.assertTrue(status["hid_ready"])

            out_pkt = _make_report(0x49, 0x43, b"\x05")
            transport.send_report(out_pkt)
            self.assertTrue(any(w.startswith(b"TX 494305") for w in sock.writes))

            in_pkt = _make_report(0xFF, 0x04, b"\xaa\xbb")
            sock._rx_lines.put(f"RX {in_pkt.hex()}\n")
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

    def test_build_littlefs_partition_invokes_packager_mklittlefs_and_esptool(self) -> None:
        import tempfile

        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            (tmp_path / "tools").mkdir()
            (tmp_path / "tools" / "build_esp32_web_fs.py").write_text("print('ok')", encoding="utf-8")
            (tmp_path / "firmware" / "esp32_knex_bridge" / "data").mkdir(parents=True)

            calls: list[list[str]] = []

            def fake_runner(cmd: list[str], check: bool = True) -> None:
                self.assertTrue(check)
                calls.append([str(c) for c in cmd])

            res = build_littlefs_partition(
                repo_root=tmp_path,
                mklittlefs_path="C:/tools/mklittlefs.exe",
                esptool_path="C:/tools/esptool.exe",
                flash=True,
                port="COM9",
                runner=fake_runner,
            )
            self.assertTrue(res["flashed"])
            self.assertEqual(res["port"], "COM9")
            self.assertEqual(len(calls), 3)
            self.assertIn("build_esp32_web_fs.py", calls[0][1])
            self.assertEqual(calls[1][0], "C:/tools/mklittlefs.exe")
            self.assertEqual(calls[2][0], "C:/tools/esptool.exe")
            self.assertIn("COM9", calls[2])

            with self.assertRaises(ValueError):
                build_littlefs_partition(
                    repo_root=tmp_path,
                    mklittlefs_path="C:/tools/mklittlefs.exe",
                    flash=True,
                    port=None,
                    runner=fake_runner,
                )


if __name__ == "__main__":
    unittest.main()
