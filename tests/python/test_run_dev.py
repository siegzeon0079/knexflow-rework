"""Tests for remote execution on Development Slot 255 (audio / remote start)."""

import json
import unittest
from unittest.mock import MagicMock, patch

from knexflow_library.box import KnexBox
from knexflow_library.packages import CompiledProgram
from knexflow_library.transport import UploadResult
from knexflow_library.studio import StudioRequestHandler


class TestRunDev(unittest.TestCase):
    def test_box_run_and_play_on_hardware(self):
        box = KnexBox("Remote Audio Test")
        box.play_note("C4", beat="half")

        with patch("knexflow_library.box.HidApiTransport.open_first") as mock_open:
            mock_transport = MagicMock()
            mock_open.return_value = mock_transport

            with patch("knexflow_library.box.ProgramUploader") as mock_uploader_cls, \
                 patch("knexflow_library.debugger.ControllerDebugger") as mock_debugger_cls:

                mock_uploader = MagicMock()
                mock_uploader.upload_dev.return_value = UploadResult(
                    slot=255,
                    program_name="Remote Audio Test",
                    verified=True,
                )
                mock_uploader_cls.return_value = mock_uploader

                mock_debugger = MagicMock()
                mock_debugger_cls.return_value = mock_debugger

                # Test box.run()
                res = box.run()
                self.assertTrue(res.success)
                self.assertEqual(res.slot, 255)
                mock_uploader.upload_dev.assert_called_once()
                mock_debugger.start.assert_called_once_with(single_step=False)

                # Test box.play_on_hardware()
                mock_uploader.reset_mock()
                mock_debugger.reset_mock()
                res2 = box.play_on_hardware()
                self.assertTrue(res2.success)
                mock_uploader.upload_dev.assert_called_once()
                mock_debugger.start.assert_called_once_with(single_step=False)

    def test_studio_post_run_dev(self):
        handler = object.__new__(StudioRequestHandler)
        sent_responses = []

        def fake_send_json(status, payload):
            sent_responses.append((status, payload))

        handler._send_json = fake_send_json

        box = KnexBox("Studio Dev Test")
        box.play_note("G4", beat="quarter")
        prog = box.compile()

        with patch("knexflow_library.studio.HidApiTransport.open_first") as mock_open:
            mock_transport = MagicMock()
            mock_open.return_value = mock_transport

            with patch("knexflow_library.studio.ProgramUploader") as mock_uploader_cls, \
                 patch("knexflow_library.debugger.ControllerDebugger") as mock_debugger_cls:

                mock_uploader = MagicMock()
                mock_uploader.upload_dev.return_value = UploadResult(
                    slot=255,
                    program_name="Studio Dev Test",
                    verified=True,
                )
                mock_uploader_cls.return_value = mock_uploader
                mock_debugger = MagicMock()
                mock_debugger_cls.return_value = mock_debugger

                payload = {"package": prog.to_manifest()}
                handler._post_run_dev(payload)

                self.assertEqual(len(sent_responses), 1)
                status, data = sent_responses[0]
                self.assertEqual(status, 200)
                self.assertTrue(data["success"])
                self.assertEqual(data["slot"], 255)
                mock_uploader.upload_dev.assert_called_once()
                mock_debugger.start.assert_called_once_with(single_step=False)


if __name__ == "__main__":
    unittest.main()
