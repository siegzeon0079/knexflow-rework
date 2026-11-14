"""Unit tests for knexflow_library.session."""

from __future__ import annotations

import unittest
from unittest.mock import patch

from knexflow_library.box import KnexBox
from knexflow_library import session


class _FakeTransport:
    opened_count = 0

    def __init__(self) -> None:
        self.reports: list[bytes] = []
        self.closed = False

    @classmethod
    def open_first(cls) -> _FakeTransport:
        cls.opened_count += 1
        return cls()

    def send_report(self, report: bytes) -> None:
        self.reports.append(bytes(report))

    def receive_report(self, timeout_ms: int = 0) -> bytes | None:
        return b"\x00" * 64

    def close(self) -> None:
        self.closed = True


class _FakeUploadResult:
    def __init__(self, success: bool = True, slot: int = 255) -> None:
        self.success = success
        self.slot = slot


class _FakeUploader:
    last_instance: _FakeUploader | None = None

    def __init__(self, transport: _FakeTransport) -> None:
        self.transport = transport
        self.calls: list[tuple[str, object]] = []
        _FakeUploader.last_instance = self

    def upload_dev(self, compiled: object, *, force_sound_reload: bool = False) -> _FakeUploadResult:
        self.calls.append(("upload_dev", force_sound_reload))
        return _FakeUploadResult(success=True, slot=255)

    def upload_to_slot(self, slot: int, compiled: object) -> _FakeUploadResult:
        self.calls.append(("upload_to_slot", slot))
        return _FakeUploadResult(success=True, slot=slot)


class TestSession(unittest.TestCase):
    def test_upload_dev_and_upload_delegate_and_close_transport(self) -> None:
        box = KnexBox("SessionTest")
        box.motor("A", speed=50)
        box.wait(0.2)

        dev_res = session.upload_dev(
            box,
            "RenamedDev",
            force_sound_reload=True,
            transport_cls=_FakeTransport,
            uploader_cls=_FakeUploader,
        )
        self.assertTrue(dev_res.success)
        self.assertEqual(box.name, "RenamedDev")
        self.assertEqual(_FakeUploader.last_instance.calls, [("upload_dev", True)])
        self.assertTrue(_FakeUploader.last_instance.transport.closed)

        slot_res = session.upload(
            box,
            slot=3,
            transport_cls=_FakeTransport,
            uploader_cls=_FakeUploader,
        )
        self.assertEqual(slot_res.slot, 3)
        self.assertEqual(_FakeUploader.last_instance.calls, [("upload_to_slot", 3)])
        self.assertTrue(_FakeUploader.last_instance.transport.closed)

    def test_run_starts_debugger_when_upload_dev_succeeds(self) -> None:
        box = KnexBox("RunTest")
        box.motor("A", speed=40)

        with patch("knexflow_library.debugger.ControllerDebugger") as mock_dbg_cls:
            res = session.run(
                box,
                single_step=True,
                transport_cls=_FakeTransport,
                uploader_cls=_FakeUploader,
            )
            self.assertTrue(res.success)
            mock_dbg_cls.return_value.start.assert_called_once_with(single_step=True)
            self.assertTrue(_FakeUploader.last_instance.transport.closed)

    def test_run_tethered_streams_handshake_blocks_telemetry_and_stop(self) -> None:
        box = KnexBox("TetheredTest")
        box.motor("A", speed=60)
        box.led(1, "green")
        box.wait(0.02)
        box.stop_all()

        transport = _FakeTransport()
        telemetry_events: list[dict[str, object]] = []
        returned = session.run_tethered(
            box,
            transport=transport,
            poll_interval=0.005,
            max_duration=0.2,
            on_telemetry=telemetry_events.append,
        )
        self.assertIs(returned, box)
        # 4 handshake + motor + led + final stop_all >= 7 reports
        self.assertGreaterEqual(len(transport.reports), 7)
        self.assertGreaterEqual(len(telemetry_events), 1)
        self.assertFalse(transport.closed)


if __name__ == "__main__":
    unittest.main()
