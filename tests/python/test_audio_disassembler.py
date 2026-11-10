from __future__ import annotations

import io
import sys
import wave
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python"))

import knexflow_library as library
from knexflow_library.audio import (
    BEAT_FRACTIONS,
    NOTE_FREQUENCIES,
    generate_melody_wav,
    generate_tone_pcm,
    generate_tone_wav,
    parse_duration,
    parse_note_frequency,
)
from knexflow_library.disassembler import (
    DisassembledInstruction,
    disassemble_bytecode,
    disassemble_program,
)


class AudioAndDisassemblyTests(unittest.TestCase):
    def test_parse_note_frequencies_and_aliases(self) -> None:
        self.assertAlmostEqual(parse_note_frequency("A4"), 440.0, places=2)
        self.assertAlmostEqual(parse_note_frequency("C4"), 261.63, places=2)
        self.assertAlmostEqual(parse_note_frequency("C#4"), 277.18, places=2)
        self.assertAlmostEqual(parse_note_frequency("Db4"), 277.18, places=2)
        self.assertAlmostEqual(parse_note_frequency("A#4"), 466.16, places=2)
        self.assertAlmostEqual(parse_note_frequency("Bb4"), 466.16, places=2)
        self.assertEqual(parse_note_frequency("rest"), 0.0)
        self.assertEqual(parse_note_frequency("silent"), 0.0)
        self.assertEqual(parse_note_frequency(523.25), 523.25)
        self.assertEqual(parse_note_frequency(0), 0.0)

        with self.assertRaises(ValueError):
            parse_note_frequency("Z9")
        with self.assertRaises(ValueError):
            parse_note_frequency(-10)
        with self.assertRaises(ValueError):
            parse_note_frequency(25000)

    def test_parse_duration_and_beats(self) -> None:
        # At 120 BPM, a quarter beat is 0.5s
        self.assertAlmostEqual(parse_duration("quarter", bpm=120), 0.5, places=3)
        self.assertAlmostEqual(parse_duration("half", bpm=120), 1.0, places=3)
        self.assertAlmostEqual(parse_duration("whole", bpm=120), 2.0, places=3)
        self.assertAlmostEqual(parse_duration("eighth", bpm=120), 0.25, places=3)
        self.assertAlmostEqual(parse_duration("sixteenth", bpm=120), 0.125, places=3)
        # Direct numeric duration
        self.assertEqual(parse_duration(0.75), 0.75)

        with self.assertRaises(ValueError):
            parse_duration("triplet")
        with self.assertRaises(ValueError):
            parse_duration(0)
        with self.assertRaises(ValueError):
            parse_duration(-0.5)

    def test_generate_tone_pcm_and_wav(self) -> None:
        sample_rate = 8000
        duration = 0.05
        pcm = generate_tone_pcm(440.0, duration, sample_rate=sample_rate)
        expected_samples = int(sample_rate * duration)
        self.assertEqual(len(pcm), expected_samples * 2)

        wav_bytes = generate_tone_wav(440.0, duration, sample_rate=sample_rate)
        self.assertTrue(wav_bytes.startswith(b"RIFF"))
        self.assertIn(b"WAVE", wav_bytes[:16])

        # Verify using Python standard library wave module
        with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
            self.assertEqual(wf.getnchannels(), 1)
            self.assertEqual(wf.getsampwidth(), 2)
            self.assertEqual(wf.getframerate(), sample_rate)
            self.assertEqual(wf.getnframes(), expected_samples)

    def test_generate_melody_wav_with_notes_and_rests(self) -> None:
        melody = [
            ("C4", "quarter"),
            ("E4", "quarter"),
            ("rest", "eighth"),
            ("G4", "half"),
        ]
        wav_bytes = generate_melody_wav(melody, bpm=120, sample_rate=8000)
        with wave.open(io.BytesIO(wav_bytes), "rb") as wf:
            self.assertEqual(wf.getnchannels(), 1)
            self.assertEqual(wf.getsampwidth(), 2)
            # Duration = 0.5 + 0.5 + 0.25 + 1.0 = 2.25s -> 18000 frames
            self.assertEqual(wf.getnframes(), int(8000 * 2.25))

    def test_knex_box_tone_fluent_api_and_compilation(self) -> None:
        box = library.KnexBox("ToneTester")
        (
            box.motor("A", 100)
            .tone("C4", 0.25)
            .beep(880, 0.1)
            .play_note("E4", "quarter")
            .play_melody([("F4", "eighth"), ("G4", "eighth")], bpm=120)
            .stop()
        )

        # Check XML lowering to knex_wait
        xml = box.to_xml()
        self.assertIn("knex_wait", xml)
        self.assertIn("SECONDS", xml)

        # Compile and verify package compiles cleanly to official bytecode
        compiled = box.compile()
        self.assertIsInstance(compiled, library.CompiledProgram)
        self.assertEqual(compiled.name, "ToneTester")
        self.assertGreater(len(compiled.bytecode), 136)

    def test_disassembler_on_compiled_program_and_official_fixture(self) -> None:
        box = library.KnexBox("DisasmBot")
        box.motor("A", 100).wait(1.5).stop()
        compiled = box.compile()

        # Disassemble from CompiledProgram
        disasm_text = compiled.disassemble()
        self.assertIn("Offset", disasm_text)
        self.assertIn("Hex", disasm_text)
        self.assertIn("Mnemonic", disasm_text)
        self.assertIn("THREAD_START", disasm_text)
        self.assertIn("SET_MOTORS", disasm_text)
        self.assertIn("WAIT", disasm_text)
        self.assertIn("STOP_THREAD", disasm_text)

        # Disassemble directly from box
        box_disasm = box.disassemble()
        strip_ts = lambda s: "\n".join(l for l in s.splitlines() if not l.startswith("; Header name:"))
        self.assertEqual(strip_ts(disasm_text), strip_ts(box_disasm))

        # Test disassembling official fixture if present
        repo_root = Path(__file__).resolve().parents[2]
        fixture_path = repo_root / "tests" / "fixtures" / "compiler" / "wait-1.official.json"
        if fixture_path.exists():
            pkg = library.CompiledProgram.from_file(fixture_path)
            instructions = pkg.disassemble_instructions()
            self.assertTrue(len(instructions) >= 2)
            self.assertEqual(instructions[0].mnemonic, "THREAD_START")
            self.assertEqual(instructions[-1].mnemonic, "STOP_THREAD")

    def test_all_official_fixtures_strict_disassembly(self) -> None:
        """Every official compiler fixture must disassemble strictly with zero unhandled bytes."""
        repo_root = Path(__file__).resolve().parents[2]
        fixtures = sorted((repo_root / "tests" / "fixtures" / "compiler").glob("*.official.json"))
        self.assertGreaterEqual(len(fixtures), 50)

        for fixture in fixtures:
            pkg = library.CompiledProgram.from_file(fixture)
            instructions = library.disassemble_bytecode(
                pkg.control_program, usable_length=pkg.control_program_length, strict=True
            )
            # Ensure full bytecode byte coverage from offset 136 to control_program_length
            covered_bytes = sum(inst.length for inst in instructions)
            self.assertEqual(
                136 + covered_bytes,
                pkg.control_program_length,
                f"Byte mismatch in {fixture.name}: covered {covered_bytes}, expected {pkg.control_program_length - 136}",
            )
            # Ensure no DATA (undecoded) records
            self.assertTrue(all(inst.mnemonic != "DATA" for inst in instructions), f"DATA in {fixture.name}")

    def test_timeline_simulation_with_audio_metadata_and_html(self) -> None:
        box = library.KnexBox("BuzzerSim")
        box.motor("A", 75).tone("A4", 0.5).motor("A", 0)

        timeline = box.simulate_timeline()
        self.assertEqual(len(timeline.steps), 4)

        tone_step = timeline.steps[2]
        self.assertIsNotNone(tone_step.tone)
        self.assertEqual(tone_step.tone["note"], "A4")
        self.assertAlmostEqual(tone_step.tone["freq"], 440.0, places=1)
        self.assertAlmostEqual(tone_step.tone["duration"], 0.5, places=2)

        html = timeline.render_html()
        self.assertIn("TONE PAD:", html)
        self.assertIn("playTone(", html)
        self.assertIn("AudioContext", html)
        self.assertIn("tone-btn", html)

    def test_blockly_audio_synth_expansion_and_compilation(self) -> None:
        """Verify Blockly audio synth blocks expand and compile to valid Control Box bytecode."""
        xml_program = """
        <xml xmlns="https://developers.google.com/blockly/xml">
          <block type="knex_start">
            <statement name="DO">
              <block type="knex_play_synth">
                <field name="EFFECT">lion_roar</field>
                <field name="VOLUME">100</field>
                <next>
                  <block type="knex_play_note">
                    <field name="NOTE">C4</field>
                    <field name="DURATION">0.5</field>
                    <next>
                      <block type="knex_tone">
                        <field name="FREQ">880</field>
                        <field name="DURATION">0.25</field>
                        <next>
                          <block type="knex_play_melody">
                            <field name="MELODY">lion_fanfare</field>
                            <next>
                              <block type="knex_stop_sound"/>
                            </next>
                          </block>
                        </next>
                      </block>
                    </next>
                  </block>
                </next>
              </block>
            </statement>
          </block>
        </xml>
        """
        pkg_manifest = library.compile_workspace(xml_program, "AudioBlocks")
        self.assertEqual(pkg_manifest["name"], "AudioBlocks")
        self.assertGreater(pkg_manifest["controlProgramLength"], 136)

        # Disassemble and verify OUTPUT_SOUND opcodes and ISD2130 sound assets
        pkg = library.CompiledProgram.from_manifest(pkg_manifest)
        instructions = library.disassemble_bytecode(
            pkg.control_program, usable_length=pkg.control_program_length, strict=True
        )
        mnemonics = [inst.mnemonic for inst in instructions]
        self.assertIn("OUTPUT_SOUND", mnemonics)
        if library.is_audio_compiler_available():
            self.assertEqual(mnemonics.count("OUTPUT_SOUND"), 5)
            self.assertGreater(pkg.sound_length, 0)
            self.assertEqual(len(pkg.sounds), 4)
        else:
            self.assertIn("WAIT", mnemonics)


if __name__ == "__main__":
    unittest.main()
