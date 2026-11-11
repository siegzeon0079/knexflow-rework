"""Generate golden reference test vectors for ISD2130 ADPCM codec using official ISD.dll.

This script runs on a machine where K'NEX Robotics is installed and produces
test audio WAVs along with their official compiled ISD2130 payload .bin files.
These fixtures are tracked in Git so any other developer or CI environment
can verify a pure-software implementation without needing the 2012 software installed.
"""

from __future__ import annotations

import json
import shutil
from pathlib import Path

from knexflow_library.audio import (
    generate_lion_roar_wav,
    generate_melody_wav,
    generate_tone_wav,
)
from knexflow_library.audio_compiler import (
    VENDOR_DIR,
    VENDOR_ISD,
    _run_isd2130_batch,
    is_audio_compiler_available,
)

FIXTURES_DIR = Path(__file__).resolve().parent.parent / "tests" / "fixtures" / "isd2130"
BIN_DIR = FIXTURES_DIR / "bin"
WAV_DIR = FIXTURES_DIR / "wav"
EXPECTED_DIR = FIXTURES_DIR / "expected"


def main() -> None:
    print(f"Checking vendor compiler availability...")
    if not is_audio_compiler_available():
        raise RuntimeError("ISD.dll or K'NEX Robotics installation not found.")

    FIXTURES_DIR.mkdir(parents=True, exist_ok=True)
    BIN_DIR.mkdir(parents=True, exist_ok=True)
    WAV_DIR.mkdir(parents=True, exist_ok=True)
    EXPECTED_DIR.mkdir(parents=True, exist_ok=True)

    # 1. Copy vendor binaries for archival and offline analysis
    print(f"Archiving vendor binaries into {BIN_DIR}...")
    for filename in ["ISD.dll", "libsndfile.dll"]:
        src = VENDOR_DIR / filename
        if src.exists():
            dst = BIN_DIR / filename
            shutil.copy2(src, dst)
            print(f"  Copied {filename} ({src.stat().st_size:,} bytes)")

    # 2. Define test audio files
    test_cases: list[tuple[str, bytes, str]] = [
        (
            "silence_0.5s",
            generate_tone_wav(frequency=0.0, duration=0.5, sample_rate=8000),
            "0.5s digital silence (8000Hz 16-bit PCM mono)",
        ),
        (
            "tone_440hz_0.5s",
            generate_tone_wav(frequency=440.0, duration=0.5, sample_rate=8000, volume=0.85),
            "440Hz A4 standard pitch tone 0.5s (8000Hz 16-bit PCM mono)",
        ),
        (
            "tone_1000hz_0.25s",
            generate_tone_wav(frequency=1000.0, duration=0.25, sample_rate=8000, volume=0.85),
            "1000Hz high pitch tone 0.25s (8000Hz 16-bit PCM mono)",
        ),
        (
            "scale_c_major",
            generate_melody_wav(
                [
                    ("C4", 0.15),
                    ("D4", 0.15),
                    ("E4", 0.15),
                    ("F4", 0.15),
                    ("G4", 0.15),
                    ("A4", 0.15),
                    ("B4", 0.15),
                    ("C5", 0.30),
                ],
                sample_rate=8000,
                volume=0.85,
            ),
            "C Major ascending scale (8000Hz 16-bit PCM mono)",
        ),
        (
            "lion_roar",
            generate_lion_roar_wav(duration=1.25, sample_rate=8000),
            "Synthesized acoustic lion roar 1.25s (8000Hz 16-bit PCM mono)",
        ),
    ]

    wav_paths: list[Path] = []
    manifest: dict[str, dict] = {}

    print(f"Writing {len(test_cases)} WAV test files...")
    for name, wav_bytes, desc in test_cases:
        wav_path = WAV_DIR / f"{name}.wav"
        wav_path.write_bytes(wav_bytes)
        wav_paths.append(wav_path)
        print(f"  Wrote {wav_path.name} ({len(wav_bytes):,} bytes)")

    print(f"Running ISD2130 batch compilation via ISD.dll...")
    payloads = _run_isd2130_batch(wav_paths)

    for (name, wav_bytes, desc), payload in zip(test_cases, payloads):
        bin_path = EXPECTED_DIR / f"{name}.bin"
        bin_path.write_bytes(payload)
        print(f"  Generated {bin_path.name}: {len(payload):,} bytes (SHA256: {bin_path.read_bytes().hex()[:16]}...)")

        manifest[name] = {
            "description": desc,
            "wav_file": f"wav/{name}.wav",
            "wav_bytes": len(wav_bytes),
            "bin_file": f"expected/{name}.bin",
            "bin_bytes": len(payload),
            "sha256": Path(bin_path).read_bytes().hex(),
        }

    manifest_path = FIXTURES_DIR / "manifest.json"
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    print(f"Wrote fixture manifest: {manifest_path}")
    print("Golden reference fixtures successfully created!")


if __name__ == "__main__":
    main()
