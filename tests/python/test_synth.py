"""Unit and integration tests for procedural retro 8-bit synthesizer and Studio endpoints."""

import base64
import json
import tempfile
import unittest
from pathlib import Path

from knexflow_library.synth import (
    SynthParams,
    RETRO_PRESETS,
    get_preset,
    synthesize_pcm,
    synthesize_wav,
    render_waveform_ascii,
    render_spectrogram_ascii,
    build_retro_sound_bank,
)
from knexflow_library.packages import import_sound_bundle
from test_studio import DummyHandler


class SynthUnitTests(unittest.TestCase):
    """Test pure-python sound synthesis and visual waveform/spectrogram rendering."""

    def test_synth_params_serialization(self):
        p = SynthParams(
            name="test_blip",
            waveform="square",
            start_freq=400.0,
            end_freq=800.0,
            slide_type="exponential",
            duration=0.3,
            duty_cycle=0.25,
            vibrato_freq=12.0,
            vibrato_depth=20.0,
            jump_time=0.4,
            jump_freq=1200.0,
            volume=0.9,
            bit_depth=8,
            description="Test Blip Effect",
        )
        d = p.to_dict()
        self.assertEqual(d["name"], "test_blip")
        self.assertEqual(d["waveform"], "square")
        self.assertEqual(d["start_freq"], 400.0)
        self.assertEqual(d["end_freq"], 800.0)
        self.assertEqual(d["bit_depth"], 8)

        # Round-trip from snake_case
        p2 = SynthParams.from_dict(d)
        self.assertEqual(p2.name, "test_blip")
        self.assertEqual(p2.start_freq, 400.0)
        self.assertEqual(p2.end_freq, 800.0)
        self.assertEqual(p2.duty_cycle, 0.25)

        # camelCase from JSON frontend
        camel_data = {
            "name": "camel_laser",
            "waveform": "sawtooth",
            "startFreq": 990.0,
            "endFreq": 150.0,
            "slideType": "linear",
            "sustainLevel": 0.2,
            "vibratoFreq": 5.0,
            "vibratoDepth": 10.0,
            "jumpTime": 0.2,
            "jumpFreq": 500.0,
            "bitDepth": 4,
        }
        p3 = SynthParams.from_dict(camel_data)
        self.assertEqual(p3.name, "camel_laser")
        self.assertEqual(p3.waveform, "sawtooth")
        self.assertEqual(p3.start_freq, 990.0)
        self.assertEqual(p3.end_freq, 150.0)
        self.assertEqual(p3.slide_type, "linear")
        self.assertEqual(p3.sustain_level, 0.2)
        self.assertEqual(p3.bit_depth, 4)

    def test_retro_presets_and_getter(self):
        required_presets = ["jump", "laser", "coin", "alarm", "siren", "robot_chirp"]
        for name in required_presets:
            p = get_preset(name)
            self.assertIsNotNone(p)
            self.assertGreater(p.duration, 0.0)
            self.assertGreater(p.start_freq, 0.0)

        # Alias test
        self.assertEqual(get_preset("chirp").name, get_preset("robot_chirp").name)

        # Case insensitivity
        self.assertEqual(get_preset("JUMP").name, "jump")

        # Unknown preset
        with self.assertRaises(ValueError):
            get_preset("non_existent_preset_xyz")

    def test_synthesize_pcm_and_wav_formats(self):
        preset = get_preset("jump")
        sample_rate = 8000
        pcm = synthesize_pcm(preset, sample_rate=sample_rate)
        expected_samples = int(preset.duration * sample_rate)
        expected_bytes = expected_samples * 2  # 16-bit mono
        self.assertEqual(len(pcm), expected_bytes)

        wav = synthesize_wav(preset, sample_rate=sample_rate)
        self.assertTrue(wav.startswith(b"RIFF"))
        self.assertIn(b"WAVE", wav[:16])
        self.assertIn(b"fmt ", wav)
        self.assertIn(b"data", wav)
        self.assertEqual(len(wav), 44 + len(pcm))

    def test_all_waveforms_synthesis(self):
        waveforms = ["square", "sine", "triangle", "sawtooth", "noise"]
        for wf in waveforms:
            params = SynthParams(name=f"test_{wf}", waveform=wf, duration=0.1, start_freq=300.0)
            wav = synthesize_wav(params, sample_rate=8000)
            self.assertTrue(len(wav) > 44, f"Waveform {wf} failed to generate valid WAV")

    def test_ascii_visualizers(self):
        preset = get_preset("laser")
        wav = synthesize_wav(preset, sample_rate=8000)

        wave_ascii = render_waveform_ascii(wav, width=40, height=7)
        self.assertIn("┌", wave_ascii)
        self.assertIn("└", wave_ascii)
        self.assertIn("WAVEFORM", wave_ascii)

        spec_ascii = render_spectrogram_ascii(wav, width=30, height=5)
        self.assertIn("┌", spec_ascii)
        self.assertIn("└", spec_ascii)
        self.assertIn("SPECTROGRAM", spec_ascii)

    def test_build_retro_sound_bank_bundle(self):
        with tempfile.NamedTemporaryFile(suffix=".knexsound", delete=False) as tf:
            bundle_path = Path(tf.name)
        try:
            out_file = build_retro_sound_bank(bundle_path)
            self.assertTrue(out_file.exists())
            self.assertGreater(out_file.stat().st_size, 500)

            # Validate that the bundle can be imported by knexflow package system
            sounds, meta = import_sound_bundle(out_file)
            self.assertEqual(len(sounds), 6)
            self.assertEqual(meta["metadata"]["name"], "Retro 8-Bit SFX")
            self.assertEqual(len(meta["assets"]), 6)
            for asset in meta["assets"]:
                self.assertTrue(asset["filename"].endswith(".bin"))
                self.assertGreater(asset["length"], 0)
        finally:
            if bundle_path.exists():
                bundle_path.unlink()


class StudioSynthApiTests(unittest.TestCase):
    """Test Studio server synth endpoints (/api/synth/*)."""

    def _get(self, path: str) -> dict:
        handler = DummyHandler("GET", path)
        status, headers, body = handler.dispatch()
        self.assertEqual(status, 200)
        self.assertIn("application/json", headers.get("content-type", ""))
        return json.loads(body.decode("utf-8"))

    def _post(self, path: str, data: dict) -> dict:
        body_bytes = json.dumps(data).encode("utf-8")
        handler = DummyHandler("POST", path, body=body_bytes)
        status, headers, body = handler.dispatch()
        self.assertEqual(status, 200)
        self.assertIn("application/json", headers.get("content-type", ""))
        return json.loads(body.decode("utf-8"))

    def test_api_info_includes_synth_endpoints(self):
        data = self._get("/api/info")
        endpoints = data.get("endpoints", [])
        self.assertIn("/api/synth/presets", endpoints)
        self.assertIn("/api/synth/generate", endpoints)
        self.assertIn("/api/synth/export", endpoints)
        self.assertIn("/api/synth/flash", endpoints)

    def test_api_synth_presets(self):
        data = self._get("/api/synth/presets")
        self.assertIn("presets", data)
        self.assertIn("names", data)
        self.assertIn("jump", data["presets"])
        self.assertIn("laser", data["presets"])
        self.assertIn("coin", data["presets"])
        self.assertEqual(data["presets"]["jump"]["waveform"], "square")

    def test_api_synth_generate_preset(self):
        payload = {"preset": "coin", "sampleRate": 8000, "ascii": True}
        res = self._post("/api/synth/generate", payload)
        self.assertTrue(res["success"])
        self.assertEqual(res["name"], "coin")
        self.assertIn("wavBase64", res)
        self.assertIn("waveformAscii", res)
        self.assertIn("spectrogramAscii", res)

        wav_bytes = base64.b64decode(res["wavBase64"])
        self.assertTrue(wav_bytes.startswith(b"RIFF"))

    def test_api_synth_generate_custom(self):
        payload = {
            "params": {
                "name": "custom_pip",
                "waveform": "triangle",
                "startFreq": 523.25,
                "endFreq": 1046.5,
                "duration": 0.15,
            }
        }
        res = self._post("/api/synth/generate", payload)
        self.assertTrue(res["success"])
        self.assertEqual(res["name"], "custom_pip")
        self.assertIn("dataUri", res)
        self.assertTrue(res["dataUri"].startswith("data:audio/wav;base64,"))

    def test_api_synth_export_bundle(self):
        payload = {"name": "Test Web Bank", "presets": ["jump", "coin", "laser"]}
        res = self._post("/api/synth/export", payload)
        self.assertTrue(res["success"])
        self.assertEqual(res["filename"], "test_web_bank.knexsound")
        self.assertEqual(res["assetCount"], 3)
        self.assertGreater(res["sizeBytes"], 100)

        bundle_bytes = base64.b64decode(res["soundBundleBase64"])
        self.assertTrue(bundle_bytes.startswith(b"PK\x03\x04"))  # Zip header


if __name__ == "__main__":
    unittest.main()
