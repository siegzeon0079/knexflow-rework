from __future__ import annotations

import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python"))

import knexflow_library as library
from knexflow_library.audio_compiler import (
    compile_tone_payload,
    compile_tones_to_sound_area,
    get_tone_cache_dir,
    is_audio_compiler_available,
)


class AudioCompilerTests(unittest.TestCase):
    def test_audio_compiler_availability_check(self) -> None:
        avail = is_audio_compiler_available()
        self.assertIsInstance(avail, bool)

    def test_compile_tone_payload_and_caching(self) -> None:
        if not is_audio_compiler_available():
            self.skipTest("ISD2130 compiler backend not available on this platform.")

        cache_dir = get_tone_cache_dir()
        self.assertTrue(cache_dir.exists())

        # Compile C4 quarter note (0.5s at 120 bpm)
        payload1 = compile_tone_payload("C4", "quarter", use_cache=True)
        self.assertIsInstance(payload1, bytes)
        self.assertGreater(len(payload1), 500)

        # Re-compilation should hit cache
        payload2 = compile_tone_payload("C4", "quarter", use_cache=True)
        self.assertEqual(payload1, payload2)

    def test_compile_tones_to_sound_area(self) -> None:
        if not is_audio_compiler_available():
            self.skipTest("ISD2130 compiler backend not available on this platform.")

        tones = [("C4", "eighth"), ("E4", "eighth"), ("G4", "quarter")]
        area, length, checksum, payloads = compile_tones_to_sound_area(tones)

        self.assertEqual(len(area), 131072)
        self.assertEqual(len(payloads), 3)
        self.assertGreater(length, 2000)
        self.assertGreater(checksum, 0)

        parsed = library.parse_sound_area(area, length, checksum)
        self.assertEqual(len(parsed), 3)
        self.assertEqual(parsed[0].payload, payloads[0])
        self.assertEqual(parsed[1].payload, payloads[1])
        self.assertEqual(parsed[2].payload, payloads[2])

    def test_explicit_knexbox_sound_opcode_emission(self) -> None:
        box = library.KnexBox("SoundOpcodeTest")
        box.sound(sound_id=0, action=1, volume=100)
        box.sound(sound_id=1, action=0, volume=80)
        box.stop()

        compiled = box.compile(hardware_sound=False)
        disasm = compiled.disassemble()
        self.assertIn("OUTPUT_SOUND", disasm)
        self.assertIn("sound=0 once-wait volume=100", disasm)
        self.assertIn("sound=1 once volume=80", disasm)

    def test_knexbox_automatic_tone_hardware_compilation(self) -> None:
        if not is_audio_compiler_available():
            self.skipTest("ISD2130 compiler backend not available on this platform.")

        box = library.KnexBox("AutoToneTest")
        box.play_note("C4", "eighth")
        box.play_note("E4", "eighth")
        box.beep(880.0, 0.1)
        box.motor("A", speed=30, rotations=1)

        # Automatic hardware compilation
        compiled = box.compile(hardware_sound=True)
        self.assertEqual(len(compiled.sounds), 3)
        self.assertGreater(compiled.sound_length, 0)
        self.assertGreater(compiled.sound_checksum, 0)

        disasm = compiled.disassemble()
        self.assertIn("OUTPUT_SOUND      id=", disasm)
        self.assertIn("sound=0 once-wait", disasm)
        self.assertIn("sound=1 once-wait", disasm)
        self.assertIn("sound=2 once-wait", disasm)
        self.assertIn("SET_MOTORS", disasm)

    def test_knexbox_fallback_wait_when_hardware_sound_disabled(self) -> None:
        box = library.KnexBox("FallbackWaitTest")
        box.play_note("C4", 0.5)
        box.beep(440.0, 0.25)
        box.stop()

        compiled = box.compile(hardware_sound=False)
        self.assertEqual(compiled.sound_length, 0)
        self.assertEqual(len(compiled.sounds), 0)

        disasm = compiled.disassemble()
        self.assertNotIn("OUTPUT_SOUND", disasm)
        self.assertIn("WAIT", disasm)
        self.assertIn("0.5 s", disasm)
        self.assertIn("0.25 s", disasm)

    def test_multi_tone_melody_dev_slot_255_staging_and_start_ca(self) -> None:
        """Task 18.5: Validate end-to-end multi-tone melody staging into Slot 255 and 'CA' start."""
        if not is_audio_compiler_available():
            self.skipTest("ISD2130 compiler backend not available on this platform.")

        box = library.KnexBox("FanfareStaging")
        box.play_note("C4", "eighth")
        box.play_note("E4", "eighth")
        box.play_note("G4", "quarter")
        box.play_note("C5", "half")
        box.stop()

        compiled = box.compile(hardware_sound=True)
        self.assertEqual(len(compiled.sounds), 4)
        self.assertGreater(compiled.sound_length, 8000)
        self.assertGreater(compiled.sound_checksum, 0)

        disasm = compiled.disassemble()
        for idx in range(4):
            self.assertIn(f"sound={idx} once-wait", disasm)

        sent: list[bytes] = []
        responses: list[bytes] = []

        class TransportSimulator:
            def send_report(self, report: bytes) -> None:
                sent.append(report)
                cmd = report[:2]
                if cmd in (b"\x4D\x43", b"\x4D\x44", b"\x4D\x45", b"\x43\x41", b"\x49\x42"):
                    responses.append(bytes((0xFF, 0x4F, 1)) + bytes(61))

            def receive_report(self, timeout_ms: int) -> bytes | None:
                del timeout_ms
                return responses.pop(0) if responses else None

        transport = TransportSimulator()
        uploader = library.ProgramUploader(transport)  # type: ignore[arg-type]
        result = uploader.upload_dev(compiled)

        self.assertTrue(result.success)
        self.assertEqual(result.slot, 255)

        # Verify Slot 255 preflight was dispatched: 'MC' (0x4D, 0x43) with slot 255
        preflight_reports = [r for r in sent if r[:2] == b"\x4D\x43"]
        self.assertTrue(len(preflight_reports) >= 1)
        self.assertEqual(preflight_reports[0][2], 255)

        # Verify development sound transfer protocol: 'ME' (0x4D, 0x45)
        sound_setup_reports = [r for r in sent if r[:2] == b"\x4D\x45" and r[2] == 0]
        self.assertTrue(len(sound_setup_reports) >= 1)

        sound_chunk_reports = [r for r in sent if r[:2] == b"\x4D\x45" and r[2] == 1]
        self.assertTrue(len(sound_chunk_reports) >= 1)

        sound_finalize_reports = [r for r in sent if r[:2] == b"\x4D\x45" and r[2] == 2]
        self.assertTrue(len(sound_finalize_reports) >= 1)
        final_snd_len = int.from_bytes(sound_finalize_reports[0][3:6], "big")
        self.assertEqual(final_snd_len, compiled.sound_length)

        # Verify download finalize carries 24-bit sound checksum and length: 'MD' (0x4D, 0x44, type 3)
        finalize_reports = [r for r in sent if r[:2] == b"\x4D\x44" and len(r) > 2 and r[2] == 3]
        self.assertTrue(len(finalize_reports) >= 1)
        final_payload = finalize_reports[0]
        # Payload format: type(3), slot(255), cp_chk(3), img_chk(3), snd_chk(3), snd_len(3)
        self.assertEqual(final_payload[2], 3)
        self.assertEqual(final_payload[3], 255)
        parsed_snd_chk = int.from_bytes(final_payload[10:13], "big")
        parsed_snd_len = int.from_bytes(final_payload[13:16], "big")
        self.assertEqual(parsed_snd_chk, compiled.sound_checksum)
        self.assertEqual(parsed_snd_len, compiled.sound_length)

        # Trigger execution via ControllerDebugger: sends 'CA' (0x43, 0x41)
        dbg = library.debugger.ControllerDebugger(transport)  # type: ignore[arg-type]
        dbg.start(single_step=False)

        last_report = sent[-1]
        self.assertEqual(last_report[0], 0x43)  # 'C'
        self.assertEqual(last_report[1], 0x41)  # 'A'
        self.assertEqual(last_report[2], 0)     # single_step=False

    def test_acoustic_tone_envelope_has_no_dc_offset_or_clicks(self) -> None:
        """Validate that synthesized audio notes apply smooth attack/decay envelope ramps."""
        from knexflow_library.audio import generate_tone_pcm

        pcm = generate_tone_pcm("A4", duration=0.1, sample_rate=8000, volume=1.0)
        self.assertEqual(len(pcm), 1600)  # 800 samples * 2 bytes

        import struct
        samples = [struct.unpack_from("<h", pcm, i * 2)[0] for i in range(800)]

        # Sample at t=0 must start at 0 (attack envelope)
        self.assertEqual(samples[0], 0)
        # Sample at the very end must taper smoothly to <2% of full-scale (decay envelope)
        self.assertLessEqual(abs(samples[-1]), 500)
        # Peak level must be well within valid 16-bit range without clipping
        max_abs = max(abs(s) for s in samples)
        self.assertGreater(max_abs, 20000)
        self.assertLessEqual(max_abs, 32767)

    def test_knexbox_volume_parameter_on_musical_statements(self) -> None:
        """Validate volume parameter propagation across Python KnexBox musical APIs."""
        box = library.KnexBox("VolumeApiTest")
        box.play_note("C4", "quarter", volume=40)
        box.tone(880.0, 0.25, volume=25)
        box.beep(440.0, 0.1, volume=70)
        box.synth("laser", volume=50)
        box.melody("star_wars", volume=45)

        # Inspect block fields
        blocks = box._blocks
        self.assertEqual(len(blocks), 5)
        self.assertEqual(blocks[0].fields.get("VOLUME"), "40")
        self.assertEqual(blocks[1].fields.get("VOLUME"), "25")
        self.assertEqual(blocks[2].fields.get("VOLUME"), "70")
        self.assertEqual(blocks[3].fields.get("VOLUME"), "50")
        self.assertEqual(blocks[4].fields.get("VOLUME"), "45")

    def test_knexbox_volume_bytecode_emission_and_asset_dedup(self) -> None:
        """Validate that different volumes share sound flash assets and emit distinct Opcode 0x0A volume bytes."""
        if not is_audio_compiler_available():
            self.skipTest("ISD2130 compiler backend not available on this platform.")

        box = library.KnexBox("VolumeDedupTest")
        # Same pitch and duration, different volumes
        box.play_note("C4", 0.5, volume=100)
        box.play_note("C4", 0.5, volume=30)
        box.tone(440.0, 0.25, volume=85)
        box.tone(440.0, 0.25, volume=15)

        compiled = box.compile(hardware_sound=True)
        # 4 notes total, but only 2 unique sound payloads (C4 0.5s and 440Hz 0.25s)
        self.assertEqual(len(compiled.sounds), 2)

        disasm = compiled.disassemble()
        self.assertIn("sound=0 once-wait volume=100", disasm)
        self.assertIn("sound=0 once-wait volume=30", disasm)
        self.assertIn("sound=1 once-wait volume=85", disasm)
        self.assertIn("sound=1 once-wait volume=15", disasm)

        # Verify raw bytecode instructions
        instructions = library.disassemble_bytecode(
            compiled.control_program, usable_length=compiled.control_program_length
        )
        sound_ops = [inst for inst in instructions if inst.mnemonic == "OUTPUT_SOUND"]
        self.assertEqual(len(sound_ops), 4)
        self.assertEqual(sound_ops[0].operands["volume"], 100)
        self.assertEqual(sound_ops[1].operands["volume"], 30)
        self.assertEqual(sound_ops[2].operands["volume"], 85)
        self.assertEqual(sound_ops[3].operands["volume"], 15)

    def test_knexbox_from_text_volume_parsing(self) -> None:
        """Validate KnexBox.from_text parsing of volume syntax with and without 'for'."""
        text = "\n".join([
            "play note C4 0.5s at 30%",
            "play note D4 for 0.25s at 50%",
            "tone 440 0.5s at 75%",
            "tone 880 for 0.1s at 20%",
            "play synth laser at 40%",
            "play melody star_wars at 60%",
        ])
        box = library.KnexBox.from_text(text)
        blocks = box._blocks
        self.assertEqual(len(blocks), 6)
        self.assertEqual(blocks[0].fields.get("VOLUME"), "30")
        self.assertEqual(blocks[1].fields.get("VOLUME"), "50")
        self.assertEqual(blocks[2].fields.get("VOLUME"), "75")
        self.assertEqual(blocks[3].fields.get("VOLUME"), "20")
        self.assertEqual(blocks[4].fields.get("VOLUME"), "40")
        self.assertEqual(blocks[5].fields.get("VOLUME"), "60")



if __name__ == "__main__":
    unittest.main()
