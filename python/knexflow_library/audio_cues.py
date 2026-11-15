"""Autonomous Audio Telemetry and Voice Cues for K'NEX Control Box ISD2130 Audio.

Provides zero-dependency procedural synthesis of standard acoustic telemetry
cues (ready chime, obstacle alert, stall buzzer, goal fanfare, sonar chirp, click,
low battery) and robotic formant voice prompts ("ready", "go", "obstacle", "warning",
"stop", "error", "complete") optimized for compression into ISD2130 ADPCM sound
areas and playback via Opcode 0x0A (OUTPUT_SOUND).
"""

from __future__ import annotations

import functools
import io
import math
import random
import struct
import wave
from typing import Any


# Standard Acoustic Telemetry Cues
CUE_ALIASES: dict[str, str] = {
    "boot": "ready",
    "ready": "ready",
    "alert": "obstacle",
    "warning": "obstacle",
    "obstacle": "obstacle",
    "stall": "error",
    "fail": "error",
    "error": "error",
    "goal": "success",
    "complete": "success",
    "fanfare": "success",
    "success": "success",
    "ping": "scan",
    "sonar": "scan",
    "scan": "scan",
    "tick": "click",
    "ack": "click",
    "click": "click",
    "battery": "low_battery",
    "low_battery": "low_battery",
}

# Robotic Formant Voice Vocabulary
VOICE_ALIASES: dict[str, str] = {
    "ready": "ready",
    "boot": "ready",
    "go": "go",
    "start": "go",
    "obstacle": "obstacle",
    "warning": "warning",
    "alert": "warning",
    "stop": "stop",
    "halt": "stop",
    "error": "error",
    "fail": "error",
    "stall": "error",
    "complete": "complete",
    "goal": "complete",
    "done": "complete",
    "success": "complete",
}

# Phoneme segment definitions for robotic formant speech synthesis:
# Each segment: (duration_ms, F1_Hz, F2_Hz, F3_Hz, is_voiced, noise_gain, amp)
VOICE_PHONEMES: dict[str, list[tuple[int, float, float, float, bool, float, float]]] = {
    "ready": [
        (60, 350.0, 1100.0, 1600.0, True, 0.0, 0.8),   # /r/
        (110, 530.0, 1840.0, 2480.0, True, 0.0, 1.0),  # /eh/
        (20, 250.0, 1600.0, 2400.0, False, 0.0, 0.0),  # closure
        (30, 350.0, 1700.0, 2600.0, True, 0.2, 0.9),   # /d/ burst
        (140, 270.0, 2290.0, 3010.0, True, 0.0, 0.9),  # /iy/
    ],
    "go": [
        (35, 300.0, 1800.0, 2600.0, True, 0.15, 0.85), # /g/ burst
        (220, 550.0, 900.0, 2400.0, True, 0.0, 1.0),   # /ow/
    ],
    "obstacle": [
        (80, 730.0, 1100.0, 2440.0, True, 0.0, 0.9),   # /aa/
        (30, 250.0, 900.0, 2200.0, True, 0.0, 0.4),    # /b/ closure
        (70, 300.0, 1800.0, 3200.0, False, 0.8, 0.85), # /s/ fricative
        (30, 350.0, 1800.0, 2800.0, False, 0.6, 0.8),  # /t/ burst
        (60, 400.0, 1900.0, 2550.0, True, 0.0, 0.9),   # /ih/
        (25, 300.0, 2000.0, 2600.0, False, 0.5, 0.8),  # /k/ burst
        (90, 380.0, 1100.0, 2600.0, True, 0.0, 0.85),  # /l/
    ],
    "warning": [
        (60, 320.0, 700.0, 2400.0, True, 0.0, 0.8),    # /w/
        (130, 580.0, 920.0, 2400.0, True, 0.0, 1.0),   # /ao/
        (50, 280.0, 1450.0, 2500.0, True, 0.0, 0.65),  # /n/
        (50, 390.0, 1950.0, 2550.0, True, 0.0, 0.85),  # /ih/
        (90, 280.0, 2100.0, 2700.0, True, 0.0, 0.75),  # /ng/
    ],
    "stop": [
        (80, 300.0, 1800.0, 3200.0, False, 0.85, 0.9), # /s/ fricative
        (30, 350.0, 1800.0, 2800.0, False, 0.6, 0.8),  # /t/ burst
        (130, 730.0, 1100.0, 2440.0, True, 0.0, 1.0),  # /aa/
        (30, 300.0, 1000.0, 2200.0, False, 0.5, 0.7),  # /p/ burst
    ],
    "error": [
        (100, 530.0, 1840.0, 2480.0, True, 0.0, 1.0),  # /eh/
        (80, 380.0, 1300.0, 1650.0, True, 0.0, 0.85),  # /r/
        (120, 490.0, 1350.0, 1690.0, True, 0.0, 0.9),  # /er/
    ],
    "complete": [
        (25, 300.0, 2000.0, 2600.0, False, 0.55, 0.8), # /k/ burst
        (50, 500.0, 1150.0, 2500.0, True, 0.0, 0.8),   # /uh/
        (45, 280.0, 1100.0, 2500.0, True, 0.0, 0.65),  # /m/
        (25, 300.0, 1000.0, 2200.0, False, 0.5, 0.75), # /p/ burst
        (50, 380.0, 1200.0, 2600.0, True, 0.0, 0.85),  # /l/
        (130, 270.0, 2290.0, 3010.0, True, 0.0, 1.0),  # /iy/
        (30, 350.0, 1800.0, 2800.0, False, 0.6, 0.75), # /t/ burst
    ],
}


def canonical_cue_name(name: str) -> str:
    """Resolve acoustic telemetry cue alias to canonical name."""
    clean = str(name).strip().lower()
    return CUE_ALIASES.get(clean, clean)


def canonical_voice_prompt(prompt: str) -> str:
    """Resolve robotic voice prompt alias to canonical prompt."""
    clean = str(prompt).strip().lower().strip('"\'')
    return VOICE_ALIASES.get(clean, clean)


def get_cue_names() -> list[str]:
    """Return list of canonical telemetry cue names."""
    return ["ready", "obstacle", "error", "success", "scan", "click", "low_battery"]


def get_voice_prompts() -> list[str]:
    """Return list of canonical robotic voice prompt words."""
    return ["ready", "go", "obstacle", "warning", "stop", "error", "complete"]


def synthesize_cue_pcm(name: str, sample_rate: int = 8000) -> list[int]:
    """Synthesize 16-bit linear PCM samples for an acoustic telemetry cue."""
    cue = canonical_cue_name(name)
    return list(_synthesize_cue_pcm_cached(cue, sample_rate))


@functools.lru_cache(maxsize=64)
def _synthesize_cue_pcm_cached(cue: str, sample_rate: int = 8000) -> tuple[int, ...]:
    """Cached inner generator for canonical acoustic telemetry cue PCM samples."""
    samples: list[float] = []

    if cue == "ready":
        # Ascending 4-tone chime: C5 (523.25), E5 (659.25), G5 (783.99), C6 (1046.50)
        freqs = [523.25, 659.25, 783.99, 1046.50]
        note_dur = 0.075
        n_samples = int(sample_rate * note_dur)
        for f in freqs:
            for i in range(n_samples):
                t = i / n_samples
                env = math.sin(math.pi * t) ** 0.5 if t < 0.2 else (1.0 - 0.7 * (t - 0.2) / 0.8)
                val = math.sin(2.0 * math.pi * f * i / sample_rate) * env
                samples.append(val)

    elif cue == "obstacle":
        # Fast pulsed 2-tone alert ping: 1200 Hz -> 900 Hz x2
        pattern = [(1200.0, 0.06), (0.0, 0.02), (900.0, 0.06), (0.0, 0.04), (1200.0, 0.06), (0.0, 0.02), (900.0, 0.06)]
        for f, dur in pattern:
            n_samples = int(sample_rate * dur)
            for i in range(n_samples):
                if f <= 0.0:
                    samples.append(0.0)
                else:
                    t = i / n_samples
                    env = math.sin(math.pi * t) if t < 0.3 else (1.0 - (t - 0.3) / 0.7)
                    val = math.sin(2.0 * math.pi * f * i / sample_rate) * env
                    samples.append(val)

    elif cue == "error":
        # Downward buzz: 180 Hz -> 80 Hz sawtooth with harsh subharmonic decay
        dur = 0.35
        n_samples = int(sample_rate * dur)
        phase = 0.0
        for i in range(n_samples):
            t = i / n_samples
            freq = 180.0 - 100.0 * (t ** 0.7)
            phase += 2.0 * math.pi * freq / sample_rate
            if phase >= 2.0 * math.pi:
                phase %= 2.0 * math.pi
            saw = (phase / math.pi) - 1.0
            sub = 1.0 if phase < math.pi else -1.0
            env = (1.0 - t) ** 1.2
            samples.append((0.7 * saw + 0.3 * sub) * env)

    elif cue == "success":
        # Triumphant arpeggiated fanfare chord: C5 -> G5 -> C6 sustained
        notes = [(523.25, 0.07, 0.8), (783.99, 0.07, 0.9), (1046.50, 0.25, 1.0)]
        for f, dur, amp in notes:
            n_samples = int(sample_rate * dur)
            for i in range(n_samples):
                t = i / n_samples
                env = math.sin(math.pi * t * 0.5) if t < 0.15 else ((1.0 - (t - 0.15) / 0.85) ** 1.3)
                val = (0.75 * math.sin(2.0 * math.pi * f * i / sample_rate) +
                       0.25 * math.sin(4.0 * math.pi * f * i / sample_rate)) * env * amp
                samples.append(val)

    elif cue == "scan":
        # Exponential active sonar chirp: 1800 Hz -> 2600 Hz over 130 ms with fast decay
        dur = 0.13
        n_samples = int(sample_rate * dur)
        phase = 0.0
        for i in range(n_samples):
            t = i / n_samples
            freq = 1800.0 * ((2600.0 / 1800.0) ** t)
            phase += 2.0 * math.pi * freq / sample_rate
            env = math.exp(-3.5 * t)
            val = math.sin(phase) * env
            samples.append(val)

    elif cue == "click":
        # Crisp 25 ms tick acknowledgment
        dur = 0.025
        n_samples = int(sample_rate * dur)
        for i in range(n_samples):
            t = i / n_samples
            env = (1.0 - t) ** 4
            val = math.sin(2.0 * math.pi * 2200.0 * i / sample_rate) * env
            samples.append(val)

    elif cue == "low_battery":
        # Alternating descending warning tone: 440 Hz -> 220 Hz x2
        pattern = [(440.0, 0.10), (220.0, 0.12), (0.0, 0.04), (440.0, 0.10), (220.0, 0.12)]
        for f, dur in pattern:
            n_samples = int(sample_rate * dur)
            for i in range(n_samples):
                if f <= 0.0:
                    samples.append(0.0)
                else:
                    t = i / n_samples
                    env = (1.0 - 0.4 * t) if t > 0.1 else (t / 0.1)
                    val = math.sin(2.0 * math.pi * f * i / sample_rate) * env
                    samples.append(val)

    else:
        # Fallback to standard 440 Hz beep
        dur = 0.15
        n_samples = int(sample_rate * dur)
        for i in range(n_samples):
            samples.append(math.sin(2.0 * math.pi * 440.0 * i / sample_rate))

    # Normalize to 16-bit range
    max_amp = max((abs(s) for s in samples), default=1.0)
    scale = 28000.0 / max(max_amp, 1e-6)
    return tuple(int(max(-32768, min(32767, s * scale))) for s in samples)


def synthesize_voice_pcm(
    prompt: str,
    sample_rate: int = 8000,
    pitch: float = 130.0,
) -> list[int]:
    """Synthesize 16-bit linear PCM robotic formant speech for a vocabulary word."""
    word = canonical_voice_prompt(prompt)
    return list(_synthesize_voice_pcm_cached(word, sample_rate, pitch))


@functools.lru_cache(maxsize=64)
def _synthesize_voice_pcm_cached(
    word: str,
    sample_rate: int = 8000,
    pitch: float = 130.0,
) -> tuple[int, ...]:
    """Cached inner generator for canonical robotic formant speech PCM samples."""
    phonemes = VOICE_PHONEMES.get(word, VOICE_PHONEMES["ready"])

    samples: list[float] = []
    # Resonator delay line state variables for Formants 1, 2, and 3
    y1_1 = y1_2 = 0.0
    y2_1 = y2_2 = 0.0
    y3_1 = y3_2 = 0.0
    glot_phase = 0.0
    rng = random.Random(42)

    for ph in phonemes:
        dur_ms, f1, f2, f3, is_voiced, noise_gain, amp = ph
        n_samples = max(1, int(sample_rate * (dur_ms / 1000.0)))

        # Biquad bandpass resonator pole radius and coefficients
        # Formant bandwidths: B1=80 Hz, B2=100 Hz, B3=120 Hz
        r1 = math.exp(-math.pi * 80.0 / sample_rate)
        c1 = 2.0 * r1 * math.cos(2.0 * math.pi * f1 / sample_rate)
        c1_2 = -r1 * r1
        g1 = 1.0 - r1

        r2 = math.exp(-math.pi * 100.0 / sample_rate)
        c2 = 2.0 * r2 * math.cos(2.0 * math.pi * f2 / sample_rate)
        c2_2 = -r2 * r2
        g2 = 1.0 - r2

        r3 = math.exp(-math.pi * 120.0 / sample_rate)
        c3 = 2.0 * r3 * math.cos(2.0 * math.pi * f3 / sample_rate)
        c3_2 = -r3 * r3
        g3 = 1.0 - r3

        for _ in range(n_samples):
            # Glottal pulse excitation source for voiced phonemes
            glot_in = 0.0
            if is_voiced:
                glot_phase += pitch / sample_rate
                if glot_phase >= 1.0:
                    glot_phase -= 1.0
                # Rosenberg pulse approximation
                if glot_phase < 0.4:
                    glot_in = math.sin(math.pi * glot_phase / 0.4) ** 2
                elif glot_phase < 0.56:
                    glot_in = math.cos(math.pi * (glot_phase - 0.4) / 0.32)
                else:
                    glot_in = 0.0

            # Noise excitation for unvoiced fricatives and stop bursts
            noise_in = rng.uniform(-1.0, 1.0) * noise_gain

            # Resonator 1 (F1)
            x1 = glot_in * 1.0
            y1 = c1 * y1_1 + c1_2 * y1_2 + g1 * x1
            y1_2, y1_1 = y1_1, y1

            # Resonator 2 (F2)
            x2 = glot_in * 0.7
            y2 = c2 * y2_1 + c2_2 * y2_2 + g2 * x2
            y2_2, y2_1 = y2_1, y2

            # Resonator 3 (F3)
            x3 = glot_in * 0.4
            y3 = c3 * y3_1 + c3_2 * y3_2 + g3 * x3
            y3_2, y3_1 = y3_1, y3

            out_val = (y1 + y2 + y3) * amp + noise_in * amp
            samples.append(out_val)

    # Normalize to 16-bit range
    max_amp = max((abs(s) for s in samples), default=1.0)
    scale = 28000.0 / max(max_amp, 1e-6)
    return tuple(int(max(-32768, min(32767, s * scale))) for s in samples)


def pcm_to_wav(pcm_samples: list[int] | tuple[int, ...], sample_rate: int = 8000) -> bytes:
    """Encode 16-bit signed integer PCM samples into standard RIFF WAV format."""
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        raw = struct.pack(f"<{len(pcm_samples)}h", *pcm_samples)
        wf.writeframes(raw)
    return buf.getvalue()


@functools.lru_cache(maxsize=64)
def _synthesize_cue_wav_cached(cue: str, sample_rate: int = 8000) -> bytes:
    return pcm_to_wav(_synthesize_cue_pcm_cached(cue, sample_rate=sample_rate), sample_rate=sample_rate)


def synthesize_cue_wav(name: str, sample_rate: int = 8000) -> bytes:
    """Synthesize standard RIFF WAV audio bytes for an acoustic telemetry cue."""
    return _synthesize_cue_wav_cached(canonical_cue_name(name), sample_rate=sample_rate)


@functools.lru_cache(maxsize=64)
def _synthesize_voice_wav_cached(word: str, sample_rate: int = 8000, pitch: float = 130.0) -> bytes:
    return pcm_to_wav(
        _synthesize_voice_pcm_cached(word, sample_rate=sample_rate, pitch=pitch),
        sample_rate=sample_rate,
    )


def synthesize_voice_wav(
    prompt: str,
    sample_rate: int = 8000,
    pitch: float = 130.0,
) -> bytes:
    """Synthesize standard RIFF WAV audio bytes for a robotic formant voice prompt."""
    return _synthesize_voice_wav_cached(
        canonical_voice_prompt(prompt),
        sample_rate=sample_rate,
        pitch=pitch,
    )


def render_ascii_waveform(pcm_samples: list[int], width: int = 60, height: int = 9) -> str:
    """Render a compact terminal ASCII oscilloscope waveform visualization."""
    if not pcm_samples:
        return "(empty audio)"
    step = max(1, len(pcm_samples) // width)
    lines: list[list[str]] = [[" " for _ in range(width)] for _ in range(height)]
    mid = height // 2

    # Draw center line
    for c in range(width):
        lines[mid][c] = "─"

    for col in range(width):
        chunk = pcm_samples[col * step : (col + 1) * step]
        if not chunk:
            continue
        max_s = max(chunk)
        min_s = min(chunk)
        top_row = max(0, min(height - 1, int(mid - (max_s / 32768.0) * mid)))
        bot_row = max(0, min(height - 1, int(mid - (min_s / 32768.0) * mid)))
        if top_row > bot_row:
            top_row, bot_row = bot_row, top_row
        for r in range(top_row, bot_row + 1):
            lines[r][col] = "█" if r != mid else "┼"

    return "\n".join("".join(row) for row in lines)


# Convenience aliases matching JS module exports
generate_cue_pcm = synthesize_cue_pcm
generate_cue_wav = synthesize_cue_wav
generate_voice_pcm = synthesize_voice_pcm
generate_voice_wav = synthesize_voice_wav
