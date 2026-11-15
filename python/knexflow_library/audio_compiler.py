"""Automated ISD2130 audio payload compiler and cache for K'NEX Flow.

Translates synthesized tones, melodies, and standard WAV audio files into
native Nuvoton ISD2130 ADPCM voice payloads suitable for Control Box opcode 0x0A.
Uses pure-Python package packing combined with a fast 32-bit compilation bridge
and an on-disk cache so subsequent compilations are sub-millisecond.
"""

from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any

from .audio import (
    generate_melody_wav,
    generate_tone_pcm,
    generate_tone_wav,
    parse_duration,
    parse_note_frequency,
)
from .isd2130 import (
    decode_isd2130_to_wav,
    encode_wav_to_isd2130,
    isd2130_decode,
    isd2130_encode,
)
from .packages import build_sound_area, parse_sound_area

# Standard path to 32-bit PowerShell on 64-bit Windows
SYSWOW64_PS = Path(r"C:\Windows\SysWOW64\WindowsPowerShell\v1.0\powershell.exe")
SYSTEM32_PS = Path(r"C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe")

# Vendor installation path
VENDOR_DIR = Path(r"C:\Program Files (x86)\K'NEX Robotics")
VENDOR_EXE = VENDOR_DIR / "K'Nex Robotics.exe"
VENDOR_SUPPORT = VENDOR_DIR / "K'NEX_SupportClasses.dll"
VENDOR_ISD = VENDOR_DIR / "ISD.dll"


def get_32bit_powershell() -> Path | None:
    """Find the path to 32-bit PowerShell."""
    if SYSWOW64_PS.exists():
        return SYSWOW64_PS
    if SYSTEM32_PS.exists() and struct_pointer_bits() == 32:
        return SYSTEM32_PS
    return None


def struct_pointer_bits() -> int:
    """Return pointer size in bits."""
    import struct
    return struct.calcsize("P") * 8


def is_vendor_compiler_available() -> bool:
    """Check if the legacy 32-bit vendor ISD2130 compiler backend (ISD.dll) is accessible."""
    if sys.platform != "win32":
        return False
    ps = get_32bit_powershell()
    if ps is None or not ps.exists():
        return False
    return VENDOR_EXE.exists() and VENDOR_SUPPORT.exists() and VENDOR_ISD.exists()


def is_audio_compiler_available() -> bool:
    """Check if an ISD2130 audio compiler backend is accessible.
    
    Always returns True because knexflow_library bundles a 100% pure-Python
    reverse-engineered reference implementation (isd2130.py) requiring no
    external dependencies or legacy 32-bit Windows software.
    """
    return True


def get_tone_cache_dir() -> Path:
    """Return the directory used to cache compressed ISD2130 audio payloads."""
    custom = os.environ.get("KNEXFLOW_CACHE_DIR")
    if custom:
        cache_dir = Path(custom)
    else:
        cache_dir = Path(tempfile.gettempdir()) / "knexflow_tone_cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    return cache_dir


def _tone_cache_key(freq: float, duration: float, volume: float = 0.85, sample_rate: int = 8000) -> str:
    """Compute a deterministic hash key for a tone waveform."""
    raw = f"{freq:.3f}_{duration:.4f}_{volume:.3f}_{sample_rate}".encode("ascii")
    return hashlib.sha256(raw).hexdigest()[:24]


def _wav_cache_key(wav_bytes: bytes) -> str:
    """Compute a deterministic hash key for raw WAV audio bytes."""
    return hashlib.sha256(wav_bytes).hexdigest()[:24]


def _run_isd2130_batch(wav_paths: list[Path]) -> list[bytes]:
    """Invoke the 32-bit ISD2130 compiler to compress a batch of WAV files.
    
    Returns a list of compressed payload bytes corresponding to each input WAV.
    """
    if not is_audio_compiler_available():
        raise RuntimeError(
            "ISD2130 audio compiler is not available on this system. "
            "Requires 64-bit Windows with K'NEX Robotics and SysWOW64 PowerShell."
        )

    ps_exe = get_32bit_powershell()
    assert ps_exe is not None

    with tempfile.TemporaryDirectory() as td:
        td_path = Path(td)
        ps1_path = td_path / "compile.ps1"
        manifest_path = td_path / "manifest.json"
        json_path = td_path / "out.json"

        manifest_path.write_text(
            json.dumps([str(p.resolve()) for p in wav_paths]), encoding="utf-8"
        )

        script = r'''param([string]$ManifestPath, [string]$JsonPath)
$ErrorActionPreference = 'Stop'
$directory = Join-Path 'C:\Program Files (x86)' "K'NEX Robotics"
$supportAssembly = [Reflection.Assembly]::LoadFrom((Join-Path $directory "K'NEX_SupportClasses.dll"))
$applicationAssembly = [Reflection.Assembly]::LoadFrom((Join-Path $directory "K'Nex Robotics.exe"))
$flags = [Reflection.BindingFlags]'Public,NonPublic,Instance,Static'
$messageType = $supportAssembly.GetType('KNex_SupportClasses.MT')
$messageType.GetField('m_SortedIDs', $flags).SetValue($null, [string[]]@())
$messageType.GetField('m_References', $flags).SetValue($null, [string[]]@())

$soundClass = $applicationAssembly.GetType('Go.Sound_ISD2130')
$wavPaths = Get-Content $ManifestPath | ConvertFrom-Json
$list = [System.Collections.Generic.List[string]]::new()
foreach ($p in $wavPaths) { $list.Add((Get-Item $p).FullName) }

$abSound = [byte[]]::new(131072)
$usableLen = 0
$checksum = 0
$errorMsg = ''
$genMethod = $soundClass.GetMethod('GenerateImage', $flags)
$params = [object[]]@($list, $abSound, $usableLen, $checksum, $errorMsg)
$success = $genMethod.Invoke($null, $params)
if (-not $success) { throw "GenerateImage failed: $($params[4])" }

$export = @{
    soundArea = $abSound
    soundLength = [int]$params[2]
    soundChecksum = [int]$params[3]
}
[IO.File]::WriteAllText($JsonPath, ($export | ConvertTo-Json -Compress))
'''
        ps1_path.write_text(script, encoding="utf-8")
        cmd = [
            str(ps_exe),
            "-ExecutionPolicy", "Bypass",
            "-File", str(ps1_path),
            "-ManifestPath", str(manifest_path),
            "-JsonPath", str(json_path),
        ]
        res = subprocess.run(cmd, capture_output=True, text=True)
        if res.returncode != 0:
            raise RuntimeError(f"ISD2130 compilation failed: {res.stderr}\n{res.stdout}")

        data = json.loads(json_path.read_text(encoding="utf-8"))
        area_bytes = bytes(data["soundArea"])
        entries = parse_sound_area(area_bytes, data["soundLength"], data["soundChecksum"])
        return [entry.payload for entry in entries]


_MEM_WAV_CACHE: dict[tuple[str, str], bytes] = {}


def compile_wav_payload(
    wav_bytes: bytes,
    use_cache: bool = True,
    backend: str = "auto",
    quality: str = "high",
) -> bytes:
    """Compile a single WAV file's bytes into a compressed ISD2130 payload.
    
    Parameters:
        wav_bytes: Monophonic 16-bit linear PCM WAV bytes.
        use_cache: If True, uses cached compilation results from disk.
        backend: 'auto' (pure-Python), 'python' (pure-Python), or 'vendor' (legacy 32-bit ISD.dll).
        quality: Optimization level ('high' or 'fast') when using Python backend.
    """
    cache_dir = get_tone_cache_dir()
    key = _wav_cache_key(wav_bytes)
    mem_key = (key, quality)
    if use_cache and mem_key in _MEM_WAV_CACHE:
        return _MEM_WAV_CACHE[mem_key]
    cached_file = cache_dir / f"wav_{key}.bin"

    if use_cache and cached_file.exists():
        data = cached_file.read_bytes()
        _MEM_WAV_CACHE[mem_key] = data
        return data

    prefer_vendor = backend == "vendor" or (
        backend == "auto" and os.environ.get("KNEXFLOW_AUDIO_BACKEND") == "vendor"
    )

    if prefer_vendor:
        with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
            tf.write(wav_bytes)
            tf_path = Path(tf.name)

        try:
            payloads = _run_isd2130_batch([tf_path])
            if not payloads:
                raise RuntimeError("ISD2130 compiler returned empty payload list.")
            payload = payloads[0]
        finally:
            tf_path.unlink(missing_ok=True)
    else:
        payload = encode_wav_to_isd2130(wav_bytes, quality=quality)

    if use_cache:
        _MEM_WAV_CACHE[mem_key] = payload
        try:
            cached_file.write_bytes(payload)
        except OSError:
            pass
    return payload


def compile_tone_payload(
    frequency: str | int | float,
    duration: str | int | float = 0.5,
    volume: float = 0.85,
    sample_rate: int = 8000,
    use_cache: bool = True,
    backend: str = "auto",
    quality: str = "high",
) -> bytes:
    """Compile a single tone/note into a compressed ISD2130 payload.
    
    Accepts note names (e.g. 'C4', 'A4') or frequencies (Hz), and duration
    in seconds or beat fractions (e.g. 'quarter', 'half').
    """
    freq = parse_note_frequency(frequency)
    dur = parse_duration(duration)

    cache_dir = get_tone_cache_dir()
    key = _tone_cache_key(freq, dur, volume, sample_rate)
    cached_file = cache_dir / f"tone_{key}.bin"

    if use_cache and cached_file.exists():
        return cached_file.read_bytes()

    wav_bytes = generate_tone_wav(freq, dur, sample_rate=sample_rate, volume=volume)
    payload = compile_wav_payload(wav_bytes, use_cache=False, backend=backend, quality=quality)

    if use_cache:
        try:
            cached_file.write_bytes(payload)
        except OSError:
            pass

    return payload


def compile_tones_to_sound_area(
    tones: list[tuple[Any, Any]],
    volume: float = 0.85,
    use_cache: bool = True,
    backend: str = "auto",
    quality: str = "high",
) -> tuple[bytes, int, int, list[bytes]]:
    """Compile a list of (note_or_freq, duration) pairs into a full 131,072-byte sound area.
    
    Returns (sound_area_bytes, usable_length, checksum, list_of_payloads).
    Reuses cached payloads so only new tones invoke the backend compiler.
    """
    if not tones:
        raise ValueError("At least one tone is required.")

    # 1. Resolve frequencies and durations
    parsed_tones = [
        (parse_note_frequency(f), parse_duration(d))
        for f, d in tones
    ]

    cache_dir = get_tone_cache_dir()
    payloads: list[bytes | None] = [None] * len(parsed_tones)
    missing_indices: list[int] = []

    # 2. Check cache
    for i, (freq, dur) in enumerate(parsed_tones):
        key = _tone_cache_key(freq, dur, volume)
        cached_file = cache_dir / f"tone_{key}.bin"
        if use_cache and cached_file.exists():
            payloads[i] = cached_file.read_bytes()
        else:
            missing_indices.append(i)

    # 3. Batch-compile any uncached tones
    if missing_indices:
        prefer_vendor = backend == "vendor" or (
            backend == "auto" and os.environ.get("KNEXFLOW_AUDIO_BACKEND") == "vendor"
        )
        if prefer_vendor and is_vendor_compiler_available():
            temp_files: list[Path] = []
            try:
                for idx in missing_indices:
                    freq, dur = parsed_tones[idx]
                    wav_bytes = generate_tone_wav(freq, dur, volume=volume)
                    tf = tempfile.NamedTemporaryFile(suffix=".wav", delete=False)
                    tf.write(wav_bytes)
                    tf.close()
                    temp_files.append(Path(tf.name))

                compiled_batch = _run_isd2130_batch(temp_files)
                for idx, payload in zip(missing_indices, compiled_batch):
                    payloads[idx] = payload
            finally:
                for tf_path in temp_files:
                    tf_path.unlink(missing_ok=True)
        else:
            for idx in missing_indices:
                freq, dur = parsed_tones[idx]
                wav_bytes = generate_tone_wav(freq, dur, volume=volume)
                payloads[idx] = encode_wav_to_isd2130(wav_bytes, quality=quality)

        # Cache newly compiled tones
        for idx in missing_indices:
            p = payloads[idx]
            if p is not None and use_cache:
                freq, dur = parsed_tones[idx]
                key = _tone_cache_key(freq, dur, volume)
                cached_file = cache_dir / f"tone_{key}.bin"
                try:
                    cached_file.write_bytes(p)
                except OSError:
                    pass

    final_payloads = [p for p in payloads if p is not None]
    sound_area, sound_len, sound_ck = build_sound_area(final_payloads)
    return sound_area, sound_len, sound_ck, final_payloads


def get_lion_roar_sound_payload(use_cache: bool = True, quality: str = "high") -> bytes:
    """Retrieve or compile the native ISD2130 compressed voice payload for the realistic lion roar.

    Synthesizes the physical acoustic model of a lion roar via `generate_lion_roar_wav()`,
    then compiles it into native Nuvoton voice payload data using the ISD2130 compiler.
    """
    from .audio import generate_lion_roar_wav
    wav_bytes = generate_lion_roar_wav(duration=1.25)
    return compile_wav_payload(wav_bytes, use_cache=use_cache, quality=quality)
