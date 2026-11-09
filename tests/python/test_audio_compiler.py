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


if __name__ == "__main__":
    unittest.main()
