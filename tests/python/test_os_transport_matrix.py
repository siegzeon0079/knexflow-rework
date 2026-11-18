"""Cross-OS HID transport matrix & actionable permission diagnostic tests (Step 28.5a)."""

from __future__ import annotations

import importlib
import os
import sys
import time
import types
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python"))

from knexflow_library.transport import (  # noqa: E402
    PRODUCT_ID,
    REPORT_SIZE,
    VENDOR_ID,
    HidApiTransport,
    PyWinUsbTransport,
    format_hid_open_error,
)


class _FakeWinOutReport:
    def __init__(self, sink: list[list[int]]) -> None:
        self._sink = sink
        self._pending: list[int] = []

    def set_raw_data(self, data: list[int]) -> None:
        self._pending = list(data)

    def send(self) -> None:
        self._sink.append(self._pending)


class _FakeWinDevice:
    def __init__(self) -> None:
        self.opened = False
        self.closed = False
        self.sent_raw: list[list[int]] = []
        self._handler = None

    def open(self) -> None:
        self.opened = True

    def close(self) -> None:
        self.closed = True

    def find_output_reports(self) -> list[_FakeWinOutReport]:
        return [_FakeWinOutReport(self.sent_raw)]

    def set_raw_data_handler(self, handler) -> None:
        self._handler = handler


class _FakeHidApiDevice:
    def __init__(self) -> None:
        self.opened_path = None
        self.closed = False
        self.writes: list[bytes] = []
        self.reads: list[bytes] = []

    def open_path(self, path) -> None:
        self.opened_path = path

    def write(self, data: bytes) -> int:
        self.writes.append(bytes(data))
        return len(data)

    def read(self, size: int, timeout_ms: int) -> bytes:
        if self.reads:
            return self.reads.pop(0)
        return b""

    def close(self) -> None:
        self.closed = True


class CrossOsTransportMatrixTests(unittest.TestCase):
    def test_windows_pywinusb_handshake_and_report_framing(self) -> None:
        fake_dev = _FakeWinDevice()
        transport = PyWinUsbTransport(fake_dev)
        self.assertTrue(fake_dev.opened)

        with mock.patch("knexflow_library.transport.time.sleep", return_value=None):
            transport.initialize()

        self.assertEqual(len(fake_dev.sent_raw), 4)
        for raw in fake_dev.sent_raw:
            self.assertEqual(len(raw), REPORT_SIZE + 1)
            self.assertEqual(raw[0], 0x00)
        self.assertEqual(fake_dev.sent_raw[0][1:3], [0x49, 0x41])
        self.assertEqual(fake_dev.sent_raw[1][1:3], [0x41, 0x41])
        self.assertEqual(fake_dev.sent_raw[2][1:3], [0x41, 0x43])
        self.assertEqual(fake_dev.sent_raw[3][1:4], [0x49, 0x42, 0x01])

        # Verify 65-byte report-ID-prefixed input is stripped to 64 bytes
        fake_dev._handler(bytes([0x00, 0xFF, 0x02]) + bytes(REPORT_SIZE - 2))
        received = transport.receive_report(100)
        self.assertIsNotNone(received)
        self.assertEqual(len(received), REPORT_SIZE)
        self.assertEqual(received[:2], b"\xFF\x02")
        transport.close()
        self.assertTrue(fake_dev.closed)

    def test_linux_and_macos_hidapi_open_and_write_framing(self) -> None:
        fake_dev = _FakeHidApiDevice()
        fake_hid_mod = types.SimpleNamespace(
            enumerate=lambda vid, pid: [{"vendor_id": VENDOR_ID, "product_id": PRODUCT_ID, "path": b"/dev/hidraw0"}],
            device=lambda: fake_dev,
        )

        with (
            mock.patch.dict(os.environ, {"KNEXFLOW_DISABLE_PHYSICAL_HID": "0"}, clear=False),
            mock.patch.object(time, "sleep", return_value=None),
            mock.patch.object(importlib, "import_module", return_value=fake_hid_mod),
        ):
            transport = HidApiTransport.open_first()

        self.assertEqual(fake_dev.opened_path, b"/dev/hidraw0")
        self.assertEqual(len(fake_dev.writes), 4)
        self.assertEqual(len(fake_dev.writes[0]), REPORT_SIZE + 1)
        self.assertEqual(fake_dev.writes[0][:3], b"\x00IA")
        transport.close()
        self.assertTrue(fake_dev.closed)

    def test_linux_open_path_permission_error_includes_udev_hint(self) -> None:
        class _DeniedHidDevice(_FakeHidApiDevice):
            def open_path(self, path) -> None:
                raise OSError("open failed")

        fake_hid_mod = types.SimpleNamespace(
            enumerate=lambda vid, pid: [{"vendor_id": VENDOR_ID, "product_id": PRODUCT_ID, "path": b"/dev/hidraw0"}],
            device=lambda: _DeniedHidDevice(),
        )

        with (
            mock.patch.dict(os.environ, {"KNEXFLOW_DISABLE_PHYSICAL_HID": "0"}, clear=False),
            mock.patch.object(sys, "platform", "linux"),
            mock.patch.object(PyWinUsbTransport, "open_first", side_effect=RuntimeError("no pywinusb")),
            mock.patch.object(importlib, "import_module", return_value=fake_hid_mod),
        ):
            with self.assertRaises(RuntimeError) as ctx:
                HidApiTransport.open_first()

        msg = str(ctx.exception)
        self.assertIn("HID communication requires the 'hidapi' or 'pywinusb' package", msg)
        self.assertIn("knexflow setup-linux-permissions", msg)
        self.assertIn("99-knexflow.rules", msg)

    def test_macos_and_windows_error_diagnostics(self) -> None:
        mac_msg = format_hid_open_error(platform_name="darwin", hid_device_seen=True, detail="open failed")
        self.assertIn("HID communication requires the 'hidapi' or 'pywinusb' package", mac_msg)
        self.assertIn("Input Monitoring", mac_msg)
        self.assertIn("docs/OS_USB_PERMISSIONS.md", mac_msg)

        win_msg = format_hid_open_error(platform_name="win32", hid_device_seen=False, detail="No device")
        self.assertIn("pywinusb", win_msg)
        self.assertIn("driverless", win_msg)

        ready_msg = format_hid_open_error(
            platform_name="win32", hid_device_seen=False, detail="No K'NEX control box was found.", missing_package=False
        )
        self.assertNotIn("pip install", ready_msg)
        self.assertIn("No K'NEX Control Box connected", ready_msg)


if __name__ == "__main__":
    unittest.main()
