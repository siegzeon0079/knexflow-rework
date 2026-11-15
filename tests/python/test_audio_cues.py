from __future__ import annotations

import sys
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path
from unittest.mock import MagicMock

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "python"))

from knexflow_library.audio_cues import (
    CUE_ALIASES,
    VOICE_ALIASES,
    generate_cue_pcm,
    generate_cue_wav,
    generate_voice_pcm,
    generate_voice_wav,
    get_cue_names,
    get_voice_prompts,
)
from knexflow_library.audio_pipeline import attach_auto_sounds, preprocess_audio_synth_blocks
from knexflow_library.box import KnexBox
from knexflow_library.isd2130 import encode_wav_to_isd2130
from knexflow_library.parser import compile_text, parse_text


class AudioCuesTests(unittest.TestCase):
    def test_cue_generation_all_presets_and_aliases(self) -> None:
        cues_to_test = [
            "ready", "boot",
            "obstacle", "warning", "alert",
            "error", "stall", "fail",
            "success", "goal", "fanfare",
            "scan", "ping", "sonar",
            "click", "ack", "tick",
            "low_battery", "battery",
        ]
        for name in cues_to_test:
            pcm = generate_cue_pcm(name, sample_rate=8000)
            self.assertGreater(len(pcm), 100, f"Cue {name} PCM length too short")
            self.assertTrue(all(-32768 <= s <= 32767 for s in pcm), f"Cue {name} clipping detected")

            wav = generate_cue_wav(name, sample_rate=8000)
            self.assertTrue(wav.startswith(b"RIFF"), f"Cue {name} invalid RIFF header")
            self.assertIn(b"WAVE", wav[:12], f"Cue {name} invalid WAVE format")

    def test_voice_generation_all_prompts_and_aliases(self) -> None:
        prompts_to_test = [
            "ready",
            "go",
            "obstacle",
            "warning",
            "stop",
            "error",
            "complete",
            "goal",
        ]
        for prompt in prompts_to_test:
            pcm = generate_voice_pcm(prompt, sample_rate=8000)
            self.assertGreater(len(pcm), 200, f"Voice {prompt} PCM length too short")
            self.assertTrue(all(-32768 <= s <= 32767 for s in pcm), f"Voice {prompt} clipping detected")

            wav = generate_voice_wav(prompt, sample_rate=8000)
            self.assertTrue(wav.startswith(b"RIFF"), f"Voice {prompt} invalid RIFF header")
            self.assertIn(b"WAVE", wav[:12], f"Voice {prompt} invalid WAVE format")

    def test_adpcm_compression_size_headroom(self) -> None:
        from knexflow_library.audio_compiler import compile_wav_payload

        for name in ["ready", "obstacle", "error", "success", "scan", "click", "low_battery"]:
            wav = generate_cue_wav(name, sample_rate=8000)
            adpcm = compile_wav_payload(wav)
            self.assertLess(len(adpcm), 2500, f"Cue {name} ADPCM size {len(adpcm)} exceeds 2.5KB target")

        for prompt in ["ready", "go", "obstacle", "warning", "stop", "error", "complete"]:
            wav = generate_voice_wav(prompt, sample_rate=8000)
            adpcm = compile_wav_payload(wav)
            self.assertLess(len(adpcm), 2500, f"Voice {prompt} ADPCM size {len(adpcm)} exceeds 2.5KB target")

    def test_kbas_cue_and_say_parsing(self) -> None:
        code = (
            "cue ready\n"
            "cue obstacle nowait\n"
            "cue scan at 80%\n"
            'say "ready"\n'
            'say "go" nowait at 90%\n'
            'speak "stop" wait\n'
        )
        box = parse_text(code, name="AudioKbas")
        compiled = box.compile()
        self.assertEqual(len(compiled.sound_area), 131072)
        self.assertGreater(compiled.sound_length, 1000)
        self.assertGreater(compiled.sound_checksum, 0)

    def test_audio_pipeline_compiles_cues_and_voice(self) -> None:
        xml = (
            '<xml xmlns="https://developers.google.com/blockly/xml">'
            '<block type="knex_start" x="30" y="30">'
            '<statement name="DO">'
            '<block type="knex_audio_cue">'
            '<field name="CUE">ready</field>'
            '<field name="WAIT">TRUE</field>'
            '<field name="VOLUME">100</field>'
            '<next>'
            '<block type="knex_voice_say">'
            '<field name="PROMPT">go</field>'
            '<field name="WAIT">FALSE</field>'
            '<field name="VOLUME">85</field>'
            '</block>'
            '</next>'
            '</block>'
            '</statement>'
            '</block>'
            '</xml>'
        )
        root = ET.fromstring(xml)
        auto_sounds = preprocess_audio_synth_blocks(root)
        self.assertEqual(len(auto_sounds), 2)
        self.assertGreater(len(auto_sounds[0]), 500)
        self.assertGreater(len(auto_sounds[1]), 500)

        # Inspect rewritten XML blocks
        transformed_xml = ET.tostring(root, encoding="unicode")
        self.assertIn('type="knex_sound_output"', transformed_xml)
        self.assertIn('<field name="SOUND_INDEX">0</field>', transformed_xml)
        self.assertIn('<field name="ACTION">1</field>', transformed_xml)
        self.assertIn('<field name="SOUND_INDEX">1</field>', transformed_xml)
        self.assertIn('<field name="ACTION">0</field>', transformed_xml)
        self.assertIn('<field name="VOLUME">85</field>', transformed_xml)

        # Verify attach_auto_sounds creates soundArea partition
        import base64

        manifest: dict[str, object] = {"name": "test_audio", "slot": 0}
        attached = attach_auto_sounds(manifest, auto_sounds)
        self.assertIn("soundArea", attached)
        sound_area_val = attached["soundArea"]
        if isinstance(sound_area_val, str):
            sound_area = base64.b64decode(sound_area_val)
        else:
            sound_area = sound_area_val
        self.assertIsInstance(sound_area, (bytes, bytearray))
        self.assertEqual(len(sound_area), 131072)

    def test_knex_box_cue_and_say_methods(self) -> None:
        box = KnexBox("FluentAudio")
        box.cue("ready").say("go", wait=False, volume=80)
        self.assertEqual(len(box._blocks), 2)
        self.assertEqual(box._blocks[0].block_type, "knex_audio_cue")
        self.assertEqual(box._blocks[0].fields["CUE"], "ready")
        self.assertEqual(box._blocks[0].fields["WAIT"], "TRUE")
        self.assertEqual(box._blocks[0].fields["VOLUME"], "100")

        self.assertEqual(box._blocks[1].block_type, "knex_voice_say")
        self.assertEqual(box._blocks[1].fields["PROMPT"], "go")
        self.assertEqual(box._blocks[1].fields["WAIT"], "FALSE")
        self.assertEqual(box._blocks[1].fields["VOLUME"], "80")

        compiled = box.compile()
        self.assertEqual(len(compiled.sound_area), 131072)
        self.assertGreater(compiled.sound_length, 0)
        self.assertGreater(compiled.sound_checksum, 0)


    def test_compile_workspace_audio_cue_and_voice_say(self) -> None:
        """Verify that compile_workspace accepts and compiles knex_audio_cue and knex_voice_say XML."""
        from knexflow_library.compiler import compile_workspace

        xml = (
            '<xml xmlns="https://developers.google.com/blockly/xml">'
            '<block type="knex_start" x="30" y="30">'
            '<statement name="DO">'
            '<block type="knex_audio_cue">'
            '<field name="CUE">ready</field>'
            '<field name="WAIT">TRUE</field>'
            '<field name="VOLUME">100</field>'
            '<next>'
            '<block type="knex_voice_say">'
            '<field name="PROMPT">go</field>'
            '<field name="WAIT">FALSE</field>'
            '<field name="VOLUME">90</field>'
            '</block>'
            '</next>'
            '</block>'
            '</statement>'
            '</block>'
            '</xml>'
        )
        manifest = compile_workspace(xml, "AudioCueTest")
        self.assertEqual(manifest["name"], "AudioCueTest")
        self.assertIn("soundArea", manifest)
        self.assertGreater(manifest["soundLength"], 0)

    def test_compiler_fallback_lowers_audio_cue_without_pipeline(self) -> None:
        """Verify that even if audio synthesis is bypassed or unavailable, knex_audio_cue lowers cleanly."""
        from unittest.mock import patch
        from knexflow_library.compiler import compile_workspace

        xml = (
            '<xml xmlns="https://developers.google.com/blockly/xml">'
            '<block type="knex_start" x="30" y="30">'
            '<statement name="DO">'
            '<block type="knex_audio_cue">'
            '<field name="CUE">ready</field>'
            '<field name="WAIT">TRUE</field>'
            '<field name="VOLUME">100</field>'
            '</block>'
            '</statement>'
            '</block>'
            '</xml>'
        )
        with patch("knexflow_library.audio_compiler.is_audio_compiler_available", return_value=False):
            manifest = compile_workspace(xml, "FallbackTest")
            self.assertEqual(manifest["name"], "FallbackTest")
            self.assertIn("controlProgram", manifest)

    def test_standalone_audio_telemetry_example_compiles_cleanly(self) -> None:
        """Verify that examples/standalone_audio_telemetry.kbas compiles without errors."""
        example_path = Path(__file__).resolve().parents[2] / "examples" / "standalone_audio_telemetry.kbas"
        self.assertTrue(example_path.exists())
        source = example_path.read_text(encoding="utf-8")
        compiled = compile_text(source, name="AudioTelemetry")
        manifest = compiled.to_manifest()
        self.assertEqual(manifest["name"], "AudioTelemetry")
        self.assertGreater(manifest["soundLength"], 10000)
        self.assertEqual(manifest["resourceProfile"]["soundClipsUsed"], 11)


if __name__ == "__main__":
    unittest.main()
