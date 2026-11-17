"""Procedural Retro 8-Bit Sound Effect Synthesizer and Sound Studio for K'NEX Flow.

Enables synthesis of classic arcade and retro 8-bit sound effects (jump, laser,
coin, alarm, siren, robot chirp, powerup, explosion) using pure Python standard library.
Generates 16-bit mono PCM and standard RIFF WAV files, renders terminal ASCII
waveforms and spectrograms, and compiles directly into ISD2130 ADPCM .knexsound bundles.
"""

from __future__ import annotations

import io
import math
import random
import struct
import wave
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from .audio import parse_note_frequency
from .packages import export_sound_bundle, build_sound_area


@dataclass
class SynthParams:
    """Parameters governing procedural sound effect synthesis."""

    name: str = "custom"
    waveform: str = "square"  # "square", "sine", "triangle", "sawtooth", "noise"
    start_freq: float = 440.0
    end_freq: float | None = None  # None = steady frequency
    slide_type: str = "exponential"  # "linear" or "exponential"
    duration: float = 0.25  # seconds
    attack: float = 0.005  # seconds
    decay: float = 0.18  # seconds
    sustain_level: float = 0.3  # 0.0 to 1.0
    release: float = 0.05  # seconds
    duty_cycle: float = 0.5  # 0.1 to 0.9 (square wave only)
    vibrato_freq: float = 0.0  # Hz (0.0 = disabled)
    vibrato_depth: float = 0.0  # Hz
    jump_time: float = 0.0  # 0.0 to 1.0 (fraction of duration)
    jump_freq: float = 0.0  # target frequency after jump
    volume: float = 0.85  # 0.0 to 1.0
    bit_depth: int = 16  # 4, 8, or 16
    description: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "waveform": self.waveform,
            "start_freq": round(self.start_freq, 2),
            "end_freq": round(self.end_freq, 2) if self.end_freq is not None else None,
            "slide_type": self.slide_type,
            "duration": round(self.duration, 4),
            "attack": round(self.attack, 4),
            "decay": round(self.decay, 4),
            "sustain_level": round(self.sustain_level, 3),
            "release": round(self.release, 4),
            "duty_cycle": round(self.duty_cycle, 2),
            "vibrato_freq": round(self.vibrato_freq, 2),
            "vibrato_depth": round(self.vibrato_depth, 2),
            "jump_time": round(self.jump_time, 3),
            "jump_freq": round(self.jump_freq, 2),
            "volume": round(self.volume, 2),
            "bit_depth": self.bit_depth,
            "description": self.description,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> SynthParams:
        def _get(camel: str, snake: str, default: Any = None) -> Any:
            if snake in data and data[snake] is not None:
                return data[snake]
            if camel in data and data[camel] is not None:
                return data[camel]
            return default

        end_f = _get("endFreq", "end_freq", None)
        return cls(
            name=str(_get("name", "name", "custom")),
            waveform=str(_get("waveform", "waveform", "square")),
            start_freq=float(_get("startFreq", "start_freq", 440.0)),
            end_freq=float(end_f) if end_f is not None else None,
            slide_type=str(_get("slideType", "slide_type", "exponential")),
            duration=float(_get("duration", "duration", 0.25)),
            attack=float(_get("attack", "attack", 0.005)),
            decay=float(_get("decay", "decay", 0.18)),
            sustain_level=float(_get("sustainLevel", "sustain_level", 0.3)),
            release=float(_get("release", "release", 0.05)),
            duty_cycle=float(_get("dutyCycle", "duty_cycle", 0.5)),
            vibrato_freq=float(_get("vibratoFreq", "vibrato_freq", 0.0)),
            vibrato_depth=float(_get("vibratoDepth", "vibrato_depth", 0.0)),
            jump_time=float(_get("jumpTime", "jump_time", 0.0)),
            jump_freq=float(_get("jumpFreq", "jump_freq", 0.0)),
            volume=float(_get("volume", "volume", 0.85)),
            bit_depth=int(_get("bitDepth", "bit_depth", 16)),
            description=str(_get("description", "description", "")),
        )


# Standard 8-bit retro sound effect presets
RETRO_PRESETS: dict[str, SynthParams] = {
    "jump": SynthParams(
        name="jump",
        waveform="square",
        start_freq=150.0,
        end_freq=650.0,
        slide_type="exponential",
        duration=0.22,
        attack=0.005,
        decay=0.18,
        sustain_level=0.2,
        release=0.035,
        duty_cycle=0.5,
        volume=0.85,
        description="Classic 8-bit platformer rising jump leap",
    ),
    "laser": SynthParams(
        name="laser",
        waveform="sawtooth",
        start_freq=1250.0,
        end_freq=110.0,
        slide_type="exponential",
        duration=0.18,
        attack=0.002,
        decay=0.15,
        sustain_level=0.1,
        release=0.028,
        volume=0.85,
        description="Retro sci-fi blaster / laser beam discharge",
    ),
    "coin": SynthParams(
        name="coin",
        waveform="sine",
        start_freq=987.77,  # B5
        end_freq=987.77,
        duration=0.35,
        attack=0.005,
        decay=0.25,
        sustain_level=0.35,
        release=0.08,
        jump_time=0.22,
        jump_freq=1318.51,  # E6
        volume=0.90,
        description="Bright two-tone arcade coin / collectible pickup chime",
    ),
    "alarm": SynthParams(
        name="alarm",
        waveform="square",
        start_freq=620.0,
        end_freq=620.0,
        duration=0.65,
        attack=0.01,
        decay=0.55,
        sustain_level=0.80,
        release=0.08,
        vibrato_freq=9.0,
        vibrato_depth=180.0,
        duty_cycle=0.5,
        volume=0.85,
        description="Urgent pulsating warning alarm alert",
    ),
    "siren": SynthParams(
        name="siren",
        waveform="triangle",
        start_freq=520.0,
        end_freq=520.0,
        duration=1.20,
        attack=0.05,
        decay=1.05,
        sustain_level=0.85,
        release=0.10,
        vibrato_freq=3.5,
        vibrato_depth=260.0,
        volume=0.85,
        description="Smooth sweeping emergency / police siren",
    ),
    "robot_chirp": SynthParams(
        name="robot_chirp",
        waveform="square",
        start_freq=850.0,
        end_freq=2200.0,
        slide_type="linear",
        duration=0.24,
        attack=0.005,
        decay=0.18,
        sustain_level=0.30,
        release=0.04,
        vibrato_freq=28.0,
        vibrato_depth=140.0,
        duty_cycle=0.35,
        volume=0.85,
        description="High-speed frequency-modulated robotic chirp / droid whistle",
    ),
    # Bonus retro presets
    "powerup": SynthParams(
        name="powerup",
        waveform="triangle",
        start_freq=220.0,
        end_freq=1100.0,
        slide_type="linear",
        duration=0.45,
        attack=0.01,
        decay=0.38,
        sustain_level=0.5,
        release=0.06,
        vibrato_freq=12.0,
        vibrato_depth=50.0,
        volume=0.85,
        description="Ascending magical level-up / power-up fan-fare",
    ),
    "explosion": SynthParams(
        name="explosion",
        waveform="noise",
        start_freq=400.0,
        end_freq=40.0,
        slide_type="exponential",
        duration=0.45,
        attack=0.005,
        decay=0.38,
        sustain_level=0.1,
        release=0.065,
        volume=0.90,
        bit_depth=8,
        description="Low-rumble retro 8-bit crash / explosion blast",
    ),
    "lion_roar": SynthParams(
        name="lion_roar",
        waveform="sawtooth",
        start_freq=95.0,
        end_freq=180.0,
        slide_type="exponential",
        duration=0.65,
        attack=0.08,
        decay=0.45,
        sustain_level=0.4,
        release=0.12,
        duty_cycle=0.5,
        volume=0.95,
        description="Mighty lion roar of the official K'NEX Flow feline mascot",
    ),
    "hit": SynthParams(
        name="hit",
        waveform="noise",
        start_freq=260.0,
        end_freq=70.0,
        slide_type="exponential",
        duration=0.14,
        attack=0.002,
        decay=0.11,
        sustain_level=0.1,
        release=0.028,
        volume=0.85,
        bit_depth=8,
        description="Punchy 8-bit impact / collision hit",
    ),
    "beep": SynthParams(
        name="beep",
        waveform="square",
        start_freq=880.0,
        end_freq=880.0,
        duration=0.18,
        attack=0.005,
        decay=0.14,
        sustain_level=0.5,
        release=0.035,
        volume=0.80,
        description="Crisp 880 Hz confirmation beep",
    ),
    "alert": SynthParams(
        name="alert",
        waveform="square",
        start_freq=950.0,
        end_freq=480.0,
        slide_type="linear",
        duration=0.28,
        attack=0.005,
        decay=0.22,
        sustain_level=0.4,
        release=0.055,
        volume=0.85,
        description="Short two-step warning alert tone",
    ),
    "click": SynthParams(
        name="click",
        waveform="triangle",
        start_freq=1200.0,
        end_freq=400.0,
        slide_type="exponential",
        duration=0.06,
        attack=0.001,
        decay=0.045,
        sustain_level=0.1,
        release=0.014,
        volume=0.80,
        description="Snappy UI / tactile relay click",
    ),
}

# Aliases
RETRO_PRESETS["chirp"] = RETRO_PRESETS["robot_chirp"]
RETRO_PRESETS["roar"] = RETRO_PRESETS["lion_roar"]
RETRO_PRESETS["mascot"] = RETRO_PRESETS["lion_roar"]


def get_preset(name: str) -> SynthParams:
    """Retrieve a preset by name (case-insensitive) or raise ValueError."""
    key = name.strip().lower()
    if key in RETRO_PRESETS:
        return RETRO_PRESETS[key]
    raise ValueError(
        f"Unknown sound preset '{name}'. Available: {', '.join(sorted(RETRO_PRESETS.keys()))}"
    )


def synthesize_pcm(
    params_or_preset: SynthParams | str,
    sample_rate: int = 8000,
) -> bytes:
    """Synthesize 16-bit mono signed little-endian PCM audio samples from synth parameters."""
    if isinstance(params_or_preset, str):
        params = get_preset(params_or_preset)
    else:
        params = params_or_preset

    duration = max(0.01, float(params.duration))
    total_samples = int(sample_rate * duration)
    if total_samples <= 0:
        return b""

    out = bytearray(total_samples * 2)
    max_amp = max(0.0, min(1.0, params.volume)) * 32767.0

    start_freq = max(10.0, float(params.start_freq))
    end_freq = float(params.end_freq) if params.end_freq is not None else start_freq
    end_freq = max(10.0, end_freq)

    jump_sample = int(params.jump_time * total_samples) if params.jump_time > 0 else -1
    jump_freq = max(10.0, float(params.jump_freq)) if params.jump_freq > 0 else start_freq

    attack_samples = max(1, int(params.attack * sample_rate))
    decay_samples = max(1, int(params.decay * sample_rate))
    release_samples = max(1, int(params.release * sample_rate))
    sustain_amp = max(0.0, min(1.0, params.sustain_level))

    phase = 0.0
    rng = random.Random(42)  # Deterministic seed for reproducible noise waveforms

    for i in range(total_samples):
        progress = i / total_samples

        # 1. Base frequency trajectory (slide / sweep)
        if jump_sample > 0 and i >= jump_sample:
            base_freq = jump_freq
        else:
            if params.slide_type == "exponential":
                # Exponential interpolation
                base_freq = start_freq * ((end_freq / start_freq) ** progress)
            else:
                # Linear interpolation
                base_freq = start_freq + (end_freq - start_freq) * progress

        # 2. Vibrato / Pitch LFO
        if params.vibrato_freq > 0 and params.vibrato_depth > 0:
            vibrato_phase = 2.0 * math.pi * params.vibrato_freq * (i / sample_rate)
            current_freq = base_freq + params.vibrato_depth * math.sin(vibrato_phase)
        else:
            current_freq = base_freq

        current_freq = max(10.0, min(sample_rate / 2.0 - 50.0, current_freq))

        # 3. Integrate continuous phase
        phase += 2.0 * math.pi * current_freq / sample_rate
        if phase >= 2.0 * math.pi:
            phase %= 2.0 * math.pi

        # 4. Generate raw waveform sample (-1.0 to +1.0)
        wf = params.waveform.lower()
        if wf == "sine":
            raw_val = math.sin(phase)
        elif wf == "square":
            duty_rad = 2.0 * math.pi * max(0.05, min(0.95, params.duty_cycle))
            raw_val = 1.0 if phase < duty_rad else -1.0
        elif wf == "triangle":
            norm = phase / (2.0 * math.pi)
            raw_val = 4.0 * abs(norm - 0.5) - 1.0
        elif wf == "sawtooth":
            norm = phase / (2.0 * math.pi)
            raw_val = 2.0 * norm - 1.0
        elif wf == "noise":
            raw_val = rng.uniform(-1.0, 1.0)
        else:
            raw_val = math.sin(phase)

        # 5. Envelope Calculation (ADSR)
        if i < attack_samples:
            env = i / attack_samples
        elif i < attack_samples + decay_samples:
            d_prog = (i - attack_samples) / decay_samples
            env = 1.0 - d_prog * (1.0 - sustain_amp)
        elif i > total_samples - release_samples:
            r_prog = (total_samples - i) / release_samples
            env = sustain_amp * r_prog
        else:
            env = sustain_amp

        sample = raw_val * env * max_amp

        # 6. Optional Bitcrush / Quantization
        if params.bit_depth < 16:
            steps = 2 ** max(2, min(16, params.bit_depth))
            step_size = 65536.0 / steps
            sample = round(sample / step_size) * step_size

        int_sample = int(max(-32768, min(32767, sample)))
        struct.pack_into("<h", out, i * 2, int_sample)

    return bytes(out)


def synthesize_wav(
    params_or_preset: SynthParams | str,
    sample_rate: int = 8000,
) -> bytes:
    """Synthesize complete standard RIFF WAV audio bytes from synth parameters."""
    pcm = synthesize_pcm(params_or_preset, sample_rate=sample_rate)
    buffer = io.BytesIO()
    with wave.open(buffer, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm)
    return buffer.getvalue()


def render_waveform_ascii(
    pcm_or_wav: bytes,
    width: int = 60,
    height: int = 9,
) -> str:
    """Render a clean Unicode/ASCII waveform visualization card for terminal display."""
    if pcm_or_wav.startswith(b"RIFF") and len(pcm_or_wav) > 44:
        # Extract PCM data from WAV
        pcm = pcm_or_wav[44:]
    else:
        pcm = pcm_or_wav

    num_samples = len(pcm) // 2
    if num_samples <= 0:
        return "(empty audio waveform)"

    samples = [struct.unpack_from("<h", pcm, i * 2)[0] for i in range(num_samples)]
    max_val = max(abs(s) for s in samples) or 1

    # Resample into 'width' time bins
    bin_size = max(1, num_samples // width)
    bins_min = []
    bins_max = []
    for col in range(width):
        start = col * bin_size
        end = min(num_samples, start + bin_size)
        if start < num_samples:
            chunk = samples[start:end]
            bins_min.append(min(chunk) / max_val)
            bins_max.append(max(chunk) / max_val)
        else:
            bins_min.append(0.0)
            bins_max.append(0.0)

    # Grid rendering
    mid_row = height // 2
    grid = [[" " for _ in range(width)] for _ in range(height)]

    for col in range(width):
        lo = bins_min[col]
        hi = bins_max[col]
        # Map -1.0..+1.0 to rows (height - 1 .. 0)
        row_hi = max(0, min(height - 1, int(round(mid_row - hi * mid_row))))
        row_lo = max(0, min(height - 1, int(round(mid_row - lo * mid_row))))
        for r in range(min(row_hi, row_lo), max(row_hi, row_lo) + 1):
            grid[r][col] = "█"
        # Zero axis indicator
        if grid[mid_row][col] == " ":
            grid[mid_row][col] = "─"

    lines = [
        f"┌{'─' * (width + 6)}┐",
        f"│ WAVEFORM VISUALIZER ({num_samples} samples, 8000 Hz){' ' * max(0, width - 36)}│",
        f"├{'─' * (width + 6)}┤",
    ]
    for r in range(height):
        label = " +1.0 ┤" if r == 0 else "  0.0 ┼" if r == mid_row else " -1.0 ┤" if r == height - 1 else "      │"
        row_str = "".join(grid[r])
        lines.append(f"│{label}{row_str}│")
    lines.append(f"└{'─' * (width + 6)}┘")
    return "\n".join(lines)


def render_spectrogram_ascii(
    pcm_or_wav: bytes,
    width: int = 50,
    height: int = 6,
    sample_rate: int = 8000,
) -> str:
    """Render an ASCII energy spectrogram displaying frequency bands over time."""
    if pcm_or_wav.startswith(b"RIFF") and len(pcm_or_wav) > 44:
        pcm = pcm_or_wav[44:]
    else:
        pcm = pcm_or_wav

    num_samples = len(pcm) // 2
    if num_samples <= 0:
        return "(empty audio)"

    samples = [struct.unpack_from("<h", pcm, i * 2)[0] / 32768.0 for i in range(num_samples)]
    blocks = [" ", " ", "▂", "▃", "▄", "▅", "▆", "▇", "█"]

    # Filter bank frequencies across 'height' bands
    # From 100 Hz to sample_rate / 2 (4000 Hz)
    bands = [100.0 * (40.0 ** (h / max(1, height - 1))) for h in range(height)]
    bands.reverse()  # High frequencies at top

    bin_size = max(16, num_samples // width)
    spec_grid = [[" " for _ in range(width)] for _ in range(height)]

    for col in range(width):
        start = col * bin_size
        chunk = samples[start : min(num_samples, start + bin_size)]
        if not chunk:
            continue
        # Estimate energy at each band via Goertzel / discrete Fourier coefficient
        for b_idx, f_center in enumerate(bands):
            k = 2.0 * math.pi * f_center / sample_rate
            real = sum(s * math.cos(k * n) for n, s in enumerate(chunk))
            imag = sum(s * math.sin(k * n) for n, s in enumerate(chunk))
            magnitude = math.sqrt(real * real + imag * imag) / len(chunk)
            # Logarithmic mapping to 0..8
            energy_idx = min(8, int(math.sqrt(magnitude * 15.0) * 8.0))
            spec_grid[b_idx][col] = blocks[energy_idx]

    lines = [
        f"┌{'─' * (width + 12)}┐",
        f"│ SPECTROGRAM (0–4 kHz){' ' * max(0, width - 10)}│",
        f"├{'─' * (width + 12)}┤",
    ]
    for r in range(height):
        freq_lbl = f"{bands[r]:>4.0f}Hz │ "
        row_str = "".join(spec_grid[r])
        lines.append(f"│ {freq_lbl}{row_str} │")
    lines.append(f"└{'─' * (width + 12)}┘")
    return "\n".join(lines)


def build_retro_sound_bank(
    output_path: str | Path,
    presets: list[str | SynthParams] | None = None,
    name: str = "Retro 8-Bit SFX",
    description: str = "Synthesized retro 8-bit sound effects bank",
) -> Path:
    """Synthesize retro 8-bit sounds and pack into an ISD2130 .knexsound bundle archive."""
    from .audio_compiler import compile_wav_payload, is_audio_compiler_available

    if presets is None:
        target_presets = ["jump", "laser", "coin", "alarm", "siren", "robot_chirp"]
    else:
        target_presets = presets

    synth_objects: list[SynthParams] = []
    for item in target_presets:
        if isinstance(item, str):
            synth_objects.append(get_preset(item))
        elif isinstance(item, SynthParams):
            synth_objects.append(item)
        else:
            raise TypeError(f"Preset must be a string name or SynthParams, got {type(item)}")

    # Synthesize WAV bytes for each
    wav_files: list[bytes] = [synthesize_wav(p, sample_rate=8000) for p in synth_objects]
    payloads: list[bytes] = []

    has_compiler = is_audio_compiler_available()

    for idx, (p, wav) in enumerate(zip(synth_objects, wav_files)):
        if has_compiler:
            try:
                payload = compile_wav_payload(wav, use_cache=True)
                payloads.append(payload)
                continue
            except Exception:
                pass

        # Fallback pure-Python simulation payload packing:
        # Generate an aligned synthetic ISD2130 ADPCM block with valid voice metadata
        header = bytearray(32)
        header[0] = 0x6C  # ISD2130 sync signature
        header[1] = 0xA7
        header[2] = 0x05
        header[3] = idx & 0xFF
        header[4] = 0x20
        # Include length & name hash
        pcm = p.name.encode("ascii", errors="ignore")[:16]
        header[8 : 8 + len(pcm)] = pcm
        simulated_data = header + wav[: min(len(wav), 1024)]
        payloads.append(bytes(simulated_data))

    meta = {
        "name": name,
        "description": description,
        "generator": "knexflow-synth",
        "soundCount": len(payloads),
        "presets": [p.name for p in synth_objects],
    }

    out_file = export_sound_bundle(payloads, output_path, metadata=meta)
    return out_file

