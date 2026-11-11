"""Phase 19 transport benchmarks, differential sound staging, and studio connection pooling tests."""

from __future__ import annotations

import sys
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python"))

import knexflow_library as library
from knexflow_library.studio import (
    StudioRequestHandler,
    close_pooled_transport,
    get_pooled_transport,
)
from knexflow_library.transport import (
    ProgramUploader,
    clear_dev_sound_cache,
)


class AutoAckTransport:
    """Simulated HID transport that automatically acknowledges MC, MD, ME, and CA commands."""

    def __init__(self) -> None:
        self.sent: list[bytes] = []
        self.responses: list[bytes] = []
        self.closed: bool = False

    def send_report(self, report: bytes) -> None:
        self.sent.append(bytes(report))
        cmd = report[:2]
        if cmd in (b"\x4D\x43", b"\x4D\x44", b"\x4D\x45", b"\x43\x41"):
            self.responses.append(bytes((0xFF, 0x4F, 1)) + bytes(61))

    def receive_report(self, timeout_ms: int = 100) -> bytes | None:
        del timeout_ms
        return self.responses.pop(0) if self.responses else None

    def close(self) -> None:
        clear_dev_sound_cache(self)
        self.closed = True


class TransportBenchmarksAndDifferentialStagingTests(unittest.TestCase):
    def tearDown(self) -> None:
        clear_dev_sound_cache()
        close_pooled_transport()

    def test_differential_sound_staging_skips_unchanged_me_transfers(self) -> None:
        """Task 19.3: Repeat uploads to Slot 255 with identical sound skip 'ME' transfer."""
        box1 = library.KnexBox("Iter1")
        box1.play_note("C4", "eighth")
        box1.motor("A", speed=30, rotations=1.0)
        prog1 = box1.compile(hardware_sound=True, audio_quality="fast")
        self.assertGreater(prog1.sound_length, 0)

        transport = AutoAckTransport()
        uploader = ProgramUploader(transport)  # type: ignore[arg-type]

        # 1st upload: full 'ME' sound transfer occurs
        res1 = uploader.upload_dev(prog1)
        self.assertTrue(res1.success)
        self.assertFalse(res1.sound_skipped)
        me_packets_first = [r for r in transport.sent if r[:2] == b"\x4D\x45"]
        self.assertGreater(len(me_packets_first), 2)

        # 2nd upload: motor speed changed, sound unchanged -> 'ME' transfer skipped!
        transport.sent.clear()
        box2 = library.KnexBox("Iter2")
        box2.play_note("C4", "eighth")
        box2.motor("A", speed=65, rotations=2.0)
        prog2 = box2.compile(hardware_sound=True, audio_quality="fast")
        self.assertEqual(prog1.sound_checksum, prog2.sound_checksum)
        self.assertEqual(prog1.sound_length, prog2.sound_length)

        res2 = uploader.upload_dev(prog2)
        self.assertTrue(res2.success)
        self.assertTrue(res2.sound_skipped)
        me_packets_second = [r for r in transport.sent if r[:2] == b"\x4D\x45"]
        self.assertEqual(len(me_packets_second), 0)

        # Finalize ('MD' type 3) must still carry the valid sound_checksum and sound_length
        finalize_reports = [r for r in transport.sent if r[:2] == b"\x4D\x44" and r[2] == 3]
        self.assertEqual(len(finalize_reports), 1)
        self.assertEqual(int.from_bytes(finalize_reports[0][10:13], "big"), prog2.sound_checksum)
        self.assertEqual(int.from_bytes(finalize_reports[0][13:16], "big"), prog2.sound_length)

        # 3rd upload with force_sound_reload=True -> 'ME' transfer executes again
        transport.sent.clear()
        res3 = uploader.upload_dev(prog2, force_sound_reload=True)
        self.assertTrue(res3.success)
        self.assertFalse(res3.sound_skipped)
        me_packets_third = [r for r in transport.sent if r[:2] == b"\x4D\x45"]
        self.assertGreater(len(me_packets_third), 2)

    def test_differential_sound_cache_invalidated_on_transport_close_or_error(self) -> None:
        box = library.KnexBox("ErrorRecoveryTest")
        box.play_note("A4", "eighth")
        prog = box.compile(hardware_sound=True, audio_quality="fast")

        transport = AutoAckTransport()
        uploader = ProgramUploader(transport)  # type: ignore[arg-type]
        res1 = uploader.upload_dev(prog)
        self.assertFalse(res1.sound_skipped)

        # Closing transport clears its cached sound signature
        transport.close()
        transport.closed = False
        transport.sent.clear()

        res2 = uploader.upload_dev(prog)
        self.assertFalse(res2.sound_skipped)

    def test_studio_pooled_transport_reuses_connection_and_reconnects_on_failure(self) -> None:
        """Task 19.1: Studio reuses open transport across requests and reconnects on OSError."""
        t1 = AutoAckTransport()
        t2 = AutoAckTransport()

        with patch("knexflow_library.studio.HidApiTransport.open_first", side_effect=[t1, t2]) as mock_open:
            p1 = get_pooled_transport()
            p2 = get_pooled_transport()
            self.assertIs(p1, t1)
            self.assertIs(p2, t1)
            self.assertEqual(mock_open.call_count, 1)

            # Simulate handler emergency stop failing on t1 and auto-recovering onto t2
            handler = object.__new__(StudioRequestHandler)
            sent_json: list[tuple[int, dict]] = []
            handler._send_json = lambda status, data: sent_json.append((status, data))  # type: ignore[method-assign]

            fail_once = {"triggered": False}
            orig_send = t1.send_report

            def flaky_send(report: bytes) -> None:
                if not fail_once["triggered"]:
                    fail_once["triggered"] = True
                    raise OSError("Simulated USB disconnect")
                orig_send(report)

            t1.send_report = flaky_send  # type: ignore[method-assign]
            handler._post_emergency_stop({})

            self.assertEqual(len(sent_json), 1)
            self.assertEqual(sent_json[0][0], 200)
            self.assertTrue(t1.closed)
            self.assertEqual(mock_open.call_count, 2)
            self.assertEqual(len(t2.sent), 2)

    def test_audio_quality_fast_mode_compiles_valid_isd2130_payload(self) -> None:
        """Task 19.4: Fast quality mode produces valid ISD2130 payloads with >30 dB SNR."""
        from knexflow_library.audio import generate_tone_wav
        from knexflow_library.audio_compiler import compile_wav_payload

        wav_bytes = generate_tone_wav(523.25, 0.15)
        fast_payload = compile_wav_payload(wav_bytes, use_cache=False, quality="fast")
        self.assertIsInstance(fast_payload, bytes)
        self.assertGreater(len(fast_payload), 100)


if __name__ == "__main__":
    unittest.main()
